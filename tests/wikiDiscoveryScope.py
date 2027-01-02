"""Check OS isolation, read boundaries, source separation and revocation."""
import json
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def isolated(path, server):
    policy = json.loads(path.read_text())
    policy.update(audience="owner", publish=False)
    policy["sources"][0].update(ownerRelease=True, publicRelease=False)
    path.write_text(json.dumps(policy))
    path.chmod(0o600)
    wiki = path.parent/"wiki"
    store = path.parent/"state"
    for folder in (wiki, store):
        folder.chmod(0o700)
    server.names = ["lookup"]
    denied = {"ok": False, "error": "scope_denied"}
    reads = [["preview"], ["status"], ["history"], ["query"], ["query", dict(view="ontology", layer="evidence")], ["export"]]
    assert invoke(path, *reads, ["start"]) == [denied]*(len(reads)+1)
    assert not server.trace and not list(store.iterdir())
    start, query, export = invoke(path, ["start"], ["query"], ["export"], owner=True)
    assert start["observations"] == 1 and not start.get("publication"), start
    assert "x19" in query["answer"] and export == denied
    assert all(f.stat().st_mode & 0o077 == 0 for f in store.iterdir())
    assert not list(wiki.rglob("*.md"))
    assert all("x19" not in str(f) and b"x19" not in f.read_bytes() for f in wiki.rglob("*") if f.is_file())
    n = len(server.trace)
    assert invoke(path, *reads) == [denied]*len(reads)
    store.chmod(0o750)
    assert invoke(path, *reads, owner=True) == [denied]*len(reads)
    store.chmod(0o700)
    policy["sources"][0]["ownerRelease"] = False
    path.write_text(json.dumps(policy))
    assert invoke(path, *reads, owner=True) == [denied]*len(reads)
    assert len(server.trace) == n
    print("Owner-only store, publication, export, counts, revocation PASS")


def separate(path, server):
    policy = json.loads(path.read_text())
    first = policy["sources"][0]
    second = dict(first, id="other", domain="logistics")
    second["allow"] = [dict(first["allow"][0], name="dispatch")]
    policy["sources"].append(second)
    path.write_text(json.dumps(policy))
    server.names = ["lookup", "dispatch"]
    server.rows["dispatch"] = [{"subject": "invoice", "object": "route"}]
    start, both, one = invoke(path, ["start"], ["query"], ["query", {"domain": "logistics"}])
    assert start["calls"] == 2 and both["answer"] == "unknown"
    assert len({c["id"] for c in both["claims"]}) == 2
    assert "route" in one["answer"] and "x19" not in str(one)
    server.rows["dispatch"] = [{"subject": "invoice", "object": "invalid value"}]
    partial, healthy, invalid = invoke(path, ["refresh"], ["query", {"domain": "billing"}],
                                       ["query", {"domain": "logistics"}])
    assert partial["failures"] == 1 and "x19" in healthy["answer"] and invalid["answer"] == "unknown"
    print("Distinct domains, ambiguity and independent failure PASS")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for case in (isolated, separate):
            with tempfile.TemporaryDirectory() as folder:
                case(setup(folder, server), server)
        server.shutdown()
