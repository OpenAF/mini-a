// Identify the inputs actually read by the offline utility, including the displayed wiki name.
WikiStudio.graphInputs = function(config, w) {
  var snapshot = w.root + "/.mini-a-wiki-graph/graph.json"
  WikiStudio.noLinks(snapshot)
  var hasSnapshot = io.fileExists(snapshot)
  var manifest = hasSnapshot ? {} : WikiStudio.scan(w.root, false)
  var pages = Object.keys(manifest).length
  if (hasSnapshot) {
    WikiStudio.assert(new java.io.File(snapshot).length() <= 67108864, 413, "export_limit", "Graph snapshot exceeds 64 MiB. Use the offline utility.")
    manifest.snapshot = { hash: WikiStudio.hashFile(snapshot) }
  }
  manifest.renderer = { hash: WikiStudio.hashFile(config.base + "/utils/wikiGraph.yaml") }
  manifest.title = { hash: WikiStudio.hash(JSON.stringify([w.identity, w.name])) }
  var cache = WikiStudio.privateDir(config.home + "/graph-cache/" + w.id)
  return { prefix: cache + "/" + WikiStudio.fingerprint(manifest), snapshot: hasSnapshot ? snapshot : null, pages: pages }
}

// Publish a complete HTML file before pruning older exports of the same kind.
WikiStudio.renderGraph = function(w, inputs, large) {
  var suffix = large ? "-large.html" : "-v1.html"
  var path = inputs.prefix + suffix
  WikiStudio.noLinks(path)
  if (io.fileExists(path)) return path
  var file = new java.io.File(path)
  var dir = String(file.getParent())
  var temp = dir + "/" + WikiStudio.id() + ".tmp.html"
  try {
    var runner = new MiniAWikiOps({})
    var res = runner.utility("wikiGraph", { dir: w.root, output: temp, title: w.name, embed: true })
    WikiStudio.assert(res.ok, 422, "graph_export_failed", "Graph export failed. Check the graph snapshot and retry.")
    var limit = large ? 64 * 1024 * 1024 : 8388608
    WikiStudio.assert(new java.io.File(temp).length() <= limit, 413, large ? "export_limit" : "graph_limit", large ? "Graph export exceeds 64 MiB. Use the offline utility." : "Generated graph exceeds the embedded viewer limit.")
    java.nio.file.Files.move(WikiStudio.path(temp), WikiStudio.path(path), java.nio.file.StandardCopyOption.ATOMIC_MOVE)
  } finally {
    new java.io.File(temp).delete()
  }
  io.listFiles(dir).files
    .filter(function(f) { return f.filename.endsWith(suffix) && f.filepath !== path })
    .sort(function(a, b) { return Number(b.lastModified) - Number(a.lastModified) })
    .slice(2)
    .forEach(function(f) { new java.io.File(f.filepath).delete() })
  return path
}

// The default view only starts small exports during an interactive request.
WikiStudioServer.prototype.graphHtml = function(w) {
  var inputs = WikiStudio.graphInputs(this.config, w)
  var message = "Graph exceeds the embedded viewer limit."
  WikiStudio.assert(!io.fileExists(inputs.prefix + "-large.html"), 413, "graph_limit", "A background graph export is ready.")
  if (inputs.snapshot) {
    WikiStudio.assert(new java.io.File(inputs.snapshot).length() <= 8388608, 413, "graph_limit", message)
    var g = WikiStudio.json(inputs.snapshot)
    WikiStudio.assert(isMap(g) && isMap(g.nodes) && isArray(g.edges), 422, "invalid_graph", "Invalid graph snapshot")
    WikiStudio.assert(Object.keys(g.nodes).length <= 5000 && g.edges.length <= 30000, 413, "graph_limit", message)
  }
  WikiStudio.assert(inputs.pages < 5000, 413, "graph_limit", message)
  var path = WikiStudio.renderGraph(w, inputs, false)
  var nonce = this.config.graphNonce
  return { studioHtml: io.readFileString(path).replace(/<script(?=[ >])/g, '<script nonce="' + nonce + '"').replace(/<style>/g, '<style nonce="' + nonce + '">') }
}

// Reconnect to an active export or open the artifact for the current graph revision.
WikiStudioServer.prototype.graphExport = function(req, w, role) {
  if (req.method === "POST") {
    WikiStudio.authorize(role, "admin")
    WikiStudio.fields(req.body || {}, [])
  }
  var inputs = WikiStudio.graphInputs(this.config, w)
  var path = inputs.prefix + "-large.html"
  WikiStudio.noLinks(path)
  if (req.method === "GET" && req.query && req.query.file === "true") {
    WikiStudio.assert(io.fileExists(path), 404, "export_missing", "Graph changed or the export expired. Reopen Graph to generate it again.")
    return { studioGraphFile: new java.io.FileInputStream(path) }
  }
  if (io.fileExists(path)) return { ready: true }
  if (req.method === "POST") {
    return WikiStudioJobs.publicJob(this.jobs.submit(w, "graph.export", {}, req.headers["idempotency-key"], role))
  }
  var active = this.jobs.list().filter(function(j) {
    return j.wikiId === w.id && j.operation === "graph.export" && WikiStudioJobs.terminal.indexOf(j.status) < 0
  })[0]
  return active ? WikiStudioJobs.publicJob(active) : { ready: false }
}
