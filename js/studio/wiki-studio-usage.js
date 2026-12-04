// Resolve dependencies from this package when loaded by a Studio child process.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/studio/wiki-studio-common.js"))
var WikiStudioUsage = function(home, runId) {
  this.home = home
  this.runId = runId
  this.path = home + "/token-usage.json"
}

if (!global.__wikiStudioUsageLock) global.__wikiStudioUsageLock = new java.util.concurrent.locks.ReentrantLock()

// Serialize short updates across provider threads, job workers and wiki test servers.
WikiStudioUsage.prototype.update = function(fn) {
  var path = this.home + "/locks/token-usage", file, lease
  global.__wikiStudioUsageLock.lock()
  try {
    WikiStudio.noLinks(path)
    file = new java.io.RandomAccessFile(path, "rw")
    lease = file.getChannel().lock()
    fn()
  } finally {
    try {
      if (lease) lease.release()
    } finally {
      try {
        if (file) file.close()
      } finally {
        global.__wikiStudioUsageLock.unlock()
      }
    }
  }
}

// Initialize after acquiring the Studio home lease. Older children may still finish.
WikiStudioUsage.prototype.reset = function() {
  var self = this
  this.update(function() {
    WikiStudio.atomic(self.path, { runId: self.runId, startedAt: WikiStudio.now(), models: [] })
  })
}

// Atomic replacement lets readers see one complete snapshot without taking a write lock.
WikiStudioUsage.prototype.snapshot = function() {
  var state = WikiStudio.json(this.path)
  return { startedAt: state.startedAt, models: state.models }
}

// Prefer normalized OpenAF fields, with raw usage for adapters that only expose it.
WikiStudioUsage.counts = function(stats, raw) {
  var tokens = stats.tokens || {}
  var usage = stats.usage || raw.usage || raw.usageMetadata || stats
  var details = usage.input_tokens_details || usage.prompt_tokens_details || {}
  var count = function(values) {
    var found = values.find(function(value) { return Number.isSafeInteger(value) && value >= 0 })
    return isDef(found) ? found : null
  }
  return {
    input: count([tokens.prompt, tokens.input, usage.input_tokens, usage.prompt_tokens, usage.promptTokenCount, raw.prompt_eval_count]),
    output: count([tokens.completion, tokens.output, usage.output_tokens, usage.completion_tokens, usage.candidatesTokenCount, raw.eval_count]),
    cached: count([tokens.cacheRead, tokens.cached, usage.cache_read_input_tokens, details.cached_tokens, usage.cachedContentTokenCount])
  }
}

// Commit each completed call once at the provider boundary. Job event replay never writes usage.
WikiStudioUsage.prototype.record = function(provider, model, counts) {
  if (!Object.keys(counts).some(function(key) { return counts[key] !== null })) return
  var self = this
  this.update(function() {
    var state = WikiStudio.json(self.path)
    if (!state || state.runId !== self.runId) return
    var row = state.models.find(function(item) { return item.provider === provider && item.model === model })
    if (!row) {
      row = { provider: provider, model: model, input: null, output: null, cached: null }
      state.models.push(row)
    }
    Object.keys(counts).forEach(function(key) {
      if (counts[key] !== null) row[key] = (row[key] || 0) + counts[key]
    })
    WikiStudio.atomic(self.path, state)
  })
}

// Propagate the run identity through trusted child environments only.
WikiStudioUsage.prototype.attach = function(builder) {
  builder.environment().put("MINI_A_STUDIO_USAGE_HOME", this.home)
  builder.environment().put("MINI_A_STUDIO_USAGE_RUN", this.runId)
}

// Observe provider methods below the OpenAF wrappers, including custom providers.
// Count the outer operation once when an adapter calls its own raw method.
WikiStudioUsage.prototype.install = function() {
  global.__wikiStudioUsage = this
  ow.loadAI()
  var Gpt = ow.ai.gpt
  if (Gpt.__studioUsage) return
  var methods = {
    prompt: 1, rawPrompt: 1, promptStream: 1, rawPromptStream: 1,
    promptImage: 4, promptImgGen: 1, getEmbeddings: 2,
    rawDecide: -1, rawStructuredPrompt: -1
  }

  // Preserve the constructor and prototype behavior for every Studio model caller.
  var MeteredGpt = function(type, options) {
    Gpt.apply(this, arguments)
    var client = this, adapter = client.model, sink = global.__wikiStudioUsage
    if (!sink) return
    var nested = new java.lang.ThreadLocal()
    var lastStats = function() {
      try { return isFunction(adapter.getLastStats) ? adapter.getLastStats() : __ }
      catch (ignored) { return __ }
    }
    Object.keys(methods).forEach(function(method) {
      var invoke = adapter[method]
      if (!isFunction(invoke)) return
      adapter[method] = function() {
        if (nested.get() !== null) return invoke.apply(this, arguments)
        var before = lastStats(), result, error
        nested.set(java.lang.Boolean.TRUE)
        try {
          result = invoke.apply(this, arguments)
          return result
        } catch (failure) {
          error = failure
          throw failure
        } finally {
          nested.remove()
          try {
            var after = lastStats()
            var report = (result && result.stats) || (error && error.stats)
            if (!report && before !== after) report = after
            var raw = (result && result.raw) || result || {}
            var index = methods[method]
            var requested = index < 0 ? (arguments[0] || {}).model : arguments[index]
            var model = (report && report.model) || raw.model || raw.modelVersion || requested || client.getModelName()
            var label = isString(model) && model.length > 0 ? WikiStudio.redact(model).substring(0, 512) : "Unknown model"
            sink.record(type, label, WikiStudioUsage.counts(report || {}, raw))
          } catch (ignoredUsageError) {
            logWarn("Wiki Studio could not record model token usage")
          }
        }
      }
    })
  }
  MeteredGpt.prototype = Gpt.prototype
  Object.keys(Gpt).forEach(function(key) { MeteredGpt[key] = Gpt[key] })
  MeteredGpt.__studioUsage = true
  ow.ai.gpt = MeteredGpt
}

// Worker and wiki test processes inherit a run identity from the Studio launcher.
WikiStudioUsage.installFromEnvironment = function() {
  var home = getEnv("MINI_A_STUDIO_USAGE_HOME"), runId = getEnv("MINI_A_STUDIO_USAGE_RUN")
  if (isString(home) && isString(runId)) new WikiStudioUsage(home, runId).install()
}
