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

  // Attaching a layer does not change the model in this phase, and the status says so.
  policy.pins = [published.pin, second.pin]
  io.writeFileJSON(grants, [policy])
  var before = canonicalOf(run("ontology.export", { format: "json" }).data)
  var attached = run("family.attach", { pins: [second.pin], revision: 0 })
  expect(attached.ok && attached.ontologies[0].name === "core" && attached.ontologies[0].deprecated === 1 && attached.ontologiesInModel === false, attached)
  expect(canonicalOf(run("ontology.export", { format: "json" }).data) === before, "model unchanged")
  expect(!run("family.materialize", { revision: 1 }).ok, "an ontology is never lost by a copy")
  expect(run("family.preview", { pins: [second.pin], sources: "x" }).ontologiesOmitted === 1, "a source filter is reported")
  expect(!run("family.preview", { pins: [published.pin, second.pin] }).ontologies, "two versions are refused")
  policy.publish = false
  io.writeFileJSON(grants, [policy])
  expect(!run("family.proposeOntology", params).ok, "customers cannot publish")
}

try {
  var state = diamond()
  versions(state)
  privacy(state)
  releases(state)
  operations()
  print("wiki ontology layers: " + checks + " checks passed")
} catch (error) {
  printErr(String(error.message || JSON.stringify(error)) + "\n" + String(error.stack || ""))
  exit(1)
}
