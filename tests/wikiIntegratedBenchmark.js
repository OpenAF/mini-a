// Compare identical questions and passages. No answer key or model credentials enter this process.
load("js/wiki/mini-a-wiki.js")
load("js/core/mini-a-eval.js")
var workload = JSON.parse(getEnv("INTEGRATION_BENCH"))
var trace
var work
var testWiki = new MiniAWikiManager({ root: workload.root, access: "rw", backend: "fs", skipBootstrap: true,
  usegraph: true, wikigraphsemantic: false, wikiunifiedretrieval: true, wikiontology: true })

// Restrict baseline and integrated readers to the same primary, candidate and evidence limits.
function sample(method, q) {
  trace = workload.diagnose ? { pool: [] } : __
  work = __
  var start = nowNano()
  var response
  if (!["lexical", "graph"].includes(method)) response = testWiki.answer(q)
  else {
    var graph = method === "graph"
    var r = testWiki.retrieve(q, { wiki: "primary", maxCandidates: 32, maxQueries: 16,
      maxGraphExpansion: graph ? 5 : 0, expandGraph: graph, maxGraphEdges: 128,
      maxInspected: 5, maxMillis: 2000, maxBytes: 12000, chunks: 5, tokens: 3000 })
    response = { status: "passages", citations: (r.evidence || []).map(function(e) {
      return { page: e.path, line: e.lineStart, endLine: e.lineEnd, excerpt: e.content }
    }) }
  }
  var elapsed = (nowNano() - start) / 1000000
  if (!response.citations) throw new Error(JSON.stringify(response))
  return { ms: elapsed, bytes: new java.lang.String(JSON.stringify(response)).getBytes("UTF-8").length,
    status: response.status, citations: response.citations, claims: response.claims, trace: trace, work: work }
}

// Inspect the exact V2 generation without receiving any questions or expected answers.
function eligibleRanges(paths) {
  var engine = testWiki._retrievalV2
  var pin = engine.acquire(__, false, { currentOnly: true })
  var pending = engine._pending(), ranges = {}
  var L = Packages.org.apache.lucene
  try {
    paths.forEach(function(path) {
      var page = engine.lookupPage(pin, path)
      if (!page || testWiki._isControlPage(path) || !engine._constraints(page, {}) ||
          !engine._active(page, pending, {}, now() + 5000, __, __, pin)) throw new Error("Ineligible " + path)
      var raw = io.readFileString(workload.root + "/" + path)
      if (page.revision !== sha1(raw) || !page.passageIds.length) throw new Error("Stale or empty " + path)
      ranges[path] = page.passageIds.map(function(id) {
        var r = engine.lookupPassage(pin, id)
        var found = pin.searcher.search(new L.search.TermQuery(new L.index.Term("id", id)), 2)
        if (found.scoreDocs.length !== 1) throw new Error("Missing or duplicate " + id)
        var doc = testWiki._luceneStoredDoc(pin.searcher, found.scoreDocs[0].doc)
        if (r.path !== path || r.revision !== page.revision || r.pageId !== page.pageId ||
            String(doc.get("recordType")) !== "passage" || String(doc.get("page")) !== path ||
            String(doc.get("text")) !== raw.substring(r.charStart, r.charEnd)) throw new Error("Invalid " + id)
        return [r.charStart, r.charEnd]
      })
    })
    return ranges
  } finally {
    engine.release(pin)
  }
}

if (workload.preflight) {
  try {
    if (!testWiki.reindex().ok) throw new Error("Preflight indexing failed")
    print("ELIGIBLE " + JSON.stringify(eligibleRanges(workload.preflight)))
  } finally {
    testWiki.close()
  }
  exit(0)
}

try {
  var ri = testWiki.reindex()
  if (!ri.ok) throw new Error(JSON.stringify(ri))
  var built = testWiki.graph("build", { extraction: "structural", modelHelp: "off", reconcile: "lexical" })
  if (!built.ok) throw new Error(JSON.stringify(built))
  var stages = []
  for (var pass = 0; pass < 2; pass++) {
    var started = now()
    var result = testWiki.ontology("reconcile")
    if (!result.ok) throw new Error(JSON.stringify(result))
    stages.push({ ms: now() - started, result: result })
  }
  print("STAGES " + JSON.stringify(stages))
  var methods = workload.methods
  // Isolate ranking, field weights and the seed limit on this disposable reader.
  // Restore normal query arguments before later structural support lookups.
  var intent = methods.includes("current")
  var vocabulary = methods.includes("prior") || intent
  var paraphrases = methods.includes("reader") || vocabulary
  if (methods.includes("previous") || methods.includes("prior16") || methods.includes("transfer") || paraphrases) {
    var engine = testWiki._retrievalV2
    var retrieve = testWiki.retrieve
    var lookup = engine._query
    // Keep older comparisons on their original reader. In the new comparison
    // all four arms use the prior coverage and example selection stages.
    var alternatives = engine._answerAlternatives
    var margin = engine._answerMargin
    var subject = engine._answerSubject
    var named = engine._answerNamed
    // Keep the original ranking stack active in each phrase ablation.
    var cueQuery = engine._answerCueQuery
    var cueSelection = engine._answerCueSelection
    engine._answerCueQuery = function(parsed, phrases, qb) {
      if (intent && ["cue-candidates", "integrated"].includes(methods[0])) return cueQuery.call(this, parsed, phrases, qb)
      return parsed
    }
    engine._answerCueSelection = function(ordered, branch) {
      if (intent && ["cue-selection", "integrated"].includes(methods[0])) cueSelection.call(this, ordered, branch)
    }
    engine._answerSubject = function(branch, parsed, qb) {
      if (!intent && (!vocabulary || !["subject", "integrated"].includes(methods[0]))) return parsed
      return subject.call(this, branch, parsed, qb)
    }
    engine._answerNamed = function(ordered, branch) {
      if (intent || vocabulary && ["subject", "integrated"].includes(methods[0])) named.call(this, ordered, branch)
    }
    engine._answerAlternatives = function(text) {
      return intent || vocabulary && ["expand", "both", "integrated"].includes(methods[0]) ? alternatives.call(this, text) : []
    }
    engine._answerMargin = function(leading) {
      return intent || vocabulary && ["select", "both", "integrated"].includes(methods[0]) ? margin.call(this, leading) : 0
    }
    // Reproduce the prior reader and isolate each single-question change.
    var coverage = engine._answerCoverage
    var examples = engine._answerExamples
    engine._answerCoverage = function() {
      if (vocabulary || ["integrated", "coverage"].includes(methods[0])) return coverage.apply(this, arguments)
    }
    engine._answerExamples = function() {
      if (vocabulary || ["integrated", "examples"].includes(methods[0])) return examples.apply(this, arguments)
    }
    // Restrict supplementary searches on this disposable reader only.
    var branches = engine._answerBranches
    engine._answerBranches = function(query) {
      if (paraphrases || ["integrated", "transfer", "compact"].includes(methods[0])) return branches.call(this, query)
      if (!["body", "definition", "clause"].includes(methods[0])) return []
      return branches.call(this, query).filter(b => b.kind === methods[0])
    }
    testWiki.retrieve = function(query, opts) {
      if (["previous", "fields"].includes(methods[0])) delete opts.__answerPassages
      var r = retrieve.call(this, query, opts)
      var used = r.budget.used
      work = { queries: used.queries, candidates: used.candidates, materialized: used.materializedPassages }
      if (trace) {
        trace.graph = used.graphExpansion
        trace.selection = r.timings && r.timings.measured.evidenceSelection
      }
      if (used.candidates > 32 || used.queries > 16 || used.inspected > 5 || used.bytes > 12000 ||
          used.estimatedTokens > 3000 || r.evidence.length > 5) throw new Error("budget")
      return r
    }
    engine._query = function(pin, query, limit, expansions, request) {
      var original = request.options.__answerPassages
      if (methods[0] === "native") request.options.__answerPassages = false
      if (methods[0] === "fields") request.options.__answerPassages = true
      if (methods[0] === "combined32") limit = 32
      // The pinned default index has no optional synonym or feedback searches.
      // Two extra attempts reproduce the previous one-search-per-clause reader.
      if (["transfer", "compact"].includes(methods[0])) expansions = Math.min(2, expansions)
      if (methods[0] === "compact" && original && branches.call(this, query).length === 2) limit = Math.min(limit, 10)
      try {
        var result = lookup.call(this, pin, query, limit, expansions, request)
        if (trace) trace.pool = result.hits.map(h => [h.record.path, h.record.startLine, h.record.endLine])
        return result
      } finally {
        request.options.__answerPassages = original
      }
    }
  }
  var evaluator = new MiniAEval({ agentFactory: function() {
    return { start: function(args) {
      return JSON.stringify(sample(methods[0], args.goal))
    } }
  } })
  for (var round = 0; round < workload.rounds; round++) {
    // Rotate the starting arm even when the question count divides evenly.
    if (paraphrases && round && workload.questions.length % 2 === 0) methods.push(methods.shift())
    workload.questions.forEach(function(q, i) {
      for (var j = 0; j < methods.length; j++) {
        var answer = evaluator.runScenario({ goal: q }).answer
        print("ROW " + JSON.stringify([round, i, methods[0], JSON.parse(answer)]))
        methods.push(methods.shift())
      }
      methods.push(methods.shift())
    })
  }
  // Compare a single edit with rebuilding the disposable view of the very same snapshot.
  var page = workload.root + "/guide.md"
  io.writeFileString(page, (io.fileExists(page) ? io.readFileString(page) : "# Guide\n") + "\nCheck requires Approval\n")
  if (!testWiki.reindex().ok) throw new Error("refresh index")
  var changedAt = now()
  var delta = testWiki.ontology("reconcile")
  var elapsed = now() - changedAt
  var snapshot = JSON.stringify(testWiki.ontology("query").edges)
  var cache = workload.root + "/.mini-a-wiki-state/ontology.json"
  io.mv(cache, cache + ".saved")
  var rebuildAt = now()
  var full = testWiki.ontology("reconcile")
  var fullMs = now() - rebuildAt
  if (!delta.ok || !full.ok || !snapshot || snapshot !== JSON.stringify(testWiki.ontology("query").edges)) throw new Error("different edit results")
  print("EDIT " + JSON.stringify({ delta: elapsed, full: fullMs, changed: delta.changed, rebuilt: full.changed }))
} finally {
  testWiki.close()
}
