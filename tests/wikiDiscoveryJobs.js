// Background Discovery jobs in Studio, with a controlled runner and no sources or models.
// Run from the repository root with: oaf -f tests/wikiDiscoveryJobs.js
load("js/studio/wiki-studio-bootstrap.js")
wikiStudioBootstrap(String(new java.io.File(".").getCanonicalPath()))
loadLib(__miniAPath("js/studio/wiki-studio-api.js"))
loadLib(__miniAPath("js/studio/wiki-studio-jobs.js"))

var failed = 0
var check = function(condition, label) {
  print((condition ? "PASS " : "FAIL ") + label)
  if (!condition) failed++
}

// Wait for a condition instead of assuming thread timing.
var until = function(fn) {
  for (var i = 0; i < 200; i++) {
    if (fn()) return true
    sleep(25, true)
  }
  return false
}

var code = function(fn) {
  try {
    fn()
  } catch (e) {
    return e.code
  }
}

var home = String(java.nio.file.Files.createTempDirectory("studio-jobs").toFile().getCanonicalPath())
var wiki = { id: "fixture", root: home + "/wiki", identity: "x" }
WikiStudio.privateDir(home + "/jobs")
var studio = Object.create(WikiStudioServer.prototype)
studio.config = { home: home }
studio.jobs = new WikiStudioJobs(studio.config)
studio.registry = { get: () => wiki }

// The runner stops when told to finish or when the engine receives a cancellation.
var runner = function(scope, outcome) {
  var self = {
    release: false, cancels: [], spec: (operation, params) => ({ operation: operation, params: params }),
    discoveryAuthorization: scope && { scope: () => scope }
  }
  self.execute = function(spec) {
    if (spec.operation === "discovery.cancel") {
      self.cancels.push(spec.params)
      return { ok: true }
    }
    if (outcome) return outcome
    var step = calls => self.discoveryProgress({ kind: "discovery", stage: "reading", generation: 7, status: "running",
      explored: 0, eligible: 3, calls: calls, limit: 4, observations: 0, failures: 0 })
    step(0)
    step(1)
    until(() => self.release || self.cancels.length)
    return { ok: true, status: self.cancels.length ? "cancelled" : "completed", calls: 1, observations: 2, claims: ["PRIVATE"] }
  }
  return self
}
var start = (item, key) => studio.startDiscovery(wiki, item, { operation: "discovery.start",
  params: { runId: "run-a", goal: "SECRET GOAL" } }, key, "admin")
var done = id => WikiStudioJobs.terminal.includes(studio.jobs.get(id).status)
var request = id => studio.extraRoute({ method: "POST", body: {} }, ["api", "v1", "jobs", id, "cancel"], "admin")

try {
  var plain = runner()
  var job = start(plain, "key-plain-1")
  check(until(() => studio.jobs.get(job.id).progress?.calls === 1), "the checkpoint before a slow call is not throttled")
  check(start(runner(), "key-plain-1").id === job.id, "a repeated request returns the same job")
  check(isUnDef(code(() => studio.assertIdle("fixture"))), "Discovery does not block wiki work")
  check(code(() => studio.assertIdle("fixture", false, true)) === "wiki_maintenance", "Discovery blocks registration changes")
  plain.release = true
  check(until(() => done(job.id)) && studio.jobs.get(job.id).status === "completed", "a finished run completes its job")
  var dir = studio.jobs.dir(job.id)
  var stored = ["job.json", "result.json", "events.ndjson"].map(name => io.readFileString(dir + "/" + name)).join("")
  check(!/SECRET GOAL|PRIVATE/.test(stored), "goals and findings stay out of job files")

  var stopping = start(runner(), "key-cancel-1")
  until(() => studio.jobs.get(stopping.id).progress)
  request(stopping.id)
  check(until(() => done(stopping.id)) && studio.jobs.get(stopping.id).status === "cancelled", "cancel goes through the engine")

  var scoped = runner("tenant-a")
  var owned = start(scoped, "key-scoped-1")
  check(isUnDef(owned.params.runId), "header sessions do not publish the run ID")
  studio.discoveryRunner = () => ({ discoveryAuthorization: { scope: () => "tenant-b" } })
  check(code(() => request(owned.id)) === "mcp_auth_required" && !scoped.cancels.length, "another session cannot cancel it")
  scoped.release = true
  until(() => done(owned.id))

  var refused = start(runner(__, { ok: false, error: "goal_required" }), "key-failed-1")
  check(until(() => done(refused.id)) && studio.jobs.get(refused.id).status === "failed" &&
    io.readFileJSON(studio.jobs.dir(refused.id) + "/result.json").error === "goal_required", "a refusal keeps its code")
} finally {
  io.rm(home)
}
print(failed ? "FAILED " + failed : "ALL PASS")
if (failed) exit(1)
