// Each process owns an independent V2 wiki, policy and discovery journal.
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")
var root = getEnv("FIXTURE_ROOT")
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true })

// The harness owns only synthetic documents in a private temporary directory.
function invoke(operation, params) {
  var result = runner.execute(runner.spec(operation, params || {}), { confirm: true, localOwner: true })
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result
}

try {
  invoke("wiki.reindex")
  var pin = getEnv("FAMILY_PIN")
  var seed = getEnv("FAMILY_RUN") === "seed"
  var started = now()
  var cpu = java.lang.management.ManagementFactory.getOperatingSystemMXBean()
  var before = Number(cpu.getProcessCpuTime())
  if (pin) invoke("family.attach", { pins: [pin], revision: 0 })
  var report = invoke("discovery.start")
  var published = ""
  if (seed) {
    var params = { draft: "discovery.start", name: "test", version: 1 }
    var draft = invoke("family.propose", params)
    params.digest = draft.digest
    published = invoke("family.publish", params).pin
  }
  var cpuMs = Math.round((Number(cpu.getProcessCpuTime()) - before) / 1000000)
  var elapsed = now() - started
  var query = invoke("discovery.query")
  print("RESULT " + JSON.stringify({ pin: published, ms: elapsed, cpuMs: cpuMs, calls: report.modelCalls, family: report.family,
    failures: report.failures, evidence: query.evidence, claims: query.claims }))
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
}
