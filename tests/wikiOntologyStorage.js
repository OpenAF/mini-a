// Exercise the real page projections above the old 4,096-record ceiling.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-storage").toFile().getCanonicalPath())
var file = root + "/.mini-a-wiki-state/ontology.json"
var modelFile = root + "/.mini-a-wiki-state/ontology-model.json"
var checks = 0

// Report a bounded failure even when the response contains an entire model.
function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info).slice(0, 900))
  checks++
}

// Reopen the wiki after each operation so the tests exercise persisted state.
function run(operation, params) {
  var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true })
  var result = ops.execute(ops.spec(operation, params || {}), { confirm: true })
  expect(result.ok, result)
  return result
}

// Check the old manifest format before growing the same wiki.
try {
  io.writeFileString(root + "/Guide.md", "# Guide\n\nDelta is a Service\nDelta requires License\n")
  run("wiki.reindex")
  run("ontology.reconcile")
  expect(io.readFileJSON(file).version === 1, "inline cache")
  var question = { question: "What does Delta require?" }

  // Populate both the claims and facts stores above their sharding thresholds.
  for (var i = 0; i < 44; i++) {
    var rows = ["# Page " + i, "", "| Parameter | Type |", "| --- | --- |"]
    var claims = []
    for (var j = 0; j < 100; j++) {
      var name = "P" + i + "Item" + j
      rows.push("| " + name + " | string |")
      claims.push(name + " requires Fuel" + i + "Item" + j)
    }
    io.writeFileString(root + "/Page" + i + ".md", rows.concat([""], claims, [""]).join("\n"))
  }
  run("wiki.reindex")
  var refreshed = run("ontology.reconcile")
  expect(!refreshed.partial && refreshed.statements === 4402, refreshed)
  var manifest = io.readFileJSON(file)
  var structural = io.readFileJSON(modelFile)
  expect(manifest.version === 2 && structural.version === 2, "both caches partitioned")
  expect(manifest.pages["Guide.md"].shard && !manifest.pages["Guide.md"].rows, manifest.pages["Guide.md"])
  expect(!run("ontology.reconcile").writes, "unchanged passes do not rewrite shards")
  var status = run("ontology.status")
  expect(status.documented === 4402 && !status.partial, status)
  var page = run("ontology.query", { browse: "index", offset: 4300, limit: 500 })
  expect(page.edges.length === 102 && !page.more, page)
  var exported = run("ontology.export", { format: "json" })
  expect(!exported.partial && exported.data.instances.length > 4096, exported.coverage)

  // Only the relevant passage bodies should be revalidated for this exact question.
  var reader = MiniAWikiRetrievalV2.prototype._body
  var opened = new Set()
  var answer
  try {
    MiniAWikiRetrievalV2.prototype._body = function(pin, page, deadline) {
      opened.add(page.path)
      return reader.call(this, pin, page, deadline)
    }
    answer = run("wiki.answer", question)
  } finally {
    MiniAWikiRetrievalV2.prototype._body = reader
  }
  expect(answer.status === "supported" && answer.citations[0].page === "Guide.md", answer)
  expect(opened.size === 1 && opened.has("Guide.md"), Array.from(opened))

  // A rival found through routing still blocks the answer. Losing its shard does
  // not turn ambiguity into support, and reconcile repairs the exact payload.
  io.writeFileString(root + "/Rival.md", "Delta is a Service\nDelta requires Permit\n")
  run("wiki.reindex")
  run("ontology.reconcile")
  expect(run("wiki.answer", question).status === "ambiguous", "rival included")
  manifest = io.readFileJSON(file)
  var rival = file + ".pages/" + manifest.pages["Rival.md"].shard + ".json"
  io.writeFileString(rival, "{}")
  var damaged = run("wiki.answer", question)
  expect(damaged.partial && damaged.status !== "supported" && damaged.gaps.includes("reconcile_required"), damaged)
  expect(run("ontology.status").outdated === 1, "status reports damaged shard")
  expect(run("ontology.reconcile").changed === 1, "reconcile repairs damaged shard")
  expect(run("wiki.answer", question).status === "ambiguous", "rival restored")

  // An old manifest remains readable while a replacement publishes. An
  // out-of-band edit still blocks the proof before and after a V2 reindex.
  java.nio.file.Files.setLastModifiedTime(new java.io.File(rival).toPath(),
    java.nio.file.attribute.FileTime.fromMillis(now() - 180000))
  io.writeFileString(root + "/Rival.md", "Delta is a Service\nDelta requires Permit2\n")
  var stale = run("wiki.answer", question)
  expect(stale.partial && stale.status !== "supported" && stale.gaps.includes("reindex_required"), stale)
  run("wiki.reindex")
  var waiting = run("wiki.answer", question)
  expect(waiting.partial && waiting.status !== "supported" && waiting.gaps.includes("reconcile_required"), waiting)
  run("ontology.reconcile")
  expect(io.fileExists(rival) && run("wiki.answer", question).status === "ambiguous", "old shard preserved for readers")

  // Malformed routing metadata cannot silently hide an otherwise valid rival.
  var saved = io.readFileString(file)
  manifest = JSON.parse(saved)
  manifest.pages["Rival.md"].names = []
  io.writeFileJSON(file, manifest)
  var badManifest = run("wiki.answer", question)
  expect(badManifest.partial && badManifest.status !== "supported", badManifest)
  io.writeFileString(file, saved)

  // Repeated views reuse the model until a page file changes, even when nothing else did.
  var healthyModel = run("ontology.model")
  var build = MiniAOntologyModel.build
  var builds = 0
  try {
    MiniAOntologyModel.build = function(input) {
      builds++
      return build(input)
    }
    run("ontology.model", { view: "instances", limit: 5 })
    run("ontology.export")
    expect(builds === 0, "model reused")
    var target = new java.io.File(modelFile + ".pages/" + io.readFileJSON(modelFile).pages["Guide.md"].shard + ".json").toPath()
    java.nio.file.Files.setLastModifiedTime(target, java.nio.file.attribute.FileTime.fromMillis(now() - 5000))
    expect(run("ontology.model").snapshot === healthyModel.snapshot && builds === 1, "touched page file")
  } finally {
    MiniAOntologyModel.build = build
  }

  // Structural corruption is reflected in exports and repaired independently.
  structural = io.readFileJSON(modelFile)
  io.writeFileString(modelFile + ".pages/" + structural.pages["Rival.md"].shard + ".json", "{}")
  var incomplete = run("ontology.model")
  expect(incomplete.partial && incomplete.coverage.unavailable === 1 && incomplete.snapshot !== healthyModel.snapshot, incomplete)
  expect(run("ontology.reconcile").changed === 1 && !run("ontology.export").partial, "structural repair")

  // Reset uses the current manifest revision and removes derived shard files.
  status = run("ontology.status")
  var restarted = run("ontology.restart", { revision: status.local.revision })
  expect(restarted.statements === 4404 && !restarted.partial, restarted)
  status = run("ontology.status")
  run("ontology.delete", { revision: status.local.revision })
  expect(!io.fileExists(file) && !io.fileExists(file + ".pages") && !io.fileExists(modelFile + ".pages"), "projection deleted")
  print("Ontology storage passed " + checks + " checks")
} finally {
  io.rm(root)
}
