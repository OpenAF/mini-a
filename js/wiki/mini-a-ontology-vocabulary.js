// Read, check and combine reviewed class vocabularies. A vocabulary names the classes a wiki should use,
// their definitions and parents, and the other labels that mean the same class.
// Pure functions only. No file, model or network access.
loadLib(__miniAPath("js/wiki/mini-a-ontology-facts.js"))

var MiniAOntologyVocabulary = (function() {
  var facts = MiniAOntologyFacts
  var limits = { chars: 1048576, classes: 500, labels: 50, name: 64, definition: 500 }

  var RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  var RDFS = "http://www.w3.org/2000/01/rdf-schema#"
  var OWL = "http://www.w3.org/2002/07/owl#"
  var SKOS = "http://www.w3.org/2004/02/skos/core#"

  function check(allowed, code) {
    if (!allowed) throw { ontologyCode: code }
  }

  // Labels are shown to people and models, so they stay short single-line names with a letter.
  function text(value, max) {
    if (isNumber(value) || isBoolean(value)) value = String(value)
    if (!isString(value)) return
    var out = value.normalize("NFC").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").replace(/\s+/g, " ").trim()
    return out && out.length <= max ? out : __
  }

  function label(value) {
    var out = text(value, limits.name)
    return out && /\p{L}/u.test(out) && facts.classKey(out) ? out : __
  }

  function list(value) {
    return isArray(value) ? value : isUnDef(value) || value === null ? [] : [value]
  }

  // Keep every usable class and report the rest. One bad row never discards a vocabulary.
  function normalize(rows) {
    check(isArray(rows), "invalid_vocabulary")
    check(rows.length <= limits.classes, "vocabulary_limit")
    var classes = []
    var names = new Map()
    var issues = []

    function skip(reason, detail) {
      if (issues.length < 200) issues.push({ kind: reason, detail: String(detail).slice(0, 200) })
    }

    rows.forEach(function(row, i) {
      var name = isMap(row) ? label(row.name) : __
      if (!name) return skip("invalid_name", "Class " + (i + 1))
      var key = facts.classKey(name)
      if (names.has(key)) return skip("duplicate_class", name)
      var item = { name: name, parents: [], labels: [] }
      if (isDef(row.definition) && row.definition !== null) {
        var full = text(row.definition, 100000)
        if (full) item.definition = full.length > limits.definition ? full.slice(0, limits.definition - 1) + "…" : full
      }
      names.set(key, item)
      classes.push({ item: item, row: row, key: key })
    })

    // A label can mean one class only. A class name always wins over a label.
    var owners = new Map()
    classes.forEach(function(entry) {
      list(entry.row.labels).forEach(function(value) {
        var other = label(value)
        if (!other) return skip("invalid_label", entry.item.name)
        var key = facts.classKey(other)
        if (key === entry.key) return
        if (names.has(key)) return skip("label_is_class", other + " in " + entry.item.name)
        if (owners.has(key)) {
          if (owners.get(key) !== entry.item) skip("ambiguous_label", other + " in " + owners.get(key).name + " and " + entry.item.name)
          return
        }
        if (entry.item.labels.length >= limits.labels) return skip("label_limit", entry.item.name)
        owners.set(key, entry.item)
        entry.item.labels.push(other)
      })
    })

    // Parents must be classes of the same vocabulary, and no class can be its own ancestor.
    function reaches(from, wanted) {
      var seen = new Set()
      var pending = [from]
      while (pending.length) {
        var item = pending.pop()
        if (item === wanted) return true
        if (seen.has(item)) continue
        seen.add(item)
        item.parents.forEach(name => pending.push(names.get(facts.classKey(name))))
      }
      return false
    }
    classes.forEach(function(entry) {
      list(entry.row.parents).concat(list(entry.row.parent)).forEach(function(value) {
        var wanted = label(value)
        var key = wanted && facts.classKey(wanted)
        var parent = key && (names.get(key) || owners.get(key))
        if (!parent) return skip("unknown_parent", (isString(value) ? value.slice(0, 80) : "A value") + " of " + entry.item.name)
        if (entry.item.parents.includes(parent.name)) return
        if (reaches(parent, entry.item)) return skip("hierarchy_cycle", entry.item.name + " and " + parent.name)
        entry.item.parents.push(parent.name)
      })
    })
    return { classes: classes.map(entry => entry.item).sort((a, b) => a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1), issues: issues }
  }

  // Accept the small form used in YAML and JSON, or the JSON export of a model.
  function plain(value) {
    var rows = isArray(value) ? value : isMap(value) ? value.classes : __
    check(isArray(rows), "invalid_vocabulary")
    if (!rows.some(row => isMap(row) && isUnDef(row.name) && isString(row.label) && isString(row.id))) return rows
    var byId = new Map(rows.map(row => [row.id, row.label]))
    return rows.filter(row => !row.document).map(row => ({ name: row.label, labels: row.alternatives,
      definition: isArray(row.definitions) && row.definitions.length ? row.definitions[0].text : __,
      parents: list(row.parents).map(id => byId.get(id)).filter(isDef) }))
  }

  // Read Turtle into plain statements. Lists are read for their syntax only.
  function triples(content) {
    var pattern = /\s+|#[^\n\r]*|("""(?:[^"\\]|\\[\s\S]|"(?!""))*"""|'''(?:[^'\\]|\\[\s\S]|'(?!''))*'''|"(?:[^"\\\n\r]|\\.)*"|'(?:[^'\\\n\r]|\\.)*')|(<[^<>"{}|^`\\\s]*>)|(\^\^)|(@[A-Za-z]+(?:-[A-Za-z0-9]+)*)|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(?=[\s;,.\])]|$)|([\p{L}_][-\p{L}\p{M}\p{N}_.]{0,62}[-\p{L}\p{M}\p{N}_]|[\p{L}_])?:((?:[-\p{L}\p{M}\p{N}_:]|%[0-9A-Fa-f]{2}|\\[^\s]|\.(?=[-\p{L}\p{M}\p{N}_:%\\.]))*)|([A-Za-z]+)|([.;,[\]()])/uy
    // Most tokens are plain ASCII. A simpler pattern reads them first, because large files hold millions of them.
    var plain = /[ \t\r\n]*(?:<([^<>"{}|^`\\\s]*)>|"([^"\\\n\r]+)"|([A-Za-z][A-Za-z0-9]*):([A-Za-z0-9_-]+)(?=[\s;,])|([;,.\[\]])(?=\s))/y
    var tokens = []
    var at = 0
    var match
    while (at < content.length) {
      plain.lastIndex = at
      match = plain.exec(content)
      if (match) {
        at = plain.lastIndex
        if (isDef(match[1])) tokens.push({ kind: "iri", value: match[1] })
        else if (isDef(match[2])) tokens.push({ kind: "literal", value: match[2] })
        else if (isDef(match[3])) tokens.push({ kind: "name", prefix: match[3], value: match[4] })
        else tokens.push({ kind: match[5] })
        continue
      }
      pattern.lastIndex = at
      match = pattern.exec(content)
      check(match && match[0].length, "invalid_turtle")
      at = pattern.lastIndex
      if (isDef(match[1])) tokens.push({ kind: "literal", value: unquote(match[1]) })
      else if (isDef(match[2])) tokens.push({ kind: "iri", value: unescape(match[2].slice(1, -1)) })
      else if (isDef(match[3])) tokens.push({ kind: "type" })
      else if (isDef(match[4])) tokens.push({ kind: "at", value: match[4].slice(1) })
      else if (isDef(match[5])) tokens.push({ kind: "literal", value: match[5] })
      else if (isDef(match[7])) tokens.push({ kind: "name", prefix: match[6] || "", value: match[7].replace(/\\(.)/g, "$1") })
      else if (isDef(match[8])) tokens.push({ kind: "word", value: match[8] })
      else if (isDef(match[9])) tokens.push({ kind: match[9] })
    }

    var prefixes = Object.create(null)
    var base = ""
    var found = []
    var blanks = 0
    var i = 0

    function unescape(value) {
      return value.replace(/\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8})/g, (m, a, b) => String.fromCodePoint(parseInt(a || b, 16)))
    }

    function unquote(value) {
      var size = /^("""|''')/.test(value) ? 3 : 1
      var escapes = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }
      return unescape(value.slice(size, -size)).replace(/\\(.)/g, (m, c) => escapes[c] || c)
    }

    function expect(kind) {
      var token = tokens[i++]
      check(token && token.kind === kind, "invalid_turtle")
      return token
    }

    function resolve(iri) {
      return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(iri) ? iri : base + iri
    }

    // Blank nodes keep a local name, so a caller can group or ignore their statements.
    function node(depth) {
      check(depth < 50, "invalid_turtle")
      var token = tokens[i++]
      check(token, "invalid_turtle")
      if (token.kind === "iri") return { iri: resolve(token.value) }
      if (token.kind === "name") {
        if (token.prefix === "_") return { iri: "_:" + token.value, blank: true }
        check(isDef(prefixes[token.prefix]), "invalid_turtle")
        return { iri: prefixes[token.prefix] + token.value }
      }
      if (token.kind === "word" && /^(?:true|false)$/.test(token.value)) return { literal: token.value }
      if (token.kind === "literal") {
        var out = { literal: token.value }
        if (tokens[i] && tokens[i].kind === "at") out.lang = tokens[i++].value.toLowerCase()
        else if (tokens[i] && tokens[i].kind === "type") {
          i++
          node(depth + 1)
        }
        return out
      }
      if (token.kind === "[") {
        var blank = { iri: "_:b" + blanks++, blank: true }
        if (tokens[i] && tokens[i].kind !== "]") properties(blank, depth + 1)
        expect("]")
        return blank
      }
      check(token.kind === "(", "invalid_turtle")
      while (tokens[i] && tokens[i].kind !== ")") node(depth + 1)
      expect(")")
      return { iri: "_:l" + blanks++, blank: true }
    }

    function properties(subject, depth) {
      while (true) {
        var predicate
        if (tokens[i] && tokens[i].kind === "word" && tokens[i].value === "a") {
          predicate = { iri: RDF + "type" }
          i++
        } else predicate = node(depth)
        check(isDef(predicate.iri), "invalid_turtle")
        while (true) {
          found.push({ s: subject.iri, p: predicate.iri, o: node(depth) })
          if (!tokens[i] || tokens[i].kind !== ",") break
          i++
        }
        var separated = false
        while (tokens[i] && tokens[i].kind === ";") {
          separated = true
          i++
        }
        if (!separated || !tokens[i] || [".", "]"].includes(tokens[i].kind)) return
      }
    }

    while (i < tokens.length) {
      var token = tokens[i]
      var directive = token.kind === "at" ? token.value : token.kind === "word" ? token.value.toLowerCase() : ""
      if (["prefix", "base"].includes(directive)) {
        i++
        if (directive === "prefix") {
          var name = expect("name")
          check(!name.value, "invalid_turtle")
          prefixes[name.prefix] = resolve(expect("iri").value)
        } else base = resolve(expect("iri").value)
        if (token.kind === "at") expect(".")
        continue
      }
      var subject = node(0)
      check(isDef(subject.iri), "invalid_turtle")
      if (!(subject.blank && tokens[i] && tokens[i].kind === ".")) properties(subject, 0)
      expect(".")
    }
    return found
  }

  // Select classes and SKOS concepts with their labels, definitions and parents.
  function vocabulary(statements) {
    var nodes = new Map()
    var ignored = 0
    var kinds = new Set([OWL + "Class", RDFS + "Class", SKOS + "Concept"])
    statements.forEach(function(t) {
      if (t.p === RDF + "type" && kinds.has(t.o.iri) && !t.s.startsWith("_:")) nodes.set(t.s, { names: [], labels: [], definitions: [], parents: [] })
    })
    statements.forEach(function(t) {
      var item = nodes.get(t.s)
      if (t.p === SKOS + "narrower" && nodes.has(t.o.iri) && item) return nodes.get(t.o.iri).parents.push(t.s)
      if (!item) {
        ignored++
        return
      }
      if (isDef(t.o.literal)) {
        if (t.p === SKOS + "prefLabel" || t.p === RDFS + "label") item.names.push(t)
        else if (t.p === SKOS + "altLabel" || t.p === SKOS + "hiddenLabel") item.labels.push(t.o.literal)
        else if (t.p === SKOS + "definition" || t.p === RDFS + "comment") item.definitions.push(t)
        else ignored++
      } else if (t.p === RDFS + "subClassOf" || t.p === SKOS + "broader") {
        if (nodes.has(t.o.iri)) item.parents.push(t.o.iri)
        else ignored++
      } else if (t.p !== RDF + "type") ignored++
    })

    // Prefer an English or untagged name. The names in other languages become labels of the same class.
    function best(rows, preferred) {
      function order(t) {
        return (t.p === preferred ? 0 : 2) + (!t.o.lang || /^en\b/.test(t.o.lang) ? 0 : 1)
      }
      return rows.slice().sort((a, b) => order(a) - order(b))[0]
    }
    var rows = []
    nodes.forEach(function(item, iri) {
      var name = best(item.names, SKOS + "prefLabel")
      var definition = best(item.definitions, SKOS + "definition")
      var local = iri.replace(/[\/#]+$/, "").replace(/^.*[\/#:]/, "")
      try {
        local = decodeURIComponent(local)
      } catch (ignore) {
      }
      item.name = name ? name.o.literal : local.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ")
      rows.push({ name: item.name, definition: definition && definition.o.literal,
        labels: item.names.map(t => t.o.literal).concat(item.labels), iris: item.parents })
    })
    rows.forEach(function(row) {
      row.parents = row.iris.map(iri => nodes.get(iri).name)
      delete row.iris
    })
    return { rows: rows, ignored: ignored }
  }

  // Deep nesting is never a vocabulary and can exhaust the stack of the parsers.
  function shallow(content) {
    var depth = 0
    for (var i = 0; i < content.length; i++) {
      var c = content[i]
      if (c === "[" || c === "{") depth++
      else if ((c === "]" || c === "}") && depth) depth--
      if (depth > 50) return false
    }
    return !/^[ \t]*(?:[-?][ \t]+){20}/m.test(content) && !/^ {200}/m.test(content)
  }

  // Parse one document. The format is explicit, or guessed from its first characters.
  function parse(content, format) {
    check(isString(content) && content.trim().length > 0, "invalid_vocabulary")
    check(content.length <= limits.chars, "vocabulary_limit")
    check(isUnDef(format) || ["yaml", "json", "turtle"].includes(format), "invalid_params")
    var kind = format || (/^\s*[{[]/.test(content) ? "json" : /^\s*(?:@prefix|@base|prefix\s|base\s|<|#[^\n]*\n\s*@)/i.test(content) ? "turtle" : "yaml")
    var ignored = 0
    var rows
    if (kind === "turtle") {
      var read = vocabulary(triples(content))
      rows = read.rows
      ignored = read.ignored
    } else {
      var value
      check(shallow(content), "invalid_vocabulary")
      try {
        value = kind === "json" ? JSON.parse(content) : af.fromYAML(content)
      } catch (e) {
        check(false, "invalid_vocabulary")
      }
      rows = plain(value)
    }
    check(rows.length > 0, "vocabulary_empty")
    return Object.assign(normalize(rows), { format: kind, ignored: ignored })
  }

  // Add incoming classes to the current ones. The incoming document is the newer decision, so it wins:
  // it can turn an old label into a class, or fold an old class into a label.
  function combine(current, incoming) {
    var names = new Set(incoming.map(c => facts.classKey(c.name)))
    var owners = new Map()
    var rows = new Map()
    incoming.forEach(function(item) {
      rows.set(facts.classKey(item.name), clone(item))
      item.labels.forEach(name => owners.set(facts.classKey(name), item.name))
    })
    current.forEach(function(old) {
      var key = facts.classKey(old.name)
      var target = rows.get(key) || owners.has(key) && rows.get(facts.classKey(owners.get(key)))
      // A label that the incoming document uses elsewhere leaves its old class.
      var labels = old.labels.filter(name => !names.has(facts.classKey(name)) && !owners.has(facts.classKey(name)))
      if (!target) {
        rows.set(key, Object.assign(clone(old), { labels: labels }))
        return
      }
      target.labels = target.labels.concat(labels)
      if (facts.classKey(target.name) !== key) return
      if (!target.definition && old.definition) target.definition = old.definition
      if (!target.parents.length) target.parents = old.parents.slice()
    })
    return normalize(Array.from(rows.values()))
  }

  // Write the small form, for a person to edit before importing it.
  function write(classes) {
    return af.toYAML({ classes: classes.map(function(c) {
      var row = { name: c.name }
      if (c.definition) row.definition = c.definition
      if (c.parents.length) row.parents = c.parents
      if (c.labels.length) row.labels = c.labels
      return row
    }) })
  }

  // Compare two versions by class, so a review shows only what changes.
  function changes(before, after) {
    var old = new Map(before.map(c => [facts.classKey(c.name), c]))
    var next = new Map(after.map(c => [facts.classKey(c.name), c]))
    return { added: after.filter(c => !old.has(facts.classKey(c.name))).map(c => c.name),
      removed: before.filter(c => !next.has(facts.classKey(c.name))).map(c => c.name),
      changed: after.filter(c => old.has(facts.classKey(c.name)) && JSON.stringify(old.get(facts.classKey(c.name))) !== JSON.stringify(c)).map(c => c.name) }
  }

  return { parse: parse, triples: triples, shallow: shallow, normalize: normalize, combine: combine, changes: changes, text: write, limits: limits }
})()
