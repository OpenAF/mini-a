"""Finite run retention is isolated from shared and published data."""
import json
import tempfile
import threading
import time
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def exercise(path, server):
    policy = json.loads(path.read_text())
    source = policy["sources"][0]
    source.update(retention=5)
    server.names = ["lookup"]
    path.write_text(json.dumps(policy))
    denied, = invoke(path, ["start"])
    assert denied["error"] == "invalid_retention" and not server.trace
    policy.update(audience="owner", publish=False)
    source.update(ownerRelease=True, publicRelease=False)
    policy["sources"].append(dict(source, id="other", retention=600, inventory=False))
    path.write_text(json.dumps(policy))
    path.chmod(0o600)
    store = path.parent / "state"
    for folder in (path.parent / "wiki", store):
        folder.chmod(0o700)
    run, result, updated = invoke(path, ["start"], ["query"], ["refresh"], owner=True)
    assert "x19" in result["answer"], (run, result)
    assert run["retainUntil"] == updated["retainUntil"] <= run["generation"] + 5000
    generation = updated["generation"]
    time.sleep(max(0, run["retainUntil"]/1000-time.time()+.05))
    before = len(server.trace)
    operations = [[k] for k in ("status", "query", "history", "start", "resume", "refresh", "cancel")]
    operations.append(["cancel", dict(generation=generation-1)])
    denied = dict(ok=False, error="retention_expired")
    assert invoke(path, *operations, owner=True) == [denied]*len(operations)
    assert any(b"x19" in f.read_bytes() for f in store.glob("*.json"))
    purge, again = invoke(path, ["cancel", dict(generation=generation)], ["start"], owner=True)
    assert purge == dict(ok=True, status="purged") and again == denied
    assert not any(b"x19" in f.read_bytes() for f in store.rglob("*") if f.is_file())
    assert len(server.trace) == before
    print("Owner expiry, scope minimum, stale controls, compaction, replay denial PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        exercise(setup(folder, server), server)
        server.shutdown()
