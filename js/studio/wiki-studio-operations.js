// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/wiki/mini-a-wikiops.js"))
loadLib(__miniAPath("js/studio/wiki-studio-collections.js"))

WikiStudioServer.prototype.jobWikiRoute = function(req, w, parts, role) {
  var route = parts.join("/"), body = req.body || {}, self = this, jobs = this.jobs || new WikiStudioJobs(this.config)
  if (route === "absorptions" && req.method === "GET") {
    WikiStudio.authorize(role, "viewer")
    return this.savedPlans(w, jobs, req.query || {})
  }
  if (route === "sources") {
    if (req.method === "GET") return WikiStudioServer.paginate(this.sourceList(w).map(WikiStudioServer.publicSource), req.query || {})
    if (req.method === "POST") {
      WikiStudio.authorize(role, "admin", w)
      return this.sourceAdd(w, body, __, (req.headers || {}).origin)
    }
  }
  if (parts.length === 2 && parts[0] === "sources") {
    WikiStudio.assert(req.method === "DELETE", 405, "method_not_allowed", "Use DELETE to remove a source")
    WikiStudio.authorize(role, "admin", w)
    return this.sourceDelete(w, parts[1], body)
  }
  if (this.exportRoute && (route === "exports" || /^exports\//.test(route))) return this.exportRoute(req, w, parts, role)
  if (this.backupRoute && (route === "backups" || /^backups\//.test(route) || route === "changes")) return this.backupRoute(req, w, parts, role)
  if (route === "graph/preview") {
    WikiStudio.authorize(role, "viewer", w)
    WikiStudio.assert(req.method === "POST", 405, "method_not_allowed", "Use POST for a graph upgrade preview")
    WikiStudio.fields(body, MiniAGraphBuild.fields)
    return this.manager(w, false, function(wm) { return wm.graph("upgrade", merge(body, { preview: true })) }, { skipBootstrap: true })
  }
  if (route === "dreams/settings") {
    WikiStudio.authorize(role, "admin", w)
    WikiStudio.assert(req.method === "PUT", 405, "method_not_allowed", "Use PUT for Dream settings")
    WikiStudio.fields(body, ["dreamwikipolicy"])
    WikiStudio.assert(["manage", "preserve"].indexOf(body.dreamwikipolicy) >= 0, 400, "invalid_options", "Choose preserve or manage")
    return WikiStudio.wikiLock(this.config.home, w.id, function() {
      if (self.assertIdle) self.assertIdle(w.id)
      return self.manager(w, true, function(wm) {
        return { policy: wm.saveDreamPolicy(body.dreamwikipolicy) }
      }, { skipBootstrap: true })
    })
  }
  if (route === "graph/settings") {
    if (req.method !== "GET") WikiStudio.authorize(role, "admin", w)
    WikiStudio.assert(req.method === "GET" || req.method === "PUT", 405, "method_not_allowed", "Use GET or PUT for graph settings")
    WikiStudio.fields(body, MiniAGraphBuild.preferenceFields.concat(["preset"]))
    return (req.method === "GET" ? WikiStudio.wikiReadLock : WikiStudio.wikiLock)(this.config.home, w.id, function() {
      if (req.method === "PUT" && self.assertIdle) self.assertIdle(w.id)
      return self.manager(w, req.method === "PUT", function(wm) {
        var settings = wm.graphBuildSettings(body, req.method === "PUT")
        if (req.method === "GET") {
          try { WikiStudio.requireOperationModels("graph.resume", wm._graphResumeSettings({})) }
          catch(error) {
            if (error.code === "model_required") settings.resumeModelReason = error.message
          }
        }
        return settings
      }, { skipBootstrap: true })
    })
  }
  WikiStudio.assert(req.method === "POST", 405, "method_not_allowed", "Use POST to submit jobs")
  WikiStudio.authorize(role, "admin", w)
  var operation, params = {}
  var moveOptions = { updateGitDestinations: body.updateGitDestinations, gitConfig: self.config }
  if (/^(folders|selection)\//.test(route) && isDef(body.updateGitDestinations)) {
    WikiStudio.assert(!route.endsWith("/delete") && isArray(body.updateGitDestinations) &&
      body.updateGitDestinations.every(name => isString(name) && name.trim().length), 400, "invalid_selection", "Choose saved Git selections for a move")
  }
  if (route === "collections/preview" || route === "collections/draft") {
    var input = WikiStudio.collectionInputs(w, body)
    if (route === "collections/preview") return input
    WikiStudio.assert(body.revision === input.revision && input.paths.length, 409, "preview_required", "Review the resolved pages first")
    params = body
    operation = "collection.draft"
  } else if (/^folders\/(preview|move|delete)$/.test(route)) {
    WikiStudio.fields(body, ["source", "destination", "expectedRevision", "confirmation", "updateGitDestinations"])
    WikiStudio.safeFile(w.root, body.source, false)
    if (body.destination) WikiStudio.safeFile(w.root, body.destination, false)
    if (route === "folders/preview") return WikiStudio.wikiLock(this.config.home, w.id, function() {
      self.assertIdle(w.id)
      var preview = self.manager(w, false, function(wm) { return wm.previewFolder(body.source, body.destination || null, moveOptions) }, {skipBootstrap:true})
      WikiStudio.assert(preview.ok, 409, "folder_preflight", preview.error || "Folder preview failed")
      return preview
    })
    WikiStudio.assert(isString(body.expectedRevision) && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(body.expectedRevision), 400, "preview_required", "Preview the folder operation first")
    if (route === "folders/delete") WikiStudio.assert(body.confirmation === body.source && !body.destination, 400, "confirmation_required", "Confirm deletion by exact source folder path")
    else WikiStudio.assert(isString(body.destination) && body.destination.length > 0, 400, "destination_required", "Choose a destination folder")
    params = {from:body.source,to:route === "folders/move" ? body.destination : null,expectedRevision:body.expectedRevision,updateGitDestinations:body.updateGitDestinations,confirmation:body.confirmation || ""}
    operation = route === "folders/move" ? "wiki.folderMove" : "wiki.folderDelete"
  } else if (/^selection\/(preview|move|delete)$/.test(route)) {
    WikiStudio.fields(body, ["items", "destination", "expectedRevision", "confirmation", "collection", "updateGitDestinations"])
    WikiStudio.assert(isArray(body.items) && body.items.length > 0 && body.items.length <= 500, 400, "invalid_items", "Select between 1 and 500 items")
    body.items.forEach(function(i) { WikiStudio.assert(isString(i), 400, "invalid_items", "Items must be paths"); WikiStudio.safeFile(w.root, i, false) })
    if (isDef(body.collection)) WikiStudio.verifyCollectionCleanup(w, body.items, body.collection)
    var dest = isString(body.destination) ? body.destination : null
    if (dest) WikiStudio.safeFile(w.root, dest, false)
    if (route === "selection/preview") return WikiStudio.wikiLock(this.config.home, w.id, function() {
      self.assertIdle(w.id)
      var preview = self.manager(w, false, function(wm) { return wm.previewSelection(body.items, dest, moveOptions) }, {skipBootstrap:true})
      WikiStudio.assert(preview.ok, 409, "selection_preflight", preview.error || "Selection preview failed")
      return preview
    })
    WikiStudio.assert(isString(body.expectedRevision) && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(body.expectedRevision), 400, "preview_required", "Preview the selection first")
    if (route === "selection/delete") WikiStudio.assert(body.confirmation === "delete " + body.items.length + (body.items.length === 1 ? " item" : " items") && dest === null, 400, "confirmation_required", "Confirm deletion by typing: delete " + body.items.length + (body.items.length === 1 ? " item" : " items"))
    else WikiStudio.assert(dest !== null, 400, "destination_required", "Choose a destination folder (empty for the wiki root)")
    params = {items:body.items,collection:body.collection,to:route === "selection/move" ? dest : null,expectedRevision:body.expectedRevision,updateGitDestinations:body.updateGitDestinations,confirmation:body.confirmation || ""}
    operation = route === "selection/move" ? "wiki.selectionMove" : "wiki.selectionDelete"
  } else if (["graph/upgrade", "graph/resume", "graph/embeddings", "graph/reconcile"].indexOf(route) >= 0) {
    WikiStudio.fields(body, MiniAGraphBuild.fields.concat(["confirmExpensive"]))
    try {
      params = this.manager(w, false, function(wm) {
        if (route === "graph/resume") {
          WikiStudio.requireOperationModels("graph.resume", wm._graphResumeSettings(body))
          return clone(body)
        }
        return wm.graphBuildSettings(body).effective
      })
    }
    catch(e) { if (e.code === "model_required") throw e; WikiStudio.fail(400, "invalid_options", String(e.message || e)) }
    operation = route.replace("/", ".")
    if (operation === "graph.reconcile" && isUnDef(body.reconcile) && params.reconcile === "off") params.reconcile = "lexical"
    if (operation === "graph.upgrade" || operation === "graph.resume") {
      WikiStudio.assert(body.confirmExpensive === true, 400, "confirmation_required", "Select the explicit expensive graph upgrade")
      params.confirmExpensive = true
    }
  } else if (route === "graph/rebuild") {
    WikiStudio.fields(body, MiniAGraphBuild.fields.concat(["compact", "confirmation"]))
    WikiStudio.assert(isUnDef(body.compact) || isBoolean(body.compact), 400, "invalid_options", "Compact must be boolean")
    if (body.compact) WikiStudio.assert(body.confirmation && body.confirmation.externalProcessesStopped === true, 400, "offline_required", "Confirm external processes are stopped")
    try { params = this.manager(w, false, function(wm) { return wm.graphBuildSettings(body).effective }) }
    catch(e) { WikiStudio.fail(400, "invalid_options", String(e.message || e)) }
    params.compact = body.compact === true
    operation = "graph.build"
  } else if (route === "dreams") {
    WikiStudio.fields(body, ["mode", "options", "confirmation"])
    WikiStudio.assert(["plan", "apply", "repair", "reindex", "rebuild", "graph", "indexes", "reorg", "auto", "ontology"].indexOf(body.mode) >= 0, 400, "invalid_mode", "Unsupported dream mode")
    var o = body.options || {}
    WikiStudio.fields(o, ["dreamwikipolicy", "semantic", "organize", "instructions", "dreammaxsteps", "backup", "compact", "dryrun", "tuning", "rebuild", "ontology"])
    WikiStudio.assert(isUnDef(o.dreamwikipolicy) || ["manage", "preserve"].indexOf(o.dreamwikipolicy) >= 0, 400, "invalid_options", "Choose preserve or manage")
    WikiStudio.assert(body.mode!=="plan"||o.semantic!==true,400,"plan_model_free","Plan is model-free maintenance diagnostics; semantic extraction is unavailable in plan mode")
    ;["semantic", "backup", "compact", "dryrun"].forEach(function(k) { if (isDef(o[k])) WikiStudio.assert(isBoolean(o[k]), 400, "invalid_options", "Expected boolean: " + k) })
    WikiStudio.assert(!isDef(o.organize) || ["none", "topics"].indexOf(o.organize) >= 0, 400, "invalid_options", "Organization must be none or topics")
    WikiStudio.assert(!isDef(o.instructions) || isString(o.instructions) && o.instructions.length <= 8000, 400, "invalid_options", "Instructions exceed limit")
    WikiStudio.assert(!isDef(o.dreammaxsteps) || isNumber(o.dreammaxsteps) && o.dreammaxsteps >= 1 && o.dreammaxsteps <= 100 && Math.floor(o.dreammaxsteps) === o.dreammaxsteps, 400, "invalid_options", "Step budget must be 1–100")
    params = { semantic: o.semantic === true, organize: o.organize || "none", instructions: o.instructions || "", dreammaxsteps: o.dreammaxsteps || 40, compact: o.compact === true, dryrun: body.mode === "plan" || body.mode === "auto" && o.dryrun !== false, backup: true }
    params.dreamwikipolicy = MiniAWikiManager.dreamPolicy({ wikiroot: w.root, dreamwikipolicy: o.dreamwikipolicy })
    if (["reorg", "auto"].indexOf(body.mode) >= 0) {
      params.tuning = this.resolveTuning(w, body.mode, o.tuning || {})
      if (isDef(o.dreammaxsteps)) params.tuning.dreammaxsteps = o.dreammaxsteps
      params.dreammaxsteps = params.tuning.dreammaxsteps
    }
    if (body.mode === "reorg" && params.dreamwikipolicy !== "preserve") WikiStudio.assert(body.confirmation && body.confirmation.acknowledgeStructuralChanges === true, 400, "confirmation_required", "Reorg is a live structural edit, not a frozen plan. Explicit structural-change confirmation is required")
    if (o.compact === true) WikiStudio.assert(body.confirmation && body.confirmation.externalProcessesStopped === true, 400, "offline_required", "Stop external readers/writers and confirm before offline compaction")
    if (body.mode === "rebuild") {
      WikiStudio.fields(o.rebuild || {}, MiniAGraphBuild.fields)
      try { params.rebuild = MiniAGraphBuild.resolve(merge(o.rebuild || {}, { extraction: "semantic" })) }
      catch(e) { WikiStudio.fail(400, "invalid_options", String(e.message || e)) }
    }
    if (body.mode === "rebuild") WikiStudio.assert(body.confirmation && body.confirmation.externalProcessesStopped === true, 400, "offline_required", "Stop external writers before a full rebuild")
    WikiStudio.assert(isUnDef(o.ontology) || body.mode === "ontology", 400, "invalid_options", "Ontology options need the ontology mode")
    if (body.mode === "ontology") params = this.ontologyDreamParams(w, o, body.confirmation || {}, params.dreamwikipolicy)
    operation = "dream." + body.mode
  } else if (this.sourceOperation && ["ingestions", "absorptions", "maintenance"].indexOf(route) >= 0) {
    var spec = this.sourceOperation(w, route, body); operation = spec.operation; params = spec.params
  } else WikiStudio.fail(501, "operation_unavailable", "This operation has no safe adapter in this build")
  if (operation.indexOf("graph.") === 0 && operation !== "graph.resume") {
    WikiStudio.requireOperationModels(operation, body)
    params = WikiStudio.availableGraphOptions(params)
  }
  WikiStudio.requireOperationModels(operation, params)
  // Reject a new submission while a synchronous Studio page mutation holds the
  // same lock. Queued jobs then block subsequent page reads/writes.
  return WikiStudio.wikiLock(this.config.home, w.id, function() { self.registry.verify(w); return WikiStudioJobs.publicJob(jobs.submit(w, operation, params, req.headers["idempotency-key"], role)) })
}
// Validate an ontology refresh. Model proposals need the launch switch and consent for this job.
WikiStudioServer.prototype.ontologyDreamParams = function(w, options, confirmation, policy) {
  WikiStudio.assert(MiniAWikiManager.integrationSettings({}, w.root).wikiontology === true, 403, "ontology_disabled",
    "Start Studio with wikiontology=true")
  var o = options.ontology || {}
  WikiStudio.fields(options, ["dreamwikipolicy", "ontology", "dryrun"])
  WikiStudio.fields(o, ["proposals", "maxCalls", "maxTokens", "maxSeconds"])
  WikiStudio.assert(isUnDef(o.proposals) || isBoolean(o.proposals), 400, "invalid_options", "Expected boolean: proposals")
  var params = { dreamwikipolicy: policy, dryrun: options.dryrun === true, proposals: o.proposals === true }
  var maximums = { maxCalls: 32, maxTokens: 655360, maxSeconds: 1800 }
  Object.keys(maximums).forEach(function(k) {
    if (isUnDef(o[k])) return
    WikiStudio.assert(params.proposals && isNumber(o[k]) && Math.floor(o[k]) === o[k] && o[k] >= 1 && o[k] <= maximums[k],
      400, "invalid_options", "Expected a whole number from 1 to " + maximums[k] + ": " + k)
    params[k] = o[k]
  })
  if (params.proposals) {
    WikiStudio.assert(this.config.ontologyAdvisor === true && confirmation.modelAccess === true, 403, "advisor_disabled",
      "Confirm model access")
  }
  return params
}
WikiStudio.diffManifests = function(before, after) {
  var changes = [], deleted = [], created = []
  Object.keys(before).sort().forEach(function(p) { if (!after[p]) { deleted.push(p); changes.push({path:p,kind:"deleted",before:before[p].hash}) } else if (before[p].hash !== after[p].hash) changes.push({path:p,kind:"modified",before:before[p].hash,after:after[p].hash}) })
  Object.keys(after).sort().forEach(function(p) { if (!before[p]) { created.push(p); changes.push({path:p,kind:"created",after:after[p].hash}) } })
  var moves = []
  deleted.forEach(function(p) { created.forEach(function(q) { if (before[p].hash === after[q].hash) moves.push({from:p,to:q,kind:"equal-hash-move-candidate"}) }) })
  return { changedPageCount: changes.length, changes: changes.slice(0,500), moveCandidates: moves.slice(0,100), truncated: changes.length > 500 }
}
var wikiStudioRunWorker = function(config, id) {
  var jobs = new WikiStudioJobs(config), registry = new WikiStudioRegistry(config), j = jobs.get(id), started = false
  // Internal entrypoint is one-shot: completed/interrupted jobs are never replayed.
  if (j.status !== "acquiring-lock") return
  function phase(name, message) { jobs.update(id, { status: name === "running" ? "running" : name, phase: name }); jobs.event(id, name, message) }
  try {
    // Export under a shared lock so pages remain readable throughout generation.
    if (j.operation === "graph.export") {
      WikiStudio.wikiReadLock(config.home, j.wikiId, function() {
        var w = registry.verify(registry.get(j.wikiId))
        WikiStudio.authorize(j.role, "admin")
        WikiStudio.assert(w.root === j.root && w.identity === j.rootIdentity, 409, "root_changed", "Wiki root changed")
        if (jobs.get(id).cancelRequested) {
          jobs.update(id, { status: "cancelled", phase: "cancelled" })
          return
        }
        phase("running", "Generating offline graph HTML")
        var inputs = WikiStudio.graphInputs(config, w)
        WikiStudio.renderGraph(w, inputs, true)
        jobs.event(id, "completed", "Graph export ready")
        jobs.update(id, { status: "completed", phase: "completed", completedAt: WikiStudio.now() })
      })
      return
    }
    WikiStudio.wikiLockWait(config.home, j.wikiId, function() {
      var w = registry.verify(registry.get(j.wikiId)); WikiStudio.authorize(j.role, "admin", j.operation === "wiki.export" ? __ : w)
      WikiStudio.assert(w.root === j.root && w.identity === j.rootIdentity, 409, "root_changed", "Job root identity no longer matches registry")
      if (jobs.get(id).cancelRequested) { jobs.update(id, {status:"cancelled",phase:"cancelled"}); return }
      phase("preflight", "Checking root identity and file boundaries")
      var before = WikiStudio.scan(w.root, false), beforeState = WikiStudio.scan(w.root, true)
      WikiStudio.atomic(jobs.dir(id) + "/before.json", before)
      var operation = j.operation, params = j.params, needsBackup = /^(dream\.(apply|repair|indexes|rebuild|reorg)|ingest\.resume|absorb\.(apply|resume)|backup.restore)$/.test(operation) || operation === "dream.auto" && !params.dryrun || operation === "ingest.run" && !params.dryrun
      if (operation === "graph.resume") {
        new WikiStudioServer(config).manager(w, false, function(wm) {
          WikiStudio.requireOperationModels(operation, wm._graphResumeSettings(params))
        }, { skipBootstrap: true })
      }
      WikiStudio.requireOperationModels(operation, params)
      if(!/^(ingest\.(recovery|resume|discard)|absorb\.(status|show|resume)|backup\.)/.test(operation)) WikiStudio.assert(WikiStudio.pending(w.root).length===0,423,"recovery_pending","Pending engine journal must be reviewed/resumed before a new operation")
      var backup
      if (needsBackup) {
        WikiStudio.assert(isFunction(WikiStudio.snapshot), 501, "backup_unavailable", "Verified snapshots are required before this operation")
        phase("backup", "Creating and verifying a full pre-operation snapshot")
        backup = WikiStudio.snapshot(config, w, id); jobs.update(id, { backupId: backup.id })
      }
      // No mid-engine kill: cancellation after this checkpoint may finish with
      // writes. The final status always reflects the real result.
      if (jobs.get(id).cancelRequested) { jobs.update(id,{status:"cancelled",phase:"cancelled"}); return }
      // Full rebuild keeps its effective graph options in the nested rebuild parameters.
      var graphOptions = operation === "dream.rebuild" ? params.rebuild || {} : params
      var semanticMessage = graphOptions.extraction === "semantic" || params.semantic === true ? "enabled" : "using engine defaults"
      if (graphOptions.extraction === "structural" || isUnDef(graphOptions.extraction) && params.semantic === false) semanticMessage = "disabled"
      if (graphOptions.extraction === "semantic" && graphOptions.modelHelp === "off") semanticMessage = "enabled; model enrichment disabled"
      phase("running", "Executing the existing Mini-A engine; semantic extraction " + semanticMessage)
      started = true
      var result = wikiStudioExecute(config, w, j, function(msg) { jobs.event(id, "running", msg) }, backup)
      if (/^wiki\.(folder|selection)/.test(operation)) { var updated = jobs.get(id); if (updated.backupId) backup = WikiStudio.json(WikiStudio.backupPath(config,w,updated.backupId) + "/manifest.json") }
      phase("refreshing", "Closing engine readers and comparing Markdown manifests")
      registry.verify(w)
      var after = WikiStudio.scan(w.root, false), diff = WikiStudio.diffManifests(before, after)
      if(isFunction(WikiStudio.contentDiffs)) diff=WikiStudio.contentDiffs(config,w,backup,diff)
      WikiStudio.atomic(jobs.dir(id) + "/after.json", after); WikiStudio.atomic(jobs.dir(id) + "/changes.json", diff)
      if (operation === "dream.plan") WikiStudio.assert(WikiStudio.fingerprint(beforeState) === WikiStudio.fingerprint(WikiStudio.scan(w.root,true)), 500, "plan_mutated", "Maintenance preview unexpectedly changed wiki files")
      var draftHash = operation === "collection.draft" && isString(result.content) ? sha256(result.content) : __
      result = MiniAWikiOps.sanitize(result || {ok:false}, {model:String(getEnv("OAF_MODEL")||""),modeldec:String(getEnv("OAF_LC_MODEL")||"")})
      if (draftHash && sha256(result.content) !== draftHash) {
        result.partial = true
        result.warning = "The generated draft contains redacted material. Review the sources before running a narrower selection."
      }
      var outcomes = [result].concat(isMap(result.result) ? [result.result] : [])
      var cancelled = outcomes.some(function(r) { return r.status === "cancelled" || r.cancelled === true })
      var failed = outcomes.some(function(r) { return r.ok === false || r.status === "failed" })
      var partial = outcomes.some(function(r) { return r.partial === true || ["partial", "blocked"].indexOf(r.status) >= 0 || r.sync_complete === false && !params.dryrun })
      var indexApprovalBlocked = operation === "ingest.run" && ["index-replacement-required", "stale-index-preview"].indexOf(result.reason) >= 0
      var status = cancelled ? "cancelled" : failed ? (operation === "dream.ontology" || indexApprovalBlocked || /^wiki\.(folder|selection)/.test(operation) && result.recovery_pending === false ? "failed" : "recovery-required") : partial ? "partial" : "completed"
      var serialized = JSON.stringify(result)
      if (serialized.length > 1048576) {
        var summary = {warning:"Engine result exceeded retention limit; inspect local engine artifacts", truncated:true, terminalStatus:status}
        ;["ok", "policy", "status", "partial", "sync_complete", "recovery_pending", "cancelled", "outcome"].forEach(function(key) { if (isDef(result[key])) summary[key] = result[key] })
        if (isMap(result.result)) {
          summary.result = {}
          ;["ok", "policy", "status", "partial", "sync_complete", "recovery_pending", "cancelled", "outcome"].forEach(function(key) { if (isDef(result.result[key])) summary.result[key] = result.result[key] })
        }
        result = summary
      }
      WikiStudio.atomic(jobs.dir(id) + "/result.json", result)
      // Report the engine outcome separately from changes to authoritative Markdown.
      var finalMessage = "Operation " + status
      if (params.dreamwikipolicy) finalMessage += " · Write policy " + params.dreamwikipolicy
      var graphResult = isNumber(result.sectionsTotal) ? result : result.graph_build || result.graph || (isMap(result.result) ? result.result.graph_build || result.result.graph : __)
      if (isMap(graphResult)) {
        if (isString(graphResult.status)) finalMessage += "; graph status: " + graphResult.status
        if (isNumber(graphResult.pending)) finalMessage += "; " + graphResult.pending + " pages with unfinished enrichment"
        if (isNumber(graphResult.failed)) finalMessage += "; " + graphResult.failed + " failed section extractions"
        if (graphResult.retryRequired === true) finalMessage += graphResult.reconciliation && graphResult.reconciliation.retryRequired ? "; deferred pairs require Retry failed relationship validation" : "; deferred sections require Retry failed sections"
        if (graphResult.resumable === true) finalMessage += "; enrichment can be resumed"
      }
      finalMessage += ". Changed Markdown paths: " + diff.changedPageCount
      // Activity stops polling at terminal status, so publish its final log entry first.
      jobs.event(id, status, finalMessage)
      jobs.update(id, { status: status, phase: status, completedAt: WikiStudio.now(), changedPageCount: diff.changedPageCount })
    })
  } catch(e) {
    jobs.event(id,"failed",e.status ? e.message : "Engine failed; inspect recovery artifacts", "error")
    // A manual snapshot rejected by its quota never changes the wiki.
    var recoveryRequired = started && !["collection.draft", "dream.ontology"].includes(j.operation) && !(j.operation === "backup.snapshot" && e.code === "backup_limit")
    jobs.update(id, {status: recoveryRequired ? "recovery-required" : "failed",phase:"failed",completedAt:WikiStudio.now(),error: e.code || "engine_error",warning: e.status ? WikiStudio.redact(e.message) : "Worker failed. Inspect engine recovery; partial writes may remain."})
  }
}
var wikiStudioExecute = function(config, w, job, logFn, backup) {
  var p = job.params, operation = job.operation
  if (operation === "collection.draft") return WikiStudio.collectionDraft(config, w, job, logFn)
  var a = { wikiroot: w.root, wikiaccess: "rw", wikiretrievalv2: true, usewikigraph: w.graph.enabled, wikigraphsemantic: isDef(p.semantic) ? p.semantic === true : __, dreammaxsteps: p.dreammaxsteps || 40 }
  if (isDef(p.dreamwikipolicy)) a.dreamwikipolicy = p.dreamwikipolicy
  Object.keys(p.tuning || {}).forEach(function(key) { a[key] = p.tuning[key] })
  // A writable manager may bootstrap an empty registered directory even for a
  // preview. Plan must open a reader and must never bootstrap Markdown/state.
  if (operation === "dream.plan" || operation === "dream.auto" && p.dryrun) a.wikiaccess = "ro"
  var models = WikiStudio.modelAvailability().actions
  if (!models.dreamRepair && operation === "dream.auto") a.dreamwikillm = false
  if (w.graph.enabled && operation.indexOf("dream.") === 0 && p.dryrun !== true) {
    var server = new WikiStudioServer(config)
    var configuredGraph = server.manager(w, false, function(wm) { return wm.graphBuildSettings({}).effective }, { skipBootstrap: true })
    var supportedGraph = WikiStudio.availableGraphOptions(configuredGraph)
    ;["reconcile", "reconcileLlm"].forEach(function(key) { a["wikigraph" + key.toLowerCase()] = supportedGraph[key] })
  }
  // The listener checked the advisor switch and the confirmation before saving this job.
  if (operation === "dream.ontology" && p.proposals === true) a.wikiontologyadvisor = true
  if (operation === "dream.reorg") { a.dreamwikireorg = true; a.dreamwikiapproval = "auto" }
  var params = operation.indexOf("graph.") === 0 ? clone(p) : operation.indexOf("dream.") === 0 ? {dryrun:p.dryrun === true} : {}
  if (operation === "graph.build") delete params.compact
  if (operation === "dream.rebuild") params.rebuild = p.rebuild
  if (operation === "dream.ontology") {
    ;["proposals", "maxCalls", "maxTokens", "maxSeconds"].forEach(function(k) {
      if (isDef(p[k])) params[k] = p[k]
    })
  }
  if (operation === "dream.reorg") { params.instructions = p.instructions; params.organize = p.organize }
  if (operation === "wiki.folderMove" || operation === "wiki.folderDelete") {
    var wm = new MiniAWikiManager({ root: w.root, backend: "fs", access: "rw", skipBootstrap: true,
      usegraph: w.graph.enabled, wikiretrievalv2: w.retrieval.v2 !== false, wikilexical: WikiStudio.writerLexicalConfig(w) })
    try {
      var folderOptions = { expectedRevision: p.expectedRevision, confirmation: p.confirmation, onProgress: logFn,
        gitConfig: config, updateGitDestinations: p.updateGitDestinations, snapshot: function() {
        var info = WikiStudio.snapshot(config,w,job.id)
        new WikiStudioJobs(config).update(job.id,{backupId:info.id})
        return info
      }}
      return operation === "wiki.folderMove" ? wm.moveFolder(p.from,p.to,folderOptions) : wm.deleteFolder(p.from,folderOptions)
    } finally { wm.close() }
  }
  if (operation === "wiki.selectionMove" || operation === "wiki.selectionDelete") {
    if (isDef(p.collection)) WikiStudio.verifyCollectionCleanup(w, p.items, p.collection)
    var sm = new MiniAWikiManager({ root: w.root, backend: "fs", access: "rw", skipBootstrap: true,
      usegraph: w.graph.enabled, wikiretrievalv2: w.retrieval.v2 !== false, wikilexical: WikiStudio.writerLexicalConfig(w) })
    try {
      var selectionOptions = { expectedRevision: p.expectedRevision, confirmation: p.confirmation, onProgress: logFn,
        gitConfig: config, updateGitDestinations: p.updateGitDestinations, snapshot: function() {
        var info = WikiStudio.snapshot(config,w,job.id)
        new WikiStudioJobs(config).update(job.id,{backupId:info.id})
        return info
      }}
      return operation === "wiki.selectionMove" ? sm.moveSelection(p.items,p.to,selectionOptions) : sm.deleteSelection(p.items,selectionOptions)
    } finally { sm.close() }
  }
  if (isFunction(WikiStudio.executeSource) && /^(ingest|absorb|backup|wiki)\./.test(operation)) {
    var sourceJobs = new WikiStudioJobs(config)
    return WikiStudio.executeSource(config, w, job, logFn, backup, function() { return sourceJobs.get(job.id).cancelRequested === true })
  }
  WikiStudio.assert(/^graph\.(build|reconcile|upgrade|resume|embeddings)$/.test(operation) || /^dream\.(plan|apply|repair|reindex|rebuild|graph|indexes|auto|reorg|ontology)$/.test(operation), 400, "invalid_operation", "Worker operation is not allowlisted")
  if (a.wikiaccess === "rw" && isUnDef(a.wikilexical)) a.wikilexical = WikiStudio.writerLexicalConfig(w)
  var runner = new MiniAWikiOps(a,logFn)
  // Each refresh pass is saved, so a cancelled job stops between passes and can be repeated.
  if (operation === "dream.ontology") {
    var ontologyJobs = new WikiStudioJobs(config)
    runner.isCancelled = function() { return ontologyJobs.get(job.id).cancelRequested === true }
  }
  if (operation.indexOf("graph.") === 0 || operation === "dream.rebuild" || operation === "dream.graph") {
    var jobs = new WikiStudioJobs(config)
    // Reuse Studio's credential redaction before retaining a bounded exception sample.
    runner.formatModelError = function(error) {
      return WikiStudio.redact(String(error)).replace(/https?:\/\/[^\s"']+/gi, "[url]").substring(0, 500)
    }
    var reportedModelErrors = {}
    runner.isCancelled = function() { return jobs.get(job.id).cancelRequested === true }
    // Keep structured diagnostics while explaining page visits and section failures in the event log.
    runner.onGraphProgress = function(progress) {
      jobs.update(job.id, { progress: progress })
      var errors = (isMap(progress.graph) ? progress.graph : progress).modelErrors || {}
      Object.keys(errors).forEach(function(role) {
        if (reportedModelErrors[role]) return
        reportedModelErrors[role] = true
        logFn("Graph model error (" + role + "): " + errors[role])
      })
      var graph = isMap(progress.graph) ? progress.graph : progress
      if (isString(graph.stage)) {
        var message = "Graph " + graph.stage
        if (isNumber(graph.processed)) message += "; pages visited: " + graph.processed + (isNumber(progress.total) ? "/" + progress.total : "")
        if (isNumber(graph.sectionsTotal)) message += "; completed sections: " + graph.sectionsCompleted + "/" + graph.sectionsTotal
        if (isNumber(graph.failedAttempts)) message += "; failed attempts: " + graph.failedAttempts
        if (isNumber(graph.deferredSections)) message += "; deferred sections: " + graph.deferredSections
        if (isNumber(graph.relationshipsAccepted)) message += "; accepted relationships: " + graph.relationshipsAccepted
        if (isMap(graph.callsByRole)) message += "; calls by role: " + af.toSLON(graph.callsByRole)
        if (isNumber(graph.failed)) message += "; failed section extractions: " + graph.failed
        if (isMap(graph.failureReasons)) message += "; failure reasons: " + af.toSLON(graph.failureReasons)
        if (isNumber(graph.calls)) message += "; model calls: " + graph.calls
        if (isNumber(graph.estimatedTokens)) message += "; estimated token budget used: " + graph.estimatedTokens + (isMap(graph.effective) ? "/" + graph.effective.maxTokens : "")
        if (isString(progress.path)) message += "; page: " + progress.path
        if (isString(graph.status)) message += "; status: " + graph.status
        if (graph.stage === "complete" && isNumber(graph.pending)) message += "; pages with unfinished enrichment: " + graph.pending
        if (graph.retryRequired === true) message += "; deferred sections require Retry failed sections"
        if (graph.resumable === true) message += "; enrichment can be resumed"
        logFn(message)
      } else {
        logFn(af.toSLON(progress))
      }
    }
  }
  var result = runner.execute(runner.spec(operation,params), {confirm:true,backupconfirmed:!!backup})
  if (result.ok !== false && p.compact && operation !== "dream.plan" && !p.dryrun) {
    var compact = runner.execute(runner.spec("wiki.compact",{dryRun:false,offline:true}),{confirm:true})
    result.compaction = compact; if (compact.ok === false) result.ok = false
  }
  return result
}
