// Exercise the one-shot operator boundary without any configured model or network.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var root = String(new java.io.File(String(io.createTempDir("repo-cli-"))).getCanonicalPath())
var calls = 0
var checks = 0
var models = MiniADiscoveryExploration.goalModels
var complete = MiniADiscoveryModel.complete
var args = {
  usewiki: true, wikiroot: root, wikiaccess: "ro", wikirepositoryretrieve: "local",
  wikirepositorysearch: true, wikirepositorystructured: false, wikirepositorylexical: true,
  wikirepositoryblocks: true, wikirepositoryneighbors: true, wikirepositorymodel: "main",
  goal: "How does amber configure the --listen option?"
}

// Count behavioral checks separately from the other repository suites.
function check(value, message) {
  if (!value) throw new Error(message)
  checks++
}

// Any scope or consent error must occur before inference.
function denied(overrides) {
  var before = calls
  var refused = false
  try {
    __miniAWikiRepositoryCommand(Object.assign({}, args, overrides))
  } catch (e) {
    refused = true
  }
  check(refused && calls === before, "request was not refused before inference")
}

try {
  var wiki = new MiniAWikiManager(__miniAWikiConfigFromArgs(args, { access: "rw", skipBootstrap: true }))
  try {
    wiki.write("start.md", { title: "Startup", repository_source: "amber/start.md" },
      "# Startup\n\nUse --listen for the local server.\n\nSet --listen to 8000.")
    wiki.reindex()
    var inherited = wiki.retrieve(args.goal, { __answerPassages: true })
    check(inherited.sources[0].routes.includes("repository-lexical"), "unified passage defaults")
    var overridden = wiki.retrieve(args.goal, { repositoryLexical: false, repositoryStructured: true })
    check(!overridden.sources[0].routes.includes("repository-lexical"), "request opt-out")
    check(overridden.sources[0].routes.includes("repository-structure"), "request opt-in")
  } finally {
    wiki.close()
  }

  // Verify detection without any CLI scoring flags, including mixed content.
  var automatic = new MiniAWikiManager({ root: root, access: "rw", skipBootstrap: true })
  try {
    var request = { __answerPassages: true }
    var detected = automatic.retrieve(args.goal, request).sources[0].routes
    check(detected.includes("repository-lexical") && detected.includes("repository-structure"), "automatic scoring")
    check(request.__answerPassages && isUnDef(request.repositorySearch), "caller options preserved")
    check(!automatic.retrieve(args.goal, { repositorySearch: false }).sources[0].routes.includes("repository-passages"), "search opt-out")
    check(!automatic.retrieve("prose:listen").sources[0].routes.includes("repository-passages"), "explicit syntax")
    check(!automatic.retrieve(args.goal, { discoveryRun: "saved" }).sources[0].routes.includes("repository-passages"), "saved hints")
    automatic.write("notes.md", { title: "Notes" }, "Ordinary notes about amber.")
    automatic.reindex()
    check(!automatic.retrieve(args.goal).sources[0].routes.includes("repository-passages"), "mixed wiki")
    check(automatic.retrieve(args.goal, { repositorySearch: true }).sources[0].routes.includes("repository-passages"), "explicit mixed opt-in")
  } finally {
    automatic.close()
  }

  MiniADiscoveryExploration.goalModels = function() {
    return [{ role: "main", recipient: "A", model: "alpha" }, { role: "lc", recipient: "B", model: "beta" }]
  }
  MiniADiscoveryModel.complete = function(cfg, model, input) {
    calls++
    var rank = JSON.parse(input.messages[1].content)[0].candidates
    var vote = rank ? { order: [0], matches: [] } : { project: "amber", symbols: "listen", terms: "local server" }
    return { content: JSON.stringify({ rows: [vote] }) }
  }
  var local = __miniAWikiRepositoryCommand(args)
  var routes = local.sources[0].routes
  check(routes.includes("repository-blocks") && !routes.includes("repository-structure"), "configured routes")
  check(local.evidence.length > 0 && calls === 0, "offline evidence")
  denied({ wikirepositoryretrieve: "rank" })
  denied({ wikirepositorysearch: false })
  denied({ wikirepositoryadaptive: "invalid" })
  denied({ wikirepositoryretrieve: "unknown" })
  args.wikiaccess = "rw"
  args.wikirepositoryretrieve = "plan"
  var preview = __miniAWikiRepositoryCommand(args)
  check(preview.preview.recipient === "A" && calls === 0, "question preview")
  args.wikirepositoryrelease = preview.release
  denied({ goal: "different question" })
  denied({ wikirepositorymodel: "lc" })
  var plan = __miniAWikiRepositoryCommand(args)
  check(calls === 1 && plan.rows[0].question === sha256(args.goal), "approved plan")
  args.wikirepositoryplan = JSON.stringify(plan.rows[0])
  args.wikirepositoryretrieve = "rank"
  denied({})
  delete args.wikirepositoryrelease
  var pool = __miniAWikiRepositoryCommand(args)
  check(pool.preview.candidates[0].excerpt.includes("--listen") && calls === 1, "local rank preview")
  check(isUnDef(pool.preview.adaptive), "small automatic pool keeps standard ranking")
  args.wikirepositoryrelease = pool.release
  check(pool.preview.focus === true, "focused preview by default")
  denied({ wikirepositoryfocus: false })
  denied({ wikirepositoryadaptive: true })
  denied({ wikirepositorymodel: "lc" })
  var response = __miniAWikiRepositoryCommand(args)
  check(calls === 2 && response.result.stages.includes("repository-rerank"), "approved rerank")
  args.wikirepositoryretrieve = "local"
  args.wikirepositoryranking = JSON.stringify(response.rows[0])
  delete args.wikirepositoryrelease
  var replay = __miniAWikiRepositoryCommand(args)
  check(calls === 2 && replay.stages.includes("repository-rerank"), "offline replay")
  denied({ goal: "different question" })
  // Stub only the transport. Verify the decision boundary and local defaults.
  loadLib(__miniAPath("js/core/mini-a-decision.js"))
  var bounded = MiniADecision.prototype.bounded
  var decisionArgs = { modeldec: { type: "openai", model: "fixture" }, usedecide: true }
  var decisionCalls = 0
  var reply = "wide"
  var probability = 0.9
  try {
    MiniADecision.prototype.bounded = function(ms) {
      check(ms === 3000, "bounded decision")
      return { decide: function(state, questions) {
        decisionCalls++
        check(!JSON.stringify(state).includes("amber"), "signals exclude query and evidence")
        if (reply === "error") throw new Error("unavailable")
        return { response: { answers: { route: { type: "choice", value: reply, selectedProbability: probability } } } }
      } }
    }
    check(isUnDef(__miniAWikiRepositoryAdvisor({})), "default offline")
    check(isUnDef(__miniAWikiRepositoryAdvisor({ usedecide: false, wikirepositorydecision: "flags" })), "explicit disable")
    var advisor = __miniAWikiRepositoryAdvisor(decisionArgs)
    check(advisor.mode === "hierarchy", "automatic decision mode")
    var sample = { sources: [{ routes: ["repository-selection"] }], evidence: [] }
    for (var n = 0; n < 14; n++) {
      sample.evidence.push({ content: n === 0 ? "amber" : "other", path: "amber/" + n,
        passage: { wikiId: "wiki", generation: "g", page: "amber/" + n, revision: "r", passageId: String(n) } })
    }
    var manager = { _config: { repositoryOptions: {} }, repositoryRetrieve: function(q, wide, plan, vote, strategy) {
      return strategy
    } }
    // A malformed sufficiency answer cannot authorize a probe.
    var decidePool = MiniAWikiManager.prototype.repositoryDecisionPool
    check(decidePool.call(manager, args.goal, __, advisor, sample) === "wide", "automatic width")
    manager._config.repositoryOptions.repositoryAdaptive = false
    check(decidePool.call(manager, args.goal, __, advisor, sample) === sample && decisionCalls === 2, "explicit width wins")
    delete manager._config.repositoryOptions.repositoryAdaptive
    probability = 0.5
    check(decidePool.call(manager, args.goal, __, advisor, sample) === sample, "low confidence")
    probability = 0.95
    reply = "error"
    check(decidePool.call(manager, args.goal, __, advisor, sample) === sample, "provider failure")
    reply = "lexical"
    var pick = { question: sha256(args.goal), order: [sha256(JSON.stringify([args.goal, "wiki", "g", "amber/1", "r", "1"]))] }
    __miniAWikiRepositoryArbitrate(args.goal, sample, pick, advisor)
    check(pick.lexicalFirst === sha256(JSON.stringify([args.goal, "wiki", "g", "amber/0", "r", "0"])), "query-bound arbitration")
    // A page probe must add evidence without dropping any previous result.
    var probe = { mode: "hierarchy", choose: function(stage) {
      return stage === "width" ? "fixed" : "probe"
    } }
    var extended = { evidence: sample.evidence.concat([{ content: "additional", passage: { passageId: "14" } }]) }
    manager.repositoryRetrieve = function() { return extended }
    check(decidePool.call(manager, args.goal, __, probe, sample) === extended, "append-only probe")
    extended.evidence[1] = sample.evidence[2]
    check(decidePool.call(manager, args.goal, __, probe, sample) === sample, "displaced probe rejected")
    var before = decisionCalls
    __miniAWikiRepositoryArbitrate("changed", sample, pick, advisor)
    check(decisionCalls === before, "no stale arbitration")
  } finally {
    MiniADecision.prototype.bounded = bounded
  }

  print("PASS repository CLI: " + checks + " assertions")
} finally {
  MiniADiscoveryExploration.goalModels = models
  MiniADiscoveryModel.complete = complete
  io.rm(root)
}
