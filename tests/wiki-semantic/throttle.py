"""Exercise the native provider's unmetered quota envelope and an explicit reopen."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        assert self.path == "/api/chat"
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(body["messages"])
        count = len(self.server.requests)
        if count == 1:
            status = 429
            reply = {"error": "weekly usage limit reached PRIVATE_DIAGNOSTIC"}
        else:
            status = 200
            # A generated error-shaped answer with usage is still a charged, invalid answer.
            content = {"error": "too many requests"} if count == 2 else {"claims": []}
            message = dict(role="assistant", content=json.dumps(content))
            reply = dict(model="fixture", message=message, done=True, prompt_eval_count=120, eval_count=8)
        data = json.dumps(reply).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def run(env):
    output = subprocess.check_output(["oaf", "-f", "tests/wiki-semantic/run.js"], env=env, text=True, timeout=100)
    assert "PRIVATE_DIAGNOSTIC" not in output
    rows = [json.loads(line[7:])["receipt"] for line in output.splitlines() if line.startswith("RESULT ")]
    return rows[-1]


with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
    server.requests = []
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        root = Path(tmp).resolve()
        (root / "wiki").mkdir()
        (root / "wiki/rfc123.md").write_text("# Test\n\nA bus carries data.\n")
        env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
        model = dict(type="ollama", model="fixture", url=f"http://127.0.0.1:{server.server_port}")
        env.update(ROOT=str(root / "wiki"), MINIA_DISCOVERY_DIR=str(root / "state"), ROLE="main",
                   OAF_MODEL=json.dumps(model), CORPUS="snapshot", ALL="yes", CALLS="5", REFRESHES="0", REOPEN="no")
        stopped = run(env)
        assert stopped["incompleteReason"] == "provider_limited" and len(server.requests) == 1
        assert stopped["budget"]["childTokens"] == 18432 and not stopped["passageCoverage"]["modelExamined"]
        assert not stopped["passageCoverage"]["modelComplete"]
        assert all(b"PRIVATE_DIAGNOSTIC" not in f.read_bytes() for f in (root / "state").rglob("*") if f.is_file())
        env.update(REOPEN="yes", REFRESHES="1", CONFIRM_REVISION=stopped["revision"])
        reopened = run(env)
        assert len(server.requests) == 3 and server.requests[0] == server.requests[1]
        assert reopened["budget"]["childTokens"] == 36864 and reopened["budget"]["outputTokens"] == 16
        assert reopened["rounds"][0]["error"] == "invalid_decision" and reopened["passageCoverage"]["modelComplete"]
        print("PASS unmetered throttle, redaction, charged invalid response and explicit reopen")
    finally:
        server.shutdown()
