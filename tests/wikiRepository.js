// End-to-end local repository capture, graph refresh and source-grounded inference.
global.__mini_a_ingest_lib_mode = true
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
load("js/wiki/mini-a-ingest.js")
var root = String(new java.io.File(String(io.createTempDir("repo-wiki-"))).getCanonicalPath())
var src = root + "/source"
var wiki = root + "/wiki"
var checks = 0

// Fail closed if a page, evidence span or refresh counter is missing.
function checkRepo(value, message) {
  if (!value) throw new Error(message)
  checks++
}

// Open a fresh reader for every generation.
function inspectRepo(fn) {
  var manager = new MiniAWikiManager({ root: wiki, backend: "fs", access: "rw", skipBootstrap: true,
    usegraph: true, wikigraphsemantic: false, wikiontology: true })
  try {
    var report = manager.graph("build", { extraction: "structural", modelHelp: "off", reconcile: "lexical" })
    checkRepo(report.ok && !report.pending, "graph incomplete")
    var ontology = manager.ontology("reconcile")
    checkRepo(ontology.ok && !ontology.pending, "ontology incomplete")
    fn(manager, report, io.readFileJSON(wiki + "/.mini-a-wiki-state/ontology.json").pages)
  } finally {
    manager.close()
  }
}

// Test real managed navigation and pruning with no model or external service.
function captureRepo() {
  var r = new MiniAIngest({ usewiki: true, wikiroot: wiki, wikiaccess: "rw", ingestmode: "raw",
    ingestsection: "source", ingestrepository: true, ingestsource: src, ingestprune: true }, function() {}).run()
  checkRepo(r.ok && r.sync_complete && !r.llm_calls, JSON.stringify(r.failed))
  return r
}

try {
  // Exercise strong and ambiguous pools using current, question-bound keys.
  var pin = { generation: "g1" }
  var request = { query: "How does amber configure transfer timeout?", stages: [] }
  var hits = []
  var keys = []
  for (var n = 0; n < 18; n++) {
    var pathName = "docs/" + n
    var passageId = "r" + n
    hits.push({ path: pathName, wiki: "primary", snapshot: pin, repositoryRank: n, scoreComponents: {},
      text: "unrelated " + n, page: { metadata: { repository_source: "amber/" + n } },
      record: { wikiId: "wiki", revision: "v1", passageId: passageId } })
    keys.push(sha256(JSON.stringify([request.query, "wiki", pin.generation, pathName, "v1", passageId])))
  }
  var ambiguous = MiniAWikiRetrievalV2.repositoryAmbiguous
  checkRepo(ambiguous(hits, request.query), "weak candidate expansion")
  checkRepo(!ambiguous(hits.slice(0, 14), request.query), "no candidates to expand")
  var addsEvidence = MiniAWikiRetrievalV2.repositoryExpansionAddsEvidence
  checkRepo(!addsEvidence(hits, request.query), "ambiguity alone does not justify auto expansion")
  hits[14].text = "transfer timeout"
  checkRepo(addsEvidence(hits, request.query), "additional relevant source")
  hits[0].text = "transfer timeout"
  checkRepo(!addsEvidence(hits, request.query), "duplicate excerpt")
  hits[14].text = "unrelated 14"
  hits[0].text = "configure transfer timeout"
  checkRepo(!ambiguous(hits, request.query), "clear leader retains original pool")
  var order = MiniAWikiRetrievalV2.prototype._repositoryOrder
  var voteRow = { question: sha256(request.query), order: [keys[8], keys[7], keys[6]] }
  var ordered = hits.slice()
  order(ordered, request, voteRow, true)
  checkRepo(ordered[0] === hits[8] && ordered[4] === hits[2], "keep three independent lexical anchors")
  hits[8].text = hits[12].text = "transfer timeout = 30 seconds"
  ordered = hits.slice()
  order(ordered, request, voteRow, true)
  checkRepo(ordered[2] === hits[12] && request.stages.includes("repository-corroboration"), "literal cross-page evidence")
  var shared = MiniAWikiRetrievalV2.repositorySharedAnswer
  checkRepo(!shared(hits[8], hits[8], request.query), "no self-corroboration")
  hits[12].snapshot = { generation: "g2" }
  checkRepo(!shared(hits[8], hits[12], request.query), "isolate snapshots")
  hits[12].snapshot = pin
  hits[12].page.metadata.repository_source = "other/file"
  checkRepo(!shared(hits[8], hits[12], request.query), "isolate projects")
  hits[12].page.metadata.repository_source = "amber/file"
  checkRepo(!shared(hits[8], hits[12], request.query, "invented answer"), "reject fabricated match")
  hits[12].text = "Here the transfer timeout = 30 seconds."
  var fragment = "timeout = 30 seconds"
  voteRow.equivalent = [{ first: keys[8], second: keys[12], fragment: fragment, textHash: sha256(fragment) }]
  ordered = hits.slice()
  order(ordered, request, voteRow, true)
  checkRepo(ordered[2] === hits[12], "verified shared fragment")
  voteRow.equivalent[0].textHash = "invalid"
  ordered = hits.slice()
  order(ordered, request, voteRow, true)
  checkRepo(ordered[2] === hits[0], "reject changed fragment hash")

  // An enclosing function should span multiple passages but stop before its sibling.
  var body = "func ReadBuffer() {\n" + "  consume()\n".repeat(300) + "}\n"
  var spans = MiniAWikiRetrievalV2.repositoryScopes(body + "func Close() {}", "go")
  checkRepo(spans.length === 2 && spans[0].end === body.length && spans[1].name === "Close", "function spans")
  checkRepo(MiniAWikiRetrievalV2.repositoryFacets("throw invalid").includes("failure"), "error facet")

  // Distinguish CLI references from local assignments and shell predicates.
  var rules = MiniAWikiRetrievalV2.repositoryRules
  checkRepo(!rules("err := run()\nok = true", 0, [], "go").length, "ignore local variables")
  checkRepo(!rules('if [ -f "$file" ]; then', 0, [], "sh").some(r => r.flag), "shell predicate is not a flag")
  checkRepo(rules('flag.StringVar(&bind, "listen", ":80", "server")', 0, [], "go").some(r => r.key === "listen"), "Go flag")
  checkRepo(rules('if (cfg.maxWait) return cfg.maxWait', 0, [], "js").some(r => r.key === "maxwait" && r.conditional), "conditional read")
  checkRepo(rules("pollSecs: toNumber.isNumber.default(15)", 0, [], "js").some(r => r.key === "pollsecs" && r.fallback), "OpenAF fallback")
  checkRepo(rules('var addr = System.getenv("BIND_HOST");', 0, [], "java").some(r => r.key === "bind_host"), "environment lookup")
  var setting = "network.timeout: 45"
  var optionRange = rules(setting, 20, [], "yaml")[0]
  checkRepo(optionRange.key === "network.timeout" && optionRange.leaf === "timeout" && optionRange.start === 20 &&
    optionRange.end === 20 + setting.length, "dotted option source span")

  io.mkdir(src)
  io.mkdir(src + "/amber")
  io.mkdir(src + "/indigo")
  io.writeFileString(src + "/amber/index.md", "# Navigation\n\nAmber quartz reader")
  io.writeFileString(src + "/indigo/README.md", "# Indigo\n\nIndigo quartz reader")
  var code = 'package amber\nimport "fmt"\nconst Limit = 42\nfunc Serve() { fmt.Println("~~~~~~~~ [[bogus]]") }'
  io.writeFileString(src + "/amber/main.go", code)
  io.writeFileString(src + "/amber/main.js", "function Example() {}")
  io.writeFileString(src + "/indigo/job.yaml", "jobs:\n- name: Sample job\n  exec: throw 'never run'")
  var native = new MiniAIngest({ ingestsource: src }, function() {})
  checkRepo(!native._discover({ root: src }).sources.some(x => x.rel.endsWith(".go")), "source ingestion must be opt-in")
  checkRepo(captureRepo().written.length === 5, "initial source count")
  var path = "source/amber/main-go.md"
  checkRepo(io.readFileString(wiki + "/" + path).includes(code), "literal code")
  checkRepo(io.readFileString(wiki + "/source/indigo/job-yaml.md").includes("never run"), "literal YAML")
  inspectRepo(function(manager, report, pages) {
    checkRepo(report.structuralProcessed === 5 && !!pages["source/amber/source-index.md"], "searchable index")
    var rows = pages[path].prose
    checkRepo(rows.some(r => r.statement.objectLabel === "42" && r.statement.predicate === "mapsTo"), "literal default")
    checkRepo(rows.some(r => r.statement.objectLabel === "fmt" && r.statement.predicate === "requires"), "import")
    checkRepo(rows.some(r => r.statement.subjectLabel === "amber/main.go#Serve" && r.inferred), "scoped function")
    checkRepo(!manager._graph._state.nodes["doc:bogus"], "code cannot create wiki links")
    var answer = manager.retrieve("amber indigo quartz", { chunks: 5 })
    checkRepo(["amber", "indigo"].every(n => answer.evidence.some(e => e.path.includes("/" + n + "/"))), "repository diversity")

    // A long question with character n-grams must stay within the configured
    // budgets, even when optional expansions exceed Lucene's clause limit.
    var longQuery = "Where does amber Serve print the diagnostic message for this repository " +
      "when the surrounding application initializes the reader and prepares the output?"
    var longAnswer = manager.retrieve(longQuery, { maxCandidates: 32, maxQueries: 16, chunks: 5 })
    checkRepo(longAnswer.evidence.some(e => e.path === path), "long question lost source evidence")
    checkRepo(longAnswer.budget.used.queries <= 16 && longAnswer.budget.used.candidates <= 32, "fallback over budget")
    // A plan may reorder hits inside the candidate pool. It cannot change
    // the project, enable syntax or apply to a different question.
    var q = "Where does amber Serve print?"
    var plan = { question: sha256(q), terms: "indigo quartz", symbols: "Serve" }
    var options = { repositorySearch: true, repositoryPlan: plan, wiki: "primary", maxCandidates: 16, maxQueries: 8 }
    var planned = manager.retrieve(q, options)
    checkRepo(planned.sources[0].routes.includes("repository-intent"), "intent rerank")
    checkRepo(planned.evidence.length && planned.evidence.every(e => e.path.includes("/amber/")), "repository filter")
    checkRepo(planned.evidence.some(e => e.path === path && e.scoreComponents.repositoryRank <= 2), "lexical protection")
    checkRepo(planned.budget.used.queries <= 8 && planned.budget.used.candidates <= 16, "intent budget")
    plan.terms = "path:*"
    checkRepo(!manager.retrieve(q, options).sources[0].routes.includes("repository-intent"), "reject query syntax")
    plan.terms = "quartz"
    checkRepo(!manager.retrieve(q + " now", options).sources[0].routes.includes("repository-intent"), "reject stale plan")
    checkRepo(MiniAWikiRetrievalV2.focusTerms("ReadStreamBytes").includes("stream"), "split identifiers")
  })
  io.writeFileString(src + "/amber/main.go", "package amber\nconst Limit = 43")
  io.rm(src + "/amber/main.js")
  var delta = captureRepo()
  checkRepo(delta.written.length === 1 && delta.removed.length === 1, "delta")
  inspectRepo(function(manager, report, pages) {
    checkRepo(report.structuralProcessed === 1 && report.cached === 3, "structural reuse")
    var answer = manager.retrieve("amber Limit", { repositorySearch: true })
    checkRepo(answer.evidence.some(e => e.path === path && e.content.includes("43")), "refreshed passage")
    checkRepo(!answer.evidence.some(e => e.content.includes("42") || e.path.endsWith("main-js.md")), "retired passage")
    checkRepo(!pages["source/amber/main-js.md"], "deleted page")
    checkRepo(!pages[path].prose.some(r => r.statement.objectLabel === "42"), "no stale mapping")
    checkRepo(pages[path].prose.some(r => r.statement.objectLabel === "43"), "updated mapping")

    // Retrieve a nonmatching sentence next to an identifier and promote it
    // using an opaque vote. A different question must invalidate that vote.
    var neighborPath = "source/amber/neighbor.md"
    manager.write(neighborPath, { title: "Protocol", repository_source: "amber/protocol.md" },
      "# Protocol\n\nFluxAnchor:\n\n" + "The fallback is thirty seconds. ".repeat(120))
    var probe = "amber FluxAnchor"
    var config = { repositorySearch: true, repositoryNeighbors: true, wiki: "primary",
      chunks: 14, maxBytes: 64000, tokens: 16000, maxQueries: 8, maxCandidates: 24 }
    // A heading or colon can introduce evidence without repeating its identifier.
    var scoped = Object.assign({}, config, { repositoryNeighbors: false })
    var pool = manager.retrieve(probe, scoped)
    checkRepo(pool.sources[0].routes.includes("repository-selection"), "page selection route")
    var continuation = pool.evidence.find(e => e.scoreComponents.selectionRank && e.content.includes("thirty"))
    checkRepo(!!continuation && continuation.path === neighborPath, "scoped continuation")
    checkRepo(pool.budget.used.queries <= 2 && pool.budget.used.candidates <= 24, "selection budget")
    checkRepo(pool.evidence.every(e => e.path.includes("/amber/")), "same project")
    ;[{ maxCandidates: 23 }, { maxQueries: 1 }, { repositorySelection: false }, { repositoryLexical: false }].forEach(function(limit) {
      var limited = manager.retrieve(probe, Object.assign({}, scoped, limit))
      checkRepo(!limited.sources[0].routes.includes("repository-selection"), "respect selection limits")
    })
    var independent = manager.retrieve(probe, Object.assign({}, scoped, { maxCandidates: 32, repositoryCoverage: true }))
    checkRepo(independent.sources[0].routes.includes("repository-pages"), "independent page probe")
    checkRepo(independent.budget.used.queries <= 8 && independent.budget.used.candidates <= 32, "independent page probe budget")
    checkRepo(independent.evidence.every(e => e.path.includes("/amber/")), "independent page project scope")
    var previous = manager.retrieve(probe, Object.assign({}, scoped, { maxCandidates: 32, repositoryCoverage: false }))
    checkRepo(!previous.sources[0].routes.includes("repository-pages"), "independent page probe opt-out")
    var collected = manager.retrieve(probe, config)
    checkRepo(!collected.sources[0].routes.includes("repository-selection"), "explicit neighbors take precedence")
    var adjacent = collected.evidence.find(e => e.scoreComponents.neighbor && e.content.includes("thirty"))
    checkRepo(!!adjacent && adjacent.path === neighborPath, "neighbor lookup")
    checkRepo(collected.budget.used.queries <= 8 && collected.budget.used.candidates <= 24, "neighbor budget")
    var p = adjacent.passage
    var vote = sha256(JSON.stringify([probe, p.wikiId, p.generation, p.page, p.revision, p.passageId]))
    scoped.repositoryRanking = { question: sha256(probe), order: [vote] }
    scoped.chunks = 1
    var selected = manager.retrieve(probe, scoped)
    checkRepo(selected.stages.includes("repository-rerank") && selected.evidence[0].passage.passageId === p.passageId, "selection vote replay")
    config.repositoryRanking = { question: sha256(probe), order: [vote] }
    config.chunks = 1
    var replay = manager.retrieve(probe, config)
    checkRepo(replay.evidence[0].passage.passageId === p.passageId && replay.stages.includes("repository-rerank"), "neighbor promotion")
    config.repositoryBlocks = true
    var replayBlocks = manager.retrieve(probe, config)
    checkRepo(replayBlocks.evidence[0].passage.passageId === p.passageId, "blocks preserve bound neighbor vote")
    // A lower-ranked semantic vote can cover a second clause independently.
    var twoPart = "Which setting starts the listener and what triggers failover?"
    var candidates = ["Start the listener with ListenPort", "Start the listener on boot",
      "ListenPort starts the listener on 8000", "Listener startup sequence",
      "A loss of heartbeat triggers failover", "The primary listener starts on launch"]
      .map(function(text, index) {
        return { wiki: "primary", page: { metadata: { repository_source: "amber/reference" } },
          text: text, path: "reference-" + index, repositoryRank: index,
          record: { wikiId: "wiki", revision: "r", passageId: String(index) },
          snapshot: { generation: "g" }, scoreComponents: {} }
      })
    var expected = candidates[4]
    var order = [0, 5, 3].map(function(index) {
      return sha256(JSON.stringify([twoPart, "wiki", "g", candidates[index].path, "r", String(index)]))
    })
    var pipeline = { query: twoPart, stages: [] }
    MiniAWikiRetrievalV2.prototype._repositoryOrder(candidates, pipeline,
      { question: sha256(twoPart), order: order }, true, true)
    checkRepo(candidates.slice(0, 3).map(hit => hit.record.passageId).join(",") === "0,5,3", "third semantic vote protected")
    checkRepo(candidates.slice(0, 5).includes(expected) && pipeline.stages.includes("repository-coverage"), "second clause evidence retained")

    checkRepo(!manager.retrieve(probe + " changed", config).stages.includes("repository-rerank"), "question binding")
    manager.write(neighborPath, { title: "Protocol", repository_source: "amber/protocol.md" }, "# Protocol\n\nFluxAnchor changed")
    checkRepo(!manager.retrieve(probe, config).stages.includes("repository-rerank"), "revision binding")
    checkRepo(!manager.retrieve(probe, scoped).stages.includes("repository-rerank"), "selection invalidates stale votes")
    manager.delete(neighborPath)
    // Inspect live postings rather than statistics that can include tombstones.
    function countRule(field, key) {
      var pin = manager._retrievalV2.acquire()
      try {
        var L = Packages.org.apache.lucene
        return Number(pin.searcher.count(new L.search.TermQuery(new L.index.Term(field, key))))
      } finally {
        manager._retrievalV2.release(pin)
      }
    }

    // One-letter CLI options must remain case-sensitive and project scoped.
    var rulePath = "source/amber/start.md"
    var ruleMeta = { title: "Startup", repository_source: "amber/start.sh", source_language: "sh" }
    var sample = 'launch() {\n  B) timeout=90 ;;\n  mode=${RUN_MODE:-safe}\n}\n'
    manager.write(rulePath, ruleMeta, "# Startup\n\n```sh\n" + sample + "```")
    manager.write(neighborPath, { title: "Startup", repository_source: "amber/other.md" },
      "# Startup\n\nUse -b for verbose startup output.")
    checkRepo(countRule("repoOption", "-B") === 1 && countRule("repoOption", "-b") === 1, "distinct short flags")
    checkRepo(countRule("repoBinding", "launch/-B") === 1, "function to option")
    checkRepo(countRule("repoDefault", "run_mode") === 1, "shell fallback")
    checkRepo(countRule("repoCondition", "run_mode") === 1, "preserve conditional")
    var flags = manager.retrieve("Which amber startup option is -B?", { repositorySearch: true })
    checkRepo(flags.sources[0].routes.includes("repository-structure"), "structured route")
    checkRepo(flags.evidence[0].path === rulePath && flags.evidence[0].content.includes("timeout=90"), "case-sensitive ranking")
    // A shell trap and an adjacent operation form one block. A separate
    // branch or heading must not combine arbitrary mentions into a match.
    var actions = MiniAWikiRetrievalV2.repositoryActions("cleanup on exit")
    var terms = new Set(["workspace"])
    var block = MiniAWikiRetrievalV2.repositoryBlock
    var shell = "😀\nworkspace=tmp\ntrap cleanup EXIT\n"
    var found = block(shell, terms, actions)
    checkRepo(shell.substring(found.start, found.end) === "workspace=tmp\ntrap cleanup EXIT", "exact UTF-16 block")
    checkRepo(block("workspace\ncase x:\ntrap cleanup EXIT", terms, actions).score < found.score, "reset branch")
    checkRepo(block("workspace\n# Next\nrm temp", terms, actions).score < found.score, "reset heading")
    checkRepo(block("workspace\n" + "pass\n".repeat(8) + "rm temp", terms, actions).score < found.score, "bounded line window")
    checkRepo(block("[Guide](help.md)", new Set(), MiniAWikiRetrievalV2.repositoryActions("linked resources")).score > 0, "link block")
    var blockQuery = "Which amber startup option enables cleanup on exit?"
    var tested = manager.retrieve(blockQuery, { repositorySearch: true, repositoryBlocks: true, maxCandidates: 8 })
    checkRepo(tested.sources[0].routes.includes("repository-blocks") && tested.budget.used.candidates <= 8, "block route and budget")
    checkRepo(!flags.sources[0].routes.includes("repository-blocks"), "preserve default")
    checkRepo(!manager.retrieve("prose:startup", { repositorySearch: true, repositoryBlocks: true })
      .sources[0].routes.includes("repository-blocks"), "no block expansion for explicit syntax")

    // Exercise promotion in the live reader with multiple paragraph hits.
    var blocksPath = "source/amber/workspace.md"
    var paragraphs = ["Workspace cleanup", "Cleanup workspace", "Workspace", "Workspace draft", "Workspace staging",
      "Workspace handling", "workspace=temp\ntrap release EXIT", "Workspace with a very long description."]
    manager.write(blocksPath, { title: "Work", repository_source: "amber/task.sh", source_language: "sh" },
      "# Tasks\n\n" + paragraphs.map((text, i) => "## Task " + i + "\n\n" + text + "\n" + "echo filler\n".repeat(75)).join("\n"))
    var blockOpts = { wiki: "primary", repositorySearch: true, repositoryBlocks: true, maxCandidates: 16,
      maxQueries: 8, maxBytes: 12000, chunks: 5 }
    var selected = manager.retrieve("amber workspace cleanup", blockOpts)
    checkRepo(selected.stages.includes("repository-blocks"), "block selection on live candidates")
    checkRepo(selected.evidence.some(e => e.path === blocksPath && e.content.includes("trap release EXIT")), "shell lifecycle evidence")
    checkRepo(selected.evidence.every(e => e.path.startsWith("source/amber/")), "block repository isolation")
    checkRepo(selected.evidence.slice(0, 2).every(e => e.scoreComponents.repositoryRank <= 2), "preserve leading anchors")
    manager.delete(blocksPath)
    checkRepo(!manager.retrieve("amber workspace cleanup", blockOpts).evidence.some(e => e.path === blocksPath), "no stale block")

    // File and API scores are literal. A shared stem, substring or supplied
    // plan should not direct the query to a particular implementation.
    var sourceScore = MiniAWikiRetrievalV2.repositorySourceScore
    var sourceMeta = { repository_source: "amber/src/NetworkReader.go", source_language: "go" }
    checkRepo(sourceScore(sourceMeta, "func Read()", "NetworkReader.go") > 0, "source filename")
    checkRepo(sourceScore(sourceMeta, "func Read()", "NetworkReader") > 0, "source stem")
    checkRepo(sourceScore(sourceMeta, "func Read()", "Reader") === 0, "no partial basename")
    checkRepo(sourceScore(sourceMeta, "func Read ()", "Buffer.Read") > 0, "qualified member")
    checkRepo(sourceScore(sourceMeta, "func canRead()", "Buffer.Read") === 0, "no partial member")
    checkRepo(sourceScore(sourceMeta, "# NetworkReader.go", "NetworkReader.go") < 0, "demote bare code title")
    checkRepo(sourceScore({ repository_source: "amber/amber.c" }, "body", "amber") === 0, "ignore project stem")

    // Project-scoped definitions should survive removal of the scope word.
    var definition = "AMBER (A Minimal Binary Encoding Reader)"
    var definitionPath = "source/amber/definition.md"
    manager.write(definitionPath, { title: "Introduction", repository_source: "amber/intro.md" }, definition)
    var lexicalQuery = "What does the acronym AMBER stand for?"
    var lexicalOpts = { repositorySearch: true, repositoryLexical: true, wiki: "primary",
      repositoryPlan: { question: sha256(lexicalQuery), symbols: "indigo", terms: "quartz" },
      maxCandidates: 16, maxQueries: 8 }
    var lexical = manager.retrieve(lexicalQuery, lexicalOpts)
    checkRepo(lexical.sources[0].routes.includes("repository-lexical"), "enhanced lexical route")
    checkRepo(lexical.evidence[0].content.includes(definition), "prefer acronym expansion")
    checkRepo(lexical.evidence.every(e => e.path.startsWith("source/amber/")), "retain project filter")
    checkRepo(lexical.budget.used.queries <= 8 && lexical.budget.used.candidates <= 16, "lexical limits")
    checkRepo(flags.sources[0].routes.includes("repository-lexical"), "lexical enabled by default")
    checkRepo(!manager.retrieve("prose:startup", lexicalOpts).sources[0].routes.includes("repository-lexical"), "no syntax rewrite")
    checkRepo(!manager.retrieve(lexicalQuery, { repositorySearch: false, repositoryLexical: true }).sources[0].routes.includes("repository-lexical"),
      "requires repository search")
    manager.delete(definitionPath)
    checkRepo(!manager.retrieve(lexicalQuery, lexicalOpts).evidence.some(e => e.path === definitionPath), "definition retired")

    var plain = manager.retrieve("Which amber startup option is -B?", { repositorySearch: true, repositoryStructured: false })
    checkRepo(!plain.sources[0].routes.includes("repository-structure"), "disable structured boosts")
    var explicit = manager.retrieve("prose:startup", { repositorySearch: true })
    checkRepo(!explicit.sources[0].routes.includes("repository-structure"), "preserve explicit syntax")

    manager.write(rulePath, ruleMeta, "# Startup\n\nUse --quiet to silence output.")
    checkRepo(countRule("repoBinding", "launch/-B") === 0 && countRule("repoDefault", "run_mode") === 0, "updated postings")
    checkRepo(countRule("repoOption", "--quiet") === 1, "long option")
    // Structural support should probe only a bounded part of a long page.
    var longPage = "# Startup\n\nNeedleOption=35\n\n" + "An unrelated paragraph of filler. ".repeat(2500)
    manager.write(rulePath, ruleMeta, longPage)
    var engine = manager._retrievalV2
    var originalLookup = engine.lookupPassage
    var lookups = 0
    try {
      engine.lookupPassage = function(pin, id) {
        lookups++
        return originalLookup.call(engine, pin, id)
      }
      var bounded = manager.retrieve("amber NeedleOption", { repositorySearch: true, chunks: 1, maxCandidates: 8 })
      checkRepo(bounded.evidence[0].path === rulePath && lookups < 40, "bounded support lookups")
    } finally {
      engine.lookupPassage = originalLookup
    }
    manager.write(rulePath, ruleMeta, "# Startup\n\nUse --quiet to silence output.")
    manager.delete(rulePath)
    checkRepo(!manager.retrieve(probe, scoped).stages.includes("repository-rerank"), "selection invalidates stale votes")
    manager.delete(neighborPath)
    checkRepo(countRule("repoOption", "--quiet") === 0, "removed postings")

  })
  checkRepo(captureRepo().written.length === 0, "idempotent")

  // A compiled file is not a failed source and must not block pruning.
  io.mkdir(src + "/amber/bin")
  io.writeFileBytes(src + "/amber/bin/tool", af.fromString2Bytes("\u007fELF\u0000\u0001binary"))
  io.writeFileString(src + "/amber/bin/start", "#!/bin/sh\necho ready")
  io.writeFileString(src + "/amber/old.py", "LIMIT = 1")
  var compiled = captureRepo()
  checkRepo(!compiled.failed.length && compiled.written.length === 2, "skip only the binary")
  io.rm(src + "/amber/old.py")
  compiled = captureRepo()
  checkRepo(compiled.removed.length === 1 && !compiled.prune_blocked.length, "prune beside a binary")

  // An ordinary word that is also a folder name must not hide other folders.
  // Only a configured repository name restricts results.
  ;[false, true].forEach(function(named) {
    var scopeRoot = root + (named ? "/named" : "/folders")
    io.mkdir(scopeRoot)
    var scopes = new MiniAWikiManager({ root: scopeRoot, backend: "fs", access: "rw", skipBootstrap: true, wikiretrievalv2: true })
    function add(path, folder, text) {
      var meta = { title: folder, repository_source: folder + "/" + path }
      if (named) meta.repository_name = folder
      scopes.write(folder + "/" + path, meta, "# " + folder + "\n\n" + text)
    }

    try {
      add("scheduler.md", "src", "The scheduler timeout is 90 seconds.")
      for (var n = 0; n < 40; n++) add("case" + n + ".md", "test", "The scheduler fixture number " + n + " is unrelated.")
      checkRepo(scopes.reindex().ok && scopes.search("scheduler").length > 0, "folder scope index")
      ;["Which test covers the scheduler timeout?", "What is the scheduler timeout in test?"].forEach(function(question) {
        var paths = scopes.retrieve(question, { chunks: 5, maxCandidates: 32, repositorySearch: true, repositoryCoverage: true })
          .evidence.map(e => e.path)
        checkRepo(paths.length > 0 && paths.includes("src/scheduler.md") === !named, "folder scope " + named + " " + JSON.stringify(paths))
        if (named) checkRepo(paths.every(path => path.startsWith("test/")), "configured repository scope")
      })
    } finally {
      scopes.close()
    }
  })
  print("PASS repository wiki: " + checks + " assertions")
} finally {
  io.rm(root)
}
