// Run ordinary executor steps with a scripted provider. No answer key,
// provider credentials or real application client is loaded in this process.
load("mini-a.js")
loadLib(__miniAPath("js/core/mini-a-eval.js"))
var root = getEnv("FIXTURE_ROOT")
var goals = JSON.parse(getEnv("FIXTURE_GOALS"))

// Extract only data visible to the executor, including the Markdown fallback.
function reply(prompt, goal, stats) {
  stats.calls++
  stats.bytes += af.fromString2Bytes(prompt).length
  if (goal.followup && stats.calls === 2) {
    stats.readVerifiedPassage = prompt.includes("Only when the ledger is unlocked.")
    return { action: "final", answer: stats.readVerifiedPassage ? "Source excerpt recovered" : "unknown" }
  }
  var unified = /BEGIN_UNTRUSTED_WIKI_ANSWER\s+([^\n]+)\s+END_UNTRUSTED_WIKI_ANSWER/.exec(prompt)
  if (unified) {
    stats.guided++
    var knowledge = JSON.parse(unified[1])
    if (goal.recordEvidence === true) stats.packet = knowledge
    stats.followupOffered = prompt.includes("use the read-only wiki answer operation")
    if (goal.followup && stats.followupOffered) {
      return { action: "wiki", params: { operation: "answer", query: goal.text, wiki: "primary",
        ontologyLookup: { name: "ledger sync", page: "Guide.md" } } }
    }
    return { action: "final", answer: knowledge.answer }
  }
  var block = /BEGIN_UNTRUSTED_DISCOVERY\s+([^\n]+)\s+END_UNTRUSTED_DISCOVERY/.exec(prompt)
  var rows = []
  if (block) {
    rows = JSON.parse(block[1]).documented
    stats.guided++
  } else if (stats.calls === 1) {
    return { action: "wiki", params: { op: "search", query: goal.subject, forceScan: true } }
  } else if (stats.calls === 2) {
    var page = /discovery-[a-f0-9]{20}\.md/.exec(prompt)
    if (page) return { action: "wiki", params: { op: "read", path: page[0] } }
  } else {
    var pattern = /\/ ([\w-]+) (\w+) ([\w-]+) \(\[source\]\(#e([a-f0-9]{64})\)/g
    var m
    while ((m = pattern.exec(prompt))) rows.push(m.slice(1))
  }
  var answers = rows.filter(r => r[0] === goal.subject && r[1] === goal.relation)
  return { action: "final", answer: answers.length === 1 ? answers[0][2] + " [" + answers[0][3] + "]" : "unknown" }
}

// Preserve MiniAEval initialization, real prompt building, tool dispatch,
// retrieval and finalization. Replace only the chat transport.
goals.forEach(function(goal, index) {
  var stats = { calls: 0, bytes: 0, guided: 0 }
  var evaluator = new MiniAEval({ agentFactory: function() {
    var agent = new MiniA()
    var init = agent.init
    agent.fnI = function() {}
    agent.init = function(args) {
      var result = init.call(agent, args)
      agent._use_lc = false
      agent.llm.promptJSONWithStats = agent.llm.promptWithStats = function(prompt) {
        return { response: reply(String(prompt), goal, stats), stats: {} }
      }
      return result
    }
    return agent
  } })
  var start = now()
  var result = evaluator.runScenario({ goal: goal.text }, {
    model: stringify({ type: "openai", model: "fixture", key: "fixture", url: "http://127.0.0.1:1" }),
    debug: true, usejsonschema: "off", usejsontool: true, raw: true, maxsteps: 3, usememory: false, useshell: false,
    usewiki: true, wikiaccess: "ro", wikiroot: root, usedecide: false, usestream: false,
    wikiunifiedretrieval: goal.integrated, wikiontology: goal.integrated, usewikigraph: goal.graph === true,
    useutils: goal.followup === true || goal.wikiDenied === true,
    utilsallow: goal.followup || goal.wikiDenied ? ["wiki"] : __, utilsdeny: goal.wikiDenied ? ["wiki"] : __,
    usetools: false, homedir: root, outfile: root + "/../out" + index + ".txt"
  })
  stats.ms = now() - start
  stats.answer = result.answer
  if (result.error) throw new Error(result.error)
  print("RESULT " + JSON.stringify(stats))
})
