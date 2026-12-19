"""Small-group suppression, rival evidence and query citation boundaries."""
import json
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def exercise(path, server):
    data = json.loads(path.read_text())
    source = data["sources"][0]
    rule = source["allow"][0]
    server.names = ["lookup", "other"]
    server.rows["other"] = [{"subject": "invoice", "object": "archive"}]
    source["allow"] = [rule, dict(rule, name="other", lineage="alternate")]
    path.write_text(json.dumps(data))
    capped, unanswered, full, disputed = invoke(
        path, ["start", {"calls": 1}], ["query"], ["refresh"], ["query"])
    assert capped["calls"] == 1 and capped["questions"] and not capped.get("publication")
    assert unanswered["answer"] == disputed["answer"] == "unknown"
    assert full["calls"] == 2 and all(c["state"] == "disputed" for c in disputed["claims"])
    print("Capped rival and competing targets PASS")
    server.names = ["lookup"]
    _, empty = invoke(path, ["refresh"], ["query", {"offset": 1}])
    assert empty["answer"] == "unknown" and not empty["evidence"]
    source.update(allow=[dict(rule, kind="aggregate")], minimumGroup=5)
    path.write_text(json.dumps(data))
    row = server.rows["lookup"][0]
    row["count"] = 5
    approved, candidate = invoke(path, ["start", {"runId": "counts"}], ["query", {"runId": "counts"}])
    assert approved["observations"] == 1 and not approved.get("publication")
    assert candidate["answer"] == "unknown" and candidate["claims"][0]["state"] == "candidate"
    row.update(count=4, object="CANARY")
    suppressed, result = invoke(path, ["refresh", {"runId": "counts"}], ["query", {"runId": "counts"}])
    assert suppressed["failures"] == 1 and not result["claims"]
    assert not any(b"CANARY" in file.read_bytes() for file in (path.parent/"state").iterdir() if file.is_file())
    print("Citation pagination, aggregate boundary and canary PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        exercise(setup(folder, server), server)
        server.shutdown()
