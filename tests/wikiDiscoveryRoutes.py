"""Loopback-only routing with fixed replies and independently checked budgets."""
import json
import tempfile
import threading
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


class Rank(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        assert self.path == "/v1/chat/completions" and b"CANARY" not in raw
        request = json.loads(raw)
        assert request["model"] == self.server.model
        labels = json.loads(request["messages"][1]["content"])
        self.server.calls.append((len(raw), labels))
        order = list(reversed(range(len(labels["choices"]))))
        if self.server.invalid:
            order = []
        message = dict(role="assistant", content=json.dumps(order))
        result = dict(model=self.server.model, choices=[dict(message=message, finish_reason="stop")],
                      usage=dict(prompt_tokens=130, completion_tokens=5, total_tokens=135))
        data = json.dumps(result).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def exercise(host, models, mode, n):
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, host)
        profile = json.loads(path.read_text())
        profile.update(publish=False, calls=1)
        source = profile["sources"][0]
        routes = []
        for model, budget, capacity in zip(models, (4096, 1024), (16, 2)):
            model.calls = []
            model.invalid = mode == "invalid"
            routes.append(dict(model=model.model, url=f"http://127.0.0.1:{model.server_port}/v1/chat/completions",
                               zeroCost=True, enforcedLimits=True, terms=["reconcile"], inputTokens=budget,
                               outputTokens=64, maxChoices=capacity))
        profile["planner"] = routes[0]
        if mode != "single":
            profile["planner"]["alternatives"] = routes[1:]
        source["planningProviders"] = [dict(model=r["model"], url=r["url"]) for r in routes]
        if mode in ("restricted", "none"):
            source["planningProviders"][1]["url"] = routes[0]["url"]
        if mode == "none":
            source["planningProviders"].pop(0)
        host.names = ["first", "second", "third"][:n]
        host.rows = {k: [dict(subject="feature", object=k)] for k in host.names}
        source["allow"] = [dict(source["allow"][0], name=k, predicate="type") for k in host.names]
        path.write_text(json.dumps(profile))
        params = dict(goal="reconcile CANARY")
        preview, start, repeat = invoke(path, ["preview", params], ["start", params], ["start", params])
        assert start == repeat and preview["ok"] and start["ok"], (preview, start)
        winner = "small" if mode in ("auto", "invalid") and n == 2 else "large"
        calls = [(m.model, size, labels) for m in models for size, labels in m.calls]
        reads = [p["name"] for method, p in host.trace if method == "tools/call"]
        if mode == "none":
            assert not calls and not preview["maxTokens"] and reads == ["first"]
        else:
            assert len(calls) == 1 and calls[0][0] == preview["planningModel"] == start["planning"]["model"] == winner
            assert calls[0][2]["focus"] == ["reconcile"] and len(calls[0][2]["choices"]) == n
            assert preview["maxTokens"] == (1088 if winner == "small" else 4160)
            if mode == "invalid":
                assert not reads and start["uncertain"] and start["planning"]["reserved"] == 1088
            else:
                assert reads == [host.names[-1]] and start["planning"]["input"] + start["planning"]["output"] == 135
        print(mode, n, [(m, size) for m, size, _ in calls], preview["maxTokens"], reads, flush=True)


if __name__ == "__main__":
    with ExitStack() as stack:
        services = []
        for name, handler in (("gateway", Gateway), ("large", Rank), ("small", Rank)):
            server = stack.enter_context(ThreadingHTTPServer(("127.0.0.1", 0), handler))
            server.model = name
            threading.Thread(target=server.serve_forever, daemon=True).start()
            stack.callback(server.shutdown)
            services.append(server)
        for mode, count in (("single", 2), ("auto", 2), ("auto", 3), ("restricted", 2), ("none", 2), ("invalid", 2)):
            exercise(services[0], services[1:], mode, count)
