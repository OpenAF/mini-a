// Score the consolidated ontology against a fixed multi-source corpus in a disposable wiki.
// Run with: oaf -f tests/wikiOntologyModel.js
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var base = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-model").toFile().getCanonicalPath())
var root = base + "/wiki"
var facts = MiniAOntologyFacts
var checks = 0

function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info))
  checks++
}

function same(actual, wanted) {
  expect(JSON.stringify(actual) === JSON.stringify(wanted), { actual: actual, wanted: wanted })
}

function run(operation, params, extra) {
  var ops = new MiniAWikiOps(Object.assign({ wikiroot: root, wikiaccess: "rw", wikiontology: true }, extra))
  return ops.execute(ops.spec(operation, params || {}), { confirm: true })
}

function write(path, text) {
  io.mkdir(root + "/" + path.split("/").slice(0, -1).join("/"))
  io.writeFileString(root + "/" + path, text)
}

// Reproduce the envelopes that file and repository ingestion write.
function converted(source, value) {
  return "---\ntitle: " + source.replace(/\.[a-z]+$/, "") + "\ntype: reference\nsource: " + source + "\ningest_source_key: " + sha1(source) +
    "\n---\n# " + source.replace(/\.[a-z]+$/, "") + "\n\n```json\n" + JSON.stringify(value, __, 2) + "\n```\n"
}

function code(source, language, text) {
  return "---\ntitle: " + source + "\nsource: " + source + "\nrepository_source: " + source + "\nsource_language: " + language +
    "\ningest_source_key: " + sha1(source) + "\n---\n# " + source + "\n\n~~~~~~~~" + language + "\n" + text + "\n~~~~~~~~\n"
}

var corpus = {
  "store/settings.md": "---\ntitle: Store settings\ntype: reference\ntags: [billing, setup]\n---\n# Store settings\n\n" +
    "## Core Parameters\n\n| Parameter | Type | Default | Description |\n| --- | --- | --- | --- |\n" +
    "| `retryLimit` | number | `3` | Retries before giving up. |\n" +
    "| `storageMode` | string | `disk` | Storage mode: `disk`, `memory`, or `remote`. |\n" +
    "| `auditTrail` | boolean | `false` | Records every change. |\n\n" +
    "## Storage Backends\n\n- **Vault**: Encrypted storage for ledgers. See [operations](operations.md).\n- **Bucket**: Object storage for exports.\n",
  "store/operations.md": "# Operations guide\n\n## Commands\n\n| Command | Description |\n|---|---|\n| `store sync` | Synchronizes ledgers. |\n" +
    "| `store prune` | Removes expired exports. |\n\n## Tuning parameters\n\n| Parameter | Default | Description |\n|---|---|---|\n" +
    "| `retryLimit` | `5` | Attempts per ledger. |\n\nUse `retryLimit` and `Vault` together. Two storage backends such as `Vault` and `Tape` can be combined.\n\n" +
    "Invoice is a Document\nInvoice is a subtype of Record\n",
  "store/overview.md": "# Ledger Relay\n\nLedger Relay (LR) is a message broker that forwards ledgers between stores.\n\nReview includes up. The baseline uses old weights.\n",
  "store/results.md": "# Timing report\n\n| Reader | Median ms | Runs |\n|---|---|---|\n| cold start | 41.2 | 3 |\n| warm start | 9.8 | 3 |\n\n" +
    "## Examples\n\n- **First try**: Not a class member.\n\n```md\n| Parameter | Type |\n|---|---|\n| `fencedOnly` | string |\n```\n\n" +
    "<!--\n| Parameter | Type |\n|---|---|\n| `commentOnly` | string |\n-->\n",
  "store/server.md": converted("api/server.yaml", {
    help: { expects: [{ name: "retrylimit", desc: "Retries (default: 9)", mandatory: false }, { name: "listenPort", desc: "Port to open", mandatory: true }] },
    todo: ["Open ledger"],
    jobs: [{ name: "Open ledger", to: "Close ledger" }, { name: "Close ledger" }],
    tools: [
      { name: "find-ledger", description: "Finds ledgers.", inputSchema: { type: "object", properties: { limit: { type: "integer", description: "Rows" },
        order: { type: "string", "enum": ["asc", "desc"] } }, required: ["limit"] } },
      { name: "drop-ledger", description: "Drops a ledger.", inputSchema: { type: "object", properties: { limit: { type: "string", description: "Reason" } } } }]
  }),
  "store/api.md": converted("api/openapi.json", { openapi: "3.0.0", paths: { "/ledgers": { get: { operationId: "listLedgers",
    responses: { "200": { content: { "application/json": { schema: { $ref: "#/components/schemas/Ledger" } } } } } } } },
    components: { schemas: { Ledger: { type: "object", properties: { owner: { $ref: "#/components/schemas/Owner" } } }, Owner: { type: "object" } } } }),
  "store/relay.md": code("src/relay.js", "js", "load(\"src/queue.js\")\nfunction forward(a) {\n}\nclass Relay {\n}"),
  "store/queue.md": code("src/queue.js", "js", Array.from({ length: 9 }, (v, i) => "function queue" + i + "() {}").join("\n")),
  // A second project reuses the vocabulary with its own meaning.
  "mail/settings.md": "# Mail settings\n\n## Parameters\n\n| Parameter | Type | Description |\n|---|---|---|\n| `limit` | number | Messages per batch. |\n" +
    "| `outbox` | string | Queue name. |\n\n## Transport Backends\n\n- **Relay host**: Forwards mail.\n- **Local spool**: Keeps mail on disk.\n"
}

// Expected statements, written from the corpus text before running the extractor.
var gold = {
  classes: ["parameter", "storage backend", "transport backend", "backend", "command", "document", "record", "message broker", "argument", "job",
    "tool", "API operation", "API schema", "function", "class", "invoice"],
  instances: [["retryLimit", "parameter"], ["storageMode", "parameter"], ["auditTrail", "parameter"], ["Vault", "storage backend"], ["Bucket", "storage backend"],
    ["Tape", "backend"], ["store sync", "command"], ["store prune", "command"], ["Invoice", "document"], ["Ledger Relay", "message broker"],
    ["retrylimit", "argument"], ["listenPort", "argument"], ["Open ledger", "job"], ["Close ledger", "job"], ["find-ledger", "tool"], ["drop-ledger", "tool"],
    ["limit", "parameter"], ["order", "parameter"], ["GET /ledgers", "API operation"], ["Ledger", "API schema"], ["Owner", "API schema"],
    ["forward", "function"], ["Relay", "class"], ["outbox", "parameter"], ["Relay host", "transport backend"], ["Local spool", "transport backend"]]
    .concat(Array.from({ length: 9 }, (v, i) => ["queue" + i, "function"])),
  taxonomy: [["storage backend", "backend"], ["transport backend", "backend"], ["Invoice", "record"]],
  relations: [["Open ledger", "to", "Close ledger"], ["api/server.yaml", "runs", "Open ledger"], ["find-ledger", "partOf", "api/server.yaml"],
    ["order", "partOf", "find-ledger"], ["listenPort", "partOf", "api/server.yaml"], ["src/relay.js", "requires", "src/queue.js"],
    ["Ledger", "referencesSchema", "Owner"], ["GET /ledgers", "responseSchema", "Ledger"], ["Store settings", "references", "Operations guide"]],
  definitions: ["retryLimit", "storageMode", "auditTrail", "Vault", "Bucket", "store sync", "store prune", "Ledger Relay", "find-ledger", "drop-ledger", "listenPort", "outbox"],
  axioms: [["storageMode", "disk|memory|remote"], ["order", "asc|desc"]]
}

// Compare sets of normalized statements.
function score(found, wanted) {
  var key = row => (isArray(row) ? row : [row]).map(v => facts.classKey(v)).join(" / ")
  var a = new Set(found.map(key))
  var b = new Set(wanted.map(key))
  var hits = Array.from(b).filter(k => a.has(k)).length
  return { hits: hits, expected: b.size, found: a.size, recall: hits / b.size, precision: a.size ? hits / a.size : 0,
    missing: Array.from(b).filter(k => !a.has(k)), extra: Array.from(a).filter(k => !b.has(k)) }
}

function model(view, params, extra) {
  var result = run("ontology.model", Object.assign({ view: view, limit: 500 }, params), extra)
  expect(result.ok, result)
  return result.items
}

// A tentative link stays unasserted in Turtle and keeps its evidence across acquisitions.
function checkCandidateExport() {
  var claims = [
    { id: "buyer", subject: "Alice", predicate: "type", object: "Buyer", state: "documented" },
    { id: "vendor", subject: "SupplyCo", predicate: "type", object: "Vendor", state: "documented" },
    { id: "lead", subject: "Alice", predicate: "uses", object: "SupplyCo", state: "candidate",
      discovery: [{ runId: "native" }, { runId: "repeat" }] }
  ]
  claims.forEach(c => c.source = "page:buyer")
  claims.push({ id: "service", domain: "catalog", source: "systems", runId: "external",
    subject: "Alice", predicate: "type", object: "Service", state: "documented" })
  var built = MiniAOntologyModel.build({ claims: claims, evidence: [], pages: [] })
  expect(built.relations.length === 1 && built.relations[0].status === "candidate", built.relations)
  var link = built.relations[0]
  var buyer = built.instances.find(i => i.classes[0].label === "buyer")
  expect(built.instances.length === 3 && link.subject.id === buyer.id, built.instances)
  same(link.refs.map(ref => ref.runs), [["native", "repeat"]])
  var ttl = MiniAOntologyModel.turtle(built)
  expect(ttl.includes('mam:status "candidate"') && ttl.includes("a mam:CandidateRelation") && ttl.includes('mam:claim "lead"'), ttl)
  expect(ttl.includes("<urn:mini-a:discovery:run:native>") && ttl.includes("<urn:mini-a:discovery:run:repeat>"), ttl)
  expect(!ttl.includes("<" + link.subject.id + "> <urn:mini-a:wiki:vocabulary:uses> <" + link.object.id + ">"), ttl)
}

// Exercise the public model and export after applying the same decisions as the claim browser.
function checkEntityDecisions() {
  root = base + "/identities"
  write("space/a.md", "# Mercury\n\nMercury is a Planet.\nMercury requires Light.\nTwin requires Code.\nAtlas is a Robot.\nProbe requires Mercury.\n")
  write("chem/b.md", "# Mercury\n\nMercury is a Metal.\nMercury requires Heat.\nTwin requires Code.\nAtlas is a Robot.\nThermometer requires Mercury.\n")
  write("space/c.md", "# Nova\n\nNova is a Planet.\n")
  write("space/d.md", "# Rotor\n\nRotor is a Rotorcraft.\n")
  write("space/e.md", "# Rotor\n\nRotor is a Rotorcraft.\n")
  write("space/f.md", "# Comet\n\nComet is a subtype of Orbiter.\n")
  write("chem/g.md", "# Copper\n\nCopper is a Metal.\n\n## Copper\n\nCopper is a Mineral.\n")
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "identity fixture")

  // Bind each decision to the current snapshot and verify that it actually took effect.
  function decide(id, decision, args) {
    var result = run("ontology.curate", Object.assign({ id: id, snapshot: run("ontology.query").snapshot,
      decision: decision, author: "Test", note: "Check consolidation" }, args))
    expect(result.ok, result)
  }

  // A homonym stays separate and each relationship points at its own subject.
  var groups = run("ontology.query", { browse: "identities" }).items
  var mercury = groups.find(g => g.name === "Mercury")
  var atlas = groups.find(g => g.name === "Atlas")
  expect(!mercury.merged && atlas.automatic, groups)
  var original = run("ontology.export", { format: "json" }).data
  var homonyms = original.instances.filter(i => i.label === "Mercury")
  expect(homonyms.length === 2, homonyms)
  homonyms.forEach(function(i) {
    var page = i.classes[0].label === "planet" ? "space/a.md" : "chem/b.md"
    same(i.sources, [page])
    same(i.definitions.map(d => d.ref.page), [page])
    var related = original.relations.filter(r => r.subject.id === i.id)
    same(related.map(r => r.object.label), [page === "space/a.md" ? "Light" : "Heat"])
    var referring = original.relations.filter(r => r.object.id === i.id)
    same(referring.map(r => r.subject.label), [page === "space/a.md" ? "Probe" : "Thermometer"])
  })
  expect(original.instances.filter(i => i.label === "Atlas").length === 1, "automatic merge")

  // A deliberate merge may override incompatible types. A split overrides matching types.
  decide(mercury.id, "merge")
  decide(atlas.id, "separate")
  var joined = model("instances", { search: "Mercury" })
  expect(joined.length === 1, joined)
  same(joined[0].classes.map(c => c.label).sort(), ["metal", "planet"])
  expect(model("instances", { search: "Atlas" }).length === 2, "explicit split")

  // Rejecting one statement leaves a separately documented relationship and type intact.
  var twin = run("ontology.query", { subject: "Twin" }).edges.find(e => e.subject.sourceLabel === "space/a.md")
  decide(twin.claim, "reject")
  var remaining = model("relations", { search: "Twin" })
  expect(remaining.length === 1 && remaining[0].status === "documented", remaining)
  same(remaining[0].sources, ["chem/b.md"])
  var rotor = run("ontology.query", { subject: "Rotor" }).edges.find(e => e.subject.sourceLabel === "space/d.md")
  decide(rotor.claim, "reject")
  var other = model("instances", { search: "Rotor" })
  expect(other.length === 1, other)
  same(other[0].sources, ["space/e.md"])

  // A correction retires the original structural definition without borrowing its citation.
  var nova = run("ontology.query", { subject: "Nova" }).edges[0]
  decide(nova.claim, "correct", { subject: "Nova", predicate: "type", object: "Star" })
  var corrected = run("ontology.export", { format: "json" }).data.instances.filter(i => i.label === "Nova")
  expect(corrected.length === 1 && corrected[0].status === "manual", corrected)
  expect(run("ontology.model").quality.statements.reviewedCorrections === 1, "reviewed correction counted separately")
  same(corrected[0].classes.map(c => c.label), ["star"])
  same(corrected[0].sources, ["manual"])
  decide(nova.claim, "restore")
  var restored = model("instances", { search: "Nova" })
  expect(restored.length === 1 && restored[0].status === "documented", restored)
  same(restored[0].classes.map(c => c.label), ["planet"])

  // The definition reader can see a subclass sentence as a membership statement.
  var comet = run("ontology.query", { subject: "Comet" }).edges.find(e => e.predicate === "subClassOf")
  decide(comet.claim, "correct", { subject: "Comet", predicate: "subClassOf", object: "Body" })
  expect(!model("instances", { search: "Comet" }).length, "retired subclass definition")
  var parents = model("taxonomy", { search: "Comet" })
  expect(parents.length === 1 && parents[0].object.label.toLowerCase() === "body" && parents[0].status === "manual", parents)

  // Only the rejected sentence is hidden when two definitions share a name and a page.
  var copper = run("ontology.query", { subject: "Copper" }).edges.find(e => e.object.value === "Metal")
  decide(copper.claim, "reject")
  var kept = model("instances", { search: "Copper" })
  expect(kept.length === 1, kept)
  same(kept[0].definitions, ["Copper is a Mineral."])

  // Replaying the first version restores all original source bindings.
  var diff = run("ontology.query", { browse: "diff", version: 0 })
  var undo = run("ontology.curate", { decision: "rollback", snapshot: diff.snapshot, diffToken: diff.diffToken,
    version: 0, author: "Test", note: "Restore every source" })
  expect(undo.ok, undo)
  same(run("ontology.export", { format: "json" }).data, original)
}

// Identifiers depend on what an entry is, not on which pages happen to surround it.
function checkIdentifiers() {
  function page(path, kind, purpose) {
    var raw = "# Notes\n\n| " + kind + " | Purpose |\n|---|---|\n| Relay | " + purpose + " |\n"
    return { path: path, source: "page:" + path, facts: MiniAOntologyFacts.extract(raw, { path: path, metadata: {} }, {}) }
  }
  function build(wiki, pages) {
    return MiniAOntologyModel.build({ claims: [], evidence: [], pages: pages, wiki: wiki })
  }
  function id(model, kind) {
    return model.instances.find(i => i.classes[0].label === kind).id
  }
  var host = page("p/b.md", "Host", "a")
  var service = page("p/c.md", "Service", "b")
  var before = build("one", [host, service])
  var after = build("one", [page("p/a.md", "Printer", "c"), host, service])
  expect(after.instances.length === 3 && new Set(after.instances.map(i => i.id)).size === 3, after.instances)
  same(["host", "service"].map(k => id(after, k)), ["host", "service"].map(k => id(before, k)))

  // Two wikis can be loaded into one graph without joining their entries.
  var other = build("two", [host, service])
  var ids = model => [model.id].concat(model.classes.concat(model.instances, model.documents).map(i => i.id))
  expect(!ids(before).some(i => ids(other).includes(i)), ids(other))
  expect(MiniAOntologyModel.turtle(before).includes("<" + before.id + "> a owl:Ontology"), before.id)
}

// Structural checks name a probable mistake once, whatever the number of entries behind it.
function checkStructure() {
  var rows = Array.from({ length: 11 }, (v, i) => "| Unit" + i + "x | " + (i ? "kW" : "") + " |").join("\n")
  var pages = { "a.md": "# A\n\n| Machine | Power |\n|---|---|\n" + rows + "\n| Tool | kW |\n",
    "b.md": "# B\n\n| Tool | Purpose |\n|---|---|\n| Hammer | Drives nails. |\n\n## Parameters\n\n| Name | Type |\n|---|---|\n| `alphaMode` | string |\n| `betaMode` | string |\n",
    "c.md": "# C\n\n## Options\n\n| Name | Type |\n|---|---|\n| `alphaMode` | string |\n| `betaMode` | string |\n",
    "d.md": "# D\n\n| Data base | Purpose |\n|---|---|\n| Archive | Old rows. |\n",
    "e.md": "# E\n\n| Database | Purpose |\n|---|---|\n| Live | New rows. |\n" }
  var found = MiniAOntologyModel.build({ evidence: [], wiki: "structure",
    claims: [{ id: "x", subject: "Gadget", predicate: "declaredAs", object: "class", state: "manual", source: "manual:wiki" }],
    pages: Object.keys(pages).map(path => ({ path: path, source: "page:" + path, facts: facts.extract(pages[path], { path: path, metadata: {} }, {}) })) })
  var details = kind => found.issues.filter(i => i.kind === kind).map(i => i.detail)
  same(details("missing_property"), ["1 of 12 machine entries have no power: Unit0x"])
  same(details("class_and_instance"), ["Tool is an entry of machine and also a class"])
  same(details("unrelated_classes"), ["option and parameter share 2 entries: alphaMode, betaMode"])
  same(details("similar_classes"), ["data base and database"])
  same(details("empty_class"), ["gadget has no entries, subclasses or definition"])
  expect(!found.axioms.some(a => a.kind === "maxCardinality" && a.property === "partOf"), found.axioms)
}

// A wiki-wide statement reaches the described entries only when their pages are known.
function checkEndpointPages() {
  root = base + "/endpoints"
  write("services.md", "# Services\n\n| Service | Purpose |\n|---|---|\n| Billing | Sends bills. |\n| Order desk | Takes orders. |\n")
  write("notes.md", "# Notes\n\nBilling needs Order desk every night.\n")
  expect(run("wiki.reindex").ok && run("ontology.reconcile").ok, "endpoint fixture")

  function curate(args) {
    return run("ontology.curate", Object.assign({ snapshot: run("ontology.query").snapshot, author: "Test", note: "Check endpoints" }, args))
  }
  var fact = { decision: "add", subject: "Billing", predicate: "requires", object: "Payments" }
  var loose = curate(fact)
  expect(loose.ok, loose)
  var issues = model("issues").filter(i => i.kind === "unresolved_endpoint")
  expect(issues.length === 1 && issues[0].detail.startsWith("Billing in") && model("instances", { search: "Billing" }).length === 2, issues)
  expect(curate({ decision: "reject", id: loose.id }).ok, "reject")
  expect(curate(Object.assign({}, fact, { subjectPage: "missing.md" })).error === "invalid_endpoint_page", "unknown page")
  var bound = curate(Object.assign({}, fact, { predicate: "references", subjectPage: "services.md" }))
  expect(bound.ok, bound)

  // Rejecting and restoring, or correcting the other end, keeps the chosen entry.
  expect(curate({ decision: "correct", id: bound.id, subject: "Billing", predicate: "references", object: "Ledger" }).ok, "correct")
  expect(curate({ decision: "reject", id: bound.id }).ok && curate({ decision: "restore", id: bound.id }).ok, "restore")
  var billing = model("instances", { search: "Billing" })
  expect(billing.length === 1 && billing[0].classes[0].label.toLowerCase() === "service", billing)
  expect(model("relations", { search: "Ledger" })[0].subject.id === billing[0].id &&
    !model("issues").some(i => i.kind === "unresolved_endpoint"), "bound relation")

  // An accepted proposal cites a page that only mentions both services by their spaced names.
  loadLib(__miniAPath("js/wiki/mini-a-discovery-model.js"))
  var resolve = MiniADiscoveryModel.resolve
  var complete = MiniADiscoveryModel.complete
  try {
    MiniADiscoveryModel.resolve = () => ({ descriptor: { role: "main", model: "fixture", recipient: "fixture" } })
    MiniADiscoveryModel.complete = function() {
      return { input: 10, output: 10, content: JSON.stringify({ proposals: [{ subject: "Billing", predicate: "requires", object: "Order-desk",
        rationale: "Nightly dependency.", evidence: [{ id: 0, quote: "Billing needs Order desk every night." }] }] }) }
    }
    var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiontologyadvisor: true })
    ops.advisorSession = {}
    var draft = ops.execute(ops.spec("ontology.advise", { pages: ["notes.md"] }))
    expect(draft.ok && draft.proposals.length === 1, draft)
    var accepted = ops.execute(ops.spec("ontology.curate", { decision: "acceptAdvice", snapshot: draft.snapshot, id: draft.proposals[0].id,
      author: "Test", note: "Accept" }), { confirm: true })
    expect(accepted.ok, accepted)
  } finally {
    MiniADiscoveryModel.resolve = resolve
    MiniADiscoveryModel.complete = complete
  }
  var services = model("instances", { "class": "service" })
  var link = model("relations", { predicate: "requires" })
  expect(link.length === 1 && link[0].subject.id === services.find(i => i.label === "Billing").id &&
    link[0].object.id === services.find(i => i.label === "Order desk").id, link)
}

try {
  Object.keys(corpus).forEach(path => write(path, corpus[path]))
  expect(run("wiki.reindex").ok, "index")
  expect(run("ontology.model").quality.classes === 0 && !io.fileExists(root + "/.mini-a-wiki-state/ontology-model.json"), "reads create nothing")
  var refreshed = run("ontology.reconcile")
  expect(refreshed.ok && refreshed.model.changed === Object.keys(corpus).length && !refreshed.model.unreadable, refreshed)
  expect(run("ontology.reconcile").writes === 0, "idempotent")

  // Score the previous page projection with the same gold statements.
  var edges = run("ontology.query", { browse: "index" }).edges
  var report = run("ontology.model").quality
  var documents = edges.filter(e => ["references", "mentions", "correspondsTo"].includes(e.predicate))
  same(Object.values(report.statements.document).reduce((sum, count) => sum + count, 0), documents.length)
  same(Object.values(report.statements.domain).reduce((sum, count) => sum + count, 0), edges.length - documents.length)
  ;["documented", "candidate", "disputed"].forEach(function(state) {
    same(report.statements.document[state] || 0, documents.filter(e => e.state === state).length)
    same(report.statements.domain[state] || 0, edges.filter(e => e.state === state && !documents.includes(e)).length)
  })
  expect((report.candidateOmissions.unresolvedEndpoint || 0) + (report.candidateOmissions.propertyFragment || 0) ===
    report.unanchoredCandidates, report.candidateOmissions)
  expect(report.statements.documentedQuestionPredicates > 0 && report.statements.reviewedCorrections === 0, report.statements)
  var name = node => node.label || node.value
  var before = {
    classes: score(edges.filter(e => e.object.kind === "type").map(e => name(e.object)), gold.classes),
    instances: score(edges.filter(e => e.predicate === "type").map(e => [name(e.subject).replace(/^.*#/, ""), name(e.object)]), gold.instances),
    taxonomy: score(edges.filter(e => e.predicate === "subClassOf").map(e => [name(e.subject), name(e.object)]), gold.taxonomy),
    relations: score(edges.filter(e => !["type", "subClassOf"].includes(e.predicate)).map(e => [name(e.subject), e.predicate, name(e.object)]), gold.relations),
    definitions: score([], gold.definitions), axioms: score([], gold.axioms)
  }
  var classes = model("classes").filter(c => !c.document)
  var instances = model("instances")
  var relations = model("relations")
  var after = {
    classes: score(classes.map(c => c.label), gold.classes),
    instances: score([].concat.apply([], instances.map(i => i.classes.map(c => [i.label, c.label]))), gold.instances),
    taxonomy: score(model("taxonomy").filter(t => t.basis !== "page type").map(t => [t.subject.label, t.object.label]), gold.taxonomy),
    relations: score(relations.map(r => [r.subject.label, r.predicate, r.object.label]), gold.relations),
    definitions: score(instances.filter(i => i.definitions.length).map(i => i.label), gold.definitions),
    axioms: score(model("axioms").filter(a => a.kind === "oneOf").map(a => [a.label, a.value.join("|")]), gold.axioms)
  }
  // Relations and definitions are listed as samples in the gold set, so only closed sets test precision.
  var closed = ["classes", "instances", "taxonomy", "axioms"]
  Object.keys(gold).forEach(function(part) {
    var show = s => s.hits + "/" + s.expected + " recall" + (closed.includes(part) && s.found ? ", " + Math.round(s.precision * 100) + "% precision" : "")
    print("SCORE " + part + " · before " + show(before[part]) + " · after " + show(after[part]))
    expect(after[part].recall >= 0.95, { part: part, missing: after[part].missing })
  })
  closed.forEach(part => expect(after[part].precision >= 0.95, { part: part, extra: after[part].extra }))

  // One setting from two pages is one instance. A different owner, type or project stays separate.
  var retry = instances.filter(i => i.label === "retryLimit")
  expect(retry.length === 1 && retry[0].sources.length === 2, retry)
  same(retry[0].properties["default"].sort(), ["3", "5"])
  var limits = instances.filter(i => i.label === "limit")
  expect(limits.length === 3 && new Set(limits.map(i => i.owner)).size === 3, limits)
  var issues = model("issues")
  expect(issues.some(i => i.kind === "conflicting_default" && /retryLimit/.test(i.detail)), issues)
  expect(issues.some(i => i.kind === "differs_from_documentation" && /retrylimit in api\/server.yaml: 9/.test(i.detail)), issues)

  // A bold bullet only suggests membership. Tables and declarations state it.
  expect(instances.find(i => i.label === "Bucket").classes[0].status === "candidate" && retry[0].classes[0].status === "structural", "evidence grade")

  // Hidden, fenced, measured and vague text contributes nothing.
  var everything = JSON.stringify([classes, instances, relations])
  ;["fencedOnly", "commentOnly", "cold start", "First try", "old weights"].forEach(text => expect(!everything.includes(text), text))

  // Every citation points at the exact words, and one item exposes its links.
  var vault = model("instances", { search: "vault" })[0]
  var detail = run("ontology.model", { view: "detail", id: vault.id })
  expect(detail.ok && detail.evidence.length === 2 && detail.evidence.every(e => e.quote.includes("Vault") && e.line > 0), detail)
  expect(detail.relations.length === 0 || detail.relations.every(r => r.subject.id === vault.id || r.object.id === vault.id), detail.relations)
  var mentioned = model("relations", { predicate: "mentions" })
  expect(mentioned.every(r => r.status === "structural"), mentioned)

  // Page, filter and reject unsupported requests.
  var page = run("ontology.model", { view: "instances", limit: 5, offset: 5 })
  expect(page.items.length === 5 && page.more && page.total === instances.length && page.items[0].id === instances[5].id, page)
  expect(model("instances", { "class": "tool" }).length === 2, "class filter")
  ;[{ view: "secret" }, { view: "classes", limit: 501 }, { view: "detail", id: "x" }, { path: "x" }].forEach(p =>
    expect(run("ontology.model", p).ok === false, p))
  expect(run("ontology.export", { format: "xml" }).ok === false, "format")
  expect(run("ontology.model", {}, { wikiontology: false }).ok === false, "disabled")
  expect(run("ontology.model", {}, { wikiaccess: "ro" }).ok, "read-only")

  // The console offers the same views with paging, evidence and a file export.
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  var choices = ["Instances", 0, "Back", "Back", 0]
  var answers = ["vault", base + "/out.ttl"]
  var shown = []
  var man = new MiniAWikiMan({ wikiroot: root, wikiaccess: "ro", wikiontology: true }, {
    choose: function(label, options) {
      var pick = choices.shift()
      return isString(pick) ? options.findIndex(option => option.includes(pick)) : pick
    },
    ask: () => answers.shift(), print: value => shown.push(isString(value) ? value : JSON.stringify(value)) })
  man.runOperation("ontology.model")
  expect(shown.join("\n").includes("Encrypted storage for ledgers"), shown)
  man.runOperation("ontology.export")
  expect(io.readFileString(base + "/out.ttl").includes("owl:Ontology") && !choices.length, choices)

  // A reviewer's rejection removes the equal structural statement on that page.
  var view = run("ontology.query", { browse: "index" })
  var invoice = view.edges.find(e => e.predicate === "type" && e.subject.value === "Invoice")
  var rejected = run("ontology.curate", { snapshot: view.snapshot, decision: "reject", id: invoice.claim, author: "Test", note: "Wrong class" })
  expect(rejected.ok, rejected)
  expect(!model("instances").some(i => i.label === "Invoice" && i.classes.some(c => c.label.toLowerCase() === "document")), "rejection")

  // Edits and deletions update only their own statements. A damaged store is rebuilt.
  write("mail/settings.md", corpus["mail/settings.md"].replace("| `outbox` | string | Queue name. |\n", ""))
  io.rm(root + "/store/api.md")
  expect(run("wiki.reindex").ok, "index")
  expect(!model("instances").some(i => ["outbox", "Owner"].includes(i.label)), "changed pages are withheld before the refresh")
  var update = run("ontology.reconcile")
  expect(update.model.changed === 1 && update.model.removed === 1, update)
  expect(model("instances").some(i => i.label === "Relay host") && !model("instances").some(i => ["outbox", "Owner"].includes(i.label)), "update")
  io.writeFileString(root + "/.mini-a-wiki-state/ontology-model.json", "{broken")
  expect(run("ontology.status").outdated === Object.keys(corpus).length - 1, "damaged store")
  expect(run("ontology.reconcile").model.changed === Object.keys(corpus).length - 1, "rebuild")

  // Deleting the ontology also removes the consolidated facts.
  var local = run("ontology.status").local
  expect(run("ontology.delete", { revision: local.revision }).ok && !io.fileExists(root + "/.mini-a-wiki-state/ontology-model.json"), "delete")

  // Unit checks for naming rules.
  same(["Core Helper Functions", "Properties", "Caches", "Statuses", "Status", "Examples", "How it works", "ow.format utilities", "Filtering methods"]
    .map(t => facts.className(t, true) || null), ["helper function", "property", "cache", null, null, null, null, null, "method"])
  same(["Cookies", "Time series", "Search indices", "Matrices", "Run modes", "Export formats", "Move skills between folders", "Undo last exchanges", "Source contains"]
    .map(t => facts.className(t, true) || null), ["cookie", null, "search index", "matrix", "run mode", "export format", null, null, null])
  same([["Bases de dados", "pt"], ["Serviços externos", "pt"], ["Resumo", "pt"], ["Redes privadas", "es"], ["Réseaux", "fr"], ["服务列表", "zh"], ["概述", "zh"]]
    .map(t => facts.className(t[0], true, t[1]) || null), ["base de dados", "serviço externo", null, "red privada", "réseau", "服务", null])
  checkCandidateExport()
  checkEntityDecisions()
  checkIdentifiers()
  checkEndpointPages()
  checkStructure()
  print("Consolidated ontology: " + checks + " checks passed")
} finally {
  io.rm(base)
}
