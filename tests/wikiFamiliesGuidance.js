// Paired scheduling experiment over the pinned v1.32 and v1.33 public documentation.
// The metadata inventory is shared by all arms. Re-read and validate every destination body.
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")
load("js/wiki/mini-a-discovery-policy.js")
load("js/wiki/mini-a-discovery-acquisition.js")
var home = getEnv("R")
var old = io.readFileJSON(home + "/k32.json")
var current = io.readFileJSON(home + "/k33.json")
var catalog = new MiniAFamilies(home + "/headers", "public-kubernetes", function() { return true })
var source = { id: "docs", domain: "kubernetes" }
var entries = {}
var previousCounts = {}
var goals = ["deployment", "statefulset", "cron-jobs"].map(name => "concepts/workloads/controllers/" + name + ".md")
var targets = new Set()
var system = java.lang.System
var thread = java.lang.management.ManagementFactory.getThreadMXBean()

// Use the same front matter projection as V2 and the reviewed document proposal.
function describe(path, previous) {
  var body = io.readFileString(home + (previous ? "/k32/" : "/k33/") + path)
  if (sha256(body) !== (previous ? old : current)[path]) throw new Error("Revision mismatch " + path)
  var header = /^---\s*\n([\s\S]*?)\n---/.exec(body)
  var raw = header ? header[1] : ""
  var metadata = MiniAWikiManager.prototype.parseFrontmatter(body).meta
  if (previous && path.startsWith("concepts/workloads/controllers/")) {
    var kind = /^\s*kind:\s*["']?(\w+)/m.exec(raw)
    if (kind) entries["definition:apps/" + kind[1]] = { subject: kind[1] }
  }
  var key = MiniAFamilies.pageKey(path)
  var count = Object.keys(metadata).length
  if (previous) {
    previousCounts[path] = count
    var schema = MiniAFamilies.pageSchema(metadata)
    if (schema && schema.fields.length) entries[key] = schema
  } else if (count && previousCounts[path] && previousCounts[path] !== count) {
    targets.add(path)
  }
  return { source: source, rule: { name: "page-" + sha256(path).slice(0, 24), predicate: "documentation" },
    page: { path: path, title: metadata.title || path, metadata: metadata } }
}

// Include authorization, resolution, classification and scheduling in guided latency.
function measure(tasks, modules) {
  var cpu = thread.getCurrentThreadCpuTime()
  var start = system.nanoTime()
  var queue = tasks
  if (modules.length) {
    var view = catalog.resolve([pin], modules)
    queue = MiniAFamilies.order(tasks, view, MiniAFamilies.inventory(tasks, modules.includes("structure")))
  }
  var scheduled = (system.nanoTime() - start) / 1e6
  var structure = []
  var semantic = []
  var seen = new Set()
  var reviews = 0
  queue.forEach(function(task, index) {
    var path = task.page.path
    var raw = io.readFileString(home + "/k33/" + path)
    if (sha256(raw) !== current[path] || seen.has(path)) throw new Error("Invalid destination")
    seen.add(path)
    reviews += MiniADiscoveryAcquisition.reviewLines(af.fromString2Bytes(raw)).choices.length
    if (targets.has(path) && Object.keys(MiniAWikiManager.prototype.parseFrontmatter(raw).meta).length === previousCounts[path]) {
      throw new Error("Unconfirmed header change")
    }
    var elapsed = (system.nanoTime() - start) / 1e6
    if (targets.has(path)) structure.push([index + 1, elapsed])
    if (goals.includes(path) && /\bPods?\b/i.test(raw)) semantic.push([index + 1, elapsed])
  })
  if (seen.size !== tasks.length || semantic.length !== goals.length || structure.length !== targets.size) throw new Error("Coverage")
  return { modules: modules, reads: seen.size, reviews: reviews, planning: scheduled,
    cpu: (thread.getCurrentThreadCpuTime() - cpu) / 1e6, total: (system.nanoTime() - start) / 1e6,
    structure: structure[Math.floor((structure.length - 1) / 2)], semantic: semantic[1] }
}

// Rotate all four arms within each deterministic permutation. Keep the warmup separate.
try {
  var started = now()
  Object.keys(old).sort().forEach(path => describe(path, true))
  var pin = catalog.publish("kubernetes", 1, entries)
  var creation = now() - started
  var tasks = Object.keys(current).sort().map(path => describe(path, false))
  var modes = [[], ["structure"], ["definition"], ["structure", "definition"]]
  var results = []
  for (var round = 0; round <= 8; round++) {
    var ordered = tasks.slice()
    var random = new java.util.Random(round + 7301)
    for (var i = ordered.length - 1; i > 0; i--) {
      var index = random.nextInt(i + 1)
      var swap = ordered[i]
      ordered[i] = ordered[index]
      ordered[index] = swap
    }
    for (var arm = 0; arm < modes.length; arm++) {
      var row = measure(ordered, modes[(round + arm) % modes.length])
      if (round > 0) results.push(row)
      print(JSON.stringify(row))
    }
  }
  io.writeFileJSON(home + "/headers.json", { pin: pin, creation: creation, goals: goals,
    changes: targets.size, results: results })
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
}
