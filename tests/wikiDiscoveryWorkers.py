"""Phase 4. Real OpenAF worker processes and deterministic disposable loopback MCPs."""
import base64
import copy
import hashlib
import hmac
import json
import os
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from contextlib import ExitStack, contextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup

ROOT = Path(__file__).resolve().parents[1]


class Slow(Gateway):
    def do_POST(self):
        # Count actual investigative overlap independently of scheduler claims.
        stream = self.rfile
        size = int(self.headers["Content-Length"])
        raw = stream.read(size)
        from io import BytesIO
        self.rfile = BytesIO(raw)
        call = json.loads(raw)["method"] == "tools/call"
        probe = self.server.probe
        if call:
            with probe.lock:
                probe.active += 1
                probe.peak = max(probe.peak, probe.active)
            self.server.waiting.set()
            time.sleep(probe.delay)
        try:
            super().do_POST()
        finally:
            self.rfile = stream
            if call:
                with probe.lock:
                    probe.active -= 1


def sign(key, direction, payload):
    return base64.b64encode(hmac.digest(key.encode(), (direction + "\n" + payload).encode(), "sha256")).decode()


def post(url, data):
    return urllib.request.urlopen(urllib.request.Request(url, data, {"Content-Type": "application/json"}), timeout=7).read()


class Proxy(Gateway):
    """Observe envelopes, simulate old capabilities or drop a completed reply."""
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        server = self.server
        envelope = json.loads(raw)
        assert hmac.compare_digest(envelope["tag"], sign(server.key, "request", envelope["payload"]))
        request = json.loads(envelope["payload"])
        server.trace.append(request)
        server.wire.append(raw)
        if server.mode == "partition" and request["operation"] != "inventory":
            self.send_error(503)
            return
        data = post(server.target, raw)
        if request["operation"] == "verify" and server.mode == "lost":
            assert json.loads(post(server.target, raw)) == json.loads(data)
            self.send_error(503)
            return
        if server.mode in ("old", "missing", "tamper"):
            response = json.loads(json.loads(data)["payload"])
            if server.mode != "tamper":
                response["data"]["capabilities"] = (["run-goal"] if server.mode == "old"
                                                     else ["wiki-discovery-v1", "execution-budget-v1"])
            payload = json.dumps(response)
            tag = sign(server.key, "response", payload) if server.mode != "tamper" else "A" * 44
            data = json.dumps(dict(payload=payload, tag=tag)).encode()
        server.wire.append(data)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def serve(stack, handler):
    server = stack.enter_context(ThreadingHTTPServer(("127.0.0.1", 0), handler))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    stack.callback(server.shutdown)
    return server


@contextmanager
def process(path, name, key):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/discovery"
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_DISCOVERY", "OAF_"))}
    env.update(MINIA_DISCOVERY_PROFILE=str(path))
    env["MINIA_DISCOVERY_TOKEN_" + name] = key
    with tempfile.TemporaryFile() as logs:
        worker = subprocess.Popen(["ojob", str(ROOT / "utils/wikiDiscoveryWorker.yaml"), f"onport={port}"],
                                  env=env, cwd=path.parent, start_new_session=True, stdout=logs, stderr=logs)
        try:
            for _ in range(150):
                if worker.poll() is not None:
                    break
                try:
                    post(url, b"{}")
                    raise AssertionError("unsigned request accepted")
                except urllib.error.HTTPError as error:
                    assert error.code == 403
                    break
                except OSError:
                    time.sleep(.1)
            if worker.poll() is not None:
                logs.seek(0)
                raise AssertionError(logs.read().decode().replace(key, "[redacted]")[-500:])
            yield url
        finally:
            if worker.poll() is None:
                os.killpg(worker.pid, signal.SIGTERM)
            worker.wait(timeout=10)
            logs.seek(0)
            content = logs.read()
            assert key.encode() not in content and b"CANARY" not in content


class Lab:
    def __init__(self, stack):
        self.lock = threading.Lock()
        self.delay = .35
        self.active = self.peak = 0
        self.gateways, self.proxies, self.sources, self.profiles = [], [], [], []
        for i, name in enumerate(("alpha", "beta")):
            gateway = serve(stack, Slow)
            gateway.waiting = threading.Event()
            gateway.probe = self
            path = setup(stack.enter_context(tempfile.TemporaryDirectory()), gateway)
            policy = json.loads(path.read_text())
            source = policy["sources"][0]
            rule = source["allow"][0]
            rule.update(lineage=name, name="fetch" + name, predicate="type" if i else "mapsTo")
            if not i:
                rule.update(targetSource="catalog")
            source.update(id="catalog" if i else "application", domain="technical" if i else "billing",
                          allow=[rule], maxRows=1)
            gateway.names = [rule["name"], "approve"]
            gateway.rows = {rule["name"]: [dict(subject="z17", object="table") if i else dict(subject="invoice", object="z17")]}
            policy.update(control=False, publish=False, agent=dict(id=name, zone="publicTest"))
            path.write_text(json.dumps(policy))
            proxy = serve(stack, Proxy)
            proxy.key = os.urandom(32).hex()
            proxy.mode, proxy.trace, proxy.wire = "ok", [], []
            proxy.target = stack.enter_context(process(path, name, proxy.key))
            stack.enter_context(patch.dict(os.environ, {"MINIA_DISCOVERY_TOKEN_" + name: proxy.key}))
            self.gateways.append(gateway)
            self.proxies.append(proxy)
            self.profiles.append(path)
            self.sources.append(source)
        self.path = setup(stack.enter_context(tempfile.TemporaryDirectory()), SimpleNamespace(server_port=1))
        self.policy = json.loads(self.path.read_text())

    def configure(self, mode, **settings):
        self.peak = 0
        sources = []
        for i, name in enumerate(("alpha", "beta")):
            source = copy.deepcopy(self.sources[i])
            proxy = self.proxies[i]
            proxy.trace, proxy.wire = [], []
            self.gateways[i].trace = []
            self.gateways[i].waiting.clear()
            if mode == "remote" or (mode == "mixed" and i):
                del source["url"]
                source["worker"] = dict(id=name, zone="publicTest", url=f"http://127.0.0.1:{proxy.server_port}/discovery")
            sources.append(source)
        policy = dict(self.policy, calls=2, concurrency=1 if mode == "sequential" else 2,
                      sources=sources, workload=2, responseBytes=131072)
        policy.update(settings)
        self.path.write_text(json.dumps(policy))
        return policy

    def calls(self):
        return [sum(m == "tools/call" for m, p in server.trace) for server in self.gateways]

    def clean(self):
        for proxy, path in zip(self.proxies, self.profiles):
            wire = b"".join(proxy.wire)
            assert all(value not in wire for value in (proxy.key.encode(), b"CANARY", b"127.0.0.1", b"arguments",
                                                       b"inputSchema", b"wikiroot", b"approval"))
            for request in proxy.trace:
                assert set(request) == {"version", "id", "zone", "source", "contract", "nonce", "operation", "until", "question"}
                assert set(request["question"]) <= {"scope", "lease", "name", "revision"}
            assert not list((path.parent / "wiki").glob("*.md"))
            assert not list((path.parent / "state").glob("*.json"))
            for f in (self.path.parent / "state").iterdir():
                assert proxy.key.encode() not in f.read_bytes()


def compare(lab):
    baseline = None
    for repeat in range(3):
        for mode in ("sequential", "local_parallel", "mixed", "remote"):
            lab.configure(mode)
            params = {"runId": mode + str(repeat)}
            started = time.monotonic()
            start, again, result = invoke(lab.path, ["start", params], ["start", params],
                                          ["query", dict(params, subject="invoice")])
            elapsed = round(1000 * (time.monotonic() - started))
            assert start == again and start.get("verified") == 2, start
            assert lab.calls() == [1, 1] and start["calls"] == 2 and not start["failures"], start
            assert start["execution"]["mode"] == mode and start["execution"]["peak"] == lab.peak, (start, lab.peak)
            assert start["budget"]["rows"] == start["budget"]["workload"] == 2
            assert 0 < start["budget"]["received"] <= start["budget"]["responseBytes"]
            assert start["budget"]["responseBytes"] == 131072 and start["budget"]["childTokens"] == 0
            assert "technical/catalog/z17" in result["answer"] and len(result["evidence"]) == 2, result
            if baseline is None:
                baseline = result["answer"]
            assert result["answer"] == baseline
            assert len(list((lab.path.parent / "wiki").glob("discovery-*.md"))) == repeat * 4 + ("sequential", "local_parallel", "mixed", "remote").index(mode) + 1
            lab.clean()
            count = sum(len(s.trace) for s in lab.gateways)
            wire = sum(sum(map(len, p.wire)) for p in lab.proxies)
            store = lab.path.parent / "state"
            digest = hashlib.sha256((str(lab.path.parent / "wiki") + "/" + params["runId"]).encode()).hexdigest()
            print(mode, repeat, elapsed, lab.peak, count, wire, (store / (digest + ".json")).stat().st_size,
                  start["budget"]["received"], start["traffic"]["sent"] + start["traffic"]["received"], flush=True)


if __name__ == "__main__":
    with ExitStack() as stack:
        compare(Lab(stack))
