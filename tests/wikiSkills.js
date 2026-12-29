// Disposable management tests against the checkout and actual wiki manager.
load("js/wiki/mini-a-wikiops.js")
var root = String(java.nio.file.Files.createTempDirectory("mini-a-library-").toFile().getCanonicalPath())
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: false })
var checks = 0

function check(condition, message) {
  if (!condition) throw new Error(message)
  checks++
}

function execute(action, params, reject) {
  var result = runner.execute(runner.spec("skills." + action, params || {}), { confirm: true })
  check(reject ? result.ok === false : result.ok !== false, action + " " + JSON.stringify(result))
  return result
}

try {
  check(execute("summary").kind === "Empty wiki", "empty")
  // WikiOps saves the same selections as Studio and enforces the same edit guard.
  var repository = "https://git.example.test/team.git"
  runner.args.studiogitrepositories = [repository]
  var git = { repository: repository, ref: "main", folder: "collection", destination: "teams/ops", preserveHierarchy: true }
  var save = { name: "Team", git: git }
  check(runner.execute(runner.spec("skills.saveGitSelection", save)).ok === false, "save needs confirmation")
  execute("saveGitSelection", save)
  var saved = execute("gitSelections").items[0]
  check(saved.destination === git.destination && saved.preserveHierarchy, "remember layout")
  var flat = Object.assign({}, git, { destination: "teams/other", preserveHierarchy: false })
  execute("saveGitSelection", { expected: saved, name: "Team", git: flat })
  execute("saveGitSelection", { expected: saved, name: "Team", git: git }, true)
  check(execute("gitSelections").items[0].destination === flat.destination, "stale edit kept new destination")
  execute("importPreview", { selectionName: "Missing" }, true)
  execute("saveGitSelection", { name: "Invalid", git: Object.assign({}, git, { destination: "../outside" }) }, true)
  runner.args.studiogitrepositories = []
  check(!execute("gitSelections").items.length, "saved names respect current allowlist")
  execute("gitUpdates", { selectionName: "Team" }, true)
  var p = { path: "skills/change/skill.md", expectedRevision: null, yaml: "# Keep me\nversion: 1", body: "# Procedure\nReview {{args}}", fields: { name: "change", description: "Review changes", tags: ["code"] } }
  execute("save", p)
  execute("save", p, true)
  check(execute("summary").kind === "Skills library", "skills")
  var trial = execute("try", { ref: "wiki:" + p.path, args: "test-value", section: "Procedure" })
  check(trial.rendered.includes("test-value") && trial.section.body.includes("Review"), "preview")
  check(execute("try", { task: "Review changes" }).items[0].name === "change", "recommend")
  var original = execute("inspect", p)
  p.expectedRevision = original.revision
  p.yaml = original.yaml
  p.fields.description = "Check changes"
  execute("save", p)
  check(io.readFileString(root + "/" + p.path).includes("# Keep me"), "comment")
  execute("delete", p, true)
  for (var n = 0; n < 205; n++) io.writeFileString(root + "/a" + n + ".md", "knowledge")
  io.writeFileString(root + "/z.md", "---\nschema: mini-a.skill/v1\nname: last\ndepends_on: [unknown]\n---\n[missing](missing.md)")
  check(execute("summary").kind === "Mixed wiki", "mixed")
  check(execute("list", { query: "last" }).total === 1, "late schema-only page")
  check(execute("validate").issues === 1, "validation")
  var current = execute("inspect", p)
  execute("move", { path: p.path, destination: "changed.md", expectedRevision: current.revision })
  execute("delete", { path: "changed.md", confirmation: "changed.md", expectedRevision: execute("inspect", { path: "changed.md" }).revision })
  var convert = { path: "a0.md", convert: true, fields: { name: "convert" }, body: "knowledge", yaml: "",
    expectedRevision: execute("inspect", { path: "a0.md" }).revision }
  execute("save", convert)
  check(execute("inspect", convert).skill, "conversion")
  var mountRoot = String(java.nio.file.Files.createTempDirectory("mini-a-library-mount-").toFile().getCanonicalPath())
  try {
    io.writeFileString(mountRoot + "/mounted.md", "---\ntype: skill\nname: mounted\n---\nRead only")
    runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "ro", wikiretrievalv2: false,
      wikimounts: [{ name: "external", backend: "fs", root: mountRoot }] })
    check(execute("summary").count === 3, "mounted inventory")
    var entry = execute("inspect", { path: "@external/mounted.md" })
    check(entry.body === "Read only", "inspect mount")
    execute("delete", { path: entry.path, confirmation: entry.path, expectedRevision: entry.revision }, true)
    execute("save", { path: "another.md", expectedRevision: null, fields: { name: "another" }, body: "Text", yaml: "" }, true)
    check(!io.fileExists(root + "/another.md") && io.fileExists(mountRoot + "/mounted.md"), "read-only protected")
  } finally {
    io.rm(mountRoot)
  }
  print("PASS " + checks + " skill management checks")
} finally {
  io.rm(root)
}
