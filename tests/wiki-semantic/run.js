// Disposable public inputs only. Each run uses its own empty wiki and state directory.
global.__mini_a_ingest_lib_mode = true
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
load("js/wiki/mini-a-ingest.js")
var root = getEnv("ROOT")
var corpus = getEnv("CORPUS")
var role = getEnv("ROLE")
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
var cfg = runner.targetConfig()
var trial = { runId: "trial" }
var before = now()

// Compare hashes of the actual messages, including evidence order. Never log model responses.
var provider = MiniADiscoveryModel.complete
MiniADiscoveryModel.complete = function(config, model, body, deadline, meter) {
  print("HASH " + sha256(JSON.stringify(body.messages)))
  return provider(config, model, body, deadline, meter)
}

// Fail on missing grants or an unconfigured role. Never substitute a provider.
function execute(action, params) {
  var r = runner.execute(runner.spec(action, params), { confirm: true })
  if (!r.ok) throw new Error(action + " " + r.error)
  return r
}

// Keep receipts separate from the raw checkpoint and all independent labels.
function report(r) {
  print("RESULT " + JSON.stringify({ ms: now() - before, receipt: r }))
}

if (getEnv("REOPEN") !== "yes") {
  if (["air", "pet", "text"].includes(corpus)) {
    var ing = new MiniAIngest({ usewiki: true, wikiaccess: "rw", wikiroot: root,
      ingestsource: getEnv("INPUT"), ingestmode: "raw" }, function() {}).run()
    if (!ing.ok || ing.failed.length) throw new Error("ingestion")
  }
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = active.profile
  var wiki = profile.sources[0].wiki
  wiki.semantic = true
  if (corpus === "snapshot" || corpus === "rfc" || corpus === "text") wiki.rfcWindow = 256
  if (getEnv("PROSE") === "yes") wiki.proseWindow = 128
  profile.seconds = 300
  if (role) {
    var model = MiniADiscoveryProfile.manage(cfg, { action: "catalog" }).models.find(m => m.role === role)
    if (!model) throw new Error("missing model")
    print("ROLE " + model.label)
    profile.calls = Number(getEnv("CALLS"))
    profile.exploration = { recipient: model.recipient, tokens: 1048576, inputTokens: 16384, outputTokens: 2048 }
    if (getEnv("ALL") === "yes") wiki.modelPassages = "all"
  }
  var saved = MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: active.revision, confirm: true })
  if (saved.ok === false) throw new Error(saved.error)
  execute("wiki.reindex")
  var r = execute("discovery.start", trial)
} else {
  var r = execute("discovery.status", trial)
}
// Rate pauses consume the current deadline. A new generation needs its own explicit budget.
function settle(result) {
  while (result.status === "paused" && ["wiki_batch", "model_rate_limit"].includes(result.reason)) {
    if (result.retryAt) sleep(Math.max(0, Math.min(result.retryAt, result.deadline) - now()))
    result = execute("discovery.resume", trial)
  }
  report(result)
  return result
}

r = settle(r)
for (var i = 0; i < Number(getEnv("REFRESHES")) && r.exploration?.canReprocess &&
    r.exploration.sampleCoverage.pendingReview && (r.reason === "budget" || r.skipped.some(s => s.reason === "rate_limit") ||
      getEnv("RETRY_OUTPUT") === "yes" && r.incompleteReason === "output_limit" ||
      getEnv("RENEW_DEADLINE") === "yes" && !r.uncertain && r.incompleteReason === "deadline" ||
      i === 0 && getEnv("REOPEN") === "yes" && !r.uncertain && r.revision && getEnv("CONFIRM_REVISION") === r.revision); i++) {
  r = settle(execute("discovery.refresh", { runId: trial.runId, revision: r.revision, reprocess: true }))
}
