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
  // For one wiki or one layer.
  var maxExceptions = 500
  var maxMeanings = 200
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
        !isArray(item.deprecated) || !isArray(item.exceptions) || item.exceptions.length > maxExceptions || !item.exceptions.every(e => validException(e)) ||
        new Set(item.exceptions.map(e => e.target.ref)).size !== item.exceptions.length ||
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
    // An exception can only change what an ancestor states.
    if (item.exceptions.length) {
      var all = survey(ancestors)
      var stated = statedBy(all)
      item.exceptions.forEach(e => usable(e, stated, all) || fail("layer_missing_reference", "exception for " + e.target.text))
    }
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
    var unresolved = []

    // A replaced statement belongs to its exception. It must not stay behind when the exception goes.
    var exceptions = (input.exceptions || previous && previous.exceptions || []).map(publicException).sort(byTarget)
    var covered = new Set()
    var all = survey(input.ancestors || [])
    if (exceptions.length) {
      var stated = statedBy(all)
      exceptions = exceptions.filter(function(e) {
        if (!usable(e, stated, all)) {
          unresolved.push({ id: statementId(e.target.ref), name: e.target.text, reason: "stale_exception" })
          return false
        }
        if (e.action === "replace" && isUnDef(e.value.name)) covered.add(all.replacement(all.statement(e.target.ref), e.value).ref)
        return true
      })
    }
    var excluded = { candidates: 0, entries: 0, relations: 0, rules: 0 }
    var joined = []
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
      if (item && row.name !== all.qualified(all.items.get(id))) labels.push(row.name)
      // Pages keep using earlier names, so these stay until the reviewer removes them.
      if (renamed.has(row)) labels.push(renamed.get(row).name)
      if (oldIds.has(id)) labels = labels.concat(oldIds.get(id).labels)
      labels = labels.filter(label => !droppedLabels.has(facts.nameKey(label)))
      var out = { id: id, name: name, labels: labels.filter(l => l !== name && !(item && item.labels.has(l))),
        definitions: row.definitions.filter(d => !(item && item.definitions.has(d))) }
      var targets = Array.from(new Set(links.filter(link => !link.weak && ids.has(link.id)).map(link => ids.get(link.id))))
        .filter(target => target !== id && exists(target) && !(item && item.links.has(target)) && !covered.has(JSON.stringify(["up", id, target])))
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
      if (!base.relations.has(canonical(next)) && !covered.has(JSON.stringify(["relation", next.s, next.p, next.o]))) links.set(canonical(next), next)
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
    all.groups.classes.forEach(item => classNames.add(facts.classKey(all.qualified(item))))
    // A name in a rule means this layer's own class before an inherited one.
    var ownNames = new Map(content.classes.filter(row => !base.classes.has(row.id)).map(row => [facts.classKey(row.name), row.id]))
    var ruleRef = function(row) {
      var own = value => ownNames.get(facts.classKey(value))
      return ["domainClass", "rangeClass", "disjointWith"].includes(row.kind) && (own(row.value) || row.kind === "disjointWith" && own(row.subject)) ? "" : all.ruleRef(row)
    }
    var baseRules = new Set(all.statements.filter(s => s.kind === "rule").map(s => s.ref))
    var visible = value => entryNames.has(facts.nameKey(value)) || classNames.has(facts.classKey(value))
    content.rules = input.content.rules.filter(function(row) {
      var allowed = row.kind === "notMapsTo" ? visible(row.subject) && visible(row.value) :
        row.kind === "disjointWith" ? classNames.has(facts.classKey(row.subject)) && classNames.has(facts.classKey(row.value)) :
        !["domainClass", "rangeClass"].includes(row.kind) || classNames.has(facts.classKey(row.value))
      if (!allowed) excluded.rules++
      return allowed && !baseRules.has(ruleRef(row)) && !covered.has(ruleRef(row))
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

    var item = { schema: 1, content: content, deprecated: deprecated, exceptions: exceptions }
    if (isString(input.title) && input.title.trim()) item.title = input.title.trim()
    else if (previous && previous.title) item.title = previous.title
    if (!content.classes.concat(content.entries).some(row => !row.known) && !content.rules.length && !content.relations.length && !exceptions.length) fail("layer_empty")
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
    ;["relations", "rules", "exceptions"].forEach(function(group) {
      var list = value => !value ? [] : group === "exceptions" ? value.exceptions : value.content[group]
      var left = new Set(list(previous).map(canonical))
      var right = new Set(list(item).map(canonical))
      out[group] = { added: Array.from(right).filter(key => !left.has(key)).length, removed: Array.from(left).filter(key => !right.has(key)).length }
    })
    return out
  }

  // Count what a layer adds, without showing it.
  function summary(layer) {
    return Object.assign({ name: layer.name, version: layer.version, pin: layer.pin, releaseDigest: layer.digest, parents: layer.parents,
      deprecated: layer.entry.deprecated.length, exceptions: layer.entry.exceptions.length }, MiniAOntologyImport.count(layer.entry.content))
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
      above.set(row.name + "@" + row.version, { pin: row.name + "@" + row.version, name: row.name, version: row.version, parents: row.parents, entry: row.ontology })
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

  // A page or folder can say which class a shared name means. Two classes can also be one and the same here.
  function validMeaning(m) {
    var words = (value, max) => isString(value) && value.trim() === value && value.length > 0 && value.length <= max
    if (!isMap(m) || !words(m.author, 200) || !words(m.recorded, 40) || isDef(m.reason) && !words(m.reason, 500)) return false
    var fields = { same: ["keep", "other"], use: ["name", "means", "path"] }[m.kind]
    if (!fields || !Object.keys(m).every(k => ["kind", "author", "recorded", "reason", "text"].concat(fields).includes(k)) || !words(m.text, 1000)) return false
    return m.kind === "same" ? words(m.keep, 512) && words(m.other, 512) && m.keep !== m.other :
      words(m.name, 200) && words(m.means, 512) && validPath(m.path)
  }

  // Blank means the whole wiki. A folder ends with a slash.
  function validPath(path) {
    return path === "" || isString(path) && path.length <= 1024 && /(?:\/|\.md)$/i.test(path) && !/^[\/@]|\\|[\x00-\x1f]/.test(path) &&
      !path.split("/").some(part => part === ".." || part === ".") && !path.includes("//")
  }

  function publicMeaning(m) {
    return m.kind === "same" ? { kind: m.kind, keep: m.keep, other: m.other, text: m.text } : { kind: m.kind, name: m.name, means: m.means, path: m.path, text: m.text }
  }

  // What is decided about: one name in one place, or one pair of classes.
  function meaningKey(m) {
    return canonical(m.kind === "same" ? ["same", [m.keep, m.other].sort()] : ["use", facts.classKey(m.name), m.path])
  }

  // A decision waits while its class is missing or its name has one meaning only.
  function describeMeaning(m, view) {
    var exists = id => view.items.has(id) && !view.gone.has(id)
    var out = { id: sha256(meaningKey(m)).slice(0, 16), kind: m.kind, text: m.text }
    if (m.kind === "same") out.state = exists(m.keep) && exists(m.other) ? "applied" : "waiting"
    else {
      var key = facts.classKey(m.name)
      var id = exists(m.means) && view.target(m.means)
      var choices = view.shared.get(key) || []
      Object.assign(out, { key: key, path: m.path, state: choices.some(item => item.id === id) ? "applied" : "waiting" })
      if (out.state === "applied") out.name = view.finalName(id)
    }
    return out
  }

  // Record, change or remove one decision about a name.
  // input: decision (use, same or remove), name, means, path, author, reason, recorded
  function mean(layers, meanings, exceptions, today, input) {
    var combined = combine(layers, exceptions, today, meanings)
    var all = survey(layers)
    var out = new Map(meanings.map(m => [meaningKey(m), m]))
    if (input.decision === "remove") {
      var old = meanings.find(m => sha256(meaningKey(m)).slice(0, 16) === input.name)
      if (!old) fail("unknown_meaning", input.name)
      out.delete(meaningKey(old))
      return Array.from(out.values())
    }
    var trim = value => isString(value) ? value.trim() : ""
    var record = { kind: input.decision, author: trim(input.author), recorded: input.recorded }
    if (!record.author) fail("invalid_meaning", "Enter an author")
    if (trim(input.reason)) record.reason = trim(input.reason)
    if (input.decision === "same") {
      var keep = all.pick(trim(input.name), true)
      var other = all.pick(trim(input.means), true)
      if (keep === other) fail("invalid_meaning", "Choose two classes")
      // Joining a class with a broader one would also join everything between them.
      var parents = new Map(combined.content.classes.map(row => [row.id, row.parents.map(link => link.id)]))
      var reaches = function(from, to) {
        var seen = new Set()
        var pending = [from]
        while (pending.length) {
          var id = pending.pop()
          if (id === to) return true
          if (!seen.has(id)) (parents.get(id) || []).forEach(next => pending.push(next))
          seen.add(id)
        }
        return false
      }
      if (reaches(keep.id, other.id) || reaches(other.id, keep.id)) fail("invalid_meaning", "One of these classes is a kind of the other")
      Object.assign(record, { keep: keep.id, other: other.id, text: all.nameOf(other.id) + " is the same as " + all.nameOf(keep.id) })
    } else if (input.decision === "use") {
      var shared = combined.names.find(row => row.key === facts.classKey(input.name))
      if (!shared) fail("invalid_meaning", input.name + " has one meaning only")
      var path = trim(input.path)
      if (!validPath(path)) fail("invalid_meaning", "Use a page, or a folder ending in /")
      var choice = shared.choices.find(row => row.id === trim(input.means) || facts.classKey(row.name) === facts.classKey(input.means || ""))
      if (!choice) fail("invalid_meaning", "Choose " + shared.choices.map(row => row.name).join(" or "))
      Object.assign(record, { name: shared.name, means: choice.id, path: path, text: shared.name + " means " + choice.name + (path ? " in " + path : " in this wiki") })
    } else fail("invalid_meaning", "Choose use, same or remove")
    if (!validMeaning(record)) fail("invalid_meaning", record.text)
    out.set(meaningKey(record), record)
    if (out.size > maxMeanings) fail("meaning_limit", String(maxMeanings))
    return Array.from(out.values())
  }

  // Statements are identified by the items they connect, so a new name in a base does not make an exception stale.
  function statementId(ref) {
    return sha256(ref).slice(0, 16)
  }

  function itemRef(id) {
    return JSON.stringify(["item", id])
  }

  function nameRef(id, name) {
    return JSON.stringify(["name", id, name])
  }

  function labelRef(id, name) {
    return JSON.stringify(["label", id, facts.nameKey(name)])
  }

  function byTarget(a, b) {
    return a.target.ref < b.target.ref ? -1 : 1
  }

  function overdue(e, today) {
    return isString(today) && isString(e.reviewBy) && e.reviewBy < today
  }

  // The author and the time stay in the wiki that recorded the exception.
  function publicException(e) {
    var out = { target: e.target, action: e.action, reason: e.reason }
    if (isDef(e.value)) out.value = e.value
    if (isDef(e.reviewBy)) out.reviewBy = e.reviewBy
    return out
  }

  // Read the kind and the parts of a target. Only the exact form that a statement produces is accepted.
  function targetParts(ref) {
    try {
      var parts = JSON.parse(ref)
    } catch (ignore) {
      return
    }
    var sizes = { up: 3, relation: 4, rule: 4, name: 3, label: 3, item: 2 }
    if (isArray(parts) && parts.every(isString) && sizes[parts[0]] === parts.length && JSON.stringify(parts) === ref) return parts
  }

  // Check one stored exception. Its value has the form that its target needs.
  function validException(e, local) {
    var keys = ["target", "action", "value", "reason", "reviewBy"].concat(local ? ["author", "recorded"] : [])
    var words = (value, max) => isString(value) && value.trim() === value && value.length > 0 && value.length <= max
    if (!isMap(e) || !Object.keys(e).every(k => keys.includes(k)) || !words(e.reason, 500) || !["suppress", "replace", "restore"].includes(e.action)) return false
    var t = e.target
    if (!isMap(t) || Object.keys(t).length !== 4 || !words(t.ref, 4096) || !named(t.layer) || !Number.isSafeInteger(t.version) || !words(t.text, 1000)) return false
    var parts = targetParts(t.ref)
    if (!parts || isDef(e.reviewBy) && !validDate(e.reviewBy)) return false
    if (local && (!words(e.author, 200) || !words(e.recorded, 40))) return false
    if (e.action !== "replace") return isUnDef(e.value) && (e.action !== "suppress" || parts[0] !== "name")
    var fields = { up: ["to"], relation: ["p", "o"], rule: ["value"], name: ["name"] }[parts[0]]
    return !!fields && isMap(e.value) && Object.keys(e.value).length === fields.length && fields.every(k => words(e.value[k], 2048))
  }

  function validDate(text) {
    if (!isString(text) || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
    var time = new Date(text + "T00:00:00Z")
    return !isNaN(time.getTime()) && time.toISOString().slice(0, 10) === text
  }

  // List what the layers state, in the order in which it applies. Nothing is decided here.
  function survey(layers) {
    layers = ordered(layers)
    var label = layer => layer.name + (layer.version ? " " + layer.version : "")
    var above = new Map()
    layers.forEach(function(layer) {
      var all = new Set([layer.pin])
      layer.parents.forEach(pin => (above.get(pin) || new Set()).forEach(item => all.add(item)))
      above.set(layer.pin, all)
    })
    // The wiki comes below all its layers.
    var wiki = { pin: "wiki", name: "this wiki" }
    above.set(wiki.pin, new Set(layers.map(layer => layer.pin).concat(wiki.pin)))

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

    // Two areas can use one class name for different things. Each then needs the name of its layer as well.
    var classesNamed = index(groups.classes, item => [facts.classKey(item.name)])
    var qualified = item => item.layer.name + ":" + item.name
    var classesQualified = index(groups.classes, item => [facts.classKey(qualified(item))])
    var classesLabelled = index(groups.classes, item => item.labels.map(facts.classKey))

    // Find the class that a rule names. A layer means its own class first, and otherwise one that it inherits.
    function classOf(name, layer) {
      if (items.has(name)) return name
      var key = facts.classKey(name)
      var visible = rows => layer ? rows.filter(item => above.get(layer.pin).has(item.layer.pin)) : rows
      var found = visible(classesNamed(key))
      if (found.length > 1 && found.some(item => item.layer === layer)) found = found.filter(item => item.layer === layer)
      if (!found.length) found = visible(classesQualified(key))
      if (!found.length) found = visible(classesLabelled(key))
      return found.length === 1 ? found[0].id : __
    }

    // Find an item by the name that a rule uses. A label counts only if one item has it.
    function finder(rows, keyOf) {
      var byName = index(rows, item => [keyOf(item.name)])
      var byLabel = index(rows, item => item.labels.map(keyOf))
      return function(name) {
        var key = keyOf(name)
        var found = byName(key)[0] || byLabel(key).length === 1 && byLabel(key)[0]
        return found ? found.id : __
      }
    }
    var entryOf = finder(groups.entries, facts.nameKey)
    var nameOf = function(id) {
      var item = items.get(id)
      if (!item) return id
      return item.group === "classes" && classesNamed(facts.classKey(item.name)).length > 1 ? qualified(item) : item.name
    }

    function ruleRef(row, layer) {
      var classed = ["domainClass", "rangeClass", "disjointWith"].includes(row.kind)
      var side = value => classed ? classOf(value, layer) || facts.classKey(value) : row.kind === "notMapsTo" ? entryOf(value) || facts.nameKey(value) : value
      return JSON.stringify(["rule", row.kind, ["disjointWith", "notMapsTo"].includes(row.kind) ? side(row.subject) : row.subject, side(row.value)])
    }

    // Make one statement. Parts are the items it cannot do without.
    function up(from, to) {
      var ref = JSON.stringify(["up", from, to])
      var isClass = items.has(from) && items.get(from).group === "classes"
      return { kind: "up", key: ref, ref: ref, from: from, to: to, parts: [from, to], text: nameOf(from) + (isClass ? " is a kind of " : " is a ") + nameOf(to) }
    }

    function relation(row) {
      var ref = JSON.stringify(["relation", row.s, row.p, row.o])
      return { kind: "relation", key: ref, ref: ref, row: row, parts: [row.s, row.o], text: nameOf(row.s) + " " + row.p + " " + nameOf(row.o) }
    }

    function rule(row, layer) {
      var ref = ruleRef(row, layer)
      var ends = JSON.parse(ref).slice(2)
      var shown = (id, value) => items.has(id) ? nameOf(id) : value
      return { kind: "rule", key: ref, ref: ref, row: row, subject: ends[0], value: ends[1], parts: ends.filter(id => items.has(id)),
        text: shown(ends[0], row.subject) + " " + row.kind + " " + shown(ends[1], row.value) }
    }

    var statements = []
    layers.forEach(function(layer) {
      var content = layer.entry.content
      var add = s => statements.push(Object.assign(s, { layer: layer }))
      content.classes.forEach(row => (row.parents || []).forEach(link => add(up(row.id, link.id))))
      content.entries.forEach(row => (row.classes || []).forEach(link => add(up(row.id, link.id))))
      content.relations.forEach(row => add(relation(row)))
      content.rules.forEach(row => add(rule(row, layer)))
    })

    function replacement(s, value) {
      if (s.kind === "up") return up(s.from, value.to)
      if (s.kind === "relation") return relation({ s: s.row.s, p: value.p, o: value.o })
      return rule(Object.assign({}, s.row, { value: value.value }))
    }

    // Build these indexes only when an exception needs them.
    var byRef
    var pickers = {}
    var statement = function(ref) {
      if (!byRef) {
        byRef = new Map()
        statements.forEach(s => byRef.has(s.ref) || byRef.set(s.ref, s))
      }
      return byRef.get(ref)
    }
    var choose = function(wanted, classesOnly) {
      if (!pickers[classesOnly]) pickers[classesOnly] = picker(classesOnly ? groups.classes : groups.classes.concat(groups.entries))
      var exact = classesQualified(facts.classKey(wanted))
      if (exact.length === 1 && !classesNamed(facts.classKey(wanted)).length) return exact[0]
      return pickers[classesOnly](wanted, classesOnly ? "class" : "item")
    }

    return { statement: statement, pick: choose, qualified: qualified, up: up, relation: relation, layers: layers, above: above, wiki: wiki, items: items, groups: groups, label: label, classOf: classOf, entryOf: entryOf, nameOf: nameOf,
      ruleRef: ruleRef, statements: statements, replacement: replacement }
  }

  // Index everything that an exception can change, with the layers that state it.
  function statedBy(all) {
    var out = new Map()

    function add(ref, kind, text, layer) {
      if (!out.has(ref)) out.set(ref, { ref: ref, kind: kind, text: text, layer: layer, owners: new Set() })
      out.get(ref).owners.add(layer.pin)
    }

    all.statements.forEach(s => add(s.ref, s.kind, s.text, s.layer))
    all.items.forEach(function(item) {
      add(itemRef(item.id), "item", item.name + " is part of the ontology", item.layer)
      add(nameRef(item.id, item.name), "name", item.name + " is called " + item.name, item.layer)
    })
    all.layers.forEach(layer => layer.entry.content.classes.concat(layer.entry.content.entries).forEach(row => (row.labels || []).forEach(name =>
      add(labelRef(row.id, name), "label", all.nameOf(row.id) + " is also called " + name, layer))))
    return out
  }

  // An exception works while its target is stated above it and the items of its value exist.
  function usable(e, stated, all, layer) {
    var target = stated.get(e.target.ref)
    if (!target) return false
    if (layer && !Array.from(target.owners).some(pin => pin !== layer.pin && all.above.get(layer.pin).has(pin))) return false
    if (e.action !== "replace") return true
    var link = e.value.to || e.value.o
    if (link && !all.items.has(link)) return false
    return !(e.value.to && all.items.get(link).group !== "classes") &&
      !(target.kind === "rule" && ["domainClass", "rangeClass", "disjointWith"].includes(targetParts(target.ref)[1]) && !all.classOf(e.value.value))
  }

  // Decide which exception applies to each target. The nearest one to the wiki wins. Parents that disagree leave the original in place.
  function settle(all, own, today) {
    var found = new Map()
    var out = { decisions: new Map(), list: [], issues: [], stated: new Map() }
    var note = (e, layer) => found.set(e.target.ref, (found.get(e.target.ref) || []).concat({ e: e, layer: layer }))
    all.layers.forEach(layer => layer.entry.exceptions.forEach(e => note(e, layer)))
    own.forEach(e => note(e, all.wiki))
    if (!found.size) return out
    var stated = out.stated = statedBy(all)
    var leaves = all.layers.filter(layer => !all.layers.some(other => other !== layer && all.above.get(other.pin).has(layer.pin)))
    var nearest = rows => rows.filter(x => !rows.some(y => y !== x && all.above.get(y.layer.pin).has(x.layer.pin)))

    found.forEach(function(rows, ref) {
      var target = stated.get(ref)
      var valid = rows.filter(x => usable(x.e, stated, all, x.layer === all.wiki ? __ : x.layer))
      var outcomes = new Map()
      var outcome = x => x.e.action === "restore" ? "restore" : canonical([x.e.action, x.e.value || null])
      if (valid.some(x => x.layer === all.wiki)) nearest(valid).forEach(x => outcomes.set(outcome(x), x))
      else if (valid.length) leaves.forEach(function(leaf) {
        var inside = all.above.get(leaf.pin)
        if (!Array.from(target.owners).some(pin => inside.has(pin))) return
        var near = nearest(valid.filter(x => inside.has(x.layer.pin)))
        if (!near.length) outcomes.set("restore", { layer: leaf })
        near.forEach(x => outcomes.set(outcome(x), x))
      })
      var agreed = outcomes.size === 1 && Array.from(outcomes.values())[0]
      if (agreed && agreed.e && agreed.e.action !== "restore") out.decisions.set(ref, { action: agreed.e.action, value: agreed.e.value, layer: agreed.layer })
      if (outcomes.size > 1) {
        out.issues.push({ kind: "layer_conflict", targets: [{ id: statementId(ref), text: target.text, layer: all.label(target.layer) }],
          detail: Array.from(outcomes.values()).map(x => all.label(x.layer) + (x.e ? " has an exception for it" : " keeps it")).sort().join(" and ") +
            ": " + target.text + " (" + all.label(target.layer) + "). It stays until this wiki decides" })
      }
      rows.forEach(function(x) {
        var row = { id: statementId(ref), ref: ref, by: all.label(x.layer), layer: x.e.target.layer, version: x.e.target.version, kind: targetParts(ref)[0], action: x.e.action, was: x.e.target.text,
          now: x.e.action === "replace" && valid.includes(x) ? described(all, ref, stated, x.e.value) : __, reason: x.e.reason, reviewBy: x.e.reviewBy,
          state: !valid.includes(x) ? "stale" : outcomes.size > 1 ? "conflict" : outcome(x) === Array.from(outcomes.keys())[0] ? "applied" : "overruled" }
        if (row.state === "stale") out.issues.push({ kind: "exception_stale", detail: row.by + " has an exception for a statement that is gone: " + row.was })
        else if (overdue(x.e, today)) {
          row.due = true
          out.issues.push({ kind: "exception_review_due", detail: "Check the exception of " + row.by + " for: " + row.was + ". Its date was " + x.e.reviewBy })
        }
        out.list.push(row)
      })
    })
    out.list.sort((a, b) => a.was + a.by < b.was + b.by ? -1 : 1)
    return out
  }

  // Say in words what replaces a statement.
  function described(all, ref, stated, value) {
    var parts = targetParts(ref)
    if (parts[0] === "name") return parts[2] + " is called " + value.name
    return all.replacement(all.statement(ref), value).text
  }

  // Build an exception from what a person entered. Names are resolved to identifiers once, here.
  function makeException(all, target, input, local) {
    if (!isMap(input) || !Object.keys(input).every(k => ["action", "value", "reason", "reviewBy", "author", "recorded"].includes(k))) fail("invalid_exception", target.text)
    var trim = value => isString(value) ? value.trim() : value
    var out = { target: { ref: target.ref, layer: target.layer.name, version: target.layer.version, text: target.text.slice(0, 1000).trim() }, action: input.action, reason: trim(input.reason) }
    if (isDef(input.reviewBy) && input.reviewBy !== "") out.reviewBy = input.reviewBy
    if (local) {
      out.author = trim(input.author)
      out.recorded = input.recorded
      if (!out.author) fail("invalid_exception", "Enter an author")
    }
    if (!out.reason) fail("invalid_exception", "Enter a reason")
    if (out.reviewBy && !validDate(out.reviewBy)) fail("invalid_exception", "Use YYYY-MM-DD for the review date")
    if (input.action === "suppress" && target.kind === "name") fail("invalid_exception", "Replace a name, or suppress the whole item")
    if (input.action === "replace") {
      if (["item", "label"].includes(target.kind)) fail("invalid_exception", "Only suppress works for an item or a label")
      var value = isNumber(input.value) ? String(input.value) : trim(input.value)
      if (isUnDef(value) || value === "") fail("invalid_exception", "Enter a replacement")
      var parts = targetParts(target.ref)
      if (target.kind === "up") out.value = { to: all.pick(String(value), true).id }
      else if (target.kind === "name") out.value = { name: String(value) }
      else if (target.kind === "relation") {
        var next = isMap(value) ? value : { o: String(value) }
        if (!Object.keys(next).every(k => ["p", "o"].includes(k))) fail("invalid_exception", "A relation needs o, and p for another predicate")
        out.value = { p: next.p || parts[2], o: next.o ? all.pick(String(next.o), false).id : parts[3] }
      } else {
        var named = ["domainClass", "rangeClass", "disjointWith"].includes(parts[1])
        out.value = { value: named ? all.nameOf(all.pick(String(value), true).id) : String(value) }
      }
      if (target.kind !== "name") checkReplacement(all, target, out.value)
      else if (out.value.name === parts[2]) fail("invalid_exception", "The replacement changes nothing")
    }
    if (!validException(out, local)) fail("invalid_exception", target.text)
    return out
  }

  // The reader of imported files knows which rules and relations are valid.
  function checkReplacement(all, target, value) {
    var next = all.replacement(all.statement(target.ref), value)
    if (next.ref === target.ref) fail("invalid_exception", "The replacement changes nothing")
    if (next.kind === "up") {
      if (next.from === next.to) fail("invalid_exception", next.text)
      return
    }
    var row = id => ({ id: id, name: all.nameOf(id), labels: [], definitions: [] })
    var groupOf = name => next.parts.filter(id => all.items.get(id).group === name).map(row)
    var read
    try {
      read = MiniAOntologyImport.normalize({ classes: groupOf("classes").map(c => Object.assign(c, { parents: [] })),
        entries: groupOf("entries").map(e => Object.assign(e, { classes: [], properties: {} })),
        relations: next.kind === "relation" ? [next.row] : [], rules: next.kind === "rule" ? [next.row] : [], partial: true })
    } catch (ignore) {
      fail("invalid_exception", next.text)
    }
    if (read.issues.length || read.content.relations.length + read.content.rules.length !== 1) fail("invalid_exception", next.text)
  }

  // Apply decisions to a list of exceptions and name the ones that still need one.
  // decisions: by statement ID, "keep", "drop" or a new exception. local: recorded in a wiki instead of a layer.
  function decide(input) {
    var all = survey(input.layers)
    var stated = statedBy(all)
    var out = new Map(input.exceptions.map(e => [statementId(e.target.ref), e]))
    var decisions = input.decisions || {}
    if (!isMap(decisions)) fail("invalid_params", "exceptions need an object")
    var wanted = new Set(Object.keys(decisions).filter(id => isMap(decisions[id])))
    var targets = new Map()
    if (wanted.size) stated.forEach(function(target, ref) {
      var id = statementId(ref)
      if (wanted.has(id)) targets.set(id, target)
    })
    // Keep applies an exception to what now stands in the same place.
    var place = ref => JSON.stringify(targetParts(ref).slice(0, { up: 2, relation: 3, rule: 3, name: 2 }[targetParts(ref)[0]]))
    var works = e => usable(e, stated, all)

    Object.keys(decisions).forEach(function(id) {
      var decision = decisions[id]
      var old = out.get(id)
      if (isMap(decision)) {
        if (!targets.has(id)) fail("unknown_statement", id)
        out.set(id, makeException(all, targets.get(id), decision, input.local))
        return
      }
      if (!old) fail("unknown_exception", id)
      if (decision === "drop") return out.delete(id)
      if (decision !== "keep") fail("invalid_params", "Choose keep, drop or a new exception for " + id)
      if (works(old)) return
      var next = Array.from(stated.values()).filter(target => !["item", "label"].includes(target.kind) && place(target.ref) === place(old.target.ref))
      if (next.length !== 1 || out.has(statementId(next[0].ref))) fail("exception_needs_edit", old.target.text)
      var moved = Object.assign({}, old, { target: { ref: next[0].ref, layer: next[0].layer.name, version: next[0].layer.version, text: next[0].text.slice(0, 1000).trim() } })
      if (!works(moved)) fail("exception_needs_edit", old.target.text)
      if (old.action === "replace" && old.value.name !== targetParts(next[0].ref)[2] && next[0].kind !== "name") checkReplacement(all, next[0], old.value)
      out.delete(id)
      out.set(statementId(next[0].ref), moved)
    })
    if (out.size > maxExceptions) fail("exception_limit", String(maxExceptions))
    var list = Array.from(out.values()).sort(byTarget)
    return { exceptions: list, stale: list.filter(e => !works(e)).map(e => ({ id: statementId(e.target.ref), was: e.target.text, action: e.action, reason: e.reason })) }
  }

  // Find statements that an exception can change.
  function statements(layers, query, limit) {
    var all = survey(layers)
    var words = String(query || "").trim().toLowerCase().split(/\s+/).filter(word => word)
    var found = Array.from(statedBy(all).values()).filter(function(target) {
      var text = target.text.toLowerCase()
      return words.every(word => text.includes(word))
    })
    return { total: found.length, statements: found.slice(0, limit).map(target => ({ id: statementId(target.ref), kind: target.kind, text: target.text, layer: all.label(target.layer),
      actions: target.kind === "name" ? ["replace"] : ["item", "label"].includes(target.kind) ? ["suppress"] : ["suppress", "replace"] })) }
  }

  // Release digests identify the content, so the last result can be used again. Callers never change it.
  // own: exceptions of the wiki. today: date as YYYY-MM-DD, to report exceptions that need another look.
  var last
  // meanings: what this wiki decided about class names that several layers use.
  function combine(layers, own, today, meanings) {
    meanings = (meanings || []).map(publicMeaning).sort((a, b) => canonical(a) < canonical(b) ? -1 : 1)
    own = (own || []).map(publicException)
    var due = []
    layers.forEach(layer => layer.entry.exceptions.forEach(e => overdue(e, today) && due.push(layer.digest + e.target.ref)))
    own.forEach(e => overdue(e, today) && due.push(e.target.ref))
    var key = sha256(canonical([layers.map(layer => layer.digest).sort(), own.slice().sort(byTarget), due.sort(), meanings]))
    if (!last || last.key !== key) last = { key: key, value: Object.assign(merged(layers, own, today, meanings), { digest: key }) }
    return last.value
  }

  // Merge layers into the one basis that pages fit into. Every row keeps the layer that stated it first.
  // An ancestor's statement stays. If two siblings exclude each other, neither statement is used.
  function merged(layers, own, today, meanings) {
    var all = survey(layers)
    var above = all.above
    var items = all.items
    var groups = all.groups
    var label = all.label
    layers = all.layers
    var settled = settle(all, own || [], today)

    // Leave out the items that an exception removes, with everything that mentions them.
    var gone = new Set()
    items.forEach((item, id) => settled.decisions.has(itemRef(id)) && gone.add(id))
    ;["classes", "entries"].forEach(group => groups[group] = groups[group].filter(item => !gone.has(item.id)))
    if (groups.classes.length > combined.classes || groups.entries.length > combined.entries) fail("layer_limit", groups.classes.length + " classes and " + groups.entries.length + " entries")

    // Join the classes that this wiki calls the same. The first one keeps its identifier and name.
    var into = new Map()
    var target = id => into.has(id) ? target(into.get(id)) : id
    meanings.filter(m => m.kind === "same").forEach(function(m) {
      var keep = target(m.keep)
      var other = target(m.other)
      if (keep === other || ![keep, other].every(id => items.has(id) && !gone.has(id) && items.get(id).group === "classes")) return
      into.set(other, keep)
      var item = items.get(keep)
      var joined = items.get(other)
      item.labels = Array.from(new Set(item.labels.concat(joined.name, joined.labels.filter(name => !settled.decisions.has(labelRef(other, name))))))
      item.definitions = Array.from(new Set(item.definitions.concat(joined.definitions)))
      if (!joined.concept) delete item.concept
    })
    groups.classes = groups.classes.filter(item => !into.has(item.id))

    var names = new Map()
    groups.classes.forEach(function(item) {
      var key = facts.classKey(item.name)
      var others = names.get(key) || []
      if (others.some(other => other.layer === item.layer)) fail("layer_homonym", item.name + " means two things in " + label(item.layer))
      names.set(key, others.concat(item))
    })
    var nameOf = all.nameOf
    var source = layer => ({ name: layer.name, version: layer.version })

    // Put each replacement in the place of the original, so it has the same precedence.
    var statements = []
    var replaced = new Set()
    all.statements.forEach(function(s) {
      if (s.parts.some(id => gone.has(id))) return
      var decision = settled.decisions.get(s.ref)
      if (!decision) return statements.push(s)
      if (decision.action === "suppress" || replaced.has(s.ref)) return
      replaced.add(s.ref)
      var next = all.replacement(s, decision.value)
      if (next.parts.some(id => gone.has(id))) return
      statements.push(Object.assign(next, { layer: decision.layer, origin: s.layer, stated: Array.from(settled.stated.get(s.ref).owners).concat(decision.layer.pin),
        exception: { id: statementId(s.ref), by: label(decision.layer), was: s.text } }))
    })

    // Lead every statement to the joined class. Its reference stays, so exceptions still find it.
    if (into.size) statements = statements.map(function(s) {
      if (!s.parts.some(id => into.has(id))) return s
      var next
      if (s.kind === "up") next = all.up(target(s.from), target(s.to))
      else if (s.kind === "relation") next = all.relation({ s: target(s.row.s), p: s.row.p, o: target(s.row.o) })
      else next = { subject: target(s.subject), value: target(s.value), key: JSON.stringify(["rule", s.row.kind, target(s.subject), target(s.value)]) }
      next.ref = s.ref
      next.parts = s.parts.map(target)
      return Object.assign({}, s, next)
    }).filter(s => !(s.kind !== "rule" && s.parts[0] === s.parts[1]))

    // Show what can be changed by an exception to settle a contradiction.
    function changeable(found) {
      var refs = new Map(found.map(s => [s.ref, s]))
      return Array.from(refs.values()).slice(0, 5).map(s => ({ id: statementId(s.ref), text: s.exception ? s.exception.was : s.text, layer: label(s.origin || s.layer) }))
    }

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
          return same.filter(r => r.layer !== s.layer && !path(s.value, r.value))
        }
        if (row.kind === "inverseOf") return same.filter(r => r.layer !== s.layer && r.row.value !== row.value)
        if (row.kind === "notMapsTo") {
          return Array.from(accepted.values()).filter(r => r.kind === "relation" && r.row.p === "mapsTo" &&
            facts.nameKey(nameOf(r.row.s)) === facts.nameKey(row.subject) && facts.nameKey(nameOf(r.row.o)) === facts.nameKey(row.value))
        }
        if (row.kind === "disjointWith") {
          s.a = items.has(s.subject) && s.subject
          s.b = items.has(s.value) && s.value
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
        s.owners = s.stated ? s.stated.slice() : [s.layer.pin]
        var found = against(s)
        if (found && found.length) {
          var siblings = found.filter(other => !inherits(s, other))
          if (!siblings.length) {
            refused.set(s.key + s.layer.pin, { kind: "needs_exception", layer: label(s.layer), targets: changeable(found),
              detail: label(s.layer) + " says that " + s.text + ", which contradicts " + describe(found) })
            return
          }
          clashes.set(s.key, { kind: "layer_conflict", layer: label(s.layer), targets: changeable([s].concat(siblings)),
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

    // An exception that contradicts something else has no effect either.
    var effective = new Set(Array.from(result.accepted.values()).filter(s => s.exception).map(s => s.exception.id))
    settled.list.forEach(function(row) {
      if (row.state !== "applied" || row.action !== "replace" || !replaced.has(row.ref)) return
      if (!effective.has(row.id)) row.state = "refused"
    })

    // Give renamed items their new name. The old one stays as a label, because pages and rules still use it.
    var renamed = new Map()
    settled.decisions.forEach(function(decision, ref) {
      var parts = JSON.parse(ref)
      if (parts[0] !== "name" || gone.has(parts[1])) return
      var item = items.get(parts[1])
      if (into.has(item.id)) return
      var others = item.group === "classes" && names.get(facts.classKey(decision.value.name)) || []
      if (others.some(other => other !== item)) fail("exception_conflict", decision.value.name + " is already another inherited class")
      renamed.set(item.id, { name: decision.value.name, exception: { id: statementId(ref), by: label(decision.layer), was: item.name } })
    })
    // A name that is still shared gets the name of its layer in front. Every class then has a name of its own.
    var plainName = item => renamed.has(item.id) ? renamed.get(item.id).name : item.name
    var sharedNames = new Map()
    groups.classes.forEach(function(item) {
      var key = facts.classKey(plainName(item))
      sharedNames.set(key, (sharedNames.get(key) || []).concat(item))
    })
    sharedNames.forEach((list, key) => list.length < 2 && sharedNames.delete(key))
    var isShared = item => item.group === "classes" && sharedNames.has(facts.classKey(plainName(item)))
    var finalName = function(id) {
      var item = items.get(target(id))
      return !item ? id : isShared(item) ? item.layer.name + ":" + plainName(item) : plainName(item)
    }
    var keeps = (item, name) => !settled.decisions.has(labelRef(item.id, name))

    // A rule names its classes and entries, so it follows a new name.
    function ruleRow(s) {
      var row = s.row
      if (!renamed.size && !sharedNames.size && !into.size) return row
      var out = Object.assign({}, row)
      if (items.has(s.value)) out.value = finalName(s.value)
      if (["disjointWith", "notMapsTo"].includes(row.kind) && items.has(s.subject)) out.subject = finalName(s.subject)
      return out
    }

    // Write the basis in the form of an imported file. Each row names the statement that an exception can change.
    var origin = s => Object.assign({ layer: source(s.origin || s.layer), ref: s.ref }, s.exception ? { exception: s.exception } : {})
    var content = { classes: [], entries: [], relations: [], rules: [] }
    var links = new Map()
    result.accepted.forEach(function(s) {
      if (s.kind === "up") {
        if (!links.has(s.from)) links.set(s.from, [])
        links.get(s.from).push(Object.assign({ id: s.to }, origin(s)))
      } else content[s.kind === "relation" ? "relations" : "rules"].push(Object.assign(origin(s), s.kind === "rule" ? ruleRow(s) : s.row))
    })
    ;["classes", "entries"].forEach(group => groups[group].forEach(function(item) {
      var name = finalName(item.id)
      var row = { id: item.id, name: name, labels: item.labels.concat(item.name).filter((l, i, rows) => l !== name && rows.indexOf(l) === i && keeps(item, l)),
        definitions: item.definitions, layer: source(item.layer) }
      if (renamed.has(item.id)) row.exception = renamed.get(item.id).exception
      // The plain name is not a label, because it says nothing about which of the classes is meant.
      if (isShared(item)) {
        row.shared = plainName(item)
        row.labels = row.labels.filter(name => facts.classKey(name) !== facts.classKey(row.shared))
      }
      row[group === "classes" ? "parents" : "classes"] = links.get(item.id) || []
      if (item.concept) row.concept = 1
      if (group === "entries") row.properties = item.properties
      if (item.values) row.values = item.values
      content[group].push(row)
    }))
    var deprecated = []
    layers.forEach(layer => layer.entry.deprecated.forEach(row => gone.has(row.id) || deprecated.push({ id: row.id, replacedBy: row.replacedBy, name: finalName(row.id),
      replacement: row.replacedBy && finalName(row.replacedBy), layer: source(layer) })))
    return { layers: layers.map(layer => ({ name: layer.name, version: layer.version, releaseDigest: layer.digest })), content: content, deprecated: deprecated,
      names: Array.from(sharedNames.keys()).sort().map(key => ({ key: key, name: plainName(sharedNames.get(key)[0]),
        choices: sharedNames.get(key).map(item => ({ id: item.id, name: finalName(item.id), definition: item.definitions[0] })) })),
      meanings: meanings.map(m => describeMeaning(m, { items: items, gone: gone, target: target, finalName: finalName, shared: sharedNames })),
      exceptions: settled.list, issues: settled.issues.concat(Array.from(clashes.values()), Array.from(result.refused.values())) }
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
      // False keeps this layer's class beside a parent's class of the same name.
      if (input.replace[from] === false) return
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
    // Count the entries of pages that end up in another class. An entry can get a new ID with its class, so its name and pages count too.
    function moves(before, after, local) {
      var named = row => canonical([facts.nameKey(row.label), row.sources.slice().sort()])
      var byId = new Map(before.instances.map(row => [row.id, row]))
      var byName = new Map()
      before.instances.forEach(row => byName.set(named(row), byName.has(named(row)) ? null : row))
      var groups = new Map()
      after.instances.filter(local).forEach(function(row) {
        var old = byId.get(row.id) || byName.get(named(row))
        if (!old) return
        var missing = (from, to) => from.classes.filter(link => !to.classes.some(other => other.id === link.id)).map(link => link.label).sort().join(", ")
        var from = missing(old, row)
        var to = missing(row, old)
        if (!from && !to) return
        var key = canonical([from, to])
        if (!groups.has(key)) groups.set(key, { from: from || "no class", to: to || "no class", entries: 0, pages: new Set() })
        groups.get(key).entries++
        row.sources.forEach(path => groups.get(key).pages.add(path))
      })
      return Array.from(groups.values()).map(item => Object.assign(item, { pages: item.pages.size }))
    }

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
    var unclear = model => model.issues.filter(i => i.kind === "ambiguous_layer_match")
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
    var asked = new Set(unclear(before).map(i => i.detail))
    out.ambiguous = unclear(after).filter(i => !asked.has(i.detail)).map(i => ({ detail: i.detail }))
    out.moved = moves(before, after, local)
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

  return { combine: combine, mean: mean, validMeaning: validMeaning, decide: decide, statements: statements, statementId: statementId, validException: validException, rebase: rebase, effect: effect, validate: validate, verify: verify, prepare: prepare, digest: digest, summary: summary, pack: pack, unpack: unpack, install: install, fail: fail }
})()
