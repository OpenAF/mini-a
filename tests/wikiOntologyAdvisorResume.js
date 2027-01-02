// Check that a bounded advisor run resumes after limits, unusable replies and provider failures.
// Model calls are simulated. Run with: oaf -f tests/wikiOntologyAdvisorResume.js
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var base = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-advisor").toFile().getCanonicalPath())
var checks = 0
var cacheArgs = { wikiaccess: "rw", wikiontology: true, wikiontologyadvisor: true }

function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info).slice(0, 2000))
  checks++
}

try {
  MiniADiscoveryModel.resolve = () => ({ descriptor: { role: "main", model: "fixture", recipient: "fixture" } })
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    var payload = JSON.parse(body.messages[1].content)
    var quote = payload.passages[0].text.trim()
    var proposals = payload.candidates ? [] : [{ subject: quote.split(" ")[0], predicate: "declaredAs", object: "class",
      rationale: "Consider this class.", evidence: [{ id: 0, quote: quote }] }]
    return { input: 100, output: 40, content: JSON.stringify({ proposals: proposals }) }
  }

  // An unusable reply is charged, does not stop other pages, and is retried after them a limited number of times.
  var retryRoot = base + "/retry"
  io.mkdir(retryRoot)
  ;["Anchor", "Barge", "Cutter"].forEach(name => io.writeFileString(retryRoot + "/" + name + ".md", name + " carries cargo.\n"))
  var retryRunner = new MiniAWikiOps(Object.assign({}, cacheArgs, { wikiroot: retryRoot }))
  function retry(params) {
    return retryRunner.execute(retryRunner.spec("ontology.incremental", params || {}), { confirm: true })
  }
  expect(retryRunner.execute(retryRunner.spec("wiki.reindex", {}), { confirm: true }).ok, "retry index")
  var answerBatch = MiniADiscoveryModel.complete
  var sent = []
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    var text = JSON.parse(body.messages[1].content).passages[0].text
    sent.push(text.split(" ")[0])
    if (sent[sent.length - 1] === "Anchor") return { input: 100, output: 40, content: "not JSON" }
    return answerBatch(cfg, model, body)
  }
  var bad = retry()
  expect(bad.ok && bad.remaining === 1 && bad.modelCalls === 3 && bad.inputTokens === 300 && bad.proposals.length === 2 &&
    bad.stopReason === "invalid_response" && sent.join() === "Anchor,Barge,Cutter", [bad, sent])
  io.writeFileString(retryRoot + "/Dinghy.md", "Dinghy carries cargo.\n")
  expect(retryRunner.execute(retryRunner.spec("wiki.reindex", {}), { confirm: true }).ok, "retry index")
  sent = []
  expect(retry().remaining === 1 && sent.join() === "Dinghy,Anchor", sent)
  expect(retry().failed === 1, "retry limit")
  sent = []
  var settled = retry()
  expect(settled.ok && settled.failed === 1 && !settled.remaining && !sent.includes("Anchor"), [settled, sent])

  // A provider failure still stops the run, and the next run starts with another page.
  io.writeFileString(retryRoot + "/Eel.md", "Eel carries cargo.\n")
  io.writeFileString(retryRoot + "/Ferry.md", "Ferry carries cargo.\n")
  expect(retryRunner.execute(retryRunner.spec("wiki.reindex", {}), { confirm: true }).ok, "retry index")
  MiniADiscoveryModel.complete = function() { throw new Error("offline") }
  expect(retry().error === "advisor_model_failed", "provider failure")
  sent = []
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    sent.push(JSON.parse(body.messages[1].content).passages[0].text.split(" ")[0])
    return answerBatch(cfg, model, body)
  }
  retry({ maxCalls: 2 })
  expect(sent.join() === "Ferry,Eel", sent)

  // A wiki larger than one run's call limit makes progress and resumes.
  var wideRoot = base + "/wide"
  io.mkdir(wideRoot)
  for (var w = 0; w < 760; w++) io.writeFileString(wideRoot + "/Page" + w + ".md", "Vessel" + w + " carries cargo.\n")
  var wide = new MiniAWikiOps(Object.assign({}, cacheArgs, { wikiroot: wideRoot }))
  expect(wide.execute(wide.spec("wiki.reindex", {}), { confirm: true }).ok, "wide index")
  sent = []
  expect(wide.execute(wide.spec("ontology.advise", { scope: "wiki", maxCalls: 32 })).error === "advisor_call_limit" && !sent.length, "single run")
  for (var step = 0; step < 2; step++) {
    var part = wide.execute(wide.spec("ontology.incremental", { maxCalls: 1 }), { confirm: true })
    expect(part.ok && part.modelCalls === 1 && part.cacheHits === step && part.remaining === 759 - step, part)
  }
  print("Advisor resume: " + checks + " checks passed")
} finally {
  io.rm(base)
}
