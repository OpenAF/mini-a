// Include the provider's safe OAuth error identifier without exposing token responses.
function mcpConnectionError(error) {
  var message = String(error.message)
  if (isString(error.oauthError) && /^[a-zA-Z0-9_]+$/.test(error.oauthError)) {
    message += " (OAuth: " + error.oauthError + ")"
  }
  return message
}

// Read advertised scopes without starting login or requesting protected tools.
function discoverMCPScopes(url) {
  var uri = new java.net.URI(url)
  if (String(uri.getScheme()) != "https") throw new Error("Scope discovery requires an HTTPS server URL.")
  var origin = String(new java.net.URI(uri.getScheme(), null, uri.getHost(), uri.getPort(), null, null, null))
  var path = String(uri.getPath() || "").replace(/\/$/, "")
  var urls = [origin + "/.well-known/oauth-protected-resource" + path]
  if (path != "") urls.push(origin + "/.well-known/oauth-protected-resource")
  for (var i = 0; i < urls.length; i++) {
    var metadata = $rest({ timeout: 10000 }).get(urls[i])
    if (!isMap(metadata) || !isArray(metadata.scopes_supported)) continue
    var scopes = metadata.scopes_supported.filter(function(scope) {
      return isString(scope) && scope.length > 0 && !/\s/.test(scope)
    })
    return scopes.filter(function(scope, index) { return scopes.indexOf(scope) == index }).sort()
  }
  return []
}

// Connect with protocol negotiation. The handler is registered before initialize so elicitation is advertised.
function connectMCP(config, sessionOptions, factory) {
  var raw = clone(config)
  var external = ["dummy", "ojob"].indexOf(__miniAMcpType(config)) < 0
  var opts = external ? merge({ protocolVersion: "auto", tasks: true }, config) : config
  var startTime = now()
  var client = isFunction(factory) ? factory(opts) : $mcp(opts)
  var registered = false
  if (isFunction(client.onElicitationRequest)) {
    client.onElicitationRequest(function(request) { return sessionOptions.onInput ? sessionOptions.onInput(request) : testerElicitationHandler(request, sessionOptions) }, { form: {}, url: {} })
    registered = true
  }
  try {
    if (sessionOptions.onClient) sessionOptions.onClient(client)
    client.initialize()
  } catch (error) {
    if (isFunction(client.destroy)) client.destroy()
    throw error
  }
  client.__miniATesterPrompt = registered
  if (sessionOptions.showtimeelapsed) printElapsedTime(startTime, "Initialize MCP connection")
  return { client: client, config: opts, raw: raw }
}

// Describe one feature given whether the runtime and the server support it.
function describeMCPFeature(runtimeOk, serverOk, fnName) {
  if (runtimeOk && serverOk) return "available"
  if (!runtimeOk && serverOk) return "advertised by the server, but this OpenAF runtime lacks " + fnName
  if (runtimeOk && !serverOk) return "not advertised by the server"
  return "unavailable (runtime lacks " + fnName + " and the server does not advertise it)"
}

// Build one row per feature with its negotiated state.
function mcpFeatureRows(client) {
  var summary = __miniAMcpFeatureSummary(client, { prompt: client.__miniATesterPrompt === true })
  var version = summary.version
  var elicitation
  if (!summary.elicitation.runtime) elicitation = "unavailable (runtime lacks onElicitationRequest)"
  else if (version < "2025-06-18") elicitation = "not supported by protocol version " + (version || "(unknown)")
  else elicitation = version >= "2025-11-25" ? "form and URL" : "form"
  return {
    version: version,
    server: summary.server,
    rows: [
      { feature: "tasks", state: describeMCPFeature(summary.tasks.runtime, summary.tasks.server, "getTask") },
      { feature: "elicitation", state: elicitation },
      { feature: "skills", state: describeMCPFeature(summary.skills.runtime, summary.skills.server, "listSkills") },
      { feature: "resources", state: describeMCPFeature(summary.resources.runtime, summary.resources.server, "listResources") },
      { feature: "prompts", state: describeMCPFeature(summary.prompts.runtime, summary.prompts.server, "listPrompts") },
      { feature: "tools", state: describeMCPFeature(summary.tools.runtime, summary.tools.server, "listTools") }
    ]
  }
}

// Verify every file of one skill against its manifest digests and sizes.
function verifyMCPSkill(client, entry) {
  var report = { name: isMap(entry.frontmatter) ? entry.frontmatter.name : "", uri: entry.uri, ok: true, files: 0, failures: [] }
  var verified
  try {
    verified = __miniAMcpVerifySkillManifest(entry)
  } catch(e) {
    report.ok = false
    report.failures.push("manifest: " + e.message)
    return report
  }
  Object.keys(verified.files).forEach(function(uri) {
    report.files++
    try {
      var response = client.readResource(uri)
      var resource = isMap(response) && isArray(response.contents) && response.contents.length === 1 ? response.contents[0] : __
      var text = __miniAMcpVerifySkillResource(verified.files[uri], resource, uri)
      if (uri === entry.uri) __miniAMcpCheckSkillFrontmatter(entry, report.name, text)
    } catch(e) {
      report.ok = false
      report.failures.push(uri + ": " + e.message)
    }
  })
  return report
}

// Follow a task handle until it reaches a terminal state, answering any input it requests.
function pollMCPTask(client, handle, sessionOptions) {
  var report = sessionOptions.onMessage || print
  if (!isFunction(client.getTask)) {
    report(ansiColor("FG(196)", "!! This OpenAF runtime cannot follow tasks (no getTask). Handle: ") + af.toCSLON(handle))
    return handle
  }
  var taskId = handle.taskId
  if (sessionOptions.onTask) sessionOptions.onTask(taskId)
  var next = handle
  var status
  var expires = Infinity
  var failures = 0
  var sent = {}
  report(ansiColor("FG(248)", "⏳ Task " + taskId + " started"))
  while (true) {
    if (sessionOptions.stopped && sessionOptions.stopped()) throw new Error("Run ended")
    if (now() >= expires) return __miniAMcpFailure("MCP task expired before a terminal result was available.")
    if (isUnDef(next) || next.resultType === "task" && next.status !== "working") {
      try {
        next = client.getTask(taskId)
      } catch(e) {
        if (++failures >= 3) return __miniAMcpFailure("MCP task could not be reached: " + __miniAMcpLabel(e.message))
        sleep(250 * failures)
        continue
      }
      failures = 0
    }
    if (!isMap(next) || next.taskId !== taskId) return __miniAMcpFailure("MCP task returned an invalid status or is inaccessible.")
    if (isNumber(next.ttlMs) && next.ttlMs >= 0) expires = now() + next.ttlMs
    if (next.status !== status) {
      status = next.status
      report(ansiColor("FG(248)", "   status: ") + status + (next.statusMessage ? " · " + __miniAMcpLabel(next.statusMessage) : ""))
    }
    if (sessionOptions.onStatus) sessionOptions.onStatus(status)
    if (status === "completed" && isMap(next.result)) return next.result
    if (status === "failed") return __miniAMcpFailure("MCP task failed" + (isMap(next.error) && isNumber(next.error.code) ? " (code " + next.error.code + ")" : "") + ".")
    if (status === "cancelled") return __miniAMcpFailure("MCP task was cancelled.")
    if (status !== "working" && status !== "input_required") return __miniAMcpFailure("MCP task returned an unsupported status: " + status)
    if (status === "input_required" && isMap(next.inputRequests)) {
      var responses = {}
      Object.keys(next.inputRequests).forEach(function(key) {
        if (sent[key]) return
        var request = next.inputRequests[key]
        responses[key] = isMap(request) && request.method === "elicitation/create" ? (sessionOptions.onInput ? sessionOptions.onInput(request.params) : testerElicitationHandler(request.params, sessionOptions)) : { action: "cancel" }
        sent[key] = true
      })
      if (Object.keys(responses).length > 0) {
        if (isFunction(client.updateTask)) {
          try { client.updateTask(taskId, responses) } catch(e) { report(ansiColor("FG(196)", "!! Task input update failed: " + __miniAMcpLabel(e.message))) }
        } else report(ansiColor("FG(196)", "!! This runtime lacks updateTask; the task input could not be sent."))
      }
    }
    if (sessionOptions.taskprompt === true) {
      var step = normalizeChoiceIndex(askChoose("Task " + taskId + " is " + status + ".", ["Keep waiting", "Cancel task"]), 2)
      if (step !== 0) {
        if (isFunction(client.cancelTask)) {
          try { client.cancelTask(taskId); report("🛑 Cancellation requested.") } catch(e) { report(ansiColor("FG(196)", "!! Cancel failed: " + __miniAMcpLabel(e.message))) }
        } else report(ansiColor("FG(196)", "!! This runtime lacks cancelTask."))
        if (step < 0 || step === 1) { next = __; sleep(250); continue }
      }
    }
    var interval = isNumber(next.pollIntervalMs) && next.pollIntervalMs > 0 ? next.pollIntervalMs : 1000
    if (sessionOptions.taskpollms > 0) interval = sessionOptions.taskpollms
    var until = Math.min(now() + interval, expires)
    while (now() < until) {
      if (sessionOptions.stopped && sessionOptions.stopped()) throw new Error("Run ended")
      sleep(Math.min(until - now(), sessionOptions.stopped ? 500 : interval))
    }
    next = __
  }
}

// Continue input_required results and follow task handles after a tool call.
function resolveMCPResult(client, tool, params, result, sessionOptions) {
  var report = sessionOptions.onMessage || print
  var rounds = 0
  while (isMap(result) && result.resultType === "input_required") {
    if (++rounds > 16) return __miniAMcpFailure("Server kept requesting input after 16 rounds.")
    if (!isFunction(client.continueRequest)) {
      report(ansiColor("FG(196)", "!! The server needs input but this runtime lacks continueRequest."))
      return result
    }
    report(ansiColor("FG(248)", "↪ Server requested input (round " + rounds + ")"))
    try {
      result = client.continueRequest("tools/call", { name: tool.name, arguments: params }, result)
    } catch(e) {
      return __miniAMcpFailure("Continuation failed: " + __miniAMcpLabel(e.message))
    }
  }
  if (isMap(result) && result.resultType === "task") result = pollMCPTask(client, result, sessionOptions)
  return result
}

