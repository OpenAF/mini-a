// Trusted hosts supply the catalog and its authorizer. Never construct these from tool arguments.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")
loadLib(__miniAPath("js/memory/mini-a-embeddings.js"))
loadLib(__miniAPath("js/wiki/mini-a-ontology-layers.js"))

var MiniAFamilies = function(directory, scope, authorize) {
  var files = java.nio.file.Files
  var remote = isMap(directory) && directory.type === "s3"
  var lengths = {}
  var markers = {}
  var canonical = MiniAEmbeddings.canonical
  var ceiling = 16777216
  var namespace = sha256(String(scope))

  // Fail closed without revealing which dependency failed.
  function check(condition) {
    if (!condition) throw new Error("Knowledge base unavailable or invalid")
  }

  // Access includes the complete policy domain. The callback must bind the current wiki.
  function allow(action, pin) {
    check(isString(scope) && scope.trim().length && isFunction(authorize) && authorize(action, pin, scope) === true)
  }

  // The host owns the directory. Pins cannot select arbitrary files.
  function path(pin) {
    check(isString(pin) && /^[a-f0-9]{64}$/.test(pin))
    var file = new java.io.File(directory, pin + ".json")
    check(file.isAbsolute() && !files.isSymbolicLink(file.toPath()))
    return file
  }

  // Open the host-owned S3 backend only after a pin or publication is authorized.
  function storage() {
    return isFunction(directory.openFamilyBackend) ? directory.openFamilyBackend() : directory
  }

  // Use only an existing dedicated S3 backend. Never fall back to unconditional wiki writes.
  function publishRemote(pin, raw, slot) {
    allow("publish", pin)
    check(isString(directory.prefix) && directory.prefix.length && directory.prefix.endsWith("/"))
    var key = slot + ".json"
    try {
      if (isFunction(directory.writeIfAbsent)) {
        directory.writeIfAbsent(key, raw)
        check(storage().read(key) === raw)
      }
      else {
        var client = storage().client
        check(client && client.s3 && isFunction(client._toStringMap))
        var bytes = af.fromString2Bytes(raw)
        var args = Packages.io.minio.PutObjectArgs.builder()
          .bucket(directory.bucket)
          .object(directory.prefix + key)
          .extraHeaders(client._toStringMap({ "If-None-Match": "*" }))
          .contentType("application/json")
          .stream(new java.io.ByteArrayInputStream(bytes), bytes.length, -1)
          .build()
        client.s3.putObject(args)
      }
    } catch (error) {
      // A retry after a lost response may find an identical authorized object.
      allow("read", pin)
      check(storage().read(key) === raw)
    }
    return pin
  }

  // Reserve a name and version within one trust scope. No mutable latest pointer.
  function versionSlot(base) {
    return sha256(canonical(["family-version", namespace, base.name, base.version]))
  }

  // Read once per resolution and verify before parsing.
  function read(pin) {
    allow("read", pin)
    check(isString(pin) && /^[a-f0-9]{64}$/.test(pin))
    var raw
    if (remote) {
      check(isString(directory.prefix) && directory.prefix.length && directory.prefix.endsWith("/"))
      raw = storage().read(pin + ".json")
    } else {
      var file = path(pin)
      check(file.isFile() && file.length() <= ceiling)
      raw = io.readFileString(String(file))
    }
    check(isString(raw) && raw.length <= ceiling && sha256(raw) === pin)
    lengths[pin] = af.fromString2Bytes(raw).length
    check(lengths[pin] <= ceiling)
    var base = JSON.parse(raw)
    check([1, 2].includes(base.format) && base.scope === namespace && isArray(base.imports) && isMap(base.entries))
    validate(base)
    if (base.format === 2) {
      var slot = versionSlot(base)
      var marker = remote ? storage().read(slot + ".json") : io.readFileString(String(path(slot)))
      check(marker === pin)
      markers[pin] = slot
    }
    return base
  }

  // Validate both locally created and externally supplied artifacts.
  function validate(base) {
    check(isString(base.name) && /^[a-z][a-z0-9.-]{0,63}$/.test(base.name))
    check(Number.isSafeInteger(base.version) && base.version > 0 && base.imports.length <= 64)
    if (isDef(base.sources)) {
      check(isMap(base.sources) && Object.keys(base.sources).every(key =>
        Object.prototype.hasOwnProperty.call(base.entries, key) && isString(base.sources[key]) && base.sources[key].length <= 512))
    }
    Object.keys(base.entries).forEach(function(key) {
      check(/^(page|sections|discovery|graph|vector|advisor|definition|pattern|structure|playbook|reference|ontology):[a-zA-Z0-9_.:/-]{1,256}$/.test(key))
      var item = base.entries[key]
      // One artifact holds one ontology, so two versions of an ancestor always collide.
      if (key.startsWith("ontology:")) {
        check(key === "ontology:" + base.name)
        MiniAOntologyLayers.validate(base.name, item)
      }
      if (/^(definition|pattern):/.test(key)) check(isString(item) || isMap(item))
      if (key.startsWith("playbook:")) {
        check(isMap(item) && isString(item.predicate) && isString(item.domain) &&
          Object.keys(item).every(k => ["predicate", "domain", "kind", "requires"].includes(k)))
        if (isDef(item.kind)) check(isString(item.kind) && item.kind.length <= 64)
        if (isDef(item.requires)) check(isMap(item.requires) && Object.keys(item.requires).length <= 32 &&
          Object.keys(item.requires).every(field => field.length <= 128 &&
            ["number", "integer", "string", "boolean", "object", "array"].includes(item.requires[field])))
      }
      if (key.startsWith("reference:")) check(isMap(item) && isString(item.scope) && item.scope.length &&
        isArray(item.citations) && item.citations.length)
    })
  }

  // Selection applies to the whole imported subtree. Missing labels cannot bypass a subset.
  function reference(value) {
    var ref = isString(value) ? { pin: value } : value
    check(isMap(ref) && isString(ref.pin) && /^[a-f0-9]{64}$/.test(ref.pin))
    check(Object.keys(ref).every(k => ["pin", "keys", "modules", "sources"].includes(k)))
    for (var field of ["keys", "modules", "sources"]) {
      if (isDef(ref[field])) check(isArray(ref[field]) && ref[field].length <= 4096 &&
        ref[field].every(v => isString(v) && v.length && v.length <= 512))
    }
    return ref
  }

  // Build and check one artifact without writing it.
  function artifact(name, version, entries, imports, sources) {
    var base = { format: 2, scope: namespace, name: name, version: version, imports: imports || [], entries: entries }
    check(isMap(entries) && isArray(base.imports))
    if (sources) base.sources = sources
    validate(base)
    return base
  }

  function serialize(base) {
    var raw = canonical(JSON.parse(JSON.stringify(base)))
    check(af.fromString2Bytes(raw).length <= ceiling)
    return raw
  }

  // The pin that a publication would have in this scope.
  this.digest = function(name, version, entries, imports) {
    return sha256(serialize(artifact(name, version, entries, imports)))
  }

  // Name one version without resolving its parents.
  this.describe = function(pin) {
    var base = read(pin)
    return { pin: pin, name: base.name, version: base.version, ontology: isDef(base.entries["ontology:" + base.name]) }
  }

  // Find a published version by name. Only an operator or a publisher may look for one.
  this.find = function(name, version) {
    allow("publish", null)
    var slot = versionSlot({ name: name, version: version })
    var pin
    if (remote) {
      if (!storage().exists(slot + ".json")) return
      pin = storage().read(slot + ".json")
    } else {
      var file = path(slot)
      if (!file.exists()) return
      check(file.isFile() && file.length() === 64)
      pin = io.readFileString(String(file))
    }
    check(isString(pin) && /^[a-f0-9]{64}$/.test(pin))
    return pin
  }

  // List whole ontologies, ancestors first. Unlike resolve, this keeps what each layer says apart.
  this.layers = function(pins, action) {
    var bases = new Map()
    var closures = new Map()
    var layers = new Map()
    var routes = new Map()
    var active = new Set()

    // A filter selects an ontology with all its ancestors, or not at all.
    function follow(value, trail) {
      var ref = reference(value)
      var found = visit(ref.pin, trail)
      if (isDef(ref.sources) || isDef(ref.modules) && !ref.modules.includes("ontology")) return { above: [], all: new Set() }
      if (isUnDef(ref.keys)) return found
      var wanted = Array.from(found.all).filter(pin => ref.keys.includes("ontology:" + layers.get(pin).name))
      if (!wanted.length) return { above: [], all: new Set() }
      if (wanted.length !== found.all.size) MiniAOntologyLayers.fail("layer_import_filtered", trail.join(" > "))
      return found
    }

    function visit(pin, trail) {
      check(!active.has(pin))
      if (closures.has(pin)) return closures.get(pin)
      check(active.size < 16 && bases.size < 64)
      if (action) allow(action, pin)
      active.add(pin)
      var base = read(pin)
      bases.set(pin, base)
      var label = base.name + "@" + base.version
      var above = new Set()
      var all = new Set()
      base.imports.forEach(function(value) {
        var found = follow(value, trail.concat(label))
        found.above.forEach(parent => above.add(parent))
        found.all.forEach(parent => all.add(parent))
      })
      active.delete(pin)
      var item = base.entries["ontology:" + base.name]
      // An artifact without an ontology only passes its parents on.
      var result = { above: Array.from(above), all: all }
      if (item) {
        var route = trail.concat(label).join(" > ")
        if (routes.has(base.name)) MiniAOntologyLayers.fail("layer_version_conflict", routes.get(base.name) + " and " + route)
        routes.set(base.name, route)
        layers.set(pin, { pin: pin, name: base.name, version: base.version, entry: item, parents: result.above,
          digest: MiniAOntologyLayers.digest(base.name, base.version, item, result.above.map(parent => layers.get(parent).digest)) })
        all.add(pin)
        result = { above: [pin], all: all }
      }
      closures.set(pin, result)
      return result
    }

    check(isArray(pins) && pins.length <= 64)
    var selected = new Set()
    pins.forEach(value => follow(value, []).all.forEach(pin => selected.add(pin)))
    // Layers were added after all their parents.
    return Array.from(layers.values()).filter(layer => selected.has(layer.pin))
  }

  // Verify a complete immutable dependency closure before accepting a new publication.
  this.publish = function(name, version, entries, imports, sources) {
    allow("publish", null)
    var base = artifact(name, version, entries, imports, sources)
    this.resolve(base.imports)
    var item = entries["ontology:" + name]
    if (item) MiniAOntologyLayers.verify(name, item, this.layers(base.imports))
    var raw = serialize(base)
    var pin = sha256(raw)
    put(pin, raw, pin)
    put(pin, pin, versionSlot(base))
    return pin
  }

  // The marker is the commit point. Repeating the same write repairs an interrupted publication.
  function put(pin, raw, slot) {
    allow("publish", pin)
    if (remote) return publishRemote(pin, raw, slot)
    var file = path(slot)
    files.createDirectories(file.getParentFile().toPath())
    var temp = java.io.File.createTempFile(".base-", ".tmp", file.getParentFile())
    try {
      var stream = new java.io.FileOutputStream(temp)
      try {
        stream.write(af.fromString2Bytes(raw))
        stream.getFD().sync()
      } finally {
        stream.close()
      }
      allow("publish", pin)
      try {
        files.createLink(file.toPath(), temp.toPath())
      } catch (error) {
        check(file.isFile() && io.readFileString(String(file)) === raw)
      }
    } finally {
      temp.delete()
    }
    return pin
  }

  // Resolve each artifact once. Keep all import paths until their individual filters
  // have been applied, so a narrow first branch cannot mask a wider diamond branch.
  this.resolve = function(pins, modules) {
    var nodes = new Map()
    var active = new Set()
    var entries = {}
    var origins = {}
    var conflicts = {}
    var dependencies = {}
    var versions = {}
    var bytes = 0
    var work = 0

    // A selected record retains its original source label and digest.
    function project(value) {
      var ref = reference(value)
      var records = visit(ref.pin)
      work += records.length
      check(work <= 500000)
      return records.filter(function(row) {
        return (!ref.modules || ref.modules.includes(row.kind)) &&
          (!ref.keys || ref.keys.includes(row.key)) && (!ref.sources || ref.sources.includes(row.source))
      })
    }

    // Reject cycles even if an import selects zero entries.
    function visit(pin) {
      check(!active.has(pin))
      if (nodes.has(pin)) return nodes.get(pin)
      check(active.size < 16 && nodes.size + active.size < 64)
      active.add(pin)
      var base = read(pin)
      bytes += lengths[pin]
      check(bytes <= ceiling * 2)
      dependencies[pin] = base.imports.map(v => reference(v).pin)
      versions[pin] = { name: base.name, version: base.version }
      var rows = new Set()
      base.imports.forEach(value => project(value).forEach(row => rows.add(row)))
      Object.keys(base.entries).forEach(function(key) {
        var kind = key.split(":")[0]
        if (modules && !modules.includes(kind)) return
        rows.add({ key: key, kind: kind, pin: pin, source: base.sources && base.sources[key], value: base.entries[key] })
      })
      active.delete(pin)
      nodes.set(pin, Array.from(rows))
      return nodes.get(pin)
    }

    try {
      check(isArray(pins) && pins.length <= 64)
      var selected = new Set()
      pins.forEach(value => project(value).forEach(row => selected.add(row)))
      selected.forEach(function(row) {
        var key = row.key
        if (!origins[key]) origins[key] = []
        origins[key].push(row.pin)
        if (conflicts[key] || key in entries && canonical(entries[key]) !== canonical(row.value)) {
          conflicts[key] = origins[key]
          delete entries[key]
        } else entries[key] = row.value
      })
      // Two manual publishers can choose different keys for the same constraint.
      // Compare semantics within a namespace and scope, preserving all conflicting origins.
      var statements = new Map()
      Object.keys(entries).forEach(function(key) {
        if (!/^(reference|definition):/.test(key)) return
        var item = entries[key]
        if (!isMap(item) || !isString(item.subject) || !isDef(item.object)) return
        var singular = ["domainClass", "rangeClass", "maxCardinality", "inverseOf"].includes(item.predicate)
        if (!singular && !["mapsTo", "notMapsTo"].includes(item.predicate)) return
        var space = key.split("/")[0]
        var statement = canonical([space, item.scope, item.subject, singular ? item.predicate : item.object])
        var value = canonical(singular ? item.object : item.predicate)
        if (!statements.has(statement)) statements.set(statement, { values: new Set(), keys: [] })
        var group = statements.get(statement)
        group.values.add(value)
        group.keys.push(key)
      })
      statements.forEach(function(group) {
        if (group.values.size < 2) return
        group.keys.forEach(function(key) {
          conflicts[key] = origins[key]
          delete entries[key]
        })
      })
      return { entries: entries, origins: origins, conflicts: conflicts, dependencies: dependencies, versions: versions }
    } catch (error) {
      check(false)
    }
  }

  // Mirror the authorized closure to an independent catalog. Destination publication
  // and subsequent offline reads require separate grants. Never silently fail over.
  this.mirror = function(pins, destination) {
    var view = this.resolve(pins)
    var copied = new Set()
    function transfer(pin) {
      if (copied.has(pin)) return
      allow("export", pin)
      view.dependencies[pin].forEach(transfer)
      var base = read(pin)
      check(base.format === 2)
      check(destination.publish(base.name, base.version, base.entries, base.imports, base.sources) === pin)
      copied.add(pin)
    }
    Object.keys(view.dependencies).forEach(transfer)
    return copied.size
  }

  // An operation-local capture is never published automatically. Contract identifies model,
  // parser, policy, source dependencies and any inherited revisions affecting the computation.
  this.session = function(pins, contract, capture, modules) {
    check(isString(contract) && contract.trim().length)
    var view = this.resolve(pins, modules)
    check(!Object.keys(view.conflicts).length)
    var stamps = {}
    Object.keys(view.dependencies).forEach(function(pin) {
      if (remote) return
      var file = path(pin)
      stamps[pin] = [Number(file.length()), Number(file.lastModified())]
    })
    var captured = new java.util.concurrent.ConcurrentHashMap()
    var labels = new java.util.concurrent.ConcurrentHashMap()
    var hits = new java.util.concurrent.atomic.AtomicInteger()
    var counters = new java.util.concurrent.ConcurrentHashMap()

    // Recheck the whole closure on each use, including revocation during a batch.
    function verify() {
      Object.keys(view.dependencies).forEach(function(pin) {
        allow("read", pin)
        if (markers[pin]) {
          var slot = markers[pin]
          check((remote ? storage().read(slot + ".json") : io.readFileString(String(path(slot)))) === pin)
        }
        if (remote) {
          check(storage().exists(pin + ".json"))
          return
        }
        var file = path(pin)
        check(file.isFile() && Number(file.length()) === stamps[pin][0] && Number(file.lastModified()) === stamps[pin][1])
      })
    }

    // Only portable outputs are recorded, never local ownership or receipts.
    return {
      hits: hits,
      count: function(kind) {
        verify()
        var value = counters.get(kind)
        return value === null ? 0 : Number(value.get())
      },
      key: function(kind, input) {
        return kind + ":" + sha256(canonical([namespace, contract, input]))
      },
      lookup: function(key) {
        verify()
        if (!Object.prototype.hasOwnProperty.call(view.entries, key)) return __
        hits.incrementAndGet()
        var kind = key.split(":")[0]
        counters.putIfAbsent(kind, new java.util.concurrent.atomic.AtomicInteger())
        counters.get(kind).incrementAndGet()
        return JSON.parse(JSON.stringify(view.entries[key]))
      },
      record: function(key, value, source) {
        if (capture !== true) return
        verify()
        allow("capture", null)
        if (isString(source)) labels.put(key, source)
        captured.put(key, JSON.stringify(value))
      },
      sources: function() {
        verify()
        allow("capture", null)
        var result = {}
        var keys = labels.keySet().iterator()
        while (keys.hasNext()) {
          var key = String(keys.next())
          result[key] = String(labels.get(key))
        }
        return result
      },
      review: function() {
        verify()
        allow("capture", null)
        var result = {}
        var keys = captured.keySet().iterator()
        while (keys.hasNext()) {
          var key = String(keys.next())
          result[key] = JSON.parse(String(captured.get(key)))
        }
        return result
      }
    }
  }
}

// Compare declared structures only. Names are candidates, never proof of identity.
MiniAFamilies.plan = function(view, local) {
  var canonical = MiniAEmbeddings.canonical
  var shapes = {}
  var inheritedShapes = new Map()
  var expected = new Set()
  var rows = []
  var inherited = view.entries
  var keys = Object.keys(inherited).filter(k => k.startsWith("structure:"))
  if (keys.length > 4096 || Object.keys(local).length > 4096) throw new Error("Narrow the selected modules")

  // Exclude only the local identifier. Direction, role and declared constraints remain significant.
  function descriptor(field) {
    var value = Object.assign({}, field)
    delete value.name
    return canonical(value)
  }

  // Match columns by type and constraints, retaining directed input/output roles.
  function shape(item) {
    if (!item || !isArray(item.fields) || !item.fields.length || item.fields.length > 512) return
    if (!item.fields.every(f => isMap(f) && isString(f.name) && isString(f.type) && f.type.length)) return
    return sha256(canonical([item.kind, item.fields.map(descriptor).sort()]))
  }

  keys.forEach(function(key) {
    var hash = shape(inherited[key])
    inheritedShapes.set(key, hash)
    expected.add(key)
    if (!hash) return
    if (!shapes[hash]) shapes[hash] = []
    shapes[hash].push(key)
  })
  Object.keys(local).sort().forEach(function(key) {
    var item = local[key]
    var prior = inherited[key]
    // Reuse a computed shape only after comparing the full schema, including its digest.
    // A changed schema carrying a stale digest must still be inspected.
    var same = prior && item && canonical(prior) === canonical(item)
    var hash = same ? inheritedShapes.get(key) : shape(item)
    var matches = shapes[hash] || []
    var status = "new"
    if (!item || item.available === false) status = "unavailable"
    else if (view.conflicts[key]) status = "contradictory"
    else if (same && /^[a-f0-9]{64}$/.test(item.digest)) status = "exact"
    else if (prior && hash && inheritedShapes.get(key) !== hash) status = "changed"
    else if (prior && item.kind === "wiki-header-v1" && isArray(item.fields) && !item.fields.length &&
      inheritedShapes.has(key) && inheritedShapes.get(key)) status = "changed"
    else if (matches.length) status = "structural"
    else if (prior) status = "unconfirmed"
    expected.delete(key)
    var row = { key: key, status: status, candidates: matches.slice(0, 8), ambiguous: matches.length > 1 }
    // Propose field pairs only when the descriptor is unique on both sides.
    if (status === "structural" && matches.length === 1) {
      var names = new Map()
      var multiplicity = new Map()
      var localNames = new Map()
      var inheritedNames = new Map()
      item.fields.forEach(function(field) {
        var type = descriptor(field)
        localNames.set(field.name, (localNames.get(field.name) || 0) + 1)
        multiplicity.set(type, (multiplicity.get(type) || 0) + 1)
      })
      inherited[matches[0]].fields.forEach(function(field) {
        var signature = descriptor(field)
        inheritedNames.set(field.name, (inheritedNames.get(field.name) || 0) + 1)
        names.set(signature, names.has(signature) ? null : field.name)
      })
      row.mappings = []
      item.fields.forEach(function(field) {
        var type = descriptor(field)
        var name = names.get(type)
        // The same FK target may recur across roles. Preserve the shape and withhold ambiguous bindings.
        if (isString(name) && multiplicity.get(type) === 1 &&
            localNames.get(field.name) === 1 && inheritedNames.get(name) === 1) {
          row.mappings.push({ from: name, to: field.name, verified: false })
        }
      })
      row.unresolved = item.fields.length - row.mappings.length
    }
    rows.push(row)
  })
  expected.forEach(key => rows.push({ key: key, status: "unconfirmed", candidates: [] }))
  return rows
}

// Do not label structural similarity as local evidence, even for an identical schema.
MiniAFamilies.report = function(rows) {
  var counts = {}
  rows.forEach(function(row) {
    counts[row.status] = (counts[row.status] || 0) + 1
  })
  return { ok: true, counts: counts, rows: rows.slice(0, 100), partial: rows.length > 100, localEvidence: false }
}

// Keep the destination's complete authorized inventory. Reserve every fourth slot for independent work.
MiniAFamilies.order = function(tasks, view, local, plan) {
  var rows = plan || MiniAFamilies.plan(view, local)
  var priorities = {}
  rows.forEach(function(row) {
    // Resolve renamed and ambiguous candidates ahead of stable same-name matches.
    if (["changed", "new", "contradictory"].includes(row.status)) priorities[row.key] = 4
    else if (row.status === "structural") priorities[row.key] = row.ambiguous || !row.candidates.includes(row.key) ? 3 : 2
    else priorities[row.key] = 0
  })
  // Match a bounded vocabulary against already inspected metadata, never page bodies or tool arguments.
  var terms = new Set()
  var predicates = new Set()
  function words(value) {
    return String(value || "").slice(0, 512).toLowerCase().match(/[a-z0-9_]{3,64}/g) || []
  }
  Object.keys(view.entries).filter(key => /^(pattern|definition):/.test(key)).sort().slice(0, 256).forEach(function(key) {
    var row = view.entries[key]
    if (key.startsWith("pattern:") && row.predicate) predicates.add(row.predicate)
    if (key.startsWith("definition:")) {
      words(row.subject || key.split("/").pop()).forEach(word => terms.add(word))
      if (row.predicate === "aliasOf") words(row.object).forEach(word => terms.add(word))
    }
  })
  var pageShapes = Object.keys(local).some(key => key.startsWith("structure:wiki.page/"))
  var queue = tasks.map(function(task, index) {
    var key = task.source.id + "/" + task.rule.name
    var pattern = view.entries["playbook:" + task.rule.name]
    var guided = pattern && pattern.predicate === task.rule.predicate && pattern.domain === task.source.domain
    if (guided && pattern.kind) guided = pattern.kind === task.rule.kind
    if (guided && pattern.requires) {
      var schema = local["structure:" + key]
      guided = schema && Object.keys(pattern.requires).every(field =>
        schema.fields.some(property => property.name === field && property.type === pattern.requires[field]))
    }
    var name = task.page ? task.page.path + " " + task.page.title : task.rule.name
    var related = predicates.has(task.rule.predicate) || terms.size && words(name).some(word => terms.has(word))
    var identity = task.page && pageShapes ? MiniAFamilies.pageKey(task.page.path) : "structure:" + key
    return { task: task, index: index, score: (priorities[identity] || 0) + (guided || related ? 1 : 0) }
  })
  var sorted = queue.slice().sort((a, b) => b.score - a.score || a.index - b.index)
  var used = new Set()
  var out = []
  var next = 0
  var independent = 0
  while (out.length < queue.length) {
    while (used.has(sorted[next])) next++
    while (used.has(queue[independent])) independent++
    var item = out.length % 4 === 3 ? queue[independent] : sorted[next]
    used.add(item)
    out.push(item.task)
  }
  return out
}

// Compare authorized snapshots. Commonality never implies independent evidence or promotion.
MiniAFamilies.compare = function(views) {
  if (views.length < 2) throw new Error("Choose at least two snapshots")
  var keys = new Set()
  var disputes = new Set()
  views.forEach(function(view) {
    Object.keys(view.entries).forEach(k => keys.add(k))
    Object.keys(view.conflicts || {}).concat(view.disputed || []).forEach(k => disputes.add(k))
  })
  var result = { common: {}, optional: [], disputed: Array.from(disputes) }
  keys.forEach(function(key) {
    if (disputes.has(key)) return
    var values = views.map(v => v.entries[key]).filter(isDef)
    if (new Set(values.map(MiniAEmbeddings.canonical)).size > 1) result.disputed.push(key)
    else if (values.length < views.length) result.optional.push(key)
    else result.common[key] = values[0]
  })
  return result
}

// Preview a three-way update. Explicit exclusions are suppression only.
MiniAFamilies.compose = function(before, after, overlay) {
  var canonical = MiniAEmbeddings.canonical
  var entries = Object.assign({}, after.entries)
  var conflicts = Object.assign({}, after.conflicts)
  var states = {}
  Object.keys(entries).forEach(function(key) {
    states[key] = key.startsWith("pattern:") ? "hypothesis" : "inherited"
  })
  Object.keys(overlay).forEach(function(key) {
    if (!/^(definition|pattern|structure|reference|playbook):/.test(key)) throw new Error("Invalid overlay")
    var edit = overlay[key]
    var prev = canonical(before.entries[key])
    var next = canonical(after.entries[key])
    if (edit.exclude === true) {
      states[key] = "suppressed"
      delete entries[key]
    } else if (conflicts[key] || prev !== next && canonical(edit.value) !== next && edit.acceptedDigest !== sha256(String(next))) {
      conflicts[key] = { previous: before.entries[key], incoming: after.entries[key], local: edit.value }
      states[key] = "disputed"
      delete entries[key]
    } else {
      entries[key] = edit.value
      states[key] = edit.copied ? key.startsWith("pattern:") ? "hypothesis" : "materialized" : "local"
    }
  })
  return { entries: entries, states: states, conflicts: conflicts }
}

// Check the startup file and re-read it for revocations without exposing its contents in errors.
MiniAFamilies.readGrants = function(file) {
  try {
    var grants = io.readFileJSON(file)
    if (isArray(grants) && grants.every(row => isMap(row))) return grants
  } catch (ignore) {
    // Use the same error for unreadable files and malformed grants.
  }
  throw new Error("Expected a readable JSON array of family grants")
}

// Host-managed grants bind one canonical root to a private catalog and an explicit allowlist.
// The selection is outside the wiki so a page upload cannot change inheritance.
MiniAFamilies.host = function(cfg, grantsPath) {
  var file = grantsPath || getEnv("MINIA_FAMILY_GRANTS")
  if (!file || cfg.backend !== "fs" || cfg.__catalog || !cfg.root) return
  var root = String(new java.io.File(cfg.root).getCanonicalPath())
  if (isDef(cfg.fileallow) && !new MiniAFileAccess(cfg.fileallow).allows(root)) return

  // A root has exactly one policy or stays standalone.
  function grant() {
    var matches = MiniAFamilies.readGrants(file).filter(row => row.root === root)
    if (matches.length > 1) throw new Error("Ambiguous family grant")
    return matches[0]
  }

  var policy = grant()
  if (!policy) return
  if (!isArray(policy.pins) || !isString(policy.scope) || !policy.scope.trim() || !isString(policy.contract) || !policy.contract.trim()) {
    throw new Error("Invalid family grant")
  }
  var id = sha256(JSON.stringify([root, policy.scope, policy.identity || ""]))
  var folder = new java.io.File(policy.directory).getCanonicalFile()
  var location = String(folder.getCanonicalPath())
  if (!new java.io.File(policy.directory).isAbsolute() || location === root || location.startsWith(root + "/") || root.startsWith(location + "/")) {
    throw new Error("Use a separate catalog directory")
  }
  if (!folder.isDirectory()) throw new Error("Create the private catalog directory first")
  var selection = new java.io.File(folder, id + ".selection")
  var files = java.nio.file.Files
  var modules = ["definition", "pattern", "structure", "reference", "playbook", "page", "sections", "discovery", "graph", "advisor", "vector", "ontology"]

  // Do not allow arbitrary digests, including parents outside the host grant.
  function allowed(action, pin) {
    var current = grant()
    return current && String(new java.io.File(policy.directory).getCanonicalPath()) === location && current.directory === policy.directory && current.scope === policy.scope &&
      current.contract === policy.contract && current.identity === policy.identity &&
      MiniAEmbeddings.canonical(current.s3) === MiniAEmbeddings.canonical(policy.s3) &&
      (action === "select" ? current.select === true : action === "publish" ? current.publish === true :
        action === "capture" ? current.publish === true && current.capture === true && cfg.access === "rw" :
        action === "read" && current.pins.includes(pin))
  }

  // Keep mutable selections and private drafts local. Catalog credentials are
  // resolved exclusively from the host environment, never request parameters.
  var store = location
  var backend
  if (isDef(policy.s3)) {
    var config = policy.s3
    if (!isMap(config) || !isString(config.url) || !/^(?:https:\/\/[^/@]+|http:\/\/127\.0\.0\.1:[0-9]+)\/?$/.test(config.url) ||
        !isString(config.prefix) || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/$/.test(config.prefix) ||
        !isString(config.bucket) || !config.bucket.trim() || !isString(config.profile) || !/^[A-Z0-9_]{1,48}$/.test(config.profile)) {
      throw new Error("Invalid family storage profile")
    }
    store = { type: "s3", prefix: config.prefix, bucket: config.bucket, openFamilyBackend: function() {
      if (backend) return backend
      var prefix = "MINIA_FAMILY_S3_" + config.profile
      var access = getEnv(prefix + "_ACCESS")
      var secret = getEnv(prefix + "_SECRET")
      if (!access || !secret) throw new Error("Family storage unavailable")
      try {
        backend = MiniAWikiManager.prototype._makeS3Backend.call({ _auditRetrieval: function() {} }, {
          bucket: config.bucket, prefix: config.prefix, region: config.region, url: config.url, accessKey: access, secret: secret })
        return backend
      } catch (ignore) {
        throw new Error("Family storage unavailable")
      }
    } }
  }
  var catalog = new MiniAFamilies(store, policy.scope, allowed)

  // Keep the last known selection for explicit rollback. Empty means standalone.
  function read() {
    if (!selection.exists()) return { revision: 0, current: { pins: [] } }
    if (files.isSymbolicLink(selection.toPath())) throw new Error("Invalid selection")
    return unpack(io.readFileJSON(String(selection)))
  }

  // Each revision repeats almost all exceptions, so the file holds every record once and the revisions refer to it.
  function pack(state) {
    var records = {}
    var shrink = function(value) {
      var out = Object.assign({}, value)
      ;["exceptions", "meanings"].forEach(key => isArray(out[key]) && (out[key] = out[key].map(function(e) {
        var id = sha256(MiniAEmbeddings.canonical(e)).slice(0, 32)
        records[id] = e
        return id
      })))
      return out
    }
    var out = Object.assign({}, state, { current: shrink(state.current), history: state.history.map(row => Object.assign({}, row, { selection: shrink(row.selection) })) })
    return Object.keys(records).length ? Object.assign(out, { records: records }) : out
  }

  function unpack(state) {
    // Files written before names could be decided call the records exceptions.
    var records = isMap(state) && (state.records || state.exceptions)
    if (!isMap(records)) return state
    var expand = function(value) {
      var out = Object.assign({}, value)
      ;["exceptions", "meanings"].forEach(key => isArray(out[key]) && (out[key] = out[key].map(function(id) {
        var e = records[id]
        if (!(key === "meanings" ? MiniAOntologyLayers.validMeaning(e) : MiniAOntologyLayers.validException(e, true))) throw new Error("Invalid selection")
        return e
      })))
      return out
    }
    var out = Object.assign({}, state, { current: expand(state.current), history: (state.history || []).map(row => Object.assign({}, row, { selection: expand(row.selection) })) })
    delete out.records
    delete out.exceptions
    return out
  }

  // The date decides when an exception needs another look.
  function today() {
    return new Date().toISOString().slice(0, 10)
  }

  // Selection changes are serialized across processes and compare the reviewed revision.
  function save(revision, current) {
    if (!allowed("select") || cfg.access !== "rw" || files.isSymbolicLink(new java.io.File(String(selection) + ".lock").toPath())) throw new Error("Family selection denied")
    var lock = new java.io.RandomAccessFile(String(selection) + ".lock", "rw")
    try {
      if (!lock.getChannel().tryLock()) throw new Error("Family selection busy")
      var state = read()
      if (state.revision !== revision) throw new Error("Selection changed. Reload families.")
      var history = (state.history || []).concat([{ revision: state.revision, selection: state.current }]).slice(-32)
      var replacement = pack({ revision: revision + 1, current: current, history: history })
      if (af.fromString2Bytes(JSON.stringify(replacement)).length > 8388608) throw new Error("Selection history too large")
      __miniAWikiMaintenanceJson(String(selection), replacement)
    } finally {
      lock.close()
    }
  }

  // Scope all root imports to the selected source labels. Labels are exact and
  // are not interpreted as paths. Nested selectors may narrow a parent further.
  function references(current) {
    return current.sources && current.sources.length ?
      current.pins.map(pin => ({ pin: pin, sources: current.sources })) : current.pins
  }

  // Peers require reciprocal host grants. A caller cannot provide a new root.
  function peer(alias) {
    var active = grant()
    var path = active && active.peers && active.peers[alias]
    if (!isString(path) || String(new java.io.File(path).getCanonicalPath()) !== path || path === root ||
        !new MiniAFileAccess(cfg.fileallow).allows(path)) throw new Error("Peer unavailable")
    var grants = MiniAFamilies.readGrants(file).filter(row => row.root === path)
    if (grants.length !== 1 || grants[0].scope !== policy.scope || !isArray(grants[0].shareWith) ||
        !grants[0].shareWith.includes(root)) throw new Error("Peer unavailable")
    return new MiniAWikiOps({ wikiroot: path, wikiaccess: "ro", fileallow: cfg.fileallow,
      wikiretrievalv2: true, wikiontology: true })
  }

  // Give operators bounded, deterministic comparisons without a model call.
  function suggestions(runner, current, params) {
    var rows = []
    var candidates = policy.pins.slice(0, 16)
    var words = String(params.query || "").toLowerCase().slice(0, 256).match(/[a-z0-9_]{2,64}/g) || []
    var inventory = MiniAWikiOps.parse(params.inventory)
    if (Object.keys(inventory).length > 128 || !Object.keys(inventory).every(k => k.startsWith("structure:"))) {
      throw new Error("Choose up to 128 structures")
    }
    var signatures = new Set()
    if (MiniAWikiManager.integrationSettings(cfg, root).wikiontology && !words.length && !params.inventory) {
      var local = MiniAFamilies.fromWiki(runner, "local")
      signatures = new Set(Object.values(local.entries).map(MiniAEmbeddings.canonical))
    }
    candidates.forEach(function(pin) {
      if (!allowed("read", pin)) return
      try {
        var view = catalog.resolve([pin], ["definition", "pattern", "structure"])
        var values = Object.values(view.entries)
        var overlap = values.filter(item => signatures.has(MiniAEmbeddings.canonical(item))).length
        var structure = params.inventory ? MiniAFamilies.plan(view, inventory)
          .filter(row => ["structural", "exact"].includes(row.status)).length : 0
        var text = view.versions[pin].name + " " + Object.keys(view.entries).slice(0, 256)
          .map(k => k + " " + JSON.stringify(view.entries[k]).slice(0, 512)).join(" ").toLowerCase()
        var lexical = new Set(words.filter(word => text.includes(word))).size
        rows.push({ pin: pin, version: view.versions[pin], overlap: overlap, lexical: lexical, structure: structure, total: values.length,
          conflicts: Object.keys(view.conflicts).length, selected: current.pins.includes(pin) })
      } catch (ignore) {
        // Do not distinguish a missing object from a withheld parent.
      }
    })
    return { ok: true, suggestions: rows.sort((a, b) => b.structure - a.structure || b.overlap - a.overlap || b.lexical - a.lexical), partial: policy.pins.length > 16 }
  }

  // Expose only descriptive entries. Large opaque computation records stay private.
  function inspect(current, previous) {
    if (current.materialized && grant()?.materialize !== true) throw new Error("Materialization grant required")
    var view = catalog.resolve(references(current), current.modules)
    var visible = {}
    var origins = {}
    var counts = {}
    Object.keys(view.entries).forEach(function(key) {
      var kind = key.split(":")[0]
      counts[kind] = (counts[kind] || 0) + 1
      if (["definition", "pattern", "reference", "structure"].includes(kind)) {
        visible[key] = view.entries[key]
        origins[key] = view.origins[key]
      }
    })
    var before = previous ? catalog.resolve(references(previous), previous.modules) : view
    var composed = MiniAFamilies.compose(before, view, current.overlay || {})
    var effective = {}
    Object.keys(composed.entries).forEach(function(key) {
      if (key in visible || current.overlay && current.overlay[key]) effective[key] = composed.entries[key]
    })
    var states = {}
    Object.keys(composed.states).forEach(function(key) {
      if (key in visible || current.overlay && current.overlay[key]) states[key] = composed.states[key]
    })
    var result = { states: states, origins: origins, dependencies: view.dependencies, versions: view.versions, counts: counts, inherited: visible, effective: effective,
      conflicts: Object.keys(composed.conflicts) }
    var ontologies = describeLayers(current)
    return ontologies ? Object.assign(result, ontologies) : result
  }

  // Count the selected ontologies. A source filter leaves them out, which would otherwise go unnoticed.
  function describeLayers(current) {
    if (current.modules && !current.modules.includes("ontology")) return
    var layers = catalog.layers(current.pins)
    var own = current.exceptions || []
    // Without an ontology the exceptions wait, like the local overlay does.
    if (!layers.length) return own.length ? { exceptionsWaiting: own.length } : __
    if (current.sources && current.sources.length) return { ontologies: [], ontologiesOmitted: layers.length }
    // Combining them here refuses layers that cannot work together before they are selected.
    var combined = MiniAOntologyLayers.combine(layers, own, today(), current.meanings)
    var records = new Map(own.map(e => [e.target.ref, e]))
    return { ontologies: layers.map(MiniAOntologyLayers.summary), ontologyIssues: combined.issues,
      exceptions: combined.exceptions.map(function(row) {
        var record = row.by === "this wiki" && records.get(row.ref)
        var out = Object.assign({}, row, record ? { author: record.author, recorded: record.recorded } : {})
        delete out.ref
        return out
      }),
      sharedNames: combined.names, meanings: combined.meanings,
      ontologiesInModel: MiniAWikiManager.integrationSettings(cfg, root).wikiontology === true }
  }

  // Combine the selected ontologies for the model. Each read checks the current grant and every digest.
  function foundation() {
    var current = read().current
    if (!current.pins.length || current.modules && !current.modules.includes("ontology") || current.sources && current.sources.length) return
    var layers = catalog.layers(current.pins)
    if (layers.length) return MiniAOntologyLayers.combine(layers, current.exceptions, today(), current.meanings)
  }

  // Leave the names in the wiki, so a process without the grant knows that something is missing.
  function noteLayers(summary) {
    var state = new java.io.File(root, ".mini-a-wiki-state")
    var note = new java.io.File(state, "ontology-layers.json")
    if (files.isSymbolicLink(state.toPath()) || files.isSymbolicLink(note.toPath())) throw new Error("Invalid wiki state folder")
    if (!summary.ontologies || !summary.ontologies.length) {
      files.deleteIfExists(note.toPath())
      return
    }
    files.createDirectories(state.toPath())
    __miniAWikiMaintenanceJson(String(note), { version: 1, layers: summary.ontologies.map(layer => ({ name: layer.name, version: layer.version })) })
  }

  // A reviewed file that is already the basis has to become a layer or be undone first.
  function primaryImport() {
    var file = new java.io.File(root, ".mini-a-wiki-state/ontology-imports.json")
    if (!file.isFile()) return false
    var log = io.readFileJSON(String(file))
    return isMap(log) && isArray(log.imports) && log.imports.some(i => !i.undone && i.authority === "primary")
  }

  // Versions follow each other, so a removed or renamed item cannot slip through a gap.
  function previousLayer(name, version) {
    var earlier = catalog.find(name, version - 1)
    if (!earlier) throw new Error("Publish version " + (version - 1) + " first")
    if (!allowed("read", earlier)) throw new Error("Approve version " + (version - 1) + " in the family grant first")
    var layers = catalog.layers([earlier])
    var layer = layers.find(item => item.pin === earlier)
    if (!layer) throw new Error("Version " + (version - 1) + " holds no ontology")
    return { layer: layer, ancestors: layers.filter(item => item !== layer) }
  }

  // Keep the content of the latest version and move it to newer parents.
  function republication(p) {
    var version = Number(p.version)
    if (!Number.isSafeInteger(version) || version < 2) throw new Error("Choose the version after the latest one")
    var parents = MiniAWikiOps.items(p.parents)
    var earlier = previousLayer(p.name, version)
    var ancestors = catalog.layers(parents)
    var moved = MiniAOntologyLayers.rebase({ previous: earlier.layer.entry, oldAncestors: earlier.ancestors, ancestors: ancestors, replace: MiniAWikiOps.parse(p.replace) })
    var decided = MiniAOntologyLayers.decide({ layers: ancestors, exceptions: moved.previous.exceptions, decisions: MiniAWikiOps.parse(p.exceptions) })
    var prepared = MiniAOntologyLayers.prepare({ name: p.name, version: version, content: moved.content, ancestors: ancestors, previous: moved.previous, exceptions: decided.exceptions,
      entries: moved.entries, removals: moved.removals })
    // A parent that now has a class of the same name should usually take it over.
    prepared.unresolved = moved.unresolved.concat(prepared.unresolved, prepared.sameNames.filter(name => MiniAWikiOps.parse(p.replace)[name] !== false).map(name => ({ name: name, reason: "name_in_parent", suggestion: name })))
    var proposal = Object.assign({ parents: parents, reviewRequired: true }, prepared)
    return { proposal: proposal, digest: sha256(MiniAEmbeddings.canonical([p.name, version, proposal])) }
  }

  // Tell which selected ontologies have a newer approved version. An ancestor changes only through a new version of its child.
  function upgrades(current, summary, bases) {
    if (!summary.ontologies || !summary.ontologies.length) return []
    var approved = bases.filter(item => item.ontology)
    return summary.ontologies.map(function(layer) {
      var newest = approved.filter(item => item.name === layer.name && item.version > layer.version).sort((a, b) => b.version - a.version)[0]
      return newest && { name: layer.name, from: layer.version, to: newest.version, pin: newest.pin, direct: current.pins.includes(layer.pin) }
    }).filter(isDef)
  }

  // Name the approved versions, so a person does not have to recognize a digest.
  function approvedBases() {
    return policy.pins.slice(0, 64).map(function(pin) {
      try {
        return allowed("read", pin) && catalog.describe(pin)
      } catch (ignore) {
        // A missing version is not offered.
      }
    }).filter(item => item).map(item => ({ pin: item.pin, name: item.name, version: item.version, ontology: !!item.ontology }))
  }

  // Compare the wiki's model before and after a selection. The digest covers the selection, its revision and the model's sources.
  function ontologyReview(state, current, summary, runner, keyOnly) {
    var next = summary.ontologies && summary.ontologies.length ? MiniAOntologyLayers.combine(catalog.layers(current.pins), current.exceptions, today(), current.meanings) : __
    var old
    var lost = false
    try {
      old = foundation()
    } catch (ignore) {
      lost = true
    }
    var digests = value => value ? value.digest : ""
    if (!lost && digests(old) === digests(next)) return
    var result = runner.layerEffect(next, keyOnly)
    return { digest: sha256(MiniAEmbeddings.canonical([state.revision, current.pins, current.modules, current.sources, digests(next), result.ok ? result.snapshot : result.error])),
      effect: result.ok ? Object.assign({ available: true, partial: result.partial, currentUnavailable: result.unavailable }, result.effect) : { available: false, reason: result.error } }
  }

  // Prepare the next version of a shared ontology from this wiki's model or from a file.
  function ontologyProposal(runner, p) {
    var version = Number(p.version)
    var parents = MiniAWikiOps.items(p.parents || "")
    var ancestors = catalog.layers(parents)
    var content = p.content
    var format = p.format || __
    if (p.contentfile) {
      if (content) throw new Error("Choose content or contentfile")
      content = io.readFileString(new MiniAFileAccess(cfg.fileallow).assert(p.contentfile))
    }
    var fromWiki = !content
    if (!content) {
      var model = runner.execute(runner.spec("ontology.export", { format: "json" }))
      if (!model.ok || model.partial) throw new Error("Refresh the wiki ontology first")
      content = isString(model.data) ? model.data : JSON.stringify(model.data)
      format = "json"
    }
    var parsed
    try {
      parsed = MiniAOntologyImport.parse(content, format)
    } catch (error) {
      throw new Error(error.ontologyCode || "invalid_ontology_import")
    }

    var previous = version > 1 ? previousLayer(p.name, version).layer : __
    // This wiki's model already contains the effect of its exceptions, so they have to go with it.
    var exceptions = new Map((previous ? previous.entry.exceptions : []).map(e => [e.target.ref, e]))
    if (fromWiki && ancestors.length && (read().current.exceptions || []).length) {
      var mine = MiniAOntologyLayers.decide({ layers: ancestors, exceptions: read().current.exceptions, local: true })
      var unusable = new Set(mine.stale.map(row => row.id))
      mine.exceptions.filter(e => !unusable.has(MiniAOntologyLayers.statementId(e.target.ref))).forEach(e => exceptions.set(e.target.ref, e))
    }
    var decided = MiniAOntologyLayers.decide({ layers: ancestors, exceptions: Array.from(exceptions.values()), decisions: MiniAWikiOps.parse(p.exceptions) })
    var prepared = MiniAOntologyLayers.prepare({ name: p.name, version: version, content: parsed.content, ancestors: ancestors, previous: previous && previous.entry, exceptions: decided.exceptions,
      title: p.title, entries: MiniAWikiOps.items(p.entries || ""), renames: MiniAWikiOps.parse(p.renames), deprecate: MiniAWikiOps.parse(p.deprecate),
      removals: MiniAWikiOps.items(p.removals || "") })
    var proposal = Object.assign({ parents: parents, issues: parsed.issues, ignored: parsed.ignored, reviewRequired: true }, prepared)
    return { proposal: proposal, digest: sha256(MiniAEmbeddings.canonical([p.name, version, proposal])) }
  }

  // A review is scoped to the publishing revision even when two versions have identical wording.
  function reviewDigest(summary, key) {
    return sha256(MiniAEmbeddings.canonical([key, summary.origins[key], summary.inherited[key]]))
  }

  // Bind decisions to a precise proposal and an independently read local revision.
  // A mapping identifies a local name for review. It can never create a fact.
  function citation(runner, item) {
    if (!isString(item.path) || !/^[^@].*\.md$/i.test(item.path) || !Number.isInteger(item.line) || item.line < 1) return
    var read = runner.execute(runner.spec("wiki.read", { path: item.path, startLine: item.line, maxLines: 1 }))
    if (read.error || !read.revision || read.path !== item.path || read.lineStart !== item.line ||
        !read.body || !read.body.trim() || item.identifier && !read.body.includes(item.identifier)) return
    return read.revision
  }

  // Withhold private notes and local identifiers if the underlying page is unavailable.
  function reviews(runner, current, summary) {
    var result = {}
    Object.keys(current.reviews || {}).forEach(function(key) {
      var item = current.reviews[key]
      if (!summary.inherited[key]) return
      var matches = reviewDigest(summary, key) === item.digest
      var revision = matches && item.path ? citation(runner, item) : __
      if (!matches || item.path && revision !== item.revision) {
        result[key] = { state: matches && !revision ? "unavailable" : "stale" }
      } else {
        result[key] = Object.assign({ state: "reviewed", localEvidence: false }, item)
      }
    })
    return result
  }

  // Private scratch space is bounded to one complete snapshot per supported operation.
  var operations = ["ingest.run", "graph.build", "graph.embeddings", "graph.reconcile", "ontology.incremental",
    "dream.graph", "dream.rebuild", "dream.apply", "dream.ontology", "discovery.start", "discovery.resume", "discovery.refresh"]

  function draftFile(operation) {
    if (!operations.includes(operation) || !allowed("capture")) throw new Error("Capture unavailable")
    var file = new java.io.File(folder, sha256(JSON.stringify([id, policy.contract, operation])) + ".draft")
    if (files.isSymbolicLink(file.toPath())) throw new Error("Capture unavailable")
    return String(file)
  }

  return {
    close: function() {
      if (backend) {
        try {
          backend.close()
        } finally {
          backend = __
        }
      }
    },
    foundation: foundation,
    session: function(operation, pending) {
      var current = read().current
      var capture = !!pending && operations.includes(operation) && allowed("capture")
      if (!current.pins.length && !capture) return
      var session = catalog.session(references(current), policy.contract, capture, current.modules)
      if (capture) pending.finish = function() {
        var entries = session.review()
        var count = Object.keys(entries).length
        if (!count) return { count: 0 }
        var snapshot = { dependencies: current.pins, entries: entries, sources: session.sources() }
        if (af.fromString2Bytes(JSON.stringify(snapshot)).length > 16777216) throw new Error("Narrow the capture")
        __miniAWikiMaintenanceJson(draftFile(operation), snapshot)
        return { count: count, operation: operation }
      }
      return session
    },
    // Only the unrestricted primary MCP server may request a separate vocabulary view.
    vocabulary: function(query, limit, maxBytes) {
      if (grant()?.mcp !== true) throw new Error("Family vocabulary unavailable")
      var summary = inspect(read().current)
      var matches = []
      var term = String(query).trim().toLowerCase()
      if (!term || term.length > 256) return matches
      var remaining = Math.min(16384, maxBytes) - 128
      for (var key of Object.keys(summary.effective)) {
        if (matches.length >= Math.min(20, limit)) break
        if (!key.startsWith("definition:")) continue
        var item = { key: key, definition: summary.effective[key], localEvidence: false }
        var raw = JSON.stringify(item)
        if (!raw.toLowerCase().includes(term)) continue
        var size = af.fromString2Bytes(raw).length + 1
        if (size > remaining) continue
        remaining -= size
        matches.push(item)
      }
      return matches
    },
    order: function(tasks, pending) {
      var current = read().current
      if (!current.pins.length) return tasks
      var selected = ["playbook", "structure", "definition", "pattern"].filter(m => !current.modules || current.modules.includes(m))
      if (!selected.length) return tasks
      if (current.materialized && grant()?.materialize !== true) throw new Error("Materialization grant required")
      var base = catalog.resolve(references(current), selected)
      var view = MiniAFamilies.compose(base, base, current.overlay || {})
      Object.keys(view.entries).forEach(function(key) {
        if (!selected.includes(key.split(":")[0])) delete view.entries[key]
      })
      // Larger inventories retain ordinary exploration and bounded vocabulary guidance.
      var contracts = Object.keys(view.entries).filter(k => k.startsWith("structure:"))
      if (tasks.length > 4096 || contracts.length > 4096) {
        return MiniAFamilies.order(tasks, view, {}, [])
      }
      var inventory = MiniAFamilies.inventory(tasks, contracts.some(k => k.startsWith("structure:wiki.page/")))
      var plan = MiniAFamilies.plan(view, inventory)
      // Persist only the ordinary authorized queue. Return mapping details to this caller after reauthorization.
      if (pending) pending.delta = function() {
        if (MiniAEmbeddings.canonical(current) !== MiniAEmbeddings.canonical(read().current)) throw new Error("Selection changed")
        catalog.resolve(references(current), selected)
        return MiniAFamilies.report(plan)
      }
      return MiniAFamilies.order(tasks, view, inventory, plan)
    },
    execute: function(action, p, runner) {
      // Publish exactly the ontology that was reviewed. The wiki or the file may have changed since.
      if (["proposeOntology", "publishOntology", "republishPreview", "republish"].includes(action)) {
        if (!allowed("publish")) throw new Error("Family publication denied")
        var next = action.startsWith("republish") ? republication(p) : ontologyProposal(runner, p)
        if (["proposeOntology", "republishPreview"].includes(action)) return { ok: true, digest: next.digest, proposal: next.proposal }
        if (next.digest !== p.digest) throw new Error("Review a fresh ontology proposal")
        if (next.proposal.unresolved.length) {
          var outdated = next.proposal.unresolved.filter(row => row.reason === "stale_exception")
          if (outdated.length) throw new Error("Keep, drop or edit these exceptions first: " + outdated.slice(0, 10).map(row => row.name).join(", "))
          throw new Error((action === "republish" ? "Replace first: " : "Rename, deprecate or remove first: ") + next.proposal.unresolved.slice(0, 10).map(row => row.name).join(", "))
        }
        var layer = {}
        layer["ontology:" + p.name] = next.proposal.entry
        var pin = catalog.publish(p.name, Number(p.version), layer, next.proposal.parents)
        return { ok: true, pin: pin }
      }
      // Recompute the exact operator-reviewed projection before publishing a version.
      if (["propose", "publish"].includes(action)) {
        if (!allowed("publish")) throw new Error("Family publication denied")
        var selectedClaims = p.claims ? MiniAWikiOps.items(p.claims) : __
        var participants = MiniAWikiOps.items(p.peers || "")
        var parents = MiniAWikiOps.items(p.parents || "")
        if (participants.length > 8 || new Set(participants).size !== participants.length) throw new Error("Select up to eight distinct peers")
        var proposal
        if (p.documents) {
          if (!allowed("capture")) throw new Error("Capture unavailable")
          if (p.draft || p.manual || p.runId || selectedClaims || toBoolean(p.promote)) throw new Error("Choose one proposal source")
          var paths = MiniAWikiOps.items(p.documents)
          var snapshots = [runner].concat(participants.map(peer)).map(function(instance) {
            var session = catalog.session([], policy.contract, true)
            MiniAFamilies.documents(instance, paths, session)
            return { entries: session.review(), sources: session.sources() }
          })
          var projection = snapshots.length === 1 ? { common: snapshots[0].entries, optional: [], disputed: [] } :
            MiniAFamilies.compare(snapshots)
          var sourceMap = {}
          Object.keys(projection.common).forEach(key => sourceMap[key] = snapshots[0].sources[key])
          proposal = { entries: projection.common, optional: projection.optional, disputed: projection.disputed,
            sources: sourceMap, independentConfirmation: false, reviewRequired: true }
        } else if (p.draft) {
          if (p.manual || participants.length || p.runId || selectedClaims) throw new Error("Choose one proposal source")
          var snapshot = io.readFileJSON(draftFile(p.draft))
          catalog.resolve(snapshot.dependencies, [])
          var labels = MiniAWikiOps.items(p.sources || "")
          var kinds = MiniAWikiOps.items(p.modules || "")
          proposal = { entries: {}, sources: {}, disputed: [], reviewRequired: true }
          Object.keys(snapshot.entries).forEach(function(key) {
            var label = snapshot.sources[key]
            if (labels.length && !labels.includes(label) || kinds.length && !kinds.includes(key.split(":")[0])) return
            proposal.entries[key] = snapshot.entries[key]
            if (isString(label)) proposal.sources[key] = label
          })
        } else if (p.manual) {
          if (participants.length || p.runId || selectedClaims) throw new Error("Choose one proposal source")
          var manual = MiniAWikiOps.parse(p.manual)
          if (!Object.keys(manual).every(k => /^(definition|pattern|structure|reference|playbook):/.test(k))) throw new Error("Invalid manual module")
          proposal = { entries: manual, disputed: [], reviewRequired: true }
        } else if (p.runId) {
          if (participants.length) throw new Error("Select a single discovery run")
          var run = runner.execute(runner.spec("discovery.query", { runId: p.runId, view: "ontology" }))
          if (!run.ok || !isArray(run.edges) || run.more || run.partial) throw new Error("Choose a complete, accessible Discovery snapshot")
          proposal = MiniAFamilies.propose(run.edges.filter(e => !selectedClaims || selectedClaims.includes(e.claim)), p.name)
        } else {
          proposal = MiniAFamilies.fromWiki(runner, p.name, selectedClaims)
        }
        if (participants.length && !p.documents) {
          var runners = [runner].concat(participants.map(peer))
          var projections = [proposal].concat(runners.slice(1).map(instance => MiniAFamilies.fromWiki(instance, p.name)))
          var comparison = MiniAFamilies.compare(projections)
          var promotion = toBoolean(p.promote) === true
          proposal = { entries: comparison.common, optional: comparison.optional, disputed: comparison.disputed,
            reviewRequired: true, independentConfirmation: false }
          if (promotion) {
            var grants = io.readFileJSON(file)
            var origins = runners.map(function(instance) {
              var path = String(new java.io.File(instance.targetConfig().root).getCanonicalPath())
              return grants.find(row => row.root === path)?.origin
            })
            var support = MiniAFamilies.promotion(runners, origins, p.name, comparison.common)
            proposal.support = support
            Object.keys(comparison.common).forEach(function(key) {
              if (!support[key]) delete proposal.entries[key]
            })
          }
        }
        if (toBoolean(p.promote) === true && !participants.length) throw new Error("Choose independent peers for promotion")
        if (parents.length) {
          var inherited = catalog.resolve(parents)
          var conflicts = Object.keys(inherited.conflicts)
          Object.keys(proposal.entries).forEach(function(key) {
            if (!(key in inherited.entries)) return
            if (MiniAEmbeddings.canonical(inherited.entries[key]) === MiniAEmbeddings.canonical(proposal.entries[key])) {
              delete proposal.entries[key]
              if (proposal.sources) delete proposal.sources[key]
            } else conflicts.push(key)
          })
          proposal.disputed = proposal.disputed.concat(conflicts)
        }
        proposal.parents = parents
        proposal.participants = participants
        var digest = sha256(MiniAEmbeddings.canonical([p.name, Number(p.version), proposal]))
        if (action === "propose") return { ok: true, digest: digest, proposal: proposal }
        if (digest !== p.digest || proposal.disputed.length || !Object.keys(proposal.entries).length) {
          throw new Error("Review a fresh, nonempty proposal without disputes")
        }
        return { ok: true, pin: catalog.publish(p.name, Number(p.version), proposal.entries, parents, proposal.sources) }
      }
      var state = read()
      var current = state.current
      if (action === "plan") {
        var local = MiniAWikiOps.parse(p.inventory)
        if (!Object.keys(local).every(k => k.startsWith("structure:"))) throw new Error("Use structure keys")
        var projection = inspect(current)
        var conflicts = {}
        projection.conflicts.forEach(key => conflicts[key] = true)
        return MiniAFamilies.report(MiniAFamilies.plan({ entries: projection.effective, conflicts: conflicts }, local))
      }
      if (action === "suggest") return suggestions(runner, current, p)
      if (action === "federate") {
        var aliases = MiniAWikiOps.items(p.peers)
        if (!aliases.length || aliases.length > 8 || new Set(aliases).size !== aliases.length) throw new Error("Select up to eight peers")
        return MiniAFamilies.federate([runner].concat(aliases.map(peer)), p.query)
      }
      if (action === "impact") {
        var affected = []
        var versions = {}
        policy.pins.slice(0, 64).forEach(function(pin) {
          if (!allowed("read", pin)) return
          try {
            var tree = catalog.resolve([pin], [])
            if (!tree.dependencies[p.pin]) return
            affected.push(pin)
            versions[pin] = tree.versions[pin]
          } catch (ignore) {}
        })
        return { ok: true, dependents: affected, versions: versions, partial: policy.pins.length > 64 }
      }
      // Show what an exception can change. The selection or the given pins decide which ontologies are searched.
      if (action === "statements") {
        var choices = p.pins ? MiniAWikiOps.items(p.pins) : current.pins
        var inside = catalog.layers(choices)
        if (!inside.length) throw new Error("Select an ontology first")
        return Object.assign({ ok: true }, MiniAOntologyLayers.statements(inside, p.query, 50))
      }
      // Record, change or remove one exception. The base and every other wiki stay as they are.
      var excepting = ["except", "exceptPreview"].includes(action)
      if (excepting) {
        var subject = describeLayers(current)
        if (!subject || !subject.ontologies || !subject.ontologies.length) throw new Error("Select an ontology first")
        if (!["suppress", "replace", "restore", "remove"].includes(p.decision)) throw new Error("Choose suppress, replace, restore or remove")
        var choice = {}
        var substitute = isString(p.value) && p.value.trim().startsWith("{") ? MiniAWikiOps.parse(p.value) : p.value
        choice[p.target] = p.decision === "remove" ? "drop" : { action: p.decision, value: p.decision === "replace" ? substitute : __, reason: p.reason, author: p.author,
          reviewBy: p.reviewBy, recorded: new Date().toISOString() }
        current = Object.assign({}, current, { exceptions: MiniAOntologyLayers.decide({ layers: catalog.layers(current.pins), exceptions: current.exceptions || [],
          decisions: choice, local: true }).exceptions })
      }
      // Record what a shared class name means here. The base keeps both classes.
      if (["mean", "meanPreview"].includes(action)) {
        var chosen = describeLayers(current)
        if (!chosen || !chosen.ontologies || !chosen.ontologies.length) throw new Error("Select an ontology first")
        current = Object.assign({}, current, { meanings: MiniAOntologyLayers.mean(catalog.layers(current.pins), current.meanings || [], current.exceptions || [], today(),
          Object.assign({ recorded: new Date().toISOString() }, p)) })
      }
      var undecided = []
      var replacement = ["attach", "preview", "decompose", "decomposePreview", "rebase"].includes(action)
      if (replacement) {
        var selected = MiniAWikiOps.items(p.pins)
        var subset = MiniAWikiOps.items(p.modules || "")
        if (!selected.length || !subset.every(m => modules.includes(m))) throw new Error("Choose pins and valid modules")
        current = { pins: selected, reviews: state.current.reviews, modules: subset.length ? subset : modules, overlay: state.current.overlay || {},
          sources: MiniAWikiOps.items(p.sources || ""), materialized: state.current.materialized }
        var choices = MiniAWikiOps.parse(p.exceptions)
        var recorded = state.current.exceptions || []
        if (recorded.length) current.exceptions = recorded
        if (state.current.meanings) current.meanings = state.current.meanings
        // An exception for a statement that the new version changed needs a decision before it can follow.
        var upcoming = current.modules.includes("ontology") && !current.sources.length ? catalog.layers(selected) : []
        if (upcoming.length && (recorded.length || Object.keys(choices).length)) {
          Object.keys(choices).forEach(id => isMap(choices[id]) && (choices[id] = Object.assign({ recorded: new Date().toISOString() }, choices[id])))
          var decided = MiniAOntologyLayers.decide({ layers: upcoming, exceptions: recorded, decisions: choices, local: true })
          current.exceptions = decided.exceptions
          undecided = decided.stale
        }
        if (action === "rebase" && p.resolutions) {
          var decisions = MiniAWikiOps.parse(p.resolutions)
          var incoming = catalog.resolve(references(current), current.modules)
          var changes = MiniAFamilies.compose(catalog.resolve(references(state.current), state.current.modules), incoming, current.overlay)
          Object.keys(decisions).forEach(function(key) {
            if (!changes.conflicts[key] || !current.overlay[key] || incoming.conflicts[key]) throw new Error("Invalid resolution")
            if (decisions[key] === "incoming") delete current.overlay[key]
            else if (decisions[key] === "local") current.overlay[key].acceptedDigest = sha256(String(MiniAEmbeddings.canonical(incoming.entries[key])))
            else throw new Error("Choose local or incoming")
          })
        }
      }
      if (action === "edit") {
        if (!/^(definition|pattern):[a-zA-Z0-9_.:/-]{1,256}$/.test(p.key)) throw new Error("Choose a definition or pattern key")
        current.overlay = current.overlay || {}
        if (p.decision === "clear") delete current.overlay[p.key]
        else if (p.decision === "exclude") current.overlay[p.key] = { exclude: true }
        else if (p.decision === "local" && isString(p.value) && p.value.trim().length && p.value.length <= 2048) {
          current.overlay[p.key] = { value: p.value }
        } else throw new Error("Choose local with a value, exclude or clear")
      }
      if (action === "materialize") {
        if (grant()?.materialize !== true) throw new Error("Independent local copies require a materialization grant")
        var projected = inspect(current)
        if (projected.conflicts.length) throw new Error("Resolve disputes first")
        // Only descriptions are copied, so an ontology would be lost without a message.
        if (projected.ontologies) throw new Error("Select modules without ontology before copying descriptions")
        var copy = Object.assign({}, current.overlay)
        Object.keys(projected.effective).forEach(function(key) {
          if (!copy[key]) copy[key] = { value: projected.effective[key], copied: true }
        })
        current = { pins: [], reviews: current.reviews, overlay: copy, materialized: true }
      }
      if (action === "detach") {
        current = { pins: [], reviews: state.current.reviews, overlay: state.current.overlay || {}, materialized: state.current.materialized }
        if (state.current.exceptions) current.exceptions = state.current.exceptions
        if (state.current.meanings) current.meanings = state.current.meanings
      }
      if (action === "rollback") {
        var revision = p.target === "" || isUnDef(p.target) ? state.revision - 1 : Number(p.target)
        var record = (state.history || []).find(item => item.revision === revision)
        current = record ? record.selection : revision === state.revision - 1 ? state.previous : __
      }
      if (!current) throw new Error("No earlier selection")
      var summary
      try {
        summary = inspect(current, replacement ? state.current : __)
      } catch (error) {
        if (action !== "status") throw error
        // Allow detaching a revoked selection without disclosing its old identities.
        current = { pins: [] }
        summary = Object.assign(inspect(current), { unavailable: true })
      }
      if (action === "review") {
        var entry = summary.inherited[p.key]
        if (!Object.prototype.hasOwnProperty.call(summary.inherited, p.key) || !entry || !["map", "reject", "dispute", "exception", "clear"].includes(p.decision)) throw new Error("Choose an inherited item and a review action")
        current.reviews = current.reviews || {}
        if (p.decision === "clear") delete current.reviews[p.key]
        else {
          var item = { decision: p.decision, identifier: String(p.identifier).trim(), note: String(p.note).trim(),
            digest: reviewDigest(summary, p.key) }
          if (item.identifier.length > 256 || item.note.length > 1024 || p.decision === "map" && !item.identifier) throw new Error("Check the identifier and review note")
          if (p.path || p.decision === "map") {
            item.path = p.path
            item.line = Number(p.line)
            item.revision = citation(runner, item)
            if (!item.revision) throw new Error("Choose an accessible local line containing the identifier")
          }
          current.reviews[p.key] = item
          if (Object.keys(current.reviews).length > 32) throw new Error("Review limit reached")
        }
      }
      if (action === "graph") return MiniAFamilies.graph(summary.effective, p)
      if (action === "decomposePreview" || action === "decompose") {
        var before = Object.assign({ selected: state.current, revision: state.revision }, inspect(state.current))
        var diff = MiniAFamilies.decompose(before, Object.assign({ selected: current }, summary))
        if (action === "decomposePreview") return Object.assign({ ok: true }, diff)
        // Equal descriptions say nothing about a whole ontology.
        var digestsOf = value => JSON.stringify([(value.ontologies || []).map(layer => layer.releaseDigest).sort(), (value.exceptions || []).map(row => [row.id, row.by, row.state])])
        if (digestsOf(before) !== digestsOf(summary)) throw new Error("This selection changes an ontology. Preview it and use attach")
        if (!diff.equivalent || !diff.removed.length || p.digest !== diff.digest) throw new Error("Review an equivalent decomposition first")
        current.overlay = diff.overlay
        summary = inspect(current)
      }
      if (action === "search" || action === "answer") {
        var local = action === "answer" ? runner.execute(runner.spec("wiki.answer", { question: p.query })) :
          runner.execute(runner.spec("wiki.search", { query: p.query, limit: 20 }))
        if (!local.ok) return local
        var query = String(p.query).trim().toLowerCase()
        var matches = Object.keys(summary.effective)
          .filter(key => (key + " " + JSON.stringify(summary.effective[key])).toLowerCase().includes(query))
          .slice(0, 20)
          .map(key => ({ key: key, value: summary.effective[key], state: summary.states[key],
            origins: summary.origins[key], localEvidence: false }))
        return { ok: true, local: local, vocabulary: matches }
      }
      if (excepting && p.decision !== "remove") {
        var written = summary.exceptions.find(row => row.id === p.target && row.by === "this wiki")
        if (written.state === "refused") {
          var reasons = summary.ontologyIssues.filter(i => i.kind === "needs_exception" && i.layer === "this wiki").map(i => i.detail)
          throw new Error("exception_refused: " + (reasons[0] || written.now))
        }
      }
      if (["attach", "detach", "except", "mean", "rollback", "review", "edit", "materialize", "decompose", "rebase"].includes(action)) {
        if (summary.conflicts.length) throw new Error("Resolve conflicting modules before attaching")
        if (summary.ontologies && summary.ontologies.length && primaryImport()) {
          throw new Error("primary_import_exists: Undo the import that is the basis of this ontology, or publish it with family.publishOntology and select that version")
        }
        // A rollback returns to a selection that was reviewed before. Any other change of an ontology needs its preview.
        if (["attach", "rebase", "decompose"].includes(action) && undecided.length) {
          throw new Error("Keep, drop or edit these exceptions first: " + undecided.slice(0, 10).map(row => row.was + " (" + row.id + ")").join(", "))
        }
        if (["attach", "rebase"].includes(action)) {
          var review = ontologyReview(state, current, summary, runner, true)
          if (review && review.digest !== p.digest) {
            throw new Error(p.digest ? "revision_conflict: The wiki, the selection or its ontologies changed. Preview it again" :
              "Preview this selection first, then apply it with the digest of the preview")
          }
        }
        save(Number(p.revision), current)
        noteLayers(summary)
        state = read()
      }
      var selection = Object.assign({}, current)
      delete selection.reviews
      // The list of exceptions, with their states, is part of the summary.
      delete selection.exceptions
      delete selection.meanings
      if (undecided.length) summary.staleExceptions = undecided
      if (["preview", "exceptPreview", "meanPreview"].includes(action)) {
        var preview = !summary.conflicts.length && ontologyReview(state, current, summary, runner)
        if (preview) Object.assign(summary, { digest: preview.digest, ontologyEffect: preview.effect })
      }
      var bases = approvedBases()
      if (!["preview", "exceptPreview", "meanPreview"].includes(action)) summary.upgrades = upgrades(current, summary, bases)
      return Object.assign({ ok: true, revision: state.revision, selected: selection, reviews: reviews(runner, current, summary),
        history: (state.history || []).map(item => item.revision), canMaterialize: policy.materialize === true,
        peers: Object.keys(policy.peers || {}).filter(function(alias) {
          try {
            peer(alias)
            return true
          } catch (ignore) {
            return false
          }
        }),
        drafts: allowed("capture") ? operations.filter(op => io.fileExists(draftFile(op))) : [],
        canSelect: allowed("select"), canPublish: allowed("publish"),
        available: policy.pins.filter(pin => allowed("read", pin)), bases: bases, modules: modules }, summary)
    }
  }
}

// Reserve a namespace outside the permitted MCP source identifiers.
MiniAFamilies.pageKey = function(path) {
  return "structure:wiki.page/" + sha256(path)
}

// Keep only the reviewed header shape. Values, local revisions and body text stay local.
MiniAFamilies.pageSchema = function(metadata) {
  if (!isMap(metadata) || Object.keys(metadata).length > 512) return
  var fields = Object.keys(metadata).sort().map(function(name) {
    var value = metadata[name]
    var type = isArray(value) ? "array" : isMap(value) ? "object" : value === null ? "null" : typeof value
    return { name: name, type: type }
  })
  return { kind: "wiki-header-v1", fields: fields, digest: sha256(MiniAEmbeddings.canonical(fields)) }
}

// Reduce destination-approved tool contracts to bounded field descriptors. Never copy defaults or arguments.
MiniAFamilies.inventory = function(tasks, includePages) {
  var local = {}
  tasks.forEach(function(task) {
    if (task.page) {
      if (includePages) {
        var schemaKey = MiniAFamilies.pageKey(task.page.path)
        local[schemaKey] = MiniAFamilies.pageSchema(task.page.metadata) || { available: false }
      }
      return
    }
    var schema = task.rule.schema
    var key = "structure:" + task.source.id + "/" + task.rule.name
    if (!isMap(schema) || !isMap(schema.properties) || Object.keys(schema.properties).length > 512) return
    var fields = Object.keys(schema.properties).sort().map(function(name) {
      var property = schema.properties[name]
      return { name: name, type: String(property && property.type || "unknown"),
        required: isArray(schema.required) && schema.required.includes(name) }
    })
    local[key] = { kind: task.rule.kind || "operation", fields: fields, digest: sha256(MiniAEmbeddings.canonical(schema)) }
  })
  return local
}

// Project only selected ontology vocabulary and directed patterns. All outputs require review.
MiniAFamilies.propose = function(edges, namespace) {
  if (!/^[a-z][a-z0-9.-]{0,63}$/.test(namespace) || edges.length > 5000) throw new Error("Invalid proposal scope")
  var entries = {}
  var disputed = new Set()
  edges.forEach(function(edge) {
    if (!["manual", "documented"].includes(edge.state) || edge.violations || !edge.subject || !edge.object) return
    var definition = ["declaredAs", "subClassOf", "aliasOf", "maxCardinality", "domainClass", "rangeClass",
      "inverseOf", "characteristic", "disjointWith"].includes(edge.predicate)
    var row = { subject: definition ? edge.subject.value : edge.subject.kind, predicate: edge.predicate,
      object: definition ? edge.object.value : edge.object.kind }
    var unique = ["maxCardinality", "domainClass", "rangeClass", "inverseOf"].includes(edge.predicate)
    var key = (definition ? "definition:" : "pattern:") + namespace + "/" +
      sha256(JSON.stringify([row.subject, row.predicate, unique ? null : row.object]))
    if (entries[key] && entries[key].object !== row.object) disputed.add(key)
    entries[key] = row
  })
  disputed.forEach(key => delete entries[key])
  return { entries: entries, disputed: Array.from(disputed), reviewRequired: true }
}

// Retrospectively extract portable boundaries from explicitly selected local Markdown.
MiniAFamilies.documents = function(runner, paths, session) {
  if (!paths.length || paths.length > 32) throw new Error("Select up to 32 page paths or folders")
  var cfg = runner.targetConfig()
  cfg.access = "ro"
  cfg.skipBootstrap = true
  loadLib(__miniAPath("js/wiki/mini-a-wiki-knowledge.js"))
  var wm = __miniAWikiCreatePrimary(cfg, function() {})
  try {
    var pages = new Set()
    paths.forEach(function(path) {
      if (/^(?:@|\/)|(?:^|\/)\.\.?(?:\/|$)|\\/.test(path)) throw new Error("Choose a local wiki path")
      if (path.endsWith("/")) wm.list(path.slice(0, -1), { limit: 129 }).forEach(function(page) {
        if (page.startsWith(path)) pages.add(page)
      })
      else pages.add(path)
    })
    if (!pages.size || pages.size > 128) throw new Error("Choose between one and 128 pages")
    var bytes = 0
    pages.forEach(function(path) {
      if (wm._isControlPage(path) || wm._isHiddenPath(path) || !/\.md$/i.test(path)) throw new Error("Select visible content only")
      var page = wm.agenticRead(path, { maxLines: 64000, maxChars: 524288 })
      if (!page || page.error || page.truncated || page.path !== path || !page.revision ||
          page.lineEnd + 1 < page.linesTotal) throw new Error("Choose complete, accessible pages")
      bytes += af.fromString2Bytes(page.body).length
      if (bytes > 8388608) throw new Error("Narrow the selected pages")
      wm.knowledgeChunks(path, page.body, { family: session })
      var schema = MiniAFamilies.pageSchema(wm.parseFrontmatter(page.body).meta)
      if (schema && schema.fields.length) session.record(MiniAFamilies.pageKey(path), schema, path)
    })
  } finally {
    wm.close()
  }
}

// Obtain a stable, bounded snapshot through the existing wiki access and ontology service.
MiniAFamilies.fromWiki = function(runner, namespace, selected) {
  var edges = []
  var snapshot
  var page
  do {
    page = runner.execute(runner.spec("ontology.query", { offset: edges.length, limit: 500 }))
    if (!page.ok || !isArray(page.edges) || snapshot && snapshot !== page.snapshot ||
        page.partial || page.more && !page.edges.length || edges.length + page.edges.length > 5000) {
      throw new Error("Incomplete or changed ontology snapshot")
    }
    snapshot = page.snapshot
    edges = edges.concat(page.edges)
  } while (page.more)
  return MiniAFamilies.propose(edges.filter(e => !selected || selected.includes(e.claim)), namespace)
}

// Inspect fresh primary-wiki passages only for promotion. Repeated origins and
// copied passages never contribute an extra witness. No raw evidence leaves the host.
MiniAFamilies.promotion = function(runners, origins, namespace, common) {
  var witnesses = new Map()
  runners.forEach(function(runner, index) {
    var origin = origins[index]
    if (!isString(origin) || !origin.trim()) return
    var page = runner.execute(runner.spec("ontology.query", { limit: 500 }))
    if (!page.ok || page.more || page.partial) throw new Error("Narrow the promotion scope")
    var inspected = 0
    page.edges.forEach(function(edge) {
      if (edge.origin !== "Wiki pages" || edge.state !== "documented") return
      var projection = MiniAFamilies.propose([edge], namespace)
      var key = Object.keys(projection.entries)[0]
      if (!key || !common[key]) return
      if (++inspected > 32) throw new Error("Narrow the promotion scope")
      var detail = runner.execute(runner.spec("ontology.query", { browse: "detail", id: edge.claim }))
      if (!detail.ok || detail.partial || detail.snapshot !== page.snapshot) throw new Error("Review a fresh snapshot")
      if (!witnesses.has(key)) witnesses.set(key, [])
      detail.evidence.forEach(function(row) {
        var hash = row.passage && row.passage.textHash
        if (!hash || row.runId || !detail.claim.evidence.includes(row.id) || row.method === "model") return
        witnesses.get(key).push({ origin: origin.trim(), hash: hash })
      })
    })
  })
  var support = {}
  witnesses.forEach(function(rows, key) {
    var pair = rows.some(a => rows.some(b => a.origin !== b.origin && a.hash !== b.hash))
    if (pair) support[key] = { minimumDistinctWitnesses: 2, reviewRequired: true }
  })
  return support
}

// An ephemeral Graph V2 projection for vocabulary and scoped references. Never attach
// projection edges to the destination's evidence graph or mutate its adjacency lists.
MiniAFamilies.graph = function(entries, params) {
  loadLib(__miniAPath("js/wiki/mini-a-graph.js"))
  var graph = new MiniAWikiGraph({ graphRaw: "{}", readOnly: true, __privateReader: true, autosave: "off" })
  var labels = {}
  var depth = Number(params.maxDepth || 4)
  if (!Number.isInteger(depth) || depth < 1 || depth > 8) throw new Error("Choose a depth from 1 to 8")

  // Bind node IDs to the selected namespace and reference scope. A matching label
  // in another namespace or a local wiki does not establish identity.
  function node(label, scope) {
    var id = "family:" + sha256(JSON.stringify([scope, label]))
    graph._upsertNode(id, "concept", { label: label })
    labels[id] = label
    return id
  }

  try {
    Object.keys(entries).forEach(function(key) {
      var relation = entries[key]
      if (!isMap(relation) || !isString(relation.subject) || !isString(relation.predicate) || !isDef(relation.object)) return
      var ns = key.split(":")[1].split("/")[0]
      if (params.namespace && ns !== params.namespace) return
      var layer = key.startsWith("reference:") ? "reference" : key.startsWith("pattern:") ? "hypothesis" : "definition"
      var scope = [ns, layer, relation.scope || ""]
      var from = node(relation.subject, scope)
      var to = node(String(relation.object), scope)
      graph._addEdge(from, to, relation.predicate, "AMBIGUOUS", {
        section: key, evidenceLayer: layer, scope: relation.scope, citations: relation.citations, localEvidence: false
      })
    })
    var starts = Object.keys(labels).filter(id => labels[id] === params.subject)
    var ends = Object.keys(labels).filter(id => labels[id] === params.object)
    if (starts.length > 32 || ends.length > 32) throw new Error("Select a narrower namespace")
    var options = { direction: "out", maxDepth: depth }
    var paths = []
    var edges = []
    starts.forEach(function(id) {
      if (!params.object) edges = edges.concat(graph.neighbors(id, options))
      ends.forEach(function(target) {
        var route = graph.path(id, target, options)
        if (!route.length) return
        paths.push(route.map(n => labels[n]))
        route.slice(1).forEach(function(next, i) {
          edges = edges.concat(graph.neighbors(route[i], options).filter(e => e.to === next))
        })
      })
    })
    return { ok: true, localEvidence: false, paths: paths, truncated: edges.length > 100,
      edges: edges.slice(0, 100).map(e => ({ subject: labels[e.from], predicate: e.type, object: labels[e.to], provenance: e.props })) }
  } finally {
    graph.close()
  }
}

// Aggregate only authorized views. Exact definitions and identical reference lineage
// collapse by content. Each wiki's local claims remain in its own result.
MiniAFamilies.federate = function(runners, query) {
  if (!isArray(runners) || runners.length > 16) throw new Error("Select up to 16 participants")
  var common = new Map()
  var lineage = new Map()
  var local = []
  runners.forEach(function(runner, index) {
    var result = runner.execute(runner.spec("family.search", { query: query }))
    if (!result.ok) throw new Error("Family participant unavailable")
    local.push(result.local)
    result.vocabulary.forEach(function(row) {
      var id = sha256(MiniAEmbeddings.canonical([row.key, row.value]))
      if (!common.has(id)) common.set(id, { item: row, participants: [] })
      common.get(id).participants.push(index)
      if (!row.key.startsWith("reference:")) return
      row.value.citations.forEach(function(citation) {
        var key = sha256(MiniAEmbeddings.canonical([row.value.scope, citation]))
        if (!lineage.has(key)) lineage.set(key, { scope: row.value.scope, citation: citation, participants: [] })
        var participants = lineage.get(key).participants
        if (!participants.includes(index)) participants.push(index)
      })
    })
  })
  return { ok: true, vocabulary: Array.from(common.values()), lineage: Array.from(lineage.values()), local: local }
}

// Collapse only an exactly matching local layer. Keep evidence, exceptions and
// custom edits intact, then recompute the full view before accepting the change.
MiniAFamilies.decompose = function(current, incoming) {
  var canonical = MiniAEmbeddings.canonical
  var previous = current.effective
  var overlay = Object.assign({}, current.selected.overlay || {})
  var removed = []
  Object.keys(overlay).forEach(function(key) {
    if (overlay[key].exclude || overlay[key].evidence || !(key in incoming.inherited)) return
    if (canonical(overlay[key].value) !== canonical(incoming.inherited[key])) return
    delete overlay[key]
    removed.push(key)
  })
  var view = { entries: incoming.inherited, conflicts: {} }
  var after = MiniAFamilies.compose(view, view, overlay)
  return { equivalent: !incoming.conflicts.length && canonical(after.entries) === canonical(previous),
    overlay: overlay, removed: removed, digest: sha256(canonical([current.revision, current.selected, incoming.selected, removed, previous])) }
}
