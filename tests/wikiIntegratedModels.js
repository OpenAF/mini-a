// Use existing Graph V2 maintenance adapters and H2 cache with deterministic scripted responses.
// No provider, network, or inference quality claim.
load("js/wiki/mini-a-wiki.js")

function compareMaintenance(mask) {
  var root = getEnv("INTEGRATION_ROOT") + "/" + mask
  io.mkdir(root)
  io.writeFileString(root + "/carrier.md", "# Carrier\n\nCarrier may require a Permit.\n\nUse TLS and bucketKey.\n")
  io.writeFileString(root + "/guide.md", "# Guide\n\nSecure TLS and bucketKey.\n\nShip requires Manifest.\n")
  var wm = new MiniAWikiManager({ root: root, backend: "fs", access: "rw", usegraph: true,
    wikiontology: true, wikiunifiedretrieval: true, skipBootstrap: true })
  var calls = { vector: 0, decision: 0, llm: 0 }
  var cfg = wm._graph._cfg

  // Return the same vector to simulate an attractive but meaningless match.
  cfg.reconcileEmbeddingModel = { type: "ollama", model: "fixture" }
  cfg.reconcileEmbeddingRequest = function() {
    calls.vector++
    return [1, 2, 3]
  }
  cfg.modelExtractors = mask & 2 ? [{ role: "main", fingerprint: "fixture", extract: function(payload) {
    calls.llm++
    var quote = "Carrier may require a Permit."
    return { relationships: JSON.stringify(payload).includes(quote) ? [
      { from: "Carrier", to: "Permit", type: "REQUIRES", provenance: "EXTRACTED", evidence: { quote: quote } }
    ] : [] }
  } }] : []
  if (mask & 4) {
    cfg.decisionExtractor = { role: "decision", fingerprint: "reject", extract: function() {
      calls.decision++
      return { paths: [] }
    } }
  }
  var options = { extraction: "semantic", modelHelp: mask & 2 ? "auto" : "off", maxCalls: 8,
    reconcile: mask & 1 ? "hybrid" : "lexical", embeddingMaxCalls: 2, reconcileLlm: "off" }
  try {
    if (!wm.reindex().ok) throw new Error("index")
    var start = now()
    var graph = wm.graph("build", options)
    if (!graph.ok || !wm.ontology("reconcile").ok) throw new Error("maintenance")
    var cold = now() - start
    var frozen = JSON.stringify(calls)
    var id = wm.ontology("query", { subject: "Carrier" })
    var answer = wm.answer("What does Carrier require?")
    var fact = wm.answer("What does Ship require?")
    if (answer.status !== "unknown" || fact.status !== "supported" || id.edges.some(e => e.state !== "candidate")) {
      throw new Error("unsupported answer")
    }
    if (JSON.stringify(calls) !== frozen) throw new Error("read started a provider")
    var repeatStart = now()
    wm.graph("build", options)
    if (wm.ontology("reconcile").writes || frozen !== JSON.stringify(calls)) throw new Error("unnecessary work " + mask)
    print("MATRIX " + JSON.stringify({ mask: mask, calls: calls, candidates: id.edges.length, cold: cold, warm: now() - repeatStart }))
  } finally {
    wm.close()
  }
}

for (var variant = 0; variant < 8; variant++) compareMaintenance(variant)
