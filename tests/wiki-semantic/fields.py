"""Exercise record windows, exact citations and ambiguous IDs through public WikiOps."""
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
var cfg = runner.targetConfig()
var args = { runId: "records" }

// Reopen the persisted generation with the same profile.
function execute(action, params) {
  var result = runner.execute(runner.spec(action, params), { confirm: true })
  if (!result.ok) throw action + " " + result.error
  return result
}

var mode = getEnv("MODE")
if (["start", "dense", "invalid"].includes(mode)) {
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = active.profile
  var wiki = profile.sources[0].wiki
  wiki.semantic = true
  wiki.proseWindow = mode === "dense" ? 256 : 2
  profile.seconds = 90
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: active.revision, confirm: true })
  execute("wiki.reindex")
  var r = execute("discovery.start", args)
} else {
  var r = execute("discovery.status", args)
  while (r.status === "paused" && r.reason === "wiki_batch") r = execute("discovery.resume", args)
  if (mode === "delta") r = execute("discovery.refresh", { runId: args.runId, incremental: true })
}
print("RESULT " + JSON.stringify(r))
"""


def run(root, mode):
    env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
    env.update(ROOT=str(root / "wiki"), MODE=mode, MINIA_DISCOVERY_DIR=str(root / "state"))
    output = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=100)
    receipts = [json.loads(line[7:]) for line in output.splitlines() if line.startswith("RESULT ")]
    assert len(receipts) == 1, output[-1200:]
    return receipts[0]


for duplicate in (False, True):
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        wiki = root / "wiki"
        wiki.mkdir()
        data = [dict(id=i, code=f"A{i}", name=f'Port "Nº {i}" 🌊', iso_country="PT") for i in range(150)]
        if duplicate:
            data[-1]["id"] = 0
        doc = ("---\ningest_source_key: " + "1" * 40 + "\n---\n# Places\n\n```json\n" +
               json.dumps(data, ensure_ascii=False, indent=2) + "\n```\n")
        (wiki / "places.md").write_text(doc)
        first = run(root, "start")
        assert first["reason"] == "wiki_batch" and not first["fieldCoverage"]["complete"], first
        last = run(root, "resume")
        excluded = 6 if duplicate else 0
        assert last["fieldCoverage"] == dict(eligible=450, cited=450 - excluded, limited=0,
                                             excluded=excluded, complete=not duplicate), last
        assert last["passageCoverage"]["complete"] and last["passageCoverage"]["windows"] > 1
        state = json.loads(next((root / "state").glob("*.store/*.json")).read_text())
        rows = [r for r in state["observations"] if r["passage"].get("context")]
        assert len(rows) == len({r["passage"]["context"] for r in rows}) == 450 - excluded
        for row in rows:
            span = row["passage"]
            _, i, field = span["context"].split("/")
            record = data[int(i)]
            assert row["subjectLabel"] == "places.md id=" + str(record["id"])
            assert not duplicate or record["id"] != 0
            literal = doc.encode("utf-16-le")[2 * span["charStart"]:2 * span["charEnd"]].decode("utf-16-le")
            assert json.loads(literal) == record[field] == row["objectLabel"]
            assert hashlib.sha1(literal.encode()).hexdigest() == span["textHash"]
        if duplicate:
            assert last["reason"] == "incomplete" and last["incompleteReason"] == "partial_fields"
        else:
            assert run(root, "delta")["reason"] == "unchanged"
# Large single windows retain the explicit ceiling and report every uncited field.
for mode in ("dense", "invalid"):
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        wiki = root / "wiki"
        wiki.mkdir()
        data = [dict(id=i, code="A", name="B", type="C") for i in range(1400)]
        body = json.dumps(data, separators=(",", ":")) if mode == "dense" else '[{"id":'
        doc = "---\ningest_source_key: " + "2" * 40 + "\n---\n# Dense\n\n```json\n" + body + "\n```\n"
        (wiki / "dense.md").write_text(doc)
        result = run(root, mode)
        fields = result["fieldCoverage"]
        assert result["reason"] == "incomplete" and not fields["complete"], result
        if mode == "invalid":
            assert fields["invalid"] and fields["cited"] == 0
        else:
            assert fields["eligible"] == 4200 and fields["limited"] == 104, fields
            assert fields["cited"] + fields["excluded"] == 4096
print("PASS: record windows, identity, UTF-16, exclusion, reuse, invalid input and field ceiling")
