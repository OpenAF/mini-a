// Exercise skill references, nested resources and recovery in a disposable local wiki.
load("js/wiki/mini-a-wikiops.js")
var dir = String(java.nio.file.Files.createTempDirectory("mini-a-skill-move-").toFile().getCanonicalPath())
var root = dir + "/wiki"
io.mkdir(root)
var wm = new MiniAWikiManager({ root: root, backend: "fs", access: "rw", wikiretrievalv2: false, usegraph: true })
var repo = "https://git.example.test/team/skills.git"
var host = { wikilocalskillroots: [dir + "/source"], studiogitrepositories: [repo] }
var count = 0

// Report a failed assertion before cleanup.
function check(value, msg) {
  if (!value) throw new Error(msg)
  count++
}

// Exercise the same operation names as WikiMan and Studio.
function call(action, params) {
  return MiniASkillLibrary.run(wm, action, params, host)
}

// A rejected review must never continue into a write.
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
  var source = dir + "/source"
  io.mkdir(source + "/prototype/references")
  io.mkdir(source + "/two")
  io.writeFileString(source + "/prototype/SKILL.md", "---\nname: prototype\ndescription: Hello\n---\nRead @LOGIC.md and @references/demo.sh")
  io.writeFileString(source + "/prototype/LOGIC.md", "[Other](../two/skill.md) [Template](SKILL.md) [Script](references/demo.sh)")
  io.writeFileString(source + "/prototype/references/demo.sh", "echo '[[skills/two/skill.md]]'")
  io.writeFileString(source + "/two/SKILL.md", "---\nname: two\ndescription: Second\n---\nRead [[skills/prototype/skill.md|one]]")
  var request = { checkout: source }
  var plan = call("importPreview", request)
  request.revision = plan.revision
  request.choices = ["add", "add"]
  check(call("importApply", request).written.length === 4, "import")
  var paths = plan.items.map(item => item.path)
  var dest = "teams/dev/engineering"
  var batch = { paths: paths, destination: dest }
  var two = "skills/two/skill.md"
  var next = dest + "/two/skill.md"
  var ref = "skills/prototype/LOGIC.md"
  var code = "`wiki:" + two + "`\n~~~\n[code](" + two + ")\n~~~"
  var content = "---\ntype: skill\nname: dependent\nsupersedes: skills/two/skill.md\ndepends_on: [\"wiki:" + two + "\"]\n---\n" +
    "[[skills/prototype/LOGIC.md|Help]] [two](" + two + "#x) $wiki:" + two + "\n" + code
  check(wm.write("dependent.md", content, __, { preserveRaw: true }).ok, "dependent")
  check(wm.write("skills/two/notes.md", "[Home](skill.md)").ok, "ordinary sibling")
  reject("movePreview", { paths: paths, destination: "../bad" }, /relative wiki/)
  reject("movePreview", { paths: ["@remote/page.md"], destination: dest }, /Unsafe/)
  reject("movePreview", { paths: ["skills/two/notes.md"], destination: dest }, /Choose a skill/)
  reject("movePreview", { paths: [two, two], destination: dest }, /Duplicate/)
  io.mkdir(root + "/" + dest + "/prototype")
  io.writeFileString(root + "/" + dest + "/prototype/LOGIC.md", "occupied")
  reject("movePreview", batch, /destination-exists/)
  io.rm(root + "/teams")
  io.writeFileString(root + "/shared.md", "---\ntype: skill\nname: extra\nskill_files: [{name: LOGIC.md, path: " + ref + "}]\n---\nShared")
  reject("movePreview", batch, /Shared/)
  io.rm(root + "/shared.md")

  io.mkdir(root + "/skills/prototype/empty/deeper")
  io.mkdir(root + "/skills/two/empty/deeper")
  io.mkdir(root + "/skills/two/hidden")
  io.writeFileString(root + "/skills/two/hidden/.keep", "keep this file")
  loadLib(__miniAPath("js/studio/wiki-studio-git.js"))
  var engineering = { name: "Engineering", repository: repo, ref: "refs/heads/main", folder: "engineering", preserveHierarchy: true }
  var tagged = { name: "Release", repository: repo, ref: "refs/tags/v1", folder: "release" }
  var other = { name: "Other", repository: repo, ref: "HEAD", folder: "ops" }
  ;[engineering, tagged, other].forEach(item => WikiStudio.changeGitSelection(root, null, item, host))
  var registry = root + "/.mini-a-wiki-git/selections.json"
  var before = io.readFileString(registry)
  var preview = call("movePreview", batch)
  check(preview.removedFolders.includes("skills/prototype") && preview.removedFolders.includes("skills/prototype/empty/deeper") && !preview.removedFolders.includes("skills/two"), "remove only empty branches " + JSON.stringify(preview.removedFolders))
  check(preview.skills === 2 && preview.resources === 2 && preview.entries.length === 4, "counts")
  check(preview.incomingLinks.some(item => item.path === "dependent.md"), "incoming references")
  check(!io.fileExists(root + "/teams") && io.fileExists(root + "/" + two), "preview is read-only")
  batch.expectedRevision = preview.revision
  check(!preview.gitDestinations.length && preview.removedFolders.includes("skills/two/empty"), "default leaves registry untouched")
  reject("movePreview", Object.assign({}, batch, { updateGitDestinations: true }), /distinct saved/)
  reject("movePreview", Object.assign({}, batch, { updateGitDestinations: ["Release", "Release"] }), /distinct saved/)
  reject("movePreview", Object.assign({}, batch, { updateGitDestinations: ["Missing"] }), /changed/)
  reject("moveBatch", Object.assign({}, batch, { updateGitDestinations: ["Release"] }), /changed/)
  reject("moveBatch", Object.assign({}, batch, { destination: "other" }), /changed/)
  reject("moveBatch", Object.assign({}, batch, { paths: [two] }), /changed/)
  io.writeFileString(root + "/extra.md", "added")
  reject("moveBatch", batch, /changed/)
  check(!io.fileExists(root + "/teams"), "no partial writes")
  batch.updateGitDestinations = ["Release", "Engineering"]
  var reviewed = call("movePreview", batch)
  batch.expectedRevision = reviewed.revision
  check(reviewed.gitDestinations.length === 2 && reviewed.gitDestinations[0].from === "skills" &&
    reviewed.gitDestinations[0].to === dest && io.readFileString(registry) === before, "preview saved destinations without writing")
  reject("moveBatch", Object.assign({}, batch, { updateGitDestinations: ["Release"] }), /changed/)
  var edited = Object.assign({}, tagged, { ref: "refs/tags/v2" })
  WikiStudio.changeGitSelection(root, tagged, edited, host)
  reject("moveBatch", batch, /changed/)
  check(!io.fileExists(root + "/teams") && io.fileExists(root + "/" + two), "stale saved selection prevented move")
  batch.expectedRevision = call("movePreview", batch).revision
  var result = call("moveBatch", batch)
  check(result.ok && result.resources === 2 && !io.fileExists(root + "/" + two), "move both")
  check(!io.fileExists(root + "/skills/prototype") && io.fileExists(root + "/skills/two/notes.md"), "remove empty tree")
  check(!io.fileExists(root + "/skills/two/empty") && io.fileExists(root + "/skills/two/hidden/.keep"), "retain hidden files")
  var saved = WikiStudio.gitSelections(root, host)
  check(saved[0].destination === dest && saved[0].preserveHierarchy && saved[0].folder === "engineering" &&
    isUnDef(saved[1].destination) && saved[2].ref === edited.ref && saved[2].destination === dest, "only named layouts changed")
  var movedRegistry = io.readFileString(registry)
  var dependent = call("inspect", { path: "dependent.md" })
  check(dependent.meta.supersedes === next, "superseded page")
  check(dependent.meta.depends_on[0] === "wiki:" + next && dependent.body.includes("$wiki:" + next), "runtime references")
  check(dependent.body.includes("[" + dest + "/prototype/LOGIC.md|Help]]") && dependent.body.includes("(" + next + "#x)"), "links")
  check(dependent.body.includes(code), "keep code examples")
  check(wm.read("skills/two/notes.md").raw.includes("../../" + next), "unrelated sibling retained and rebased")
  var moved = dest + "/prototype/skill.md"
  var doc = call("inspect", { path: moved })
  check(doc.meta.skill_files.every(f => f.path.indexOf(dest + "/prototype/") === 0), "resource paths")
  check(doc.body.includes("[[" + dest + "/prototype/LOGIC.md|@LOGIC.md]]"), "resource links")
  check(wm.read(dest + "/prototype/LOGIC.md").raw.includes("[Template](SKILL.md) [Script](references/demo.sh)"), "portable links")
  check(call("try", { ref: "wiki:" + next }).skill.name === "two", "runtime lookup")
  check(call("export", { format: "markdown", paths: [moved, next], output: dir + "/skills.zip" }).count === 2, "export")
  var changes = call("importPreview", request)
  check(changes.items.every(item => item.path.startsWith(dest + "/")) && changes.items[0].status === "identical", "update in place")

  // An interrupted publication must leave a verified recovery point for the entire batch.
  var back = { paths: [moved, next], destination: "skills", updateGitDestinations: ["Engineering", "Release"] }
  back.expectedRevision = call("movePreview", back).revision
  var reindex = wm.reindex
  wm.reindex = function() { throw new Error("Injected failure") }
  reject("moveBatch", back, /Restore folder snapshot/)
  wm.reindex = reindex
  var journal = JSON.parse(io.readFileString(root + "/.mini-a-wiki-folders/pending.json"))
  check(wm.restoreFolder(journal.id).ok && io.fileExists(root + "/" + moved) && !io.fileExists(root + "/" + two), "restore")
  check(io.readFileString(registry) === movedRegistry, "snapshot restores saved layouts")
  // Check both discovery and removal of the old path in an already published V2 wiki.
  wm.close()
  wm = new MiniAWikiManager({ root: root, backend: "fs", access: "rw", wikiretrievalv2: true })
  check(wm.reindex().ok && wm._retrievalV2, "enable V2")
  back.expectedRevision = call("movePreview", back).revision
  check(call("moveBatch", back).ok, "V2 move")
  check(isUnDef(WikiStudio.gitSelections(root, host)[2].destination) && io.fileExists(root + "/" + dest) &&
    !io.fileExists(root + "/" + dest + "/two"), "reset to default, retain collection parent")
  check(wm.open(two).revision && wm.open(next).error, "published paths")
  check(call("try", { task: "prototype", search: true }).items.some(item => item.ref === "wiki:" + paths[0]), "published search")
  // Pages routes recognize an exact skill folder, preserve its explicit rename and
  // leave unrelated siblings in place, even when moving with other marked items.
  var options = { gitConfig: host, updateGitDestinations: ["Engineering"] }
  var folder = wm.previewFolder("skills/prototype", "pages/renamed", options)
  check(folder.ok && folder.skills === 1 && folder.resources === 2 && folder.gitDestinations[0].to === "pages", JSON.stringify(folder))
  check(!io.fileExists(root + "/pages") && folder.removedFolders.includes("skills/prototype"), "read-only Pages preview")
  options.expectedRevision = folder.revision
  check(!wm.moveFolder("skills/prototype", "pages/other", options).ok, "recheck exact destination")
  check(wm.moveFolder("skills/prototype", "pages/renamed", options).ok, "Pages rename")
  check(!io.fileExists(root + "/skills/prototype") && io.fileExists(root + "/pages/renamed/references/demo.sh.md"), "Pages cleanup and nested scripts")
  check(call("inspect", { path: "pages/renamed/skill.md" }).meta.skill_files.every(f => f.path.startsWith("pages/renamed/")), "Pages resource mappings")
  check(WikiStudio.gitSelections(root, host)[0].destination === "pages", "Git parent follows Pages rename")
  io.mkdir(root + "/mixed")
  io.mkdir(root + "/ordinary")
  io.writeFileString(root + "/ordinary/page.md", "[[skills/two/skill.md]]")
  var items = ["pages/renamed", "skills/two", "ordinary", "extra.md"]
  var selection = wm.previewSelection(items, "mixed", options)
  check(selection.ok && selection.skills === 2 && selection.resources === 2, JSON.stringify(selection))
  options.expectedRevision = selection.revision
  check(wm.moveSelection(items, "mixed", options).ok, "mixed move")
  check(io.fileExists(root + "/mixed/extra.md") && wm.read("mixed/ordinary/page.md").raw.includes("[[mixed/two/skill.md]]"), "ordinary items moved together")
  check(io.fileExists(root + "/skills/two/notes.md") && !io.fileExists(root + "/pages/renamed"), "retain other content")
  check(call("inspect", { path: "dependent.md" }).meta.depends_on[0] === "wiki:mixed/two/skill.md", "updated prerequisite")
  check(WikiStudio.gitSelections(root, host)[0].destination === "mixed", "selection Git destination")
  check(call("export", { format: "markdown", paths: ["mixed/renamed/skill.md", "mixed/two/skill.md"], output: dir + "/pages.zip" }).count === 2, "export after Pages moves")
  check(!wm.previewFolder("mixed/ordinary", "elsewhere", options).ok, "reject Git changes on ordinary folders")
  check(wm.previewFolder("mixed/ordinary", "elsewhere").operation === "move", "ordinary folder still recursive")
  check(!wm.previewSelection(["mixed/two"], "", options).ok, "root cannot become a Git layout")
  var atRoot = wm.previewSelection(["mixed/two"], "")
  check(atRoot.ok && atRoot.skillDestination === "" && atRoot.entries[0].to === "two/skill.md", "root destination")
  check(wm.moveSelection(["mixed/two"], "", { expectedRevision: atRoot.revision }).ok && io.fileExists(root + "/two/skill.md"), "root move")
  io.writeFileString(root + "/mixed/ordinary/skill.md", "# An ordinary Markdown page")
  check(wm.previewFolder("mixed/ordinary", "elsewhere").operation === "move", "filename alone does not identify a skill")

  // Ancestor renames and deletions keep their recursive scope and account for nested skills.
  var partial = wm.previewFolder("mixed/renamed/references", "scripts")
  check(!partial.ok && partial.error.includes("complete skill folder"), "protect resource-only rename " + JSON.stringify(partial))
  check(!wm.previewSelection(["mixed/renamed/references"], null).ok, "protect resource-only delete")
  var collection = wm.previewFolder("mixed", "archive")
  check(collection.ok && collection.affectedSkills.length === 1 && collection.affectedSkills[0].resources === 2, JSON.stringify(collection))
  check(collection.skillParents[0].from === "mixed" && !collection.gitDestinations.length, "parent updates are opt-in")
  var nested = { name: "Nested", repository: repo, ref: "refs/tags/v3", folder: "tools", destination: "mixed/tools/dev", preserveHierarchy: true }
  var similar = Object.assign({}, nested, { name: "Similar", destination: "mixed-other" })
  var stay = Object.assign({}, nested, { name: "Stay" })
  ;[nested, similar, stay].forEach(item => WikiStudio.changeGitSelection(root, null, item, host))
  var redirect = { gitConfig: host, updateGitDestinations: ["Nested", "Engineering"] }
  var original = io.readFileString(registry)
  var parentPlan = wm.previewFolder("mixed", "archive", redirect)
  check(parentPlan.ok && parentPlan.gitDestinations[0].to === "archive" &&
    parentPlan.gitDestinations[1].to === "archive/tools/dev" && io.readFileString(registry) === original, "exact and nested preview")
  check(!wm.previewFolder("mixed", "archive", { gitConfig: host, updateGitDestinations: ["Similar"] }).ok, "segment boundaries")
  check(!wm.previewFolder("mixed", "archive", { gitConfig: { studiogitrepositories: [] }, updateGitDestinations: ["Nested"] }).ok, "repository allowlist")
  check(!wm.previewFolder("mixed", null, redirect).ok, "deletes cannot retarget selections")
  redirect.expectedRevision = parentPlan.revision
  check(!wm.moveFolder("mixed", "archive", { expectedRevision: parentPlan.revision }).ok, "cannot drop reviewed changes")
  check(!wm.moveFolder("mixed", "other", redirect).ok, "cannot change reviewed parent destination")
  var changed = Object.assign({}, nested, { ref: "refs/tags/v4" })
  WikiStudio.changeGitSelection(root, nested, changed, host)
  check(!wm.moveFolder("mixed", "archive", redirect).ok && !io.fileExists(root + "/archive"), "stale registry blocks parent move")
  redirect.expectedRevision = wm.previewFolder("mixed", "archive", redirect).revision
  check(wm.moveFolder("mixed", "archive", redirect).ok, "rename parent collection")
  function savedByName(name) {
    return WikiStudio.gitSelections(root, host).find(item => item.name === name)
  }
  check(savedByName("Engineering").destination === "archive" && savedByName("Nested").destination === "archive/tools/dev" &&
    savedByName("Nested").ref === changed.ref && savedByName("Nested").preserveHierarchy, "preserve branch, hierarchy and subpath")
  check(savedByName("Stay").destination === stay.destination && savedByName("Similar").destination === similar.destination, "unselected destinations preserved")
  var archived = "archive/renamed/skill.md"
  check(call("inspect", { path: archived }).meta.skill_files.every(f => f.path.startsWith("archive/renamed/")), "parent rename resource mappings")
  var logic = wm.read("archive/renamed/LOGIC.md").raw
  check(logic.includes("(SKILL.md)") && logic.includes("(references/demo.sh)"), "portable links after parent rename: " + logic)
  check(call("export", { format: "markdown", paths: [archived], output: dir + "/archive.zip" }).count === 1, "export after collection rename")
  io.writeFileString(root + "/user.md", "---\ntype: skill\nname: reader\ndepends_on: [wiki:" + archived + "]\n---\nUse $wiki:" + archived)
  var deletion = wm.previewFolder("archive/renamed", null)
  check(deletion.operation === "delete" && deletion.affectedSkills[0].path === archived && deletion.affectedSkills[0].to === null, "review skill deletion")
  check(deletion.incomingLinks.some(link => link.path === "user.md"), "report skill dependencies on delete")
  check(wm.deleteFolder("archive/renamed", { expectedRevision: deletion.revision, confirmation: "archive/renamed" }).ok, "delete full skill")
  check(!io.fileExists(root + "/archive/renamed") && io.readFileString(root + "/user.md").includes(archived), "leave incoming links on delete")
  // Marked parent folders move independently even when the target is the wiki root.
  io.mkdir(root + "/source/alpha/a")
  io.mkdir(root + "/source/beta/b")
  io.writeFileString(root + "/source/alpha/a/skill.md", "---\ntype: skill\nname: a\n---\nAlpha")
  io.writeFileString(root + "/source/beta/b/skill.md", "---\ntype: skill\nname: b\n---\nBeta")
  var one = Object.assign({}, nested, { name: "One", destination: "source/alpha" })
  var second = Object.assign({}, nested, { name: "Second", destination: "source/beta/team" })
  ;[one, second].forEach(item => WikiStudio.changeGitSelection(root, null, item, host))
  var marked = ["source/alpha", "source/beta"]
  var multiple = { gitConfig: host, updateGitDestinations: ["One", "Second"] }
  var planned = wm.previewSelection(marked, "", multiple)
  check(planned.ok && planned.skillParents.length === 2 && planned.gitDestinations[1].to === "beta/team", JSON.stringify(planned))
  multiple.expectedRevision = planned.revision
  check(wm.moveSelection(marked, "", multiple).ok && savedByName("One").destination === "alpha" &&
    savedByName("Second").destination === "beta/team", "batch parent remapping")

  // One review can preserve a parent subtree and redirect a separate individual skill.
  io.mkdir(root + "/target")
  var combined = ["alpha", "beta/b"]
  var mixedPlan = wm.previewSelection(combined, "target", multiple)
  check(mixedPlan.ok && mixedPlan.skills === 2 && mixedPlan.skillParents.length === 1 &&
    mixedPlan.gitDestinations[0].to === "target/alpha" && mixedPlan.gitDestinations[1].to === "target", JSON.stringify(mixedPlan))
  multiple.expectedRevision = mixedPlan.revision
  check(wm.moveSelection(combined, "target", multiple).ok && savedByName("One").destination === "target/alpha" &&
    savedByName("Second").destination === "target", "combined parent and direct skill move")
  var unchanged = io.readFileString(registry)
  var keep = wm.previewFolder("target", "final")
  check(keep.ok && wm.moveFolder("target", "final", { expectedRevision: keep.revision }).ok &&
    io.readFileString(registry) === unchanged, "parent rename without opt-in preserves registry bytes")
  print("PASS " + count + " skill move checks")
} finally {
  wm.close()
  io.rm(dir)
}
