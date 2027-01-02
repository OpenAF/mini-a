// Shared ontologies as versioned layers: stable identifiers, review of a new version and releases for another scope.
// Pure functions, except that a release is published through the catalog that the caller opened.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")
loadLib(__miniAPath("js/memory/mini-a-embeddings.js"))
loadLib(__miniAPath("js/wiki/mini-a-ontology-import.js"))

var MiniAOntologyLayers = (function() {
  var facts = MiniAOntologyFacts
  var canonical = MiniAEmbeddings.canonical
  var LAYER = "urn:mini-a:ontology:"
  var LOCAL = "urn:mini-a:wiki:"
  var RELEASE = "mini-a-ontology-release"
  var ceiling = 33554432
  var maxLabels = 50
  // All selected layers together. One layer has the limits of an import.
  var combined = { classes: 5000, entries: 20000 }

  function fail(code, detail) {
    throw new Error(code + (detail ? ": " + String(detail).slice(0, 400) : ""))
  }

  function named(value) {
    return isString(value) && /^[a-z][a-z0-9.-]{0,63}$/.test(value)
  }

  function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "") || "x"
  }

  // Remove the mark of a reference, so that the shared reader can check every row the same way.
  function plain(row) {
    if (!row || !row.known) return row
    var out = Object.assign({}, row)
    delete out.known
    return out
  }

  // Check one stored layer. Unknown fields are refused, so nothing private can travel unnoticed.
  function validate(name, item) {
    var keys = ["schema", "title", "content", "deprecated", "exceptions"]
    if (!isMap(item) || item.schema !== 1 || !Object.keys(item).every(k => keys.includes(k)) || !isMap(item.content) ||
        !isArray(item.deprecated) || !isArray(item.exceptions) || item.exceptions.length ||
        isDef(item.title) && (!isString(item.title) || !item.title.trim() || item.title.length > 200)) fail("invalid_layer", name)
    var content = item.content
    var groups = ["classes", "entries", "relations", "rules"]
    if (Object.keys(content).length !== groups.length || !groups.every(k => isArray(content[k])) ||
        !content.classes.concat(content.entries).every(row => isMap(row) && (isUnDef(row.known) || row.known === 1 &&
          Object.keys(row).every(k => ["id", "name", "known"].includes(k))))) fail("invalid_layer", name)

    var read
    try {
      read = MiniAOntologyImport.normalize({ classes: content.classes.map(plain), entries: content.entries.map(plain), relations: content.relations, rules: content.rules, partial: true })
    } catch (error) {
      fail(error.ontologyCode || "invalid_layer", name)
    }
    var expected = Object.assign({}, content, {
      classes: content.classes.map(row => row.known ? Object.assign(plain(row), { labels: [], definitions: [], parents: [] }) : row),
      entries: content.entries.map(row => row.known ? Object.assign(plain(row), { labels: [], definitions: [], properties: {}, classes: [] }) : row)
    })
    if (read.issues.length || canonical(read.content) !== canonical(expected)) fail("invalid_layer", name)

    var ids = new Set(content.classes.concat(content.entries).map(row => row.id))
    var seen = new Set()
    item.deprecated.forEach(function(row) {
      if (!isMap(row) || !Object.keys(row).every(k => ["id", "replacedBy", "since"].includes(k)) || !ids.has(row.id) || seen.has(row.id) ||
          !Number.isSafeInteger(row.since) || row.since < 1 || isDef(row.replacedBy) && (!isString(row.replacedBy) || row.replacedBy === row.id)) {
        fail("invalid_layer", name)
      }
      seen.add(row.id)
    })
    return item
  }

  // Combine ancestors. Two layers can describe the same item, because a lower one may add to it.
  function inherited(layers) {
    var out = { classes: new Map(), entries: new Map(), relations: new Set(), rules: new Set() }

    function add(map, row, links) {
      if (row.known) return
      if (!map.has(row.id)) map.set(row.id, { id: row.id, name: row.name, labels: new Set(), definitions: new Set(), links: new Set(), properties: new Set() })
      var item = map.get(row.id)
      row.labels.forEach(label => item.labels.add(label))
      row.definitions.forEach(text => item.definitions.add(text))
      links.forEach(link => item.links.add(link.id))
      Object.keys(row.properties || {}).forEach(key => row.properties[key].forEach(value => item.properties.add(JSON.stringify([key, value]))))
      if (row.values) item.values = (item.values || []).concat(row.values)
    }

    layers.forEach(function(layer) {
      layer.entry.content.classes.forEach(row => add(out.classes, row, row.parents || []))
      layer.entry.content.entries.forEach(row => add(out.entries, row, row.classes || []))
      layer.entry.content.relations.forEach(row => out.relations.add(canonical(row)))
      layer.entry.content.rules.forEach(row => out.rules.add(ruleKey(row)))
    })
    return out
  }

  function ruleKey(row) {
    return JSON.stringify([row.kind, facts.classKey(row.subject), facts.classKey(row.value)])
  }

  // Every reference must lead to an item that an ancestor defines. An item of an ancestor keeps its name.
  function verify(name, item, ancestors) {
    var base = inherited(ancestors)
    var content = item.content
    ;[[content.classes, base.classes], [content.entries, base.entries]].forEach(function(pair) {
      pair[0].forEach(function(row) {
        var old = pair[1].get(row.id)
        if (row.known && !old) fail("layer_missing_reference", row.name)
        if (old && old.name !== row.name) fail("layer_renames_ancestor", old.name)
      })
    })
    var ids = new Set(content.classes.concat(content.entries).map(row => row.id))
    item.deprecated.forEach(function(row) {
      if (base.classes.has(row.id) || base.entries.has(row.id)) fail("layer_deprecates_ancestor", row.id)
      if (isDef(row.replacedBy) && !ids.has(row.replacedBy) && !base.classes.has(row.replacedBy) && !base.entries.has(row.replacedBy)) {
        fail("layer_missing_reference", row.replacedBy)
      }
    })
    return item
  }

  // The same layer has this digest in every scope, unlike its pin.
  function digest(name, version, item, parents) {
    return sha256(canonical(["ontology-release-1", name, version, item, parents.slice().sort()]))
  }

  // Index items by the keys that describe them. Large ontologies make repeated searches slow.
  function index(rows, keysOf) {
    var out = new Map()
    rows.forEach(function(row) {
      new Set(keysOf(row)).forEach(function(key) {
        if (!out.has(key)) out.set(key, [])
        out.get(key).push(row)
      })
    })
    return key => out.get(key) || []
  }

  // Look up one item by identifier or by a name that only one item has.
  function pick(rows, wanted, label) {
    return picker(rows)(wanted, label)
  }

  function picker(rows) {
    var byId = index(rows, row => [row.id])
    var byName = index(rows, row => [facts.nameKey(row.name)])
    return (wanted, label) => choose(byId(wanted), byName(facts.nameKey(wanted)), wanted, label)
  }

  function choose(exact, similar, wanted, label) {
    var found = exact.length ? exact : similar
    if (!found.length) fail("layer_unknown_item", label + " " + wanted)
    if (found.length > 1) fail("layer_ambiguous_item", label + " " + wanted + ". Use its identifier")
    return found[0]
  }

  // Turn a normalized ontology into the next version of a layer. Items that need a decision are listed, never guessed.
  // input: name, version, content, ancestors, previous, title, entries, renames, deprecate, removals
  function prepare(input) {
    var base = inherited(input.ancestors || [])
    var previous = input.previous
    var decisions = { renames: input.renames || {}, deprecate: input.deprecate || {}, removals: input.removals || [] }
    var excluded = { candidates: 0, entries: 0, relations: 0, rules: 0 }
    var joined = []
    var unresolved = []
    if (!named(input.name) || !Number.isSafeInteger(input.version) || input.version < 1) fail("invalid_layer", "name or version")
    if (!isMap(decisions.renames) || !isMap(decisions.deprecate)) fail("invalid_params", "renames and deprecate need an object")

    // Only entries that the reviewer named leave the wiki. A candidate is not ready to be a base.
    var classes = input.content.classes.filter(row => !row.weak)
    excluded.candidates = input.content.classes.length - classes.length
    var firm = input.content.entries.filter(row => !row.weak)
    var pickEntry = picker(firm)
    var chosen = new Set((input.entries || []).map(wanted => pickEntry(wanted, "entry")))
    var entries = firm.filter(row => chosen.has(row))
    excluded.entries = input.content.entries.length - entries.length

    // Items that an ancestor defines belong to the ancestor, even if the previous version added to them.
    var old = { classes: [], entries: [] }
    if (previous) {
      old.classes = previous.content.classes.filter(row => !row.known && !base.classes.has(row.id))
      old.entries = previous.content.entries.filter(row => !row.known && !base.entries.has(row.id))
    }
    var oldItems = old.classes.concat(old.entries)
    var pickOld = picker(oldItems)
    var oldIds = new Map(oldItems.map(row => [row.id, row]))
    var retired = new Map((previous ? previous.deprecated : []).map(row => [row.id, row]))
    var isLabel = value => value.startsWith("label:")
    var droppedLabels = new Set(decisions.removals.filter(isLabel).map(value => facts.nameKey(value.slice(6))))
    var removed = new Set(decisions.removals.filter(value => !isLabel(value)).map(wanted => pickOld(wanted, "removal").id))

    // A rename keeps the identifier. Nothing else can tell it from a removal and an addition.
    var renamed = new Map()
    var renamedIds = new Set()
    Object.keys(decisions.renames).forEach(function(from) {
      var item = pickOld(from, "rename")
      var isClass = old.classes.includes(item)
      var rows = isClass ? classes : entries
      var next = pick(rows, String(decisions.renames[from]), "rename")
      var keyOf = isClass ? facts.classKey : facts.nameKey
      if (rows.some(row => row !== next && keyOf(row.name) === keyOf(item.name))) fail("layer_rename_conflict", item.name + " is still in use")
      if (renamed.has(next) || renamedIds.has(item.id) || removed.has(item.id)) fail("layer_rename_conflict", item.name)
      renamed.set(next, item)
      renamedIds.add(item.id)
    })

    var ids = new Map()
    var used = new Map()

    function claim(row, id) {
      if (used.has(id)) fail("layer_duplicate_item", used.get(id).name + " and " + row.name)
      used.set(id, row)
      ids.set(row.id, id)
    }

    function mint(kind, row, key) {
      var prefix = LAYER + input.name + ":" + kind + ":" + slug(row.name) + "-"
      // The version keeps a name that returns after a removal apart from the removed item.
      var id = prefix + sha256(canonical([input.name, kind, key, input.version])).slice(0, 10)
      return used.has(id) ? prefix + sha256(canonical([input.name, kind, key, input.version, row.id])).slice(0, 10) : id
    }

    // Prepare the names that a row of this kind can match.
    function directory(inheritedRows, oldRows, keyOf) {
      var above = Array.from(inheritedRows.values())
      return { inherited: inheritedRows, keyOf: keyOf, names: index(above, item => [keyOf(item.name)]),
        labels: index(above, item => Array.from(item.labels).map(keyOf)), earlier: index(oldRows, item => [keyOf(item.name)]),
        ids: new Set(oldRows.map(item => item.id)) }
    }

    // A wiki's own identifier depends on that wiki, so only the name can connect it. Any other identifier is meant to be stable.
    function identify(kind, row, names, alike) {
      if (renamed.has(row)) return claim(row, renamed.get(row).id)
      if (names.inherited.has(row.id) || names.ids.has(row.id)) return claim(row, row.id)
      if (row.id.startsWith(LAYER)) fail("layer_foreign_item", row.name + " belongs to a layer that is not a parent or a previous version")
      if (!row.id.startsWith(LOCAL)) return claim(row, row.id)
      var key = names.keyOf(row.name)
      var match = names.names(key).filter(item => alike(row, item))
      if (!match.length) match = names.labels(key).filter(item => alike(row, item))
      if (match.length > 1) fail("layer_ambiguous_item", row.name + " has several meanings in the parents")
      if (match.length) {
        joined.push({ name: row.name, inherited: match[0].name, id: match[0].id })
        return claim(row, match[0].id)
      }
      match = names.earlier(key).filter(item => !renamedIds.has(item.id) && alike(row, item))
      if (match.length > 1) fail("layer_ambiguous_item", row.name + " matches several items of the previous version")
      claim(row, match.length ? match[0].id : mint(kind, row, key))
    }

    // Renames come first, so that a later row cannot take their identifier.
    var renamedFirst = (a, b) => Number(renamed.has(b)) - Number(renamed.has(a))
    var classNamesOf = directory(base.classes, old.classes, facts.classKey)
    classes.slice().sort(renamedFirst).forEach(row => identify("class", row, classNamesOf, () => true))
    var shares = function(row, item) {
      var links = item.links ? Array.from(item.links) : item.classes.map(link => link.id)
      return row.classes.some(link => !link.weak && links.includes(ids.get(link.id)))
    }
    var entryNamesOf = directory(base.entries, old.entries, facts.nameKey)
    entries.slice().sort(renamedFirst).forEach(row => identify("entry", row, entryNamesOf, shares))

    // A removal wins over the source, which may still mention the item.
    classes = classes.filter(row => !removed.has(ids.get(row.id)))
    entries = entries.filter(row => !removed.has(ids.get(row.id)))

    // Keep deprecated items for wikis that upgrade late. Everything else that disappeared needs a decision.
    var deprecate = new Map(Object.keys(decisions.deprecate).map(wanted => [pickOld(wanted, "deprecation").id, decisions.deprecate[wanted]]))
    deprecate.forEach(function(value, id) {
      if (removed.has(id)) fail("layer_deprecation_conflict", oldIds.get(id).name)
      if (value === false) retired.delete(id)
      else retired.set(id, { id: id, replacedBy: value, since: (retired.get(id) || { since: input.version }).since })
    })
    var present = new Set(classes.concat(entries).map(row => ids.get(row.id)))
    var carried = oldItems.filter(row => !present.has(row.id) && !removed.has(row.id) && retired.has(row.id))
    oldItems.forEach(function(row) {
      if (!present.has(row.id) && !removed.has(row.id) && !retired.has(row.id)) unresolved.push({ id: row.id, name: row.name, reason: "missing" })
    })
    var carriedIds = new Set(carried.map(row => row.id))
    var defined = new Set(Array.from(present).concat(Array.from(carriedIds)))
    var exists = id => defined.has(id) || base.classes.has(id) || base.entries.has(id)

    // Write one row with stable identifiers. For an inherited item only the additions remain.
    function write(row, above, links) {
      var id = ids.get(row.id)
      var item = above.get(id)
      var labels = row.labels.slice()
      var name = item ? item.name : row.name
      if (item) labels.push(row.name)
      // Pages keep using earlier names, so these stay until the reviewer removes them.
      if (renamed.has(row)) labels.push(renamed.get(row).name)
      if (oldIds.has(id)) labels = labels.concat(oldIds.get(id).labels)
      labels = labels.filter(label => !droppedLabels.has(facts.nameKey(label)))
      var out = { id: id, name: name, labels: labels.filter(l => l !== name && !(item && item.labels.has(l))),
        definitions: row.definitions.filter(d => !(item && item.definitions.has(d))) }
      var targets = Array.from(new Set(links.filter(link => !link.weak && ids.has(link.id)).map(link => ids.get(link.id))))
        .filter(target => target !== id && exists(target) && !(item && item.links.has(target)))
      out.labels = Array.from(new Set(out.labels)).sort().slice(0, maxLabels)
      return { out: out, item: item, links: targets.sort().map(target => ({ id: target })) }
    }

    var content = { classes: [], entries: [], relations: [], rules: [] }
    classes.forEach(function(row) {
      var next = write(row, base.classes, row.parents)
      next.out.parents = next.links
      if (row.concept) next.out.concept = 1
      if (!next.item || next.out.labels.length || next.out.definitions.length || next.links.length) content.classes.push(next.out)
    })
    entries.forEach(function(row) {
      var next = write(row, base.entries, row.classes)
      next.out.classes = next.links
      next.out.properties = {}
      Object.keys(row.properties).forEach(function(key) {
        var values = row.properties[key].filter(value => !(next.item && next.item.properties.has(JSON.stringify([key, value]))))
        if (values.length) next.out.properties[key] = values
      })
      if (row.values && !(next.item && next.item.values && row.values.every(value => next.item.values.includes(value)))) next.out.values = row.values
      if (!next.item || next.out.labels.length || next.out.definitions.length || next.links.length || next.out.values ||
          Object.keys(next.out.properties).length) content.entries.push(next.out)
    })
    carried.forEach(function(row) {
      var out = Object.assign({}, row)
      var group = old.classes.includes(row) ? "parents" : "classes"
      out[group] = row[group].filter(link => exists(link.id))
      content[group === "parents" ? "classes" : "entries"].push(out)
    })

    // Keep a link only if both ends travel with the layer or come from an ancestor.
    var links = new Map()
    input.content.relations.forEach(function(row) {
      var next = { s: ids.get(row.s), p: row.p, o: ids.get(row.o) }
      if (row.weak || !next.s || !next.o || next.s === next.o || !exists(next.s) || !exists(next.o)) return excluded.relations++
      if (!base.relations.has(canonical(next))) links.set(canonical(next), next)
    })
    if (previous) previous.content.relations.forEach(function(row) {
      if ((carriedIds.has(row.s) || carriedIds.has(row.o)) && exists(row.s) && exists(row.o)) links.set(canonical(row), row)
    })
    content.relations = Array.from(links.keys()).sort().map(key => links.get(key))

    // A rule can name an entry that stays private, so both names must already be part of the result.
    var classNames = new Set()
    var entryNames = new Set()
    content.classes.concat(Array.from(base.classes.values())).forEach(row => [row.name].concat(Array.from(row.labels)).forEach(n => classNames.add(facts.classKey(n))))
    content.entries.concat(Array.from(base.entries.values())).forEach(row => [row.name].concat(Array.from(row.labels)).forEach(n => entryNames.add(facts.nameKey(n))))
    var visible = value => entryNames.has(facts.nameKey(value)) || classNames.has(facts.classKey(value))
    content.rules = input.content.rules.filter(function(row) {
      var allowed = row.kind === "notMapsTo" ? visible(row.subject) && visible(row.value) :
        row.kind === "disjointWith" ? classNames.has(facts.classKey(row.subject)) && classNames.has(facts.classKey(row.value)) :
        !["domainClass", "rangeClass"].includes(row.kind) || classNames.has(facts.classKey(row.value))
      if (!allowed) excluded.rules++
      return allowed && !base.rules.has(ruleKey(row))
    }).sort((a, b) => canonical(a) < canonical(b) ? -1 : 1)

    var deprecated = Array.from(retired.values()).filter(row => defined.has(row.id)).map(function(row) {
      var out = { id: row.id, since: row.since }
      if (!row.replacedBy) return out
      var target = pick(content.classes.concat(content.entries, Array.from(base.classes.values()), Array.from(base.entries.values()))
        .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index), row.replacedBy, "replacement")
      if (target.id === row.id) fail("layer_deprecation_conflict", target.name)
      out.replacedBy = target.id
      return out
    }).sort((a, b) => a.id < b.id ? -1 : 1)

    // Name each inherited item that this layer points to, so the layer can be read on its own.
    var own = new Set(content.classes.concat(content.entries).map(row => row.id))
    var wanted = new Set()
    content.classes.forEach(row => row.parents.forEach(link => wanted.add(link.id)))
    content.entries.forEach(row => row.classes.forEach(link => wanted.add(link.id)))
    content.relations.forEach(row => wanted.add(row.s).add(row.o))
    wanted.forEach(function(id) {
      if (own.has(id)) return
      var group = base.classes.has(id) ? "classes" : "entries"
      content[group].push({ id: id, name: base[group].get(id).name, known: 1 })
    })
    content.classes.sort((a, b) => a.id < b.id ? -1 : 1)
    content.entries.sort((a, b) => a.id < b.id ? -1 : 1)

    var item = { schema: 1, content: content, deprecated: deprecated, exceptions: [] }
    if (isString(input.title) && input.title.trim()) item.title = input.title.trim()
    else if (previous && previous.title) item.title = previous.title
    if (!content.classes.concat(content.entries).some(row => !row.known) && !content.rules.length && !content.relations.length) fail("layer_empty")
    verify(input.name, validate(input.name, item), input.ancestors || [])

    return { entry: item, unresolved: unresolved, excluded: excluded, joined: joined, sameNames: homonyms(content, base),
      changes: changes(previous, item, removed, oldIds) }
  }

  // An outside identifier may repeat a name of an ancestor with another meaning. The reviewer should know.
  function homonyms(content, base) {
    var names = new Map(Array.from(base.classes.values()).map(row => [facts.classKey(row.name), row.id]))
    return content.classes.filter(row => !row.known && names.has(facts.classKey(row.name)) && names.get(facts.classKey(row.name)) !== row.id).map(row => row.name)
  }

  // Compare two versions by identifier.
  function changes(previous, item, removed, oldIds) {
    var rows = value => new Map((value ? value.content.classes.concat(value.content.entries) : []).filter(row => !row.known).map(row => [row.id, row]))
    var before = rows(previous)
    var after = rows(item)
    var out = { added: [], changed: [], renamed: [], deprecated: [], removed: [] }
    after.forEach(function(row, id) {
      if (!before.has(id)) out.added.push(row.name)
      else if (before.get(id).name !== row.name) out.renamed.push({ from: before.get(id).name, to: row.name })
      else if (canonical(before.get(id)) !== canonical(row)) out.changed.push(row.name)
    })
    var earlier = new Set((previous ? previous.deprecated : []).map(row => row.id))
    item.deprecated.forEach(row => !earlier.has(row.id) && out.deprecated.push((after.get(row.id) || oldIds.get(row.id)).name))
    removed.forEach(id => out.removed.push({ name: oldIds.get(id).name, deprecatedBefore: earlier.has(id) }))
    ;["relations", "rules"].forEach(function(group) {
      var left = new Set((previous ? previous.content[group] : []).map(canonical))
      var right = new Set(item.content[group].map(canonical))
      out[group] = { added: Array.from(right).filter(key => !left.has(key)).length, removed: Array.from(left).filter(key => !right.has(key)).length }
    })
    return out
  }

  // Count what a layer adds, without showing it.
  function summary(layer) {
    return Object.assign({ name: layer.name, version: layer.version, pin: layer.pin, releaseDigest: layer.digest, parents: layer.parents,
      deprecated: layer.entry.deprecated.length }, MiniAOntologyImport.count(layer.entry.content))
  }

  // Pack layers with their ancestors for another scope. Pins and the scope stay out, because they mean nothing there.
  function pack(layers, roots) {
    var names = new Map(layers.map(layer => [layer.pin, layer.name + "@" + layer.version]))
    var digests = new Map(layers.map(layer => [layer.pin, layer.digest]))
    var out = { format: RELEASE, version: 1, roots: roots.map(pin => names.get(pin)),
      layers: layers.map(layer => ({ name: layer.name, version: layer.version, parents: layer.parents.map(pin => names.get(pin)), digest: layer.digest, ontology: layer.entry })) }
    return { digest: sha256(canonical(["ontology-release-file-1", roots.map(pin => digests.get(pin)).sort()])), text: canonical(out) }
  }

  // Check a release completely before anything is written. Every digest is computed again.
  function unpack(text) {
    if (!isString(text) || text.length > ceiling) fail("invalid_release")
    var value
    if (!MiniAOntologyVocabulary.shallow(text)) fail("invalid_release")
    try {
      value = JSON.parse(text)
    } catch (ignore) {
      fail("invalid_release")
    }
    var only = (row, keys) => isMap(row) && Object.keys(row).length === keys.length && keys.every(k => isDef(row[k]))
    if (!only(value, ["format", "version", "roots", "layers"]) || value.format !== RELEASE || value.version !== 1 ||
        !isArray(value.roots) || !value.roots.length || !isArray(value.layers) || !value.layers.length || value.layers.length > 64) fail("invalid_release")
    var known = new Map()
    value.layers.forEach(function(row) {
      if (!only(row, ["name", "version", "parents", "digest", "ontology"]) || !named(row.name) || !Number.isSafeInteger(row.version) || row.version < 1 ||
          !isArray(row.parents) || new Set(row.parents).size !== row.parents.length) fail("invalid_release")
      var label = row.name + "@" + row.version
      if (known.has(label)) fail("invalid_release", label)
      row.parents.forEach(parent => known.has(parent) || fail("release_missing_parent", label + " needs " + parent))
      if (digest(row.name, row.version, row.ontology, row.parents.map(parent => known.get(parent).digest)) !== row.digest) fail("release_digest_mismatch", label)
      known.set(label, row)
    })
    if (new Set(value.roots).size !== value.roots.length || !value.roots.every(root => known.has(root))) fail("invalid_release")
    // The reviewed digest covers the roots and their ancestors, so nothing else may be in the file.
    var reached = new Set()
    var pending = value.roots.slice()
    while (pending.length) {
      var next = pending.pop()
      if (reached.has(next)) continue
      reached.add(next)
      known.get(next).parents.forEach(parent => pending.push(parent))
    }
    if (reached.size !== known.size) fail("invalid_release", "A layer belongs to no selected ontology")
    return { layers: value.layers, roots: value.roots, digest: sha256(canonical(["ontology-release-file-1", value.roots.map(root => known.get(root).digest).sort()])) }
  }

  // Copy a release into the scope of a catalog. Without the reviewed digest this only reports what would happen.
  function install(text, catalog, reviewed) {
    var release = unpack(text)
    var pins = new Map()
    var plan = release.layers.map(function(row) {
      var entries = {}
      entries["ontology:" + row.name] = row.ontology
      var imports = row.parents.map(parent => pins.get(parent))
      var pin = catalog.digest(row.name, row.version, entries, imports)
      pins.set(row.name + "@" + row.version, pin)
      var present = catalog.find(row.name, row.version)
      return { row: row, entries: entries, imports: imports, pin: pin, state: !present ? "new" : present === pin ? "present" : "conflict" }
    })
    // Check every parent reference now, so a bad layer cannot stop the copy halfway.
    var ready = new Map()
    release.layers.forEach(function(row) {
      var above = new Map()
      row.parents.forEach(parent => ready.get(parent).forEach((layer, label) => above.set(label, layer)))
      verify(row.name, validate(row.name, row.ontology), Array.from(above.values()))
      above.set(row.name + "@" + row.version, { name: row.name, entry: row.ontology })
      ready.set(row.name + "@" + row.version, above)
    })
    var out = { digest: release.digest, roots: release.roots.map(root => ({ layer: root, pin: pins.get(root) })),
      layers: plan.map(item => ({ name: item.row.name, version: item.row.version, state: item.state, pin: item.pin, releaseDigest: item.row.digest })) }
    var conflict = plan.find(item => item.state === "conflict")
    if (conflict && isDef(reviewed)) fail("release_version_conflict", conflict.row.name + "@" + conflict.row.version + " has other content in this scope")
    if (isUnDef(reviewed)) return Object.assign({ ok: !conflict, applied: false }, out)
    if (reviewed !== release.digest) fail("release_not_reviewed", "The digest is not the one of this file")
    plan.forEach(function(item) {
      if (catalog.publish(item.row.name, item.row.version, item.entries, item.imports) !== item.pin) fail("release_failed")
    })
    return Object.assign({ ok: true, applied: true }, out)
  }

  // Put parents before children. Names break ties, so the order in which pins were chosen never matters.
  function ordered(layers) {
    var selected = new Map(layers.map(layer => [layer.pin, layer]))
    var out = []
    var done = new Set()
    var rest = layers.slice().sort((a, b) => a.name < b.name ? -1 : 1)
    while (rest.length) {
      var next = rest.find(layer => layer.parents.every(pin => done.has(pin) || !selected.has(pin)))
      if (!next) fail("layer_cycle")
      done.add(next.pin)
      out.push(next)
      rest = rest.filter(layer => layer !== next)
    }
    return out
  }

  // Release digests identify the content, so the last result can be used again. Callers never change it.
  var last
  function combine(layers) {
    var key = layers.map(layer => layer.digest).sort().join()
    if (!last || last.key !== key) last = { key: key, value: merged(layers) }
    return last.value
  }

  // Merge layers into the one basis that pages fit into. Every row keeps the layer that stated it first.
  // An ancestor's statement stays. If two siblings exclude each other, neither statement is used.
  function merged(layers) {
    layers = ordered(layers)
    var label = layer => layer.name + " " + layer.version
    var above = new Map()
    layers.forEach(function(layer) {
      var all = new Set([layer.pin])
      layer.parents.forEach(pin => (above.get(pin) || new Set()).forEach(item => all.add(item)))
      above.set(layer.pin, all)
    })
    var items = new Map()
    var groups = { classes: [], entries: [] }
    layers.forEach(function(layer) {
      ;["classes", "entries"].forEach(group => layer.entry.content[group].forEach(function(row) {
        if (row.known) return
        var item = items.get(row.id)
        if (!item) {
          item = { id: row.id, name: row.name, group: group, labels: [], definitions: [], layer: layer }
          if (row.concept) item.concept = 1
          if (group === "entries") item.properties = {}
          items.set(row.id, item)
          groups[group].push(item)
        } else if (item.group !== group) fail("layer_conflict", item.name + " is a class and an entry")
        item.labels = Array.from(new Set(item.labels.concat(row.labels)))
        item.definitions = Array.from(new Set(item.definitions.concat(row.definitions)))
        Object.keys(row.properties || {}).forEach(key => item.properties[key] = Array.from(new Set((item.properties[key] || []).concat(row.properties[key]))))
        if (row.values) item.values = Array.from(new Set((item.values || []).concat(row.values)))
      }))
    })
    if (groups.classes.length > combined.classes || groups.entries.length > combined.entries) fail("layer_limit", groups.classes.length + " classes and " + groups.entries.length + " entries")

    // Two classes with one name cannot be told apart on a page yet.
    var names = new Map()
    groups.classes.forEach(function(item) {
      var key = facts.classKey(item.name)
      var other = names.get(key)
      if (other) fail("layer_homonym", item.name + " means different things in " + label(other.layer) + " and " + label(item.layer))
      names.set(key, item)
    })
    var labels = index(groups.classes, item => item.labels.map(facts.classKey))
    var classOf = function(name) {
      var key = facts.classKey(name)
      var found = names.get(key) || labels(key).length === 1 && labels(key)[0]
      return found ? found.id : __
    }
    var entriesNamed = index(groups.entries, item => [item.name].concat(item.labels).map(facts.nameKey))
    var nameOf = id => items.has(id) ? items.get(id).name : id

    // List the statements of all layers once, in the order in which they apply.
    var statements = []
    layers.forEach(function(layer) {
      var content = layer.entry.content
      var add = (kind, key, values) => statements.push(Object.assign({ kind: kind, key: JSON.stringify([kind].concat(key)), layer: layer }, values))
      content.classes.forEach(row => (row.parents || []).forEach(link => add("up", [row.id, link.id], { from: row.id, to: link.id, text: nameOf(row.id) + " is a kind of " + nameOf(link.id) })))
      content.entries.forEach(row => (row.classes || []).forEach(link => add("up", [row.id, link.id], { from: row.id, to: link.id, text: nameOf(row.id) + " is a " + nameOf(link.id) })))
      content.relations.forEach(row => add("relation", [row.s, row.p, row.o], { row: row, text: nameOf(row.s) + " " + row.p + " " + nameOf(row.o) }))
      content.rules.forEach(row => add("rule", [ruleKey(row)], { row: row, text: row.subject + " " + row.kind + " " + row.value }))
    })

    var withdrawn = new Set()
    var clashes = new Map()
    for (var round = 0; round < 50; round++) {
      var size = withdrawn.size
      var result = apply()
      if (withdrawn.size === size) break
      if (round === 49) fail("layer_conflict", "Too many statements exclude each other")
    }

    // Apply what is left. A conflict between siblings withdraws both sides and starts again.
    function apply() {
      var accepted = new Map()
      var up = new Map()
      var down = new Map()
      var targets = new Map()
      var longest = new Map()
      var disjoint = []
      var ruled = new Map()
      var refused = new Map()
      var slot = (subject, predicate) => subject + " " + predicate
      var rulesOf = (kind, subject) => ruled.get(JSON.stringify([kind, facts.classKey(subject)])) || []

      // Return the statements that lead from one item to a class above it.
      function path(from, to) {
        if (from === to) return []
        var seen = new Map([[from, null]])
        var pending = [from]
        while (pending.length) {
          var id = pending.shift()
          var links = up.get(id) || []
          for (var i = 0; i < links.length; i++) {
            if (seen.has(links[i].to)) continue
            seen.set(links[i].to, links[i])
            if (links[i].to === to) {
              var out = []
              for (var step = links[i]; step; step = seen.get(step.from)) out.push(step)
              return out
            }
            pending.push(links[i].to)
          }
        }
      }

      function below(id) {
        var out = new Set([id])
        var pending = [id]
        while (pending.length) (down.get(pending.pop()) || []).forEach(function(child) {
          if (out.has(child)) return
          out.add(child)
          pending.push(child)
        })
        return out
      }

      // Find accepted statements that cannot be true together with this one.
      function against(s) {
        if (s.kind === "up") {
          var loop = path(s.to, s.from)
          if (loop) return loop
          for (var i = 0; i < disjoint.length; i++) {
            var rule = disjoint[i]
            var sides = [[rule.a, rule.b], [rule.b, rule.a]]
            for (var j = 0; j < 2; j++) {
              var upper = path(s.to, sides[j][0])
              if (!upper) continue
              var other = below(sides[j][1])
              var shared = Array.from(below(s.from)).find(id => other.has(id))
              if (shared) return [rule].concat(upper, path(shared, s.from), path(shared, sides[j][1]))
            }
          }
          return
        }
        if (s.kind === "relation") {
          var stated = targets.get(slot(s.row.s, s.row.p)) || []
          var most = rulesOf("maxCardinality", s.row.p)[0]
          if (most && stated.length + 1 > Number(most.row.value)) return [most].concat(stated)
          if (s.row.p === "mapsTo") return rulesOf("notMapsTo", nameOf(s.row.s)).filter(r => facts.nameKey(r.row.value) === facts.nameKey(nameOf(s.row.o)))
          return
        }
        var row = s.row
        var same = rulesOf(row.kind, row.subject)
        if (row.kind === "maxCardinality") {
          var looser = same.filter(r => Number(r.row.value) < Number(row.value))
          if (looser.length) return looser
          // A stricter limit needs no exception, unless it comes from a sibling or relations already exceed it.
          var siblings = same.filter(r => Number(r.row.value) !== Number(row.value) && !inherits(s, r))
          if (siblings.length) return siblings
          var longestList = longest.get(row.subject)
          return longestList && longestList.length > Number(row.value) ? longestList : __
        }
        if (row.kind === "domainClass" || row.kind === "rangeClass") {
          return same.filter(r => r.layer !== s.layer && !path(classOf(row.value), classOf(r.row.value)))
        }
        if (row.kind === "inverseOf") return same.filter(r => r.layer !== s.layer && r.row.value !== row.value)
        if (row.kind === "notMapsTo") {
          return Array.from(accepted.values()).filter(r => r.kind === "relation" && r.row.p === "mapsTo" &&
            facts.nameKey(nameOf(r.row.s)) === facts.nameKey(row.subject) && facts.nameKey(nameOf(r.row.o)) === facts.nameKey(row.value))
        }
        if (row.kind === "disjointWith") {
          s.a = classOf(row.subject)
          s.b = classOf(row.value)
          if (!s.a || !s.b) return
          var right = below(s.b)
          var common = Array.from(below(s.a)).find(id => right.has(id))
          if (common) return path(common, s.a).concat(path(common, s.b))
        }
      }

      function inherits(s, other) {
        return other.owners.some(pin => above.get(s.layer.pin).has(pin))
      }

      statements.forEach(function(s) {
        if (withdrawn.has(s.key)) return
        if (accepted.has(s.key)) return accepted.get(s.key).owners.push(s.layer.pin)
        s.owners = [s.layer.pin]
        var found = against(s)
        if (found && found.length) {
          var siblings = found.filter(other => !inherits(s, other))
          if (!siblings.length) {
            refused.set(s.key + s.layer.pin, { kind: "needs_exception", layer: label(s.layer),
              detail: label(s.layer) + " says that " + s.text + ", which contradicts " + describe(found) })
            return
          }
          clashes.set(s.key, { kind: "layer_conflict", layer: label(s.layer),
            detail: label(s.layer) + " says that " + s.text + ", which contradicts " + describe(siblings) + ". Neither is used" })
          withdrawn.add(s.key)
          siblings.forEach(other => withdrawn.add(other.key))
          return
        }
        accepted.set(s.key, s)
        if (s.kind === "up") {
          if (!up.has(s.from)) up.set(s.from, [])
          up.get(s.from).push(s)
          if (!down.has(s.to)) down.set(s.to, [])
          down.get(s.to).push(s.from)
        } else if (s.kind === "relation") {
          var place = slot(s.row.s, s.row.p)
          if (!targets.has(place)) targets.set(place, [])
          targets.get(place).push(s)
          if (!longest.has(s.row.p) || longest.get(s.row.p).length < targets.get(place).length) longest.set(s.row.p, targets.get(place))
        } else {
          var key = JSON.stringify([s.row.kind, facts.classKey(s.row.subject)])
          var list = ruled.get(key) || []
          // Only the strictest limit applies.
          if (s.row.kind === "maxCardinality") {
            list.forEach(old => accepted.delete(old.key))
            list = []
          }
          ruled.set(key, list.concat(s))
          if (s.a && s.b) disjoint.push(s)
        }
      })
      return { accepted: accepted, refused: refused }
    }

    function describe(found) {
      var texts = Array.from(new Set(found.map(s => s.text + " (" + label(s.layer) + ")")))
      return texts.slice(0, 3).join(" and ") + (texts.length > 3 ? " and " + (texts.length - 3) + " more" : "")
    }

    // Write the basis in the form of an imported file.
    var source = layer => ({ name: layer.name, version: layer.version })
    var content = { classes: [], entries: [], relations: [], rules: [] }
    var links = new Map()
    result.accepted.forEach(function(s) {
      if (s.kind === "up") {
        if (!links.has(s.from)) links.set(s.from, [])
        links.get(s.from).push({ id: s.to, layer: source(s.layer) })
      } else content[s.kind === "relation" ? "relations" : "rules"].push(Object.assign({ layer: source(s.layer) }, s.row))
    })
    ;["classes", "entries"].forEach(group => groups[group].forEach(function(item) {
      var row = { id: item.id, name: item.name, labels: item.labels.filter(l => l !== item.name), definitions: item.definitions, layer: source(item.layer) }
      row[group === "classes" ? "parents" : "classes"] = links.get(item.id) || []
      if (item.concept) row.concept = 1
      if (group === "entries") row.properties = item.properties
      if (item.values) row.values = item.values
      content[group].push(row)
    }))
    var deprecated = []
    layers.forEach(layer => layer.entry.deprecated.forEach(row => deprecated.push({ id: row.id, replacedBy: row.replacedBy, name: nameOf(row.id),
      replacement: row.replacedBy && nameOf(row.replacedBy), layer: source(layer) })))
    return { layers: layers.map(layer => ({ name: layer.name, version: layer.version, releaseDigest: layer.digest })), content: content, deprecated: deprecated,
      issues: Array.from(clashes.values()).concat(Array.from(result.refused.values())) }
  }

  // Move a layer to new versions of its parents. An item that a parent no longer has needs a replacement.
  // input: previous, oldAncestors, ancestors, replace
  function rebase(input) {
    var old = inherited(input.oldAncestors)
    var base = inherited(input.ancestors)
    var content = input.previous.content
    var unresolved = []
    var removals = []
    var moved = new Map()
    var lost = new Set()
    var replacements = new Map()
    input.oldAncestors.concat(input.ancestors).forEach(layer => layer.entry.deprecated.forEach(row => row.replacedBy && replacements.set(row.id, row.replacedBy)))

    // The reviewer can replace an item of a parent, or hand one of this layer's own items to a parent.
    var rows = content.classes.concat(content.entries)
    var pickRow = picker(rows)
    Object.keys(input.replace || {}).forEach(function(from) {
      var row = pickRow(from, "replacement")
      var group = content.classes.includes(row) ? "classes" : "entries"
      moved.set(row.id, pick(Array.from(base[group].values()), String(input.replace[from]), "replacement").id)
    })
    ;["classes", "entries"].forEach(group => content[group].forEach(function(row) {
      var foreign = row.known || old[group].has(row.id)
      if (moved.has(row.id)) {
        if (!foreign) removals.push(row.id)
      } else if (foreign && !base[group].has(row.id)) {
        var next = base[group].get(replacements.get(row.id))
        lost.add(row.id)
        unresolved.push(Object.assign({ id: row.id, name: row.name, reason: "parent_removed" }, next ? { suggestion: next.name } : {}))
      }
    }))

    var target = id => moved.get(id) || id
    var links = list => Array.from(new Set(list.map(link => link.id).filter(id => !lost.has(id)).map(target))).map(id => ({ id: id }))
    var out = { classes: [], entries: [], relations: [], rules: [] }
    ;["classes", "entries"].forEach(function(group) {
      var written = new Map()
      var field = group === "classes" ? "parents" : "classes"
      content[group].forEach(function(row) {
        // A replaced item of this layer leaves only a reference to its replacement.
        if (lost.has(row.id)) return
        var id = target(row.id)
        var replaced = id !== row.id
        var next = { id: id, name: replaced ? base[group].get(id).name : row.name, labels: [], definitions: [] }
        if (group === "entries") next.properties = {}
        next[field] = []
        if (!row.known && !replaced) {
          next = Object.assign({}, row)
          next[field] = links(row[field]).filter(link => link.id !== id)
        }
        if (!written.has(id) || !replaced && !row.known) written.set(id, next)
      })
      // A link can lead to a replacement that this layer did not mention before.
      out[group] = Array.from(written.values())
    })
    var relations = new Map()
    content.relations.forEach(function(row) {
      if (lost.has(row.s) || lost.has(row.o)) return
      var next = { s: target(row.s), p: row.p, o: target(row.o) }
      if (next.s !== next.o) relations.set(canonical(next), next)
    })
    out.relations = Array.from(relations.values())
    var renamed = new Map()
    content.classes.forEach(row => moved.has(row.id) && renamed.set(facts.classKey(row.name), base.classes.get(moved.get(row.id)).name))
    out.rules = content.rules.map(function(row) {
      var next = Object.assign({}, row)
      if (["domainClass", "rangeClass", "disjointWith"].includes(row.kind)) next.value = renamed.get(facts.classKey(row.value)) || row.value
      if (row.kind === "disjointWith") next.subject = renamed.get(facts.classKey(row.subject)) || row.subject
      return next
    })

    // Deprecations can point to a parent as well.
    var own = new Set(rows.filter(row => !row.known).map(row => row.id))
    var previous = Object.assign({}, input.previous, { deprecated: input.previous.deprecated.map(function(row) {
      if (!row.replacedBy) return row
      var next = target(row.replacedBy)
      if (own.has(next) || base.classes.has(next) || base.entries.has(next)) return Object.assign({}, row, { replacedBy: next })
      if (!lost.has(next)) unresolved.push({ id: next, name: next, reason: "parent_removed" })
      return { id: row.id, since: row.since }
    }) })
    return { content: out, previous: previous, removals: removals, entries: out.entries.map(row => row.id), unresolved: unresolved }
  }

  // Say what another selection of layers changes in one wiki. Items are compared by identifier and counted where pages use them.
  function effect(before, after, old, next) {
    var limit = 200
    var pages = new Set(before.documents.map(doc => doc.path))
    var used = new Map()

    function use(id, sources, entry) {
      if (!used.has(id)) used.set(id, { entries: 0, pages: new Set() })
      if (entry) used.get(id).entries++
      sources.forEach(path => pages.has(path) && used.get(id).pages.add(path))
    }

    var local = row => row.origins.some(origin => origin !== "import")
    before.classes.concat(before.concepts).forEach(row => use(row.id, row.sources))
    before.instances.forEach(function(row) {
      use(row.id, row.sources)
      if (local(row)) row.classes.forEach(link => use(link.id, row.sources, true))
    })
    var count = function(row) {
      var found = used.get(row.id)
      return { entries: found ? found.entries : 0, pages: found ? found.pages.size : 0 }
    }
    var rows = value => new Map((value ? value.content.classes.concat(value.content.entries) : []).map(row => [row.id, row]))
    var left = rows(old)
    var right = rows(next)
    var out = { added: [], renamed: [], deprecated: [], removed: [] }
    right.forEach(function(row, id) {
      if (!left.has(id)) out.added.push({ name: row.name, layer: row.layer.name })
      else if (left.get(id).name !== row.name) out.renamed.push(Object.assign({ from: left.get(id).name, to: row.name }, count(row)))
    })
    left.forEach((row, id) => right.has(id) || out.removed.push(Object.assign({ name: row.name, layer: row.layer.name }, count(row))))
    var earlier = new Set((old ? old.deprecated : []).map(row => row.id))
    ;(next ? next.deprecated : []).forEach(row => earlier.has(row.id) || out.deprecated.push(Object.assign({ name: row.name, replacement: row.replacement }, count(row))))

    // A new version number alone is not a new contradiction.
    var names = new Set((old ? old.layers : []).concat(next ? next.layers : []).map(layer => layer.name))
    var plain = issue => issue.kind + " " + issue.detail.replace(/([a-z][a-z0-9.-]*) \d+/g, (text, name) => names.has(name) ? name : text)
    var kinds = ["needs_exception", "layer_conflict", "hierarchy_cycle", "differs_from_import", "ambiguous_import_match", "disjoint_classes",
      "constraint_violated", "conflicting_datatype", "conflicting_default", "conflicting_mandatory"]
    var conflicts = model => model.issues.filter(i => kinds.includes(i.kind))
    var compare = (from, to) => {
      var known = new Set(conflicts(from).map(plain))
      return conflicts(to).filter(i => !known.has(plain(i))).map(i => ({ kind: i.kind, detail: i.detail }))
    }
    out.contradicted = compare(before, after)
    out.settled = compare(after, before)
    // Labels and entries of pages that now fit into an inherited item.
    var fits = after.layers && after.layers.folded ? after.layers : { folded: [], joined: [] }
    out.folded = fits.folded
    out.joined = fits.joined
    var order = (a, b) => (b.pages || 0) - (a.pages || 0) || (canonical(a) < canonical(b) ? -1 : 1)
    out.totals = {}
    Object.keys(out).filter(key => key !== "totals").forEach(function(key) {
      out.totals[key] = out[key].length
      out[key] = out[key].slice().sort(order).slice(0, limit)
    })
    var size = model => ({ classes: model.classes.filter(c => !c.document).length + model.concepts.length, entries: model.instances.length, relations: model.relations.length })
    out.before = size(before)
    out.after = size(after)
    return out
  }

  return { combine: combine, rebase: rebase, effect: effect, validate: validate, verify: verify, prepare: prepare, digest: digest, summary: summary, pack: pack, unpack: unpack, install: install, fail: fail }
})()
