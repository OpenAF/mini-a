// Standalone browser tester. Only the operator's launch catalog can start local processes.
loadLib(__miniAPath("js/core/mini-a-common.js"))
loadLib(__miniAPath("js/core/mini-a-launcher.js"))
loadLib(__miniAPath("js/core/mini-a-mcp-helpers.js"))
loadLib(__miniAPath("js/session/mini-a-mcp-client.js"))
loadLib(__miniAPath("js/studio/wiki-studio-config.js"))
loadLib(__miniAPath("js/studio/wiki-studio-api.js"))
loadLib(__miniAPath("js/studio/wiki-studio-mcp.js"))
loadLib(__miniAPath("js/web/mini-a-mcp-context.js"))

// The same listener, request limits, host/origin and bearer checks protect both studios.
function MiniAMcpWeb(args, base) {
  var c = wikiStudioListener(args, "MCP Tester", "MCPTEST_TOKEN")
  c.title = "MCP Tester"
  c.instance = WikiStudio.id()
  c.historyScope = String(sha256("mini-a-mcptest-history-v1:" + c.token))
  c.base = base
  c.graphNonce = WikiStudio.id()
  c.maxBodyBytes = 8 * 1024 * 1024
  // Reserve room for run metadata when delivering a captured response to the browser.
  var limit = isDef(args.mcptestmaxresultmib) ? args.mcptestmaxresultmib : 6
  var mib = 1024 * 1024
  WikiStudio.assert(/^\d+$/.test(String(limit)) && Number.isSafeInteger((Number(limit) + 2) * mib),
    400, "invalid_result_limit", "mcptestmaxresultmib must be a non-negative whole number of MiB")
  c.maxResultMiB = Number(limit)
  c.responseLimits = { "/api/v1/tester/state": c.maxResultMiB === 0 ? Infinity : Math.max(8, c.maxResultMiB + 2) * mib }

  c.allowRemoteMcp = true
  c.openBrowser = String(args.openbrowser) !== "false"
  c.mcpOptions = args
  this.mcpJobLock = MiniAIngestAdapter.mcpJobLock
  this.config = c
  __miniALoadLibraries(MiniALauncher.applyLibEnvDefault(args).libs)
  var assets = {
    "/": ["../mcptest/index.html", "text/html"],
    "/studio.css": ["studio.css", "text/css"],
    "/theme.js": ["studio-theme.js", "text/javascript"],
    "/advanced.css": ["../advanced.css", "text/css"],
    "/diagram-preview.css": ["../diagram-preview.css", "text/css"],
    "/diagram-preview.js": ["../diagram-preview.js", "text/javascript"],
    "/pane-dock.js": ["../pane-dock.js", "text/javascript"],
    "/result-actions.js": ["../result-actions.js", "text/javascript"],
    "/result-actions.css": ["../result-actions.css", "text/css"],
    "/slon.js": ["../slon.js", "text/javascript"],
    "/js/highlight.js": ["js/highlight.js", "text/javascript", 1],
    "/css/github-gist.css": ["css/github-gist.css", "text/css", 1],
    "/data-editor.js": ["../data-editor.js", "text/javascript"],
    "/mcp-arguments.js": ["../mcp-arguments.js", "text/javascript"],
    "/workspace-views.js": ["../workspace-views.js", "text/javascript"],
    "/tester.js": ["../mcptest/tester.js", "text/javascript"],
    "/call-views.js": ["../call-views.js", "text/javascript"],
    "/call-views.css": ["../call-views.css", "text/css"],
    "/context.js": ["../mcptest/context.js", "text/javascript"],
    "/views.js": ["../mcptest/views.js", "text/javascript"],
    "/tester.css": ["../mcptest/tester.css", "text/css"],
    "/js/chart.js": ["js/chart.js", "text/javascript", 1],
    "/js/openafsigil.js": ["js/openafsigil.js", "text/javascript", 1],
    "/js/njsmap.js": ["js/njsmap.js", "text/javascript", 1],
    "/css/nJSMap.css": ["css/nJSMap.css", "text/css", 1]
  }
  var mermaid = getOPackPath("Mermaid")
  if (mermaid && io.fileExists(mermaid + "/lib/mermaid.min.js")) assets["/mermaid.js"] = [mermaid + "/lib/mermaid.min.js", "text/javascript", 2]
  c.assets = assets
  this.sessions = new java.util.concurrent.ConcurrentHashMap()
  this.lock = new java.util.concurrent.locks.ReentrantLock()
  this.pool = java.util.concurrent.Executors.newFixedThreadPool(8)
  this.timer = java.util.concurrent.Executors.newSingleThreadScheduledExecutor()
}

MiniAMcpWeb.prototype.auth = WikiStudioServer.prototype.auth
MiniAMcpWeb.prototype.openBrowser = WikiStudioServer.prototype.openBrowser
MiniAMcpWeb.prototype.handle = WikiStudioServer.prototype.handle

// The tester keeps its activity in bounded session memory.
MiniAMcpWeb.prototype.audit = function() {}

// Reuse Studio's trusted launch catalog and its embedded-job lock.
MiniAMcpWeb.prototype.startMcpSources = WikiStudioServer.prototype.startMcpSources
MiniAMcpWeb.prototype.start = function() {
  var self = this
  WikiStudioServer.prototype.start.call(this)
  this.timer.scheduleWithFixedDelay(function() {
    self.sessions.values().toArray().forEach(function(session) {
      if (now() - session.touched > 30 * 60 * 1000) self.closeSession(session)
    })
  }, 1, 1, java.util.concurrent.TimeUnit.MINUTES)
}

// Enforce the UTF-8 capture limit and spool large browser results without a second full-size byte array.
function mcpWebPrepareResult(value, maxBytes, stream) {
  var json = JSON.stringify(value)
  if (maxBytes > 0 && json.length > maxBytes) return { omitted: true }
  if (!stream || json.length < 1024 * 1024) {
    var size = WikiStudio.bytes(json).length
    if (maxBytes > 0 && size > maxBytes) return { omitted: true }
    if (!stream || size < 1024 * 1024) return {}
  }

  var files = java.nio.file.Files
  var modes = java.nio.file.StandardOpenOption
  var path = files.createTempFile("mini-a-mcptest-", ".json")
  var channel
  try {
    channel = java.nio.channels.FileChannel.open(path, modes.READ, modes.WRITE, modes.DELETE_ON_CLOSE)
    var offset = 0
    while (offset < json.length) {
      var end = Math.min(offset + 65536, json.length)
      if (end < json.length && /[\uD800-\uDBFF]/.test(json.charAt(end - 1))) end--
      var bytes = WikiStudio.bytes(json.slice(offset, end))
      if (maxBytes > 0 && channel.position() + bytes.length > maxBytes) {
        channel.close()
        return { omitted: true }
      }
      var buffer = java.nio.ByteBuffer.wrap(bytes)
      while (buffer.hasRemaining()) channel.write(buffer)
      offset = end
    }
    return { capture: { channel: channel, references: new java.util.concurrent.atomic.AtomicInteger(1) } }
  } catch (error) {
    if (channel) channel.close()
    files.deleteIfExists(path)
    throw error
  }
}

// A download may still be reading when the operator starts the next call or closes the tab.
function mcpWebRelease(capture) {
  if (capture && capture.references.decrementAndGet() === 0) capture.channel.close()
}

// Stream only the authenticated tab's current run, independently of status polling.
MiniAMcpWeb.prototype.streamResult = function(req, ex) {
  var s = this.sessions.get(String(req.headers["x-tester-session"] || ""))
  WikiStudio.assert(s, 410, "expired", "This tester session has expired")
  var capture = mcpWebLocked(s, function() {
    WikiStudio.assert(!s.closed && s.capture && s.run.id === req.query.id, 404, "result", "This result is no longer available")
    s.touched = now()
    s.capture.references.incrementAndGet()
    return s.capture
  })
  try {
    ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8")
    ex.getResponseHeaders().set("Content-Disposition", "attachment")
    var size = capture.channel.size()
    ex.sendResponseHeaders(200, size)
    var output = java.nio.channels.Channels.newChannel(ex.getResponseBody())
    var offset = 0
    while (offset < size) {
      var sent = capture.channel.transferTo(offset, size - offset, output)
      if (sent <= 0) throw new Error("Result transfer interrupted")
      offset += sent
    }
  } finally {
    mcpWebRelease(capture)
    ex.close()
  }
}

// Release inbound waiters and owned transports on disconnect, expiry and shutdown.
MiniAMcpWeb.prototype.closeSession = function(session) {
  if (!this.sessions.remove(session.id)) return
  var client = mcpWebLocked(session, function() {
    session.closed = true
    mcpWebRelease(session.capture)
    session.capture = null
    if (session.prompt) session.prompt.latch.countDown()
    return session.client
  })
  if (client && isFunction(client.destroy)) {
    try { client.destroy() } catch (ignore) {}
  }
}

MiniAMcpWeb.prototype.stop = function() {
  this.timer.shutdownNow()
  var self = this
  this.sessions.values().toArray().forEach(function(session) { self.closeSession(session) })
  this.pool.shutdownNow()
  WikiStudioServer.prototype.stop.call(this)
}

// Serialize short state transitions. No network request or user wait holds this lock.
function mcpWebLocked(owner, fn) {
  owner.lock.lock()
  try { return fn() } finally { owner.lock.unlock() }
}

// Keep flow labels separate from payloads and collapse consecutive identical polls.
function mcpWebEvent(session, run, name, direction) {
  mcpWebLocked(session, function() {
    var last = session.events[session.events.length - 1]
    if (name === "tasks/get" && last && last.name === name && last.run === run.id) {
      last.count++
      last.last = now()
      if (last.times.length < 500) last.times.push(last.last)
      return
    }
    session.events.push({ run: run.id, name: name, direction: direction || "request", time: now(), times: [], count: 1 })
    if (session.events.length > 500) session.events.shift()
  })
}

// Marshal one elicitation back to the browser. The callback runs on an MCP or tester worker.
function mcpWebInput(session, run, request) {
  if (!run || run.state !== "running" || !isMap(request) || session.closed) return { action: "cancel" }
  if (request.mode === "url") {
    try {
      var uri = new java.net.URI(request.url)
      if (String(uri.getScheme()).toLowerCase() !== "https" || !uri.getHost() || uri.getUserInfo() !== null) return { action: "decline" }
    } catch (invalid) { return { action: "decline" } }
  } else {
    if (request.mode && request.mode !== "form" || !isMap(request.requestedSchema) || !isMap(request.requestedSchema.properties)) return { action: "decline" }
    try { Object.keys(request.requestedSchema.properties).forEach(key => __miniAMcpField(request.requestedSchema.properties[key])) }
    catch (unsupported) { return { action: "decline" } }
  }
  var prompt = { id: WikiStudio.id(), request: request, latch: new java.util.concurrent.CountDownLatch(1) }
  var ready = mcpWebLocked(session, function() {
    if (session.closed || session.prompt || session.run !== run) return false
    session.prompt = prompt
    return true
  })
  if (!ready) return { action: "cancel" }
  var start = now()
  mcpWebEvent(session, run, "Request user input", "input")
  try {
    prompt.latch.await(5, java.util.concurrent.TimeUnit.MINUTES)
    return prompt.answer || { action: "cancel" }
  } finally {
    mcpWebLocked(session, function() {
      run.waitMs += now() - start
      session.prompt = null
    })
    mcpWebEvent(session, run, "User " + (prompt.answer || { action: "cancel" }).action, "answer")
  }
}

// Construct browser-entered connections from explicit fields only.
function mcpWebRemote(body) {
  var uri
  try { uri = new java.net.URI(String(body.url)) } catch (invalid) {}
  WikiStudio.assert(uri && /^(https|http)$/.test(String(uri.getScheme())) && uri.getHost() && uri.getUserInfo() === null && uri.getFragment() === null, 400, "url", "Enter an HTTP or HTTPS MCP URL")
  WikiStudio.assert(!body.transport || ["remote", "sse"].indexOf(body.transport) >= 0, 400, "transport", "Choose an HTTP transport")
  var config = { type: body.transport || "remote", url: String(uri) }
  if (body.auth === "bearer") {
    WikiStudio.assert(isString(body.token) && body.token.length, 400, "token", "Enter a bearer token")
    config.auth = { type: "bearer", token: body.token }
  } else if (body.auth === "oauth2") {
    config.auth = { type: "oauth2", disableOpenBrowser: true }
    ;["clientId", "clientSecret", "scope", "redirectURI"].forEach(function(key) {
      if (isString(body[key]) && body[key].length) config.auth[key] = body[key]
    })
    if (body.grant === "client_credentials") {
      WikiStudio.assert(config.auth.clientId, 400, "client", "Enter a client ID for client credentials")
      config.auth.grantType = body.grant
    }
    else {
      config.auth.grantType = "authorization_code"
      config.auth.callback = true
    }
  } else WikiStudio.assert(!body.auth || body.auth === "none", 400, "auth", "Unknown authentication method")
  return config
}

// Preserve pagination errors and protocol envelopes for the inspector.
function mcpWebList(result, key) {
  if (!result || !isArray(result[key])) throw new Error("The server could not list " + key)
  return result[key]
}

MiniAMcpWeb.prototype.connect = function(s, run, body) {
  var entry = this.mcpConnections[body.connection]
  if (body.connection && !entry) throw new Error("The configured connection is unavailable")
  var config = entry ? clone(entry.config) : mcpWebRemote(body)
  var type = __miniAMcpType(config)
  config.shared = false
  if (isMap(config.auth) && String(config.auth.type).toLowerCase() === "oauth2") {
    config.auth.disableOpenBrowser = true
    if (config.auth.grantType === "authorization_code" || (!config.auth.clientId && !config.auth.grantType)) {
      config.auth.callback = true
      config.auth.promptForCode = false
    }
    config.auth.onAuthorizationURL = function(url) {
      mcpWebLocked(s, function() { run.loginURL = String(url) })
    }
  }
  mcpWebEvent(s, run, "Negotiate protocol")
  var result = connectMCP(config, {
    onClient: function(client) {
      mcpWebLocked(s, function() {
        if (s.closed) throw new Error("Connection closed")
        s.client = client
      })
    },
    onInput: function(request) { return mcpWebInput(s, s.run, request) }
  })
  var client = result.client
  var caps = isFunction(client.getCapabilities) ? client.getCapabilities() : {}
  var report = mcpFeatureRows(client)
  var embedded = type === "dummy" || type === "ojob"
  var tools = []
  if (embedded || isMap(caps.tools)) {
    mcpWebEvent(s, run, "tools/list")
    tools = mcpWebList(client.listTools(), "tools")
  }
  var label = entry ? entry.label : String(new java.net.URI(body.url).getHost())
  var serverName = report.server.name
  if (serverName && String(label || "").toLowerCase() !== String(serverName).toLowerCase()) {
    label = [label, serverName].filter(Boolean).join(" · ")
  }
  s.info = { server: report.server, protocol: report.version, transport: type, features: report.rows, capabilities: caps,
    label: label, tools: tools.map(function(tool) {
      var hints = __miniAToolExecutionHints(tool)
      return merge(tool, { testerAccess: hints.writable ? "Potentially modifying" : hints.readOnly ? "Read-only" : "Unspecified" })
    }) }
  s.embedded = embedded
  return s.info
}

// Validate pasted, restored and submitted arguments against the same advertised schema.
function mcpWebValidate(server, s, body) {
  var tool = s.info.tools.filter(item => item.name === body.name)[0]
  if (!tool) throw new Error("Choose an advertised tool")
  var valid = false
  try { valid = isMap(body.arguments) && server.mcpSchema.schemaValidate(tool.inputSchema || { type: "object" }, body.arguments) === true }
  catch (error) { throw new Error("Check tool arguments: " + __miniAMcpLabel(error.message || error)) }
  if (!valid) throw new Error("Arguments do not match the tool schema")
  return tool
}

// Time logical calls once, even when a tool returns a task or requests more input.
MiniAMcpWeb.prototype.execute = function(s, run, body) {
  var self = this
  if (run.action === "connect") return this.connect(s, run, body)
  var client = s.client
  var methods = { prompts: "listPrompts", resources: "listResources", templates: "listResourceTemplates",
    skills: "listSkills", resource: "readResource", prompt: "getPrompt", task: "getTask", cancelTask: "cancelTask" }
  var labels = { prompts: "prompts/list", resources: "resources/list", templates: "resources/templates/list",
    skills: "skills/list", resource: "resources/read", prompt: "prompts/get", task: "tasks/get", cancelTask: "tasks/cancel" }
  if (Object.prototype.hasOwnProperty.call(methods, run.action)) {
    var method = methods[run.action]
    if (!isFunction(client[method])) throw new Error("OpenAF does not provide " + method)
    mcpWebEvent(s, run, labels[run.action])
    if (run.action === "prompt") return client.getPrompt(body.name, body.arguments || {})
    if (run.action === "resource") return client.readResource(body.uri)
    if (run.action === "task" || run.action === "cancelTask") return client[method](body.taskId)
    return client[method]()
  }
  if (run.action === "verify" || run.action === "skillFile") {
    mcpWebEvent(s, run, "skills/list")
    var entry = mcpWebList(client.listSkills(), "skills").filter(item => item.uri === body.skill)[0]
    if (!entry) throw new Error("The skill is no longer available")
    if (run.action === "verify") return verifyMCPSkill({ readResource: function(uri) {
      mcpWebEvent(s, run, "resources/read")
      return client.readResource(uri)
    } }, entry)
    var manifest = __miniAMcpVerifySkillManifest(entry)
    var file = manifest.files[body.uri]
    if (!file) throw new Error("File is outside the skill manifest")
    mcpWebEvent(s, run, "resources/read")
    var contents = client.readResource(body.uri).contents
    var source = __miniAMcpVerifySkillResource(file, contents && contents[0], body.uri)
    if (body.uri === entry.uri) __miniAMcpCheckSkillFrontmatter(entry, entry.frontmatter.name, source)
    return { text: source, uri: body.uri }
  }
  if (run.action !== "call") throw new Error("Unknown tester action")
  var tool = mcpWebValidate(self, s, body)
  run.tool = tool.name
  run.start = now()
  mcpWebEvent(s, run, "tools/call · " + tool.name)
  var value = client.callTool(tool.name, body.arguments)
  run.firstMs = now() - run.start
  var observed = {}
  ;["getTask", "updateTask", "continueRequest"].forEach(function(name) {
    if (!isFunction(client[name])) return
    observed[name] = function() {
      mcpWebEvent(s, run, { getTask: "tasks/get", updateTask: "tasks/update", continueRequest: "Continue tool call" }[name])
      return client[name].apply(client, arguments)
    }
  })
  return resolveMCPResult(observed, tool, body.arguments, value, {
    onMessage: function() {},
    onTask: function(id) { run.taskId = id },
    onStatus: function(status) { run.taskState = status },
    onInput: function(request) { return mcpWebInput(s, run, request) },
    stopped: function() { return s.closed || now() - run.start > 30 * 60 * 1000 }
  })
}

// Advance aggregates when a dispatched tool reaches a terminal state.
function mcpWebFinish(s, run, value, error, capture) {
  mcpWebLocked(s, function() {
    if (capture) {
      if (s.closed) mcpWebRelease(capture)
      else {
        s.capture = capture
        run.resultBytes = Number(capture.channel.size())
      }
    }
    run.end = now()
    run.loginURL = null
    run.value = value
    run.error = error
    run.state = error || run.toolError || (value && (value.isError || value.error)) ? "failed" : "completed"
    if (run.taskState === "cancelled") run.state = "cancelled"
    if (!run.tool) return
    var row = s.stats[run.tool] || { calls: 0, completed: 0, failed: 0, cancelled: 0, replies: 0, firstMs: 0, completedMs: 0, waitMs: 0 }
    row.calls++
    row[run.state]++
    row.waitMs += run.waitMs
    if (isNumber(run.firstMs)) {
      row.replies++
      row.firstMs += run.firstMs
    }
    if (run.state === "completed") row.completedMs += run.end - run.start
    s.stats[run.tool] = row
  })
}

// Keep protocol operation state independent of individual HTTP requests.
MiniAMcpWeb.prototype.begin = function(s, body) {
  var self = this
  var run = mcpWebLocked(s, function() {
    WikiStudio.assert(!s.closed, 410, "closed", "Reconnect to continue")
    WikiStudio.assert(isString(body.id) && /^[a-f0-9-]{36}$/.test(body.id), 400, "run", "Invalid run identifier")
    if (s.run && s.run.id === body.id) return null
    WikiStudio.assert(!s.run || s.run.state !== "running", 409, "busy", "Finish the current operation first")
    WikiStudio.assert(!s.seen.contains(body.id), 409, "duplicate", "This operation was already submitted")
    WikiStudio.assert(body.action === "connect" ? !s.info : !!s.info, 409, "connection", "Check the selected connection")
    WikiStudio.assert(s.seen.size() < 10000, 429, "history", "Reconnect to begin another 10,000 operations")
    mcpWebRelease(s.capture)
    s.capture = null
    s.seen.add(body.id)
    var next = { id: body.id, action: body.action, state: "running", start: now(), waitMs: 0 }
    s.run = next
    return next
  })
  if (!run) return { id: body.id }
  this.pool.submit(new java.lang.Runnable({ run: function() {
    var value, failure, capture, locked = false
    try {
      var configured = self.mcpConnections[body.connection]
      if (s.embedded || (run.action === "connect" && configured && __miniAMcpType(configured.config) === "ojob")) {
        locked = self.mcpJobLock.tryLock()
        if (!locked) throw new Error("Another embedded job is running")
      }
      value = self.execute(s, run, body)
      var limit = self.config.maxResultMiB
      var stream = body.streamResult === true && run.action === "call"
      if ((stream || limit > 0) && isDef(value)) {
        var result = mcpWebPrepareResult(value, limit * 1024 * 1024, stream)
        if (result.omitted || result.capture) {
          run.toolError = !!(value && (value.isError || value.error))
          value = __
          capture = result.capture
          if (result.omitted) {
            if (run.action !== "call") throw new Error("The response exceeds the " + limit + " MiB inspector limit")
            run.omitted = "The result exceeded the " + limit + " MiB inspector limit."
          }
        }
      }
    } catch (error) {
      if (run.action === "connect") {
        failure = error.status === 400 ? error.message : "Connection failed. Check the URL, transport and credentials."
        if (isString(error.oauthError) && /^[a-zA-Z0-9_]{1,60}$/.test(error.oauthError)) failure += " OAuth: " + error.oauthError
      } else failure = __miniAMcpLabel(error.message || error)
      if (run.action === "connect" && s.client) {
        try { s.client.destroy() } catch (ignore) {}
        s.client = null
        s.info = null
      }
    } finally {
      if (locked) self.mcpJobLock.unlock()
      mcpWebEvent(s, run, failure ? "Error" : "Response", "reply")
      mcpWebFinish(s, run, value, failure, capture)
    }
  } }))
  return { id: run.id }
}

// Use opaque per-tab session handles in addition to the launch token.
MiniAMcpWeb.prototype.dispatch = function(req) {
  var self = this
  WikiStudio.assert(req.path.indexOf("/api/v1/tester/") === 0, 404, "route", "Unknown tester operation")
  var route = req.path.replace(/^\/api\/v1\/tester\//, "")
  var body = req.body || {}
  if (route === "open" && req.method === "POST") {
    return mcpWebLocked(this, function() {
      WikiStudio.assert(self.sessions.size() < 24, 429, "sessions", "Close an unused tester connection and try again")
      var s = { id: WikiStudio.id(), lock: new java.util.concurrent.locks.ReentrantLock(), touched: now(),
        seen: new java.util.HashSet(), stats: Object.create(null), events: [] }
      self.sessions.put(s.id, s)
      return { session: s.id, instance: self.config.instance, historyScope: self.config.historyScope,
        connections: Object.keys(self.mcpConnections).map(id => ({ id: id, label: self.mcpConnections[id].label })),
        encodings: mcpContextEncodings(), mermaid: !!self.config.assets["/mermaid.js"] }
    })
  }
  var session = this.sessions.get(String(req.headers["x-tester-session"] || ""))
  WikiStudio.assert(session && !session.closed, 410, "expired", "This session expired. Unlock the tester again.")
  session.touched = now()
  if (route === "state" && req.method === "GET") return mcpWebLocked(session, function() {
    var r = session.run
    return JSON.parse(JSON.stringify({ run: r, prompt: session.prompt ? { id: session.prompt.id, request: session.prompt.request } : null,
      events: session.events, stats: session.stats }))
  })
  WikiStudio.assert(req.method === "POST", 405, "method", "Use POST for this operation")
  if (route === "close") {
    this.closeSession(session)
    return { closed: true }
  }
  if (route === "run") return this.begin(session, body)
  if (route === "answer") return mcpWebLocked(session, function() {
    var prompt = session.prompt
    WikiStudio.assert(prompt && prompt.id === body.id && !prompt.answer, 409, "prompt", "This question is no longer waiting")
    WikiStudio.assert(["accept", "decline", "cancel"].indexOf(body.action) >= 0, 400, "answer", "Choose a response")
    if (body.action === "accept" && prompt.request.mode !== "url") {
      var valid = false
      try { valid = isMap(body.content) && self.mcpSchema.schemaValidate(prompt.request.requestedSchema, body.content) === true } catch (invalid) {}
      WikiStudio.assert(valid, 400, "fields", "Check the requested fields")
    }
    prompt.answer = { action: body.action }
    if (body.action === "accept" && prompt.request.mode !== "url") prompt.answer.content = body.content
    prompt.latch.countDown()
    return { accepted: true }
  })
  if (route === "cancel") {
    var r = session.run
    WikiStudio.assert(r && r.id === body.id && r.state === "running" && r.taskId && isFunction(session.client.cancelTask), 409, "task", "There is no cancellable task")
    session.client.cancelTask(r.taskId)
    mcpWebEvent(session, r, "tasks/cancel")
    return { requested: true }
  }
  if (route === "scopes") return { scopes: discoverMCPScopes(mcpWebRemote({ url: body.url }).url) }
  try {
    if (route === "validate" && session.info) {
      mcpWebValidate(self, session, body)
      return { valid: true }
    }
    if (route === "detect") {
      if (!isString(body.source)) throw new Error("Expected result text")
      return mcpContextDocument(body.source)
    }
    if (route === "convert") return mcpContextConvert(body)
    if (route === "compare") return mcpContextCompare(body)
    if (route === "simulate") return mcpContextSimulate(body)
  } catch (error) { WikiStudio.fail(400, "input", String(error.message || error).slice(0, 500)) }
  WikiStudio.fail(404, "route", "Unknown tester operation")
}
