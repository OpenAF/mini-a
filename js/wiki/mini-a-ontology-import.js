// Read a whole ontology from the formats that the export writes: Turtle (OWL, RDFS, SKOS) and model JSON.
// The result is a plain list of classes, entries, relations and rules. It says nothing about this wiki.
// Pure functions only. No file, model or network access.
loadLib(__miniAPath("js/wiki/mini-a-ontology-facts.js"))
loadLib(__miniAPath("js/wiki/mini-a-ontology-vocabulary.js"))

var MiniAOntologyImport = (function() {
  var facts = MiniAOntologyFacts
  var limits = { chars: 16777216, classes: 2000, entries: 20000, relations: 50000, rules: 2000, labels: 50, values: 20, properties: 50,
    name: 200, className: 64, text: 500 }

  var RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  var RDFS = "http://www.w3.org/2000/01/rdf-schema#"
  var OWL = "http://www.w3.org/2002/07/owl#"
  var SKOS = "http://www.w3.org/2004/02/skos/core#"
  var MAM = "urn:mini-a:wiki:vocabulary:"
  var DOCUMENT = "urn:mini-a:wiki:document:"
  // Statements in these vocabularies describe the file itself. The useful ones are read by name below.
  var described = [RDF, RDFS, OWL, SKOS, "http://www.w3.org/ns/prov#", "http://purl.org/dc/terms/", "http://purl.org/dc/elements/1.1/"]
  var nameIris = [SKOS + "prefLabel", RDFS + "label", "http://xmlns.com/foaf/0.1/name", "http://schema.org/name", "https://schema.org/name",
    "http://purl.org/dc/terms/title", "http://purl.org/dc/elements/1.1/title"]
  var definitionIris = [SKOS + "definition", RDFS + "comment", "http://purl.org/dc/terms/description", "http://purl.org/dc/elements/1.1/description"]
  // The export writes how sure it is of an entry with the same term as a property named "status".
  var statuses = new Set(["manual", "documented", "structural", "imported", "candidate", "derived"])
  var ruleKinds = new Set(["domainClass", "rangeClass", "maxCardinality", "inverseOf", "characteristic", "disjointWith", "notMapsTo"])

  function check(allowed, code) {
    if (!allowed) throw { ontologyCode: code }
  }

  // Keep one line of readable text. Longer descriptions are shortened, while names are refused.
  function text(value, max, shorten) {
    if (isNumber(value) || isBoolean(value)) value = String(value)
    if (!isString(value)) return
    var out = value.normalize("NFC").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").replace(/\s+/g, " ").trim()
    if (!out) return
    if (out.length <= max) return out
    if (shorten) return out.slice(0, max - 1) + "…"
  }

  function className(value) {
    var out = text(value, limits.className)
    return out && /\p{L}/u.test(out) && facts.classKey(out) ? out : __
  }

  function property(value) {
    return isString(value) && /^[\p{L}_](?:[-\p{L}\p{M}\p{N}_.]{0,62}[\p{L}\p{M}\p{N}_])?$/u.test(value) ? value : __
  }

  function identifier(value) {
    return isString(value) && value.length > 0 && value.length <= 512 && !/[\x00-\x20<>"{}|^`\\]/.test(value)
  }

  function list(value) {
    return isArray(value) ? value : isUnDef(value) || value === null ? [] : [value]
  }

  // The last part of an identifier is its name when nothing better is stated.
  function local(iri) {
    var out = iri.replace(/[\/#]+$/, "").replace(/^.*[\/#:]/, "")
    try {
      return decodeURIComponent(out)
    } catch (ignore) {
      return out
    }
  }

  function readable(iri) {
    return local(iri).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ")
  }

  // Check raw rows once for both formats. One bad row never discards the document.
  function normalize(raw) {
    var issues = []
    var out = { classes: [], entries: [], relations: [], rules: [] }
    check(raw.classes.length <= limits.classes && raw.entries.length <= limits.entries && raw.relations.length <= limits.relations &&
      raw.rules.length <= limits.rules, "ontology_import_limit")

    function skip(kind, detail) {
      if (issues.length < 200) issues.push({ kind: kind, detail: String(detail).slice(0, 200) })
    }

    function texts(values, max, count, shorten) {
      return Array.from(new Set(list(values).map(v => text(v, max, shorten)).filter(isDef))).slice(0, count)
    }

    var classes = new Map()
    raw.classes.forEach(function(row) {
      var name = isMap(row) ? className(row.name) : __
      if (!name || !identifier(row.id)) return skip("invalid_class", isMap(row) ? row.name || row.id : "A class")
      if (classes.has(row.id)) return skip("duplicate_identifier", row.id)
      var item = { id: row.id, name: name, labels: list(row.labels).map(className).filter(l => l && l !== name).slice(0, limits.labels),
        definitions: texts(row.definitions, limits.text, 3, true), parents: list(row.parents) }
      if (row.concept) item.concept = 1
      if (row.weak) item.weak = 1
      classes.set(row.id, item)
      out.classes.push(item)
    })
    out.classes.forEach(function(item) {
      item.parents = item.parents.filter(function(link) {
        if (isMap(link) && classes.has(link.id) && link.id !== item.id) return true
        skip("unknown_parent", item.name)
        return false
      }).map(link => link.weak ? { id: link.id, weak: 1 } : { id: link.id })
    })

    var entries = new Map()
    raw.entries.forEach(function(row) {
      var name = isMap(row) ? text(row.name, limits.name) : __
      if (!name || !identifier(row.id)) return skip("invalid_entry", isMap(row) ? row.name || row.id : "An entry")
      if (entries.has(row.id) || classes.has(row.id)) return skip("duplicate_identifier", row.id)
      var item = { id: row.id, name: name, labels: texts(row.labels, limits.name, limits.labels).filter(l => l !== name),
        definitions: texts(row.definitions, limits.text, 3, true), properties: {}, classes: [] }
      list(row.classes).forEach(function(link) {
        if (isMap(link) && classes.has(link.id) && !item.classes.some(c => c.id === link.id)) item.classes.push(link.weak ? { id: link.id, weak: 1 } : { id: link.id })
        else if (!isMap(link) || !classes.has(link.id)) skip("unknown_class", name)
      })
      if (row.weak) item.weak = 1
      var names = isMap(row.properties) ? Object.keys(row.properties) : []
      names.forEach(function(key) {
        if (!property(key) || Object.keys(item.properties).length >= limits.properties) return skip("invalid_property", key + " of " + name)
        var values = texts(row.properties[key], limits.text, limits.values, true)
        if (values.length) item.properties[key] = values
      })
      var allowed = texts(row.values, limits.name, limits.labels)
      if (allowed.length) item.values = allowed
      entries.set(row.id, item)
      out.entries.push(item)
    })

    var known = id => entries.has(id) || classes.has(id)
    var seen = new Set()
    raw.relations.forEach(function(row) {
      if (!property(row.p)) return skip("invalid_relation", row.p)
      if (!known(row.s) || !known(row.o)) return skip("unknown_endpoint", row.p + " " + (known(row.s) ? row.o : row.s))
      var key = JSON.stringify([row.s, row.p, row.o])
      if (row.s === row.o || seen.has(key)) return
      seen.add(key)
      out.relations.push(Object.assign({ s: row.s, p: row.p, o: row.o }, row.weak ? { weak: 1 } : {}))
    })

    var stated = new Set()
    raw.rules.forEach(function(row) {
      var value = text(row.value, limits.name)
      var pair = row.kind === "disjointWith"
      var classed = pair || ["domainClass", "rangeClass"].includes(row.kind)
      var subject = pair ? className(row.subject) : row.kind === "notMapsTo" ? text(row.subject, limits.name) : property(row.subject)
      var valid = ruleKinds.has(row.kind) && subject && value && (!classed || className(value)) &&
        (row.kind !== "inverseOf" || property(value)) && (row.kind !== "characteristic" || ["transitive", "symmetric"].includes(value)) &&
        (row.kind !== "maxCardinality" || /^(?:0|[1-9][0-9]{0,8})$/.test(value))
      if (!valid) return skip("invalid_rule", [row.kind, row.subject, row.value].join(" "))
      var rule = { kind: row.kind, subject: subject, value: value }
      if (stated.has(JSON.stringify(rule))) return
      stated.add(JSON.stringify(rule))
      out.rules.push(rule)
    })
    // A layer may only add rules about what it inherits. A file always needs something of its own.
    check(raw.partial || out.classes.length + out.entries.length > 0, "ontology_import_empty")
    return { content: out, issues: issues }
  }

  // Read the JSON export. Derived rules, derived parents and wiki pages are left out: this wiki derives its own.
  function model(value) {
    check(isMap(value) && isArray(value.classes) && isArray(value.instances) && isArray(value.relations), "invalid_ontology_import")
    var firm = row => isMap(row) && row.status !== "derived"
    var definitions = row => list(row.definitions).map(d => isMap(d) ? d.text : d)
    var out = { classes: [], entries: [], relations: [], rules: [], pages: list(value.documents).length, ignored: 0 }
    var parents = new Map()
    list(value.taxonomy).filter(firm).forEach(function(t) {
      if (!isMap(t.subject) || !isMap(t.object)) return
      if (!parents.has(t.subject.id)) parents.set(t.subject.id, [])
      parents.get(t.subject.id).push({ id: t.object.id, weak: t.status === "candidate" })
    })
    var describe = concept => function(row) {
      if (!isMap(row)) return out.classes.push(row)
      if (row.document) return
      out.classes.push({ id: row.id, name: row.label, labels: row.alternatives, definitions: definitions(row), parents: parents.get(row.id),
        concept: concept, weak: row.status === "candidate" })
    }
    value.classes.forEach(describe(false))
    list(value.concepts).forEach(describe(true))
    value.instances.forEach(row => out.entries.push(!isMap(row) ? row : { id: row.id, name: row.label, labels: row.alternatives, definitions: definitions(row),
      classes: list(row.classes).filter(isMap).map(c => ({ id: c.id, weak: c.status === "candidate" })), properties: row.properties, values: row.values,
      weak: row.status === "candidate" }))
    value.relations.forEach(function(row) {
      if (!firm(row) || !isMap(row.subject) || !isMap(row.object)) return
      // Links to pages have no meaning without the pages.
      if ([row.subject, row.object].some(end => end.kind === "document")) return out.ignored++
      out.relations.push({ s: row.subject.id, p: row.predicate, o: row.object.id, weak: row.status === "candidate" })
    })
    list(value.axioms).filter(firm).forEach(function(row) {
      if (row.kind !== "oneOf") out.rules.push({ kind: row.kind, subject: row.kind === "disjointWith" ? row.label : row.property || row.subject, value: row.value })
    })
    return out
  }

  // Read statements about classes, entries and the links between them.
  function graph(statements) {
    var out = { classes: [], entries: [], relations: [], rules: [], pages: 0, ignored: 0 }
    var subjects = new Map()
    statements.forEach(function(t) {
      if (!subjects.has(t.s)) subjects.set(t.s, [])
      subjects.get(t.s).push(t)
    })
    var types = new Map()
    subjects.forEach((rows, id) => types.set(id, new Set(rows.filter(t => t.p === RDF + "type" && t.o.iri).map(t => t.o.iri))))
    var blank = id => id.startsWith("_:")
    var builtin = iri => described.some(prefix => iri.startsWith(prefix))
    var literals = (id, iri) => (subjects.get(id) || []).filter(t => t.p === iri && isDef(t.o.literal))
    var weak = id => literals(id, MAM + "status").some(t => t.o.literal === "candidate")
    var first = (id, iri) => (literals(id, iri)[0] || { o: {} }).o.literal

    // The export repeats each link with its status. A derived link is left for this wiki to derive.
    var states = new Map()
    var link = (s, p, o) => JSON.stringify([s, p, o])
    var skipped = new Set()
    types.forEach(function(kinds, id) {
      if (!kinds.has(RDF + "Statement")) return
      skipped.add(id)
      var end = name => ((subjects.get(id).find(t => t.p === RDF + name) || { o: {} }).o).iri
      if (end("subject") && end("predicate") && end("object")) states.set(link(end("subject"), end("predicate"), end("object")), first(id, MAM + "status") || "")
    })

    // Pages and their classes describe the other wiki, not its subject.
    var pageClasses = new Set()
    types.forEach(function(kinds, id) {
      if (!id.startsWith(DOCUMENT)) return
      out.pages++
      skipped.add(id)
      kinds.forEach(iri => iri.startsWith("urn:mini-a:") && pageClasses.add(iri))
    })
    if (out.pages) types.forEach(function(kinds, id) {
      if (kinds.has(OWL + "Class") && id.startsWith("urn:mini-a:") && first(id, RDFS + "label") === "wiki page") pageClasses.add(id)
    })
    pageClasses.forEach(id => skipped.add(id))

    // Prefer an English or untagged name. The other names become labels of the same thing.
    function names(id) {
      var rows = [].concat.apply([], nameIris.map(iri => literals(id, iri)))
      var chosen = rows.find(t => !t.o.lang || /^en\b/.test(t.o.lang)) || rows[0]
      var labels = rows.filter(t => t !== chosen).concat(literals(id, SKOS + "altLabel"), literals(id, SKOS + "hiddenLabel")).map(t => t.o.literal)
      var definitions = [].concat.apply([], definitionIris.map(iri => literals(id, iri)))
      definitions.sort((a, b) => (!a.o.lang || /^en\b/.test(a.o.lang) ? 0 : 1) - (!b.o.lang || /^en\b/.test(b.o.lang) ? 0 : 1))
      return { id: id, name: chosen ? chosen.o.literal : readable(id), labels: labels, definitions: definitions.map(t => t.o.literal) }
    }

    var classes = new Map()
    function addClass(id, concept) {
      if (classes.has(id) || skipped.has(id) || blank(id)) return
      var row = Object.assign(names(id), { parents: [], concept: concept, weak: weak(id) })
      classes.set(id, row)
      out.classes.push(row)
    }
    types.forEach(function(kinds, id) {
      if (kinds.has(OWL + "Class") || kinds.has(RDFS + "Class")) addClass(id, false)
    })
    types.forEach(function(kinds, id) {
      if (kinds.has(SKOS + "Concept")) addClass(id, true)
    })

    // An entry has a class of its own, even if the file only names that class.
    var candidateType = MAM + "candidateType"
    var entries = new Map()
    types.forEach(function(kinds, id) {
      if (classes.has(id) || skipped.has(id) || blank(id)) return
      var own = Array.from(kinds).filter(iri => !builtin(iri) && !blank(iri) && !iri.startsWith(MAM))
      if (!own.length && !kinds.has(OWL + "NamedIndividual")) return
      own.forEach(iri => addClass(iri, false))
      var proposed = subjects.get(id).filter(t => t.p === candidateType && t.o.iri).map(t => ({ id: t.o.iri, weak: true }))
      var row = Object.assign(names(id), { properties: {}, values: literals(id, MAM + "allowedValue").map(t => t.o.literal),
        classes: own.map(iri => ({ id: iri })).concat(proposed), weak: weak(id) })
      entries.set(id, row)
      out.entries.push(row)
    })

    function known(id) {
      return classes.has(id) || entries.has(id)
    }

    // One statement is a parent link, a relation, a property value or a rule. Anything else is counted.
    function read(t) {
      var target = t.o.iri
      if (t.p === RDF + "type") {
        if (target === OWL + "TransitiveProperty" || target === OWL + "SymmetricProperty") {
          out.rules.push({ kind: "characteristic", subject: local(t.s), value: target === OWL + "TransitiveProperty" ? "transitive" : "symmetric" })
        }
        return true
      }
      var state = isDef(target) ? states.get(link(t.s, t.p, target)) : __
      if (isDef(target) && [target, t.s].some(id => skipped.has(id))) return false
      if (state === "derived") return true
      if ([RDFS + "subClassOf", SKOS + "broader", SKOS + "narrower"].includes(t.p)) {
        var child = t.p === SKOS + "narrower" ? target : t.s
        var parent = child === t.s ? target : t.s
        if (!classes.has(child) || !classes.has(parent)) return false
        if (!classes.get(child).parents.some(p => p.id === parent)) classes.get(child).parents.push({ id: parent, weak: state === "candidate" })
        return true
      }
      if (t.p === RDFS + "domain" || t.p === RDFS + "range") {
        if (!target || !classes.has(target)) return false
        out.rules.push({ kind: t.p === RDFS + "domain" ? "domainClass" : "rangeClass", subject: local(t.s), value: classes.get(target).name })
        return true
      }
      if (t.p === OWL + "inverseOf" && target && !blank(target)) {
        out.rules.push({ kind: "inverseOf", subject: local(t.s), value: local(target) })
        return true
      }
      if (t.p === OWL + "disjointWith" && classes.has(t.s) && classes.has(target)) {
        out.rules.push({ kind: "disjointWith", subject: classes.get(t.s).name, value: classes.get(target).name })
        return true
      }
      if (!known(t.s)) return false
      if (isDef(t.o.literal)) {
        if ([SKOS + "altLabel", SKOS + "hiddenLabel"].concat(nameIris, definitionIris).includes(t.p)) return true
        if (t.p === MAM + "allowedValue" || t.p === MAM + "status" && statuses.has(t.o.literal)) return true
        if (builtin(t.p) || !entries.has(t.s)) return false
        var name = local(t.p)
        var values = entries.get(t.s).properties
        if (!Object.prototype.hasOwnProperty.call(values, name)) values[name] = []
        values[name].push(t.o.literal)
        return true
      }
      if (t.p === candidateType) return true
      var predicate = t.p === SKOS + "closeMatch" ? "correspondsTo" : t.p === SKOS + "related" ? "related" : builtin(t.p) ? __ : local(t.p)
      if (!predicate || !known(target)) return false
      out.relations.push({ s: t.s, p: predicate, o: target, weak: state === "candidate" })
      return true
    }

    statements.forEach(function(t) {
      if (!skipped.has(t.s) && !blank(t.s) && !read(t)) out.ignored++
    })

    // Candidate links exist only in their own statement, so an OWL reader does not take them as true.
    states.forEach(function(state, key) {
      var parts = JSON.parse(key)
      if (state === "candidate" && known(parts[0]) && known(parts[2]) && !builtin(parts[1])) {
        out.relations.push({ s: parts[0], p: local(parts[1]), o: parts[2], weak: true })
      }
    })

    // Reviewed limits have no OWL form in the export. Observed regularities are not rules.
    types.forEach(function(kinds, id) {
      if (!blank(id)) return
      if (!kinds.has(MAM + "Constraint")) {
        out.ignored += subjects.get(id).length
        return
      }
      var target = name => (subjects.get(id).find(t => t.p === MAM + name) || { o: {} }).o
      var subject = target("onProperty").iri ? local(target("onProperty").iri) : target("onSubject").literal
      var value = target("value")
      out.rules.push({ kind: target("kind").literal, subject: subject, value: value.iri ? classes.has(value.iri) ? classes.get(value.iri).name : __ : value.literal })
    })
    return out
  }

  // Parse one document. The format is explicit, or guessed from its first character.
  function parse(content, format) {
    check(isString(content) && content.trim().length > 0, "invalid_ontology_import")
    check(content.length <= limits.chars, "ontology_import_limit")
    check(isUnDef(format) || ["json", "turtle"].includes(format), "invalid_params")
    var kind = format || (/^\s*[{[]/.test(content) && !/^\s*\[\s*(?:\]|a\s|<|[\w-]*:)/.test(content) ? "json" : "turtle")
    var raw
    if (kind === "json") {
      var value
      check(MiniAOntologyVocabulary.shallow(content), "invalid_ontology_import")
      try {
        value = JSON.parse(content)
      } catch (e) {
        check(false, "invalid_ontology_import")
      }
      raw = model(value)
    } else raw = graph(MiniAOntologyVocabulary.triples(content))
    return Object.assign(normalize(raw), { format: kind, ignored: raw.ignored, pages: raw.pages })
  }

  // Leave out what the wiki's own pages already state, so an old copy cannot outlive a later edit.
  // An entry of this wiki stays as a reference, because new relations can still point to it.
  function difference(content, model) {
    var classes = new Map(model.classes.concat(model.concepts).map(c => [c.id, c]))
    var entries = new Map(model.instances.map(i => [i.id, i]))
    var links = new Set(model.relations.map(r => JSON.stringify([r.subject.id, r.predicate, r.object.id])))
    var parents = new Set(model.taxonomy.map(t => t.subject.id + " " + t.object.id))
    var rules = new Set(model.axioms.map(a => JSON.stringify([a.kind, facts.classKey(a.property || a.label || a.subject), facts.classKey(String(a.value))])))

    function fresh(rows, old) {
      return rows.filter(value => !old.includes(value))
    }

    function known(item) {
      return !item.labels.length && !item.definitions.length && !(item.parents || item.classes).length && !item.values && !Object.keys(item.properties || {}).length
    }

    return {
      classes: content.classes.map(function(item) {
        var old = classes.get(item.id)
        if (!old) return item
        var next = Object.assign({}, item, { labels: fresh(item.labels, old.alternatives.concat(old.label)), definitions: fresh(item.definitions, old.definitions.map(d => d.text)),
          parents: item.parents.filter(p => !parents.has(item.id + " " + p.id)) })
        return known(next) ? { id: item.id, name: item.name, known: 1 } : next
      }),
      entries: content.entries.map(function(item) {
        var old = entries.get(item.id)
        if (!old) return item
        var next = Object.assign({}, item, { labels: fresh(item.labels, old.alternatives.concat(old.label)), definitions: fresh(item.definitions, old.definitions.map(d => d.text)),
          classes: item.classes.filter(c => !old.classes.some(o => o.id === c.id)), properties: {} })
        Object.keys(item.properties).forEach(function(name) {
          var values = fresh(item.properties[name], old.properties[name] || [])
          if (values.length) next.properties[name] = values
        })
        if (item.values && old.values && !fresh(item.values, old.values).length) delete next.values
        return known(next) ? { id: item.id, name: item.name, known: 1 } : next
      }),
      relations: content.relations.filter(r => !links.has(JSON.stringify([r.s, r.p, r.o]))),
      rules: content.rules.filter(r => !rules.has(JSON.stringify([r.kind, facts.classKey(r.subject), facts.classKey(r.value)])))
    }
  }

  // Count what a document adds. References to existing entries add nothing.
  function count(content) {
    return { classes: content.classes.filter(c => !c.known).length, entries: content.entries.filter(e => !e.known).length,
      relations: content.relations.length, rules: content.rules.length }
  }

  // Check new statements against the primary import inside a built model. Manual edits and the reviewed vocabulary are
  // already part of that model, so a statement that a person overruled no longer objects to anything.
  // placeOf returns the page of a statement, because a shared name can mean something else on every page.
  function basis(model, placeOf) {
    var first = row => row.authority === "primary"
    var kinds = model.classes.concat(model.concepts)
    var noun = model.layers ? "inherited ontology" : "import"
    var rules = model.axioms.filter(first)
    if (!kinds.some(first) && !model.instances.some(first) && !rules.length) return
    var labels = new Map(kinds.map(c => [c.id, c.label]))
    var entries = new Map()
    var classes = new Map()
    var parents = new Map()
    var relations = model.relations.filter(first)

    // A name that several inherited classes share leads to none of them without a decision.
    var shared = new Set((model.layers && model.layers.names || []).map(n => n.key))
    var decided = (model.layers && model.layers.meanings || []).filter(m => m.kind === "use" && m.state === "applied")

    function meaning(name, c) {
      var key = facts.classKey(name)
      if (!shared.has(key)) return name
      var path = placeOf && placeOf(c) || ""
      var best
      decided.forEach(function(m) {
        if (m.key === key && (m.path === "" || m.path === path || m.path.endsWith("/") && path.startsWith(m.path)) && (!best || m.path.length > best.path.length)) best = m
      })
      return best ? best.name : name
    }

    // The names of a primary class win over an equal label that only pages use.
    kinds.filter(first).concat(kinds).forEach(function(c) {
      ;[c.key, c.label].concat(c.shared ? c.label.replace(/[:.]+/g, " ") : [], c.alternatives).map(facts.classKey).forEach(key => classes.has(key) || shared.has(key) && c.key !== key || classes.set(key, c.id))
    })
    model.instances.filter(first).forEach(function(i) {
      new Set([i.label].concat(i.alternatives).map(facts.nameKey)).forEach(key => entries.set(key, (entries.get(key) || []).concat(i)))
    })
    model.taxonomy.filter(t => !["derived", "candidate"].includes(t.status)).forEach(t => link(parents, t.subject.id, t.object.id, first(t)))

    function link(map, child, parent, primary) {
      if (!map.has(child)) map.set(child, [])
      map.get(child).push({ id: parent, first: primary })
    }

    // Identifiers join their words with hyphens, while names in a file use spaces.
    function find(map, name, keyOf) {
      return map.get(keyOf(name)) || map.get(keyOf(String(name).replace(/[-_]+/g, " ")))
    }

    function classOf(name) {
      return find(classes, name, facts.classKey) || facts.classKey(name)
    }

    // An equal name of two entries says nothing about either of them.
    function entryOf(name) {
      var found = find(entries, name, facts.nameKey) || []
      if (found.length === 1) return found[0]
    }

    function ancestors(ids) {
      var out = new Set()
      var pending = ids.slice()
      while (pending.length) {
        var id = pending.pop()
        if (out.has(id)) continue
        out.add(id)
        ;(parents.get(id) || []).forEach(row => pending.push(row.id))
      }
      return out
    }

    function separated(ids) {
      var all = ancestors(ids)
      return rules.find(a => a.kind === "disjointWith" && all.has(classOf(a.label)) && all.has(classOf(a.value)))
    }

    function limitOf(predicate) {
      return rules.find(a => a.kind === "maxCardinality" && a.property === predicate)
    }

    var equal = (a, b) => facts.nameKey(a) === facts.nameKey(b)
    var subjectOf = c => meaning(c.subjectLabel || c.subject, c)
    var objectOf = c => meaning(c.objectLabel || c.object, c)

    // Include statements that would be accepted together, because two of them can only disagree with the file as a pair.
    function against(peers) {
      var links = new Map()
      var targets = new Map()
      var slot = c => JSON.stringify([c.domain, c.source, facts.nameKey(subjectOf(c)), c.predicate])
      peers.forEach(function(c) {
        if (["suppressed", "candidate", "stale"].includes(c.state)) return
        if (c.predicate === "subClassOf") link(links, classOf(subjectOf(c)), classOf(objectOf(c)), false)
        else if (limitOf(c.predicate)) {
          if (!targets.has(slot(c))) targets.set(slot(c), new Set())
          targets.get(slot(c)).add(facts.nameKey(objectOf(c)))
        }
      })

      // A loop counts only when the file states part of it. Other loops have their own check.
      function above(from, to) {
        var seen = new Set()
        var pending = [{ id: from, first: false }]
        while (pending.length) {
          var step = pending.pop()
          if (step.id === to && step.first) return true
          var key = step.id + (step.first ? "+" : "")
          if (seen.has(key)) continue
          seen.add(key)
          ;(parents.get(step.id) || []).concat(links.get(step.id) || []).forEach(row => pending.push({ id: row.id, first: step.first || row.first }))
        }
        return false
      }

      // Say what the file states instead, or nothing when both can be true.
      return function(c) {
        var subject = subjectOf(c)
        var object = objectOf(c)
        var name = id => labels.get(id) || id
        var apart
        if (c.predicate === "subClassOf") {
          var child = classOf(subject)
          var parent = classOf(object)
          if (child === parent) return facts.classKey(subject) === facts.classKey(object) ? __ : subject + " and " + object + " are one class in the " + noun
          if (above(parent, child)) return name(parent) + " is already a kind of " + name(child) + " in the " + noun
          apart = separated([child, parent])
        } else if (c.predicate === "type") {
          var entry = entryOf(subject)
          if (entry) apart = separated(entry.classes.filter(k => k.status !== "candidate").map(k => k.id).concat(classOf(object)))
        } else if (c.predicate === "disjointWith") {
          var pair = [classOf(subject), classOf(object)]
          if (above(pair[0], pair[1]) || above(pair[1], pair[0])) return "One of these classes is a kind of the other in the " + noun
        } else if (c.predicate === "aliasOf") {
          var ends = [entryOf(subject), entryOf(object)]
          if (ends[0] && ends[1] && ends[0] !== ends[1]) return subject + " and " + object + " are two entries in the " + noun
        } else if (c.predicate === "maxCardinality") {
          var limit = limitOf(subject)
          if (limit && String(limit.value) !== String(object)) return "The " + noun + " allows " + limit.value + " for " + subject
        } else if (c.predicate === "notMapsTo") {
          if (relations.some(r => r.predicate === "mapsTo" && equal(r.subject.label, subject) && equal(r.object.label, object))) return "The " + noun + " maps " + subject + " to " + object
        } else {
          if (c.predicate === "mapsTo" && rules.some(a => a.kind === "notMapsTo" && equal(a.subject, subject) && equal(a.value, object))) {
            return "The " + noun + " says that " + subject + " does not map to " + object
          }
          var most = limitOf(c.predicate)
          if (!most) return
          var known = entryOf(subject)
          var stated = new Set(relations.filter(r => known && r.subject.id === known.id && r.predicate === c.predicate).map(r => facts.nameKey(r.object.label)))
          if (stated.has(facts.nameKey(object))) return
          var all = new Set(Array.from(stated).concat(Array.from(targets.get(slot(c)) || []), facts.nameKey(object)))
          if (all.size > Number(most.value)) return "The " + noun + " allows " + most.value + " " + c.predicate + " for " + subject +
            (stated.size ? ", which is " + relations.filter(r => r.subject.id === known.id && r.predicate === c.predicate).map(r => r.object.label).sort().join(" / ") : "")
        }
        if (apart) return name(classOf(apart.label)) + " and " + name(classOf(apart.value)) + " share nothing in the " + noun
      }
    }

    // A suggestion that repeats the file adds nothing.
    function states(c) {
      if (c.predicate === "declaredAs") {
        if (c.object === "class") return kinds.some(k => first(k) && k.id === classOf(subjectOf(c)))
        return c.object === "entity" && !!entryOf(c.subject)
      }
      if (c.predicate === "subClassOf") return (parents.get(classOf(subjectOf(c))) || []).some(row => row.first && row.id === classOf(objectOf(c)))
      var entry = entryOf(c.subject)
      if (!entry) return false
      if (c.predicate === "type") return entry.classes.some(k => k.id === classOf(objectOf(c)) && k.status !== "candidate")
      var other = entryOf(c.object)
      return !!other && relations.some(r => r.subject.id === entry.id && r.predicate === c.predicate && r.object.id === other.id)
    }

    return { against: against, states: states }
  }

  return { parse: parse, normalize: normalize, difference: difference, count: count, basis: basis, limits: limits }
})()
