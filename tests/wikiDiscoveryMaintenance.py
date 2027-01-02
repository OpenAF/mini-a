"""Operator job, local Dream and session checks with disposable gateways."""
import json
import os
import subprocess
import tempfile
import threading
import time
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def environment(path):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_DISCOVERY", "OAF_"))}
    return dict(env, MINIA_DISCOVERY_PROFILE=str(path), FIXTURE_ROOT=str(path.parent / "wiki"))


def job(path, trigger):
    proc = subprocess.run(["ojob", "utils/wikiDiscoveryMaintenance.yaml", "trigger=" + trigger],
                          env=environment(path), text=True, capture_output=True, timeout=40)
    lines = [line for line in proc.stdout.splitlines() if line.startswith("{")]
    assert lines and "CANARY" not in proc.stdout + proc.stderr, (proc.stdout[-500:], proc.stderr[-500:])
    result = json.loads(lines[-1])
    assert bool(result["ok"]) == (proc.returncode == 0), (proc.returncode, result)
    print(trigger, result.get("reason", result.get("error", result.get("status"))), result.get("calls"), flush=True)
    return result


def searches(path, enabled):
    script = """
load("js/wiki/mini-a-wiki.js")
loadLib(__miniAPath("js/core/mini-a-utils.js"))
var root = getEnv("FIXTURE_ROOT")
var tool = new MiniUtilsTool({ root: root })
tool._wikiManager = new MiniAWikiManager({ backend: "fs", root: root, access: "rw", skipBootstrap: true })
var result = ["invoice", "invoice", "missingterm", "CANARY"].map(function(topic) {
  return tool.wiki({ operation: "search", wiki: "primary", query: topic, forceScan: true }).count
})
print("RESULT " + JSON.stringify(result))
"""
    env = environment(path)
    if enabled:
        env["MINIA_DISCOVERY_CAPTURE"] = "true"
    out = subprocess.check_output(["oaf", "-c", script], env=env, text=True, timeout=25)
    counts = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
    assert counts[0] and counts[0] == counts[1] and counts[2:] == [0, 0], counts
    return counts


def exercise(path, server):
    state = path.parent / "state"
    state.chmod(0o700)
    wiki = path.parent / "wiki"
    page = wiki / "guide.md"
    content = b"# Invoice\n\nAuthored invoice guide.\n"
    page.write_bytes(content)
    policy = json.loads(path.read_text())
    source = policy["sources"][0]
    source.update(allow=source["allow"][:1], recheckSeconds=3600)
    server.names = ["lookup"]
    server.revisions = {"lookup": "A"}
    params = {"runId": "watch"}
    policy["maintenance"] = dict(params, historySeconds=3600, dream=True, capture=["invoice", "missingterm"])
    path.write_text(json.dumps(policy))
    assert job(path, "scheduled")["error"] == "maintenance_denied" and not server.trace
    online = dict(modes=["scheduled", "change", "idle", "onlineDream"], calls=1, dailyCalls=3,
                  seconds=15, intervalSeconds=1, idleSeconds=60)
    policy["maintenance"]["online"] = online
    path.write_text(json.dumps(policy))
    first = job(path, "scheduled")
    assert first["verified"] == first["calls"] == 1 and not first.get("publication"), first
    before = len(server.trace)
    counts = searches(path, False)
    assert not list(state.glob("*.review"))
    assert searches(path, True) == counts
    assert list(state.glob("*.review")), "no review queue"
    dream = job(path, "dream")
    assert dream["ok"] and dream["pages_changed"] == dream["calls"] == 0, dream
    assert {(r["topic"], r["kind"], r["review"]) for r in dream["review"]} == {
        ("invoice", "hit", "cited_subject_available"), ("missingterm", "gap", "needs_evidence")}
    assert len(dream["review"]) == 2 and len(server.trace) == before
    for f in state.iterdir():
        assert b"CANARY" not in f.read_bytes()
        if f.suffix != ".review":
            assert b"missingterm" not in f.read_bytes()
    print("Capture opt-in, exact projection, deduplication and offline review PASS", flush=True)
    then = int(time.time() * 1000)
    assert job(path, "change")["reason"] == "unchanged"
    assert job(path, "idle")["error"] == "activity_required"
    marker = state / "activity"
    marker.touch()
    assert job(path, "idle")["reason"] == "active"
    os.utime(marker, (time.time() - 90,) * 2)
    server.revisions["lookup"] = "B"
    server.rows["lookup"][0]["object"] = "paid"
    second = job(path, "idle")
    assert second["calls"] == 1 and second["strategies"][0]["successes"] == 2, second
    past, current, history, denied = invoke(path, ["query", dict(params, asOf=then)], ["query", params],
                                            ["history", params], ["resume", dict(params, calls=2)])
    assert denied["error"] == "invalid_limit"
    assert history["intervals"][0]["until"] == second["generation"]
    assert "x19" in past["answer"] and "paid" in current["answer"], (past, current)
    server.revisions["lookup"] = "C"
    server.rows["lookup"][0]["object"] = "closed"
    third = job(path, "onlineDream")
    assert third["calls"] == 1 and third["strategies"][0]["calls"] == 3, third
    before = len(server.trace)
    assert job(path, "scheduled")["reason"] == "daily_budget" and len(server.trace) == before
    source["allow"] = []
    path.write_text(json.dumps(policy))
    assert job(path, "dream")["error"] == "scope_changed"
    assert invoke(path, ["query", params])[0]["error"] == "scope_changed"
    assert len(server.trace) == before and page.read_bytes() == content
    assert not list(wiki.glob("discovery-*.md"))
    print("Trigger grants, activity, temporal answers, daily cap, revocation and protected bytes PASS", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        exercise(setup(folder, server), server)
        server.shutdown()
