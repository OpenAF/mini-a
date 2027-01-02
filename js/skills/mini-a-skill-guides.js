// Reviewed vocabulary is data. The retrieval procedure always belongs to the host.
loadLib(__miniAPath("js/wiki/mini-a-wiki-maintenance.js"))
var MiniASkillGuides = (function() {
  var check = MiniASkillLibrary.require

  // Keep the decision history outside the searchable pages and imported packages.
  function state(wm) {
    check(wm._backendType === "fs" && !wm._archiveRoot && !wm._catalog, "Select a local filesystem wiki")
    var root = String(new java.io.File(wm._backend.root).getCanonicalPath())
    var path = root + "/.mini-a-wiki-state/skill-guides.json"
    var file = new java.io.File(path)
    check(String(file.getCanonicalPath()) === path && wm._fileAccess.allows(path), "Guide state access denied")
    check(!file.exists() || file.isFile() && file.length() <= 1048576, "Invalid guide state")
    var data = file.exists() ? io.readFileJSON(path) : { version: 1, events: [] }
    check(data.version === 1 && isArray(data.events), "Unsupported guide history")
    return { root: root, path: path, data: data }
  }

  // Never use arbitrary prose, wiki bodies, URLs or templates as instructions.
  function term(value) {
    return isString(value) && /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,39}$/.test(value)
  }

  // Invalidate derived evidence on a serving generation, edit or graph replacement.
  function dependencies(wm, root, options) {
    var paths = []
    if (options.ontology) {
      check(wm.supportsOntology("model"), "Enable wikiontology for this guide")
      paths.push(".mini-a-wiki-serving/current.json", ".mini-a-wiki-state/ontology.json",
        ".mini-a-wiki-state/ontology-model.json", ".mini-a-wiki-state/ontology-edits.json",
        ".mini-a-wiki-state/ontology-sources.json", ".mini-a-wiki-state/ontology-merges.json",
        ".mini-a-wiki-state/ontology-vocabulary.json", ".mini-a-wiki-state/ontology-imports.json")
    }
    if (options.graph) {
      check(wm._graph && wm._graph._state && wm._graph._graphDir &&
        String(new java.io.File(wm._graph._graphDir).getCanonicalPath()) === root + "/.mini-a-wiki-graph",
        "Use the local graph in this wiki for a reviewed guide")
      paths.push(".mini-a-wiki-graph/graph.json")
    }
    return paths.map(function(path) {
      var file = new java.io.File(root, path)
      check(String(file.getCanonicalPath()) === root + "/" + path && wm._fileAccess.allows(root + "/" + path), "Scope denied")
      return [path, Number(file.lastModified()), Number(file.length())]
    })
  }

  // Only reviewed local seeds or already attached cross-wiki neighbors are eligible.
  function seed(wm, path) {
    MiniASkillLibrary.publicationPath(wm, path)
    var doc = MiniASkillLibrary.read(wm, path)
    MiniASkillLibrary.servingPage(wm, path, doc)
    check(doc.skill && __miniASkillValidation(doc.meta).valid, "Expected a valid skill at " + path)
    var mount = /^@([^/]+)\//.exec(path)
    var selected = wm.resolveWikiSelection(mount ? mount[1] : "primary")
    check(selected.ok && selected.targets.length === 1, "Missing source")
    return { path: path, revision: doc.revision, identity: sha256(selected.targets[0].manager._getBackendIdentity()),
      terms: [doc.meta.name].concat(doc.meta.tags || [], doc.meta.applies_to || doc.meta.appliesTo || []).filter(term).slice(0, 6) }
  }

  // Generate only the requested domain. No recursive expansion or model calls.
  function candidate(wm, store, p, prior) {
    var paths = p.paths || (prior && prior.paths)
    check(isArray(paths) && paths.length && paths.length <= 8, "Select one to eight local skills")
    paths = paths.map(path => MiniASkillLibrary.safePath(path)).sort()
    check(paths.every((path, i) => i === 0 || path !== paths[i - 1]), "Select distinct skills")
    check(["graph", "ontology"].every(key => isUnDef(p[key]) || typeof p[key] === "boolean"), "Invalid evidence options")
    var options = { ontology: isDef(p.ontology) ? p.ontology === true : !!prior && prior.options.ontology,
      graph: isDef(p.graph) ? p.graph === true : !!prior && prior.options.graph }
    var evidence = paths.map(path => seed(wm, path))
    var terms = []
    var reasons = []
    if (options.ontology) {
      // The consolidated view applies Discovery visibility and curation decisions.
      var view = wm.ontology("model", { view: "classes", limit: 32 })
      check(view.ok && !view.partial, "Refresh the ontology before generating this guide")
      var vocabulary = [p.id.toLowerCase()]
      evidence.forEach(e => vocabulary = vocabulary.concat(e.terms.map(t => t.toLowerCase())))

      // Prefer classes connected to the selected skills over general wiki vocabulary.
      function relevance(item) {
        if (item.sources.some(source => paths.includes(source))) return 2
        return vocabulary.includes(item.label.toLowerCase()) ? 1 : 0
      }

      view.items.filter(item => !item.document && term(item.label) && item.status !== "candidate")
        .sort((a, b) => relevance(b) - relevance(a))
        .slice(0, 4)
        .forEach(function(item) {
          reasons.push({ kind: "class", id: item.id, label: item.label, evidence: item.evidence,
            sources: item.sources.slice(0, 3), snapshot: view.snapshot })
          terms.push(item.label)
        })
    }
    if (options.graph) {
      var communities = wm._graph && wm._graph._state && wm._graph._state.communities
      check(isArray(communities), "Enable the local graph")
      communities.filter(c => paths.some(path => c._memberSet && c._memberSet["doc:" + path]))
        .slice(0, 3)
        .forEach(function(c) {
          reasons.push({ kind: "community", id: c.id, members: c.members.length })
          if (term(c.label)) terms.push(c.label)
        })
      wm._crossWikiExpand(paths, { depth: 1, cap: 3 }, true).forEach(function(edge) {
        if (!wm._resolveMountPath(edge.path)) return
        try {
          var neighbor = seed(wm, edge.path)
          evidence.push(neighbor)
          reasons.push({ kind: "federation", path: edge.path, relationship: edge.connection })
        } catch (error) {
          // A graph lead can refer to an ordinary page or a removed skill.
        }
      })
    }
    evidence.forEach(item => terms = terms.concat(item.terms))
    var generated = terms.filter((value, i) => terms.indexOf(value) === i).slice(0, 12)
    var basis = dependencies(wm, store.root, options)
    var snapshot = sha256(JSON.stringify([p.id, paths, options, evidence, reasons, generated, basis, prior ? prior.version : 0]))
    var stale = !!prior && !current(wm, store, prior)
    return { id: p.id, paths: paths, options: options, evidence: evidence, reasons: reasons, basis: basis,
      generated: generated, terms: prior && prior.edited ? prior.terms : generated, snapshot: snapshot,
      version: prior ? prior.version : 0, status: prior ? prior.status : "candidate", stale: stale }
  }

  // Serving only checks bounded evidence and generation markers, never rebuilds the ontology.
  function current(wm, store, event) {
    try {
      return JSON.stringify(dependencies(wm, store.root, event.options)) === JSON.stringify(event.basis) &&
        event.evidence.length <= 11 && event.evidence.every(function(item) {
          var live = seed(wm, item.path)
          return live.identity === item.identity && live.revision === item.revision
        })
    } catch (error) {
      return false
    }
  }

  // The operator pins the exact approval. An imported file cannot authorize itself.
  function approved(wm, id, revision) {
    var store = state(wm)
    var event = store.data.events.filter(e => e.id === id).pop()
    check(event && term(id) && event.evidence.length && event.status === "approved" && sha256(JSON.stringify(event)) === revision &&
      current(wm, store, event), "Guide approval missing or stale")
    return event.terms
  }

  // Reconstruct the evidence under the existing writer lock before accepting a decision.
  function run(wm, action, p) {
    var store = state(wm)
    var lock
    try {
      if (action === "guideReview") {
        check(wm._access === "rw", "Read-only wiki")
        lock = __miniAWikiWriterLock(store.root)
        store = state(wm)
      }
      var events = store.data.events
      if (action === "guides") {
        var latest = Object.create(null)
        events.forEach(e => latest[e.id] = e)
        return { items: Object.keys(latest).map(function(id) {
          var e = latest[id]
          return { id: id, version: e.version, status: e.status, paths: e.paths, terms: e.terms, options: e.options,
            revision: sha256(JSON.stringify(e)), stale: !current(wm, store, e) }
        }) }
      }
      check(term(p.id), "Use a short domain identifier without spaces")
      var history = events.filter(e => e.id === p.id)
      var prior = history[history.length - 1]
      var draft = candidate(wm, store, p, prior)
      if (action === "guidePreview") {
        draft.history = history.slice(-10).map(e => ({ version: e.version, status: e.status, author: e.author, recorded: e.recorded }))
        return draft
      }
      check(action === "guideReview" && ["draft", "approved", "rejected"].includes(p.status), "Invalid review")
      check(p.snapshot === draft.snapshot, "Evidence or decision changed. Preview again.")
      check(isString(p.author) && p.author.trim() && p.author.length <= 80, "Reviewer required")
      var terms = isDef(p.terms) ? p.terms : draft.terms
      check(isArray(terms) && terms.length > 0 && terms.length <= 12 && terms.every(term), "Use 1–12 short search terms")
      var event = Object.assign({}, draft, { version: draft.version + 1, status: p.status, terms: terms,
        edited: JSON.stringify(terms) !== JSON.stringify(draft.generated) ||
          !!prior && prior.edited && JSON.stringify(terms) === JSON.stringify(prior.terms),
        author: p.author.trim(), recorded: now() })
      delete event.stale
      events.push(event)
      check(af.fromString2Bytes(JSON.stringify(store.data), "UTF-8").length <= 1048576, "Review log full")
      __miniAWikiMaintenanceJson(store.path, store.data)
      return { id: event.id, status: event.status, version: event.version, revision: sha256(JSON.stringify(event)) }
    } finally {
      if (lock) lock.release()
    }
  }

  return { run: run, approved: approved }
})()
