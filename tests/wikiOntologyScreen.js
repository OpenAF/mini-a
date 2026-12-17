// Disposable, single-public-corpus experiment. Never loaded by the application.
load("js/wiki/mini-a-ingest-mcp.js")
load("js/memory/mini-a-embeddings.js")

// Freeze every external result before retrieval. Exercise the real MCP projection.
function screenFixture(root) {
  var data = io.readFileJSON("tests/fixtures/wiki-retrieval-v2/ontology-screen.json")
  if (io.listFiles(root).files.length) throw new Error("Provide an empty disposable directory")
  Object.keys(data.records).forEach(function(key) {
    var record = data.records[key]
    var capture = MiniAIngestAdapter.mcpBlocks({ structuredContent: merge(record, { excluded: "NEVER_INDEX" }) })
    capture.fields = MiniAIngestAdapter.mcpFields(capture.blocks)
    capture.limit = 65536
    data.pages[key] = MiniAIngestAdapter.mcpDocument(capture, Object.keys(record).map(k => [0, k]))
    if (data.pages[key].indexOf("NEVER_INDEX") >= 0) throw new Error("Projection leaked")
  })
  Object.keys(data.pages).forEach(function(key) {
    io.writeFileString(root + "/" + key + ".md", "# " + key + "\n\n" + data.pages[key] + "\n")
  })
  data.questions = []
  ;["tuning", "held-out"].forEach(function(group) {
    data[group].forEach(function(row, i) {
      data.questions.push({ id: group + i, split: group, category: row[0], query: row[1],
        support: row.slice(2).map(key => ({ path: key + ".md", anchor: data.pages[key].trim().split("\n")[0] })) })
    })
  })
  return data
}

// Reserve five slots in the benchmark only. V2 still validates and ranks every hit.
function reserveGraph(engine) {
  var search = engine._query
  engine._query = function(snapshot, query, limit, expansion, request) {
    return search.call(this, snapshot, query, Math.min(27, limit), expansion, request)
  }
}

// Build candidate hints from the revision-pinned pages of the graph control.
function screenIndex(data, root, split, emit) {
  var start = Date.now()
  var facts = []
  var types = {}
  var names = Object.keys(data.pages)
  var vectors = {}
  var nearest = {}
  var cache = new MiniAEmbeddings(root + "/.screen.mv")
  var usage = []
  function vector(text) {
    var before = cache.stats.calls
    var value = cache.get(text)
    if (cache.stats.calls > before && cache.stats.lastUsage) usage.push(cache.stats.lastUsage.tokens)
    return value
  }
  try {
    names.forEach(function(name) {
      var text = data.pages[name]
      vectors[name] = vector(name + "\n" + text)
      var type = text.match(/^(?:An? )?(\w+) is an? (kind of )?(\w+)\./i)
      if (type) {
        types[name] = type[3]
        facts.push([name, type[1], type[2] ? "subtype" : "instance", type[3]])
      }
      var edge = text.match(/(\w+) (is part of|[a-z]+(?: on)?) ([A-Z]\w+)\./)
      if (edge && edge[2] !== "is") facts.push([name, edge[1], edge[2], edge[3]])
    })
    // Compare each definition against every other definition, independently of names.
    names.forEach(function(name) {
      nearest[name] = names.filter(k => k !== name)
        .map(k => ({ key: k, score: MiniAEmbeddings.cosine(vectors[name], vectors[k]) }))
        .sort((a, b) => b.score - a.score).slice(0, 2)
    })
    // Offline query vectors measure the additional cost of semantic routing.
    data.questions.filter(q => q.split === split).forEach(function(q) {
      var v = vector(q.query)
      nearest[q.id] = names.map(k => ({ key: k, score: MiniAEmbeddings.cosine(v, vectors[k]) }))
        .sort((a, b) => b.score - a.score).slice(0, 2)
    })
  } finally {
    cache.close()
  }
  var families = {}
  facts.filter(f => types[f[1]] && types[f[3]]).forEach(function(f) {
    // A broad type signature suggests aliases for retrieval only.
    var key = (types[types[f[1]]] || types[f[1]]) + "/" + (types[types[f[3]]] || types[f[3]])
    if (!families[key]) families[key] = []
    families[key].push(f[2])
  })
  var aliases = {}
  Object.keys(families).forEach(function(key) {
    var group = families[key]
    if (group.length > 1) group.forEach(function(p) { aliases[p] = Array.from(new Set(group)) })
  })
  var catalog = facts.map(f => "- [" + f[1] + "](" + f[0] + ".md) " + f[2] + " " + f[3]).join("\n")
  io.writeFileString(root + "/.screen-catalog.txt", catalog)
  emit("experiment", { version: 2, facts: facts, aliases: aliases, nearest: nearest, usage: usage,
    calls: cache.stats.calls, millis: Date.now() - start, catalogBytes: catalog.length,
    cacheBytes: Number(new java.io.File(root + "/.screen.mv").length()) })

  // Route back to original pages. Never deliver the generated catalog as evidence.
  return function(arm, q) {
    var hints = []
    var query = q.query.toLowerCase()
    function match(term) {
      return query.indexOf(term.toLowerCase()) >= 0
    }
    function add(term) {
      if (!match(term) && hints.indexOf(term) < 0 && hints.length < 6) hints.push(term)
    }
    function enabled(id) {
      return arm === id || arm === "pair" && ["vectors", "taxonomy"].indexOf(id) >= 0 || arm === "combined" || arm.startsWith("without-") && arm !== "without-" + id
    }
    if (enabled("types")) facts.forEach(function(f) {
      if (f[2] === "instance" && match(f[3])) add(f[0])
    })
    if (enabled("predicates")) Object.keys(aliases).forEach(function(p) {
      if (match(p)) aliases[p].forEach(add)
    })
    if (enabled("taxonomy")) names.filter(match).forEach(function(k) {
      var seen = [k]
      for (var i = 0; i < 3 && types[k]; i++) {
        k = types[k]
        if (seen.indexOf(k) >= 0) throw new Error("cycle")
        seen.push(k)
        add(k)
      }
    })
    if (enabled("records")) Object.keys(data.records).forEach(function(k) {
      var r = data.records[k]
      if (match(r.id || r.key) && (!(r.type || r.kind) || match(r.type || r.kind))) {
        add(k)
        Object.keys(r).forEach(function(field) {
          if (Object.keys(data.records).filter(id => data.records[id].id === r[field]).length === 1) add(r[field])
        })
      }
    })
    if (enabled("vectors")) nearest[q.id].forEach(function(hit) { add(hit.key) })
    if (arm === "catalog") catalog.split("\n").forEach(function(line) {
      if (match(line.split(" ").pop())) add(line.split("(")[1].split(".md")[0])
    })
    return [q.query].concat(hints).join(" ")
  }
}
