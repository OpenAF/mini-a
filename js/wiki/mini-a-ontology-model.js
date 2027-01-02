// Consolidate page facts, Discovery runs, merges and manual edits into one typed ontology.
// The result is a derived view. It never changes a claim, its state or its evidence.
loadLib(__miniAPath("js/wiki/mini-a-ontology-facts.js"))

var MiniAOntologyModel = (function() {
  var facts = MiniAOntologyFacts
  var minimumSupport = 5
  var minimumCoverage = 0.9
  var maxRefs = 12

  // Stronger statements win when several sources describe the same item.
  var rank = { manual: 6, documented: 5, structural: 4, imported: 3, candidate: 2, derived: 1 }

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
    var counts = { unanchored: 0, untyped: 0, facts: 0, candidateOmissions: {} }
    var blocked = new Set()
    var blockedDefinitions = new Map()
    var pageSources = new Map(input.pages.map(page => [page.path, page.source]))
    var bindings = new Map()
    var merged = new Set()
    // Equal names in two wikis can mean different things, so every identifier includes its wiki.
    var wiki = input.wiki || ""
    var identifiers = new Set()
    var parents = new Map()
    // A reviewed vocabulary gives other labels of a class one shared name.
    var vocabulary = input.vocabulary || []
    // Shared ontologies come before every local decision. What a wiki wants to change is reported, never dropped silently.
    var inherited = input.layers
    var basisName = inherited ? "inherited ontology" : "import"
    // Several inherited classes can share a name. A page means one of them only if the wiki says so.
    var sharedNames = new Map()
    if (inherited && inherited.names.length) {
      inherited.names.forEach(n => [n.key, n.key.replace(/\S+$/, w => facts.singular(w))].forEach(form => sharedNames.set(form, n)))
      input = localized(input)
      vocabulary = vocabulary.map(c => Object.assign({}, c, { name: meaning(c.name, ""), labels: c.labels.map(name => meaning(name, "")), parents: c.parents.map(name => meaning(name, "")) }))
    }
    if (inherited) vocabulary = withoutInherited(vocabulary)
    var aliases = new Map()
    var chosen = new Set(vocabulary.map(c => facts.classKey(c.name)))
    vocabulary.forEach(function(c) {
      // Pages name classes in the singular, while a vocabulary may use plurals.
      ;[c.name].concat(c.labels).forEach(function(name) {
        var key = facts.classKey(name)
        ;[key, key.replace(/\S+$/, w => facts.singular(w))].forEach(function(form) {
          if (!chosen.has(form) && !aliases.has(form)) aliases.set(form, facts.classKey(c.name))
        })
      })
    })
    // One reviewed file can be the basis that pages fit into. The vocabulary and manual edits still come first.
    var primary = inherited ? Object.assign({ id: "layers", note: "Inherited ontology", author: "", format: "json" }, inherited) :
      (input.imports || []).find(i => i.authority === "primary")
    var anchors = new Map()
    var listed = new Set(primary ? primary.content.entries.map(row => row.id) : [])
    var borrowed = new Set()
    var folded = new Set()
    if (primary) primaryLabels()
    // An edit cannot contain a colon, so "banking-Position" means banking:Position.
    if (sharedNames.size) inherited.content.classes.filter(row => row.shared).forEach(function(row) {
      var key = facts.classKey(row.name.replace(/[:.]+/g, " "))
      if (!chosen.has(key) && !aliases.has(key)) aliases.set(key, facts.classKey(row.name))
    })

    // Find what a shared name means at one place. The decision for the nearest folder or the page itself wins.
    function meaning(label, path) {
      if (!sharedNames.size || !isString(label)) return label
      var key = facts.classKey(label)
      var name = sharedNames.get(key) || sharedNames.get(key.replace(/\S+$/, w => facts.singular(w)))
      if (!name) return label
      var best
      inherited.meanings.forEach(function(m) {
        if (m.state !== "applied" || m.kind !== "use" || m.key !== name.key) return
        if (m.path !== "" && m.path !== path && !(m.path.endsWith("/") && path.startsWith(m.path))) return
        if (!best || m.path.length > best.path.length) best = m
      })
      return best ? best.name : label
    }

    // Apply these decisions once, before anything is read. Names that are not class names stay as they are.
    function localized(input) {
      if (!inherited.meanings.some(m => m.state === "applied" && m.kind === "use")) return input
      var paths = new Map(input.pages.map(page => [page.source, page.path]))
      var labels = new Map()
      var sides = { subClassOf: [1, 1], disjointWith: [1, 1], type: [0, 1], domainClass: [0, 1], rangeClass: [0, 1] }

      function statement(c, path) {
        var which = c.predicate === "declaredAs" && c.object === "class" ? [1, 0] : sides[c.predicate] || [0, 0]
        var out = Object.assign({}, c)
        if (which[0]) ["subject", "subjectLabel"].forEach(key => isDef(out[key]) && (out[key] = meaning(out[key], path)))
        if (which[1]) ["object", "objectLabel"].forEach(key => isDef(out[key]) && (out[key] = meaning(out[key], path)))
        if (isArray(out.endpointTypes)) out.endpointTypes = out.endpointTypes.map(type => meaning(type, path))
        return out
      }

      var claims = input.claims.map(function(c) {
        var path = paths.get(c.source) || ""
        var out = statement(c, path)
        if (c.original) out.original = statement(c.original, path)
        ;(c.evidence || []).forEach(id => labels.set(id, { predicate: (c.original || c).predicate, object: (c.original || c).object, path: path }))
        return out
      })
      return Object.assign({}, input, { claims: claims,
        evidence: input.evidence.map(function(o) {
          var use = labels.get(o.id)
          if (!use || isUnDef(o.subjectLabel) && isUnDef(o.objectLabel)) return o
          var next = statement({ predicate: use.predicate, object: use.object, subjectLabel: o.subjectLabel, objectLabel: o.objectLabel }, use.path)
          return Object.assign({}, o, { subjectLabel: next.subjectLabel, objectLabel: next.objectLabel })
        }),
        pages: input.pages.map(function(page) {
          var own = label => meaning(label, page.path)
          return Object.assign({}, page, { facts: Object.assign({}, page.facts, { items: page.facts.items.map(function(row) {
            var out = Object.assign({}, row)
            if (row.c) out.c = own(row.c)
            if (row.g) out.n = own(row.n)
            if (row.r) out.r = row.r.map(cell => cell[2] ? [cell[0], cell[1], own(cell[2])].concat(cell.slice(3)) : cell)
            return out
          }) }) })
        }) })
    }

    // A page that uses a shared name without a decision keeps a class of its own, and says so.
    function undecided() {
      sharedNames.forEach(function(name, form) {
        var item = classes.get(form)
        if (!item || item.layer || chosen.has(form)) return
        var pages = Array.from(item.sources).sort()
        issues.push({ kind: "ambiguous_layer_match", items: [item.id].concat(name.choices.map(c => c.id)), refs: item.refs.slice(0, 4),
          detail: name.name + (pages.length ? " in " + pages.slice(0, 3).join(", ") + (pages.length > 3 ? " and " + (pages.length - 3) + " more" : "") : "") +
            " could mean " + name.choices.map(c => c.name).join(" or ") + ", so it stays separate" })
      })
    }

    // A vocabulary can describe an inherited class and add labels, but it cannot rename it or take its name.
    function withoutInherited(rows) {
      var names = new Map()
      var labels = new Map()
      var forms = name => [facts.classKey(name), facts.classKey(name).replace(/\S+$/, w => facts.singular(w))]
      inherited.content.classes.forEach(row => forms(row.name).forEach(form => names.set(form, row)))
      inherited.content.classes.forEach(row => row.labels.forEach(name => forms(name).forEach(form => labels.set(form, labels.has(form) && labels.get(form) !== row ? null : row))))
      var find = (map, name) => forms(name).map(form => map.get(form)).find(row => row)
      return rows.map(function(c) {
        var target = find(names, c.name)
        var renamed = !target && find(labels, c.name)
        var mine = target || renamed
        var out = Object.assign({}, c, { labels: c.labels.filter(function(name) {
          var other = find(names, name)
          var shared = !other && find(labels, name)
          if (!other && !shared || (other || shared) === mine) return true
          // The class itself has to go before its name is free. A label can go alone.
          exception("The vocabulary puts " + name + " under " + c.name, other || shared,
            other ? ["item", other.id] : ["label", shared.id, facts.nameKey(shared.labels.find(l => forms(l).some(form => forms(name).includes(form))))])
          return false
        }) })
        if (!renamed) return out
        exception("The vocabulary renames " + renamed.name + " to " + c.name, renamed, renamed.exception ? renamed.exception.id : ["name", renamed.id, renamed.name])
        return Object.assign(out, { name: renamed.name, labels: out.labels.concat(c.name) })
      })
    }

    // target: the statement to change, as its parts or as a known identifier.
    function exception(text, row, target) {
      var id = isArray(target) ? sha256(JSON.stringify(target)).slice(0, 16) : target
      issues.push({ kind: "needs_exception", items: [row.id], layer: row.layer, targets: id ? [{ id: id, text: text, layer: row.layer.name + " " + row.layer.version }] : [],
        detail: text + ", but " + row.layer.name + " " + row.layer.version + " defines it. The inherited ontology stays in place", refs: [] })
    }

    // A label that two classes of the file share says nothing, so it stays as pages write it.
    function primaryLabels() {
      var firm = primary.content.classes.filter(row => !row.weak)
      var owners = new Map()
      firm.forEach(function(row) {
        var key = facts.classKey(row.name)
        if (!aliases.has(key)) chosen.add(key)
      })
      firm.forEach(function(row) {
        var target = facts.classKey(row.name)
        ;[row.name].concat(row.labels).forEach(function(name) {
          var key = facts.classKey(name)
          ;[key, key.replace(/\S+$/, w => facts.singular(w))].forEach(function(form) {
            if (chosen.has(form) || aliases.has(form)) return
            if (!owners.has(form)) owners.set(form, new Set())
            owners.get(form).add(aliases.get(target) || target)
          })
        })
      })
      owners.forEach(function(targets, form) {
        if (targets.size !== 1) return
        aliases.set(form, Array.from(targets)[0])
        borrowed.add(form)
      })
    }

    function classKey(label) {
      var key = facts.classKey(label)
      if (borrowed.has(key)) folded.add(key)
      return aliases.get(key) || key
    }

    // Hash what defines an entry and never its position, so an unrelated page cannot move an identifier.
    // Only entries that agree on everything else need the extra values.
    function identify(kind, name, basis, extra) {
      var id = nextIdentifier(kind, name, basis, extra)
      identifiers.add(id)
      return id
    }

    // An identifier held by an unmatched entry of the primary file is still available to the page entry it names.
    function nextIdentifier(kind, name, basis, extra) {
      var prefix = "urn:mini-a:wiki:" + kind + ":" + slug(name) + "-"
      var id = prefix + sha1(JSON.stringify([wiki].concat(basis))).slice(0, 10)
      for (var n = 0; identifiers.has(id) && !anchors.has(id); n++) id = prefix + sha1(JSON.stringify([wiki].concat(basis, extra || [], n))).slice(0, 10)
      return id
    }

    // Apply the browser's exact source set to both the structural and claim readers.
    var apart = new Set()
    ;(input.groups || []).forEach(function(group) {
      if (group.merged) merged.add(group.id)
      if (!["auto", "merge"].includes(group.decision)) group.sources.forEach(source => apart.add(JSON.stringify([source, group.name])))
      group.sources.forEach(function(source) {
        var local = JSON.stringify([source, group.name])
        bindings.set(local, group.merged ? group.id : local)
      })
    })

    // A name outside a reviewed group cannot join that group by spelling alone.
    function bindingFor(source, name) {
      if (bindings.size && isDef(source)) return bindings.get(JSON.stringify([source, name]))
    }

    function cite(target, ref) {
      if (!ref) return
      target.count = (target.count || 0) + 1
      if (ref.source) target.sources.add(ref.source)
      if (ref.origin) target.origins.add(ref.origin)
      if (target.refs.length < maxRefs && !target.refs.some(r => r.page === ref.page && r.start === ref.start && r.claim === ref.claim && r.import === ref.import)) {
        target.refs.push(ref)
      }
    }

    // One class per normalized name across every source.
    function classFor(label, status, ref) {
      var key = classKey(label)
      var item = classes.get(key)
      if (!item) {
        item = { id: identify("class", key, [key]), key: key, labels: new Map(), status: status,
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

    // Values that identify one thing. Entries that disagree on one of them are different things.
    function identifying(name) {
      return /^(?:e?mail|emailAddress|id|uuid|guid|url|code|serial|reference|.+(?:Id|Uuid|Code|Number))$/.test(name)
    }

    // A proper name of several words means the same thing in every folder, unless something disagrees:
    // an identifying value, two rows of one table, an unrelated class or a different definition.
    function sameThing(item, candidate) {
      if (item.owner || candidate.owner || item.member || candidate.member || item.name !== candidate.name || !facts.properName(item.name)) return false
      if (candidate.table && item.tables && item.tables.has(candidate.table)) return false
      var keys = Array.from(item.classes.keys())
      if (![candidate.cls].concat(keys).includes(facts.weakClass) && !keys.some(c => alike(c, candidate.cls))) return false
      if (candidate.definition && item.definitions.length && !item.definitions.some(d => d.text === candidate.definition)) return false
      return !Object.keys(candidate.props || {}).some(function(name) {
        var values = identifying(name) && item.props.get(name)
        return values && !Array.from(values.keys()).some(v => v.toLowerCase() === candidate.props[name].toLowerCase())
      })
    }

    // Decide identity from owner, project, class and declared datatype. A shared name alone is not enough.
    function compatible(item, candidate) {
      if ((item.owner || "") !== (candidate.owner || "")) return false
      if (item.project !== candidate.project) return false
      if (item.owner) return Array.from(item.classes.keys()).some(c => alike(c, candidate.cls))
      var type = item.props.get("datatype")
      if (type && candidate.datatype && !type.has(candidate.datatype)) return false
      if (item.member !== candidate.member) return false
      if (item.member) {
        // A short common name with another default is another parameter.
        var fallback = item.props.get("default")
        return distinctive(candidate.name) || candidate.name.length >= 8 ||
          !fallback || !candidate.fallback || fallback.has(candidate.fallback)
      }
      return Array.from(item.classes.keys()).some(c => alike(c, candidate.cls))
    }

    function boundTo(item, binding) {
      return item.binding === binding || !!item.bound && item.bound.has(binding)
    }

    // Find the one primary entry with this name and class. Only the classes stated in the file count,
    // so an earlier page cannot widen the match. A reviewer's decision to keep names apart comes first.
    function primaryFit(bucket, names, binding, datatype, ref) {
      if (binding && apart.has(binding)) return
      var fits = bucket.filter(i => i.basis && i.basis.classes.some(a => names.some(b => alike(a, b))) &&
        !(datatype && i.basis.datatypes && !i.basis.datatypes.includes(datatype)))
      if (fits.length === 1) {
        if (binding) {
          if (!fits[0].bound) fits[0].bound = new Set()
          fits[0].bound.add(binding)
        }
        return fits[0]
      }
      if (fits.length) {
        var known = unclear.get(fits[0].key) || { items: new Set(), refs: [] }
        fits.forEach(i => known.items.add(i))
        if (ref && known.refs.length < 4) known.refs.push(ref)
        unclear.set(fits[0].key, known)
      }
    }

    // Give a page entry back its own identifier, when the primary file is an export of this wiki.
    function reclaim(id, values) {
      var item = anchors.get(id)
      if (!item) return
      anchors.delete(id)
      delete item.basis
      item.reclaimed = true
      return Object.assign(item, values)
    }

    // Resolve named page entities before using structural compatibility rules.
    function individual(name, label, options) {
      var key = facts.nameKey(name)
      var cls = classKey(label)
      if (!buckets.has(key)) buckets.set(key, [])
      var bucket = buckets.get(key)
      var candidate = { name: name, cls: cls, owner: options.owner, project: options.project, member: facts.isMember(label),
        datatype: options.datatype, fallback: options.fallback, props: options.props, definition: options.definition, table: options.table }
      var binding = options.owner ? __ : bindingFor(pageSources.get(options.ref.page), name)
      var same = i => binding ? i.binding === binding : !i.binding && compatible(i, candidate)
      // The folder still decides when several entries could be meant, or when the table already has this name.
      var wide = !binding && candidate.table && bucket.filter(i => !i.binding && !i.basis && sameThing(i, candidate))
      if (wide && wide.length === 1) same = i => i === wide[0]
      else if (candidate.table && facts.properName(name) && bucket.some(i => i.tables && i.tables.has(candidate.table) && compatible(i, candidate))) {
        same = i => !i.binding && !(i.tables && i.tables.has(candidate.table)) && compatible(i, candidate)
      }
      // Members of any kind can join, so the first page to name one must not decide its identity.
      // An inherited class can get another name later, so its identifier stands for it.
      var group = inherited && classes.get(cls)
      var basis = [key, options.owner || "", options.project || "", binding || (candidate.member ? "member" : group && group.layer ? group.id : cls)]
      var extra = [options.datatype || "", options.fallback || ""]
      var item
      if (primary) {
        var expected = nextIdentifier("instance", name, basis, extra)
        item = bucket.find(i => i.reclaimed && same(i)) ||
          reclaim(expected, { owner: options.owner, ownerLabel: options.ownerLabel,
            project: options.project, member: candidate.member, binding: binding }) ||
          // The file can list this very entry as uncertain. It then joins by identifier later.
          !options.owner && !candidate.member && !listed.has(expected) && primaryFit(bucket, [cls], binding, options.datatype, options.ref)
        if (item && item.basis) joined.add(item)
      }
      item = item || bucket.find(i => !i.basis && same(i))
      if (!item) {
        item = { key: key, name: name, owner: options.owner, ownerLabel: options.ownerLabel, project: options.project,
          member: candidate.member, binding: binding, classes: new Map(), labels: new Set(), definitions: [],
          props: new Map(), values: __, status: options.status, sources: new Set(), origins: new Set(), refs: [], count: 0 }
        item.id = identify("instance", name, basis, extra)
        bucket.push(item)
        individuals.push(item)
      }
      if (candidate.table) {
        if (!item.tables) item.tables = new Set()
        item.tables.add(candidate.table)
      }
      item.status = stronger(item.status, options.status)
      cite(item, options.ref)
      return item
    }

    function typeOf(item, cls, status, ref) {
      // A real class replaces the placeholder of a table that names none.
      if (cls === facts.weakClass && item.classes.size) return
      if (item.classes.has(facts.weakClass) && cls !== facts.weakClass) {
        item.classes.delete(facts.weakClass)
        classes.get(facts.weakClass).members.delete(item.id)
      }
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
      if (retired(ref, from.key, predicate, to.key)) return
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
      if (child.key === parent.key || retired(ref, child.key, "subClassOf", parent.key)) return false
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

    // Conflicts inside the inherited ontologies, and one that should be here but cannot be read.
    if (inherited) inherited.issues.forEach(i => issues.push(Object.assign({ items: [], refs: [] }, i)))
    if (input.layersUnavailable) issues.push({ kind: "layers_unavailable", items: [], refs: [],
      detail: "This wiki uses inherited ontologies that cannot be read. Check the family grant" })

    var evidence = new Map(input.evidence.map(o => [o.id, o]))
    // The clock says nothing about a wiki page, because its exact revision is checked on every read.
    // Findings of external records stay as suggestions too, and the model says that they need another read.
    var aged = new Map()
    input = Object.assign({}, input, { claims: input.claims.map(function(c) {
      if (c.state !== "stale" || c.reason !== "recheck_required" || !c.runId || !c.kind) return c
      var current = c.evidence.length && c.evidence.every(id => evidence.has(id) && evidence.get(id).passage)
      if (!current && !c.endpointTypes) return c
      if (!current) aged.set(c.runId, (aged.get(c.runId) || 0) + 1)
      return Object.assign({}, c, { state: "candidate", aged: !current || __ })
    }) })
    aged.forEach((count, run) => issues.push({ kind: "recheck_needed", items: [],
      detail: count + (count === 1 ? " finding" : " findings") + " of run " + run + " came from records that were not read again in time. Refresh the run.", refs: [] }))

    // A rejection or replacement retires the original on its own page, including structural copies.
    input.claims.forEach(function(c) {
      if (c.added || c.state !== "suppressed" && !c.original) return
      var o = evidence.get(c.evidence && c.evidence[0])
      if (!o || !o.page || c.source !== pageSources.get(o.page)) return
      var original = c.original || c
      var classLink = original.predicate === "subClassOf"
      var subject = o.subjectLabel || original.subject
      var object = o.objectLabel || original.object
      var left = classLink ? classKey(subject) : facts.nameKey(subject)
      var right = classLink || original.predicate === "type" ? classKey(object) : facts.nameKey(object)
      blocked.add(JSON.stringify([o.page, left, original.predicate, right]))
      // The heading reader also sees subtype declarations as definitions. Suppress only their passages.
      if (classLink || original.predicate === "type") {
        var key = JSON.stringify([o.page, facts.nameKey(subject)])
        if (!blockedDefinitions.has(key)) blockedDefinitions.set(key, [])
        c.evidence.forEach(function(id) {
          var row = evidence.get(id)
          if (row && row.page === o.page && row.passage) blockedDefinitions.get(key).push(row.passage)
        })
      }
    })

    // Independent declarations, including a manual replacement, retain their own provenance.
    function retired(ref, left, predicate, right) {
      return blocked.size && ref && ref.page && blocked.has(JSON.stringify([ref.page, left, predicate, right]))
    }

    // Keep Discovery origins distinct while exposing the page behind a wiki statement.
    function claimRef(c) {
      var o = evidence.get(c.evidence && c.evidence[0]) || {}
      var ref = { claim: c.id, state: c.aged ? "stale" : c.state }
      if (c.state === "manual") {
        ref.source = "manual"
        ref.origin = "manual"
        return ref
      } else if (c.runId) {
        ref.run = c.runId
        ref.source = c.wikiPage && o.page ? o.page : c.domain + "/" + c.source
        ref.origin = "discovery"
        if (c.wikiPage) ref.page = o.page
      } else {
        ref.page = o.page
        ref.source = o.page || c.source
        ref.origin = "wiki"
      }
      // Reacquiring a page through several runs adds provenance, not witnesses.
      if (c.discovery) ref.runs = Array.from(new Set(c.discovery.map(origin => origin.runId))).sort()
      if (o.passage) {
        ref.start = o.passage.charStart
        ref.end = o.passage.charEnd
      }
      return ref
    }

    // Register documents first. They own members and anchor links between pages.
    var unclear = new Map()
    var joined = new Set()
    var categories = new Map()
    var sources = new Map()
    var pages = input.pages.slice().sort((a, b) => a.path < b.path ? -1 : 1)
    pages.forEach(function(page) {
      var doc = page.facts.doc
      var ref = { page: page.path, source: page.path, origin: "wiki", start: 0, end: 0 }
      // Prefer the original filename when the converter derived the title from it.
      if (doc.s && facts.classKey(doc.s.replace(/\.[a-z0-9]+$/i, "")) === facts.classKey(doc.t)) doc = Object.assign({}, doc, { t: doc.s })
      if (doc.s) sources.set(doc.s, page.path)
      var item = { id: identify("document", doc.t, [page.path]), key: "@" + page.path, name: doc.t,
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

    // Page types describe documents. A vocabulary cannot rename or reuse them.
    ;["wiki page"].concat(Array.from(categories.keys())).forEach(function(name) {
      var key = facts.classKey(name)
      aliases.delete(key)
      borrowed.forEach(form => aliases.get(form) === key && aliases.delete(form))
    })
    vocabulary = vocabulary.filter(c => facts.classKey(c.name) !== "wiki page" && !categories.has(facts.classKey(c.name)))
    // Terms that some page explains as a general idea.
    var general = new Set()
    var foundation
    if (inherited) {
      foundation = importer(primary)
      foundation.classes()
    }
    vocabulary.forEach(function(c) {
      var ref = { source: "Reviewed vocabulary", quote: c.definition || c.name }
      var item = classFor(c.name, "manual")
      if (!item.layer) item.preferred = c.name
      item.refs.push(ref)
      c.labels.forEach(name => item.labels.set(name, item.labels.get(name) || 0))
      if (c.definition) define(item, c.definition, ref)
    })
    vocabulary.forEach(function(c) {
      c.parents.forEach(function(name) {
        var parent = classes.get(classKey(name))
        if (parent) subclass(classes.get(classKey(c.name)), parent, "manual", { source: "Reviewed vocabulary", quote: c.name + " is a kind of " + name }, "vocabulary")
      })
    })

    // Load the primary file before any page. Its uncertain, unclassed and owned entries wait, because pages identify those better.
    if (inherited) {
      foundation.anchor()
      input.claims.forEach(declareClass)
    } else if (primary) {
      input.claims.filter(c => c.state === "manual").forEach(declareClass)
      foundation = importer(primary)
      foundation.classes()
      foundation.anchor()
      input.claims.filter(c => c.state !== "manual").forEach(declareClass)
    } else input.claims.forEach(declareClass)

    // Read explicit hierarchies before resolving names, so compatibility can use them.
    function declareClass(c) {
      if (!["documented", "manual"].includes(c.state)) return
      var ref = claimRef(c)
      if (c.predicate === "subClassOf") {
        subclass(classFor(c.subject, c.state, ref), classFor(c.object, c.state, ref), c.state, ref, "declaration")
      } else if (c.predicate === "declaredAs" && c.object === "class") classFor(c.subject, c.state, ref)
      else if (c.predicate === "disjointWith" && c.state === "manual") {
        classFor(c.subject, c.state, ref)
        classFor(c.object, c.state, ref)
      }
    }

    var untyped = []
    var links = []
    var concepts = []
    var pointers = []
    var holdings = []
    var activities = []
    var spoken = []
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
        if (row.s === "definition" && blockedDefinitions.size) {
          var passages = blockedDefinitions.get(JSON.stringify([page.path, facts.nameKey(row.n)]))
          if (passages && passages.some(p => p.charStart < row.b && row.a < p.charEnd)) return
        }
        if (row.g) {
          concepts.push({ row: row, ref: ref, project: project, status: row.q || row.c ? "candidate" : "structural" })
          return
        }
        if (!row.c) {
          untyped.push({ row: row, ref: ref, project: project, doc: doc })
          return
        }
        var cls = classKey(row.c)
        if (retired(ref, facts.nameKey(row.n), "type", cls)) return
        // Records and declarations without a named owner belong to their document.
        var owned = row.o === ""
        var status = row.q ? "candidate" : "structural"
        var owner = row.o ? (row.s === "schema" ? page.path + "#" : "") + facts.nameKey(row.o) : owned ? page.path : __
        var item = individual(row.n, row.c, { owner: owner, ownerLabel: row.o || (owned ? doc.name : __), project: project,
          datatype: row.p.datatype, fallback: row.p.default, status: status, ref: ref,
          props: row.p, definition: row.d, table: row.s === "table" ? page.path + "#" + row.headerStart : __ })
        typeOf(item, row.c, status, ref)
        if (["pt", "es", "fr"].includes(page.facts.lang) && cls === facts.classKey(row.c)) classes.get(cls).headFirst = true
        item.document = item.document || doc
        enrich(item, row, ref)
        if (row.r || row.d) pointers.push({ item: item, row: row, ref: ref, doc: doc, project: project })
        if (owner) links.push({ item: item, row: row, ref: ref, doc: doc, scoped: owner !== page.path })
      })
      page.facts.relations.forEach(row => (row.said ? spoken : row.things ? holdings : row.job ? activities : links).push({ relation: row, ref: refOf(row), doc: doc, project: project }))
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
      var binding = doc && bindingFor(pageSources.get(doc.path), name)
      if (binding) return bucket.find(i => boundTo(i, binding))
      if (bucket.length === 1) return bucket[0]
      if (doc && bucket.length) {
        var local = bucket.filter(i => i.document === doc)
        if (local.length === 1) return local[0]
      }
      if (bucket.length) return
      var label = meaning(name, doc ? doc.path : "")
      return classes.get(classKey(label)) || classes.get(classKey(label).replace(/\S+$/, w => facts.singular(w)))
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

    // Cross-source relations bind the object in its destination namespace.
    function endpointScope(c, side) {
      if (side && c.targetSource) {
        var domain = c.targetDomain || c.domain
        if (domain === "wiki" && c.targetSource.startsWith("page:")) return c.targetSource
        return domain + "/" + c.targetSource
      }
      return c.runId && !c.wikiPage ? c.domain + "/" + c.source : c.source
    }

    // A reviewed statement refers to the entry its cited page declares, or the only one that page can mean.
    function cited(bound) {
      var doc = documents.get(bound.page)
      if (!doc) return
      var bucket = buckets.get(facts.nameKey(bound.label)) || []
      var local = bucket.filter(i => !i.owner && i.sources.has(bound.page))
      if (local.length) return local.length === 1 ? local[0] : __
      var found = resolve(bound.label, doc)
      if (found && found.classes && !found.owner) return found
    }

    // Reuse the same source-local endpoint even when several names share a normalized key.
    var resolved = new Map()
    function endpoint(c, label, side, status, ref) {
      var key = facts.nameKey(label)
      var bucket = buckets.get(key) || []
      var scope = endpointScope(c, side)
      var bound = c.bind && c.bind[side ? "object" : "subject"]
      var local = JSON.stringify(bound ? [scope, label, bound.page] : [scope, label])
      var chosen = bound && !resolved.has(local) && cited(bound)
      if (chosen) resolved.set(local, chosen)
      var binding = bindingFor(scope, label)
      var existing = resolved.get(local)
      var known = declared.get(local)
      var matches = existing ? [existing] : bucket.filter(function(i) {
        if (i.owner) return false
        if (binding) return boundTo(i, binding)
        if (i.name !== label) return false
        // An external declaration needs an explicit matching type to join an agreed page identity.
        if (i.binding) return merged.has(i.binding) && c.runId && !c.wikiPage && known &&
          Array.from(known).some(cls => i.classes.has(cls))
        if (ref.page && pageSources.get(ref.page) === scope && i.sources.has(ref.page)) return true
        if (known) return Array.from(known).some(k => Array.from(i.classes.keys()).some(j => alike(j, k)))
        return distinctive(label)
      })
      var identity = ["endpoint", key, binding || scope, label]
      if (primary && !matches.length && known && !listed.has(nextIdentifier("instance", label, identity))) {
        matches = [primaryFit(bucket, Array.from(known), binding, __, ref)].filter(isDef)
      }
      if (primary && matches.length > 1) {
        // An equal name in the file must not hide the entry that this page describes.
        var described = matches.filter(i => ref.page && i.sources.has(ref.page))
        if (described.length === 1) matches = described
      }
      if (primary && !matches.length) matches = [reclaim(nextIdentifier("instance", label, identity), { binding: binding, project: scope })].filter(isDef)
      if (matches.length === 1) {
        if (matches[0].basis && ref.page) joined.add(matches[0])
        cite(matches[0], ref)
        matches[0].status = stronger(matches[0].status, status)
        resolved.set(local, matches[0])
        return matches[0]
      }
      var item = { key: key, name: label, binding: binding, project: scope, member: false, classes: new Map(), labels: new Set(),
        definitions: [], props: new Map(), status: status, sources: new Set(), origins: new Set(), refs: [], count: 0 }
      item.id = identify("instance", label, identity)
      cite(item, ref)
      // A wiki-wide decision names no page. Leave the choice between equal names to a reviewer.
      var rivals = bucket.filter(i => !i.owner)
      if (c.state === "manual" && c.source === "manual:wiki" && rivals.length) {
        issues.push({ kind: "unresolved_endpoint", items: [item.id].concat(rivals.map(i => i.id)), detail: label + " in \"" + c.subject + " " +
          c.predicate + " " + c.object + "\" could mean " + (rivals.length === 1 ? "an entry" : rivals.length + " entries") +
          " with the same name. Reject it and add it again with a page.", refs: [ref] })
      }
      if (side && c.targetSource) item.sources.add(scope)
      if (!buckets.has(key)) buckets.set(key, bucket)
      bucket.push(item)
      individuals.push(item)
      resolved.set(local, item)
      return item
    }

    // Index declared classes by scope before any endpoint is bound.
    var declared = new Map()
    var accepted = input.claims.filter(c => ["documented", "manual"].includes(c.state))
    accepted.forEach(function(c) {
      if (c.predicate !== "type") return
      var key = JSON.stringify([endpointScope(c, 0), c.subjectLabel || c.subject])
      if (!declared.has(key)) declared.set(key, new Set())
      declared.get(key).add(classKey(c.object))
    })
    // Resolve local types before consulting independent, typed Discovery sources.
    function order(c) {
      return (c.predicate === "type" ? 0 : 2) + (c.runId && !c.wikiPage ? 1 : 0)
    }

    accepted.sort((a, b) => order(a) - order(b) || (a.id < b.id ? -1 : 1))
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
      // Reviewed rules stay rules. They never add an inverse, symmetric or transitive relation.
      if (c.state === "manual" && ["inverseOf", "characteristic"].includes(c.predicate)) {
        propertyFor(c.subject, "object", c.state)
        if (c.predicate === "inverseOf") propertyFor(c.object, "object", c.state)
        axioms.push({ kind: c.predicate, property: c.subject, value: c.object, status: c.state, refs: [ref] })
        return
      }
      if (c.state === "manual" && c.predicate === "disjointWith") {
        axioms.push({ kind: c.predicate, subject: classes.get(classKey(c.subject)).id, label: classKey(c.subject), value: classKey(c.object),
          status: c.state, refs: [ref] })
        return
      }
      if (["maxCardinality", "domainClass", "rangeClass"].includes(c.predicate)) {
        axioms.push({ kind: c.predicate, property: c.subject, value: c.predicate !== "maxCardinality" && aliases.get(facts.classKey(c.object)) || c.object, status: c.state, refs: [ref],
          violations: (c.violations || []).length })
        return
      }
      if (c.predicate === "aliasOf") {
        var canonical = endpoint(c, c.object, 1, c.state, ref)
        canonical.labels.add(c.subject)
        return
      }
      var subject = endpoint(c, c.subjectLabel || c.subject, 0, c.state, ref)
      if (c.predicate === "type") typeOf(subject, classKey(c.object), c.state, ref)
      else if (literals[c.predicate]) assign(subject, literals[c.predicate], c.objectLabel || c.object, ref)
      else relate(subject, c.predicate, endpoint(c, c.objectLabel || c.object, 1, c.state, ref), c.state, ref)
    })

    // Wait for explicit declarations before attaching definitions with no recognized class.
    untyped.forEach(function(entry) {
      var name = entry.row.n
      var local = resolved.get(JSON.stringify([pageSources.get(entry.ref.page), name]))
      var bucket = local ? [local] : mentionable(name).filter(i => !i.binding && (i.basis || i.project === entry.project))
      if (bucket.length !== 1) {
        counts.untyped++
        return
      }
      cite(bucket[0], entry.ref)
      enrich(bucket[0], entry.row, entry.ref)
    })

    // Names in relation columns that match no entry.
    var partial = []

    // Add an entry that a statement names together with its kind. A reviewer still has to accept it.
    function introduced(name, label, entry) {
      var item = individual(name, label, { status: "candidate", ref: entry.ref, project: facts.properName(name) ? "" : entry.project })
      if (!item.classes.size) typeOf(item, classKey(label), "candidate", entry.ref)
      item.document = item.document || entry.doc
      return item
    }

    // Prefer an entry of the same page, then of the same project. Several matches stay unlinked.
    function nearest(items, entry) {
      var local = items.filter(i => i.document === entry.doc)
      if (!local.length) local = items.filter(i => i.project === entry.project)
      if (!local.length) local = items
      if (local.length === 1) return local[0]
    }

    // A table cell links two entries when its value is a known entry of the class its column names.
    // A relation column names no class, so its value must be a described entry that is not a parameter.
    pointers.forEach(function(entry) {
      ;(entry.row.r || []).forEach(function(cell) {
        var cls = cell[2] && classKey(cell[2])
        var binding = bindingFor(pageSources.get(entry.doc.path), cell[1])
        var fits = i => cls ? Array.from(i.classes.keys()).filter(c => alike(c, cls)) : Array.from(i.classes.keys())
        var found = nearest((buckets.get(facts.nameKey(cell[1])) || []).filter(i => i !== entry.item && !i.owner && (cls || !i.member) &&
          fits(i).length && (!binding || boundTo(i, binding))), entry)
        // A column that names other rows can name one that has no row of its own. It is the same kind of thing.
        if (!found && cell[3] && !(buckets.get(facts.nameKey(cell[1])) || []).length && facts.properName(cell[1])) {
          found = introduced(cell[1], Array.from(entry.item.classes.keys())[0], entry)
        }
        if (!found) {
          if (!cls) partial.push({ name: cell[1], ref: entry.ref })
          return
        }
        var firm = !entry.row.q && fits(found).some(c => found.classes.get(c) !== "candidate")
        relate(entry.item, cell[0], found, firm ? "structural" : "candidate", entry.ref)
      })

      // A definition can name another entry. The sentence proves the mention but not what it means.
      new Set((entry.row.d || "").match(/[\w$][\w.$\/-]*[\w$]/g) || []).forEach(function(name) {
        if (!distinctive(name)) return
        var bucket = mentionable(name)
        if (bucket.length !== 1 || bucket[0] === entry.item || bucket[0].member && bucket[0].project !== entry.project) return
        relate(entry.item, "mentions", bucket[0], "structural", entry.ref)
      })
    })

    // Find the one described entry a sentence names. "Checkout service" can also mean the service Checkout.
    function mentioned(name, entry) {
      var fits = (label, cls) => (buckets.get(facts.nameKey(label)) || []).filter(i => !i.owner && !i.member && i.classes.size &&
        (!cls || Array.from(i.classes.keys()).some(c => alike(c, classKey(cls)))))
      var words = name.split(" ")
      var whole = fits(name)
      if (whole.length || words.length < 2) return nearest(whole, entry)
      var last = words[words.length - 1]
      var found = nearest(fits(words.slice(0, -1).join(" "), facts.className(last, true) || last), entry)
      return found || nearest(fits(words.slice(1).join(" "), words[0]), entry)
    }

    // A sentence about a job links it to known entries. It can introduce a job by its identifier, but only
    // when no entry has that name and the sentence says what the job works on. A second pass finds jobs
    // that another sentence introduced.
    var jobs = /(?:^| )(?:job|cronjob|script|task|worker|pipeline|workflow|process|batch)$/
    ;[1, 2].forEach(function() {
      activities.forEach(function(entry) {
        var row = entry.relation
        var goals = row.to.map(n => mentioned(n, entry)).filter(i => i && !(entry.done || []).includes(i))
        if (!goals.length) return
        var job = mentioned(row.k ? row.job + " " + row.k : row.job, entry)
        if (!job && row.x && !(buckets.get(facts.nameKey(row.job)) || []).length && !retired(entry.ref, facts.nameKey(row.job), "type", classKey(row.k))) {
          job = individual(row.job, row.k, { status: "candidate", ref: entry.ref, project: entry.project })
          typeOf(job, row.k, "candidate", entry.ref)
          job.document = job.document || entry.doc
        }
        if (!job || !Array.from(job.classes.keys()).some(c => jobs.test(c))) return
        cite(job, entry.ref)
        goals.forEach(to => relate(job, row.p, to, "candidate", entry.ref))
        entry.done = (entry.done || []).concat(goals)
      })
    })

    // A sentence suggests an owner when both names are known entries. A reviewer decides whether it still holds.
    var keepers = /(?:^| )(?:team|squad|crew|group|guild|tribe|unit|department|division|office|organi[sz]ation|company|person|owner|maintainer|engineer|lead|contact|member|role|partner|vendor|supplier)$/
    holdings.forEach(function(entry) {
      var row = entry.relation
      var found = { things: row.things.map(n => mentioned(n, entry)), owners: row.owners.map(n => mentioned(n, entry)) }
      // An unknown name before the verb can mean the sentence says something else.
      if (found[row.whole].some(i => !i)) return
      found.owners.forEach(function(owner) {
        if (!owner || row.soft && !Array.from(owner.classes.keys()).some(c => keepers.test(c))) return
        found.things.forEach(thing => relate(thing, row.p, owner, "candidate", entry.ref))
      })
    })

    // A sentence or an indented entry relates two things only when both are already known.
    spoken.forEach(function(entry) {
      var row = entry.relation
      var from = row.from.map(n => mentioned(n, entry))
      var to = row.to.map(n => mentioned(n, entry))
      if (from.some(i => !i) || to.some(i => !i)) return
      from.forEach(a => to.forEach(b => relate(a, row.said, b, "candidate", entry.ref)))
    })

    // Say which entries a shortened name could mean. Only a person can confirm it.
    var asked = new Set()
    partial.forEach(function(entry) {
      var key = facts.nameKey(entry.name)
      if (asked.has(key) || key.includes(" ")) return
      asked.add(key)
      var fits = individuals.filter(i => !i.owner && !i.member && facts.properName(i.name) && i.key.startsWith(key + " "))
      if (fits.length) issues.push({ kind: "possible_same_entry", items: fits.slice(0, maxRefs).map(i => i.id), detail: entry.name + " could be " +
        sample(fits) + ". Add an aliasOf statement to confirm.", refs: [entry.ref] })
    })

    // A definition of a general term suggests a parent class for review. Add it only now,
    // so a suggestion never decides whether two entries with one name are the same thing.
    concepts.forEach(function(entry) {
      var row = entry.row
      if (!row.c && !classes.has(classKey(row.n))) {
        // A glossary can also explain one known entry, such as a parameter.
        var known = mentionable(row.n).filter(i => i.basis || i.project === entry.project)
        if (known.length === 1) {
          cite(known[0], entry.ref)
          enrich(known[0], row, entry.ref)
          return
        }
      }
      var term = classFor(row.n, entry.status, entry.ref)
      if (row.c && !subclass(term, classFor(row.c, "candidate", entry.ref), "candidate", entry.ref, "definition")) return
      if (row.d) define(term, row.d, entry.ref)
      general.add(term.key)
      if (row.c) general.add(classKey(row.c))
    })

    // Bind one end of a finding whose run named its type. A known entry with that name comes first.
    function expected(c, label, side, entry) {
      label = renamed.get(facts.nameKey(label)) || label
      var type = c.endpointTypes[side]
      // "Platform team" and "Platform" are one name when the type is team.
      var words = label.split(" ")
      // The run can also leave the type word out of a name that the pages write with it.
      var whole = facts.nameKey(label + " " + type)
      if (!buckets.has(facts.nameKey(label)) && (buckets.get(whole) || []).some(i => !i.owner && !i.member)) {
        label = buckets.get(whole)[0].name
        words = label.split(" ")
      }
      var bare = words.length > 1 && classKey(words[words.length - 1]) === classKey(type) ? words.slice(0, -1).join(" ") : label
      if (!facts.validName(bare)) return
      var cls = classKey(type)
      var bucket = [label, bare].map(name => (buckets.get(facts.nameKey(name)) || []).filter(i => !i.owner && !i.member)).find(rows => rows.length) || []
      var fits = bucket.filter(i => Array.from(i.classes.keys()).some(k => k === facts.weakClass || alike(k, cls)))
      // One proper name is one thing here, even when a page calls it by its role.
      if (!fits.length && bucket.length === 1 && facts.properName(bare)) fits = bucket
      // "Retention Policy" is a full name. "Platform team" only adds what Platform is.
      if (!fits.length) return introduced(facts.properName(label) ? label : bare, type, entry)
      var found = nearest(fits, entry)
      if (found && found.classes.has(facts.weakClass)) typeOf(found, cls, "candidate", entry.ref)
      return found
    }

    // Place a name that a run classified. What is already known about the name decides whether it is a thing or a kind.
    function classified(c, entry) {
      var kind = label => facts.className(label, false) || label.trim().toLowerCase()
      var label = renamed.get(facts.nameKey(c.subjectLabel || c.subject)) || c.subjectLabel || c.subject
      var things = (buckets.get(facts.nameKey(label)) || []).filter(i => !i.owner && !i.member)
      var own = classes.get(classKey(label)) || classes.get(classKey(kind(label)))
      var parent = classFor(kind(c.objectLabel || c.object), "candidate", entry.ref)
      // "Hypertension is a disease" is about the entry Hypertension, even when the run calls it a subclass.
      var general = c.predicate === "subClassOf" ? !things.length || own && !!own.members.size : !things.length && !!own
      if (general) {
        var child = own || classFor(kind(label), "candidate", entry.ref)
        if (!subclass(child, parent, "candidate", entry.ref, "prose")) omitCandidate("excludedHierarchy")
        return
      }
      if (!facts.validName(label)) return omitCandidate("unresolvedEndpoint")
      var thing = things.length === 1 ? things[0] : things.length ? nearest(things, entry) : introduced(label, parent.key, entry)
      if (!thing) return omitCandidate("unresolvedEndpoint")
      if (retired(entry.ref, thing.key, "type", parent.key)) return omitCandidate("retired")
      if (thing.classes.has(parent.key)) return omitCandidate("alreadyRepresented")
      typeOf(thing, parent.key, "candidate", entry.ref)
    }

    // A tentative claim can reuse its own endpoint even if other sources use the same label.
    function tentative(c, label, side, doc) {
      var local = JSON.stringify([endpointScope(c, side), label])
      return resolved.get(local) || resolve(label, doc)
    }

    // Tentative statements enter only when both ends are already known. Fragments stay out.
    // A run can read that two names mean one thing. The other name then leads to the same entry.
    // Two entries that already exist are never joined by a suggestion, and neither is a name with two meanings.
    var renamed = new Map()
    var contested = new Set()
    input.claims.filter(c => c.state === "candidate" && c.predicate === "aliasOf" && c.endpointTypes && c.kind !== "hypothesis").forEach(function(c) {
      var names = [c.subjectLabel, c.objectLabel]
      var rows = names.map(name => (buckets.get(facts.nameKey(name)) || []).filter(i => !i.owner && !i.member))
      if (!names.every(name => facts.validName(name) && !classes.has(classKey(name)))) return
      if (rows[0].length && rows[1].length) {
        if (rows[0][0] !== rows[1][0]) issues.push({ kind: "possible_same_entry", items: [rows[0][0].id, rows[1][0].id],
          detail: names[0] + " could be " + names[1] + ". Add an aliasOf statement to confirm.", refs: [claimRef(c)] })
        return
      }
      if (rows[0].length) names.reverse()
      var key = facts.nameKey(names[0])
      if (renamed.has(key) && facts.nameKey(renamed.get(key)) !== facts.nameKey(names[1])) contested.add(key)
      renamed.set(key, names[1])
    })
    contested.forEach(key => renamed.delete(key))
    // A chain or a circle of names has no clear full name.
    Array.from(renamed.keys()).filter(key => renamed.has(facts.nameKey(renamed.get(key)))).forEach(key => renamed.delete(key))

    // Kinds come after the relations, broader kinds first, so a name is a thing or a kind before it is classified.
    var order = c => !c.endpointTypes || c.endpointTypes[1] !== "class" ? 0 : c.predicate === "subClassOf" ? 1 : 2
    input.claims.slice().sort((a, b) => order(a) - order(b)).forEach(function(c) {
      if (c.state === "disputed") {
        issues.push({ kind: "disputed", detail: c.subject + " " + c.predicate + " " + c.object, reason: c.reason, refs: [claimRef(c)] })
      }
      if (c.state !== "candidate") return
      if (c.predicate === "aliasOf" && c.endpointTypes) return
      var ref = claimRef(c)
      var doc = documents.get(ref.page)
      if (order(c)) {
        if (c.kind !== "hypothesis") classified(c, { ref: ref, doc: doc, project: "" })
        return
      }
      var subject = tentative(c, c.subjectLabel || c.subject, 0, doc)
      var object = c.predicate === "type" ? classes.get(classKey(c.objectLabel || c.object)) : tentative(c, c.objectLabel || c.object, 1, doc)
      // The goal of the run named the type of each end, so a new name can enter as a suggestion.
      if (c.endpointTypes && c.kind !== "hypothesis") {
        var entry = { ref: ref, doc: doc, project: "" }
        if (!subject || !subject.classes || !subject.classes.size) subject = expected(c, c.subjectLabel || c.subject, 0, entry)
        if (!object || !object.classes || !object.classes.size) object = expected(c, c.objectLabel || c.object, 1, entry)
      }
      if (!subject || !object || literals[c.predicate] || c.predicate.startsWith("has") && !c.endpointTypes) {
        counts.unanchored++
        omitCandidate(literals[c.predicate] || c.predicate.startsWith("has") ? "propertyFragment" : "unresolvedEndpoint")
        return
      }
      if (c.predicate === "type") {
        if (subject.classes && !retired(ref, subject.key, "type", object.key)) {
          if (!subject.classes.has(object.key)) typeOf(subject, object.key, "candidate", ref)
          else omitCandidate("alreadyRepresented")
        } else omitCandidate(subject.classes ? "retired" : "invalidEndpointKind")
      } else if (c.predicate === "subClassOf") {
        if (!subject.members || !object.members) omitCandidate("invalidEndpointKind")
        else if (!subclass(subject, object, "candidate", ref, "prose")) omitCandidate("excludedHierarchy")
      } else if (subject === object) omitCandidate("sameEndpoint")
      else if (retired(ref, subject.key, c.predicate, object.key)) omitCandidate("retired")
      else relate(subject, c.predicate, object, "candidate", ref)
    })

    input.claims.filter(c => c.state === "candidate" && c.predicate === "aliasOf" && c.endpointTypes).forEach(function(c) {
      var pair = [c.subjectLabel, c.objectLabel].find(name => renamed.has(facts.nameKey(name)))
      var full = pair && (buckets.get(facts.nameKey(renamed.get(facts.nameKey(pair)))) || []).filter(i => !i.owner && !i.member)
      if (!full || full.length !== 1) return omitCandidate("unresolvedEndpoint")
      full[0].labels.add(pair)
      cite(full[0], claimRef(c))
    })

    // Keep diagnostic totals separate from the graph and its evidence.
    function omitCandidate(reason) {
      counts.candidateOmissions[reason] = (counts.candidateOmissions[reason] || 0) + 1
    }

    // Connect pages through resolved links and unambiguous mentions of known things.
    pages.forEach(function(page) {
      var doc = documents.get(page.path)
      page.facts.links.forEach(function(link) {
        relate(doc, "references", documents.get(link[0]), "structural",
          { page: page.path, source: page.path, origin: "wiki", start: link[1], end: link[2] })
      })
      ;(page.facts.names || []).forEach(function(name) {
        var fits = (buckets.get(facts.nameKey(name[0])) || []).filter(i => !i.owner && !i.member && i.classes.size)
        if (fits.length !== 1 || fits[0].sources.has(page.path)) return
        relate(doc, "mentions", fits[0], "structural",
          { page: page.path, source: page.path, origin: "wiki", start: name[1], end: name[1] + name[0].length })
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

    // Other files come last, so they can add to the wiki's own entries but never change how pages are read.
    if (foundation) foundation.complete()
    var imports = (input.imports || []).map(function(source) {
      if (source === primary) return foundation.report
      var file = importer(source)
      file.classes()
      file.complete()
      return file.report
    })
    if (foundation) {
      foundation.report.joined = Array.from(joined).map(i => i.name).sort()
      foundation.report.folded = Array.from(folded).filter(form => aliases.has(form)).sort().map(form => ({ label: form, class: labelOf(classes.get(aliases.get(form))) }))
    }

    hierarchy()
    conceptual()
    derive()
    validate()
    return finish()

    // Read one reviewed file. An entry joins an existing one by identifier, or by name and class when only one fits.
    function importer(source) {
      var first = source === primary
      var fileRef = { source: "Import: " + source.note, origin: "import", import: source.id,
        quote: "Imported " + (source.format === "json" ? "JSON" : "Turtle") + " · " + source.note + " · " + source.author }
      var layerRefs = new Map()
      var contested = new Set()
      var report = { id: source.id, joined: [], skipped: 0 }
      var state = row => row.weak ? "candidate" : "imported"
      var nodes = new Map()
      var overruled = first ? rejections() : new Map()
      if (first) Object.assign(report, { authority: "primary", overruled: [] })

      // Cite the layer that stated a row, or the file as a whole.
      function refOf(row) {
        if (!row.layer) return fileRef
        var name = row.layer.name + " " + row.layer.version
        if (!layerRefs.has(name)) layerRefs.set(name, { source: "Ontology: " + name, origin: "import", import: "layer:" + row.layer.name + "@" + row.layer.version, quote: "Inherited from " + name })
        return layerRefs.get(name)
      }

      function mark(target, row) {
        target.authority = "primary"
        if (row.layer) target.layer = row.layer
        if (row.exception) target.exception = row.exception
      }

      // Keep the identifier of the file, so the same entry is recognized in a later import.
      function claimId(item, id) {
        if (identifiers.has(id)) return
        identifiers.add(id)
        item.id = id
      }

      function describe(item, row) {
        cite(item, refOf(row))
        item.status = stronger(item.status, state(row))
        row.definitions.forEach(value => define(item, value, refOf(row)))
        if (first && !row.weak) mark(item, row)
      }

      // A reviewer's rejection or correction on any page also applies to the same statement in the primary file.
      function rejections() {
        var out = new Map()
        input.claims.forEach(function(c) {
          if (c.added || c.state !== "suppressed" && !c.original) return
          var o = evidence.get(c.evidence && c.evidence[0]) || {}
          var old = c.original || c
          var parent = old.predicate === "subClassOf"
          var subject = o.subjectLabel || old.subject
          var object = o.objectLabel || old.object
          var key = JSON.stringify([parent ? classKey(subject) : facts.nameKey(subject), old.predicate,
            parent || old.predicate === "type" ? classKey(object) : facts.nameKey(object)])
          out.set(key, c.state === "manual" && c.predicate === "type" && old.predicate === "type" ? c : null)
        })
        return out
      }

      function rejected(left, predicate, right, label, row) {
        if (!overruled.has(JSON.stringify([left, predicate, right]))) return false
        // An inherited statement stays until the wiki records an exception. The edit is reported once.
        if (row.layer) {
          if (!contested.has(label)) exception("An edit changes \"" + label + "\"", row, row.ref && JSON.parse(row.ref))
          contested.add(label)
          return false
        }
        if (!report.overruled.includes(label)) report.overruled.push(label)
        return true
      }

      function readClasses() {
        var ids = new Map(Array.from(classes.values()).map(item => [item.id, item]))
        var claimed = new Set()
        source.content.classes.forEach(function(row) {
          var key = classKey(row.name)
          var item = ids.get(row.id) || classes.get(key)
          if (row.known) {
            if (item) nodes.set(row.id, item)
            return
          }
          // Page types describe this wiki's own documents.
          if (key === "wiki page" || categories.has(key)) {
            report.skipped++
            return
          }
          if (!item) {
            item = classFor(row.name, state(row), refOf(row))
            identifiers.delete(item.id)
            claimId(item, row.id)
            claimed.add(item)
            if (row.concept) general.add(item.key)
          } else {
            describe(item, row)
            if (!item.labels.has(row.name)) item.labels.set(row.name, 0)
          }
          if (first && !row.weak) {
            // The file names its classes, even where a manual edit already mentioned one.
            if (!claimed.has(item) && !identifiers.has(row.id)) {
              identifiers.delete(item.id)
              claimId(item, row.id)
            }
            claimed.add(item)
            mark(item, row)
            if (row.shared) item.shared = row.shared
            item.declared = item.declared || !row.concept
            if (!item.preferred) item.preferred = row.name
          }
          row.definitions.forEach(value => define(item, value, refOf(row)))
          row.labels.forEach(name => item.labels.set(name, item.labels.get(name) || 0))
          nodes.set(row.id, item)
        })
        source.content.classes.forEach(function(row) {
          ;(row.parents || []).forEach(function(link) {
            var child = nodes.get(row.id)
            var parent = nodes.get(link.id)
            if (!child || !parent || first && rejected(child.key, "subClassOf", parent.key, row.name + " subClassOf " + labelOf(parent), { id: child.id, layer: link.layer, ref: link.ref })) return
            if (subclass(child, parent, state(link), refOf(link), "import") && first && !link.weak) mark(parents.get(child.key).get(parent.key), link)
          })
        })
      }

      function create(row) {
        var key = facts.nameKey(row.name)
        var item = { key: key, name: row.name, project: "", member: false, classes: new Map(), labels: new Set(), definitions: [], props: new Map(),
          status: state(row), sources: new Set(), origins: new Set(), refs: [], count: 0 }
        claimId(item, row.id)
        if (!item.id) item.id = identify("instance", row.name, ["import", source.id, row.id])
        if (!buckets.has(key)) buckets.set(key, [])
        buckets.get(key).push(item)
        individuals.push(item)
        return item
      }

      // Add what one row says to the entry it belongs to.
      function fill(item, row, links) {
        describe(item, row)
        row.labels.concat(row.name).forEach(name => name !== item.name && item.labels.add(name))
        links.forEach(function(link) {
          var group = nodes.get(link.id)
          if (!group) return
          var status = state(link)
          item.classes.set(group.key, item.classes.has(group.key) ? stronger(item.classes.get(group.key), status) : status)
          group.members.add(item.id)
          if (facts.isMember(group.key)) item.member = true
        })
        Object.keys(row.properties).forEach(name => row.properties[name].forEach(value => assign(item, name, value, refOf(row))))
        if (row.values && !item.values) item.values = { list: row.values, refs: [refOf(row)] }
        if (first && !row.weak) item.stated = { properties: row.properties, values: row.values }
        nodes.set(row.id, item)
      }

      // Class links that no reviewer rejected.
      function linksOf(row) {
        return !first ? row.classes : row.classes.filter(function(link) {
          var group = nodes.get(link.id)
          return group && !rejected(facts.nameKey(row.name), "type", group.key, row.name + " type " + labelOf(group), { id: row.id, layer: link.layer, ref: link.ref })
        })
      }

      // Entries with a certain class can be matched safely, so they are there when the first page is read.
      function anchor() {
        source.content.entries.forEach(function(row) {
          var links = linksOf(row)
          var name = facts.nameKey(row.name)
          var corrections = row.classes.map(link => nodes.get(link.id) && overruled.get(JSON.stringify([name, "type", nodes.get(link.id).key]))).filter(Boolean)
          var firm = links.filter(link => !link.weak).map(link => nodes.get(link.id).key).concat(corrections.map(c => classKey(c.object)))
          if (row.weak || !firm.length || firm.some(facts.isMember)) return
          var item = create(row)
          fill(item, row, links)
          corrections.forEach(c => typeOf(item, c.object, "manual", claimRef(c)))
          item.basis = { classes: firm, datatypes: row.properties.datatype }
          if (item.id === row.id) anchors.set(item.id, item)
        })
      }

      function complete() {
        // From here on, entries match the way they do for any other file.
        anchors.clear()
        var ids = new Map(individuals.concat(Array.from(classes.values())).map(item => [item.id, item]))
        var taken = new Set(nodes.values())
        // Find every match first. Two entries of one file must not collapse into the same existing entry.
        var matches = new Map()
        var uses = new Map()
        var rest = source.content.entries.filter(row => !nodes.has(row.id))
        rest.forEach(function(row) {
          var item = ids.get(row.id)
          if ((!item || item.members) && !row.known) {
            var keys = linksOf(row).map(link => nodes.get(link.id)).filter(Boolean).map(c => c.key)
            var fits = keys.some(facts.isMember) ? [] : (buckets.get(facts.nameKey(row.name)) || []).filter(i => !i.owner && !i.member && !i.binding &&
              !taken.has(i) && Array.from(i.classes.keys()).some(a => keys.some(b => alike(a, b))))
            item = fits.length === 1 ? fits[0] : __
          }
          if (!item || item.members) return
          matches.set(row.id, item)
          uses.set(item, (uses.get(item) || 0) + 1)
        })
        rest.forEach(function(row) {
          var item = matches.get(row.id)
          if (item && item.id !== row.id && uses.get(item) > 1) item = __
          if (row.known) {
            if (item) nodes.set(row.id, item)
            return
          }
          if (item && item.id !== row.id) {
            report.joined.push(item.name)
            if (first) joined.add(item)
          }
          fill(item || create(row), row, linksOf(row))
        })

        // A page can remove an entry after the import. Its links are then left out and counted.
        source.content.relations.forEach(function(row) {
          var from = nodes.get(row.s)
          var to = nodes.get(row.o)
          if (!from || !to) {
            report.skipped++
            return
          }
          if (first && rejected(from.key, row.p, to.key, nameOf(from) + " " + row.p + " " + nameOf(to), { id: from.id, layer: row.layer, ref: row.ref })) return
          var ref = refOf(row)
          relate(from, row.p, to, state(row), ref)
          var link = first && !row.weak && relations.get(sha1(JSON.stringify([from.id, row.p, to.id])))
          if (!link) return
          mark(link, row)
          // Cite the file even when many pages repeat the statement.
          link.refs = [ref].concat(link.refs.filter(r => r.import !== ref.import)).slice(0, maxRefs)
        })
        source.content.rules.forEach(function(row) {
          var classed = ["domainClass", "rangeClass", "disjointWith"].includes(row.kind)
          var value = classed ? classKey(row.value) : row.value
          var subject = row.kind === "disjointWith" ? classKey(row.subject) : row.subject
          if (classed && !classes.has(value) || row.kind === "disjointWith" && !classes.has(subject)) {
            report.skipped++
            return
          }
          var axiom = row.kind === "disjointWith" ? { kind: row.kind, subject: classes.get(subject).id, label: subject } :
            row.kind === "notMapsTo" ? { kind: row.kind, subject: subject } : { kind: row.kind, property: subject }
          var old = axioms.find(a => a.kind === row.kind && a.subject === axiom.subject && a.property === axiom.property &&
            (classed ? classKey(a.value) : a.value) === value)
          if (!old) {
            old = Object.assign(axiom, { value: value, status: "imported", refs: [refOf(row)] })
            axioms.push(old)
          }
          if (first) mark(old, row)
        })
      }

      return { classes: readClasses, anchor: anchor, complete: complete, report: report }
    }

    function nameOf(node) {
      return node.members ? labelOf(node) : node.name
    }

    // Read English compounds from the right: a helper function is a function.
    // Romance compounds start with their noun: a "servidor web" is a servidor.
    function hierarchy() {
      categories.forEach(function(count, label) {
        var item = classFor(label, "structural")
        item.document = true
        subclass(item, documentClass(), "structural", __, "page type")
      })
      documents.forEach(function(doc) {
        var item = doc.category ? classes.get(classKey(doc.category)) : documentClass()
        item.members.add(doc.id)
        item.document = true
      })
      var heads = new Map()
      classes.forEach(function(item) {
        if (item.document || item.headFirst || item.shared) return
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
        if (item.document || item.shared) return
        var words = item.key.split(" ")
        for (var i = 1; i < words.length; i++) {
          var parent = classes.get((item.headFirst ? words.slice(0, -i) : words.slice(i)).join(" "))
          if (!parent || parent.document || vagueHeads.has(parent.key)) continue
          if (!parents.has(item.key) || !parents.get(item.key).size) subclass(item, parent, "derived", __, "compound name")
          break
        }
      })
    }

    // A concept is a general term that no entry belongs to, directly or through a narrower class.
    // It becomes a class as soon as an entry uses it or a person declares it.
    function conceptual() {
      var used = new Set()
      classes.forEach(function(item) {
        var stated = ["manual", "documented"].includes(item.status) || item.status === "imported" && !general.has(item.key) || item.declared
        if (item.members.size || item.document || stated) ancestors([item.key]).forEach(key => used.add(key))
      })
      classes.forEach(function(item) {
        item.concept = general.has(item.key) && !used.has(item.key)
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
      if (node.path) return ancestors([classKey(node.category || "wiki page")])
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
        // Every member has one owner by construction, so that rule says nothing about the wiki.
        if (p.name !== "partOf" && p.pairs.size >= minimumSupport && !fixed("maxCardinality") && Array.from(p.pairs.values()).every(n => n === 1)) {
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
      structure()
      if (primary) disagreements()
      undecided()
      axioms.forEach(function(a) {
        if (a.violations) issues.push({ kind: "constraint_violated", detail: a.property + " " + a.kind + " " + a.value, refs: a.refs })
      })
    }

    // Say where pages and the primary file differ. Both statements stay in the model.
    function disagreements() {
      var plain = value => literalValue(String(value).trim())
      var linked = new Set()
      relations.forEach(function(r) {
        if (Array.from(r.origins).every(origin => origin === "import")) return
        linked.add(r.subject)
        linked.add(r.object)
      })
      var silent = []
      individuals.forEach(function(item) {
        if (!item.stated) return
        var stated = item.stated
        Object.keys(stated.properties).forEach(function(name) {
          // Conflicting types and defaults already have an issue of their own.
          if (["datatype", "default", "mandatory"].includes(name)) return
          var own = new Set(stated.properties[name].map(plain))
          var others = Array.from(item.props.get(name)).filter(([value]) => !own.has(plain(value)))
          if (others.length) issues.push({ kind: "differs_from_import", items: [item.id], detail: item.name + " " + name + ": " + stated.properties[name].join(" / ") +
            " in the " + basisName + ", also " + others.map(row => row[0]).join(" / "), refs: others.slice(0, 4).map(row => row[1][0]) })
        })
        var extra = stated.values && item.values ? item.values.list.filter(v => !stated.values.some(own => plain(own) === plain(v))) : []
        if (extra.length) issues.push({ kind: "differs_from_import", items: [item.id], detail: item.name + " allows " + extra.join(", ") +
          ", which the " + basisName + " does not list", refs: item.values.refs.slice(0, 4) })
        if (!linked.has(item) && Array.from(item.origins).every(origin => origin === "import")) silent.push(item)
      })
      unclear.forEach(function(row) {
        var items = Array.from(row.items)
        issues.push({ kind: "ambiguous_import_match", items: items.slice(0, maxRefs).map(i => i.id), detail: items[0].name + " on a page could mean " + items.length +
          " imported entries, so it stays separate", refs: row.refs })
      })
      if (silent.length) issues.push({ kind: "unmentioned_import", items: silent.slice(0, maxRefs).map(i => i.id),
        detail: silent.length + (silent.length === 1 ? " imported entry appears" : " imported entries appear") + " on no page: " + sample(silent), refs: silent[0].refs.slice(0, 1) })

      // Check the file's own limits against what pages state.
      axioms.forEach(function(a) {
        if (a.authority !== "primary" || !["maxCardinality", "notMapsTo"].includes(a.kind)) return
        var targets = new Map()
        relations.forEach(function(r) {
          if (r.status === "candidate" || r.predicate !== (a.kind === "notMapsTo" ? "mapsTo" : a.property)) return
          if (a.kind === "notMapsTo" && (facts.nameKey(nameOf(r.subject)) !== facts.nameKey(a.subject) || facts.nameKey(nameOf(r.object)) !== facts.nameKey(a.value))) return
          if (!targets.has(r.subject)) targets.set(r.subject, [])
          targets.get(r.subject).push(r)
        })
        targets.forEach(function(rows, subject) {
          if (a.kind === "maxCardinality" && rows.length <= Number(a.value)) return
          var others = rows.filter(r => r.authority !== "primary")
          if (!others.length) return
          var predicate = rows[0].predicate
          issues.push({ kind: "differs_from_import", items: [subject.id].concat(rows.slice(0, maxRefs).map(r => r.object.id)), detail: nameOf(subject) + " " + predicate + " " +
            rows.map(r => nameOf(r.object)).sort().join(" / ") + ", but the " + basisName + " " + (a.kind === "notMapsTo" ? "rules this out" : "allows " + a.value),
            refs: others.slice(0, 4).map(r => r.refs[0]).filter(Boolean) })
        })
      })
    }

    // Name a few examples and count the rest.
    function sample(items) {
      var names = items.map(i => i.name).sort()
      return names.slice(0, 5).join(", ") + (names.length > 5 ? " and " + (names.length - 5) + " more" : "")
    }

    // Report shapes that usually mean a wrong class or a gap. Nothing here changes the model.
    function structure() {
      axioms.forEach(function(a) {
        if (a.kind !== "expectedProperty" || a.coverage === 1) return
        var missing = individuals.filter(i => i.classes.has(a.label) && !i.props.has(a.property))
        issues.push({ kind: "missing_property", items: missing.slice(0, maxRefs).map(i => i.id), detail: missing.length + " of " + a.support + " " +
          a.label + " entries have no " + a.property + ": " + sample(missing), refs: missing.slice(0, 4).map(i => i.refs[0]).filter(Boolean) })
      })
      axioms.forEach(function(a) {
        if (a.kind !== "disjointWith") return
        if (a.label === a.value) {
          issues.push({ kind: "disjoint_classes", items: [a.subject], detail: "The vocabulary gives both classes the name " + a.label, refs: a.refs })
          return
        }
        function both(keys) {
          var all = ancestors(keys)
          return all.has(a.label) && all.has(a.value)
        }
        var shared = individuals.filter(i => both(i.classes.keys())).concat(Array.from(classes.values()).filter(c => both([c.key]))
          .map(c => ({ id: c.id, name: labelOf(c), refs: c.refs })))
        if (!shared.length) return
        issues.push({ kind: "disjoint_classes", items: [a.subject, classes.get(a.value).id].concat(shared.slice(0, maxRefs).map(i => i.id)),
          detail: a.label + " and " + a.value + " should share nothing, but both cover " + sample(shared),
          refs: a.refs.concat(shared.slice(0, 4).map(i => i.refs[0]).filter(Boolean)) })
      })
      // Two names for one class affect many entries, so report each pair of classes once.
      var overlaps = new Map()
      individuals.forEach(function(item) {
        var group = !item.owner && classes.get(facts.classKey(item.name))
        // A parameter or field often shares its name with a class by coincidence.
        if (group && !group.document && !group.concept && !item.member) issues.push({ kind: "class_and_instance", items: [group.id, item.id],
          detail: item.name + " is an entry of " + Array.from(item.classes.keys()).join(", ") + " and also a class", refs: item.refs.slice(0, 2).concat(group.refs.slice(0, 2)) })
        var keys = Array.from(item.classes.keys()).sort()
        keys.forEach((a, n) => keys.slice(n + 1).forEach(function(b) {
          if (alike(a, b)) return
          var id = JSON.stringify([a, b])
          if (!overlaps.has(id)) overlaps.set(id, [])
          overlaps.get(id).push(item)
        }))
      })
      overlaps.forEach(function(items, id) {
        var pair = JSON.parse(id)
        issues.push({ kind: "unrelated_classes", items: pair.map(key => classes.get(key).id).concat(items.slice(0, maxRefs).map(i => i.id)),
          detail: pair.join(" and ") + " share " + items.length + (items.length === 1 ? " entry: " : " entries: ") + sample(items), refs: items.slice(0, 4).map(i => i.refs[0]).filter(Boolean) })
      })

      // Spellings one letter apart share a shortened form, which avoids comparing every pair.
      var forms = new Map()
      var pairs = new Set()
      var parented = new Set()
      parents.forEach(links => links.forEach((link, key) => parented.add(key)))
      classes.forEach(function(item) {
        if (item.document) return
        if (!item.concept && !item.members.size && !parented.has(item.key) && !item.definitions.length) {
          issues.push({ kind: "empty_class", items: [item.id], detail: item.key + " has no entries, subclasses or definition", refs: item.refs.slice(0, 2) })
        }
        var plain = item.key.replace(/ /g, "")
        if (plain.length < 6 || /\d/.test(plain)) return
        var shorter = plain.length < 8 ? [] : Array.from(plain, (c, n) => plain.slice(0, n) + plain.slice(n + 1))
        new Set([plain].concat(shorter)).forEach(function(form) {
          ;(forms.get(form) || []).forEach(function(other) {
            var id = other.key + "/" + item.key
            if (pairs.has(id) || related(other.key, item.key) || related(item.key, other.key)) return
            pairs.add(id)
            issues.push({ kind: "similar_classes", items: [other.id, item.id], detail: other.key + " and " + item.key, refs: other.refs.slice(0, 1).concat(item.refs.slice(0, 1)) })
          })
          forms.set(form, (forms.get(form) || []).concat(item))
        })
      })
    }

    function labelOf(item) {
      if (item.preferred) return item.preferred
      var best
      item.labels.forEach((n, label) => {
        if (!best || n > best.n || n === best.n && label < best.label) best = { n: n, label: label }
      })
      return best ? best.label : item.key
    }

    function identity(node) {
      return { id: node.id, label: node.members ? labelOf(node) : node.name, kind: node.members ? node.concept ? "concept" : "class" : node.path ? "document" : "instance" }
    }

    // Flatten maps in a stable order for paging, hashing and export.
    function finish() {
      var out = { id: "urn:mini-a:wiki:ontology" + (wiki ? ":" + sha1(wiki).slice(0, 12) : ""), classes: [], concepts: [], instances: [], documents: [], relations: [], axioms: axioms, properties: [], taxonomy: [], issues: issues }

      function common(item) {
        var row = { status: item.status, sources: Array.from(item.sources).sort(), origins: Array.from(item.origins).sort(), refs: item.refs }
        // Status says how a statement is supported. Authority says that a person chose it as the basis.
        if (item.authority) row.authority = item.authority
        if (item.layer) row.layer = item.layer
        if (item.shared) row.shared = item.shared
        // Both values stay visible: what applies here, and what the inherited ontology says.
        if (item.exception) row.exception = item.exception
        return row
      }
      classes.forEach(function(item, key) {
        out[item.concept ? "concepts" : "classes"].push(Object.assign({ id: item.id, label: labelOf(item), key: key, document: item.document,
          alternatives: Array.from(item.labels.keys()).filter(l => l !== labelOf(item)).sort(), members: item.members.size, definitions: item.definitions,
          parents: Array.from(parents.get(key) || []).map(([p]) => classes.get(p).id) }, common(item)))
        ;(parents.get(key) || new Map()).forEach(function(link, parent) {
          out.taxonomy.push(Object.assign({ id: sha1(wiki + "/" + key + ">" + parent), subject: identity(item), predicate: "subClassOf", object: identity(classes.get(parent)),
            status: link.status, basis: link.basis, refs: link.refs }, link.authority ? { authority: link.authority } : {}, link.layer ? { layer: link.layer } : {}, link.exception ? { exception: link.exception } : {}))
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
      ;["classes", "concepts", "instances", "documents"].forEach(k => out[k].sort((a, b) =>
        a.label.toLowerCase() < b.label.toLowerCase() ? -1 : a.label.toLowerCase() > b.label.toLowerCase() ? 1 : a.id < b.id ? -1 : 1))
      ;["relations", "taxonomy", "axioms", "issues"].forEach(k => out[k].sort((a, b) => a.id < b.id ? -1 : 1))
      out.properties.sort((a, b) => a.name < b.name ? -1 : 1)
      if (imports.length) out.imports = imports
      if (inherited) out.layers = Object.assign({ selected: inherited.layers }, foundation.report, inherited.exceptions.length ? { exceptions: inherited.exceptions.map(e => ({ id: e.id, by: e.by, layer: e.layer,
        version: e.version, action: e.action, was: e.was, now: e.now, state: e.state, due: e.due })) } : {},
        inherited.names.length ? { names: inherited.names, meanings: inherited.meanings } : {})
      if (input.layersUnavailable) out.layers = { unavailable: true }
      out.quality = quality(out, counts, input.claims, input.groups || [])
      return out
    }
  }

  // Report measurable coverage. Document records are listed apart so they cannot inflate the figures.
  function quality(model, counts, claims, groups) {
    var classes = model.classes.filter(c => !c.document)
    var instances = model.instances
    var semantic = model.relations.filter(r => !navigation.has(r.predicate))
    var documentClaims = claims.filter(c => navigation.has(c.predicate))
    var domainClaims = claims.filter(c => !navigation.has(c.predicate))
    var directQuestions = new Set(["mapsTo", "requires", "nextStep", "onFailure", "outcome", "type", "references", "tool", "argument"])

    function share(n, total) {
      return total ? Math.round(n / total * 1000) / 1000 : 0
    }

    function statuses(rows, field) {
      var out = {}
      rows.forEach(function(row) {
        var state = row[field || "status"]
        out[state] = (out[state] || 0) + 1
      })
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
    classes.concat(model.concepts, instances).forEach(n => n.sources.forEach(s => covered.add(s)))
    var contributing = model.documents.filter(d => covered.has(d.path)).length
    return {
      classes: classes.length, concepts: model.concepts.length, classStatus: statuses(classes), instances: instances.length, instanceStatus: statuses(instances),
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
      contributingDocuments: contributing, noncontributingDocuments: model.documents.length - contributing,
      identities: { unresolved: groups.filter(g => g.decision === "auto" && !g.merged).length,
        conflicting: groups.filter(g => g.conflicting).length },
      unanchoredCandidates: counts.unanchored, untypedEntries: counts.untyped,
      statements: { domain: statuses(domainClaims, "state"), document: statuses(documentClaims, "state"),
        reviewedCorrections: claims.filter(c => c.state === "manual" && c.original).length,
        documentedQuestionPredicates: claims.filter(c => c.state === "documented" && directQuestions.has(c.predicate)).length },
      candidateOmissions: counts.candidateOmissions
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
    out.push(iri(model.id) + " a owl:Ontology .")
    var docs = new Map()
    model.documents.forEach(d => docs.set(d.path, d.id))

    // A native Discovery observation can have both a page and a run.
    function provenance(item) {
      var sources = new Set()
      item.refs.forEach(function(ref) {
        if (ref.page && docs.has(ref.page)) sources.add(iri(docs.get(ref.page)))
        var runs = ref.runs || (ref.run ? [ref.run] : [])
        runs.forEach(run => sources.add(iri("urn:mini-a:discovery:run:" + encodeURIComponent(run))))
        if (ref.import) sources.add(iri("urn:mini-a:wiki:import:" + encodeURIComponent(ref.import)))
      })
      return Array.from(sources).map(source => ["prov:wasDerivedFrom", source])
    }

    // Reify each link with its own status and evidence. Candidate relations remain unasserted.
    function statement(item, predicate, asserted) {
      var subject = iri(item.subject.id)
      var object = iri(item.object.id)
      if (asserted) block(subject, [[predicate, object]])
      var rows = [["a", "rdf:Statement"], ["rdf:subject", subject], ["rdf:predicate", predicate],
        ["rdf:object", object], ["mam:status", text(item.status)]]
      if (!asserted) rows.push(["a", "mam:CandidateRelation"])
      item.refs.forEach(function(ref) {
        if (ref.claim) rows.push(["mam:claim", text(ref.claim)])
      })
      block(iri("urn:mini-a:wiki:statement:" + item.id), rows.concat(provenance(item)))
    }

    var identifiers = new Map(model.classes.map(c => [c.key, c.id]))
    model.classes.forEach(c => block(iri(c.id), [["a", "owl:Class"], ["rdfs:label", text(c.label)], ["mam:status", text(c.status)]]
      .concat(c.alternatives.map(l => ["skos:altLabel", text(l)]), c.definitions.map(d => ["skos:definition", text(d.text)]), provenance(c))))
    // A concept has no members, so it is described without claiming that it is an OWL class.
    model.concepts.forEach(c => block(iri(c.id), [["a", "skos:Concept"], ["skos:prefLabel", text(c.label)], ["mam:status", text(c.status)]]
      .concat(c.alternatives.map(l => ["skos:altLabel", text(l)]), c.definitions.map(d => ["skos:definition", text(d.text)]), provenance(c))))
    // Only declared hierarchy carries logical meaning. Derived parents are thesaurus links.
    model.taxonomy.forEach(function(t) {
      statement(t, t.status === "derived" || t.status === "candidate" ? "skos:broader" : "rdfs:subClassOf", true)
    })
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
      statement(r, r.predicate === "correspondsTo" ? "skos:closeMatch" : vocabulary(r.predicate), r.status !== "candidate")
    })
    model.axioms.forEach(function(a) {
      if (a.kind === "oneOf") return
      var declared = a.status !== "derived"
      if (a.kind === "inverseOf") return block(vocabulary(a.property), [["owl:inverseOf", vocabulary(a.value)]])
      if (a.kind === "characteristic") {
        return block(vocabulary(a.property), [["a", a.value === "transitive" ? "owl:TransitiveProperty" : "owl:SymmetricProperty"]])
      }
      if (a.kind === "disjointWith" && identifiers.has(a.value) && identifiers.get(a.value) !== a.subject) {
        return block(iri(a.subject), [["owl:disjointWith", iri(identifiers.get(a.value))]])
      }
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
