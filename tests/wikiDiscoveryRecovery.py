"""Inject failures between dispatch, reconciliation, revision inspection and publication."""
import hashlib
import json
import os
import signal
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


class Gate(Gateway):
    def do_POST(self):
        if len(self.server.trace) == 3:
            self.server.waiting.set()
            self.server.release.wait(8)
        if len(self.server.trace) == 4 and self.server.mode == "revision":
            self.server.revisions["lookup"] = "B"
        try:
            super().do_POST()
        except (BrokenPipeError, ConnectionResetError):
            assert self.server.mode == "interrupt"


def exercise(mode):
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gate) as server:
        server.waiting = threading.Event()
        server.release = threading.Event()
        server.mode = mode
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = setup(folder, server)
        server.names = ["lookup"]
        policy = json.loads(path.read_text())
        if mode == "interrupt":
            policy["seconds"] = 3
        if mode == "revision":
            policy["sources"][0]["recheckSeconds"] = 60
            server.revisions = {"lookup": "A"}
        path.write_text(json.dumps(policy))
        page = path.parent / "wiki" / ("discovery-" + hashlib.sha256(b"default").hexdigest()[:20] + ".md")
        if mode == "interrupt":
            proc = subprocess.Popen(["ojob", "utils/wikiDiscover.yaml"], start_new_session=True,
                                    env=dict(os.environ, MINIA_DISCOVERY_PROFILE=str(path)))
            try:
                assert server.waiting.wait(15)
            finally:
                if proc.poll() is None:
                    os.killpg(proc.pid, signal.SIGKILL)
                proc.wait(timeout=10)
                server.release.set()
            state = json.loads(next((path.parent / "state").glob("*.json")).read_text())
            assert state["reservation"]["task"] == "docs/lookup"
            time.sleep(max(0, state["deadline"] / 1000 - time.time() + .05))
            result, again = invoke(path, ["resume"], ["start"])
            assert result == again and result["calls"] == result["failures"] == 1 and result["uncertain"], result
            assert not page.exists()
        else:
            with ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(invoke, path, ["start"])
                assert server.waiting.wait(15)
                try:
                    if mode == "pause":
                        paused, = invoke(path, ["pause"])
                        assert paused["status"] == "paused" and paused["uncertain"]
                    if mode == "edit":
                        page.write_bytes(b"Protected\r\n")
                finally:
                    server.release.set()
                result, = future.result()
            if mode == "pause":
                assert result["status"] == "paused" and not page.exists(), result
                resumed, again = invoke(path, ["resume"], ["start"])
                assert resumed == again and resumed["verified"] == 1 and page.exists()
                # Simulate a crash after the journal write but before linking.
                checkpoint = next((path.parent / "state").glob("*.json"))
                saved = json.loads(checkpoint.read_text())
                original = page.read_bytes()
                page.rename(page.with_suffix(".backup"))
                saved["publication"]["pending"] = True
                checkpoint.write_text(json.dumps(saved))
                recovered, = invoke(path, ["start"])
                assert page.read_bytes() == original and not recovered["publication"]["pending"]
            elif mode == "edit":
                assert page.read_bytes() == b"Protected\r\n" and result["conflict"] and not result.get("publication")
            else:
                answer, = invoke(path, ["query"])
                assert answer["answer"] == "unknown" and not page.exists() and not result["verified"], result
                assert result["skipped"] == [{"source": "docs", "reason": "revision_changed"}]
        assert sum(m == "tools/call" for m, _ in server.trace) == 1
        print(mode, "PASS, one dispatch", flush=True)
        server.shutdown()


if __name__ == "__main__":
    for scenario in ("interrupt", "pause", "edit", "revision"):
        exercise(scenario)
