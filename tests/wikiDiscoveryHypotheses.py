"""Development only. Paired acquisition arms run in separate local JVMs."""
import json
import os
import subprocess
import tempfile
import threading
import time
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup

# Disable only adaptive reordering in the control JVM. The same safety
# checks and evidence rules remain in force in every arm.
ARM = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
if (getEnv("ACTIVE") === "no") MiniADiscoveryOntology.investigate = function() {}
if (getEnv("VECTOR") === "yes") {
  loadLib(__miniAPath("js/memory/mini-a-embeddings.js"))
  // Normalized character-frequency vectors, no remote model or cache.
  function vector(label) {
    var values = Array(26).fill(0)
    label.toLowerCase().split("").forEach(ch => values[ch.charCodeAt(0) - 97]++)
    var norm = Math.sqrt(values.reduce((sum, n) => sum + n * n, 0))
    return values.map(n => n / norm)
  }
  var cache = new MiniAEmbeddings(getEnv("VECTOR_CACHE"), {
    model: { type: "fixture", model: "letter-counts" }, dimensions: 26, request: vector
  })
  MiniADiscoveryAcquisition.order = function(tasks) {
    var reference = cache.get("mapping")
    tasks.forEach(t => t.score = MiniAEmbeddings.cosine(reference, cache.get(t.rule.name)))
    return tasks.sort((a, b) => b.score - a.score)
  }
}
var ops = new MiniAWikiOps({ wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: "rw" })
var started = now()
var status = ops.execute(ops.spec("discovery.start", {}), { confirm: true })
var result = ops.execute(ops.spec("discovery.query", { predicate: "mapsTo" }))
if (cache) cache.close()
print("RESULT " + JSON.stringify([status, result, now() - started, cache && cache.stats]))
"""


def configure(path, server, denied):
    data = json.loads(path.read_text())
    source = data["sources"][0]
    rule = source["allow"][0]
    data.update(calls=2, publish=False)
    server.names = ["mapping", "mappingArchive", "denial"]
    source["allow"] = [dict(rule, name="mapping", support="candidate" if denied else "documented"),
                       dict(rule, name="mappingArchive", predicate="similarLabel", support="candidate"),
                       dict(rule, name="denial", predicate="notMapsTo", lineage="spec")]
    row = {"subject": "invoiceLines", "object": "z17"}
    server.rows = {"mapping": [row], "mappingArchive": [dict(row, object="invoiceLinesArchive")],
                   "denial": [row] if denied else []}
    path.write_text(json.dumps(data))


def compare(server):
    for vector in (False, True):
        for active in (False, True):
            for denied in (False, True):
                with tempfile.TemporaryDirectory() as folder:
                    path = setup(folder, server)
                    configure(path, server, denied)
                    env = dict(os.environ, ACTIVE="yes" if active else "no", VECTOR="yes" if vector else "no",
                               VECTOR_CACHE=str(path.parent / "vectors.mv"), MINIA_DISCOVERY_PROFILE=str(path), FIXTURE_ROOT=str(path.parent / "wiki"))
                    start = time.monotonic()
                    out = subprocess.check_output(["oaf", "-c", ARM], env=env, text=True, timeout=30)
                    elapsed = round(1000 * (time.monotonic() - start))
                    status, result, ms, stats = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
                    if vector:
                        assert stats["calls"] == 3 and stats["hits"] == 1, stats
                    else:
                        assert stats is None
                    calls = [p["name"] for m, p in server.trace if m == "tools/call"]
                    assert calls == ["mapping", "denial" if active else "mappingArchive"], (calls, status)
                    assert status["calls"] == 2 and not status["failures"] and len(server.trace) == 5
                    claim, = result["claims"]
                    assert (result["answer"] != "unknown") == (active and not denied), result
                    if active and denied:
                        assert claim["reason"] == "documented_denial" and len(result["evidence"]) == 2
                    if not active:
                        assert claim["reason"] == "incomplete_run"
                    size = sum(f.stat().st_size for f in (path.parent / "state").iterdir())
                    print(int(vector), int(active), int(denied), claim["state"], ms, elapsed, size, sum(f.stat().st_size for f in path.parent.glob("vectors*")), flush=True)


def transitions(path, server):
    configure(path, server, True)
    data = json.loads(path.read_text())
    rule = data["sources"][0]["allow"][0]
    data["sources"][0]["allow"].append(dict(rule, name="manual", support="documented", lineage="handbook"))
    data["calls"] = 4
    path.write_text(json.dumps(data))
    server.names.append("manual")
    server.rows["manual"] = []
    query = ["query", {"predicate": "mapsTo"}]
    _, first = invoke(path, ["start"], query)
    claim, = first["claims"]
    assert claim["state"] == "rejected"
    server.rows["manual"] = server.rows["mapping"]
    _, dispute = invoke(path, ["refresh"], query)
    assert dispute["claims"][0]["state"] == "disputed" and dispute["answer"] == "unknown"
    server.rows["denial"] = []
    refreshed, supported, history, cited = invoke(path, ["refresh"], query, ["history", {"id": claim["id"]}],
                                         ["query", {"evidence": claim["evidence"][0]}])
    assert refreshed["status"] == "completed" and refreshed["rounds"][2]["tool"] == "manual", refreshed
    assert "z17" in supported["answer"] and cited["answer"] == supported["answer"], (supported, cited)
    assert [change["state"] for change in history["changes"]] == ["rejected", "disputed", "documented"], history
    server.names.remove("denial")
    _, unavailable = invoke(path, ["refresh"], query)
    assert unavailable["answer"] == "unknown" and unavailable["claims"][0]["reason"] == "incomplete_run"
    print("Denial, contradiction, reopening, citation lookup and unavailable check PASS")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        print("vector active denied state in-process-ms cold-ms bytes vector-cache-bytes")
        compare(server)
        with tempfile.TemporaryDirectory() as work:
            transitions(setup(work, server), server)
        server.shutdown()
