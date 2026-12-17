#!/usr/bin/env python3
"""Run the built image against a loopback model fixture, including interface auth."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

platform = sys.argv[1]
durable = len(sys.argv) > 2 and sys.argv[2] == 'durable'
a2a = len(sys.argv) > 2 and sys.argv[2] == 'a2a'
a2a_calls = []
a2a_step = 0
bridge_calls = []
tool_requested = False
memory_tool_calls = []
assert platform in ('hermes', 'openclaw', 'codex', 'claude')
requests = []

def select_coding_memory_tool(tools):
    sequence = ('hindsight_ingest_document', 'hindsight_reflect')
    if len(memory_tool_calls) == len(sequence): return None
    name = sequence[len(memory_tool_calls)]
    selected = next((tool for tool in tools if tool.get('name', '').endswith(name)), None)
    assert selected, f'{platform} did not expose {name}: {[t.get("name") for t in tools]}'
    memory_tool_calls.append(name)
    arguments = ({'title': 'Isolated memory integration check', 'content': 'MEMORY_SMOKE_MARKER'}
                 if name == 'hindsight_ingest_document' else {'query': 'Recall MEMORY_SMOKE_MARKER'})
    return {**selected, 'arguments': arguments}

def assert_coding_memory_roundtrip(paths):
    assert memory_tool_calls == ['hindsight_ingest_document', 'hindsight_reflect'], memory_tool_calls
    assert any(path.endswith('/memories') for path in paths), 'Hindsight retain request was not made'
    assert any(path.endswith('/reflect') for path in paths), 'Hindsight reflect request was not made'


def anthropic_messages_events(body, text, tool=None):
    model_name = body.get('model', 'relay-smoke-model')
    if tool:
        content = [{'type': 'tool_use', 'id': 'toolu_fixture', 'name': tool['name'],
                    'input': tool.get('arguments', {'query': 'Recall project context'})}]
        stop_reason = 'tool_use'
    else:
        content = [{'type': 'text', 'text': text}]
        stop_reason = 'end_turn'
    message = {'id': 'msg_fixture', 'type': 'message', 'role': 'assistant', 'model': model_name,
               'content': content, 'stop_reason': stop_reason, 'stop_sequence': None,
               'usage': {'input_tokens': 10, 'output_tokens': 5}}
    if not body.get('stream'):
        return ('application/json', json.dumps(message).encode())
    events = [('message_start', {'type': 'message_start', 'message': {**message, 'content': [], 'stop_reason': None}})]
    if tool:
        events.extend([
            ('content_block_start', {'type': 'content_block_start', 'index': 0,
                                     'content_block': {'type': 'tool_use', 'id': 'toolu_fixture', 'name': tool['name'], 'input': {}}}),
            ('content_block_delta', {'type': 'content_block_delta', 'index': 0,
                                     'delta': {'type': 'input_json_delta', 'partial_json': json.dumps(tool.get('arguments', {'query': 'Recall project context'}))}}),
            ('content_block_stop', {'type': 'content_block_stop', 'index': 0}),
        ])
    else:
        events.extend([
            ('content_block_start', {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'text', 'text': ''}}),
            ('content_block_delta', {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': text}}),
            ('content_block_stop', {'type': 'content_block_stop', 'index': 0}),
        ])
    events.extend([
        ('message_delta', {'type': 'message_delta', 'delta': {'stop_reason': stop_reason, 'stop_sequence': None}, 'usage': {'output_tokens': 5}}),
        ('message_stop', {'type': 'message_stop'}),
    ])
    return ('text/event-stream', ''.join(f'event: {name}\ndata: {json.dumps(payload)}\n\n' for name, payload in events).encode())

def responses_events(body, text, tool=None):
    if tool:
        item = {'id': 'fc_fixture', 'type': 'function_call', 'call_id': 'call_fixture',
                'name': tool['name'], 'arguments': json.dumps(tool.get('arguments', {'query': 'Recall project context'})), 'status': 'completed'}
        if tool.get('namespace'): item['namespace'] = tool['namespace']
    else:
        item = {'id': 'msg_fixture', 'type': 'message', 'role': 'assistant', 'status': 'completed',
                'content': [{'type': 'output_text', 'text': text, 'annotations': []}]}
    response = {'id': 'resp_fixture', 'object': 'response', 'created_at': 0, 'status': 'completed',
                'model': body['model'], 'output': [item], 'usage': {'input_tokens': 10,
                'output_tokens': 5, 'total_tokens': 15, 'input_tokens_details': {'cached_tokens': 0}}}
    events = [{'type': 'response.created', 'response': {**response, 'status': 'in_progress', 'output': []}},
              {'type': 'response.output_item.added', 'output_index': 0, 'item': {**item, 'status': 'in_progress'}}]
    if not tool:
        events.append({'type': 'response.output_text.delta', 'output_index': 0, 'content_index': 0,
                       'item_id': item['id'], 'delta': text})
    events.extend([{'type': 'response.output_item.done', 'output_index': 0, 'item': item},
                   {'type': 'response.completed', 'response': response}])
    return ''.join(f'event: {event["type"]}\ndata: {json.dumps({**event, "sequence_number": index})}\n\n'
                   for index, event in enumerate(events)).encode()

class Model(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        if self.path.startswith('/v1/agents?') or self.path.startswith('/v1/a2a/'):
            assert self.headers.get('Authorization') == 'Bearer openshell:resolve:env:v2_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN'
            a2a_calls.append(self.path)
            value = {'data': [{'id': 'specialist-a', 'name': 'Fixture specialist', 'description': 'A bounded fixture', 'skills': [], 'timeoutSeconds': 30}]} if self.path.startswith('/v1/agents?') else {'name': 'Fixture specialist', 'skills': []}
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
            self.wfile.write(json.dumps(value).encode())
            return
        if '/v1/hindsight/' in self.path or '/v1/memory/' in self.path:
            bridge_calls.append(self.path)
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
        self.wfile.write(json.dumps({'object': 'list', 'data': [{'id': 'relay-smoke-model', 'object': 'model'}]}).encode())
    def do_POST(self):
        global tool_requested, a2a_step
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path.startswith('/v1/a2a/'):
            assert self.headers.get('Authorization') == 'Bearer openshell:resolve:env:v2_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN'
            assert body['method'] == 'SendMessage' and body['params']['message']['parts'][0]['text'] == 'A bounded A2A smoke task'
            a2a_calls.append(self.path)
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
            self.wfile.write(json.dumps({'jsonrpc': '2.0', 'id': body['id'], 'result': {'task': {'id': 'fixture-task', 'status': {'state': 'TASK_STATE_COMPLETED'}, 'artifacts': [{'parts': [{'text': 'A2A_BRIDGE_OK'}]}]}}}).encode())
            return
        if '/v1/hindsight/' in self.path or '/v1/memory/' in self.path:
            assert self.headers.get('Authorization') == 'Bearer openshell:resolve:env:v2_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN'
            bridge_calls.append(self.path)
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
            self.wfile.write(json.dumps({'context': 'MEMORY_BRIDGE_OK', 'results': [], 'entities': {}, 'chunks': {},
                'text': 'MEMORY_BRIDGE_OK', 'request_id': 'fixture', 'operation_id': 'fixture', 'success': True}).encode())
            return
        requests.append(self.path)
        text = 'FABRIC_RC7_REPLY_OK'
        if self.path.split('?')[0].endswith('/messages'):
            assert self.headers.get('x-api-key') == 'openshell:resolve:env:v1_ANTHROPIC_API_KEY'
            selected = None
            if durable and body.get('tools'):
                tools = body.get('tools', [])
                selected = select_coding_memory_tool(tools)
                tool_requested = tool_requested or selected is not None
            content_type, payload_bytes = anthropic_messages_events(body, text, selected)
            self.send_response(200); self.send_header('Content-Type', content_type); self.end_headers()
            self.wfile.write(payload_bytes)
            return
        if self.path.endswith('/responses'):
            selected = None
            if durable and body.get('tools'):
                tools = body.get('tools', [])
                candidates = [dict(child, namespace=tool['name']) for tool in tools if tool.get('type') == 'namespace'
                              for child in tool.get('tools', [])] + tools
                selected = select_coding_memory_tool(candidates)
                tool_requested = tool_requested or selected is not None
            self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
            self.wfile.write(responses_events(body, text, selected))
            return
        delta = {'role': 'assistant', 'content': text}
        finish_reason = 'stop'
        if a2a and a2a_step < 3 and body.get('tools'):
            tools = [t['function']['name'] for t in body.get('tools', []) if t.get('type') == 'function']
            name, arguments = [
                ('a2a_list', {}),
                ('a2a_discover', {'agent': 'specialist-a'}),
                ('a2a_call', {'agent': 'specialist-a', 'message': 'A bounded A2A smoke task'}),
            ][a2a_step]
            assert name in tools, f'OpenClaw did not expose {name}: {tools}'
            a2a_step += 1
            delta = {'role': 'assistant', 'content': None, 'tool_calls': [{'index': 0, 'id': f'a2a-fixture-{a2a_step}', 'type': 'function', 'function': {'name': name, 'arguments': json.dumps(arguments)}}]}
            finish_reason = 'tool_calls'
        if durable and platform == 'openclaw' and not tool_requested and body.get('tools'):
            tools = [t['function']['name'] for t in body.get('tools', []) if t.get('type') == 'function']
            selected = next((name for name in tools if name.endswith('hindsight_reflect')), None)
            if selected:
                tool_requested = True
                delta = {'role': 'assistant', 'content': None, 'tool_calls': [{'index': 0, 'id': 'fixture-tool', 'type': 'function',
                    'function': {'name': selected, 'arguments': json.dumps({'query': 'Recall project context'})}}]}
                finish_reason = 'tool_calls'
        self.send_response(200)
        if body.get('stream'):
            self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
            for delta, finish in [(delta, None), ({}, finish_reason)]:
                chunk = {'id': 'fixture', 'object': 'chat.completion.chunk', 'created': 1,
                         'model': 'relay-smoke-model', 'choices': [{'index': 0, 'delta': delta, 'finish_reason': finish}]}
                self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n')
        else:
            self.send_header('Content-Type', 'application/json'); self.end_headers()
            self.wfile.write(json.dumps({'id': 'fixture', 'object': 'chat.completion', 'created': 1,
                'model': 'relay-smoke-model', 'choices': [{'index': 0, 'message': delta, 'finish_reason': finish_reason}],
                'usage': {'prompt_tokens': 10, 'completion_tokens': 5, 'total_tokens': 15}}).encode())

model = ThreadingHTTPServer(('127.0.0.1', 0), Model)
threading.Thread(target=model.serve_forever, daemon=True).start()
Path('/sandbox/tali').mkdir(parents=True, exist_ok=True)
Path('/sandbox/tali/AGENTS.md').write_text('Reply to the user with a short answer. Preserve persistent files.')
options = {'platform': platform, 'endpoint': f'http://127.0.0.1:{model.server_port}/v1',
           'model': 'relay-smoke-model', 'dashboardPort': '18789', 'dashboardOrigin': 'http://sandbox.example.com',
           'durableMemoryEnabled': durable}
if durable or a2a:
    options.update(bridgeUrl=f'http://bridge.fixture.svc.cluster.local:{model.server_port}', instanceId='instance-a')
payload = base64.b64encode(json.dumps(options).encode()).decode()
environment = {**os.environ, 'OPENAI_API_KEY': 'openshell:resolve:env:v1_OPENAI_API_KEY',
    'ANTHROPIC_API_KEY': 'openshell:resolve:env:v1_ANTHROPIC_API_KEY',
    'TALI_PROJECT_RUNTIME_BRIDGE_TOKEN': 'openshell:resolve:env:v2_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN',
    'NO_PROXY': '*', 'no_proxy': '*'}
process = subprocess.Popen(['/usr/local/bin/tali-fabric', 'serve', payload], env=environment)
try:
    deadline = time.monotonic() + 180
    while True:
        result = subprocess.run(['/usr/local/bin/tali-fabric', 'check'], capture_output=True, text=True)
        if result.returncode == 0: break
        if process.poll() is not None or time.monotonic() > deadline:
            raise RuntimeError('Runtime did not become ready: ' + result.stderr)
        time.sleep(1)
    response = subprocess.run(['/usr/local/bin/tali-fabric', 'invoke', 'Reply with FABRIC_RC7_REPLY_OK'],
                              text=True, capture_output=True, timeout=180)
    assert response.returncode == 0, response.stderr
    assert 'FABRIC_RC7_REPLY_OK' in response.stdout, response.stdout
    assert requests, 'No model request reached the fixture'
    if a2a:
        assert a2a_step == 3 and any(path.endswith('/agents/specialist-a') for path in a2a_calls), a2a_calls
        print(json.dumps({'platform': platform, 'projectA2a': 'verified', 'tools': ['a2a_list', 'a2a_discover', 'a2a_call'], 'bridgeRequests': len(a2a_calls)}), flush=True)
    if durable and platform in ('codex', 'claude'):
        assert_coding_memory_roundtrip(bridge_calls)
    if platform not in ('hermes', 'openclaw'):
        previous_bridge_calls = len(bridge_calls)
        if durable and platform in ('codex', 'claude'):
            memory_tool_calls.clear()
            tool_requested = False
        console = subprocess.run(['/usr/local/bin/tali-fabric', 'terminal'], input='Reply with FABRIC_RC7_REPLY_OK\n',
                                 env=environment, text=True, capture_output=True, timeout=90)
        assert console.returncode == 0 and 'FABRIC_RC7_REPLY_OK' in console.stdout, console.stderr
        if durable and platform in ('codex', 'claude'):
            assert_coding_memory_roundtrip(bridge_calls[previous_bridge_calls:])
    if platform == 'openclaw':
        token = Path('/sandbox/artifacts/.fabric/state/nvidia.fabric.openclaw/main/interfaces/dashboard.token').read_text().strip()
        assert len(token) >= 16, 'OpenClaw dashboard token was not published'
        with urllib.request.urlopen('http://127.0.0.1:18789/', timeout=5) as ui:
            assert ui.status == 200 and 'text/html' in (ui.headers.get('Content-Type') or ''), ui.status
    if durable:
        deadline = time.monotonic() + 10
        while not bridge_calls and time.monotonic() < deadline: time.sleep(0.1)
        assert bridge_calls, 'Durable Memory never reached the Instance-scoped Bridge'
        assert all('/coordinators/instance-a/' in path for path in bridge_calls), bridge_calls
    if platform == 'hermes':
        if durable:
            code = '''from pathlib import Path
from tempfile import TemporaryDirectory
from hermes_cli.config import atomic_config_write, load_config
from hermes_cli.config_backend import FileBackend, get_config_backend
from tools.terminal_scope import build_profile_terminal_scope
cfg = load_config()
assert cfg['memory']['provider'] == 'hindsight', cfg['memory']
assert '/v1/hermes/a2a-agents?coordinatorInstanceId=instance-a' in cfg['a2a_registry']['url']
backend = get_config_backend()
assert backend.locked(Path('/sandbox/artifacts/.fabric/state/nvidia.fabric.hermes/main'), 'memory.provider') == 'TaskLattice Relay'
# Fabric starts with a JSON (flow-style YAML) profile. Reproduce Hermes's onboarding save.
with TemporaryDirectory() as directory:
    home = Path(directory)
    path = home / 'config.yaml'
    path.write_text('{"terminal": {"backend": "local"}}')
    doc = backend.read_user_doc(home)
    doc['onboarding'] = {'seen': {'profile_build_offered': True}}
    atomic_config_write(path, doc)
    assert backend.read_user_doc_readonly(home) == doc
    assert FileBackend().read_user_doc(home) == {'terminal': {'backend': 'local'}, 'onboarding': doc['onboarding']}
    build_profile_terminal_scope(home)
'''
            verified = subprocess.run(['/opt/fabric/bin/python', '-c', code], env={**environment, 'HERMES_CONFIG_BACKEND': 'tali',
                'HERMES_HOME': '/sandbox/artifacts/.fabric/state/nvidia.fabric.hermes/main'}, capture_output=True, text=True)
            assert verified.returncode == 0, verified.stderr
        try:
            urllib.request.urlopen('http://127.0.0.1:18789/', timeout=5)
        except urllib.error.HTTPError as error:
            assert error.code in (401, 403), error.code
        else:
            raise AssertionError('Hermes dashboard accepted an unauthenticated browser request')
    print(json.dumps({'platform': platform, 'runtime': 'ready', 'inference': 'passed',
                      'modelRequests': len(requests), 'durableMemory': 'verified' if durable else 'disabled', 'bridgeCalls': len(bridge_calls),
                      **({'memoryOperations': ['retain', 'reflect'], 'memorySurfaces': ['Fabric API', 'native CLI']}
                         if durable and platform in ('codex', 'claude') else {}),
                      'nativeInterface': 'authenticated dashboard' if platform == 'hermes' else 'native CLI' if platform in ('codex', 'claude') else 'Fabric console'}))
finally:
    process.terminate()
    try: process.wait(timeout=40)
    except subprocess.TimeoutExpired: process.kill(); process.wait()
    model.shutdown()
