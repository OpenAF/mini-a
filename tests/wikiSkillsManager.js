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

  // Select all installed and all new skills, then decline or accept a single confirmation.
  answers = [1, "*", "*", 0]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 0, "Cancelled import")
  answers = [1, "*", "*", 1]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 2, "Batch import")
  answers = [1, "*"]
  manager.skillImport()
  check(manager.skillRequest("summary").count === 2, "Identical import")
  manager.ui.choose = nextAnswer
  answers = ["", "*", 0, output]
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
  print("PASS WikiMan skill selection, cancellation, round trip and guided creation")
} finally {
  io.rm(home)
}
