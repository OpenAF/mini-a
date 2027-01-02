"""Verify quoted proposals through WikiOps. No live model or public labels."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw" })
var config = runner.targetConfig()
var active = MiniADiscoveryProfile.manage(config, { action: "get" })
var profile = active.profile
var wiki = profile.sources[0].wiki
wiki.semantic = true
wiki.rfcWindow = 128
wiki.modelPassages = "all"
profile.calls = 5
var lc = MiniADiscoveryProfile.manage(config, { action: "catalog" }).models.find(m => m.role === "lc")
profile.exploration = { recipient: lc.recipient, tokens: 48000, inputTokens: 8192, outputTokens: 1024 }
MiniADiscoveryProfile.manage(config, { action: "save", profile: profile, revision: active.revision, confirm: true })

// The same subject and object occur in the real sentence and a forged quote.
MiniADiscoveryModel.complete = function(config, model, body) {
  var input = JSON.parse(body.messages[1].content)
  var id = input.evidence.find(e => e.excerpt.includes("Tern carries")).id
  if (input.evidence.some(e => Object.keys(e).sort().join() !== "excerpt,id")) throw "disclosure"
  var claims = [
    [id, "Tern carries encoded messages.", "carries", 0.9],
    [id, "Tern carries encoded messages that expire.", "carries", 0.9],
    [id, "Tern carries encoded messages.", "stores", 0.9],
    [id, "Ash never uses Birch.", "uses", 0.9],
    [id, "Oak stores Elm.", "stores", 0.9],
    [id, "Larch stores Pine.", "stores", 1.5],
    [999, "Tern carries encoded messages.", "carries", 0.9],
    [id, "Sage uses Rose.", "uses", 0.9]
  ]
  return { input: 100, output: 190, content: JSON.stringify({ claims: claims }) }
}
runner.execute(runner.spec("wiki.reindex", {}), { confirm: true })
var result = runner.execute(runner.spec("discovery.start", { runId: "quotes" }), { confirm: true })
print("RESULT " + JSON.stringify(result))
"""

with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    (root / "wiki").mkdir()
    quote = "Tern carries encoded\n messages."
    page = ("# Data\n\n" + quote + " Ash never uses Birch. Oak stores Elm. Except in winter. "
            "Larch stores Pine. Sage uses Rose.\n")
    (root / "wiki/rfc123.md").write_text(page)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
    env.update(ROOT=str(root / "wiki"), MINIA_DISCOVERY_DIR=str(root / "state"),
               OAF_LC_MODEL=json.dumps(dict(type="openai", url="http://127.0.0.1:1", key="fake", model="fixture")))
    output = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=90)
    result = next(json.loads(line[7:]) for line in output.splitlines() if line.startswith("RESULT "))
    stats = result["exploration"]["claims"]
    assert stats["accepted"] == 2 and stats["novel"] == stats["confirmations"] == 1, stats
    assert stats["reasons"] == dict(statement_mismatch=4, evidence_not_visible=1, invalid_fields=1), stats
    assert not result["passageCoverage"]["modelComplete"], result
    state = json.loads(next((root / "state").glob("*.store/*.json")).read_text())
    rows = [r for r in state["observations"] if r["method"] == "exploration"]
    assert {r["subjectLabel"] for r in rows} == {"Tern", "Sage"}
    span = next(r["statementSpan"] for r in rows if r["subjectLabel"] == "Tern")
    assert page[span["charStart"]:span["charEnd"]] == quote
    assert span["textHash"] == hashlib.sha1(quote.encode()).hexdigest()
    print("Quoted evidence, validation and partial coverage passed")
