// Fixed ingestion workload based on tests/wikiIngest.js.
global.__mini_a_ingest_lib_mode = true
global.__mini_a_dreams_lib_mode = true
load("js/core/mini-a-common.js")
load("js/memory/mini-a-memory.js")
load("js/wiki/mini-a-wiki.js")
load("js/wiki/mini-a-ingest.js")
var root = String(io.createTempDir("families"))
var src = root + "/src"
io.mkdir(src)
for (var i = 0; i < 8; i++) io.writeFileString(src + "/doc" + i + ".md", "# Widget\n\nPort " + (8000 + i))
load("tests/wikiFamiliesFixture.js")
var os = java.lang.management.ManagementFactory.getOperatingSystemMXBean()
var expectedCalls = { cold: 8, warm: 8, incremental: 0, seed: 8, exact: 0, mixed: 1, renamed: 8, repeat: 0, control: 8 }

// Measure an independent destination including final writes.
function measure(label, target, reuse) {
  var calls = 0
  var cpu = Number(os.getProcessCpuTime())
  var start = Date.now()
  var job = new MiniAIngest({ usewiki: "true", wikiaccess: "rw", wikibackend: "fs", wikiroot: root + "/" + target,
    ingestmode: "distill", ingestsection: "manual", ingestsource: src, ingestconcurrency: 1 }, function() {})
  var reads = 0
  var read = job._readSource
  job._readSource = function(source) {
    reads++
    return read.call(job, source)
  }
  job._setLlm({ promptJSONWithStats: function(prompt) {
    calls++
    sleep(35)
    var port = String(prompt).match(/Port (\d+)/)[1]
    return { response: { title: "Widget " + port, description: "Widget port", type: "reference", tags: ["widget", "port"], body: "# Widget\n\nPort " + port }, stats: {} }
  } })
  if (reuse && typeof configureFamily === "function") configureFamily(job, label)
  var r = job.run()
  var elapsed = Date.now() - start
  cpu = Math.round((Number(os.getProcessCpuTime()) - cpu) / 1000000)
  if (!r.ok || r.planned_writes.length + r.skipped_unchanged !== 8 || calls !== expectedCalls[label]) throw new Error(JSON.stringify(r))

  if (["exact", "repeat", "mixed", "renamed"].includes(label)) {
    var expectedSections = ["mixed", "renamed"].includes(label) ? 7 : 8
    if (r.familySectionHits !== expectedSections || r.familyHits !== 8 - calls) throw new Error("Reuse counters changed")
  }

  // Score source ownership and exact facts on disk outside the timed interval.
  var verified = 0
  var bytes = 0
  io.listFiles(src).files.forEach(function(file) {
    var path = job._wikiPathFor(r.section, { rel: file.filename })
    var body = io.readFileString(root + "/" + target + "/" + path)
    var fact = io.readFileString(src + "/" + file.filename).match(/Port [0-9]+/)[0]
    var facts = body.match(/Port [0-9]+/g) || []
    if (facts.length === 1 && facts[0] === fact && body.includes(file.filename)) verified++
    bytes += af.fromString2Bytes(body).length
  })
  if (verified !== 8) throw new Error("Local facts or source attribution changed in " + label)
  print(JSON.stringify({ label: label, ms: elapsed, cpuMs: cpu, sourceReads: reads, calls: calls, unchanged: r.skipped_unchanged,
    hits: r.familyHits || 0, sectionHits: r.familySectionHits || 0, verified: verified, markdownBytes: bytes, estimatedInput: r.estimated_input_tokens }))
}
try {
  measure("warm", "warm", false)
  measure("cold", "a", false)
  measure("incremental", "a", false)
  measure("seed", "b", true)
  measure("exact", "c", true)
  var pairs = getEnv("FAMILY_SCALE") === "true" ? 12 : 3
  for (var pair = 0; pair < pairs; pair++) {
    measure("control", "control" + pair, false)
    measure("repeat", "repeat" + pair, true)
  }
  io.writeFileString(src + "/doc0.md", "# Widget\n\nPort 9000")
  measure("mixed", "d", true)
  io.mv(src + "/doc1.md", src + "/renamed.md")
  measure("renamed", "e", true)
  print("Catalog bytes " + io.listFiles(root + "/catalog").files.reduce((sum, f) => sum + Number(f.size), 0))
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
} finally {
  io.rm(root)
}
