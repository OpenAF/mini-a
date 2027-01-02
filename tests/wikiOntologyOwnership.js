// Read who owns what from prose, against hand-labelled sentences.
// The labels were written from the text before the rule existed. Never change one to match the extractor.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var facts = MiniAOntologyFacts
var checks = 0
var pages = {
  "services.md": "# Services\n\n| Service | Purpose |\n|---|---|\n| Checkout | Takes payment. |\n| Pricing | Sets prices. |\n| Shipment | Books carriers. |\n" +
    "| Geocoder | Finds places. |\n| Search Index | Finds products. |\n| `mail-relay` | Sends mail. |\n",
  "teams.md": "# Teams\n\n| Team | Purpose |\n|---|---|\n| Basket | Runs the shop. |\n| Freight | Moves goods. |\n| Research and Development | Tries ideas. |\n",
  "people.md": "# People\n\n| Person | Role |\n|---|---|\n| Ines | Lead. |\n| Tomas Reis | Engineer. |\n"
}

// Each sentence lists every owner it states, as [thing, owner].
var stated = [
  ["Basket owns Checkout.", [["Checkout", "Basket"]]],
  ["Basket owns Checkout and Pricing. Freight looks after Shipment and Geocoder.",
    [["Checkout", "Basket"], ["Pricing", "Basket"], ["Shipment", "Freight"], ["Geocoder", "Freight"]]],
  ["The Basket team owns Checkout, Pricing, and Shipment.", [["Checkout", "Basket"], ["Pricing", "Basket"], ["Shipment", "Basket"]]],
  ["Checkout is owned by Basket.", [["Checkout", "Basket"]]],
  ["Checkout and Pricing are maintained by the Basket team.", [["Checkout", "Basket"], ["Pricing", "Basket"]]],
  ["Freight is responsible for the Shipment service.", [["Shipment", "Freight"]]],
  ["Tomas Reis maintains the Search Index.", [["Search Index", "Tomas Reis"]]],
  ["Research and Development owns `mail-relay`.", [["mail-relay", "Research and Development"]]],
  ["**Basket** owns [Checkout](services.md), which takes payments.", [["Checkout", "Basket"]]],
  ["Team Freight takes care of Geocoder; Ines is in charge of Pricing.", [["Geocoder", "Freight"], ["Pricing", "Ines"]]],
  ["Basket and Freight own Shipment.", [["Shipment", "Basket"], ["Shipment", "Freight"]]],
  ["Basket\nowns Checkout\nand Pricing.", [["Checkout", "Basket"], ["Pricing", "Basket"]]],
  ["- Basket owns Checkout\n- Freight owns Shipment", [["Checkout", "Basket"], ["Shipment", "Freight"]]],
  ["The Checkout service is looked after by Basket.", [["Checkout", "Basket"]]]
]
var refused = [
  "Basket no longer owns Checkout.", "Basket does not own Checkout.", "Basket owned Checkout.", "Basket will own Checkout.",
  "Checkout is not owned by Basket.", "Checkout was owned by Basket.", "Checkout should be owned by Basket.",
  "Basket owns Checkout until March.", "Basket owns Checkout but not Pricing.", "Basket owns neither Checkout nor Pricing.",
  "If Basket owns Checkout, ask Ines.", "Does it matter that Basket owns Checkout?", "Basket owns Checkout?",
  "Basket owns the logs of Checkout.", "Basket owns Checkout or Pricing.", "Basket owns everything except Checkout.",
  "Nobody owns Checkout.", "It owns Checkout.", "Basket owns its own budget.", "Basket owns Payroll.", "Marketing owns Checkout.",
  "Checkout maintains Pricing.", "Pricing is responsible for Geocoder.", "The former Basket owns Checkout.",
  "Some say Basket owns Checkout.", "Basket owns Checkout according to an old plan.", "`Basket owns Checkout`",
  "```\nBasket owns Checkout.\n```", "<!-- Basket owns Checkout. -->", "> Basket owns Checkout.", "Basket owns Basket.",
  "Basket owns Checkout's logs.", "Basket owns Checkout-related alerts.", "Before 2024, Basket owns Checkout."
]

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 1200))
  checks++
}

function build(extra, wiki) {
  var all = Object.assign({}, pages, extra)
  return MiniAOntologyModel.build({ claims: [], evidence: [], groups: [], wiki: wiki || "ownership", pages: Object.keys(all).map(path => ({
    path: path, source: "page:" + path, facts: facts.extract(all[path], { path: path, metadata: {} }, {}) })) })
}

function owners(text) {
  return build({ "note.md": "# Note\n\nIntroduction.\n\n" + text + "\n" }).relations.filter(r => r.predicate === "ownedBy")
}

function pairs(rows) {
  return rows.map(r => r.subject.label + " < " + r.object.label).sort()
}

var wrong = []
stated.forEach(function(row) {
  var found = owners(row[0])
  if (JSON.stringify(pairs(found)) !== JSON.stringify(row[1].map(p => p.join(" < ")).sort())) wrong.push([row[0], pairs(found)])
  if (found.some(r => r.status !== "candidate")) wrong.push([row[0], "not a candidate"])
})
refused.forEach(function(text) {
  var found = pairs(owners(text))
  if (found.length) wrong.push([text, found])
})
if (wrong.length) wrong.forEach(w => print("  " + JSON.stringify(w)))
expect(!wrong.length, wrong.length + " of " + (stated.length + refused.length) + " sentences")
checks += stated.length + refused.length - 1

// A wrapped list entry is read whole or not at all, and a section about the past states nothing.
;["- Basket owns Checkout\n  until March.", "## Previous owners\n\nBasket owns Checkout.", "## Examples\n\n- Basket owns Checkout."].forEach(text =>
  expect(!owners(text).length, [text, pairs(owners(text))]))

// The citation covers exactly the sentence.
var body = "# Note\n\nSome text. Basket owns Checkout and Pricing. More text.\n"
var row = facts.extract(body, { path: "n.md", metadata: {} }, {}).relations[0]
expect(body.slice(row.a, row.b) === "Basket owns Checkout and Pricing.", row)

expect(!facts.extract("# N\n\nThe services keep their own limits.\n", { path: "n.md", metadata: {} }, {}).relations.length, "own as an adjective")

// Two entries with one name stay unlinked, unless one of them is on the same page.
var twin = "# Tools\n\n| Tool | Purpose |\n|---|---|\n| Checkout | Checks out code. |\n"
var note = "# Note\n\nBasket owns Checkout.\n"
expect(!build({ "tools.md": twin, "note.md": note }).relations.some(r => r.predicate === "ownedBy"), "guessed between equal names")
expect(build({ "tools.md": twin, "note.md": "# Note\n\nBasket owns the Checkout service.\n" }).relations.filter(r => r.predicate === "ownedBy")
  .every(r => r.subject.label === "Checkout"), "class in the sentence")
expect(build({ "tools.md": twin + "\nBasket owns Checkout.\n" }).relations.filter(r => r.predicate === "ownedBy").length === 1, "same page")

// A table that states the same owner makes the relation firm, without a second copy.
var firm = build({ "owned.md": "# Owned\n\n| Service | Owned by |\n|---|---|\n| Ledger | Basket |\n\nBasket owns Ledger.\n" }).relations
  .filter(r => r.predicate === "ownedBy" && r.subject.label === "Ledger")
expect(firm.length === 1 && firm[0].status === "structural", firm)

// Long or hostile text stays fast.
var start = now()
;["Basket and ".repeat(20000) + "own x", ("Basket owns " + "a, ".repeat(200) + ". ").repeat(500), "owns ".repeat(50000), "`".repeat(50000) + " owns"].forEach(text =>
  facts.extract("# N\n\n" + text + "\n", { path: "n.md", metadata: {} }, {}))
expect(now() - start < 5000, now() - start)

// In a real wiki the owner is a lead to review. It never becomes a cited proof, and a reviewer can reject it.
var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-ownership").toFile().getCanonicalPath())
function run(operation, params) {
  var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true })
  return ops.execute(ops.spec(operation, params || {}), { confirm: true })
}
try {
  Object.keys(pages).forEach(path => io.writeFileString(root + "/" + path, pages[path]))
  io.writeFileString(root + "/note.md", "# Note\n\nBasket owns Checkout.\n")
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "setup")
  var path = run("ontology.explore", { operation: "path", name: "Checkout", to: "Basket" })
  expect(path.status === "found" && path.weak && path.steps[0].status === "candidate" && path.steps[0].page === "note.md", path)
  var described = run("ontology.model", { view: "relations", predicate: "ownedBy" }).items
  var detail = run("ontology.model", { view: "detail", id: described[0].id })
  expect(described.length === 1 && detail.evidence[0].quote === "Basket owns Checkout.", detail)
  expect(!(run("wiki.answer", { question: "What does Basket own?" }).claims || []).length, "proof from a suggestion")
} finally {
  io.rm(root)
}
print("Ontology ownership: " + checks + " checks passed")
