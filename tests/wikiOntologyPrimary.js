// A whole-ontology import used as the basis that pages, refreshes and later imports fit into.
// Run with: oaf -f tests/wikiOntologyPrimary.js
load("mini-a.js")
load("js/wiki/mini-a-wikiops.js")

var base = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-primary").toFile().getCanonicalPath())
var checks = 0

function expect(value, label) {
  if (!value) throw new Error("Failed: " + (isString(label) ? label : JSON.stringify(label)))
  checks++
}

function same(actual, wanted, label) {
  expect(JSON.stringify(actual) === JSON.stringify(wanted), (label || "") + " " + JSON.stringify(actual) + " not " + JSON.stringify(wanted))
}

// Open one wiki folder and run operations on it.
function wiki(name, pages) {
  var root = base + "/" + name
  var target = { root: root, file: root + "/.mini-a-wiki-state/ontology-imports.json" }
  target.ops = function(operation, params, args) {
    var runner = new MiniAWikiOps(merge({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true, wikiunifiedretrieval: true }, args))
    return runner.execute(runner.spec(operation, params || {}), { confirm: true })
  }
  target.run = (operation, params, args) => target.ops("ontology." + operation, params, args)
  target.write = function(files) {
    Object.keys(files).forEach(function(path) {
      io.mkdir(root + "/" + path.split("/").slice(0, -1).join("/"))
      io.writeFileString(root + "/" + path, files[path])
    })
    expect(target.ops("wiki.reindex").ok, "reindex " + name)
    var done = target.run("reconcile")
    expect(done.ok, done)
    return done
  }
  target.model = () => target.run("export", { format: "json" }).data
  target.entries = label => target.model().instances.filter(i => i.label === label)
  target.write(pages)
  return target
}

function apply(target, content, extra) {
  var params = merge({ scope: "model", content: content, authority: "primary" }, extra)
  var preview = target.run("importPreview", params)
  expect(preview.ok && !preview.empty, preview)
  var saved = target.run("importApply", merge(params, { token: preview.token, author: "Ana", note: "Register" }))
  expect(saved.ok, saved)
  return { preview: preview, saved: saved }
}

function undo(target) {
  var state = target.run("vocabulary")
  var item = state.imports.find(i => !i.undone)
  expect(target.run("importUndo", { scope: "model", id: item.id, revision: state.importRevision }).ok, "undo")
}

var issues = (model, kind) => model.issues.filter(i => i.kind === kind).map(i => i.detail).sort()

// Compare models without the order in which pages were cited.
var shape = model => JSON.stringify([model.classes.map(c => [c.id, c.label, c.members, c.alternatives]), model.instances.map(i => [i.id, i.label, i.classes, i.properties]),
  model.relations.map(r => [r.id, r.status]), model.taxonomy.map(t => [t.id, t.status])])

try {
  var head = "@prefix ex: <http://example.org/it#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n" +
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
  var register = head + [
    "ex:App a owl:Class ; rdfs:label \"Application\" ; skos:altLabel \"Service\", \"Shared label\" ; rdfs:comment \"Software that people use.\" ; rdfs:subClassOf ex:Asset .",
    "ex:Asset a owl:Class ; rdfs:label \"Asset\" . ex:Store a owl:Class ; rdfs:label \"Database\" ; skos:altLabel \"Shared label\" .",
    "ex:Parameter a owl:Class ; rdfs:label \"Parameter\" .",
    "ex:billing a ex:App ; rdfs:label \"Billing\" ; ex:zone \"west\" ; ex:storesIn ex:ledger .",
    "ex:ledger a ex:Store ; rdfs:label \"Ledger\" . ex:unused a ex:App ; rdfs:label \"Unused\" .",
    "ex:twinA a ex:App ; rdfs:label \"Twin\" . ex:twinB a ex:App ; rdfs:label \"Twin\" .",
    "ex:timeout a ex:Parameter ; rdfs:label \"timeoutSeconds\" ; ex:default \"30\" ."].join("\n")
  var pages = {
    "apps/services.md": "# Services\n\n| Service | Zone |\n|---|---|\n| Billing | north |\n| Search | east |\n| Twin | south |\n",
    "more/services.md": "# Services\n\n| Service | Owner |\n|---|---|\n| Billing | Ann |\n",
    "more/stores.md": "# Databases\n\n| Database | Engine |\n|---|---|\n| Billing | Postgres |\n",
    "Rules.md": "# Rules\nInvoice is a subtype of Document\nINV-1042 is a Invoice\n"
  }
  var target = wiki("main", pages)
  var before = target.model()
  same(target.entries("Billing").length, 3, "folders keep equal names apart without a primary file")

  // The preview names what pages will join, which labels fold and where statements differ. It saves nothing.
  var plan = target.run("importPreview", { scope: "model", content: register, authority: "primary" })
  same([plan.authority, plan.ownEntries, plan.effect.joined], ["primary", 0, ["Billing"]])
  same(plan.effect.folded, [{ label: "service", class: "Application" }])
  expect(plan.effect.conflicts.some(c => c.detail === "Billing zone: west in the import, also north"), plan.effect.conflicts)
  expect(!io.fileExists(target.file), "a preview saves nothing")
  same(shape(target.model()), shape(before), "a preview changes nothing")

  // Pages in different folders fit into the one entry with their class. Another class stays apart.
  apply(target, register)
  var model = target.model()
  var billing = model.instances.filter(i => i.label === "Billing")
  same(billing.length, 2, "service pages join, the database does not")
  var main = billing.find(i => i.id === "http://example.org/it#billing")
  same([main.authority, main.classes.map(c => c.label), main.properties.zone], ["primary", ["Application"], ["west", "north"]])
  expect(["apps/services.md", "more/services.md"].every(page => main.sources.includes(page)), main.sources)
  var app = model.classes.find(c => c.label === "Application")
  same([app.id, app.authority, app.definitions[0].text], ["http://example.org/it#App", "primary", "Software that people use."])
  expect(app.alternatives.includes("Service") && !model.classes.some(c => c.label === "Service"), "page label folds")
  same(target.entries("Search")[0].classes.map(c => c.label), ["Application"])
  same(target.entries("Search")[0].authority, __)
  same(model.taxonomy.find(t => t.subject.label === "Application" && t.object.label === "Asset").authority, "primary")
  same(model.relations.find(r => r.predicate === "storesIn").authority, "primary")

  // Uncertain matches stay separate and are reported, as are entries that no page mentions.
  same(target.entries("Twin").length, 3)
  same(issues(model, "ambiguous_import_match"), ["Twin on a page could mean 2 imported entries, so it stays separate"])
  expect(/Unused/.test(issues(model, "unmentioned_import")[0]) && !/Billing/.test(issues(model, "unmentioned_import")[0]), issues(model, "unmentioned_import"))

  // It is never proof, whatever its authority.
  var question = { question: "Billing storesIn", reasoning: "both", ontologyLookup: { name: "Ledger", kind: "database", property: "definition" } }
  var answer = target.ops("wiki.answer", question)
  same(answer.ontologyLookup, { status: "not_found", citations: [] })
  expect(!/Ledger/.test(JSON.stringify(answer.passages || answer.results || [])), "no proof")
  var stated = { question: "What is INV-1042?", reasoning: "both", ontologyLookup: { name: "Billing", kind: "database", property: "engine" } }
  var withImport = target.ops("wiki.answer", stated)

  // Refreshes keep it, and a parameter joins only the way it did before.
  target.write({ "ops/services.md": "# Services\n\n| Service | Tier |\n|---|---|\n| Billing | gold |\n\n| Parameter | Default |\n|---|---|\n| timeoutSeconds | 60 |\n" })
  target.run("reconcile")
  model = target.model()
  same(model.instances.find(i => i.id === "http://example.org/it#billing").properties.tier, ["gold"])
  same(target.entries("timeoutSeconds").length, 2, "parameters never join by name")

  // Another file can still be added. Only one can be the basis.
  var other = head + "ex:App a owl:Class ; rdfs:label \"Application\" . ex:crm a ex:App ; rdfs:label \"CRM\" ."
  same(target.run("importPreview", { scope: "model", content: other, authority: "primary" }).error, "primary_import_exists")
  apply(target, other, { authority: "supplement" })
  same(target.entries("CRM")[0].authority, __)
  same(target.run("vocabulary").imports.map(i => i.authority), ["supplement", "primary"])
  undo(target)

  // The same file can change its authority, which replaces the first import.
  same(target.run("importPreview", { scope: "model", content: register, authority: "primary" }).empty, true)
  var changed = apply(target, register, { authority: "supplement" })
  expect(changed.preview.replaces && changed.saved.replaces === changed.preview.replaces, "replaced")
  same(target.run("vocabulary").imports.filter(i => !i.undone).map(i => i.authority), ["supplement"])
  expect(!target.model().instances.some(i => i.authority), "no basis left")
  apply(target, register)
  same(target.run("vocabulary").imports.filter(i => !i.undone).length, 1)

  // Undo restores the model and its identifiers.
  undo(target)
  io.rm(target.root + "/ops")
  target.write({})
  same(shape(target.model()), shape(before), "undo")
  var withoutImport = target.ops("wiki.answer", stated)
  same([withImport.ontologyLookup, withImport.ontology], [withoutImport.ontologyLookup, withoutImport.ontology], "answers do not depend on the import")

  // The order of pages does not decide what joins.
  var renamed = {}
  Object.keys(pages).forEach((path, n) => renamed[path.replace(/^(apps|more)\//, m => m === "apps/" ? "z/" : "b/")] = pages[path])
  var turned = wiki("turned", renamed)
  apply(turned, register)
  apply(target, register)
  var summary = t => t.model().instances.map(i => [i.label, i.classes.map(c => c.label).sort(), Object.keys(i.properties).sort().map(k => [k, i.properties[k].slice().sort()]), i.authority])
    .map(row => JSON.stringify(row)).sort()
  same(summary(turned), summary(target), "page order")
  undo(target)

  // The reviewed vocabulary keeps its own names over the file.
  var words = "classes:\n  - name: Program\n    labels: [application]\n"
  var vocabulary = target.run("importPreview", { content: words })
  expect(target.run("importApply", { content: words, token: vocabulary.token, author: "Ana", note: "Names" }).ok, "vocabulary")
  apply(target, register)
  same(target.entries("Search")[0].classes.map(c => c.label), ["Program"])
  same(target.model().instances.find(i => i.id === "http://example.org/it#billing").classes.map(c => c.label), ["Program"])
  undo(target)
  same(target.run("importPreview", { content: words, authority: "primary" }).error, "invalid_params")
  same(target.run("importPreview", { scope: "model", content: register, authority: "all" }).error, "invalid_params")

  // A manual correction or rejection applies to the file as well.
  var claims = head + ["ex:Invoice a owl:Class ; rdfs:label \"Invoice\" ; rdfs:subClassOf ex:Document . ex:Document a owl:Class ; rdfs:label \"Document\" .",
    "ex:inv a ex:Invoice ; rdfs:label \"INV-1042\" ."].join("\n")
  var edited = wiki("edited", { "Rules.md": pages["Rules.md"] })
  apply(edited, claims)
  var invoice = edited.entries("INV-1042")
  same([invoice.length, invoice[0].id, invoice[0].sources.includes("Rules.md")], [1, "http://example.org/it#inv", true], "a sentence joins the file")
  function decide(predicate, change) {
    var state = edited.run("query", {})
    var edge = state.edges.find(e => e.predicate === predicate)
    var out = edited.run("curate", merge({ id: edge.claim, author: "Ana", note: "Review", snapshot: state.snapshot }, change))
    expect(out.ok, out)
  }
  decide("subClassOf", { decision: "reject" })
  model = edited.model()
  expect(!model.taxonomy.some(t => t.subject.label === "Invoice" && t.object.label === "Document"), "rejected parent")
  same(edited.run("vocabulary").imports.length, 1)
  decide("type", { decision: "correct", subject: "INV-1042", predicate: "type", object: "Receipt" })
  invoice = edited.entries("INV-1042")
  same([invoice.length, invoice[0].classes.map(c => [c.label, c.status])], [1, [["Receipt", "manual"]]], "corrected class")

  // Pages that name the same thing join the file together. A decision to keep them apart comes first.
  var rockets = head + "ex:Rocket a owl:Class ; rdfs:label \"Rocket\" . ex:atlas a ex:Rocket ; rdfs:label \"Atlas\" ."
  var space = wiki("space", { "a.md": "# A\nAtlas is a Rocket\nAtlas requires Fuel\n", "b.md": "# B\nAtlas is a Rocket\nAtlas requires Pad\n" })
  apply(space, rockets)
  same(space.entries("Atlas").map(i => [i.id, i.sources.filter(p => /md$/.test(p))]), [["http://example.org/it#atlas", ["a.md", "b.md"]]])
  same(space.model().relations.filter(r => r.predicate === "requires").map(r => r.subject.id), ["http://example.org/it#atlas", "http://example.org/it#atlas"])
  var state = space.run("query", { browse: "identities" })
  var group = state.items.find(g => g.name === "Atlas")
  var apart = space.run("curate", { decision: "separate", id: group.id, snapshot: space.run("query", {}).snapshot, author: "Ana", note: "Two rockets" })
  expect(apart.ok, apart)
  same(space.entries("Atlas").map(i => i.sources.filter(p => /md$/.test(p)).join()).sort(), ["", "a.md", "b.md"])

  // An export of the same wiki keeps every entry once, with its identifier, and is announced as such.
  var own = wiki("own", merge(pages, { "ops/settings.md": "# Settings\n\n| Parameter | Default |\n|---|---|\n| timeoutSeconds | 60 |\n| retries | 3 |\n" }))
  var original = own.model()
  var copy = apply(own, JSON.stringify(original))
  expect(copy.preview.ownEntries >= original.instances.length, copy.preview.ownEntries)
  same(own.model().instances.map(i => i.id).sort(), original.instances.map(i => i.id).sort(), "own export")

  // An uncertain entry of the file keeps its page entry, even beside a certain one with a similar class.
  var modes = wiki("modes", { "a/x.md": "# Modes\n\n| Mode | Use |\n|---|---|\n| Combined | all |\n", "b/y.md": "# Modes\n\n| Search mode | Use |\n|---|---|\n| Combined | index |\n" })
  original = modes.model()
  var doubtful = JSON.parse(JSON.stringify(original))
  doubtful.instances.filter(i => i.classes[0].label.toLowerCase() === "search mode").forEach(function(i) {
    i.status = "candidate"
    i.classes[0].status = "candidate"
  })
  same(original.instances.length, 2)
  expect(JSON.stringify(doubtful) !== JSON.stringify(original), "one uncertain entry")
  apply(modes, JSON.stringify(doubtful))
  same(modes.model().instances.map(i => [i.id, i.sources.filter(p => /md$/.test(p))]), original.instances.map(i => [i.id, i.sources]), "exact identifiers win")

  // New statements are compared with the file, never with names that could mean something else.
  var rules = wiki("rules", { "Notes.md": "# Notes\nCanoe is a subtype of Boat\nINV-7 is a Invoice\nINV-7 is a subtype of Oddity\n" })
  var kind = (id, label, more) => merge({ id: "x:" + id, label: label, status: "manual" }, more)
  var link = (a, p, b) => ({ subject: { id: "x:" + a }, predicate: p, object: { id: "x:" + b }, status: "manual" })
  var harbour = { classes: [kind("boat", "Boat"), kind("vehicle", "Vehicle"), kind("place", "Place"), kind("policy", "Payment policy")],
    taxonomy: [link("boat", "subClassOf", "vehicle")],
    instances: [{ id: "x:dawn", label: "Dawn", classes: [{ id: "x:boat" }] }, { id: "x:pier", label: "Pier", classes: [{ id: "x:place" }] },
      { id: "x:quay", label: "Quay", classes: [{ id: "x:place" }] }],
    relations: [link("dawn", "mooredAt", "pier"), link("dawn", "mapsTo", "quay")],
    axioms: [{ kind: "disjointWith", label: "vehicle", value: "place", status: "manual" }, { kind: "maxCardinality", property: "mooredAt", value: "1", status: "manual" },
      { kind: "notMapsTo", subject: "Dawn", value: "Pier", status: "manual" }] }
  same(MiniAOntologyImport.basis(rules.model()), __, "nothing to compare without a basis")
  apply(rules, JSON.stringify(harbour))
  var basis = MiniAOntologyImport.basis(rules.model())
  var say = (s, p, o, peers) => basis.against(peers || [])({ domain: "wiki", source: "a", subject: s, predicate: p, object: o })
  ;[["Vehicle", "subClassOf", "Boat", /already a kind of/], ["Vehicle", "subClassOf", "Canoe", /already a kind of/], ["Boat", "subClassOf", "Place", /share nothing/],
    ["Dawn", "type", "Place", /share nothing/], ["Dawn", "mooredAt", "Quay", /allows 1 mooredAt for Dawn, which is Pier/], ["Dawn", "mapsTo", "Pier", /does not map/],
    ["Dawn", "notMapsTo", "Quay", /maps Dawn to Quay/], ["Pier", "aliasOf", "Quay", /two entries/], ["mooredAt", "maxCardinality", "2", /allows 1/],
    ["Boat", "disjointWith", "Vehicle", /kind of the other/]].forEach(row => expect(row[3].test(say(row[0], row[1], row[2])), [row.slice(0, 3), say(row[0], row[1], row[2])]))
  ;[["Boat", "subClassOf", "Vehicle"], ["Raft", "subClassOf", "Boat"], ["Dawn", "type", "Boat"], ["Dawn", "type", "Song"], ["Dawn", "mooredAt", "Pier"], ["Other", "type", "Place"],
    ["Other", "mooredAt", "Quay"], ["Dawn", "uses", "Quay"], ["mooredAt", "maxCardinality", "1"], ["Dawn", "aliasOf", "Sunrise"]].forEach(row => same(say(row[0], row[1], row[2]), __, row.join(" ")))
  // Two new statements can break a rule of the file together. Another source with that name is another thing.
  var peer = { domain: "wiki", source: "a", subject: "Other", predicate: "mooredAt", object: "Pier", state: "documented" }
  expect(/allows 1/.test(say("Other", "mooredAt", "Quay", [peer])), "pair")
  same(say("Other", "mooredAt", "Quay", [merge(peer, { source: "b" })]), __, "another source")
  same(say("Other", "mooredAt", "Quay", [merge(peer, { state: "candidate" })]), __, "an uncertain peer")
  same([basis.states({ subject: "payment-policy", predicate: "declaredAs", object: "class" }), basis.states({ subject: "Boat", predicate: "subClassOf", object: "Vehicle" }),
    basis.states({ subject: "Dawn", predicate: "mooredAt", object: "Pier" }), basis.states({ subject: "Canoe", predicate: "subClassOf", object: "Boat" })], [true, true, true, false], "restated")

  print("wiki ontology primary import: " + checks + " checks passed")
} finally {
  io.rm(base)
}
