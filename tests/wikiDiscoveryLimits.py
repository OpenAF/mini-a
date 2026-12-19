"""Live local gateway fault, source revocation and concurrent operator tests."""
import json
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


class DelayedGateway(Gateway):
    def do_POST(self):
        if len(self.server.trace) == 3:
            self.server.waiting.set()
            self.server.release.wait(2.8)
        super().do_POST()


def exercise(mode):
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), DelayedGateway) as server:
        server.waiting = threading.Event()
        server.release = threading.Event()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = setup(folder, server)
        server.names = ["lookup"]
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(invoke, path, ["start"])
            assert server.waiting.wait(15)
            started = time.monotonic()
            try:
                if mode == "revoke":
                    policy = json.loads(path.read_text())
                    policy["sources"][0]["allow"] = []
                    path.write_text(json.dumps(policy))
                else:
                    status, conflict, cancel = invoke(path, ["status"], ["resume"], ["cancel"])
                    assert status["calls"] == 1 and status["uncertain"]
                    assert conflict["error"] == "lease_active"
                    assert cancel["status"] == "cancelled"
                    print("cancel acknowledged", round(time.monotonic()-started, 3), "s including JVM and status + conflicting resume")
            finally:
                server.release.set()
            result, = future.result()
            if mode == "revoke":
                assert result["error"] == "scope_changed", result
            else:
                assert result["status"] == "cancelled" and not result["observations"], result
            assert len([m for m, _ in server.trace if m == "tools/call"]) == 1
            assert not list((path.parent/"wiki").glob("*.md"))
            print(mode, round(time.monotonic()-started, 3), "s until joined")
        server.shutdown()


if __name__ == "__main__":
    exercise("cancel")
    exercise("revoke")

    # Deliberately oversize a source to check bounded rejection, not indexing capacity.
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = setup(folder, server)
        server.names = ["lookup"]
        server.rows["lookup"] = [{"subject": "entity"+str(i), "object": "kind"} for i in range(15000)]
        started = time.monotonic()
        result, = invoke(path, ["start"])
        assert result["failures"] == 1 and not result["observations"] and not result.get("publication")
        print("15k rejection", round(time.monotonic()-started, 3), "s")
        server.shutdown()
