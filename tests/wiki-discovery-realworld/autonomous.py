"""Transparent loopback budget enforcement for real Mini-A Ollama sessions."""
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import signal
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
from answerFlow import base, env, here, questions
from trial import models
from autonomousScore import action, extract


class Relay(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != "/api/chat":
            return self.send_error(403)
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if body["model"] != models["local"] or body.get("stream"):
            return self.send_error(400)
        body.update(think=False, stream=False)
        if self.server.unload:
            body["keep_alive"] = 0
        body.setdefault("options", {}).update(temperature=0, num_ctx=16384, num_predict=384)
        event = dict(packet=extract(body["messages"]))
        with self.server.lock:
            if len(self.server.events) >= 5:
                return self.send_error(403)
            self.server.events.append(event)
        client = http.client.HTTPConnection("127.0.0.1", 11434, timeout=85)
        try:
            client.request("POST", "/api/chat", json.dumps(body), {"Content-Type": "application/json"})
            response = client.getresponse()
            raw = response.read(1000000)
            if response.status != 200:
                return self.send_error(response.status)
            data = json.loads(raw)
            event.update(action=action(data["message"]), input=data["prompt_eval_count"], output=data["eval_count"],
                         reason=data["done_reason"])
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        finally:
            client.close()


def execute(label, index, unload=False):
    checkout = base / "control" if label == "before" else Path.cwd()
    dest = base / label
    dest.mkdir(exist_ok=True)
    root = str(base / "wiki")
    integration = dict(root=root, wikiontology=True, wikiunifiedretrieval=True, runs=["combined"])
    with ThreadingHTTPServer(("127.0.0.1", 0), Relay) as server, tempfile.TemporaryDirectory(dir=dest) as home:
        server.events = []
        server.unload = unload
        server.lock = threading.Lock()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        model = dict(type="ollama", model=models["local"], url=f"http://127.0.0.1:{server.server_port}")
        config = dict(env, MINIA_WIKI_INTEGRATION=json.dumps(integration), WIKI_ROOT=root,
                      OAF_MODEL=json.dumps(model), QUESTION=questions[index][0], AGENT_HOME=home)
        start = time.monotonic()
        try:
            # OpenAF may fork Java. Bound the whole process group, including the JVM.
            with subprocess.Popen(["oaf", "-f", str(here / "autonomous.js")], cwd=checkout, env=config,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True) as proc:
                try:
                    output, _ = proc.communicate(timeout=180)
                    row = next((json.loads(s[6:]) for s in output.splitlines() if s.startswith("AGENT ")),
                               dict(error="no result"))
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    proc.communicate()
                    row = dict(error="timeout")
        finally:
            server.shutdown()
        row.update(events=server.events, unload=unload, seconds=round(time.monotonic() - start, 3))
        (dest / f"{index}.json").write_text(json.dumps(row))
        print(label, index, len(server.events), str(row.get("error") or row.get("answer"))[:115], flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == [] or sys.argv[1] not in ("before", "after"):
        raise SystemExit("usage: autonomous.py before|after [indices...]")
    indices = list(map(int, sys.argv[2:])) or list(range(len(questions)))
    batch = int(os.environ.get("OLLAMA_BATCH", "0"))
    for n, i in enumerate(indices, 1):
        execute(sys.argv[1], i, batch > 0 and (n % batch == 0 or n == len(indices)))
