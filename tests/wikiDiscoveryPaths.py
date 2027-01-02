"""Discovery paths with a scripted model: no provider, no network.

Each page holds one slip or change that the paths must handle. Run from the repository root.
"""
import json
import os
from pathlib import Path
import subprocess
import tempfile

PAGES = {
    "ships.md": "# Ships\n\nFerries are passenger ships. Passenger ships are vessels.\n\n| Ship | Kind | Operator |\n|---|---|---|\n"
                "| Aurora Star | Ferry | Norvik Lines |\n| Petrel | Ferry | Selkie Shipping |\n",
    "amber.md": "# Amber Line\n\nEmber Tide sails the Amber Line.\n",
}

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var root = getEnv("ROOT")
var failed = 0
var calls = []
var mode = {}
function check(value, label) {
  print((value ? "PASS " : "FAIL ") + label)
  if (!value) failed++
}

// The stand-in reads the prompt and answers as a small model would, slips included.
MiniADiscoveryModel.complete = function(cfg, model, body, deadline, meter) {
  var system = body.messages[0].content
  var user = JSON.parse(body.messages[1].content)
  var kind = /^Plan what/.test(system) ? "plan" : /^You review an ontology/.test(system) ? "scout" : /^Check statements/.test(system) ? "judge" :
    /^Another reviewer/.test(system) ? "appeal" : /Extract ONLY what kind/.test(system) ? "classes" : "facts"
  calls.push({ kind: kind, size: (user.evidence || []).length })
  var cut = mode.cut && kind === "classes" && user.evidence.length > 1
  var reply = { claims: [] }
  var add = (e, s, p, o) => e.excerpt.indexOf(o) >= 0 || p === "subClassOf" ? reply.claims.push({ from: e.id, subject: s, predicate: p, to: e.id, object: o, confidence: 0.9 }) : 0
  if (kind === "plan") reply = { entities: ["vessel", "company", "line"], relations: [{ name: "operates", from: "company", to: "vessel" },
    { name: "sails", from: "vessel", to: "line" }], cues: ["operator", "sails"] }
  if (kind === "scout") reply = { relations: [], cues: [], gap: "none" }
  if (kind === "judge") reply = { wrong: user.statements.filter(s => s[2] === "operates" && /Aurora|Petrel/.test(s[1])).map(s => [s[0], "reversed"]) }
  if (kind === "appeal") reply = { proven: [] }
  if (kind === "classes" && !mode.silent) user.evidence.forEach(function(e) {
    if (/Ferries are/.test(e.excerpt)) {
      // The page uses plurals, and the second answer names the predicate as a key.
      add(e, "Ferry", "subClassOf", "passenger ship")
      reply.claims.push({ from: e.id, subject: "passenger ships", subClassOf: "vessels", to: e.id, object: "vessels", confidence: 0.9 })
    }
    if (/Aurora Star \|/.test(e.excerpt)) add(e, "Aurora Star", "type", "Ferry")
  })
  if (kind === "facts" && !mode.silent) user.evidence.forEach(function(e) {
    // The table is read backwards.
    e.excerpt.replace(/\| (Aurora Star|Petrel) \| Ferry \| ([^|]+) \|/g, (all, ship, company) => add(e, ship, "operates", company))
    // A page is skipped while others share its batch.
    var m = /(Ember Tide|Gull) sails the (\w+ Line)/.exec(e.excerpt)
    if (m && (!mode.crowded || user.evidence.every(x => / sails the /.test(x.excerpt)))) add(e, m[1] + (m[1] === "Ember Tide" ? " vessel" : ""), "sails", m[2])
  })
  meter.inputTokens = 100
  meter.outputTokens = cut ? model.outputTokens : 50
  return { content: cut ? "{}" : JSON.stringify(reply), input: 100, output: meter.outputTokens, outputLimit: model.outputTokens }
}

function ops(runs) { return new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true, wikiontologyruns: runs || __ }) }
function run(action, params, runs) {
  var runner = ops(runs)
  return runner.execute(runner.spec(action, params), { confirm: true })
}
function save(change) {
  var cfg = ops().targetConfig()
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  change(active.profile, MiniADiscoveryProfile.manage(cfg, { action: "catalog" }))
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: active.profile, revision: active.revision, confirm: true })
}
function links(id) {
  var found = run("discovery.query", { runId: id || "a", limit: 500 })
  return (found.claims || []).filter(c => c.endpointTypes).map(c => c.subjectLabel + " " + c.predicate + " " + c.objectLabel)
}
function model(view, runs) { return run("ontology.model", { view: view, limit: 500 }, runs).items || [] }
function finish(result, id) {
  for (var i = 0; i < 4 && result.ok && result.status === "paused"; i++) result = run("discovery.resume", { runId: id })
  return result
}
try {
  run("wiki.reindex")
  save(function(p, catalog) {
    p.calls = 30
    p.seconds = 120
    p.sources[0].wiki.semantic = true
    p.exploration = { recipient: catalog.models.find(m => m.role === "main").recipient }
  })

  // A long answer is cut until an explorer has one excerpt.
  mode.cut = true
  var first = finish(run("discovery.start", { runId: "a", goal: "Which company operates each vessel and which line does it sail?", focus: "auto" }), "a")
  mode.cut = false
  if (!first.study) print("run " + JSON.stringify(first).slice(0, 900))
  check(first.status === "completed" && first.study.stage === "done" && !first.study.callLimit, "study completes " + JSON.stringify(first.study && first.study.stage) + (first.error || ""))
  var sizes = calls.filter(c => c.kind === "classes").map(c => c.size)
  check(sizes[0] > 1 && sizes.includes(1) && !first.study.cut, "a cut answer is split and asked again: " + sizes)
  var have = links()
  check(have.includes("Ferries subClassOf passenger ships"), "a singular class matches the plural on the page")
  check(have.includes("passenger ships subClassOf vessels"), "a predicate written as a key is read")
  check(have.includes("Ember Tide sails Amber Line"), "a type word that the page does not have is dropped")
  check(have.includes("Norvik Lines operates Aurora Star") && have.includes("Selkie Shipping operates Petrel"), "a reversed link is turned around")
  check(!have.some(l => /^(Aurora Star|Petrel) operates/.test(l)) && first.study.setAside.filter(a => a.reason === "turned").length === 2, "the reversed form is gone and listed")
  run("ontology.reconcile", {}, "a")
  var classes = model("classes", "a")
  var ferry = classes.find(c => c.label === "ferry")
  check(ferry && classes.find(c => c.id === (ferry.parents[0].id || ferry.parents[0])).label === "passenger ship", "the hierarchy reaches the ontology")

  // A refresh reads a new page by itself and keeps what an unchanged page said, whatever the model answers now.
  io.writeFileString(root + "/gull.md", "# Gull\n\nGull sails the Coast Line.\n")
  run("wiki.reindex")
  mode = { crowded: true }
  var second = finish(run("discovery.refresh", { runId: "a" }), "a")
  have = links()
  check(second.ok && have.includes("Gull sails Coast Line"), "a page without any planned link gets its own path")
  check(have.includes("Norvik Lines operates Aurora Star") && have.includes("Ember Tide sails Amber Line"), "earlier findings stay")
  mode = { silent: true }
  finish(run("discovery.refresh", { runId: "a" }), "a")
  check(have.every(l => links().includes(l)), "a refresh without answers loses nothing")

  // An edited page loses its own findings only.
  io.writeFileString(root + "/amber.md", "# Amber Line\n\nClosed since 2020.\n")
  run("wiki.reindex")
  check(!links().includes("Ember Tide sails Amber Line"), "an edited page no longer supports its finding")
  var rows = model("relations", "a").map(r => r.subject.label + " " + r.predicate + " " + r.object.label)
  check(rows.includes("Norvik Lines operates Aurora Star") && !rows.includes("Ember Tide sails Amber Line"), "other pages keep theirs in the ontology: " + rows)

  // A later policy change does not empty the ontology, but losing a source does.
  save(p => p.calls = 20)
  rows = model("relations", "a").map(r => r.subject.label + " " + r.predicate + " " + r.object.label)
  check(rows.includes("Norvik Lines operates Aurora Star"), "a finished run stays readable after another limit")
  check(run("discovery.resume", { runId: "a" }).error === "scope_changed", "operator actions still need the same policy")
  save(p => p.sources[0].wiki.exclude = (p.sources[0].wiki.exclude || []).concat("ships.md"))
  rows = model("relations", "a").map(r => r.subject.label + " " + r.predicate + " " + r.object.label)
  check(!rows.includes("Norvik Lines operates Aurora Star"), "a narrower source hides the earlier run")

  // Independent paths run side by side, find the same, and every call is charged.
  save(function(p) {
    p.sources[0].wiki.exclude = p.sources[0].wiki.exclude.filter(x => x !== "ships.md")
    p.calls = 30
    p.concurrency = 3
  })
  mode = {}
  calls = []
  var active = 0
  var peak = 0
  var lock = new java.util.concurrent.locks.ReentrantLock()
  var count = function(by) {
    lock.lock()
    active += by
    peak = Math.max(peak, active)
    lock.unlock()
  }
  var scripted = MiniADiscoveryModel.complete
  MiniADiscoveryModel.complete = function(cfg, model, body, deadline, meter) {
    count(1)
    try {
      sleep(150, true)
      return scripted(cfg, model, body, deadline, meter)
    } finally {
      count(-1)
    }
  }
  for (var i = 0; i < 9; i++) io.writeFileString(root + "/more" + i + ".md", "# Gull " + i + "\n\nGull sails the Coast Line.\n")
  run("wiki.reindex")
  var wide = finish(run("discovery.start", { runId: "b", goal: "Which company operates each vessel and which line does it sail?", focus: "auto" }), "b")
  check(peak > 1 && peak <= 3, "paths run in parallel within the concurrency limit: " + peak)
  check(wide.modelCalls === calls.length && wide.calls <= 30, "every parallel call is charged: " + wide.modelCalls + " of " + calls.length)
  check(links("b").includes("Norvik Lines operates Aurora Star") && links("b").includes("Ferries subClassOf passenger ships"), "parallel paths find the same")

  // A small call limit ends the study early and says so.
  mode = {}
  save(p => p.calls = 6)
  var short = finish(run("discovery.start", { runId: "c", goal: "Which company operates each vessel and which line does it sail?", focus: "auto" }), "c")
  check(short.calls <= 6 && short.study && short.study.callLimit === true, "an early end is reported: " + short.calls + " calls")
} catch (e) {
  check(false, "unexpected " + (e.discoveryCode || e) + " " + e.stack)
}
print(failed ? "FAILED " + failed : "ALL PASS")
"""

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        base = Path(folder).resolve()
        root = base / "wiki"
        root.mkdir()
        for name, text in PAGES.items():
            (root / name).write_text(text)
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
        env |= dict(ROOT=str(root), MINIA_DISCOVERY_DIR=str(base / "operator"),
                    OAF_MODEL="(type: ollama, url: 'http://127.0.0.1:1', model: scripted)")
        proc = subprocess.run(["oaf", "-c", SCRIPT], text=True, env=env, timeout=280, capture_output=True, stdin=subprocess.DEVNULL)
        print(proc.stdout[-6000:], proc.stderr[-2000:])
        assert "ALL PASS" in proc.stdout
