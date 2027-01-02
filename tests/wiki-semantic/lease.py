"""A separate owner request cancels during an RFC inference reservation."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var options = { wikiroot: getEnv("ROOT"), wikiaccess: "rw" }
var runner = new MiniAWikiOps(options)
var cfg = runner.targetConfig()
var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
var profile = active.profile
var wiki = profile.sources[0].wiki
wiki.semantic = true
wiki.rfcWindow = 128
wiki.modelPassages = "all"
profile.calls = 5
var lc = MiniADiscoveryProfile.manage(cfg, { action: "catalog" }).models.find(m => m.role === "lc")
profile.exploration = { recipient: lc.recipient, tokens: 48000, inputTokens: 8192, outputTokens: 1024 }
MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: active.revision, confirm: true })

// Deliver a valid, metered result after a separate operator changes the checkpoint.
var calls = 0
var cancelled
var params = { runId: "lease" }
MiniADiscoveryModel.complete = function(config, model, body) {
  calls++
  var owner = new MiniAWikiOps(options)
  cancelled = owner.execute(owner.spec("discovery.cancel", params), { confirm: true })
  var proposal = [0, "Rook carries encoded parcels.", "carries", 0.9]
  return { input: 100, output: 40, content: JSON.stringify({ claims: [proposal] }) }
}
runner.execute(runner.spec("wiki.reindex", {}), { confirm: true })
var result = runner.execute(runner.spec("discovery.start", params), { confirm: true })
print("RESULT " + JSON.stringify([calls, cancelled, result]))
"""

with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    (root / "wiki").mkdir()
    (root / "wiki/rfc123.md").write_text("# Test\n\nRook carries encoded parcels.\n")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
    env.update(ROOT=str(root / "wiki"), MINIA_DISCOVERY_DIR=str(root / "state"),
               OAF_LC_MODEL=json.dumps(dict(type="openai", url="http://127.0.0.1:1", key="fake", model="fixture")))
    output = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=90)
    (calls, cancelled, result), = [json.loads(line[7:]) for line in output.splitlines() if line.startswith("RESULT ")]
    assert calls == 1 and cancelled["status"] == result["status"] == "cancelled", (calls, cancelled, result)
    assert result["passageCoverage"]["modelExamined"] == 0
    assert result["budget"]["inputTokens"] == 100 and result["budget"]["outputTokens"] == 40
    state = json.loads(next((root / "state").glob("*.store/*.json")).read_text())
    assert state["status"] == "cancelled" and "reservation" not in state
    assert not any(row["method"] == "exploration" for row in state["observations"])
    print("PASS cancellation supersedes model lease and retains usage")
