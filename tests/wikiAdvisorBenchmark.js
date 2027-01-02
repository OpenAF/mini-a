// Run each intervention on disposable indexes. The scoring key stays in Python.
load("js/wiki/mini-a-wikiops.js")
var job = io.readFileJSON(getEnv("ADVISOR_WORKLOAD"))
var response

// Exercise validation with a false relation, a fabricated quote and a duplicate.
function scripted(body) {
  var passages = JSON.parse(body.messages[1].content).passages
  var proposals = job.script.map(function(row) {
    var parts = row[0].split(" ")
    var ref = passages.find(p => p.text.includes(row[1]))
    return { subject: parts[0], predicate: parts[1], object: parts[2], rationale: "Fixture",
      evidence: [{ id: ref ? ref.id : 0, quote: row[1] }] }
  })
  return { content: JSON.stringify({ proposals: proposals }), input: 0, output: 0 }
}

// Install the test adapter after the lazy ontology modules have loaded.
function installAdapter() {
  var complete = MiniADiscoveryModel.complete
  if (job.script) {
    MiniADiscoveryModel.resolve = function() {
      return { descriptor: { model: "scripted", role: "main" } }
    }
  }

  // Capture the raw triples before host validation.
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    response = job.script ? scripted(body) : complete.apply(this, arguments)
    return response
  }
}

// Abort incomplete runs without printing provider messages.
function checked(result) {
  if (!result.ok || result.more || result.partial) throw new Error(result.error || "Incomplete operation")
  return result
}

// Invalid model rows count as attempts but have no comparable triple.
function rawTriple(item) {
  if (!isMap(item) || ![item.subject, item.predicate, item.object].every(MiniADiscoveryPolicy.identifier)) return null
  return triple(item)
}

// Compare canonical triples independently of per-wiki IDs.
function triple(value) {
  return [value.subject.value || value.subject, value.predicate, value.object.value || value.object].join(" ")
}

// Use the public mutation gate for both independent manual review and batch acceptance.
function run(manual) {
  var root = job.root + (manual ? "/manual" : "/automatic")
  if (!new java.io.File(root).mkdir()) throw new Error("Expected new directory")
  io.writeFileString(root + "/Guide.md", job.page)
  var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiontology: true,
    wikiontologyadvisor: true, wikiunifiedretrieval: true })
  runner.advisorSession = {}
  var reader = new MiniAWikiManager({ root: root, backend: "fs", access: "rw", skipBootstrap: true,
    wikiontology: true, wikiunifiedretrieval: true })

  // Read every edge, including the suppression marker.
  function view() {
    return checked(reader.ontology("query", { browse: "index" }))
  }

  // Never import candidate values into the edit log directly.
  function edit(params) {
    params.author = "Simulated reviewer"
    params.note = "Frozen benchmark decisions"
    checked(runner.execute(runner.spec("ontology.curate", params), { confirm: true }))
  }

  // Record answers for independent span and proof verification.
  function measure() {
    var graph = view()
    var answers = job.questions.map(q => reader.answer(q))
    return { edges: graph.edges.filter(e => e.state !== "suppressed").map(triple), answers: answers,
      bytes: new java.io.File(root + "/.mini-a-wiki-state/ontology-edits.json").length() }
  }

  try {
    checked(reader.reindex())
    checked(reader.ontology("reconcile"))
    if (!manual) installAdapter()
    if (manual) {
      var index = view()
      var matches = index.edges.filter(e => triple(e) === job.retired)
      if (matches.length !== 1) throw new Error("Missing manual target")
      edit({ decision: "reject", id: matches[0].claim, snapshot: index.snapshot })
    }
    var baseline = measure()
    var start = nowNano()
    var draft = checked(runner.execute(runner.spec("ontology.advise", { guidance:
      "Focus on requires, mapsTo, type and aliasOf. Only suggest affirmative relationships. Use the original name as the object of aliasOf." })))
    var elapsed = (nowNano() - start) / 1000000
    var pending = measure()
    var selected = draft.proposals.filter(p => job.review.includes(triple(p.value)) && !p.requires.length)
    if (selected.length) edit({ decision: "acceptBatch", snapshot: draft.snapshot, ids: selected.map(p => p.id) })
    // Check an approved prose relationship through the opt-in reasoning route independently of scoring.
    if (job.script) {
      var relation = selected.find(p => p.value.predicate === "requires").value
      var hint = checked(reader.answer("What does " + relation.subject + " require?", { reasoning: "both" }))
      if (hint.status !== "unknown" || hint.claims.length || !hint.guidance ||
        hint.guidance.steps[0].state !== "manual" || !hint.citations[hint.guidance.relatedPassage - 1].excerpt.includes(relation.object)) {
        throw new Error("Missing or unsupported advisor lead")
      }
    }
    return { baseline: baseline, pending: pending, reviewed: measure(), accepted: selected.map(p => triple(p.value)),
      draft: draft, ms: elapsed, raw: JSON.parse(response.content).proposals.map(rawTriple) }
  } finally {
    reader.close()
  }
}

var automatic = run(false)
var manual = run(true)
print("RESULT " + JSON.stringify({ automatic: automatic, manual: manual }))
