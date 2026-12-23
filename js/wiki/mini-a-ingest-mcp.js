// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/wiki/mini-a-ingest-adapter.js"))
loadLib(__miniAPath("js/core/mini-a-launcher.js"))
loadLib(__miniAPath("js/core/mini-a-mcp-helpers.js"))
loadLib(__miniAPath("js/skills/mini-a-plugins.js"))

// Share the embedded job lock across source importers.
if (!MiniAIngestAdapter.mcpJobLock) MiniAIngestAdapter.mcpJobLock = new java.util.concurrent.locks.ReentrantLock()

// Resolve job descriptors against the same launch roots as Studio.
MiniAIngestAdapter.mcpConfig = function(entry, options, base) {
  var config = clone(entry)
  var cwd = String(new java.io.File(".").getCanonicalPath())
  if (config.type === "ojob") {
    var opts = config.options || {}
    var job = opts.job || config.job
    var inspected = MiniALauncher.inspectMcpJobPath(job, [cwd, options.agentDir, base])
    var file = inspected.defaultDir ? new java.io.File(inspected.defaultDir, inspected.jobPath) : new java.io.File(String(job))
    // OpenAF resolves oJob descriptors against a process-wide base when constructing the client.
    if (!__flags.JSONRPC) __flags.JSONRPC = {}
    if (!__flags.JSONRPC.cmd) __flags.JSONRPC.cmd = {}
    if (!__flags.JSONRPC.cmd.defaultDir) __flags.JSONRPC.cmd.defaultDir = base
    opts.job = String(new java.io.File(String(__flags.JSONRPC.cmd.defaultDir)).getCanonicalFile().toPath().relativize(file.getCanonicalFile().toPath()))
    config.options = opts
  }
  return config
}

// Load an argument validator using the available OpenAF API.
MiniAIngestAdapter.mcpSchema = function() {
  ow.loadObj()
  // Older OpenAF installations expose the bundled Ajv constructor directly.
  if (isFunction(ow.obj.schemaCreate)) return ow.obj.schemaCreate()
  else {
    loadAjv()
    return { schemaValidate: function(schema, value) {
      return new Ajv({ useDefaults: false, coerceTypes: false }).validate(schema, value)
    } }
  }
}

// Keep Markdown blocks in order and expose complete JSON objects and arrays for selection.
MiniAIngestAdapter.mcpBlocks = function(result) {
  var blocks = [], unsupported = []
  function textBlock(text) {
    try {
      var json = JSON.parse(text)
      if (isArray(json) || isMap(json)) return { json: json }
    } catch (ignorePlainText) {}
    return { text: text }
  }
  if (isString(result)) blocks.push(textBlock(result))
  else {
    MiniAIngestAdapter.assert(isMap(result), 422, "invalid_result", "The tool returned no importable result")
    if (result.error && /time.?out|timed out/i.test(String(result.error.message || result.error))) {
      MiniAIngestAdapter.fail(504, "mcp_timeout", "MCP request timed out. A started call may have taken effect. Call again explicitly if needed.")
    }
    if (result.isError === true || isDef(result.error)) {
      var errorText = result.isError === true && isArray(result.content) ? result.content.filter(function(block) {
        return block && block.type === "text" && isString(block.text)
      })[0] : __
      MiniAIngestAdapter.fail(502, "mcp_tool_error", errorText ? "Tool error: " + errorText.text.slice(0, 500) : "The MCP tool reported an error. Review its arguments before calling again.")
    }
    var structured = Object.prototype.hasOwnProperty.call(result, "structuredContent")
    if (structured) blocks.push({ json: result.structuredContent })
    if (isArray(result.content)) result.content.forEach(function(block) {
      if (block && block.type === "text" && isString(block.text)) {
        if (!structured) blocks.push(textBlock(block.text))
      } else {
        var type = block && block.type || "unknown"
        if (unsupported.indexOf(type) < 0) unsupported.push(type)
      }
    })
  }
  MiniAIngestAdapter.assert(blocks.length > 0, 422, "unsupported_result", "No importable content. Unsupported blocks: " + unsupported.join(", "))
  return { blocks: blocks, unsupported: unsupported }
}

// Paths start with a content block number. Array items share their object field paths.
MiniAIngestAdapter.mcpFields = function(blocks) {
  var fields = [], seen = Object.create(null), limited = false, chars = 0

  // Bound picker metadata independently of the captured result. Whole-result import stays available.
  function add(path) {
    if (fields.length >= 2048 || chars >= 131072) {
      limited = true
      return false
    }
    var key = JSON.stringify(path)
    if (!seen[key]) {
      if (key.length > 2048 || chars + key.length > 131072) {
        limited = true
        return false
      }
      seen[key] = true
      chars += key.length
      fields.push(path)
    }
    return true
  }

  // Merge fields seen at the same location across all array items.
  function visit(value, path, depth) {
    if (depth > 48) {
      limited = true
      return
    }
    if (isArray(value)) {
      value.forEach(function(item) { visit(item, path, depth + 1) })
    } else if (isMap(value)) {
      Object.keys(value).forEach(function(name) {
        var child = path.concat([name])
        if (add(child)) visit(value[name], child, depth + 1)
      })
    }
  }
  blocks.forEach(function(block, i) {
    if (blocks.length === 1 || add([i])) visit(block.json, [i], 0)
  })
  return { paths: fields, limited: limited }
}

// Use one projection for the live document and the sealed revision.
MiniAIngestAdapter.mcpDocument = function(capture, selection) {
  var root = { children: Object.create(null) }
  if (selection !== null) {
    MiniAIngestAdapter.assert(isArray(selection) && selection.length > 0 && selection.length <= 2048, 400, "invalid_selection", "Choose at least one available field")
    var allowed = new Set(capture.fields.paths.map(function(path) { return JSON.stringify(path) }))
    selection.forEach(function(path) {
      MiniAIngestAdapter.assert(allowed.has(JSON.stringify(path)), 400, "field_missing", "A selected field is missing. Revise your selection.")
      var node = root
      path.forEach(function(key) {
        if (!node.children[key]) node.children[key] = { children: Object.create(null) }
        node = node.children[key]
      })
      node.whole = true
    })
  }

  // Preserve array positions, explicit nulls and the original order of object keys.
  function project(value, node) {
    if (node.whole || value === null) return value
    if (isArray(value)) return value.map(function(v) { return project(v, node) })
    var out = Object.create(null)
    if (isMap(value)) Object.keys(value).forEach(function(key) {
      if (node.children[key]) out[key] = project(value[key], node.children[key])
    })
    return out
  }

  // Bound sparse tables before the oafp formatter expands every row to the union of its columns.
  var remaining = capture.limit
  function prepare(value, depth, budget) {
    MiniAIngestAdapter.assert(depth < 128, 413, "document_limit", "Document is too deeply nested. Select fewer fields.")
    if (isArray(value)) {
      var columns = new Set()
      var table = value.length > 0 && value.every(function(row) {
        return isMap(row) && Object.keys(row).every(function(key) {
          columns.add(key)
          return !isMap(row[key]) && !isArray(row[key])
        })
      })
      if (!table) return value.map(function(item) { return prepare(item, depth + 1, budget) })
      budget.bytes -= (value.length + 2) * (columns.size * 3 + 2)
      MiniAIngestAdapter.assert(budget.bytes >= 0, 413, "document_limit", "Markdown table exceeds the source or batch limit. Select fewer fields.")

      // Blank defaults distinguish missing cells from null without duplicating all columns in every row.
      var blanks = Object.create(null)
      columns.forEach(function(key) { blanks[key] = "" })
      return value.map(function(row) {
        var out = Object.create(blanks)
        Object.keys(row).forEach(function(key) { out[key] = row[key] })
        return out
      })
    }
    if (!isMap(value)) return value
    var out = Object.create(null)
    Object.keys(value).forEach(function(key) { out[key] = prepare(value[key], depth + 1, budget) })
    return out
  }

  var sections = []
  capture.blocks.forEach(function(block, index) {
    var node = root.children[index]
    if (selection !== null && !node) return
    var section = block.text
    if (!isString(section)) {
      var value = selection === null ? block.json : project(block.json, node)
      if (isMap(value) || isArray(value)) {
        var prepared = prepare(value, 0, { bytes: remaining })
        section = $o(prepared, { __format: "md", mdformat: "structured" }, __, true)
        if (isArray(value) && value.length === 0 && !section.trim()) section = "[]"
      } else {
        section = String(value)
      }
    }
    remaining -= MiniAIngestAdapter.bytes(section).length + (sections.length ? 2 : 0)
    MiniAIngestAdapter.assert(remaining >= 0, 413, "document_limit", "Formatted document exceeds the source or batch limit. Select fewer fields.")
    sections.push(section)
  })
  return sections.join("\n\n")
}

// Open an isolated client for this discovery or import request.
MiniAIngestAdapter.openMcp = function(options, bind) {
  var transport = merge(options, { shared: false, debug: false })
  if (bind) bind(transport)
  return $mcp(transport)
}

// Validate against the current catalog on the same client that will perform the call.
MiniAIngestAdapter.withMcpTool = function(entry, body, fn, validateOnly) {
  var client
  MiniAIngestAdapter.assert(entry, 404, "missing_connection", "This connection is no longer configured")
  var localJob = entry.config.type === "ojob"
  var embedded = localJob || entry.config.type === "dummy"
  // oJob clients register named jobs in the same OpenAF runtime.
  if (localJob) MiniAIngestAdapter.assert(MiniAIngestAdapter.mcpJobLock.tryLock(), 423, "mcp_busy", "Another embedded MCP job is active. Try again after it finishes.")
  try {
    var options = clone(entry.config)
    if (!embedded && isUnDef(options.protocolVersion)) options.protocolVersion = "auto"
    var authorization = entry.authorization
    var bind
    if (authorization) {
      // Check the trusted original before applying any Discovery-only settings.
      var original = entry.original
      var effective = clone(entry.config)
      delete effective.discovery
      delete effective.timeout
      var expected = clone(original)
      delete expected.discovery
      delete expected.timeout
      if (entry.generated) expected.id = effective.id
      MiniAIngestAdapter.assert(authorization.scope() && authorization.accepts(original) &&
        __miniAMcpStable(expected) === __miniAMcpStable(effective), 403, "mcp_auth_required", "MCP authorization is unavailable")
      bind = function(transport) {
        MiniAIngestAdapter.assert(authorization(original, transport, true), 403, "mcp_auth_required", "MCP authorization is unavailable")
      }
    }
    client = MiniAIngestAdapter.openMcp(options, bind)
    client.initialize()
    var capabilities = isFunction(client.getCapabilities) ? client.getCapabilities() : __
    var catalog = isMap(capabilities) && isUnDef(capabilities.tools) ? { tools: [] } : client.listTools()
    MiniAIngestAdapter.assert(catalog && isArray(catalog.tools), 502, "mcp_catalog", "The connection could not list its tools")
    if (authorization) MiniAIngestAdapter.assert(!authorization.containsCredentials(catalog), 502, "mcp_sensitive_result", "MCP returned credential material")
    // Discovery reviews the original annotations and schema on this same connection.
    if (entry.reviewCatalog) entry.reviewCatalog(catalog.tools, body)
    var tools = catalog.tools.map(function(tool) {
      return { name: tool.name, description: tool.description || "", inputSchema: tool.inputSchema || { type: "object" } }
    })
    if (!body) {
      // Use the handshake already performed for discovery to identify generic transports.
      var info = isFunction(client.getInfo) ? client.getInfo() : __
      var server = (info && info.serverInfo) || {}
      var name = entry.labelText(server.title) || entry.labelText(server.name)
      entry.displayLabel = name && entry.label !== name ? entry.label + " · " + name : entry.label
      return { items: tools, label: entry.displayLabel }
    }
    var tool = tools.filter(function(item) { return item.name === body.tool })[0]
    MiniAIngestAdapter.assert(tool, 409, "missing_tool", "This tool is no longer advertised. Choose a tool again.")
    var valid
    try {
      valid = entry.schema.schemaValidate(tool.inputSchema, body.arguments) === true
    } catch (invalid) { valid = false }
    MiniAIngestAdapter.assert(isMap(body.arguments) && valid, 400, "invalid_arguments", "Arguments do not match this tool's input schema")
    if (validateOnly) return
    var meta = entry.beforeCall && entry.beforeCall(catalog.tools.find(item => item.name === body.tool), body.arguments)
    var result
    if (embedded) {
      // Embedded jobs run in-process, so their transport has no socket deadline.
      var completed = $tb(function() {
        result = client.callTool(tool.name, body.arguments)
      }).timeout(entry.config.timeout || 60000).exec()
      MiniAIngestAdapter.assert(completed === true, 504, "mcp_timeout", "Tool timed out. Check the connected system before explicitly calling again.")
      // Embedded OpenAF jobs can return a native JSON value without an MCP content envelope.
      var envelope = isMap(result) && (isArray(result.content) || isDef(result.structuredContent) || result.isError || isDef(result.error))
      if (!envelope && isDef(result) && !isString(result)) {
        result = { structuredContent: result }
      }
    } else {
      result = client.callTool(tool.name, body.arguments, meta)
    }
    // A server can echo an approval in its reply. Keep it out of persisted evidence.
    var approval = meta?.requestHeaders?.["hitl-approval-id"]
    if (isString(approval)) MiniAIngestAdapter.assert(!(JSON.stringify(result) || "").includes(approval),
      502, "mcp_sensitive_result", "MCP returned credential material")
    if (authorization) MiniAIngestAdapter.assert(!authorization.containsCredentials(result), 502, "mcp_sensitive_result", "MCP returned credential material")
    if (entry.hideToolError && isMap(result) && result.isError === true) {
      MiniAIngestAdapter.fail(502, "mcp_tool_error", "The MCP tool reported an error. Review its arguments before calling again.")
    }
    return fn(result)
  } catch (e) {
    if (e.status || e.discoveryCode) throw e
    if (/time.?out|timed out/i.test(String(e))) MiniAIngestAdapter.fail(504, "mcp_timeout", "MCP request timed out. A started call may have taken effect. Call again explicitly if needed.")
    MiniAIngestAdapter.fail(502, "mcp_unavailable", body ? "MCP request failed. Check the connection before calling again." : "Could not read tools from this connection. Check the server and try again.")
  } finally {
    if (client && isFunction(client.destroy)) {
      try { client.destroy() } catch (ignoreClosed) {}
    }
    if (localJob) MiniAIngestAdapter.mcpJobLock.unlock()
  }
}


// Keep launch descriptors distinguishable from plugin-discovered descriptors.
MiniAIngestAdapter.mcpLaunchEntries = function(options) {
  var raw = options.mcp
  if (isString(raw) && raw.trim()) {
    try { raw = JSON.parse(raw) } catch (e) { raw = af.fromJSSLON(raw) }
  }
  MiniAIngestAdapter.assert(isUnDef(raw) || raw === "" || isMap(raw) || isArray(raw), 400, "invalid_mcp", "Expected an MCP connection or array in JSON or SLON")
  return isArray(raw) ? raw : isMap(raw) ? [raw] : []
}

// Resolve the same launch and plugin definitions for Studio, ingestion and Discovery.
MiniAIngestAdapter.mcpEntries = function(options) {
  return MiniAIngestAdapter.mcpLaunchEntries(options).concat(__miniAPluginDiscover(options).mcpConfigs)
}
