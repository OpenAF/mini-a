"""Full passage scanning, restart, hidden content and independent inference."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({wikiroot: getEnv("ROOT"), wikiaccess: "rw"})
var cfg = runner.targetConfig()
var mode = getEnv("MODE")
var args = {runId: "scan"}

// Keep policy and host validation intact. The mock sees only excerpt IDs and text.
MiniADiscoveryModel.complete = function(config, model, body) {
  var input = JSON.parse(body.messages[1].content)
  var claims = []
  input.evidence.forEach(function(e) {
    if (e.candidate || e.excerpt.includes("SECRET")) throw new Error("unexpected disclosure")
    if (e.excerpt.includes("QUIC uses TLS.")) {
      claims.push([e.id, "QUIC", "uses", e.id, "TLS", 0.9])
      claims.push([e.id, "TLS", "uses", e.id, "QUIC", 0.9])
    }
  })
  return {input: 120, output: 100, content: JSON.stringify({claims: claims, gap: "No further facts"})}
}

// Check public receipts even when the script host masks exceptions.
function run(action, params) {
  var result = runner.execute(runner.spec(action, params), {confirm:true})
  if (!result.ok && mode !== "changed") throw new Error(JSON.stringify(result))
  return result
}

if (mode === "start") {
  var active = MiniADiscoveryProfile.manage(cfg, {action: "get"})
  var profile = active.profile
  var model = MiniADiscoveryProfile.manage(cfg, {action: "catalog"}).models.find(m => m.role === "lc")
  profile.sources[0].wiki.semantic = true
  profile.sources[0].wiki.rfcWindow = 2
  profile.sources[0].wiki.exclude = ["Hidden"]
  profile.exploration = {recipient:model.recipient, tokens:48000, inputTokens:14800, outputTokens:768}
  profile.seconds = 90
  MiniADiscoveryProfile.manage(cfg, {action:"save", profile:profile, revision:active.revision, confirm:true})
  run("wiki.reindex")
  var r = run("discovery.start", args)
} else {
  if (mode === "changed") run("wiki.reindex")
  var r = run("discovery." + (mode === "read" ? "status" : "resume"), args)
  for (var n = 0; mode === "finish" && r.status === "paused" && n < 8; n++) {
    r = run("discovery.resume", args)
  }
}
if (mode === "read") r.findings = run("discovery.query", {runId:"scan", view:"ontology", limit:100})
print("RESULT " + JSON.stringify(r))
"""


def run(base, mode):
    env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
    env.update(ROOT=str(base / "wiki"), MINIA_DISCOVERY_DIR=str(base / "state"), MODE=mode,
               OAF_LC_MODEL=json.dumps(dict(type="openai", url="http://127.0.0.1:1", key="fake", model="fixture")))
    output = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=120)
    results = [json.loads(line[7:]) for line in output.splitlines() if line.startswith("RESULT ")]
    assert len(results) == 1, output[-1500:]
    return results[0]


for changed in (False, True):
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        wiki = root / "wiki"
        (wiki / "Hidden").mkdir(parents=True)
        (wiki / "Hidden/other.md").write_text("SECRET")
        path = wiki / "rfc9114.md"
        path.write_text("## Intro\n\n" + "Padding. " * 96 + "QUIC uses TLS.\n\n" +
                        "## Imports\n\n  BWS = <BWS, see [HTTP], Section 5.6.3>\n" +
                        "  OWS = <OWS, see [HTTP], Section 5.6.3>\n\n" +
                        "## Status\n\nThe 301 (Moved Permanently) status code indicates relocation.\n\n" +
                        "## Negative\n\nQUIC does not use WRONG.\n\n" +
                        "## Rules\n\nIf ready, a client MUST send data unless the queue is empty.\n" +
                        "When idle, a client MUST send data. A server SHOULD mirror headers.\n" +
                        "However, a server MAY omit generated fields. A proxy MUST\n NOT forward data.\n" +
                        "A cache SHOULD NOT store stale entries and SHOULD discard invalid entries.\n" +
                        "A recipient MUST either reject the request or remove whitespace.\n" +
                        "A server can send a reply only when ready. HTTP uses TLS when idle. QPACK uses streams to track tables, while peers refer to them.\n" +
                        "For example, a server MUST invent secrets. It MUST guess. A cache MAY NOT guess.\n" +
                        "HTTP uses WRONG. However, that is an exception. A client MUST guess unless\n\n## End\n\nHTTP/3 uses QPACK.\n")
        start = run(root, "start")
        assert start["reason"] == "wiki_batch" and start["passageCoverage"]["examined"] == 2, start
        assert not start["passageCoverage"]["complete"] and not start["modelCalls"]
        if changed:
            path.write_text(path.read_text() + "\n## Changed\n")
            result = run(root, "changed")
            assert not result["ok"] and result["error"] == "wiki_refresh_required", result
            continue
        result = run(root, "finish")
        reopened = run(root, "read")
        assert result["passageCoverage"] == reopened["passageCoverage"]
        stats = result["passageCoverage"]
        assert stats["complete"] and stats["examined"] == stats["total"] == 6 and stats["windows"] == 3, stats
        assert stats["modelExamined"] == 4, stats
        claims = result["exploration"]["claims"]
        assert claims["accepted"] == 1 and claims["reasons"] == {"statement_mismatch": 1}, claims
        raw = json.loads(next((root / "state").glob("*.store/*.json")).read_text())
        relations = {(r.get("subjectLabel"), r["predicate"], r.get("objectLabel")) for r in raw["observations"]}
        assert {("QUIC", "uses", "TLS"), ("HTTP/3", "uses", "QPACK"), ("301", "hasName", "Moved Permanently"),
                ("BWS", "references", "HTTP"), ("OWS", "references", "HTTP")} <= relations
        assert all(obj != "WRONG" for _, _, obj in relations)
        query = reopened["findings"]
        rules = [r for r in query["claims"] if "rule" in r]
        assert query["answer"] == "unknown" and all(c["state"] == "candidate" for c in rules)
        assert len(rules) == 11, rules
        assert all(
            any(e["claim"] == c["id"] and e.get("rule") == c["rule"] for e in query["edges"]) for c in rules)
        assert len({c["object"] for c in rules}) == len(rules)
        spans = {}
        for c in rules:
            q = c["rule"]
            sentence = path.read_text()[q["charStart"]:q["charEnd"]]
            assert hashlib.sha1(sentence.encode()).hexdigest() == q["textHash"]
            marker = "modal" if "modal" in q else "verb"
            assert path.read_text()[q[marker + "Start"]:].startswith(q[marker])
            for marker in ("condition", "exception"):
                flag = "conditional" if marker == "condition" else marker
                offset = q.get(marker + "Start")
                assert q[flag] == (offset is not None)
                if offset is not None:
                    assert q["charStart"] <= offset < q["charEnd"]
            assert c["subjectLabel"] in sentence and c["objectLabel"] in sentence
            spans[c["predicate"], c["objectLabel"], q["exception"]] = sentence
        assert spans["scopedMust", "send", True].startswith("If ready,")
        assert spans["scopedMust", "send", False].startswith("When idle,")
        assert "MAY omit" in spans["scopedShould", "mirror", True]
        assert "However" in spans["scopedMay", "omit", True]
        assert "NOT forward" in spans["scopedMustNot", "forward", False]
        assert spans["scopedShould", "discard", False] == spans["scopedShouldNot", "store", False]
        assert "or remove" in spans["scopedMustChoose", "either", False]
        assert ("HTTP", "uses", "TLS") not in relations
        assert "when idle" in spans["scopedUses", "TLS", False]
        assert "while peers" in spans["scopedUses", "streams", False]
        assert "only when" in spans["scopedCan", "send", False]
print("PASS: RFC scan, full text, restart, stale index, blind model and reversed claim")
