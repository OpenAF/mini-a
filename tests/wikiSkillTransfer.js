// Exercise local source selection, round trips, conflicts and recovery without a model.
load("js/wiki/mini-a-wikiops.js")
var dir = String(java.nio.file.Files.createTempDirectory("mini-a-transfer-").toFile().getCanonicalPath())
var root = dir + "/wiki"
io.mkdir(root)
var source = dir + "/local"
io.mkdir(source + "/hello")
io.mkdir(source + "/world")
var wm = new MiniAWikiManager({ root: root, backend: "fs", access: "rw", wikiretrievalv2: false })
var host = { wikilocalskillroots: [source] }
var count = 0

function check(value, msg) {
  if (!value) throw new Error(msg)
  count++
}

function call(action, params) {
  return MiniASkillLibrary.run(wm, action, params, host)
}

function reject(action, params, pattern) {
  try {
    call(action, params)
  } catch(e) {
    check(pattern.test(String(e)), String(e))
    return
  }
  throw new Error("Unexpected success " + action)
}

try {
  io.writeFileString(source + "/hello/SKILL.md", "---\nname: hello\ndescription: Greeting\n---\nHi {{args}} @help.md")
  io.writeFileString(source + "/hello/help.md", "Example guide")
  io.writeFileString(source + "/hello/demo.js", "throw new Error('inert')")
  io.writeFileString(source + "/world/SKILL.yaml", "schema: mini-a.skill/v1\nname: world\nsummary: World\nbody: Read @demo.md\nrefs:\n  demo.md: Hello")
  // Mixed checkouts can contain unrelated large files and loose Markdown.
  io.mkdir(source + "/notes")
  io.writeFileString(source + "/notes/howto.md", "---\nname: stray\n---\nNot selected")
  io.writeFileString(source + "/notes/large.txt", "a".repeat(1048577))
  var checkout = call("importPreview", { checkout: source, ignoreNonSkills: true })
  check(checkout.items.map(item => item.name).join(",") === "hello,world" && !checkout.unsupported.length, "skip unrelated folders")
  check(checkout.items[0].changes.some(item => item.path.endsWith("demo.js.md")), "keep skill support files")
  reject("importPreview", { checkout: source }, /oversized/)
  io.rm(source + "/notes")
  var installed = call("installed")
  check(installed.items.length === 2, "installed")
  host.wikilocalskillroots = source
  check(call("installed").items.length === 2, "single absolute directory")
  host.wikilocalskillroots = JSON.stringify([source])
  check(call("installed").items.length === 2, "JSON directory list")
  reject("importPreview", { installed: ["unknown"] }, /selection changed/)
  host.studio = true
  reject("importPreview", { source: source }, /approved local skills/)
  host.studio = false
  var p = { installed: installed.items.map(i => i.id) }
  var plan = call("importPreview", p)
  check(plan.items.every(i => i.status === "new"), "new")
  p.revision = plan.revision
  p.choices = ["add", "add"]
  check(call("importApply", p).written.length === 5, "all pages")
  check(call("summary").kind === "Skills library", "exclude references")
  check(call("importPreview", p).items.every(i => i.status === "identical"), "skip")
  var identical = call("importPreview", p)
  check(call("importApply", { installed: p.installed, revision: identical.revision, choices: ["skip", "skip"] }).written.length === 0, "unchanged batch")
  var paths = plan.items.map(i => i.path)
  ;["markdown", "yaml"].forEach(function(format) {
    var output = dir + "/" + format + ".zip"
    check(call("export", { paths: paths, format: format, output: output }).count === 2, "export")
    var preview = call("importPreview", { source: output })
    check(preview.items.every(i => i.status === "identical"), JSON.stringify(preview))
    reject("export", { paths: paths, format: format, output: output }, /exists/)
  })
  io.writeFileString(source + "/hello/help.md", "Edited guide")
  reject("importApply", p, /changed/)
  plan = call("importPreview", p)
  check(plan.items[0].status === "changed", "content diff")
  p.choices = ["copy", "skip"]
  p.revision = plan.revision
  call("importApply", p)
  check(call("summary").count === 3, "copy")
  p.revision = call("importPreview", p).revision
  p.choices = ["replace", "skip"]
  check(call("importApply", p).written.length === 1, "replace only changed page")
  var all = call("importPreview", { source: "skills" })
  check(all.items.length > 5, "bundled skills")
  var batch = { source: "skills", revision: all.revision, choices: all.items.map(i => "add") }
  var saved = call("importApply", batch)
  check(saved.written.length > all.items.length, "bundled refs")
  ;["markdown", "yaml"].forEach(function(format) {
    var output = dir + "/all-" + format + ".zip"
    call("export", { paths: all.items.map(item => item.path), format: format, output: output })
    var roundtrip = call("importPreview", { source: output })
    check(roundtrip.items.length === all.items.length && roundtrip.items.every(i => i.status === "identical"), "bundled round trip " + JSON.stringify(roundtrip.items.filter(i => i.status !== "identical")).slice(0, 1000))
  })
  reject("importPreview", { files: [{ name: "../outside.md", data: "QQ==" }] }, /Unsafe/)
  // Directory names are path components, while reserved resource keys stay blocked.
  ;["__proto__/LOGIC.md", "constructor/prototype/test.md", "example/prototype"].forEach(function(path) {
    reject("importPreview", { files: [{ name: path, data: "QQ==" }] }, /Invalid resource path/)
  })
  var engineering = dir + "/engineering"
  io.mkdir(engineering + "/prototype")
  io.writeFileString(engineering + "/prototype/SKILL.md", "---\nname: prototype\n---\nRead @LOGIC.md")
  io.writeFileString(engineering + "/prototype/LOGIC.md", "Check the prototype")
  var request = { checkout: engineering, ignoreNonSkills: true }
  var preview = call("importPreview", request)
  check(preview.items.length === 1 && preview.items[0].name === "prototype", "discover prototype skill")
  request.revision = preview.revision
  request.choices = ["add"]
  check(call("importApply", request).written.includes("skills/prototype/LOGIC.md"), "import prototype resource")
  var archive = dir + "/prototype.zip"
  call("export", { paths: [preview.items[0].path], format: "markdown", output: archive })
  check(call("importPreview", { source: archive }).items[0].status === "identical", "prototype ZIP round trip")

  // Group folders are relative to the selected source. Resources stay beside the skill.
  var collection = dir + "/mixed"
  io.mkdir(collection + "/ops/team/check/references")
  io.writeFileString(collection + "/ops/team/check/SKILL.md", "---\nname: check-service\n---\nRead @references/example.txt")
  io.writeFileString(collection + "/ops/team/check/references/example.txt", "Example")
  var nested = { checkout: collection, destination: "teams/product", preserveHierarchy: true }
  var initial = call("importPreview", nested)
  var nestedPath = "teams/product/ops/team/check-service/skill.md"
  check(initial.items[0].path === nestedPath, "preserve groups under destination")
  check(call("importPreview", { checkout: collection }).items[0].path === "skills/check-service/skill.md", "flat default")
  nested.revision = initial.revision
  nested.choices = ["add"]
  reject("importApply", Object.assign({}, nested, { destination: "elsewhere" }), /Preview again/)
  reject("importApply", Object.assign({}, nested, { preserveHierarchy: false }), /Preview again/)
  ;["", "../outside", "/absolute", "a//b", "@mount", "foo/.git", "bad.md", "folder\\escape"].forEach(function(destination) {
    reject("importPreview", { checkout: collection, destination: destination }, /destination folder/)
  })
  reject("importPreview", { checkout: collection, preserveHierarchy: "true" }, /boolean/)
  check(call("importApply", nested).written.includes("teams/product/ops/team/check-service/references/example.txt.md"), "nested resources")
  var listing = call("list", { folder: "teams/product", query: "service", limit: 1 })
  check(listing.total === 1 && listing.items[0].path === nestedPath && listing.folders.includes("teams/product/ops"), "recursive folder list")
  check(call("validate", { folder: "teams/pro" }).total === 0, "folder boundary")
  check(call("try", { ref: "wiki:" + nestedPath }).skill.name === "check-service", "explicit nested reference")
  io.writeFileString(collection + "/ops/team/check/references/example.txt", "Updated")
  nested.destination = "teams/other"
  var conflict = call("importPreview", nested)
  check(conflict.items[0].status === "changed" && conflict.items[0].path === nestedPath, "update in place")
  nested.revision = conflict.revision
  nested.choices = ["copy"]
  check(call("importApply", nested).written.includes("teams/other/ops/team/check-service-copy/skill.md"), "copy to selected destination")
  check(call("importPreview", { files: [{ name: "binary.dat", data: "AA==" }] }).unsupported.length === 1, "binary")
  var collision = call("importPreview", { files: ["hello", "hello-copy"].map(function(name) {
    var raw = "---\nname: " + name + "\n---\nUpdated"
    return { name: name + ".md", data: String(java.util.Base64.getEncoder().encodeToString(new java.lang.String(raw).getBytes("UTF-8"))) }
  }) })
  check(collision.items.length === 2 && collision.items.every(item => item.copy !== "hello-copy"), "batch copy paths")
  io.writeFileString(source + "/hello/help.md", "Interrupt")
  p.revision = call("importPreview", p).revision
  var write = wm.write
  wm.write = function() { throw new Error("Injected failure") }
  reject("importApply", p, /Restore folder snapshot/)
  wm.write = write
  var journal = JSON.parse(io.readFileString(root + "/.mini-a-wiki-folders/pending.json"))
  check(wm.restoreFolder(journal.id).ok, "recovery")
  print("PASS " + count + " transfer checks")
} finally {
  wm.close()
  io.rm(dir)
}
