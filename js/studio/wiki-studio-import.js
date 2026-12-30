// Execute a Studio selection in the calling wikiOps process. Read the existing
// worker configuration without starting a listener or rewriting its settings.
function wikiStudioImport(args, base) {
  var content = args.operation === "ingest.run"
  var apply = toBoolean(args.confirm) === true
  if (!content && args.operation !== (apply ? "skills.importApply" : "skills.importPreview")) {
    throw new Error("Choose ingest.run, skills.importPreview or skills.importApply with confirm=true.")
  }
  if (apply && args.wikiaccess !== "rw") throw new Error("Updates require wikiaccess=rw confirm=true.")
  if (isDef(args.params) || isDef(args.wikiroot) || isDef(args.wikitarget) || isDef(args.wikimounts)) {
    throw new Error("Use the registered wiki and import settings without additional targets or params.")
  }
  if (isDef(args.settings) === isDef(args.settingsfile)) throw new Error("Choose settings or settingsfile.")
  if (isUnDef(args.wiki)) throw new Error("Provide the registered wiki ID.")
  var wikiId = WikiStudio.name(String(args.wiki))
  if (!isString(args.studiohome) || !new java.io.File(args.studiohome).isAbsolute()) {
    throw new Error("Provide an absolute studiohome directory.")
  }
  var home = WikiStudio.canonical(args.studiohome)
  var config = WikiStudio.json(home + "/config.json")
  if (!config || config.version !== 1 || !isArray(config.directories) || !isArray(config.studiogitrepositories)) {
    throw new Error("Missing local import configuration. Open this Studio home once with the approved sources and skill roots.")
  }
  config.home = home
  config.base = base
  MiniAWikiManager.setIntegrationDefaults(config.integration || {})
  var studio = new WikiStudioServer(config)
  var jobs = new WikiStudioJobs(config)
  studio.jobs = jobs
  var target
  var settings = JSON.parse(isDef(args.settingsfile) ? io.readFileString(args.settingsfile) :
    String(new java.lang.String(java.util.Base64.getUrlDecoder().decode(String(args.settings)), "UTF-8")))
  if (!isMap(settings)) throw new Error("Expected a JSON object with import settings.")

  // Recheck the registered root and permissions before each local operation.
  function registered() {
    var wiki = studio.registry.verify(studio.registry.get(wikiId))
    var problem = studio.registry.rootProblem(wiki.root, studio.registry.list(), wikiId)
    if (problem) throw new Error(problem.message)
    if (target && (target.identity !== wiki.identity || target.root !== wiki.root)) throw new Error("Wiki root changed during import.")
    WikiStudio.assert(wiki.access === "rw", 403, "read_only", "This wiki is read-only")
    studio.assertIdle(wikiId)
    return wiki
  }

  // Run the same ingest.run worker synchronously, including snapshots, model
  // checks, Activity records, Git receipts and the Studio source namespace.
  function ingestion(body) {
    var job = WikiStudio.wikiLockWait(home, wikiId, function() {
      var wiki = registered()
      var spec = studio.sourceOperation(wiki, "ingestions", body)
      WikiStudio.requireOperationModels(spec.operation, spec.params)
      return jobs.submit(wiki, spec.operation, spec.params, WikiStudio.id(), "admin", true)
    })
    print((body.preview ? "Preview " : "Import ") + job.id)
    wikiStudioRunWorker(config, job.id)
    var status = jobs.get(job.id).status
    var result = WikiStudio.json(jobs.dir(job.id) + "/result.json")
    if (status !== "completed" || !result || result.ok !== true || result.truncated || result.gitTrackingWarning) {
      throw new Error("Job " + job.id + " " + status + ". Check Activity for details.")
    }
    return result
  }

  // Use one immutable source revision for the fresh preview and its application.
  function importContent() {
    var options = settings.options
    if (!isMap(options) || !settings.binding || !isDef(args.source)) throw new Error("Expected source and content settings.")
    if (options.prune && toBoolean(args.prune) !== true) throw new Error("Pruning requires prune=true.")
    var source = studio.refreshSource(target, String(args.source), settings.binding)
    var body = {
      sourceId: String(args.source), revision: source.revision, options: options, preview: true,
      confirmation: { acknowledgePrune: options.prune === true }
    }
    var plan = ingestion(body)
    print("Planned writes " + plan.planned_writes.length + ", removals " + plan.planned_removals.length +
      ", unchanged " + plan.skipped_unchanged)
    var documents = plan.office_documents || []
    var blocked = ["index_replacements", "skipped_model", "skipped_oversized", "conflicts", "prune_blocked", "failed", "deferred"]
    if (blocked.some(key => (plan[key] || []).length > 0) || documents.some(doc => doc.selectionStale)) {
      throw new Error("Review skipped files, selections or conflicts in Studio before applying.")
    }
    if (!apply) return
    body.preview = false
    body.indexReplacements = []
    body.expectedModelSkips = []
    options.officeReceipts = {}
    documents.forEach(function(doc) { options.officeReceipts[doc.source] = doc.receipt })
    var result = ingestion(body)
    print("Written " + result.written.length + ", removed " + result.removed.length)
    if ((result.skipped_model || []).length || result.skipped_oversized.length) throw new Error("Check skipped files in Studio.")
  }

  // Run the regular skills operations against the same approved roots as the picker.
  function skillOperation(operation, input) {
    var runner = new MiniAWikiOps({
      wikiroot: target.root, wikiaccess: apply ? "rw" : "ro", usewikigraph: target.graph.enabled,
      wikiretrievalv2: target.retrieval.v2 !== false, wikilexical: WikiStudio.writerLexicalConfig(target),
      studiogitrepositories: config.studiogitrepositories
    })
    runner.skillHost = studio.skillHost(target)
    var result = runner.execute(runner.spec(operation, input), { confirm: apply })
    if (result.ok === false) throw new Error(result.error || "Skill import failed.")
    return result
  }

  // Pin the reviewed selection, then pin the newly observed commit and revision for this run.
  function importSkills() {
    var input = settings.input
    if (!isMap(input) || !isArray(settings.selected) || !settings.selected.length) throw new Error("Expected a skill selection.")
    WikiStudio.fields(input, ["git", "installed", "directoryId", "folder", "ignoreNonSkills", "destination", "preserveHierarchy"])
    if (WikiStudio.pending(target.root).length) throw new Error("Recover pending operations first.")
    WikiStudio.scan(target.root, true)
    if (settings.selectionName) {
      var entry = WikiStudio.gitSelections(target.root, config).find(item => item.name === settings.selectionName)
      if (!entry || entry.repository !== input.git.repository || entry.ref !== input.git.ref ||
          (entry.folder || "") !== input.git.folder || (entry.destination || "skills") !== input.git.destination ||
          (entry.preserveHierarchy === true) !== input.git.preserveHierarchy) {
        throw new Error("Saved Git selection changed. Review it in Studio.")
      }
      input.selectionName = settings.selectionName
      input.ignoreNonSkills = input.git.ignoreNonSkills === true
      delete input.git
    }
    var plan = skillOperation("skills.importPreview", input)
    if (plan.unsupported.length) throw new Error("Review unsupported files in Studio.")
    var selected = new Set(settings.selected.map(item => JSON.stringify(item)))
    var choices = plan.items.map(function(item) {
      if (!selected.delete(JSON.stringify([item.name, item.source, item.path]))) return "skip"
      print(item.name + " " + item.status)
      if (item.status === "identical") return "skip"
      if (item.status === "new") return "add"
      if (item.status === "changed" && (!apply || toBoolean(args.replace) === true)) return "replace"
      throw new Error("Review protected or changed skills in Studio. Replacement requires replace=true.")
    })
    if (selected.size) throw new Error("Selected skills moved or disappeared. Review the selection in Studio.")
    if (!apply || choices.every(choice => choice === "skip") && !plan.git) return
    if (plan.git) {
      if (input.selectionName) input.commit = plan.git.commit
      else input.git.commit = plan.git.commit
    }
    input.choices = choices
    input.revision = plan.revision
    var result = skillOperation("skills.importApply", input)
    print("Written " + result.written.length)
    if (result.gitTrackingWarning) throw new Error("Check Git tracking in Studio.")
  }

  // Avoid overlapping scheduled previews and applies even when Studio is closed.
  WikiStudio.lock(home, "import-" + wikiId, function() {
    target = registered()
    if (content) importContent()
    else WikiStudio.wikiLockWait(home, wikiId, function() {
      registered()
      importSkills()
    })
  })
}
