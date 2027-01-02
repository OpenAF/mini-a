"""Cold linked answers must validate cited pages without rebuilding the full ontology."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

from wikiDiscovery import invoke
from wikiIntegrated import op


# Publish real pages, then link the read-only run with its original evidence.
def exercise(folder):
    wiki = folder / "wiki"
    store = folder / "store"
    wiki.mkdir()
    store.mkdir(mode=0o700)
    guide = wiki / "guide.md"
    guide.write_text("# Sparrow\n\nSparrow uses the local catalog.\n\n## Setup\n\nInstall Sparrow locally.\n")
    (wiki / "other.md").write_text("# Terms\n\nInvoice requires Payment\n")
    profile = folder / "profile.json"
    source = dict(id="pages", domain="wiki", inventory=True,
                  wiki=dict(scope="all", semantic=True, statements=True, links=True, modelAssistance="off"))
    profile.write_text(json.dumps(dict(version=1, root=str(wiki), store=str(store), audience="public",
                                       sources=[source], control=True, publish=False, defaultAccess="rw")))
    profile.chmod(0o600)
    os.environ.update(MINIA_DISCOVERY_PROFILE=str(profile), MINIA_WIKI_INTEGRATION=json.dumps(
        dict(root=str(wiki), wikiontology=True, wikiunifiedretrieval=True, runs=["docs"])))
    indexed, refreshed = op(wiki, ["wiki.reindex"], ["ontology.reconcile"])
    assert indexed["ok"] and refreshed["ok"], (indexed, refreshed)
    started, = invoke(profile, ["start", dict(runId="docs")])
    assert started["ok"] and not started["failures"], started

    # Check work performed, avoiding a flaky assertion against wall-clock time.
    script = """
load("js/wiki/mini-a-wikiops.js")
var wm = new MiniAWikiManager({ root: getEnv("TEST_ROOT"), access: "ro", wikiretrievalv2: true })
try {
  var engine = wm._retrievalV2
  var inventory = engine._resolveCatalogue
  var scans = 0

  // Count complete catalogue walks, including page-only scans.
  engine._resolveCatalogue = function() {
    scans++
    return inventory.apply(this, arguments)
  }
  var answer = wm.agentAnswer("How do I install Sparrow? Cite source paths.")

  // Simulate an optional projection that returns after the shared deadline.
  var execute = MiniADiscovery.execute
  var expired = false
  MiniADiscovery.execute = function(cfg, action, params) {
    if (action === "query" && isNumber(cfg.answerDeadline)) {
      expired = true
      sleep(Math.max(1, cfg.answerDeadline - now() + 10))
      return { ok: false, error: "time_limit" }
    }
    return execute(cfg, action, params)
  }
  var fallback = wm.agentAnswer("How do I install Sparrow?")
  print("RESULT " + JSON.stringify({ answer: answer, scans: scans, expired: expired, fallback: fallback }))
} finally {
  if (execute) MiniADiscovery.execute = execute
  wm.close()
}
"""
    output = subprocess.check_output(["oaf", "-c", script], env=dict(os.environ, TEST_ROOT=str(wiki)),
                                     text=True, timeout=60)
    result = json.loads(output.split("RESULT ")[-1])
    answer = result["answer"]
    assert answer["ok"] and answer.get("leads") and answer["citations"], result
    assert result["scans"] == 0, result
    fallback = result["fallback"]
    assert result["expired"] and fallback["partial"] and fallback["citations"], result
    assert fallback["status"] == "excerpts" and not fallback.get("leads"), result
    # Mutating a cited file without reindexing must invalidate the old run and excerpts.
    guide.write_text("# Withdrawn\n")
    stale, = op(wiki, ["wiki.answer", dict(question="How do I install Sparrow?")])
    assert not stale.get("leads") and "Install Sparrow locally" not in str(stale), stale
    print("Cold linked retrieval, cited leads and stale evidence checks passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        exercise(Path(work).resolve())
