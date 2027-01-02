// Test the native cache and the independent portable proposal path together.
load("js/wiki/mini-a-wikiops.js")
var runner = new MiniAWikiOps({ wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: "rw", wikiretrievalv2: true,
  wikiontology: true, wikiontologyadvisor: true, wikiontologydream: true, wikiontologyadvisordream: true,
  dreamwikipolicy: "preserve", dreamwikillm: true, usewikigraph: false })

// Keep all local mutation and approval gates active.
function call(id, params) {
  var result = runner.execute(runner.spec(id, params || {}), { confirm: true })
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result
}

try {
  call("wiki.reindex")
  var pin = getEnv("FAMILY_PIN")
  if (pin) call("family.attach", { pins: [pin], revision: 0 })
  var dream = getEnv("FAMILY_RUN") === "dream"
  var report = dream ? call("dream.apply").advisor : call("ontology.incremental")
  if (!report || !report.ok || !call("ontology.pending").proposals.length) throw new Error(JSON.stringify(report))
  if (!pin) {
    var params = { draft: "ontology.incremental", name: "test", version: 1 }
    params.digest = call("family.propose", params).digest
    pin = call("family.publish", params).pin
  }
  print("RESULT " + JSON.stringify({ pin: pin, calls: report.modelCalls, hits: report.familyHits || 0 }))
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
}
