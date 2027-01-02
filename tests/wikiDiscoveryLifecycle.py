"""Exercise saved runs and wiki ontology resets using disposable local data."""
import hashlib
import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path
from unittest.mock import patch

from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiIntegrated import op


def exercise(folder, server):
    profile = setup(folder, server)
    root = profile.parent / "wiki"
    store = profile.parent / "state"
    config = dict(root=str(root), wikiontology=True, runs=["linked"])
    server.names = ["lookup"]
    with patch.dict(os.environ, MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile)):
        first, second, refreshed, listing = invoke(profile, ["start", dict(runId="linked")],
            ["start"], ["refresh"], ["runs"])
        assert first["ok"] and second["ok"] and refreshed["ok"], (first, second, refreshed)
        current, linked = listing["runs"]
        assert current["runId"] == "default" and linked["blocked"] == "run_linked"
        assert "x19" not in str(listing) and str(root) not in str(listing)
        before = list(server.trace)
        checkpoint = store / (hashlib.sha256(f"{root}/default".encode()).hexdigest() + ".json")
        original = checkpoint.read_bytes()
        published = {p: p.read_bytes() for p in root.glob("*.md")}
        assert published and json.loads(original)["previous"]
        remove = ["delete", dict(runId="default", revision=current["revision"])]
        blocked, duplicate, stale = invoke(profile,
            ["delete", dict(runId="linked", revision=linked["revision"])],
            ["start", dict(createOnly=True)], ["delete", dict(runId="default", revision="stale")])
        assert [x["error"] for x in (blocked, duplicate, stale)] == ["run_linked", "already_started", "revision_conflict"]
        assert checkpoint.read_bytes() == original

        # A current revision alone is insufficient for protected checkpoints.
        for edit, reason in [(dict(status="paused"), "run_active"), (dict(status="running"), "run_active"),
                             (dict(uncertain=True), "run_unsettled"), (dict(publishPending=True), "publication_pending")]:
            checkpoint.write_text(json.dumps(dict(json.loads(original), **edit)))
            item = invoke(profile, ["runs"])[0]["runs"][0]
            assert item["blocked"] == reason
            denied, = invoke(profile, ["delete", dict(runId="default", revision=item["revision"])])
            assert denied["error"] == reason
        checkpoint.write_text(json.dumps(dict(json.loads(original), scope="different")))
        filtered, denied = invoke(profile, ["runs"], remove)
        assert filtered["runs"] == [linked] and denied["error"] == "scope_changed"
        checkpoint.write_bytes(original)

        # Reset only the local projection, including its decision queue.
        page = root / "Guide.md"
        page.write_text("# Guide\n\nInvoice requires Record\n")
        _, built, status = op(root, ["wiki.reindex"], ["ontology.reconcile"], ["ontology.status"])
        assert built["statements"] == 1 and status["local"]["pages"] == 1, (built, status)
        file = root / ".mini-a-wiki-state" / "ontology.json"
        state = json.loads(file.read_text())
        state["decisions"]["review"] = "reserved"
        file.write_text(json.dumps(state))
        race, reserved = op(root, ["ontology.delete", dict(revision=status["local"]["revision"])], ["ontology.status"])
        assert race["error"] == "revision_conflict"
        denied, = op(root, ["ontology.restart", dict(revision=reserved["local"]["revision"])])
        assert denied["error"] == "investigation_reserved"
        state["decisions"]["review"] = "deferred"
        state["pages"]["Guide.md"]["rows"] = []
        file.write_text(json.dumps(state))
        old, = op(root, ["ontology.status"])
        reset, fresh = op(root, ["ontology.restart", dict(revision=old["local"]["revision"])], ["ontology.status"])
        assert reset["statements"] == 1 and fresh["local"]["decisions"] == 0
        check_gates(root, remove[1], fresh["local"]["revision"])
        deleted, remaining = op(root, ["ontology.delete", dict(revision=fresh["local"]["revision"])], ["ontology.status"])
        assert deleted["deleted"] and not file.exists() and not remaining["local"]["saved"]
        assert remaining["claims"] == 1 and checkpoint.read_bytes() == original
        assert page.read_text() == "# Guide\n\nInvoice requires Record\n"

        # Old IDs cannot replay requests. Only a marker remains at the hashed path.
        deleted, listing, *denied = invoke(profile, remove, ["runs"], ["start"], ["history"], ["query"], ["refresh"])
        assert deleted["deleted"] and listing["runs"] == [linked]
        assert all(result["error"] == "run_deleted" for result in denied), denied
        assert set(json.loads(checkpoint.read_text())) == {"version", "root", "scope", "deleted"}
        assert all(p.read_bytes() == data for p, data in published.items())
        assert server.trace == before


def check_gates(root, run, revision):
    script = """load("js/wiki/mini-a-wikiops.js")
var operations = JSON.parse(getEnv("LIFECYCLE_OPS"))
;["ro", "rw"].forEach(function(access) {
  var runner = new MiniAWikiOps({ wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: access })
  operations.forEach(function(pair) {
    try {
      var r = runner.execute(runner.spec(pair[0], pair[1]), { confirm: access === "ro" })
      if (!r.ok) print("DENIED " + pair[0])
    } catch (e) {
      if (/writable|confirm=true/.test(String(e))) print("DENIED " + pair[0])
    }
  })
})"""
    ops = [["discovery.delete", run], ["ontology.restart", dict(revision=revision)], ["ontology.delete", dict(revision=revision)]]
    env = dict(os.environ, FIXTURE_ROOT=str(root), LIFECYCLE_OPS=json.dumps(ops))
    result = subprocess.check_output(["oaf", "-c", script], env=env, text=True, timeout=30)
    assert result.count("DENIED ") == 6, result


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        exercise(folder, server)
        server.shutdown()
        print("Run deletion, isolation, replay prevention, ontology reset and write gates passed")
