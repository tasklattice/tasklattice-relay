#!/usr/bin/env python3
"""Thin HTTP/SSE + A2A 1.0 JSON-RPC bridge over Codex `app-server` stdio."""
from __future__ import annotations

import argparse
from collections import OrderedDict
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import queue
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid

_LOG_LOCK = threading.Lock()
MAX_CACHED_THREADS = 200
MAX_CACHED_TASKS = 200


def _put_nowait_safe(q: queue.Queue[dict], item: dict) -> None:
    try:
        q.put_nowait(item)
    except queue.Full:
        pass


def _log(level: str, component: str, message: str) -> None:
    ts = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'
    with _LOG_LOCK:
        sys.stdout.write(f'{ts} {level} [{component}] {message}\n')
        sys.stdout.flush()


def _preview(text: str, limit: int = 120) -> str:
    single = ' '.join(text.split())
    if len(single) <= limit:
        return single
    return single[:limit] + '…'


def codex_binary() -> str:
    override = os.environ.get('TALI_CODEX_BIN')
    if override and os.path.isfile(override) and os.access(override, os.X_OK):
        return override
    discovered = shutil.which('codex')
    if discovered:
        return discovered
    matches = sorted(
        Path('/opt/fabric/lib').glob('python*/site-packages/codex_cli_bin/bin/codex')
    )
    if matches:
        return str(matches[0])
    raise RuntimeError('Bundled Codex CLI binary not found')


class CodexAppServerClient:
    """Manages one `codex app-server --listen stdio://` child process."""

    def __init__(self, codex_home: str, workspace: str) -> None:
        self.codex_home = codex_home
        self.workspace = workspace
        self._lock = threading.Lock()
        self._write_lock = threading.Lock()
        self._turn_lock = threading.Lock()
        self._next_id = 1
        self._pending: dict[int, queue.Queue[dict]] = {}
        self._subscribers: dict[str, list[queue.Queue[dict]]] = {}
        self._threads: OrderedDict[str, dict] = OrderedDict()
        self._tasks: OrderedDict[str, dict] = OrderedDict()
        self._ready = False
        self._closed = False
        self._proc: subprocess.Popen[str] | None = None
        self._reader: threading.Thread | None = None
        self._stderr_reader: threading.Thread | None = None
        self._start_process()

    def _start_process(self) -> None:
        env = os.environ.copy()
        env['CODEX_HOME'] = self.codex_home
        binary = codex_binary()
        _log('INFO', 'codex-bridge', f'starting codex app-server workspace={self.workspace}')
        proc = subprocess.Popen(
            [binary, 'app-server', '--listen', 'stdio://'],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=self.workspace,
            env=env,
            text=True,
            bufsize=1,
            start_new_session=True,
        )
        self._proc = proc
        self._reader = threading.Thread(target=self._read_loop, args=(proc,), daemon=True)
        self._reader.start()
        self._stderr_reader = threading.Thread(target=self._read_stderr_loop, args=(proc,), daemon=True)
        self._stderr_reader.start()
        self._initialize()

    def _read_stderr_loop(self, proc: subprocess.Popen[str]) -> None:
        if proc.stderr is None:
            return
        for raw_line in proc.stderr:
            line = raw_line.rstrip('\r\n')
            if line:
                _log('INFO', 'codex-app-server', line)

    def _initialize(self) -> None:
        result = self.request(
            'initialize',
            {'clientInfo': {'name': 'tasklattice-relay', 'version': '0.1.0'}},
            timeout=20,
        )
        self.notify('initialized', {})
        self._user_agent = result.get('userAgent', 'codex-app-server')
        self._ready = True
        _log('INFO', 'codex-bridge', f'codex app-server ready user_agent={self._user_agent}')

    def is_alive(self) -> bool:
        return (
            not self._closed
            and self._ready
            and self._proc is not None
            and self._proc.poll() is None
        )

    def close(self) -> None:
        self._closed = True
        self._stop_process()

    def _stop_process(self) -> None:
        proc = self._proc
        self._proc = None
        self._ready = False
        if proc and proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except OSError:
                proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except OSError:
                    proc.kill()
                proc.wait()

    def restart(self) -> None:
        """Restart the child `codex app-server` cleanly after config/MCP updates."""
        with self._turn_lock:
            if self._closed:
                raise RuntimeError('codex bridge is closed')
            _log('INFO', 'codex-bridge', 'reloading codex app-server process')
            self._stop_process()
            with self._lock:
                self._pending.clear()
                self._subscribers.clear()
            self._start_process()

    def _send(self, payload: dict) -> None:
        proc = self._proc
        if proc is None or proc.stdin is None or proc.poll() is not None:
            raise RuntimeError('codex app-server is not running')
        line = json.dumps(payload, separators=(',', ':')) + '\n'
        with self._write_lock:
            proc.stdin.write(line)
            proc.stdin.flush()

    def notify(self, method: str, params: dict) -> None:
        self._send({'jsonrpc': '2.0', 'method': method, 'params': params})

    def request(self, method: str, params: dict, timeout: float = 60) -> dict:
        with self._lock:
            req_id = self._next_id
            self._next_id += 1
            waiter: queue.Queue[dict] = queue.Queue(maxsize=1)
            self._pending[req_id] = waiter
        try:
            self._send({
                'jsonrpc': '2.0',
                'id': req_id,
                'method': method,
                'params': params,
            })
            message = waiter.get(timeout=timeout)
        finally:
            with self._lock:
                self._pending.pop(req_id, None)
        if 'error' in message and message['error'] is not None:
            err = message['error']
            raise RuntimeError(err.get('message', str(err)))
        return message.get('result') or {}

    def _subscribe(self, thread_id: str) -> queue.Queue[dict]:
        q: queue.Queue[dict] = queue.Queue()
        with self._lock:
            self._subscribers.setdefault(thread_id, []).append(q)
        return q

    def _unsubscribe(self, thread_id: str, q: queue.Queue[dict]) -> None:
        with self._lock:
            listeners = self._subscribers.get(thread_id)
            if listeners and q in listeners:
                listeners.remove(q)
            if listeners == []:
                self._subscribers.pop(thread_id, None)

    def _read_loop(self, proc: subprocess.Popen[str]) -> None:
        if proc.stdout is None:
            return
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                continue

            if 'id' in msg and 'method' in msg:
                # Server-initiated JSON-RPC request: return empty error so the
                # app-server never stalls waiting for interactive confirmation.
                try:
                    self._send({
                        'jsonrpc': '2.0',
                        'id': msg['id'],
                        'error': {'code': -32601, 'message': 'Non-interactive service mode'},
                    })
                except Exception:
                    pass
                continue

            if 'id' in msg:
                with self._lock:
                    waiter = self._pending.get(msg['id']) if self._proc is proc else None
                if waiter is not None:
                    _put_nowait_safe(waiter, msg)
                continue

            method = msg.get('method', '')
            params = msg.get('params') or {}
            thread_id = params.get('threadId')
            if thread_id:
                with self._lock:
                    listeners = list(self._subscribers.get(thread_id, [])) if self._proc is proc else []
                for q in listeners:
                    _put_nowait_safe(q, {'method': method, 'params': params})

        # Unblock waiting calls only if this exiting process is still active.
        # Snapshot outside the lock so queue notifications can never deadlock.
        with self._lock:
            if self._proc is not proc:
                return
            pending_waiters = list(self._pending.values())
            subscriber_queues = [q for listeners in self._subscribers.values() for q in listeners]
        for waiter in pending_waiters:
            _put_nowait_safe(waiter, {'error': {'message': 'codex app-server exited'}})
        for q in subscriber_queues:
            _put_nowait_safe(q, {'method': '__closed__', 'params': {}})

    def _record_thread(self, thread_id: str, metadata: dict) -> None:
        with self._lock:
            self._threads[thread_id] = metadata
            self._threads.move_to_end(thread_id)
            while len(self._threads) > MAX_CACHED_THREADS:
                self._threads.popitem(last=False)

    def ensure_thread(self, thread_id: str | None = None) -> str:
        if thread_id:
            with self._lock:
                cached = thread_id in self._threads
                if cached:
                    self._threads.move_to_end(thread_id)
            if cached:
                return thread_id
            res = self.request('thread/resume', {'threadId': thread_id}, timeout=30)
            resolved_id = (res.get('thread') or {}).get('id') or thread_id
            self._record_thread(resolved_id, {
                'id': resolved_id,
                'cwd': self.workspace,
                'updatedAt': time.time(),
            })
            _log('INFO', 'codex', f'thread resumed thread_id={resolved_id}')
            return resolved_id

        res = self.request(
            'thread/start',
            {
                'cwd': self.workspace,
                'approvalPolicy': 'never',
                'sandbox': 'danger-full-access',
            },
            timeout=30,
        )
        thread = res.get('thread') or {}
        created_id = thread.get('id')
        if not created_id:
            raise RuntimeError('codex app-server did not return a thread id')
        self._record_thread(created_id, {
            'id': created_id,
            'cwd': self.workspace,
            'createdAt': time.time(),
            'updatedAt': time.time(),
        })
        _log('INFO', 'codex', f'thread started thread_id={created_id}')
        return created_id

    def list_threads(self) -> list[dict]:
        with self._lock:
            return list(self._threads.values())

    def get_task(self, task_id: str) -> dict | None:
        with self._lock:
            return self._tasks.get(task_id)

    def run_turn(
        self,
        prompt: str,
        thread_id: str | None = None,
        on_event=None,
        timeout: float = 300,
    ) -> dict:
        with self._turn_lock:
            resolved_thread = self.ensure_thread(thread_id)
            events = self._subscribe(resolved_thread)
            deltas: list[str] = []
            completed_messages: list[str] = []
            turn_id: str | None = None
            status = 'completed'
            error_message: str | None = None

            if on_event:
                on_event('thread.ready', {'threadId': resolved_thread})

            started_at = time.monotonic()
            try:
                started = self.request(
                    'turn/start',
                    {
                        'threadId': resolved_thread,
                        'input': [{'type': 'text', 'text': prompt}],
                        'cwd': self.workspace,
                        'approvalPolicy': 'never',
                    },
                    timeout=30,
                )
                turn = started.get('turn') or {}
                turn_id = turn.get('id') or started.get('turnId')
                _log(
                    'INFO',
                    'codex',
                    f'turn started thread_id={resolved_thread} turn_id={turn_id} prompt="{_preview(prompt)}"',
                )
                if on_event:
                    on_event('turn.started', {'threadId': resolved_thread, 'turnId': turn_id})

                deadline = time.monotonic() + timeout
                while True:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        status = 'failed'
                        error_message = 'Turn timed out'
                        break
                    try:
                        event = events.get(timeout=min(remaining, 1.0))
                    except queue.Empty:
                        if not self.is_alive():
                            status = 'failed'
                            error_message = 'codex app-server exited during turn'
                            break
                        continue

                    method = event['method']
                    params = event['params']
                    if method == '__closed__':
                        status = 'failed'
                        error_message = 'codex app-server closed'
                        break
                    if method == 'item/agentMessage/delta':
                        delta = params.get('delta', '')
                        if delta:
                            deltas.append(delta)
                            if on_event:
                                on_event(
                                    'message.delta',
                                    {
                                        'threadId': resolved_thread,
                                        'turnId': params.get('turnId') or turn_id,
                                        'delta': delta,
                                    },
                                )
                    elif method == 'item/completed':
                        item = params.get('item') or {}
                        item_type = item.get('type', 'unknown')
                        if item_type == 'agentMessage' and isinstance(item.get('text'), str):
                            completed_messages.append(item['text'])
                        elif item_type == 'commandExecution':
                            cmd = item.get('command') or item.get('cmd') or ''
                            exit_code = item.get('exitCode')
                            _log(
                                'INFO',
                                'codex',
                                f'tool commandExecution turn_id={turn_id} exit={exit_code} cmd="{_preview(str(cmd))}"',
                            )
                        elif item_type == 'mcpToolCall':
                            tool_name = item.get('tool') or item.get('name') or 'unknown'
                            server_name = item.get('server') or ''
                            _log(
                                'INFO',
                                'codex',
                                f'tool mcpToolCall turn_id={turn_id} server={server_name} tool={tool_name}',
                            )
                        elif item_type not in ('userMessage', 'reasoning'):
                            _log('INFO', 'codex', f'item completed turn_id={turn_id} type={item_type}')
                    elif method == 'turn/completed':
                        turn_info = params.get('turn') or {}
                        turn_id = turn_info.get('id') or turn_id
                        status = turn_info.get('status') or 'completed'
                        err = turn_info.get('error')
                        if err:
                            error_message = err.get('message') if isinstance(err, dict) else str(err)
                        break
                    elif method == 'error':
                        err = params.get('error') or params
                        error_message = err.get('message') if isinstance(err, dict) else str(err)
                        _log('ERROR', 'codex', f'turn error turn_id={turn_id} message={error_message}')
            finally:
                self._unsubscribe(resolved_thread, events)

            duration_ms = int((time.monotonic() - started_at) * 1000)
            text = ''.join(deltas).strip() or '\n\n'.join(completed_messages).strip()
            with self._lock:
                if resolved_thread in self._threads:
                    self._threads[resolved_thread]['updatedAt'] = time.time()
                    self._threads.move_to_end(resolved_thread)
            _log(
                'ERROR' if status != 'completed' else 'INFO',
                'codex',
                f'turn finished thread_id={resolved_thread} turn_id={turn_id} status={status} duration_ms={duration_ms} response_chars={len(text)}'
                + (f' error="{_preview(error_message)}"' if error_message else ''),
            )
            result = {
                'threadId': resolved_thread,
                'turnId': turn_id,
                'status': status,
                'text': text,
                **({'error': error_message} if error_message else {}),
            }
            if on_event:
                on_event('turn.completed', result)
            return result

    def save_task(self, task_id: str, task: dict) -> dict:
        with self._lock:
            self._tasks[task_id] = task
            self._tasks.move_to_end(task_id)
            while len(self._tasks) > MAX_CACHED_TASKS:
                self._tasks.popitem(last=False)
        return task


def extract_a2a_prompt(params: dict) -> tuple[str, str | None]:
    message = params.get('message') or {}
    parts = message.get('parts') or []
    texts = []
    for part in parts:
        if isinstance(part, dict) and isinstance(part.get('text'), str):
            texts.append(part['text'])
    prompt = '\n'.join(texts).strip()
    thread_id = message.get('contextId') or params.get('contextId') or None
    return prompt, thread_id


def make_handler(client: CodexAppServerClient, args: argparse.Namespace):
    agent_card = {
        'name': args.instance_name or 'Codex Agent',
        'description': f'Codex App-Server ({args.mode} mode) managed by TaskLattice Relay.',
        'version': '1.0.0',
        'protocolVersion': '1.0',
        'url': '/a2a',
        'capabilities': {
            'streaming': True,
            'pushNotifications': False,
            'stateTransitionHistory': False,
        },
        'defaultInputModes': ['text/plain'],
        'defaultOutputModes': ['text/plain'],
        'skills': [
            {
                'id': 'coding-workspace',
                'name': 'Coding & Workspace Execution',
                'description': 'Execute coding tasks, inspect files, and run commands inside the isolated sandbox workspace.',
                'tags': ['codex', args.mode, 'coding'],
            }
        ],
    }

    class BridgeHandler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, format: str, *log_args) -> None:
            path = self.path.split('?', 1)[0]
            if path == '/health':
                return
            try:
                formatted = format % log_args if log_args else format
            except Exception:
                formatted = format
            _log('INFO', 'http', f'{self.address_string()} {formatted}')

        def _send_json(self, status_code: int, payload: dict) -> None:
            body = json.dumps(payload).encode('utf-8')
            self.send_response(status_code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        def _read_json(self) -> dict:
            length = int(self.headers.get('Content-Length', '0') or '0')
            if length <= 0 or length > 8 * 1024 * 1024:
                raise ValueError('Invalid request body size')
            raw = self.rfile.read(length)
            data = json.loads(raw.decode('utf-8'))
            if not isinstance(data, dict):
                raise ValueError('Request body must be a JSON object')
            return data

        def do_GET(self) -> None:
            path = self.path.split('?', 1)[0]
            if path == '/health':
                alive = client.is_alive()
                self._send_json(
                    200 if alive else 503,
                    {
                        'ok': alive,
                        'runtime': 'codex-app-server',
                        'mode': args.mode,
                        'instanceId': args.instance_id,
                    },
                )
                return
            if path == '/.well-known/agent-card.json':
                self._send_json(200, agent_card)
                return
            if path == '/v1/threads':
                self._send_json(200, {'data': client.list_threads()})
                return
            self._send_json(404, {'error': 'Not found'})

        def do_POST(self) -> None:
            path = self.path.split('?', 1)[0]
            try:
                body = self._read_json()
            except (ValueError, json.JSONDecodeError) as error:
                self._send_json(400, {'error': str(error)})
                return

            if path == '/internal/reload':
                client_ip = (self.client_address[0] or '') if self.client_address else ''
                if client_ip not in ('127.0.0.1', '::1', '::ffff:127.0.0.1'):
                    self._send_json(403, {'error': 'Loopback access required'})
                    return
                try:
                    client.restart()
                    self._send_json(200, {'status': 'reloaded'})
                except Exception as error:
                    _log('ERROR', 'codex-bridge', f'reload failed error={error}')
                    self._send_json(500, {'error': str(error)})
                return
            if path == '/a2a':
                self._handle_a2a(body)
                return
            if path == '/v1/turns':
                self._handle_turn(body)
                return
            self._send_json(404, {'error': 'Not found'})

        def _handle_a2a(self, rpc: dict) -> None:
            rpc_id = rpc.get('id')
            method = rpc.get('method', '')
            params = rpc.get('params') or {}

            if method in ('GetTask', 'tasks/get'):
                task_id = params.get('id') or params.get('taskId') or ''
                task = client.get_task(task_id)
                if not task:
                    self._send_json(
                        200,
                        {
                            'jsonrpc': '2.0',
                            'id': rpc_id,
                            'error': {'code': -32001, 'message': 'Task not found'},
                        },
                    )
                    return
                self._send_json(200, {'jsonrpc': '2.0', 'id': rpc_id, 'result': {'task': task}})
                return

            if method not in ('SendMessage', 'message/send'):
                self._send_json(
                    200,
                    {
                        'jsonrpc': '2.0',
                        'id': rpc_id,
                        'error': {'code': -32601, 'message': f'Unsupported A2A method: {method}'},
                    },
                )
                return

            prompt, thread_id = extract_a2a_prompt(params)
            if not prompt:
                self._send_json(
                    200,
                    {
                        'jsonrpc': '2.0',
                        'id': rpc_id,
                        'error': {'code': -32602, 'message': 'A text message part is required.'},
                    },
                )
                return

            task_id = str(uuid.uuid4())
            _log('INFO', 'a2a', f'request method={method} task_id={task_id} thread_id={thread_id or "new"}')
            try:
                turn_result = client.run_turn(prompt, thread_id=thread_id)
                failed = turn_result['status'] != 'completed'
                _log(
                    'ERROR' if failed else 'INFO',
                    'a2a',
                    f'response method={method} task_id={task_id} state={"FAILED" if failed else "COMPLETED"} thread_id={turn_result["threadId"]}',
                )
                task = client.save_task(
                    task_id,
                    {
                        'id': task_id,
                        'contextId': turn_result['threadId'],
                        'status': {
                            'state': 'TASK_STATE_FAILED' if failed else 'TASK_STATE_COMPLETED',
                            **(
                                {'message': {'role': 'agent', 'parts': [{'text': turn_result['error']}]}}
                                if failed and turn_result.get('error')
                                else {}
                            ),
                        },
                        'artifacts': (
                            [
                                {
                                    'artifactId': f'artifact-{task_id}',
                                    'parts': [{'text': turn_result['text']}],
                                }
                            ]
                            if turn_result.get('text')
                            else []
                        ),
                        'metadata': {
                            'threadId': turn_result['threadId'],
                            'turnId': turn_result['turnId'],
                        },
                    },
                )
                self._send_json(200, {'jsonrpc': '2.0', 'id': rpc_id, 'result': {'task': task}})
            except Exception as error:
                _log('ERROR', 'a2a', f'request failed method={method} task_id={task_id} error={error}')
                self._send_json(
                    200,
                    {
                        'jsonrpc': '2.0',
                        'id': rpc_id,
                        'error': {'code': -32000, 'message': str(error)},
                    },
                )

        def _handle_turn(self, body: dict) -> None:
            prompt = str(body.get('prompt', '')).strip()
            if not prompt:
                self._send_json(400, {'error': 'prompt is required'})
                return
            thread_id = body.get('threadId')
            stream = bool(body.get('stream', False))

            if not stream:
                try:
                    result = client.run_turn(prompt, thread_id=thread_id)
                    self._send_json(200, result)
                except Exception as error:
                    self._send_json(500, {'error': str(error)})
                return

            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-cache')
            self.send_header('Connection', 'close')
            self.end_headers()

            def emit(event_name: str, payload: dict) -> None:
                frame = f'event: {event_name}\ndata: {json.dumps(payload)}\n\n'.encode('utf-8')
                self.wfile.write(frame)
                self.wfile.flush()

            try:
                client.run_turn(prompt, thread_id=thread_id, on_event=emit)
            except Exception as error:
                try:
                    emit('error', {'message': str(error)})
                except Exception:
                    pass

    return BridgeHandler


def watch_parent(parent_pid: int, server: ThreadingHTTPServer) -> None:
    if parent_pid <= 1:
        return
    while True:
        time.sleep(2)
        if os.getppid() != parent_pid:
            server.shutdown()
            return


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--listen-port', type=int, required=True)
    parser.add_argument('--mode', choices=('service', 'hybrid'), default='service')
    parser.add_argument('--instance-name', default='Codex Agent')
    parser.add_argument('--instance-id', default='')
    parser.add_argument('--codex-home', required=True)
    parser.add_argument('--workspace', default='/sandbox/workspace')
    parser.add_argument('--parent-pid', type=int, default=0)
    args = parser.parse_args()

    client = CodexAppServerClient(args.codex_home, args.workspace)
    server = ThreadingHTTPServer(('127.0.0.1', args.listen_port), make_handler(client, args))

    def handle_signal(_signum, _frame):
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    if args.parent_pid:
        threading.Thread(target=watch_parent, args=(args.parent_pid, server), daemon=True).start()

    _log(
        'INFO',
        'codex-bridge',
        f'listening port={args.listen_port} mode={args.mode} instance={args.instance_name} ({args.instance_id})',
    )
    try:
        server.serve_forever()
    finally:
        _log('INFO', 'codex-bridge', 'shutting down')
        server.server_close()
        client.close()


if __name__ == '__main__':
    main()
