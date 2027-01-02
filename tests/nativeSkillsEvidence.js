// Confirm a real graph, an attached source and consolidated ontology feed one bounded review.
load("js/wiki/mini-a-wikiops.js")
var root = String(java.nio.file.Files.createTempDirectory("guide-evidence-").toFile().getCanonicalPath())
var other = root + "/other"
var wiki = root + "/local"
var reader
var mounted
var writer

function verify(ok, value) {
  if (!ok) throw new Error(JSON.stringify(value))
}

try {
  io.mkdir(other)
  io.mkdir(wiki)
  var meta = { title: "Ledger", name: "ledger", type: "skill", tags: ["billing"] }
  mounted = new MiniAWikiManager({ root: other, backend: "fs", access: "rw", usegraph: true })
  mounted.write("audit.md", Object.assign({}, meta, { name: "audit" }), "# Controls\nReview ledger entries.")
  verify(mounted.reindex().ok, "mounted index")
  mounted.close()
  writer = new MiniAWikiManager({ root: wiki, backend: "fs", access: "rw", usegraph: true, wikiretrievalv2: false })
  writer.write("ledger.md", meta, "# Ledger\n[Audit](@ops/audit.md) [Settings](settings.md)")
  writer.write("settings.md", { title: "Settings" }, "# Settings\n[Ledger](ledger.md)\n\n## Core Parameters\n\n| Parameter | Default | Description |\n|---|---|---|\n| retryLimit | 3 | Retries before failure. |\n")
  verify(writer.reindex().ok, "graph index")
  writer.close()
  var runner = new MiniAWikiOps({ wikiroot: wiki, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true })
  for (var action of ["wiki.reindex", "ontology.reconcile"]) {
    var result = runner.execute(runner.spec(action, {}), { confirm: true })
    verify(result.ok, result)
  }
  reader = new MiniAWikiManager({ root: wiki, backend: "fs", access: "ro", usegraph: true, wikiontology: true, wikiretrievalv2: true })
  verify(reader.attach("ops", { root: other, backend: "fs" }).ok, "mount")
  var view = MiniASkillLibrary.run(reader, "guidePreview", { id: "ledger", paths: ["ledger.md"], graph: true, ontology: true })
  for (var kind of ["community", "class", "federation"]) verify(view.reasons.some(r => r.kind === kind), view)
  verify(view.terms.includes("audit") && view.terms.includes("parameter"), view)
  // New raw text cannot be approved while the published V2 revision still refers to the old page.
  io.writeFileString(wiki + "/ledger.md", io.readFileString(wiki + "/ledger.md") + "changed")
  var denied = false
  try {
    MiniASkillLibrary.run(reader, "guidePreview", { id: "ledger", paths: ["ledger.md"] })
  } catch (error) {
    denied = String(error).includes("stale source")
  }
  verify(denied, "Unpublished revision offered for review")
  print("PASS real ontology, community and federated skill evidence")
} finally {
  if (reader) reader.close()
  io.rm(root)
}
