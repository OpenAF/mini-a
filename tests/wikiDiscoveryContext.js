// Context limit detection and guidance, without a provider.
// Run from the repository root with: oaf -f tests/wikiDiscoveryContext.js
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var failed = 0
var check = function(condition, label) {
  print((condition ? "PASS " : "FAIL ") + label)
  if (!condition) failed++
}

// oaf exits 0 on an uncaught error, so count it as a failure.
try {
  // Inject the client in a private scope so nothing contacts a provider.
  var outcome
  var source = io.readFileString("js/wiki/mini-a-discovery-model.js")
  var adapter = new Function("$llm", source.slice(source.indexOf("var MiniADiscoveryModel =")) + "\nreturn MiniADiscoveryModel")(function() {
    var reply = function() {
      if (isString(outcome)) throw new Error(outcome)
      return outcome
    }
    return { sysPrompt: function() {}, promptWithStats: reply, promptJSONWithStats: reply }
  })
  var options = { model: { type: "openai", url: "http://127.0.0.1:1", model: "m", key: "fake" } }
  var descriptor = Object.assign({}, adapter.resolve(options, "main").descriptor, { inputTokens: 100, outputTokens: 32 })
  var code = function(value) {
    outcome = value
    try {
      adapter.complete({ discoveryOptions: () => options }, descriptor, { messages: [{ content: "s" }, { content: "u" }] }, now() + 5000, { requests: 0 })
    } catch (e) {
      return e.discoveryCode || "thrown"
    }
  }
  ;["This model's maximum context length is 8192 tokens", "prompt is too long: 9000 tokens > 8192 maximum",
    "Input is too long for requested model", "The input token count (9000) exceeds the maximum number of tokens allowed (8192)",
    "the request exceeds the available context size"].forEach(text => check(code(text) === "model_context_limit", text))
  check(code({ stats: {}, response: { error: { code: "context_length_exceeded" } } }) === "model_context_limit", "error envelope")
  ;["Rate limit reached: tokens per minute limit exceeded", "429 context window quota", "Connection refused"]
    .forEach(text => check(code(text) === "thrown", "not a context limit: " + text))

  // Notes keep sizes only, survive until the model succeeds, and never hide skipped excerpts.
  var X = MiniADiscoveryExploration
  var model = { role: "main", inputTokens: 8192 }
  var state = { status: "completed", exploration: { samples: [1] } }
  var note = (result, meter) => X.noteContext(state, { adaptive: true }, result, model, meter || {})
  note({ error: "context_limit" })
  var advice = X.contextAdvice(state, true)
  check(advice.kind === "request" && /Reprocess/.test(advice.steps[0]) && /8,192, up to 32,768/.test(advice.steps[1]), "request guide")
  note({ error: "model_usage_exceeded" }, { inputTokens: 50 })
  check(isUnDef(X.contextAdvice(state, true)), "too much output is not a context limit")
  note({ error: "model_usage_exceeded" }, { inputTokens: 9000 })
  check(/above 9,000/.test(X.contextAdvice(state, false).steps[0]), "usage guide names the reported size")
  note({ error: "model_usage_exceeded" }, { inputTokens: 40000 })
  check(/cannot go above 32,768/.test(X.contextAdvice(state, false).steps[0]), "no advice to exceed the maximum")
  note({ rows: [] })
  check(isUnDef(state.exploration.contextLimit), "a later success clears the warning")
  note({ rows: [], partial: "context_limit" })
  note({ rows: [] })
  check(X.contextAdvice(state, false).kind === "partial", "skipped excerpts stay reported")
  model = { inputTokens: 2048 }
  note({ error: "context_limit" })
  check(/MINIA_DISCOVERY_WIKI_MODEL/.test(X.contextAdvice(state, false).steps[0]), "gateway limits point to their definition")
  state.status = "running"
  check(isUnDef(X.contextAdvice(state, false)), "no guide while running")
} catch (e) {
  check(false, "unexpected error: " + e)
}
print(failed ? "FAILED " + failed : "ALL PASS")
if (failed) exit(1)
