// Run an isolated, nonpublishing Discovery session with recipient-bound consent.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({
  wikiroot: getEnv("ROOT"), wikiaccess: "rw", mcp: JSON.parse(getEnv("CONNECTIONS")),
  pricing: JSON.parse(getEnv("RATES"))
})
var cfg = runner.targetConfig()
var complete = MiniADiscoveryModel.complete

// Save authorized public excerpts independently of the model's context window.
var readTool = MiniADiscoveryExploration.readTool
MiniADiscoveryExploration.readTool = function(config, task, deadline, authorize, meter) {
  var result = readTool(config, task, deadline, authorize, meter)
  print("TRACE " + JSON.stringify({ samples: result.samples, pairs: result.rows.length }))
  return result
}

// Record only public prompt bodies and decisions, excluding provider options.
MiniADiscoveryModel.complete = function(config, model, body, deadline, meter) {
  var reply = complete(config, model, body, deadline, meter)
  print("TRACE " + JSON.stringify({ messages: body.messages, reply: reply }))
  return reply
}

try {
  var catalog = MiniADiscoveryExploration.catalog(cfg)
  var model = catalog.models.find(m => m.role === getEnv("ROLE"))
  if (!model || model.model !== getEnv("EXPECTED")) throw { discoveryCode: "unexpected_model" }
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = active.profile
  profile.calls = 6
  profile.seconds = 90
  profile.exploration = { recipient: model.recipient, tokens: 36864, inputTokens: 8192, outputTokens: 1024, maxCostUsd: 0.05 }
  if (catalog.items.length) profile.sources = []
  else profile.sources[0].wiki.semantic = true

  // Only bind reviewed tools and digests from the live inventory.
  catalog.items.forEach(function(entry) {
    var items = MiniADiscoveryExploration.catalog(cfg, entry.id).items
    var granted = items.filter(t => t.approved).map(t => ({ name: t.name, digest: t.digest }))
    print("TRACE " + JSON.stringify({ source: entry.id, granted: granted }))
    profile.sources.push({ id: entry.id, domain: "public", inventory: true, mcp: granted })
  })
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: active.revision, confirm: true })
  var params = { runId: "trial" }
  if (getEnv("GOAL")) params.goal = getEnv("GOAL")
  var run = runner.execute(runner.spec("discovery.start", params), { confirm: true })
  print("TRACE " + JSON.stringify({ run: run }))
  var view = runner.execute(runner.spec("discovery.query", { runId: "trial", view: "ontology", limit: 100 }), { confirm: true })
  print("TRACE " + JSON.stringify({ view: view }))
} catch (e) {
  print("TRACE " + JSON.stringify({ failure: e.discoveryCode || String(e).slice(0, 100) }))
}
