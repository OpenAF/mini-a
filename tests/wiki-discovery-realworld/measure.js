// Measure index, navigation and independent ranked document lists.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
var root = getEnv("ROOT")
var queries = JSON.parse(getEnv("QUERIES"))
var wm = new MiniAWikiManager({ root: root, access: "rw", backend: "fs", usegraph: true, wikiretrievalv2: true })
var result = { queries: [] }

// Preserve paths for offline scoring, including misses.
function timed(fn) {
  var start = now()
  var paths = fn()
  return { ms: now() - start, paths: paths.slice(0, 5) }
}

try {
  var start = now()
  var resume = getEnv("RESUME_GRAPH") === "yes"
  if (!resume) {
    var index = wm.reindex()
    if (!index.ok) throw new Error(JSON.stringify(index))
    result.indexMs = now() - start
  }
  if (getEnv("GRAPH") === "yes") {
    start = now()
    var build = wm.graph("build", { strategy: resume ? "incremental" : "full", extraction: "structural",
      modelHelp: "off", reconcileMaxMinutes: 4 })
    if (!build.ok || build.partial || !build.reconciliation?.complete) throw new Error("Unfinished graph build")
    result.reconciled = build.processed
    result.graphMs = now() - start
    var stats = wm.graph("stats", {})
    result.graph = { nodes: stats.nodes, edges: stats.edges, version: stats.version }
    result.tree = JSON.stringify(wm.tree("", 3)).slice(0, 300)
    result.browse = JSON.stringify(wm.browse("concepts")).slice(0, 300)
  }
  queries.forEach(function(q) {
    var row = { q: q }
    row.lucene = timed(function() {
      return wm.search(q, { limit: 5, __wikiNoMounts: true }).map(h => h.path)
    })
    if (result.graph) {
      row.rawGraph = timed(function() {
        return wm.graph("query", { query: q })
                 .filter(h => h.id.startsWith("doc:"))
                 .map(h => h.props.path || h.id.slice(4))
      })
      row.graph = timed(function() {
        return wm.graph("query", { query: q, pagesOnly: true }).map(h => h.props.path)
      })
    }
    result.queries.push(row)
  })
  print("RESULT " + JSON.stringify(result))
} finally {
  wm.close()
}
