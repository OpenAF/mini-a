"""Stateful loopback MCP with a disposable Git tree and one fixed read."""
import json
import os
import subprocess
import tempfile
import threading
import time
import uuid
from types import SimpleNamespace
from unittest.mock import patch
from http.server import BaseHTTPRequestHandler
from wikiDiscoveryWorkers import process
from wikiDiscovery import SCHEMA, ThreadingHTTPServer, invoke, setup


class TreeReader(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        srv = self.server
        assert self.path == "/repo/v1/mcp"
        rpc = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        method = rpc["method"]
        srv.trace.append(method)
        token = self.headers.get("Mcp-Session-Id")
        if method == "initialize":
            assert token is None
            srv.token = "CANARY-" + uuid.uuid4().hex
            result = dict(protocolVersion="2025-03-26", capabilities=dict(tools={}),
                          serverInfo=dict(name="tree", version="1"))
            if srv.mode != "missing":
                result["capabilities"]["experimental"] = {"mini-a/readLease": 1}
        else:
            assert token == srv.token
            if method == "notifications/initialized":
                self.send_response(202)
                self.end_headers()
                return
            if method == "tools/list":
                result = dict(tools=[dict(name="inventory", inputSchema=SCHEMA)])
            else:
                lease = rpc["params"].pop("_meta")["mini-a/readLease"]
                assert lease["id"] not in srv.seen and lease["calls"] == lease["rows"] == 1
                assert lease["cost"] == lease["tokens"] == 0
                srv.seen.add(lease["id"])
                assert method == "tools/call" and rpc["params"] == dict(name="inventory", arguments=dict(size=1))
                remaining = lease["until"]/1000-time.time()
                assert 0 < remaining <= 30
                files = git(srv.folder, "ls-tree", "--name-only", srv.tree, timeout=remaining).splitlines()
                assert len(files) == 1
                result = dict(structuredContent=dict(rows=[dict(subject="tree", object=files[0])]))
                result["_meta"] = {"mini-a/readUsage": dict(id=lease["id"], calls=1, tokens=0, cost=0)}
                if srv.mode == "stale":
                    result["_meta"]["mini-a/readUsage"]["id"] = "stale"
        raw = json.dumps(dict(jsonrpc="2.0", id=rpc["id"], result=result))
        data = (": heartbeat\r\nevent: message\r\ndata: " + raw + "\r\n\r\n").encode()
        if srv.mode == "duplicate" and method == "tools/list":
            data *= 2
        if method == "tools/call":
            assert len(data) <= lease["responseBytes"] and time.time()*1000 < lease["until"]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Mcp-Session-Id", "changed" if srv.mode == "swap" and method == "tools/list" else srv.token)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if srv.mode == "drip" and method == "tools/list":
            try:
                for byte in data:
                    self.wfile.write(bytes([byte]))
                    time.sleep(.025)
            except (BrokenPipeError, ConnectionResetError):
                return
        else:
            self.wfile.write(data)


def git(folder, *args, data="", timeout=3):
    env = dict(PATH=os.environ["PATH"], HOME=folder, GIT_CONFIG_NOSYSTEM="1", GIT_OPTIONAL_LOCKS="0")
    return subprocess.check_output(["git", *args], cwd=folder, input=data, text=True, env=env, timeout=min(3, timeout)).strip()


def exercise(path, server):
    git(server.folder, "init", "--bare", "--quiet")
    blob = git(server.folder, "hash-object", "-w", "--stdin", data="synthetic\n")
    server.tree = git(server.folder, "mktree", data=f"100644 blob {blob}\twidget\n")
    policy = json.loads(path.read_text())
    source = policy["sources"][0]
    source.update(url=source["url"].replace("/mcp", "/repo/v1/mcp"), domain="repository", enforcedLimits="lease-v1", maxRows=1,
                  allow=[dict(source["allow"][0], name="inventory", predicate="contains")])
    path.write_text(json.dumps(policy))
    server.mode = "normal"
    server.seen = set()
    preview, = invoke(path, ["preview"])
    assert preview.get("eligible") == ["docs/inventory"] and "tools/call" not in server.trace, preview
    run, query = invoke(path, ["start"], ["query"])
    assert run.get("verified") == 1 and "tree contains widget" in query["answer"], (run, query)
    assert server.trace.count("tools/call") == 1
    assert all(b"CANARY" not in f.read_bytes() for f in path.parent.rglob("*") if f.is_file())
    for mode in ("swap", "duplicate", "missing", "drip"):
        server.mode = mode
        policy["seconds"] = 1
        path.write_text(json.dumps(policy))
        preview, = invoke(path, ["preview"], timed=True)
        assert not preview["eligible"] and server.trace.count("tools/call") == 1, preview
        print(mode, preview["skipped"], preview["_testMs"])
        if mode == "drip":
            assert preview["_testMs"] < 1600
    server.mode = "stale"
    policy["seconds"] = 30
    path.write_text(json.dumps(policy))
    denied, = invoke(path, ["start", dict(runId="stale")])
    assert denied["failures"] == denied["calls"] == 1 and not denied["observations"]
    assert denied["budget"]["workload"] == 1 and not denied.get("publication")
    print("Disposable Git tree, session isolation, SSE, preview and deadline PASS")


def worker(path, server):
    server.mode = "normal"
    key = os.urandom(32).hex()
    policy = json.loads(path.read_text())
    policy.update(publish=False, control=False, calls=1, workload=1, responseBytes=65536,
                  agent=dict(id="child", zone="test"))
    path.write_text(json.dumps(policy))
    with tempfile.TemporaryDirectory() as folder, process(path, "child", key) as url:
        parent = setup(folder, SimpleNamespace(server_port=1))
        source = policy["sources"][0]
        del source["url"]
        source["worker"] = dict(policy["agent"], url=url)
        config = json.loads(parent.read_text())
        config.update(calls=1, workload=1, responseBytes=65536, sources=[source])
        previous = len(server.seen)
        with patch.dict(os.environ, MINIA_DISCOVERY_TOKEN_child=key):
            config["responseBytes"] = 65535
            parent.write_text(json.dumps(config))
            blocked, = invoke(parent, ["start", dict(runId="limited")])
            assert blocked["calls"] == 0 and len(server.seen) == previous, blocked
            config["responseBytes"] = 65536
            parent.write_text(json.dumps(config))
            run, again = invoke(parent, ["start"], ["start"])
            assert run == again and run.get("verified") == 1 and run["calls"] == 1, run
            assert run["execution"]["remote"] == 1 and len(server.seen) == previous + 1
            assert run["budget"]["childTokens"] == run["budget"]["childCost"] == 0
            assert len(list((parent.parent/"wiki").glob("*.md"))) == 1
            assert all(key.encode() not in f.read_bytes() for f in parent.parent.rglob("*") if f.is_file())
    print("Remote lease, one-byte deficit, no duplicate call or publication PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, tempfile.TemporaryDirectory() as repo, ThreadingHTTPServer(("127.0.0.1", 0), TreeReader) as server:
        server.folder = repo
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = setup(folder, server)
        exercise(path, server)
        worker(path, server)
        server.shutdown()
