"""One-call strategy ablation, temporal retention and trigger races."""
import copy
import json
import subprocess
import tempfile
import threading
import time
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiDiscoveryMaintenance import environment, job


def fixture(server, test):
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, server)
        policy = json.loads(path.read_text())
        source = policy["sources"][0]
        source["allow"] = source["allow"][:1]
        server.names = ["lookup"]
        policy.update(publish=False, maintenance=dict(runId="watch", dream=True, historySeconds=3600))
        test(path, policy, source, server)


def strategy(path, policy, source, server):
    # Equal width, costs and inventory. Only watch remembers the prior outcomes.
    good = copy.deepcopy(source)
    good.update(id="archive", domain="library")
    good["allow"][0]["name"] = "catalog"
    server.names.append("catalog")
    server.rows.update(lookup=[dict(subject="invalid row", object="bad")],
                       catalog=[dict(subject="title", object="volume")])
    policy["sources"].append(good)
    path.write_text(json.dumps(policy))
    for run in ("plain", "watch"):
        start, = invoke(path, ["start", dict(runId=run)])
        assert start["verified"] == start["failures"] == 1, start
        time.sleep(1.05)
    for run in ("plain", "watch"):
        before = len(server.trace)
        start = time.monotonic()
        result, query = invoke(path, ["refresh", dict(runId=run, calls=1)], ["query", dict(runId=run)])
        elapsed = round(1000 * (time.monotonic() - start))
        assert result["calls"] == 1 and result["verified"] == int(run == "watch"), result
        assert ("volume" in query["answer"]) == (run == "watch"), query
        if run == "watch":
            assert [(s["successes"], s["failures"]) for s in result["strategies"]] == [(0, 1), (2, 0)]
        print(run, "verified", result["verified"], "requests", len(server.trace) - before, "ms", elapsed, flush=True)
        time.sleep(1.05)


def retention(path, policy, source, server):
    policy.update(freshSeconds=1)
    policy["maintenance"]["historySeconds"] = 2
    path.write_text(json.dumps(policy))
    params = {"runId": "watch"}
    initial, query, refreshed = invoke(path, ["start", params], ["query", params], ["refresh", params])
    assert initial["verified"] == refreshed["verified"] == 1
    claim = query["claims"][0]["id"]
    correction = dict(params, claim=claim, reviewer="operator", value="changed")
    corrected, = invoke(path, ["correct", correction])
    assert corrected["verified"] == 0
    time.sleep(2.1)
    before = len(server.trace)
    report = job(path, "dream")
    assert report["stale"] == 1 and report["verified"] == 0, report
    latest, history, old = invoke(path, ["query", params], ["history", params],
                                  ["query", dict(params, asOf=initial["generation"])])
    assert latest["answer"] == "unknown" and old["error"] == "unknown_snapshot"
    assert len(history["generations"]) == 1 and history["corrections"][0]["author"] == "operator"
    disk = json.loads(next((path.parent / "state").glob("*.json")).read_text())
    assert not disk["previous"] and not disk["strategies"] and len(server.trace) == before
    print("Staleness, history expiry, strategy expiry and correction protection PASS", flush=True)


def recheck(path, policy, source, server):
    # The second source has an approved template which is unavailable at start.
    source.update(recheckSeconds=3600)
    target = copy.deepcopy(source)
    target.update(id="catalog", domain="technical")
    target["allow"][0].update(name="tabletype", predicate="type", lineage="ddl")
    source["allow"][0]["targetSource"] = "catalog"
    policy["sources"].append(target)
    server.revisions = {"lookup": "A", "tabletype": "B"}
    path.write_text(json.dumps(policy))
    p = dict(runId="watch")
    initial, unknown = invoke(path, ["start", p], ["query", p])
    assert not initial["verified"] and unknown["answer"] == "unknown", initial
    server.names.append("tabletype")
    server.rows["tabletype"] = [dict(subject="x19", object="table")]
    refresh = ["refresh", dict(p, incremental=True)]
    linked, answer = invoke(path, refresh, ["query", dict(p, subject="invoice")])
    assert linked["calls"] == 2 and "technical/catalog/x19" in answer["answer"], linked
    server.revisions["tabletype"] = "C"
    server.rows["tabletype"] = [dict(subject="other", object="table")]
    changed, blocked = invoke(path, refresh, ["query", dict(p, subject="invoice")])
    assert changed["calls"] == 1 and changed["reused"] == 1 and blocked["answer"] == "unknown"
    print("New source, unresolved recheck and dependent withdrawal PASS", flush=True)


def overlap(path, policy, source, server):
    policy["maintenance"]["online"] = dict(modes=["scheduled"], calls=1, dailyCalls=4, seconds=15,
                                            intervalSeconds=60)
    path.write_text(json.dumps(policy))
    script = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var result = parallel4Array([1, 2], function(i) {
  return MiniADiscovery.maintain({ root: getEnv("FIXTURE_ROOT"), access: "rw" }, "scheduled")
}, 2)
print("RESULT " + JSON.stringify(result))
"""
    out = subprocess.check_output(["oaf", "-c", script], env=environment(path), text=True, timeout=30)
    results = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
    assert len(results) == 2 and sum(r.get("calls", 0) for r in results) == 1, results
    assert any(r.get("error") in ("source_busy", "maintenance_busy") or r.get("reason") == "not_due"
               for r in results), results
    before = len(server.trace)
    assert job(path, "scheduled")["reason"] == "not_due" and len(server.trace) == before == 4
    print("Concurrent and repeated jobs shared one reservation PASS", flush=True)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for test in (strategy, retention, recheck, overlap):
            fixture(server, test)
        server.shutdown()
