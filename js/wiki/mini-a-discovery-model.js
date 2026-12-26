// Resolve host-owned models for Discovery. Neither the profile nor the planner supplies a provider configuration.
loadLib(__miniAPath("js/core/mini-a-common.js"))

var MiniADiscoveryModel = (function() {
  // Avoid propagating provider errors, which can include credentials or prompt data.
  function check(condition, code) {
    if (!condition) throw { discoveryCode: code }
  }

  // Match Mini-A's inline JSON/SLON and encrypted model aliases.
  function resolve(options, role) {
    var variable = role === "lc" ? "OAF_LC_MODEL" : "OAF_MODEL"
    var raw = (role === "lc" ? options.modellc : options.model) || getEnv(variable)
    if (!raw) return
    var config = __miniAParseModelConfig(raw)
    if (!config) config = __miniAParseModelConfig(raw, $sec("mini-a", "models", __, options.secpass))
    check(isMap(config), "invalid_model")
    config = clone(config)
    var type = config.type
    // Bedrock reads its deployment and generation settings from options.
    var provider = config
    if (type === "bedrock") {
      if (isUnDef(config.options)) config.options = {}
      provider = config.options
      check(isMap(provider), "invalid_model")
      if (isUnDef(provider.model)) provider.model = config.model
      if (isUnDef(provider.region)) provider.region = config.region
    }
    var name = provider.model
    check(isString(name) && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,191}$/.test(name), "invalid_model")
    var defaults = { openai: "https://api.openai.com", gemini: "https://generativelanguage.googleapis.com",
      anthropic: "https://api.anthropic.com" }
    var bedrock = type === "bedrock" && /anthropic\.|claude/.test(name)
    check(["openai", "ollama", "gemini", "anthropic"].includes(type) || bedrock, "unsupported_model")
    var endpoint = config.url || defaults[type]
    if (bedrock && !endpoint && provider.region) endpoint = "https://bedrock-runtime." + provider.region + ".amazonaws.com"
    var uri = new java.net.URI(String(endpoint))
    check(uri.getHost() !== null && ["https", "http"].includes(String(uri.getScheme())), "invalid_model")
    var origin = String(uri.getScheme()) + "://" + String(uri.getHost()) + (uri.getPort() < 0 ? "" : ":" + uri.getPort())

    // Use Mini-A Eval's USD per million rates. Unknown billing must never appear as free.
    var prices = options.pricing
    if (isString(prices)) prices = af.fromJSSLON(prices)
    var price = isMap(prices) && prices[type + "/" + name] || config.pricing
    var pricing
    if (isDef(price)) {
      check(isMap(price) && [price.input_per_million, price.output_per_million].every(n =>
        isNumber(n) && isFinite(n) && n >= 0 && n <= 1000000), "invalid_pricing")
      pricing = { input_per_million: price.input_per_million, output_per_million: price.output_per_million }
    }
    delete config.pricing

    // A changed deployment, authentication context or rate requires new consent even when labels match.
    var recipient = sha256(__miniAMcpStable([variable, config, origin, pricing || null]))
    var label = variable + " · " + type + "/" + name + " · " + origin
    var descriptor = { role: role, model: name, label: label, recipient: recipient, pricing: pricing }
    return { descriptor: descriptor, config: config, origin: origin }
  }

  // Enforce an output cap on the provider request while retaining stricter configured limits.
  function bounded(config, outputTokens) {
    var provider = config.type === "bedrock" ? config.options : config
    var p = isDef(provider.params) ? provider.params : {}
    check(isMap(p), "invalid_model")
    provider.params = p

    // Converse can override max_tokens with either of these aliases.
    if (config.type === "bedrock") {
      var inference = p.inferenceConfig
      var limits = [config.params?.max_tokens, p.max_output_tokens, inference?.maxTokens]
      limits.forEach(function(limit) {
        if (Number.isInteger(limit) && limit > 0) outputTokens = Math.min(outputTokens, limit)
      })
      delete p.max_output_tokens
      if (isMap(inference)) delete inference.maxTokens
    }
    var target = p
    var key = "max_tokens"
    if (config.type === "ollama") key = "num_predict"
    if (config.type === "gemini") {
      target = p.generationConfig = p.generationConfig || {}
      key = "maxOutputTokens"
    }
    if (config.type === "openai") {
      if (config.promptTransport === "responses" || isDef(p.max_output_tokens)) key = "max_output_tokens"
      else if (isDef(p.max_completion_tokens) || !isDef(p.max_tokens) && /^https:\/\/api\.openai\.com(\/|$)/.test(config.url || "https://api.openai.com")) key = "max_completion_tokens"
      ;["max_output_tokens", "max_completion_tokens", "max_tokens"].forEach(function(k) {
        if (Number.isInteger(p[k]) && p[k] > 0) outputTokens = Math.min(outputTokens, p[k])
        delete p[k]
      })
    }
    check(isMap(target), "invalid_model")
    target[key] = Number.isInteger(target[key]) && target[key] > 0 ? Math.min(target[key], outputTokens) : outputTokens
    return target[key]
  }

  // Use one isolated inference turn. Discovery alone may dispatch a tool after validating the result.
  function complete(cfg, model, body, deadline, meter) {
    var resolved = resolve(cfg.discoveryOptions && cfg.discoveryOptions() || {}, model.role)
    check(resolved && resolved.descriptor.recipient === model.recipient, "wiki_model_consent_required")
    var config = resolved.config
    var cap = bounded(config, model.outputTokens)
    var settings = [config, config.params]
    if (config.type === "bedrock") settings.push(config.options, config.options.params)
    settings.filter(isMap).forEach(function(params) {
      ;["tools", "tool_choice", "functions", "function_call", "messages", "input", "instructions", "system",
        "previous_response_id", "conversation", "stream", "debug", "debugCh", "mcp", "n", "best_of"].forEach(k => delete params[k])
    })
    if (isMap(config.params)) delete config.params.model
    if (config.type === "bedrock") delete config.options.params.model
    if (config.type === "gemini") config.params.generationConfig.candidateCount = 1
    var noJson = getEnv(model.role === "lc" ? "OAF_MINI_A_LCNOJSONPROMPT" : "OAF_MINI_A_NOJSONPROMPT")
    var plain = isDef(noJson) ? toBoolean(noJson) : config.type === "gemini"
    var result
    var remaining = deadline - now()
    check(remaining > 0, "deadline")
    config.timeout = Math.min(remaining, config.timeout > 0 ? config.timeout : remaining)
    meter.requests++
    meter.sent = af.fromString2Bytes(JSON.stringify(body.messages)).length
    var done = $tb(function() {
      __miniAEnsureModelProvider(config)
      var client = $llm(config)
      client.sysPrompt(body.messages[0].content)
      if (now() >= deadline) return
      var prompt = body.messages[1].content
      result = plain ? client.promptWithStats(prompt) : client.promptJSONWithStats(prompt)
    }).timeout(remaining).exec()
    check(done === true && now() <= deadline, "deadline")
    // Ollama can return an error envelope without counters or HTTP status.
    // Reducing the batch will not cure a quota failure. Stop without
    // disclosing the error body or treating a generated answer as a limit.
    if (config.type === "ollama" && !isDef(result?.stats?.tokens) && isString(result?.response?.error) &&
        /\b(?:429|too many requests|rate[-_ ]?limit(?:ed|ing)?|usage limit|quota (?:has been )?exceeded)\b/i.test(result.response.error)) {
      check(false, "provider_limited")
    }
    check(result && isMap(result.stats), "model_usage_required")
    var usage = __miniAReportedUsage(result.stats, true)
    check(Number.isInteger(usage.input) && usage.input > 0 && Number.isInteger(usage.output) && usage.output > 0 &&
      usage.total === usage.input + usage.output, "model_usage_required")
    meter.inputTokens = usage.input
    meter.outputTokens = usage.output
    check(usage.input <= model.inputTokens && usage.output <= cap, "model_usage_exceeded")
    var content = isString(result.response) ? __miniACleanCodeBlocks(result.response) : JSON.stringify(result.response)
    check(isString(content) && content.length <= 16384, "invalid_decision")
    meter.received = af.fromString2Bytes(content).length
    return { content: content, input: usage.input, output: usage.output, outputLimit: cap }
  }

  // Round reservations up to whole microdollars so fractional prices cannot exceed the configured ceiling.
  function cost(pricing, input, output) {
    if (!pricing) return
    return Math.ceil(input * pricing.input_per_million + output * pricing.output_per_million)
  }

  return { resolve: resolve, complete: complete, cost: cost }
})()
