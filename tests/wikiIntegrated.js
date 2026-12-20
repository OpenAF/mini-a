// Exercise a real ingestion, V2, WikiOps and offline Dream in an isolated Wiki.
load("js/wiki/mini-a-wikiops.js")
global.__mini_a_ingest_lib_mode = true
load("js/wiki/mini-a-ingest.js")
global.__mini_a_dreams_lib_mode = true
load("js/memory/mini-a-dreams.js")
var root = getEnv("INTEGRATION_ROOT")
var integratedOptions = { wikiroot: root, wikiaccess: "rw", usewiki: true, ingestsource: root + "-src",
  ingestmode: "normalize", usewikigraph: true, wikigraphsemantic: false, wikiontology: true,
  wikiontologyingest: true, wikiontologydream: true, wikiunifiedretrieval: true, wikidiscoverygaps: "review" }

// Fail on a missing optional result, even if the underlying operation succeeded.
function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info))
}

function ingest() {
  var result = new MiniAIngest(integratedOptions, function() {}).run()
  expect(result.ok && result.ontology && result.ontology.ok, [result.error, result.ontology, result.failed, result.status, result.reason, integratedOptions.wikiontology])
  return result.ontology
}

var first = ingest()
var repeated = ingest()
expect(first.statements === 8 && !repeated.writes, [first, repeated])
var ops = new MiniAWikiOps(integratedOptions)
var inquiry = "Is Bill a Document?"

function invoke(name, p) {
  return ops.execute(ops.spec(name, p || {}), { confirm: true })
}

var proof = invoke("wiki.answer", { question: inquiry })
expect(proof.status === "supported" && proof.citations.length === 4, proof)

// Question ranking is local to natural-language answers. Reusing the reader
// must leave ordinary retrieval and explicit Lucene syntax alone.
var reader = new MiniAWikiManager({ root: root, access: "ro", backend: "fs", skipBootstrap: true,
  wikiontology: true, wikiunifiedretrieval: true })
try {
  var question = "Which record mentions Payment and INV12?"
  var options = { wiki: "primary", expandGraph: false, maxCandidates: 32, maxQueries: 16,
    maxInspected: 5, maxMillis: 2000, maxBytes: 12000, chunks: 5, tokens: 3000 }
  var initial = reader.retrieve(question, options)
  var engine = reader._retrievalV2
  var boosts = engine._answerBoosts
  var adjusted = 0
  engine._answerBoosts = function(fields) {
    adjusted++
    boosts.call(this, fields)
  }
  var excerpts = reader.answer(question)
  expect(excerpts.status === "excerpts" && excerpts.citations.some(c => c.excerpt.includes("Payment")), excerpts)
  var constrained = reader.answer(question, { applicability: { version: "999" } })
  expect(!constrained.citations.length && constrained.status === "unknown", constrained)
  expect(adjusted === 2, "expected two natural language reads")
  var syntax = 'prose:"INV12" AND prose:"Payment"'
  var explicit = reader.answer(syntax)
  var normal = reader.retrieve(syntax, options)
  expect(normal.evidence.length > 0 && JSON.stringify(explicit.citations.map(c => c.excerpt)) ===
    JSON.stringify(normal.evidence.map(e => e.content)), "explicit query changed")
  expect(JSON.stringify(initial.evidence) === JSON.stringify(reader.retrieve(question, options).evidence) &&
    adjusted === 2, "answer leaked into ordinary reads")
} finally {
  reader.close()
}

var gaps = invoke("ontology.gaps")
expect(gaps.items && gaps.items.length > 0, gaps)
var choice = { id: gaps.items[0].id, revision: gaps.revision, decision: "deferred" }
expect(invoke("ontology.review", choice).ok, "defer")
expect(!invoke("ontology.review", choice).ok, "duplicate")
var path = root + "/" + proof.citations[0].page
var before = io.readFileString(path)
io.writeFileString(path, before.replace(/INV12 requires Payment/g, "INV12 requires Deposit"))
expect(invoke("wiki.answer", { question: "What does INV12 require?" }).status !== "supported", "stale")
expect(!JSON.stringify(invoke("wiki.answer", { question: question })).includes("Payment"), "stale excerpt")
var dream = new MiniADreams(Object.assign({}, integratedOptions, { dreamwikipolicy: "preserve", dreamwikimode: "apply" }), function() {}).dreamWiki()
expect(dream.ok && dream.ontology && dream.ontology.ok, [dream.reason, dream.ontology])
expect(io.readFileString(path) === before.replace(/INV12 requires Payment/g, "INV12 requires Deposit"), "protected")
var next = invoke("wiki.answer", { question: "What does INV12 require?" })
expect(next.status === "supported" && next.answer.indexOf("Deposit") >= 0, next)
// A stale, tampered or future derivative is never the authority.
var cache = root + "/.mini-a-wiki-state/ontology.json"
var original = io.readFileString(cache)
var edited = JSON.parse(original)
edited.pages[proof.citations[0].page].rows[0].statement.object = "Fake"
io.writeFileString(cache, JSON.stringify(edited))
expect(invoke("wiki.answer", { question: inquiry }).status === "unknown", "modified support")
edited.version = 9
var future = JSON.stringify(edited)
io.writeFileString(cache, future)
expect(!invoke("ontology.reconcile").ok && io.readFileString(cache) === future, "future state")
expect(invoke("wiki.answer", { question: inquiry }).partial, "fallback")
io.writeFileString(cache, original)
var disabled = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
expect(!disabled.execute(disabled.spec("ontology.reconcile", {}), { confirm: true }).ok &&
  original === io.readFileString(cache), "rollback")
expect(!invoke("ontology.reconcile", { applicability: {} }).ok, "partial refresh")
expect(invoke("wiki.answer", { question: inquiry }).status === "supported", "restore")
// Equal labels on two pages keep their distinct source identities.
var copy = root + "/Other.md"
io.writeFileString(copy, "# Other\n\nINV12 requires Permission\n")
expect(invoke("wiki.reindex").ok && invoke("ontology.reconcile").changed === 1, "new page")
var ambiguous = invoke("wiki.answer", { question: "What does INV12 require?" })
expect(ambiguous.status === "ambiguous" && !ambiguous.claims.length, ambiguous)
expect(invoke("wiki.move", { from: "Other.md", to: "Elsewhere.md" }).ok, "move")
expect(invoke("wiki.reindex").ok && invoke("ontology.reconcile").removed === 1, "removed old path")
expect(invoke("wiki.delete", { path: "Elsewhere.md" }).ok, "delete")
expect(invoke("wiki.reindex").ok && invoke("ontology.reconcile").removed === 1, "remove deleted page")
expect(invoke("wiki.answer", { question: "What does INV12 require?" }).answer === next.answer, "source recovery")

// Keep the second subject visible even when the first dominates the lexical pool.
var manuals = root + "-manuals"
io.mkdir(manuals)
for (var index = 0; index < 10; index++) {
  io.writeFileString(manuals + "/Fan" + index + ".md", "# Turbine RPM calibration\n\nTurbine RPM calibration for unit " + index + ".\n")
}
io.writeFileString(manuals + "/Packing.md", "# Dispatch\n\nUse amber wrapping during transport.\n")
io.writeFileString(manuals + "/Desk.md", "# Desk\n\nConversation retention lasts nine days.\n")
io.writeFileString(manuals + "/Report.md", "# Report\n\nA dry run prints the report.\n")
io.writeFileString(manuals + "/Unrelated.md", "# Kiln\n\nA dry run measures ceramic shrinkage.\n")
io.writeFileString(manuals + "/Alignment.md", "# Alignment\n\nTo calculate spindle offset:\n\n```sh\nrun-cal --axis=z\n```\n")
var manualReader = new MiniAWikiManager({ root: manuals, access: "rw", backend: "fs", skipBootstrap: true,
  wikiontology: true, wikiunifiedretrieval: true })
try {
  expect(manualReader.reindex().ok && manualReader.ontology("reconcile").ok, "manuals")
  var compound = "How do I perform turbine RPM calibration and what wrapping is used during transport?"
  var answer = manualReader.answer(compound)
  expect(answer.citations.some(c => c.excerpt.includes("Turbine RPM")) &&
    answer.citations.some(c => c.excerpt.includes("amber wrapping")), answer)
  var separate = manualReader.answer("What wrapping is used during transport? How do I perform turbine RPM calibration?")
  expect(separate.citations[0].page === "Packing.md" && separate.citations[1].page.startsWith("Fan"), separate)
  expect(separate.citations.filter(c => c.page === "Packing.md").length === 1, "duplicate citation")
  var constrainedAnswer = manualReader.answer(compound, { applicability: { version: "999" } })
  expect(!constrainedAnswer.citations.length, constrainedAnswer)

  // An incomplete pair must not spend the one remaining query on just one side.
  var limited = manualReader.retrieve(compound, { wiki: "primary", __answerPassages: true,
    maxCandidates: 16, maxQueries: 2, expandGraph: false, maxGraphExpansion: 0 })
  expect(limited.budget.used.queries <= 2 && limited.budget.used.candidates <= 16 &&
    !limited.sources[0].routes.includes("answer-clause"), limited.budget)

  // Both clauses get the same number of searches. Even overlapping hits
  // spend candidate slots, but their stored passages are loaded only once.
  ;[3, 4, 5].forEach(function(maxQueries) {
    var result = manualReader.retrieve(compound, { wiki: "primary", __answerPassages: true,
      maxCandidates: 16, maxQueries: maxQueries, expandGraph: false, maxGraphExpansion: 0 })
    var used = result.budget.used
    expect(used.queries === (maxQueries < 5 ? 3 : 5), used)
    expect(result.sources[0].routes.includes("answer-clause") && used.candidates <= (maxQueries < 5 ? 16 : 10), used)
    expect(used.materializedPassages < used.candidates, used)
    expect(result.evidence.some(e => e.path === "Packing.md") && result.evidence.some(e => e.path.startsWith("Fan")), result.evidence)
  })
  // The actual command contains none of the terms from the lead-in.
  var single = "How do I calculate spindle offset?"
  var illustrated = manualReader.answer(single)
  var commands = illustrated.citations.filter(c => c.excerpt.includes("run-cal"))
  expect(commands.length === 1 && commands[0].page === "Alignment.md" && commands[0].line === 5, illustrated)
  var tight = manualReader.retrieve(single, { wiki: "primary", __answerPassages: true,
    maxCandidates: 16, maxQueries: 2, expandGraph: false, maxGraphExpansion: 0 })
  expect(tight.budget.used.queries <= 2 && !tight.evidence.some(e => e.content.includes("run-cal")), tight)
  expect(!manualReader.retrieve(single, { wiki: "primary" }).evidence.some(e => e.content.includes("run-cal")), "ordinary search")
  expect(!manualReader.answer(single, { applicability: { version: "999" } }).citations.length, "ineligible example")

  // Only the English answer route can bridge this wording. Preserve the
  // original stored passage and explicit syntax, including under tight caps.
  var conversation = "How long is a chat archived?"
  var desk = manualReader.answer(conversation)
  expect(desk.citations.some(c => c.page === "Desk.md" && c.excerpt.includes("nine days")), desk)
  expect(!manualReader.retrieve(conversation, { wiki: "primary" }).evidence.some(e => e.path === "Desk.md"), "ordinary search widened")
  expect(!manualReader.retrieve("prose:chat", { wiki: "primary", __answerPassages: true })
    .evidence.some(e => e.path === "Desk.md"), "explicit field widened")
  var oneQuery = manualReader.retrieve(conversation, { wiki: "primary", __answerPassages: true,
    maxQueries: 1, maxGraphExpansion: 0, expandGraph: false })
  expect(oneQuery.budget.used.queries <= 1 && !oneQuery.evidence.some(e => e.path === "Desk.md"), oneQuery)
  var manualEngine = manualReader._retrievalV2
  expect(manualEngine._answerAlternatives("chat chat modify remove").join(",") === "conversation,change", "bounded alternatives")
  expect(!manualEngine._answerAlternatives("chat conversation chat_id constructor").length, "duplicate or partial hint")

  // A phrase can reinforce a prose match. It cannot admit an unrelated page.
  var phraseQuestion = "Can I see the report without changing it?"
  var originalCueQuery = manualEngine._answerCueQuery
  var processedPhrases = []
  manualEngine._answerCueQuery = function(parsed, phrases, qb) {
    processedPhrases.push(phrases)
    return originalCueQuery.call(this, parsed, phrases, qb)
  }
  try {
    var reportAnswer = manualReader.answer(phraseQuestion)
    expect(reportAnswer.citations.some(c => c.page === "Report.md" && c.excerpt.includes("A dry run prints the report")), reportAnswer)
    expect(!reportAnswer.citations.some(c => c.page === "Unrelated.md"), reportAnswer)
    expect(processedPhrases.length > 0 && processedPhrases.every(p => p[0] === "dry run"), processedPhrases)
    expect(!manualReader.answer(phraseQuestion, { applicability: { version: "999" } }).citations.length, "ineligible phrase evidence")
    processedPhrases.length = 0
    manualReader.retrieve(phraseQuestion, { wiki: "primary" })
    manualReader.retrieve("prose:report without changing", { wiki: "primary", __answerPassages: true })
    expect(!processedPhrases.length, "ordinary search and field syntax skip phrase expansion")
  } finally {
    manualEngine._answerCueQuery = originalCueQuery
  }

  // The fifth slot can go to a strong supplementary match with the cue.
  // The preceding four citations, including two-page support, have priority.
  var cueBranch = { kind: "body", phrases: ["dry run"] }
  var cueHits = ["a", "b", "c", "d", "b", "e"].map(path => ({ path: path, text: "report", branches: [] }))
  cueHits[5].text = "A dry run prints the report."
  cueHits[5].branches.push({ branch: cueBranch, rank: 0 })
  manualEngine._answerCueSelection(cueHits, cueBranch)
  expect(cueHits[4].path === "b", "protect second supporting passage from the same page")
  cueHits[4].path = "f"
  manualEngine._answerCueSelection(cueHits, cueBranch)
  expect(cueHits.map(h => h.path).join(",") === "a,b,c,d,e,f", "admit grounded phrase match once")

  // Keep the first two hits, match whole title tokens and avoid duplicating evidence.
  var subjectHits = ["Other", "Also", "Gear guide", "Drive", "Drive", "Gear"]
    .map((title, i) => ({ page: { title: title }, branches: [{ rank: i === 5 ? 1 : i }] }))
  manualEngine._answerNamed(subjectHits, { names: ["gear"] })
  expect(subjectHits.map(h => h.page.title).join("/") === "Other/Also/Gear/Gear guide/Drive/Drive", "subject order")
  var manualPath = "parts/Wheel/README.md"
  subjectHits[5] = { page: { title: manualPath, path: manualPath }, branches: [{ rank: 0 }] }
  manualEngine._answerNamed(subjectHits, { names: ["wheel"] })
  expect(subjectHits[2].page.path === manualPath, "folder manual retains its path")

  // Only a weak last slot can give way to a source covering more of the question.
  var candidates = [0, 1, 2, 3, 4].map(i => ({ path: "p" + i, text: "shaft", branches: [] }))
  var alternative = { path: "detail", text: "shaft vibration", branches: [{}] }
  candidates.push(alternative)
  var branch = { text: "shaft vibration causes" }
  candidates[4].branches = [{}]
  manualReader._retrievalV2._answerCoverage(candidates, branch)
  expect(candidates[4].path === "p4", "independent support")
  candidates[4].branches = []
  manualReader._retrievalV2._answerCoverage(candidates, branch)
  expect(candidates[4] === alternative && candidates[5].path === "p4", "additional coverage")
  var duplicateHits = candidates.slice(0, 4).concat([candidates[5], alternative])
  duplicateHits[3] = duplicateHits[2]
  manualReader._retrievalV2._answerCoverage(duplicateHits, branch)
  expect(duplicateHits[5] === alternative, "leave duplicate suppression intact")
  duplicateHits.slice(0, 5).forEach(function(hit, index) {
    duplicateHits[index] = { path: "one", text: "shaft " + index, branches: [] }
  })
  manualReader._retrievalV2._answerCoverage(duplicateHits, branch)
  expect(duplicateHits[5] === alternative, "coherent single page")

  // One extra match alone cannot displace a supporting passage from the first source.
  var marginHits = ["rotor", "housing", "balance", "spindle", "rotor housing", "rotor housing balance"]
    .map((text, i) => ({ text: text, path: i === 4 ? "d0" : "d" + i, branches: i === 5 ? [{}] : [] }))
  manualEngine._answerCoverage(marginHits, { text: "rotor housing balance" })
  expect(marginHits[4].path === "d0", "preserve closely matched source")
  marginHits[4].path = "d4"
  manualEngine._answerCoverage(marginHits, { text: "rotor housing balance" })
  expect(marginHits[4].path === "d5", "allow gain over independent weak hit")
  io.writeFileString(manuals + "/Desk.md", "# Desk\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(conversation)).includes("nine days"), "stale vocabulary hit")
  io.writeFileString(manuals + "/Report.md", "# Report\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(phraseQuestion)).includes("A dry run prints the report"), "stale phrase evidence")

  io.writeFileString(manuals + "/Alignment.md", "# Alignment\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(single)).includes("run-cal"), "stale example")

  io.writeFileString(manuals + "/Packing.md", "# Dispatch\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(compound)).includes("amber wrapping"), "stale clause")
  expect(!JSON.stringify(manualReader.answer("What wrapping is used during transport? How do I perform turbine RPM calibration?"))
    .includes("amber wrapping"), "stale sentence")
} finally {
  manualReader.close()
}
print("INTEGRATION " + JSON.stringify({ first: first, repeat: repeated, dream: dream.ontology, gaps: gaps.items.length }))
