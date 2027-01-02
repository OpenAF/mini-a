// Exercise all reasoning combinations against the same temporary projection.
load("js/wiki/mini-a-wikiops.js")
var workload = io.readFileJSON(getEnv("REASONING_WORKLOAD"))
var root = workload.root
if (!new java.io.File(root).mkdir()) throw new Error("Expected new wiki")
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true })
var reader

// Setup failures must not be scored as abstentions.
function checked(result) {
  if (!result.ok) throw new Error(result.error)
  return result
}

try {
  Object.keys(workload.pages).forEach(function(path) {
    if (!/^[a-z]+\.md$/.test(path)) throw new Error("Invalid page")
    io.writeFileString(root + "/" + path, workload.pages[path])
  })
  reader = new MiniAWikiManager({ root: root, backend: "fs", access: "rw", skipBootstrap: true,
    wikiontology: true, wikiunifiedretrieval: true })
  checked(reader.reindex())
  checked(reader.ontology("reconcile"))
  workload.edits.forEach(function(value) {
    var edit = Object.assign({ snapshot: checked(reader.ontology("query")).snapshot,
      author: "Fixture", note: "Manual glossary", decision: "add" }, value)
    checked(runner.execute(runner.spec("ontology.curate", edit), { confirm: true }))
  })

  // Rotate order, using the first pass for scoring and three warm passes for timing.
  var modes = workload.modes
  for (var round = 0; round < 4; round++) {
    workload.questions.forEach(function(question, i) {
      modes.forEach(function(_, j) {
        var mode = modes[(i + j + round) % modes.length]
        var start = nowNano()
        var response = checked(reader.answer(question, { reasoning: mode }))
        var ms = (nowNano() - start) / 1000000
        var body = JSON.stringify(response)
        var row = { mode: mode, i: i, ms: ms, hash: sha256(body), round: round }
        if (!round) {
          row.response = response
          row.bytes = new java.lang.String(body).getBytes("UTF-8").length
        }
        print("ROW " + JSON.stringify(row))
      })
    })
  }
  print("COMPLETE")
} finally {
  if (reader) reader.close()
}
