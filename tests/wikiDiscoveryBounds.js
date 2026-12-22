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
  edges.push({ type: "MENTIONS", from: "doc:guide", to: "a", props: { method: "deterministic", page: "guide",
    revision: "r", sourceHash: "h", evidenceLayer: "grounded", evidence: {} } })
}
edges.push({ props: { method: "model", page: "guide", revision: "r", sourceHash: "old",
  evidenceLayer: "grounded", evidence: {} } })
for (var j = 0; j < 129; j++) {
  edges.push({ from: "a", to: "b", type: "REFERENCES", props: { method: "model", page: "guide",
    revision: "r", sourceHash: "h", evidenceLayer: "grounded", evidence: {} } })
}
var relations = graph.groundedRelations("guide", "r")
expect(relations.length === 128 && relations[0].left === "Alpha", "relationship limit")
var mentions = graph.groundedRelations("guide", "r", true)
expect(mentions.length === 128 && mentions.every(edge => edge.type === "MENTIONS"), "independent mention limit")

// Reusing a truncated page must keep coverage incomplete across refreshes.
var sample = { source: "wiki", page: "guide", revision: "r", observed: now() }
var reuse = { observations: [sample], pending: [] }
var pageTask = { source: { id: "wiki" }, page: { path: "guide", revision: "r", passageIds: ["p"] },
  samples: [sample], truncated: true }
var base = { exploration: MiniADiscoveryExploration.begin(__, reuse, [], [], false, "example"),
  sources: [], goal: "g", reason: "exhausted", freshSeconds: 600 }
MiniADiscoveryExploration.accept(base, pageTask, {})
for (var refresh = 0; refresh < 2; refresh++) {
  base.exploration = MiniADiscoveryExploration.begin(base, reuse, [], [], true, "example")
  base.exploration.seen = [0]
  expect(base.exploration.samples.length === 1 && base.exploration.truncated, "truncated page reuse")
  expect(!MiniADiscoveryExploration.unchanged(base, { tools: [], skipped: [] }, reuse, [], "g", 600), "incomplete coverage")
}
base.exploration = MiniADiscoveryExploration.begin(base, { observations: [], pending: [] }, [], [], true, "example")
pageTask.truncated = false
MiniADiscoveryExploration.accept(base, pageTask, {})
base.exploration.seen = [0]
expect(MiniADiscoveryExploration.unchanged(base, { tools: [], skipped: [] }, reuse, [], "g", 600), "complete replacement")

// A truncated tool response cannot be treated as a successful cached read.
var tool = { source: "remote", name: "lookup", revision: "v1" }
var toolTask = { adaptive: true, action: { source: tool.source, name: tool.name, version: tool.revision, signature: "request" } }
var emptyReuse = { observations: [], pending: [] }
base.exploration = MiniADiscoveryExploration.begin(__, emptyReuse, [], [tool], false, "example")
base.queue = []
MiniADiscoveryExploration.accept(base, toolTask, { rows: [], samples: [], truncated: true, finish: true })
for (var retry = 0; retry < 2; retry++) {
  base.exploration = MiniADiscoveryExploration.begin(base, emptyReuse, [], [tool], true, "example")
  expect(base.exploration.truncated && base.exploration.history.length === 0, "truncated tool reuse")
}
MiniADiscoveryExploration.accept(base, toolTask, { rows: [], samples: [], finish: true })
expect(!base.exploration.truncated, "complete tool response clears truncation")

print("Discovery bounds PASS")
