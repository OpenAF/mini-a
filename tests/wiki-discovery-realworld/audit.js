// Count declarations on reconciled pages without changing the parser or promoting candidates.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var results = {}
var labels = ["tier100", "tier500", "tier1000", "tier1495",
  "mount-kubernetes", "mount-prometheus", "mount-opentelemetry", "mount-grafana"]
labels.forEach(function(label) {
  var root = getEnv("R") + "/" + label
  var state = io.readFileJSON(root + "/.mini-a-wiki-state/ontology.json")
  var counts = { eligible: 0, skipped: 0, choices: 0, skippedChoices: 0, rows: 0, candidates: [] }
  Object.keys(state.pages).forEach(function(path) {
    var file = new java.io.File(root, path)
    if (!String(file.getCanonicalPath()).startsWith(root + "/")) throw new Error("invalid path")
    var entry = state.pages[path]
    var bytes = io.readFileBytes(file.getCanonicalPath())
    if (sha1(String(new java.lang.String(bytes, "UTF-8"))) !== entry.revision) throw new Error("revision mismatch")
    var choices = MiniADiscoveryAcquisition.reviewLines(bytes).choices.length
    var raw = String(new java.lang.String(bytes, "UTF-8"))
    entry.prose.forEach(function(row) {
      var ref = row.support
      var quote = raw.slice(ref.charStart, ref.charEnd)
      var fact = row.statement
      if (ref.page !== path || ref.revision !== entry.revision || !row.inferred ||
          ref.textHash !== sha1(quote) || !quote.includes(fact.subjectLabel) || !quote.includes(fact.objectLabel) ||
          raw.slice(0, ref.charStart).split("\n").length !== row.line) throw new Error("unbound suggestion")
      counts.candidates.push({ page: path, line: row.line, quote: quote, revision: entry.revision,
        subject: fact.subjectLabel, predicate: fact.predicate, object: fact.objectLabel })
    })
    counts.eligible++
    counts.rows += entry.rows.length
    counts.choices += choices
    if (entry.skipped) {
      counts.skipped++
      counts.skippedChoices += choices
    }
  })
  results[label] = counts
})
print("AUDIT " + JSON.stringify(results))
