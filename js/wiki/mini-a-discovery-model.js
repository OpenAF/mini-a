// Resolve host-owned models for Discovery. Neither the profile nor the planner supplies a provider configuration.
loadLib(__miniAPath("js/core/mini-a-common.js"))

var MiniADiscoveryModel = (function() {
  // Avoid propagating provider errors, which can include credentials or prompt data.
  function check(condition, code) {
    if (!condition) throw { discoveryCode: code }
  }

  // These adapters ignore top-level settings other than the type and timeout.
  function nested(type) {
    return type === "bedrock" || type === "ghcopilot"
  }

  // OpenAF sends base OpenAI Responses models on Bedrock to the Mantle host instead of the runtime.
  function bedrockOrigin(options) {
    var responses = options.api === "responses" ||
      (isUnDef(options.api) || options.api === "auto") && /(^|\.)openai\.gpt-(?!oss)/.test(options.model)
    if (responses && !/^(global|us|eu|apac)\./i.test(options.model)) return "https://bedrock-mantle." + options.region + ".api.aws"
    return "https://bedrock-runtime." + options.region + ".amazonaws.com"
  }

  // The Copilot runtime chooses the service host unless the operator supplies a running server.
  function copilotOrigin(options) {
    var url = options.cliUrl
    if (!isString(url)) return "https://api.githubcopilot.com"
    if (/^\d+$/.test(url)) url = "localhost:" + url
    return url.indexOf("://") < 0 ? "http://" + url : url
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
    // Bedrock and Copilot read their deployment and generation settings from options.
    var provider = config
    if (nested(type)) {
      if (isUnDef(config.options)) config.options = {}
      provider = config.options
      check(isMap(provider), "invalid_model")
      if (isUnDef(provider.model)) provider.model = config.model
    }
    if (type === "bedrock") {
      // Pin the adapter's default so consent and network policy name the region actually used.
      if (isUnDef(provider.region)) provider.region = config.region || "us-east-1"
    }
    var name = provider.model
    check(isString(name) && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,191}$/.test(name), "invalid_model")
    var defaults = { openai: "https://api.openai.com", gemini: "https://generativelanguage.googleapis.com",
      anthropic: "https://api.anthropic.com" }
    check(["openai", "ollama", "gemini", "anthropic", "bedrock", "ghcopilot"].includes(type), "unsupported_model")
    // An opaque application profile hides the model family, so only Converse has a known output limit field.
    if (type === "bedrock" && /application-inference-profile\//.test(name)) check(provider.api === "converse", "unsupported_model")
    var endpoint = config.url || defaults[type]
    if (type === "bedrock" && !endpoint) endpoint = bedrockOrigin(provider)
    if (type === "ghcopilot") endpoint = copilotOrigin(provider)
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
    // Copilot has no request output limit, so a dollar reservation could not be honoured.
    if (type === "ghcopilot") pricing = __

    // A changed deployment, authentication context or rate requires new consent even when labels match.
    var recipient = sha256(__miniAMcpStable([variable, config, origin, pricing || null]))
    var label = variable + " · " + type + "/" + name + " · " + origin
    if (type === "ghcopilot") label += " · output limit checked after each reply"
    var descriptor = { role: role, model: name, label: label, recipient: recipient, pricing: pricing }
    return { descriptor: descriptor, config: config, origin: origin }
  }

  // Enforce an output cap on the provider request while retaining stricter configured limits.
  function bounded(config, outputTokens) {
    var provider = nested(config.type) ? config.options : config
    var p = isDef(provider.params) ? provider.params : {}
    check(isMap(p), "invalid_model")
    provider.params = p
    // Copilot ignores request parameters. complete() rejects an oversized reply from its reported usage.
    if (config.type === "ghcopilot") return outputTokens

    var target = p
    var key = "max_tokens"

    // Keep the lowest limit from any spelling, then send only the field this model family reads.
    if (config.type === "bedrock") {
      var fields = [[config.params, "max_tokens"], [p, "max_tokens"], [p, "max_output_tokens"], [p, "max_completion_tokens"],
        [p, "max_gen_len"], [p.inferenceConfig, "maxTokens"], [p.inferenceConfig, "max_new_tokens"],
        [p.textGenerationConfig, "maxTokenCount"]]
      fields.forEach(function(field) {
        if (!isMap(field[0])) return
        var limit = field[0][field[1]]
        if (Number.isInteger(limit) && limit > 0) outputTokens = Math.min(outputTokens, limit)
        delete field[0][field[1]]
      })
      var api = provider.api
      var name = provider.model
      if (api !== "converse") {
        if (/amazon\.nova-/.test(name)) {
          target = p.inferenceConfig = p.inferenceConfig || {}
          key = "maxTokens"
        } else if (/amazon\.titan-/.test(name)) {
          target = p.textGenerationConfig = p.textGenerationConfig || {}
          key = "maxTokenCount"
        } else if (api !== "auto" && /meta\.llama/.test(name)) key = "max_gen_len"
        else if (api !== "auto" && /openai\./.test(name)) key = "max_completion_tokens"
      }
    }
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

  // Copilot is an agent runtime. Remove its tools, skills and repository instructions before sending evidence.
  function isolateCopilot(config) {
    var options = config.options
    ;["availableTools", "excludedTools", "skillDirectories", "mode", "agentMode", "cwd"].forEach(k => delete options[k])
    options.excludeAllExistingTools = true
    options.timeout = config.timeout
    if (isString(options.cliUrl)) return
    options.cwd = String(java.nio.file.Files.createTempDirectory("mini-a-discovery-").toFile().getCanonicalPath())
    return options.cwd
  }

  // Tell a prompt the model cannot hold from an outage. Quota errors also mention tokens and limits.
  function contextOverflow(error) {
    var text = String(error)
    try {
      text += " " + JSON.stringify(error)
    } catch (ignored) {}
    if (/\b429\b|too many requests|rate[-_ ]?limit|quota|per (?:minute|hour|day)/i.test(text)) return false
    return new RegExp(["context[-_ ]?(?:length|window|size)", "max(?:imum)? context", "(?:prompt|input) (?:is )?too long",
      "exceeds the maximum number of (?:input )?tokens"].join("|"), "i").test(text)
  }

  // Use one isolated inference turn. Discovery alone may dispatch a tool after validating the result.
  function complete(cfg, model, body, deadline, meter) {
    var resolved = resolve(cfg.discoveryOptions && cfg.discoveryOptions() || {}, model.role)
    check(resolved && resolved.descriptor.recipient === model.recipient, "wiki_model_consent_required")
    var config = resolved.config
    var cap = bounded(config, model.outputTokens)
    var settings = [config, config.params]
    if (nested(config.type)) settings.push(config.options, config.options.params)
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
    var client
    var workspace = config.type === "ghcopilot" ? isolateCopilot(config) : __
    var done
    try {
      done = $tb(function() {
        __miniAEnsureModelProvider(config)
        client = $llm(config)
        client.sysPrompt(body.messages[0].content)
        if (now() >= deadline) return
        var prompt = body.messages[1].content
        result = plain ? client.promptWithStats(prompt) : client.promptJSONWithStats(prompt)
      }).timeout(remaining).exec()
    } catch (e) {
      check(!contextOverflow(e), "model_context_limit")
      throw e
    } finally {
      // Each call starts its own Copilot process. Never leave it running after a reply or timeout.
      if (config.type === "ghcopilot") {
        try { if (isDef(client)) client.getGPT().model.close() } catch(ignored) {}
        if (isDef(workspace)) io.rm(workspace)
      }
    }
    check(done === true && now() <= deadline, "deadline")
    // Ollama can return an error envelope without counters or HTTP status.
    // Reducing the batch will not cure a quota failure. Stop without
    // disclosing the error body or treating a generated answer as a limit.
    if (config.type === "ollama" && !isDef(result?.stats?.tokens) && isString(result?.response?.error) &&
        /\b(?:429|too many requests|rate[-_ ]?limit(?:ed|ing)?|usage limit|quota (?:has been )?exceeded)\b/i.test(result.response.error)) {
      check(false, "provider_limited")
    }
    if (!isDef(result?.stats?.tokens) && isDef(result?.response?.error)) {
      check(!contextOverflow(result.response.error), "model_context_limit")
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
