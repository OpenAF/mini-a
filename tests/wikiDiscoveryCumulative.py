"""Measure checked local reads in a single JVM, charging maintenance at query ten."""
import json
import subprocess
import tempfile
from wikiDiscoveryAcquisition import manual
from wikiDiscoveryMaintenance import environment

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
var root = getEnv("FIXTURE_ROOT")
var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
var control = getEnv("CONTROL_ROOT")
var wiki = new MiniAWikiManager({ root: control, backend: "fs", access: "ro", skipBootstrap: true })
var costs = { acquisition: 0, review: 0, refresh: 0, search: 0, typed: 0, calls: 0 }
var result = []
var answers = []

// Include permission checks and the public API in every measurement.
function timed(bucket, fn) {
  var before = java.lang.System.nanoTime()
  var value = fn()
  costs[bucket] += Math.round((java.lang.System.nanoTime() - before) / 1000)
  return value
}

// Reject execution errors instead of counting them as successful abstentions.
function execute(action, params) {
  var reply = ops.execute(ops.spec("discovery." + action, params), { confirm: true })
  if (!reply.ok) throw new Error(reply.error)
  return reply
}

// Use the original manual only. The generated snapshot is never a search answer.
function lexical() {
  var hit = wiki.search("invoice", { forceScan: true }).filter(h => h.path === "Guide.md")[0]
  return hit && io.readFileString(control + "/" + hit.path)
}

// Count the quarantine lookup against correction overhead.
function review() {
  var proposal = { claim: answers[0].claim, value: "different", reviewer: "editor" }
  execute("correct", proposal)
  if (typed().answer !== "unknown") throw new Error("Disputed fact escaped quarantine")
  execute("review", { claim: proposal.claim, decision: "dismissed", reviewer: "reviewer" })
}

// Each answer includes a source line through its evidence.
function typed() {
  return execute("query", { question: "What does invoice map to?" })
}

try {
  costs.calls += timed("acquisition", () => execute("start", { calls: 1 })).calls
  for (var i = 1; i <= 100; i++) {
    if (i === 10) {
      timed("review", review)
      costs.calls += timed("refresh", () => execute("refresh", { calls: 1 })).calls
    }
    var raw, read
    if (i % 2 === Number(getEnv("FIRST"))) raw = timed("search", lexical)
    read = timed("typed", typed)
    if (i % 2 !== Number(getEnv("FIRST"))) raw = timed("search", lexical)
    answers.push({ raw: raw, answer: read.answer, claim: read.claims[0].id,
      citation: read.evidence[0].id, line: read.evidence[0].line })
    result.push(clone(costs))
  }
  print("RESULT " + JSON.stringify({ answers: answers, samples: result }))
} finally {
  wiki.close()
}
"""


def trial(n):
    with tempfile.TemporaryDirectory() as folder:
        path, page = manual(folder, dict(text="invoice maps to x19"))
        control = path.parent / "control"
        control.mkdir()
        (control / page.name).write_bytes(page.read_bytes())
        env = dict(environment(path), FIRST=str(n % 2), CONTROL_ROOT=str(control))
        out = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, timeout=60, env=env)
        rows = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
        assert len(rows["answers"]) == 100 and page.read_text() == "invoice maps to x19"
        for a in rows["answers"]:
            assert a["raw"] == page.read_text() and a["line"] == 1
            assert a["answer"] == "Documented in billing: invoice mapsTo x19 ["+a["citation"]+"]"
        first = None
        for i, sample in enumerate(rows["samples"], 1):
            total = sum(sample[k] for k in ("acquisition", "review", "refresh", "typed"))
            assert sample["calls"] == (1 if i < 10 else 2)
            if first is None and total <= sample["search"]:
                first = i
            if i in (1, 10, 100):
                print(json.dumps(dict(sample, repeat=n, reads=i, total=total, first=first)), flush=True)
        print("State bytes", sum(f.stat().st_size for f in (path.parent/"state").iterdir()))


if __name__ == "__main__":
    for n in range(3):
        trial(n)
