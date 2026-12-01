"""Validate the RC runtime boundary without model calls or runtime downloads."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import tomllib
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('runtime', Path(__file__).parents[1] / 'fabric-runtime.py')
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
        self.assertNotIn('mcp_servers', native)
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
        self.assertEqual(launch['baseUrl'], 'http://litellm.control.svc.cluster.local:4000')
        self.assertIsNone(mcp_json)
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


if __name__ == '__main__':
    unittest.main()
