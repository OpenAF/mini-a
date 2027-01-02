"""Public WikiOps tests. Only provider inference is stubbed. Run from the checkout."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw" })
var cfg = runner.targetConfig()
var mode = getEnv("MODE")
var args = { runId: "trial" }
var calls = []

// Fail closed if model-visible evidence contains suggestions, hidden text or tools.
MiniADiscoveryModel.complete = function(config, model, body) {
  var context = JSON.parse(body.messages[1].content)
  var list = context.evidence
  if (list.some(e => Object.keys(e).sort().join() !== "excerpt,id" || /SECRET/.test(e.excerpt))) throw "disclosure"
  calls.push(list.map(e => e.id))
  if (mode === "start" && calls.length === 1) return { input: 100, output: 5, content: "{" }
  if (mode === "cutoff") return { input: 100, output: 1024, content: '{"claims":[]}' }
  if (mode === "overflow" && calls.length === 1) return { input: 100, output: 50, content: '{"claims":[],"more":true}' }
  if (mode === "outage") throw { discoveryCode: "unavailable" }
  if (mode === "timeout") throw { discoveryCode: "deadline" }
  var claims = []
  list.forEach(function(e) {
    if (e.excerpt.includes("Tern carries")) {
      claims.push([e.id, "Tern", "carries", "encoded messages", 0.9])
      claims.push([e.id, "Tern", "carries", "encoded messages", 0.9])
      claims.push([e.id, "encoded messages", "carries", "Tern", 0.9])
      claims.push([e.id, "Tern", "carries", "messages", 0.9])
      claims.push([e.id, "Tern", "uses", "encoded messages", 0.9])
      claims.push([999, "Tern", "uses", "encoded messages", 0.9])
    }
    if (e.excerpt.includes("FIR uses")) claims.push([e.id, "FIR", "USES", "Bark", 0.9])
    if (e.excerpt.includes("Swan")) claims.push([e.id, "Swan", "carries", "Glass", 0.9])
  })
  return { input: 100, output: 80, content: JSON.stringify({ claims: mode === "start" ? claims : claims.slice(0, 3) }) }
}

// Exercise ordinary grants, reservations, revisions and receipt serialization.
function run(action, params) {
  return runner.execute(runner.spec(action, params), { confirm: true })
}
if (["start", "timeout", "outage", "plain", "cutoff", "overflow"].includes(mode)) {
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = active.profile
  var wiki = profile.sources[0].wiki
  wiki.semantic = true
  wiki.exclude = ["Hidden"]
  profile.calls = mode === "start" ? 2 : 5
  profile.seconds = 90
  if (mode === "plain") wiki.proseWindow = 128
  else {
    wiki.rfcWindow = 128
    wiki.modelPassages = "all"
    var lc = MiniADiscoveryProfile.manage(cfg, { action: "catalog" }).models.find(m => m.role === "lc")
    profile.exploration = { recipient: lc.recipient, tokens: 48000, inputTokens: 8192, outputTokens: 1024 }
  }
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: active.revision, confirm: true })
  run("wiki.reindex")
  var r = run("discovery.start", args)
} else {
  if (mode === "changed") run("wiki.reindex")
  var r = run("discovery.status", args)
  if (mode === "resume") r = run("discovery.resume", args)
  if (mode === "repeat") r = run("discovery.start", args)
  if (mode === "delta") r = run("discovery.refresh", { runId: "trial", incremental: true })
  if (mode === "refresh" || mode === "changed") {
    r = run("discovery.refresh", { runId: "trial", reprocess: true, revision: mode === "changed" ? getEnv("REV") : r.revision })
  }
}
print("RESULT " + JSON.stringify([r, calls]))
"""


def run(root, mode, revision=""):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
    env.update(ROOT=str(root / "wiki"), MINIA_DISCOVERY_DIR=str(root / "state"), MODE=mode, REV=revision,
               OAF_LC_MODEL=json.dumps(dict(type="openai", url="http://127.0.0.1:1", key="fake", model="fixture")))
    text = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, timeout=100, env=env)
    results = [json.loads(line[7:]) for line in text.splitlines() if line.startswith("RESULT ")]
    assert len(results) == 1, text[-800:]
    result, calls = results[0]
    assert result["ok"] or mode == "changed", result
    return result, calls


def setup(folder):
    root = Path(folder).resolve()
    (root / "wiki/Hidden").mkdir(parents=True)
    (root / "wiki/Hidden/secrets.md").write_text("SECRET")
    (root / "wiki/rfc123.md").write_text(
        "# Data\n\nTern carries encoded\n messages. FIR uses Bark.\n\n"
        "Swan never carries Glass. Swan carries Glass when idle.\n\n" +
        "".join(f"## Port {n}\n\nOpaque details for entry {n}.\n\n" for n in range(43)))
    return root


with tempfile.TemporaryDirectory() as tmp:
    root = setup(tmp)
    first, calls = run(root, "start")
    assert len(calls) == 2 and calls[1] == calls[0][:8], (first, calls)
    assert first["passageCoverage"]["modelExamined"] == 8 and not first["passageCoverage"]["modelComplete"]
    assert first["budget"]["childTokens"] == 2 * 9216 and first["budget"]["outputTokens"] == 85
    claims = first["exploration"]["claims"]
    assert claims["novel"] == claims["confirmations"] == 1, claims
    assert claims["reasons"] == {"duplicate": 1, "statement_mismatch": 4, "evidence_not_visible": 1}, claims
    assert run(root, "repeat") == (first, [])
    last, seen = run(root, "refresh")
    assert calls[1] + sum(seen, []) == list(range(last["passageCoverage"]["total"])), last
    coverage = last["passageCoverage"]
    assert coverage["modelExamined"] == coverage["total"] and not coverage["modelComplete"]
    assert last["incompleteReason"] == "partial_extraction" and not last["uncertain"], last
    (root / "wiki/rfc123.md").write_text("Changed.")
    result, calls = run(root, "changed", last["revision"])
    assert not calls and result.get("error") == "wiki_refresh_required", result

with tempfile.TemporaryDirectory() as tmp:
    root = setup(tmp)
    completed, calls = run(root, "overflow")
    assert calls[1] == calls[0][:8] and completed["passageCoverage"]["modelComplete"], completed
    assert sum(calls[1:], []) == list(range(completed["passageCoverage"]["total"]))

for failure in ("outage", "timeout", "cutoff"):
    with tempfile.TemporaryDirectory() as tmp:
        root = setup(tmp)
        r, calls = run(root, failure)
        assert len(calls) == (1 if failure == "timeout" else 3), r
        if failure == "cutoff":
            assert r["incompleteReason"] == "output_limit" and r["budget"]["outputTokens"] == 3072, r
        assert r["budget"]["childTokens"] == len(calls) * 9216 and not r["passageCoverage"]["modelExamined"]
        assert not r["passageCoverage"]["modelComplete"] and r["reason"] == "incomplete"
        if failure == "timeout":
            # Simulate a crash after the reservation write, before the result transaction.
            path = next((root / "state").glob("*.store/*.json"))
            s = json.loads(path.read_text())
            s.update(status="running", deadline=1, reservation=dict(until=1, task="@explore", tasks=["@explore"]))
            path.write_text(json.dumps(s))
            stopped, calls = run(root, "resume")
            assert not calls and stopped["uncertain"] and stopped["incompleteReason"] == "interrupted_inference", stopped
            window = next((root / "state").glob("*.store/*.window"))
            ledger = json.loads(window.read_text())
            usage = next(iter(ledger["sources"].values()))
            usage.update(times=[int(time.time() * 1000)] * 64, retryAfter=0)
            window.write_text(json.dumps(ledger))
            paused, calls = run(root, "refresh")
            assert not calls and paused["reason"] == "model_rate_limit" and paused["retryAt"], paused
            usage["times"] = [1] * 64
            window.write_text(json.dumps(ledger))
            completed, calls = run(root, "resume")
            assert calls[0][0] == 0 and completed["passageCoverage"]["modelComplete"], completed
            assert run(root, "delta")[0]["reason"] == "unchanged"

with tempfile.TemporaryDirectory() as tmp:
    root = setup(tmp)
    doc = ("# Guide\n\nCedar is a broker. It manages Nodes and stores Logs.\n\n"
           "Records are created by Juniper. Maple includes Dust, Soil, and Moss.\n\n"
           "Elm does not support Ash. When active, Hazel uses Oak. Pine uses Coal. However, an exception applies.\n\n"
           "```\nGhost uses Phantom.\n```\n")
    (root / "wiki/rfc123.md").write_text(doc)
    result, calls = run(root, "plain")
    state = json.loads(next((root / "state").glob("*.store/*.json")).read_text())
    facts = set()
    for row in state["observations"]:
        if "statementSpan" in row:
            q = row["statementSpan"]
            assert hashlib.sha1(doc[q["charStart"]:q["charEnd"]].encode()).hexdigest() == q["textHash"]
            facts.add((row["subjectLabel"], row["predicate"], row["objectLabel"]))
    assert facts == {("Cedar", "type", "broker"), ("Cedar", "manages", "Nodes"), ("Cedar", "stores", "Logs"),
                     ("Juniper", "creates", "Records"), *(("Maple", "includes", k) for k in ("Dust", "Soil", "Moss"))}, facts
print("PASS: retries, budget, restart, duplicate, grounding, outage, timeout, interruption, scope and prose")
