// Independent OpenAF writer used by the MCP and live backend concurrency suites.
load("js/wiki/mini-a-wiki.js")
load("js/wiki/mini-a-mcp-wiki.js")
var argsFile = getEnv("MINIA_MUTATION_REQUEST")
var request = io.readFileJSON(argsFile)

// Stop precisely after observation and before dispatching the write to storage.
function barrier() {
  io.writeFileString(argsFile + ".ready", "")
  var deadline = Date.now() + 90000
  while (!io.fileExists(argsFile + ".release") && Date.now() < deadline) sleep(20, true)
  if (!io.fileExists(argsFile + ".release")) throw new Error("writer barrier timed out")
}

var wm, response, published = []
try {
  if (request.pause && request.operation === "configure") {
    var makeFs = MiniAWikiManager.prototype._makeFsBackend
    MiniAWikiManager.prototype._makeFsBackend = function(cfg) {
      var backend = makeFs.call(this, cfg), write = backend.write
      backend.write = function(path, raw, permit) {
        if (path === request.pause) barrier()
        return write.call(this, path, raw, permit)
      }
      return backend
    }
  }
  wm = new MiniAWikiManager(request.config, function() {})
  global.__wikiManager = wm
  var update = wm._updatePageIndexes, remove = wm._removePageIndexes
  wm._updatePageIndexes = function(path, raw, parsed) {
    published.push("write:" + path)
    return update.call(this, path, raw, parsed)
  }
  wm._removePageIndexes = function(path) {
    published.push("delete:" + path)
    return remove.call(this, path)
  }
  if (request.pause && request.operation === "legacy-section") {
    var write = wm.write
    wm.write = function() {
      barrier()
      return write.apply(this, arguments)
    }
  } else if (request.pause && request.operation !== "configure") {
    var pauseCall = function(method) {
      var applyMutation = wm._backend[method]
      wm._backend[method] = function(path) {
        if (path === request.pause && !io.fileExists(argsFile + ".ready")) barrier()
        return applyMutation.apply(this, arguments)
      }
    }
    // The fallback records the race on the original commit as well.
    if (isFunction(wm._backend.mutate)) pauseCall("mutate")
    else {
      pauseCall("write")
      pauseCall("delete")
    }
  }
  var p = request.path, options = request.options || {}
  if (request.operation === "configure") response = { ok: true, pages: wm.list("") }
  else if (request.operation === "read") response = { raw: wm._backend.read(p) }
  else if (request.operation === "seed") {
    Object.keys(request.pages).forEach(function(path) {
      wm._backend.write(path, request.pages[path])
    })
    response = { ok: true }
  } else if (request.operation === "mcp") response = __miniAMcpWikiEdit(request.action, { ...request.args, path: p })
  else if (request.operation === "legacy-section") response = __miniAMcpWikiWriteSection(p, request.section, request.content)
  else if (request.operation === "ingest") {
    global.__mini_a_ingest_lib_mode = true
    load("js/wiki/mini-a-ingest.js")
    var ingest = new MiniAIngest({
      usewiki: true, wikiaccess: "rw", wikiroot: request.config.root, wikimanager: wm,
      ingestsource: request.source, ingestsection: "docs", ingestmode: "raw", wikiretrievalv2: false
    }, function() {})
    response = ingest.run()
  }
  else if (request.operation === "recover") {
    if (!global.__miniAWikiKnowledge) load("js/wiki/mini-a-wiki-knowledge.js")
    global.__miniAWikiKnowledge.install(wm)
    response = wm.knowledgeRecoverMove()
  } else if (request.operation === "delete") response = wm.delete(p, options)
  else response = wm.write(p, request.content, __, options)
} catch(e) {
  response = e.wikiMutation || { ok: false, error: String(e.message || e) }
} finally {
  if (wm) wm.close()
  io.writeFileJSON(argsFile + ".out", { response: response, published: published })
}
