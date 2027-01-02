loadLib(__miniAPath("js/wiki/mini-a-ingest-mcp.js"))
loadLib(__miniAPath("js/core/mini-a-mcp-helpers.js"))
// Studio opens only server-configured MCP connections, on explicit requests.

// Keep display metadata on one line and short enough for the connection picker.
WikiStudio.mcpLabelText = function(value) {
  if (!isString(value)) return ""
  return value.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, 96)
}

// Identify a connection before discovery, without displaying arguments, URL paths or credentials.
WikiStudio.mcpConnectionLabel = function(entry, index) {
  var id = WikiStudio.mcpLabelText(entry.id)
  var detail = WikiStudio.mcpLabelText(entry.name) || WikiStudio.mcpLabelText(entry.title)
  if (!detail && entry.type === "ojob") {
    var job = (entry.options || {}).job || entry.job
    if (isString(job)) detail = WikiStudio.mcpLabelText(job.split(/[?#]/)[0].split(/[\\/]/).pop())
  }
  if (!detail) detail = WikiStudio.mcpLabelText(entry.description)
  if (!detail && !id && isString(entry.url)) {
    try {
      var uri = new java.net.URI(entry.url)
      if (uri.getHost() !== null) detail = WikiStudio.mcpLabelText(String(uri.getHost()) + (uri.getPort() < 0 ? "" : ":" + uri.getPort()))
    } catch (invalidUrl) {}
  }
  if (!detail && !id && entry.cmd) {
    var command = isArray(entry.cmd) ? entry.cmd[0] : String(entry.cmd).split(/\s+/)[0]
    var executable = isString(command) ? command.split(/[\\/]/).pop() : ""
    if (/^[a-zA-Z0-9_.+-]+$/.test(executable)) detail = executable
  }
  if (id && detail && id !== detail) return id + " · " + detail
  return id || detail || "Connection " + (index + 1)
}

// Keep Studio approvals separate from Sources and bind them to this wiki and launch definition.
WikiStudioServer.prototype.discoveryConnections = function(w, update, authorization) {
  var home = this.config.home
  var flags = ["readOnly", "publicRelease", "enforcedLimits", "zeroCost"]
  var entries = Object.values(this.mcpConnections || {}).map(function(item) {
    var config = clone(item.config)
    var binding = WikiStudio.hash(__miniAMcpStable(config))
    var generated = !MiniADiscoveryPolicy.identifier(config.id)
    if (generated) config.id = "mcp-" + binding.slice(0, 16)
    var entry = { config: config, original: item.original, label: item.label, generated: generated }
    // Explicit host grants, including denials and root restrictions, remain authoritative.
    if (Object.prototype.hasOwnProperty.call(config, "discovery")) return entry
    var scope = authorization && authorization.scope()
    var path = home + "/discovery-" + WikiStudio.hash(JSON.stringify([w.root, binding].concat(scope ? [scope] : []))) + ".json"
    var saved = WikiStudio.json(path, { revision: WikiStudio.hash(path), defaults: {
      reads: [], readOnly: false, publicRelease: false, enforcedLimits: false, zeroCost: false
    } })
    if (update && update.connection === config.id) {
      if (saved.revision !== update.revision) throw { discoveryCode: "revision_conflict" }
      saved = { revision: WikiStudio.id(), defaults: update.defaults }
    }
    // A write grant must be explicit, disjoint from reads and independently confirmed.
    var defaults = saved.defaults
    if (!isMap(defaults) || Object.keys(defaults).some(k => !flags.includes(k) && !["reads", "writes"].includes(k)) ||
        !flags.every(k => isBoolean(defaults[k])) || !isArray(defaults.reads) ||
        isDef(defaults.writes) && !isArray(defaults.writes)) throw { discoveryCode: "invalid_defaults" }
    var writes = defaults.writes || []
    var names = defaults.reads.concat(writes)
    if (names.length > 64 || !names.every((name, i) => isString(name) && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(name) &&
        names.indexOf(name) === i) || writes.length && defaults.readOnly) throw { discoveryCode: "invalid_defaults" }
    if (update && update.connection === config.id && writes.length && update.confirmWrites !== true) {
      throw { discoveryCode: "write_confirmation_required" }
    }
    config.discovery = Object.assign({ roots: [w.root] }, defaults)
    entry.settings = saved
    entry.save = () => WikiStudio.atomic(path, saved)
    return entry
  })
  if (!update) return entries
  var matches = entries.filter(entry => entry.config.id === update.connection)
  if (matches.length !== 1 || !matches[0].save) throw { discoveryCode: "scope_denied" }
  matches[0].save()
  return matches[0].settings
}

// Build the launch catalog without initializing a connection.
WikiStudioServer.prototype.startMcpSources = function() {
  var options = this.config.mcpOptions || {}
  var launchEntries = MiniAIngestAdapter.mcpLaunchEntries(options)
  if (this.config.mcpheaders) {
    loadLib(__miniAPath("js/web/mini-a-web-mcp.js"))
    var directory = this.config.home + "/.mcp-owners"
    WikiStudio.privateDir(directory)
    this.discoveryMcpHeaders = MiniAWebMcpHeaders({ mcpheaders: this.config.mcpheaders, mcp: launchEntries },
      { directory: directory, reserved: ["authorization", "x-mini-a-session-id"] })
    WikiStudio.assert(this.discoveryMcpHeaders, 400, "invalid_mcp", "mcpheaders requires an explicit HTTP MCP connection")
  }
  var mode = MiniALauncher.applyLauncherEnvDefaults({ mode: options.mode }).mode
  if (isString(mode) && mode.trim()) {
    var preset = __miniAResolveModePreset(mode, { basePath: this.config.base, homeDir: options.homedir })
    Object.keys(options).forEach(function(key) {
      if (isUnDef(options[key]) && isDef(preset.params[key])) options[key] = preset.params[key]
    })
  }
  var entries = MiniAIngestAdapter.mcpEntries(options)
  var originals = this.discoveryMcpHeaders ? launchEntries : MiniAIngestAdapter.mcpLaunchEntries(options)
  var connections = Object.create(null)
  var base = this.config.base
  entries.forEach(function(entry, index) {
    WikiStudio.assert(isMap(entry), 400, "invalid_mcp", "Expected an MCP connection definition")
    var key = WikiStudio.hash(isString(entry.id) ? entry.id : JSON.stringify(entry))
    if (connections[key]) return
    var config = MiniAIngestAdapter.mcpConfig(entry, options, base)
    connections[key] = { label: WikiStudio.mcpConnectionLabel(entry, index), config: config,
      original: index < originals.length ? clone(originals[index]) : __ }
  })
  // Qualify duplicate display names while keeping saved connection IDs stable.
  var counts = Object.create(null)
  Object.keys(connections).forEach(function(key) {
    var item = connections[key]
    var count = (counts[item.label] || 0) + 1
    counts[item.label] = count
    if (count > 1) item.label += " (" + count + ")"
  })
  if (Object.keys(connections).length || this.config.allowRemoteMcp) this.mcpSchema = MiniAIngestAdapter.mcpSchema()
  this.mcpConnections = connections
  this.mcpCaptures = new Map()
  this.mcpCaptureLock = new java.util.concurrent.locks.ReentrantLock()
}

// Release abandoned captures even while Studio is idle.
WikiStudioServer.prototype.expireMcpCaptures = function() {
  if (!this.mcpCaptureLock || !this.mcpCaptureLock.tryLock()) return
  try {
    var captures = this.mcpCaptures
    captures.forEach(function(value, key) {
      if (value.expires <= Date.now()) captures.delete(key)
    })
  } finally { this.mcpCaptureLock.unlock() }
}

// Keep Studio's discovery labels and capture lifecycle on the server.
WikiStudio.mcpBlocks = MiniAIngestAdapter.mcpBlocks
WikiStudio.mcpFields = MiniAIngestAdapter.mcpFields
WikiStudio.mcpDocument = MiniAIngestAdapter.mcpDocument

WikiStudioServer.prototype.withMcpSourceTool = function(key, body, fn) {
  var entry = this.mcpConnections[key]
  if (entry) {
    entry.schema = this.mcpSchema
    entry.labelText = WikiStudio.mcpLabelText
  }
  return MiniAIngestAdapter.withMcpTool(entry, body, fn)
}

// Store a bounded capture. Neither the transport nor the arguments enter the record.
WikiStudioServer.prototype.captureMcpSource = function(w, session, body, result) {
  var config = this.config, limit = Math.min(config.maxSourceBytes, config.maxBatchBytes)
  var encoded = JSON.stringify(result)
  var size = isString(encoded) ? WikiStudio.bytes(encoded).length : 0
  WikiStudio.assert(size > 0 && size <= limit, 413, "mcp_limit", "MCP result exceeds the source or batch limit")
  var data = WikiStudio.mcpBlocks(result)
  var fields = WikiStudio.mcpFields(data.blocks)
  var capture = { wiki: w.id, identity: w.identity, session: session, connection: body.connection, tool: body.tool,
    blocks: data.blocks, fields: fields, limit: limit, expires: Date.now() + 15 * 60 * 1000, size: size }
  var id = WikiStudio.id(), markdown, warning
  try {
    markdown = WikiStudio.mcpDocument(capture, null)
  } catch (e) {
    if (e.code !== "document_limit" || !fields.paths.length) throw e
    warning = e.message
  }
  this.mcpCaptureLock.lock()
  try {
    this.expireMcpCaptures()
    var total = capture.size
    this.mcpCaptures.forEach(function(item) { total += item.size })
    WikiStudio.assert(this.mcpCaptures.size < 64 && total <= config.maxBatchBytes, 429, "capture_limit", "Studio's capture storage is full. Stage a result or wait for captures to expire.")
    this.mcpCaptures.set(id, capture)
  } finally { this.mcpCaptureLock.unlock() }
  return { resultId: id, fields: fields.paths, limited: fields.limited, unsupported: data.unsupported, markdown: markdown, warning: warning, asciidoc: capture.blocks.length === 1 && isString(capture.blocks[0].text) }
}

// A plain text capture can be explicitly imported as an AsciiDoc document.
WikiStudio.mcpAsciiDoc = function(capture, body) {
  WikiStudio.assert(body.selection === null && capture.blocks.length === 1 && isString(capture.blocks[0].text),
    400, "invalid_selection", "AsciiDoc import requires one complete text block")
  var text = capture.blocks[0].text
  var converted = __miniAIngestAsciiDoc("result.adoc", text, function() {
    throw new Error("upload the containing folder or ZIP to resolve included files")
  })
  return { text: text, markdown: converted.markdown }
}

// Seal one source document through the same publisher as browser uploads.
WikiStudioServer.prototype.stageMcpSource = function(w, capture, body, markdown) {
  var id = WikiStudio.name(body.id), uploadId = WikiStudio.id()
  var dir = this.config.home + "/sources/uploads/" + uploadId
  var bytes = WikiStudio.bytes(markdown)
  WikiStudio.assert(bytes.length <= Math.min(this.config.maxSourceBytes, this.config.maxBatchBytes), 413, "mcp_limit", "Selected document exceeds the source or batch limit")
  WikiStudio.privateDir(dir + "/files")
  try {
    // These names are reserved for wiki instructions and generated pages.
    var stem = ["agents", "index", "log"].indexOf(id) >= 0 ? "source-" + id : id
    var path = WikiStudio.safeFile(dir + "/files", stem + (body.format === "asciidoc" ? ".adoc" : ".md"), false)
    java.nio.file.Files.write(WikiStudio.path(path), bytes)
    return this.sourceAdd(w, { id: id, name: body.name, adhoc: body.adhoc, type: "upload", uploadId: uploadId }, {
      origin: { connection: capture.connection, tool: capture.tool, selection: body.selection, format: body.format },
      expectedRevision: body.expectedRevision
    })
  } catch (e) {
    io.rm(dir)
    throw e
  }
}

// Capture capabilities are specific to one authenticated browser session and wiki root.
WikiStudioServer.prototype.mcpSourceRoute = function(req, w, action, role) {
  WikiStudio.authorize(role, "admin", w)
  var body = req.body || {}, self = this
  if (action === "connections" && req.method === "GET") return { items: Object.keys(this.mcpConnections).map(function(key) {
    return { id: key, label: self.mcpConnections[key].displayLabel || self.mcpConnections[key].label }
  }) }
  if (action === "tools" && req.method === "GET") return this.withMcpSourceTool(req.query.connection)
  WikiStudio.assert(req.method === "POST" && ["call", "preview", "stage"].indexOf(action) >= 0, 405, "method_not_allowed", "Unknown MCP source operation")
  var session = req.headers["x-studio-session"]
  WikiStudio.assert(isString(session) && /^[a-f0-9-]{36}$/.test(session), 400, "invalid_session", "Supply a Studio session UUID")
  if (action === "call") {
    WikiStudio.fields(body, ["connection", "tool", "arguments"])
    return this.withMcpSourceTool(body.connection, body, function(result) { return self.captureMcpSource(w, session, body, result) })
  }
  WikiStudio.fields(body, action === "stage" ? ["resultId", "selection", "id", "name", "adhoc", "expectedRevision", "format"] : ["resultId", "selection", "format"])
  this.mcpCaptureLock.lock()
  try {
    var capture = this.mcpCaptures.get(body.resultId)
    WikiStudio.assert(capture && capture.expires > Date.now() && capture.wiki === w.id && capture.identity === w.identity && capture.session === session,
      410, "capture_expired", "This result is unavailable. Call the tool explicitly to capture a fresh result.")
    WikiStudio.assert(isUnDef(body.format) || body.format === "asciidoc", 400, "invalid_options", "Unsupported capture format")
    var asciiDoc = body.format === "asciidoc" ? WikiStudio.mcpAsciiDoc(capture, body) : __
    var markdown = asciiDoc ? asciiDoc.markdown : WikiStudio.mcpDocument(capture, body.selection)
    if (action === "preview") return { markdown: markdown }
    var source = WikiStudio.wikiLock(this.config.home, w.id, function() {
      var current = self.registry.verify(self.registry.get(w.id))
      WikiStudio.authorize(role, "admin", current)
      WikiStudio.assert(current.identity === capture.identity, 410, "capture_expired", "Wiki root changed. Capture a fresh result.")
      return self.stageMcpSource(current, capture, body, asciiDoc ? asciiDoc.text : markdown)
    })
    this.mcpCaptures.delete(body.resultId)
    return source
  } finally { this.mcpCaptureLock.unlock() }
}
