// One recorder belongs to one authenticated Advanced conversation. Retain measurements only.
function MiniAWebCallFlow() {
  this.lock = new java.util.concurrent.locks.ReentrantLock()
  this.calls = []
  this.sequence = 0
  this.dropped = 0
}

// Nested OpenAF prompt helpers and unrelated callers can share a model instance.
MiniAWebCallFlow.frame = new java.lang.ThreadLocal()
MiniAWebCallFlow.installLock = new java.util.concurrent.locks.ReentrantLock()

// Measure the adapter's compact JSON representation, or UTF-8 text at a prompt boundary.
MiniAWebCallFlow.bytes = function(value, text) {
  try {
    var encoded = text && isString(value) ? value : JSON.stringify(value)
    if (isString(encoded)) return Number(new java.lang.String(encoded).getBytes("UTF-8").length)
  } catch (ignoreUnserializable) {}
}

// Copy just reported counters, including zero. Stream updates can supply them in different events.
MiniAWebCallFlow.usage = function(target, data) {
  if (!isMap(data)) return
  var source = data.response || data.message || data
  var usage = source.usage || data.usage || source.usageMetadata || data.usageMetadata || {}
  var tokens = data.tokens || {}
  var details = usage.prompt_tokens_details || usage.input_tokens_details || {}
  function take(key, values) {
    for (var i = 0; i < values.length; i++) {
      if (isNumber(values[i]) && isFinite(values[i]) && values[i] >= 0 && Math.floor(values[i]) === values[i]) {
        target[key] = values[i]
        return
      }
    }
  }
  take("prompt_tokens", [usage.prompt_tokens, usage.input_tokens, usage.inputTokens, usage.promptTokenCount, data.prompt_eval_count, tokens.prompt, data.prompt_tokens])
  take("completion_tokens", [usage.completion_tokens, usage.output_tokens, usage.outputTokens, usage.candidatesTokenCount, data.eval_count, tokens.completion, data.completion_tokens])
  take("total_tokens", [usage.total_tokens, usage.totalTokenCount, usage.totalTokens, tokens.total, data.total_tokens])
  take("cached_tokens", [details.cached_tokens, usage.cachedContentTokenCount, tokens.cached])
  take("cache_read_tokens", [usage.cache_read_input_tokens, usage.cacheReadInputTokens, tokens.cacheRead])
  take("cache_creation_tokens", [usage.cache_creation_input_tokens, usage.cacheWriteInputTokens, tokens.cacheCreation])
  take("reported_input_bytes", [usage.input_bytes, usage.prompt_bytes])
  take("reported_output_bytes", [usage.output_bytes, usage.completion_bytes])
}

// Assign separate sequence numbers to dispatch and reply so parallel calls can overlap in the diagram.
MiniAWebCallFlow.prototype.begin = function(kind, name, input, boundary, start) {
  var row = { kind: kind, name: String(name).slice(0, 120), start: isNumber(start) ? start : Date.now(), boundary: boundary }
  row.input_bytes = MiniAWebCallFlow.bytes(input, boundary === "content")
  this.lock.lock()
  try {
    row.id = ++this.sequence
    this.calls.push(row)
    if (this.calls.length > 128) {
      this.calls.shift()
      this.dropped++
    }
  } finally { this.lock.unlock() }
  return row
}

MiniAWebCallFlow.prototype.finish = function(row, output, usage, failed, streamBytes) {
  var bytes = isNumber(streamBytes) ? streamBytes : MiniAWebCallFlow.bytes(output, row.boundary === "content")
  this.lock.lock()
  try {
    if (isDef(row.end)) return
    row.end = Date.now()
    row.reply = ++this.sequence
    row.failed = failed === true
    if (isDef(bytes)) row.output_bytes = bytes
    if (isNumber(streamBytes)) row.stream = true
    if (usage) Object.keys(usage).forEach(key => { row[key] = usage[key] })
  } finally { this.lock.unlock() }
}

MiniAWebCallFlow.prototype.snapshot = function() {
  this.lock.lock()
  try { return { calls: this.calls.map(row => Object.assign({}, row)), dropped: this.dropped, revision: this.sequence } }
  finally { this.lock.unlock() }
}

// A replaced conversation starts with its own empty view.
MiniAWebCallFlow.prototype.clear = function() {
  this.lock.lock()
  try {
    this.calls = []
    this.dropped = 0
    this.sequence++
  } finally { this.lock.unlock() }
}

// Count bytes consumed by the adapter, retaining at most one bounded line while looking for usage.
MiniAWebCallFlow.prototype.observeStream = function(stream, row, frame) {
  var flow = this, usage = {}, bytes = 0, tail = "", oversized = false, ended = false, failed = false
  function line(text) {
    if (!/"(?:usage|usageMetadata|eval_count|prompt_eval_count|error)"\s*:|"response\.failed"/.test(text)) return
    try {
      var event = JSON.parse(text.replace(/^data:\s*/, "").trim())
      MiniAWebCallFlow.usage(usage, event)
      if (event.error || event.type === "response.failed") failed = true
    } catch (ignoreNonJson) {}
  }
  function finish(error) {
    if (ended) return
    ended = true
    if (!oversized && tail) line(tail)
    tail = ""
    flow.finish(row, __, usage, failed || error === true, bytes)
  }
  var sink = new JavaAdapter(java.io.OutputStream, {
    write: function(buffer, offset, length) {
      var single = typeof buffer === "number"
      var count = single ? 1 : arguments.length === 1 ? buffer.length : length
      bytes += count
      try {
        var chunk = single ? String.fromCharCode(buffer & 255) : String(new java.lang.String(buffer, offset || 0, count, "ISO-8859-1"))
        var parts = chunk.split("\n")
        for (var i = 0; i < parts.length; i++) {
          if (!oversized && tail.length + parts[i].length <= 262144) tail += parts[i]
          else oversized = true
          if (i + 1 < parts.length) {
            if (!oversized) line(tail)
            tail = ""
            oversized = false
          }
        }
      } catch (ignoreObservation) {}
    },
    close: function() { finish(false) }
  })
  var tee = new Packages.org.apache.commons.io.input.TeeInputStream(stream, sink, true)
  frame.finishStream = finish
  return tee
}

// Observe this model instance's transport on the calling thread, including native tool continuations and retries.
MiniAWebCallFlow.prototype.modelContext = function(llm) {
  if (!isFunction(llm.getGPT)) return
  var model = llm.getGPT().model
  if (!model) return
  MiniAWebCallFlow.installLock.lock()
  try {
    if (model.__miniACallFlowObserved) return model
    var transports = ["_request", "_requestStream", "_decisionRequest"].filter(method => isFunction(model[method]))
    if (!transports.length) return
    transports.forEach(function(method) {
      var send = model[method]
      model[method] = function(uri, body, verb) {
        var frame = MiniAWebCallFlow.frame.get()
        if (!frame || frame.transport !== model || (isString(verb) && verb.toUpperCase() !== "POST")) return send.apply(this, arguments)
        if (frame.finishStream) frame.finishStream(false)
        frame.requests++
        var flow = frame.flow
        var row = flow.begin("llm", frame.role, body, "json")
        frame.last = row
        var result
        try { result = send.apply(this, arguments) } catch (error) {
          flow.finish(row, __, __, true)
          throw error
        }
        if (method === "_requestStream" && result instanceof java.io.InputStream) {
          try { return flow.observeStream(result, row, frame) } catch (ignoreUnavailableCounter) {
            flow.finish(row)
            return result
          }
        }
        var usage = {}
        MiniAWebCallFlow.usage(usage, result)
        flow.finish(row, result, usage, !!(result && (result.error || result.status === "failed")))
        return result
      }
    })
    model.__miniACallFlowObserved = true
    return model
  } finally { MiniAWebCallFlow.installLock.unlock() }
}

// Adapters without a visible transport still expose their prompt, answer and normalized provider usage.
MiniAWebCallFlow.prototype.model = function(llm, role, invoke, args) {
  var local = MiniAWebCallFlow.frame
  var previous = local.get()
  if (previous && previous.llm === llm && previous.flow === this) return invoke.apply(llm, args)
  var frame = { flow: this, llm: llm, role: role, requests: 0 }
  try { frame.transport = this.modelContext(llm) } catch (ignoreUnsupportedAdapter) {}
  local.set(frame)
  var start = Date.now(), response, failed = true
  var input = role === "decision" ? { state: args[0], questions: args[1] } : args[0]
  var content = frame.transport ? __ : this.begin("llm", role, input, "content", start)
  try {
    response = invoke.apply(llm, args)
    failed = false
    return response
  } finally {
    if (previous) local.set(previous)
    else local.remove()
    if (frame.finishStream) frame.finishStream(failed)
    if (frame.requests === 1 && frame.last.stream && response && response.stats) {
      // Some providers attach usage to a large terminal SSE record. OpenAF may already have parsed it.
      var finalUsage = {}
      MiniAWebCallFlow.usage(finalUsage, response.stats)
      this.lock.lock()
      try {
        var missing = Object.keys(finalUsage).filter(key => isUnDef(frame.last[key]))
        missing.forEach(key => { frame.last[key] = finalUsage[key] })
        if (missing.length) this.sequence++
      } finally { this.lock.unlock() }
    } else if (!frame.requests) {
      var row = content || this.begin("llm", role, input, "content", start)
      var usage = {}
      MiniAWebCallFlow.usage(usage, response && response.stats)
      var value = isMap(response) && Object.prototype.hasOwnProperty.call(response, "response") ? response.response : response
      this.finish(row, value, usage, failed || !!(value && value.error))
    }
  }
}
