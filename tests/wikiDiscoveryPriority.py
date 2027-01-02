"""One-read ranking ablation. Replay by default, live requires separate permission."""
import argparse
import http.client
import json
import random
import statistics
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler
from decisionMcp import Provider
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup

# Each case is repeated with the candidates reversed. The planner sees
# only the focus, domain and two relation labels, never the scoring key.
CASES = [
    ("shipping", "prerequisites", "requires", "aliasOf"),
    ("events", "ordering", "precedes", "type"),
    ("publishing", "mapping", "mapsTo", "failure"),
    ("botany", "taxonomy", "subClassOf", "requires"),
    ("linguistics", "synonym", "aliasOf", "precedes"),
    ("support", "troubleshooting", "failure", "mapsTo"),
]
MODEL = "strands-decider:latest"


def grams(text):
    return {text[i:i+3].lower() for i in range(len(text)-2)}


def test(server, provider, case, reverse, live):
    domain, goal, expected, other = case
    predicates = [expected, other][::-1 if reverse else 1]
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, server)
        policy = json.loads(path.read_text())
        source = policy["sources"][0]
        url = f"http://127.0.0.1:{provider.server_port}/v1/chat/completions"
        source.update(domain=domain, planningModel=MODEL, planningUrl=url)
        rule = source["allow"][0]
        server.names = ["cardA", "cardB"]
        source["allow"] = [dict(rule, name=n, predicate=r) for n, r in zip(server.names, predicates)]
        server.rows = {n: [dict(subject="item", object="v"+n)] for n in server.names}
        policy.update(calls=1, publish=False, planner=dict(model=MODEL, url=url, terms=[goal],
                      inputTokens=1792, outputTokens=128, zeroCost=True, enforcedLimits=True))
        path.write_text(json.dumps(policy))
        lexical = max(predicates, key=lambda x: len(grams(goal) & grams(x)))
        requests = []
        for arm, focus in (("ordered", ""), ("cheap", lexical), ("rank", goal)):
            requests.extend([["start", dict(runId=arm, goal=focus)], ["query", dict(runId=arm, predicate=expected)]])
        values = invoke(path, *requests, timed=True, priority=True)
        if not live:
            assert values[4].get("planning", {}).get("status") == "applied", values[4]
        scores, times = [], []
        for index in range(0, len(values), 2):
            run, reply = values[index:index+2]
            if index == 4 and live and run.get("reason") == "planner_unverified":
                assert run["calls"] == 0 and run["planning"]["reserved"] == 1920
                print("uncertain", domain, reverse, run["_testMs"], flush=True)
                scores.append(0)
                times.append(run["_testMs"])
                continue
            assert run["calls"] == 1 and not run["failures"], run
            assert bool(run.get("planning")) == (index == 4), run
            if index == 4:
                assert run["planning"]["status"] == "applied", run["planning"]
            obj = "v" + server.names[predicates.index(expected)]
            ok = obj in reply["answer"] and any(e["predicate"] == expected and e["object"] == obj and
                                                e["id"] in reply["answer"] for e in reply["evidence"])
            assert ok or reply["answer"] == "unknown", reply
            scores.append(int(ok))
            times.append(run["_testMs"]+reply["_testMs"])
        assert len([m for m, _ in server.trace if m == "tools/call"]) == 2 + values[4]["calls"]
        assert scores[:2] == [int(not reverse), int(lexical == expected)]
        print(domain, reverse, scores, times, values[4]["planning"], flush=True)
        return scores, times


class Meter(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        size = int(self.headers["Content-Length"])
        assert self.path == "/v1/systemone" and size < 800 and len(usage) < 12
        raw = self.rfile.read(size)
        body = json.loads(raw)
        assert set(body) == {"model", "state", "questions"} and body["model"] == MODEL
        assert list(body["questions"]) == ["first"] and b"CANARY" not in raw
        question = body["questions"]["first"]
        assert question["type"] == "choice" and len(question["criteria"]) == 2
        assert time.monotonic() < until and proc.poll() is None
        usage.append(None)
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=14)
        try:
            conn.request("POST", self.path, raw, {"Content-Type": "application/json"})
            reply = conn.getresponse()
            assert reply.status == 200, reply.status
            data = reply.read(65536)
            stats = json.loads(data)["usage"]
            assert 0 < stats["input_tokens"] <= 1792 and 0 <= stats["output_tokens"] <= 128
            usage[-1] = stats["input_tokens"] + stats["output_tokens"]
        finally:
            conn.close()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def compare(live):
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server, ThreadingHTTPServer(("127.0.0.1", 0), Meter if live else Provider) as provider:
        for host in (server, provider):
            threading.Thread(target=host.serve_forever, daemon=True).start()
        rows = []
        for case in CASES:
            for reverse in (False, True):
                rows.append(test(server, provider, case, reverse, live))
        for host in (server, provider):
            host.shutdown()
    scores = list(zip(*(r[0] for r in rows)))
    totals = list(map(sum, scores))
    print("totals", totals, "median ms", list(map(statistics.median, zip(*(r[1] for r in rows if any(r[1]))))))
    assert len(usage if live else Provider.calls) == 12
    baseline = scores[totals[:2].index(max(totals[:2]))]
    diffs = [b-a for a, b in zip(baseline, scores[2])]
    rng = random.Random(1902)
    gains = [sum(diffs[i:i+2]) for i in range(0, 12, 2)]
    boot = sorted(sum(rng.choices(gains, k=6))/12 for _ in range(10000))
    print("paired", diffs, "95% interval", boot[250], boot[9749],
          "keep", sum(diffs) >= 4 and min(diffs) >= 0 and boot[250] > 0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--authorize-synthetic-decision", action="store_true")
    if not parser.parse_args().authorize_synthetic_decision:
        compare(False)
        raise SystemExit
    usage = []
    from wikiDiscoveryOllama import isolated
    with isolated(MODEL, 1536) as (port, proc, until):
        try:
            compare(True)
        finally:
            print("reserved", len(usage), usage, "seconds", round(time.monotonic()-until+598, 2))
