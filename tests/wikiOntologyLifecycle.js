// Disposable adapter checks for the benchmark prototype. Never open a user wiki.
load("js/core/mini-a-common.js")
load("tests/wikiOntologyScreen.js")
ow.loadAI()

var root = String(io.createTempDir("ontology-screen-"))
var other = String(io.createTempDir("ontology-isolation-"))
var runs = []

// Record only measured usage and timing, without persisting provider settings.
function build(data, label, expected) {
  return screenIndex(data, root, "held-out", function(event, metrics) {
    if (metrics.calls !== expected) throw new Error(label + " calls " + metrics.calls + " expected " + expected)
    runs.push({ label: label, calls: metrics.calls, millis: metrics.millis, usage: metrics.usage })
  })
}

try {
  var data = screenFixture(root)
  var query = data.questions.filter(q => q.id === "held-out5")[0]
  var first = build(data, "cold", 50)
  var warm = build(data, "unchanged", 0)
  if (first("pair", query) !== warm("pair", query)) throw new Error("Unstable replay")

  // A distinct store cannot use an identical document from a different wiki.
  var separate = new MiniAEmbeddings(other + "/.screen.mv")
  try {
    if (isDef(separate.peek("Larch\n" + data.pages.Larch))) throw new Error("Unexpected cache hit")
  } finally {
    separate.close()
  }

  // Substitute a supported parent, then drop the source and verify the hint disappears.
  data.pages.decoder = "A decoder is a kind of instrument."
  var edited = build(data, "one-edit", 1)
  if (!edited("taxonomy", query).includes("instrument")) throw new Error("Stale taxonomy")
  delete data.pages.decoder
  var retired = build(data, "retired", 0)
  if (retired("taxonomy", query).includes("instrument")) throw new Error("Retained unsupported hint")
  data.pages.decoder = "A decoder is a kind of Larch."
  var cyclic = build(data, "cycle", 1)
  var blocked = false
  try {
    cyclic("taxonomy", query)
  } catch(e) {
    blocked = String(e.message || e) === "cycle"
  }
  if (!blocked) throw new Error("Expected cycle refusal")
  print(JSON.stringify({ runs: runs, cycleBlocked: blocked, separateStoreMiss: true }))
} finally {
  io.rm(root)
  io.rm(other)
}
