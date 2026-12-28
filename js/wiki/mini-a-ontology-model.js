// Consolidate page facts, Discovery runs, merges and manual edits into one typed ontology.
// The result is a derived view. It never changes a claim, its state or its evidence.
loadLib(__miniAPath("js/wiki/mini-a-ontology-facts.js"))

var MiniAOntologyModel = (function() {
  var facts = MiniAOntologyFacts
  var minimumSupport = 5
  var minimumCoverage = 0.9
  var maxRefs = 12

  // Stronger statements win when several sources describe the same item.
  var rank = { manual: 5, documented: 4, structural: 3, candidate: 2, derived: 1 }

  // Head nouns too vague to become a shared parent.
  var vagueHeads = new Set("name key type item value entry object thing field state data".split(" "))

  // Links that connect documents and descriptions instead of stating domain knowledge.
  var navigation = new Set(["references", "mentions", "correspondsTo"])

  // Literal predicates of the page and Discovery stores become properties, not links.
  var literals = { hasTitle: "title", hasName: "name", hasCode: "code", hasType: "typeLabel", hasIsoCountry: "isoCountry",
    hasCountryCode: "countryCode", hasPath: "path", hasResponse: "response" }

  function stronger(a, b) {
    return rank[b] > rank[a] ? b : a
  }

  function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "x"
  }

  // Distinctive spellings such as OAF_MODEL or mcp-db.yaml rarely name two different things.
  function distinctive(name) {
    return /[._\/:$@-]/.test(name) || /[a-z][A-Z]/.test(name) || /\d/.test(name) || /^[A-Z][A-Z0-9]{2,}$/.test(name)
  }

  // Build the whole model in memory from already authorized input.
  function build(input) {
    var classes = new Map()
    var buckets = new Map()
    var individuals = []
    var documents = new Map()
    var relations = new Map()
    var properties = new Map()
    var axioms = []
    var issues = []
    var counts = { unanchored: 0, untyped: 0, facts: 0 }
    var blocked = new Set()
    var locked = new Set((input.separate || []).map(facts.nameKey))
    var parents = new Map()

    function cite(target, ref) {
      if (!ref) return
      target.count = (target.count || 0) + 1
      if (ref.source) target.sources.add(ref.source)
      if (ref.origin) target.origins.add(ref.origin)
      if (target.refs.length < maxRefs && !target.refs.some(r => r.page === ref.page && r.start === ref.start && r.claim === ref.claim)) {
        target.refs.push(ref)
      }
    }

    // One class per normalized name across every source.
    function classFor(label, status, ref) {
      var key = facts.classKey(label)
      var item = classes.get(key)
      if (!item) {
        item = { id: "urn:mini-a:wiki:class:" + slug(key) + "-" + sha1(key).slice(0, 8), key: key, labels: new Map(), status: status,
          members: new Set(), definitions: [], sources: new Set(), origins: new Set(), refs: [], count: 0 }
        classes.set(key, item)
      }
      item.labels.set(label, (item.labels.get(label) || 0) + 1)
      item.status = stronger(item.status, status)
      cite(item, ref)
      return item
    }

    // Only a direct or inherited class link establishes compatibility.
    function related(a, b) {
      if (a === b) return true
      var seen = new Set()
      var pending = [a]
      while (pending.length) {
        var key = pending.pop()
        if (key === b) return true
        if (seen.has(key)) continue
        seen.add(key)
        ;(parents.get(key) || new Map()).forEach((v, parent) => pending.push(parent))
      }
      return false
    }

    // A storage backend and a backend can be one thing even before their link is derived.
    function alike(a, b) {
      return related(a, b) || related(b, a) || a.endsWith(" " + b) || b.endsWith(" " + a)
    }

    // Decide identity from owner, project, class and declared datatype. A shared name alone is not enough.
    function compatible(item, candidate) {
      if ((item.owner || "") !== (candidate.owner || "")) return false
      if (item.owner) return Array.from(item.classes.keys()).some(c => alike(c, candidate.cls))
      var type = item.props.get("datatype")
      if (type && candidate.datatype && !type.has(candidate.datatype)) return false
      if (item.member !== candidate.member) return false
      if (item.member) {
        // A short common name with another default is another parameter.
        var fallback = item.props.get("default")
        return item.project === candidate.project && (distinctive(candidate.name) || candidate.name.length >= 8 ||
          !fallback || !candidate.fallback || fallback.has(candidate.fallback))
      }
      if (Array.from(item.classes.keys()).some(c => alike(c, candidate.cls))) return true
      return distinctive(candidate.name)
    }

    function individual(name, cls, options) {
      var key = facts.nameKey(name)
      if (!buckets.has(key)) buckets.set(key, [])
      var bucket = buckets.get(key)
      var candidate = { name: name, cls: cls, owner: options.owner, project: options.project, member: facts.isMember(cls),
        datatype: options.datatype, fallback: options.fallback }
      var item = locked.has(key) ? bucket.find(i => i.scope === options.ref.source && compatible(i, candidate)) :
        bucket.find(i => compatible(i, candidate))
      if (!item) {
        item = { key: key, name: name, owner: options.owner, ownerLabel: options.ownerLabel, project: options.project,
          member: candidate.member, scope: options.ref.source, classes: new Map(), labels: new Set(), definitions: [],
          props: new Map(), values: __, status: options.status, sources: new Set(), origins: new Set(), refs: [], count: 0 }
        item.id = "urn:mini-a:wiki:instance:" + slug(name) + "-" + sha1(JSON.stringify([key, options.owner || "",
          item.member ? options.project : "", bucket.length])).slice(0, 10)
        bucket.push(item)
        individuals.push(item)
      }
      item.status = stronger(item.status, options.status)
      cite(item, options.ref)
      return item
    }

    function typeOf(item, cls, status, ref) {
      var group = classFor(cls, status, ref)
      var old = item.classes.get(group.key)
      item.classes.set(group.key, old ? stronger(old, status) : status)
      group.members.add(item.id)
    }

    // Preserve each distinct value with its source so conflicts remain visible.
    function assign(item, name, value, ref) {
      if (!item.props.has(name)) item.props.set(name, new Map())
      var values = item.props.get(name)
      if (!values.has(value)) values.set(value, [])
      if (values.get(value).length < 4) values.get(value).push(ref)
    }

    function define(item, text, ref) {
      if (item.definitions.length < 6 && !item.definitions.some(d => d.text === text)) item.definitions.push({ text: text, ref: ref })
    }

    // Record a direction and its evidence once, even when many pages repeat it.
    function relate(from, predicate, to, status, ref) {
      if (!from || !to || from === to) return
      if (blocked.has(JSON.stringify([from.key, predicate, to.key]))) return
      var id = sha1(JSON.stringify([from.id, predicate, to.id]))
      var item = relations.get(id)
      if (!item) {
        item = { id: id, subject: from, predicate: predicate, object: to, status: status, sources: new Set(), origins: new Set(), refs: [] }
        relations.set(id, item)
      }
      item.status = stronger(item.status, status)
      cite(item, ref)
    }

    // Reject a link that would make a class its own ancestor.
    function subclass(child, parent, status, ref, basis) {
      if (child.key === parent.key || blocked.has(JSON.stringify([child.key, "subClassOf", parent.key]))) return false
      if (related(parent.key, child.key)) {
        if (status !== "derived") issues.push({ kind: "hierarchy_cycle", items: [child.id, parent.id],
          detail: child.key + " and " + parent.key, refs: ref ? [ref] : [] })
        return false
      }
      if (!parents.has(child.key)) parents.set(child.key, new Map())
      var links = parents.get(child.key)
      var old = links.get(parent.key)
      if (!old) links.set(parent.key, { status: status, basis: basis, refs: ref ? [ref] : [] })
      else {
        if (rank[status] > rank[old.status]) {
          old.status = status
          old.basis = basis
        }
        if (ref && old.refs.length < maxRefs) old.refs.push(ref)
      }
      return true
    }

    // Curated rejections also apply to equal statements found by the structural reader.
    input.claims.forEach(function(c) {
      if (c.state !== "suppressed") return
      var original = c.original || c
      var classLink = original.predicate === "subClassOf"
      var left = classLink ? facts.classKey(original.subject) : facts.nameKey(original.subject)
      var right = classLink || original.predicate === "type" ? facts.classKey(original.object) : facts.nameKey(original.object)
      blocked.add(JSON.stringify([left, original.predicate, right]))
    })

    var evidence = new Map(input.evidence.map(o => [o.id, o]))

    // Keep Discovery origins distinct while exposing the page behind a wiki statement.
    function claimRef(c) {
      var o = evidence.get(c.evidence && c.evidence[0]) || {}
      var ref = { claim: c.id, state: c.state }
      if (c.runId) {
        ref.run = c.runId
        ref.source = c.domain + "/" + c.source
        ref.origin = "discovery"
      } else if (c.state === "manual") {
        ref.source = "manual"
        ref.origin = "manual"
      } else {
        ref.page = o.page
        ref.source = o.page || c.source
        ref.origin = "wiki"
      }
      if (o.passage) {
        ref.start = o.passage.charStart
        ref.end = o.passage.charEnd
      }
      return ref
    }

    // Register documents first. They own members and anchor links between pages.
    var categories = new Map()
    var sources = new Map()
    var pages = input.pages.slice().sort((a, b) => a.path < b.path ? -1 : 1)
    pages.forEach(function(page) {
      var doc = page.facts.doc
      var ref = { page: page.path, source: page.path, origin: "wiki", start: 0, end: 0 }
      // Prefer the original filename when the converter derived the title from it.
      if (doc.s && facts.classKey(doc.s.replace(/\.[a-z0-9]+$/i, "")) === facts.classKey(doc.t)) doc = Object.assign({}, doc, { t: doc.s })
      if (doc.s) sources.set(doc.s, page.path)
      var item = { id: "urn:mini-a:wiki:document:" + slug(doc.t) + "-" + sha1(page.path).slice(0, 10), key: "@" + page.path, name: doc.t,
        path: page.path, kind: doc.k, source: doc.s, tags: doc.g || [], definition: doc.d,
        sources: new Set([page.path]), origins: new Set(["wiki"]), refs: [ref] }
      documents.set(page.path, item)
      if (doc.k) {
        // A page about a document is not a document. Page classes never share a domain name.
        var label = doc.k.replace(/ (?:file|page)$/, "") + " page"
        if (!categories.has(label)) categories.set(label, 0)
        categories.set(label, categories.get(label) + 1)
        item.category = label
      }
    })

    // Read explicit hierarchies before resolving names, so compatibility can use them.
    input.claims.forEach(function(c) {
      if (!["documented", "manual"].includes(c.state)) return
      var ref = claimRef(c)
      if (c.predicate === "subClassOf") {
        subclass(classFor(c.subject, c.state, ref), classFor(c.object, c.state, ref), c.state, ref, "declaration")
      } else if (c.predicate === "declaredAs" && c.object === "class") classFor(c.subject, c.state, ref)
    })

    var untyped = []
    var links = []
    pages.forEach(function(page) {
      var doc = documents.get(page.path)
      var parts = page.path.split("/")
      var project = parts.length > 1 ? parts[0] : ""

      function refOf(row) {
        return { page: page.path, source: page.path, origin: "wiki", start: row.a, end: row.b }
      }

      page.facts.items.forEach(function(row) {
        counts.facts++
        var ref = refOf(row)
        if (!row.c) {
          untyped.push({ row: row, ref: ref, project: project, doc: doc })
          return
        }
        var cls = facts.classKey(row.c)
        if (blocked.has(JSON.stringify([facts.nameKey(row.n), "type", cls]))) return
        // Records and declarations without a named owner belong to their document.
        var owned = row.o === ""
        var status = row.q ? "candidate" : "structural"
        var owner = row.o ? (row.s === "schema" ? page.path + "#" : "") + facts.nameKey(row.o) : owned ? page.path : __
        var item = individual(row.n, cls, { owner: owner, ownerLabel: row.o || (owned ? doc.name : __), project: project,
          datatype: row.p.datatype, fallback: row.p.default, status: status, ref: ref })
        typeOf(item, row.c, status, ref)
        item.document = item.document || doc
        enrich(item, row, ref)
        if (owner) links.push({ item: item, row: row, ref: ref, doc: doc, scoped: owner !== page.path })
      })
      page.facts.relations.forEach(row => links.push({ relation: row, ref: refOf(row), doc: doc }))
    })

    function enrich(item, row, ref) {
      if (row.d) define(item, row.d, ref)
      Object.keys(row.p).forEach(name => assign(item, name, row.p[name], ref))
      if (row.e) {
        if (!item.values) item.values = { list: row.e, refs: [ref] }
        else if (JSON.stringify(item.values.list.slice().sort()) === JSON.stringify(row.e.slice().sort())) item.values.refs.push(ref)
        else item.values.list = Array.from(new Set(item.values.list.concat(row.e)))
      }
      ;(row.al || []).forEach(name => item.labels.add(name))
    }

    // An untyped entry can describe one known thing. It never creates or guesses one.
    untyped.forEach(function(entry) {
      var bucket = mentionable(entry.row.n)
      if (bucket.length !== 1) {
        counts.untyped++
        return
      }
      cite(bucket[0], entry.ref)
      enrich(bucket[0], entry.row, entry.ref)
    })

    // Prefer documentation entries. A declared record qualifies only through a distinctive name.
    function mentionable(name) {
      var bucket = buckets.get(facts.nameKey(name)) || []
      var general = bucket.filter(i => !i.owner)
      return general.length || !distinctive(name) ? general : bucket.filter(i => !i.member)
    }

    // Find one unambiguous class, instance or document for a relation endpoint.
    function resolve(name, doc) {
      var key = facts.nameKey(name)
      var bucket = buckets.get(key) || []
      if (bucket.length === 1) return bucket[0]
      if (doc && bucket.length) {
        var local = bucket.filter(i => i.document === doc)
        if (local.length === 1) return local[0]
      }
      if (bucket.length) return
      return classes.get(facts.classKey(name)) || classes.get(facts.classKey(name).replace(/\S+$/, w => facts.singular(w)))
    }

    links.forEach(function(entry) {
      if (entry.item) {
        // Members point at their owner. An unresolved owner falls back to the citing document.
        var owner = entry.scoped ? resolve(entry.row.o, entry.doc) || entry.doc : entry.doc
        relate(entry.item, "partOf", owner === entry.item ? entry.doc : owner, "structural", entry.ref)
        return
      }
      var row = entry.relation
      var from = row.s ? resolve(row.s, entry.doc) || entry.doc : entry.doc
      var to = resolve(row.o, entry.doc) || imported(row.o, entry.doc)
      if (!to && row.p === "requires") {
        to = individual(row.o, "dependency", { status: "structural", ref: entry.ref, project: "" })
        typeOf(to, "dependency", "structural", entry.ref)
      }
      relate(from, row.p, to, "structural", entry.ref)
    })

    // Modules, scripts and headers often have their own page. Match the complete source path only.
    function imported(name, doc) {
      var base = doc.source ? doc.source.split("/").slice(0, -1) : []
      var parts = base.slice()
      name.split("/").forEach(function(part) {
        if (part === "..") parts.pop()
        else if (part && part !== ".") parts.push(part)
      })
      var found = [name.replace(/^\.\//, ""), parts.join("/")].find(path => sources.has(path) || sources.has(path + ".js"))
      if (found) return documents.get(sources.get(found) || sources.get(found + ".js"))
    }

    // Declared statements keep explicit endpoints even when no class was declared for them.
    function endpoint(c, label, side, status, ref) {
      var key = facts.nameKey(label)
      var bucket = buckets.get(key) || []
      var scope = side && c.targetSource ? c.targetDomain + "/" + c.targetSource : c.runId ? c.domain + "/" + c.source : __
      // Bind an equal name from a Discovery source only with a shared class or a distinctive spelling.
      var known = declared.get(JSON.stringify([scope || "wiki", key])) || new Set()
      var matches = bucket.filter(function(i) {
        if (i.owner || locked.has(key) && i.scope !== ref.source) return false
        if (i.sources.has(scope || ref.source)) return true
        if (known.size) return Array.from(known).some(k => Array.from(i.classes.keys()).some(j => alike(j, k)))
        return !scope || distinctive(label)
      })
      if (matches.length === 1) {
        cite(matches[0], ref)
        matches[0].status = stronger(matches[0].status, status)
        return matches[0]
      }
      var item = { key: key, name: label, scope: ref.source, project: scope || "", member: false, classes: new Map(), labels: new Set(),
        definitions: [], props: new Map(), status: status, sources: new Set(), origins: new Set(), refs: [], count: 0 }
      item.id = "urn:mini-a:wiki:instance:" + slug(label) + "-" + sha1(JSON.stringify([key, scope || "wiki", bucket.length])).slice(0, 10)
      cite(item, ref)
      if (scope) item.sources.add(scope)
      if (!buckets.has(key)) buckets.set(key, bucket)
      bucket.push(item)
      individuals.push(item)
      return item
    }

    // Index declared classes by scope before any endpoint is bound.
    var declared = new Map()
    var accepted = input.claims.filter(c => ["documented", "manual"].includes(c.state))
    accepted.forEach(function(c) {
      if (c.predicate !== "type") return
      var key = JSON.stringify([c.runId ? c.domain + "/" + c.source : "wiki", facts.nameKey(c.subject)])
      if (!declared.has(key)) declared.set(key, new Set())
      declared.get(key).add(facts.classKey(c.object))
    })
    accepted.sort((a, b) => Number(b.predicate === "type") - Number(a.predicate === "type") || (a.id < b.id ? -1 : 1))
    accepted.forEach(function(c) {
      var ref = claimRef(c)
      if (["subClassOf", "notMapsTo"].includes(c.predicate)) {
        if (c.predicate === "notMapsTo") axioms.push({ kind: "notMapsTo", subject: c.subject, value: c.object, status: c.state, refs: [ref] })
        return
      }
      if (c.predicate === "declaredAs") {
        if (c.object === "entity") endpoint(c, c.subject, 0, c.state, ref)
        if (c.object === "predicate") propertyFor(c.subject, "object", c.state)
        return
      }
      if (["maxCardinality", "domainClass", "rangeClass"].includes(c.predicate)) {
        axioms.push({ kind: c.predicate, property: c.subject, value: c.object, status: c.state, refs: [ref],
          violations: (c.violations || []).length })
        return
      }
      if (c.predicate === "aliasOf") {
        var canonical = endpoint(c, c.object, 1, c.state, ref)
        canonical.labels.add(c.subject)
        return
      }
      var subject = endpoint(c, c.subjectLabel || c.subject, 0, c.state, ref)
      if (c.predicate === "type") typeOf(subject, facts.classKey(c.object), c.state, ref)
      else if (literals[c.predicate]) assign(subject, literals[c.predicate], c.objectLabel || c.object, ref)
      else relate(subject, c.predicate, endpoint(c, c.objectLabel || c.object, 1, c.state, ref), c.state, ref)
    })

    // Tentative statements enter only when both ends are already known. Fragments stay out.
    input.claims.forEach(function(c) {
      if (c.state === "disputed") {
        issues.push({ kind: "disputed", detail: c.subject + " " + c.predicate + " " + c.object, reason: c.reason, refs: [claimRef(c)] })
      }
      if (c.state !== "candidate") return
      var subject = resolve(c.subjectLabel || c.subject)
      var object = c.predicate === "type" ? classes.get(facts.classKey(c.objectLabel || c.object)) : resolve(c.objectLabel || c.object)
      if (!subject || !object || literals[c.predicate] || c.predicate.startsWith("has")) {
        counts.unanchored++
        return
      }
      var ref = claimRef(c)
      if (c.predicate === "type") {
        if (subject.classes && !blocked.has(JSON.stringify([subject.key, "type", object.key]))) {
          if (!subject.classes.has(object.key)) typeOf(subject, object.key, "candidate", ref)
        }
      } else if (c.predicate === "subClassOf") {
        if (subject.members && object.members) subclass(subject, object, "candidate", ref, "prose")
      } else relate(subject, c.predicate, object, "candidate", ref)
    })

    // Connect pages through resolved links and unambiguous mentions of known things.
    pages.forEach(function(page) {
      var doc = documents.get(page.path)
      page.facts.links.forEach(function(link) {
        relate(doc, "references", documents.get(link[0]), "structural",
          { page: page.path, source: page.path, origin: "wiki", start: link[1], end: link[2] })
      })
      page.facts.mentions.forEach(function(mention) {
        var bucket = mentionable(mention[0])
        if (bucket.length !== 1 || bucket[0].sources.has(page.path)) return
        if (!distinctive(mention[0]) && mention[0].length < 5) return
        if (bucket[0].member && bucket[0].project !== (page.path.includes("/") ? page.path.split("/")[0] : "")) return
        relate(doc, "mentions", bucket[0], "structural",
          { page: page.path, source: page.path, origin: "wiki", start: mention[1], end: mention[1] + mention[0].length + 2 })
      })
    })

    // Reference pages and schemas often describe one setting under two owners. Propose the match only.
    var shared = new Map()
    var paired = []
    individuals.forEach(function(item) {
      if (item.owner || !distinctive(item.name) && (!item.member || item.key.length < 6)) return
      var key = item.project + "/" + item.key
      shared.set(key, shared.has(key) ? null : item)
    })
    individuals.forEach(function(item) {
      if (!item.owner) return
      var general = shared.get(item.project + "/" + item.key)
      if (!general || general.member !== item.member) return
      if (!item.member && !Array.from(item.classes.keys()).some(a => Array.from(general.classes.keys()).some(b => alike(a, b)))) return
      var a = item.props.get("datatype")
      var b = general.props.get("datatype")
      if (a && b && !Array.from(a.keys()).some(v => b.has(v))) return
      relate(item, "correspondsTo", general, "derived", item.refs[0])
      paired.push([item, general])
    })

    hierarchy()
    derive()
    validate()
    return finish()

    // Read English compounds from the right: a helper function is a function.
    function hierarchy() {
      categories.forEach(function(count, label) {
        var item = classFor(label, "structural")
        item.document = true
        subclass(item, documentClass(), "structural", __, "page type")
      })
      documents.forEach(function(doc) {
        var item = doc.category ? classes.get(facts.classKey(doc.category)) : documentClass()
        item.members.add(doc.id)
        item.document = true
      })
      var heads = new Map()
      classes.forEach(function(item) {
        if (item.document) return
        var words = item.key.split(" ")
        if (words.length < 2) return
        var head = words[words.length - 1]
        if (!heads.has(head)) heads.set(head, [])
        heads.get(head).push(item)
      })
      heads.forEach(function(items, head) {
        if (classes.has(head) || items.length < 2 || vagueHeads.has(head) || facts.notClasses.has(head) || head.length < 3) return
        // A parent needs evidence from at least two sibling classes with members.
        if (items.filter(i => i.members.size).length < 2) return
        classFor(head, "derived")
      })
      Array.from(classes.values()).forEach(function(item) {
        if (item.document) return
        var words = item.key.split(" ")
        for (var i = 1; i < words.length; i++) {
          var parent = classes.get(words.slice(i).join(" "))
          if (!parent || parent.document || vagueHeads.has(parent.key)) continue
          if (!parents.has(item.key) || !parents.get(item.key).size) subclass(item, parent, "derived", __, "compound name")
          break
        }
      })
    }

    function documentClass() {
      var item = classFor("wiki page", "structural")
      item.document = true
      return item
    }

    function propertyFor(name, kind, status) {
      if (!properties.has(name)) properties.set(name, { name: name, kind: kind, status: status, uses: 0, subjects: new Map(), objects: new Map(), pairs: new Map(), typed: 0, typedObjects: 0 })
      return properties.get(name)
    }

    // Include inherited classes, so a general domain can cover specialized members.
    function ancestors(keys) {
      var out = new Set()
      var pending = Array.from(keys)
      while (pending.length) {
        var key = pending.pop()
        if (out.has(key)) continue
        out.add(key)
        ;(parents.get(key) || new Map()).forEach((v, parent) => pending.push(parent))
      }
      return out
    }

    function typesOf(node) {
      if (node.path) return ancestors([facts.classKey(node.category || "wiki page")])
      return node.classes ? ancestors(node.classes.keys()) : new Set()
    }

    function tally(map, keys) {
      keys.forEach(key => map.set(key, (map.get(key) || 0) + 1))
    }

    // Choose the most specific class that still covers the observed uses.
    function covering(map, total) {
      if (total < minimumSupport) return
      var best
      map.forEach(function(count, key) {
        if (count / total < minimumCoverage) return
        if (!best || related(key, best.key) && key !== best.key || !related(best.key, key) && count > best.count) best = { key: key, count: count }
      })
      return best
    }

    // Regularities are proposals with their support. They are never presented as declarations.
    function derive() {
      relations.forEach(function(r) {
        var p = propertyFor(r.predicate, "object", r.status)
        p.uses++
        // Navigation links have a fixed meaning. Their use says nothing about the domain.
        if (navigation.has(r.predicate)) return
        p.status = stronger(p.status, r.status)
        var left = typesOf(r.subject)
        var right = typesOf(r.object)
        if (left.size) p.typed++
        if (right.size) p.typedObjects++
        tally(p.subjects, left)
        tally(p.objects, right)
        p.pairs.set(r.subject.id, (p.pairs.get(r.subject.id) || 0) + 1)
      })
      properties.forEach(function(p) {
        var fixed = kind => axioms.some(a => a.kind === kind && a.property === p.name)
        var domain = covering(p.subjects, p.typed)
        var range = covering(p.objects, p.typedObjects)
        if (domain && !fixed("domainClass")) axioms.push({ kind: "domainClass", property: p.name, value: domain.key, status: "derived",
          support: p.typed, coverage: domain.count / p.typed, refs: [] })
        if (range && !fixed("rangeClass")) axioms.push({ kind: "rangeClass", property: p.name, value: range.key, status: "derived",
          support: p.typedObjects, coverage: range.count / p.typedObjects, refs: [] })
        if (p.pairs.size >= minimumSupport && !fixed("maxCardinality") && Array.from(p.pairs.values()).every(n => n === 1)) {
          axioms.push({ kind: "maxCardinality", property: p.name, value: "1", status: "derived", support: p.pairs.size, coverage: 1, refs: [] })
        }
      })

      // Observe which literal properties nearly every member of a class carries.
      var literal = new Map()
      individuals.forEach(function(item) {
        item.classes.forEach(function(status, key) {
          if (!literal.has(key)) literal.set(key, { total: 0, names: new Map() })
          var group = literal.get(key)
          group.total++
          item.props.forEach(function(values, name) {
            if (!group.names.has(name)) group.names.set(name, { count: 0, single: true })
            var entry = group.names.get(name)
            entry.count++
            if (values.size > 1) entry.single = false
          })
        })
        item.props.forEach(function(values, name) {
          var p = propertyFor(name, "datatype", item.status)
          p.uses += values.size
        })
      })
      literal.forEach(function(group, key) {
        if (group.total < minimumSupport) return
        group.names.forEach(function(entry, name) {
          if (entry.count / group.total < minimumCoverage) return
          axioms.push({ kind: "expectedProperty", subject: classes.get(key).id, label: key, property: name,
            value: entry.single ? "exactly 1" : "at least 1", status: "derived", support: group.total,
            coverage: entry.count / group.total, refs: [] })
        })
      })
      individuals.forEach(function(item) {
        if (!item.values) return
        axioms.push({ kind: "oneOf", subject: item.id, label: item.name, value: item.values.list, status: "structural", refs: item.values.refs.slice(0, maxRefs) })
      })
    }

    // Reduce a default to its literal, without the condition or remark that may follow it.
    function literalValue(value) {
      return value.toLowerCase().replace(/\s*(?:\(| when | if |, else |;).*$/, "").trim().replace(/^["'`]|["'`]$/g, "")
    }

    // Compare statements across sources. Report both sides and never choose a winner.
    function validate() {
      paired.forEach(function(pair) {
        var a = pair[0].props.get("default")
        var b = pair[1].props.get("default")
        if (!a || !b || a.size !== 1) return
        var declaredValue = a.keys().next().value
        var documented = Array.from(b.keys())
        if (![declaredValue].concat(documented).every(v => /^\S{1,40}$/.test(literalValue(v)))) return
        if (documented.some(v => literalValue(v) === literalValue(declaredValue))) return
        issues.push({ kind: "differs_from_documentation", items: [pair[0].id, pair[1].id], detail: pair[0].name + " in " + pair[0].ownerLabel +
          ": " + declaredValue + ", documented as " + documented.join(" / "), refs: a.get(declaredValue).slice(0, 1).concat(b.get(documented[0]).slice(0, 1)) })
      })
      individuals.forEach(function(item) {
        ;["datatype", "default", "mandatory"].forEach(function(name) {
          var values = item.props.get(name)
          if (!values || values.size < 2) return
          var distinct = new Set(Array.from(values.keys()).map(literalValue))
          if (distinct.size < 2) return
          var refs = []
          values.forEach(list => refs.push(list[0]))
          issues.push({ kind: "conflicting_" + name, items: [item.id], detail: item.name + ": " + Array.from(values.keys()).join(" / "), refs: refs })
        })
        var defaults = item.props.get("default")
        if (!defaults) return
        var types = item.props.get("datatype")
        defaults.forEach(function(refs, value) {
          var plain = value.replace(/^["'`]|["'`]$/g, "").trim()
          if (!plain || /\s|^(?:unset|none|null|empty|auto|undefined|-)$|[(){}$]/i.test(plain)) return
          if (item.values && !item.values.list.some(v => v.toLowerCase() === plain.toLowerCase())) {
            issues.push({ kind: "default_outside_values", items: [item.id], detail: item.name + ": " + plain + " is not one of " +
              item.values.list.join(", "), refs: refs.concat(item.values.refs).slice(0, 4) })
          }
          if (!types || types.size !== 1) return
          var type = types.keys().next().value
          if (type === "boolean" && !/^(?:true|false|yes|no|on|off|0|1)$/i.test(plain) || ["integer", "number"].includes(type) &&
              /\d/.test(plain) && !/^[-+]?[\d,._]+(?:e\d+)?[a-z%]{0,3}$/i.test(plain)) {
            issues.push({ kind: "default_type_mismatch", items: [item.id], detail: item.name + ": " + plain + " is not " + type, refs: refs.slice(0, 4) })
          }
        })
      })
      axioms.forEach(function(a) {
        if (a.violations) issues.push({ kind: "constraint_violated", detail: a.property + " " + a.kind + " " + a.value, refs: a.refs })
      })
    }

    function labelOf(item) {
      var best
      item.labels.forEach((n, label) => {
        if (!best || n > best.n || n === best.n && label < best.label) best = { n: n, label: label }
      })
      return best ? best.label : item.key
    }

    function identity(node) {
      return { id: node.id, label: node.members ? labelOf(node) : node.name, kind: node.members ? "class" : node.path ? "document" : "instance" }
    }

    // Flatten maps in a stable order for paging, hashing and export.
    function finish() {
      var out = { classes: [], instances: [], documents: [], relations: [], axioms: axioms, properties: [], taxonomy: [], issues: issues }

      function common(item) {
        return { status: item.status, sources: Array.from(item.sources).sort(), origins: Array.from(item.origins).sort(), refs: item.refs }
      }
      classes.forEach(function(item, key) {
        out.classes.push(Object.assign({ id: item.id, label: labelOf(item), key: key, document: item.document,
          alternatives: Array.from(item.labels.keys()).filter(l => l !== labelOf(item)).sort(), members: item.members.size,
          parents: Array.from(parents.get(key) || []).map(([p]) => classes.get(p).id) }, common(item)))
        ;(parents.get(key) || new Map()).forEach(function(link, parent) {
          out.taxonomy.push({ id: sha1(key + ">" + parent), subject: identity(item), predicate: "subClassOf", object: identity(classes.get(parent)),
            status: link.status, basis: link.basis, refs: link.refs })
        })
      })
      individuals.forEach(function(item) {
        var props = {}
        item.props.forEach((values, name) => props[name] = Array.from(values.keys()))
        out.instances.push(Object.assign({ id: item.id, label: item.name, owner: item.ownerLabel, alternatives: Array.from(item.labels).sort(),
          classes: Array.from(item.classes).map(([key, status]) => ({ id: classes.get(key).id, label: labelOf(classes.get(key)), status: status })),
          definitions: item.definitions, properties: props, values: item.values && item.values.list }, common(item)))
      })
      documents.forEach(doc => out.documents.push({ id: doc.id, label: doc.name, path: doc.path, category: doc.category || "wiki page",
        source: doc.source, tags: doc.tags, definition: doc.definition, refs: doc.refs }))
      relations.forEach(r => out.relations.push(Object.assign({ id: r.id, subject: identity(r.subject), predicate: r.predicate,
        object: identity(r.object) }, common(r))))
      properties.forEach(p => out.properties.push({ name: p.name, kind: p.kind, status: p.status, uses: p.uses }))
      out.axioms.forEach(a => a.id = sha1(JSON.stringify([a.kind, a.subject, a.property, a.value])))
      out.issues.forEach(i => i.id = sha1(JSON.stringify([i.kind, i.items, i.detail])))
      ;["classes", "instances", "documents"].forEach(k => out[k].sort((a, b) =>
        a.label.toLowerCase() < b.label.toLowerCase() ? -1 : a.label.toLowerCase() > b.label.toLowerCase() ? 1 : a.id < b.id ? -1 : 1))
      ;["relations", "taxonomy", "axioms", "issues"].forEach(k => out[k].sort((a, b) => a.id < b.id ? -1 : 1))
      out.properties.sort((a, b) => a.name < b.name ? -1 : 1)
      out.quality = quality(out, counts)
      return out
    }
  }

  // Report measurable coverage. Document records are listed apart so they cannot inflate the figures.
  function quality(model, counts) {
    var classes = model.classes.filter(c => !c.document)
    var instances = model.instances
    var semantic = model.relations.filter(r => !navigation.has(r.predicate))

    function share(n, total) {
      return total ? Math.round(n / total * 1000) / 1000 : 0
    }

    function statuses(rows) {
      var out = {}
      rows.forEach(r => out[r.status] = (out[r.status] || 0) + 1)
      return out
    }

    // Measure how many nodes belong to one connected ontology.
    var parent = new Map()
    function root(id) {
      while (parent.get(id) !== id) {
        parent.set(id, parent.get(parent.get(id)))
        id = parent.get(id)
      }
      return id
    }
    function join(a, b) {
      if (parent.has(a) && parent.has(b)) parent.set(root(a), root(b))
    }
    classes.concat(instances).forEach(n => parent.set(n.id, n.id))
    instances.forEach(i => i.classes.forEach(c => join(i.id, c.id)))
    model.taxonomy.forEach(t => join(t.subject.id, t.object.id))
    model.documents.forEach(d => parent.set(d.id, d.id))
    model.relations.forEach(r => join(r.subject.id, r.object.id))
    var sizes = new Map()
    classes.concat(instances).forEach(function(n) {
      var id = root(n.id)
      sizes.set(id, (sizes.get(id) || 0) + 1)
    })
    var largest = Array.from(sizes.values()).reduce((a, b) => Math.max(a, b), 0)
    var nodes = classes.length + instances.length
    var covered = new Set()
    classes.concat(instances).forEach(n => n.sources.forEach(s => covered.add(s)))
    return {
      classes: classes.length, classStatus: statuses(classes), instances: instances.length, instanceStatus: statuses(instances),
      relations: semantic.length, relationStatus: statuses(semantic),
      documentLinks: model.relations.length - semantic.length, taxonomyLinks: model.taxonomy.filter(t => t.basis !== "page type").length,
      axioms: model.axioms.length, declaredAxioms: model.axioms.filter(a => a.status !== "derived").length, issues: model.issues.length,
      objectProperties: model.properties.filter(p => p.kind === "object").length, dataProperties: model.properties.filter(p => p.kind === "datatype").length,
      documents: model.documents.length, pageClasses: model.classes.length - classes.length,
      typedInstances: share(instances.filter(i => i.classes.length).length, instances.length),
      reusedClasses: share(classes.filter(c => c.sources.length > 1).length, classes.length),
      multiSourceInstances: instances.filter(i => i.sources.length > 1).length,
      crossOrigin: classes.concat(instances).filter(n => n.origins.length > 1).length,
      definedInstances: share(instances.filter(i => i.definitions.length).length, instances.length),
      connected: share(largest, nodes),
      contributingDocuments: model.documents.filter(d => covered.has(d.path)).length,
      unanchoredCandidates: counts.unanchored, untypedEntries: counts.untyped
    }
  }

  // Write valid Turtle. Observed regularities use their own vocabulary, never OWL assertions.
  function turtle(model) {
    var out = ["@prefix owl: <http://www.w3.org/2002/07/owl#> .", "@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .",
      "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .", "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .",
      "@prefix dcterms: <http://purl.org/dc/terms/> .", "@prefix prov: <http://www.w3.org/ns/prov#> .",
      "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .", "@prefix mam: <urn:mini-a:wiki:vocabulary:> .", ""]

    function text(value) {
      return "\"" + String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n").replace(/\r/g, "\\r")
                                 .replace(/\t/g, "\\t").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ") + "\""
    }

    function iri(id) {
      return "<" + String(id).replace(/[\x00-\x20<>"{}|^`\\]/g, encodeURIComponent) + ">"
    }

    function vocabulary(name) {
      return iri("urn:mini-a:wiki:vocabulary:" + encodeURIComponent(name))
    }

    // Emit one subject with a list of predicate and object pairs.
    function block(subject, rows) {
      out.push(subject + " " + rows.map(r => r[0] + " " + r[1]).join(" ;\n  ") + " .")
    }
    out.push("<urn:mini-a:wiki:ontology> a owl:Ontology .")
    var docs = new Map()
    model.documents.forEach(d => docs.set(d.path, d.id))

    function provenance(item) {
      return Array.from(new Set(item.refs.map(r => r.page && docs.has(r.page) ? iri(docs.get(r.page)) :
        r.run ? iri("urn:mini-a:discovery:run:" + encodeURIComponent(r.run)) : __).filter(Boolean))).map(s => ["prov:wasDerivedFrom", s])
    }

    var identifiers = new Map(model.classes.map(c => [c.key, c.id]))
    model.classes.forEach(c => block(iri(c.id), [["a", "owl:Class"], ["rdfs:label", text(c.label)], ["mam:status", text(c.status)]]
      .concat(c.alternatives.map(l => ["skos:altLabel", text(l)]), provenance(c))))
    // Only declared hierarchy carries logical meaning. Derived parents are thesaurus links.
    model.taxonomy.forEach(t => block(iri(t.subject.id), [[t.status === "derived" || t.status === "candidate" ? "skos:broader" : "rdfs:subClassOf", iri(t.object.id)]]))
    model.properties.forEach(p => block(vocabulary(p.name), [["a", p.kind === "object" ? "owl:ObjectProperty" : "owl:DatatypeProperty"], ["rdfs:label", text(p.name)]]))
    model.documents.forEach(function(d) {
      var rows = [["a", iri(identifiers.get(facts.classKey(d.category)))], ["dcterms:title", text(d.label)], ["dcterms:identifier", text(d.path)]]
      if (d.definition) rows.push(["dcterms:description", text(d.definition)])
      if (d.source) rows.push(["dcterms:source", text(d.source)])
      block(iri(d.id), rows.concat(d.tags.map(t => ["dcterms:subject", text(t)])))
    })
    model.instances.forEach(function(i) {
      var rows = [["a", "owl:NamedIndividual"], ["rdfs:label", text(i.label)], ["mam:status", text(i.status)]]
      i.classes.forEach(c => rows.push([c.status === "candidate" ? "mam:candidateType" : "a", iri(c.id)]))
      i.alternatives.forEach(l => rows.push(["skos:altLabel", text(l)]))
      i.definitions.forEach(d => rows.push(["skos:definition", text(d.text)]))
      Object.keys(i.properties).forEach(name => i.properties[name].forEach(v => rows.push([vocabulary(name), text(v)])))
      ;(i.values || []).forEach(v => rows.push(["mam:allowedValue", text(v)]))
      block(iri(i.id), rows.concat(provenance(i)))
    })
    model.relations.forEach(function(r) {
      if (r.predicate === "correspondsTo") block(iri(r.subject.id), [["skos:closeMatch", iri(r.object.id)]])
      else if (r.status !== "candidate") block(iri(r.subject.id), [[vocabulary(r.predicate), iri(r.object.id)]])
      else block("[]", [["a", "mam:CandidateRelation"], ["rdf:subject", iri(r.subject.id)], ["rdf:predicate", vocabulary(r.predicate)], ["rdf:object", iri(r.object.id)]])
    })
    model.axioms.forEach(function(a) {
      if (a.kind === "oneOf") return
      var declared = a.status !== "derived"
      var target = ["domainClass", "rangeClass"].includes(a.kind) ? identifiers.get(facts.classKey(a.value)) : __
      if (declared && target) {
        block(vocabulary(a.property), [[a.kind === "domainClass" ? "rdfs:domain" : "rdfs:range", iri(target)]])
        return
      }
      var rows = [["a", declared ? "mam:Constraint" : "mam:ObservedRegularity"], ["mam:kind", text(a.kind)], ["mam:value", target ? iri(target) : text(a.value)]]
      if (a.property) rows.push(["mam:onProperty", vocabulary(a.property)])
      if (a.subject) rows.push(["mam:onSubject", /^urn:/.test(a.subject) ? iri(a.subject) : text(a.subject)])
      if (isNumber(a.support)) rows.push(["mam:support", String(a.support)], ["mam:coverage", "\"" + a.coverage.toFixed(3) + "\"^^xsd:decimal"])
      block("[]", rows)
    })
    return out.join("\n") + "\n"
  }

  return { build: build, turtle: turtle }
})()
