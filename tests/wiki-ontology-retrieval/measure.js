// Run four shipped read paths on identical pinned Markdown, with no labels or model credentials.
load("js/wiki/mini-a-wiki.js")
var plan = io.readFileJSON(getEnv("PHASE5_PLAN"))
var validator = require("tests/wikiRetrievalEvidence.js")
var arms = ["lexical", "graph", "unified", "ontology"]
if (plan.diagnostics) arms.push("scoped-ontology", "lexical-headroom", "graph-headroom")
var budget = { wiki: "primary", maxMillis: 2000, maxCandidates: 32, maxQueries: 16, maxInspected: 32,
  maxGraphExpansion: 5, maxGraphEdges: 128, maxBytes: 12000, tokens: 3000, chunks: 5, __noTelemetry: true }

function emit(event, row) {
  print("PHASE5 " + event + " " + JSON.stringify(row))
}

function elapsed(start) {
  return Number(java.lang.System.nanoTime() - start) / 1000000
}

// Validate each delivered byte range and its membership in the pinned posting.
function evidence(raw, pin, engine, row, kind) {
  var path = row.page || row.path
  if (!Object.prototype.hasOwnProperty.call(raw, path)) throw new Error("Unapproved evidence page: " + path)
  var ref = row.passage
  if (!ref) throw new Error("Missing passage for " + path)
  var posting = engine.lookupPassage(pin, ref.passageId)
  var source = raw[path]
  var text = row.excerpt ?? row.content ?? source.substring(ref.charStart, ref.charEnd)
  var first = ref.startLine || source.substring(0, ref.charStart).split("\n").length
  var last = ref.endLine || source.substring(0, ref.charEnd - 1).split("\n").length
  var citation = Object.assign({ startLine: first, endLine: last }, ref)
  var check = validator.check(source, { path: path, charStart: ref.charStart, charEnd: ref.charEnd, content: text,
    revision: row.revision, lineStart: row.line || row.lineStart || first, lineEnd: row.endLine || row.lineEnd || last, passage: citation })
  if (!check.correct || !posting || posting.path !== path || posting.wikiId !== ref.wikiId || posting.revision !== ref.revision ||
      ref.generation && ref.generation !== pin.generation || posting.charStart > ref.charStart || posting.charEnd < ref.charEnd) {
    throw new Error("Citation integrity failure for " + path + " " + JSON.stringify(check.reasons))
  }
  return { path: path, from: first, to: last, start: ref.charStart, end: ref.charEnd, revision: ref.revision,
    posting: ref.passageId, kind: kind, text: text }
}

function unique(rows) {
  var seen = new Set()
  return rows.filter(function(row) {
    var key = JSON.stringify([row.path, row.start, row.end])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function sample(wm, raw, pin, q, arm, round) {
  var start = java.lang.System.nanoTime()
  var headroom = arm.endsWith("-headroom")
  var graph = arm.startsWith("graph")
  var retrieval = arm === "lexical" || arm === "graph" || headroom
  var lookup = arm === "ontology" || arm === "scoped-ontology" ? Object.assign({}, q.lookup) : __
  if (arm === "scoped-ontology") {
    // Choose a scope from the public lexical packet alone. The extra call is timed.
    var seed = wm.retrieve(q.query, Object.assign({}, budget, { expandGraph: false }))
    var name = q.lookup.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    var pattern = new RegExp("(^|[^\\w.-])" + name + "([^\\w.-]|$)", "i")
    var first = (seed.evidence || []).find(item => pattern.test(item.content))
    if (first) lookup.page = first.path
  }
  var out
  var query = wm._retrievalV2._query
  try {
    // Same 27-slot admission for both headroom controls, as in the earlier
    // documentation benchmark. Only the graph control can fill the reserved five.
    if (headroom) wm._retrievalV2._query = function(snapshot, text, limit, expansion, request) {
      return query.call(this, snapshot, text, Math.min(27, limit), expansion, request)
    }
    out = retrieval ? wm.retrieve(q.query, Object.assign({}, budget, { expandGraph: graph })) :
      wm.answer(q.query, { ontologyLookup: lookup })
  } finally {
    if (headroom) delete wm._retrievalV2._query
  }
  var ms = elapsed(start)
  if (!out.ok) throw new Error(q.id + "/" + arm + " failed: " + out.error)
  var ordinary = []
  ;(retrieval ? out.evidence : out.citations).forEach(function(row) {
    ordinary.push(evidence(raw, pin, wm._retrievalV2, row, "baseline"))
    if (retrieval) (row.supportingContext || []).forEach(r => ordinary.push(evidence(raw, pin, wm._retrievalV2, r, "structural-context")))
  })
  var extra = (out.ontologyLookup?.citations || []).map(r => evidence(raw, pin, wm._retrievalV2, r, "ontology"))
  var native = unique(ordinary.concat(extra))
  // Preserve native order separately. For equal slots, give the explicit lookup
  // its evidence slots first, then fill the balance with ordinary citations.
  var equal = unique(extra.concat(ordinary)).slice(0, 5)
  emit("sample", { id: q.id, wiki: q.wiki, arm: arm, round: round, millis: ms, native: native, equal: equal,
    packetBytes: af.fromString2Bytes(JSON.stringify(out)).length, status: out.status || out.outcome,
    partial: out.partial === true || out.outcome === "partial", lookup: out.ontologyLookup?.status, lookupPage: lookup?.page,
    verifiedClaims: (out.claims || []).length, graphExpansions: out.budget?.used?.graphExpansion,
    routes: out.routes || out.stages || [], stops: out.stopReasons || [] })
}

emit("config", { runtime: getVersion(), arms: arms, budget: budget, revision: plan.revision, rounds: plan.rounds,
  questionsHash: plan.questionsHash, documents: plan.documents })
Object.keys(plan.documents).forEach(function(wiki) {
  var root = plan.root + "/" + wiki
  var wm = new MiniAWikiManager({ root: root, access: "rw", backend: "fs", wikiretrievalv2: true,
    wikiontology: true, wikiunifiedretrieval: true, usegraph: true, wikitelemetry: false, wikilexical: {} }, function() {})
  var pin
  try {
    var raw = Object.create(null)
    Object.keys(plan.documents[wiki]).forEach(function(path) {
      raw[path] = io.readFileString(root + "/" + path)
      if (sha256(raw[path]) !== plan.documents[wiki][path]) throw new Error("Document hash mismatch: " + path)
    })
    var start = java.lang.System.nanoTime()
    var index = wm.reindex({ skipGraph: true })
    var indexMs = elapsed(start)
    start = java.lang.System.nanoTime()
    var graph = wm.graph("build", { extraction: "semantic", modelHelp: "off", reconcile: "lexical", reconcileMaxPages: 1000 })
    var graphMs = elapsed(start)
    start = java.lang.System.nanoTime()
    var ontology = wm.ontology("reconcile")
    var ontologyMs = elapsed(start)
    if (!index.ok || !graph.ok || graph.partial || !ontology.ok || ontology.pending) {
      throw new Error("Maintenance failed for " + wiki + " " + JSON.stringify([index.ok, graph, ontology]).slice(0, 500))
    }
    emit("setup", { wiki: wiki, pages: Object.keys(raw).length, indexMs: indexMs, graphMs: graphMs, ontologyMs: ontologyMs,
      graph: wm._graph.stats(), ontology: ontology })
    pin = wm._retrievalV2.acquire()
    // Warm up outside the measured workload. Avoid exposing a held-out question before measurement.
    wm.retrieve("documentation review", Object.assign({}, budget, { expandGraph: true }))
    wm.answer("Where can I find documentation?", { ontologyLookup: { name: "unmatchedWarmupQuery" } })
    var questions = plan.questions.filter(q => q.wiki === wiki)
    for (var round = 0; round < plan.rounds; round++) {
      questions.forEach(function(q, i) {
        var offset = (i + round) % arms.length
        arms.slice(offset).concat(arms.slice(0, offset)).forEach(arm => sample(wm, raw, pin, q, arm, round))
      })
    }
    Object.keys(raw).forEach(function(path) {
      if (io.readFileString(root + "/" + path) !== raw[path]) throw new Error("Source changed during benchmark: " + path)
    })
  } finally {
    if (pin) wm._retrievalV2.release(pin)
    wm.close()
  }
})
