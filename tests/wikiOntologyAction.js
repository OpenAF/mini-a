// The built-in wiki_ontology action stays apart from graph, and every edit needs a person.
load("mini-a.js")
load("js/wiki/mini-a-wikiops.js")

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-action").toFile().getCanonicalPath())
var checks = 0

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 1500))
  checks++
}

// Run the ordinary executor with scripted replies and keep every prompt it sends.
function session(replies, extra, confirm) {
  var agent = new MiniA()
  var out = { prompts: [], asked: [], agent: agent }
  var init = agent.init
  agent.fnI = function() {}
  if (isDef(confirm)) agent.setConfirmFn(function(label, choices) {
    out.asked.push(label)
    return choices.indexOf(confirm)
  })
  agent.init = function(args) {
    var result = init.call(agent, args)
    agent._use_lc = false
    agent.llm.promptJSONWithStats = agent.llm.promptWithStats = function(prompt) {
      out.prompts.push(String(prompt))
      var next = replies[out.prompts.length - 1]
      if (isFunction(next)) next = next(String(prompt))
      return { response: next || { action: "final", answer: "done" }, stats: {} }
    }
    return result
  }
  out.answer = agent.start(merge({ goal: "Inspect the wiki", model: stringify({ type: "openai", model: "fixture", key: "fixture", url: "http://127.0.0.1:1" }),
    usejsonschema: "off", usejsontool: true, raw: true, maxsteps: 6, usememory: false, useshell: false, usewiki: true, wikiaccess: "rw",
    wikiroot: root, wikiontology: true, usedecide: false, usestream: false, usetools: false, homedir: root }, extra))
  out.system = String(agent._systemInst)
  return out
}

function act(params) {
  return { action: "wiki_ontology", thought: "look", params: params }
}

function store() {
  var file = root + "/.mini-a-wiki-state/ontology-edits.json"
  return io.fileExists(file) ? io.readFileString(file) : ""
}

try {
  io.writeFileString(root + "/Systems.md", "# Systems\n\n| Service | Description | Depends on |\n|---|---|---|\n| Billing | Sends invoices. | Ledger |\n| Ledger | Keeps balances. | |\n\nAtlas requires Token\n")
  var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true })
  ;["wiki.reindex", "ontology.reconcile"].forEach(name => expect(ops.execute(ops.spec(name, {}), { confirm: true }).ok, name))

  // With both layers on, the prompt says which one answers which question. No lookup name is shared.
  var both = session([act({ op: "describe", name: "Billing" }), act({ op: "links", name: "Billing" }), act({ op: "connect", name: "Billing", to: "Ledger" }),
    act({ op: "neighbors", name: "Billing" }), act({ op: "describe", name: "Missing.md" })], { usewikigraph: true })
  expect(both.system.includes("| graph | wiki_ontology"), both.system.slice(0, 1500))
  expect(both.system.includes("Their ids are not interchangeable") && both.system.includes("|edit|refresh"), "routing")
  var usage = /• "wiki_ontology" - .*?"op":"([^"]+)"/.exec(both.system)[1].split("|")
  var graph = /• "graph" - .*?"op":"([^"]+)"/.exec(both.system)[1].split("|")
  expect(!usage.some(op => graph.includes(op)), [usage, graph])
  ;[["describe", "Sends invoices."], ["links", "requires"], ["connect", "status: found"], ["links", "requires"], ["describe", "names, not page paths"]].forEach(function(row, index) {
    var observed = both.prompts[index + 1].split("[OBS " + (index + 1) + "]").pop()
    expect(observed.includes("(wiki_ontology/" + row[0] + ")") && observed.includes(row[1]) && !/operation: (neighbors|path)/.test(observed), [row, observed])
  })

  // Without the ontology or write access, the prompt does not offer what would be refused.
  var off = session([act({ op: "describe", name: "Billing" })], { wikiontology: false })
  expect(!off.system.includes("wiki_ontology") && off.prompts[1].includes("unknown action"), off.prompts[1])
  var plain = session([], {})
  expect(plain.system.includes("wiki_ontology") && !plain.system.includes("\"graph\""), "graph is off")
  var readonly = session([act({ op: "edit", decision: "add" })], { wikiaccess: "ro" }, "Allow once")
  expect(!readonly.system.includes("|edit|refresh") && readonly.prompts[1].includes("wiki_read_only") && !readonly.asked.length, readonly.prompts[1])

  // An edit is saved only after a person allows that exact change.
  var args = { usewiki: true, wikiaccess: "rw" }
  var agent = plain.agent
  var answer = 0
  var asked = []
  var facts = agent._ontologyAction({ op: "facts" }, args)
  expect(facts.ok && facts.snapshot && facts.facts.every(f => f.id && f.subject && f.predicate), facts)
  var edit = { op: "edit", decision: "add", snapshot: facts.snapshot, subject: "Billing", predicate: "requires", object: "Ana", note: "Asked by the team" }
  if (java.lang.System.console() === null) expect(agent._ontologyAction(edit, args).error === "approval_denied", "nobody to ask")
  agent.setConfirmFn(function(label) { asked.push(label); return answer })
  expect(agent._ontologyAction(edit, args).error === "approval_denied" && asked.length === 1 && !store(), [asked, store()])
  expect(asked[0].includes("Billing requires Ana") && asked[0].includes("Asked by the team"), asked)
  answer = 1
  var saved = agent._ontologyAction(Object.assign({ author: "Someone else", confirm: true }, edit), args)
  expect(saved.ok && store().includes("approved by user") && !store().includes("Someone else"), [saved, store()])

  // The new fact belongs to the entry that the page describes. It does not start a second one.
  var billing = agent._ontologyAction({ op: "links", name: "Billing" }, args)
  expect(asked[1].includes("(Systems.md)") && billing.entry && billing.links.some(l => l.node.label === "Ana") && billing.links.some(l => l.node.label === "Ledger"), [asked, billing])

  // A new relation is declared first and then used, each with its own approval.
  ;[["ownedBy", "declaredAs", "predicate"], ["Billing", "ownedBy", "Ana"]].forEach(function(row) {
    var next = { op: "edit", decision: "add", snapshot: agent._ontologyAction({ op: "facts" }, args).snapshot, subject: row[0], predicate: row[1], object: row[2], note: "New" }
    var stored = agent._ontologyAction(next, args)
    expect(stored.ok, [row, stored])
  })
  expect(asked.length === 4, asked)

  // Anything that cannot be saved is refused before anyone is asked.
  var before = asked.length
  var current = agent._ontologyAction({ op: "facts" }, args).snapshot
  ;[[{}, "revision_conflict"], [{ wiki: "team" }, "wiki_read_only"], [{ note: "" }, "invalid_attribution"],
    [{ predicate: "madeUp", snapshot: current }, "unknown_predicate"], [{ object: "Two words", snapshot: current }, "invalid_relationship"], [{ decision: "rollback" }, "invalid_decision"]].forEach(row =>
    expect(agent._ontologyAction(Object.assign({}, edit, row[0]), args).error === row[1], row))
  expect(asked.length === before, asked)

  // The prompt shows the statement behind an id, also when it contains a word like token.
  var token = agent._ontologyAction({ op: "facts", subject: "Atlas", predicate: "requires" }, args)
  expect(token.facts.length === 1 && token.facts[0].page === "Systems.md", token)
  expect(agent._ontologyAction({ op: "edit", decision: "reject", snapshot: token.snapshot, id: token.facts[0].id, note: "Wrong" }, args).ok, token)
  expect(asked[asked.length - 1].includes("Now: Atlas requires Token"), asked)

  // A page written in the session is visible after a refresh.
  io.writeFileString(root + "/More.md", "# More\n\n| Service | Description |\n|---|---|\n| Mailer | Sends mail. |\n")
  agent._wikiManager.reindex()
  expect(agent._ontologyAction({ op: "refresh" }, args).ok, "refresh")
  expect(agent._ontologyAction({ op: "describe", name: "Mailer" }, args).entry.label === "Mailer", "refreshed")

  // A name that two pages describe is never guessed.
  io.writeFileString(root + "/Hosts.md", "# Hosts\n\n| Host | Description |\n|---|---|\n| Mailer | Runs mail. |\n")
  agent._wikiManager.reindex()
  expect(agent._ontologyAction({ op: "refresh" }, args).ok, "refresh hosts")
  var twice = { op: "edit", decision: "add", snapshot: agent._ontologyAction({ op: "facts" }, args).snapshot, subject: "Mailer", predicate: "requires", object: "Ledger", note: "Two entries" }
  before = asked.length
  var unclear = agent._ontologyAction(twice, args)
  expect(unclear.error === "ambiguous_name" && unclear.pages.length === 2 && asked.length === before, unclear)
  expect(agent._ontologyAction(Object.assign({ subjectPage: "Hosts.md" }, twice), args).ok, "chosen page")

  // The utility tool, the policy and the review gate follow the same rules.
  expect(MiniA._utilityEvidenceRead("wiki_ontology", { operation: "connect" }) && !MiniA._utilityEvidenceRead("wiki_ontology", { operation: "edit" }), "reads")
  expect(agent._policyToolOperation("wiki_ontology", { operation: "refresh" }).access === "write" &&
    agent._policyToolOperation("wiki_ontology", { operation: "links" }).access === "read", "policy")
  ;[true, false].forEach(function(on) {
    var tools = session([], { useutils: true, wikiontology: on, mcpproxy: false }).agent._utilsToolNames
    expect(tools.includes("wiki") && tools.includes("wiki_ontology") === on, tools)
  })
  var fresh = Object.assign({}, edit, { snapshot: agent._ontologyAction({ op: "facts" }, args).snapshot, object: "Eve" })
  var denied = session([act(fresh)], { policy: { wiki_write: "deny" } }, "Allow once")
  expect(denied.prompts[1].includes("Denied by policy") && !denied.asked.length && !store().includes("Eve"), denied.prompts[1])

  // A review gate asks once per edit and never for a lookup, through the action and through the tool.
  ;["Reject", "Approve once"].forEach(function(choice) {
    var gated = session([act({ op: "describe", name: "Billing" }), act(fresh)], { hitl: "strict" }, choice)
    var edits = gated.asked.filter(label => label.includes("ontology add"))
    expect(edits.length === 1 && store().includes("Eve") === (choice === "Approve once"), [choice, gated.asked, gated.prompts.slice(-1)])
  })

  // The chatbot loop offers and runs the same action.
  var chat = session([act({ op: "links", name: "Billing" }), { action: "final", answer: "Ledger" }], { chatbotmode: true, usewikigraph: true })
  expect(chat.system.includes("wiki_ontology") && chat.prompts[1].includes("wiki_ontology/links result") && chat.prompts[1].includes("Ledger"), chat.prompts)
  print("wikiOntologyAction: " + checks + " checks passed")
} catch (e) {
  printErr(String(e.message || e) + "\n" + e.stack)
  java.lang.System.exit(1)
} finally {
  io.rm(root)
}
