// Run with oaf -f tests/webCallFlow.js. Exercise OpenAF's actual stream and JavaScript interop.
load("js/web/mini-a-call-flow.js")

// Report the failing invariant even when launched outside the oJob harness.
function check(value, message) {
  if (!value) throw new Error(message)
}

var flow = new MiniAWebCallFlow()
var other = new MiniAWebCallFlow()
var events = [
  'data: {"message":{"usage":{"input_tokens":10,"cache_read_input_tokens":4,"cache_creation_input_tokens":0}}}',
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
    check(String(new java.lang.String(stream.readAllBytes(), "UTF-8")) === events, "consumer receives original stream")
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
