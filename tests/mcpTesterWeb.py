"""Exercise the browser tester through its public launcher and an isolated counting MCP."""
import argparse
import base64
import hashlib
from pathlib import Path
import json
import os
import shutil
import signal
import socket
import subprocess
import tempfile
from threading import Thread
import time
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import uuid
from wikiStudioMcp import CountingMcp, ThreadingHTTPServer, calls


# Local OAuth fixture. Verify OpenAF exchanges the PKCE verifier received by this server.
class ProtectedCounter(CountingMcp):
    def reply(self, body):
        data = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        root = f"http://127.0.0.1:{self.server.server_port}"
        if "oauth-protected-resource" in self.path:
            self.reply({"resource": root + "/protected", "authorization_servers": [root]})
        elif "openid-configuration" in self.path or "oauth-authorization-server" in self.path:
            self.reply({"issuer": root, "authorization_endpoint": root + "/authorize", "token_endpoint": root + "/token"})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path == "/token":
            params = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
            verifier = params["code_verifier"][0]
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
            if challenge != self.server.challenge or params["code"] != ["fixture-code"]:
                self.send_error(400)
                return
            self.reply({"access_token": "fixture-access", "token_type": "Bearer", "expires_in": 3600})
        elif self.path == "/protected" and self.headers.get("Authorization") != "Bearer fixture-access":
            self.send_response(401)
            self.send_header("WWW-Authenticate", f'Bearer resource_metadata="http://127.0.0.1:{self.server.server_port}/.well-known/oauth-protected-resource"')
            self.end_headers()
        else:
            super().do_POST()


def run(base, tmp, browser, result_limit=None, inspector_only=False):
    remote = ThreadingHTTPServer(("127.0.0.1", 0), ProtectedCounter)
    Thread(target=remote.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{remote.server_port}/test"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
    env["MCPTEST_TOKEN"] = token
    fixture = tmp / "mcp-report-preview.yaml"
    shutil.copyfile(base / "examples/mcp-report-preview.yaml", fixture)
    config = json.dumps([{"id": "Counter", "type": "remote", "url": url},
                         {"id": "Math", "type": "ojob", "options": {"job": "mcps/mcp-math.yaml"}},
                         {"id": "Preview", "type": "stdio", "cmd": ["ojob", str(fixture)]}], separators=(",", ":"))
    log = tmp / "server.log"
    extras = []
    tokenizer = os.environ.get("MCP_TEST_JTOKKIT_JAR")
    if tokenizer:
        helper = tmp / "local-tokenizer.js"
        helper.write_text("af.externalAddClasspath(" + json.dumps(Path(tokenizer).resolve().as_uri()) + ")")
        extras = ["libs=" + str(helper)]
    if result_limit is not None:
        extras.append(f"mcptestmaxresultmib={result_limit}")
    proc = subprocess.Popen(["opack", "exec", str(base), "mcptest=true", f"onport={port}", "mcp=" + config,
                             "openbrowser=false", f"homedir={tmp}", *extras], cwd=tmp, env=env, stdout=log.open("w"),
                            stderr=subprocess.STDOUT, start_new_session=True)
    session = ""

    def api(route, post=None, status=200, owner=None, credential=token):
        req = Request(origin + "/api/v1/tester/" + route, data=json.dumps(post).encode() if post is not None else None,
                      headers={"Authorization": "Bearer " + credential, "Content-Type": "application/json",
                               "X-Tester-Session": session if owner is None else owner})
        try:
            response = urlopen(req, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            result = json.load(response)
            assert response.status == status, (route, response.status, result)
            return result

    def operation(action, *, answer=False, login=False, **params):
        req = dict(action=action, id=str(uuid.uuid4()), **params)
        api("run", req)
        api("run", req)
        for _ in range(160):
            result = api("state")
            if login and result["run"].get("loginURL"):
                fields = parse_qs(urlsplit(result["run"]["loginURL"]).query)
                assert fields["code_challenge_method"] == ["S256"]
                remote.challenge = fields["code_challenge"][0]
                callback = fields["redirect_uri"][0] + "?" + urlencode({"code": "fixture-code", "state": fields["state"][0]})
                with urlopen(callback, timeout=5) as response:
                    assert response.status == 200
                login = False
            if answer and result.get("prompt"):
                api("answer", {"id": result["prompt"]["id"], "action": "accept", "content": {"format": "summary"}})
            if result["run"]["state"] != "running":
                return result
            time.sleep(.15)
        raise AssertionError("Operation timed out: " + action)

    try:
        for _ in range(200):
            try:
                with urlopen(origin, timeout=1) as page:
                    assert "MCP Tester" in page.read().decode()
                break
            except (URLError, TimeoutError):
                if proc.poll() is not None:
                    raise AssertionError("Launcher exited: " + log.read_text()[:2500])
                time.sleep(.2)
        else:
            raise AssertionError("Startup timed out: " + log.read_text()[:2500])
        api("open", {}, 401, credential="")
        for path in ("/api/v1/wikis", "/studio.js", "/advanced.js"):
            try:
                urlopen(Request(origin + path, headers={"Authorization": "Bearer " + token}))
            except HTTPError as error:
                assert error.code == 404, (path, error.code)
            else:
                raise AssertionError("Unexpected management route: " + path)
        opened = api("open", {})
        session = opened["session"]
        other = api("open", {})["session"]
        selected = next(i["id"] for i in opened["connections"] if i["label"] == "Counter")
        info = operation("connect", connection=selected)["run"]
        assert info.get("value", {}).get("tools", [{}])[0].get("name") == "report", info
        assert info["value"]["protocol"] and info["value"]["features"]
        raw = {"rows": [{"name": "a", "n": 0}, {"name": "b", "n": 2}]}
        for fmt in ("toon", "yaml", "json", "slon"):
            formatted = api("convert", {"value": raw, "to": fmt})
            assert api("convert", {"source": formatted["text"], "from": fmt, "to": "json"})["value"] == raw
        for value in (None, False, 0, "0", "true", ["x", None, ""], {"a:b": ["a'b", 'x"y', "a | b", False, 0]}):
            encoded = api("convert", {"value": value, "to": "slon"})
            assert api("convert", {"source": encoded["text"], "from": "slon", "to": "json"})["value"] == value
        r = operation("call", name="report", arguments={"label": "test", "count": 0, "enabled": False})
        assert r["run"]["value"]["structuredContent"]["tickets"] and len(calls) == 1, r
        assert r["stats"]["report"]["completed"] == 1 and not api("state", owner=other)["stats"]
        r = operation("call", name="report", arguments={"label": "test", "mode": "error"})
        assert r["stats"]["report"]["failed"] == 1 and len(calls) == 2, r
        assert operation("call", name="report", arguments={})["run"]["state"] == "failed" and len(calls) == 2
        call = {"name": "report", "arguments": {}, "payload": raw}
        for fmt in ("json", "yaml", "slon", "toon"):
            source = api("convert", {"value": raw, "to": fmt})["text"]
            detected = api("detect", {"source": source})
            assert detected["value"] == raw, (fmt, source, detected)
            fenced = api("detect", {"source": "```" + fmt + "\n" + source + "\n```"})
            assert fenced == {"format": fmt, "value": raw}, fenced
        original = '  { "rows": [   1, 2   ] }  '
        counts = api("compare", dict(call, payload=original))
        assert counts["captured"]["result"] > counts["rows"][0]["result"], counts
        text_call = dict(call, payload=original)
        assert api("simulate", {"calls": [text_call]}) == api("simulate", {"calls": [dict(text_call, format="text")]})
        for source in ("", "Please check this", "Note: ask again later", "{invalid json", "### Heading"):
            assert api("detect", {"source": source}) == {"format": "raw"}, source
        for source in ("[(a: 1)]", "[\n(a: 1) |\n(a: 2)\n]"):
            parsed = api("convert", {"source": source, "from": "slon", "to": "json"})["value"]
            assert api("detect", {"source": source}) == {"format": "slon", "value": parsed}
        if tokenizer:
            assert "cl100k_base" in opened["encodings"] and "o200k_base" in opened["encodings"]
            for encoding in opened["encodings"]:
                measured = api("compare", dict(call, payload="This is a sample sentence.", encoding=encoding))
                assert measured["captured"]["result"] == 6 and not measured["rows"]
        compare = api("compare", call)
        assert [row["format"] for row in compare["rows"]] == ["json", "yaml", "toon", "slon"]
        sim = api("simulate", {"system": "Help me", "calls": [call, dict(call, parallel=True, format="slon"), dict(call, payload=json.dumps(raw), format="document-slon")]})
        assert len(sim["rows"]) == 3 and sim["next"] == sim["rows"][-1]["total"]
        assert sim["cumulative"] == sum(row["total"] for row in sim["rows"])
        # Exact serialized boundary and a response larger than the HTTP listener's usual 8 MiB.
        mib = 1024 * 1024
        overhead = len('{"content":[{"type":"text","text":""}]}')
        limit = 6 if result_limit is None else result_limit
        for size in (6 * mib, 6 * mib + 1, 9 * mib):
            count = size - overhead
            large = operation("call", name="report", arguments={"label": "size", "mode": "large", "count": count})["run"]
            assert large["state"] == "completed", (size, large.get("error"))
            if limit and size > limit * mib:
                assert large["omitted"] == f"The result exceeded the {limit} MiB inspector limit."
                assert "value" not in large
            else:
                assert large["value"]["content"][0]["text"] == "x" * count
        # Browser clients retrieve large captures separately and can retry the same download.
        capture = operation("call", name="report", arguments={"label": "stream", "mode": "large", "count": mib}, streamResult=True)["run"]
        if limit == 0 or limit * mib >= mib + overhead:
            route = "result?id=" + capture["id"]
            assert "value" not in capture and capture["resultBytes"] == mib + overhead
            api(route, status=404, owner=other)
            api(route, status=401, credential="")
            for _ in range(2):
                assert len(api(route)["content"][0]["text"]) == mib
            small = operation("call", name="report", arguments={"label": "small"}, streamResult=True)["run"]
            assert "value" in small and "resultBytes" not in small
            api(route, status=404)
        # Cross an encoder chunk boundary with a surrogate pair and enforce the cap in UTF-8 bytes.
        count = 4 * mib
        capture = operation("call", name="report", arguments={"label": "unicode", "mode": "large", "count": count,
                            "query": {"nested": "unicode"}}, streamResult=True)["run"]
        if limit and limit * mib < 65535 + 4 + 2 * count + len('"}]}'):
            assert capture["omitted"] and "resultBytes" not in capture
        else:
            result = api("result?id=" + capture["id"])
            source = result["content"][0]["text"]
            assert source == "x" * (65535 - len('{"content":[{"type":"text","text":"')) + "🌱" + "é" * count
            assert capture["resultBytes"] == len(source.encode()) + overhead
        print(f"PASS: browser inspector response delivery with {limit} MiB limit (0 = unlimited)")
        if browser:
            subprocess.run(
                ["oaf", "-f", str(Path(__file__).with_name("run.js")), "--", "mcpTesterBrowser", origin, token, str(tmp),
                 "--inspector", str(limit)], check=True, timeout=90,
            )
        if inspector_only:
            return
        first = session
        session = other
        preview = next(i["id"] for i in opened["connections"] if i["label"] == "Preview")
        state = operation("connect", connection=preview)["run"]
        assert state["state"] == "completed", state
        skills = operation("skills")["run"]["value"]["skills"]
        skill = skills[0]["uri"]
        assert operation("verify", skill=skill)["run"]["value"]["ok"]
        assert "report_preview" in operation("skillFile", skill=skill, uri=skill)["run"]["value"]["text"]
        finished = operation("call", name="report_preview", arguments={}, answer=True)
        assert finished["run"]["state"] == "completed", finished
        assert "9 of 12" in json.dumps(finished["run"]["value"]), finished
        assert finished["stats"]["report_preview"]["calls"] == 1
        assert any(e["direction"] == "input" for e in finished["events"])
        api("close", {})
        session = api("open", {})["session"]
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            callback = f"http://127.0.0.1:{sock.getsockname()[1]}/callback"
        state = operation("connect", url=url.replace("/test", "/protected"), auth="oauth2", clientId="fixture",
                          redirectURI=callback, login=True)["run"]
        assert state["state"] == "completed" and not state.get("loginURL"), state
        api("close", {})
        session = api("open", {})["session"]
        math = next(i["id"] for i in opened["connections"] if i["label"] == "Math · mcp-math.yaml")
        connection = operation("connect", connection=math)["run"]
        assert connection["state"] == "completed", connection
        summed = operation("call", name="calculate", arguments={"operation": "add", "values": [2, 3]})
        assert summed["run"]["state"] == "completed" and "5" in json.dumps(summed["run"]["value"]), summed["run"]
        api("close", {})
        session = first
        if browser:
            subprocess.run(
                ["oaf", "-f", str(Path(__file__).with_name("run.js")), "--", "mcpTesterBrowser", origin, token, str(tmp)],
                check=True, timeout=140,
            )
        api("close", {})
        api("state", status=410)
        print("PASS: public launcher, authentication, sessions, capabilities, real calls, verified skills, task input, OAuth callback, stats, conversions and LLM replay")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=20)
        remote.shutdown()


# A local model asks for the advertised MCP tool, then answers using its result.
class FlowModel(CountingMcp):
    def do_POST(self):
        if self.path == "/mcp":
            return super().do_POST()
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if body.get("stream"):
            frames = [
                {"choices": [{"index": 0, "delta": {"role": "assistant", "content": "Café 🌱"}}]},
                {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]},
            ]
            if body.get("stream_options", {}).get("include_usage"):
                frames.append({"choices": [], "usage": {"prompt_tokens": 21, "completion_tokens": 2,
                               "prompt_tokens_details": {"cached_tokens": 0}}})
            data = ("".join("data: " + json.dumps(f, ensure_ascii=False) + "\n\n" for f in frames) + "data: [DONE]\n\n").encode()
            self.server.stream_size = len(data)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        assert "stream_options" not in body
        tool = next((t["function"]["name"] for t in body.get("tools", []) if "report" in t["function"]["name"]), None)
        invoke = tool and not any(m["role"] == "tool" for m in body["messages"])
        message = {"role": "assistant", "content": "Flow fixture complete."}
        if invoke:
            message.update(content=None, tool_calls=[{"id": "test-call", "type": "function",
                           "function": {"name": tool, "arguments": '{"label":"private-flow","mode":"text"}'}}])
        payload = {"id": "fixture", "model": "fixture", "choices": [{"index": 0, "message": message,
                   "finish_reason": "tool_calls" if invoke else "stop"}], "usage": {"prompt_tokens": 13,
                   "prompt_tokens_details": {"cached_tokens": 4}, "completion_tokens": 5, "total_tokens": 18}}
        data = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
        self.server.sizes.append((len(json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode()), len(data)))
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


# Exercise normal authenticated chat, model, and MCP routes in a disposable conversation.
def chat_boundary(base, tmp, browser):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    token = uuid.uuid4().hex
    model = ThreadingHTTPServer(("127.0.0.1", 0), FlowModel)
    model.sizes = []
    Thread(target=model.serve_forever, daemon=True).start()
    remote = f"http://127.0.0.1:{model.server_port}"
    env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
    env["OAF_MODEL"] = json.dumps({"type": "openai", "model": "fixture", "key": "fixture", "url": remote + "/v1",
                                   "streamUsage": True})
    mcp = json.dumps({"type": "remote", "url": remote + "/mcp"}, separators=(",", ":"))
    log = tmp / "chat.log"
    proc = subprocess.Popen(["ojob", str(base / "mini-a-web.yaml"), f"onport={port}", "webadvanced=true",
                             "webtoken=" + token, "chatbotmode=true", "usetools=true", "useutils=false", "mcp=" + mcp,
                             "usestream=false", "usehistory=false", "sessionprewarm=false", "maxsteps=3",
                             f"homedir={tmp}", f"webadvancedpath={tmp}/advanced"], cwd=tmp, env=env, stdout=log.open("w"), stderr=subprocess.STDOUT,
                            start_new_session=True)
    session = str(uuid.uuid4())
    action = {"action": "call-flow", "uuid": session}

    def post(path, body, credential=token, timeout=10):
        req = Request(origin + path, data=json.dumps(body).encode(), headers={
            "Content-Type": "application/json", "x-mini-a-token": credential})
        with urlopen(req, timeout=timeout) as response:
            return json.load(response)

    try:
        # A static asset can be served before the Advanced HTTP handler is registered.
        for _ in range(150):
            try:
                with urlopen(origin + "/call-views.js?raw=true", timeout=1) as response:
                    ready = b"function MiniACallViews" in response.read()
                if ready:
                    unauthorized = post("/advanced", action, "", timeout=1)
                    break
            except (TimeoutError, URLError, json.JSONDecodeError):
                pass
            if proc.poll() is not None:
                break
            time.sleep(.2)
        else:
            raise AssertionError("Chat startup timed out: " + log.read_text()[-2000:])
        assert proc.poll() is None, log.read_text()[-2000:]
        assert unauthorized["error"] == "unauthorized"
        for path in ("/mcptest/index.html", "/studio/index.html", "/api/v1/tester/open", "/api/v1/wikis"):
            req = Request(origin + path, headers={"x-mini-a-token": token, "Authorization": "Bearer " + token},
                          data=b"{}" if path.endswith("/open") else None)
            try:
                with urlopen(req, timeout=5) as response:
                    raise AssertionError((path, response.status, response.read(100)))
            except HTTPError as error:
                assert error.code in (403, 404, 405), (path, error.code)
        assert post("/advanced", action)["calls"] == []
        assert "error" not in post("/prompt", {"uuid": session, "prompt": "Fetch the report, then answer."})
        for _ in range(120):
            records = post("/advanced", action)["calls"]
            if records and not post("/advanced", dict(action, action="snapshot"))["busy"]:
                break
            time.sleep(.2)
        kinds = [r["kind"] for r in records]
        assert kinds[:3] == ["llm", "mcp", "llm"] and kinds.count("mcp") == 1, (kinds, log.read_text()[-1500:])
        llms = [r for r in records if r["kind"] == "llm"]
        assert [(r["input_bytes"], r["output_bytes"]) for r in llms] == model.sizes
        assert all((r["prompt_tokens"], r["completion_tokens"], r["cached_tokens"]) == (13, 5, 4) for r in llms)
        assert records[1]["input_bytes"] > 0 and records[1]["output_bytes"] > 0
        assert not any(r["failed"] for r in records)
        assert "private-flow" not in json.dumps(records)
        assert post("/advanced", dict(action, uuid=str(uuid.uuid4())))["calls"] == []
        # Exercise the provider adapter's normal streaming reader and actual UTF-8 SSE payload.
        script = ('load(' + json.dumps(str(base / "js/web/mini-a-call-flow.js")) + ');'
                  'var flow = new MiniAWebCallFlow(), llm = $llm();'
                  'flow.model(llm, "main", llm.promptStreamWithStats, ["Hello"], {streamUsage:true});'
                  'print(JSON.stringify(flow.snapshot().calls))')
        streamed = subprocess.run(["oaf", "-c", script], cwd=tmp, env=env, check=True, capture_output=True, timeout=20)
        row, = json.loads(streamed.stdout)
        assert row["stream"] and (row["prompt_tokens"], row["completion_tokens"], row["cached_tokens"]) == (21, 2, 0)
        assert row["output_bytes"] == model.stream_size
        # Exercise the model-definition opt-in through the authenticated Advanced web session.
        streaming = dict(action, uuid=str(uuid.uuid4()))
        snapshot = dict(streaming, action="snapshot")
        settings = dict(streaming, action="settings", requestId=str(uuid.uuid4()), values={"usestream": True})
        assert post("/advanced", settings).get("accepted")
        for _ in range(120):
            if not post("/advanced", snapshot)["busy"]:
                break
            time.sleep(.2)
        assert "error" not in post("/prompt", {"uuid": streaming["uuid"], "prompt": "Say hello."})
        for _ in range(120):
            streamed_rows = post("/advanced", streaming)["calls"]
            if streamed_rows and not post("/advanced", snapshot)["busy"]:
                break
            time.sleep(.2)
        assert any(row.get("stream") and row.get("completion_tokens") == 2 for row in streamed_rows), (
            streamed_rows, log.read_text()[-1500:])
        if browser:
            subprocess.run(
                ["oaf", "-f", str(Path(__file__).with_name("run.js")), "--", "mcpTesterBrowser", origin, token, str(tmp),
                 "--advanced", session],
                check=True, timeout=85,
            )
        print("PASS: authenticated Advanced model → MCP → model flow, provider token counts, byte sizes and isolated sessions")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=20)
        model.shutdown()
        model.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--chat", action="store_true")
    parser.add_argument("--browser", action="store_true")
    parser.add_argument("--result-limit-mib", type=int, help="Override the browser inspector limit for this test run")
    parser.add_argument("--inspector-only", action="store_true", help="Finish after checking result delivery")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="mcp-tester-") as directory:
        run(args.base.resolve(), Path(directory), args.browser, args.result_limit_mib, args.inspector_only)
        if args.chat:
            chat_boundary(args.base.resolve(), Path(directory), args.browser)
