// Exercise production readers and confirmed edits on a new, disposable index. No scoring key enters OpenAF.
load("js/wiki/mini-a-wikiops.js")
var workload = io.readFileJSON(getEnv("CURATION_WORKLOAD"))
var root = workload.root
if (!new java.io.File(root).mkdir()) throw new Error("Expected a new wiki directory")
var options = { wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true }
var runner = new MiniAWikiOps(options)
var logPath = root + "/.mini-a-wiki-state/ontology-edits.json"
var reader
var active = 0

// Fail closed if a page or operation could not be prepared.
function checked(result) {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result
}

// Only the test supervisor switches logs, outside the measured interval and with no other writers.
function switchArm(mask) {
  if (active) java.nio.file.Files.move(new java.io.File(logPath).toPath(), new java.io.File(logPath + ".arm-" + active).toPath())
  if (mask) java.nio.file.Files.move(new java.io.File(logPath + ".arm-" + mask).toPath(), new java.io.File(logPath).toPath())
  active = mask
}

// Resolve each fixture instruction against a fresh view and use the public mutation gate.
function applyReview(instruction) {
  var p = instruction.params
  var approve = p.decision === "approve"
  var view = checked(reader.ontology("query", { browse: approve ? "suggestions" : "index" }))
  var edit = Object.assign({ author: "Fixture reviewer", note: "Frozen review", snapshot: view.snapshot }, p)
  if (instruction.match) {
    var m = instruction.match
    var candidates = approve ? view.items.filter(i => i.action === m.action && i.value.subject === m.subject &&
      i.value.predicate === m.predicate && i.value.object === m.object) :
      view.edges.filter(e => e.subject.value === m.subject && e.predicate === m.predicate && e.object.value === m.object)
    if (candidates.length !== 1) throw new Error("Ambiguous fixture " + JSON.stringify(m))
    if (p.decision === "add") edit.anchor = candidates[0].claim
    else edit.id = approve ? candidates[0].id : candidates[0].claim
  }
  checked(runner.execute(runner.spec("ontology.curate", edit), { confirm: true }))
}

// The first pass records complete outputs. Later passes must reproduce them exactly.
function measure(round, mask, index) {
  var started = nowNano()
  var response = checked(reader.answer(workload.questions[index]))
  var ms = (nowNano() - started) / 1000000
  var body = JSON.stringify(response)
  var row = { mask: mask, round: round, i: index, ms: ms, digest: sha256(body) }
  if (!round) {
    row.bytes = new java.lang.String(body).getBytes("UTF-8").length
    row.tokens = response.citations.length ? Math.ceil(body.length / 4) : 0
    row.response = response
  }
  print("ROW " + JSON.stringify(row))
}

try {
  Object.keys(workload.pages).forEach(function(path) {
    var file = new java.io.File(root, path)
    if (!String(file.getCanonicalPath()).startsWith(root + java.io.File.separator) || !path.endsWith(".md")) throw new Error("Invalid page")
    file.getParentFile().mkdirs()
    io.writeFileString(String(file), workload.pages[path])
  })
  reader = new MiniAWikiManager({ root: root, access: "rw", backend: "fs", skipBootstrap: true,
    wikiontology: true, wikiunifiedretrieval: true })
  checked(reader.reindex())
  checked(reader.ontology("reconcile"))

  // The writer reopens the just-published catalog. Its order must match the long-lived reader.
  var fresh = checked(reader.ontology("query", { browse: "index" }))
  var reopened = checked(runner.execute(runner.spec("ontology.query", { browse: "index" })))
  if (fresh.snapshot !== reopened.snapshot || JSON.stringify(fresh.edges) !== JSON.stringify(reopened.edges)) {
    throw new Error("Reader/writer snapshot mismatch")
  }
  var arms = 1 << workload.factors.length
  for (var mask = 1; mask < arms; mask++) {
    var started = nowNano()
    workload.factors.forEach(function(edits, bit) {
      if (mask & (1 << bit)) edits.forEach(applyReview)
    })
    print("SETUP " + JSON.stringify({ mask: mask, ms: (nowNano() - started) / 1000000,
      bytes: new java.io.File(logPath).length() }))
    active = mask
    switchArm(0)
  }

  // Rotate order across questions and reverse alternate rounds to distribute cache effects.
  for (var round = 0; round <= workload.repeats; round++) {
    workload.questions.forEach(function(question, i) {
      for (var j = 0; j < arms; j++) {
        var arm = (i + round + (round % 2 ? arms - j : j)) % arms
        switchArm(arm)
        measure(round, arm, i)
      }
    })
  }
  switchArm(0)
  var system = java.lang.System
  print("RUNTIME " + JSON.stringify({ openaf: String(getVersion()), java: String(system.getProperty("java.version")),
    os: String(system.getProperty("os.name")), arch: String(system.getProperty("os.arch")) }))
  print("COMPLETE")
} finally {
  if (reader) reader.close()
}
