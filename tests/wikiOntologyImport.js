// Whole-ontology imports: round trips, standard files, matching, undo, proofs and refusals.
load("mini-a.js")
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-ontology-import.js"))

var base = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-import").toFile().getCanonicalPath())
var reader = MiniAOntologyImport
var checks = 0

function expect(value, label) {
  if (!value) throw new Error("Failed: " + (isString(label) ? label : JSON.stringify(label)))
  checks++
}

function same(actual, wanted, label) {
  expect(JSON.stringify(actual) === JSON.stringify(wanted), (label || "") + " " + JSON.stringify(actual) + " not " + JSON.stringify(wanted))
}

function fails(fn, code) {
  var found
  try {
    fn()
  } catch (e) {
    found = e.ontologyCode
  }
  same(found, code)
}

// Open one wiki folder and run one operation on it.
function wiki(name, pages) {
  var root = base + "/" + name
  io.mkdir(root)
  Object.keys(pages).forEach(path => io.writeFileString(root + "/" + path, pages[path]))
  var run = function(operation, params, args) {
    var runner = new MiniAWikiOps(merge({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true }, args))
    return runner.execute(runner.spec("ontology." + operation, params || {}), { confirm: true })
  }
  var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true })
  expect(runner.execute(runner.spec("wiki.reindex", {}), { confirm: true }).ok, "reindex " + name)
  expect(run("reconcile").ok, "reconcile " + name)
  return { root: root, run: run, file: root + "/.mini-a-wiki-state/ontology-imports.json",
    items: view => run("model", { view: view, limit: 500 }).items,
    model: () => run("export", { format: "json" }).data }
}

function apply(target, content, extra) {
  var params = merge({ scope: "model", content: content }, extra)
  var preview = target.run("importPreview", params)
  expect(preview.ok && !preview.empty, preview)
  var saved = target.run("importApply", merge(params, { token: preview.token, author: "Ana", note: "Test file" }))
  expect(saved.ok, saved)
  return { preview: preview, saved: saved }
}

// List what a model says, without identifiers, sources or how sure it is.
function facts(model) {
  var out = []
  model.classes.concat(model.concepts).filter(c => !c.document).forEach(c => out.push(["class", c.label, c.alternatives, c.definitions.map(d => d.text)]))
  model.instances.forEach(i => out.push(["entry", i.label, i.alternatives, i.classes.map(c => c.label).sort(), i.definitions.map(d => d.text),
    Object.keys(i.properties).sort().map(k => [k, i.properties[k].slice().sort()])]))
  model.relations.filter(r => r.object.kind !== "document" && r.subject.kind !== "document" && r.predicate !== "correspondsTo")
    .forEach(r => out.push(["relation", r.subject.label, r.predicate, r.object.label, r.status === "candidate"]))
  model.taxonomy.filter(t => !/ page$/.test(t.object.label) && t.status !== "derived").forEach(t => out.push(["parent", t.subject.label, t.object.label]))
  model.axioms.filter(a => a.status !== "derived" && a.kind !== "oneOf").forEach(a => out.push(["rule", a.kind, a.property || a.label || a.subject, String(a.value).toLowerCase()]))
  return out.map(row => JSON.stringify(row)).sort()
}

try {
  var pages = {
    "Services.md": "# Services\n\n| Service | Database | Zone |\n|---|---|---|\n| Billing | orders-db | north |\n| Shipping | stock-db | south |\n\n" +
      "Billing is owned by Payments Team.\n",
    "Databases.md": "# Databases\n\n| Database | Engine |\n|---|---|\n| orders-db | Postgres |\n| stock-db | MySQL |\n",
    "Teams.md": "# Teams\n\n| Team | Contact |\n|---|---|\n| Payments Team | pay@example.org |\n",
    "Rules.md": "# Rules\nInvoice is a subtype of Document\nINV-1042 is a Invoice\norders-db requires stock-db\n"
  }
  var origin = wiki("origin", pages)
  ;[["runsOn", "declaredAs", "predicate"], ["hosts", "declaredAs", "predicate"], ["partOfSystem", "declaredAs", "predicate"], ["runsOn", "inverseOf", "hosts"], ["partOfSystem", "characteristic", "transitive"], ["runsOn", "maxCardinality", "1"], ["runsOn", "domainClass", "Service"],
    ["Service", "disjointWith", "Database"]].forEach(function(rule) {
    var added = origin.run("curate", { decision: "add", subject: rule[0], predicate: rule[1], object: rule[2], author: "Ana", note: "Rule",
      snapshot: origin.run("query", {}).snapshot })
    expect(added.ok, [rule, added])
  })
  var source = origin.model()
  var turtle = origin.run("export", {}).data
  expect(source.relations.some(r => r.status === "candidate") && source.axioms.some(a => a.kind === "inverseOf"), "the fixture has a candidate and a rule")

  // The same wiki already states everything in its own export.
  ;[turtle, JSON.stringify(source)].forEach(function(content) {
    var known = origin.run("importPreview", { scope: "model", content: content })
    expect(known.ok && known.empty, [known.counts, known.error])
    same(origin.run("importApply", { scope: "model", content: content, token: known.token, author: "Ana", note: "Again" }).error, "nothing_to_import")
  })
  expect(!io.fileExists(origin.file), "a preview saves nothing")

  // Both formats carry the same content into an empty wiki.
  var copies = [["turtle", turtle], ["json", JSON.stringify(source)]].map(function(format) {
    var copy = wiki("copy-" + format[0], { "Empty.md": "# Empty\nNothing here.\n" })
    var done = apply(copy, format[1])
    same(done.preview.format, format[0])
    same([done.preview.issues, done.preview.effect.joinedTotal, done.preview.effect.skipped], [[], 0, 0], format[0])
    var wanted = facts(source)
    var got = facts(copy.model())
    same([wanted.filter(f => !got.includes(f)), got.filter(f => !wanted.includes(f))], [[], []], format[0] + " round trip")
    return copy
  })

  // A second trip keeps identifiers, so nothing drifts from copy to copy.
  var copy = copies[0]
  var second = wiki("second", { "Empty.md": "# Empty\nNothing here.\n" })
  apply(second, copy.run("export", {}).data)
  same(second.model().instances.map(i => i.id).sort(), source.instances.map(i => i.id).sort())
  same(facts(second.model()), facts(copy.model()), "second trip")

  // Imported items name their file and never act as proof.
  var billing = copy.items("instances").find(i => i.label === "Billing")
  same([billing.status, billing.origins], ["imported", ["import"]])
  var detail = copy.run("model", { view: "detail", id: billing.id })
  expect(JSON.stringify(detail).includes("Imported Turtle · Test file · Ana"), detail)
  same(copy.run("query", {}).total || 0, 0, "no claims")
  function respond(target, params) {
    var ops = new MiniAWikiOps({ wikiroot: target.root, wikiaccess: "ro", wikiontology: true, wikiunifiedretrieval: true, wikiretrievalv2: true })
    var out = ops.execute(ops.spec("wiki.answer", params))
    expect(out.ok, out)
    return out
  }
  var stated = { question: "What does orders-db require?", reasoning: "both" }
  expect(JSON.stringify(respond(origin, stated)).includes("stock-db"), "a page answers the question")
  expect(!JSON.stringify(respond(copy, stated)).includes("stock-db"), "an import does not")
  var exact = { question: "Payments Team contact", ontologyLookup: { name: "INV-1042", kind: "invoice", property: "definition" } }
  same(respond(copy, exact).ontologyLookup, { status: "not_found", citations: [] })
  expect(copy.run("explore", { operation: "describe", name: "Billing" }).ok, "explore finds imported entries")

  // Refreshing pages keeps the import and does not report it as a page change.
  io.writeFileString(copy.root + "/New.md", "# New\n\n| Service | Zone |\n|---|---|\n| Search | east |\n")
  var index = new MiniAWikiOps({ wikiroot: copy.root, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true })
  expect(index.execute(index.spec("wiki.reindex", {}), { confirm: true }).ok, "reindex")
  var refreshed = copy.run("reconcile")
  expect(refreshed.ok && !JSON.stringify(refreshed.history).includes("Billing"), refreshed)
  expect(copy.items("instances").some(i => i.label === "Billing") && copy.items("instances").some(i => i.label === "Search"), "both sources")

  // An import can be undone by identifier and only against the list the person saw.
  var state = copy.run("vocabulary")
  same([state.imports.length, state.imports[0].author, state.imports[0].note, state.imports[0].format], [1, "Ana", "Test file", "turtle"])
  same(copy.run("importUndo", { scope: "model", id: state.imports[0].id, revision: "0" }).error, "revision_conflict")
  expect(copy.run("importUndo", { scope: "model", id: state.imports[0].id, revision: state.importRevision }).ok, "undo")
  same(copy.items("instances").map(i => i.label), ["Search"])
  expect(copy.run("vocabulary").imports[0].undone > 0 && !io.readFileString(copy.file).includes("Billing"), "an undone import keeps only its record")

  // Read a standard file that Mini-A did not write.
  var foreign = ["@prefix ex: <http://example.org/it#> .", "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .", "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .",
    "ex:Service a owl:Class ; rdfs:label \"Service\"@en, \"Serviço\"@pt ; rdfs:comment \"Answers requests.\" ; rdfs:subClassOf ex:Asset, [ a owl:Restriction ] .",
    "ex:Asset a rdfs:Class . ex:DataStore a owl:Class ; owl:disjointWith ex:Service . ex:Latency a skos:Concept ; skos:prefLabel \"Latency\" ; skos:related ex:Asset .",
    "ex:storesIn a owl:ObjectProperty ; rdfs:domain ex:Service ; rdfs:range ex:DataStore ; owl:inverseOf ex:stores .",
    "ex:locatedIn a owl:TransitiveProperty .",
    "ex:billing a ex:Service ; rdfs:label \"Billing\" ; ex:zone \"west\" ; ex:storesIn ex:ledger ; owl:sameAs ex:other .",
    "ex:ledger a ex:DataStore ; rdfs:label \"Ledger\" . ex:other a ex:Service ; rdfs:label \"Other\" ."].join("\n")
  var parsed = reader.parse(foreign)
  same(parsed.content.classes.map(c => [c.name, c.concept || 0]).sort(), [["Asset", 0], ["Data Store", 0], ["Latency", 1], ["Service", 0]])
  same(parsed.content.classes.find(c => c.name === "Service").labels, ["Serviço"])
  same(parsed.content.entries.find(e => e.name === "Billing").properties, { zone: ["west"] })
  same(parsed.content.rules.map(r => [r.subject, r.kind, r.value].join(" ")).sort(), ["Data Store disjointWith Service", "locatedIn characteristic transitive",
    "storesIn domainClass Service", "storesIn inverseOf stores", "storesIn rangeClass Data Store"])
  same(parsed.content.relations.map(r => r.p).sort(), ["related", "storesIn"])
  expect(parsed.ignored > 0, "sameAs and restrictions are counted")

  // The file's Billing is the wiki's Billing service. An equal name of another kind stays apart.
  var before = origin.model()
  var joined = apply(origin, foreign)
  same(joined.preview.effect.joined, ["Billing"])
  var after = origin.model()
  same(after.instances.filter(i => i.label === "Billing").length, 1)
  same(after.instances.find(i => i.label === "Billing").id, before.instances.find(i => i.label === "Billing").id)
  same(after.instances.find(i => i.label === "Billing").properties.zone, ["north", "west"])
  same(after.instances.find(i => i.label === "Ledger").id, "http://example.org/it#ledger")
  before.instances.forEach(i => expect(after.instances.some(a => a.id === i.id), "kept " + i.label))
  same(origin.run("importPreview", { scope: "model", content: foreign }).empty, true, "the same file twice")
  var host = "@prefix ex: <http://example.org/h#> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n" +
    "ex:Printer a owl:Class . ex:Service a owl:Class . ex:a a ex:Printer ; rdfs:label \"Shipping\" . ex:b a ex:Service ; rdfs:label \"stock-db\" .\n" +
    "ex:c a ex:Service ; rdfs:label \"Shipping\" . ex:d a ex:Service ; rdfs:label \"shipping\" ."
  same(origin.run("importPreview", { scope: "model", content: host }).effect.joined, [], "another kind, or two rivals in one file, never join")

  // An older copy of the export does not bring back text that a page no longer has in common.
  same(origin.run("importPreview", { scope: "model", content: foreign.replace("west", "far") }).counts.entries, 3)

  // Refuse unusable or oversized input without writing.
  ;["", "{}", "[1]", "{\"classes\":[],\"instances\":[],\"relations\":3}"].forEach(text => fails(() => reader.parse(text), "invalid_ontology_import"))
  fails(() => reader.parse("{\"classes\":[],\"instances\":[],\"relations\":[]}"), "ontology_import_empty")
  fails(() => reader.parse("<a"), "invalid_turtle")
  fails(() => reader.parse(foreign, "xml"), "invalid_params")
  fails(() => reader.parse(new Array(200000).join("[") + "{", "json"), "invalid_ontology_import")
  fails(() => reader.parse(new Array(reader.limits.chars + 2).join("a"), "turtle"), "ontology_import_limit")
  var odd = reader.parse(JSON.stringify({ classes: [{ id: "x:a", label: "Tool" }, { id: "x:a", label: "Twice" }, { id: "bad id", label: "Bad" }, 3, { id: "x:n" }],
    instances: [{ id: "x:i", label: "One\u0000\nline", classes: [{ id: "x:a" }, { id: "x:zz" }], properties: { "ok": [1, true], "bad name!": ["x"], "__proto__x": {} } }],
    relations: [{ subject: { id: "x:i" }, predicate: "uses", object: { id: "x:none" }, status: "documented" }, { subject: { id: "x:i" }, predicate: "a b", object: { id: "x:a" } }],
    axioms: [{ kind: "maxCardinality", property: "uses", value: "many", status: "manual" }, { kind: "toString", property: "uses", value: "1" }] }))
  same([odd.content.classes.length, odd.content.entries[0].name, odd.content.entries[0].properties, odd.content.relations, odd.content.rules],
    [1, "One line", { ok: ["1", "true"] }, [], []])
  same(odd.issues.map(i => i.kind).sort(), ["duplicate_identifier", "invalid_class", "invalid_class", "invalid_class", "invalid_property",
    "invalid_relation", "invalid_rule", "invalid_rule", "unknown_class", "unknown_endpoint"])

  // The console offers the same steps. Mistakes return to its menu and Back saves nothing.
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  var desk = wiki("desk", { "Empty.md": "# Empty\nNothing here.\n" })
  function menu(choices, answers, args) {
    var shown = []
    var man = new MiniAWikiMan(Object.assign({ wikiroot: desk.root, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true }, args), {
      choose: function(label, options) {
        var pick = choices.shift()
        var found = options.findIndex(option => option.includes(pick))
        expect(found >= 0, "Menu " + label + " offers " + pick + " in " + options)
        return found
      },
      ask: () => answers.shift(),
      print: value => shown.push(isString(value) ? value : JSON.stringify(value)) })
    man.runOperation("ontology.importApply")
    same([choices.length, answers.length], [0, 0], shown.join(" | ").slice(0, 900))
    return shown.join("\n")
  }
  var path = base + "/foreign.ttl"
  io.writeFileString(path, foreign)
  expect(/File not found/.test(menu(["Whole ontology", "Import from a file", "Back"], [base + "/none.ttl"])), "missing file")
  expect(/Read-only preview/.test(menu(["Whole ontology", "Import from a file", "Add to", "Back"], [path], { wikiaccess: "ro" })), "read-only console")
  menu(["Whole ontology", "Import from a file", "Add to", "No", "Back"], [path, "Ana", "IT register"])
  expect(!io.fileExists(desk.file), "declined import")
  expect(/Ontology imported/.test(menu(["Whole ontology", "Import from a file", "Add to", "Yes", "Back"], [path, "Ana", "IT register"])), "console import")
  expect(/already contains everything/.test(menu(["Whole ontology", "Import from a file", "Add to", "Back"], [path])), "console repeat")
  menu(["Whole ontology", "Undo an import", "Back", "Back"], [])
  expect(/Import undone/.test(menu(["Whole ontology", "Undo an import", "IT register", "Yes", "Back"], [])), "console undo")
  same(desk.items("instances").length, 0)
  menu(["Whole ontology", "Import from a file", "Back", "Back"], [path])
  expect(!desk.run("vocabulary").imports.some(i => !i.undone), "Back from the use question saves nothing")
  expect(/imported as the basis/.test(menu(["Whole ontology", "Import from a file", "Use as the basis", "Yes", "Back"], [path, "Ana", "IT register"])), "console basis")
  same(desk.run("vocabulary").imports.filter(i => !i.undone).map(i => i.authority), ["primary"])
  var second = base + "/second.ttl"
  io.writeFileString(second, foreign.replace("Ledger", "Archive"))
  expect(/already the basis/.test(menu(["Whole ontology", "Import from a file", "Use as the basis", "Back"], [second])), "one basis")
  expect(/ · Basis/.test(menu(["Whole ontology", "Undo an import", "Basis", "Yes", "Back"], [])), "console undo basis")

  // Permissions, parameters and damaged files.
  same(origin.run("importApply", { scope: "model", content: host, token: "x", author: "Ana", note: "n" }).error, "revision_conflict")
  same(origin.run("importApply", { scope: "model", content: host, token: origin.run("importPreview", { scope: "model", content: host }).token, author: " ", note: "n" }).error, "invalid_attribution")
  same(origin.run("importPreview", { scope: "all", content: host }).error, "invalid_params")
  same(origin.run("importPreview", { scope: "model", mode: "replace", content: host }).error, "invalid_params")
  expect(origin.run("importPreview", { scope: "model", content: host }, { wikiaccess: "ro" }).ok, "read-only preview")
  expect(!origin.run("importApply", { scope: "model", content: host, token: "x", author: "Ana", note: "n" }, { wikiaccess: "ro" }).ok, "read-only apply")
  var status = origin.run("status")
  expect(origin.run("delete", { revision: status.local.revision }).ok && io.fileExists(origin.file), "deleting the page ontology keeps imports")
  io.writeFileString(origin.file, "{")
  same(origin.run("model", {}).error, "invalid_import_store")
  print("wiki ontology import: " + checks + " checks passed")
} finally {
  io.rm(base)
}
