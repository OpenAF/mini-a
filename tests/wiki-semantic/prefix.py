"""Preserve original support while binding scope across one-posting wiki windows."""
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
profile.sources[0].wiki.semantic = true
profile.sources[0].wiki.proseWindow = 1
MiniADiscoveryProfile.manage(config, { action: "save", profile: profile, revision: active.revision, confirm: true })

// No configured providers, predictions or labels enter discovery.
function execute(action, params) {
  var result = runner.execute(runner.spec(action, params), { confirm: true })
  if (!result.ok) throw action + " " + result.error
  return result
}
execute("wiki.reindex", {})
var p = { runId: "prefix" }
var result = execute("discovery.start", p)
while (result.status === "paused" && result.reason === "wiki_batch") result = execute("discovery.resume", p)
print("RESULT " + JSON.stringify(result.passageCoverage))
"""


def cite(source, span):
    text = source[span["charStart"]:span["charEnd"]]
    assert hashlib.sha1(text.encode()).hexdigest() == span["textHash"]
    return text


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    wiki = root / "wiki"
    wiki.mkdir()
    prefix = "A registry stores codes"
    qualified = prefix + " in batches."
    unqualified = prefix + "."
    text = ("Introductory paragraph. " * 120 + "\n\n" + qualified + "\n\n" + unqualified)
    (wiki / "one.md").write_text(text)
    (wiki / "two.md").write_text(unqualified)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
    env.update(ROOT=str(wiki), MINIA_DISCOVERY_DIR=str(root / "state"))
    out = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=90)
    coverage, = [json.loads(line[7:]) for line in out.splitlines() if line.startswith("RESULT ")]
    assert coverage["windows"] >= 3 and coverage["complete"], coverage
    state = json.loads(next((root / "state").glob("*.store/*.json")).read_text())
    rows = [o for o in state["observations"] if o["predicate"] == "stores"]
    assert rows and len({row["id"] for row in rows}) == len(rows)
    bound = []
    for row in rows:
        source = (wiki / row["page"]).read_text()
        support = cite(source, row["passage"])
        span = row.get("statementSpan", row["passage"])
        if span.get("qualifier"):
            assert row["page"] == "one.md" and span["qualifier"] == "in batches"
            assert cite(source, span) == qualified
            bound.append(support)
        else:
            assert cite(source, span) in (prefix, unqualified)
            assert row["page"] != "one.md" or span["charStart"] > text.index(qualified)
    assert prefix in bound and len(bound) == 2, bound
    assert {row["page"] for row in rows} == {"one.md", "two.md"}
    print("PASS prefix support, qualified window and repeated unqualified statements")
