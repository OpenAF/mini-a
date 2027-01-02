// Exercise the dedicated ontology Dream in disposable wikis. Model calls are simulated.
// Run with: oaf -f tests/wikiOntologyDream.js
load("js/wiki/mini-a-wikiops.js")
global.__mini_a_dreams_lib_mode = true
load("js/memory/mini-a-dreams.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var base = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-dream").toFile().getCanonicalPath())
var checks = 0

function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info))
  checks++
}

// Create a wiki and publish its passage index, without any ontology state.
function wiki(name, count) {
  var root = base + "/" + name
  io.mkdir(root)
  for (var i = 0; i < count; i++) io.writeFileString(root + "/Page" + i + ".md", "# Page " + i + "\n\nVessel" + i + " carries cargo.\n")
  var ops = runner(root)
  var indexed = ops.execute(ops.spec("wiki.reindex", {}), { confirm: true })
  expect(indexed.ok, indexed)
  return root
}

function runner(root, extra) {
  return new MiniAWikiOps(Object.assign({ wikiroot: root, wikiaccess: "rw", wikiontology: true }, extra))
}

function dream(ops, params) {
  return ops.execute(ops.spec("dream.ontology", params || {}), { confirm: true })
}

function files(root) {
  return io.listFiles(root).files
           .filter(f => /\.md$/.test(f.filename))
           .map(f => f.filename + ":" + sha256(io.readFileString(f.filepath)))
           .sort()
           .join()
}

var savedResolve
var savedComplete
try {
  // One run passes the 100-page limit of a single refresh.
  var root = wiki("large", 230)
  var state = root + "/.mini-a-wiki-state/ontology.json"
  var before = files(root)
  var preview = dream(runner(root), { dryrun: true })
  expect(preview.ok && preview.dryrun && preview.review.outdated >= 230 && !io.fileExists(state), preview)
  var full = dream(runner(root))
  expect(full.ok && !full.partial && full.ontology.passes === 3 && !full.ontology.pending && full.ontology.changed >= 230, full)
  expect(full.review.outdated === 0 && isNumber(full.review.suggestions) && isNumber(full.review.disputed) && !full.advisor, full.review)
  expect(files(root) === before && !io.fileExists(root + "/.mini-a-wiki-state/ontology-edits.json") &&
    !io.fileExists(root + "/.mini-a-wiki-state/ontology-merges.json"), "Pages or decisions changed")
  var again = dream(runner(root))
  expect(again.ok && again.ontology.passes === 1 && !again.ontology.writes, again)
  var status = runner(root)
  status = status.execute(status.spec("ontology.status", {}), {})
  expect(status.ok && status.outdated === 0, status)

  // Preserve allows derived data. Confirmation, access and the ontology switch stay required.
  expect(dream(runner(root, { dreamwikipolicy: "preserve" })).policy === "preserve", "preserve")
  var open = runner(root)
  expect(open.execute(open.spec("dream.ontology", {}), {}).ok === false, "confirmation")
  expect(dream(runner(root, { wikiaccess: "ro" })).ok === false, "read-only")
  expect(dream(runner(root, { wikiontology: false })).ok === false, "disabled")
  var direct = new MiniADreams({ usewiki: true, wikiroot: root, wikiaccess: "rw", dreamwikimode: "ontology" }, function() {}).dreamWiki()
  expect(!direct.ok && direct.reason === "ontology-disabled", direct)

  // Cancellation and the time limit keep the passes already saved.
  var slow = wiki("resume", 150)
  var cancelled = runner(slow)
  var polls = 0
  cancelled.isCancelled = () => ++polls > 1
  var stopped = dream(cancelled)
  expect(stopped.ok && stopped.status === "cancelled" && stopped.ontology.changed === 100 && stopped.ontology.pending >= 50, stopped)
  var resumed = dream(runner(slow))
  expect(resumed.ok && resumed.ontology.passes === 1 && !resumed.ontology.pending, resumed)
  var timed = dream(runner(wiki("timed", 150)), { refreshSeconds: 0.001 })
  expect(timed.ok && timed.partial && timed.reason === "maxSeconds" && timed.ontology.passes === 1, timed)

  // A storage limit fails once, with its own code, and is not retried.
  var limited = new MiniAWikiManager({ root: root, access: "rw", backend: "fs", skipBootstrap: true, wikiontology: true })
  try {
    var calls = 0
    limited.ontology = function() {
      calls++
      if (calls > 1) return { ok: false, error: "claim_limit" }
      return { ok: true, changed: 100, removed: 0, pending: 9, skipped: 0, statements: 0, proseCandidates: 0, writes: 1 }
    }
    var limit = limited.refreshOntology()
    expect(!limit.ok && limit.error === "claim_limit" && limit.changed === 100 && calls === 2, limit)
  } finally {
    limited.close()
  }

  // Ingestion finishes every page as well, instead of stopping after the first hundred.
  var ingested = new MiniAWikiManager({ root: wiki("ingested", 130), access: "rw", backend: "fs", skipBootstrap: true,
    wikiontology: true, wikiontologyingest: true })
  try {
    var imported = {}
    ingested.enrichOntology("ingest", imported)
    expect(imported.ontology.ok && !imported.ontology.pending && imported.ontology.passes === 2, imported)
  } finally {
    ingested.close()
  }

  // The optional refresh after another Dream mode completes as well.
  var hooked = new MiniADreams({ usewiki: true, wikiroot: wiki("hook", 130), wikiaccess: "rw", dreamwikimode: "reindex",
    wikiontology: true, wikiontologydream: true }, function() {}).dreamWiki()
  expect(hooked.ok && hooked.ontology.ok && !hooked.ontology.pending && hooked.ontology.passes === 2, hooked)

  // Proposals need both the advisor switch and a request. They are cached, never accepted.
  savedResolve = MiniADiscoveryModel.resolve
  savedComplete = MiniADiscoveryModel.complete
  var requests = 0
  MiniADiscoveryModel.resolve = () => ({ descriptor: { role: "main", model: "fixture", recipient: "fixture" } })
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    requests++
    var payload = JSON.parse(body.messages[1].content)
    var at = payload.passages.findIndex(p => /Vessel\d/.test(p.text))
    if (at < 0) return { input: 100, output: 40, content: JSON.stringify({ proposals: [] }) }
    var quote = /Vessel\d+ carries cargo\./.exec(payload.passages[at].text)[0]
    var proposals = payload.candidates ? [] : [{ subject: quote.split(" ")[0], predicate: "declaredAs", object: "class",
      rationale: "Consider this class.", evidence: [{ id: payload.passages[at].id, quote: quote }] }]
    return { input: 100, output: 40, content: JSON.stringify({ proposals: proposals }) }
  }
  var small = wiki("proposals", 2)
  expect(dream(runner(small), { proposals: true }).reason === "advisor-disabled" && !requests, "advisor switch")
  expect(!dream(runner(small, { wikiontologyadvisor: true })).advisor && !requests, "request")
  expect(!dream(runner(small, { wikiontologyadvisor: true }), { proposals: true, dryrun: true }).advisor && !requests, "preview")
  var bounded = dream(runner(small, { wikiontologyadvisor: true }), { proposals: true, maxCalls: 1 })
  expect(bounded.ok && bounded.partial && bounded.advisor.modelCalls === 1 && bounded.advisor.remaining, bounded)
  var proposed = dream(runner(small, { wikiontologyadvisor: true }), { proposals: true })
  expect(proposed.ok && !proposed.partial && proposed.advisor.ok && proposed.advisor.proposals === 2, proposed)
  expect(!JSON.stringify(proposed.advisor).includes("Vessel") &&
    !io.fileExists(small + "/.mini-a-wiki-state/ontology-edits.json"), "accepted or leaked proposals")

  // An extraction limit stays visible without blocking proposals on every run.
  var spans = []
  for (var s = 0; s < 1005; s++) spans.push("`setting_" + s + "`")
  var rows = ["| Parameter | Description |", "|---|---|"]
  for (var r = 0; r < 2005; r++) rows.push("| `limit" + r + "` | Threshold. |")
  var mentions = wiki("mentions", 1)
  io.writeFileString(mentions + "/Page0.md", "# Page 0\n\nVessel0 carries cargo.\n\n" + spans.join("\n\n") + "\n")
  var tables = wiki("tables", 1)
  io.writeFileString(tables + "/Limits.md", "# Limits\n\n" + rows.join("\n") + "\n")
  ;[mentions, tables].forEach(function(root) {
    var ops = runner(root)
    expect(ops.execute(ops.spec("wiki.reindex", {}), { confirm: true }).ok, "index")
    requests = 0
    var report = dream(runner(root, { wikiontologyadvisor: true }), { proposals: true, maxCalls: 1 })
    expect(report.ok && report.advisor && requests === 1, report)
    if (root === mentions) expect(!report.ontology.partial && report.ontology.coverage.trimmed === 1, report)
    else expect(report.partial && report.ontology.coverage.truncated === 1, report)
  })

  // Studio checks the ontology switch, the advisor switch and consent before queuing.
  loadLib(__miniAPath("js/studio/wiki-studio-bootstrap.js"))
  wikiStudioBootstrap(String(new java.io.File(".").getCanonicalPath()))
  ;["common", "registry", "api", "pages", "graph", "outbound", "sources", "jobs", "operations"].forEach(function(name) {
    loadLib(__miniAPath("js/studio/wiki-studio-" + name + ".js"))
  })
  var validate = WikiStudioServer.prototype.ontologyDreamParams
  var target = { root: small }

  function rejected(host, options, confirmation) {
    try {
      validate.call(host, target, options, confirmation || {}, "manage")
    } catch (error) {
      return error.code
    }
  }

  var consent = { modelAccess: true }
  var asked = { ontology: { proposals: true, maxCalls: 2 } }
  expect(rejected({ config: {} }, {}) === "ontology_disabled", "Studio ontology switch")
  MiniAWikiManager.setIntegrationDefaults({ wikiontology: true })
  expect(rejected({ config: {} }, asked, consent) === "advisor_disabled", "Studio advisor switch")
  expect(rejected({ config: { ontologyAdvisor: true } }, asked) === "advisor_disabled", "Studio consent")
  expect(rejected({ config: { ontologyAdvisor: true } }, { ontology: { proposals: true, maxCalls: 99 } }, consent) === "invalid_options", "Studio limits")
  expect(validate.call({ config: { ontologyAdvisor: true } }, target, asked, consent, "manage").maxCalls === 2, "Studio request")
  var job = { id: "none", operation: "dream.ontology", params: validate.call({ config: {} }, target, {}, {}, "manage") }
  var savedGet = WikiStudioJobs.prototype.get
  WikiStudioJobs.prototype.get = () => ({ cancelRequested: false })
  try {
    var worker = wikiStudioExecute({ home: base }, { id: "w", root: small, access: "rw", graph: { enabled: false }, retrieval: {} }, job, function() {})
    expect(worker.ok && worker.mode === "ontology" && worker.review && !worker.advisor, worker)
  } finally {
    WikiStudioJobs.prototype.get = savedGet
    MiniAWikiManager.setIntegrationDefaults({})
  }
  print("Ontology Dream: " + checks + " checks passed")
} finally {
  if (savedResolve) MiniADiscoveryModel.resolve = savedResolve
  if (savedComplete) MiniADiscoveryModel.complete = savedComplete
  io.rm(base)
}
