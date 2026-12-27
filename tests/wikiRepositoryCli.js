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
  args.wikirepositoryrelease = pool.release
  denied({ wikirepositoryfocus: true })
  denied({ wikirepositorymodel: "lc" })
  var response = __miniAWikiRepositoryCommand(args)
  check(calls === 2 && response.result.stages.includes("repository-rerank"), "approved rerank")
  args.wikirepositoryretrieve = "local"
  args.wikirepositoryranking = JSON.stringify(response.rows[0])
  delete args.wikirepositoryrelease
  var replay = __miniAWikiRepositoryCommand(args)
  check(calls === 2 && replay.stages.includes("repository-rerank"), "offline replay")
  denied({ goal: "different question" })
  print("PASS repository CLI: " + checks + " assertions")
} finally {
  MiniADiscoveryExploration.goalModels = models
  MiniADiscoveryModel.complete = complete
  io.rm(root)
}
