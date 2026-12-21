// Optional Wiki ontology. The projection is local and disposable. Discovery stays in its own store.
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var MiniAWikiOntology = (function() {
  var rules = MiniADiscoveryOntology
  var maxPages = 100
  var maxClaims = 4096

  // Keep diagnostics independent of unreadable filenames, profile contents and source replies.
  function check(allowed, code) {
    if (!allowed) throw { ontologyCode: code }
  }

  // Reject unsupported data rather than replacing it during a refresh.
  function read(path, wiki) {
    var file = new java.io.File(path)
    check(String(file.getCanonicalPath()) === path, "unsafe_state")
    if (!file.exists()) return { version: 1, wiki: wiki, pages: {}, decisions: {} }
    check(file.isFile() && file.length() <= 16777216, "state_limit")
    var value = JSON.parse(io.readFileString(path))
    check(value.version === 1 && value.wiki === wiki && isMap(value.pages) && isMap(value.decisions), "unsupported_state")
    return value
  }

  // Graph memberships are candidate routes only. Ground every documentary assertion in a V2 range.
  function extract(engine, pin, page) {
    var raw = engine._body(pin, page)
    var entry = { revision: page.revision, pageId: page.pageId, rows: [] }
    if (raw.length > 1048576) {
      entry.skipped = true
      return entry
    }
    var lines = raw.split("\n")
    var offsets = [0]
    lines.forEach(line => offsets.push(offsets[offsets.length - 1] + line.length + 1))
    var choices = MiniADiscoveryAcquisition.reviewLines(new java.lang.String(raw).getBytes("UTF-8")).choices
    // Do not mistake hidden HTML, examples or unbounded lists for verified declarations.
    if (/<!--|<(?:pre|script|code|details)\b/i.test(raw) || choices.length > 256) {
      entry.skipped = true
      return entry
    }
    // Both declarations and validated passage postings are in source order.
    var cursor = 0
    var passages = pin.catalog.passages
    choices.forEach(function(row) {
      var text = lines[row.line - 1].replace(/\r$/, "")
      var start = offsets[row.line - 1]
      var end = start + text.length
      while (cursor < page.passageIds.length && passages[page.passageIds[cursor]].charEnd <= start) cursor++
      var passage = passages[page.passageIds[cursor]]
      if (!passage || passage.path !== page.path || passage.charStart > start || passage.charEnd < end) return
      var support = { wikiId: pin.catalog.wikiId, pageId: page.pageId, revision: page.revision, page: page.path,
        passageId: passage.passageId, charStart: start, charEnd: end, textHash: sha1(text) }
      entry.rows.push({ line: row.line, statement: row.claim, support: support })
    })
    return entry
  }

  // Publish one atomic derivative generation. Membership and original graph IDs are never rewritten.
  function refresh(wm, state, file, engine, pin, eligible) {
    var pages = {}
    var changed = 0
    var pending = 0
    var skipped = 0
    var claims = 0
    eligible.forEach(function(page) {
      var entry = state.pages[page.path]
      if (!entry || entry.revision !== page.revision || entry.pageId !== page.pageId) {
        if (changed >= maxPages) {
          pending++
          return
        }
        entry = extract(engine, pin, page)
        changed++
      }
      if (entry.skipped) skipped++
      claims += entry.rows.length
      pages[page.path] = entry
    })
    check(claims <= maxClaims, "claim_limit")
    var removed = Object.keys(state.pages).filter(path => !pages[path]).length
    var dirty = changed || removed || state.generation !== pin.generation
    if (dirty) {
      state.pages = pages
      state.generation = pin.generation
      state.updated = now()
      check(JSON.stringify(state).length <= 4194304, "state_limit")
      __miniAWikiMaintenanceJson(file, state)
    }
    return { ok: true, changed: changed, removed: removed, pending: pending, skipped: skipped,
      statements: claims, writes: dirty ? 1 : 0, modelCalls: 0 }
  }

  // Consult already grounded Graph V2 extractions only. A matching quote proves a mention,
  // never the direction, predicate or truth of the model's interpretation.
  function graphCandidates(wm, pin, page, source, observed, observations) {
    var graph = wm._graph
    var edges = graph && isFunction(graph.groundedRelations) && graph.groundedRelations(page.path, page.revision)
    if (!edges || !edges.length) return
    var raw
    var vocabulary = { IS_A: "type", INSTANCE_OF: "type", SUBCLASS_OF: "subClassOf", REQUIRES: "requires",
      MAPS_TO: "mapsTo", REFERENCES: "references", ALIAS_OF: "aliasOf", PRECEDES: "nextStep" }
    edges.forEach(function(edge) {
      var props = edge.props
      if (props.method !== "model" || props.page !== page.path || !vocabulary[edge.type]) return
      var from = edge.left
      var to = edge.right
      var quote = props.evidence.quote
      if (![from, to].every(MiniADiscoveryPolicy.identifier) || !isString(quote) || !quote.includes(from) || !quote.includes(to)) return
      if (!raw) raw = wm._retrievalV2._body(pin, page)
      var start = raw.indexOf(quote)
      if (start < 0 || raw.lastIndexOf(quote) !== start) return
      var passage = page.passageIds.map(id => wm._retrievalV2.lookupPassage(pin, id))
        .filter(p => p.charStart <= start && p.charEnd >= start + quote.length)[0]
      if (!passage) return
      observations.push({ id: sha256(JSON.stringify([page.revision, source, edge.from, edge.type, edge.to, start])),
        source: source, domain: "wiki", subject: from, predicate: vocabulary[edge.type], object: to, support: "candidate",
        method: "model", tool: "graph", lineage: source, observed: observed, page: page.path,
        graph: { from: edge.from, to: edge.to, type: edge.type },
        line: raw.substring(0, start).split("\n").length, revision: page.revision, passage: {
          wikiId: pin.catalog.wikiId, pageId: page.pageId, page: page.path, revision: page.revision,
          passageId: passage.passageId, charStart: start, charEnd: start + quote.length, textHash: sha1(quote)
        } })
    })
    return edges
  }

  // Recheck passage permissions, pending writes, source revisions and content hashes before reasoning.
  function collect(wm, state, pin, eligible, deadline) {
    var observations = []
    var missing = 0
    eligible.forEach(function(page) {
      check(now() < deadline, "time_limit")
      var entry = state.pages[page.path]
      if (!entry || entry.skipped || entry.revision !== page.revision || entry.pageId !== page.pageId) {
        missing++
        return
      }
      // The colon is outside the Discovery source-ID grammar, preventing collisions with a linked source.
      var source = "page:" + sha256(pin.catalog.wikiId + "/" + page.pageId).slice(0, 24)
      // Reconstruct all claims, passage bindings and hashes from the same authorized
      // body once per page. Never trust a cached predicate or reuse a prior request.
      var rows = entry.rows.length ? extract(wm._retrievalV2, pin, page).rows : []
      if (JSON.stringify(rows) !== JSON.stringify(entry.rows)) {
        missing++
        return
      }
      var before = observations.length
      graphCandidates(wm, pin, page, source, state.updated, observations)
      if (!rows.length && before === observations.length) return
      // Recheck pending writes and access after extraction, before admitting any observation.
      if (!wm._retrievalV2._active(page, wm._retrievalV2._pending(), __, deadline, __, __, pin)) {
        observations.length = before
        missing++
        return
      }
      check(observations.length + rows.length <= maxClaims, "claim_limit")
      rows.forEach(function(row) {
        var ref = row.support
        var c = row.statement
        observations.push({ id: sha256(JSON.stringify([ref, c])), source: source, domain: "wiki",
          subject: c.subject, predicate: c.predicate, object: c.object, support: "documented",
          method: "metadata", tool: "wiki", lineage: source, observed: state.updated, page: page.path,
          line: row.line, revision: page.revision, passage: ref })
      })
    })
    var claims = MiniADiscovery.assertions({ observations: observations })
    return { claims: claims, evidence: observations, missing: missing, links: observations.map(function(o) {
      return { evidence: o.id, document: "doc:" + o.page, line: o.line }
    }) }
  }

  // Federate public runs through current Discovery permissions. Never copy a run into the Wiki index.
  function linked(ctx, data) {
    if (!ctx.settings.runs.length) return
    ctx.settings.runs.forEach(function(runId) {
      check(now() < ctx.deadline, "time_limit")
      var result = MiniADiscovery.execute(Object.assign({}, ctx.cfg, { wikiProjection: true }), "query", { runId: runId })
      if (!result.ok || data.claims.length + result.claims.length > maxClaims || data.evidence.length + result.evidence.length > 8192) {
        data.missing++
        return
      }
      result.claims.forEach(function(c) {
        c.runId = runId
        data.claims.push(c)
      })
      result.evidence.forEach(function(o) {
        o.runId = runId
        data.evidence.push(o)
      })
      data.links = data.links.concat(result.links)
    })
    // Identical assertions keep their original ID. Differences across runs block promotion.
    var unique = Object.create(null)
    data.claims.forEach(function(c) {
      if (!unique[c.id]) unique[c.id] = c
      else if (unique[c.id].state !== c.state) {
        unique[c.id].state = "disputed"
        unique[c.id].reason = "conflicting_runs"
        unique[c.id].counterevidence = c.evidence
      }
    })
    data.claims = Object.keys(unique).map(k => unique[k])
    rules.reconcile(data.claims)
    // A cycle or competing target can span runs. The union can only downgrade a claim.
    if (ctx.settings.runs.length > 1) {
      MiniADiscovery.assertions({ observations: data.evidence }).forEach(function(merged) {
        var claim = unique[merged.id]
        if (!claim || claim.state !== "documented" || merged.state === "documented") return
        claim.state = merged.state
        claim.reason = merged.reason
        claim.counterevidence = merged.counterevidence
      })
      data.claims.forEach(function(c) {
        if (c.state === "documented" && (c.dependencies || []).some(id => !unique[id] || unique[id].state !== "documented")) {
          c.state = "candidate"
          c.reason = "independent_target_required"
        }
      })
    }
  }

  // Expose the same typed edges and inspector contract as a single Discovery run.
  function browse(data, p) {
    var out = { ok: true, snapshot: data.snapshot, generations: [], partial: data.missing > 0 }
    if (p.browse === "detail") {
      var c = data.claims.filter(c => c.id === p.id)[0]
      check(c, "claim_missing")
      var ids = c.evidence.concat(c.counterevidence || [])
      out.claim = c
      out.evidence = data.evidence.filter(o => ids.includes(o.id))
      out.links = data.links.filter(l => l.claim === c.id || ids.includes(l.evidence))
      out.changes = []
      out.corrections = []
      return out
    }
    var start = Number(p.offset || 0)
    var limit = Number(isDef(p.limit) ? p.limit : 500)
    check(Number.isInteger(start) && start >= 0 && Number.isInteger(limit) && limit > 0 && limit <= 500, "invalid_range")
    var rows = data.claims.filter(c => ["subject", "predicate", "object", "domain", "source"].every(k => isUnDef(p[k]) || p[k] === c[k]))
    var labels = Object.create(null)
    data.evidence.forEach(function(o) {
      if (o.page && !o.runId) labels[o.source] = o.page
    })
    out.edges = rows.slice(start, start + limit).map(function(c) {
      var edge = MiniADiscovery.typedEdge(c)
      if (!c.runId && labels[c.source]) {
        edge.subject.sourceLabel = labels[c.source]
        edge.object.sourceLabel = labels[c.source]
      }
      return edge
    })
    out.more = start + out.edges.length < rows.length
    return out
  }

  // Parse only questions with a definite direction. Fall back to passages for free text.
  function intent(q) {
    var text = q.replace(/[?.!]+$/, "").trim()
    var flow = /^(?:how (?:do I|to)|what are the steps for) ([\w-]+)$/i.exec(text)
    if (flow) return { workflow: flow[1] }
    var type = /^is ([\w-]+) (?:a|an) ([\w-]+)$/i.exec(text)
    if (type) return { subject: type[1], instanceOf: type[2] }
    var forms = [
      [/^what does ([\w-]+) map to$/i, "mapsTo"],
      [/^what does ([\w-]+) (?:require|depend on)$/i, "requires"],
      [/^what (?:requires|depends on) ([\w-]+)$/i, "requires", true],
      [/^what (?:precedes|comes before) ([\w-]+)$/i, "nextStep", true],
      [/^what (?:follows|comes after) ([\w-]+)$/i, "nextStep"],
      [/^what (?:should I do )?if ([\w-]+) fails$/i, "onFailure"],
      [/^which tool does ([\w-]+) use$/i, "tool"],
      [/^what argument does ([\w-]+) take$/i, "argument"],
      [/^what is the outcome of ([\w-]+)$/i, "outcome"],
      [/^what (?:type is|is) ([\w-]+)$/i, "type"],
      [/^what does ([\w-]+) reference$/i, "references"]
    ]
    for (var i = 0; i < forms.length; i++) {
      var m = forms[i][0].exec(text)
      if (!m) continue
      var result = { predicate: forms[i][1] }
      result[forms[i][2] ? "object" : "subject"] = m[1]
      return result
    }
  }

  // Never pick a source by score when an exact name has multiple meanings.
  function prove(data, query) {
    if (query.workflow) {
      var flow = MiniADiscovery.workflow(data.claims, { observations: data.evidence }, query)
      var chain = []
      flow.steps.forEach(step => step.relations.forEach(r => chain.push(data.claims.filter(c => c.id === r.claim)[0])))
      return { status: chain.length && !flow.continuation ? "supported" : "unknown", claims: flow.continuation ? [] : chain }
    }
    var rows = data.claims.filter(function(c) {
      if (query.instanceOf) return c.subject === query.subject && ["type", "aliasOf"].includes(c.predicate)
      return c.predicate === query.predicate && (query.subject ? c.subject === query.subject : c.object === query.object)
    })
    var sources = {}
    rows.forEach(c => sources[[c.domain, c.source].join("/")] = true)
    if (Object.keys(sources).length !== 1) return { status: rows.length ? "ambiguous" : "unknown", claims: [] }
    if (rows.some(c => c.state === "disputed")) return { status: "disputed", claims: rows.filter(c => c.state === "disputed") }
    if (rows.some(c => c.state !== "documented")) return { status: "unknown", claims: [] }
    if (query.instanceOf) {
      var result = rules.membership(data.claims, data.evidence, Object.assign({}, query, {
        domain: rows[0].domain, source: rows[0].source
      }))
      rows = result.claims
    }
    return { status: rows.length ? "supported" : "unknown", claims: rows }
  }

  // Quotes from free-text retrieval are excerpts, never an inferred answer or proof of absence.
  function answer(ctx, data, p) {
    var q = p.question
    check(isString(q) && q.trim().length && q.length <= 1000, "invalid_question")
    q = q.trim()
    var query = intent(q)
    var proof = query ? prove(data, query) : { status: "unknown", claims: [] }
    var out = { ok: true, status: proof.status, answer: "unknown", claims: [], citations: [],
      routes: [], partial: data.missing > 0, gaps: [] }
    if (query && ctx.settings.wikiontology) out.routes.push("ontology")
    if (proof.claims.length) {
      var ids = []
      proof.claims.forEach(function(c) {
        c.evidence.concat(c.counterevidence || []).forEach(id => {
          if (!ids.includes(id)) ids.push(id)
        })
      })
      var citations = ids.map(id => data.evidence.filter(o => o.id === id)[0])
      if (ids.length <= 5 && citations.every(o => o)) {
        out.citations = citations.map(function(o) {
          return { id: o.id, runId: o.runId, source: o.source, page: o.page, line: o.line,
            revision: o.revision, passage: o.passage, tool: o.tool }
        })
        out.claims = proof.claims.map(MiniADiscovery.typedEdge)
        out.answer = out.status === "disputed" ? "Conflicting evidence. The relationship is unresolved." :
          proof.claims.map(c => c.subject + " " + c.predicate + " " + c.object +
            " [" + c.evidence.map(id => ids.indexOf(id) + 1).join(", ") + "]").join("\n")
      } else {
        out.status = "unknown"
        out.partial = true
      }
    }
    if (!out.claims.length && out.status !== "ambiguous" && now() < ctx.deadline) {
      var graph = !!ctx.wm._graph && /relat|link|connect|depend|before|after|map|refer|require|fail/i.test(q)
      var hits = ctx.wm.retrieve(q, { wiki: "primary", maxCandidates: 32, maxQueries: 16, __noTelemetry: true,
        __answerPassages: !MiniAWikiRetrievalV2.explicitQuery(q),
        expandGraph: graph, maxGraphExpansion: graph ? 5 : 0, maxGraphEdges: 128,
        maxInspected: 5, maxMillis: Math.max(1, ctx.deadline - now()), maxBytes: 12000,
        chunks: 5, tokens: 3000, applicability: p.applicability })
      out.routes.push("search")
      if (graph) out.routes.push("graph")
      var quotes = []
      ;(hits.evidence || []).slice(0, 5).forEach(function(e) {
        if (!e.passage || !e.path || /^(@|discovery-[a-f0-9]{20}\.md$)/.test(e.path)) return
        out.citations.push({ page: e.path, line: e.lineStart, endLine: e.lineEnd, revision: e.revision,
          passage: e.passage, excerpt: e.content })
        if (!quotes.length) quotes.push(e.content.slice(0, 320) + (e.content.length > 320 ? "…" : "") + " [1]")
      })
      if (!query && quotes.length && !/\b(read[s]?|write[s]?|prove|uses?|which table)\b/i.test(q)) {
        out.status = "excerpts"
        out.answer = quotes.join("\n")
      }
      out.partial = out.partial || hits.truncated === true || !!hits.error
    }
    // Surface tentative routes separately from the answer and its verified citations.
    if (out.status !== "supported" && ctx.settings.runs.length) {
      var text = " " + q.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " "
      var leads = []
      data.claims.forEach(function(c) {
        if (!c.runId || !c.kind || c.state !== "candidate" || c.reason !== "insufficient_evidence") return
        var labels = [c.subjectLabel || c.subject, c.objectLabel || c.object]
        if (!labels.some(function(label) {
          var term = label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
          return term.length >= 3 && text.includes(" " + term + " ")
        })) return
        leads.push({ runId: c.runId, edge: MiniADiscovery.typedEdge(c), evidence: c.evidence.slice(0, 3) })
      })
      if (leads.length) {
        out.routes.push("discovery")
        out.leads = leads.sort((a, b) => Number(!!b.edge.object.source && b.edge.object.source !== b.edge.subject.source) -
          Number(!!a.edge.object.source && a.edge.object.source !== a.edge.subject.source) ||
          b.edge.confidence - a.edge.confidence).slice(0, 3)
      }
    }
    if (out.status !== "supported" && out.status !== "excerpts") out.gaps.push(out.status)
    // Optional leads must never displace a baseline answer or its citations.
    if (out.leads && new java.lang.String(JSON.stringify(out)).getBytes("UTF-8").length > 16000) {
      delete out.leads
      out.routes.pop()
    }
    if (now() >= ctx.deadline || new java.lang.String(JSON.stringify(out)).getBytes("UTF-8").length > 16000) {
      return { ok: true, status: "unknown", answer: "unknown", partial: true, claims: [], citations: [], gaps: ["limit"] }
    }
    return out
  }

  // Rebuild the private queue from current evidence. Only opaque decisions are persisted.
  function review(ctx, data, action, p) {
    var mode = ctx.settings.wikidiscoverygaps
    check(mode !== "off", "disabled")
    var grant = MiniADiscovery.investigationScope(ctx.cfg, ctx.settings.runs)
    var rows = []
    var decisions = ctx.state.decisions
    var scope = grant ? grant.scope : ""
    function offer(topic, reason, revision, claim) {
      var id = sha256(JSON.stringify([scope, topic, reason, revision]))
      var choice = decisions[id]
      if (rows.some(r => r.id === id)) return
      rows.push({ id: id, topic: topic, reason: reason, claim: claim, state: choice || "pending" })
    }
    data.claims.forEach(function(c) {
      if (["candidate", "disputed", "stale"].includes(c.state)) {
        var predicate = c.predicate === "notMapsTo" ? "mapsTo" : c.predicate
        var revision = c.evidence.concat(c.counterevidence || []).sort()
        offer(c.subject + " " + predicate, c.reason || c.state, revision, c.id)
      }
    })
    if (grant) grant.topics.forEach(t => offer(t, "needs_evidence", t))
    var conflicts = ctx.wm.knowledgeConflictCandidates({ limit: 32 }, ctx.pin)
    ;(conflicts.candidates || []).forEach(c => offer(c.claimKey, c.kind, c))
    var revision = sha256(JSON.stringify([data.snapshot, scope, rows]))
    if (action === "gaps") {
      return { ok: true, mode: mode, revision: revision, runId: grant && grant.runId,
        calls: grant ? grant.calls : 0, items: rows.slice(0, 100), more: rows.length > 100 }
    }
    var selected
    if (action === "review") {
      check(p.revision === revision, "revision_conflict")
      check(["approved", "dismissed", "deferred"].includes(p.decision), "invalid_decision")
      selected = rows.filter(r => r.id === p.id && r.state !== "reserved")[0]
      check(selected, "gap_missing")
      if (p.decision === "approved") check(grant && grant.calls, "maintenance_denied")
      decisions[selected.id] = p.decision
    } else {
      // Only a dedicated, authorized maintenance tick can dispatch. Reserve before releasing the writer.
      check(action === "investigate" && grant && grant.calls, "maintenance_denied")
      selected = rows.filter(r => r.state === "approved" || mode === "auto" && r.state === "pending")[0]
      if (!selected) return { ok: true, reason: "no_work", calls: 0 }
      decisions[selected.id] = "reserved"
      ctx.job = { investigation: true, scope: grant.scope, runId: grant.runId, goal: selected.topic,
        id: selected.id, previous: selected.state }
    }
    check(Object.keys(decisions).length <= 4096, "review_limit")
    __miniAWikiMaintenanceJson(ctx.file, ctx.state)
    return { ok: true, id: selected.id, state: decisions[selected.id] }
  }

  // Read a consistent V2 snapshot and never upgrade a legacy reader implicitly.
  function operation(ctx, action, p) {
    var wm = ctx.wm
    var engine = wm._retrievalV2
    var settings = ctx.settings
    var data = { missing: 0, claims: [], evidence: [] }
    if (action === "answer" && (!settings.wikiontology || !engine || !isString(p.question) || !intent(p.question) && !settings.runs.length)) {
      data.missing = settings.wikiontology && !engine ? 1 : 0
      return answer(ctx, data, p)
    }
    check(engine, "v2_required")
    check(!wm._knowledgeJournalPending() && !wm.knowledgeMovePending(), "pending_writes")
    var pin = ctx.pin = engine.acquire(ctx.deadline)
    var pending = engine._pending()
    var state
    try {
      state = ctx.state = read(ctx.file, pin.catalog.wikiId)
    } catch (e) {
      if (action !== "answer") throw e
      data.missing++
      return answer(ctx, data, p)
    }
    // Bind destructive actions to the exact local projection, including review decisions.
    var reset = action === "delete" || action === "restart"
    var metadata
    if (reset || action === "status" || action === "query" && p.browse === "index" && !p.offset) {
      metadata = {
        revision: sha256(JSON.stringify(state)),
        saved: io.fileExists(ctx.file),
        pages: Object.keys(state.pages).length,
        decisions: Object.keys(state.decisions).length,
        reserved: Object.values(state.decisions).includes("reserved")
      }
    }
    if (reset) {
      check(metadata.saved && metadata.revision === p.revision, "revision_conflict")
      check(!metadata.reserved, "investigation_reserved")
      if (action === "delete") {
        java.nio.file.Files.delete(new java.io.File(ctx.file).toPath())
        return { ok: true, deleted: true }
      }
      // Build in memory. Only replace the old generation once extraction succeeds.
      state = { version: 1, wiki: pin.catalog.wikiId, pages: {}, decisions: {} }
    }
    var eligible = []
    Object.keys(pin.catalog.pages).forEach(function(path) {
      check(now() < ctx.deadline, "time_limit")
      if (/^(?:@|discovery-[a-f0-9]{20}\.md$)|(?:^|\/)(?:log|index|AGENTS)\.md$/i.test(path)) return
      var page = pin.catalog.pages[path]
      if (wm._fileAccess.allows(ctx.settings.root + "/" + path) &&
          engine._constraints(page, { applicability: p.applicability }) &&
          engine._active(page, pending, __, ctx.deadline, __, __, pin)) eligible.push(page)
    })
    if (action === "reconcile" || action === "restart") return refresh(wm, state, ctx.file, engine, pin, eligible)
    data = collect(wm, state, pin, eligible, ctx.deadline)
    if (isUnDef(p.applicability)) linked(ctx, data)
    if (action === "answer") return answer(ctx, data, p)
    data.snapshot = sha256(JSON.stringify([pin.generation, data.claims]))
    if (action === "status") {
      return { ok: true, snapshot: data.snapshot, local: metadata, pending: data.missing, claims: data.claims.length,
        documented: data.claims.filter(c => c.state === "documented").length }
    }
    if (action === "query") {
      var result = browse(data, p)
      if (metadata) result.local = metadata
      return result
    }
    return review(ctx, data, action, p)
  }

  // Never hold the Wiki writer or a retrieval pin during an investigative call.
  function execute(wm, settings, action, p) {
    var write = ["reconcile", "review", "investigate", "delete", "restart"].includes(action)
    var ctx = { wm: wm, settings: settings, deadline: now() + (write ? 30000 : 2000),
      file: settings.root + "/.mini-a-wiki-state/ontology.json",
      cfg: { root: settings.root, access: wm._access, fileallow: wm._config.fileallow, discoveryMcp: wm._config.discoveryMcp } }
    var lock
    try {
      var fields = { reconcile: [], restart: ["revision"], delete: ["revision"], status: [], gaps: [], investigate: [], review: ["id", "revision", "decision"],
        answer: ["question", "applicability"],
        query: ["id", "subject", "predicate", "object", "domain", "source", "applicability", "offset", "limit", "browse"] }
      check(isArray(fields[action]) && isMap(p) && Object.keys(p).every(k => fields[action].includes(k)), "invalid_params")
      check(!write || wm._access === "rw", "wiki_read_only")
      check(new MiniAFileAccess(ctx.cfg.fileallow).allows(ctx.file), "scope_denied")
      try {
        if (write) lock = __miniAWikiWriterLock(settings.root)
        var result = operation(ctx, action, p)
      } finally {
        if (ctx.pin) wm._retrievalV2.release(ctx.pin)
        if (lock) lock.release()
      }
      if (!ctx.job) return result
      var outcome = MiniADiscovery.maintain(ctx.cfg, "onlineDream", ctx.job)
      // A refused reservation performed no work. Keep ambiguous completions quarantined.
      if (outcome.ok) {
        lock = __miniAWikiWriterLock(settings.root)
        try {
          var current = read(ctx.file, ctx.state.wiki)
          if (current.decisions[ctx.job.id] === "reserved") {
            current.decisions[ctx.job.id] = ["not_due", "active", "daily_budget"].includes(outcome.reason) ?
              ctx.job.previous : "investigated"
            __miniAWikiMaintenanceJson(ctx.file, current)
          }
        } finally {
          lock.release()
        }
      }
      return outcome
    } catch (e) {
      return { ok: false, error: e.ontologyCode || "ontology_unavailable" }
    }
  }

  return { execute: execute, extract: extract, graphCandidates: graphCandidates }
})()
