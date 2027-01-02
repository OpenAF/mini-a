"""Black-box planner protocol. Synthetic replies never represent inference quality."""
import json
import os
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from wikiDiscovery import Gateway, invoke, setup


class Planner(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(request)
        message = {"role": "assistant", "content": "[1,0]"}
        usage = {"prompt_tokens": 130, "completion_tokens": 5, "total_tokens": 135}
        if self.server.mode == "duplicate":
            message["content"] = "[1,1]"
        if self.server.mode == "inject":
            message["tool_calls"] = [{"name": "approve"}]
        if self.server.mode == "usage":
            usage = None
        if self.server.mode == "out-of-range":
            message["content"] = "[2,0]"
        result = {"model": "fixture", "choices": [{"message": message, "finish_reason": "stop"}], "usage": usage}
        data = json.dumps(result).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def exercise(server, planner, domain, name, topic, mode, docs, enabled=True):
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, server)
        policy = json.loads(path.read_text())
        source = policy["sources"][0]
        source["domain"] = domain
        source["planningModel"] = "denied" if mode == "private" else "fixture"
        if mode == "provider":
            source["planningUrl"] = "http://127.0.0.1:1/v1/chat/completions"
        rule = source["allow"][0]
        source["allow"] = [dict(rule, name="first", predicate="similar", support="candidate"), rule]
        server.names = ["first", "lookup", "approve"]
        server.rows = {"first": [{"subject": name, "object": "archive"}],
                       "lookup": [{"subject": name, "object": "q19"}] if docs else []}
        planner.mode = mode
        planner.requests = []
        policy["calls"] = 1
        if enabled:
            policy["planner"] = dict(url=f"http://127.0.0.1:{planner.server_port}/v1/chat/completions",
                                     model="fixture", terms=[topic], enforcedLimits=True, zeroCost=True,
                                     inputTokens=2048, outputTokens=64)
        path.write_text(json.dumps(policy))
        started = time.monotonic()
        preview, start, repeat, answer = invoke(path, ["preview"], ["start", {"goal": topic+" PRIVATE_INPUT"}],
                                                ["start"], ["query", {"predicate": "mapsTo"}])
        elapsed = round(1000*(time.monotonic()-started))
        assert start == repeat and preview["modelCalls"] == 0, (preview, start, repeat)
        calls = [params["name"] for method, params in server.trace if method == "tools/call"]
        if not enabled or mode in ("private", "provider"):
            assert not planner.requests and calls == ["first"] and preview["maxModelCalls"] == 0
        else:
            assert len(planner.requests) == 1 and preview["maxModelCalls"] == 1, (planner.requests, start)
            request, = planner.requests
            assert request["model"] == "fixture" and request["max_tokens"] == 64
            assert json.loads(request["messages"][1]["content"]) == dict(focus=[topic], choices=[
                dict(index=0, domain=domain, relation="similar", kind="metadata"),
                dict(index=1, domain=domain, relation="mapsTo", kind="metadata")])
            assert all(key not in json.dumps(request) for key in ["PRIVATE_INPUT", "CANARY", "q19", "approve", "127.0.0.1"])
            if mode != "ok":
                assert not calls and start["status"] == "paused" and start["uncertain"], start
                assert start["planning"]["reserved"] == 2112 and not start.get("publication")
            else:
                assert calls == ["lookup"] and start["planning"]["reserved"] == 0, start
                assert start["planning"]["input"] + start["planning"]["output"] == 135
        correct = ("q19" in answer["answer"]) if docs else (answer["answer"] == "unknown")
        print(domain, mode, "docs", docs, "planned", enabled, "correct", correct, "ms", elapsed)
        return correct


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server, ThreadingHTTPServer(("127.0.0.1", 0), Planner) as planner:
        for host in [server, planner]:
            threading.Thread(target=host.serve_forever, daemon=True).start()
        domains = [("billing", "invoice", "reconcile")]
        if os.getenv("DISCOVERY_PLANNER_HOLDOUT") == "1":
            domains.append(("logistics", "shipment", "dispatch"))
        for domain in domains:
            for docs in [False, True]:
                assert exercise(server, planner, *domain, "ok", docs, False) == (not docs)
                assert exercise(server, planner, *domain, "ok", docs)
        for mode in ["private", "provider", "inject", "duplicate", "out-of-range", "usage"]:
            exercise(server, planner, *domains[0], mode, False)
        for host in [server, planner]:
            host.shutdown()
