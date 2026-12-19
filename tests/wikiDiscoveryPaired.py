"""Frozen synthetic refresh comparison. No external model or application."""
import argparse
import json
import random
import statistics
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def pair(i, server, rng):
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, server)
        policy = json.loads(path.read_text())
        page = path.parent / "wiki" / "Guide.md"
        page.write_bytes(b"# Preserve me\n")
        source = policy["sources"][0]
        names = ["read" + str(n) for n in rng.sample(range(10000), 4)]
        source.update(domain="domain" + str(i), recheckSeconds=60,
                      allow=[dict(source["allow"][0], name=n) for n in names])
        policy.update(publish=False, calls=4)
        path.write_text(json.dumps(policy))
        server.names = names
        server.revisions = dict.fromkeys(names, "before")
        server.rows = {n: [dict(subject="item"+n, object="value"+n)] for n in names}
        server.call_delay = 0
        starts = invoke(path, *[["start", {"runId": arm}] for arm in ("full", "delta")])
        assert all(s.get("verified") == 4 for s in starts), starts
        changed = rng.choice(names)
        server.revisions[changed] = "after"
        server.rows[changed][0]["object"] = "changed"
        server.call_delay = .1
        server.trace.clear()
        expected = {(r[0]["subject"], "mapsTo", r[0]["object"]) for r in server.rows.values()}
        order = ["full", "delta"][::1 if i % 2 else -1]
        requests = []
        for arm in order:
            requests += [["refresh", {"runId": arm, "incremental": arm == "delta"}], ["query", {"runId": arm}]]
        # A cold launch charges class loading to just the first arm. In warm
        # mode run an unrelated unscored start/query in the same process.
        warmup = [["start", {"runId": "warm"}], ["query", {"runId": "warm"}]] if warm else []
        results = invoke(path, *warmup, *requests, timed=True)[len(warmup):]
        metrics = {}
        for j, arm in enumerate(order):
            state, query = results[j*2:j*2+2]
            assert state["failures"] == 0 and state["calls"] == (4 if arm == "full" else 1)
            evidence = {e["id"]: e for e in query["evidence"]}
            assert len(query["claims"]) == 4 and len(evidence) == 4
            for c in query["claims"]:
                assert c["state"] == "documented" and len(c["evidence"]) == 1
                e = evidence[c["evidence"][0]]
                assert all(c[k] == e[k] for k in ("subject", "predicate", "object"))
                assert server.rows[e["tool"]] == [dict(subject=c["subject"], object=c["object"])]
            assert {(c["subject"], c["predicate"], c["object"]) for c in query["claims"]} == expected
            metrics[arm] = state["_testMs"] + query["_testMs"]
        calls = [p["name"] for m, p in server.trace if m == "tools/call"]
        assert sorted(calls) == sorted(names * (2 if warm else 1) + [changed])
        assert page.read_bytes() == b"# Preserve me\n"
        print(i, metrics, flush=True)
        return metrics["full"], metrics["delta"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cold", action="store_true")
    warm = not parser.parse_args().cold
    rng = random.Random(1901)
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        rows = [pair(i, server, rng) for i in range(12)]
        server.shutdown()
    median = statistics.median

    def gain(sample):
        return 100 * (1 - median(b for a, b in sample) / median(a for a, b in sample))

    gains = sorted(gain(rng.choices(rows, k=len(rows))) for _ in range(10000))
    print("ms", [median(col) for col in zip(*rows)], "gain %", gain(rows), "95% CI", gains[250], gains[9749])
    assert gain(rows) >= 20 and gains[250] > 0
