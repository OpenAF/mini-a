// Feed only accessible evidence to the deterministic MiniAEval replay.
load("js/core/mini-a-eval.js")
load("js/wiki/mini-a-wiki.js")
global.__mini_a_ingest_lib_mode = true
load("js/wiki/mini-a-ingest.js")
var root = getEnv("DISCOVERY_FIXTURE")
var rows = io.readFileJSON(root + "/cases.json")
var evaluator = new MiniAEval({ agentFactory: function() {
  return {
    start: function(args) {
      var match = args.knowledge.match(/maps to (\w+)/)
      return match ? match[1] : "unknown"
    }
  }
} })

// Measure ordinary explicit writes, graph registration and search on disposable wikis.
rows.forEach(function(row, i) {
  var started = now()
  var result = evaluator.runScenario({ goal: row.goal, setup: { context: row.text } })
  var path = root + "/wiki" + i
  io.mkdir(path)
  var src = root + "/src" + i
  io.mkdir(src)
  io.writeFileString(src + "/source.md", "# Source\n\n" + row.text)
  var ingest = new MiniAIngest({ usewiki: true, wikiaccess: "rw", wikiroot: path, ingestsource: src, ingestmode: "normalize", usewikigraph: true }, function() {}).run()
  if (ingest.written.length !== 1) throw new Error(JSON.stringify(ingest.failed))
  var wm = new MiniAWikiManager({ backend: "fs", root: path, access: "rw", usegraph: true })
  try {

    var hits = wm.search("maps", { forceScan: true })
    print("SCORE " + JSON.stringify({ direct: result.answer, nodes: wm.graph("stats", {}).nodes, hits: hits.length, ms: now() - started }))
  } finally {
    wm.close()
  }
})
