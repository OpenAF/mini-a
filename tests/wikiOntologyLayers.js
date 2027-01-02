// Shared ontology layers: stable identifiers, review decisions and releases for separate customer scopes.
// Run with: python3 -B tests/wikiOntologyLayers.py
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")

var grants = getEnv("MINIA_FAMILY_GRANTS")
var home = String(new java.io.File(grants).getParent())
var checks = 0

function expect(value, label) {
  if (!value) throw new Error("Failed: " + (isString(label) ? label : JSON.stringify(label)))
  checks++
}

// Check that an action stops with the expected reason.
function refuses(action, reason, label) {
  var message
  try {
    action()
  } catch (error) {
    message = String(error.message || error)
  }
  expect(isString(message) && (!reason || message.includes(reason)), (label || reason) + " got " + message)
}

function folder(name) {
  io.mkdir(home + "/" + name)
  return home + "/" + name
}

var open = (name, scope, allowed) => new MiniAFamilies(folder(name), scope, allowed || (() => true))
var kind = (id, name, extra) => merge({ id: id, name: name, labels: [], definitions: [], parents: [] }, extra || {})
var content = (classes, entries, relations, rules) => MiniAOntologyImport.normalize({ classes: classes, entries: entries || [], relations: relations || [], rules: rules || [] }).content
var byName = (item, name) => item.content.classes.concat(item.content.entries).find(row => row.name === name)
var local = name => "urn:mini-a:wiki:class:" + name.toLowerCase() + "-0000000001"

// Prepare, check and publish one version through a catalog.
function release(catalog, name, version, source, parents, options) {
  var previousPin = version > 1 && catalog.find(name, version - 1)
  var previous = previousPin && catalog.layers([previousPin]).find(layer => layer.pin === previousPin).entry
  var made = MiniAOntologyLayers.prepare(merge({ name: name, version: version, content: source, ancestors: catalog.layers(parents || []), previous: previous }, options || {}))
  if (made.unresolved.length) return made
  var entries = {}
  entries["ontology:" + name] = made.entry
  made.pin = catalog.publish(name, version, entries, parents || [])
  return made
}

// Shared identifiers, a parent of parents and an ancestor reached by two routes.
function diamond() {
  var base = open("base", "base-scope")
  var core = release(base, "finance-core", 1, content([kind(local("Party"), "Party"), kind(local("Client"), "Client", { parents: [{ id: local("Party") }] }),
    kind("https://example.org/fibo#Account", "Account")], [], [], [{ kind: "maxCardinality", subject: "hasOwner", value: "1" },
    { kind: "domainClass", subject: "hasOwner", value: "Account" }]), [], { title: "Finance" })
  expect(byName(core.entry, "Client").id.startsWith("urn:mini-a:ontology:finance-core:class:client-"), "minted identifier")
  expect(byName(core.entry, "Account").id === "https://example.org/fibo#Account", "outside identifier")
  expect(byName(core.entry, "Client").parents[0].id === byName(core.entry, "Party").id, "parent mapped")
  expect(core.entry.content.rules.length === 2 && core.entry.title === "Finance", "rules")

  var banking = release(base, "banking", 1, content([kind(local("Client"), "Client"), kind(local("Loan"), "Loan", { parents: [{ id: local("Client") }] })]), [core.pin])
  expect(banking.joined.length === 1 && byName(banking.entry, "Client").known === 1, "an inherited class is a reference")
  expect(byName(banking.entry, "Loan").parents[0].id === byName(core.entry, "Client").id, "link to an ancestor")
  var investments = release(base, "investments", 1, content([kind(local("Fund"), "Fund")]), [core.pin])
  var layers = base.layers([banking.pin, investments.pin])
  expect(layers.map(l => l.name).join() === "finance-core,banking,investments", "ancestors first, once")
  expect(base.layers([investments.pin, banking.pin]).map(l => l.digest).sort().join() === layers.map(l => l.digest).sort().join(), "parent order")
  expect(canonicalOf(layers[1].entry) === canonicalOf(banking.entry), "reads back the same")
  expect(Object.keys(base.resolve([banking.pin, investments.pin]).conflicts).length === 0, "no conflict")

  // An artifact in between without an ontology passes its parents on. A filter cannot split an ontology from its ancestors.
  var view = base.publish("view", 1, { "definition:app/x": "one" }, [banking.pin])
  expect(base.layers([view]).length === 2 && base.layers([{ pin: view, modules: ["definition"] }]).length === 0, "pass through")
  refuses(() => base.layers([{ pin: banking.pin, keys: ["ontology:banking"] }]), "layer_import_filtered")
  expect(base.layers([{ pin: core.pin, keys: ["ontology:finance-core"] }]).length === 1, "complete key filter")
  return { base: base, core: core, banking: banking, investments: investments }
}

function canonicalOf(value) {
  return MiniAEmbeddings.canonical(value)
}

// Renames keep identifiers. Removals and deprecations need a decision.
function versions(state) {
  var base = state.base
  var next = content([kind(local("Party"), "Party"), kind(local("Customer"), "Customer", { parents: [{ id: local("Party") }] }), kind("https://example.org/fibo#Account", "Account")])
  var open = release(base, "finance-core", 2, next)
  expect(open.unresolved.length === 1 && open.unresolved[0].name === "Client" && !base.find("finance-core", 2), "an unconfirmed rename is listed")
  refuses(() => release(base, "finance-core", 2, next, [], { renames: { Nobody: "Customer" } }), "layer_unknown_item")
  var two = release(base, "finance-core", 2, next, [], { renames: { Client: "Customer" } })
  expect(byName(two.entry, "Customer").id === byName(state.core.entry, "Client").id, "rename keeps the identifier")
  expect(byName(two.entry, "Customer").labels.includes("Client") && two.changes.renamed.length === 1, "old name stays as a label")
  expect(two.changes.rules.removed === 2, "removed rules are reported")

  // A child seeded from a wiki that still uses the old word joins the renamed class.
  var late = MiniAOntologyLayers.prepare({ name: "insurance", version: 1, content: content([kind(local("Client"), "Client"), kind(local("Policy"), "Policy", { parents: [{ id: local("Client") }] })]),
    ancestors: base.layers([two.pin]) })
  expect(late.joined[0].inherited === "Customer", "join by an earlier name")

  // Deprecated items remain until someone removes them.
  var shorter = content([kind(local("Party"), "Party"), kind(local("Customer"), "Customer")])
  expect(release(base, "finance-core", 3, shorter).unresolved[0].name === "Account", "missing item")
  var three = release(base, "finance-core", 3, shorter, [], { deprecate: { Account: "Party" } })
  expect(byName(three.entry, "Account") && three.entry.deprecated[0].replacedBy === byName(three.entry, "Party").id && three.entry.deprecated[0].since === 3, "deprecated")
  expect(byName(three.entry, "Customer").labels.includes("Client"), "old name stays in later versions")
  var four = release(base, "finance-core", 4, shorter, [], { removals: ["label:Client"] })
  expect(byName(four.entry, "Account") && four.entry.deprecated[0].since === 3, "carried forward")
  expect(!byName(four.entry, "Customer").labels.length, "a label can be removed")
  var five = release(base, "finance-core", 5, shorter, [], { removals: ["Account"] })
  expect(!byName(five.entry, "Account") && !five.entry.deprecated.length && five.changes.removed[0].deprecatedBefore, "removed")

  // A name that returns is another item, and a retired identifier cannot return.
  var party = byName(five.entry, "Party").id
  var gone = release(base, "finance-core", 6, content([kind(local("Customer"), "Customer")]), [], { removals: ["Party"] })
  expect(!gone.changes.removed[0].deprecatedBefore, "removal without deprecation is visible")
  var back = release(base, "finance-core", 7, shorter)
  expect(byName(back.entry, "Party").id !== party, "new identifier for a returning name")
  refuses(() => release(base, "finance-core", 8, content([kind(party, "Party"), kind(local("Customer"), "Customer")])), "layer_foreign_item")

  // Two versions of one ancestor cannot meet, and the message names both routes.
  var newer = release(base, "insurance", 1, content([kind(local("Policy"), "Policy")]), [two.pin])
  refuses(() => base.layers([state.banking.pin, newer.pin]), "banking@1 > finance-core@1 and insurance@1 > finance-core@2")
  expect(Object.keys(base.resolve([state.banking.pin, newer.pin]).conflicts).includes("ontology:finance-core"), "catalog conflict")
}

// Only chosen entries leave a wiki, and links or rules never reveal the others.
function privacy(state) {
  var account = "https://example.org/fibo#Account"
  var source = content([kind(account, "Account"), kind(local("Idea"), "Idea", { weak: true })],
    [{ id: "urn:x:eur", name: "EUR", classes: [{ id: account }], labels: [], definitions: [], properties: { code: ["978"] } },
      { id: "urn:x:secret", name: "Secret Customer", classes: [{ id: account }], labels: [], definitions: [], properties: {} }],
    [{ s: "urn:x:secret", p: "uses", o: "urn:x:eur" }], [{ kind: "notMapsTo", subject: "Secret Customer", value: "EUR" }])
  var none = MiniAOntologyLayers.prepare({ name: "money", version: 1, content: source, ancestors: [] })
  expect(!none.entry.content.entries.length && none.excluded.entries === 2 && none.excluded.candidates === 1, "entries stay out by default")
  var some = MiniAOntologyLayers.prepare({ name: "money", version: 1, content: source, ancestors: [], entries: ["EUR"] })
  expect(byName(some.entry, "EUR").properties.code[0] === "978" && !JSON.stringify(some.entry).includes("Secret"), "only the chosen entry")
  expect(some.excluded.relations === 1 && some.excluded.rules === 1, "links and rules to private entries")
  refuses(() => MiniAOntologyLayers.prepare({ name: "money", version: 1, content: source, ancestors: [], entries: ["Nothing"] }), "layer_unknown_item")

  // Stored layers refuse extra fields, undefined references and a renamed ancestor.
  var publish = item => state.base.publish("bad", 1, { "ontology:bad": item }, [state.core.pin])
  var edited = change => {
    var item = clone(some.entry)
    change(item)
    return item
  }
  refuses(() => publish(edited(item => item.content.classes[0].source = "private.md")), "invalid_layer")
  refuses(() => publish(edited(item => item.exceptions.push({}))), "invalid_layer")
  refuses(() => publish(edited(item => item.content.classes.push({ id: "urn:x:none", name: "None", known: 1 }))), "layer_missing_reference")
  refuses(() => publish(edited(item => item.content.classes[0].name = "Konto")), "layer_renames_ancestor")
  refuses(() => state.base.publish("other", 1, { "ontology:bad": some.entry }, []), "", "key must match the name")
  expect(!state.base.find("bad", 1), "nothing was written")
}

// A release reaches two customers with other pins and the same digests.
function releases(state) {
  var base = state.base
  var pins = [state.banking.pin, state.investments.pin]
  var packed = MiniAOntologyLayers.pack(base.layers(pins, "export"), pins)
  expect(!packed.text.includes("base-scope") && !packed.text.includes(sha256("base-scope")) && !pins.some(pin => packed.text.includes(pin)), "no scope or pins")
  var a = open("customer-a", "scope-a")
  var b = open("customer-b", "scope-b")
  var preview = MiniAOntologyLayers.install(packed.text, a)
  expect(preview.ok && !preview.applied && preview.layers.every(l => l.state === "new") && !a.find("banking", 1), "preview writes nothing")
  refuses(() => MiniAOntologyLayers.install(packed.text, a, "0".repeat(64)), "release_not_reviewed")
  var first = MiniAOntologyLayers.install(packed.text, a, preview.digest)
  var second = MiniAOntologyLayers.install(packed.text, b, packed.digest)
  expect(first.applied && first.layers.every((l, i) => l.pin !== second.layers[i].pin && l.releaseDigest === second.layers[i].releaseDigest), "pins differ, digests match")
  expect(a.layers(first.roots.map(r => r.pin)).map(l => l.digest).join() === base.layers(pins).map(l => l.digest).join(), "same layers")
  expect(MiniAOntologyLayers.install(packed.text, a, packed.digest).layers.every(l => l.state === "present"), "repeat changes nothing")

  // A customer cannot use a pin of another scope, even inside one catalog directory.
  refuses(() => a.layers(pins), "", "base pin")
  refuses(() => a.layers([second.roots[0].pin]), "", "other customer's pin")
  refuses(() => open("customer-a", "scope-b").layers([first.roots[0].pin]), "", "other scope, same directory")
  refuses(() => open("base", "base-scope", action => action === "read").layers(pins, "export"), "", "export needs its own permission")

  // An interrupted copy completes on the next run. The first attempt stops after one layer.
  var c = open("customer-c", "scope-c")
  var left = 1
  var limited = { digest: c.digest, find: c.find, publish: function() {
    if (left-- < 1) throw new Error("stopped")
    return c.publish.apply(c, arguments)
  } }
  refuses(() => MiniAOntologyLayers.install(packed.text, limited, packed.digest), "stopped")
  expect(c.find("finance-core", 1) && !c.find("banking", 1), "stopped halfway")
  expect(MiniAOntologyLayers.install(packed.text, c, packed.digest).applied && c.find("banking", 1), "completed")

  // Another content under the same name and version stops the copy before it writes.
  var d = open("customer-d", "scope-d")
  release(d, "banking", 1, content([kind(local("Other"), "Other")]))
  expect(!MiniAOntologyLayers.install(packed.text, d).ok, "conflict in the preview")
  refuses(() => MiniAOntologyLayers.install(packed.text, d, packed.digest), "release_version_conflict")
  expect(!d.find("finance-core", 1), "no partial copy")

  // Changed files are refused completely.
  var tamper = change => {
    var value = JSON.parse(packed.text)
    change(value)
    return () => MiniAOntologyLayers.install(JSON.stringify(value), open("customer-e", "scope-e"), packed.digest)
  }
  refuses(tamper(v => v.layers[1].ontology.title = "Changed"), "release_digest_mismatch")
  refuses(tamper(v => v.layers.shift()), "release_missing_parent")
  refuses(tamper(v => v.roots.pop()), "invalid_release", "a layer without a root")
  refuses(tamper(v => v.layers[0].scope = "x"), "invalid_release", "extra field")
  refuses(tamper(v => {
    // Even a correct digest cannot carry content that a layer may not hold.
    v.layers = [v.layers[0]]
    v.roots = ["finance-core@1"]
    v.layers[0].ontology.content.classes[0].note = "private"
    v.layers[0].digest = MiniAOntologyLayers.digest("finance-core", 1, v.layers[0].ontology, [])
  }), "invalid_layer")
  refuses(() => MiniAOntologyLayers.install("{", a), "invalid_release")
  expect(!open("customer-e", "scope-e").find("finance-core", 1), "nothing written")
}

// Preview a selection and apply exactly what was reviewed.
function attach(run, pins, revision) {
  var preview = run("family.preview", { pins: pins })
  expect(preview.ok && preview.digest, preview)
  return run("family.attach", { pins: pins, revision: revision, digest: preview.digest })
}

// The reviewed operations work on a real wiki, and customer wikis stay unchanged.
function operations() {
  var root = folder("seed")
  var catalog = folder("seed-catalog")
  io.writeFileString(root + "/guide.md", "# Widget\n\nWidget is a kind of Product.\n\nWidget requires PrivateEngine.\n")
  var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true })
  var run = (id, params) => runner.execute(runner.spec(id, params || {}), { confirm: true })
  var policy = { root: root, directory: catalog, scope: "seed", contract: "test", pins: [], select: true, publish: true, materialize: true }
  io.writeFileJSON(grants, [policy])
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "seed wiki")

  var model = run("family.proposeOntology", { name: "products", version: 1 })
  expect(model.ok && model.proposal.entry.content.classes.length && !model.proposal.entry.content.entries.length, model)
  expect(!/guide\.md|PrivateEngine/.test(JSON.stringify(model.proposal.entry)), "no page or entry")
  expect(!run("family.publishOntology", { name: "products", version: 1, digest: "0" }).ok, "needs the reviewed digest")

  // A file works without the wiki's model.
  var file = home + "/core.ttl"
  io.writeFileString(file, "@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix x: <http://example.org/> .\n" +
    "x:Asset a owl:Class ; rdfs:label \"Asset\" . x:Bond a owl:Class ; rdfs:label \"Bond\" ; rdfs:subClassOf x:Asset .")
  var params = { name: "core", version: 1, contentfile: file }
  var proposal = run("family.proposeOntology", params)
  expect(proposal.ok && proposal.proposal.entry.content.classes.length === 2, proposal)
  var published = run("family.publishOntology", merge(params, { digest: proposal.digest }))
  expect(published.ok, published)

  // The next version needs access to the previous one and a decision for what is missing.
  io.writeFileString(file, "@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix x: <http://example.org/> .\nx:Asset a owl:Class ; rdfs:label \"Asset\" .")
  params.version = 2
  expect(run("family.proposeOntology", params).error.includes("Approve version 1"), "previous version must be approved")
  policy.pins = [published.pin]
  io.writeFileJSON(grants, [policy])
  var open = run("family.proposeOntology", params)
  expect(open.proposal.unresolved[0].name === "Bond" && run("family.publishOntology", merge(params, { digest: open.digest })).error.includes("Bond"), "open decision")
  params.deprecate = { Bond: "Asset" }
  var decided = run("family.proposeOntology", params)
  var second = run("family.publishOntology", merge(params, { digest: decided.digest }))
  expect(second.ok, second)
  expect(run("family.proposeOntology", merge(params, { version: 4 })).error.includes("Publish version 3"), "no gaps")

  // Attaching a layer makes it part of the model.
  policy.pins = [published.pin, second.pin]
  io.writeFileJSON(grants, [policy])
  var before = canonicalOf(run("ontology.export", { format: "json" }).data)
  expect(run("family.attach", { pins: [second.pin], revision: 0 }).error.includes("Preview this selection first"), "no attach without a preview")
  var attached = attach(run, [second.pin], 0)
  expect(attached.ok && attached.ontologies[0].name === "core" && attached.ontologies[0].deprecated === 1 && attached.ontologiesInModel === true, attached)
  var layered = run("ontology.export", { format: "json" })
  expect(layered.ok && canonicalOf(layered.data) !== before && layered.data.classes.find(c => c.label === "Asset").layer.version === 2, "in the model")
  expect(!run("family.materialize", { revision: 1 }).ok, "an ontology is never lost by a copy")
  expect(run("family.preview", { pins: [second.pin], sources: "x" }).ontologiesOmitted === 1, "a source filter is reported")
  expect(!run("family.preview", { pins: [published.pin, second.pin] }).ontologies, "two versions are refused")
  policy.publish = false
  io.writeFileJSON(grants, [policy])
  expect(!run("family.proposeOntology", params).ok, "customers cannot publish")
}

// Layers combine in a fixed order. Contradictions follow the rules for ancestors and siblings.
function combining(state) {
  var base = open("combine", "combine")
  var node = (name, parents) => kind(local(name), name, { parents: (parents || []).map(p => ({ id: local(p) })) })
  var make = (name, classes, rules, parents, relations, entries) => release(base, name, 1, content(classes, entries, relations, rules), parents, { entries: (entries || []).map(e => e.name) })
  var combine = pins => MiniAOntologyLayers.combine(base.layers(pins))
  var names = (result, name) => result.content.classes.find(c => c.name === name)
  var rule = (result, type) => result.content.rules.filter(r => r.kind === type).map(r => r.value).join()

  var core = make("core", [node("Party"), node("Client", ["Party"]), node("Product")], [{ kind: "maxCardinality", subject: "owns", value: "3" },
    { kind: "disjointWith", subject: "Party", value: "Product" }, { kind: "domainClass", subject: "holds", value: "Party" }])
  var banking = make("banking", [node("Client"), node("Loan", ["Product"]), node("Product")], [{ kind: "maxCardinality", subject: "owns", value: "2" }], [core.pin])
  var funds = make("funds", [node("Fund", ["Product"]), node("Product")], [], [core.pin])
  var both = combine([banking.pin, funds.pin])
  expect(canonicalOf(both) === canonicalOf(combine([funds.pin, banking.pin])), "pin order never matters")
  expect(both.layers.map(l => l.name).join() === "core,banking,funds" && !both.issues.length, both.issues)
  expect(names(both, "Loan").layer.name === "banking" && names(both, "Client").layer.name === "core", "origin of each class")
  expect(names(both, "Loan").parents[0].layer.name === "banking" && rule(both, "maxCardinality") === "2", "a stricter limit needs no exception")

  // A lower layer cannot loosen a limit, turn the hierarchy around, mix separate classes or move a relation.
  var loose = make("loose", [node("Product", ["Client"]), node("Client"), node("Party", ["Client"]), node("Thing")],
    [{ kind: "maxCardinality", subject: "owns", value: "9" }, { kind: "domainClass", subject: "holds", value: "Thing" }], [core.pin])
  var wrong = combine([loose.pin])
  expect(wrong.issues.length === 4 && wrong.issues.every(i => i.kind === "needs_exception" && i.layer === "loose 1" && i.detail.includes("core 1")), wrong.issues)
  expect(rule(wrong, "maxCardinality") === "3" && rule(wrong, "domainClass") === "Party" && !names(wrong, "Product").parents.length, "the ancestor stays")

  // Siblings that exclude each other both lose the statement, in any order. The ancestor's own value remains.
  var left = make("left", [node("Client")], [{ kind: "maxCardinality", subject: "owns", value: "1" }, { kind: "rangeClass", subject: "holds", value: "Client" }], [core.pin])
  var right = make("right", [node("Product")], [{ kind: "maxCardinality", subject: "owns", value: "2" }, { kind: "rangeClass", subject: "holds", value: "Product" }], [core.pin])
  var torn = combine([left.pin, right.pin])
  expect(torn.issues.length === 2 && torn.issues.every(i => i.kind === "layer_conflict"), torn.issues)
  expect(rule(torn, "maxCardinality") === "3" && rule(torn, "rangeClass") === "", "neither sibling wins")
  expect(canonicalOf(torn) === canonicalOf(combine([right.pin, left.pin])), "the same in any order")

  // Relations respect limits and exclusions of an ancestor.
  var things = ["One", "Two", "Three"].map(name => ({ id: "urn:x:" + name, name: name, classes: [{ id: "urn:x:T" }], labels: [], definitions: [], properties: {} }))
  var facts = make("facts", [kind("urn:x:T", "Thing")], [{ kind: "maxCardinality", subject: "uses", value: "1" }, { kind: "notMapsTo", subject: "One", value: "Three" }], [],
    [{ s: "urn:x:One", p: "uses", o: "urn:x:Two" }], things)
  var more = make("more", [kind("urn:x:T", "Thing")], [], [facts.pin], [{ s: "urn:x:One", p: "uses", o: "urn:x:Three" }, { s: "urn:x:One", p: "mapsTo", o: "urn:x:Three" }, { s: "urn:x:Two", p: "uses", o: "urn:x:Three" }], things)
  var linked = combine([more.pin])
  expect(linked.issues.length === 2 && linked.content.relations.length === 2, linked.issues)

  // One name with two meanings becomes two classes with the name of their layer.
  var a = make("area-a", [node("Position")])
  var b = make("area-b", [node("Position")])
  expect(combine([a.pin, b.pin]).content.classes.map(c => c.name + " " + c.shared).sort().join() === "area-a:Position Position,area-b:Position Position", "two names")
  expect(canonicalOf(combine([a.pin, b.pin])) === canonicalOf(combine([b.pin, a.pin])) && combine([a.pin]).content.classes[0].name === "Position", "order, and alone")
}

// A customer wiki uses the layers. Its pages add to them, and its edits never replace them silently.
function model() {
  var root = folder("customer")
  var store = folder("customer-catalog")
  var catalog = new MiniAFamilies(store, "customer", () => true)
  io.writeFileString(root + "/accounts.md", "# Accounts\n\n| Client | Country |\n| --- | --- |\n| Acme Holdings | Portugal |\n| Borealis Group | Norway |\n")
  io.writeFileString(root + "/guide.md", "# Guide\n\nLoan is a subtype of Product\n")
  var make = (access, args) => new MiniAWikiOps(merge({ wikiroot: root, wikiaccess: access, wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true }, args || {}))
  var runner = make("rw")
  var run = (id, params) => runner.execute(runner.spec(id, params || {}), { confirm: true })
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "customer wiki")
  var exported = () => run("ontology.export", { format: "json" })
  var before = canonicalOf(exported().data)
  var question = canonicalOf(run("wiki.answer", { question: "What is a Loan?" }))

  var node = (name, parents, labels) => kind(local(name), name, { labels: labels || [], parents: (parents || []).map(p => ({ id: local(p) })) })
  var core = release(catalog, "finance-core", 1, content([node("Party"), node("Customer", ["Party"], ["Client"]), node("Product")], [], [], [{ kind: "maxCardinality", subject: "hasOwner", value: "1" }]))
  var banking = release(catalog, "banking", 1, content([node("Loan", ["Product"]), node("Product")]), [core.pin])
  var policy = { root: root, directory: store, scope: "customer", contract: "test", pins: [core.pin, banking.pin], select: true }
  io.writeFileJSON(grants, [policy])
  expect(canonicalOf(exported().data) === before, "an unselected layer changes nothing")
  var planned = run("family.preview", { pins: [banking.pin] })
  expect(planned.ontologyEffect.available && planned.ontologyEffect.folded.some(f => f.label === "client" && f.class === "Customer") &&
    planned.ontologyEffect.added.length === 4 && canonicalOf(exported().data) === before, planned.ontologyEffect)
  expect(run("family.attach", { pins: [banking.pin], revision: 0, digest: planned.digest }).ok, "attach")

  // Inherited classes keep their identifiers, and page entries join them by name or label.
  var full = exported()
  var find = (data, label) => data.classes.concat(data.concepts).find(c => c.label === label)
  expect(full.ok && full.data.layers.selected.length === 2, full.error || full.data.layers)
  expect(find(full.data, "Customer").id === byName(core.entry, "Customer").id && find(full.data, "Customer").layer.name === "finance-core", "inherited identifier")
  expect(find(full.data, "Loan").layer.name === "banking" && find(full.data, "Loan").authority === "primary", "origin")
  expect(!find(full.data, "Client") && full.data.instances.find(i => i.label === "Acme Holdings").classes[0].label === "Customer", "pages fit in")
  expect(find(full.data, "Customer").refs.some(r => r.source === "Ontology: finance-core 1"), "cited")
  expect(full.data.axioms.some(a => a.kind === "maxCardinality" && a.layer.name === "finance-core"), "rule origin")
  expect(canonicalOf(run("wiki.answer", { question: "What is a Loan?" })) === question, "never proof")
  expect(run("ontology.export", { format: "turtle" }).data.includes(byName(core.entry, "Customer").id), "turtle")

  // Merges and proposals are compared with the inherited ontology.
  var basis = MiniAOntologyImport.basis(full.data)
  var upside = { subject: "Party", predicate: "subClassOf", object: "Customer", state: "documented" }
  expect(basis.against([upside])(upside) === "Customer is already a kind of Party in the inherited ontology", basis.against([upside])(upside))
  expect(basis.states({ subject: "Loan", predicate: "subClassOf", object: "Product" }), "known statement")

  // The agent opens the wiki on its own and sees the same model.
  var manager = __miniAWikiCreatePrimary({ backend: "fs", root: root, access: "ro", wikiontology: true, wikiretrievalv2: true, wikiunifiedretrieval: true, retrievalV2: true }, () => {})
  var agent = manager.ontology("export", { format: "json" })
  expect(agent.ok && canonicalOf(agent.data) === canonicalOf(full.data), agent.error || "agent model differs")

  // A local vocabulary can add to an inherited class. It can neither rename it nor take its name.
  var vocabulary = "classes:\n- name: Client\n  definition: Someone who pays\n- name: Offer\n  labels: [Product, Deal]\n"
  var preview = run("ontology.importPreview", { content: vocabulary, format: "yaml" })
  expect(preview.ok, preview)
  expect(run("ontology.importApply", { content: vocabulary, format: "yaml", token: preview.token, author: "Ana", note: "Words" }).ok, "vocabulary")
  var worded = exported().data
  var open = worded.issues.filter(i => i.kind === "needs_exception").map(i => i.detail)
  expect(open.length === 2 && open.some(d => d.includes("renames Customer to Client")) && open.some(d => d.includes("puts Product under Offer")), open)
  expect(find(worded, "Customer").definitions.some(d => d.text === "Someone who pays") && find(worded, "Product") && find(worded, "Offer").alternatives.join() === "Deal", "additions stay")

  // A manual edit against a layer is reported, and the layer stays.
  var query = run("ontology.query", {})
  var claim = query.edges.find(e => e.predicate === "subClassOf" && /loan/i.test(e.subject.value))
  expect(claim, "a claim to reject")
  expect(run("ontology.curate", { snapshot: query.snapshot, id: claim.claim, decision: "reject", author: "Ana", note: "No" }).ok, "reject")
  var edited = exported().data
  expect(edited.issues.some(i => i.kind === "needs_exception" && i.detail.includes("Loan")) && edited.taxonomy.some(t => t.subject.label === "Loan" && t.object.label === "Product" && t.layer), "the layer stays")
  var offered = edited.issues.find(i => i.kind === "needs_exception" && i.detail.includes("Loan")).targets[0].id
  var settled = run("family.except", { target: offered, decision: "suppress", reason: "Not here", author: "Ana", revision: 1 })
  expect(settled.ok && !exported().data.taxonomy.some(t => t.subject.label === "Loan" && t.object.label === "Product") &&
    !exported().data.issues.some(i => i.kind === "needs_exception" && i.detail.includes("Loan")), settled)
  expect(run("family.rollback", { revision: 2 }).ok, "undo the exception")
  query = run("ontology.query", {})
  expect(run("ontology.curate", { snapshot: query.snapshot, decision: "add", subject: "Party", predicate: "subClassOf", object: "Customer", author: "Ana", note: "Upside down" }).ok, "add")
  edited = exported().data
  expect(edited.issues.some(i => i.kind === "hierarchy_cycle") && edited.taxonomy.some(t => t.subject.label === "Customer" && t.object.label === "Party") &&
    !edited.taxonomy.some(t => t.subject.label === "Party" && t.object.label === "Customer"), "an edit cannot turn the hierarchy around")

  // Only one kind of basis is allowed.
  var file = JSON.stringify({ classes: [{ id: "urn:x:a", label: "Other" }], instances: [], relations: [] })
  expect(run("ontology.importPreview", { scope: "model", content: file, authority: "primary" }).error === "ontology_layers_selected", "no second basis")
  expect(run("ontology.importPreview", { scope: "model", content: file }).ok, "a supplement still works")

  // A lost grant or a missing file is never silent.
  policy.pins = [banking.pin]
  io.writeFileJSON(grants, [policy])
  var partial = exported()
  expect(partial.ok && partial.partial && partial.data.layers.unavailable && partial.data.issues.some(i => i.kind === "layers_unavailable"), "revoked ancestor")
  io.writeFileJSON(grants, [])
  expect(exported().partial && exported().data.layers.unavailable, "no grant at all")
  policy.pins = [core.pin, banking.pin]
  io.writeFileJSON(grants, [policy])
  expect(!exported().data.layers.unavailable, "restored")

  // Detaching returns the wiki to its own model.
  expect(run("family.detach", { revision: 3 }).ok && !exported().data.layers, "detach")
  preview = run("ontology.importPreview", { scope: "model", content: file, authority: "primary" })
  expect(run("ontology.importApply", { scope: "model", content: file, authority: "primary", token: preview.token, author: "Ana", note: "File" }).ok, "primary import")
  expect(run("family.attach", { pins: [banking.pin], revision: 4 }).error.includes("primary_import_exists"), "not beside a primary import")
}

// A new base version reaches a wiki through its children, after a preview and with a way back.
function upgrading() {
  var root = folder("upgrade")
  var store = folder("upgrade-catalog")
  var catalog = new MiniAFamilies(store, "upgrade", () => true)
  io.writeFileString(root + "/accounts.md", "# Accounts\n\n| Client | Country |\n| --- | --- |\n| Acme Holdings | Portugal |\n| Borealis Group | Norway |\n")
  var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true })
  var run = (id, params) => runner.execute(runner.spec(id, params || {}), { confirm: true })
  var refresh = () => expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "refresh")
  refresh()
  var node = (name, parents, labels) => kind(local(name), name, { labels: labels || [], parents: (parents || []).map(p => ({ id: local(p) })) })
  var core = release(catalog, "finance-core", 1, content([node("Party"), node("Client", ["Party"]), node("Product"), node("Account")]))
  var banking = release(catalog, "banking", 1, content([node("Loan", ["Product"]), node("Product"), node("Client", [], ["Borrower"])], [], [],
    [{ kind: "domainClass", subject: "repays", value: "Client" }]), [core.pin])
  var policy = { root: root, directory: store, scope: "upgrade", contract: "test", pins: [core.pin, banking.pin], select: true, publish: true }
  var approve = pins => {
    policy.pins = policy.pins.concat(pins)
    io.writeFileJSON(grants, [policy])
  }
  approve([])
  expect(attach(run, [banking.pin], 0).ok, "first version")
  var exported = () => run("ontology.export", { format: "json" }).data
  var first = canonicalOf(exported())
  var acme = exported().instances.find(i => i.label === "Acme Holdings")
  expect(!run("family.status").upgrades.length, "nothing newer")

  // The base renames one class and deprecates another. Its child has to follow.
  var two = release(catalog, "finance-core", 2, content([node("Party"), node("Customer", ["Party"]), node("Product"), node("Account")]), [],
    { renames: { Client: "Customer" }, deprecate: { Product: "Party" } })
  approve([two.pin])
  var upgrade = run("family.status").upgrades
  expect(upgrade.length === 1 && upgrade[0].name === "finance-core" && upgrade[0].to === 2 && upgrade[0].direct === false, upgrade)
  var dependents = run("family.impact", { pin: core.pin })
  expect(dependents.dependents.includes(banking.pin) && dependents.versions[banking.pin].name === "banking", dependents)
  var mixed = run("family.preview", { pins: [banking.pin, two.pin] })
  expect(!mixed.ok && mixed.error.includes("banking@1 > finance-core@1 and finance-core@2"), mixed.error)
  var moved = run("family.republishPreview", { name: "banking", version: 2, parents: two.pin })
  expect(moved.ok && !moved.proposal.unresolved.length && !moved.proposal.changes.added.length && !moved.proposal.changes.removed.length, moved)
  expect(byName(moved.proposal.entry, "Loan").id === byName(banking.entry, "Loan").id && byName(moved.proposal.entry, "Customer").labels.includes("Borrower") &&
    moved.proposal.entry.content.rules.length === 1, moved.proposal.entry)
  expect(!run("family.republish", { name: "banking", version: 2, parents: two.pin, digest: "0" }).ok, "needs the reviewed digest")
  var next = run("family.republish", { name: "banking", version: 2, parents: two.pin, digest: moved.digest })
  expect(next.ok, next)
  approve([next.pin])
  expect(run("family.status").upgrades.some(u => u.name === "banking" && u.direct && u.pin === next.pin), "direct upgrade")

  // The preview counts what this wiki uses and changes nothing.
  var preview = run("family.preview", { pins: [next.pin] })
  var effect = preview.ontologyEffect
  expect(effect.available && effect.totals.renamed === 1 && effect.renamed[0].from === "Client" && effect.renamed[0].to === "Customer" &&
    effect.renamed[0].entries === 2 && effect.renamed[0].pages === 1, effect)
  expect(effect.deprecated[0].name === "Product" && effect.deprecated[0].replacement === "Party" && !effect.totals.removed && !effect.totals.added && !effect.totals.contradicted, effect)
  expect(canonicalOf(exported()) === first, "preview changes nothing")

  // A page or selection that changed in between needs another preview.
  io.writeFileString(root + "/more.md", "# More\n\n| Client | Country |\n| --- | --- |\n| Cobalt Works | Spain |\n")
  refresh()
  expect(run("family.attach", { pins: [next.pin], revision: 1, digest: preview.digest }).error.startsWith("revision_conflict"), "stale preview")
  expect(run("family.rebase", { pins: [next.pin], revision: 1, digest: preview.digest }).error.startsWith("revision_conflict"), "rebase checks it as well")
  io.rm(root + "/more.md")
  refresh()
  first = canonicalOf(exported())
  expect(attach(run, [next.pin], 1).ok, "upgrade")
  var upgraded = exported()
  var same = upgraded.instances.find(i => i.label === "Acme Holdings")
  expect(same.id === acme.id && same.classes[0].label === "Customer" && same.classes[0].id === acme.classes[0].id, "entries and identifiers stay")
  expect(run("family.rollback", { revision: 2 }).ok && canonicalOf(exported()) === first, "rollback restores the same model")

  // A parent that removes a used class, or takes over the name of one, needs a decision.
  var three = release(catalog, "finance-core", 3, content([node("Party"), node("Customer", ["Party"]), node("Account"), node("Loan")]), [], { removals: ["Product"] })
  approve([three.pin])
  var open = run("family.republishPreview", { name: "banking", version: 3, parents: three.pin })
  expect(open.proposal.unresolved.map(u => u.reason + " " + u.name + " " + u.suggestion).sort().join() === "name_in_parent Loan Loan,parent_removed Product Party", open.proposal || open)
  expect(run("family.republish", { name: "banking", version: 3, parents: three.pin, digest: open.digest }).error.startsWith("Replace first"), "open decisions")
  var params = { name: "banking", version: 3, parents: three.pin, replace: { Product: "Party", Loan: "Loan" } }
  var decided = run("family.republishPreview", params)
  expect(decided.ok && !decided.proposal.unresolved.length && decided.proposal.changes.removed[0].name === "Loan" && !byName(decided.proposal.entry, "Loan"), decided)
  var third = run("family.republish", merge(params, { digest: decided.digest }))
  expect(third.ok, third)
  approve([third.pin])
  effect = run("family.preview", { pins: [third.pin] }).ontologyEffect
  expect(effect.removed.map(r => r.name).sort().join() === "Loan,Product" && effect.added.map(r => r.name).join() === "Loan", effect)

  // Without the wiki ontology there is nothing to compare, but the review is still required.
  var plain = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
  var other = plain.execute(plain.spec("family.preview", { pins: [third.pin] }))
  expect(other.ok && other.ontologyEffect.available === false && other.digest, other)

  // No request can bring its own candidate.
  var manager = __miniAWikiCreatePrimary({ backend: "fs", root: root, access: "ro", wikiontology: true, retrievalV2: true }, () => {})
  expect(!manager.ontology("layerPreview", {}).ok && !manager.ontology("layerPreview", { foundation: {} }).ok, "no candidate from a request")
}

// A wiki or a layer in between can differ from an ancestor, but only with a recorded reason.
function exceptions() {
  var store = folder("exceptions-catalog")
  var catalog = new MiniAFamilies(store, "exceptions", () => true)
  var node = (name, parents, labels) => kind(local(name), name, { labels: labels || [], parents: (parents || []).map(p => ({ id: local(p) })) })
  var core = release(catalog, "finance-core", 1, content([node("Party"), node("Client", ["Party"]), node("Product"), node("Loan", ["Product"]), node("Account", [], ["Ledger"])], [], [],
    [{ kind: "maxCardinality", subject: "hasCustodian", value: "1" }, { kind: "domainClass", subject: "hasCustodian", value: "Account" }]))
  var investments = release(catalog, "investments", 1, content([node("Fund", ["Product"]), node("Product")]), [core.pin])
  var make = function(name, pins, more) {
    var root = folder(name)
    io.writeFileString(root + "/accounts.md", "# Accounts\n\n| Client | Country |\n| --- | --- |\n| Acme Holdings | Portugal |\n| Borealis Group | Norway |\n")
    var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true })
    var run = (id, params) => runner.execute(runner.spec(id, params || {}), { confirm: true })
    expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, name)
    return { run: run, policy: merge({ root: root, directory: store, scope: "exceptions", contract: "test", pins: pins, select: true }, more || {}),
      model: () => run("ontology.export", { format: "json" }).data }
  }
  var bank = make("bank", [core.pin], { publish: true })
  var customer = make("client-a", [core.pin, investments.pin])
  var allow = () => io.writeFileJSON(grants, [bank.policy, customer.policy])
  allow()
  var find = function(wiki, text, pins) {
    var found = wiki.run("family.statements", merge({ query: text }, pins ? { pins: pins } : {}))
    expect(found.ok && found.statements.length === 1, found)
    return found.statements[0].id
  }
  var ruleOf = (model, name) => model.axioms.filter(a => a.kind === name)
  var limit = model => ruleOf(model, "maxCardinality").map(a => a.value).join()
  expect(attach(bank.run, [core.pin], 0).ok && attach(customer.run, [core.pin], 0).ok, "both wikis")
  var untouched = canonicalOf(customer.model())
  var plain = canonicalOf(bank.model())

  // What a wiki records applies there only. Both values stay visible, and a reason is required.
  var custodian = find(bank, "hasCustodian maxCardinality")
  var change = { target: custodian, decision: "replace", value: "2", reason: "A second custodian", author: "Ana", reviewBy: "2020-01-01", revision: 1 }
  refusedBy(bank, merge(change, { reason: " " }), "Enter a reason")
  refusedBy(bank, merge(change, { author: "" }), "Enter an author")
  refusedBy(bank, merge(change, { value: "many" }), "invalid_exception")
  refusedBy(bank, merge(change, { value: "1" }), "changes nothing")
  refusedBy(bank, merge(change, { target: "0000000000000000" }), "unknown_statement")
  refusedBy(bank, merge(change, { reviewBy: "2027-02-31" }), "YYYY-MM-DD")
  var seen = bank.run("family.exceptPreview", { target: custodian, decision: "replace", value: "2", reason: "A second custodian", author: "Ana" })
  expect(seen.ok && seen.ontologyEffect.available && canonicalOf(bank.model()) === plain, seen)
  var recorded = bank.run("family.except", change)
  expect(recorded.ok && recorded.revision === 2 && recorded.exceptions[0].state === "applied" && recorded.exceptions[0].due && recorded.exceptions[0].author === "Ana", recorded)
  expect(!bank.run("family.except", change).ok, "stale revision")
  var model = bank.model()
  var axiom = ruleOf(model, "maxCardinality")[0]
  expect(limit(model) === "2" && axiom.layer.name === "finance-core" && axiom.exception.by === "this wiki" && axiom.exception.was === "hasCustodian maxCardinality 1", axiom)
  expect(model.issues.some(i => i.kind === "exception_review_due") && model.layers.exceptions[0].now === "hasCustodian maxCardinality 2", model.layers)
  expect(!JSON.stringify(model).includes("A second custodian") && !JSON.stringify(model).includes("Ana"), "reason and author stay out of the model")
  expect(canonicalOf(customer.model()) === untouched, "another wiki is not affected")

  // A link, a name and a label. The identifier stays, and pages still find the class by its old name.
  expect(bank.run("family.except", { target: find(bank, "Loan is a kind of Product"), decision: "suppress", reason: "Loans are services", author: "Ana", revision: 2 }).ok, "suppress a link")
  expect(bank.run("family.except", { target: find(bank, "Client is called"), decision: "replace", value: "Counterparty", reason: "Our word", author: "Ana", revision: 3 }).ok, "rename")
  expect(bank.run("family.except", { target: find(bank, "also called Ledger"), decision: "suppress", reason: "Ledger is a book", author: "Ana", revision: 4 }).ok, "drop a label")
  refusedBy(bank, { target: find(bank, "Client is called"), decision: "replace", value: "Account", reason: "No", author: "Ana", revision: 5 }, "exception_conflict")
  refusedBy(bank, { target: find(bank, "Client is called"), decision: "suppress", reason: "No", author: "Ana", revision: 5 }, "Replace a name")
  model = bank.model()
  var acme = model.instances.find(i => i.label === "Acme Holdings")
  expect(acme.classes[0].label === "Counterparty" && acme.classes[0].id === byName(core.entry, "Client").id, acme)
  expect(!model.taxonomy.some(t => t.subject.label === "Loan") && !model.classes.concat(model.concepts).find(c => c.label === "Account").alternatives.includes("Ledger"), "link and label are gone")
  expect(model.classes.concat(model.concepts).find(c => c.label === "Counterparty").exception.was === "Client", "both names")

  // Publish it as a layer. The exceptions travel without the author, and the base stays the same.
  var params = { name: "banking", version: 1, parents: core.pin }
  var proposal = bank.run("family.proposeOntology", params)
  expect(proposal.ok && !proposal.proposal.unresolved.length && proposal.proposal.entry.exceptions.length === 4, proposal)
  expect(!JSON.stringify(proposal.proposal.entry).includes("Ana") && !proposal.proposal.entry.content.rules.length, proposal.proposal.entry.content)
  var banking = bank.run("family.publishOntology", merge(params, { digest: proposal.digest }))
  expect(banking.ok, banking)
  customer.policy.pins = customer.policy.pins.concat(banking.pin)
  allow()
  expect(attach(customer.run, [banking.pin], 1).ok, "banking")
  model = customer.model()
  expect(limit(model) === "2" && ruleOf(model, "maxCardinality")[0].exception.by === "banking 1" && model.taxonomy.every(t => t.subject.label !== "Loan"), "an exception of a parent applies")

  // A sibling without it disagrees. The base stays until the wiki decides, whatever the order.
  expect(attach(customer.run, [banking.pin, investments.pin], 2).ok, "siblings")
  model = customer.model()
  var open = model.issues.filter(i => i.kind === "layer_conflict")
  expect(limit(model) === "1" && open.length === 4 && open.every(i => i.detail.includes("banking 1 has an exception") && i.targets.length === 1), open)
  expect(canonicalOf(MiniAOntologyLayers.combine(catalog.layers([banking.pin, investments.pin]))) === canonicalOf(MiniAOntologyLayers.combine(catalog.layers([investments.pin, banking.pin]))), "order")
  expect(customer.run("family.except", { target: custodian, decision: "restore", reason: "One is enough", author: "Rui", revision: 3 }).ok, "restore")
  var loan = find(customer, "Loan is a kind of Product")
  expect(customer.run("family.except", { target: loan, decision: "suppress", reason: "As banking", author: "Rui", revision: 4 }).ok, "follow one parent")
  model = customer.model()
  expect(limit(model) === "1" && model.issues.filter(i => i.kind === "layer_conflict").length === 2 && !model.taxonomy.some(t => t.subject.label === "Loan"), "the wiki decides")
  var status = customer.run("family.status")
  expect(status.exceptions.some(e => e.id === loan && e.by === "this wiki" && e.state === "applied"), status.exceptions)

  // A release carries the exceptions to another scope.
  var packed = MiniAOntologyLayers.pack(catalog.layers([banking.pin]), [banking.pin])
  var other = new MiniAFamilies(folder("exceptions-other"), "other", () => true)
  var copied = MiniAOntologyLayers.install(packed.text, other, packed.digest)
  expect(copied.ok && other.layers([copied.roots[0].pin])[1].entry.exceptions.length === 4, copied)

  // An upgrade that changes the target needs a decision. One that changes something else does not.
  var calm = release(catalog, "finance-core", 2, content([node("Party"), node("Client", ["Party"]), node("Product"), node("Loan", ["Product"]), node("Account", [], ["Ledger"]), node("Branch")], [], [],
    [{ kind: "maxCardinality", subject: "hasCustodian", value: "1" }, { kind: "domainClass", subject: "hasCustodian", value: "Account" }]))
  var strict = release(catalog, "finance-core", 3, content([node("Party"), node("Client", ["Party"]), node("Product"), node("Loan", ["Party"]), node("Account", [], ["Ledger"]), node("Branch")], [], [],
    [{ kind: "maxCardinality", subject: "hasCustodian", value: "3" }, { kind: "domainClass", subject: "hasCustodian", value: "Account" }]))
  bank.policy.pins = bank.policy.pins.concat(calm.pin, strict.pin, banking.pin)
  allow()
  expect(attach(bank.run, [calm.pin], 5).ok && limit(bank.model()) === "2", "still valid")
  var earlier = canonicalOf(bank.model())
  var preview = bank.run("family.preview", { pins: [strict.pin] })
  expect(preview.ok && preview.staleExceptions.length === 2 && preview.staleExceptions.some(e => e.id === custodian), preview.staleExceptions)
  expect(bank.run("family.attach", { pins: [strict.pin], revision: 6, digest: preview.digest }).error.startsWith("Keep, drop or edit"), "needs a decision")
  var choices = {}
  choices[custodian] = "keep"
  choices[loan] = "drop"
  preview = bank.run("family.preview", { pins: [strict.pin], exceptions: choices })
  expect(preview.ok && !preview.staleExceptions, preview)
  expect(bank.run("family.attach", { pins: [strict.pin], revision: 6, digest: preview.digest, exceptions: choices }).ok, "decided")
  model = bank.model()
  expect(limit(model) === "2" && ruleOf(model, "maxCardinality")[0].exception.was === "hasCustodian maxCardinality 3" && model.taxonomy.some(t => t.subject.label === "Loan" && t.object.label === "Party"), "kept and dropped")
  expect(bank.run("family.rollback", { revision: 7 }).ok && canonicalOf(bank.model()) === earlier, "rollback brings both back")

  // Moving the published layer to the new base needs the same decisions.
  var republish = { name: "banking", version: 2, parents: strict.pin }
  var review = bank.run("family.republishPreview", republish)
  expect(review.proposal.unresolved.filter(u => u.reason === "stale_exception").length === 2, review)
  expect(bank.run("family.republish", merge(republish, { digest: review.digest })).error.startsWith("Keep, drop or edit"), "open exceptions")
  republish.exceptions = choices
  review = bank.run("family.republishPreview", republish)
  expect(review.ok && !review.proposal.unresolved.length && review.proposal.entry.exceptions.length === 3, review)
  expect(bank.run("family.republish", merge(republish, { digest: review.digest })).ok, "republished")

  // Removing or detaching never loses a record that a rollback needs.
  expect(bank.run("family.except", { target: custodian, decision: "remove", revision: 8 }).ok && limit(bank.model()) === "1", "removed")
  expect(bank.run("family.detach", { revision: 9 }).exceptionsWaiting === 3, "detached exceptions wait")
  expect(attach(bank.run, [calm.pin], 10).ok && bank.run("family.status").exceptions.length === 3, "attached again")

  // Stricter rules need no exception. Looser ones do, and the issue names what to change.
  var tight = release(catalog, "tight", 1, content([node("Desk")], [], [], [{ kind: "maxCardinality", subject: "hasCustodian", value: "2" }]), [strict.pin])
  var loose = release(catalog, "loose", 1, content([node("Desk")], [], [], [{ kind: "maxCardinality", subject: "hasCustodian", value: "4" }]), [strict.pin])
  expect(!MiniAOntologyLayers.combine(catalog.layers([tight.pin])).issues.length, "stricter")
  var needed = MiniAOntologyLayers.combine(catalog.layers([loose.pin])).issues
  expect(needed.length === 1 && needed[0].targets[0].text === "hasCustodian maxCardinality 3", needed)

  // A layer cannot carry an exception for something that no ancestor states.
  var forged = JSON.parse(JSON.stringify(proposal.proposal.entry))
  forged.exceptions[0].target.ref = JSON.stringify(["up", "urn:x:a", "urn:x:b"])
  refuses(() => MiniAOntologyLayers.verify("banking", MiniAOntologyLayers.validate("banking", forged), catalog.layers([core.pin])), "layer_missing_reference")
  forged.exceptions[0].author = "Ana"
  refuses(() => MiniAOntologyLayers.validate("banking", forged), "invalid_layer")

  // The limit of one wiki fits into the selection file with a full history.
  var many = []
  for (var i = 0; i < 501; i++) many.push(kind("urn:x:many" + i, "Concept number " + i))
  var large = release(catalog, "large", 1, content(many))
  customer.policy.pins = customer.policy.pins.concat(large.pin)
  allow()
  var all = {}
  many.forEach(row => all[MiniAOntologyLayers.statementId(JSON.stringify(["name", row.id, row.name]))] = { action: "replace", value: "Renamed " + row.name, reason: new Array(40).join("long reason "), author: "Rui" })
  refuses(function() {
    var over = customer.run("family.preview", { pins: [large.pin], exceptions: all })
    if (!over.ok) throw new Error(over.error)
  }, "exception_limit")
  delete all[Object.keys(all)[0]]
  customer.run("family.status").exceptions.filter(e => e.by === "this wiki").forEach(e => all[e.id] = "drop")
  var bulk = customer.run("family.preview", { pins: [large.pin], exceptions: all })
  expect(bulk.ok && bulk.exceptions.length === 500, bulk.error || bulk.exceptions.length)
  // Record times differ between the preview and the change, but the reviewed digest stays valid.
  expect(customer.run("family.attach", { pins: [large.pin], revision: 5, exceptions: all, digest: bulk.digest }).ok, "500 exceptions")
  for (i = 6; i < 40; i++) {
    var next = customer.run("family.edit", { key: "definition:app/x", decision: "local", value: "v" + i, revision: i })
    if (!next.ok) throw new Error(next.error)
  }
  var file = io.listFiles(store).files.filter(f => f.filename.endsWith(".selection")).map(f => f.size).sort((a, b) => b - a)[0]
  expect(file < 2097152 && customer.run("family.status").exceptions.length === 500, file)
}

// Two areas use one name for different things. Nothing guesses, and the wiki decides per page, folder or as a whole.
function shared() {
  var root = folder("shared")
  var store = folder("shared-catalog")
  var catalog = new MiniAFamilies(store, "shared", () => true)
  var node = (name, parents, labels) => kind(local(name), name, { labels: labels || [], parents: (parents || []).map(p => ({ id: local(p) })) })
  var core = release(catalog, "finance-core", 1, content([node("Asset"), node("Job")]))
  var banking = release(catalog, "banking", 1, content([node("Position", ["Job"]), node("Job"), node("Account")], [], [], [{ kind: "domainClass", subject: "heldBy", value: "Position" }]), [core.pin])
  var investments = release(catalog, "investments", 1, content([node("Position", ["Asset"]), node("Asset"), node("Fund")], [], [],
    [{ kind: "rangeClass", subject: "holds", value: "Position" }, { kind: "disjointWith", subject: "Position", value: "Fund" }]), [core.pin])
  var table = (title, rows) => "# " + title + "\n\n| Position | Country |\n| --- | --- |\n" + rows.map(r => "| " + r + " | Portugal |\n").join("")
  io.mkdir(root + "/trading")
  io.mkdir(root + "/people")
  io.writeFileString(root + "/trading/book.md", table("Book", ["Galp Energia", "Nos Comunicacoes"]))
  io.writeFileString(root + "/people/staff.md", table("Staff", ["Branch Manager", "Credit Analyst"]))
  var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true })
  var run = (id, params) => runner.execute(runner.spec(id, params || {}), { confirm: true })
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "shared wiki")
  io.writeFileJSON(grants, [{ root: root, directory: store, scope: "shared", contract: "test", pins: [core.pin, banking.pin, investments.pin], select: true, publish: true }])
  var model = () => run("ontology.export", { format: "json" }).data
  var classOf = (data, entry) => data.instances.find(i => i.label === entry).classes.map(c => c.label).join()
  var find = (data, label) => data.classes.concat(data.concepts).find(c => c.label === label)
  var b = byName(banking.entry, "Position").id
  var i = byName(investments.entry, "Position").id

  // With one parent the name is clear. The second parent changes no identifier, and the preview says what is open.
  expect(attach(run, [banking.pin], 0).ok && classOf(model(), "Galp Energia") === "Position" && find(model(), "Position").id === b, "one meaning")
  var preview = run("family.preview", { pins: [banking.pin, investments.pin] })
  expect(preview.ok && preview.ontologyEffect.totals.ambiguous === 1 && preview.sharedNames[0].choices.length === 2 && preview.ontologyEffect.renamed.some(r => r.to === "banking:Position"), preview.ontologyEffect)
  expect(run("family.attach", { pins: [banking.pin, investments.pin], revision: 1, digest: preview.digest }).ok, "second parent")
  var open = model()
  expect(find(open, "banking:Position").id === b && find(open, "investments:Position").id === i && find(open, "banking:Position").shared === "Position", "identifiers")
  expect(classOf(open, "Galp Energia") === "position" && !find(open, "position").layer && open.issues.filter(x => x.kind === "ambiguous_layer_match").length === 1, "no guess")
  expect(!open.taxonomy.some(t => t.subject.label === "position" && t.object.label !== "wiki page") && !open.taxonomy.some(t => /:Position$/.test(t.object.label)), "the page's own class stays apart")

  // Each rule keeps the meaning of its own layer.
  var rules = data => data.axioms.filter(a => a.layer).map(a => a.kind + " " + a.value + (a.label ? " " + a.label : "")).sort().join()
  expect(rules(open).toLowerCase() === "disjointwith fund investments:position,domainclass banking:position,rangeclass investments:position", rules(open))

  // Decide by folder, by page and for the whole wiki. The nearest decision wins.
  var mean = (params, revision) => run("family.mean", merge(merge({ decision: "use", name: "Position", author: "Ana" }, params), { revision: revision }))
  expect(mean({ means: "Fund" }, 2).error.includes("Choose banking:Position or investments:Position"), "only real choices")
  expect(mean({ name: "Account", means: "banking:Account" }, 2).error.includes("one meaning only"), "nothing to decide")
  expect(mean({ means: i, path: "../x/" }, 2).error.includes("folder ending in /") && mean({ means: i, author: "" }, 2).error.includes("Enter an author"), "valid input")
  expect(run("family.meanPreview", { decision: "use", name: "Position", means: i, path: "trading/", author: "Ana" }).digest && canonicalOf(model()) === canonicalOf(open), "preview only")
  expect(mean({ means: "investments:Position", path: "trading/" }, 2).ok, "folder")
  var half = model()
  expect(classOf(half, "Galp Energia") === "investments:Position" && classOf(half, "Credit Analyst") === "position" &&
    half.issues.some(x => x.kind === "ambiguous_layer_match" && x.detail.includes("people/staff.md") && !x.detail.includes("trading")), half.issues)
  var wide = mean({ means: b }, 3)
  expect(wide.ok && wide.meanings.length === 2 && wide.meanings.every(m => m.state === "applied"), wide.error || wide.meanings)
  var done = model()
  expect(classOf(done, "Galp Energia") === "investments:Position" && classOf(done, "Credit Analyst") === "banking:Position" && !find(done, "position") &&
    !done.issues.some(x => x.kind === "ambiguous_layer_match"), "both pages")
  var galp = done.instances.find(x => x.label === "Galp Energia").id

  // Both classes survive an export and an import, in JSON and Turtle.
  var turtle = run("ontology.export", { format: "turtle" }).data
  expect(turtle.includes("<" + b + ">") && turtle.includes("<" + i + ">") && turtle.includes("rdfs:range <" + i + ">"), "turtle")
  ;[[JSON.stringify(done), "json"], [turtle, "turtle"]].forEach(function(pair) {
    var parsed = MiniAOntologyImport.parse(pair[0], pair[1]).content
    expect(parsed.classes.filter(c => c.id === b || c.id === i).map(c => c.name).sort().join() === "banking:Position,investments:Position", pair[1])
    var again = run("ontology.importPreview", { scope: "model", content: pair[0], format: pair[1] })
    expect(again.ok && again.empty, again)
  })

  // Merge checks and edits use the meaning of the page. Without one they claim nothing.
  var places = { book: "trading/book.md", staff: "people/staff.md" }
  var basis = MiniAOntologyImport.basis(done, c => places[c.source])
  var says = (source, subject, object) => ({ subject: subject, predicate: "subClassOf", object: object, state: "documented", source: source })
  expect(basis.states(says("book", "Position", "Asset")) && !basis.states(says("book", "Position", "Job")) && basis.states(says("staff", "Position", "Job")), "states")
  var upside = says("book", "Asset", "Position")
  expect(basis.against([upside])(upside) === "investments:Position is already a kind of Asset in the inherited ontology" && !basis.against([])(says("staff", "Asset", "Position")), "against")
  expect(basis.states(says("", "investments-Position", "Asset")), "a name without a colon")
  var silent = MiniAOntologyImport.basis(open, () => "")
  expect(!silent.states(says("", "Position", "Asset")) && !silent.against([])(says("", "Asset", "Position")), "undecided")

  // A manual edit can name either class.
  var query = run("ontology.query", {})
  expect(run("ontology.curate", { snapshot: query.snapshot, decision: "add", subject: "Short-Position", predicate: "subClassOf", object: "investments-Position", author: "Ana", note: "Kind" }).ok, "edit")
  expect(model().taxonomy.some(t => /short.position/i.test(t.subject.label) && t.object.id === i), "edit reaches the class")

  // A new layer keeps both apart and never stores the longer name as a label.
  var params = { name: "customer-base", version: 1, parents: banking.pin + "," + investments.pin }
  var proposal = run("family.proposeOntology", params)
  expect(proposal.ok && !proposal.proposal.unresolved.length && !JSON.stringify(proposal.proposal.entry.content.classes.map(c => c.labels)).includes(":Position"), proposal.error || proposal.proposal.entry.content)
  expect(!proposal.proposal.entry.content.rules.length, proposal.proposal.entry.content.rules)
  var child = release(catalog, "child", 1, content([node("Trade")], [], [], [{ kind: "domainClass", subject: "opens", value: "investments:Position" }]), [banking.pin, investments.pin])
  var inChild = MiniAOntologyLayers.combine(catalog.layers([child.pin])).content.rules.find(r => r.subject === "opens")
  expect(inChild.value === "investments:Position", inChild)

  // A parent can later use a name that its child already has. The child keeps its own class if the reviewer says so.
  var wider = release(catalog, "finance-core", 2, content([node("Asset"), node("Job"), node("Position")]))
  io.writeFileJSON(grants, [{ root: root, directory: store, scope: "shared", contract: "test", pins: [core.pin, banking.pin, investments.pin, wider.pin], select: true, publish: true }])
  var republish = { name: "banking", version: 2, parents: wider.pin }
  expect(run("family.republishPreview", republish).proposal.unresolved.map(u => u.reason).join() === "name_in_parent", "needs a decision")
  var kept = run("family.republishPreview", merge(republish, { replace: { Position: false } }))
  expect(kept.ok && !kept.proposal.unresolved.length && byName(kept.proposal.entry, "Position").id === b && kept.proposal.entry.content.rules.length === 1, kept)
  var pin = catalog.publish("banking", 2, { "ontology:banking": kept.proposal.entry }, [wider.pin])
  var beside = MiniAOntologyLayers.combine(catalog.layers([pin]))
  expect(beside.names[0].choices.map(c => c.name).sort().join() === "banking:Position,finance-core:Position" && beside.content.rules[0].value === "banking:Position", beside.names)

  // Two classes can mean the same thing here. Their statements and pages come together under the first one.
  var account = release(catalog, "ledger", 1, content([node("Account", ["Asset"]), node("Asset")], [], [], [{ kind: "rangeClass", subject: "posts", value: "Account" }]), [core.pin])
  io.writeFileJSON(grants, [{ root: root, directory: store, scope: "shared", contract: "test", pins: [core.pin, banking.pin, investments.pin, account.pin], select: true, publish: true }])
  expect(attach(run, [banking.pin, investments.pin, account.pin], 4).ok && run("family.status").sharedNames.length === 2, "three parents")
  expect(run("family.mean", { decision: "same", name: "Position", means: "Fund", author: "Ana", revision: 5 }).error.includes("layer_ambiguous_item"), "a shared name is not enough")
  expect(run("family.mean", { decision: "same", name: "investments:Position", means: "Asset", author: "Ana", revision: 5 }).error.includes("kind of the other"), "not with a broader class")
  var same = run("family.mean", { decision: "same", name: "banking:Account", means: "ledger:Account", author: "Ana", revision: 5 })
  expect(same.ok && same.sharedNames.length === 1, same)
  var joined = model()
  expect(find(joined, "Account").id === byName(banking.entry, "Account").id && !joined.classes.concat(joined.concepts).some(c => c.id === byName(account.entry, "Account").id) &&
    joined.taxonomy.some(t => t.subject.label === "Account" && t.object.label === "Asset") && joined.axioms.some(a => a.property === "posts" && /^account$/i.test(a.value)), "one class")
  expect(joined.instances.find(x => x.label === "Galp Energia").id === galp, "a third parent keeps entry identifiers")

  // An exception still finds the statement of the joined class. Removing the decision brings both back.
  var asset = run("family.statements", { query: "ledger:Account is a kind of Asset" }).statements[0].id
  expect(run("family.except", { target: asset, decision: "suppress", reason: "No", author: "Ana", revision: 6 }).ok && !model().taxonomy.some(t => t.subject.label === "Account"), "exception")
  var id = run("family.status").meanings.find(m => m.kind === "same").id
  expect(run("family.mean", { decision: "remove", name: id, revision: 7 }).sharedNames.length === 2, "removed")
  expect(run("family.rollback", { revision: 8, target: 6 }).ok && canonicalOf(model()) === canonicalOf(joined), "rollback")
}

// The console offers the same tasks as Studio. Every menu can go back, and nothing is saved before a confirmation.
function managing() {
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  var root = folder("managing")
  var store = folder("managing-catalog")
  var catalog = new MiniAFamilies(store, "managing", () => true)
  var node = (name, parents) => kind(local(name), name, { parents: (parents || []).map(p => ({ id: local(p) })) })
  var limit = value => [{ kind: "maxCardinality", subject: "hasOwner", value: value }]
  var banking = release(catalog, "banking", 1, content([node("Position", ["Job"]), node("Job")], [], [], limit("1")))
  var investments = release(catalog, "investments", 1, content([node("Position", ["Asset"]), node("Asset")]))
  var newer = release(catalog, "banking", 2, content([node("Position", ["Job"]), node("Job"), node("Branch")], [], [], limit("2")))
  io.writeFileString(root + "/book.md", "# Book\n\n| Position | Country |\n| --- | --- |\n| Galp Energia | Portugal |\n| Nos | Portugal |\n")
  var args = { wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true }
  var runner = new MiniAWikiOps(args)
  var run = (id, params) => runner.execute(runner.spec(id, params || {}), { confirm: true })
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "managing wiki")
  var allow = pins => io.writeFileJSON(grants, [{ root: root, directory: store, scope: "managing", contract: "test", pins: pins, select: true }])
  allow([banking.pin, investments.pin])
  var revision = () => run("family.status").revision

  // Answer menus by label and text prompts in order. A missing label fails instead of choosing something else.
  function walk(steps, access) {
    var shown = []
    var next = steps.slice()
    var man = new MiniAWikiMan(Object.assign({}, args, { wikiaccess: access || "rw" }), {
      print: value => shown.push(isString(value) ? value : JSON.stringify(value)),
      ask: () => next.shift(),
      choose: function(prompt, labels) {
        var step = next.shift()
        var at = labels.findIndex(label => label.includes(step))
        if (at < 0) throw new Error("No " + step + " in " + prompt + ": " + labels.join(" | "))
        return at
      }
    })
    man.manageLayers()
    expect(!next.length, next)
    return shown.join("\n")
  }

  // Choose both bases by name. Back and No leave the selection alone.
  var both = ["Choose bases", "banking v1", "investments v1", "Continue", "Continue", ""]
  expect(walk(["Choose bases", "Back", "Back"]).includes("No bases attached") && revision() === 0, "back from the bases")
  expect(walk(both.concat("No", "Back")).includes("Names to decide · 1") && revision() === 0, "no")
  expect(walk(both.concat("Yes", "Back")).includes("• investments v1 · 2 classes") && revision() === 1, "attach")

  // Decide a name, with Back at each step.
  expect(walk(["Shared class names (1)", "Back", "Shared class names", "Decide what Position", "Back", "Shared class names", "Decide what Position", "investments:Position", "Back", "Back"]) && revision() === 1, "back from names")
  expect(walk(["Shared class names", "Decide what Position", "investments:Position", "On one page", "/back", "Back"]) && revision() === 1, "cancelled input")
  expect(walk(["Shared class names", "Decide what Position", "investments:Position", "On one page", "book.md", "Ana", "", "Yes", "Back"]).includes("position → investments:Position · 2 entries, 1 page"), "moved entries")
  expect(run("family.status").meanings[0].path === "book.md" && revision() === 2, "name decided")
  expect(walk(["Shared class names", "Two classes are the same", "Job", "Nothing", "Ana", "", "Back"]).includes("Operation failed") && revision() === 2, "a failed decision keeps the menu open")

  // Record an exception. It stays in place when the upgrade changes its statement, until someone decides.
  expect(walk(["Change an inherited statement", "no such words", "Back"]).includes("No inherited statement"), "nothing found")
  walk(["Change an inherited statement", "maxCardinality", "hasOwner", "Use something else", "5", "Shared accounts", "Ana", "", "Yes", "Back"])
  expect(run("family.status").exceptions[0].state === "applied" && revision() === 3, "exception")
  allow([banking.pin, investments.pin, newer.pin])
  expect(walk(["Review upgrade: banking 1 → 2", "Back", "Back"]).includes("banking 2 is available") && revision() === 3, "back from the upgrade")
  expect(walk(["Review upgrade", "Keep for the new version", "Yes", "Back"]).includes("Added · 1") && revision() === 4, "upgrade")
  var status = run("family.status")
  expect(!status.upgrades.length && status.selected.pins.includes(newer.pin) && status.selected.pins.includes(investments.pin) && status.exceptions[0].state === "applied" && status.meanings.length === 1, status)
  walk(["Exceptions (1)", "this wiki", "Remove this exception", "Yes", "Back"])
  walk(["Shared class names", "Remove: Position means", "Yes", "Back"])
  expect(!run("family.status").exceptions.length && !run("family.status").meanings.length && revision() === 6, "removed")

  // Read-only access shows the effect and saves nothing.
  expect(walk(["Shared class names", "Decide what Position", "investments:Position", "In the whole wiki", "Ana", "", "Back"], "ro").includes("Preview only") && revision() === 6, "read only")

  // The origin stands beside each inherited class.
  var lines = []
  var steps = ["Classes", "", "Back", "Back"]
  new MiniAWikiMan(args, { print: () => {}, ask: () => steps.shift(), choose: function(prompt, labels) {
    lines = lines.concat(labels)
    var step = steps.shift()
    return labels.findIndex(label => label.includes(step))
  } }).browseModel(runner)
  expect(lines.some(line => line.includes("Branch · from banking 2")), lines)
}

function refusedBy(wiki, params, reason) {
  var out = wiki.run("family.except", params)
  expect(!out.ok && out.error.includes(reason), reason + " got " + (out.error || "ok"))
}

try {
  var state = diamond()
  combining(state)
  versions(state)
  privacy(state)
  releases(state)
  operations()
  model()
  upgrading()
  exceptions()
  managing()
  shared()
  print("wiki ontology layers: " + checks + " checks passed")
} catch (error) {
  printErr(String(error.message || JSON.stringify(error)) + "\n" + String(error.stack || ""))
  exit(1)
}
