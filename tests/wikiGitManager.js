// The Python Git fixture supplies two commits, a tag and an uncommitted skill.
global.__mini_a_wikiman_lib_mode = true
load("js/session/mini-a-wikiman.js")
var root = getEnv("GIT_IMPORT_WIKI")
var checkout = getEnv("GIT_IMPORT_CHECKOUT")
if (!isString(root) || !isString(checkout)) throw new Error("Run python3 tests/wikiGitImports.py --manager-only")
io.mkdir(root)
var answers = []
var screens = []

// Match display labels so the test exercises the real adapter and menu routing.
function next(prompt) {
  if (!answers.length) throw new Error("Unexpected prompt " + prompt)
  return answers.shift()
}

var manager = new MiniAWikiMan({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: false,
  STUDIO_GIT_REPOSITORIES: getEnv("GIT_IMPORT_REPOSITORIES"), ingestmode: "raw", fileallow: [root, checkout] }, {
  choose: function(prompt, labels) {
    var answer = next(prompt)
    var label = labels.find(item => item.endsWith(" " + answer))
    if (!label) throw new Error("Missing " + answer + " in " + labels.join(", "))
    return label
  },
  ask: next,
  print: value => screens.push(value)
})

// Two disjoint trees exercise the real preview, confirmation and apply paths.
if (getEnv("GIT_BATCH")) {
  var repo = "https://git.example.test/team/sample.git"
  if (getEnv("GIT_BATCH") === "seed") {
    ;["alpha", "beta"].forEach(function(name) {
      answers = ["Git repository", repo, "refs/heads/main", name, "Save named selection", name, "Use selection", name, "source", "preserve", "Yes", "Yes"]
      manager.runOperation("ingest.run", false)
      answers = ["Git repository", "Ignore non-skill folders", "Saved · " + name, "Set skill destination", "team/" + name,
        name === "alpha" ? "Preserve source hierarchy" : "Flatten hierarchy", "Yes", "Use selection", "*", "Yes"]
      manager.skillImport()
    })
  } else {
    var selection = ["Git repository", "Check all for updates", "Review selected changes", "1,2"]
    var skills = ["Git repository", "Ignore non-skill folders", "Check all for updates", "Review selected changes", "*", "*", "Replace", "*", "Replace"]
    answers = skills.concat("No")
    manager.skillImport()
    if (answers.length || io.readFileString(root + "/curated/alpha/skill.md").includes("Updated")) throw new Error("Unconfirmed skill import")
    answers = skills.concat("Yes")
    manager.skillImport()
    if (answers.length) throw new Error("Incomplete skill review")
    answers = selection.concat("alpha", "source", "preserve", "beta", "source", "preserve", "Yes")
    manager.runOperation("ingest.run", false)
    if (answers.length) throw new Error("Incomplete content review")
  }
  ;["alpha", "beta"].forEach(function(name) {
    var expected = getEnv("GIT_BATCH") === "seed" ? "Initial" : "Updated"
    var destination = "/team/" + name + "/"
    var current = expected === "Updated" ? "/curated/" : destination
    var paths = ["/" + name + "/intro.md", current + name + "/skill.md", current + name + "/example.py.md"]
    if (expected === "Updated") paths.push((name === "alpha" ? "/curated/group/" : destination) + name + "-new/skill.md")
    paths.forEach(function(path) {
      if (!io.fileExists(root + path) || !io.readFileString(root + path).includes(expected)) {
        throw new Error("Expected " + expected + " at " + path + " " + JSON.stringify(screens.slice(-5)))
      }
    })
  })
  // Both replacements follow the move. Only alpha redirects new skills to the new parent.
  if (getEnv("GIT_BATCH") === "seed") {
    answers = ["", "All folders", "*", "curated", "Yes", "1", "No"]
    manager.skillMove()
    if (answers.length || manager.skillRequest("gitSelections").items[0].destination !== "team/alpha") throw new Error("Unconfirmed destination change")
    answers = ["", "All folders", "*", "curated", "Yes", "1", "Yes"]
    manager.skillMove()
    if (answers.length || !io.fileExists(root + "/curated/beta/example.py.md")) throw new Error("Batch move failed")
    // The second content ingestion created a section index for alpha. Only beta is empty.
    if (!io.fileExists(root + "/team/alpha/alpha/index.md") || io.fileExists(root + "/team/beta/beta")) throw new Error("Incorrect source cleanup")
    var saved = manager.skillRequest("gitSelections").items
    if (saved[0].destination !== "curated" || !saved[0].preserveHierarchy || saved[1].destination !== "team/beta") throw new Error("Expected only alpha to change destination")
  }
  print("PASS WikiMan Git batch " + getEnv("GIT_BATCH"))
  exit(0)
}

// A fresh WikiMan process must see the selection and receipt created through Studio.
if (getEnv("GIT_IMPORT_REVIEW") === "true") {
  answers = ["Git repository", "Saved · Tagged skills", "Check for updates", "Back"]
  try {
    manager.skillImport()
  } catch (error) {
    if (error.message !== "cancelled") throw error
  }
  if (answers.length || !screens.includes("modified skill · tagged-sample") || !screens.includes("modified file · example.py")) {
    throw new Error("Missing cross-interface update review " + JSON.stringify(screens))
  }
  answers = ["Check all for updates", "Check failed · Bad ref", "Changed · 1 file, 1 skill · Tagged skills", "Back to results",
    "Changed · 1 file, 1 skill · Tagged skills", "Use selection"]
  var skill = manager.gitSelection("skills")
  answers = ["Check all for updates", "Changed · 2 files · Docs", "Use selection"]
  var docs = manager.gitSelection("content")
  if (answers.length || !skill.commit || docs.commit !== skill.commit || docs.folder !== "docs" || skill.folder !== "collection/sample") {
    throw new Error("Missing checked selection or commit")
  }
  print("PASS WikiMan reviewed changed selections from both overviews despite a failed ref")
  exit(0)
}

// The tag is older than both the default branch and the working checkout.
var repository = "https://git.example.test/team/sample.git"
var tag = [repository, "refs/tags/release"]
answers = ["Git repository"].concat(tag, "docs", "Save named selection", "Release docs", "Check for updates", "Use selection", "selected", "source", "preserve", "Yes", "Yes")
manager.runOperation("ingest.run", false)
if (answers.length || !io.fileExists(root + "/selected/intro.md") || !io.readFileString(root + "/selected/intro.md").includes("Tagged document")) {
  throw new Error("Tagged content import failed: " + JSON.stringify(screens.slice(-2)))
}
answers = ["Git repository", repository, "refs/heads/main", "collection/sample", "Save named selection", "Team skills", "Use selection", "*", "Yes"]
manager.skillImport()
answers = ["Local directory / checkout", checkout + "/collection/sample", "skills", "Flatten hierarchy", "*", "Yes"]
manager.skillImport()
var names = manager.skillRequest("list", {}).items.map(item => item.name).sort()
if (answers.length || names.join(",") !== "branch-sample,working-sample") throw new Error("Wrong imported skills: " + names)
// Reopen a named branch selection. Checking should leave the import and receipt untouched.
answers = ["Git repository", "Saved · Team skills", "Check for updates", "Back"]
try {
  manager.skillImport()
} catch (error) {
  if (error.message !== "cancelled") throw error
}
if (answers.length || !screens.includes("No upstream changes")) throw new Error("Missing skill update baseline")
answers = ["Check all for updates", "Up to date · 0 files · Release docs", "Use selection"]
if (manager.gitSelection("content").folder !== "docs" || answers.length) throw new Error("Missing unchanged selection")
var prior = WikiStudio.gitContentUpdates(root, manager.args, { repository: repository, ref: "refs/tags/release", folder: "docs" })
if (!prior.previous || prior.files.length) throw new Error("Missing content update baseline " + JSON.stringify(prior))
answers = ["Git repository", repository, "refs/tags/release", "Back"]
try {
  manager.skillImport()
  throw new Error("Folder cancellation submitted a request")
} catch (error) {
  if (error.message !== "cancelled" || answers.length) throw error
}
print("PASS WikiMan Git content, Git skills, local checkout skills and folder cancellation")

// Manage a saved content selection, including cancelled edits and deletes.
answers = ["Saved · Release docs", "Rename selection", "Docs renamed", "Use selection"]
manager.gitSelection("content")
answers = ["Saved · Docs renamed", "Edit selection", repository, "refs/heads/main", "collection/sample", "No", "Use selection"]
if (manager.gitSelection("content").folder !== "docs") throw new Error("Cancelled edit changed the selection")
var mirror = "https://git.example.test/team/mirror.git"
answers = ["Saved · Docs renamed", "Edit selection", mirror, "refs/heads/main", "collection/sample", "Yes", "Use selection"]
var edited = manager.gitSelection("content")
if (edited.repository !== mirror || edited.folder !== "collection/sample" || edited.ref !== "refs/heads/main") throw new Error("Failed to edit the selection")
answers = ["Saved · Docs renamed", "Delete selection", "No", "Delete selection", "Yes", "Saved · Team skills", "Use selection"]
manager.gitSelection("skills")
if (answers.length || WikiStudio.gitSelections(root, manager.args).some(item => item.name === "Docs renamed")) throw new Error("Failed to delete the selection")
var after = WikiStudio.gitContentUpdates(root, manager.args, { repository: repository, ref: "refs/tags/release", folder: "docs" })
if (after.previous !== prior.previous || after.files.length || !io.fileExists(root + "/selected/intro.md")) throw new Error("Selection changes affected the import")
print("PASS WikiMan edited, renamed and deleted selections and preserved import history")
