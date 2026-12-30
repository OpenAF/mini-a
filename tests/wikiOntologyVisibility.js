// Exercise the page, model, answer and native Discovery readers on the same V2 revisions.
// Run with env -u OAF_MINI_A_WIKI_LEXICAL oaf -f tests/wikiOntologyVisibility.js
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var base = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-visibility").toFile().getCanonicalPath())
var root = base + "/wiki"
var previousDir = global.__miniADiscoveryDir
var acquisition = MiniADiscoveryAcquisition
var checks = 0

// Keep every managed profile and checkpoint inside the disposable fixture.
global.__miniADiscoveryDir = base + "/discovery"
io.mkdir(root)
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true,
  usewikigraph: true, wikiontology: true, wikiunifiedretrieval: true, wikiontologyadvisor: true })

// Fail visibly even if the OpenAF launcher swallows the JavaScript exit status.
function expect(ok, info) {
  if (!ok) throw new Error(JSON.stringify(info))
  checks++
}

// Use the public operations to exercise both cold reads and the on-disk projections.
function run(name, params) {
  var result = runner.execute(runner.spec(name, params || {}), { confirm: true })
  expect(result.ok, { name: name, result: result })
  return result
}

// Simulate the former reader accepting a hidden declaration. Keep the actual page,
// V2 postings, hashes, Discovery evidence and profile unchanged across the upgrade.
function seedLegacy() {
  var visibility = acquisition.visibility
  var review = acquisition.reviewLines
  try {
    acquisition.visibility = () => ({ hidden: false, skipped: false })
    acquisition.reviewLines = function(bytes, eligible) {
      var text = af.fromBytes2String(bytes).replace(/<div hidden>/g, "<div public>")
      return review(af.fromString2Bytes(text), eligible)
    }
    var before = run("ontology.reconcile")
    expect(before.statements === 2, before)
    run("discovery.start", { runId: "legacy" })
    var old = run("discovery.query", { runId: "legacy", view: "ontology" })
    expect(old.evidence.some(o => o.subject === "SecretCanary"), old)
  } finally {
    acquisition.visibility = visibility
    acquisition.reviewLines = review
  }
  var path = root + "/.mini-a-wiki-state/ontology.json"
  var state = io.readFileJSON(path)
  state.pages["blocked.md"].proseVersion = 9
  io.writeFileJSON(path, state)
  var file = root + "/.mini-a-wiki-state/ontology-model.json"
  var model = io.readFileJSON(file)
  expect(model.pages["blocked.md"].facts.doc.t === "SecretCanary", "legacy model fixture")
  model.extractor = 1
  io.writeFileJSON(file, model)
}

// Capture the model payload without allowing a provider call.
function checkAdvisor() {
  var resolve = MiniADiscoveryModel.resolve
  var complete = MiniADiscoveryModel.complete
  var prompts = []
  try {
    MiniADiscoveryModel.resolve = () => ({ descriptor: { role: "main", model: "fixture" } })
    MiniADiscoveryModel.complete = function(cfg, model, body) {
      prompts.push(body.messages[1].content)
      return { input: 100, output: 5, content: '{"proposals":[]}' }
    }
    run("ontology.advise", { pages: ["visible.md", "blocked.md"] })
    expect(prompts.length === 1 && prompts[0].includes("Cargo requires Fuel") && !/SecretCanary|CanaryKey/.test(prompts[0]), prompts)
  } finally {
    MiniADiscoveryModel.resolve = resolve
    MiniADiscoveryModel.complete = complete
  }
}

try {
  // Hidden containers may start before a declaration, across lines or after long attributes.
  var openings = ["<DIV HIDDEN>", "<section\r\naria-hidden='true'>", '<span style="display:none">', '<p class="hidden">',
    '<article title="' + "a".repeat(600) + ' > end" hidden>', "<template>", "<style>", "<textarea>",
    "<script>", "<details>", "<pre>", "<code>"]
  openings.forEach(function(opening) {
    var body = opening + "\n# SecretCanary\n\nSecretCanary requires CanaryKey\n\n[Private](visible.md)\n"
    var entry = MiniAWikiOntology.extract({ _body: () => body }, {}, { path: "blocked.md", passageIds: [] })
    expect(entry.hidden && entry.skipped && !entry.rows.length && !entry.prose.length, entry)
    var review = acquisition.reviewLines(af.fromString2Bytes(body))
    expect(!review.choices.length, opening)
    var facts = MiniAOntologyFacts.extract(body, { path: "blocked.md" })
    expect(facts.doc.t === "blocked.md" && !facts.items.length && !facts.links.length && !facts.relations.length, facts)
  })

  // Any doubt about where a hidden region ends keeps the whole page hidden. Most of these came from
  // comparing random pages with what a browser shows.
  ;["<div hidden>\nSecretCanary\n</div", "<div\n\n<div hidden>\na\n</div>", "<span hidden>\n\na\n\n</span>\nSecretCanary", "<span hidden>\n- a\n</span>\nSecretCanary",
    "<div hidden>\n\n`</div>` SecretCanary\n\n</div>", "<div hidden>\n\n\\</div> SecretCanary\n\n</div>", "<div hidden>\n\n[x](</div>) SecretCanary\n\n</div>",
    "<div hidden>\n\n    </div>\n\nSecretCanary\n\n</div>", "<div hidden><p>a</div>\nSecretCanary</p>", "<details>\n~~~ a\n\n</details>\n~~~ SecretCanary",
    "</div a\n'\n<div hidden title='>'> SecretCanary", "<div hidden>\n<!-- </div> -->\nSecretCanary\n</div>", "<style>.x{display:none}</style>\n<div class=\"x\">SecretCanary</div>",
    "<div hidden>\n<textarea></div></textarea>\nSecretCanary", "<p style=\"width:0\">SecretCanary", "<p style=\"color:#fff\">SecretCanary"].forEach(function(body) {
    expect(acquisition.readable("# Freight\n\n" + body + "\n").hidden, body)
  })
  expect(acquisition.readable("<div hidden>\n# SecretCanary\n</div>\n").hidden, "nothing else to read")
  var plain = acquisition.readable("# Freight\n\n<img src=\"a.png\" style=\"width: 40%; margin: 0 auto\">\n<p style='text-align:center'>Cargo</p>\n")
  expect(!plain.hidden && !plain.blocked.size, "harmless layout")

  // Isolated comments hide the heading, declaration and link without hiding safe neighbors.
  var comments = "<!--\n# SecretCanary\nSecretCanary requires CanaryKey\n[Private](visible.md)\n-->\n# Freight\nCargo requires Fuel"
  var safe = MiniAOntologyFacts.extract(comments, { path: "comments.md" })
  expect(safe.doc.t === "Freight" && !safe.links.length, safe)
  var choices = acquisition.reviewLines(af.fromString2Bytes(comments)).choices
  expect(choices.length === 1 && choices[0].line === 7 && choices[0].claim.subject === "Cargo", choices)

  // A converted JSON source may legitimately describe HTML as sample data.
  var schema = { title: "Parcel", type: "object", properties: { weight: { type: "number", description: "<div hidden>" } } }
  var converted = "# Schema\n\n```json\n" + JSON.stringify(schema) + "\n```\n"
  var convertedFacts = MiniAOntologyFacts.extract(converted, { path: "schema.md", metadata: { ingest_source_key: sha1("schema") } })
  expect(convertedFacts.items.some(i => i.n === "weight"), convertedFacts)

  // An example can contain both a shorter fence and markup. Citations retain UTF-16 offsets.
  var text = ["# Freight 🚢", "", "Cargo requires Fuel", "", "````html", "<div hidden>", "```", "Fake requires Access",
    "[Example](blocked.md)", "</div>", "````", "", "Cargo uses pallets."].join("\r\n")
  var hidden = ["<div hidden>", "# SecretCanary", "", "SecretCanary requires CanaryKey", "", "SecretCanary uses CanarySeeds.",
    "", "## Parameters", "", "| Name | Type |", "| --- | --- |", "| CanaryFlag | string |", "", "[Private](visible.md)", "</div>"].join("\n")
  io.writeFileString(root + "/visible.md", text)
  io.writeFileString(root + "/blocked.md", hidden)
  run("wiki.reindex")
  var cfg = runner.targetConfig()
  var initial = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  initial.profile.publish = false
  initial.profile.sources[0].wiki.semantic = true
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: initial.profile, revision: initial.revision, confirm: true })
  seedLegacy()

  // Old rows must disappear on the first read, even before the next refresh.
  expect(run("ontology.status").outdated === 2, "stale facts")
  expect(!/Canary/.test(JSON.stringify(run("ontology.query", { browse: "index" }))), "cached declarations")
  expect(!/Canary/.test(JSON.stringify(run("ontology.export", { format: "json" }).data)), "cached facts")
  var stale = runner.execute(runner.spec("discovery.query", { runId: "legacy", view: "ontology" }), {})
  expect(!stale.ok && stale.error === "wiki_refresh_required", stale)
  var increment = run("discovery.refresh", { runId: "legacy", incremental: true })
  expect(increment.failures === 1 && increment.reused === 1, increment)
  var current = run("discovery.query", { runId: "legacy", view: "ontology" })
  expect(current.evidence.some(o => o.subject === "Cargo") && !/Canary/.test(JSON.stringify(current)), current)

  // Only the old page needs re-extraction. The previous fact format is rebuilt once.
  var refresh = run("ontology.reconcile")
  expect(refresh.changed === 2 && refresh.model.changed === 2 && refresh.skipped === 1 &&
    refresh.statements === 1 && refresh.proseCandidates === 1 && !refresh.model.unreadable, refresh)
  expect(run("ontology.reconcile").writes === 0 && !run("ontology.status").outdated, "repeated refresh")
  var view = run("ontology.query", { browse: "index" })
  expect(view.edges.length === 2 && view.edges.every(e => e.subject.value === "Cargo"), view)
  var result = run("ontology.export", { format: "json" })
  expect(!/Canary|Fake requires Access/.test(JSON.stringify(result.data)), result.data)
  var proof = run("wiki.answer", { question: "What does Cargo require?" })
  expect(proof.status === "supported" && proof.citations.length === 1, proof)
  var ref = proof.citations[0].passage
  expect(text.slice(ref.charStart, ref.charEnd) === "Cargo requires Fuel" && ref.textHash === sha1("Cargo requires Fuel"), ref)
  var denied = run("wiki.answer", { question: "What does SecretCanary require?" })
  expect(!denied.claims.length && !/CanaryKey|CanarySeeds/.test(JSON.stringify(denied)), denied)
  checkAdvisor()

  // Native reads skip hidden pages before the link, semantic and model fallbacks.
  var fresh = run("discovery.start", { runId: "checked" })
  var projected = run("discovery.query", { runId: "checked", view: "ontology" })
  expect(fresh.failures === 1 && projected.evidence.some(o => o.subject === "Cargo") &&
    !projected.evidence.some(o => o.predicate === "references") && !/Canary/.test(JSON.stringify(projected)), projected)

  // Filter comment lines from fallback excerpts without losing a nearby visible sentence.
  io.writeFileString(root + "/nesting.md", "# Nesting\n\n<!-- Sparrow uses CanarySeeds. -->\n\nSparrow uses straw for nesting.\n")
  run("wiki.reindex")
  var excerpt = run("wiki.answer", { question: "What does Sparrow use for nesting?" })
  expect(excerpt.status === "excerpts" && excerpt.answer.includes("straw") && !JSON.stringify(excerpt).includes("CanarySeeds"), excerpt)
  // The ontology reads around a folded section. Its text reaches no model, export, answer or prompt.
  io.writeFileString(root + "/folded.md", ["# Harbor", "", "| Crane | Purpose |", "|---|---|", "| Northlift | Moves crates. |", "", "<details>", "<summary>SecretCanary</summary>",
    "", "SecretCanary requires CanaryKey", "", "| Crane | Purpose |", "|---|---|", "| CanaryCrane | Moves CanarySeeds. |", "", "[Private](visible.md)", "", "</details>", "",
    "Northlift uses diesel for lifting.", ""].join("\n"))
  run("wiki.reindex")
  var folded = run("ontology.reconcile")
  expect(folded.model.coverage.withheld === 1 && folded.model.coverage.hidden === 1 && !folded.model.coverage.truncated, folded)
  var harbor = run("ontology.export", { format: "json" }).data
  expect(harbor.instances.some(i => i.label === "Northlift") && !/Canary/.test(JSON.stringify(harbor)), harbor.instances)
  expect(!harbor.relations.some(r => r.subject.label === "Harbor" && r.predicate === "references"), harbor.relations)
  expect(!/Canary/.test(JSON.stringify(run("ontology.query", { browse: "index" }))), "folded claims")
  ;["What does Northlift use for lifting?", "What does CanaryCrane move?", "What does SecretCanary require?"].forEach(function(question, i) {
    var told = run("wiki.answer", { question: question })
    expect(!/CanaryKey|CanarySeeds/.test(JSON.stringify(told)) && (i || told.answer.includes("diesel")), told)
  })
  var resolveModel = MiniADiscoveryModel.resolve
  var completeModel = MiniADiscoveryModel.complete
  try {
    var sent = []
    MiniADiscoveryModel.resolve = () => ({ descriptor: { role: "main", model: "fixture" } })
    MiniADiscoveryModel.complete = function(cfg, model, body) {
      sent.push(body.messages[1].content)
      return { input: 100, output: 5, content: '{"proposals":[]}' }
    }
    run("ontology.advise", { pages: ["folded.md"] })
    expect(sent.length === 1 && sent[0].includes("Northlift") && !/Canary/.test(sent[0]), sent)
  } finally {
    MiniADiscoveryModel.resolve = resolveModel
    MiniADiscoveryModel.complete = completeModel
  }
  // Discovery keeps the stricter rule and skips the whole page, like the hidden page and the one with a comment.
  var strict = run("discovery.start", { runId: "folded" })
  expect(strict.failures === 3 && strict.explored === 4 && !/Northlift|Canary/.test(JSON.stringify(run("discovery.query", { runId: "folded", view: "ontology" }))), strict)
  print("Ontology visibility passed (" + checks + " checks)")
} catch (e) {
  printErr(String(e) + " " + JSON.stringify(e) + " " + e.stack)
  throw e
} finally {
  if (isDef(previousDir)) global.__miniADiscoveryDir = previousDir
  else delete global.__miniADiscoveryDir
  io.rm(base)
}
