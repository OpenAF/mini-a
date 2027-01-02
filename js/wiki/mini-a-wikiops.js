// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

// Shared, model-free operation catalogue for the wiki TUI and noninteractive job.
loadLib(__miniAPath("js/core/mini-a-common.js"))
loadLib(__miniAPath("js/wiki/mini-a-wiki.js"))
loadLib(__miniAPath("js/skills/mini-a-skill-library.js"))

var MiniAWikiOps = function(args, logFn) {
  this.args = MiniAWikiOps.settings(args || {})
  this.log = logFn || function() {}
  // Keep the host's review configuration out of the ordinary wiki settings.
  this.discoveryOptions = () => Object.assign({}, this.args, {
    hitl: args?.hitl, hitlcheckpoints: args?.hitlcheckpoints, hitltimeout: args?.hitltimeout, shellbatch: args?.shellbatch,
    hitlsign: args?.hitlsign, hitlsignkeyenv: args?.hitlsignkeyenv, hitlsignttl: args?.hitlsignttl
  })
}

// Load operator libraries for standalone jobs. Explicit libs replace OAF_MINI_A_LIBS, as in the console.
MiniAWikiOps.loadLibraries = function(args) {
  loadLib(__miniAPath("js/core/mini-a-launcher.js"))
  // Leave the job arguments unchanged and keep stdout free for JSON results.
  var libs = MiniALauncher.applyLibEnvDefault({ libs: args.libs }).libs
  __miniALoadLibraries(libs, printErr, printErr)
}

MiniAWikiOps.settings = function(args) {
  var out = {}
  Object.keys(args).forEach(function(k) {
    if (/^(wiki|dream|ingest|absorb)/.test(k) || ["fileallow", "usewiki", "usewikigraph", "s3artifactbundle", "model", "modellc", "modeldec", "pricing", "policy", "policyfile", "_inheritedPolicies", "usedecide", "secpass", "libs", "maxcontext", "contextguard", "toolresultmaxinline", "readresultmaxmatches", "editor", "mcp", "plugins", "pluginsroot", "pluginsroots", "homedir", "agentDir"].indexOf(k) >= 0) out[k] = args[k]
  })
  // Keep the operator's Git allowlist separate from the import request.
  var repositories = isDef(args.studiogitrepositories) ? args.studiogitrepositories :
    isDef(args.STUDIO_GIT_REPOSITORIES) ? args.STUDIO_GIT_REPOSITORIES : args.studio_git_repositories
  if (isDef(repositories)) out.studiogitrepositories = repositories
  delete out.wikiman
  delete out.wikimanager
  // Only trusted startup code sets runner.familyGrants. Never copy it from operation settings.
  delete out.wikifamilies
  out.usewiki = true
  out.wikiaccess = String(out.wikiaccess || "ro").toLowerCase()
  if (["ro", "rw"].indexOf(out.wikiaccess) < 0) throw new Error("wikiaccess must be ro or rw")
  ;["dreammaxsteps", "maxcontext", "toolresultmaxinline", "readresultmaxmatches"].forEach(function(k) {
    if (isDef(out[k])) {
      var value = Number(out[k])
      if (!isFinite(value) || value <= 0 || Math.floor(value) !== value) throw new Error("Expected positive integer setting: " + k)
      out[k] = value
    }
  })
  var backend = String(out.wikibackend || "fs")
  if (["fs", "s3fs"].indexOf(backend) >= 0 && isString(out.wikiroot) && out.wikiroot.trim()) out.wikiroot = MiniAWikiOps.absolute(out.wikiroot)
  if (isString(out.wikiindexdir) && out.wikiindexdir.trim()) out.wikiindexdir = MiniAWikiOps.absolute(out.wikiindexdir)
  if (isDef(out.wikimounts)) out.wikimounts = __miniAWikiPrimaryConfig({}, out.wikiroot, out.wikimounts).__primaryMounts.map(function(mount) {
    var m = clone(mount)
    if (["fs", "s3fs"].indexOf(String(m.backend || "fs")) >= 0 && m.root) m.root = MiniAWikiOps.absolute(m.root)
    if (m.indexdir) m.indexdir = MiniAWikiOps.absolute(m.indexdir)
    return m
  })
  return out
}

MiniAWikiOps.absolute = function(path) { return String(new java.io.File(String(path)).getCanonicalPath()) }
MiniAWikiOps.basePath = function() {
  return __miniAPackageRoot
}
MiniAWikiOps.parse = function(value) {
  if (isUnDef(value) || value === "") return {}
  var result = isString(value) ? af.fromJSSLON(value) : value
  if (!isMap(result)) throw new Error("Expected a JSON/SLON object")
  return result
}
MiniAWikiOps.quote = function(value) { return "'" + String(value).replace(/'/g, "'\"'\"'") + "'" }
MiniAWikiOps.secretKey = function(key) { return /secret|password|credential|authorization|accesskey|apikey|api_key|(^|_)token$|^key$|^pass$|secpass|falkorpass|espass/i.test(key) }
MiniAWikiOps.sensitive = function(key, value) {
  if (MiniAWikiOps.secretKey(key)) return true
  if (["model", "modellc", "modeldec"].indexOf(key) >= 0 && (isMap(value) || /^[({]/.test(String(value)))) return true
  if (isObject(value)) return Object.keys(value).some(function(k) { return MiniAWikiOps.sensitive(k, value[k]) })
  return isString(value) && (/:\/\/[^/\s]+@/.test(value) || /(?:[?&]|["'\s({,])(?:[^\s=]*token|secret|password|accesskey|key)["']?\s*[:=]/i.test(value))
}
MiniAWikiOps.sanitize = function(value, settings) {
  var secrets = []
  function collect(v, key) {
    if (isObject(v)) Object.keys(v).forEach(function(k) { collect(v[k], k) })
    else if (isString(v) && v.length) {
      if (MiniAWikiOps.sensitive(key || "", v)) secrets.push(v)
      if (/^[({]/.test(v.trim())) {
        try { var parsed = af.fromJSSLON(v); if (isObject(parsed)) collect(parsed, key) } catch(ignore) {}
      }
    }
  }
  collect(settings || {}, "")
  function clean(v, key) {
    if (MiniAWikiOps.secretKey(key || "") || !isObject(v) && MiniAWikiOps.sensitive(key || "", v)) return "[redacted]"
    if (isArray(v)) return v.map(function(x) { return clean(x, "") })
    if (isMap(v)) { var out = {}; Object.keys(v).forEach(function(k) { out[k] = clean(v[k], k) }); return out }
    if (isString(v)) secrets.forEach(function(s) { v = v.split(s).join("[redacted]") })
    return v
  }
  return clean(value, "")
}

// Fields: name, prompt, default, type. Undefined defaults mean required input.
MiniAWikiOps.catalog = (function() {
  var ops = []
  function add(id, group, title, writes, fields, defaults, note) {
    ops.push({ id: id, group: group, title: title, writes: writes, fields: fields || [], defaults: defaults || {}, note: note || "" })
  }
  var path = ["path", "Wiki path", "", "string"]
  // Share the skill operation IDs with Studio and scripted callers.
  MiniASkillLibrary.reads.concat(MiniASkillLibrary.writes).forEach(function(action) {
    add("skills." + action, "Skills", "Skills · " + action, MiniASkillLibrary.writes.includes(action))
  })
  add("skills.gitSelections", "Skills", "List saved Git selections", false)
  add("skills.saveGitSelection", "Skills", "Save a Git selection", true)
  add("wiki.context", "Inspect", "Context and statistics", false)
  add("wiki.indexstats", "Inspect", "On-disk index statistics", false, [], { top: 10 })
  add("wiki.list", "Inspect", "List pages", false, [path], { limit: 100, offset: 0, withMeta: true })
  add("wiki.tree", "Inspect", "Tree", false, [path], { maxDepth: 3 })
  add("wiki.browse", "Inspect", "Browse a section", false, [path])
  add("wiki.read", "Inspect", "Read a page (bounded)", false, [["path", "Page path"]], { startLine: 1, maxLines: 100 })
  add("wiki.search", "Inspect", "Search", false, [["query", "Search query"]], { limit: 20 })
  add("wiki.answer", "Inspect", "Ask with citations", false, [["question", "Question"]])
  // Host-selected immutable pins, shared by Studio, CLI and the console.
  var selection = [["pins", "Approved base digests, comma separated"], ["modules", "Modules (blank for all)", ""], ["sources", "Source labels (blank for all)", ""]]
  var revision = [["revision", "Selection revision from status"]]
  var exceptions = ["exceptions", "Decisions on exceptions by statement ID: keep, drop or a new exception (JSON/SLON)", ""]
  var reviewed = ["digest", "Preview digest (needed to change ontologies)", ""]
  var proposal = [["name", "Base namespace"], ["version", "Positive version number"], ["claims", "Claim IDs (blank for all)", ""],
    ["peers", "Shared wiki aliases (optional)", ""], ["promote", "Require independent witnesses", false, "boolean"], ["parents", "Parent and import digests (optional)", ""],
    ["documents", "Markdown paths or folders ending in / for sections and header schemas (optional)", ""],
    ["runId", "Discovery run ID (optional)", ""], ["draft", "Captured operation (optional)", ""],
    ["sources", "Captured source labels (optional)", ""], ["modules", "Captured modules (optional)", ""], ["manual", "Manual modules as JSON/SLON (optional)", ""]]
  add("family.propose", "Ontology Families", "Review wiki vocabulary and directed patterns", false, proposal)
  add("family.publish", "Ontology Families", "Publish reviewed proposal", true, proposal.concat([["digest", "Reviewed proposal digest"]]))
  var layer = [["name", "Ontology name"], ["version", "Positive version number"], ["parents", "Parent digests (optional)", ""],
    ["contentfile", "Ontology file (blank for this wiki's model)", ""], ["entries", "Entries to include, by name or ID (optional)", ""],
    ["renames", "Renamed items, old to new (JSON/SLON)", ""], ["deprecate", "Deprecated items and replacements (JSON/SLON)", ""],
    ["removals", "Items to remove (optional)", ""], exceptions]
  add("family.proposeOntology", "Ontology Families", "Review a shared ontology version", false, layer)
  add("family.publishOntology", "Ontology Families", "Publish reviewed ontology version", true, layer.concat([["digest", "Reviewed proposal digest"]]))
  var moved = [["name", "Ontology name"], ["version", "Next version number"], ["parents", "New parent digests"],
    ["replace", "Items that a parent replaces, old to new, or false to keep both (JSON/SLON)", ""], exceptions]
  add("family.republishPreview", "Ontology Families", "Review an ontology with new parent versions", false, moved)
  add("family.republish", "Ontology Families", "Publish an ontology with new parent versions", true, moved.concat([["digest", "Reviewed proposal digest"]]))
  var exception = [["target", "Statement ID"], ["decision", "suppress, replace, restore or remove"], ["value", "Replacement (for replace)", ""],
    ["reason", "Reason", ""], ["author", "Author", ""], ["reviewBy", "Review by, YYYY-MM-DD (optional)", ""]]
  add("family.statements", "Ontology Families", "Find inherited statements", false, [["query", "Words to find", ""], ["pins", "Base digests (blank for the selection)", ""]])
  add("family.exceptPreview", "Ontology Families", "Preview an exception to an inherited ontology", false, exception)
  add("family.except", "Ontology Families", "Record an exception to an inherited ontology", true, exception.concat(revision))
  var naming = [["decision", "use, same or remove"], ["name", "Shared class name, class to keep (same) or decision ID (remove)"],
    ["means", "Class it means, or the same class", ""], ["path", "Page, or folder ending in / (blank for the whole wiki)", ""], ["author", "Author", ""], ["reason", "Reason (optional)", ""]]
  add("family.meanPreview", "Ontology Families", "Preview what a shared class name means", false, naming)
  add("family.mean", "Ontology Families", "Decide what a shared class name means", true, naming.concat(revision))
  add("family.review", "Ontology Families", "Record a local mapping or exception", true, revision.concat([
    ["key", "Inherited key"], ["decision", "map, reject, dispute, exception or clear"], ["identifier", "Local identifier", ""],
    ["path", "Evidence page", ""], ["line", "Evidence line", ""], ["note", "Review note", ""]]))
  add("family.edit", "Ontology Families", "Edit local overlay", true, revision.concat([["key", "Definition or pattern key"], ["decision", "local, exclude or clear"], ["value", "Local text", ""]]))
  add("family.search", "Ontology Families", "Search wiki and vocabulary", false, [["query", "Search terms"]])
  add("family.answer", "Ontology Families", "Ask with separate family vocabulary", false, [["query", "Question"]])
  add("family.graph", "Ontology Families", "Follow directed family relationships", false, [["subject", "From"], ["object", "To (blank for neighbors)", ""], ["namespace", "Namespace (optional)", ""]])
  add("family.plan", "Ontology Families", "Compare local schema descriptors", false, [["inventory", "Local structures (JSON/SLON)"]])
  add("family.suggest", "Ontology Families", "Compare approved bases", false, [["query", "Product or domain terms (optional)", ""],
    ["inventory", "Local structures (JSON/SLON, optional)", ""]])
  add("family.impact", "Ontology Families", "Inspect dependent bases", false, [["pin", "Dependency digest"]])
  add("family.federate", "Ontology Families", "Search shared wikis with distinct local evidence", false, [["query", "Search terms"], ["peers", "Shared wiki aliases"]])
  add("family.rebase", "Ontology Families", "Resolve conflicts and rebase", true, selection.concat(revision, [["resolutions", "Decisions by key, local or incoming (JSON/SLON)", ""], exceptions, reviewed]))
  add("family.decomposePreview", "Ontology Families", "Preview removal of identical overlay values", false, selection)
  add("family.decompose", "Ontology Families", "Apply equivalent decomposition", true, selection.concat(revision, [["digest", "Reviewed preview digest"]]))
  add("family.materialize", "Ontology Families", "Copy effective descriptions locally and detach", true, revision)
  add("family.status", "Ontology Families", "Inspect inherited knowledge", false)
  add("family.preview", "Ontology Families", "Preview dependency graph and conflicts", false, selection.concat([exceptions]))
  add("family.attach", "Ontology Families", "Replace selection with reviewed bases", true, selection.concat(revision, [exceptions, reviewed]))
  add("family.detach", "Ontology Families", "Detach all bases", true, revision)
  add("family.rollback", "Ontology Families", "Restore selection revision", true, revision.concat([["target", "Restore revision (blank for previous)", ""]]))
  add("ontology.advise", "Ontology", "Suggest ontology", false, [], {},
    "Requires wikiontologyadvisor=true. Sends selected wiki passages to the main model. No edits are saved.")
  add("ontology.incremental", "Ontology", "Update advisor cache", true, [], {},
    "Send changed passages to the main model and save review candidates. Never applies edits.")
  add("ontology.pending", "Ontology", "Review cached proposals", false)
  add("ontology.query", "Ontology", "Browse assertions", false)
  add("ontology.curate", "Ontology", "Edit relationships and aliases or review suggestions", true, [], {},
    "Save a manual wiki decision. Source pages and Discovery records stay intact.")
  add("ontology.status", "Ontology", "Check freshness", false)
  add("ontology.model", "Ontology", "Browse consolidated ontology", false, [], {},
    "Classes, taxonomy, instances, relations, axioms and annotations across pages, merges and completed Discovery runs. Set view for one part.")
  add("ontology.explore", "Ontology", "Describe or connect ontology entries", false, [], {},
    "Look up one entry, its links, or the shortest route to another entry (to). Results are leads with a status, not cited proof.")
  add("ontology.export", "Ontology", "Export consolidated ontology", false, [], {}, "Turtle (OWL, SKOS and PROV) or format=json. Read-only.")
  add("ontology.vocabulary", "Ontology", "Class vocabulary", false, [], {},
    "Reviewed classes with their definitions, parents and labels, and earlier versions.")
  add("ontology.induce", "Ontology", "Suggest a class vocabulary", false, [], {},
    "Requires wikiontologyadvisor=true. Sends class names, example entries and definitions to the main model. Nothing is saved.")
  add("ontology.importPreview", "Ontology", "Preview an ontology or vocabulary import", false, [], {},
    "Read content and compare the model before and after. scope=classes (default) takes class names from YAML, JSON or Turtle. " +
    "scope=model takes entries, relations and rules too, from an exported JSON or Turtle (OWL or SKOS) file. " +
    "With scope=model, authority=primary makes the file the basis that pages fit into.")
  add("ontology.importApply", "Ontology", "Import an ontology or vocabulary", true, [], {},
    "Save the preview with the same content, scope, authority and token, plus author and note. Pages and statements stay unchanged.")
  add("ontology.importUndo", "Ontology", "Undo an ontology or vocabulary import", true, [], {},
    "Needs the id and revision from ontology.vocabulary. With scope=model, pass any import id and importRevision.")
  add("ontology.mergeCandidates", "Ontology", "List Discovery merge candidates", false)
  add("ontology.mergePreview", "Ontology", "Preview Discovery merge", false)
  add("ontology.mergeApply", "Ontology", "Merge Discovery objects", true)
  add("ontology.mergeHistory", "Ontology", "List Discovery merges", false)
  add("ontology.mergeUndo", "Ontology", "Undo Discovery merge", true)
  add("ontology.sources", "Ontology", "List ontology sources", false)
  add("ontology.previewSources", "Ontology", "Preview ontology sources", false)
  add("ontology.saveSources", "Ontology", "Save ontology sources", true)
  add("ontology.reconcile", "Ontology", "Refresh from current Wiki passages", true)
  add("ontology.restart", "Ontology", "Restart wiki ontology", true, [["revision", "Ontology revision from status"]], {},
    "Permanently discard existing ontology and investigation decisions. Rebuild from current indexed pages.")
  add("ontology.delete", "Ontology", "Delete wiki ontology", true, [["revision", "Ontology revision from status"]], {},
    "Permanently delete local ontology and investigation decisions. Wiki pages and Discovery runs remain.")
  add("ontology.gaps", "Ontology", "Review investigations", false)
  add("ontology.review", "Ontology", "Decide investigation", true,
    [["id", "Gap ID"], ["revision", "Queue revision"], ["decision", "approved, deferred or dismissed"]])
  add("ontology.investigate", "Ontology", "Run one authorized online investigation", true)
  add("wiki.backlinks", "Inspect", "Backlinks", false, [["path", "Page path"]])
  add("wiki.lint", "Inspect", "Lint", false, [], { limit: 50 })
  add("wiki.mounts", "Inspect", "Federation / mounts", false)
  add("wiki.init", "Pages & structure", "Initialize wiki or sub-wiki", true, [path])
  add("wiki.write", "Pages & structure", "Create / edit a page", true, [["path", "Page path"], ["contentfile", "Content file"]])
  add("wiki.move", "Pages & structure", "Move a page", true, [["from", "Source wiki path"], ["to", "Destination wiki path"]])
  add("wiki.folderPreview", "Pages & structure", "Preview folder operation", false, [["from", "Source folder path"], ["to", "Destination folder (empty for deletion)", ""]])
  add("wiki.folderMove", "Pages & structure", "Move/rename folder", true, [["from", "Source folder path"], ["to", "Destination folder path"]])
  add("wiki.folderDelete", "Pages & structure", "Delete folder", true, [["from", "Source folder path"]])
  add("wiki.folderCreate", "Pages & structure", "Create folder (section with index.md)", true, [["path", "New folder path"]])
  add("wiki.selectionPreview", "Pages & structure", "Preview move/delete of selected items", false, [["items", "Pages/folders (array or comma-separated)"], ["to", "Destination folder (empty for the wiki root)", ""], ["delete", "Preview deletion instead of a move?", false, "boolean"]])
  add("wiki.selectionMove", "Pages & structure", "Move selected pages/folders", true, [["items", "Pages/folders (array or comma-separated)"], ["to", "Destination folder (empty for the wiki root)", ""]])
  add("wiki.selectionDelete", "Pages & structure", "Delete selected pages/folders", true, [["items", "Pages/folders (array or comma-separated)"]])
  add("wiki.folderRestore", "Pages & structure", "Restore pending folder snapshot", true, [["id", "Exact recovery ID (stop other readers first)"]])
  add("wiki.delete", "Pages & structure", "Delete a page", true, [["path", "Page path"]])
  add("wiki.indexes", "Pages & structure", "Regenerate directory indexes", true)
  add("wiki.upgrade", "Pages & structure", "Upgrade wiki instructions", true)
  add("dream.rebuild", "Indexes & storage", "Fully rebuild graph and index (expensive; resume pending run)", true, [["modelHelp", "Model help: auto or off", "auto"], ["retryFailed", "Retry failed sections, preserving successes and resetting failure limits", false, "boolean"], ["maxCalls", "Maximum model calls per run", 100, "number"], ["maxMinutes", "Maximum minutes per run", 10, "number"]], {}, "Reconstructs derived data from existing wiki pages. Repeat to resume an interrupted or budget-limited run.")
  add("wiki.reindex", "Indexes & storage", "Rebuild search index", true)
  add("wiki.compact", "Indexes & storage", "Preview / apply compaction", true, [], { dryRun: true, offline: false }, "Apply requires all other readers and writers to be stopped.")
  add("wiki.export", "Indexes & storage", "Export wiki to ZIP", false, [["output", "Output ZIP file (new file, absolute path)"], ["nobundle", "Store index folders loose instead of a nested mini-a-wiki-index.zip", false, "boolean"]], { nobundle: false }, "Packages pages plus the validated search/graph index for other Mini-A instances (for example an S3 bucket). Requires a published Retrieval V2 index; the wiki is not modified.")
  ;["stats", "query", "retrieve", "answer", "neighbors", "path", "communities", "surprise", "cross", "export"].forEach(function(op) {
    var fields = []
    if (op === "query" || op === "retrieve" || op === "answer") fields = [["query", "Query"]]
    if (op === "neighbors") fields = [["node", "Node ID (for example doc:index.md)"]]
    if (op === "path") fields = [["from", "Starting node ID"], ["to", "Ending node ID"]]
    if (op === "cross") fields = [["path", "Local page path"]]
    if (op === "export") fields = [["format", "Format (json, mermaid, graphml)", "mermaid"]]
    add("graph." + op, "Graph", op === "stats" ? "Graph statistics (/graph stats)" : op, false, fields)
  })
  add("graph.filestats", "Graph", "Stored graph file diagnostics (advanced)", false, [], { top: 10 })
  add("graph.build", "Graph", "Build structural / semantic graph", true)
  add("graph.reconcile", "Graph", "Reconcile grounded relationships", true)
  add("graph.upgrade", "Graph", "Upgrade graph from existing pages", true, [], { confirmExpensive: true })
  add("graph.resume", "Graph", "Resume staged graph upgrade", true, [], { confirmExpensive: true })
  add("graph.rollback", "Graph", "Restore verified pre-upgrade graph", true, [["runId", "Upgrade run ID"]])
  add("graph.embeddings", "Graph", "Refresh graph embedding cache", true)
  add("graph.settings", "Graph", "View graph build defaults", false)
  add("graph.defaults", "Graph", "Save graph build defaults", true)
  add("graph.report", "Graph", "Write graph report", true)
  add("graph.falkor", "Graph", "FalkorDB query / sync (advanced)", true, [["query", "Query (blank synchronizes)", ""]], {}, "Arbitrary queries are treated as writes; database permissions still apply.")
  add("graph.html", "Graph", "Export offline HTML constellation", true, [["output", "Output HTML file"], ["title", "Title", "Wiki constellation"]])
  add("dream.auto", "Dream", "auto (preview by default)", true, [], { dryrun: true }, "Diagnose and repair identified issues, with recoverable backups and fresh-reader verification.")
  ;["plan", "apply", "repair", "reindex", "graph", "indexes", "reorg"].forEach(function(op) {
    add("dream." + op, "Dream", op, op !== "plan", op === "reorg" ? [["instructions", "Additional reorg guidance (optional)", ""], ["organize", "Organization: none or topics", "none"]] : [], {}, op === "reorg" ? "Live agent changes; no automatic rollback. A rerun may produce different edits." : "")
  })
  add("dream.ontology", "Dream", "Refresh ontology", true, [], {},
    "Requires wikiontology=true. Updates derived ontology data only. Proposals, conflicts and merges stay for review.")
  add("ingest.run", "Ingestion & absorption", "Ingest sources (preview by default)", true, [["source", "Folder, URL, video ID or MCP connection ID"], ["section", "Destination section", ""], ["layout", "New-page layout: flat or source", "source"], ["indexpolicy", "Folder indexes: preserve or manage", "preserve"]], { dryrun: true })
  add("ingest.recovery", "Ingestion & absorption", "List ingestion recovery", false)
  add("ingest.resume", "Ingestion & absorption", "Resume ingestion", true, [["id", "Recovery ID"]])
  add("ingest.discard", "Ingestion & absorption", "Discard ingestion recovery", true, [["id", "Recovery ID"]], {}, "Archives recovery; already-written pages are retained. This is not rollback.")
  add("absorb.plan", "Ingestion & absorption", "Plan absorption", true, [["spec", "Specification file or JSON/SLON"]], {}, "Saves a plan; does not apply page edits.")
  add("absorb.status", "Ingestion & absorption", "Absorption status", false)
  ;["show", "apply", "resume", "delete", "cancel"].forEach(function(op) {
    add("absorb." + op, "Ingestion & absorption", "Absorption: " + op, op !== "show", [["id", "Plan ID"]], {}, op === "delete" || op === "cancel" ? "Deletes the plan, not previously written pages. Pending recovery plans cannot be deleted." : "")
  })
  // Discovery controls pass through the same primary-wiki mutation gates.
  add("discovery.runs", "Discovery", "List saved runs", false)
  add("discovery.guided", "Discovery", "Review findings", false, [["runId", "Run ID"]])
  add("discovery.feedback", "Discovery", "Record review feedback", true,
    [["runId", "Run ID"], ["claim", "Claim ID"], ["revision", "Review revision"], ["reviewer", "Reviewer"], ["decision", "Decision"]])
  add("discovery.delete", "Discovery", "Delete a saved run", true,
    [["runId", "Run ID"], ["revision", "Revision from saved runs"]], {},
    "Permanently delete findings and history. The ID stays reserved and published pages remain.")
  ;["policy", "preview", "assess", "start", "refresh", "status", "pause", "resume", "cancel", "redirect", "clarify", "correct", "review", "query", "history", "export"].forEach(function(action) {
    var write = ["policy", "preview", "assess", "status", "query", "history", "export"].indexOf(action) < 0
    var fields = ["preview", "assess", "policy"].includes(action) ? [] : [["runId", "Run ID", "default"]]
    if (action === "redirect") fields.push(["goal", "Updated goal"])
    if (action === "correct" || action === "review") fields.push(["claim", "Claim ID"], ["reviewer", "Reviewer"])
    if (action === "correct") fields.push(["value", "Corrected identifier"])
    if (action === "review") fields.push(["decision", "Decision (dismissed or sustained)"])
    if (action === "export") fields.push(["format", "Format (json, graph, markdown, jsonld, rdf, turtle)", "json"])
    add("discovery." + action, "Discovery", "Discovery " + action, write, fields)
  })
  return ops
})()
// Selection items arrive as an array (Studio, wikiman) or as typed text separated by commas/newlines.
MiniAWikiOps.items = function(value) {
  var list = isArray(value) ? value : String(isDef(value) ? value : "").split(/[,\n]/)
  return list.map(function(v) { return String(v).trim() }).filter(function(v) { return v.length > 0 })
}
MiniAWikiOps.operation = function(id) {
  var op = MiniAWikiOps.catalog.filter(function(o) { return o.id === id })[0]
  if (!op) throw new Error("Unknown wiki operation: " + id)
  return op
}
MiniAWikiOps.prototype.spec = function(id, params) {
  var op = MiniAWikiOps.operation(id), p = merge(clone(op.defaults), MiniAWikiOps.parse(params))
  // Resume settings need the pending journal, which is validated when the manager opens.
  if (["graph.build", "graph.defaults", "graph.reconcile", "graph.upgrade", "graph.embeddings"].indexOf(id) >= 0) MiniAGraphBuild.resolve(p)
  if (id === "graph.defaults" && ["force","resume","strategy","retryFailed","reconcileRetryFailed"].some(function(k){return isDef(p[k])})) throw new Error("Force, resume, strategy and retryFailed are per-run actions, not saved defaults")
  op.fields.forEach(function(f) {
    if (isUnDef(p[f[0]]) && isDef(f[2])) p[f[0]] = f[2]
    if (isUnDef(p[f[0]]) || (isUnDef(f[2]) && String(p[f[0]]).trim() === "")) throw new Error("Required parameter: " + f[0])
  })
  // Parameters are operation data, never a second route to connection/access/gate overrides.
  Object.keys(p).forEach(function(k) {
    if (/^(wiki|dream|ingest|absorb|__)/.test(k) || ["confirm", "backupconfirmed", "model", "modellc", "modeldec", "pricing", "policy", "policyfile", "_inheritedPolicies", "usedecide", "libs", "usewiki", "usewikigraph"].indexOf(k) >= 0) throw new Error("Use configuration arguments, not params, for " + k)
  })
  ;["dryRun", "dryrun", "offline", "semantic", "withMeta", "force", "retryFailed", "reconcileRetryFailed", "preview", "proposals", "confirmExpensive", "graphOnly", "detailed", "prune", "allowemptyprune", "independent", "nobundle"].forEach(function(k) {
    if (isDef(p[k])) {
      if ([true, false, "true", "false"].indexOf(p[k]) < 0) throw new Error("Expected boolean parameter: " + k)
      p[k] = toBoolean(p[k]) === true
    }
  })
  ;["maxDepth", "maxLines", "maxChars", "startLine", "endLine", "limit", "offset"].forEach(function(k) {
    if (isDef(p[k])) {
      var n = Number(p[k])
      if (!isFinite(n) || Math.floor(n) !== n || n < (k === "offset" ? 0 : 1)) throw new Error("Expected positive integer: " + k)
      p[k] = n
    }
  })
  ;["contentfile", "output"].forEach(function(k) { if (isString(p[k]) && p[k]) p[k] = MiniAWikiOps.absolute(p[k]) })
  if (id === "ingest.run" && ["mcp", "youtube"].indexOf(String(p.type || "").trim().toLowerCase()) < 0 && isString(p.source) && !/^[a-z]+:\/\/|^[^@]+@[^:]+:/i.test(p.source)) p.source = MiniAWikiOps.absolute(p.source)
  if (id === "absorb.plan" && isString(p.spec) && io.fileExists(p.spec)) p.spec = MiniAWikiOps.absolute(p.spec)
  if (id === "absorb.plan" && isMap(p.spec) && isArray(p.spec.sources)) p.spec.sources.forEach(function(source) { if (source.root) source.root = MiniAWikiOps.absolute(source.root) })
  return { operation: id, params: p }
}
MiniAWikiOps.mutates = function(spec) {
  if (spec.params && spec.params.preview === true && /^graph\./.test(spec.operation)) return false
  if (spec.operation === "wiki.compact") return toBoolean(spec.params.dryRun) !== true
  if (["ingest.run", "dream.auto", "dream.ontology"].includes(spec.operation)) return toBoolean(spec.params.dryrun) !== true
  return MiniAWikiOps.operation(spec.operation).writes
}
MiniAWikiOps.prototype.config = function() {
  var a = this.args, backend = String(a.wikibackend || "fs").toLowerCase()
  if (["fs", "s3fs", "s3", "es", "http", "https"].indexOf(backend) < 0) throw new Error("Unsupported wiki backend: " + backend)
  var cfg = __miniAWikiPrimaryConfig(__miniAWikiConfigFromArgs(a), a.wikiroot, a.wikimounts)
  if ((backend === "fs" || backend === "s3fs") && !cfg.__catalog && !(isString(a.wikiroot) && a.wikiroot.trim())) throw new Error("Choose an explicit wikiroot; the current directory is not selected automatically")
  return cfg
}
MiniAWikiOps.prototype.targetConfig = function() {
  var cfg = this.config(), name = String(this.args.wikitarget || "").replace(/^@/, "")
  if (!name) {
    // Defer plugin discovery until the operator explicitly requests the catalog.
    var options = this.args
    cfg.discoveryOptions = this.discoveryOptions || (() => options)
    cfg.discoveryAuthorization = this.discoveryAuthorization
    cfg.discoveryReview = this.discoveryReview
    cfg.discoveryProgress = this.discoveryProgress
    cfg.saveDiscoveryDefaults = this.saveDiscoveryDefaults
    cfg.discoveryMcp = this.discoveryMcp || function() {
      var explicit = MiniAIngestAdapter.mcpLaunchEntries(options).length
      return MiniAIngestAdapter.mcpEntries(options).map(function(entry, index) {
        return { config: MiniAIngestAdapter.mcpConfig(entry, options, __miniAPackageRoot),
          original: index < explicit ? entry : __ }
      })
    }
    return cfg
  }
  var mount = cfg.__primaryMounts.filter(function(m) { return m.name === name })[0]
  if (!mount) throw new Error("Unknown mounted wiki: " + name)
  var selected = merge({}, mount)
  ;["usegraph", "wikilexical", "wikiretrievalv2", "wikiretrievalconfig"].forEach(function(k) { if (isUnDef(selected[k])) selected[k] = cfg[k] })
  Object.keys(cfg).forEach(function(k) { if (k.indexOf("wikigraph") === 0 && isUnDef(selected[k])) selected[k] = cfg[k] })
  selected.fileallow = cfg.fileallow
  selected.access = "ro"
  if (!(selected.backend && selected.backend !== "fs") && !selected.root) throw new Error("Mounted filesystem wiki needs a root")
  return selected
}
MiniAWikiOps.prototype.unavailable = function(spec) {
  var cfg
  try { cfg = this.targetConfig() } catch(e) { return String(e.message || e) }
  var id = spec.operation, backend = String(cfg.backend || "fs"), archive = /\.(zip|okt)$/i.test(String(cfg.root || ""))
  var writable = cfg.access === "rw" && !cfg.__catalog && backend !== "http" && backend !== "https" && !archive
  if ((MiniAWikiOps.mutates(spec) || id === "wiki.compact") && id !== "graph.html" && !(id === "absorb.plan" && this.args.absorboutput) && !writable) return "Requires a writable primary wiki; mounts, archives and HTTP wikis are read-only"
  var folderOp = /^wiki\.(folder(?!Create)|selection)/.test(id)
  if ((folderOp || id === "wiki.compact" || id === "wiki.indexstats" || id === "wiki.export" || id === "graph.filestats" || id === "graph.html" || id.indexOf("absorb.") === 0) && (backend !== "fs" || archive || cfg.__catalog)) return "Requires a local filesystem wiki"
  if (id.indexOf("family.") === 0 && (backend !== "fs" || archive || cfg.__catalog || this.args.wikitarget)) return "Families require a local primary wiki"
  if (id.indexOf("discovery.") === 0 && (backend !== "fs" || archive || cfg.__catalog || this.args.wikitarget)) return "Discovery requires a local primary wiki"
  if (folderOp && this.args.wikitarget) return "Folder operations require a local primary wiki; mounted wikis are read-only"
  if (id === "dream.auto" && (backend !== "fs" || archive || cfg.__catalog || this.args.wikitarget)) return "Auto requires a local primary filesystem wiki"
  if (id === "dream.ontology") {
    if (backend !== "fs" || archive || cfg.__catalog || this.args.wikitarget) return "Ontology refresh requires a local primary filesystem wiki"
    var integration = MiniAWikiManager.integrationSettings(cfg, String(new java.io.File(cfg.root).getCanonicalPath()))
    if (!integration.wikiontology) return "Enable wikiontology=true in session settings"
  }
  if (id === "dream.rebuild" && (backend !== "fs" || archive || cfg.__catalog)) return "Full rebuild requires a local writable filesystem wiki"
  if (id === "wiki.compact" && toBoolean(cfg.wikiretrievalv2) === false) return "Compaction requires Retrieval V2"
  if (id.indexOf("graph.") === 0 && id !== "graph.html" && id !== "graph.filestats" && id !== "graph.settings" && id !== "graph.defaults" && toBoolean(cfg.usegraph) !== true) return "Enable usewikigraph=true in session settings"
  if (cfg.__catalog && (id.indexOf("dream.") === 0 || id.indexOf("ingest.") === 0 || id.indexOf("graph.") === 0 && id !== "graph.stats")) return "Select a concrete wiki target"
  return ""
}
MiniAWikiOps.prototype.command = function(spec, gates) {
  var values = merge(clone(this.args), { operation: spec.operation, params: spec.params }), required = [], self = this
  delete values.editor
  if (this.familyGrants) required.push("Set MINIA_FAMILY_GRANTS to the original wikifamilies file before replay")
  var discovery = /^(discovery\.|ontology\.|wiki\.answer$)/.test(spec.operation)
  if (spec.operation !== "ingest.run" && !discovery) delete values.mcp
  if (MiniAWikiOps.mutates(spec)) values.confirm = gates && toBoolean(gates.confirm) === true
  if (spec.operation === "dream.reorg") {
    values.backupconfirmed = gates && toBoolean(gates.backupconfirmed) === true
  }
  var parts = ["ojob", MiniAWikiOps.quote(MiniAWikiOps.basePath() + "/utils/wikiOps.yaml")]
  Object.keys(values).sort().forEach(function(k) {
    var v = values[k]
    if (isUnDef(v)) return
    var raw = isObject(v) ? JSON.stringify(v) : String(v)
    if (MiniAWikiOps.sensitive(k, v) || discovery && k === "mcp" || spec.operation === "ingest.run" && (k === "params" && isDef(v.args) || k === "ingestargs" || k === "mcp")) {
      var env = "MINIA_WIKIOPS_" + k.toUpperCase()
      required.push(env + " must contain the original " + k + " value (JSON for objects)")
      parts.push(k + '=\"${' + env + ':?Set ' + env + '}\"')
    } else parts.push(MiniAWikiOps.quote(k + "=" + raw))
  })
  if (spec.operation === "wiki.write") required.push("Keep the contentfile available; export this record to preserve edited content")
  return {
    command: "cd " + MiniAWikiOps.quote(MiniAWikiOps.basePath()) + " && " + parts.join(" "),
    displayCommand: "cd " + MiniAWikiOps.quote(MiniAWikiOps.basePath()) + " &&\n" + parts.slice(0, 2).join(" ") + " \\\n    " + parts.slice(2).join(" \\\n    "),
    prerequisites: required
  }
}
// Keep shell continuations at argument boundaries, never wrap inside quoted values.
MiniAWikiOps.formatReplay = function(replay) {
  var style = "FG(242),ITALIC"
  var out = "💻 Run the same operation from the command line:" + "\n" +
    ansiColor(style, replay.displayCommand || replay.command)
  if ((replay.prerequisites || []).length) out += "\n" + ansiColor(style, replay.prerequisites.map(function(note) { return "Prerequisite: " + note }).join("\n"))
  return out
}

// Build the model with other inherited ontologies, without selecting them. Called by the family host only.
MiniAWikiOps.prototype.layerEffect = function(foundation, keyOnly) {
  var cfg = this.targetConfig()
  if (!MiniAWikiManager.integrationSettings(cfg, String(new java.io.File(cfg.root).getCanonicalPath())).wikiontology) return { ok: false, error: "ontology_disabled" }
  cfg.access = "ro"
  cfg.skipBootstrap = true
  var wm = __miniAWikiCreatePrimary(cfg, (level, msg) => this.log(msg))
  try {
    wm._familyGrants = this.familyGrants
    wm._layerCandidate = { foundation: foundation, keyOnly: keyOnly === true }
    return wm.ontology("layerPreview", {})
  } finally {
    wm.close()
  }
}

MiniAWikiOps.prototype._execute = function(spec, gates, pending) {
  var self = this, id = spec.operation, p = spec.params, op = MiniAWikiOps.operation(id), wm
  try {
    spec = this.spec(spec.operation, spec.params)
    p = spec.params
    var reason = this.unavailable(spec)
    if (reason) throw new Error(reason)
    if (MiniAWikiOps.mutates(spec) && !(gates && toBoolean(gates.confirm) === true)) throw new Error("Mutation requires confirm=true")
    if (id === "dream.reorg" && this.args.dreamwikipolicy !== "preserve" && (!(gates && toBoolean(gates.backupconfirmed) === true) || toBoolean(this.args.dreamwikireorg) !== true || this.args.dreamwikiapproval !== "auto")) throw new Error("Reorg requires backupconfirmed=true, dreamwikireorg=true and dreamwikiapproval=auto")
    if (id === "wiki.compact" && MiniAWikiOps.mutates(spec) && toBoolean(p.offline) !== true) throw new Error("Compaction requires params.offline=true after stopping other readers and writers")
    var a = merge({}, this.args), cfg = this.targetConfig(), group = id.split(".")[0], action = id.split(".")[1]
    var host
    if (!a.wikitarget && (this.familyGrants || getEnv("MINIA_FAMILY_GRANTS")) && ["family", "discovery", "ontology", "graph", "ingest", "dream"].includes(group)) {
      loadLib(__miniAPath("js/wiki/mini-a-families.js"))
      host = MiniAFamilies.host(cfg, this.familyGrants)
      if (host && pending) pending.close = host.close
    }
    if (group === "family") {
      if (!host) throw new Error("No family grant for this primary wiki")
      return host.execute(action, p, this)
    }
    var family = this.family
    if (host && ["ingest.run", "graph.build", "graph.embeddings", "graph.reconcile", "ontology.incremental", "dream.graph", "dream.rebuild", "dream.apply", "dream.ontology"].includes(id)) {
      family = host.session(id, toBoolean(p.dryrun) === true ? __ : pending)
    }
    if (group === "discovery" && ["start", "resume", "refresh"].includes(action)) {
      if (host && !this.discoveryAuthorization) {
        cfg.familyOrder = function(tasks) { return host.order(tasks, pending) }
        family = host.session(id, pending)
      }
      if (family && !a.wikitarget && !this.discoveryAuthorization) cfg.familySession = function() { return family }
    }
    if (group === "ontology" || id === "wiki.answer") {
      // Mounted wikis can be read. Everything else still needs the primary wiki.
      var mounted = !!this.args.wikitarget || cfg.__catalog
      if (mounted && !["wiki.answer", "ontology.query", "ontology.status", "ontology.model", "ontology.explore", "ontology.export"].includes(id) ||
          !cfg.__catalog && (cfg.backend || "fs") !== "fs") throw new Error("Requires local primary wiki")
      if (this.args.wikitarget) {
        var parent = this.config()
        ;["wikiontology", "wikiunifiedretrieval"].forEach(function(k) { if (isUnDef(cfg[k])) cfg[k] = parent[k] })
      }
      if (!cfg.__catalog) {
        var integration = MiniAWikiManager.integrationSettings(cfg, String(new java.io.File(cfg.root).getCanonicalPath()))
        if (!integration[group === "ontology" ? "wikiontology" : "wikiunifiedretrieval"]) return { ok: false, error: "disabled" }
      }
      cfg.skipBootstrap = true
      if (["ontology.advise", "ontology.incremental", "ontology.pending", "ontology.induce"].includes(id) || id === "ontology.curate" && ["acceptAdvice", "dismissAdvice", "acceptBatch"].includes(p.decision)) {
        if (toBoolean(a.wikiontologyadvisor) !== true) return { ok: false, error: "advisor_disabled" }
        cfg.wikiontologyadvisor = true
        // The host owns the draft. Request parameters never supply the original proposal.
        if (this.advisorSession) cfg.advisorSession = () => self.advisorSession
      }
    }

    if (group === "discovery") {
      loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
      // Owner access is a host capability, never an operation parameter.
      cfg.discoveryOwner = !!(gates && gates.localOwner === true)
      if (action === "guided") {
        loadLib(__miniAPath("js/wiki/mini-a-discovery-review.js"))
        return MiniADiscoveryReview(this, cfg, p)
      }
      // Compare a goal with the ontology that already exists, including imports. It is read locally.
      if (["assess", "start", "refresh"].includes(action) && !a.wikitarget && !cfg.__catalog &&
          MiniAWikiManager.integrationSettings(cfg, String(new java.io.File(cfg.root).getCanonicalPath())).wikiontology) {
        cfg.knownOntology = function() {
          try {
            var read = view => self.execute(self.spec("ontology.model", { view: view, limit: 500 }))
            var entries = read("instances")
            var relations = read("relations")
            if (!entries.ok || !relations.ok) return
            var things = entries.items.filter(i => !i.owner)
            var ids = new Set(things.map(i => i.id))
            var classes = read("classes")
            return { names: things.map(i => i.label), classes: [].concat.apply([], (classes.items || []).filter(c => !c.document).map(c => c.shared ? [c.label, c.shared] : [c.label])), links: relations.items.filter(r => ids.has(r.subject.id) && ids.has(r.object.id) &&
              !["mentions", "references"].includes(r.predicate)).map(r => [r.subject.label, r.predicate, r.object.label]) }
          } catch (ignore) {}
        }
      }
      return MiniADiscovery.execute(cfg, action, p)
    }

    if (group === "graph" || id === "dream.rebuild" || id === "wiki.compact" && a.dreamwikipolicy === "preserve") cfg.skipBootstrap = true
    if (id.indexOf("wiki.folder") === 0) cfg.skipBootstrap = true
    if (id === "wiki.folderRestore") { cfg.folderRecovery = true; cfg.maintenanceSourceOnly = true }
    delete a.wikiman; delete a.wikitarget
    if (this.args.wikitarget) {
      // Services that accept CLI arguments must receive the selected mount, never the primary.
      var mapping = { root: "wikiroot", backend: "wikibackend", access: "wikiaccess", indexdir: "wikiindexdir", bucket: "wikibucket", prefix: "wikiprefix", url: "wikiurl", accessKey: "wikiaccesskey", secret: "wikisecret", region: "wikiregion", esurl: "wikiurl", esindex: "wikiprefix", esuser: "wikiaccesskey", espass: "wikisecret", usegraph: "usewikigraph" }
      Object.keys(mapping).forEach(function(k) { delete a[mapping[k]] })
      Object.keys(cfg).forEach(function(k) { if (mapping[k]) a[mapping[k]] = cfg[k]; else if (k.indexOf("wiki") === 0) a[k] = cfg[k] })
      a.wikibackend = cfg.backend || "fs"; a.wikiaccess = "ro"; delete a.wikimounts
    }
    if (a.libs) __miniALoadLibraries(a.libs, this.log, this.log)
    if (id === "graph.html") {
      if (io.fileExists(p.output)) throw new Error("Output already exists; choose a new HTML filename")
      return this.utility("wikiGraph", { dir: cfg.root, output: p.output, title: p.title })
    }
    if (id === "wiki.export") {
      if (io.fileExists(p.output)) throw new Error("Output already exists; choose a new ZIP filename")
      new MiniAFileAccess(this.args.fileallow).assert(p.output)
      cfg.access = "ro"; cfg.wikiretrievalv2 = true
      wm = __miniAWikiCreatePrimary(cfg, function(level, msg) { self.log(msg) })
      wm._familyGrants = this.familyGrants
      return wm.exportWiki(p.output, { nobundle: p.nobundle === true })
    }
    if (id === "wiki.indexstats") {
      if (!new java.io.File(String(cfg.indexdir || cfg.root)).isDirectory()) throw new Error("Index directory does not exist")
      return this.utility("indexStats", { dir: cfg.indexdir || cfg.root, top: p.top })
    }
    if (id === "graph.filestats") {
      var graphFile = String(cfg.indexdir || cfg.root) + "/.mini-a-wiki-graph/graph.json"
      if (!io.fileExists(graphFile)) throw new Error("No persisted graph at " + graphFile)
      return this.utility("graphStats", { file: graphFile, top: p.top })
    }
    if (group === "dream") {
      global.__mini_a_dreams_lib_mode = true
      loadLib(__miniAPath("js/memory/mini-a-dreams.js"), true)
      // Only mounted plan is read-only; carry its exact configuration into Dream.
      var dream = new MiniADreams(a, this.log)
      var originalConfig = dream._buildWikiConfig
      dream._buildWikiConfig = function() {
        if (self.args.wikitarget) return cfg
        var settings = merge(originalConfig.call(dream), { access: cfg.access })
        if (family) settings.familySession = function() { return family }
        return settings
      }
      dream._args.dreamwikimode = action; dream._args.dreammode = "wiki"
      dream._args.dreamwikidryrun = action === "plan" || ["auto", "ontology"].includes(action) && p.dryrun === true
      if (action === "reorg") {
        dream._args.dreamwikiinstructions = String(p.instructions || a.dreamwikiinstructions || "")
        dream._args.dreamwikiorganize = String(p.organize || a.dreamwikiorganize || "none")
      }
      if (action === "ontology") {
        dream._args.isCancelled = self.isCancelled
        return dream.dreamWiki(p)
      }
      return dream.dreamWiki(["rebuild", "graph"].indexOf(action) >= 0 ? merge(p.rebuild || p, { onProgress: self.onGraphProgress, formatModelError: self.formatModelError, isCancelled: self.isCancelled }) : __)
    }
    if (group === "absorb") {
      loadLib(__miniAPath("js/wiki/mini-a-absorb.js"))
      a.absorbop = action; a.absorbplan = p.id; a.absorbspec = p.spec
      return new MiniAAbsorb(a, this.log).run()
    }
    if (group === "ingest") {
      global.__mini_a_ingest_lib_mode = true
      loadLib(__miniAPath("js/wiki/mini-a-ingest.js"))
      if (action === "run") {
        a.ingestsource = p.source; a.ingestsection = p.section; a.ingestdryrun = toBoolean(p.dryrun) === true
        Object.keys(p).forEach(function(k) { if (["source", "section", "dryrun"].indexOf(k) < 0) a["ingest" + k] = p[k] })
      }
      var ingest = new MiniAIngest(a, this.log)
      if (family && !a.wikitarget) ingest.family = family
      ingest._officeCancelled = self.isCancelled
      ingest._gitSnapshot = self.ingestGitSnapshot
      ingest._remoteConnectionOptions = self.ingestRemoteConnectionOptions
      // A V2 manager references its engine and cannot be deep-merged into Dream args.
      // Preview/recovery borrow only the reader; resolve configuration independently.
      ingest._buildWikiConfig = function() { return cfg }
      if (action === "run" && !a.ingestdryrun) return ingest.run()
      if (action === "resume" || action === "discard") return ingest.manageRecovery(action, p.id, true)
      cfg.access = "ro"
      wm = __miniAWikiCreatePrimary(cfg, function(level, msg) { self.log(msg) })
      wm._familyGrants = this.familyGrants
      ingest._args.wikimanager = wm
      return action === "run" ? ingest.run() : ingest.manageRecovery(action === "recovery" ? "list" : action, p.id, true)
    }
    // Stats follows the console manager lifecycle, including an empty writable graph.
    // Other inspection operations use readers; mounted configs remain read-only.
    if (!MiniAWikiOps.mutates(spec) && id !== "wiki.compact" && id !== "graph.stats") cfg.access = "ro"
    wm = __miniAWikiCreatePrimary(cfg, function(level, msg) { self.log(msg) })
    wm._familyGrants = this.familyGrants
    if (MiniAWikiOps.mutates(spec) && wm._access !== "rw") throw new Error("Selected backend is read-only")
    if (family && !a.wikitarget) {
      wm._config.family = family
      if (wm._graph && group === "graph" && wm._access === "rw") wm._graph._cfg.family = family
    }
    if (group === "skills") {
      // Resolve names through the same local registry and repository allowlist used by WikiMan.
      if (action === "gitSelections" || action === "saveGitSelection" || isDef(p.selectionName)) {
        if (wm._backendType !== "fs" || wm._catalog || wm._archiveRoot || a.wikitarget) throw new Error("Choose a local primary wiki")
        loadLib(__miniAPath("js/studio/wiki-studio-git.js"))
        var root = new MiniAFileAccess(a.fileallow).assert(wm._backend.root)
        if (action === "gitSelections") return { items: WikiStudio.gitSelections(root, a) }
        if (action === "saveGitSelection") {
          if (!isMap(p.git)) throw new Error("Provide name and git selection")
          var entry = Object.assign({}, p.git, { name: p.name })
          return { items: WikiStudio.changeGitSelection(root, p.expected, entry, a) }
        }
        if (!["gitUpdates", "importPreview", "importApply"].includes(action) || isDef(p.git)) throw new Error("Choose one Git source")
        var saved = WikiStudio.gitSelections(root, a).find(item => item.name === p.selectionName)
        if (!saved) throw new Error("Unknown or unavailable Git selection")
        p.git = WikiStudio.gitSelectionValues(saved, a)
        if (isDef(p.commit)) p.git.commit = p.commit
      }
      // Only a trusted local caller can supply a Studio directory resolver.
      return MiniASkillLibrary.run(wm, action, p, this.skillHost || a)
    }
    if (group === "ontology") return wm.ontology(action, p)
    if (id === "wiki.answer") return wm.answer(p.question, p)
    if (group === "graph") {
      if (action === "settings" || action === "defaults") return wm.graphBuildSettings(p, action === "defaults")
      if (action === "build") {
        var settings = wm.graphBuildSettings(p)
        p = merge(p, settings.effective)
        this.log(af.toSLON(settings))
        if (p.extraction === "semantic" && p.modelHelp === "auto") {
          global.__mini_a_dreams_lib_mode = true
          loadLib(__miniAPath("js/memory/mini-a-dreams.js"), true)
          var graphDream = new MiniADreams(a, this.log)
          wm._graph._cfg.modelExtractors = graphDream._graphExtractors()
          wm._graph._cfg.decisionExtractor = graphDream._graphDecisionExtractor()
        }
        p.formatModelError = this.formatModelError
        p.onProgress = this.onGraphProgress || function(progress) { self.log(af.toSLON(progress)) }
        p.isCancelled = this.isCancelled
      }
      if (action === "falkor" && !String(p.query || "").trim()) delete p.query
      return wm.graph(action, p)
    }
    if (action === "context") return wm.context(p)
    if (action === "mounts") return { mounts: wm.mounts(), graph: toBoolean(cfg.usegraph) === true ? wm.graph("stats") : { enabled: false } }
    if (action === "list") return wm.list(p.path || "", p)
    if (action === "tree") return wm.tree(p.path || "", p.maxDepth)
    if (action === "browse") return wm.browse(p.path || "")
    if (action === "read") {
      var page = wm.agenticRead(p.path, p)
      if (!page) return { ok: false, error: "Page not found: " + p.path }
      if (page.error) page.ok = false
      return page
    }
    if (action === "search") {
      var hits = wm.search(p.query, p)
      if (!isArray(hits)) return hits
      var search = { ok: true, results: hits }
      ;["sources", "outcome", "budget", "stopReasons", "truncated", "effectiveMode"].forEach(function(k) { if (isDef(hits[k])) search[k] = hits[k] })
      if (hits.outcome === "partial" || hits.truncated === true) search.warning = "Search coverage is incomplete; absence is not established."
      return search
    }
    if (action === "backlinks") {
      var incoming = wm.backlinks(p.path)
      // V2 excludes navigation pages from search. Include the local section's
      // index for management reads without scanning or indexing the wiki.
      if (incoming.error || !incoming.generation || wm._backendType !== "fs" ||
          wm._archiveRoot || !/^[\w-]+(?:\/[\w-]+)*\/[\w-]+\.md$/.test(p.path)) return incoming
      var indexPath = p.path.slice(0, p.path.lastIndexOf("/") + 1) + "index.md"
      if (!wm._isControlPage(indexPath) || wm._isHiddenPath(p.path) ||
          indexPath === p.path || incoming.backlinks.some(b => b.path === indexPath)) return incoming
      var primaryRoot = new java.io.File(wm._backend.root).getCanonicalFile()
      var navigation = new java.io.File(primaryRoot, indexPath)
      if (!navigation.isFile() || !navigation.equals(navigation.getCanonicalFile())) return incoming
      var indexPage = wm.read(indexPath)
      if (!indexPage || !isString(indexPage.body)) return incoming
      var matches = []
      wm._extractLinkEntries(indexPage.body).forEach(function(entry) {
        var resolved = entry.type === "wiki" ? entry.raw : wm.resolveLink(indexPath, entry.raw)
        if (resolved === p.path) matches.push({ target: entry.raw, resolved: resolved })
      })
      if (matches.length) {
        var title = isString(indexPage.meta.title) ? indexPage.meta.title : indexPath
        incoming.backlinks.push({ path: indexPath, title: title, links: matches })
        incoming.count = incoming.backlinks.length
      }
      return incoming
    }
    if (action === "lint") {
      var lint = wm.lint(__, p), offset = p.offset || 0, limit = p.limit || 50
      lint.total_issues = lint.issues.length
      lint.issues = lint.issues.slice(offset, offset + limit)
      lint.truncated = offset + lint.issues.length < lint.total_issues
      if (lint.truncated) lint.next = { offset: offset + lint.issues.length, limit: limit }
      return lint
    }
    if (action === "write") {
      // Only the local TUI can register reviewed snapshots; request parameters cannot grant access.
      var reviewed = this._reviewedContent
      var content = reviewed && Object.prototype.hasOwnProperty.call(reviewed, p.contentfile)
        ? reviewed[p.contentfile] : io.readFileString(new MiniAFileAccess(this.args.fileallow).assert(p.contentfile))
      return wm.write(p.path, content)
    }
    // Only the launcher's repository allowlist can authorize saved destination changes.
    if (["folderPreview", "folderMove", "selectionPreview", "selectionMove"].includes(action)) {
      var moveOptions = { expectedRevision: p.expectedRevision, updateGitDestinations: p.updateGitDestinations, gitConfig: a }
      if (action === "folderPreview") return wm.previewFolder(p.from, p.to || null, moveOptions)
      if (action === "folderMove") return wm.moveFolder(p.from, p.to, moveOptions)
      var destination = String(p.to || "")
      var selected = MiniAWikiOps.items(p.items)
      if (action === "selectionPreview") return wm.previewSelection(selected, toBoolean(p["delete"]) === true ? null : destination, moveOptions)
      return wm.moveSelection(selected, destination, moveOptions)
    }
    if (action === "folderDelete") return wm.deleteFolder(p.from, p)
    if (action === "folderCreate") return wm.createFolder(p.path)
    if (action === "selectionDelete") return wm.deleteSelection(MiniAWikiOps.items(p.items), p)
    if (action === "folderRestore") return wm.restoreFolder(p.id)
    if (action === "move") return wm.move(p.from, p.to, p)
    if (action === "init") return wm.init(p.path || "")
    if (action === "delete") return wm.delete(p.path)
    if (action === "indexes") return wm.regenerateIndexes(p)
    if (action === "upgrade") return wm.upgradeAgents()
    if (action === "reindex") return wm.reindex()
    if (action === "compact") return wm.compact(p)
    throw new Error("No dispatcher for " + id)
  } catch(e) { return { ok: false, error: String(e.message || e), operation: id } }
  finally { if (wm) wm.close() }
}

// Utility jobs run in a child so their standalone exit/error handlers cannot end the TUI.
MiniAWikiOps.prototype.utility = function(name, args) {
  var command = new java.util.ArrayList(), child
  command.add(String(getOpenAFPath()) + "/ojob")
  command.add(MiniAWikiOps.basePath() + "/utils/" + name + ".yaml")
  Object.keys(args).forEach(function(k) { if (isDef(args[k])) command.add(k + "=" + String(args[k])) })
  try {
    var builder = new java.lang.ProcessBuilder(command).redirectErrorStream(true)
    // A profile given as wikidiscoveryprofile= exists only in this process; pass it on.
    if (typeof MiniADiscoveryProfile !== "undefined") MiniADiscoveryProfile.exportTo(builder)
    if (this.familyGrants) builder.environment().put("MINIA_FAMILY_GRANTS", this.familyGrants)
    child = builder.start()
    var reader = new java.io.BufferedReader(new java.io.InputStreamReader(child.getInputStream(), "UTF-8")), line, output = "", truncated = false
    try {
      while ((line = reader.readLine()) !== null) {
        var text = String(line)
        this.log(text)
        if (output.length < 262144) output += text.substring(0, 262144 - output.length) + "\n"
        else truncated = true
      }
    } finally { reader.close() }
    var code = child.waitFor()
    return { ok: code === 0, exit_code: code, output: output, truncated: truncated }
  } finally { if (child && child.isAlive()) child.destroy() }
}
MiniAWikiOps.prototype.execute = function(spec, gates) {
  var result
  var pending = {}
  try {
    result = this._execute(spec, gates, pending)
    if (isUnDef(result)) return { ok: false, error: "Operation returned no result", operation: spec.operation }
    if (isMap(result) && result.error && isUnDef(result.ok)) result.ok = false
    // A reporting or draft failure must never cause a completed wiki mutation to be retried.
    if (pending.delta && isMap(result) && result.ok) {
      try {
        result.familyDelta = pending.delta()
      } catch (ignore) {
        result.familyDelta = { unavailable: true }
      }
    }
    if (pending.finish && isMap(result) && result.ok !== false) {
      try {
        result.familyDraft = pending.finish()
      } catch (ignore) {
        result.familyDraft = { unavailable: true }
      }
    }
    return result
  } catch (error) {
    return { ok: false, error: String(error.message || error), operation: spec.operation }
  } finally {
    if (pending.close) {
      try {
        pending.close()
      } catch (ignore) {
        this.log("Unable to close family storage")
      }
    }
  }
}
