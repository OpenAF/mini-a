loadLib(__miniAPath("public/slon.js"))

// Count the exact text of alternate serializations. Protocol message framing is illustrative.
var mcpContextRegistry
var mcpContextChecked = false

// Resolve optional local tokenizer classes only once per tester process.
function mcpContextEncodings() {
  if (!mcpContextChecked) {
    try { mcpContextRegistry = Packages.com.knuddels.jtokkit.Encodings.newLazyEncodingRegistry() } catch (unavailable) {}
    mcpContextChecked = true
  }
  if (!mcpContextRegistry) return []
  return ["cl100k_base", "o200k_base"].filter(name => mcpContextRegistry.getEncoding(name).isPresent())
}

// The approximation is the same one used by the agent's budgeting path.
function mcpContextCounter(name) {
  if (!name || name === "approx") return __miniAEstimateTextTokens
  if (mcpContextEncodings().indexOf(name) < 0) throw new Error("The selected local tokenizer is unavailable")
  var encoding = mcpContextRegistry.getEncoding(name).get()
  return function(text) { return Number(encoding.countTokensOrdinary(String(text))) }
}

// Reject cyclic, expanded or non-JSON data before passing it between serializers.
function mcpContextJson(value) {
  var remaining = 120000
  var chars = 0
  function visit(item, depth) {
    if (--remaining < 0 || depth > 80) throw new Error("The document exceeds the structured input limit")
    if (item === null || isBoolean(item) || (isNumber(item) && isFinite(item))) return
    if (isString(item)) chars += item.length
    else if (isArray(item) || Object.prototype.toString.call(item) === "[object Object]") {
      Object.keys(item).forEach(function(key) {
        chars += key.length
        visit(item[key], depth + 1)
      })
    } else throw new Error("Use JSON-compatible values. Quote dates or binary values as text.")
    if (chars > 6 * 1024 * 1024) throw new Error("The document exceeds the text limit")
  }
  visit(value, 0)
  return value
}

// Parse only a complete document. The permissive YAML, SLON and TOON readers
// also accept ordinary prose, so require a format signature before trying them.
function mcpContextDocument(source) {
  if (!isString(source)) return { format: "json", value: source }
  var text = source.trim()
  if (!text) return { format: "raw" }
  var fence = text.match(/^(`{3,}|~{3,})(json|yaml|yml|slon|toon)[ \t]*\r?\n([\s\S]*?)\r?\n\1$/i)
  if (fence) {
    var named = fence[2].toLowerCase().replace(/^yml$/, "yaml")
    try { return { format: named, value: mcpContextJson(mcpContextParse(fence[3], named)) } } catch (ignore) { return { format: "raw" } }
  }
  try {
    return { format: "json", value: mcpContextJson(JSON.parse(text)) }
  } catch (ignore) {}
  var format
  if (/^\s*(?:"[^"\n]+"|[\w.-]*)\[\d+(?:[|,\t])?\](?:\{[^}\n]*\})?\s*:/m.test(text)) format = "toon"
  else if ((text.startsWith("(") && text.endsWith(")")) ||
           (text.startsWith("[") && text.endsWith("]") && (text.includes("|") || /^\[\s*\(/.test(text)))) format = "slon"
  else if (/^(?:---(?:\s|$)|-\s+|\{[^{}]+:\s|\[[^\]]+,)/.test(text) ||
           (/^(?:"[^"\n]+"|'[^'\n]+'|[\w.-]+):(?:[ \t]|$)/m.test(text) &&
            (text.includes("\n") || /:\s*(?:$|[-+]?\d|true$|false$|null$|["'[{])/.test(text)))) format = "yaml"
  if (format) {
    try {
      var value = mcpContextParse(source, format)
      if (isMap(value) || isArray(value)) return { format: format, value: mcpContextJson(value) }
    } catch (ignore) {}
  }
  return { format: "raw" }
}

// Use the same typed OpenAF readers for explicit input and detected tool results.
function mcpContextParse(source, format) {
  if (format === "json") return JSON.parse(source)
  if (format === "yaml") return af.fromYAML(source, false)
  if (format === "slon") return af.fromSLON(source)
  if (format === "toon") return af.fromTOON(source)
  if (format === "text") return source
  throw new Error("Select an input format")
}

// Keep raw input and the resulting typed document separate, including null and empty strings.
function mcpContextFormat(value, format) {
  if (isString(format) && format.indexOf("document-") === 0 && isString(value)) {
    var document = mcpContextDocument(value)
    if (document.format === "raw") throw new Error("The captured text has no recognized document format")
    value = document.value
    format = format.substring(9)
  }
  if (format === "json") return JSON.stringify(value)
  if (format === "pretty") return JSON.stringify(value, null, 2)
  if (format === "yaml") return af.toYAML(value)
  if (format === "slon") return miniAEncodeSlon(value)
  if (format === "toon") return af.toTOON(value)
  if (format === "text" && isString(value)) return value
  throw new Error("Unsupported format for this value")
}

function mcpContextConvert(body) {
  var value
  if (Object.prototype.hasOwnProperty.call(body, "value")) value = body.value
  else {
    if (!isString(body.source)) throw new Error("Enter source text")
    value = mcpContextParse(body.source, body.from)
  }
  mcpContextJson(value)
  var text = mcpContextFormat(value, body.to || "pretty")
  return body.textOnly === true ? { text: text } : { value: value, text: text }
}

// Use stable surrogate IDs and the same call framing in both comparison and replay.
function mcpContextExchange(call, format, count, id) {
  var text = mcpContextFormat(call.payload, format)
  var request = { id: id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments || {}) } }
  var framing = count(JSON.stringify({ role: "tool", tool_call_id: id, content: "" }))
  return { invocation: count(JSON.stringify(request)), result: count(text), framing: framing }
}

function mcpContextCompare(body) {
  var count = mcpContextCounter(body.encoding)
  mcpContextJson(body.payload)
  var original = isString(body.payload) ? "text" : "json"
  var captured = mcpContextExchange(body, original, count, "call_1")
  captured.total = captured.result + captured.invocation + captured.framing
  var document = mcpContextDocument(body.payload)
  var formats = document.format === "raw" ? [] : ["json", "yaml", "toon", "slon"]
  var model = { name: body.name, arguments: body.arguments, payload: document.value }
  return { method: body.encoding || "approx", captured: captured, rows: formats.map(function(format) {
    var parts = mcpContextExchange(model, format, count, "call_1")
    return { format: format, result: parts.result, invocation: parts.invocation, framing: parts.framing,
      total: parts.result + parts.invocation + parts.framing }
  }) }
}

// A round's tool replies first appear in the following model request. Count the initial request too.
function mcpContextSimulate(body) {
  var calls = body.calls
  if (!isArray(calls) || calls.length > 100) throw new Error("Use at most 100 captured calls per session")
  var count = mcpContextCounter(body.encoding)
  var instructions = body.system ? count(JSON.stringify({ role: "system", content: body.system })) : 0
  var user = body.user ? count(JSON.stringify({ role: "user", content: body.user })) : 0
  var definitions = Object.create(null)
  var rounds = []
  var incomplete = false
  calls.forEach(function(call, index) {
    if (!isMap(call) || !isString(call.name) || !isMap(call.arguments)) throw new Error("Invalid captured tool call")
    mcpContextJson(call.payload)
    if (call.includeSchema !== false) {
      var schema = { name: call.name, description: call.description || "", parameters: call.schema || { type: "object" } }
      definitions[JSON.stringify(schema)] = schema
    }
    var format = call.format || (isString(call.payload) ? "text" : "json")
    var parts = mcpContextExchange(call, format, count, "call_" + (index + 1))
    if (!call.parallel || !rounds.length) rounds.push([])
    rounds[rounds.length - 1].push({ index: index, invocation: parts.invocation, result: parts.result, framing: parts.framing })
    if (call.incomplete) incomplete = true
  })
  var schemaList = Object.keys(definitions).map(key => ({ type: "function", function: definitions[key] }))
  var base = instructions + user + (schemaList.length ? count(JSON.stringify(schemaList)) : 0)
  var rows = [{ request: 1, base: base, earlier: 0, added: 0, total: base, calls: [] }]
  var previous = 0
  var cumulative = base
  rounds.forEach(function(round) {
    var added = count(JSON.stringify({ role: "assistant", tool_calls: [] }))
    round.forEach(function(item) { added += item.invocation + item.result + item.framing })
    var total = base + previous + added
    rows.push({ request: rows.length + 1, base: base, earlier: previous, added: added, total: total, calls: round.map(item => item.index) })
    cumulative += total
    previous += added
  })
  return { rows: rows, next: rows[rows.length - 1].total, cumulative: cumulative, incomplete: incomplete, method: body.encoding || "approx" }
}
