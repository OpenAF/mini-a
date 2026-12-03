// Run with oaf -f tests/webCallFlow.js. Exercise OpenAF's actual stream and JavaScript interop.
load("js/web/mini-a-call-flow.js")

// Report the failing invariant even when launched outside the oJob harness.
function check(value, message) {
  if (!value) throw new Error(message)
}

var flow = new MiniAWebCallFlow()
var other = new MiniAWebCallFlow()
var events = [
  'data: {"message":{"usage":{"input_tokens":10,"output_tokens":0,"cache_read_input_tokens":4,"cache_creation_input_tokens":0}}}',
  'data: {"delta":{"text":"Café 🌱"}}',
  'data: {"usage":{"output_tokens":5}}',
  'data: [DONE]'
].join("\r\n\r\n")
var bytes = af.fromString2Bytes(events, "UTF-8")
var provider = {
  _requestStream: function() { return new java.io.ByteArrayInputStream(bytes) },
  _request: function() { throw new Error("fixture unavailable") }
}
var llm = { getGPT: () => ({ model: provider }) }
var input = { prompt: "Confidential 🌱" }
flow.model(llm, "main", function() {
  var stream = provider._requestStream("/events", input)
  try {
    check(flow.snapshot().calls[0].reply === __, "stream is running")
    var started = flow.snapshot().revision
    check(String(new java.lang.String(stream.readAllBytes(), "UTF-8")) === events, "consumer receives original stream")
    var live = flow.snapshot()
    check(isUnDef(live.calls[0].reply) && live.calls[0].completion_tokens === 5 && live.revision > started, "received usage is visible before the stream closes")
  } finally { stream.close() }
  try { provider._request("/retry", {}) } catch (expected) {}
}, [input])
var records = flow.snapshot().calls
check(records.length === 2 && records[0].reply < records[1].id, "each transport attempt has its own row")
var row = records[0]
check(row.prompt_tokens === 10 && row.cache_read_tokens === 4 && row.cache_creation_tokens === 0 && row.completion_tokens === 5, "usage across separate SSE events")
check(row.input_bytes === af.fromString2Bytes(JSON.stringify(input), "UTF-8").length && row.stream && row.output_bytes === bytes.length, "UTF-8 request and exact consumed stream bytes")
check(records[1].failed && isUnDef(records[1].output_bytes), "failure preserves missing measurements")
check(JSON.stringify(records).indexOf("Confidential") < 0 && !other.snapshot().calls.length, "scoped metadata only")

// Custom OpenAF adapters can expose normalized usage without an inspectable transport.
other.model({}, "validator", function() {
  return { response: "é", stats: { tokens: { prompt: 13, cached: 0, completion: 2 } } }
}, ["é"])
row = other.snapshot().calls[0]
check(row.boundary === "content" && row.input_bytes === 2 && row.output_bytes === 2 && row.cached_tokens === 0, "content boundary and reported zero")
for (var i = 0; i < 130; i++) flow.finish(flow.begin("mcp", "report", {}, "json"), {})
check(flow.snapshot().calls.length === 128 && flow.snapshot().dropped === 4, "bounded per-conversation retention")
flow.clear()
check(!flow.snapshot().calls.length && other.snapshot().calls.length === 1, "clearing one conversation leaves the other intact")
print("PASS: live streaming counters, UTF-8 bytes, failed attempts, adapter fallback and per-session retention")

// Keep separate usage even when a Responses tool continuation produces large terminal events.
var eventsFlow = new MiniAWebCallFlow()
var responsesConfig = { type: "openai", key: "fixture", model: "fixture", promptTransport: "responses" }
var responses = $llm(responsesConfig)
var responsesModel = responses.getGPT().model
var largeText = Array(270001).join("é")
var responseRound = 0
responses.withTool("lookup", "Look up a fixture", { type: "object", properties: {} }, function() { return "fixture" })
responsesModel._requestStream = function(uri, body) {
  check(/\/responses$/.test(uri) && isUnDef(body.stream_options), "stream usage opt-in is scoped to Chat Completions")
  responseRound++
  var tool = { type: "function_call", status: "completed", call_id: "call_1", name: "lookup", arguments: "{}" }
  var reasoning = { type: "reasoning", encrypted_content: largeText, usage: { output_tokens: 999 } }
  var message = { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done" }] }
  var providerUsage = { input_tokens: responseRound === 1 ? 12 : 20, output_tokens: responseRound === 1 ? 4 : 7 }
  var providerResponse = { id: "response_" + responseRound, status: "completed", output: [reasoning, responseRound === 1 ? tool : message], usage: providerUsage }
  if (responseRound === 1) {
    delete providerResponse.usage
    // Put the first round's usage before the large output and send the event on multiple SSE data lines.
    providerResponse = Object.assign({ usage: providerUsage }, providerResponse)
  }
  var event = 'data: {"type":"response.completed",\r\ndata: "response":' + JSON.stringify(providerResponse) + '}\r\n\r\n'
  return new java.io.ByteArrayInputStream(af.fromString2Bytes(event, "UTF-8"))
}
var result = eventsFlow.model(responses, "main", responses.promptStreamWithStats, ["Use lookup"], responsesConfig)
var rounds = eventsFlow.snapshot().calls
check(result.response === "Done" && responseRound === 2, "OpenAF completes the native tool continuation")
check(rounds[0].prompt_tokens === 12 && rounds[0].completion_tokens === 4 &&
      rounds[1].prompt_tokens === 20 && rounds[1].completion_tokens === 7 &&
      rounds.every(call => call.stream && call.output_bytes > 262144) &&
      JSON.stringify(rounds).indexOf(largeText.slice(0, 100)) < 0, "capture both oversized per-request counters and discard content")

// Verify the Gemini Decisions names at the raw transport boundary.
var decisions = {
  _decisionRequest: function() {
    return { usage: { total_input_tokens: 13, total_output_tokens: 0, total_cached_tokens: 5, total_tokens: 13 } }
  }
}
eventsFlow.model({ getGPT: () => ({ model: decisions }) }, "decision", function() {
  return decisions._decisionRequest("decisions", {})
}, ["test"])
row = eventsFlow.snapshot().calls[2]
check(row.prompt_tokens === 13 && row.completion_tokens === 0 && row.cached_tokens === 5 && row.total_tokens === 13, "Gemini Decisions usage including zero")

// Direct OpenAI requests usage by default. Compatible endpoints can opt in.
var chatConfig = { type: "openai", key: "fixture", model: "fixture" }
var proxyConfig = Object.assign({}, chatConfig, { url: "https://api.openai.com.example.test/v1" })
var chat = $llm(chatConfig)
var chatModel = chat.getGPT().model
var sent = []
chatModel._requestStream = function(uri, body) {
  sent.push(body)
  var frames = 'data: {"choices":[{"index":0,"delta":{"content":"Done"},"finish_reason":"stop"}]}\n\n'
  if (body.stream_options && body.stream_options.include_usage) frames += 'data: {"choices":[],"usage":{"completion_tokens":9}}\n\n'
  return new java.io.ByteArrayInputStream(af.fromString2Bytes(frames + "data: [DONE]\n\n", "UTF-8"))
}
eventsFlow.model(chat, "main", chat.promptStreamWithStats, ["Proxy default"], proxyConfig)
eventsFlow.model(chat, "main", chat.promptStreamWithStats, ["Proxy opted in"], Object.assign({}, proxyConfig, { streamUsage: true }))
var explicit = { stream: true, stream_options: { include_usage: false } }
eventsFlow.model(chat, "main", function() {
  chatModel._requestStream("/chat/completions", explicit).close()
}, [], chatConfig)
eventsFlow.model(chat, "main", chat.promptStreamWithStats, ["OpenAI opted out"], Object.assign({}, chatConfig, { streamUsage: false }))
load("mini-a.js")
var agent = Object.create(MiniA.prototype)
agent._callFlow = eventsFlow
agent._promptStreamWithStatsCompat(chat, "OpenAI executor", true, __, "main", chatConfig)
rounds = eventsFlow.snapshot().calls
check(isUnDef(sent[0].stream_options) && isUnDef(rounds[3].completion_tokens) &&
      sent[1].stream_options.include_usage === true && rounds[4].completion_tokens === 9 &&
      sent[2] === explicit && sent[2].stream_options.include_usage === false &&
      isUnDef(sent[3].stream_options) && sent[4].stream_options.include_usage === true &&
      rounds[7].completion_tokens === 9, "Chat usage defaults, overrides and executor streaming")
print("PASS: oversized Responses tool continuation, Gemini decision usage and Chat stream usage")

// A provider adapter can return normalized stats even when its transport omits usage.
var normalizedFlow = new MiniAWebCallFlow()
var normalized = { _request: function() { return { text: "Done", usage: { prompt_tokens: 7 } } } }
normalizedFlow.model({ getGPT: () => ({ model: normalized }) }, "main", function() {
  var response = normalized._request("generate", {})
  return { response: response, stats: { tokens: { prompt: 8, completion: 3 } } }
}, ["Fixture"])
row = normalizedFlow.snapshot().calls[0]
check(row.prompt_tokens === 7 && row.completion_tokens === 3, "use normalized stats for missing transport counters")

// Ollama can return its last NDJSON record without a newline.
var ollama = { _requestStream: function() {
  var frames = '{"message":{"content":"Done"},"done":false}\n{"done":true,"prompt_eval_count":11,"eval_count":4}'
  return new java.io.ByteArrayInputStream(af.fromString2Bytes(frames, "UTF-8"))
} }
normalizedFlow.model({ getGPT: () => ({ model: ollama }) }, "main", function() {
  var stream = ollama._requestStream("/api/chat", {})
  try { stream.readAllBytes() } finally { stream.close() }
}, ["Fixture"])
row = normalizedFlow.snapshot().calls[1]
check(row.prompt_tokens === 11 && row.completion_tokens === 4, "capture final Ollama NDJSON counters")
print("PASS: normalized adapter usage and Ollama NDJSON counters")
