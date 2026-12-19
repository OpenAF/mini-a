"""Paired, deterministic development and held-out comparisons. No live model."""
import json
import math
import os
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiDiscoveryScore import baseline


def compare(domain, label, target, tool):
    control = baseline(label, target)
    rows = []
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for index, variant in enumerate(["documented", "partial", "zero"]):
            with tempfile.TemporaryDirectory() as folder:
                profile = setup(folder, server)
                settings = json.loads(profile.read_text())
                source = settings["sources"][0]
                source["domain"] = domain
                rule = source["allow"][0]
                rule["name"] = tool
                source["allow"] = [rule, dict(rule, name="catalog", predicate="similarLabel",
                                              support="candidate", lineage="catalog")]
                profile.write_text(json.dumps(settings))
                server.names = ["catalog", tool]
                server.rows = {"catalog": [{"subject": label, "object": "archive"}],
                               tool: [{"subject": label, "object": target}] if index == 0 else []}
                if index == 1:
                    server.rows["catalog"].append({"subject": label, "object": "Order"})
                started = time.monotonic()
                query = ["query", {"question": f"What does {label} map to?"}]
                results = invoke(profile, ["start"], *([query]*20))
                elapsed = round((time.monotonic()-started)*1000)
                status, result = results[:2]
                assert status["calls"] == 2 and status["failures"] == 0
                assert all(item == result for item in results[1:])
                expected = target if index == 0 else "unknown"
                assert control[index][0] == expected
                assert (result["answer"] == "unknown") == (index != 0)
                if not index:
                    assert target in result["answer"] and result["evidence"][0]["id"] in result["answer"]
                wiki = profile.parent/"wiki"
                script = """load("js/wiki/mini-a-wiki.js")
var manager = new MiniAWikiManager({ root: getEnv("DISCOVERY_ROOT"), backend: "fs", access: "ro" })
try {
  print("HITS " + manager.search("mapsTo", { forceScan: true }).length)
} finally {
  manager.close()
}"""
                out = subprocess.check_output(["oaf", "-c", script], text=True,
                                              env=dict(os.environ, DISCOVERY_ROOT=str(wiki)))
                assert "HITS " + str(int(index == 0)) in out, out
                # Paired one-call ablation. Only ranking guidance differs.
                plain, unranked, focused, ranked = invoke(
                    profile, ["start", {"runId": "plain", "calls": 1}],
                    ["query", dict(query[1], runId="plain")],
                    ["start", {"runId": "guided", "calls": 1, "goal": "mapsTo"}],
                    ["query", dict(query[1], runId="guided")])
                assert plain["calls"] == focused["calls"] == 1
                assert unranked["answer"] == "unknown"
                assert ranked["answer"] == result["answer"]
                state = profile.parent/"state"
                rows.append(dict(domain=domain, variant=variant, coldPlus20ms=elapsed,
                                 calls=status["calls"], allRequests=len(server.trace),
                                 unrankedCorrect=int(index != 0), guidedCorrect=1,
                                 promoted=len([c for c in result["claims"] if c["state"] == "documented"]),
                                 allStateBytes=sum(f.stat().st_size for f in state.iterdir()),
                                 allMarkdownBytes=sum(f.stat().st_size for f in wiki.glob("*.md"))))
        server.shutdown()
    return rows


if __name__ == "__main__":
    data = compare("billing", "invoice", "x19", "lookup")
    if os.getenv("DISCOVERY_HOLDOUT") == "1":
        data += compare("observatory", "exposure", "q73", "catalogueZ")
    times = sorted(row["coldPlus20ms"] for row in data)
    print(json.dumps(data, indent=2))
    print("Nearest rank p50/p95", *[times[math.ceil(q*len(times))-1] for q in [.50, .95]])
