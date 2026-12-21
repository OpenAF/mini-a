"""Loopback web -> OpenAF MCP transport regression. No provider or external MCP required."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
seen = []
redirected = []


class MCP(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        redirected.append(self.path)
        self.send_error(404)

    def do_POST(self):
        message = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        method = message['method']
        headers = {k.lower(): v for k, v in self.headers.items()}
        seen.append((self.path, method, headers, message.get('params', {}).get('name')))
        if method == 'initialize':
            result = dict(protocolVersion='2025-06-18', capabilities={'tools': {}},
                          serverInfo=dict(name='fixture', version='1'))
        elif method == 'tools/list':
            prefix = self.path[1:].replace('-', '_')
            result = {'tools': [dict(name=prefix + '_' + name, description=name,
                                     inputSchema={'type': 'object', 'properties': {}},
                                     annotations={'readOnlyHint': name != 'save_item'})
                                for name in ['inspect_item', 'save_item', 'redirect']]}
        elif method == 'tools/call':
            if message['params']['name'].endswith('_redirect'):
                self.send_response(302)
                self.send_header('Location', '/outside')
                self.end_headers()
                return
            result = {'content': [{'type': 'text', 'text': 'ok'}]}
        else:
            result = {}
        body = json.dumps(dict(jsonrpc='2.0', id=message.get('id'), result=result)).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


# Replace only the model loop. Keep the web job, prewarm, agent init, HITL, dispatch and $mcp.
START = """
// Load the public facade before patching so cold Advanced commands see the same agent as prewarm.
MiniALauncher.loadAgent(__miniAPackageRoot)
MiniA.prototype.start = function(args) {
  if (!this._isInitialized) this.init(args)
  this.setHitlFn(function(record) {
    log("Fixture review " + stringify(record, __, ""))
    return "approve"
  })
  var agent = this
  var suffix = args.goal === "write" ? "_save_item" : "_inspect_item"
  var tools = args.goal === "reject" ? [] : Object.keys(this.mcpToolToConnection).filter(name => name.endsWith(suffix))
  tools.forEach(function(tool) {
    var id = agent.mcpToolToConnection[tool]
    if (!id) throw new Error("Missing fixture tool")
    var client = agent._mcpConnections[id]
    var meta = { requestHeaders: { "X-RoUtE": "forged", "hitl-approval-id": "forged", "X-Trace": "kept" } }
    var result = agent._invokeMcpTool(id, client, agent._toolInfoByName[tool], {}, __, { meta: meta })
    if (!result || result.error) throw new Error("Dispatch failed")
  })
  if (args.goal === "read") {
    var redirect = this._mcpConnections[this.mcpToolToConnection.remote_redirect]
    try { redirect.callTool("remote_redirect", {}) } catch (ignoreExpectedRedirect) {}
  }
  if (args.goal === "reject") {
    this.setHitlFn(function() { return "reject" })
    var id = this.mcpToolToConnection.remote_save_item
    var blocked = this._invokeMcpTool(id, this._mcpConnections[id], this._toolInfoByName.remote_save_item, {})
    if (!blocked.blocked) throw new Error("Missing rejection")
    log("Fixture rejection blocked")
  }
  return { answer: "done" }
}
"""


def verify(tmp, mcp_port):
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
    base = f'http://127.0.0.1:{port}/'
    types = ['remote', 'http', 'sse', 'streamable-http', 'implicit']
    configs = []
    for kind in types:
        config = dict(url=f'http://127.0.0.1:{mcp_port}/{kind}',
                      auth={'type': 'bearer', 'token': 'shared'},
                      options=dict(requestHeaders={'ToKen': 'static', 'X-ROUTE': 'static', 'X-Keep': 'unchanged',
                                                   'Authorization': 'static', 'HITL-Approval-Id': 'stale'}))
        if kind != 'implicit':
            config['type'] = kind
        configs.append(config)
    model = "(type: ollama, model: fixture, url: 'http://127.0.0.1:1')"
    options = dict(onport=port, webadvanced=True, webtoken='fixture-web', webadvancedpath=str(tmp / 'advanced'),
                   historypath=str(tmp / 'history'), homedir=str(tmp), usestream=False, sessionprewarm=True,
                   useutils=False, usetools=True, useshell=False, model=model, hitl='auto',
                   mcp=json.dumps(configs), mcpheaders='Token,X-Route,Authorization', logpromptheaders='token,X-Route,authorization')
    script = f"""
var config = io.readFileYAML("mini-a-web.yaml")
var job = config.jobs.filter(job => job.name === "Load web libraries")[0]
job.exec = job.exec.replace(/var miniALibraryRoot = .+/, 'var miniALibraryRoot = "{ROOT}"') + "\\n" + {json.dumps(START)}
config.todo.forEach(function(job) {{
  if (isMap(job) && isDef(job["(httpdStart     )"])) job["((host          ))"] = "127.0.0.1"
}})
io.writeFileYAML("{tmp}/fixture.yaml", config)
oJob("{tmp}/fixture.yaml", {json.dumps(options)})
"""
    (tmp / 'fixture.js').write_text(script)
    env = dict(os.environ, OAF_MODEL=model, OAF_LC_MODEL=model, OAF_VAL_MODEL=model, OAF_DECIDE_MODEL=model, OAF_VISUAL_MODEL=model)
    users = [(str(uuid.uuid4()), 'secret-alpha'), (str(uuid.uuid4()), 'secret-beta')]

    def request(route, session_id, token=None, **data):
        headers = {'Content-Type': 'application/json', 'X-Mini-A-Token': 'fixture-web', 'X-Route': 'private-route'}
        if token:
            headers['Token'] = token
            headers['Authorization'] = 'Bearer ' + token
        payload = json.dumps(dict(uuid=session_id, **data)).encode()
        req = urllib.request.Request(base + route, data=payload, headers=headers)
        with urllib.request.urlopen(req, timeout=15) as response:
            raw = response.read().decode()
            assert all(value not in raw for value in ['private-route', 'secret-alpha', 'secret-beta'])
            return json.loads(raw)

    def run(user):
        session, token = user
        # Start one session from an Advanced command without any prior prewarm.
        if user == users[0]:
            assert request('prepare', session, token).get('prepared')
        for goal in ['write', 'read', 'reject']:
            if goal == 'write':
                receipt = request('advanced', session, token, action='command', command=goal, requestId='command')
                assert receipt.get('accepted'), receipt
            else:
                receipt = request('prompt', session, token, prompt=goal)
                assert receipt.get('runId'), receipt
            for _ in range(200):
                data = request('result', session, token)
                if data.get('status') == 'finished' and data.get('runId') and (goal == 'write' or data['runId'] == receipt['runId']):
                    assert data['outcome'] == ('failure' if goal == 'reject' else 'success'), data
                    break
                time.sleep(.05)
            else:
                raise AssertionError(data)
        assert 'error' in request('prompt', session, prompt='read')
        assert 'error' in request('advanced', session, 'changed', action='command', command='write', requestId='command')
        assert 'error' in request('advanced', session, 'changed', action='command', command='read', requestId='bad')
        settings = request('advanced', session, token, action='snapshot')['settings']
        assert next(row for row in settings if row['name'] == 'mcpheaders')['readOnly']

    @contextmanager
    def server():
        with (tmp / 'server.log').open('a+') as log:
            proc = subprocess.Popen(['oaf', '-f', str(tmp / 'fixture.js')], cwd=ROOT, env=env,
                                    stdout=log, stderr=subprocess.STDOUT)
            try:
                for _ in range(150):
                    try:
                        request('result', users[0][0])
                        break
                    except (urllib.error.URLError, json.JSONDecodeError):
                        if proc.poll() is not None:
                            raise AssertionError('Server exited')
                        time.sleep(.1)
                else:
                    raise AssertionError('Server did not start')
                yield
            except Exception:
                print((tmp / 'server.log').read_text()[-1500:])
                raise
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()

    with server():
        assert 'error' in request('prepare', users[0][0])
        assert 'error' in request('prompt', users[0][0], prompt='read')
        assert not seen
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(run, users))
        session, token = users[0]
        other, changed = users[1]
        for invalid in [None, changed]:
            for action in ['snapshot', 'sessions', 'result', 'trace', 'stop']:
                response = request('advanced', session, invalid, action=action, sequence=1)
                assert 'MCP' in response.get('error', ''), response
            for route, data in [('result', {}), ('result', {'request': 'stop'}),
                                ('load-history', {'history': []}), ('clear', {'force': True})]:
                assert 'MCP' in request(route, session, invalid, **data).get('error', '')
        # An unauthorized stream must fail before emitting ready or replaying events.
        headers = {'X-Mini-A-Token': 'fixture-web', 'Token': changed,
                   'Authorization': 'Bearer ' + changed, 'X-Route': 'private-route'}
        stream = urllib.request.Request(base + 'stream?uuid=' + session, headers=headers)
        with urllib.request.urlopen(stream, timeout=5) as response:
            assert b'error' in response.readline()
        listing = request('advanced', session, token, action='sessions')
        assert [item['uuid'] for item in listing['sessions']] == [session], listing
        assert 'error' in request('advanced', session, token, action='session-preview', session=other)

    # Restart with empty in-memory bindings and both journals on disk.
    with server():
        assert 'error' in request('prepare', session, changed)
        assert 'error' in request('advanced', session, changed, action='snapshot')
        assert 'error' in request('prompt', session, changed, prompt='read')
        assert request('advanced', session, token, action='snapshot')['sequence'] > 0
        (tmp / 'advanced' / '.mcp-owners' / other).unlink()
        assert 'error' in request('advanced', other, token, action='snapshot')

    for path in tmp.rglob('*'):
        if path.is_file():
            assert all(value not in path.read_bytes() for value in [b'private-route', b'secret-alpha', b'secret-beta']), path
    assert (tmp / 'server.log').read_text().count('Fixture rejection blocked') == len(users)
    assert not redirected, redirected
    for _, _, headers, _ in seen:
        assert headers.get('token') in [user[1] for user in users], headers
        assert headers.get('authorization') == 'Bearer ' + headers['token'], headers
        assert headers.get('x-route') == 'private-route' and headers.get('x-keep') == 'unchanged', headers
    for _, token in users:
        records = [(path, method, headers, name) for path, method, headers, name in seen if headers['token'] == token]
        for kind in types:
            methods = [method for path, method, _, _ in records if path == '/' + kind]
            assert 'initialize' in methods and 'tools/list' in methods, (kind, methods)
            calls = [name for path, method, _, name in records if path == '/' + kind and method == 'tools/call']
            prefix = kind.replace('-', '_')
            expected = [prefix + '_save_item', prefix + '_inspect_item']
            if kind == 'remote':
                expected.append('remote_redirect')
            assert calls == expected, calls
        for _, method, headers, name in records:
            if method == 'tools/call' and name != 'remote_redirect':
                assert headers.get('x-trace') == 'kept'
            if name and name.endswith('_save_item'):
                assert str(uuid.UUID(headers['hitl-approval-id'])) in (tmp / 'server.log').read_text()
            else:
                assert 'hitl-approval-id' not in headers
    print('PASS simultaneous Advanced and Simple submissions, MCP HTTP headers and single-call HITL grants')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), MCP) as server, tempfile.TemporaryDirectory() as directory:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            verify(Path(directory), server.server_port)
        finally:
            server.shutdown()
