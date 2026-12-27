// End-to-end family operations with disposable, reciprocally authorized primary roots.
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")
var grants = getEnv("MINIA_FAMILY_GRANTS")
var home = String(new java.io.File(grants).getParent())
var folder = home + "/catalog"
var a = home + "/first"
var b = home + "/second"
var checks = 0

// A failed check must exit the launcher with a nonzero code.
function checkFamily(condition, label) {
  if (!condition) throw new Error(label)
  checks++
}

// Check both operation metadata and runtime dispatch.
function op(id, params, deny) {
  var result = runner.execute(runner.spec("family." + id, params || {}), { confirm: true })
  checkFamily(result.ok === !deny, id + " " + JSON.stringify(result))
  return result
}

// Materialize two independent ontology sources with equivalent vocabulary.
function fixture(path, dependency) {
  io.mkdir(path)
  io.writeFileString(path + "/schema.md", "---\nproduct: private-value\n---\n# Schema\n")
  io.writeFileString(path + "/guide.md", "# Widget\n\nWidget requires " + dependency + ".\n")
  io.mkdir(path + "/docs")
  io.writeFileString(path + "/docs/shared.md", "# Common\n\nIdentical text.\n")
  var instance = new MiniAWikiOps({ wikiroot: path, wikiaccess: "rw", wikiretrievalv2: true,
    wikiontology: true, wikiunifiedretrieval: true })
  for (var operation of ["wiki.reindex", "ontology.reconcile"]) {
    var result = instance.execute(instance.spec(operation, {}), { confirm: true })
    checkFamily(result.ok, operation)
  }
  return instance
}

try {
  var runner = fixture(a, "Engine")
  var other = fixture(b, "Motor")
  var catalog = new MiniAFamilies(folder, "scope", function() { return true })
  var key = "definition:app/version"
  var rel = { subject: "Widget", predicate: "requires", object: "Part" }
  var pin = catalog.publish("alpha", 1, { "definition:app/version": "one", "pattern:app/uses": rel },
    [], { "definition:app/version": "schema", "pattern:app/uses": "docs" })
  var next = catalog.publish("alpha", 2, { "definition:app/version": "two" })
  var child = catalog.publish("view", 1, {}, [{ pin: pin, sources: ["docs"] }])
  var diamond = catalog.publish("wide", 1, {}, [child, { pin: pin, modules: ["definition"] }])
  checkFamily(Object.keys(catalog.resolve([child]).entries).length === 1, "narrow import")
  checkFamily(Object.keys(catalog.resolve([diamond]).entries).length === 2, "wider diamond")
  var policy = { root: a, origin: "first", capture: true, directory: folder, scope: "scope", select: true, publish: true, materialize: true,
    contract: "test", pins: [pin, next, child, diamond], peers: { second: b } }
  var peer = { root: b, origin: "second", directory: folder, scope: "scope", select: true, contract: "test", pins: [pin], shareWith: [a] }
  io.writeFileJSON(grants, [policy, peer])
  var initial = op("attach", { pins: [pin], revision: 0 })
  checkFamily(initial.revision === 1, "revision")
  var edges = op("graph", { subject: "Widget", object: "Part" })
  checkFamily(edges.paths.length === 1 && edges.edges[0].provenance.localEvidence === false, "directed path")
  checkFamily(!op("graph", { subject: "Part", object: "Widget" }).paths.length, "reverse traversal")
  checkFamily(op("impact", { pin: pin }).dependents.includes(diamond), "transitive impact")
  op("edit", { key: key, decision: "local", value: "local", revision: 1 })
  var change = { pins: [next], revision: 2 }
  checkFamily(op("preview", change).conflicts.includes(key), "three-way dispute")
  op("attach", change, true)
  change.resolutions = { "definition:app/version": "local" }
  checkFamily(op("rebase", change).effective[key] === "local", "explicit local correction")
  op("edit", { key: key, decision: "local", value: "two", revision: 3 })
  var preview = op("decomposePreview", { pins: [next] })
  checkFamily(preview.equivalent && preview.removed.includes(key), "decomposition preview")
  op("decompose", { pins: [next], revision: 4, digest: preview.digest })
  checkFamily(op("status").effective[key] === "two", "equivalence")
  checkFamily(op("materialize", { revision: 5 }).effective[key] === "two", "materialization")
  checkFamily(op("rollback", { revision: 6, target: 1 }).effective[key] === "one", "history")
  var second = other.execute(other.spec("family.attach", { pins: [pin], revision: 0 }), { confirm: true })
  checkFamily(second.ok, "second root")
  var documents = op("propose", { name: "manual", version: 1, documents: "docs/,guide.md", peers: ["second"] })
  checkFamily(Object.keys(documents.proposal.entries).length === 1 && documents.proposal.optional.length === 2, "common sections")
  op("propose", { name: "manual", version: 1, documents: "../second/guide.md" }, true)
  var headers = op("propose", { name: "manual", version: 1, documents: "schema.md" })
  var reviewed = op("publish", { name: "manual", version: 1, documents: "schema.md", digest: headers.digest })
  var keyName = MiniAFamilies.pageKey("schema.md")
  var shape = headers.proposal.entries[keyName]
  checkFamily(shape.fields[0].name === "product" && !JSON.stringify(shape).includes("private-value"), "structure privacy")
  var pages = ["schema.md", "unknown.md"].map(path => ({ source: { id: "local" }, rule: { name: path },
    page: { path: path, metadata: { product: "other" } } }))
  var shapes = MiniAFamilies.inventory(pages, true)
  var view = { entries: headers.proposal.entries, conflicts: {} }
  checkFamily(MiniAFamilies.order(pages, view, shapes)[0] === pages[1], "prioritize renamed pages")
  checkFamily(MiniAFamilies.plan(view, shapes).some(row => row.key === keyName && row.status === "exact"), "schema equality")
  var request = { name: "shared", version: 1, peers: ["second"] }
  var draft = op("propose", request)
  checkFamily(Object.keys(draft.proposal.entries).length === 1 && !draft.proposal.independentConfirmation, "common")
  var promotion = op("propose", Object.assign({}, request, { promote: true }))
  checkFamily(Object.keys(promotion.proposal.entries).length === 1, "independent witnesses")
  peer.origin = "first"
  io.writeFileJSON(grants, [policy, peer])
  var repeated = op("propose", Object.assign({}, request, { promote: true }))
  checkFamily(!Object.keys(repeated.proposal.entries).length, "repeated origin")
  request.digest = draft.digest
  op("publish", request)
  var result = op("federate", { query: "Widget", peers: ["second"] })
  checkFamily(result.local.length === 2 && result.vocabulary.length === 1 && result.vocabulary[0].participants.length === 2, "federation")
  op("suggest")
  checkFamily(op("suggest", { query: "wide" }).suggestions[0].pin === diamond, "label ranking")
  peer.shareWith = []
  io.writeFileJSON(grants, [policy, peer])
  op("propose", request, true)
  op("federate", { query: "Widget", peers: ["second"] }, true)
  var mapping = { revision: 7, key: key, decision: "map", identifier: "Widget", path: "guide.md", line: 3 }
  op("review", Object.assign({}, mapping, { line: 2 }), true)
  checkFamily(op("review", mapping).reviews[key].state === "reviewed", "reviewed mapping")
  io.writeFileString(a + "/guide.md", "# Changed")
  var blocked = op("status")
  checkFamily(["stale", "unavailable"].includes(blocked.reviews[key].state) && !blocked.reviews[key].identifier &&
    !blocked.selected.reviews, "stale mapping")
  // Drive the same chooser adapter as the terminal and check that revocable data stays out of history.
  global.__mini_a_wikiman_lib_mode = true
  load("js/session/mini-a-wikiman.js")
  var output = []
  var manager = new MiniAWikiMan({ wikiroot: a, wikiaccess: "rw" }, {
    print: value => output.push(value), ask: () => "", choose: (label, options) => options.indexOf("Continue")
  })
  manager.runOperation("family.preview", false)
  checkFamily(output.some(row => row && row.effective && row.effective[key] === "one"), "guided preview")
  checkFamily(!manager.history.length && !manager._lastReplay, "revocable history")

  // Select only the reviewed schema in the other wiki, then revoke it before reading the report.
  peer.pins.push(reviewed.pin)
  io.writeFileJSON(grants, [policy, peer])
  var select = other.spec("family.attach", { pins: [reviewed.pin], modules: ["structure"], revision: 1 })
  checkFamily(other.execute(select, { confirm: true }).ok, "schema attachment")
  var host = MiniAFamilies.host(other.targetConfig())
  try {
    var pending = {}
    checkFamily(host.order(pages, pending)[0] === pages[1], "cross-wiki page ordering")
    checkFamily(pending.delta().localEvidence === false, "no claim from schema")
    peer.pins.pop()
    io.writeFileJSON(grants, [policy, peer])
    var denied = false
    try {
      pending.delta()
    } catch (error) {
      denied = true
    }
    checkFamily(denied, "revoked schema report")
  } finally {
    host.close()
  }
  print("Family lifecycle checks passed " + checks)
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
}
