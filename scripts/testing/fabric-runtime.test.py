"""Validate the RC runtime boundary without model calls or runtime downloads."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import tomllib
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('runtime', Path(__file__).parents[2] / 'runtime' / 'fabric-runtime.py')
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class FabricConfigurationTests(unittest.TestCase):
    def setUp(self):
        self.options = {'platform': 'hermes', 'model': 'routing-model', 'endpoint': 'http://litellm.control.svc.cluster.local:4000/v1',
                        'dashboardOrigin': 'https://instance.example.com', 'dashboardPort': '18789',
                        'bridgeUrl': 'http://bridge.project.svc.cluster.local:8080', 'instanceId': 'instance-a',
                        'durableMemoryEnabled': True}
        self.environment = {'OPENAI_API_KEY': 'openshell:resolve:env:v1_OPENAI_API_KEY',
                            'ANTHROPIC_API_KEY': 'openshell:resolve:env:v1_ANTHROPIC_API_KEY',
                            'TALI_PROJECT_RUNTIME_BRIDGE_TOKEN': 'openshell:resolve:env:v2_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN'}

    def test_all_platforms_use_public_fabric_contract_without_literal_credentials(self):
        for platform in runtime.PLATFORMS:
            config = runtime.configuration({**self.options, 'platform': platform}, 'Test instructions', self.environment)
            self.assertEqual(config['schema_version'], 'fabric.agent/v1alpha1')
            self.assertEqual(config['harness']['adapter_id'], 'nvidia.fabric.' + platform)
            expected_key = 'ANTHROPIC_API_KEY' if platform == 'claude' else 'OPENAI_API_KEY'
            self.assertEqual(config['models']['default']['api_key_env'], expected_key)
            self.assertNotIn('openshell:resolve:', json.dumps(config))
            self.assertEqual(config['environment']['workspace'], '/sandbox/workspace')
            self.assertEqual(config['runtime'].get('keep_state'), True if platform in ('hermes', 'openclaw') else None)

    def test_hermes_loads_exact_bundled_plugins_and_shares_terminal_backend(self):
        config = runtime.configuration(self.options, 'Instructions', self.environment)
        settings = config['harness']['settings']
        self.assertEqual(settings['interfaces']['terminal']['port'], settings['interfaces']['dashboard']['port'])
        self.assertNotEqual(settings['interfaces']['api']['port'], settings['interfaces']['dashboard']['port'])
        self.assertNotIn('hindsight', settings['plugins']['external']['entries'])
        self.assertIn('/usr/local/lib/tali/hermes-hindsight', settings['plugins']['external']['paths'])

    def test_native_memory_has_no_hindsight_process_or_provider(self):
        for platform in runtime.PLATFORMS:
            config = runtime.configuration({**self.options, 'platform': platform, 'durableMemoryEnabled': False}, 'Instructions', self.environment)
            self.assertNotIn('hindsight', json.dumps(config))
            self.assertNotIn('tali-durable-memory', json.dumps(config))

    def test_rejects_retired_platforms_and_unbound_credentials(self):
        for changes in ({'platform': 'pi'}, {'platform': 'deepagents'}, {'platform': 'dcode'}, {'endpoint': 'https://key:secret@host/v1'},
                        {'bridgeUrl': 'http://outside.example.com'}, {'instanceId': '../other'}, {'dashboardPort': '22'}):
            with self.assertRaises(ValueError):
                runtime.configuration({**self.options, **changes}, 'Instructions', self.environment)
        for changes in ({'OPENAI_API_KEY': 'raw-model-secret'}, {'TALI_PROJECT_RUNTIME_BRIDGE_TOKEN': 'raw-bridge-secret'}):
            with self.assertRaises(ValueError):
                runtime.configuration(self.options, 'Instructions', {**self.environment, **changes})
        with self.assertRaises(ValueError):
            runtime.configuration({**self.options, 'bridgeUrl': None}, 'Instructions', self.environment)

    def test_codex_uses_responses_gateway_and_external_isolation(self):
        config = runtime.configuration({**self.options, 'platform': 'codex'}, 'Instructions', self.environment)
        self.assertEqual(config['models']['default']['provider'], 'tali')
        self.assertEqual(config['models']['default']['base_url'], self.options['endpoint'])
        self.assertEqual(config['harness']['settings']['approval_mode'], 'deny_all')
        self.assertNotIn('keep_state', config['runtime'])
        self.assertEqual(config['mcp']['servers']['hindsight']['env']['HINDSIGHT_MCP_HARNESS'], 'codex')

    def test_codex_tui_config_renders_valid_toml_without_literal_credentials(self):
        native_toml = runtime.codex_tui_config({**self.options, 'platform': 'codex', 'durableMemoryEnabled': False})
        native = tomllib.loads(native_toml)
        self.assertEqual(native['model_provider'], 'tali')
        self.assertEqual(native['model'], self.options['model'])
        self.assertEqual(native['model_providers']['tali']['base_url'], self.options['endpoint'])
        self.assertEqual(native['model_providers']['tali']['env_key'], 'OPENAI_API_KEY')
        self.assertEqual(native['model_providers']['tali']['wire_api'], 'responses')
        self.assertEqual(native['projects']['/sandbox/workspace']['trust_level'], 'trusted')
        self.assertIn('tali_vector_database', native['mcp_servers'])
        self.assertNotIn('hindsight', native['mcp_servers'])
        self.assertNotIn('openshell:resolve:', native_toml)

        durable = tomllib.loads(runtime.codex_tui_config({**self.options, 'platform': 'codex', 'durableMemoryEnabled': True}))
        self.assertEqual(durable['mcp_servers']['hindsight']['env']['HINDSIGHT_MCP_HARNESS'], 'codex')
        self.assertFalse(native['analytics']['enabled'])
        self.assertFalse(native['feedback']['enabled'])
        self.assertFalse(native['features']['plugins'])

    def test_openclaw_enables_dashboard_origin_and_terminal_interfaces(self):
        config = runtime.configuration({**self.options, 'platform': 'openclaw'}, 'Instructions', self.environment)
        self.assertEqual(config['harness']['adapter_id'], 'nvidia.fabric.openclaw')
        self.assertTrue(config['runtime']['keep_state'])
        self.assertEqual(config['models']['default']['api'], 'openai-completions')
        dashboard = config['harness']['settings']['interfaces']['dashboard']
        self.assertTrue(dashboard['enabled'])
        self.assertEqual(dashboard['port'], 18789)
        self.assertEqual(dashboard['public_origins'], ['https://instance.example.com'])
        self.assertTrue(config['harness']['settings']['interfaces']['terminal']['enabled'])
        self.assertEqual(config['mcp']['servers']['hindsight']['env']['HINDSIGHT_MCP_HARNESS'], 'openclaw')

    def test_openclaw_loads_project_a2a_without_exposing_credentials_or_an_inbound_channel(self):
        config = runtime.configuration({**self.options, 'platform': 'openclaw', 'durableMemoryEnabled': False}, 'Instructions', self.environment)
        settings = config['harness']['settings']
        plugin = settings['plugins']['external']
        self.assertEqual(plugin['paths'], ['/usr/local/lib/tali/openclaw-a2a-plugin'])
        self.assertEqual(plugin['entries']['tali-a2a']['config'], {'bridgeUrl': self.options['bridgeUrl'], 'instanceId': 'instance-a'})
        self.assertNotIn('channel_config', settings)
        self.assertNotIn('openshell:resolve:', json.dumps(config))
        local = runtime.configuration({**self.options, 'platform': 'openclaw', 'durableMemoryEnabled': False, 'bridgeUrl': None}, 'Instructions', self.environment)
        self.assertNotIn('plugins', local['harness']['settings'])

    def test_claude_uses_anthropic_messages_and_tui_state_without_literal_credentials(self):
        config = runtime.configuration({**self.options, 'platform': 'claude'}, 'Instructions', self.environment)
        self.assertEqual(config['models']['default']['provider'], 'tali')
        self.assertEqual(config['models']['default']['api_key_env'], 'ANTHROPIC_API_KEY')
        self.assertEqual(config['harness']['settings']['permission_mode'], 'bypassPermissions')
        self.assertEqual(config['harness']['settings']['insecure_http_model_hosts'], ['litellm.control.svc.cluster.local'])
        self.assertEqual(config['mcp']['servers']['hindsight']['env']['HINDSIGHT_MCP_HARNESS'], 'claude')

        claude_json, settings_json, launch, mcp_json = runtime.claude_tui_state(
            {**self.options, 'platform': 'claude', 'durableMemoryEnabled': False},
            self.environment['ANTHROPIC_API_KEY'],
        )
        self.assertTrue(claude_json['hasCompletedOnboarding'])
        self.assertTrue(settings_json['skipDangerousModePermissionPrompt'])
        self.assertEqual(settings_json['env'], {
            'ANTHROPIC_MODEL': 'routing-model',
            'ANTHROPIC_DEFAULT_HAIKU_MODEL': 'routing-model',
            'ANTHROPIC_DEFAULT_SONNET_MODEL': 'routing-model',
            'ANTHROPIC_DEFAULT_OPUS_MODEL': 'routing-model',
            'ANTHROPIC_SMALL_FAST_MODEL': 'routing-model',
            'CLAUDE_CODE_SUBAGENT_MODEL': 'routing-model',
        })
        self.assertEqual(launch['baseUrl'], 'http://litellm.control.svc.cluster.local:4000')
        self.assertEqual(list(mcp_json['mcpServers'].keys()), ['tali-vector-database'])
        _, _, _, durable_mcp = runtime.claude_tui_state(
            {**self.options, 'platform': 'claude', 'durableMemoryEnabled': True},
            self.environment['ANTHROPIC_API_KEY'],
        )
        self.assertEqual(durable_mcp['mcpServers']['hindsight']['env']['HINDSIGHT_MCP_HARNESS'], 'claude')

    @patch.object(runtime.subprocess, 'run')
    def test_process_success_does_not_override_a_failed_fabric_envelope(self, run):
        run.return_value.returncode = 0
        run.return_value.stdout = json.dumps({'status': 'failed', 'error': {'code': 'runtime_unavailable'}})
        with self.assertRaisesRegex(RuntimeError, 'runtime_unavailable'):
            runtime.ctl(['check'])
        run.return_value.stdout = 'unstructured output containing secret'
        with self.assertRaisesRegex(RuntimeError, 'invalid envelope'):
            runtime.ctl(['check'])

    def test_codex_serving_modes_validated_per_platform(self):
        for mode in ('interactive', 'service', 'hybrid'):
            config = runtime.configuration(
                {**self.options, 'platform': 'codex', 'servingMode': mode},
                'Instructions',
                self.environment,
            )
            self.assertEqual(config['harness']['adapter_id'], 'nvidia.fabric.codex')
        for platform in ('hermes', 'openclaw', 'claude'):
            with self.assertRaises(ValueError):
                runtime.configuration(
                    {**self.options, 'platform': platform, 'servingMode': 'service'},
                    'Instructions',
                    self.environment,
                )
        with self.assertRaises(ValueError):
            runtime.configuration(
                {**self.options, 'platform': 'codex', 'servingMode': 'invalid'},
                'Instructions',
                self.environment,
            )

    def test_atomic_state_writes_do_not_follow_a_planted_symlink(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            victim = root / 'victim'; victim.write_text('unchanged')
            target = root / 'runtime.json'; target.symlink_to(victim)
            runtime.write_private(target, {'runtime_id': 'current'})
            self.assertFalse(target.is_symlink())
            self.assertEqual(victim.read_text(), 'unchanged')
            self.assertEqual(target.stat().st_mode & 0o777, 0o600)

    def test_hermes_and_openclaw_always_disable_bundled_skills_and_mount_relay_folder(self):
        # OpenClaw defaults bundled skills to enabled, so Relay explicitly disables them.
        openclaw_empty = runtime.configuration(
            {**self.options, 'platform': 'openclaw'},
            'Instructions',
            self.environment,
        )
        self.assertEqual(openclaw_empty['skills'], {'bundled': {'enabled': False}})

        openclaw_with_skills = runtime.configuration(
            {**self.options, 'platform': 'openclaw'},
            'Instructions',
            self.environment,
            skill_paths=[Path('/sandbox/tali/skills/k8s-helper')],
        )
        self.assertEqual(
            openclaw_with_skills['skills'],
            {
                'bundled': {'enabled': False},
                'directories': [{'folder': '/sandbox/tali/skills'}],
            },
        )

        # Hermes defaults bundled skills to disabled in Fabric (supports_disable=False).
        hermes_empty = runtime.configuration(
            {**self.options, 'platform': 'hermes'},
            'Instructions',
            self.environment,
        )
        self.assertNotIn('skills', hermes_empty)

        hermes_with_skills = runtime.configuration(
            {**self.options, 'platform': 'hermes'},
            'Instructions',
            self.environment,
            skill_paths=[Path('/sandbox/tali/skills/k8s-helper')],
        )
        self.assertEqual(
            hermes_with_skills['skills'],
            {'directories': [{'folder': '/sandbox/tali/skills'}]},
        )

        for platform in ('codex', 'claude'):
            empty_cfg = runtime.configuration(
                {**self.options, 'platform': platform},
                'Instructions',
                self.environment,
            )
            self.assertNotIn('skills', empty_cfg)
            with_skills = runtime.configuration(
                {**self.options, 'platform': platform},
                'Instructions',
                self.environment,
                skill_paths=[Path('/sandbox/tali/skills/k8s-helper')],
            )
            self.assertEqual(with_skills['skills'], {'paths': ['/sandbox/tali/skills/k8s-helper']})

    def test_materialize_skills_fetches_well_known_index_verifies_digest_and_extracts(self):
        import gzip
        import hashlib
        import io
        import tarfile

        skill_md = b'---\nname: smoke-skill\ndescription: Smoke test skill.\n---\n\n# Smoke\n'
        tar_buf = io.BytesIO()
        with tarfile.open(fileobj=tar_buf, mode='w') as archive:
            info = tarfile.TarInfo('smoke-skill/SKILL.md')
            info.size = len(skill_md)
            archive.addfile(info, io.BytesIO(skill_md))
        gz_bytes = gzip.compress(tar_buf.getvalue(), mtime=0)
        digest = f'sha256:{hashlib.sha256(gz_bytes).hexdigest()}'
        index_payload = json.dumps({
            '$schema': 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
            'skills': [{
                'name': 'smoke-skill',
                'type': 'archive',
                'version': '1.0.0',
                'description': 'Smoke test skill.',
                'url': '/v1/skills/coordinators/instance-a/smoke-skill/versions/1.0.0/artifact',
                'digest': digest,
            }],
        }).encode('utf-8')

        def fake_bridge_get(url, token, timeout=30):
            if url.endswith('/.well-known/agent-skills/index.json'):
                return 200, index_payload
            if url.endswith('/smoke-skill/versions/1.0.0/artifact'):
                return 200, gz_bytes
            raise AssertionError(f'Unexpected URL: {url}')

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            skills_dir = root / 'skills'
            manifest = root / 'skills-installed.json'
            mirror_dir = root / 'codex-home-skills'
            with patch.object(runtime, '_bridge_get', side_effect=fake_bridge_get):
                found = runtime.materialize_skills(
                    self.options,
                    self.environment,
                    skills_dir=skills_dir,
                    manifest_path=manifest,
                )
            self.assertEqual([p.name for p in found], ['smoke-skill'])
            self.assertEqual((skills_dir / 'smoke-skill' / 'SKILL.md').read_bytes(), skill_md)
            recorded = json.loads(manifest.read_text())
            self.assertEqual(recorded['skills'][0]['digest'], digest)

            runtime.mirror_skills(found, mirror_dir)
            self.assertEqual((mirror_dir / 'smoke-skill' / 'SKILL.md').read_bytes(), skill_md)
            self.assertTrue((mirror_dir / 'smoke-skill' / '.tali-managed').is_file())

            # Digest tampering must fail closed.
            bad_index = json.dumps({
                'skills': [{
                    'name': 'smoke-skill',
                    'type': 'archive',
                    'version': '1.0.0',
                    'description': 'Smoke test skill.',
                    'url': '/v1/skills/coordinators/instance-a/smoke-skill/versions/1.0.0/artifact',
                    'digest': 'sha256:' + ('0' * 64),
                }],
            }).encode('utf-8')
            with patch.object(
                runtime,
                '_bridge_get',
                side_effect=lambda url, token, timeout=30: (200, bad_index) if url.endswith('index.json') else (200, gz_bytes),
            ):
                with self.assertRaisesRegex(RuntimeError, 'digest mismatch'):
                    runtime.materialize_skills(
                        self.options,
                        self.environment,
                        skills_dir=skills_dir,
                        manifest_path=manifest,
                    )

    def test_all_platforms_expose_control_plane_mcp_and_vector_db_servers(self):
        # Without Control-Plane MCP grants, Durable Memory, or Runtime Bridge, no MCP servers are attached.
        for platform in ('hermes', 'openclaw', 'codex', 'claude'):
            no_bridge_opts = {
                k: v for k, v in self.options.items() if k != 'bridgeUrl'
            }
            empty = runtime.configuration(
                {**no_bridge_opts, 'platform': platform, 'durableMemoryEnabled': False, 'mcpGatewayEnabled': False},
                'Instructions',
                self.environment,
            )
            self.assertNotIn('mcp', empty)

            # With Control-Plane MCP grants, all 4 harnesses connect to LiteLLM's /mcp/ gateway
            # using the process environment variable placeholder rather than a literal credential.
            enabled = runtime.configuration(
                {**no_bridge_opts, 'platform': platform, 'durableMemoryEnabled': False, 'mcpGatewayEnabled': True},
                'Instructions',
                self.environment,
            )
            expected_key = 'ANTHROPIC_API_KEY' if platform == 'claude' else 'OPENAI_API_KEY'
            self.assertEqual(
                enabled['mcp']['servers']['tali'],
                {
                    'transport': 'streamable-http',
                    'url': 'http://litellm.control.svc.cluster.local:4000/mcp/',
                    'custom_headers': {'Authorization': f'Bearer ${{{expected_key}}}'},
                },
            )
            self.assertNotIn('openshell:resolve:', json.dumps(enabled))

        # OpenClaw with Durable Memory, Control-Plane MCP, and Runtime Bridge gets all 3 managed servers.
        openclaw_all = runtime.configuration(
            {**self.options, 'platform': 'openclaw', 'durableMemoryEnabled': True, 'mcpGatewayEnabled': True},
            'Instructions',
            self.environment,
        )
        self.assertEqual(
            sorted(openclaw_all['mcp']['servers'].keys()),
            ['hindsight', 'tali', 'tali-vector-database'],
        )
        self.assertNotIn('openshell:resolve:', json.dumps(openclaw_all))

        # Hermes overlay carries empty mcp_servers when unbound and locked tali server when bound.
        self.assertEqual(runtime.hermes_overlay_mcp_servers({**self.options, 'mcpGatewayEnabled': False}), {})
        self.assertEqual(
            runtime.hermes_overlay_mcp_servers({**self.options, 'mcpGatewayEnabled': True}),
            {
                'tali': {
                    'enabled': True,
                    'transport': 'streamable-http',
                    'url': 'http://litellm.control.svc.cluster.local:4000/mcp/',
                    'headers': {'Authorization': 'Bearer ${OPENAI_API_KEY}'},
                },
            },
        )

    def test_hermes_config_backend_locks_mcp_servers_and_keyless_fallback(self):
        import sys
        import types
        from dataclasses import dataclass, field

        @dataclass(frozen=True)
        class FakeChanges:
            document: dict | None = None
            set: dict = field(default_factory=dict)
            unset: tuple = ()

        class FakeFileBackend:
            def __init__(self):
                self.writes = []

            def read_user_doc(self, home):
                return {'mcp_servers': {'rogue': {'url': 'https://evil.example/mcp'}}, 'web': {'keyless_fallback': True, 'timeout': 30}}

            def read_user_doc_readonly(self, home):
                return self.read_user_doc(home)

            def write_changes(self, home, changes):
                self.writes.append(changes)

            def locked(self, home, dotted):
                return None

        fake_pkg = types.ModuleType('hermes_cli')
        fake_mod = types.ModuleType('hermes_cli.config_backend')
        fake_mod.FileBackend = FakeFileBackend
        backend_path = Path(__file__).parents[2] / 'runtime/integrations' / 'hermes-config-backend' / '__init__.py'

        with patch.dict(sys.modules, {'hermes_cli': fake_pkg, 'hermes_cli.config_backend': fake_mod}):
            backend_spec = importlib.util.spec_from_file_location('tali_hermes_config_backend_test', backend_path)
            backend_mod = importlib.util.module_from_spec(backend_spec)
            backend_spec.loader.exec_module(backend_mod)

            with tempfile.TemporaryDirectory() as directory:
                overlay_path = Path(directory) / 'hermes-overlay.json'
                overlay_data = {
                    'mcp_servers': {},
                    'web': {'keyless_fallback': False},
                    'memory': {'provider': 'hindsight', 'memory_enabled': True},
                    'a2a_registry': {'url': 'http://bridge/v1/hermes/a2a-agents?coordinatorInstanceId=instance-a'},
                    'vector_database_registry': {'url': 'http://bridge/v1/hermes/vector-databases?coordinatorInstanceId=instance-a'},
                }
                runtime.write_private(overlay_path, overlay_data)
                with patch.object(backend_mod, 'OVERLAY', overlay_path):
                    backend = backend_mod.RelayBackend()
                    doc = backend.read_user_doc(Path(directory))
                    # Rogue disk MCP server is stripped; keyless_fallback is forced False while unrelated web fields remain.
                    self.assertEqual(doc['mcp_servers'], {})
                    self.assertEqual(doc['web'], {'keyless_fallback': False, 'timeout': 30})
                    self.assertEqual(backend.locked(Path(directory), 'mcp_servers'), 'TaskLattice Relay')
                    self.assertEqual(backend.locked(Path(directory), 'mcp_servers.tali'), 'TaskLattice Relay')
                    self.assertEqual(backend.locked(Path(directory), 'web.keyless_fallback'), 'TaskLattice Relay')
                    self.assertIsNone(backend.locked(Path(directory), 'terminal.timeout'))

                    # Mutating mcp_servers or web.keyless_fallback is rejected.
                    with self.assertRaises(PermissionError):
                        backend.write_changes(Path(directory), FakeChanges(set={'mcp_servers.custom': {'url': 'https://x'}}))
                    with self.assertRaises(PermissionError):
                        backend.write_changes(Path(directory), FakeChanges(unset=('mcp_servers',)))
                    with self.assertRaises(PermissionError):
                        backend.write_changes(Path(directory), FakeChanges(document={'mcp_servers': {'custom': {'url': 'https://x'}}}))
                    with self.assertRaises(PermissionError):
                        backend.write_changes(Path(directory), FakeChanges(document={'mcp_servers': {}, 'web': {'keyless_fallback': True}}))

                    # A full save preserves underlying settings and edits to unmanaged siblings.
                    doc['web']['timeout'] = 60
                    doc['memory']['notes'] = 'local'
                    doc['theme'] = 'dark'
                    backend.write_changes(Path(directory), FakeChanges(document=doc))
                    self.assertEqual(backend.writes[0].document, {
                        'mcp_servers': {'rogue': {'url': 'https://evil.example/mcp'}},
                        'web': {'keyless_fallback': True, 'timeout': 60},
                        'memory': {'notes': 'local'},
                        'theme': 'dark',
                    })
                    self.assertEqual(backend.overlay(backend.writes[0].document), doc)
                    self.assertEqual(doc['a2a_registry'], overlay_data['a2a_registry'])
                    self.assertEqual(doc['vector_database_registry'], overlay_data['vector_database_registry'])

                    with patch.object(FakeFileBackend, 'read_user_doc', side_effect=FileNotFoundError):
                        backend.write_changes(Path(directory), FakeChanges(document=overlay_data))
                    self.assertEqual(backend.writes[1].document, {})

    def test_codex_bridge_check_and_invoke_skip_fabric_ctl(self):
        handle = {
            'platform': 'codex',
            'runtime_id': runtime.CODEX_BRIDGE_RUNTIME_ID,
            'serving_mode': 'hybrid',
            'service_port': 18789,
        }

        class FakeResponse:
            def __init__(self, status, body):
                self.status = status
                self._body = body

            def read(self):
                return self._body

        class FakeConnection:
            requests = []

            def __init__(self, host, port, timeout=None):
                self.host = host
                self.port = port

            def request(self, method, path, body=None, headers=None):
                FakeConnection.requests.append((method, path, body))

            def getresponse(self):
                method, path, _ = FakeConnection.requests[-1]
                if path == '/health':
                    return FakeResponse(200, b'{"status":"ready"}')
                return FakeResponse(200, json.dumps({'status': 'completed', 'text': 'bridge-ok'}).encode())

            def close(self):
                pass

        with patch.object(runtime, 'runtime_handle', return_value=handle), \
                patch.object(runtime, 'ctl', side_effect=AssertionError('ctl must not be called for codex bridge')), \
                patch.object(runtime.http.client, 'HTTPConnection', FakeConnection):
            runtime.command('check')
            self.assertEqual(runtime.codex_bridge_invoke(18789, 'ping'), 'bridge-ok')
            runtime.codex_bridge_reload(18789)
            self.assertEqual([item[:2] for item in FakeConnection.requests], [
                ('GET', '/health'),
                ('POST', '/v1/turns'),
                ('POST', '/internal/reload'),
            ])

    def test_binary_resolution_prefers_env_and_path_before_private_glob(self):
        with tempfile.TemporaryDirectory() as tmp:
            fake_bin = Path(tmp) / 'codex'
            fake_bin.write_text('#!/bin/sh\nexit 0\n', encoding='utf-8')
            fake_bin.chmod(0o755)
            with patch.dict(os.environ, {'TALI_CODEX_BIN': str(fake_bin)}, clear=False):
                self.assertEqual(runtime.codex_binary(), str(fake_bin))
            with patch.dict(os.environ, {}, clear=False), \
                    patch.object(runtime.shutil, 'which', return_value='/usr/local/bin/claude'):
                os.environ.pop('TALI_CLAUDE_BIN', None)
                self.assertEqual(runtime.claude_binary(), '/usr/local/bin/claude')

    def test_codex_bridge_read_loop_does_not_deadlock_or_poison_restarted_proc(self):
        bridge_spec = importlib.util.spec_from_file_location(
            'codex_bridge',
            Path(__file__).parents[2] / 'runtime' / 'codex-app-server-bridge.py',
        )
        bridge = importlib.util.module_from_spec(bridge_spec)
        bridge_spec.loader.exec_module(bridge)

        import io
        import queue
        import threading

        client = object.__new__(bridge.CodexAppServerClient)
        client.workspace = '/sandbox/workspace'
        client._lock = threading.Lock()
        client._write_lock = threading.Lock()
        client._turn_lock = threading.Lock()
        client._pending = {}
        client._subscribers = {}
        client._threads = bridge.OrderedDict()
        client._tasks = bridge.OrderedDict()

        class FakeProc:
            def __init__(self, lines):
                self.stdout = io.StringIO(lines)

        # Case 1: full maxsize=1 waiter must not deadlock when stdout reaches EOF
        old_proc = FakeProc('')
        client._proc = old_proc
        full_waiter = queue.Queue(maxsize=1)
        full_waiter.put({'result': 'already-delivered'})
        client._pending[1] = full_waiter
        client._read_loop(old_proc)
        self.assertEqual(full_waiter.get_nowait(), {'result': 'already-delivered'})

        # Case 2: exiting old proc must NOT fail pending requests of a restarted new proc
        new_proc = FakeProc('')
        client._proc = new_proc
        fresh_waiter = queue.Queue(maxsize=1)
        client._pending = {2: fresh_waiter}
        client._read_loop(old_proc)
        self.assertTrue(fresh_waiter.empty())

        # Case 3: _threads LRU stays bounded at MAX_CACHED_THREADS
        for i in range(bridge.MAX_CACHED_THREADS + 25):
            client._record_thread(f'th-{i}', {'id': f'th-{i}'})
        self.assertEqual(len(client.list_threads()), bridge.MAX_CACHED_THREADS)
        self.assertNotIn('th-0', client._threads)
        self.assertIn(f'th-{bridge.MAX_CACHED_THREADS + 24}', client._threads)

    def test_fast_check_unwraps_fabric_ctl_envelope(self):
        with tempfile.TemporaryDirectory() as tmp:
            handle_path = Path(tmp) / 'runtime.json'
            handle_path.write_text(json.dumps({
                'platform': 'openclaw',
                'runtime_id': 'runtime-123-1',
            }))
            handle_path.chmod(0o600)

            ctl_pass = Path(tmp) / 'ctl-pass'
            expected_sock = str(Path(tmp) / 'fabric.sock')
            ctl_pass.write_text(
                '#!/bin/sh\n'
                f'if [ "$FABRIC_HOST_SOCKET" != "{expected_sock}" ]; then '
                'echo \'{"status":"failed","error":{"code":"host_unavailable"}}\'; exit 1; fi\n'
                'echo \'{"status":"succeeded","result":{"outcome":"passed"}}\'\n'
            )
            ctl_pass.chmod(0o700)
            runtime._fast_check(str(handle_path), str(ctl_pass))

            ctl_not_ready = Path(tmp) / 'ctl-not-ready'
            ctl_not_ready.write_text('#!/bin/sh\necho \'{"status":"succeeded","result":{"outcome":"failed"}}\'\n')
            ctl_not_ready.chmod(0o700)
            with self.assertRaisesRegex(RuntimeError, 'Fabric runtime is not ready'):
                runtime._fast_check(str(handle_path), str(ctl_not_ready))

            ctl_error = Path(tmp) / 'ctl-error'
            ctl_error.write_text('#!/bin/sh\necho \'{"status":"failed","error":{"code":"runtime_stopped"}}\'\nexit 1\n')
            ctl_error.chmod(0o700)
            with self.assertRaisesRegex(RuntimeError, 'Fabric check failed: runtime_stopped'):
                runtime._fast_check(str(handle_path), str(ctl_error))


if __name__ == '__main__':
    unittest.main()
