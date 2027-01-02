// Compare shared concept joins before and after removing a mount.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
var root = getEnv("R") + "/mount-"
var mounts = ["prometheus", "opentelemetry", "grafana"].map(name => ({ name: name, root: root + name }))
var results = []
;[1, 2, 3, 2].forEach(function(n) {
  var options = { root: root + "kubernetes", access: "ro", usegraph: true, wikigraphcross: true, wikigraphmounts: true }
  var manager = __miniAWikiCreatePrimary(__miniAWikiPrimaryConfig(options, root + "kubernetes", mounts.slice(0, n)), function() {})
  try {
    var record = { sources: manager.mounts().map(m => m.name), entries: [] }
    manager._graphPages().forEach(function(page) {
      var result = manager.graph("cross", { path: page.path, join: "concept", cap: 5 })
      if (!result.ok) throw new Error(result.error)
      result.entries.forEach(function(hit) {
        record.entries.push({ page: page.path, target: hit.path, type: hit.connection })
      })
    })
    results.push(record)
  } finally {
    manager.close()
  }
})
print("RESULT " + JSON.stringify(results))
