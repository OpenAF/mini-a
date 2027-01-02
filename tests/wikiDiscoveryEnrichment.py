"""Reviewed two-way extension without replacing a human page."""
import hashlib
import json
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def digest(b):
    return hashlib.sha256(b).hexdigest()


def check(path, server):
    server.names = ["lookup"]
    policy = json.loads(path.read_text())
    policy["publish"] = False
    path.write_text(json.dumps(policy))
    _, query = invoke(path, ["start"], ["query"])
    claim = query["claims"][0]["id"]
    page = path.parent / "wiki" / "Guide.md"
    policy["publish"] = True
    for name in ("wrong", "reviewed"):
        companion = "discovery-" + digest(name.encode())[:20] + ".md"
        original = f"# Guide\n\n[Discovery]({companion})\n".encode()
        page.write_bytes(original)
        policy["enrichment"] = dict(page=page.name, runId=name, sha256=digest(original),
                                    reviewer="editor", assertions=[claim if name == "reviewed" else "0"*64])
        path.write_text(json.dumps(policy))
        start = ["start", dict(runId=name)]
        denied, run, repeat = invoke(path, ["start"], start, start)
        assert denied["error"] == "enrichment_denied" and run == repeat
        assert page.read_bytes() == original
        extension = page.parent / companion
        if name == "wrong":
            assert run["conflict"] and not extension.exists()
        else:
            assert run["publication"]["assertions"] == [claim]
            assert run["publication"]["companions"][0]["reviewer"] == "editor"
            assert "[Return to reviewed page](Guide.md)" in extension.read_text()
            page.write_bytes(b"human edit")
            previous = len(server.trace)
            assert all(r["error"] == "enrichment_changed" for r in invoke(path, start, ["query", start[1]]))
            assert page.read_bytes() == b"human edit" and previous == len(server.trace)
    print("Pinned target, assertion mismatch, repeat and human conflict PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        check(setup(folder, server), server)
        server.shutdown()
