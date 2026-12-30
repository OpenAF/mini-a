// Source-scoped reasoning over already screened observations. No transport or writes.
var MiniADiscoveryOntology = (function() {
  var opposite = { mapsTo: "notMapsTo", notMapsTo: "mapsTo" }

  // A rival is relevant only within the exact same subject and destination scope.
  function rival(predicate) {
    return Object.prototype.hasOwnProperty.call(opposite, predicate) ? opposite[predicate] : __
  }

  // Prioritise a pre-approved check over unrelated work. Never synthesize arguments.
  function investigate(state, tasks, observations) {
    if (state.cursor >= state.queue.length || state.calls >= state.limit) return
    var needed = Object.create(null)
    observations.forEach(function(o) {
      if (rival(o.predicate)) {
        needed[[o.source, rival(o.predicate), o.targetSource].join("/")] = true
        // Seek direct documentation of a tentative edge before unrelated
        // sampling can stop a run for lack of new verified claims.
        if (o.support !== "documented") needed[[o.source, o.predicate, o.targetSource].join("/")] = true
        if (o.targetSource) needed[[o.targetSource, "type", ""].join("/")] = true
      }
    })
    if (!Object.keys(needed).length) return
    var checks = Object.create(null)
    tasks.forEach(function(t) {
      if (needed[[t.source.id, t.rule.predicate, t.rule.targetSource].join("/")]) {
        checks[t.source.id + "/" + t.rule.name] = true
      }
    })
    var pending = state.queue.slice(state.cursor)
    var first = pending.filter(name => checks[name])
    if (!first.length) return
    state.queue = state.queue.slice(0, state.cursor).concat(first, pending.filter(name => !checks[name]))
    return first
  }

  // A registered but unavailable negative check must not silently disappear.
  function missing(policy, tasks) {
    var available = Object.create(null)
    tasks.forEach(t => available[t.source.id + "/" + t.rule.name] = true)
    var blocked = []
    policy.sources.forEach(function(source) {
      ;(source.allow || []).forEach(function(rule) {
        if (rule.predicate === "notMapsTo" && !available[source.id + "/" + rule.name]) {
          blocked.push({ source: source.id, predicate: rule.predicate })
        }
      })
    })
    return blocked
  }

  // A documented denial can reject a hypothesis. Two documented but
  // contradictory statements must both remain outside factual results.
  function reconcile(list) {
    var negatives = Object.create(null)
    var counts = Object.create(null)
    var constraints = []
    list.forEach(function(c) {
      var key = [c.domain, c.source, c.subject, c.object, c.targetSource].join("/")
      if (c.predicate === "notMapsTo") negatives[key] = c
      if (c.state !== "documented") return
      if (c.predicate === "maxCardinality") {
        constraints.push(c)
        return
      }
      var property = [c.domain, c.source, c.predicate].join("/")
      if (!counts[property]) counts[property] = Object.create(null)
      var groups = counts[property]
      if (!groups[c.subject]) groups[c.subject] = []
      groups[c.subject].push(c.id)
    })
    list.forEach(function(c) {
      if (c.predicate !== "mapsTo") return
      var negative = negatives[[c.domain, c.source, c.subject, c.object, c.targetSource].join("/")]
      if (!negative) return
      c.counterevidence = negative.evidence.slice()
      negative.counterevidence = c.evidence.slice()
      if (c.state === "candidate" && negative.state === "documented") {
        c.state = "rejected"
        c.reason = "documented_denial"
      } else if (c.state === "documented" || c.state === "disputed") {
        if (c.state === "documented") {
          c.state = "disputed"
          c.reason = "contradiction"
        }
        if (negative.state === "documented") {
          negative.state = "disputed"
          negative.reason = "contradiction"
        }
      }
    })
    // Cardinality is a declaration about a predicate, never inferred from row counts.
    constraints.forEach(function(c) {
      if (!/^(0|[1-9][0-9]{0,8})$/.test(c.object)) {
        c.state = "rejected"
        c.reason = "invalid_cardinality"
        return
      }
      var groups = counts[[c.domain, c.source, c.subject].join("/")] || {}
      var violations = Object.keys(groups).filter(k => groups[k].length > Number(c.object))
      if (violations.length) {
        c.state = "disputed"
        c.reason = "cardinality_exceeded"
        c.counterclaims = groups[violations[0]]
      }
    })
  }

  // Retain transitions, including withdrawal and reopening. Evidence IDs survive
  // refresh while the containing generation remains within retention.
  function record(state, next) {
    var prior = state.previous || []
    var last = prior[prior.length - 1]
    var before = state.assertions || (last && last.assertions) || []
    var byId = Object.create(null)
    before.forEach(c => byId[c.id] = c)
    var changes = state.changes || []
    var at = now()
    next.forEach(function(c) {
      var old = byId[c.id]
      delete byId[c.id]
      if (old && old.state === c.state && old.reason === c.reason &&
          JSON.stringify(old.evidence) === JSON.stringify(c.evidence) &&
          JSON.stringify(old.counterevidence) === JSON.stringify(c.counterevidence)) return
      if (!old && c.state === "documented") return
      changes.push({ id: c.id, recorded: at, from: old && old.state, state: c.state,
        reason: c.reason || "supported", evidence: c.evidence, counterevidence: c.counterevidence })
    })
    Object.keys(byId).forEach(function(id) {
      changes.push({ id: id, recorded: at, from: byId[id].state, state: "withdrawn", reason: "not_observed" })
    })
    state.changes = changes
  }

  // An alias names a local entity. A type has a separate identity even if
  // an instance uses the same spelling. Never merge by name across sources.
  function endpoints(c) {
    var left = "entity"
    var right = "entity"
    if (c.predicate === "aliasOf") left = "alias"
    if (c.predicate === "subClassOf") left = "type"
    if (c.predicate === "type" || c.predicate === "subClassOf") right = "type"
    // Manual vocabulary declarations use distinct typed identities even for equal names.
    if (c.added && c.predicate === "declaredAs") {
      left = c.object === "class" ? "type" : c.object
      right = "role"
    }
    if ((c.added || c.original) && ["domainClass", "rangeClass"].includes(c.predicate)) {
      left = "predicate"
      right = "type"
    }
    // Reviewed rules name predicates or classes, never entities.
    if ((c.added || c.original) && ["inverseOf", "characteristic"].includes(c.predicate)) {
      left = "predicate"
      right = c.predicate === "inverseOf" ? "predicate" : "role"
    }
    if ((c.added || c.original) && c.predicate === "disjointWith") left = right = "type"
    if (c.predicate === "maxCardinality") {
      left = "predicate"
      right = /^(0|[1-9][0-9]{0,8})$/.test(c.object) ? "integer" : "invalid"
    }

    // Only validated cardinality literals are converted to numbers.
    function node(domain, source, role, name) {
      var id = "urn:mini-a:discovery:" + (role === "entity" ? "" : role + ":") + domain + ":" + source + ":" + name
      return { id: id, domain: domain, source: source, kind: role, value: role === "integer" ? Number(name) : name }
    }
    var subject = node(c.domain, c.source, left, c.subject)
    var object = node(c.targetDomain || c.domain, c.targetSource || c.source, right, c.object)
    if (c.subjectLabel) subject.label = c.subjectLabel
    if (c.objectLabel) object.label = c.objectLabel
    return [subject, object]
  }

  // A precise, bounded proof of instance membership through explicit alias,
  // instance and parent declarations. An ambiguous name always abstains.
  function membership(claims, observations, p) {
    var unknown = { ok: true, answer: "unknown", claims: [], evidence: [] }
    var scoped = claims.filter(c => c.source === p.source && c.domain === p.domain)
    var aliases = scoped.filter(c => c.subject === p.subject && c.predicate === "aliasOf")
    var subject = p.subject
    if (aliases.length) {
      if (aliases.length !== 1 || aliases[0].state !== "documented" ||
          scoped.some(c => c.subject === subject && c.predicate === "type")) return unknown
      subject = aliases[0].object
    }
    var queue = []
    var parents = Object.create(null)
    scoped.forEach(function(c) {
      if (c.state !== "documented") return
      if (c.predicate === "type" && c.subject === subject) queue.push(aliases.concat([c]))
      if (c.predicate !== "subClassOf") return
      if (!parents[c.subject]) parents[c.subject] = []
      parents[c.subject].push(c)
    })
    var visited = Object.create(null)
    for (var i = 0; i < queue.length && i < 128; i++) {
      var proof = queue[i]
      var name = proof[proof.length - 1].object
      if (visited[name]) continue
      visited[name] = true
      if (name === p.instanceOf) {
        var ids = Object.create(null)
        proof.forEach(c => c.evidence.forEach(id => ids[id] = true))
        return { ok: true, answer: "Supported in " + p.domain + "/" + p.source + ": " + p.subject +
          " is a " + name + " [" + Object.keys(ids).join(", ") + "]",
          claims: proof, evidence: observations.filter(o => ids[o.id]) }
      }
      if (proof.length < 12) (parents[name] || []).forEach(function(edge) {
        if (queue.length < 128) queue.push(proof.concat([edge]))
      })
    }
    return unknown
  }

  return { rival: rival, investigate: investigate, missing: missing, reconcile: reconcile,
    record: record, endpoints: endpoints, membership: membership }
})()
