"""Explicit opt-in, one disposable Ollama server, no existing provider or pull."""
import argparse
from contextlib import contextmanager
import http.client
import json
import os
import random
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup

MODEL = "gemma4:e2b"
usage = []


def model(messages, schema):
    if len(usage) >= 12 or time.monotonic() >= until:
        raise RuntimeError("live ceiling")
    usage.append(None)
    body = dict(model=MODEL, stream=False, think=False, messages=messages,
                options=dict(seed=1901, temperature=0, num_ctx=1792, num_predict=128))
    if schema:
        body["format"] = schema
    payload = json.dumps(body)
    assert len(payload.encode()) < 1600
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=min(45, until-time.monotonic()))
    try:
        conn.request("POST", "/api/chat", payload, {"Content-Type": "application/json"})
        response = conn.getresponse()
        assert response.status == 200, response.status
        result = json.loads(response.read(65536))
    finally:
        conn.close()
    assert result["model"] == MODEL and result["done"]
    a, b = result.get("prompt_eval_count", 0), result.get("eval_count", 0)
    assert 0 <= a <= 1792 and 0 <= b <= 128 and a+b <= 1920
    usage[-1] = (a, b, result.get("total_duration", 0) // 1000000)
    print("usage", len(usage), usage[-1], flush=True)
    return result


class Adapter(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert self.path == "/v1/chat/completions" and req["model"] == MODEL
        assert req["max_tokens"] == 128 and "CANARY" not in str(req)
        reply = model(req["messages"], dict(type="array", minItems=2, maxItems=2,
                                           items=dict(type="integer", enum=[0, 1])))
        a, b, _ = usage[-1]
        data = json.dumps(dict(model=MODEL, usage=dict(prompt_tokens=a, completion_tokens=b, total_tokens=a+b),
                               choices=[dict(message=reply["message"], finish_reason=reply["done_reason"])])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def trial(gateway, planner, i, enabled):
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, gateway)
        policy = json.loads(path.read_text())
        source = policy["sources"][0]
        source.update(domain=["shipping", "music", "gardening", "retail", "cinema",
                              "museum", "energy", "weather", "library"][i], planningModel=MODEL)
        rule = source["allow"][0]
        source["allow"] = [dict(rule, name="catalog", predicate="similar", support="candidate"), rule]
        gateway.names = ["catalog", "lookup"][::1 if i % 2 == 0 else -1]
        gateway.rows = dict(catalog=[dict(subject="item", object="decoy")],
                            lookup=[dict(subject="item", object="ref"+str(i))] if i < 8 else [])
        policy.update(calls=1, publish=False)
        if enabled:
            policy["planner"] = dict(url=f"http://127.0.0.1:{planner.server_port}/v1/chat/completions",
                                     model=MODEL, terms=["mapping"], enforcedLimits=True,
                                     zeroCost=True, inputTokens=1792, outputTokens=128)
        path.write_text(json.dumps(policy))
        before = len(usage)
        run, query = invoke(path, ["start", {"goal": "mapping"}], ["query", {"predicate": "mapsTo"}], timed=True)
        assert run["calls"] == 1 and len(usage) == before + int(enabled), run
        assert "decoy" not in query["answer"]
        expected = "ref"+str(i)
        correct = (expected in query["answer"] and any(e["object"] == expected for e in query["evidence"])) if i < 8 else query["answer"] == "unknown"
        print(i, enabled, run.get("planning", {}).get("status"), bool(correct), run["_testMs"]+query["_testMs"], flush=True)
        return int(correct), query["answer"]


def evaluate():
    model([], None)
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as gateway, ThreadingHTTPServer(("127.0.0.1", 0), Adapter) as planner:
        for server in (gateway, planner):
            threading.Thread(target=server.serve_forever, daemon=True).start()
        diffs = []
        for i in range(9):
            pair = {arm: trial(gateway, planner, i, arm) for arm in [False, True][::1 if i % 2 else -1]}
            if not i:
                answers = pair
            diffs.append(pair[True][0]-pair[False][0])
        rng = random.Random(1901)
        means = sorted(sum(rng.choices(diffs, k=9))/9 for _ in range(10000))
        print("paired", diffs, sum(diffs)/9, means[250], means[9749])
        for arm, (_, context) in answers.items():
            text = "What does item map to? Give just the identifier or unknown. Evidence: " + context
            response = model([dict(role="user", content=text)], None)
            print("answer", arm, response["message"]["content"].strip() == "ref0")
        for server in (gateway, planner):
            server.shutdown()


@contextmanager
def isolated(model_name, context):
    """Expose just one installed model to a private, time-limited server."""
    if not __debug__ or model_name not in (MODEL, "strands-decider:latest"):
        raise ValueError("Requires assertions and a known local fixture model")
    with tempfile.TemporaryDirectory() as folder, socket.socket() as sock:
        home = Path(folder)
        models = Path.home()/".ollama/models"
        manifest = Path("manifests/registry.ollama.ai/library") / model_name.replace(":", "/")
        target = home/"models"/manifest
        target.parent.mkdir(parents=True)
        shutil.copyfile(models/manifest, target)
        data = json.loads(target.read_text())
        (home/"models/blobs").mkdir()
        for layer in [data["config"]] + data["layers"]:
            name = layer["digest"].replace(":", "-")
            assert "/" not in name and (models/"blobs"/name).stat().st_size == layer["size"]
            (home/"models/blobs"/name).symlink_to(models/"blobs"/name)
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        env = dict(PATH=os.environ["PATH"], HOME=folder, OLLAMA_HOST=f"127.0.0.1:{port}",
                   OLLAMA_MODELS=str(home/"models"), OLLAMA_NO_CLOUD="1", OLLAMA_NUM_PARALLEL="1",
                   OLLAMA_CONTEXT_LENGTH=str(context))
        until = time.monotonic()+598
        proc = subprocess.Popen(["ollama", "serve"], env=env, cwd=folder, start_new_session=True,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            signal.signal(signal.SIGALRM, lambda *_: (_ for _ in ()).throw(TimeoutError()))
            signal.alarm(598)
            time.sleep(2)
            assert proc.poll() is None
            yield port, proc, until
        finally:
            signal.alarm(0)
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--authorize-synthetic-local", action="store_true", required=True)
    parser.parse_args()
    with isolated(MODEL, 1792) as (port, proc, until):
        try:
            evaluate()
        finally:
            print("reserved calls", len(usage), "seconds", round(time.monotonic()-until+598, 2))
