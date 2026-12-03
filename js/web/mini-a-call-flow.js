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
  take("prompt_tokens", [usage.prompt_tokens, usage.input_tokens, usage.total_input_tokens, usage.inputTokens, usage.promptTokenCount, data.prompt_eval_count, tokens.prompt, data.prompt_tokens])
  take("completion_tokens", [usage.completion_tokens, usage.output_tokens, usage.total_output_tokens, usage.outputTokens, usage.candidatesTokenCount, data.eval_count, tokens.completion, data.completion_tokens])
  take("total_tokens", [usage.total_tokens, usage.totalTokenCount, usage.totalTokens, tokens.total, data.total_tokens])
  take("cached_tokens", [details.cached_tokens, usage.total_cached_tokens, usage.cachedContentTokenCount, tokens.cached])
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

// Publish provider counters as they arrive, without adding a reply event.
MiniAWebCallFlow.prototype.updateUsage = function(row, usage, fillMissing) {
  this.lock.lock()
  try {
    var changed = Object.keys(usage).filter(key => fillMissing ? isUnDef(row[key]) : row[key] !== usage[key])
    changed.forEach(key => { row[key] = usage[key] })
    if (changed.length) this.sequence++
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

// Read large JSON events incrementally and copy only fields used to measure a call.
MiniAWebCallFlow.largeEvent = function() {
  var parser = new Packages.com.fasterxml.jackson.core.JsonFactory().createNonBlockingByteArrayParser()
  var feeder = parser.getNonBlockingInputFeeder()
  var event = {}
  var usageField = /^(?:\/(?:response|message))?\/(?:usage|usageMetadata|tokens)(?:\/(?:prompt_tokens_details|input_tokens_details))?\/([a-zA-Z_]+)$/
  var counter = /^\/(?:eval_count|prompt_eval_count|prompt_tokens|completion_tokens|total_tokens)$/
  var usageKeys = [
    "prompt_tokens", "completion_tokens", "input_tokens", "output_tokens", "total_tokens", "cached_tokens",
    "total_input_tokens", "total_output_tokens", "total_cached_tokens", "cache_read_input_tokens", "cache_creation_input_tokens",
    "inputTokens", "outputTokens", "totalTokens", "cacheReadInputTokens", "cacheWriteInputTokens",
    "promptTokenCount", "candidatesTokenCount", "totalTokenCount", "cachedContentTokenCount",
    "input_bytes", "output_bytes", "prompt_bytes", "completion_bytes",
    "prompt", "completion", "total", "cached", "cacheRead", "cacheCreation"
  ]

  // Select by JSON path so text and nested tool payloads cannot masquerade as usage.
  function read() {
    var token
    while ((token = parser.nextToken()) !== null && String(token) !== "NOT_AVAILABLE") {
      var type = String(token)
      var context = parser.getParsingContext()
      if (context.getNestingDepth() > 5 || type === "FIELD_NAME" || type.indexOf("END_") === 0) continue
      var path = String(context.pathAsPointer())
      if (path === "/error" && type !== "VALUE_NULL" && type !== "VALUE_FALSE") event.error = true
      if (path === "/type" && type === "VALUE_STRING" && String(parser.getText()) === "response.failed") event.type = "response.failed"
      if (type !== "VALUE_NUMBER_INT" && type !== "VALUE_NUMBER_FLOAT") continue
      var field = usageField.exec(path)
      if (!counter.test(path) && !(field && usageKeys.indexOf(field[1]) >= 0)) continue
      var keys = path.slice(1).split("/")
      var name = keys.pop()
      var node = event
      keys.forEach(function(key) {
        if (!Object.prototype.hasOwnProperty.call(node, key)) node[key] = {}
        node = node[key]
      })
      node[name] = Number(parser.getDoubleValue())
    }
  }

  return {
    // The byte-counting stream represents raw bytes as Latin-1 code units.
    append: function(chunk) {
      var buffer = af.fromString2Bytes(chunk, "ISO-8859-1")
      feeder.feedInput(buffer, 0, buffer.length)
      read()
    },
    finish: function() {
      feeder.endOfInput()
      read()
      return event
    },
    close: function() { parser.close() }
  }
}

// Count consumed bytes and observe each SSE or NDJSON event on its own request.
MiniAWebCallFlow.prototype.observeStream = function(stream, row, frame) {
  var flow = this, bytes = 0, ended = false, failed = false
  var payload = "", parser, invalid = false, sse = false, prefix = "", lineKind

  // Parse small events as before and switch to incremental parsing for large ones.
  function append(chunk) {
    if (!chunk.length || invalid) return
    if (!parser && payload.length + chunk.length <= 262144) {
      payload += chunk
      return
    }
    try {
      if (!parser) {
        parser = MiniAWebCallFlow.largeEvent()
        if (payload.length) parser.append(payload)
        payload = ""
      }
      parser.append(chunk)
    } catch (ignoreNonJson) {
      invalid = true
    }
  }

  // Keep the parsed measurements and release all event data before the next record.
  function record() {
    try {
      if (invalid || (!parser && !/"(?:usage|usageMetadata|tokens|prompt_tokens|completion_tokens|total_tokens|eval_count|prompt_eval_count|error)"\s*:|"response\.failed"/.test(payload))) return
      var event = parser ? parser.finish() : JSON.parse(payload.trim())
      var usage = {}
      MiniAWebCallFlow.usage(usage, event)
      if (Object.keys(usage).length) flow.updateUsage(row, usage)
      if (event.error || event.type === "response.failed") failed = true
    } catch (ignoreNonJson) {
    } finally {
      if (parser) parser.close()
      parser = __
      payload = ""
      invalid = false
    }
  }

  // SSE ends events on blank lines. Ollama NDJSON ends each record on its newline.
  function linePart(part, end) {
    if (isUnDef(lineKind)) {
      var count = Math.min(5 - prefix.length, part.length)
      prefix += part.slice(0, count)
      if (prefix.length < 5 && !end) return
      part = prefix + part.slice(count)
      prefix = ""
      if (part.indexOf("data:") === 0) {
        if (sse) append("\n")
        sse = true
        lineKind = "data"
        part = part.slice(5)
      } else if (end && /^\r?$/.test(part)) {
        if (sse) record()
        sse = false
        return
      } else {
        lineKind = !sse && /^\s*\{/.test(part) ? "json" : "ignore"
      }
    }
    if (lineKind !== "ignore") append(part)
    if (end) {
      if (lineKind === "json") record()
      lineKind = __
    }
  }

  // OpenAF may close the stream before the final newline is consumed.
  function finish(error) {
    if (ended) return
    ended = true
    linePart("", true)
    if (sse) record()
    flow.finish(row, __, __, failed || error === true, bytes)
  }
  var sink = new JavaAdapter(java.io.OutputStream, {
    write: function(buffer, offset, length) {
      var single = typeof buffer === "number"
      var count = single ? 1 : arguments.length === 1 ? buffer.length : length
      bytes += count
      try {
        var chunk = single ? String.fromCharCode(buffer & 255) : String(new java.lang.String(buffer, offset || 0, count, "ISO-8859-1"))
        var parts = chunk.split("\n")
        parts.forEach((part, index) => linePart(part, index + 1 < parts.length))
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
  var gpt = llm.getGPT()
  var model = gpt.model
  if (!model) return
  MiniAWebCallFlow.installLock.lock()
  try {
    if (model.__miniACallFlowObserved) return model
    var transports = ["_request", "_requestStream", "_decisionRequest"].filter(method => isFunction(model[method]))
    if (!transports.length) return
    var openAI = isFunction(gpt.getType) && gpt.getType() === "openai"
    transports.forEach(function(method) {
      var send = model[method]
      model[method] = function(uri, body, verb) {
        var frame = MiniAWebCallFlow.frame.get()
        if (!frame || frame.transport !== model || (isString(verb) && verb.toUpperCase() !== "POST")) return send.apply(this, arguments)
        if (frame.finishStream) frame.finishStream(false)
        // Request Chat stream usage where supported. Preserve an explicit provider parameter.
        var requestArgs = arguments
        if (frame.streamUsage && openAI && method === "_requestStream" && isString(uri) && /(?:^|\/)chat\/completions(?:\?|$)/.test(uri) &&
            isMap(body) && body.stream === true && (isUnDef(body.stream_options) || (isMap(body.stream_options) && isUnDef(body.stream_options.include_usage)))) {
          body = Object.assign({}, body, { stream_options: Object.assign({}, body.stream_options, { include_usage: true }) })
          requestArgs = Array.prototype.slice.call(arguments)
          requestArgs[1] = body
        }
        frame.requests++
        var flow = frame.flow
        var row = flow.begin("llm", frame.role, body, "json")
        frame.last = row
        var result
        try { result = send.apply(this, requestArgs) } catch (error) {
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
MiniAWebCallFlow.prototype.model = function(llm, role, invoke, args, modelConfig) {
  var local = MiniAWebCallFlow.frame
  var previous = local.get()
  if (previous && previous.llm === llm && previous.flow === this) return invoke.apply(llm, args)
  var config = modelConfig || {}
  // OpenAI supports this option. Proxies and other compatible endpoints may reject it.
  var directOpenAI = config.type === "openai" && (isUnDef(config.mode) || config.mode === "openai") &&
    (isUnDef(config.url) || /^https:\/\/api\.openai\.com(?:\/v1)?\/*$/i.test(config.url))
  var streamUsage = isDef(config.streamUsage) ? config.streamUsage === true : directOpenAI
  var frame = { flow: this, llm: llm, role: role, requests: 0, streamUsage: streamUsage }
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
    if (frame.requests === 1 && !frame.last.failed && response && response.stats) {
      // Some adapters expose additional counters only in their normalized stats.
      // A prompt with several transport attempts cannot safely attribute those stats to a row.
      var finalUsage = {}
      MiniAWebCallFlow.usage(finalUsage, response.stats)
      this.updateUsage(frame.last, finalUsage, true)
    } else if (!frame.requests) {
      var row = content || this.begin("llm", role, input, "content", start)
      var usage = {}
      MiniAWebCallFlow.usage(usage, response && response.stats)
      var value = isMap(response) && Object.prototype.hasOwnProperty.call(response, "response") ? response.response : response
      this.finish(row, value, usage, failed || !!(value && value.error))
    }
  }
}
