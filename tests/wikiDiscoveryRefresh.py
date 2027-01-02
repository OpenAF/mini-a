"""Paired maintenance with independent full and incremental checkpoints."""
import hashlib
import json
import tempfile
import threading
import time
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def compare(path, server):
    policy = json.loads(path.read_text())
    source = policy["sources"][0]
    rule = source["allow"][0]
    source.update(recheckSeconds=60, allow=[rule, dict(rule, name="codes")])
    policy["publish"] = False
    path.write_text(json.dumps(policy))
    server.names = ["lookup", "codes"]
    server.rows["codes"] = [{"subject": "status", "object": "pending"}]
    server.revisions = {"lookup": "A", "codes": "B"}
    total = [0, 0]
    for phase in ["initial", "changed", "unchanged", "missing", "drift", "mismatch"]:
        if phase == "changed":
            server.rows["codes"][0]["object"] = "complete"
            server.revisions["codes"] = "C"
        if phase == "missing":
            server.revisions.clear()
        if phase == "drift":
            server.rows["codes"][0]["object"] = "failed"
            server.revisions.update(lookup="A", codes="C")
        if phase == "mismatch":
            server.revisions["codes"] = "D"
            server.replies["codes"] = "E"
        requests = []
        for name in ["full", "delta"]:
            params = {"runId": name}
            if phase == "initial":
                requests.append(["start", params])
            else:
                requests.append(["refresh", dict(params, incremental=name == "delta")])
            requests.append(["query", params])
        before = len(server.trace)
        # Cold coordinator per arm. Exclude the inter-arm breaker wait.
        outcomes = []
        for i, name in enumerate(("full", "delta")):
            if i and phase == "mismatch":
                time.sleep(1.05)
            started = time.monotonic()
            result, query = invoke(path, *requests[i * 2:i * 2 + 2])
            elapsed = round(1000 * (time.monotonic() - started))
            digest = hashlib.sha256((policy["root"] + "/" + name).encode()).hexdigest()
            size = (path.parent / "state" / (digest + ".json")).stat().st_size
            traffic = result["traffic"]
            print(phase, name, elapsed, traffic["requests"], traffic["sent"] + traffic["received"], size, flush=True)
            outcomes.extend((result, query))
        full, left, delta, right = outcomes
        assert full["ok"] and delta["ok"], (full, delta)
        assert {(c["id"], c["state"]) for c in left["claims"]} == {(c["id"], c["state"]) for c in right["claims"]}
        if phase == "initial":
            observed = next(o["observed"] for o in right["evidence"] if o["tool"] == "lookup")
        if phase in ["changed", "unchanged"]:
            assert next(o["observed"] for o in right["evidence"] if o["tool"] == "lookup") == observed
        assert full["calls"] == 2 and delta["calls"] == dict(changed=1, unchanged=0, mismatch=1).get(phase, 2)
        if phase == "mismatch":
            assert full["failures"] == delta["failures"] == 1
            assert not any(c["state"] == "documented" for c in right["claims"])
        total[0] += full["calls"]
        total[1] += delta["calls"]
        print(phase, "reads", full["calls"], delta["calls"], "protocol", len(server.trace)-before-sum([full["calls"], delta["calls"]]))
    print("Cumulative full, incremental", total)
    time.sleep(1.05)
    source["recheckSeconds"] = 1
    server.replies.clear()
    path.write_text(json.dumps(policy))
    invoke(path, ["start", {"runId": "expiry"}])
    time.sleep(1.05)
    server.rows["codes"][0]["object"] = "rechecked"
    expired, result = invoke(path, ["refresh", {"runId": "expiry", "incremental": True}],
                             ["query", {"runId": "expiry", "subject": "status"}])
    assert expired["calls"] == 2 and "rechecked" in result["answer"]
    print("Bounded same-schema behaviour recheck PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        compare(setup(folder, server), server)
        server.shutdown()
