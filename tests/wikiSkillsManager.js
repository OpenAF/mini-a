// Drive the real WikiMan prompts against an isolated skill directory and writable wiki.
global.__mini_a_wikiman_lib_mode = true
load("js/session/mini-a-wikiman.js")
var home = String(java.nio.file.Files.createTempDirectory("mini-a-wikiman-skills-").toFile().getCanonicalPath())
var root = home + "/wiki"
var local = home + "/local"
var output = home + "/selected.zip"
var answers = []
var screens = []

// Fail immediately if a cancel path asks for more input or a batch prompts per new skill.
function nextAnswer(prompt) {
  if (!answers.length) throw new Error("Unexpected prompt " + prompt + " after " + JSON.stringify(screens.slice(-1)))
  return answers.shift()
}

var manager = new MiniAWikiMan({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: false,
  wikilocalskillroots: [local] }, {
  choose: nextAnswer,
  ask: nextAnswer,
  print: function(value) { screens.push(value) }
})

function check(condition, message) {
  if (!condition || answers.length) throw new Error(message + " " + JSON.stringify(screens.slice(-1)))
}

try {
  io.mkdir(root)
  io.mkdir(local)
  ;["one", "two"].forEach(function(name) {
    io.mkdir(local + "/" + name)
    io.writeFileString(local + "/" + name + "/SKILL.md", "---\nname: " + name + "\n---\nRead @demo.sh")
    io.writeFileString(local + "/" + name + "/demo.sh", "exit 1")
  })

  // A label-returning adapter must not change the meaning of the selected operation.
  manager.ui.choose = function(prompt, labels) {
    var index = nextAnswer(prompt)
    return index === null ? null : labels[index]
  }
  answers = [null]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 0, "Cancelled source picker")

  // Accept the first layout for a fresh import and for an explicitly flat selection.
  answers = ["skills", 0]
  check(manager.skillDestination().preserveHierarchy, "Preserve by default")
  answers = ["skills", 0]
  check(!manager.skillDestination({ preserveHierarchy: false }).preserveHierarchy, "Keep saved flat layout")

  // Select all installed and all new skills, then decline or accept a single confirmation.
  answers = [1, "*", "team/engineering", 0, "*", 0]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 0, "Cancelled import")
  answers = [1, "*", "team/engineering", 0, "*", 1]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 2, "Batch import")
  answers = [1, "*", "team/engineering", 0]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 2, "Identical import")
  manager.ui.choose = nextAnswer
  answers = ["", 0, "*", "teams/review", 0]
  manager.skillMove()
  check(manager.skillRequest("list", { folder: "team/engineering" }).total === 2, "Cancelled move")
  answers = ["", 0, "1,2", "teams/review", 1]
  manager.skillMove()
  check(manager.skillRequest("list", { folder: "teams/review" }).total === 2, "Batch move")
  check(io.fileExists(root + "/teams/review/one/demo.sh.md"), "Moved supporting page")
  answers = ["", 0, "*", 0, output]
  manager.skillExport()
  var review = manager.skillRequest("importPreview", { source: output })
  check(review.items.length === 2 && review.items.every(item => item.status === "identical"), "Batch export")

  // Back from a draft and explicitly save another.
  answers = ["three", "", "Check three", "", "", 4]
  manager.skillEdit()
  check(manager.skillRequest("summary").count === 2, "Back")
  answers = ["three", "", "Check three", "", "", 1, "Verify {{args}}", 1]
  manager.skillEdit()
  check(manager.skillRequest("summary").count === 3 && !manager.history.length, "Save and history")

  // Approval stores a revision. Cancelling leaves the review log empty.
  answers = [0, "devices", "skills/three/skill.md", 0, 0, 3]
  manager.skillGuides()
  check(!manager.skillRequest("guides").items.length, "Cancelled preview")
  answers = [0, "devices", "skills/three/skill.md", 0, 0, 1, "review", "Reviewer", 1]
  manager.skillGuides()
  check(manager.skillRequest("guides").items[0].status === "approved", "Reviewed guide")

  // The Pages folder operation must use the same reviewed changes as the Skills menu.
  var repo = "https://git.example.test/team/docs.git"
  manager.args.studiogitrepositories = [repo]
  manager.skillRequest("saveGitSelection", { name: "Team", git: { repository: repo, ref: "main", folder: "src" } }, true)
  answers = ["teams/review/one", "teams/release/one", 1, "1", 0]
  manager.runOperation("wiki.folderMove", false)
  check(io.fileExists(root + "/teams/review/one/skill.md") && !manager.skillRequest("gitSelections").items[0].destination, "Cancel Pages move")
  answers = ["teams/review/one", "teams/release/one", 1, "1", 1]
  manager.runOperation("wiki.folderMove", false)
  check(!io.fileExists(root + "/teams/review/one") && io.fileExists(root + "/teams/release/one/demo.sh.md"), "Pages skill move")
  check(manager.skillRequest("gitSelections").items[0].destination === "teams/release", "Pages Git destination")
  // Moving the whole parent includes the nested destination and keeps cancellation read-only.
  answers = ["teams", "staff", 1, "*", 0]
  manager.runOperation("wiki.folderMove", false)
  check(io.fileExists(root + "/teams/release/one/skill.md") && manager.skillRequest("gitSelections").items[0].destination === "teams/release", "Cancelled collection rename")
  answers = ["teams", "staff", 1, "*", 1]
  manager.runOperation("wiki.folderMove", false)
  check(io.fileExists(root + "/staff/release/one/demo.sh.md") && manager.skillRequest("gitSelections").items[0].destination === "staff/release", "WikiMan collection destination")
  print("PASS WikiMan skill selection, cancellation, round trip and guided creation")
} finally {
  io.rm(home)
}
