// Exercise the real WikiMan menu with the temporary profile from wikiDiscoveryReview.py.
global.__mini_a_wikiman_lib_mode = true
load("mini-a-wikiman.js")
var args = { wikiroot: getEnv("REVIEW_ROOT"), wikiaccess: "rw" }
var picks = ["one ·", "Tentative relationships", "5", "I agree", "No", "I disagree", "Yes"]
var replies = ["terminal", "not submitted", "terminal", "checked"]
var lines = []
var manager = new MiniAWikiMan(args, {
  print: value => lines.push(value),
  ask: () => replies.shift(),
  choose: function(prompt, choices) {
    var label = picks.shift()
    var index = choices.findIndex(c => c.includes(label))
    if (index < 0) throw new Error(JSON.stringify([prompt, choices, label]))
    return index
  }
})
manager.runOperation("discovery.guided", false)
if (picks.length || replies.length || !lines.includes("Decision saved.")) throw new Error(JSON.stringify(lines))

// A read-only operator can inspect evidence without acquiring any write capability.
var reader = new MiniAWikiOps(Object.assign({}, args, { wikiaccess: "ro" }))
var page = reader.execute(reader.spec("discovery.guided", { runId: "one", category: "Reviewed" }))
if (!page.ok || page.item.actions.length) throw new Error(JSON.stringify(page))
var runner = manager.runner()
var query = runner.execute(runner.spec("discovery.history", { runId: "one" }))
if (query.feedback.length !== 2 || query.feedback[1].decision !== "disagree") throw new Error("Unconfirmed submission")
var spec = runner.spec("discovery.feedback", { runId: "one", claim: page.item.claim, revision: query.revision,
  decision: "agree", reviewer: "editor" })
if (runner.execute(spec).ok || reader.execute(spec, { confirm: true }).ok) throw new Error("Missing mutation gate")
print("WikiMan review passed")
