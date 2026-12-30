// Read what jobs do from prose, against hand-labelled sentences.
// The labels were written from the text before the rule existed. Never change one to match the extractor.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var facts = MiniAOntologyFacts
var checks = 0
var predicates = ["reads", "writes", "removesFrom", "calls", "starts"]
var pages = {
  "databases.md": "# Databases\n\n| Database | Purpose |\n|---|---|\n| orders-db | Orders. |\n| rates-db | Rates. |\n| outbox-db | Mail. |\n| ledger-db | Totals. |\n",
  "services.md": "# Services\n\n| Service | Purpose |\n|---|---|\n| Billing | Sends invoices. |\n| Rates | Serves rates. |\n",
  "jobs.md": "# Jobs\n\n| Job | Schedule |\n|---|---|\n| Nightly Sync | 01:00 |\n| cleanup | 02:00 |\n",
  "teams.md": "# Teams\n\n| Team | Purpose |\n|---|---|\n| Basket | Runs the shop. |\n"
}

// Each sentence lists everything it states about a job, as [job, predicate, target].
var stated = [
  ["The reconcile-ledger job reads orders-db and writes the totals to ledger-db.", [["reconcile-ledger", "reads", "orders-db"], ["reconcile-ledger", "writes", "ledger-db"]]],
  ["The refresh-rates job calls an external provider and fills rates-db.", [["refresh-rates", "writes", "rates-db"]]],
  ["The purge-outbox job removes delivered messages from outbox-db after thirty days.", [["purge-outbox", "removesFrom", "outbox-db"]]],
  ["The `backup` script copies orders from orders-db to ledger-db.", [["backup", "reads", "orders-db"], ["backup", "writes", "ledger-db"]]],
  ["Nightly Sync reads from orders-db and rates-db.", [["Nightly Sync", "reads", "orders-db"], ["Nightly Sync", "reads", "rates-db"]]],
  ["The Nightly Sync job updates the ledger-db database every night.", [["Nightly Sync", "writes", "ledger-db"]]],
  ["The cleanup job deletes old rows from orders-db.", [["cleanup", "removesFrom", "orders-db"]]],
  ["The load_rates task loads exchange rates into rates-db once a day.", [["load_rates", "writes", "rates-db"]]],
  ["The send-mail worker reads outbox-db, calls Billing, and starts Nightly Sync.",
    [["send-mail", "reads", "outbox-db"], ["send-mail", "calls", "Billing"], ["send-mail", "starts", "Nightly Sync"]]],
  ["- The **export-totals** job reads [ledger-db](databases.md)\n- The import-orders job writes to orders-db", [["export-totals", "reads", "ledger-db"], ["import-orders", "writes", "orders-db"]]],
  ["The sync-rates pipeline fetches rates from Rates and stores them in rates-db.", [["sync-rates", "reads", "Rates"], ["sync-rates", "writes", "rates-db"]]],
  ["The refresh-rates job\nfills rates-db\nwith new values.", [["refresh-rates", "writes", "rates-db"]]]
]
var refused = [
  "The long-running job reads orders-db.", "The one-off job reads orders-db.", "The end-of-day job writes ledger-db.",
  "The high-priority job reads orders-db.", "The user-defined task writes ledger-db.", "The event-driven worker reads outbox-db.",
  "The nightly job reads orders-db.", "This job reads orders-db.", "Each job writes ledger-db.", "A job reads orders-db.",
  "The refresh-rates job no longer reads orders-db.", "The refresh-rates job does not write rates-db.", "The refresh-rates job never fills rates-db.",
  "The refresh-rates job read orders-db.", "The refresh-rates job used to fill rates-db.", "The refresh-rates job should fill rates-db.",
  "The refresh-rates job reads orders-db or rates-db.", "If the refresh-rates job fills rates-db, wait.", "Does the refresh-rates job fill rates-db?",
  "The refresh-rates job reads the manual of orders-db.", "The refresh-rates job reads payroll-db.", "The refresh-rates job reads everything except orders-db.",
  "The refresh-rates job fills forms and Basket sends mail to ledger-db.", "The refresh-rates job writes reports and Billing sends totals to ledger-db.",
  "The owner of the refresh-rates job reads orders-db.", "Basket reads orders-db.", "The refresh-rates schedule reads orders-db.",
  "`The refresh-rates job fills rates-db.`", "```\nThe refresh-rates job fills rates-db.\n```", "> The refresh-rates job fills rates-db.",
  "## Planned jobs\n\nThe refresh-rates job fills rates-db.", "- The refresh-rates job fills rates-db\n  until March.", "The refresh-rates job fills rates-db's cache.",
  "The refresh-rates job writes logs about orders-db.", "The refresh-rates job reads orders-db until March."
]

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 1200))
  checks++
}

function build(extra) {
  var all = Object.assign({}, pages, extra)
  return MiniAOntologyModel.build({ claims: [], evidence: [], groups: [], wiki: "jobs", pages: Object.keys(all).map(path => ({
    path: path, source: "page:" + path, facts: facts.extract(all[path], { path: path, metadata: {} }, {}) })) })
}

function note(text) {
  return build({ "note.md": "# Note\n\nIntroduction.\n\n" + text + "\n" })
}

function actions(model) {
  return model.relations.filter(r => predicates.includes(r.predicate))
}

function triples(rows) {
  return rows.map(r => [r.subject.label, r.predicate, r.object.label].join(" ")).sort()
}

var known = build({}).instances.length
var wrong = []
stated.forEach(function(row) {
  var found = actions(note(row[0]))
  if (JSON.stringify(triples(found)) !== JSON.stringify(row[1].map(t => t.join(" ")).sort())) wrong.push([row[0], triples(found)])
  if (found.some(r => r.status !== "candidate")) wrong.push([row[0], "not a candidate"])
})
refused.forEach(function(text) {
  var model = note(text)
  var found = triples(actions(model))
  if (found.length || model.instances.length !== known) wrong.push([text, found, model.instances.length - known])
})
if (wrong.length) wrong.forEach(w => print("  " + JSON.stringify(w)))
expect(!wrong.length, wrong.length + " of " + (stated.length + refused.length) + " sentences")
checks += stated.length + refused.length - 1

// The sentence introduces one entry, however many facts and pages mention it.
var pair = build({ "a.md": "# A\n\nThe purge-outbox job removes mail from outbox-db.\n", "b.md": "# B\n\nThe purge-outbox job reads outbox-db.\n" })
var purge = pair.instances.filter(i => i.label === "purge-outbox")
expect(purge.length === 1 && purge[0].status === "candidate" && purge[0].classes[0].label === "job" && purge[0].sources.length === 2, purge)

// A job can start another one that a later sentence introduces.
expect(triples(actions(note("The open-books job starts load-ledger.\n\nThe load-ledger job fills ledger-db.")))
  .includes("open-books starts load-ledger"), "later job")

// A job named like another kind of entry adds nothing, and equal target names stay unlinked.
expect(!actions(note("The orders-db job reads ledger-db.")).length, "name taken")
expect(!actions(build({ "x.md": "# X\n\n| Host | Purpose |\n|---|---|\n| orders-db | Old. |\n", "note.md": "# N\n\nThe load-it job reads orders-db.\n" })).length, "guessed target")

// A described job keeps its own entry, and an owner can be read for a job from prose.
var owned = build({ "a.md": "# A\n\nThe purge-outbox job removes mail from outbox-db.\n\nBasket owns purge-outbox.\n" })
expect(triples(owned.relations).includes("purge-outbox ownedBy Basket"), triples(owned.relations))

// The citation covers exactly the sentence.
var body = "# N\n\nSome text. The load-it job reads orders-db. More text.\n"
var row = facts.extract(body, { path: "n.md", metadata: {} }, {}).relations[0]
expect(body.slice(row.a, row.b) === "The load-it job reads orders-db.", row)

// Long or hostile text stays fast.
var start = now()
;["reads and ".repeat(20000), ("The a-b job reads " + "x and ".repeat(60) + "y. ").repeat(500), "writes to ".repeat(40000),
  ("The a-b job writes " + "in to ".repeat(60) + ". ").repeat(500)].forEach(text => facts.extract("# N\n\n" + text + "\n", { path: "n.md", metadata: {} }, {}))
expect(now() - start < 5000, now() - start)
print("Ontology jobs: " + checks + " checks passed")
