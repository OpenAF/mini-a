// Compare text retrieval with the ontology explore operation on questions that need several facts.
// Labels are used only for scoring. No model is called. Run from the repository root with oaf -f.
load("js/wiki/mini-a-wiki.js")
var file = "tests/wiki-ontology-retrieval/multihop.json"
var plan = io.readFileJSON(file)
var frozen = io.readFileJSON("tests/wiki-ontology-retrieval/questions.json")
var root = String(java.nio.file.Files.createTempDirectory("mini-a-multihop").toFile().getCanonicalPath())
var arms = ["lexical", "unified", "lookup", "explore", "unified+explore"]
var rounds = 3
var budget = { wiki: "primary", maxMillis: 2000, maxCandidates: 32, maxQueries: 16, maxInspected: 32, maxBytes: 12000,
  tokens: 3000, chunks: 5, expandGraph: false, __noTelemetry: true }

function size(value) {
  return af.fromString2Bytes(JSON.stringify(value)).length
}

// Follow only names that appear in the question. One name is expanded twice, as an agent without the answer would.
function explore(wm, names) {
  var out = { links: [], calls: 0, bytes: 0, firm: false }

  function call(params) {
    var result = wm.ontology("explore", params)
    if (!result.ok) throw new Error(JSON.stringify([params, result]))
    out.calls++
    out.bytes += size(result)
    return result
  }

  if (names.length === 2) {
    var path = call({ operation: "path", name: names[0], to: names[1], depth: 6 })
    out.links = (path.steps || []).map(s => ({ ends: [s.subject.label, s.object.label], page: s.page }))
    out.firm = path.status === "found" && !path.weak
    out.route = (path.steps || []).map(s => s.subject.label + " " + s.predicate + " " + s.object.label).join("; ") +
      (path.sameDirection === false ? " (links point both ways)" : "")
    return out
  }
  var first = call({ operation: "neighbors", name: names[0] })
  var seen = {}

  function keep(from, rows) {
    rows.forEach(r => out.links.push({ ends: [from, r.node.label], page: r.page }))
  }

  keep(names[0], first.links || [])
  ;(first.links || []).filter(r => ["instance", "concept"].includes(r.node.kind)).slice(0, 10).forEach(function(r) {
    if (seen[r.node.id]) return
    seen[r.node.id] = true
    keep(r.node.label, call({ operation: "neighbors", id: r.node.id }).links)
  })
  out.firm = out.links.length > 0
  return out
}

function covered(hop, texts, links) {
  var ends = hop.ends.map(e => e.toLowerCase()).sort().join("|")
  return texts.some(t => t.page === hop.page && t.text.includes(hop.line)) ||
    links.some(l => l.page === hop.page && l.ends.map(e => e.toLowerCase()).sort().join("|") === ends)
}

function sample(wm, q, arm) {
  var start = java.lang.System.nanoTime()
  var texts = []
  var links = []
  var row = { bytes: 0, calls: 0 }
  if (arm === "lexical") {
    var found = wm.retrieve(q.query, budget)
    texts = (found.evidence || []).map(e => ({ page: e.page || e.path, text: e.content }))
    row = { bytes: size(found), calls: 1 }
  } else if (arm !== "explore") {
    var out = wm.answer(q.query, arm === "lookup" ? { ontologyLookup: { name: q.names[0] } } : {})
    if (!out.ok) throw new Error(q.id + " " + out.error)
    texts = out.citations.concat(out.ontologyLookup ? out.ontologyLookup.citations : []).map(c => ({ page: c.page, text: c.excerpt }))
    row = { bytes: size(out), calls: 1 }
  }
  if (arm.endsWith("explore")) {
    var walk = explore(wm, q.names)
    links = walk.links
    row = { bytes: row.bytes + walk.bytes, calls: row.calls + walk.calls, firm: walk.firm, route: walk.route }
  }
  row.ms = Number(java.lang.System.nanoTime() - start) / 1e6
  row.hits = q.hops.map(h => covered(h, texts, links))
  return row
}

try {
  // Mix the pages with unrelated documentation, so a short wiki does not make search trivial.
  Object.keys(plan.pages).forEach(name => io.writeFileString(root + "/" + name, plan.pages[name]))
  Object.keys(frozen.corpora).forEach(wiki => frozen.corpora[wiki].forEach(function(name) {
    io.writeFileString(root + "/" + name, $sh(["git", "show", frozen.revision + ":docs/" + name]).get(0).stdout)
  }))
  var wm = new MiniAWikiManager({ root: root, access: "rw", backend: "fs", wikiretrievalv2: true, wikiontology: true,
    wikiunifiedretrieval: true, wikitelemetry: false, wikilexical: {} }, function() {})
  if (!wm.reindex({ skipGraph: true }).ok) throw new Error("reindex")
  var built = wm.ontology("reconcile")
  if (!built.ok || built.pending) throw new Error(JSON.stringify(built))
  // Warm every route before timing.
  wm.retrieve("documentation review", budget)
  wm.answer("Where can I find documentation?", {})
  wm.ontology("explore", { operation: "describe", name: "Warmup" })

  var rows = []
  for (var round = 0; round < rounds; round++) {
    plan.questions.forEach(function(q, i) {
      var shift = (i + round) % arms.length
      arms.slice(shift).concat(arms.slice(0, shift)).forEach(arm => rows.push(Object.assign({ id: q.id, kind: q.kind, arm: arm }, sample(wm, q, arm))))
    })
  }
  print("MULTIHOP questions " + sha256(io.readFileString(file)) + " pages " + io.listFiles(root).files.filter(f => /\.md$/.test(f.filename)).length)
  arms.forEach(function(arm) {
    var mine = rows.filter(r => r.arm === arm)
    var asked = mine.filter(r => r.kind !== "none")
    // Retrieval is deterministic here, so a question counts only when every round delivers all hops.
    var ids = plan.questions.filter(q => q.kind !== "none").map(q => q.id)
    var full = ids.filter(id => asked.filter(r => r.id === id).every(r => r.hits.every(h => h)))
    var hops = asked.reduce((n, r) => n + r.hits.length, 0) / rounds
    var hit = asked.reduce((n, r) => n + r.hits.filter(h => h).length, 0) / rounds
    var times = mine.map(r => r.ms).sort((a, b) => a - b)
    print("MULTIHOP " + arm + " · complete " + full.length + "/" + ids.length + " · hops " + Math.round(hit) + "/" + hops + " · median " +
      Math.round(times[Math.floor(times.length / 2)]) + " ms · mean " + Math.round(mine.reduce((n, r) => n + r.bytes, 0) / mine.length) + " bytes · calls " +
      (mine.reduce((n, r) => n + r.calls, 0) / mine.length).toFixed(1) + " · missed " + ids.filter(id => !full.includes(id)).join(","))
  })
  print("MULTIHOP unanswerable, explore reports a firm link: " + plan.questions.filter(q => q.kind === "none" &&
    rows.some(r => r.id === q.id && r.arm === "explore" && r.firm))
    .map(q => q.id + " " + rows.find(r => r.id === q.id && r.arm === "explore").route).join(" · "))
} finally {
  if (wm) wm.close()
  io.rm(root)
}
