// Exercise provider and graph limits without invoking a live model.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
loadLib(__miniAPath("js/wiki/mini-a-graph.js"))

// Fail with the violated invariant.
function expect(value, message) {
  if (!value) throw new Error(message)
}

var round = { tokens: { prompt: 8, completion: 2 } }
var stats = { rounds: [round, {}] }
expect(isUnDef(__miniAReportedUsage(stats, true).total), "unmetered round")
expect(__miniAReportedUsage(stats).total === 10, "partial reporting")
stats.rounds[1] = { tokens: { prompt: 1, total: 1 } }
expect(isUnDef(__miniAReportedUsage(stats, true).total), "missing output")
stats.rounds[1] = { tokens: { prompt: 1, completion: 0 } }
expect(__miniAReportedUsage(stats, true).total === 11, "reported zero")

// Capture exactly what Discovery passes to the provider.
var captured
function client(config) {
  captured = config.options
  var reply = function() { return { stats: stats, response: "{}" } }
  return { sysPrompt: function() {}, promptWithStats: reply, promptJSONWithStats: reply }
}

// Inject the client in a private scope so OpenAF cannot contact AWS.
var source = io.readFileString(__miniAPath("js/wiki/mini-a-discovery-model.js"))
var adapter = new Function("$llm", "__miniAEnsureModelProvider", source + "\nreturn MiniADiscoveryModel")(client, function() {})
var options = { model: "anthropic.claude-v2", region: "eu-west-1" }
var settings = { model: { type: "bedrock", options: options } }
var cfg = { discoveryOptions: function() { return settings } }
var body = { messages: [{ content: "system" }, { content: "prompt" }] }

// Check both the reservation and any lower operator ceiling.
function verifyCap(params, expected) {
  options.params = params
  var resolved = adapter.resolve(settings, "main")
  expect(resolved.origin === "https://bedrock-runtime.eu-west-1.amazonaws.com", "region")
  var model = resolved.descriptor
  expect(model.model === options.model, "model")
  model.inputTokens = 100
  model.outputTokens = 32
  adapter.complete(cfg, model, body, now() + 5000, { requests: 0 })
  expect(captured.params.max_tokens === expected, "output cap")
  expect(isUnDef(captured.params.max_output_tokens) && isUnDef(captured.params.inferenceConfig?.maxTokens), "overrides")
  expect(isUnDef(captured.params.tools), "tool isolation")
}

verifyCap({}, 32)
verifyCap({ max_tokens: 8192, tools: ["unused"] }, 32)
verifyCap({ max_tokens: 16 }, 16)
verifyCap({ max_output_tokens: 64, inferenceConfig: { maxTokens: 24 } }, 24)

// A busy page must still expose its first current model relationship.
var graph = Object.create(MiniAWikiGraph.prototype)
var edges = []
graph._semanticByPage = { guide: edges }
graph._state = { nodes: { "doc:guide": { props: { hash: "h", revision: "r" } }, a: { props: { name: "Alpha" } } } }
for (var i = 0; i < 128; i++) {
  edges.push({ props: { method: "deterministic", revision: "r" } })
}
edges.push({ props: { method: "model", page: "guide", revision: "r", sourceHash: "old",
  evidenceLayer: "grounded", evidence: {} } })
for (var j = 0; j < 129; j++) {
  edges.push({ from: "a", to: "b", type: "REFERENCES", props: { method: "model", page: "guide",
    revision: "r", sourceHash: "h", evidenceLayer: "grounded", evidence: {} } })
}
var relations = graph.groundedRelations("guide", "r")
expect(relations.length === 128 && relations[0].left === "Alpha", "relationship limit")
print("Discovery bounds PASS")
