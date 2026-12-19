// Run only inside the disposable package assembled by wikiDiscoveryPhase0.py.
load(String(new java.io.File("js/mini-a-paths.js").getCanonicalPath()))
if (__miniAPackageRoot !== String(new java.io.File(".").getCanonicalPath())) throw new Error("Wrong package " + __miniAPackageRoot + " cwd " + new java.io.File(".").getCanonicalPath())
// Initialise the shared formatter before agent and ingestion workers can race on first use.
ow.loadFormat()
loadLib(__miniAPath("mini-a.js"))
loadLib(__miniAPath("js/core/mini-a-eval.js"))
loadLib(__miniAPath("js/wiki/mini-a-wikiops.js"))
global.__mini_a_ingest_lib_mode = true
loadLib(__miniAPath("js/wiki/mini-a-ingest.js"))
var evaluator = new MiniAEval()
var root = String(new java.io.File("scratch").getCanonicalPath())
var requests = io.readFileJSON(root + "/cases.json")
var url = getEnv("PHASE_ZERO_URL")
if (!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(url)) throw new Error("Loopback fixture required")

// Compare normal structured retrieval with a forced scan and preserve the original graph IDs.
function measureWiki(row, index) {
  var started = now()
  var path = root + "/wiki" + index
  var src = root + "/src" + index
  io.mkdir(path)
  io.mkdir(src)
  io.writeFileString(src + "/source.md", "# Evidence\n\n" + row.text)
  var ingest = new MiniAIngest({
    usewiki: true, wikiaccess: "rw", wikiroot: path, ingestsource: src,
    ingestmode: "normalize", usewikigraph: true
  }, function() {}).run()
  if (ingest.written.length !== 1) throw new Error("Ingestion failed " + JSON.stringify(ingest.failed))
  var ingested = now()
  var wm = new MiniAWikiManager({ backend: "fs", root: path, access: "ro", usegraph: true })
  try {
    var stats = wm.graph("stats", {})
    if (stats.nodes < 1) throw new Error("Missing graph")
    var graph = wm._graph._state
    var nodes = Object.keys(graph.nodes).sort()
    var edges = graph.edges.map(e => [e.from, e.type, e.to].join("/")).sort()
    var graphed = now()
    var hits = wm.search(row.term).map(h => h.path)
    var searched = now()
    var scan = wm.search(row.term, { forceScan: true }).map(h => h.path)
    var pages = hits.map(name => io.readFileString(path + "/" + name))
    return {
      nodes: nodes, edges: edges, hits: hits, scan: scan, pages: pages,
      ms: { ingest: ingested - started, graph: graphed - ingested, search: searched - graphed, scan: now() - searched }
    }
  } finally {
    wm.close()
  }
}

// Exercise the normal MiniA factory with a local, deterministic adapter and no operational tools.
requests.forEach(function(row, index) {
  var started = now()
  var report = measureWiki(row, index)
  // Use the ordinary file output path for headless runs. Terminal Markdown
  // wrapping can fail after acceptance in a noninteractive OpenAF process.
  var output = root + "/answer" + index + ".md"
  var direct = now()
  var result = evaluator.runScenario({ goal: row.goal, setup: { context: row.text } }, {
    model: stringify({ type: "openai", model: "fixture", key: "fixture", url: url }),
    chatbotmode: true, usetools: false, useshell: false, usememory: false, usewiki: false,
    usedecide: false, usestream: false, useutils: false, format: "md", outfile: output, homedir: root
  })
  if (isDef(result.error)) throw new Error(result.error)
  if (!isString(result.answer)) throw new Error("Missing agent answer at " + index + " " + JSON.stringify(result.metrics.model_calls))
  if (io.readFileString(output) !== result.answer) throw new Error("File and MiniAEval disagree")
  report.model_calls = result.metrics.model_calls
  report.answer = result.answer
  report.ms.direct = now() - direct
  report.ms.total = now() - started
  report.disabled = typeof MiniADiscovery === "undefined" && isUnDef(getEnv("MINIA_DISCOVERY_PROFILE"))
  print("PHASE0 " + JSON.stringify(report))
})
