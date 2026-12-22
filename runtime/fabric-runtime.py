#!/usr/bin/env python3
"""Relay's process boundary for the pinned public fabric-agent-ctl protocol."""
from __future__ import annotations

import os
import sys

# Fast zero-heavy-import path for frequent `tali-fabric check` readiness probes.
def _fast_check(
    handle_path: str = '/sandbox/.tali/runtime.json',
    ctl_bin: str = '/opt/fabric/bin/fabric-agent-ctl',
) -> None:
    import http.client
    import json
    import re
    import stat
    import subprocess

    meta = os.lstat(handle_path)
    if not stat.S_ISREG(meta.st_mode) or meta.st_uid != os.geteuid() or meta.st_mode & 0o077:
        raise ValueError('Unsafe Fabric runtime handle')
    with open(handle_path, 'r', encoding='utf-8') as f:
        handle = json.load(f)
    if (
        not isinstance(handle, dict)
        or handle.get('platform') not in ('hermes', 'codex', 'claude', 'openclaw')
        or not isinstance(handle.get('runtime_id'), str)
        or not re.fullmatch(r'[a-zA-Z0-9_.-]+', handle['runtime_id'])
    ):
        raise ValueError('Invalid Fabric runtime handle')
    if handle['runtime_id'] != 'codex-app-server-bridge':
        env = {
            **os.environ,
            'FABRIC_HOST_SOCKET': os.path.join(os.path.dirname(handle_path), 'fabric.sock'),
        }
        proc = subprocess.run(
            [ctl_bin, 'check', '--agent', 'main', '--runtime-id', handle['runtime_id'], '--ready'],
            capture_output=True, text=True, timeout=15, env=env,
        )
        try:
            envelope = json.loads(proc.stdout)
        except ValueError as err:
            raise RuntimeError('Fabric returned an invalid envelope') from err
        if proc.returncode != 0 or not isinstance(envelope, dict) or envelope.get('status') != 'succeeded':
            detail = envelope.get('error') if isinstance(envelope, dict) else None
            code = detail.get('code', 'unknown') if isinstance(detail, dict) else 'unknown'
            raise RuntimeError(f'Fabric check failed: {code}')
        result = envelope.get('result')
        if not isinstance(result, dict) or result.get('outcome') != 'passed':
            raise RuntimeError('Fabric runtime is not ready')
    if handle.get('serving_mode') in ('service', 'hybrid'):
        conn = http.client.HTTPConnection('127.0.0.1', int(handle.get('service_port', 18789)), timeout=5)
        try:
            conn.request('GET', '/health')
            resp = conn.getresponse()
            resp.read()
            if resp.status != 200:
                raise RuntimeError(f'Codex service bridge unhealthy: HTTP {resp.status}')
        finally:
            conn.close()


if __name__ == '__main__' and len(sys.argv) == 2 and sys.argv[1] == 'check':
    import subprocess as _subprocess
    try:
        _fast_check()
        sys.exit(0)
    except (ValueError, KeyError, OSError, RuntimeError, _subprocess.SubprocessError) as _err:
        sys.exit(f'TaskLattice Fabric runtime failed: {_err}')

import base64
from datetime import datetime, timezone
import hashlib
import http.client
import io
import json
from pathlib import Path
import re
import secrets
import shutil
import signal
import stat
import subprocess
import tarfile
import threading
import time
import urllib.error
from urllib.parse import quote, urljoin, urlsplit, urlunsplit
import urllib.request

CTL = '/opt/fabric/bin/fabric-agent-ctl'
ROOT = Path('/sandbox')
STATE = ROOT / '.tali'
HANDLE = STATE / 'runtime.json'
SERVE_OPTIONS = STATE / 'serve-options.json'
ARTIFACTS = ROOT / 'artifacts'
SKILLS_DIR = ROOT / 'tali' / 'skills'
SKILLS_MANIFEST = STATE / 'skills-installed.json'
PLATFORMS = ('hermes', 'codex', 'claude', 'openclaw')
SERVING_MODES = ('interactive', 'service', 'hybrid')
CODEX_BRIDGE_RUNTIME_ID = 'codex-app-server-bridge'
REFERENCE = re.compile(r'openshell:resolve:env:(?:v[0-9]{1,20}|s[a-f0-9]{64})_(?:OPENAI_API_KEY|ANTHROPIC_API_KEY|TALI_PROJECT_RUNTIME_BRIDGE_TOKEN)')
SKILL_SLUG = re.compile(r'^[a-z0-9]+(?:-[a-z0-9]+)*$')
SKILL_DIGEST = re.compile(r'^sha256:[a-f0-9]{64}$')
MAX_SKILL_FILES = 500
MAX_SKILL_FILE_BYTES = 5 * 1024 * 1024
MAX_SKILL_UNPACKED_BYTES = 50 * 1024 * 1024
MAX_SKILL_ARCHIVE_BYTES = 10 * 1024 * 1024


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, 'Redirects are disabled for Runtime Bridge requests', headers, fp)


_BRIDGE_OPENER = urllib.request.build_opener(_NoRedirectHandler())
_STDOUT_LOCK = threading.Lock()
_INITIAL_TAIL_MAX_BYTES = 16 * 1024


def _log(level: str, component: str, message: str) -> None:
    ts = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'
    with _STDOUT_LOCK:
        sys.stdout.write(f'{ts} {level} [{component}] {message}\n')
        sys.stdout.flush()


def _emit_forwarded_line(label: str, line: str) -> None:
    cleaned = line.rstrip('\r\n')
    if not cleaned:
        return
    with _STDOUT_LOCK:
        sys.stdout.write(f'[{label}] {cleaned}\n')
        sys.stdout.flush()


def _start_log_forwarder(targets: list[tuple[str, Path]], stop_event: threading.Event) -> threading.Thread:
    """Tail harness log files to container stdout so `kubectl logs` shows business logs."""

    def _run() -> None:
        handles: dict[Path, tuple[int, int, io.TextIOWrapper]] = {}
        try:
            while not stop_event.is_set():
                for label, path in targets:
                    try:
                        st = path.stat()
                    except OSError:
                        continue
                    current = handles.get(path)
                    if current is None or current[0] != st.st_ino or st.st_size < current[1]:
                        if current is not None:
                            try:
                                current[2].close()
                            except OSError:
                                pass
                        try:
                            fh = path.open('r', encoding='utf-8', errors='replace')
                            if current is None and st.st_size > _INITIAL_TAIL_MAX_BYTES:
                                fh.seek(st.st_size - _INITIAL_TAIL_MAX_BYTES)
                                fh.readline()  # align to next full line
                            handles[path] = (st.st_ino, fh.tell(), fh)
                        except OSError:
                            continue
                    inode, _offset, fh = handles[path]
                    try:
                        while True:
                            line = fh.readline()
                            if not line:
                                break
                            _emit_forwarded_line(label, line)
                        handles[path] = (inode, fh.tell(), fh)
                    except OSError:
                        pass
                stop_event.wait(0.5)
        finally:
            for _inode, _offset, fh in handles.values():
                try:
                    fh.close()
                except OSError:
                    pass

    thread = threading.Thread(target=_run, name='tali-log-forwarder', daemon=True)
    thread.start()
    return thread


def private_directory(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    metadata = path.lstat()
    if not stat.S_ISDIR(metadata.st_mode) or metadata.st_uid != os.geteuid():
        raise ValueError('Unsafe Fabric state directory')
    path.chmod(0o700)


def write_private_text(path, text):
    temporary = path.with_name(f'.{path.name}.{os.getpid()}.{secrets.token_hex(6)}')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(text)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def write_private(path, value):
    write_private_text(path, json.dumps(value) + '\n')


def _safe_toml_key(value):
    cleaned = re.sub(r'[^a-zA-Z0-9_-]+', '_', str(value or '').strip()).strip('_')
    return cleaned or 'mcp_server'


def codex_tui_config(options, environment=None, bound_mcp_servers=None):
    env = environment or {}
    route = endpoint(options['endpoint'])
    lines = [
        'model_provider = "tali"',
        f"model = {json.dumps(options['model'])}",
        'approval_policy = "never"',
        'sandbox_mode = "danger-full-access"',
        'check_for_update_on_startup = false',
        'model_instructions_file = "/sandbox/tali/AGENTS.md"',
        '',
        '[analytics]',
        'enabled = false',
        '',
        '[feedback]',
        'enabled = false',
        '',
        '[features]',
        'apps = false',
        'plugins = false',
        'plugin_sharing = false',
        '',
        '[model_providers.tali]',
        'name = "tali"',
        f'base_url = {json.dumps(route)}',
        'env_key = "OPENAI_API_KEY"',
        'wire_api = "responses"',
        '',
        '[projects."/sandbox/workspace"]',
        'trust_level = "trusted"',
    ]
    if options.get('durableMemoryEnabled'):
        lines += [
            '',
            '[mcp_servers.hindsight]',
            'command = "/usr/local/bin/node"',
            'args = ["/opt/tali/hindsight/node_modules/@vectorize-io/hindsight-coding-agents/dist/mcp-server.js"]',
            '',
            '[mcp_servers.hindsight.env]',
            'HINDSIGHT_CONFIG = "/sandbox/.hindsight/coding-agent.json"',
            'HINDSIGHT_MCP_HARNESS = "codex"',
        ]
    for server in (bound_mcp_servers or []):
        key = _safe_toml_key(server.get('key') or server.get('alias') or server.get('id'))
        url = server.get('url')
        if not url:
            continue
        lines += [
            '',
            f'[mcp_servers.{key}]',
            f'url = {json.dumps(url)}',
            'bearer_token_env_var = "TALI_PROJECT_RUNTIME_BRIDGE_TOKEN"',
        ]
    if options.get('mcpGatewayEnabled') and not bound_mcp_servers:
        lines += [
            '',
            '[mcp_servers.tali]',
            f'url = {json.dumps(mcp_gateway_url(options["endpoint"]))}',
            'bearer_token_env_var = "OPENAI_API_KEY"',
        ]
    bridge = options.get('bridgeUrl')
    instance = options.get('instanceId')
    if bridge and instance:
        registry_url = f'{endpoint(bridge, True)}/v1/hermes/vector-databases?coordinatorInstanceId={instance}'
        lines += [
            '',
            '[mcp_servers.tali_vector_database]',
            'command = "/opt/fabric/bin/python"',
            'args = ["/usr/local/lib/tali/tali-vector-database-mcp/server.py"]',
            '',
            '[mcp_servers.tali_vector_database.env]',
            f'TALI_VECTOR_DB_REGISTRY_URL = {json.dumps(registry_url)}',
        ]
    return '\n'.join(lines) + '\n'


def codex_binary():
    override = os.environ.get('TALI_CODEX_BIN')
    if override and os.path.isfile(override) and os.access(override, os.X_OK):
        return override
    discovered = shutil.which('codex')
    if discovered:
        return discovered
    matches = sorted(Path('/opt/fabric/lib').glob('python*/site-packages/codex_cli_bin/bin/codex'))
    if matches:
        return str(matches[0])
    raise RuntimeError('Bundled Codex CLI binary not found')


def claude_binary():
    override = os.environ.get('TALI_CLAUDE_BIN')
    if override and os.path.isfile(override) and os.access(override, os.X_OK):
        return override
    discovered = shutil.which('claude')
    if discovered:
        return discovered
    matches = sorted(Path('/opt/fabric/lib').glob('python*/site-packages/claude_agent_sdk/_bundled/claude'))
    if matches:
        return str(matches[0])
    raise RuntimeError('Bundled Claude Code CLI binary not found')


def claude_model_env(model):
    return {
        'ANTHROPIC_MODEL': model,
        'ANTHROPIC_DEFAULT_HAIKU_MODEL': model,
        'ANTHROPIC_DEFAULT_SONNET_MODEL': model,
        'ANTHROPIC_DEFAULT_OPUS_MODEL': model,
        'ANTHROPIC_SMALL_FAST_MODEL': model,
        'CLAUDE_CODE_SUBAGENT_MODEL': model,
    }


def claude_tui_state(options, api_key_reference, environment=None, bound_mcp_servers=None):
    env = environment or {}
    route = endpoint(options['endpoint']).removesuffix('/v1')
    claude_json = {
        'hasCompletedOnboarding': True,
        'bypassPermissionsModeAccepted': True,
        'theme': 'dark',
        'customApiKeyResponses': {'approved': [api_key_reference[-20:]]},
        'projects': {'/sandbox/workspace': {'hasTrustDialogAccepted': True}},
    }
    settings_json = {
        'skipDangerousModePermissionPrompt': True,
        'env': claude_model_env(options['model']),
    }
    mcp_servers = {}
    if options.get('durableMemoryEnabled'):
        mcp_servers['hindsight'] = {
            'command': '/usr/local/bin/node',
            'args': ['/opt/tali/hindsight/node_modules/@vectorize-io/hindsight-coding-agents/dist/mcp-server.js'],
            'env': {
                'HINDSIGHT_CONFIG': '/sandbox/.hindsight/coding-agent.json',
                'HINDSIGHT_MCP_HARNESS': 'claude',
            },
        }
    for server in (bound_mcp_servers or []):
        key = str(server.get('key') or server.get('alias') or server.get('id') or '').strip()
        url = server.get('url')
        if key and url:
            mcp_servers[key] = {
                'type': 'http',
                'url': url,
                'headers': {'Authorization': 'Bearer ${TALI_PROJECT_RUNTIME_BRIDGE_TOKEN}'},
            }
    if options.get('mcpGatewayEnabled') and not bound_mcp_servers:
        mcp_servers['tali'] = {
            'type': 'http',
            'url': mcp_gateway_url(options['endpoint']),
            'headers': {'Authorization': f'Bearer {api_key_reference}'},
        }
    bridge = options.get('bridgeUrl')
    instance = options.get('instanceId')
    if bridge and instance:
        mcp_servers['tali-vector-database'] = {
            'command': '/opt/fabric/bin/python',
            'args': ['/usr/local/lib/tali/tali-vector-database-mcp/server.py'],
            'env': {
                'TALI_VECTOR_DB_REGISTRY_URL': f'{endpoint(bridge, True)}/v1/hermes/vector-databases?coordinatorInstanceId={instance}',
            },
        }
    mcp_json = {'mcpServers': mcp_servers} if mcp_servers else None
    launch = {
        'model': options['model'],
        'baseUrl': route,
        'durableMemoryEnabled': bool(options.get('durableMemoryEnabled')),
        'hasMcpConfig': mcp_json is not None,
    }
    return claude_json, settings_json, launch, mcp_json


def endpoint(value, bridge=False):
    if not isinstance(value, str) or re.search(r'[\s\\\x00-\x1f\x7f]', value):
        raise ValueError('Invalid runtime endpoint')
    url = urlsplit(value)
    if (url.scheme not in ('http', 'https') or not url.hostname or url.username
            or url.password or url.query or url.fragment):
        raise ValueError('Invalid runtime endpoint')
    _ = url.port
    if bridge and (url.scheme != 'http' or not url.hostname.endswith('.svc.cluster.local')
                   or url.path not in ('', '/')):
        raise ValueError('The Runtime Bridge must be an internal Service root')
    return value.rstrip('/')


def mcp_gateway_url(value):
    url = urlsplit(endpoint(value))
    return urlunsplit((url.scheme, url.netloc, '/mcp/', '', ''))


def fetch_bound_mcp_servers(options, environment, opener=urllib.request.urlopen):
    bridge = options.get('bridgeUrl')
    instance = options.get('instanceId')
    token = (environment or {}).get('TALI_PROJECT_RUNTIME_BRIDGE_TOKEN', '')
    if not bridge or not instance or not token:
        return []
    url = f'{endpoint(bridge, True)}/v1/mcp/coordinators/{quote(str(instance), safe="")}/servers'
    request = urllib.request.Request(
        url,
        headers={'Authorization': f'Bearer {token}', 'Accept': 'application/json'},
    )
    try:
        with opener(request, timeout=15) as response:
            payload = json.loads(response.read().decode('utf-8'))
        data = payload.get('data') if isinstance(payload, dict) else []
        return [item for item in (data or []) if isinstance(item, dict) and item.get('url')]
    except Exception:
        return []


def relay_mcp_servers_for_fabric(bound_mcp_servers):
    servers = {}
    for server in (bound_mcp_servers or []):
        key = str(server.get('key') or server.get('alias') or server.get('id') or '').strip()
        url = server.get('url')
        if not key or not url:
            continue
        servers[key] = {
            'transport': 'streamable-http',
            'url': url,
            'custom_headers': {'Authorization': 'Bearer ${TALI_PROJECT_RUNTIME_BRIDGE_TOKEN}'},
        }
    return servers


def control_plane_mcp_servers(options, bound_mcp_servers=None):
    if options.get('platform') not in PLATFORMS:
        return {}
    if bound_mcp_servers:
        return relay_mcp_servers_for_fabric(bound_mcp_servers)
    if not options.get('mcpGatewayEnabled'):
        return {}
    key_var = 'ANTHROPIC_API_KEY' if options.get('platform') == 'claude' else 'OPENAI_API_KEY'
    return {
        'tali': {
            'transport': 'streamable-http',
            'url': mcp_gateway_url(options['endpoint']),
            'custom_headers': {'Authorization': f'Bearer ${{{key_var}}}'},
        },
    }


def vector_database_mcp_servers(options, environment):
    platform = options.get('platform')
    bridge = options.get('bridgeUrl')
    instance = options.get('instanceId')
    token = (environment or {}).get('TALI_PROJECT_RUNTIME_BRIDGE_TOKEN', '')
    if platform == 'hermes' or platform not in PLATFORMS or not bridge or not instance or not token:
        return {}
    return {
        'tali-vector-database': {
            'transport': 'stdio',
            'url': '/opt/fabric/bin/python',
            'args': ['/usr/local/lib/tali/tali-vector-database-mcp/server.py'],
            'env': {
                'TALI_VECTOR_DB_REGISTRY_URL': f'{endpoint(bridge, True)}/v1/hermes/vector-databases?coordinatorInstanceId={instance}',
            },
        },
    }


def hermes_overlay_mcp_servers(options, bound_mcp_servers=None):
    if bound_mcp_servers:
        servers = {}
        for server in bound_mcp_servers:
            key = str(server.get('key') or server.get('alias') or server.get('id') or '').strip()
            url = server.get('url')
            if not key or not url:
                continue
            servers[key] = {
                'enabled': True,
                'transport': 'streamable-http',
                'url': url,
                'headers': {'Authorization': 'Bearer ${TALI_PROJECT_RUNTIME_BRIDGE_TOKEN}'},
            }
        return servers
    if not options.get('mcpGatewayEnabled'):
        return {}
    return {
        'tali': {
            'enabled': True,
            'transport': 'streamable-http',
            'url': mcp_gateway_url(options['endpoint']),
            'headers': {'Authorization': 'Bearer ${OPENAI_API_KEY}'},
        },
    }


def _safe_skill_member_path(skill_name, raw_name):
    cleaned = raw_name.replace('\\', '/').lstrip('./')
    if not cleaned or cleaned.startswith('/') or '\x00' in cleaned:
        raise ValueError(f'Unsafe path in Skill archive: {raw_name}')
    parts = [part for part in cleaned.split('/') if part]
    if any(part in ('.', '..') for part in parts):
        raise ValueError(f'Path traversal detected in Skill archive: {raw_name}')
    if parts and parts[0] == skill_name:
        parts = parts[1:]
    if not parts or parts[-1] == '.DS_Store':
        return None
    return Path(*parts)


def extract_skill_bundle(skill_name, entry_type, data, destination_root):
    if not SKILL_SLUG.fullmatch(skill_name):
        raise ValueError(f'Invalid Skill name: {skill_name}')
    if len(data) > MAX_SKILL_ARCHIVE_BYTES:
        raise ValueError(f'Skill {skill_name} exceeds archive size limit')
    target_dir = destination_root / skill_name
    staging_dir = destination_root / f'.{skill_name}.{os.getpid()}.{secrets.token_hex(6)}'
    staging_dir.mkdir(mode=0o700, parents=True, exist_ok=False)
    try:
        if entry_type == 'skill-md':
            if len(data) > MAX_SKILL_FILE_BYTES:
                raise ValueError(f'Skill {skill_name} SKILL.md exceeds file size limit')
            (staging_dir / 'SKILL.md').write_bytes(data)
        elif entry_type == 'archive':
            file_count = 0
            unpacked_bytes = 0
            with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
                for member in archive.getmembers():
                    if member.isdir():
                        continue
                    if not member.isfile() or member.issym() or member.islnk():
                        raise ValueError(f'Unsupported tar entry in Skill {skill_name}: {member.name}')
                    rel_path = _safe_skill_member_path(skill_name, member.name)
                    if rel_path is None:
                        continue
                    file_count += 1
                    if file_count > MAX_SKILL_FILES:
                        raise ValueError(f'Skill {skill_name} exceeds file count limit')
                    if member.size > MAX_SKILL_FILE_BYTES:
                        raise ValueError(f'Skill {skill_name} file exceeds size limit: {member.name}')
                    unpacked_bytes += member.size
                    if unpacked_bytes > MAX_SKILL_UNPACKED_BYTES:
                        raise ValueError(f'Skill {skill_name} exceeds unpacked size limit')
                    extracted = archive.extractfile(member)
                    if extracted is None:
                        raise ValueError(f'Unable to read member in Skill {skill_name}: {member.name}')
                    out_path = staging_dir / rel_path
                    out_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                    out_path.write_bytes(extracted.read())
        else:
            raise ValueError(f'Unsupported Skill artifact type: {entry_type}')
        if not (staging_dir / 'SKILL.md').is_file():
            raise ValueError(f'Skill {skill_name} is missing SKILL.md')
        if target_dir.exists():
            shutil.rmtree(target_dir)
        os.replace(staging_dir, target_dir)
        return target_dir
    finally:
        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)


def _bridge_get(url, token, timeout=30):
    request = urllib.request.Request(
        url,
        headers={'Authorization': f'Bearer {token}', 'Accept': '*/*'},
        method='GET',
    )
    with _BRIDGE_OPENER.open(request, timeout=timeout) as response:
        return response.status, response.read()


def discover_materialized_skills(skills_dir=None):
    root = skills_dir or SKILLS_DIR
    if not root.is_dir():
        return []
    found = []
    for child in sorted(root.iterdir(), key=lambda p: p.name):
        if child.name.startswith('.') or not child.is_dir() or child.is_symlink():
            continue
        if SKILL_SLUG.fullmatch(child.name) and (child / 'SKILL.md').is_file():
            found.append(child)
    return found


def materialize_skills(options, environment, skills_dir=None, manifest_path=None):
    root = skills_dir or SKILLS_DIR
    manifest = manifest_path or SKILLS_MANIFEST
    private_directory(root)
    bridge = options.get('bridgeUrl')
    instance = options.get('instanceId')
    if not bridge or not instance:
        return discover_materialized_skills(root)
    bridge = endpoint(bridge, True)
    token = environment.get('TALI_PROJECT_RUNTIME_BRIDGE_TOKEN', '')
    if not REFERENCE.fullmatch(token) or not token.endswith('_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN'):
        raise ValueError('Runtime Bridge requires an endpoint-bound reference')

    index_url = f'{bridge}/v1/skills/coordinators/{instance}/.well-known/agent-skills/index.json'
    try:
        status, body = _bridge_get(index_url, token, timeout=15)
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return discover_materialized_skills(root)
        raise RuntimeError(f'Failed to fetch Skill discovery index: HTTP {exc.code}') from exc
    if status != 200:
        raise RuntimeError(f'Failed to fetch Skill discovery index: HTTP {status}')
    try:
        payload = json.loads(body.decode('utf-8'))
    except ValueError as exc:
        raise RuntimeError('Skill discovery index returned invalid JSON') from exc
    entries = payload.get('skills') if isinstance(payload, dict) else None
    if not isinstance(entries, list):
        return discover_materialized_skills(root)

    bridge_origin = urlsplit(bridge)
    expected_names = set()
    installed_records = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError('Invalid Skill discovery entry')
        name = entry.get('name', '')
        digest = entry.get('digest', '')
        entry_type = entry.get('type', 'archive')
        raw_url = entry.get('url', '')
        version = entry.get('version') or '1.0.0'
        if not isinstance(name, str) or not SKILL_SLUG.fullmatch(name):
            raise ValueError(f'Invalid Skill name in discovery index: {name}')
        if not isinstance(digest, str) or not SKILL_DIGEST.fullmatch(digest):
            raise ValueError(f'Invalid Skill digest in discovery index for {name}')
        if not isinstance(raw_url, str) or not raw_url:
            raise ValueError(f'Missing Skill artifact URL for {name}')
        artifact_url = urljoin(f'{bridge}/', raw_url)
        parsed_artifact = urlsplit(artifact_url)
        if (parsed_artifact.scheme != bridge_origin.scheme
                or parsed_artifact.netloc != bridge_origin.netloc):
            raise ValueError(f'Skill artifact URL for {name} escapes Runtime Bridge origin')
        art_status, data = _bridge_get(artifact_url, token, timeout=30)
        if art_status != 200:
            raise RuntimeError(f'Failed to download Skill {name}: HTTP {art_status}')
        actual_digest = f'sha256:{hashlib.sha256(data).hexdigest()}'
        if actual_digest != digest:
            raise RuntimeError(f'Skill {name} digest mismatch: expected {digest}, got {actual_digest}')
        installed_dir = extract_skill_bundle(name, entry_type, data, root)
        expected_names.add(name)
        installed_records.append({
            'name': name,
            'version': str(version),
            'digest': digest,
            'path': str(installed_dir),
        })

    for child in list(root.iterdir()):
        if child.name.startswith('.'):
            continue
        if child.name not in expected_names:
            if child.is_dir() and not child.is_symlink():
                shutil.rmtree(child)
            else:
                child.unlink(missing_ok=True)

    write_private(manifest, {'skills': installed_records})
    return discover_materialized_skills(root)


def mirror_skills(skill_paths, target_dir):
    private_directory(target_dir)
    wanted = {path.name for path in skill_paths}
    for existing in list(target_dir.iterdir()):
        marker = existing / '.tali-managed'
        if existing.is_dir() and not existing.is_symlink() and marker.is_file() and existing.name not in wanted:
            shutil.rmtree(existing)
    for source in skill_paths:
        dest = target_dir / source.name
        if dest.exists() or dest.is_symlink():
            if dest.is_dir() and not dest.is_symlink():
                shutil.rmtree(dest)
            else:
                dest.unlink(missing_ok=True)
        shutil.copytree(source, dest)
        (dest / '.tali-managed').write_text('managed-by-tali-relay\n', encoding='utf-8')


def configuration(options, instructions, environment, skill_paths=(), bound_mcp_servers=None):
    platform = options['platform']
    if platform not in PLATFORMS:
        raise ValueError('Unsupported Agent platform')
    serving_mode = options.get('servingMode', 'interactive')
    if serving_mode not in SERVING_MODES:
        raise ValueError('Unsupported serving mode')
    if serving_mode != 'interactive' and platform != 'codex':
        raise ValueError(f'{platform} does not support {serving_mode} serving mode')
    model = options['model']
    if not isinstance(model, str) or not 1 <= len(model) <= 200 or re.search(r'[\x00-\x1f\x7f]', model):
        raise ValueError('Invalid model')
    if options.get('memory') and options['memory'].get('mode') != 'native':
        raise ValueError('Invalid Native Memory configuration')
    route = endpoint(options['endpoint'])
    key_env = 'ANTHROPIC_API_KEY' if platform == 'claude' else 'OPENAI_API_KEY'
    key = environment.get(key_env, '')
    if not REFERENCE.fullmatch(key) or not key.endswith(f'_{key_env}'):
        raise ValueError('Inference requires an endpoint-bound OpenShell reference')
    bridge = options.get('bridgeUrl')
    instance = options.get('instanceId')
    durable = options.get('durableMemoryEnabled', False)
    if bridge:
        bridge = endpoint(bridge, True)
        if not isinstance(instance, str) or not re.fullmatch(r'[a-zA-Z0-9_-]+', instance):
            raise ValueError('Invalid Instance identity')
        token = environment.get('TALI_PROJECT_RUNTIME_BRIDGE_TOKEN', '')
        if not REFERENCE.fullmatch(token) or not token.endswith('_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN'):
            raise ValueError('Runtime Bridge requires an endpoint-bound reference')
    elif durable:
        raise ValueError('Durable Memory requires an Instance-scoped Runtime Bridge')
    port = int(options['dashboardPort'])
    if not 1024 <= port <= 65425:
        raise ValueError('Invalid interface port')
    model_config = {'provider': 'openai', 'model': model, 'base_url': route, 'api_key_env': 'OPENAI_API_KEY'}
    settings = {}
    config = {
        'schema_version': 'fabric.agent/v1alpha1', 'metadata': {'name': 'main'},
        'harness': {'adapter_id': f'nvidia.fabric.{platform}', 'settings': settings},
        'environment': {'provider': 'local', 'workspace': '/sandbox/workspace'},
        'runtime': {'artifacts': str(ARTIFACTS), 'timeout_seconds': 300},
        'instructions': {'system': {'content': instructions, 'mode': 'replace'}},
        'models': {'default': model_config},
    }
    if platform in ('hermes', 'openclaw'):
        config['runtime']['keep_state'] = True
    if platform == 'hermes':
        upstream = 18791 if port == 18790 else 18790
        settings.update(sdk={'enabled': False}, interfaces={'dashboard': {'port': upstream}, 'terminal': {'port': upstream}, 'api': {'port': 8642}},
                        auxiliary={'background_review': {'enabled': False}})
        entries = {'tali-run-telemetry': {'enabled': True}}
        paths = ['/usr/local/lib/tali/hermes-run-telemetry']
        if bridge:
            for plugin in ('hermes-a2a-plugin', 'hermes-vector-database-plugin'):
                paths.append(f'/usr/local/lib/tali/{plugin}')
            entries.update({'tali-a2a': {'enabled': True}, 'tali-vector-database': {'enabled': True}})
        if durable:
            paths.append('/usr/local/lib/tali/hermes-hindsight')
            # Exclusive providers activate through memory.provider, not plugins.enabled.
        settings['plugins'] = {'external': {'paths': paths, 'entries': entries}}
    elif platform == 'codex':
        # A custom provider keeps the opaque credential bound to Relay's endpoint.
        model_config['provider'] = 'tali'
        # OpenShell owns the filesystem/network isolation boundary. Nested Codex
        # isolation would require kernel privileges the Sandbox deliberately lacks.
        settings.update(sandbox='danger-full-access', approval_mode='deny_all',
                        config_overrides={'check_for_update_on_startup': False})
    elif platform == 'claude':
        route_url = urlsplit(route)
        if route_url.scheme == 'http':
            settings['insecure_http_model_hosts'] = [route_url.hostname]
        model_config.update(provider='tali', api_key_env='ANTHROPIC_API_KEY')
        settings.update(permission_mode='bypassPermissions')
    elif platform == 'openclaw':
        model_config.update(api='openai-completions')
        public_origins = [endpoint(options['dashboardOrigin'])] if options.get('dashboardOrigin') else []
        settings.update(interfaces={
            'dashboard': {'enabled': True, 'port': port, 'public_origins': public_origins},
            'terminal': {'enabled': True},
        })
        if bridge:
            settings['plugins'] = {'external': {
                'paths': ['/usr/local/lib/tali/openclaw-a2a-plugin'],
                'entries': {'tali-a2a': {'enabled': True, 'config': {'bridgeUrl': bridge, 'instanceId': instance}}},
            }}
        if durable or bridge:
            settings['tools'] = {'toolSearch': False}
    mcp_servers = {}
    if durable and platform != 'hermes':
        mcp_servers['hindsight'] = {
            'transport': 'stdio', 'url': '/usr/local/bin/node',
            'args': ['/opt/tali/hindsight/node_modules/@vectorize-io/hindsight-coding-agents/dist/mcp-server.js'],
            'env': {'HINDSIGHT_CONFIG': '/sandbox/.hindsight/coding-agent.json', 'HINDSIGHT_MCP_HARNESS': platform},
        }
    mcp_servers.update(control_plane_mcp_servers(options, bound_mcp_servers))
    mcp_servers.update(vector_database_mcp_servers(options, environment))
    if mcp_servers:
        config['mcp'] = {'servers': mcp_servers}
    # Centralize Skill management in Relay:
    # - OpenClaw ships bundled skills enabled by default, so explicitly disable
    #   them via skills.bundled.enabled=False.
    # - Hermes defaults bundled skills to disabled in Fabric (supports_disable=False),
    #   so omit skills.bundled and pass only Relay-materialized directories.
    resolved_skills = [Path(path) for path in skill_paths]
    if platform == 'openclaw':
        skills_config = {'bundled': {'enabled': False}}
        if resolved_skills:
            skills_config['directories'] = [{'folder': str(resolved_skills[0].parent)}]
        config['skills'] = skills_config
    elif platform == 'hermes':
        if resolved_skills:
            config['skills'] = {'directories': [{'folder': str(resolved_skills[0].parent)}]}
    elif resolved_skills:
        config['skills'] = {'paths': [str(path) for path in resolved_skills]}
    return config


def ctl(arguments, payload=None, timeout=330):
    completed = subprocess.run([CTL, *arguments], input=json.dumps(payload) if payload is not None else None,
                               text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    try:
        response = json.loads(completed.stdout)
    except ValueError as error:
        raise RuntimeError('Fabric returned an invalid envelope') from error
    if completed.returncode or response.get('status') != 'succeeded':
        detail = response.get('error') or {}
        # Fabric's structured codes are safe diagnostics; native stderr can contain credentials.
        raise RuntimeError(f"Fabric {arguments[0]} failed: {detail.get('code', 'unknown')}")
    return response.get('result')


def runtime_handle():
    metadata = HANDLE.lstat()
    if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != os.geteuid() or metadata.st_mode & 0o077:
        raise ValueError('Unsafe Fabric runtime handle')
    result = json.loads(HANDLE.read_text())
    if result.get('platform') not in PLATFORMS or not re.fullmatch(r'[a-zA-Z0-9_.-]+', result['runtime_id']):
        raise ValueError('Invalid Fabric runtime handle')
    return result


def hermes_invoke(prompt):
    # Fabric owns lifecycle; Hermes's native API owns turns and native Memory.
    # Its embedded SDK deliberately sets skip_memory=True.
    token = (ARTIFACTS / '.fabric/state/nvidia.fabric.hermes/main/interfaces/api.token').read_text().strip()
    connection = http.client.HTTPConnection('127.0.0.1', 8642, timeout=300)
    try:
        connection.request('POST', '/v1/chat/completions', json.dumps({
            'messages': [{'role': 'user', 'content': prompt}], 'stream': False,
        }), {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
        response = connection.getresponse()
        data = response.read()
        if response.status != 200:
            raise RuntimeError(f'Hermes API returned HTTP {response.status}')
        result = json.loads(data)
        return result['choices'][0]['message']['content']
    finally:
        connection.close()


def codex_bridge_invoke(port, prompt):
    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=300)
    try:
        connection.request('POST', '/v1/turns', json.dumps({
            'prompt': prompt, 'stream': False,
        }), {'Content-Type': 'application/json'})
        response = connection.getresponse()
        data = response.read()
        if response.status != 200:
            raise RuntimeError(f'Codex bridge returned HTTP {response.status}')
        result = json.loads(data)
        if result.get('status') != 'completed':
            raise RuntimeError(result.get('error') or 'Codex bridge invocation failed')
        return result.get('text') or ''
    finally:
        connection.close()


def codex_bridge_reload(port):
    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=30)
    try:
        connection.request('POST', '/internal/reload', '{}', {'Content-Type': 'application/json'})
        response = connection.getresponse()
        response.read()
        if response.status != 200:
            raise RuntimeError(f'Codex bridge reload failed: HTTP {response.status}')
    finally:
        connection.close()


def sync_codex_tui_state(options, environment, skill_paths, bound_mcp_servers):
    codex_home = ARTIFACTS / '.fabric/codex/tui-home'
    private_directory(codex_home)
    write_private_text(
        codex_home / 'config.toml',
        codex_tui_config(options, environment, bound_mcp_servers=bound_mcp_servers),
    )
    mirror_skills(skill_paths, codex_home / 'skills')
    mirror_skills(skill_paths, ROOT / 'workspace' / '.agents' / 'skills')


def sync_claude_tui_state(options, environment, skill_paths, bound_mcp_servers, write_onboarding=False):
    claude_home = ARTIFACTS / '.fabric/claude/tui-home'
    private_directory(claude_home)
    claude_json, settings_json, launch, mcp_json = claude_tui_state(
        options,
        environment.get('ANTHROPIC_API_KEY', ''),
        environment,
        bound_mcp_servers=bound_mcp_servers,
    )
    if write_onboarding:
        write_private(claude_home / '.claude.json', claude_json)
    write_private(claude_home / 'settings.json', settings_json)
    write_private(claude_home / 'launch.json', launch)
    if mcp_json is not None:
        write_private(claude_home / 'mcp.json', mcp_json)
    elif (claude_home / 'mcp.json').exists():
        (claude_home / 'mcp.json').unlink()
    mirror_skills(skill_paths, claude_home / 'skills')
    mirror_skills(skill_paths, ROOT / 'workspace' / '.claude' / 'skills')


def reload_skills(options_path=None, handle_path=None, instructions_path=None):
    opt_file = options_path or SERVE_OPTIONS
    hdl_file = handle_path or HANDLE
    inst_file = instructions_path or (ROOT / 'tali/AGENTS.md')
    options = json.loads(opt_file.read_text(encoding='utf-8'))
    handle = runtime_handle() if handle_path is None else json.loads(hdl_file.read_text(encoding='utf-8'))
    platform = options['platform']
    skill_paths = materialize_skills(options, os.environ)
    bound_mcp_servers = fetch_bound_mcp_servers(options, os.environ)
    restarted = False
    if platform == 'codex':
        sync_codex_tui_state(options, os.environ, skill_paths, bound_mcp_servers)
        if handle.get('runtime_id') == CODEX_BRIDGE_RUNTIME_ID:
            codex_bridge_reload(int(handle.get('service_port', 18789)))
            restarted = True
    elif platform == 'claude':
        sync_claude_tui_state(options, os.environ, skill_paths, bound_mcp_servers, write_onboarding=False)
    elif platform in ('hermes', 'openclaw'):
        if platform == 'hermes':
            overlay_path = STATE / 'hermes-overlay.json'
            overlay = json.loads(overlay_path.read_text(encoding='utf-8')) if overlay_path.exists() else {}
            overlay['mcp_servers'] = hermes_overlay_mcp_servers(options, bound_mcp_servers)
            write_private(overlay_path, overlay)
        instructions = inst_file.read_text(encoding='utf-8')
        config = configuration(
            options,
            instructions,
            os.environ,
            skill_paths=skill_paths,
            bound_mcp_servers=bound_mcp_servers,
        )
        try:
            ctl(['stop', '--agent', 'main', '--runtime-id', handle['runtime_id']], timeout=30)
        except RuntimeError:
            pass
        result = ctl(['start', '--agent', 'main', '--config', '-'], config)
        write_private(hdl_file, {
            **handle,
            'runtime_id': result['runtime_id'],
        })
        restarted = True
    return {
        'status': 'reloaded',
        'platform': platform,
        'skills': [path.name for path in skill_paths],
        'mcp_servers': [s.get('key') or s.get('alias') or s.get('id') for s in bound_mcp_servers],
        'restarted': restarted,
    }


def _normalize_spiffe_socket(raw: str | None) -> str:
    value = (raw or '/run/spire/sockets/spire-agent.sock').strip()
    if value.startswith('unix://'):
        value = value[len('unix://'):]
    return value or '/run/spire/sockets/spire-agent.sock'


def _parse_spiffe_timestamp(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip()
    match = re.match(r'^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+\+0000\s+UTC$', cleaned)
    if match:
        return f'{match.group(1)}T{match.group(2)}Z'
    return cleaned


def fetch_spiffe_svid(audience: str = 'tali-runtime-bridge', include_token: bool = False) -> dict:
    socket_path = _normalize_spiffe_socket(os.environ.get('SPIFFE_ENDPOINT_SOCKET'))
    spire_bin = shutil.which('spire-agent') or '/usr/local/bin/spire-agent'
    if not os.path.exists(socket_path):
        return {
            'available': False,
            'socketMounted': False,
            'socketPath': socket_path,
            'error': f'SPIFFE Workload API socket not found at {socket_path}',
        }
    if not os.path.exists(spire_bin):
        return {
            'available': False,
            'socketMounted': True,
            'socketPath': socket_path,
            'error': 'spire-agent CLI not installed in container image',
        }
    import tempfile
    serial_number = None
    fingerprint_sha256 = None
    with tempfile.TemporaryDirectory(prefix='tali-svid-') as tmpdir:
        proc = subprocess.run(
            [spire_bin, 'api', 'fetch', 'x509', '-socketPath', socket_path, '-write', tmpdir],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode != 0:
            return {
                'available': False,
                'socketMounted': True,
                'socketPath': socket_path,
                'error': (proc.stderr or proc.stdout or 'Failed to fetch X.509-SVID').strip(),
            }
        stdout = proc.stdout or ''
        spiffe_id = None
        hint = None
        valid_after = None
        valid_until = None
        ca_valid_until = None
        for line in stdout.splitlines():
            if line.startswith('SPIFFE ID:'):
                spiffe_id = line.split(':', 1)[1].strip()
            elif line.startswith('Hint:'):
                hint = line.split(':', 1)[1].strip()
            elif line.startswith('SVID Valid After:'):
                valid_after = _parse_spiffe_timestamp(line.split(':', 1)[1])
            elif line.startswith('SVID Valid Until:'):
                valid_until = _parse_spiffe_timestamp(line.split(':', 1)[1])
            elif line.startswith('CA #1 Valid Until:'):
                ca_valid_until = _parse_spiffe_timestamp(line.split(':', 1)[1])

        cert_path = Path(tmpdir) / 'svid.0.pem'
        openssl_bin = shutil.which('openssl')
        if cert_path.is_file() and openssl_bin:
            info = subprocess.run(
                [openssl_bin, 'x509', '-in', str(cert_path), '-noout', '-serial', '-fingerprint', '-sha256'],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            if info.returncode == 0:
                for line in (info.stdout or '').splitlines():
                    if line.startswith('serial='):
                        serial_number = line.split('=', 1)[1].strip()
                    elif 'Fingerprint=' in line:
                        fingerprint_sha256 = line.split('=', 1)[1].strip()

    jwt_supported = False
    jwt_issuer = None
    jwt_exp = None
    jwt_token = None
    jwt_proc = subprocess.run(
        [spire_bin, 'api', 'fetch', 'jwt', '-audience', audience, '-socketPath', socket_path],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    if jwt_proc.returncode == 0:
        for line in (jwt_proc.stdout or '').splitlines():
            candidate = line.strip()
            if candidate.startswith('eyJ') and candidate.count('.') == 2:
                jwt_supported = True
                if include_token:
                    jwt_token = candidate
                try:
                    payload_b64 = candidate.split('.')[1]
                    payload_b64 += '=' * (-len(payload_b64) % 4)
                    claims = json.loads(base64.urlsafe_b64decode(payload_b64).decode('utf-8'))
                    jwt_issuer = claims.get('iss')
                    exp_val = claims.get('exp')
                    if isinstance(exp_val, (int, float)):
                        jwt_exp = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(exp_val))
                except Exception:
                    pass
                break

    result = {
        'available': bool(spiffe_id),
        'socketMounted': True,
        'socketPath': socket_path,
        'spiffeId': spiffe_id,
        'hint': hint,
        'validAfter': valid_after,
        'validUntil': valid_until,
        'caValidUntil': ca_valid_until,
        'serialNumber': serial_number,
        'fingerprintSha256': fingerprint_sha256,
        'jwtSupported': jwt_supported,
        'jwtAudience': audience,
        'jwtIssuer': jwt_issuer,
        'jwtValidUntil': jwt_exp,
    }
    if include_token and jwt_token:
        result['jwtToken'] = jwt_token
    return result


def command(action):
    if action == 'reload-skills':
        print(json.dumps(reload_skills()), flush=True)
        return
    if action == 'spiffe-svid':
        audience = 'tali-runtime-bridge'
        include_token = False
        extra = sys.argv[2:]
        i = 0
        while i < len(extra):
            if extra[i] == '--audience' and i + 1 < len(extra):
                audience = extra[i + 1]
                i += 2
            elif extra[i] == '--include-token':
                include_token = True
                i += 1
            else:
                i += 1
        print(json.dumps(fetch_spiffe_svid(audience=audience, include_token=include_token)), flush=True)
        return
    handle = runtime_handle()
    identity = ['--agent', 'main', '--runtime-id', handle['runtime_id']]
    if action == 'check':
        if handle.get('runtime_id') != CODEX_BRIDGE_RUNTIME_ID:
            result = ctl(['check', *identity, '--ready'], timeout=15)
            if result.get('outcome') != 'passed':
                raise RuntimeError('Fabric runtime is not ready')
        if handle.get('serving_mode') in ('service', 'hybrid'):
            port = int(handle.get('service_port', 18789))
            conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
            try:
                conn.request('GET', '/health')
                resp = conn.getresponse()
                resp.read()
                if resp.status != 200:
                    raise RuntimeError(f'Codex service bridge unhealthy: HTTP {resp.status}')
            finally:
                conn.close()
    elif action == 'terminal' and handle['platform'] == 'hermes':
        home = ARTIFACTS / '.fabric/state' / f"nvidia.fabric.{handle['platform']}" / 'main'
        os.execv('/opt/fabric/bin/python', ['/opt/fabric/bin/python', '-m', 'nemo_fabric_adapters.hermes.terminal',
                                          '--connection', str(home / 'interfaces/tui.json')])
    elif action == 'terminal' and handle['platform'] == 'openclaw':
        home = ARTIFACTS / '.fabric/state/nvidia.fabric.openclaw/main'
        os.execv('/opt/fabric/bin/python', ['/opt/fabric/bin/python', '-m', 'nemo_fabric_adapters.openclaw.terminal',
                                          '--connection', str(home / 'interfaces/gateway.json')])
    elif action == 'terminal' and handle['platform'] == 'codex':
        codex_home = ARTIFACTS / '.fabric/codex/tui-home'
        os.environ['CODEX_HOME'] = str(codex_home)
        os.chdir(str(ROOT / 'workspace'))
        binary = codex_binary()
        if sys.stdin.isatty():
            os.execv(binary, [binary, '-C', str(ROOT / 'workspace')])
        os.execv(binary, [binary, 'exec', '--skip-git-repo-check', '-C', str(ROOT / 'workspace'), '-'])
    elif action == 'terminal' and handle['platform'] == 'claude':
        claude_home = ARTIFACTS / '.fabric/claude/tui-home'
        launch = json.loads((claude_home / 'launch.json').read_text())
        instructions = (ROOT / 'tali/AGENTS.md').read_text()
        os.environ.update(
            CLAUDE_CONFIG_DIR=str(claude_home),
            ANTHROPIC_BASE_URL=launch['baseUrl'],
            ANTHROPIC_AUTH_TOKEN='',
            DISABLE_AUTOUPDATER='1',
            DISABLE_TELEMETRY='1',
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1',
            **claude_model_env(launch['model']),
        )
        os.chdir(str(ROOT / 'workspace'))
        binary = claude_binary()
        args = [binary, '--model', launch['model'], '--dangerously-skip-permissions',
                '--append-system-prompt', instructions]
        if launch.get('hasMcpConfig') or launch.get('durableMemoryEnabled'):
            args.extend(['--mcp-config', str(claude_home / 'mcp.json')])
        if sys.stdin.isatty():
            os.execv(binary, args)
        os.execv(binary, [binary, '-p', '--no-session-persistence', *args[1:]])
    elif action in ('invoke', 'terminal'):
        while True:
            try:
                prompt = input(f"{handle['platform'].title()} > ") if action == 'terminal' else ' '.join(sys.argv[2:]) or sys.stdin.read()
            except EOFError:
                return
            if not prompt.strip():
                if action == 'terminal': continue
                raise ValueError('A prompt is required')
            if handle['platform'] == 'hermes':
                print(hermes_invoke(prompt), flush=True)
                return
            if handle.get('runtime_id') == CODEX_BRIDGE_RUNTIME_ID:
                print(codex_bridge_invoke(int(handle.get('service_port', 18789)), prompt), flush=True)
                if action == 'invoke': return
                continue
            result = ctl(['invoke', *identity, '--input', '-'], prompt)
            if result.get('status') != 'succeeded':
                raise RuntimeError('Fabric invocation failed')
            output = result.get('output')
            print(output.get('response', json.dumps(output)) if isinstance(output, dict) else output, flush=True)
            if action == 'invoke': return
    else:
        raise ValueError('Unsupported Fabric action')


def serve(options):
    private_directory(STATE)
    write_private(SERVE_OPTIONS, options)
    private_directory(ARTIFACTS)
    private_directory(ROOT / 'workspace')
    private_directory(ROOT / 'tmp')
    os.environ.update(TMPDIR=str(ROOT / 'tmp'), ADAPTER_PYTHON='/opt/fabric/bin/python',
                      FABRIC_HOST_SOCKET=str(STATE / 'fabric.sock'), HERMES_CONFIG_BACKEND='tali')
    if options['platform'] == 'hermes':
        empty_bundled = STATE / 'empty-bundled-skills'
        private_directory(empty_bundled)
        os.environ['HERMES_BUNDLED_SKILLS'] = str(empty_bundled)
        empty_optional_mcps = STATE / 'empty-optional-mcps'
        private_directory(empty_optional_mcps)
        os.environ['HERMES_OPTIONAL_MCPS'] = str(empty_optional_mcps)
    telemetry = Path('/tmp/tali-run-telemetry.env')
    if telemetry.exists():
        key, value = telemetry.read_text().strip().split('=', 1)
        if key != 'TALI_RUN_TELEMETRY_ENDPOINT_B64': raise ValueError('Invalid telemetry environment')
        os.environ['TALI_RUN_TELEMETRY_ENDPOINT'] = endpoint(base64.b64decode(value, validate=True).decode())
    instructions = (ROOT / 'tali/AGENTS.md').read_text()
    skill_paths = materialize_skills(options, os.environ)
    bound_mcp_servers = fetch_bound_mcp_servers(options, os.environ)
    config = configuration(
        options,
        instructions,
        os.environ,
        skill_paths=skill_paths,
        bound_mcp_servers=bound_mcp_servers,
    )
    bridge = options.get('bridgeUrl')
    overlay = {}
    if options['platform'] == 'hermes':
        overlay['mcp_servers'] = hermes_overlay_mcp_servers(options, bound_mcp_servers)
        overlay['web'] = {'keyless_fallback': False}
    if bridge:
        token = os.environ['TALI_PROJECT_RUNTIME_BRIDGE_TOKEN']
        instance = options['instanceId']
        overlay.update(a2a_registry={'url': f'{bridge}/v1/hermes/a2a-agents?coordinatorInstanceId={instance}',
                                    'timeout': 10, 'auth': {'type': 'bearer', 'token': token}},
                       vector_database_registry={'url': f'{bridge}/v1/hermes/vector-databases?coordinatorInstanceId={instance}',
                                                 'timeout': 10, 'auth': {'type': 'bearer', 'token': token}})
        if options.get('durableMemoryEnabled'):
            os.environ.update(TALI_DURABLE_MEMORY_ENDPOINT=f'{bridge}/v1/memory/coordinators/{instance}',
                              TALI_DURABLE_MEMORY_TOKEN=token, HINDSIGHT_MODE='local_external',
                              HINDSIGHT_API_URL=f'{bridge}/v1/hindsight/coordinators/{instance}',
                              HINDSIGHT_API_KEY=token, HINDSIGHT_BANK_ID=instance)
            overlay['memory'] = {'provider': 'hindsight', 'memory_enabled': True}
    write_private(STATE / 'hermes-overlay.json', overlay)
    if options['platform'] == 'codex':
        sync_codex_tui_state(options, os.environ, skill_paths, bound_mcp_servers)
    elif options['platform'] == 'claude':
        os.environ.update(claude_model_env(options['model']))
        sync_claude_tui_state(options, os.environ, skill_paths, bound_mcp_servers, write_onboarding=True)
    if options['platform'] != 'hermes' and options.get('durableMemoryEnabled'):
        private_directory(ROOT / '.hindsight')
        write_private(ROOT / '.hindsight/coding-agent.json', {
            'autoUpdate': False, 'serverMode': 'self-hosted', 'manageBankConfig': False,
            'apiUrl': os.environ['HINDSIGHT_API_URL'], 'apiToken': os.environ['HINDSIGHT_API_KEY'],
            'bankId': options['instanceId'], 'dynamicBankId': False,
        })
    children = []
    stopping = False
    log_stop = threading.Event()
    def _signal_child(child, sig):
        if child.poll() is not None:
            return
        try:
            os.killpg(child.pid, sig)
        except OSError:
            if sig == signal.SIGKILL:
                child.kill()
            else:
                child.terminate()
    def stop(_signal, _frame):
        nonlocal stopping
        stopping = True
        log_stop.set()
        for child in reversed(children):
            _signal_child(child, signal.SIGTERM)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    serving_mode = options.get('servingMode', 'interactive')
    _log(
        'INFO',
        'tali-fabric',
        f"starting platform={options['platform']} mode={serving_mode} "
        f"instance={options.get('instanceName') or options.get('instanceId') or 'unknown'} "
        f"skills={len(skill_paths)} mcp_servers={len(bound_mcp_servers)} "
        f"durable_memory={bool(options.get('durableMemoryEnabled'))}",
    )
    port = int(options['dashboardPort'])
    codex_bridge_only = options['platform'] == 'codex' and serving_mode in ('service', 'hybrid')
    try:
        if not codex_bridge_only:
            socket_path = Path(os.environ['FABRIC_HOST_SOCKET'])
            # Clear any stale Unix socket left on the persistent /sandbox volume
            # after an abrupt Pod termination so we wait for the new host process.
            socket_path.unlink(missing_ok=True)
            children.append(subprocess.Popen([CTL, 'serve'], start_new_session=True))
            deadline = time.monotonic() + 30
            while not socket_path.exists():
                if stopping or children[0].poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError('Fabric host did not start')
                time.sleep(0.1)
            result = ctl(['start', '--agent', 'main', '--config', '-'], config)
            runtime_id = result['runtime_id']
            _log('INFO', 'tali-fabric', f"adapter started platform={options['platform']} runtime_id={runtime_id}")
            write_private(HANDLE, {
                'platform': options['platform'],
                'runtime_id': runtime_id,
                'serving_mode': serving_mode,
                'service_port': port,
            })
            forwarded_logs: list[tuple[str, Path]] = [
                ('adapter', ARTIFACTS / '.fabric/hosts' / runtime_id / 'host.stderr.log'),
            ]
            if options['platform'] == 'hermes':
                hermes_logs = ARTIFACTS / '.fabric/state/nvidia.fabric.hermes/main/logs'
                forwarded_logs.extend([
                    ('hermes/agent', hermes_logs / 'agent.log'),
                    ('hermes/dashboard', hermes_logs / 'fabric-interface-dashboard.log'),
                ])
            _start_log_forwarder(forwarded_logs, log_stop)
        if options['platform'] == 'hermes':
            secret = Path('/tmp/tali-hermes-webui-secret')
            fd = os.open(secret, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
            with os.fdopen(fd, 'w') as stream: stream.write(secrets.token_urlsafe(48))
            upstream = 18791 if port == 18790 else 18790
            args = ['/opt/fabric/bin/python', '-I', '/usr/local/lib/tali/hermes-webui-auth-proxy.py',
                    '--listen-port', str(port), '--upstream-port', str(upstream), '--secret-file', str(secret),
                    '--parent-pid', str(os.getpid())]
            if options['dashboardOrigin'].startswith('https:'): args.append('--secure-cookie')
            children.append(subprocess.Popen(args, start_new_session=True))
            _log('INFO', 'tali-fabric', f'hermes webui proxy started port={port} upstream={upstream}')
        elif codex_bridge_only:
            # Service and hybrid Codex runs use a single codex app-server owned by the
            # HTTP/A2A bridge instead of launching a second idle app-server under Fabric.
            codex_home = ARTIFACTS / '.fabric/codex/tui-home'
            bridge_args = [
                '/opt/fabric/bin/python', '-I', '/usr/local/lib/tali/codex-app-server-bridge.py',
                '--listen-port', str(port),
                '--mode', serving_mode,
                '--instance-name', str(options.get('instanceName') or 'Codex Agent'),
                '--instance-id', str(options.get('instanceId') or ''),
                '--codex-home', str(codex_home),
                '--workspace', str(ROOT / 'workspace'),
                '--parent-pid', str(os.getpid()),
            ]
            bridge_proc = subprocess.Popen(bridge_args, start_new_session=True)
            children.append(bridge_proc)
            bridge_deadline = time.monotonic() + 30
            bridge_ready = False
            while time.monotonic() < bridge_deadline and not stopping:
                if bridge_proc.poll() is not None:
                    raise RuntimeError('Codex App-Server bridge exited during startup')
                conn = http.client.HTTPConnection('127.0.0.1', port, timeout=2)
                try:
                    conn.request('GET', '/health')
                    resp = conn.getresponse()
                    resp.read()
                    if resp.status == 200:
                        bridge_ready = True
                        break
                except OSError:
                    pass
                finally:
                    conn.close()
                time.sleep(0.25)
            if not bridge_ready:
                raise RuntimeError('Codex App-Server bridge did not become ready')
            write_private(HANDLE, {
                'platform': options['platform'],
                'runtime_id': CODEX_BRIDGE_RUNTIME_ID,
                'serving_mode': serving_mode,
                'service_port': port,
            })
        _log('INFO', 'tali-fabric', 'Fabric runtime ready')
        while not stopping:
            if any(child.poll() is not None for child in children):
                raise RuntimeError('A managed runtime process exited')
            time.sleep(1)
    finally:
        log_stop.set()
        _log('INFO', 'tali-fabric', 'stopping runtime')
        HANDLE.unlink(missing_ok=True)
        stop(None, None)
        for child in reversed(children):
            try: child.wait(timeout=30)
            except subprocess.TimeoutExpired:
                _signal_child(child, signal.SIGKILL)
                child.wait()
        Path(os.environ['FABRIC_HOST_SOCKET']).unlink(missing_ok=True)


if __name__ == '__main__':
    try:
        if sys.argv[1] == 'serve':
            serve(json.loads(base64.b64decode(sys.argv[2], validate=True)))
        else:
            os.environ['FABRIC_HOST_SOCKET'] = str(STATE / 'fabric.sock')
            command(sys.argv[1])
    except (ValueError, KeyError, IndexError, OSError, RuntimeError, subprocess.SubprocessError) as error:
        sys.exit(f'TaskLattice Fabric runtime failed: {error}')
