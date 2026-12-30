// Reviewed class vocabularies: parsing, combining, import with undo, and suggestions from a simulated model.
load("mini-a.js")
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-ontology-vocabulary.js"))

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-vocabulary").toFile().getCanonicalPath())
var file = root + "/.mini-a-wiki-state/ontology-vocabulary.json"
var vocabulary = MiniAOntologyVocabulary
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

function run(operation, params, args) {
  var runner = new MiniAWikiOps(merge({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiretrievalv2: true }, args))
  return runner.execute(runner.spec(operation, params || {}), { confirm: true })
}

function names(view) {
  return run("ontology.model", { view: view, limit: 500 }).items.filter(c => !c.document).map(c => c.label)
}

// Parsing
var turtle = [
  "@prefix ex: <http://example.org/v#> .",
  "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>",
  "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
  "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
  "ex:Service a owl:Class ; rdfs:label \"Serviço\"@pt, \"Service\"@en ; # a comment",
  "  rdfs:comment \"\"\"A \"program\"\nthat runs.\"\"\" ; rdfs:subClassOf ex:Asset, [ a owl:Restriction ; owl:minCardinality 1 ] .",
  "ex:Asset a owl:Class ; owl:oneOf ( ex:a ex:b ) ; .",
  "ex:DataStore a skos:Concept ; skos:altLabel \"database\", 'DB' ; skos:broader ex:Asset .",
  "ex:Queue a skos:Concept . ex:Asset skos:narrower ex:Queue .",
  "ex:x.y ex:p 1.5, true, -3e2 . [] a owl:AllDisjointClasses ."].join("\n")
var parsed = vocabulary.parse(turtle)
same([parsed.format, parsed.classes.map(c => c.name)], ["turtle", ["Asset", "Data Store", "Queue", "Service"]])
same(parsed.classes[3], { name: "Service", parents: ["Asset"], labels: ["Serviço"], definition: "A \"program\" that runs." })
same(parsed.classes[1], { name: "Data Store", parents: ["Asset"], labels: ["database", "DB"] })
same(parsed.classes[2].parents, ["Asset"])
expect(parsed.ignored > 0, "ignored statements are counted")
;["<a", "@prefix x: <y> . x:a x:b", "x:a x:b x:c .", "@prefix x: <y> . x:a a \"open"].forEach(text => fails(() => vocabulary.parse(text, "turtle"), "invalid_turtle"))
;["", "just text", "classes: 3", "a: ["].forEach(text => fails(() => vocabulary.parse(text), "invalid_vocabulary"))
fails(() => vocabulary.parse("{", "json"), "invalid_vocabulary")
fails(() => vocabulary.parse("classes: []"), "vocabulary_empty")
fails(() => vocabulary.parse("x", "xml"), "invalid_params")
fails(() => vocabulary.parse(Array(1048578).join("x")), "vocabulary_limit")
same(vocabulary.parse("- name: One\n  label: no\n- Two").classes.map(c => c.name), ["One"])

// Bad rows are reported and the others kept.
var mixed = vocabulary.normalize([{ name: "A", parent: "B", labels: ["x", "B"] }, { name: "B", parent: "A", labels: ["x"] }, { name: "a" }, { name: "9" }, { name: "C", parent: "Z" }])
same(mixed.classes.map(c => [c.name, c.parents, c.labels]), [["A", ["B"], ["x"]], ["B", [], []], ["C", [], []]])
same(mixed.issues.map(i => i.kind), ["duplicate_class", "invalid_name", "label_is_class", "ambiguous_label", "hierarchy_cycle", "unknown_parent"])

// The newer document wins in both directions.
var old = vocabulary.normalize([{ name: "Parameter", definition: "Old.", labels: ["option", "flag"] }, { name: "Host", labels: ["machine"] }]).classes
var split = vocabulary.combine(old, vocabulary.normalize([{ name: "Option" }]).classes).classes
same(split.map(c => [c.name, c.labels]), [["Host", ["machine"]], ["Option", []], ["Parameter", ["flag"]]])
var folded = vocabulary.combine(old, vocabulary.normalize([{ name: "Server", labels: ["host"] }]).classes).classes
same(folded.map(c => [c.name, c.labels]), [["Parameter", ["option", "flag"]], ["Server", ["host", "machine"]]])
same(vocabulary.combine(old, vocabulary.normalize([{ name: "Parameter", labels: ["setting"] }]).classes).classes[1].definition, "Old.")
same(vocabulary.parse(vocabulary.text(old)).classes, old, "written text")
same(vocabulary.parse(vocabulary.text([{ name: "yes: no", definition: "# not a comment", parents: [], labels: ["on", "null"] }])).classes[0].labels, ["on", "null"])

try {
  io.mkdir(root + "/docs")
  io.writeFileString(root + "/docs/options.md", "# Options\n\n| Option | Description |\n|---|---|\n| `cacheSize` | Entries kept. |\n| `retryLimit` | Attempts made. |\n")
  io.writeFileString(root + "/docs/settings.md", "# Settings\n\n| Setting | Description |\n|---|---|\n| `cacheSize` | Entries kept in memory. |\n| `logLevel` | Detail of the log. |\n")
  io.writeFileString(root + "/docs/hosts.md", "# Hosts\n\n| Host | Purpose |\n|---|---|\n| Relay | Forwards mail. |\n\n## Services\n\n| Service | Purpose |\n|---|---|\n| Relay | Forwards events. |\n")
  var wm = new MiniAWikiManager({ root: root, access: "rw", wikiontology: true, wikiretrievalv2: true, usegraph: false })
  wm.reindex()
  expect(run("ontology.reconcile").ok, "facts")
  var before = names("classes")
  expect(before.includes("option") && before.includes("setting"), before)
  same(run("ontology.vocabulary").classes, [])

  // A preview never writes.
  var content = "classes:\n  - name: Configuration parameter\n    definition: A named value that changes behaviour.\n    labels: [Options, setting]\n    parent: Artifact\n  - name: Artifact\n"
  var preview = run("ontology.importPreview", { content: content })
  expect(preview.ok && !io.fileExists(file), preview)
  same([preview.changes.added, preview.format], [["Artifact", "Configuration parameter"], "yaml"])
  same(preview.effect.members, [{ name: "Artifact", entries: 0 }, { name: "Configuration parameter", entries: 3 }])
  expect(preview.effect.uncovered.includes("host") && !preview.effect.uncovered.includes("option"), preview.effect)
  same(names("classes"), before, "preview leaves the model alone")

  // Writes need the exact preview, an author and a note.
  var decision = { content: content, token: preview.token, author: "Reviewer", note: "One name for parameters" }
  same(run("ontology.importApply", Object.assign({}, decision, { content: content.replace("A named", "Some") })).error, "revision_conflict")
  same(run("ontology.importApply", Object.assign({}, decision, { author: " " })).error, "invalid_attribution")
  same(run("ontology.importApply", decision, { wikiaccess: "ro" }).ok, false)
  expect(!io.fileExists(file), "rejected imports write nothing")
  var claims = JSON.stringify(run("ontology.query", { limit: 100 }).items)
  expect(run("ontology.importApply", decision).ok, "import")
  same(run("ontology.importApply", decision).error, "revision_conflict")
  same(run("ontology.importPreview", { content: content }).changes, { added: [], removed: [], changed: [] })
  same(JSON.stringify(run("ontology.query", { limit: 100 }).items), claims, "statements stay the same")

  // The model uses the reviewed names, parents and definitions.
  var classes = run("ontology.model", { view: "classes", limit: 500 }).items.filter(c => !c.document)
  var parameter = classes.find(c => c.label === "Configuration parameter")
  same([parameter.status, parameter.members, parameter.definitions[0]], ["manual", 3, "A named value that changes behaviour."])
  expect(!classes.some(c => ["option", "setting"].includes(c.label)) && ["Options", "option", "setting"].every(l => parameter.alternatives.includes(l)), parameter)
  same(run("ontology.model", { view: "instances", "class": "configuration parameter" }).total, 3)
  var link = run("ontology.model", { view: "taxonomy", limit: 500 }).items.find(t => t.subject.label === "Configuration parameter")
  same([link.object.label, link.status, link.basis], ["Artifact", "manual", "vocabulary"])
  var detail = run("ontology.model", { view: "detail", id: parameter.id })
  expect(detail.evidence.some(e => e.source === "Reviewed vocabulary" && e.quote === parameter.definitions[0]), detail.evidence)
  expect(/rdfs:label "Configuration parameter"/.test(run("ontology.export").data), "export")

  // The export can be read back with the same classes.
  var again = vocabulary.parse(run("ontology.export").data)
  expect(again.classes.some(c => c.name === "Configuration parameter" && c.parents.includes("Artifact") && c.labels.includes("setting")), again.classes)
  var fromJson = vocabulary.parse(JSON.stringify(run("ontology.export", { format: "json" }).data))
  expect(fromJson.classes.some(c => c.name === "Configuration parameter" && c.parents.includes("Artifact")), fromJson.classes)

  // One class name for two things is a reviewed decision, but a strict lookup still sees both.
  var lookup = { question: "What is Relay?", ontologyLookup: { name: "Relay", property: "definition" } }
  var strict = run("wiki.answer", lookup, { wikiunifiedretrieval: true })
  var second = "classes:\n  - name: Component\n    labels: [host, service]\n"
  var next = run("ontology.importPreview", { content: second })
  same(next.changes.removed, [])
  expect(run("ontology.importApply", { content: second, token: next.token, author: "Reviewer", note: "Components" }).ok, "second import")
  same(run("wiki.answer", lookup, { wikiunifiedretrieval: true }).ontologyLookup, strict.ontologyLookup, "lookup")

  // Undo steps back one version at a time and checks the revision.
  var state = run("ontology.vocabulary")
  same([state.versions.length, state.classes.length], [2, 3])
  same(run("ontology.importUndo", { id: state.versions[1].id, revision: state.revision }).error, "revision_conflict")
  same(run("ontology.importUndo", { id: state.versions[0].id, revision: "x" }).error, "revision_conflict")
  expect(run("ontology.importUndo", { id: state.versions[0].id, revision: state.revision }).ok, "undo")
  state = run("ontology.vocabulary")
  same(state.classes.map(c => c.name), ["Artifact", "Configuration parameter"])
  var replaced = run("ontology.importPreview", { content: second, mode: "replace" })
  same(replaced.changes, { added: ["Component"], removed: ["Artifact", "Configuration parameter"], changed: [] })
  expect(run("ontology.importUndo", { id: state.versions[1].id, revision: state.revision }).ok, "undo first")
  same(names("classes"), before, "undo restores the model")
  same(run("ontology.importUndo", { id: "x", revision: "x" }).error, "nothing_to_undo")

  // Suggestions need the host switch. The reply is only text for review.
  same(run("ontology.induce").error, "advisor_disabled")
  var complete = MiniADiscoveryModel.complete
  var resolve = MiniADiscoveryModel.resolve
  var requests = []
  var reply
  MiniADiscoveryModel.resolve = () => ({ descriptor: { model: "simulated", recipient: "local", role: "main" }, config: {} })
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    requests.push(JSON.parse(body.messages[1].content))
    return { content: isFunction(reply) ? reply() : reply, input: 100, output: 50 }
  }
  try {
    reply = { classes: [{ name: "Parameter", definition: "A named value.", parent: "Artifact", labels: ["option", "setting", "invented"] },
      { name: "Artifact", definition: "Something made.", parent: null, labels: [] }] }
    var draft = run("ontology.induce", {}, { wikiontologyadvisor: true })
    expect(draft.ok && draft.dryRun && !run("ontology.vocabulary").classes.length, draft)
    same([draft.modelCalls, draft.inputTokens, draft.issues.map(i => i.kind)], [1, 100, ["unknown_label"]])
    expect(draft.uncovered.includes("host") && !/invented/.test(draft.content), draft)
    var sent = requests[0].inventory.find(row => row.label === "option")
    same([sent.entries, sent.examples], [2, ["cacheSize", "retryLimit"]])
    var reviewed = run("ontology.importPreview", { content: draft.content })
    same(reviewed.changes.added, ["Artifact", "Parameter"])
    ;["not json", "{\"classes\":3}", "[]"].forEach(function(text) {
      reply = text
      same(run("ontology.induce", {}, { wikiontologyadvisor: true }).error, "advisor_invalid_response")
    })
    reply = { classes: [] }
    same(run("ontology.induce", {}, { wikiontologyadvisor: true }).error, "vocabulary_empty")
    reply = () => { throw { discoveryCode: "deadline" } }
    same(run("ontology.induce", {}, { wikiontologyadvisor: true }).error, "advisor_deadline")
    // A decision made during the call makes the suggestion out of date.
    reply = function() {
      var open = run("ontology.query")
      expect(run("ontology.curate", { decision: "add", snapshot: open.snapshot, subject: "Relay", predicate: "declaredAs", object: "entity", author: "Reviewer", note: "Meanwhile" }).ok, "edit")
      return { classes: [{ name: "Parameter", labels: [] }] }
    }
    same(run("ontology.induce", {}, { wikiontologyadvisor: true }).error, "advisor_stale")
  } finally {
    MiniADiscoveryModel.complete = complete
    MiniADiscoveryModel.resolve = resolve
  }

  // The console offers the same steps. Mistakes return to its menu and Back saves nothing.
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  function menu(choices, answers, args) {
    var shown = []
    var man = new MiniAWikiMan(Object.assign({ wikiroot: root, wikiaccess: "rw", wikiontology: true }, args), {
      choose: function(label, options) {
        var pick = choices.shift()
        var found = options.findIndex(option => option.includes(pick))
        expect(found >= 0, "Menu " + label + " offers " + pick + " in " + options)
        return found
      },
      ask: () => answers.shift(),
      print: value => shown.push(isString(value) ? value : JSON.stringify(value)) })
    man.runOperation("ontology.vocabulary")
    same([choices.length, answers.length], [0, 0], shown.join(" | ").slice(0, 900))
    return shown.join("\n")
  }
  var source = root + "/classes.yaml"
  var copy = root + "/copy.yaml"
  io.writeFileString(source, content)
  expect(/File not found/.test(menu(["Import from a file", "Back"], [root + "/none.yaml"])), "missing file")
  menu(["Import from a file", "Back", "Back"], [source])
  expect(/Read-only preview/.test(menu(["Import from a file", "Add to the current", "Back"], [source], { wikiaccess: "ro" })), "read-only import")
  menu(["Import from a file", "Add to the current", "No", "Back"], [source, "Reviewer", "From a file"])
  same(run("ontology.vocabulary").classes.length, 0, "declined import")
  expect(/Vocabulary saved/.test(menu(["Import from a file", "Add to the current", "Yes", "Save the vocabulary", "Back"], [source, "Reviewer", "From a file", copy])), "console import")
  same(vocabulary.parse(io.readFileString(copy)).classes, run("ontology.vocabulary").classes, "saved file")
  expect(/Import undone/.test(menu(["Undo the last import", "Yes", "Back"], [])), "console undo")
  same(run("ontology.vocabulary").classes.length, 0)

  // A damaged store is reported and never replaced.
  io.writeFileString(file, "{broken")
  same(run("ontology.vocabulary").error, "invalid_vocabulary_store")
  same(run("ontology.importPreview", { content: content }).error, "invalid_vocabulary_store")
  same(io.readFileString(file), "{broken")
  print("Ontology vocabulary: " + checks + " checks passed")
} finally {
  io.rm(root)
}
