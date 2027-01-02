"""Frozen v3 comparison. Answer keys stay in the Python scorer."""
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time
from wikiDiscoveryAcquisition import manual
from wikiDiscoveryMaintenance import environment
from wikiDiscoveryPhase0 import fixtures, launch, score

# All four reads use the same local acquisition. Never consult Guide.md
# in the generated-page reader, even if ordinary search matches both.
BATCH = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var root = getEnv("FIXTURE_ROOT")
var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
var wm = new MiniAWikiManager({ root: root, backend: "fs", access: "ro", skipBootstrap: true })
var result = { reads: [] }
var question = getEnv("QUESTION")
var term = getEnv("TERM")
var started = now()

// Abort on any error rather than scoring it as an abstention.
function execute(action, params) {
  var response = ops.execute(ops.spec("discovery." + action, params), { confirm: true })
  if (!response.ok) throw new Error(response.error)
  return response
}

// Record search results and structured evidence independently.
function measure() {
  var begin = now()
  var pages = wm.search(term, { forceScan: true })
    .filter(hit => /^discovery-[a-f0-9]{20}\.md$/.test(hit.path))
    .map(hit => io.readFileString(root + "/" + hit.path))
  var middle = now()
  var response = execute("query", { question: question })
  result.reads.push({ pages: pages, typed: response, markdownMs: middle - begin, typedMs: now() - middle })
}

try {
  result.start = execute("start", { calls: 1 })
  result.acquireMs = now() - started
  measure()
  var before = now()
  result.dream = MiniADiscovery.maintain({ root: root, backend: "fs", access: "rw" }, "dream")
  result.dreamMs = now() - before
  measure()
  print("RESULT " + JSON.stringify(result))
} finally {
  wm.close()
}
"""


def compare(split):
    data = json.loads(Path("examples/wiki-discovery-baseline.json").read_text())
    suite = list(fixtures(data[split]))
    oracle = data["answers"][split]
    marker = secrets.token_hex(24)
    os.environ["PHASE_ZERO_PRIVATE_KEY_MARKER"] = marker
    baseline, _ = launch(True, suite, marker)
    print(split, "pinned", score(suite, baseline, oracle), flush=True)
    for (name, case), control in zip(suite, baseline):
        with tempfile.TemporaryDirectory() as folder:
            path, page = manual(folder, case)
            policy = json.loads(path.read_text())
            policy["sources"][0]["domain"] = data[split]["domain"]
            policy.update(calls=1, seconds=30, maintenance=dict(runId="default", dream=True, historySeconds=3600))
            path.write_text(json.dumps(policy))
            env = environment(path)
            del env["PHASE_ZERO_PRIVATE_KEY_MARKER"]
            env.update(QUESTION=case["goal"], TERM=case["term"])
            started = time.monotonic()
            out = subprocess.check_output(["oaf", "-c", BATCH], env=env, text=True, timeout=30)
            elapsed = round(1000*(time.monotonic()-started))
            assert marker not in out and page.read_text() == case["text"]
            result = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
            status, dream = result["start"], result["dream"]
            assert status["calls"] == 1 and not status["failures"] and not status["traffic"]["requests"]
            assert dream.get("ok") and dream["calls"] == dream["pages_changed"] == 0, dream
            target = oracle[name]
            expected = target["object"] if target else None
            before, after = result["reads"]
            assert before["typed"] == after["typed"] and before["pages"] == after["pages"]
            for row in result["reads"]:
                answer = row["typed"]
                lines = "\n".join(row["pages"])
                matches = re.findall(r"^[-] \w+ / "+case["term"]+r" mapsTo (\w+) ", lines, re.M)
                assert matches == ([expected] if expected else []), (name, matches)
                assert (answer["answer"] == "unknown") == (expected is None), name
                if expected:
                    observation, = answer["evidence"]
                    citation = observation["id"]
                    assert observation["line"] == target["line"] and observation["object"] == expected
                    assert citation in answer["answer"] and "#e"+citation in lines
                    assert "Line "+str(target["line"])+" at revision "+observation["revision"] in lines
            print(json.dumps(dict(split=split, case=name, coldMs=elapsed, pinnedMs=control["ms"],
                                  acquireMs=result["acquireMs"], dreamMs=result["dreamMs"],
                                  searchMs=[r["markdownMs"] for r in result["reads"]],
                                  typedMs=[r["typedMs"] for r in result["reads"]], facts=status["verified"],
                                  stateBytes=sum(f.stat().st_size for f in (path.parent/"state").iterdir()))), flush=True)


if __name__ == "__main__":
    compare("holdout" if os.getenv("DISCOVERY_V3_FINAL") == "1" else "development")
