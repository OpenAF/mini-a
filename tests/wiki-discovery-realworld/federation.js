// Reopen a read-only catalog at each scope change. Check citations and stale references.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
var mounts = JSON.parse(getEnv("MOUNTS"))
var questions = ["Kubernetes monitoring", "Prometheus metrics", "OpenTelemetry collector", "Grafana dashboards", "service", "target"]
var saved
var records = []
;[1, 2, 3, 4, 3].forEach(function(size, stage) {
  var selected = mounts.slice(0, size)
  var cfg = __miniAWikiPrimaryConfig({ access: "ro", wikiretrievalv2: true, usegraph: true }, __, selected)
  var manager = __miniAWikiCreatePrimary(cfg, function() {})
  try {
    var record = { sources: selected.map(m => m.name), queries: [] }
    questions.forEach(function(q) {
      var start = now()
      var response = manager.agenticSearch(q, { limit: 5 })
      var hits = response.results || []
      var row = { q: q, ms: now() - start, paths: hits.map(h => h.path) }
      if (hits.length) {
        var read = manager.agenticRead(hits[0].ref, { maxChars: 500 })
        row.readable = isString(read.body) && read.body.length > 0
      }
      var removed = hits.find(h => h.path.startsWith("@grafana/"))
      if (stage === 3 && removed) saved = removed.ref
      record.queries.push(row)
    })
    if (stage === 4 && saved) {
      try {
        var stale = manager.agenticRead(saved, { maxChars: 500 })
        record.removedReadable = isString(stale.body) && stale.body.length > 0
      } catch (e) {
        record.removedError = String(e).slice(0, 100)
      }
    }
    records.push(record)
  } finally {
    manager.close()
  }
})
print("RESULT " + JSON.stringify(records))
