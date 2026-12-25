// Exercise production ingestion, graph extraction and Discovery against one isolated root.
load("js/wiki/mini-a-wikiops.js")
global.__mini_a_ingest_lib_mode = true
load("js/wiki/mini-a-ingest.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var folder = getEnv("R")
var root = folder + "/wiki"
var options = { wikiroot: root, wikiaccess: "rw", usewiki: true, ingestsource: folder + "/src",
  ingestmode: "normalize", usewikigraph: true, wikigraphsemantic: false, wikiontology: true,
  wikiontologyingest: true, wikiunifiedretrieval: true, wikiretrievalv2: true }
var runner = new MiniAWikiOps(options)
var cfg = runner.targetConfig()

// Save each stage before starting the next one.
function save(name, value) {
  io.writeFileJSON(folder + "/" + name + ".json", value)
  print(name + " " + JSON.stringify(value).slice(0, 125))
  if (value.ok === false) throw new Error(value.error || name)
}

// Run a confirmed operation only on the disposable wiki.
function operation(name, params) {
  return runner.execute(runner.spec(name, params || {}), { confirm: true })
}

if (getEnv("STAGE") === "ingest") {
  save("ingest", new MiniAIngest(options, function() {}).run())
  save("repeat", new MiniAIngest(options, function() {}).run())
  var wm = new MiniAWikiManager(Object.assign({}, cfg, { skipBootstrap: true }))
  try {
    save("build", wm.graph("build", { strategy: "full", extraction: "semantic", modelHelp: "off" }))
    save("graph", wm.graph("stats"))
  } finally {
    wm.close()
  }
  save("reconcile", operation("ontology.reconcile"))
  save("index", operation("ontology.query", { browse: "index", limit: 100 }))
  var initial = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = initial.profile
  profile.sources[0].wiki.semantic = true
  profile.publish = false
  profile.calls = 32
  profile.seconds = 60
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: initial.revision, confirm: true })
  save("discover", operation("discovery.start", { runId: "pages" }))
  save("view", operation("discovery.query", { runId: "pages", view: "ontology", limit: 100 }))
}

// Compare the same questions on the same immutable corpus.
if (getEnv("STAGE") === "ask") {
  var reader = new MiniAWikiManager(Object.assign({}, cfg, { access: "ro", skipBootstrap: true,
    wikiontology: JSON.parse(getEnv("MINIA_WIKI_INTEGRATION")).wikiontology, usegraph: getEnv("GRAPH") === "yes" }))
  try {
    var rows = io.readFileJSON(folder + "/questions.json").map(function(question) {
      var start = now()
      var result = reader.answer(question)
      return { question: question, ms: now() - start, result: result }
    })
    save(getEnv("LABEL"), rows)
  } finally {
    reader.close()
  }
}

if (getEnv("STAGE") === "combine") {
  save("combined", operation("discovery.start", { runId: "combined" }))
  save("linked", operation("discovery.query", { runId: "combined", view: "ontology", limit: 100 }))
}
