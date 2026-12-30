// Describe, list links and connect entries for an agent. An unclear name is never guessed.
load("js/wiki/mini-a-wikiops.js")

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-explore").toFile().getCanonicalPath())
var checks = 0

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 1200))
  checks++
}

function same(actual, wanted, label) {
  expect(JSON.stringify(actual) === JSON.stringify(wanted), [label, actual, wanted])
}

function run(operation, params, args) {
  var ops = new MiniAWikiOps(merge({ wikiroot: root, wikiaccess: "rw", wikiontology: true }, args))
  return ops.execute(ops.spec(operation, params || {}), { confirm: true })
}

function explore(operation, params, args) {
  return run("ontology.explore", Object.assign({ operation: operation }, params), args)
}

function route(result) {
  return (result.steps || []).map(s => [s.subject.label, s.predicate, s.object.label])
}

try {
  io.writeFileString(root + "/Systems.md", "# Systems\n\n## Services\n\n| Service | Description | Database | Depends on |\n|---|---|---|---|\n" +
    "| Billing | Sends invoices. | orders-db | Ledger |\n| Ledger | Keeps balances. | ledger-db | |\n| Reports | Builds reports. | ledger-db | |\n| Island | Stands alone. | | |\n")
  io.writeFileString(root + "/Stores.md", "# Stores\n\n| Database | Purpose |\n|---|---|\n| orders-db | Orders. |\n| ledger-db | Balances. |\n| Relay | Stores mail. |\n")
  io.writeFileString(root + "/Relays.md", "# Relays\n\n| Host | Purpose |\n|---|---|\n| Relay | Forwards mail. |\n")
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "setup")

  // Describe with evidence from the page.
  var billing = explore("describe", { name: "billing" })
  expect(billing.ok && billing.entry.label === "Billing" && billing.entry.classes.join() === "service", billing)
  same([billing.entry.definitions, billing.entry.page], [["Sends invoices."], "Systems.md"])
  expect(billing.evidence[0].page === "Systems.md" && billing.evidence[0].line > 0 && billing.evidence[0].quote.includes("Billing"), billing.evidence)
  var service = explore("describe", { name: "Service" })
  same([service.entry.kind, service.entry.members, service.entry.examples.length], ["class", 4, 4])

  // Links have a direction, a status and a page.
  var links = explore("neighbors", { name: "ledger-db" })
  expect(links.links.some(l => l.direction === "in" && l.node.label === "Reports" && l.page === "Systems.md" && l.status), links)
  var only = explore("neighbors", { name: "Billing", predicate: "type" })
  same(only.links.map(l => [l.direction, l.node.label]), [["out", "service"]])
  var first = explore("neighbors", { name: "Service", limit: 2 })
  var second = explore("neighbors", { name: "Service", limit: 2, offset: 2 })
  expect(first.more && first.links.length === 2 && !first.links.some(a => second.links.some(b => a.node.id === b.node.id)), [first, second])

  // The shortest route wins, and a shared class or page is not a relationship.
  var path = explore("path", { name: "Billing", to: "ledger-db" })
  expect(path.status === "found" && !path.weak && path.steps.length === 2 && path.steps.every(s => s.page === "Systems.md"), path)
  same(route(path)[0].slice(0, 1).concat(route(path)[1].slice(2)), ["Billing", "ledger-db"])
  var shared = explore("path", { name: "Ledger", to: "Reports" })
  same([path.sameDirection, shared.status, shared.sameDirection], [true, "found", false])
  same(explore("path", { name: "Billing", to: "ledger-db", depth: 1 }).status, "not_found")
  var island = explore("path", { name: "Island", to: "Billing" })
  expect(island.status === "not_found" || island.weak, island)
  same(route(explore("path", { name: "Island", to: "Service" })), [["Island", "type", "service"]])
  same(explore("path", { name: "Billing", to: "billing" }).error, "same_entry")

  // Several matches return choices. An id or a page selects one.
  var relay = explore("describe", { name: "Relay" })
  expect(relay.status === "ambiguous" && relay.total === 2 && !relay.entry, relay)
  same(explore("describe", { id: relay.matches[0].id }).entry.id, relay.matches[0].id)
  same(explore("describe", { name: "Relay", page: "Relays.md" }).entry.classes, ["host"])
  var end = explore("path", { name: "Billing", to: "Relay" })
  same([end.status, end.field], ["ambiguous", "to"])
  var missing = explore("describe", { name: "bill" })
  same([missing.status, missing.similar], ["not_found", ["Billing"]])

  // A class with many long names still gets a short reply, and paging misses nothing.
  var long = []
  for (var i = 0; i < 100; i++) long.push("| " + "mail-queue-for-the-regional-office-" + i + " | Holds mail. |")
  io.writeFileString(root + "/Queues.md", "# Queues\n\n| Queue | Purpose |\n|---|---|\n" + long.join("\n") + "\n")
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "refresh")
  var seen = []
  do {
    var part = explore("neighbors", { name: "Queue", limit: 100, offset: seen.length })
    expect(part.links.length > 0 && JSON.stringify(part).length < 16384, part.links.length)
    seen = seen.concat(part.links.map(l => l.node.id))
  } while (part.more)
  same([seen.length, new Set(seen).size], [part.total, part.total])
  expect(part.total >= 100, part.total)

  // Requests are exact and bounded.
  ;[{}, { name: "Billing", id: "x" }, { name: " " }, { name: "Billing", to: "Ledger" }, { name: Array(250).join("x") }].forEach(p =>
    same(explore("describe", p).error, "invalid_params"))
  same(explore("path", { name: "Billing", to: "Ledger", depth: 7 }).error, "invalid_range")
  same(explore("neighbors", { name: "Billing", limit: 101 }).error, "invalid_range")
  same(explore("delete", { name: "Billing" }).error, "invalid_params")
  expect(explore("describe", { name: "Billing" }, { wikiaccess: "ro" }).ok, "read-only wiki")
  expect(!explore("describe", { name: "Billing" }, { wikiontology: false }).ok, "disabled")

  // A mount answers with its own page paths.
  var empty = root + "/home"
  io.mkdir(empty)
  load("js/wiki/mini-a-wiki.js")
  var wm = new MiniAWikiManager({ root: empty, access: "ro", wikiontology: true, wikiretrievalv2: true })
  expect(wm.attach("team", { backend: "fs", root: root, access: "ro" }).ok, "mount")
  var mounted = wm.ontology("explore", { operation: "describe", name: "Billing", wiki: "team" })
  same([mounted.ok, mounted.entry && mounted.entry.page], [true, "@team/Systems.md"], "mount page")
  var far = wm.ontology("explore", { operation: "path", name: "Billing", to: "ledger-db", wiki: "team" })
  expect(far.steps.every(s => s.page === "@team/Systems.md"), far)

  // The console follows the same choices.
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  var choices = ["Describe", "host", "Connect", "Describe", "Back"]
  var answers = ["Relay", "Billing", "ledger-db", "bill"]
  var shown = []
  var man = new MiniAWikiMan({ wikiroot: root, wikiaccess: "ro", wikiontology: true }, {
    choose: function(label, options) {
      var pick = choices.shift()
      var found = options.findIndex(option => option.includes(pick))
      expect(found >= 0, [label, pick, options])
      return found
    }, ask: () => answers.shift(), print: value => shown.push(isString(value) ? value : JSON.stringify(value)) })
  man.runOperation("ontology.explore")
  same([choices, answers], [[], []], "prompts")
  expect(/Forwards mail/.test(shown.join("\n")) && /ledger-db/.test(shown.join("\n")) && /Similar: Billing/.test(shown.join("\n")), shown)
  print("Ontology explore: " + checks + " checks passed")
} finally {
  io.rm(root)
}
