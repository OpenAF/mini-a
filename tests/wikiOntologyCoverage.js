// Confirm that stale pages and bounded extraction are visible to readers and maintenance.
// Run with oaf -f tests/wikiOntologyCoverage.js
load("js/wiki/mini-a-wikiops.js")
global.__mini_a_dreams_lib_mode = true
load("js/memory/mini-a-dreams.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-coverage").toFile().getCanonicalPath())
var checks = 0

// Reopen on every call to check the persisted projections as well as a fresh build.
function run(operation, params) {
  var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true })
  var result = ops.execute(ops.spec(operation, params || {}), { confirm: true })
  expect(result.ok, result)
  return result
}

// Include the failing response in the log without copying a whole model.
function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info).slice(0, 1000))
  checks++
}

try {
  // A rival disappearing from the authorized index must not strengthen a proof.
  var question = { question: "What does Delta require?" }
  io.writeFileString(root + "/Alpha.md", "# Alpha\n\nDelta is a Service\nDelta requires License\n")
  io.writeFileString(root + "/Beta.md", "# Beta\n\nDelta is a Service\nDelta requires Workers\n")
  run("wiki.reindex")
  run("ontology.reconcile")
  var before = run("wiki.answer", question)
  expect(before.status === "ambiguous", before)
  io.writeFileString(root + "/Beta.md", "# Beta\n\nDelta is a Service\nDelta requires WorkersX\n")
  var stale = run("ontology.status")
  expect(stale.stalePages === 1 && stale.pending === 1 && stale.partial && stale.outdated === 0, stale)
  var incomplete = run("wiki.answer", question)
  expect(incomplete.partial && incomplete.status !== "supported" && !incomplete.claims.length &&
    incomplete.gaps.includes("reindex_required"), incomplete)
  var recheck = run("ontology.reconcile")
  expect(recheck.partial && recheck.coverage.stalePages === 1 && !recheck.pending, recheck)
  run("wiki.reindex")
  var waiting = run("wiki.answer", question)
  expect(waiting.partial && waiting.status !== "supported" && waiting.gaps.includes("reconcile_required"), waiting)
  run("ontology.reconcile")
  var after = run("wiki.answer", question)
  expect(after.status === "ambiguous" && !after.partial, after)

  // A per-page limit is a coverage gap even with a fully up-to-date cache.
  var table = "# Parameters\n\n| Parameter | Type | Description |\n|---|---|---|\n"
  for (var k = 0; k < 2015; k++) table += "| `limit" + k + "` | number | Threshold. |\n"
  io.writeFileString(root + "/Parameters.md", table)
  run("wiki.reindex")
  var refreshed = run("ontology.reconcile")
  expect(refreshed.partial && refreshed.coverage.truncated === 1 && !refreshed.pending, refreshed)
  var status = run("ontology.status")
  var model = run("ontology.model")
  var json = run("ontology.export", { format: "json" })
  var turtle = run("ontology.export")
  expect(!status.outdated && !status.pending && !status.stalePages, status)
  expect(model.snapshot === json.snapshot && model.snapshot === turtle.snapshot, model)
  ;[status, model, json, turtle].forEach(function(result) {
    expect(result.partial && result.coverage.truncated === 1 && !result.coverage.invalid && !result.coverage.unreadable, result)
  })
  var dream = run("dream.ontology")
  expect(dream.partial && dream.review.coverage.truncated === 1 && dream.ontology.passes === 1 && !dream.ontology.writes, dream)

  // Invalid converted data and a failed reader are different from a table limit.
  io.writeFileString(root + "/Parameters.md", "# Parameters\n\nShort page.\n")
  io.writeFileString(root + "/Invalid.md", "---\ntitle: Invalid\nsource: example.json\ningest_source_key: " + sha1("example.json") +
    "\n---\n# Invalid\n\n```json\n{bad}\n```\n")
  io.writeFileString(root + "/Unavailable.md", "# Unavailable\n\nShort page.\n")
  run("wiki.reindex")
  var extract = MiniAOntologyFacts.extract
  try {
    MiniAOntologyFacts.extract = function(raw, page, readers) {
      if (page.path === "Unavailable.md") throw new Error("fixture read failure")
      return extract(raw, page, readers)
    }
    run("ontology.reconcile")
  } finally {
    MiniAOntologyFacts.extract = extract
  }
  var limited = run("ontology.export", { format: "json" })
  expect(limited.partial && limited.coverage.invalid === 1 && limited.coverage.unreadable === 1 && !limited.coverage.truncated, limited)
  io.writeFileString(root + "/Invalid.md", "# Valid\n")
  io.writeFileString(root + "/Unavailable.md", "# Available\n")
  run("wiki.reindex")
  run("ontology.reconcile")
  var complete = run("ontology.model")
  expect(!complete.partial && !complete.coverage.invalid && !complete.coverage.unreadable && !complete.coverage.truncated, complete)

  // Page-local limits stay visible after all pending refresh work has finished.
  var statements = ["# Rules", "", "Delta requires Permit"]
  for (var i = 0; i < 256; i++) statements.push("Rule" + i + " requires Review")
  io.writeFileString(root + "/Rules.md", statements.join("\n") + "\n")
  run("wiki.reindex")
  var bounded = run("ontology.reconcile")
  expect(bounded.partial && !bounded.pending && bounded.coverage.declarationTruncated === 1, bounded)
  var blocked = run("wiki.answer", question)
  expect(blocked.partial && blocked.status !== "supported" && blocked.gaps.includes("limit"), blocked)
  var limitedModel = run("ontology.model")
  expect(limitedModel.partial && limitedModel.coverage.declarationTruncated === 1, limitedModel)

  // Links and mentions past their limit are reported, but no statement is missing.
  var links = []
  for (var j = 0; j < 501; j++) links.push("[Target " + j + "](Target" + j + ".md)")
  io.writeFileString(root + "/Links.md", "# Links\n\n" + links.join("\n") + "\n")
  run("wiki.reindex")
  run("ontology.reconcile")
  var linked = run("ontology.model")
  expect(!linked.coverage.truncated && linked.coverage.trimmed === 1, linked)
  io.rm(root + "/Rules.md")
  run("wiki.reindex")
  run("ontology.reconcile")
  var usable = run("ontology.model")
  expect(!usable.partial && usable.coverage.trimmed === 1, usable)
  print("Ontology coverage passed " + checks + " checks")
} finally {
  io.rm(root)
}
