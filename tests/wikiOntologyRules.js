// Reviewed rules about predicates and classes. They describe and check, and never create relationships.
load("js/wiki/mini-a-wikiops.js")

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-rules").toFile().getCanonicalPath())
var checks = 0

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 900))
  checks++
}

function same(actual, wanted, label) {
  expect(JSON.stringify(actual) === JSON.stringify(wanted), [label, actual, wanted])
}

function run(operation, params) {
  var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true })
  return ops.execute(ops.spec(operation, params || {}), { confirm: true })
}

function edit(params) {
  var open = run("ontology.query", { browse: "index" })
  return run("ontology.curate", Object.assign({ decision: "add", snapshot: open.snapshot, author: "Reviewer", note: "Rule" }, params))
}

function add(subject, predicate, object) {
  return edit({ subject: subject, predicate: predicate, object: object })
}

function rows(view) {
  return run("ontology.model", { view: view, limit: 500 }).items
}

try {
  io.writeFileString(root + "/Guide.md", "# Guide\n\nAcme is a Supplier\nWidget is a Product\nHybrid is a Supplier\nHybrid is a Product\n")
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "setup")
  expect(run("ontology.query", { browse: "index" }).constraints.includes("inverseOf"), "offered to every editor")
  ;["supplies", "suppliedBy", "partner"].forEach(name => expect(add(name, "declaredAs", "predicate").ok, name))
  same(add("inverseOf", "declaredAs", "predicate").error, "reserved_predicate")

  // Reject incomplete, contradictory and repeated rules.
  same(add("unknown", "inverseOf", "supplies").error, "unknown_predicate")
  same(add("supplies", "inverseOf", "unknown").error, "unknown_predicate")
  same(add("supplies", "inverseOf", "supplies").error, "invalid_relationship")
  same(add("supplies", "characteristic", "reflexive").error, "invalid_characteristic")
  same(add("unknown", "characteristic", "transitive").error, "unknown_predicate")
  expect(add("supplies", "inverseOf", "suppliedBy").ok, "inverse")
  same(add("suppliedBy", "inverseOf", "supplies").error, "constraint_exists")
  same(add("partner", "inverseOf", "supplies").error, "constraint_exists")
  expect(add("partner", "characteristic", "symmetric").ok && add("partner", "characteristic", "transitive").ok, "characteristics")
  same(add("partner", "characteristic", "symmetric").error, "duplicate_relationship")

  // A predicate that a rule names cannot disappear, on either side of the rule.
  var edges = run("ontology.query", { browse: "index", limit: 500 }).edges
  var declared = edges.find(e => e.predicate === "declaredAs" && e.subject.value === "suppliedBy")
  same(edit({ decision: "reject", id: declared.claim }).error, "predicate_in_use")
  same(edges.filter(e => e.predicate === "inverseOf").map(e => [e.subject.kind, e.object.kind]), [["predicate", "predicate"]])

  // Rules add no relationship in either direction.
  expect(add("Acme", "supplies", "Widget").ok && add("Acme", "partner", "Hybrid").ok, "facts")
  var relations = rows("relations").filter(r => ["supplies", "suppliedBy", "partner"].includes(r.predicate)).map(r => [r.subject.label, r.predicate, r.object.label])
  same(relations.sort((a, b) => a[1] < b[1] ? -1 : 1), [["Acme", "partner", "Hybrid"], ["Acme", "supplies", "Widget"]])
  same(rows("axioms").filter(a => ["inverseOf", "characteristic"].includes(a.kind)).map(a => [a.property, a.value, a.status]).sort(),
    [["partner", "symmetric", "manual"], ["partner", "transitive", "manual"], ["supplies", "suppliedBy", "manual"]])

  // Classes that share nothing are checked in the whole model, including inherited classes.
  expect(!rows("issues").some(i => i.kind === "disjoint_classes"), "nothing to report yet")
  expect(add("Supplier", "subClassOf", "Company").ok, "parent")
  same(add("Supplier", "disjointWith", "Supplier").error, "invalid_relationship")
  same(add("Company", "disjointWith", "Supplier").error, "related_classes")
  expect(add("Company", "disjointWith", "Product").ok, "disjoint")
  same(add("Product", "disjointWith", "Company").error, "constraint_exists")
  var issues = rows("issues").filter(i => i.kind === "disjoint_classes")
  expect(issues.length === 1 && /hybrid/i.test(issues[0].detail) && !/acme|widget/i.test(issues[0].detail), issues)

  // The editor flags the statements of the same source and offers to reject one.
  expect(add("Mixed", "type", "Supplier").ok && add("Mixed", "type", "Product").ok, "manual entry")
  var view = run("ontology.query", { browse: "index", limit: 500 })
  var flagged = view.edges.filter(e => e.violations && e.predicate === "type")
  same(flagged.map(e => [e.subject.value, e.object.value]).sort(), [["Mixed", "Product"], ["Mixed", "Supplier"]])
  var options = run("ontology.query", { browse: "suggestions", limit: 100 }).items.filter(o => o.reason === "disjoint_classes")
  same(options.map(o => o.action), ["reject", "reject"])

  // OWL carries the rules. An undone rule leaves the model.
  var turtle = run("ontology.export").data
  io.writeFileString(getEnv("RULES_TURTLE") || root + "/out.ttl", turtle)
  ;[/vocabulary:supplies> owl:inverseOf <[^>]*suppliedBy> \./, /vocabulary:partner> a owl:TransitiveProperty \./, /vocabulary:partner> a owl:SymmetricProperty \./,
    /class:company-[^>]*> owl:disjointWith <[^>]*class:product-[^>]*> \./].forEach(pattern => expect(pattern.test(turtle), String(pattern)))
  var rule = view.edges.find(e => e.predicate === "disjointWith")
  expect(edit({ decision: "reject", id: rule.claim }).ok, "reject rule")
  expect(!rows("issues").some(i => i.kind === "disjoint_classes") && !/disjointWith/.test(run("ontology.export").data), "rule removed")

  // The console asks for the values each rule needs.
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  function menu(choices, answers) {
    var man = new MiniAWikiMan({ wikiroot: root, wikiaccess: "rw", wikiontology: true }, {
      choose: function(label, options) {
        var pick = choices.shift()
        var found = options.findIndex(option => option.includes(pick))
        expect(found >= 0, [label, pick, options])
        return found
      }, ask: () => answers.shift(), print: () => {} })
    var params = man.curate(new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true }))
    same([choices, answers], [[], []], "prompts")
    return [params.subject, params.predicate, params.object]
  }
  same(menu(["Create taxonomy", "Constraint", "inverseOf", "requires", "partner"], ["Reviewer", "Why"]), ["requires", "inverseOf", "partner"])
  same(menu(["Create taxonomy", "Constraint", "characteristic", "partner", "symmetric"], ["Reviewer", "Why"]), ["partner", "characteristic", "symmetric"])
  same(menu(["Create taxonomy", "Constraint", "disjointWith"], ["Company", "Product", "Reviewer", "Why"]), ["Company", "disjointWith", "Product"])
  same(menu(["Create taxonomy", "Constraint", "maxCardinality", "partner"], ["3", "Reviewer", "Why"]), ["partner", "maxCardinality", "3"])
  print("Ontology rules: " + checks + " checks passed")
} finally {
  io.rm(root)
}
