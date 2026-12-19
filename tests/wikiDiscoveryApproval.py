"""Approval receipts cannot be replayed or used with a changed inventory."""
import json
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def exercise(path, server):
    data = json.loads(path.read_text())
    data.update(requireApproval=True, publish=False)
    path.write_text(json.dumps(data))
    server.names = ["lookup"]
    preview, queued, again, denied = invoke(path, ["preview"], ["start"], ["status"], ["resume"])
    assert preview["requireApproval"] and queued == again and queued["requested"] == ["docs/lookup"]
    assert denied["error"] == "approval_required"
    approval = ["resume", {"approval": queued["approval"]}]
    server.names = []
    stale, = invoke(path, approval)
    assert stale["error"] == "approval_stale"
    assert not any(m == "tools/call" for m, _ in server.trace)
    server.names = ["lookup"]
    run, waiting, replay, cancel = invoke(path, approval, ["refresh"], approval, ["cancel"])
    assert run["observations"] == 1 and waiting["approval"] != queued["approval"]
    assert replay["error"] == "approval_required" and cancel["status"] == "cancelled"
    assert sum(m == "tools/call" for m, _ in server.trace) == 1
    print("Deferred approval, stale inventory, replay and cancellation PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        exercise(setup(folder, server), server)
        server.shutdown()
