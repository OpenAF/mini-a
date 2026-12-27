// Exercise independent graph and embedding stores and the authorization boundary.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-graph.js")
load("js/wiki/mini-a-families.js")
var root = String(io.createTempDir("familyTests"))
var permitted = true
var catalog = new MiniAFamilies(root + "/catalog", "tenant", function() { return permitted })
var count = 0

// Fail with a nonzero process status even on runtimes that swallow script exceptions.
function assertFamily(condition, name) {
  if (!condition) throw new Error(name)
  count++
}

// Ensure denial happens before returning any result.
function denied(fn) {
  var failed = false
  try {
    fn()
  } catch (error) {
    failed = true
  }
  assertFamily(failed, "expected denial")
}

// Build a fresh semantic index with equivalent evidence.
function indexFamily(dir, session, text) {
  var calls = 0
  var graph = new MiniAWikiGraph({ graphDir: root + "/" + dir, family: session, modelFingerprint: "fixture-v1",
    llmExtractFn: function() {
      calls++
      return { relationships: [{ from: "Foo", to: "Bar", type: "RELATED_TO", provenance: "EXTRACTED", evidence: { quote: "Foo uses Bar" } }] }
    } })
  var pages = [{ path: "a.md", meta: { title: "A" }, links: [], body: text }]
  graph.buildStructural(pages)
  graph.buildSemantic(pages)
  var edges = graph._state.edges.filter(e => !e._deleted && e.from === "concept:id:foo")
  assertFamily(edges.length === (text === "Foo uses Bar" ? 1 : 0), "evidence validation")
  return calls
}

// Exercise the installed mvs channel and dimension checks.
function vectorFamily(dir, session, dimensions) {
  var cache = new MiniAEmbeddings(root + "/" + dir + ".mv", { model: { type: "fixture", model: "test" },
    family: session, dimensions: dimensions, request: function() { return dimensions === 2 ? [1, 0] : [1, 0, 0] } })
  try {
    assertFamily(cache.get("Foo").length === dimensions, "dimensions")
    return cache.stats.calls
  } finally {
    cache.close()
  }
}

try {
  var seed = catalog.session([], "contract", true)
  assertFamily(indexFamily("a", seed, "Foo uses Bar") === 1, "cold graph")
  assertFamily(vectorFamily("a", seed, 2) === 1, "cold vector")
  var entries = seed.review()
  entries["definition:core/Foo"] = "Widget"
  var pin = catalog.publish("shared", 1, entries)
  assertFamily(catalog.publish("shared", 1, entries) === pin, "idempotent publication")
  var consumer = catalog.session([pin], "contract")
  assertFamily(indexFamily("b", consumer, "Foo uses Bar") === 0, "graph replay")
  assertFamily(indexFamily("c", consumer, "Foo avoids Bar") === 1, "changed source")
  assertFamily(vectorFamily("b", consumer, 2) === 0, "vector replay")
  assertFamily(vectorFamily("c", consumer, 3) === 1, "dimension change")
  var cap = { subject: "Invoice", predicate: "maxCardinality", object: 1 }
  var constraintA = catalog.publish("limit", 1, { "definition:app/a": cap })
  var constraintB = catalog.publish("limit", 2, { "definition:app/b": Object.assign({}, cap, { object: 2 }) })
  var incompatible = catalog.resolve([constraintA, constraintB])
  assertFamily(!Object.keys(incompatible.entries).length && Object.keys(incompatible.conflicts).length === 2, "constraint conflict across keys")
  denied(() => catalog.session([constraintA, constraintB], "contract"))
  var left = catalog.publish("left", 1, { "definition:core/X": "A" }, [pin])
  var right = catalog.publish("right", 1, { "definition:core/X": "B" }, [pin])
  var diamond = catalog.publish("both", 1, {}, [left, right])
  var view = catalog.resolve([diamond], ["definition"])
  assertFamily(view.origins["definition:core/Foo"].length === 1 && view.conflicts["definition:core/X"].length === 2, "diamond")
  var old = catalog.resolve([left])
  var next = catalog.resolve([right])
  var preview = MiniAFamilies.compose(old, next, { "definition:core/X": { value: "C" }, "definition:core/Foo": { exclude: true } })
  assertFamily(preview.states["definition:core/X"] === "disputed" && !preview.entries["definition:core/Foo"], "three-way")
  var schema = { kind: "table", fields: [{ name: "id", type: "integer" }] }
  var plan = MiniAFamilies.plan({ entries: { "structure:orders": schema }, conflicts: {} },
    { "structure:requests": { kind: "table", fields: [{ name: "key", type: "integer" }] } })
  assertFamily(plan[0].status === "structural" && plan[1].status === "unconfirmed", "renamed schema")
  // Identical digests alone cannot justify reusing an old shape.
  var signed = Object.assign({ digest: sha256("contract") }, schema)
  var inventory = { entries: { "structure:orders": signed }, conflicts: {} }
  var stale = Object.assign({}, signed, { fields: [{ name: "id", type: "string" }] })
  assertFamily(MiniAFamilies.plan(inventory, inventory.entries)[0].status === "exact", "same contract")
  assertFamily(MiniAFamilies.plan(inventory, { "structure:orders": stale })[0].status === "changed", "stale digest")

  // A role match may reorder authorized work, never add or remove a task.
  var tasks = ["plain", "orders", "customers", "unknown", "payment"].map(name =>
    ({ source: { id: "api", domain: "sales" }, rule: { name: name, predicate: "uses", kind: "metadata" } }))
  var guides = { entries: { "definition:app/payment": "handle",
    "playbook:orders": { domain: "sales", predicate: "uses", requires: { id: "integer" } } }, conflicts: {} }
  var ordered = MiniAFamilies.order(tasks, guides, {})
  assertFamily(ordered[0] === tasks[4] && ordered.length === tasks.length, "vocabulary and missing schema")
  tasks[1].rule.schema = { properties: { id: { type: "integer" } } }
  ordered = MiniAFamilies.order(tasks, guides, MiniAFamilies.inventory(tasks), [])
  assertFamily(ordered[0] === tasks[1] && ordered[1] === tasks[4] && ordered[3] === tasks[2], "live schema and independent slot")
  // Test conditional S3 publication and a lost acknowledgement with an isolated backend double.
  var blobs = {}
  var backend = {
    type: "s3", prefix: "families/",
    exists: function(key) { return isDef(blobs[key]) },
    read: function(key) { return blobs[key] },
    writeIfAbsent: function(key, raw) {
      if (!isDef(blobs[key])) blobs[key] = raw
      throw new Error("lost acknowledgement")
    }
  }
  var remote = new MiniAFamilies(backend, "tenant", function() { return true })
  assertFamily(remote.publish("shared", 1, entries) === pin, "portable digest")
  var remoteSession = remote.session([pin], "contract")
  assertFamily(remoteSession.lookup("definition:core/Foo") === "Widget", "remote resolution")
  // Simulate interruption between the object write and the conditional version marker.
  var marker = Object.keys(blobs).filter(k => blobs[k] === pin)[0]
  delete blobs[marker]
  denied(() => remote.resolve([pin]))
  denied(() => remoteSession.lookup("definition:core/Foo"))
  assertFamily(remote.publish("shared", 1, entries) === pin && blobs[marker] === pin, "resume interrupted publication")
  delete blobs[pin + ".json"]
  denied(() => remoteSession.lookup("definition:core/Foo"))
  denied(() => catalog.publish("bad", 1, { "playbook:run": { domain: "test", predicate: "uses", args: {} } }))
  denied(() => catalog.publish("bad", 1, { "reference:doc": { scope: "test" } }))
  var diff = MiniAFamilies.compare([old, next])
  assertFamily(diff.disputed.length === 1 && diff.common["definition:core/Foo"] === "Widget", "common extraction")
  var proposal = MiniAFamilies.propose([{ subject: { kind: "entity", value: "private" }, predicate: "uses",
    object: { kind: "entity", value: "private" }, state: "documented" }], "core")
  assertFamily(proposal.reviewRequired && !JSON.stringify(proposal).includes("private"), "instance names stripped")
  var foreign = new MiniAFamilies(root + "/catalog", "other", function() { return true })
  denied(() => foreign.resolve([pin]))
  permitted = false
  denied(() => consumer.lookup("definition:core/Foo"))
  denied(() => catalog.resolve([diamond]))
  permitted = true
  io.writeFileString(root + "/catalog/" + pin + ".json", "{}")
  denied(() => catalog.resolve([diamond]))
  denied(() => consumer.lookup("definition:core/Foo"))
  print("Family checks passed " + count)
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
} finally {
  io.rm(root)
}
