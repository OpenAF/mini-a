// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/wiki/mini-a-ingest-outbound.js"))

// Recognize only URLs that the caption importer can resolve to a single video.
function __miniAIngestYoutubeUrl(source) {
  if (!/^https?:\/\//i.test(source)) return false
  try { return !!MiniAIngestOutbound.videoId(source) } catch (e) { return false }
}

// Describe a single generated document without fetching it before recovery checks.
function __miniAIngestDocument(source, type, options) {
  if (type === "youtube") {
    var video = MiniAIngestOutbound.videoId(source)
    var lang = String(options.ingestlang || "en").trim().toLowerCase()
    if (!/^[a-z0-9_-]{1,20}$/.test(lang)) throw new Error("Invalid caption language code")
    return {
      ok: true, type: type, origin: "https://www.youtube.com/watch?v=" + video + "&hl=" + lang,
      ref: "https://www.youtube.com/watch?v=" + video,
      name: "youtube-" + video + "-" + lang + "-" + sha256(video + "|" + lang).slice(0, 12) + ".md",
      read: function() { return MiniAIngestOutbound.youtube(video, lang, false).markdown }
    }
  }

  loadLib(__miniAPath("js/wiki/mini-a-ingest-mcp.js"))
  loadLib(__miniAPath("js/core/mini-a-mcp-helpers.js"))
  var tool = String(options.ingesttool || "").trim()
  var args, selection
  try {
    args = isDef(options.ingestargs) ? __miniAIngestData(options.ingestargs) : {}
    selection = isDef(options.ingestselection) ? __miniAIngestData(options.ingestselection) : null
  } catch (e) {
    throw new Error("Expected MCP arguments and selection in JSON or SLON")
  }
  if (!tool || !isMap(args)) throw new Error("MCP ingestion requires a tool name and an arguments object")
  if (selection !== null && (!isArray(selection) || !selection.length || selection.length > 2048 || selection.some(function(path) {
    return !isArray(path) || !path.length || !Number.isInteger(path[0]) || path[0] < 0 || path.slice(1).some(function(key) { return !isString(key) })
  }))) throw new Error("Expected an MCP selection containing Studio field paths")
  var digest = String(sha256(__miniAMcpStable([source, tool, args, selection])))
  var fileDigest = options.ingestsourceid ? String(sha256(String(options.ingestsourceid))) : digest

  // Resolve only configured IDs and validate the advertised schema on the calling client.
  var call = function(validateOnly, format) {
    var raw = options.mcp ? __miniAIngestData(options.mcp) : []
    var entries = isArray(raw) ? raw : isMap(raw) ? [raw] : []
    var entry = entries.concat(__miniAPluginDiscover(options).mcpConfigs).filter(function(config) {
      return isMap(config) && config.id === source
    })[0]
    if (!entry) throw new Error("MCP connection ID is not configured")
    var config = MiniAIngestAdapter.mcpConfig(entry, options, __miniAPackageRoot)
    return MiniAIngestAdapter.withMcpTool({ config: config, schema: MiniAIngestAdapter.mcpSchema(), hideToolError: true },
      { tool: tool, arguments: args }, format, validateOnly)
  }
  return {
    ok: true, type: type, origin: "mcp:" + digest,
    name: "mcp-" + fileDigest.slice(0, 24) + ".md",
    title: "MCP " + source + " / " + tool,
    preview: function() {
      call(true)
      return { connection: source, tool: tool, result: "unknown", call_executed: false }
    },
    read: function(limit) {
      return call(false, function(result) {
        var encoded = JSON.stringify(result)
        var size = isString(encoded) ? MiniAIngestAdapter.bytes(encoded).length : 0
        MiniAIngestAdapter.assert(size > 0 && size <= limit, 413, "mcp_limit", "MCP result exceeds the source byte limit or is empty")
        var data = MiniAIngestAdapter.mcpBlocks(result)
        return MiniAIngestAdapter.mcpDocument({ blocks: data.blocks, fields: MiniAIngestAdapter.mcpFields(data.blocks), limit: limit }, selection)
      })
    }
  }
}
