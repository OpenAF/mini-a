// Combine the engine's saved files with Studio's persisted approval records.
WikiStudioServer.prototype.savedPlans = function(w, jobs, query) {
  var base = w.root + "/.mini-a-wiki-absorb", dir = base + "/plans"
  WikiStudio.noLinks(dir)
  var entries = io.fileExists(dir) ? io.listFiles(dir).files.filter(function(file) {
    return file.isFile && /^[a-f0-9]{64}\.json$/.test(file.filename)
  }) : []
  entries.sort(function(a, b) { return Number(b.lastModified) - Number(a.lastModified) || a.filename.localeCompare(b.filename) })
  var page = WikiStudioServer.paginate(entries, query)
  if (!page.items.length) return page
  var journal = WikiStudio.json(base + "/journal.json", null)
  var pending = WikiStudio.pending(w.root).length > 0
  var approved = {}
  jobs.list().filter(function(job) {
    return job.wikiId === w.id && job.operation === "absorb.plan" && job.status === "completed" && job.rootIdentity === w.identity
  }).forEach(function(job) {
    var result = WikiStudio.json(jobs.dir(job.id) + "/result.json", {})
    if (result.id && result.plan) approved[result.id] = true
  })
  page.items = page.items.map(function(file) {
    var id = file.filename.slice(0, -5), plan = WikiStudio.json(dir + "/" + file.filename).plan
    var approval = WikiStudio.json(jobs.planReceiptPath(w.id, id), {})
    var reviewed = approved[id] || approval.wikiId === w.id && approval.rootIdentity === w.identity
    var receipt = WikiStudio.json(base + "/receipts/" + id + ".json", null)
    var resumable = journal && journal.id === id
    var actions = ["show"]
    if (resumable && reviewed) actions.push("resume")
    if (!pending && !receipt && reviewed && plan.status === "planned") actions.push("apply")
    if (!pending) actions.push("delete")
    return { id: id, createdAt: plan.created, status: resumable ? "Recovery pending" : receipt ? "Applied" : plan.status, actions: actions }
  })
  return page
}

// Only trusted source registrations and registered wiki roots reach engine args.
WikiStudioServer.prototype.sourceOperation = function(w, route, body) {
  if (route === "ingestions") {
    if(body.action) {
      WikiStudio.fields(body,["action","recoveryId"])
      WikiStudio.assert(["recovery","resume","discard"].indexOf(body.action)>=0,400,"invalid_action","Invalid recovery action")
      if(body.action!=="recovery")WikiStudio.assert(isString(body.recoveryId)&&/^[a-zA-Z0-9_-]{1,160}$/.test(body.recoveryId),400,"invalid_recovery","Select a recovery ID")
      return {operation:"ingest."+body.action,params:body.action==="recovery"?{}:{id:body.recoveryId}}
    }
    WikiStudio.fields(body,["sourceId","revision","preview","options","confirmation","expectedModelSkips","indexReplacements"])
    var source=this.sourceGet(w,body.sourceId); WikiStudio.assert(source,404,"source_not_found","Source not found")
    WikiStudio.assert(body.revision===source.revision,409,"stale_source","Select the current immutable source revision")
    var modelSkips = body.expectedModelSkips
    var indexReplacements = body.indexReplacements
    WikiStudio.assert(isUnDef(indexReplacements) || body.preview === false && isArray(indexReplacements) &&
      indexReplacements.length <= 2000 && indexReplacements.every(function(value) {
        return isString(value) && /^[a-f0-9]{64}$/.test(value)
      }), 400, "invalid_preview", "Preview again before replacing indexes")
    WikiStudio.assert(isUnDef(modelSkips) || isArray(modelSkips) && modelSkips.length <= 2000 && modelSkips.every(function(path) {
      return isString(path) && Object.prototype.hasOwnProperty.call(source.files || {}, path)
    }), 400, "invalid_preview", "Preview again before importing")
    var models = WikiStudio.modelAvailability().actions
    var o=body.options||{}; WikiStudio.fields(o,["mode","layout","indexpolicy","section","include","exclude","excluderegex","prune","semantic","maxfiles","maxfilesize","tuning","force","officeparts","officeSelections","officeReceipts","officeView","officeGrouped"].concat(Object.keys(MiniAGraphBuild.reconcileDefaults)))
    WikiStudio.assert(!isDef(body.preview)||isBoolean(body.preview),400,"invalid_options","Preview must be boolean")
    WikiStudio.assert(!isDef(o.mode)||["auto","normalize","raw","distill"].indexOf(o.mode)>=0,400,"invalid_options","Unsupported ingestion mode")
    WikiStudio.assert(isUnDef(o.officeparts) || ["auto", "always", "off"].indexOf(o.officeparts) >= 0,
      400, "invalid_options", "Unsupported Office extraction policy")
    WikiStudio.assert(!isDef(o.layout)||["source","flat"].indexOf(o.layout)>=0,400,"invalid_options","Unsupported ingestion layout")
    WikiStudio.assert(isUnDef(o.indexpolicy) || ["preserve", "manage"].indexOf(o.indexpolicy) >= 0,
      400, "invalid_options", "Unsupported index policy")
    // Use the logical source identity instead of the private staging directory name.
    var section=o.section||source.id
    WikiStudio.pagePath(section,false)
    ;["include","exclude"].forEach(function(k){ if(isDef(o[k])) WikiStudio.assert(isString(o[k])&&o[k].length<=1000&&!/[\x00-\x1f]/.test(o[k]),400,"invalid_options","Invalid include/exclude patterns") })
    ;["prune","semantic"].forEach(function(k){if(isDef(o[k]))WikiStudio.assert(isBoolean(o[k]),400,"invalid_options","Expected boolean")})
    var filters
    try { filters = __miniAIngestPatterns((source.excludeRegex || []).concat(__miniAIngestPatterns(o.excluderegex).values)).values }
    catch(error) { WikiStudio.fail(400, "invalid_options", __miniAErrMsg(error)) }
    filters = filters.filter(function(pattern, index) { return filters.indexOf(pattern) === index })
    var graphOverrides = {}
    Object.keys(MiniAGraphBuild.reconcileDefaults).forEach(function(key) {
      if (isDef(o[key])) graphOverrides[key] = o[key]
    })
    try { this.manager(w, false, function(wm) { return wm.graphBuildSettings(graphOverrides) }) }
    catch(error) { WikiStudio.fail(400, "invalid_options", String(error.message || error)) }
    var overrides = clone(o.tuning || {})
    ;["maxfiles", "maxfilesize"].forEach(function(key) {
      if (Object.prototype.hasOwnProperty.call(o, key)) overrides[key] = o[key]
    })
    var tuning = this.resolveTuning(w, "ingestion", overrides)
    var ordinaryBytes = this.config.maxSourceBytes
    var officeBytes = this.config.maxOfficeSourceBytes || ordinaryBytes
    if (isDef(o.officeGrouped)) WikiStudio.assert(isBoolean(o.officeGrouped), 400, "invalid_selection", "Office grouping must be boolean")
    if (isDef(o.officeView)) WikiStudio.assert(body.preview === true && ["pages", "headings"].indexOf(o.officeView) >= 0, 400, "invalid_preview", "Choose a Word preview mode")
    if (isDef(o.officeReceipts)) WikiStudio.assert(isMap(o.officeReceipts) && Object.keys(o.officeReceipts).every(function(path) {
      return Object.prototype.hasOwnProperty.call(source.files, path) && /^[a-f0-9]{64}$/.test(o.officeReceipts[path])
    }), 400, "invalid_preview", "Invalid Office preview receipt")
    if (isDef(o.officeSelections)) {
      WikiStudio.assert(isMap(o.officeSelections), 400, "invalid_selection", "Expected Office document selections")
      Object.keys(o.officeSelections).forEach(function(path) {
        var choice = o.officeSelections[path]
        WikiStudio.assert(Object.prototype.hasOwnProperty.call(source.files, path) && /\.(docx?|pptx?|xlsx?)$/i.test(path) && isMap(choice) &&
          (isUnDef(choice.excludedParts) || isArray(choice.excludedParts) && choice.excludedParts.length <= 16384 && choice.excludedParts.every(function(n) { return isNumber(n) && Math.floor(n) === n && n > 0 })) &&
          isString(choice.digest) && /^[a-f0-9]{64}$/.test(choice.digest) && isArray(choice.groups) && choice.groups.length <= 16384 &&
          choice.groups.every(function(group) {
            return isMap(group) && isString(group.name) && group.name.length > 0 && group.name.length <= 1024 &&
              isArray(group.ids) && group.ids.length > 0 && group.ids.every(function(id) { return isNumber(id) && id >= 1 && Math.floor(id) === id })
          }), 400, "invalid_selection", "Preview this Office file and choose its dividers again")
      })
    }
    var officeParts = o.officeparts || "auto"
    var inherited = isUnDef(tuning.maxfilesize)
    var fileBytes = inherited ? ordinaryBytes : Math.min(tuning.maxfilesize, ordinaryBytes)
    var officeFileBytes = inherited ? officeBytes : Math.min(tuning.maxfilesize, officeBytes)
    var officeRequiresParts = inherited && officeParts === "off" && officeFileBytes > fileBytes
    if (officeRequiresParts) officeFileBytes = fileBytes
    WikiStudio.assert(isUnDef(o.force) || isBoolean(o.force), 400, "invalid_options", "Force must be boolean")
    if(o.prune===true) WikiStudio.assert(body.confirmation&&body.confirmation.acknowledgePrune===true,400,"confirmation_required","Explicit prune confirmation required; empty-source authorization is not available")
    return {
      operation: "ingest.run",
      params: {
        git: source.git,
        gitExclusions: source.git ? source.excludeRegex : __,
        graphOverrides: graphOverrides,
        sourceId: source.id,
        sourceName: source.name,
        revision: source.revision,
        excluderegex: filters,
        remoteSpec: source.remote && source.remote.spec,
        sourceLinks: source.remote && source.remote.links,
        skippedSources: source.remote && source.remote.skipped,
        staging: source.staging,
        inventoryChecksum: source.inventoryChecksum,
        dryrun: body.preview !== false,
        mode: o.mode || (models.distill ? "auto" : "normalize"),
        expectedModelSkips: modelSkips,
        indexReplacements: indexReplacements,
        indexpolicy: o.indexpolicy || "preserve",
        layout: o.layout || "source",
        section: section,
        include: o.include || "",
        exclude: o.exclude || "",
        prune: o.prune === true,
        semantic: o.semantic === true,
        tuning: tuning,
        force: o.force === true,
        officeGrouped: o.officeGrouped,
        officeView: o.officeView,
        officeReceipts: o.officeReceipts,
        officeSelections: o.officeSelections,
        officeparts: officeParts,
        maxfiles: tuning.maxfiles,
        maxfilesize: fileBytes,
        maxofficefilesize: officeFileBytes,
        officeRequiresParts: officeRequiresParts
      }
    }
  }
  if(route==="absorptions") {
    WikiStudio.fields(body,["action","sourceWikiIds","paths","tags","topic","exclude","planId","confirmation","tuning"])
    WikiStudio.assert(["plan","show","apply","status","resume","delete","cancel"].indexOf(body.action)>=0,400,"invalid_action","Unsupported absorption action")
    if(["apply","resume"].indexOf(body.action)>=0)WikiStudio.assert(body.confirmation&&body.confirmation.applySavedPlan===true,400,"confirmation_required","Confirm applying the saved plan")
    var p={sourceIdentities:{}}
    if(body.action==="plan") {
      WikiStudio.assert(isArray(body.sourceWikiIds)&&body.sourceWikiIds.length>0&&body.sourceWikiIds.length<=10,400,"invalid_sources","Select 1–10 registered source wikis")
      ;["paths","tags","exclude"].forEach(function(k){if(isDef(body[k]))WikiStudio.assert(isArray(body[k])&&body[k].length<=100&&body[k].every(function(v){return isString(v)&&v.length<=512&&!/[\x00-\x1f]/.test(v)}),400,"invalid_selector","Invalid selectors")})
      WikiStudio.assert(!isDef(body.topic)||isString(body.topic)&&body.topic.length<=1000,400,"invalid_selector","Invalid topic")
      var self=this
      p.tuning=this.resolveTuning(w,"absorption",body.tuning||{})
      p.spec={sources:body.sourceWikiIds.map(function(id){var source=self.registry.verify(self.registry.get(id));WikiStudio.assert(source.id!==w.id&&!WikiStudio.inside(source.root,w.root)&&!WikiStudio.inside(w.root,source.root),400,"source_overlap","Source and destination cannot overlap");p.sourceIdentities[source.id]={root:source.root,identity:source.identity};return {id:source.id,root:source.root,all:!body.paths&&!body.tags&&!body.topic,paths:body.paths||[],tags:body.tags||[],topic:body.topic||"",exclude:body.exclude||[]} })}
    } else if(body.action!=="status") { WikiStudio.assert(isString(body.planId)&&/^[a-zA-Z0-9_-]{1,160}$/.test(body.planId),400,"invalid_plan","Select a saved plan ID"); p.id=body.planId }
    if(["apply","resume"].indexOf(body.action)>=0) {
      var jobs=this.jobs||new WikiStudioJobs(this.config),matches=jobs.list().filter(function(j){if(j.wikiId!==w.id||j.operation!=="absorb.plan"||j.status!=="completed")return false;var result=WikiStudio.json(jobs.dir(j.id)+"/result.json",{});return result.id===p.id&&!!result.plan})
      var receipt = WikiStudio.json(jobs.planReceiptPath(w.id, p.id))
      WikiStudio.assert(matches.length > 0 || receipt && receipt.wikiId === w.id && receipt.rootIdentity === w.identity,409,"plan_not_reviewed","Apply/resume requires a completed plan generated through Studio")
      p.sourceIdentities=matches.length ? matches[0].params.sourceIdentities : receipt.sourceIdentities
    }
    return {operation:"absorb."+body.action,params:p}
  }
  if(route==="maintenance") {
    WikiStudio.fields(body,["action","externalProcessesStopped"])
    WikiStudio.assert(["reindex","indexes","compact"].indexOf(body.action)>=0,400,"invalid_action","Unsupported maintenance action")
    if(body.action==="compact")WikiStudio.assert(body.externalProcessesStopped===true,400,"offline_required","Stop external processes before compaction")
    return {operation:body.action==="indexes"?"dream.indexes":"wiki."+body.action,params:body.action==="compact"?{dryRun:false,offline:true}:{semantic:false}}
  }
  WikiStudio.fail(400,"invalid_operation","Unsupported source operation")
}
WikiStudio.executeSource = function(config,w,job,logFn,backup,isCancelled) {
  var op=job.operation,p=job.params
  if(op==="backup.snapshot") return {ok:true,backupId:WikiStudio.snapshot(config,w,job.id).id}
  if(op==="backup.restore") return WikiStudio.restore(config,w,job,backup)
  if(op==="wiki.export") return WikiStudio.exportWiki(config,w,job,logFn)
  var a = { wikiroot: w.root, wikiaccess: "rw", usewikigraph: w.graph.enabled,
    wikigraphsemantic: p.semantic === true, wikiretrievalv2: true, wikilexical: WikiStudio.writerLexicalConfig(w) }
  var params = {}
  Object.keys(p.graphOverrides || {}).forEach(function(key) {
    if (Object.prototype.hasOwnProperty.call(MiniAGraphBuild.reconcileDefaults, key)) a["wikigraph" + key.toLowerCase()] = p.graphOverrides[key]
  })
  Object.keys(p.tuning || {}).forEach(function(key) { if (/^(wiki|absorb)/.test(key)) a[key] = p.tuning[key] })
  if(op==="ingest.run") {
    WikiStudio.assert(WikiStudio.inside(p.staging,config.home+"/sources/uploads"),400,"invalid_source","Source staging leaves trusted area")
    var inventory = WikiStudio.scanSource(config, p.staging, false, false)
    WikiStudio.assert(WikiStudio.fingerprint(inventory)===p.inventoryChecksum,409,"source_changed","Immutable staging revision changed; upload it again")
    WikiStudio.assert(Object.keys(inventory).length<=p.maxfiles,413,"source_limit","Source exceeds selected file-count limit")
    var server = new WikiStudioServer(config)
    var effective = server.manager(w, false, function(wm) { return wm.graphBuildSettings(p.graphOverrides || {}).effective }, { skipBootstrap: true })
    var graph = WikiStudio.availableGraphOptions(effective)
    ;["reconcile", "reconcileLlm", "modelHelp"].forEach(function(key) { a["wikigraph" + key.toLowerCase()] = graph[key] })
    params={studiosource:true,visionavailable:WikiStudio.modelAvailability().actions.vision,expectedmodelskips:p.expectedModelSkips,replaceindex:p.indexReplacements,indexpolicy:p.indexpolicy,source:p.staging,sourceid:w.id+"--"+p.sourceId,mode:p.mode,layout:p.layout,section:p.section,dryrun:p.dryrun,include:p.include,exclude:p.exclude,prune:p.prune,maxfilekb:p.maxfilesize/1024,chunkchars:p.tuning?p.tuning.chunkchars:24000,concurrency:p.tuning?p.tuning.concurrency:4,force:p.force===true,officegrouped:p.officeGrouped,officeview:p.officeView,officereceipts:p.officeReceipts,officeselections:p.officeSelections,officeparts:p.officeparts || "auto",maxstagebytes:config.maxStageBytes || 268435456,excluderegex:p.excluderegex,linkspec:p.remoteSpec,sourcelinks:p.sourceLinks,skippedsources:p.skippedSources}
    if (isNumber(p.maxofficefilesize)) params.maxofficefilekb = p.maxofficefilesize / 1024
    if (p.officeRequiresParts === true) params.officerequiresparts = true
  } else if(/^ingest\.(recovery|resume|discard)$/.test(op))params=p.id?{id:p.id}:{}
  else if(op.indexOf("absorb.")===0) {
    params=p.spec?{spec:p.spec}:p.id?{id:p.id}:{}
    if(p.spec) p.spec.sources.forEach(function(source){WikiStudio.noLinks(source.root);WikiStudio.scan(source.root,true)})
  } else if(op==="wiki.reindex") params={}
  else if(op==="wiki.compact")params={dryRun:false,offline:true}
  else WikiStudio.fail(400,"invalid_operation","Source operation not allowlisted")
  var runner=new MiniAWikiOps(a,logFn),result
  if (op === "ingest.run" && p.git?.repository && !p.dryrun) {
    var revisionDir = config.home + "/sources/uploads/" + WikiStudio.name(p.revision)
    runner.ingestGitSnapshot = WikiStudio.json(revisionDir + "/git-tree.json", null)
    if (!runner.ingestGitSnapshot) {
      // Retained sources created before Git tracking still have verified file digests.
      runner.ingestGitSnapshot = { git: p.git, legacy: true, excludeRegex: p.gitExclusions,
        files: Object.keys(inventory).map(path => ({ path: path, blob: inventory[path].hash })) }
    }
  }
  runner.isCancelled = isCancelled
  runner.ingestRemoteConnectionOptions = function(spec) {
    return new WikiStudioServer(config).remoteSourceOptions(w, spec)
  }
  function run(){return runner.execute(runner.spec(op,params),{confirm:true})}
  var ids=Object.keys(p.sourceIdentities||{}).sort(),registry=new WikiStudioRegistry(config)
  function locked(index){if(index===ids.length)return run();var id=ids[index];return WikiStudio.wikiLock(config.home,id,function(){var source=registry.verify(registry.get(id)),expected=p.sourceIdentities[id];WikiStudio.assert(source.root===expected.root&&source.identity===expected.identity,409,"source_changed","Absorption source root identity changed; replan");return locked(index+1)})}
  result=locked(0)
  if(op==="ingest.run") {
    new WikiStudioServer(config).sourceUpdateRun(w, job, result)
  }
  return result
}

WikiStudioServer.prototype.sourceUpdateRun = function(w, job, result) {
  var self = this, p = job.params
  return WikiStudio.sourceLock(this.config.home, w.id, p.sourceId, function() {
    var record = self.sourceGet(w, p.sourceId)
    if (!record || record.revision !== p.revision) return false

    // A successful ad-hoc import is done with its source: discard it instead of keeping it
    var skipped = (result.skipped_model || []).length || (result.skipped_oversized || []).length
    if (record.adhoc === true && !p.dryrun && isMap(result) && result.ok !== false && !skipped) {
      self.sourcePurge(w, record)
      return true
    }

    // Keep associations alongside the sealed revision, independent of later updates.
    if (!p.dryrun && result.ok && isArray(result.sourcePages) && result.sourcePages.length) {
      var file = self.config.home + "/sources/uploads/" + record.revision + "/discovery-pages.json"
      var pages = WikiStudio.json(file, {})
      result.sourcePages.forEach(function(entry) {
        if (!Object.prototype.hasOwnProperty.call(record.files, entry.path)) return
        pages[sha256(entry.path)] = { page: entry.page, hash: entry.hash, job: job.id }
      })
      WikiStudio.atomic(file, pages)
    }
    record.lastRun = job.id
    record.lastStatus = result.status === "cancelled" ? "cancelled" : result.ok === false ? "failed" : p.dryrun ? "previewed" : skipped ? "partially-imported" : "ingested"
    record.lastInventoryChecksum = p.inventoryChecksum
    WikiStudio.atomic(self.sourcePath(w, p.sourceId), record)
    return true
  })
}

// Resolve actual writes from the current retained revision, never a browser-supplied path.
WikiStudioServer.prototype.discoveryImport = function(w, runner, body) {
  var server = this
  var p = body.params
  WikiStudio.fields(p, ["sourceId", "revision", "id", "job", "page", "hash", "selection"])
  var policy = runner.execute(runner.spec("discovery.policy", {}))
  WikiStudio.assert(policy.ok && policy.control && policy.sources.some(s => s.id === p.id && s.importSource === p.sourceId && s.importSource),
    403, "scope_denied", "Enable this source in the Discovery profile first.")
  var home = this.config.home
  return WikiStudio.wikiReadLock(home, w.id, function() {
    server.registry.verify(w)
    return WikiStudio.sourceLock(home, w.id, p.sourceId, function() {
      var source = server.sourceGet(w, p.sourceId)
      WikiStudio.assert(source && !source.adhoc && source.revision === p.revision, 409, "source_changed", "Reload the source library and review the current revision.")
      var pages = []
      var seen = Object.create(null)
      var jobs = server.jobs
      jobs.list().forEach(function(job) {
        if (job.wikiId !== w.id || job.root !== w.root || job.rootIdentity !== w.identity ||
            job.operation !== "ingest.run" || job.status !== "completed" || !isMap(job.params) || job.params.dryrun !== false ||
            job.params.sourceId !== source.id || job.params.revision !== source.revision ||
            job.params.inventoryChecksum !== source.inventoryChecksum) return
        var dir = jobs.dir(job.id)
        var result = WikiStudio.json(dir + "/result.json", {})
        if (!result.ok || !isArray(result.written) || !result.written.length) return
        var after = WikiStudio.json(dir + "/after.json", {})
        result.written.forEach(function(page) {
          if (seen[page] || !after[page] || !after[page].hash || /(^|\/)discovery-[a-f0-9]{20}\.md$/i.test(page)) return
          WikiStudio.pagePath(page)
          seen[page] = true
          pages.push({ page: page, job: job.id, hash: after[page].hash })
        })
      })
      if (isUnDef(p.page) && isUnDef(p.selection)) return { ok: true, pages: pages }
      var item = pages.filter(entry => entry.page === p.page && entry.job === p.job && entry.hash === p.hash)[0]
      WikiStudio.assert(item, 409, "revision_conflict", "This page has no matching import receipt. Review the current import.")
      WikiStudio.safeFile(w.root, item.page, true)
      if (isDef(p.selection)) {
        WikiStudio.assert(body.confirm === true, 400, "confirmation_required", "Confirm the selected evidence.")
        WikiStudio.fields(p.selection, ["runId", "reviewer", "lines", "note"])
      }
      return MiniADiscovery.reviewImport(runner.targetConfig(), {
        id: p.id, home: home, wikiId: w.id, sourceId: source.id, revision: source.revision,
        inventory: source.inventoryChecksum, page: item.page, hash: item.hash, job: item.job
      }, p.selection)
    })
  })
}

// Download only the rendered artifact belonging to this wiki's current source revision.
WikiStudioServer.prototype.streamOfficePreview = function(req, ex, role) {
  WikiStudio.authorize(role, "admin")
  var parts = req.path.split("/")
  var wiki = this.registry.verify(this.registry.get(parts[4]))
  var jobs = this.jobs || new WikiStudioJobs(this.config)
  var job = jobs.get(parts[6])
  WikiStudio.assert(job.wikiId === wiki.id && job.rootIdentity === wiki.identity && job.operation === "ingest.run" && job.params.dryrun && job.status === "completed", 404, "missing_preview", "Preview is unavailable")
  var source = this.sourceGet(wiki, job.params.sourceId)
  WikiStudio.assert(source && source.revision === job.params.revision, 409, "source_changed", "Preview the current revision")
  var result = WikiStudio.json(jobs.dir(job.id) + "/result.json", {})
  var doc = (result.office_documents || []).filter(function(item) { return item.source === req.query.source && item.rendered })[0]
  WikiStudio.assert(doc && /^minia-office-[a-f0-9]{64}-[0-9]+$/.test(doc.renderStage), 404, "missing_preview", "Preview is unavailable")
  var tmp = new java.io.File(String(java.lang.System.getProperty("java.io.tmpdir"))).getCanonicalFile()
  var pdf = new java.io.File(new java.io.File(tmp, doc.renderStage), "rendered.pdf")
  WikiStudio.noLinks(String(pdf))
  WikiStudio.assert(pdf.isFile() && pdf.length() <= this.config.maxStageBytes, 410, "expired_preview", "Preview expired. Choose Office content again.")
  WikiStudio.assert(WikiStudio.hashFile(String(pdf)) === doc.pdfHash, 409, "preview_changed", "Rendered preview changed. Choose Office content again.")
  this.audit(req.requestId, role, "GET Office preview", wiki.id)
  var stream = new java.io.FileInputStream(pdf)
  try {
    ex.getResponseHeaders().set("Content-Type", "application/pdf")
    ex.getResponseHeaders().set("Content-Disposition", 'attachment; filename="page-preview.pdf"')
    ex.sendResponseHeaders(200, pdf.length())
    stream.transferTo(ex.getResponseBody())
  } finally {
    stream.close()
    ex.close()
  }
}
