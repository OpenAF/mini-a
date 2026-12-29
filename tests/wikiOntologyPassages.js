// Exercise optional ontology-assisted lookup through the public WikiOps answer path.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-passages").toFile().getCanonicalPath())
var checks = 0

function expect(value, detail) {
  if (!value) throw new Error(JSON.stringify(detail).slice(0, 1700))
  checks++
}

function run(action, params, extra) {
  var ops = new MiniAWikiOps(Object.assign({ wikiroot: root, wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true }, extra))
  return ops.execute(ops.spec(action, params || {}), { confirm: true })
}

function lookupAnswer(lookup, options, extra) {
  return run("wiki.answer", Object.assign({ question: "Where is the reference?", ontologyLookup: lookup }, options), extra)
}

function write(path, text) {
  io.writeFileString(root + "/" + path, text)
}

function refresh() {
  expect(run("wiki.reindex").ok, "reindex")
  expect(run("ontology.reconcile").ok, "reconcile")
}

// Verify ranges against raw source, including CRLF and UTF-16 offsets.
function verified(result, page, words) {
  expect(result.ok && result.ontologyLookup.status === "excerpts" && result.routes.includes("ontology-passages"), result.ontologyLookup || result)
  var raw = io.readFileString(root + "/" + page)
  var citations = result.ontologyLookup.citations
  citations.forEach(function(citation) {
    var p = citation.passage
    expect(citation.page === page && p.page === page && citation.revision === p.revision && /^[a-f0-9]{40}$/.test(p.revision), citation)
    expect(raw.substring(p.charStart, p.charEnd) === citation.excerpt && p.passageId && p.generation, citation)
    expect(raw.substring(0, p.charStart).split("\n").length === citation.line, citation)
  })
  expect(words.every(word => citations.some(c => c.excerpt.includes(word))), citations)
  return citations
}

var command = { name: "ledger sync", kind: "command" }
var field = { name: "net.retry", kind: "parameter", owner: "client.call", property: "default" }
try {
  var guide = "# Reference 😀\r\n\r\n## Commands\r\n\r\n| Command | Description |\r\n|---|---|\r\n" +
    "| `ledger sync` | Copies records only when the ledger is unlocked. |\r\n\r\n" +
    "## `client.call()`\r\n\r\n| Parameter | Default | Description |\r\n|---|---|---|\r\n" +
    "| `net.retry` | `4` | Retries on transient failures only. |\r\n\r\n" +
    "Bill is an alias of Invoice\r\nInvoice is a Document\r\nInvoice requires Deposit\r\n"
  write("Reference.md", guide)
  write("Server.md", "# Server\n\n## `server.call()`\n\n| Parameter | Default | Description |\n|---|---|---|\n" +
    "| `net.retry` | `7` | Retry failed writes. |\n")
  write("Hidden.md", "# Hidden\n\n<div hidden>\n\n| Command | Description |\n|---|---|\n" +
    "| `hidden canary` | Keep this secret. |\n\n</div>\n")
  write("Service.md", "---\ntitle: Service\ntype: reference\nsource: service.json\ningest_source_key: " + sha1("service.json") +
    "\n---\n# Service\n\n```json\n" + JSON.stringify({
      help: { expects: [{ name: "schema.timeout", desc: "Wait time", default: 9 }] }
    }) + "\n```\n")
  refresh()

  // Optional lookup leaves the ordinary response and its citation numbering intact.
  var baseline = run("wiki.answer", { question: "Where is the reference?" })
  expect(!baseline.ontologyLookup && !baseline.routes.includes("ontology-passages"), baseline)
  var caches = ["ontology.json", "ontology-model.json"].map(name => root + "/.mini-a-wiki-state/" + name)
  var before = caches.map(path => io.readFileString(path))
  var retrieved = lookupAnswer(command)
  verified(retrieved, "Reference.md", ["ledger sync", "only when the ledger is unlocked"])
  var comparable = Object.assign({}, retrieved, { routes: retrieved.routes.filter(r => r !== "ontology-passages") })
  delete comparable.ontologyLookup
  expect(JSON.stringify(comparable) === JSON.stringify(baseline), comparable)
  verified(lookupAnswer(field), "Reference.md", ["Default", "`4`", "transient failures only", "client.call()"])
  verified(lookupAnswer(Object.assign({}, field, { property: "owner" })), "Reference.md", ["client.call()", "net.retry"])
  verified(lookupAnswer({ name: "Bill", property: "alias" }), "Reference.md", ["Bill is an alias of Invoice"])
  verified(lookupAnswer({ name: "schema.timeout", property: "default", page: "Service.md" }), "Service.md", ["schema.timeout", "\"default\":9"])

  var double = lookupAnswer({ name: "net.retry", kind: "parameter", property: "default" })
  expect(double.ontologyLookup.status === "ambiguous" && !double.ontologyLookup.citations.length, double)
  verified(lookupAnswer({ name: "net.retry", property: "default", page: "Server.md" }), "Server.md", ["`7`"])
  var reader = new MiniAWikiManager({ root: root, access: "ro", wikiretrievalv2: true, wikiontology: true, wikiunifiedretrieval: true })
  try {
    // Narrow the opened reader to one source plus its derived state.
    reader._fileAccess = new MiniAFileAccess([root + "/.mini-a-wiki-state", root + "/Server.md"])
    var denied = reader.answer("Where is the command?", { ontologyLookup: Object.assign({}, command, { page: "Reference.md" }) })
    expect(denied.ok && denied.ontologyLookup.status === "unavailable" && !denied.ontologyLookup.citations.length, denied)
    var allowed = reader.answer("What is the default?", { ontologyLookup: { name: "net.retry", property: "default", page: "Server.md" } })
    verified(allowed, "Server.md", ["`7`"])
  } finally {
    reader.close()
  }
  var hidden = lookupAnswer({ name: "hidden canary" })
  expect(!hidden.ontologyLookup.citations.length && !/Keep this secret/.test(JSON.stringify(hidden)), hidden)
  var disabled = lookupAnswer(command, {}, { wikiontology: false })
  expect(disabled.ontologyLookup.status === "unavailable" && !disabled.routes.includes("ontology-passages"), disabled)

  var proof = lookupAnswer(command, { question: "What does Invoice require?" })
  expect(proof.status === "supported" && proof.claims.length === 1 && proof.claims[0].object.value === "Deposit", proof)
  verified(proof, "Reference.md", ["ledger sync"])
  var invalid = lookupAnswer({ name: "net.retry", property: "invented" })
  expect(!invalid.ok && invalid.error === "invalid_ontology_lookup", invalid)
  expect(caches.every((path, i) => io.readFileString(path) === before[i]), "lookup leaves the projections unchanged")

  // A local rejection removes the alias route without changing the source text.
  var graph = run("ontology.query", { predicate: "aliasOf" })
  var rejected = run("ontology.curate", { decision: "reject", id: graph.edges[0].claim, snapshot: graph.snapshot,
    author: "Reviewer", note: "Alias retired" })
  expect(rejected.ok && io.readFileString(root + "/Reference.md") === guide, rejected)
  var retired = lookupAnswer({ name: "Bill", property: "alias" })
  expect(!retired.ontologyLookup.citations.length && !retired.routes.includes("ontology-passages"), retired)

  // Disk edits and an index-only refresh both prevent stale citations.
  write("Reference.md", guide.replace("`4`", "`5`"))
  var stale = lookupAnswer(field)
  expect(stale.ontologyLookup.status === "stale" && !stale.ontologyLookup.citations.length, stale)
  expect(run("wiki.reindex").ok, "reindex edited reference")
  var pending = lookupAnswer(field)
  expect(pending.ontologyLookup.status === "unavailable" && !pending.ontologyLookup.citations.length, pending)
  expect(run("ontology.reconcile").ok, "refresh edited reference")
  verified(lookupAnswer(field), "Reference.md", ["`5`"])

  write("ClientAlternate.md", "# Alternate reference\n\n## `client.call()`\n\n| Parameter | Default | Description |\n|---|---|---|\n" +
    "| `net.retry` | `8` | Retries when the client is offline. |\n")
  refresh()
  var conflicting = lookupAnswer(field)
  expect(conflicting.ontologyLookup.status === "ambiguous" && !conflicting.ontologyLookup.citations.length, conflicting)
  verified(lookupAnswer(Object.assign({}, field, { page: "Reference.md" })), "Reference.md", ["`5`"])

  // The lookup can recover documentation when the lexical question has no hit.
  var unrelated = { question: "ZqvUnindexedTerm" }
  var lexical = run("wiki.answer", unrelated)
  expect(!lexical.citations.length && !lexical.claims.length, lexical)
  verified(lookupAnswer(command, unrelated), "Reference.md", ["ledger sync"])

  // Larger wikis require a page scope. The reader need not rebuild the rest.
  for (var i = 0; i < 64; i++) write("Extra" + i + ".md", "# Extra " + i + "\n\nUnique filler.\n")
  expect(run("wiki.reindex").ok, "index larger wiki")
  var wide = lookupAnswer(command)
  expect(wide.ontologyLookup.status === "scope_required" && !wide.ontologyLookup.citations.length, wide)
  verified(lookupAnswer(Object.assign({}, command, { page: "Reference.md" })), "Reference.md", ["ledger sync"])

  print("Ontology passages passed " + checks + " checks")
} finally {
  io.rm(root)
}
