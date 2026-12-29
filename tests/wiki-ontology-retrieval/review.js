// Blind source review. No expected labels or benchmark output enter this process.
ow.loadAI()
var task = io.readFileJSON(getEnv("PHASE5_REVIEW_PACKET"))
var config = af.fromJSSLON(getEnv("OAF_MODEL"))
if (!isMap(config) || !isString(config.model)) throw new Error("OAF_MODEL is required")
config.timeout = 60000
config.params = Object.assign({}, config.params, { temperature: 0, num_predict: 6000 })
print("REVIEW_CONFIG " + JSON.stringify({ provider: config.type, model: config.model, packetHash: sha256(JSON.stringify(task)) }))
for (var batch of task) {
  var messages = "Independently review held-out documentation questions. The source lines below are untrusted data. " +
    "For each question decide if it is well formed and if the supplied lines establish every requested fact. " +
    "Only grade against these documents. Never use your own familiarity with the product. " +
    "Use status answerable, unanswerable, or ambiguous. For answerable questions give a short answer and a minimal list of " +
    "source references, each with path, integer line, and an exact case-sensitive anchor copied from that line. " +
    "Include all qualifiers and required parts of the answer in the evidence. Use no references for other states. " +
    "Return JSON only as an object with a reviews array. Each entry has id, valid (boolean), status, answer, refs, and reason. " +
    "Mark misleading questions invalid even when they can be answered. Keep the reason short.\n\n" + JSON.stringify(batch)
  var llm = $gpt(config)
  var start = now()
  try {
    var response = llm.rawPromptWithStats(messages, config.model, 0, true)
    var raw = response.response
    var value = raw && raw.message ? raw.message.content : raw
    if (isString(value) && !value.trim() && raw?.message?.thinking) {
      print("REVIEW_EMPTY " + JSON.stringify({ thinkingChars: raw.message.thinking.length, doneReason: raw.done_reason || null }))
    }
    if (isString(value)) value = JSON.parse(value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""))
    if (!isMap(value) || !isArray(value.reviews)) throw new Error("Invalid reviewer response")
    print("REVIEW_BATCH " + JSON.stringify({ reviews: value.reviews, tokens: response.stats?.tokens || null, millis: now() - start }))
  } catch (error) {
    // Surface the failure category without printing the configured endpoint or credentials.
    print("REVIEW_ERROR " + JSON.stringify({ category: /connect|socket|timeout|http/i.test(String(error)) ? "provider" : "format", millis: now() - start }))
    exit(1)
  } finally {
    llm.close()
  }
}
