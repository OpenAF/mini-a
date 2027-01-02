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

  // One name with two meanings waits for phase 5.
  var a = make("area-a", [node("Position")])
  var b = make("area-b", [node("Position")])
  refuses(() => combine([a.pin, b.pin]), "layer_homonym: Position means different things in area-a 1 and area-b 1")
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
  expect(run("family.detach", { revision: 1 }).ok && !exported().data.layers, "detach")
  preview = run("ontology.importPreview", { scope: "model", content: file, authority: "primary" })
  expect(run("ontology.importApply", { scope: "model", content: file, authority: "primary", token: preview.token, author: "Ana", note: "File" }).ok, "primary import")
  expect(run("family.attach", { pins: [banking.pin], revision: 2 }).error.includes("primary_import_exists"), "not beside a primary import")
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

try {
  var state = diamond()
  combining(state)
  versions(state)
  privacy(state)
  releases(state)
  operations()
  model()
  upgrading()
  print("wiki ontology layers: " + checks + " checks passed")
} catch (error) {
  printErr(String(error.message || JSON.stringify(error)) + "\n" + String(error.stack || ""))
  exit(1)
}
