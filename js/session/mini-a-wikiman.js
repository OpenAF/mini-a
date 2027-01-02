// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

// Guided wiki operations UI. No model is initialized to open these menus.
loadLib(__miniAPath("js/wiki/mini-a-wikiops.js"))
loadLib(__miniAPath("js/core/mini-a-citations.js"))
loadLib(__miniAPath("js/wiki/mini-a-discovery-profile.js"))

var MiniAWikiMan = function(args, ui) {
  this.args = MiniAWikiOps.settings(args || {})
  this._familyGrants = MiniAWikiManager.familyGrantsPath(args && args.wikifamilies)
  this._fileallow = this.args.fileallow
  this._fileAccess = new MiniAFileAccess(this._fileallow)
  this._reviewedContent = {}
  this.history = []
  this.tempFiles = []
  this.ui = ui || {
    choose: function(prompt, choices) { return askChoose(prompt, choices, Math.min(12, choices.length)) },
    ask: function(prompt) { return ask(prompt) },
    print: function(value) { print(isString(value) ? value : printTree(value, __, { tableArrays: false, wordWrap: false })) }
  }
}
// Decorate labels only: operation IDs, category matching and menu indices stay stable.
MiniAWikiMan.menuLabel = function(label) {
  var names = {
    "I agree": "✅", "I disagree": "❌", "More evidence needed": "🔍", "I don’t know": "❓",
    "All pending": "📋", "Propose corrected identifier": "✏️", "Approve investigation": "✅",
    "Review findings": "🔎", "Inspect full evidence": "📖", "Skip": "⏭️",
    "Ontology Families": "🌳", "Manage inherited ontologies": "🌳", "Choose bases": "☑️", "Change an inherited statement": "✏️",
    "Ontology": "🔗",
    "Skills": "🧩", "Create skill": "✨", "Browse and search": "🔎", "Validate library": "🩺",
    "Import skills": "📥", "Export skills": "📤", "Move skills": "📂", "Try a task": "🧪", "Convert page to skill": "📝",
    "Discovery": "🧭", "Inspect": "🔎", "Browse & organize": "📂", "Pages & structure": "📝", "Indexes & storage": "🗂️", "Graph": "🕸️",
    "Dream": "💤", "Ingestion & absorption": "📥", "Session": "⚙️", "Exit": "👋", "Back": "🔙",
    "Advanced options: off": "⚙️", "Advanced options: on": "⚙️", "Show last result details": "📋", "Show last command line": "💻", "No": "❌", "Yes": "✅", "fs": "📁", "s3": "☁️", "s3fs": "☁️", "es": "🔎", "http": "🌐",
    "Configured primary / federation overview": "📚", "Set up another primary": "✨",
    "Local directory / checkout": "📂", "Git repository": "🌿", "File or ZIP": "📄", "Installed skills": "🧩",
    "Save named selection": "💾", "Check for updates": "🔍", "Check all for updates": "🔍", "Edit selection": "✏️", "Rename selection": "🏷️", "Delete selection": "🗑️",
    "Import content file": "📥", "Open configured external editor": "✏️",
    "Existing file or JSON/SLON": "📄", "Build a source selection": "🛠️",
    "Switch wiki": "📚", "Adjust session settings": "⚙️", "Attach read-only mount": "🔗",
    "Detach mount": "🔓", "Run history / export": "🕒",
    "Discovery setup": "🧭", "Create sample profile": "✨", "Show launch commands": "💻",
    "Public (shared snapshots)": "🌐", "Owner only (private, rw------- files)": "🔒"
  }
  var actions = {
    context: "ℹ️", indexstats: "📊", list: "📋", tree: "🌳", browse: "📂", read: "📖",
    search: "🔎", backlinks: "🔗", lint: "🩺", mounts: "📚", init: "✨", write: "✏️",
    move: "📦", folderCreate: "📁", selectionPreview: "📋", selectionMove: "📦", selectionDelete: "🗑️", delete: "🗑️", indexes: "🗂️", upgrade: "⬆️", reindex: "🔄", compact: "🗜️",
    stats: "📊", filestats: "🗄️", query: "🔎", retrieve: "📖", answer: "💬", neighbors: "🔗",
    path: "🧭", communities: "👥", surprise: "✨", cross: "🌐", export: "📤", build: "🛠️",
    report: "📋", falkor: "🗄️", html: "🌐", plan: "📝", apply: "✅", repair: "🔧",
    graph: "🕸️", reorg: "🧩", run: "📥", recovery: "🛟", resume: "▶️", discard: "🗑️",
    ontology: "🔗", model: "🧬", advise: "✨", incremental: "🔄", pending: "📋", status: "📊", show: "📖", cancel: "❌"
  }
  var title = String(label).replace(/ \[(unavailable|last used)\]$/, "").split(" [unavailable:")[0], icon = names[title]
  if (!icon) {
    var op = MiniAWikiOps.catalog.filter(function(entry) { return entry.title === title })[0]
    icon = op ? actions[op.id.split(".")[1]] : /^\d{4}-/.test(title) ? "🕒" : "📚"
  }
  return (icon || "⚙️") + " " + label
}

// Console adapters can return either the displayed label or a zero-based index.
MiniAWikiMan.prototype.choose = function(prompt, choices) {
  var labels = choices.map(MiniAWikiMan.menuLabel)
  var value = this.ui.choose(prompt, labels)
  if (isUnDef(value) || value === null || String(value).trim() === "") return -1
  var index = labels.indexOf(String(value))
  return index >= 0 ? index : __miniANormalizeChoiceIndex(value, labels.length)
}
MiniAWikiMan.consoleWidth = function() {
  try {
    var width = Number(__con.getTerminal().getWidth())
    if (isFinite(width) && width > 0) return Math.floor(width)
  } catch(ignore) {}
  return 80
}
MiniAWikiMan.prototype.separator = function() { this.ui.print(ansiColor("FG(240)", repeat(MiniAWikiMan.consoleWidth(), "╌"))) }
MiniAWikiMan.prototype.show = function(value) { this.ui.print(MiniAWikiOps.sanitize(value, this.args)) }
MiniAWikiMan.prototype.yes = function(prompt) { return this.choose(prompt, ["No", "Yes"]) === 1 }
MiniAWikiMan.prototype.input = function(prompt, fallback) {
  var value = this.ui.ask(prompt + (isDef(fallback) ? " [" + fallback + "]" : "") + " (/back cancels): ")
  if (value === null || isUnDef(value) || value === "/back") throw new Error("cancelled")
  if (!String(value).length && isDef(fallback)) return fallback
  return String(value)
}
MiniAWikiMan.prototype.runner = function() {
  var self = this
  this.args.fileallow = this._fileallow
  var runner = new MiniAWikiOps(this.args, function(msg) { self.show(msg) })
  runner.familyGrants = this._familyGrants
  runner.onGraphProgress = function(p) {
    var roles = p.callsByRole || {}
    self.ui.print(ansiColor("FG(249)", p.stage + " · " + p.processed + " pages visited · " + (p.sectionsCompleted || 0) + "/" + (p.sectionsTotal || 0) + " sections complete · " + (p.failedAttempts || 0) + " failed attempts · " + (p.deferredSections || 0) + " deferred sections · " + (p.relationshipsAccepted || 0) + " relationships accepted · " + p.calls + "/" + p.effective.maxCalls + " calls (LC " + (roles.lc || 0) + ", main " + (roles.main || 0) + ", decision " + (roles.decision || 0) + ") · " + p.estimatedTokens + "/" + p.effective.maxTokens + " estimated tokens · " + ((p.elapsedMs || 0) / 60000).toFixed(2) + "/" + p.effective.maxMinutes + " minutes" + (p.resumable ? " · runnable work remains; run again to continue" : "") + (p.retryRequired ? " · Retry failed sections resets failure limits and preserves successes" : "")))
  }
  runner._reviewedContent = this._reviewedContent
  return runner
}
MiniAWikiMan.prototype.mounts = function() {
  return __miniAWikiPrimaryConfig({}, this.args.wikiroot, this.args.wikimounts).__primaryMounts
}
MiniAWikiMan.prototype.setup = function() {
  var backend = this.choose("Backend", ["fs", "s3", "s3fs", "es", "http", "Back"])
  if (backend < 0 || backend === 5) return
  var next = { usewiki: true, wikiaccess: "ro", wikibackend: ["fs", "s3", "s3fs", "es", "http"][backend] }
  if (backend === 0 || backend === 2) next.wikiroot = this.input("Wiki root")
  if (backend === 1 || backend === 2) {
    next.wikibucket = this.input("Bucket")
    next.wikiprefix = this.input("Prefix", "wiki/")
  }
  if (backend === 3 || backend === 4) next.wikiurl = this.input("Backend URL")
  if (backend === 3) next.wikiprefix = this.input("Index name", "mini_a_wiki")
  if (backend !== 4 && this.yes("Open this primary with write access?")) next.wikiaccess = "rw"
  next.usewikigraph = this.yes("Enable wiki graph operations?")
  // Keep model settings, but do not carry another connection's credentials or caches.
  ;["model", "secpass", "libs", "editor", "studiogitrepositories"].forEach(function(k) { if (isDef(this.args[k])) next[k] = this.args[k] }, this)
  var extra = this.input("Additional connection settings as JSON/SLON (use existing credential mechanisms)", "{}")
  next = MiniAWikiOps.settings(merge(next, MiniAWikiOps.parse(extra)))
  next.fileallow = this._fileallow
  new MiniAWikiOps(next).config()
  this.args = next
}
MiniAWikiMan.prototype.selectTarget = function() {
  var mounts = this.mounts(), choices = ["Configured primary / federation overview"].concat(mounts.map(function(m) { return "@" + m.name + " (read-only mount)" }), ["Set up another primary", "Back"])
  var selected = this.choose("Select wiki", choices)
  if (selected === 0) delete this.args.wikitarget
  else if (selected > 0 && selected <= mounts.length) this.args.wikitarget = mounts[selected - 1].name
  else if (selected === mounts.length + 1) this.setup()
}
MiniAWikiMan.prototype.editPage = function(params) {
  var choice = this.choose("Page content", ["Import content file", "Open configured external editor", "Back"])
  if (choice < 0 || choice === 2) throw new Error("cancelled")
  var source
  if (choice === 0) source = this.input("Content file")
  else {
    var editor = this.args.editor || getEnv("EDITOR") || "vi", argv = MiniAWikiMan.editorArgs(String(editor))
    if (!argv.length) throw new Error("Invalid editor command")
    var runner = this.runner(), cfg = runner.targetConfig(), wm
    cfg.access = "ro"
    var raw = ""
    try {
      wm = new MiniAWikiManager(cfg)
      var page = wm.read(params.path)
      if (page) raw = isString(page.raw) ? page.raw : wm._backend.read(params.path) || ""
    } finally { if (wm) wm.close() }
    source = String(io.createTempFile("mini-a-wikiman-edit-", ".md"))
    this.tempFiles.push(source)
    io.writeFileString(source, raw)
    var command = new java.util.ArrayList()
    argv.forEach(function(arg) { command.add(arg) }); command.add(source)
    var child = new java.lang.ProcessBuilder(command).inheritIO().start()
    if (child.waitFor() !== 0) throw new Error("Editor failed; wiki page was not saved")
  }
  // Snapshot even imported files so replay within this session uses the reviewed content.
  var snapshot = String(io.createTempFile("mini-a-wikiman-content-", ".md"))
  this.tempFiles.push(snapshot)
  if (choice === 0) this._fileAccess.assert(source)
  var content = io.readFileString(source)
  io.writeFileString(snapshot, content)
  params.contentfile = snapshot
  this._reviewedContent[MiniAWikiOps.absolute(snapshot)] = content
  this.show({ page: params.path, content: content })
}
MiniAWikiMan.editorArgs = function(command) {
  var out = [], token = "", quote = "", escaped = false
  for (var i = 0; i < command.length; i++) {
    var c = command.charAt(i)
    if (escaped) { token += c; escaped = false }
    else if (c === "\\" && quote !== "'") escaped = true
    else if (quote) { if (c === quote) quote = ""; else token += c }
    else if (c === '"' || c === "'") quote = c
    else if (/\s/.test(c)) { if (token) { out.push(token); token = "" } }
    else token += c
  }
  if (quote || escaped) throw new Error("Unbalanced editor command")
  if (token) out.push(token)
  return out
}
MiniAWikiMan.prototype.absorbSpec = function() {
  var mode = this.choose("Absorption specification", ["Existing file or JSON/SLON", "Build a source selection", "Back"])
  if (mode < 0 || mode === 2) throw new Error("cancelled")
  if (mode === 0) return this.input("Specification file or JSON/SLON")
  var sources = []
  do {
    var source = { id: this.input("Unique source ID"), root: this.input("Source wiki folder") }
    var paths = this.input("Relative paths as a JSON array (empty selects all eligible pages)", "[]")
    source.paths = af.fromJSSLON(paths)
    if (!isArray(source.paths)) throw new Error("paths must be an array")
    if (!source.paths.length) source.all = true
    sources.push(source)
  } while (this.yes("Add another source?"))
  return { sources: sources }
}
// Bound the preview only; history retains the full sanitized result.
MiniAWikiMan.summary = function(value, depth) {
  depth = depth || 0
  if (isString(value)) return value.length > 320 ? value.substring(0, 320) + "… [see full details]" : value
  if (isArray(value)) return { count: value.length, preview: value.slice(0, 3).map(function(v) { return depth >= 1 ? "[see full details]" : MiniAWikiMan.summary(v, depth + 1) }) }
  if (isMap(value)) {
    if (depth >= 2) return "[see full details]"
    var out = {}, keys = Object.keys(value), important = ["ok", "error", "message", "warnings", "partial", "stopReasons", "nextAction"]
    keys.sort(function(a, b) { return (important.indexOf(a) < 0 ? 1 : 0) - (important.indexOf(b) < 0 ? 1 : 0) })
    keys.slice(0, 8).forEach(function(k) { out[k] = MiniAWikiMan.summary(value[k], depth + 1) })
    if (keys.length > 8) out.more = (keys.length - 8) + " more fields; see full details"
    return out
  }
  return value
}
// Manage a private root-bound draft without changing wiki access or launch arguments.
MiniAWikiMan.prototype.manageDiscovery = function(cfg, initial) {
  var self = this
  var draft = clone(initial.profile)
  var service = MiniADiscoveryProfile

  function pick(title, labels) {
    var choice = self.choose(title, labels.concat(["Back"]))
    if (choice < 0 || choice >= labels.length) throw new Error("cancelled")
    return choice
  }

  function paths(title, values) {
    var value = self.input(title + " (comma separated, - clears)", (values || []).join(","))
    return value === "-" ? [] : MiniAWikiOps.items(value)
  }

  // Share one host-bound consent decision across the selected public sources.
  function autonomous(catalog, change) {
    var models = catalog.models
    if (!models.length) throw new Error("Configure OAF_LC_MODEL or OAF_MODEL with bounded output and usage reporting.")
    var current = models.find(m => m.recipient === draft.exploration?.recipient)
    if (current && !change) return
    var model = models.length === 1 ? models[0] : models[pick("Exploration model", models.map(m => m.label))]
    if (current === model) return
    var rates = model.pricing
    self.show(rates ? "USD per million tokens · " + rates.input_per_million + " input · " + rates.output_per_million + " output" :
      "Cost unknown. Call, time and token limits apply. Configure pricing to enforce a USD limit.")
    if (!self.yes("Share the goal, selected public wiki and staged file excerpts, tool schemas and results with " + model.label + "?")) throw new Error("cancelled")
    draft.exploration = Object.assign({}, draft.exploration, { recipient: model.recipient })
    if (model.role === "gateway") {
      delete draft.exploration.inputTokens
      delete draft.exploration.outputTokens
    }
    draft.calls = Math.max(12, draft.calls)
    draft.sources.filter(s => s.wiki).forEach(function(s) {
      s.wiki.semantic = true
      s.wiki.modelAssistance = "off"
    })
  }

  // Inspect host-approved capabilities before selecting a tool. Back discards the entire edit.
  function selectConnection(index, existing) {
    var catalog = service.manage(cfg, { action: "catalog" })
    var choices = catalog.items.filter(item => item.enabled)
    if (!choices.length) throw new Error("Start with named MCP connections and a read-only Discovery grant.")
    var entry = choices[pick("Existing MCP connection", choices.map(item => item.label))]
    var items = service.manage(cfg, { action: "catalog", connection: entry.id }).items
    if (!items.length) throw new Error("This server advertised no tools.")
    var approved = existing.id === entry.id ? clone(existing.mcp) : []
    while (true) {
      var labels = items.map(t => (t.approved ? approved.some(a => a.digest === t.digest) ? "✓ " : "○ " : "🔒 ") + t.name)
      var choice = pick("Inspect a tool or finish selection", labels.concat(["Use selected reads"]))
      if (choice === items.length) {
        if (!approved.length) throw new Error("Select at least one approved read.")
        autonomous(catalog)
        draft.sources[index] = { id: entry.id, inventory: true, domain: existing.domain || "external", mcp: approved }
        return
      }
      var tool = items[choice]
      self.show({ name: tool.name, description: tool.description, schema: JSON.stringify(tool.schema), available: tool.approved })
      if (!tool.approved) continue
      var selected = approved.some(a => a.digest === tool.digest)
      if (!self.yes((selected ? "Remove " : "Authorize ") + tool.name + " on " + entry.id + "?")) continue
      approved = approved.filter(a => a.name !== tool.name)
      if (!selected) approved.push({ name: tool.name, digest: tool.digest })
    }
  }

  // Prepare a bounded selection before changing the draft.
  function stagedSource(previous) {
    var selection = { home: self.input("Studio home", previous?.home), wikiId: self.input("Studio wiki ID", previous?.wikiId) }
    var entries = service.manage(cfg, { action: "stagePreview", selection: selection }).sources
    if (!entries.length) throw new Error("Stage a source in Studio first.")
    var entry = entries[pick("Staged revision", entries.map(item => item.name + " · " + item.sourceId + " · " + item.revision))]
    Object.assign(selection, { sourceId: entry.sourceId, revision: entry.revision, inventory: entry.inventory })
    if (previous && previous.sourceId === entry.sourceId && previous.home === selection.home &&
        previous.wikiId === selection.wikiId) selection.previous = previous
    if (draft.audience !== "public") selection.privateOnly = true
    selection.include = paths("Files or folders", [])
    selection.exclude = paths("Exclude", [])
    selection.formats = paths("File extensions", [])
    selection.maxFiles = Number(self.input("Maximum files", "50"))
    selection.visionCalls = Number(self.input("Vision calls during preparation", "0"))
    var plan = service.manage(cfg, { action: "stagePreview", selection: selection })
    // Ask for native locators only when the selection contains Office files.
    var office = file => /\.(docx?|xlsx?|pptx?)$/i.test(file.path)
    if (plan.files.concat(plan.deferred).some(office) && self.yes("Select Office sheets, slides or sections by part number?")) {
      selection.structuredOffice = true
      selection.maxFileBytes = Number(self.input("Office file byte limit (up to 33554432)", "8388608"))
      plan = service.manage(cfg, { action: "stagePreview", selection: selection })
      selection.officeParts = {}
      plan.files.filter(office).forEach(function(file) {
        self.show({ file: file.path, parts: file.parts, total: file.partCount })
        var numbers = paths("Part numbers for " + file.path + " (- for all)", []).map(Number)
        if (numbers.length) selection.officeParts[file.path] = numbers
      })
    }
    self.show(plan)
    if (!plan.files.length) throw new Error("No eligible files. Adjust the selection.")
    if (entry.adhoc) {
      selection.keep = self.yes("Keep this ad-hoc source in the library for Discovery?")
      if (!selection.keep) throw new Error("cancelled")
    }
    if (plan.vision) {
      if (!self.yes("Send up to " + plan.visionCalls + " images to " + plan.vision.label + " now? Provider charges may apply.")) throw new Error("cancelled")
      selection.recipient = plan.vision.recipient
    }
    if (selection.previous) selection.retainPrevious = self.yes("Keep previous selections authorized for history and incremental refresh?")
    if (!self.yes(draft.audience === "public" ? "Prepare these files for public Discovery and any approved exploration model?" : "Prepare these files for private owner access?")) throw new Error("cancelled")
    var prepared = service.manage(cfg, { action: "stagePrepare", selection: selection, confirm: true })
    self.show(prepared.delta)
    return prepared.stagedSource
  }

  // Commit a source to the draft only after every prompt succeeds.
  function source() {
    var labels = ["Current wiki", "Approved MCP connection", "Reviewed document", "Studio import", "Existing MCP connection", "Staged source"]
    var index = pick("Sources", draft.sources.map(s => "Edit " + (s.id || s)).concat(["Add source"]))
    var s = clone(draft.sources[index] || {})
    if (index < draft.sources.length && pick("Source", ["Edit", "Remove"]) === 1) {
      draft.sources.splice(index, 1)
      return
    }
    var kind = index === draft.sources.length ? pick("Add source", labels) :
      isString(s) ? 1 : s.wiki ? 0 : s.document ? 2 : s.mcp ? 4 : s.stagedSource ? 5 : 3
    if (kind === 4) return selectConnection(index, s)
    if (kind === 1) {
      draft.sources[index] = self.input("Approved connection ID", isString(s) ? s : "")
      return
    }
    s.id = self.input("Source ID", s.id || (kind === 0 ? "current-wiki" : "source-" + (index + 1)))
    s.domain = self.input("Domain", s.domain || "wiki")
    s.inventory = true
    if (kind === 0) {
      var w = s.wiki || {}
      w.scope = ["all", "folders", "pages"][pick("Scope", ["Entire wiki", "Sub-wikis", "Selected pages"])]
      if (w.scope !== "all") w.include = paths("Included paths", w.include)
      w.exclude = paths("Excluded paths", w.exclude)
      w.links = pick("Internal links", ["On", "Off"]) === 0
      w.statements = pick("Explicit statements", ["On", "Off"]) === 0
      w.semantic = !!draft.exploration || self.yes("Discover topics and Graph V2 concepts?")
      w.modelAssistance = !draft.exploration && self.yes("Send prose to the operator-approved local model?") ? "on" : "off"
      s.wiki = w
    } else {
      s.publicRelease = draft.audience === "public"
      if (!s.publicRelease) s.ownerRelease = true
      if (kind === 5) {
        if (draft.publish) throw new Error("Disable automatic publication before adding staged evidence.")
        if (!s.publicRelease) delete s.publicRelease
        else delete s.ownerRelease
        s.stagedSource = stagedSource(s.stagedSource)
      } else if (kind === 2) {
        var doc = s.document || {}
        doc.path = self.input("Absolute wiki page path", doc.path || draft.root + "/")
        doc.sha256 = self.input("Reviewed SHA-256", doc.sha256)
        doc.lineage = self.input("Lineage", doc.lineage || "manual")
        doc.lines = paths("Reviewed lines", doc.lines).map(Number)
        s.document = doc
      } else {
        var grant = s.studioImport || {}
        grant.home = self.input("Studio home", grant.home)
        grant.wikiId = self.input("Studio wiki ID", grant.wikiId)
        grant.sourceId = self.input("Registered source ID", grant.sourceId)
        s.studioImport = grant
      }
    }
    draft.sources[index] = s
  }

  while (true) {
    self.separator()
    self.show({ wiki: draft.root, store: draft.store, active: initial.active, audience: draft.audience,
      sources: draft.sources.map(s => s.id || s), calls: draft.calls, seconds: draft.seconds, last: initial.last })
    self.separator()
    var choice = self.choose("Manage profile", ["Validate and save", "General", "Sources", "Execution",
      "Advanced JSON", "Import YAML or JSON", "Export YAML or JSON", "Rollback", "Back"])
    if (choice < 0 || choice === 8) return
    try {
      if (choice === 1) {
        var audiences = ["public", "owner", "shared"]
        draft.audience = audiences[pick("Audience (private evidence requires local ownership)", audiences)]
        if (draft.audience === "public" && self.yes("Use autonomous exploration?")) {
          autonomous(service.manage(cfg, { action: "catalog" }), true)
        } else delete draft.exploration
      } else if (choice === 2) source()
      else if (choice === 3) {
        var edited = clone(draft)
        ;["calls", "seconds", "freshSeconds", "concurrency"].forEach(function(key) {
          edited[key] = Number(self.input(key, draft[key] || 1))
        })
        if (edited.exploration) {
          var options = edited.exploration
          var tokens = self.input("Run token limit (- for call-based limit)", isDef(options.tokens) ? options.tokens : "-")
          if (tokens === "-") delete options.tokens
          else options.tokens = Number(tokens)
          // The gateway definition owns its limits, so the profile cannot override them.
          if (!service.manage(cfg, { action: "catalog" }).models.some(m => m.role === "gateway" && m.recipient === options.recipient)) {
            var input = self.input("Input token limit per call (2048-32768, - for 8192)", isDef(options.inputTokens) ? options.inputTokens : "-")
            if (input === "-") delete options.inputTokens
            else options.inputTokens = Number(input)
            var written = self.input("Output token limit per call (8-8192, - for 1024)", isDef(options.outputTokens) ? options.outputTokens : "-")
            if (written === "-") delete options.outputTokens
            else options.outputTokens = Number(written)
          }
          var cost = self.input("Run cost limit in USD (requires pricing, - clears)", isDef(options.maxCostUsd) ? options.maxCostUsd : "-")
          if (cost === "-") delete options.maxCostUsd
          else options.maxCostUsd = Number(cost)
        }
        edited.requireApproval = pick("Require approval", ["No", "Yes"]) === 1
        draft = edited
      } else if (choice === 4 || choice === 5) {
        var content
        var format = "json"
        if (choice === 4) content = self.input("Advanced profile JSON", JSON.stringify(draft))
        else {
          var file = self.input("Local profile path")
          self._fileAccess.assert(file)
          if (new java.io.File(file).length() > 1048576) throw new Error("Profile exceeds 1 MiB")
          content = io.readFileString(file)
          format = service.formatOf(file)
        }
        draft = service.manage(cfg, { action: "validate", content: content, format: format }).profile
      } else if (choice === 6) {
        var out = self.input("New local .yaml or .json file")
        self._fileAccess.assert(out)
        var exported = service.manage(cfg, { action: "validate", profile: draft, format: service.formatOf(out) })
        var target = new java.io.File(out)
        if (String(target.getCanonicalPath()).startsWith(draft.root + "/") || !/\.(json|ya?ml)$/i.test(out)) throw new Error("Choose a profile path outside the wiki")
        java.nio.file.Files.createFile(target.toPath(), java.nio.file.attribute.PosixFilePermissions.asFileAttribute(java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")))
        io.writeFileString(out, exported.content)
        self.show("Exported " + out)
      } else {
        var rollback = choice === 7
        if (rollback && !initial.rollback) throw new Error("No previous profile")
        if (!rollback) {
          var checked = service.manage(cfg, { action: "validate", profile: draft })
          self.show({ valid: true, changes: checked.comparison })
        }
        if (cfg.access !== "rw") throw new Error("Open this wiki with wikiaccess=rw to activate")
        if (!self.yes((rollback ? "Restore previous profile" : "Save and activate") + "? Changed policies require a new run ID.")) continue
        service.manage(cfg, { action: rollback ? "rollback" : "save", profile: draft, confirm: true, revision: initial.revision })
        self.show("Profile activated for subsequent runs on this wiki.")
        return
      }
    } catch (e) {
      if (String(e.message) !== "cancelled") self.show(e.discoveryCode || String(e.message || e))
    }
  }
}

MiniAWikiMan.prototype.category = function(group) {
  var self = this, last, advanced = false
  while (true) {
    var ops = MiniAWikiOps.catalog.filter(function(op) { return op.group === group }), runner = this.runner()
    // The guided flow supplies the exact claim and revision for individual opinions.
    if (group === "Discovery" && !advanced) ops = ops.filter(op => op.id !== "discovery.feedback")
    // Hide model actions unless the operator opted in at launch.
    if (group === "Ontology" && toBoolean(this.args.wikiontologyadvisor) !== true) {
      ops = ops.filter(op => !["ontology.advise", "ontology.incremental", "ontology.pending", "ontology.induce"].includes(op.id))
    }
    // The class vocabulary screen already offers these steps in order.
    if (group === "Ontology" && !advanced) {
      ops = ops.filter(op => !["ontology.induce", "ontology.importPreview", "ontology.importApply", "ontology.importUndo"].includes(op.id))
    }
    if (group === "Inspect" && !MiniAWikiManager.integrationSettings(this.args, runner.args.wikiroot).wikiunifiedretrieval) {
      ops = ops.filter(op => op.id !== "wiki.answer")
    }
    // OpenAF's chooser starts at zero; keep the last operation there for quick repeats.
    if (last) ops.sort(function(a, b) { return a.id === last ? -1 : b.id === last ? 1 : 0 })
    var labels = ops.map(function(op) {
      return op.title + (runner.unavailable({operation: op.id, params: op.defaults}) ? " [unavailable]" : op.id === last ? " [last used]" : "")
    })
    var extras = ["Advanced options: " + (advanced ? "on" : "off"), "Show last result details", "Show last command line", "Back"]
    // Keep the override local to this wiki and this visit to the Dream menu.
    if (group === "Dream") {
      var policy = MiniAWikiManager.dreamPolicy(runner.args)
      labels.unshift("Preserve existing pages · " + (policy === "preserve" ? "on" : "off"))
    }
    var managed = false
    if (group === "Discovery" && MiniADiscoveryProfile.directory() && !this.args.wikitarget) {
      var cfg = runner.targetConfig()
      if (cfg.backend === "fs" && MiniADiscoveryProfile.managed(cfg.root)) {
        loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
        cfg.discoveryOwner = true
        var info = MiniADiscoveryProfile.manage(cfg, { action: "get" })
        this.separator()
        this.show({ profile: info.active ? "Active" : "Setup required", sources: info.profile.sources.map(s => s.id || s), last: info.last })
        this.separator()
        labels.unshift("Manage profile")
        managed = true
      }
    }
    if (group === "Ontology Families") labels.unshift("Manage inherited ontologies")
    var selected = this.choose(group, labels.concat(extras))
    if (group === "Ontology Families") {
      if (selected === 0) {
        this.manageLayers()
        continue
      }
      // A cancelled menu stays cancelled. Anything else moves back by the added entry.
      if (selected > 0) selected--
    }
    if (managed && selected === 0) {
      this.manageDiscovery(cfg, info)
      continue
    }
    if (managed) selected--
    if (group === "Dream" && selected === 0) {
      var pick = this.choose("Preserve existing pages (skip edits and structural repairs)", ["On", "Off", "Use wiki default", "Back"])
      if (pick === 2) delete this.args.dreamwikipolicy
      if (pick === 0 || pick === 1) {
        this.args.dreamwikipolicy = pick === 0 ? "preserve" : "manage"
        var cfg = runner.targetConfig()
        if (!runner.args.wikitarget && cfg.backend === "fs" && cfg.access === "rw" && this.yes("Save " + this.args.dreamwikipolicy + " as the default for this wiki?")) {
          var manager = new MiniAWikiManager(merge(cfg, { skipBootstrap: true, maintenanceSourceOnly: true }), function() {})
          try {
            manager.saveDreamPolicy(this.args.dreamwikipolicy)
          } finally {
            manager.close()
          }
        }
      }
      continue
    }
    if (group === "Dream") selected--
    if (selected < 0 || selected === ops.length + 3) return
    if (selected === ops.length) { advanced = !advanced; continue }
    if (selected === ops.length + 1) {
      if (this.history.length) this.show(this.history[this.history.length - 1].result)
      else this.show("No operations have run yet.")
      continue
    }
    if (selected === ops.length + 2) { this.showLastCommand(); continue }
    if (selected >= ops.length) continue
    var op = ops[selected], reason = runner.unavailable({operation: op.id, params: op.defaults})
    if (reason) { this.ui.print(ansiColor("FG(249)", "Unavailable: " + reason)); continue }
    last = op.id
    try { this.runOperation(op.id, advanced) }
    catch(e) { if (String(e.message || e) !== "cancelled") this.ui.print(ansiColor("FG(196)", "❌ Operation failed: " + MiniAWikiOps.sanitize(String(e.message || e), this.args))) }
    this.showCurrentWiki()
  }
}
MiniAWikiMan.prototype.showLastCommand = function() {
  if (!this._lastReplay) { this.show("No operations have run yet."); return }
  this.separator()
  this.ui.print(MiniAWikiOps.formatReplay(this._lastReplay.replay))
  if (this._lastReplay.mutates) this.ui.print("Re-running this command authorizes the operation again. Failed/interrupted writes may be partial; use supported recovery actions.")
  this.separator()
}
MiniAWikiMan.prototype.record = function(runner, spec, gates) {
  var replay = runner.command(spec, gates)
  this.separator()
  this.ui.print(ansiColor("FG(41),BOLD", "▶ Running: " + spec.operation))
  if (spec.operation.startsWith("discovery.") && MiniADiscoveryProfile.managed(runner.targetConfig().root)) gates = Object.assign({}, gates, { localOwner: true })
  var started = Date.now(), result = runner.execute(spec, gates)
  // Family results and review inputs must not survive revocation in exportable history.
  if (spec.operation.startsWith("family.")) {
    this._lastReplay = __
    this.show(result)
    return result
  }
  var record = { time: new Date(started).toISOString(), elapsed_ms: Date.now() - started, operation: spec.operation,
    target: runner.args.wikitarget || runner.args.wikiroot || runner.args.wikiurl || runner.args.wikibucket,
    params: spec.params, result: result, command: replay.command, prerequisites: replay.prerequisites }
  record = MiniAWikiOps.sanitize(record, runner.args)
  // Keep the exact safe command: it already references credentials via environment variables.
  record.command = replay.command
  this.history.push(record)
  this._lastReplay = { replay: replay, mutates: MiniAWikiOps.mutates(spec) }
  this.ui.print(ansiColor(result && result.ok === false ? "FG(196),BOLD" : "FG(41),BOLD",
    (result && result.ok === false ? "❌ Failed: " : "✅ Completed: ") + spec.operation))
  this.ui.print(ansiColor("FG(249),ITALIC", "⏱ " + record.elapsed_ms + " ms"))
  // Show the answer and every locator without the generic preview's array truncation.
  if (spec.operation === "wiki.answer" && result.ok && isArray(record.result.citations)) {
    var registry = new MiniACitations("always")
    var packet = registry.packet(record.result, true)
    this.show(record.result.status + (record.result.partial ? " (partial)" : ""))
    this.show(packet.answer + MiniACitations.list(registry.resolve(packet.answer)))
  } else {
    this.show((spec.operation === "wiki.compact" || spec.operation === "dream.auto") ? record.result : MiniAWikiMan.summary(record.result))
  }
  if (spec.operation === "wiki.answer" && result.ok && result.guidance) {
    this.show({ unverifiedLead: result.guidance.steps.map(e => e.state + " · " + e.subject.value + " " + e.predicate + " " + e.object.value),
      relatedPassage: result.citations[result.guidance.relatedPassage - 1] })
  }
  if (spec.operation === "discovery.query" && result.ok && isArray(result.evidence)) {
    result.evidence.filter(o => o.passage).forEach(function(o) {
      this.show({ page: o.page, line: o.line, passage: o.passage.passageId, revision: o.revision })
    }, this)
  }
  if (result.error === "wiki_reindex_required") this.show("Run Reindex in Indexes & storage, then preview again.")
  if (result.error === "wiki_refresh_required") this.show("Reindex and refresh the run to update its citations.")
  if (result.error === "scope_changed") this.show("Use a new run ID or restore the original profile.")
  this.ui.print(ansiColor("FG(249)", "Full output: Show last result details, or Session → Run history / export."))
  return result
}
// Start from a completed run or revisit one later. Keep review drafts out of replay history.
MiniAWikiMan.prototype.reviewFindings = function(runner, selected) {
  var owner = MiniADiscoveryProfile.managed(runner.targetConfig().root)
  var self = this

  // Each operation retains the normal profile, revision, owner and write checks.
  function read(operation, params) {
    var result = runner.execute(runner.spec(operation, params), { localOwner: owner })
    if (!result.ok) throw new Error(result.error)
    return result
  }
  if (!selected) {
    var runs = read("discovery.runs", {}).runs.filter(run => run.status === "completed")
    if (!runs.length) return this.show("Complete a Discovery run before reviewing findings.")
    var labels = runs.map(run => run.runId + " · " + new Date(run.started).toISOString())
    selected = runs[this.choose("Choose a completed Discovery run", labels.concat("Back"))]
    if (!selected) return
  }
  var request = { runId: selected.runId, skip: [] }
  var generation = selected.started || selected.generation
  var saved = 0
  var investigations = 0
  var reviewer = ""

  // Use the same priority order and session limit as the Studio workflow.
  function loadQuestion() {
    var page = read("discovery.guided", request)
    if (page.generation !== generation) throw new Error("Run changed. Reopen Review findings.")
    return page
  }
  var page = loadQuestion()
  this.separator()
  this.show({ run: selected.runId, pending: page.total, categories: page.counts })
  this.show(page.summary)
  page.notices.forEach(note => self.show(note))
  if (!page.categories.length) return this.show("No findings need review for this run.")
  var categories = page.categories.slice()
  if (page.total) categories.unshift("All pending")
  var category = categories[this.choose("Review category", categories.concat("Back"))]
  if (!category) return
  if (category !== "All pending") request.category = category
  var limit = [5, 10, 20][this.choose("Question limit", ["5", "10", "20", "Back"])]
  if (!limit) return
  if (request.category) page = loadQuestion()
  while (page.item && request.skip.length < limit) {
    var item = page.item
    this.separator()
    this.show("Question " + (request.skip.length + 1) + " of up to " + limit + " · " + item.category)
    this.show(item.question)
    this.show(item.statement)
    this.show(item.source + (item.target ? " → " + item.target : "") + " · " +
      (item.reason || item.state).replace(/_/g, " ") + " · " + item.related + " related claims" +
      (item.relevant ? " · Matches goal" : "") + (isNumber(item.confidence) ? " · Confidence " + Math.round(100 * item.confidence) + "%" : ""))
    item.evidence.forEach(function(ref) {
      self.show((ref.counter ? "Counterevidence" : "Evidence") + " · " + ref.source +
        (ref.line ? " · Line " + ref.line : "") + " · " + (ref.excerpt || ref.statement || ref.id))
    })
    this.show(item.detail)
    if (item.moreEvidence) this.show("Evidence sample only. Inspect full evidence before deciding.")
    if (!item.actions.length) this.show("Read-only. Saving requires write access and permission for this action.")
    var options = item.actions.map(action => action.label)
    var index = this.choose("Your answer", options.concat("Inspect full evidence", "Skip", "Back"))
    if (index < 0 || index >= options.length + 2) break
    if (index === options.length) {
      this.show(read("discovery.query", { runId: selected.runId, view: "ontology", browse: "detail", id: item.claim }))
      page = loadQuestion()
      continue
    }

    // Skips are local. Cancelled or incomplete answers never reach a writer.
    if (index < options.length) {
      var action = item.actions[index]
      var params = Object.assign({}, action.params)
      var online = action.operation === "ontology.investigate"
      if (!online && action.operation !== "ontology.review") {
        reviewer = this.input("Reviewer", reviewer || __).trim()
        if (!reviewer) {
          this.show("Enter a reviewer before saving.")
          continue
        }
        if (action.operation === "ontology.curate") {
          params.author = reviewer
          params.note = this.input("Reason").trim()
          if (!params.note) continue
        } else {
          params.reviewer = reviewer
          if (action.operation === "discovery.correct") {
            params.value = this.input("Corrected identifier").trim()
            if (!params.value) continue
          } else if (action.operation === "discovery.feedback") {
            params.note = this.input("Additional context (optional, visible in run history)", "").trim()
          }
        }
      }
      var prompt = online ? action.confirmation + " Run the targeted follow-up for this relationship?" :
        "Save “" + action.label + "” for " + selected.runId + "?"
      if (!this.yes(prompt)) continue
      var result = runner.execute(runner.spec(action.operation, params), { confirm: true, localOwner: owner })
      if (!result.ok) {
        this.show(result.error)
        if (online) this.show("Check Discovery and the investigation queue before retrying.")
        if (result.error === "revision_conflict") this.show("Review changed. Reopen Review findings.")
        return
      }
      if (online) {
        this.show(result.followUp.message)
        if (result.followUp.status === "not_run") return
        investigations++
        if (result.runId === selected.runId && result.generation) generation = result.generation
        if (result.status !== "completed") return
      } else {
        saved++
        this.show("Decision saved.")
      }
    }
    request.skip.push(item.id)
    page = loadQuestion()
  }
  this.show(page.summary)
  if (page.counts.Investigations && request.category && request.category !== "Investigations") {
    this.show("Reopen Review findings and choose Investigations to check follow-ups for this run.")
  }
  this.show({ run: selected.runId, saved: saved, investigations: investigations, skipped: request.skip.length - saved - investigations })
}

// Browse the same proposed edits as Studio before entering the normal confirmation flow.
MiniAWikiMan.prototype.reviewSuggestions = function(runner) {
  var view = "suggestions"
  var offset = 0
  var snapshot
  while (true) {
    var page = runner.execute(runner.spec("ontology.query", { browse: view, limit: 10, offset: offset }))
    if (!page.ok) throw new Error(page.error)
    if (snapshot && snapshot !== page.snapshot) throw new Error("Ontology changed. Reopen this menu.")
    snapshot = page.snapshot
    var dismissed = view === "dismissed"
    var labels = page.items.map(item => item.action + " · " + item.value.subject + " " + item.value.predicate +
      " " + item.value.object + " · " + (item.page || item.source))
    var navigation = [dismissed ? "Pending suggestions" : "Dismissed suggestions"]
    if (offset) navigation.push("Previous page")
    if (page.more) navigation.push("Next page")
    if (page.partial) this.show("Only visible sources are included. Some sources are unavailable.")
    var pick = this.choose((dismissed ? "Dismissed" : "Pending") + " suggestions (" + page.total + ")", labels.concat(navigation, "Back"))
    if (pick < 0 || pick >= labels.length + navigation.length) throw new Error("cancelled")
    if (pick >= labels.length) {
      var direction = navigation[pick - labels.length]
      if (direction === "Next page") offset += 10
      else if (direction === "Previous page") offset -= 10
      else {
        view = dismissed ? "suggestions" : "dismissed"
        offset = 0
      }
      continue
    }

    var item = page.items[pick]
    this.show(item)
    var effect = { reject: "Suppress this relationship", adopt: "Adopt as a manual assertion", add: "Add this manual relationship" }
    var choice = this.choose("Review the proposed change", dismissed ? ["Reopen suggestion", "Back"] :
      [effect[item.action], "Dismiss suggestion only", "Back"])
    if (choice < 0 || choice >= (dismissed ? 1 : 2)) continue
    return { snapshot: snapshot, id: item.id, decision: dismissed ? "reopen" : choice === 0 ? "approve" : "dismiss",
      author: this.input("Reviewer (self-reported)"), note: this.input("Reason") }
  }
}

// Preview a version before returning to the common confirmed mutation path.
MiniAWikiMan.prototype.versionHistory = function(runner) {
  var offset = 0
  var snapshot
  while (true) {
    var page = runner.execute(runner.spec("ontology.query", { browse: "versions", offset: offset, limit: 10 }))
    if (!page.ok) throw new Error(page.error)
    if (snapshot && snapshot !== page.snapshot) throw new Error("Ontology changed. Reopen version history.")
    snapshot = page.snapshot
    var rows = page.items.filter(item => item.version !== page.current)
    var labels = rows.map(item => "v" + item.version + " · " + item.decision + (item.author ? " · " + item.author + " · " + item.note : ""))
    var nav = []
    if (offset) nav.push("Newer")
    if (page.more) nav.push("Older")
    var pick = this.choose("Compare edits with v" + page.current, labels.concat(nav, ["Back"]))
    if (pick < 0 || pick >= rows.length + nav.length) throw new Error("cancelled")
    if (pick >= rows.length) {
      offset += nav[pick - rows.length] === "Older" ? 10 : -10
      continue
    }
    var version = rows[pick].version
    var diff = runner.execute(runner.spec("ontology.query", { browse: "diff", version: version }))
    if (!diff.ok || diff.snapshot !== snapshot) throw new Error(diff.error || "Ontology changed. Reopen version history.")
    this.show(diff.changes)
    if (!diff.changes.length || !this.yes("Restore edits to v" + version + " as a new version? Pages and dismissals stay unchanged.")) continue
    return { decision: "rollback", snapshot: snapshot, version: version, diffToken: diff.diffToken,
      author: this.input("Author (self-reported)"), note: this.input("Reason") }
  }
}

// Pick a visible relationship without copying opaque identifiers from the console.
MiniAWikiMan.prototype.curate = function(runner) {
  var decisions = ["add", "correct", "reject", "restore", "taxonomy", "suggestions", "versions", "identities"]
  var decision = decisions[this.choose("Manual ontology edit", ["Add", "Correct", "Reject", "Restore", "Create taxonomy entry", "Review suggestions", "Version history", "Resolve entities", "Back"])]
  if (!decision) throw new Error("cancelled")
  if (decision === "versions") return this.versionHistory(runner)
  if (decision === "suggestions") return this.reviewSuggestions(runner)
  var query = { browse: "index", limit: 30, offset: 0 }
  if (decision === "identities") query.browse = "identities"
  var params = { decision: decision }
  var edge
  var predicates
  var constraints
  var kind

  // Keep the selection tied to one snapshot across pages.
  while (true) {
    var page = runner.execute(runner.spec("ontology.query", query))
    if (!page.ok) throw new Error(page.error)
    if (query.offset && params.snapshot !== page.snapshot) throw new Error("Ontology changed. Reopen this menu.")
    if (!query.offset) {
      predicates = page.predicates
      constraints = page.constraints
    }
    // Review the full source group before recording an identity override.
    if (decision === "identities") {
      if (page.partial) throw new Error("Refresh the ontology and check source access first.")
      params.snapshot = page.snapshot
      var names = page.items.map(item => item.name + " · " + (item.merged ? "merged" : "separate") + " · " + item.decision)
      if (page.more) names.push("Next page")
      var position = this.choose("Same-name entities (" + page.total + ")", names.concat("Back"))
      if (position < 0 || position >= names.length) throw new Error("cancelled")
      if (position === page.items.length) {
        query.offset += page.items.length
        continue
      }
      var group = page.items[position]
      this.show(group)
      var choices = ["merge", "separate", "auto"].filter(choice => choice !== group.decision)
      params.decision = choices[this.choose("Apply to all listed pages", choices.concat("Back"))]
      if (!params.decision) throw new Error("cancelled")
      params.id = group.id
      break
    }
    if (decision === "taxonomy") {
      var kinds = ["entity", "class", "subClassOf", "type", "predicate", "constraint"]
      kind = kinds[this.choose("Create in the manual wiki source", ["Entity", "Class", "Subclass", "Instance", "Predicate", "Constraint", "Back"])]
      if (!kind) throw new Error("cancelled")
      params.snapshot = page.snapshot
      params.decision = "add"
      break
    }
    params.snapshot = page.snapshot
    var labels = page.edges.map(e => e.subject.value + " " + e.predicate + " " + e.object.value +
      " · " + (e.subject.sourceLabel || e.subject.source) + " · " + e.state)
    if (decision === "add") labels.push("Independent manual relationship")
    if (page.more) labels.push("Next page")
    var pick = this.choose(decision === "add" ? "Choose a source relationship or independent entry" : "Choose relationship", labels.concat("Back"))
    if (pick < 0 || pick >= labels.length) throw new Error("cancelled")
    if (page.more && pick === labels.length - 1) {
      query.offset += page.edges.length
      continue
    }
    edge = page.edges[pick]
    break
  }
  if (edge) {
    if (decision === "add") {
      if (!edge.added) params.anchor = edge.claim
      else if (edge.anchor) params.anchor = edge.anchor
    } else params.id = edge.claim
  }
  // Declarations, constraints and ordinary assertions share confirmation and history.
  if (params.decision === "add" || decision === "correct") {
    var correcting = decision === "correct"
    if (correcting && edge.predicate === "declaredAs") kind = edge.object.value
    if (["class", "entity", "predicate"].includes(kind)) {
      params.subject = this.input("Name for " + kind, correcting ? edge.subject.value : "")
      params.predicate = "declaredAs"
      params.object = kind
    } else {
      var options = predicates.concat(constraints)
      if (kind === "constraint") {
        params.predicate = constraints[this.choose("Constraint", constraints.concat("Back"))]
      } else if (kind) {
        params.predicate = kind
      } else {
        params.predicate = options[this.choose("Relationship or constraint", options.concat("Back"))]
      }
      if (!params.predicate) throw new Error("cancelled")
      if (constraints.includes(params.predicate)) {
        // Some rules pair two classes or two predicates instead of limiting one predicate.
        if (params.predicate === "disjointWith") {
          params.subject = this.input("First class", correcting ? edge.subject.value : "")
        } else {
          params.subject = predicates[this.choose("Constrained predicate", predicates.concat("Back"))]
          if (!params.subject) throw new Error("cancelled")
        }
        var fixed = params.predicate === "characteristic" ? ["transitive", "symmetric"] : params.predicate === "inverseOf" ? predicates : __
        if (fixed) {
          params.object = fixed[this.choose(params.predicate === "inverseOf" ? "Inverse predicate" : "Characteristic", fixed.concat("Back"))]
          if (!params.object) throw new Error("cancelled")
        }
        this.show(fixed ? "This describes the predicate. It does not add relationships." : "Constraint violations are flagged for review in this source.")
      } else {
        params.subject = this.input(kind === "subClassOf" ? "Subclass" : kind === "type" ? "Instance" : "Subject", edge ? edge.subject.value : "")
      }
      var label = params.predicate === "maxCardinality" ? "Maximum targets" : params.predicate === "disjointWith" ? "Class that shares nothing with it" : constraints.includes(params.predicate) ?
        "Required class" : params.predicate === "subClassOf" ? "Parent class" : params.predicate === "type" ? "Class" : "Object"
      if (!params.object) params.object = this.input(label, correcting ? String(edge.object.value) : "")
    }
  }
  params.author = this.input("Author (self-reported)")
  params.note = this.input("Reason")
  this.show(params)
  return params
}

// Keep the draft in this menu visit. Only explicit decisions reach the writer.
MiniAWikiMan.prototype.reviewAdvisor = function(runner, operation) {
  if (toBoolean(runner.args.wikiontologyadvisor) !== true) throw new Error("Enable wikiontologyadvisor=true")
  var params = {}
  if (operation === "ontology.incremental") {
    params.maxCalls = Number(this.input("Model calls including consolidation (1–32)", 4))
    params.maxTokens = Number(this.input("Total token budget (1–655360)", 32768))
    params.maxSeconds = Number(this.input("Model time budget in seconds (1–1800)", 120))
    this.show({ wiki: runner.args.wikiroot, limits: params })
    if (!this.yes("Send uncached passages and consolidation evidence to the main model and save proposals? Charges may apply.")) return
  } else if (operation !== "ontology.pending") {
    var paths = MiniAWikiOps.items(this.input("Indexed page paths, comma separated (blank samples up to 12 pages, * for whole wiki)", ""))
    if (paths.length === 1 && paths[0] === "*") {
      params.scope = "wiki"
      params.maxCalls = Number(this.input("Maximum model calls including consolidation (1–32)", 8))
      if (!Number.isInteger(params.maxCalls) || params.maxCalls < 1 || params.maxCalls > 32) throw new Error("Choose 1–32 calls.")
    } else if (paths.length) params.pages = paths
    params.guidance = this.input("Optional guidance", "")
    params.limit = Number(this.input("Maximum proposals (1–24)", 12))
    if (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 24) throw new Error("Choose 1–24 proposals.")
    this.show({ wiki: runner.args.wikiroot, scope: params.scope === "wiki" ? "Whole wiki" : paths.length ? paths : "First 12 eligible pages",
      maxCalls: params.maxCalls || 1, guidance: params.guidance })
    var scope = params.scope === "wiki" ? "all eligible indexed passages" : "sampled passages"
    if (!this.yes("Send " + scope + " and guidance to the main model? Charges may apply.")) return
  }
  runner.advisorSession = {}
  this.show(operation === "ontology.pending" ? "Checking cached proposals…" : "Generating proposals…")
  var draft = runner.execute(runner.spec(operation, params), { confirm: operation === "ontology.incremental" })
  if (!draft.ok) throw new Error(draft.error + " · Check the main model, page paths and V2 index.")
  this.show({ model: draft.model, pages: draft.pages, calls: draft.modelCalls, merged: draft.merged, omitted: draft.omitted,
    inputTokens: draft.inputTokens, outputTokens: draft.outputTokens,
    costMicros: draft.costMicros, passages: draft.passages, partial: draft.partial, rejected: draft.rejected })
  if (draft.budget) {
    this.show({ cacheHits: draft.cacheHits, remaining: draft.remaining, failed: draft.failed, stopReason: draft.stopReason })
    if (draft.remaining) this.show("Use Update advisor cache to continue. Increase the token budget if no requests fit.")
    if (draft.failed) this.show(draft.failed + " batches had unusable replies three times. They are skipped until their page or the model changes.")
  }
  if (!draft.proposals.length) return this.show("No new proposals.")
  var writable = runner.args.wikiaccess === "rw"
  this.show(writable ? "Approvals add manual entries, excluded from cited proofs. Back leaves pending items unsaved." :
    "Read-only preview. Reopen with wikiaccess=rw to save decisions.")
  // Review the same directed graph and prerequisite IDs as Studio.
  function preview(ui) {
    draft.proposals.forEach(function(entry, i) {
      var edge = entry.edge
      var dependency = entry.requires.map(id => draft.proposals.findIndex(other => other.id === id) + 1)
      ui.show((i + 1) + ". " + edge.subject.value + " ──" + edge.predicate + "──▶ " + edge.object.value +
        (dependency.length ? "  (requires " + dependency.map(n => n || "removed entry").join(", ") + ")" : ""))
    })
  }

  // Show every automatically included declaration before asking for one attributed confirmation.
  function batch(ui) {
    preview(ui)
    var numbers = MiniAWikiOps.items(ui.input("Entry numbers, comma separated (blank returns)", ""))
    if (!numbers.length) return
    var ids = new Set()
    numbers.forEach(function(number) {
      var entry = draft.proposals[Number(number) - 1]
      if (!/^[1-9][0-9]*$/.test(number) || !entry) throw new Error("Choose listed entry numbers.")
      ids.add(entry.id)
      entry.requires.forEach(id => ids.add(id))
    })
    var selected = draft.proposals.filter(entry => ids.has(entry.id))
    if (selected.length !== ids.size) return ui.show("Required declaration unavailable. Regenerate the draft.")
    selected.forEach(function(entry) {
      ui.show({ value: entry.value, rationale: entry.rationale })
      entry.evidence.forEach(e => ui.show({ page: e.passage.page, line: e.passage.startLine,
        quote: e.quote.replace(/[\x00-\x1f\x7f-\x9f]/g, " ") }))
    })
    var decision = { snapshot: draft.snapshot, ids: selected.map(i => i.id), decision: "acceptBatch",
      author: ui.input("Batch author"), note: ui.input("Batch reason") }
    if (!ui.yes("Save all " + selected.length + " manual entries together, including required declarations?")) return
    var result = runner.execute(runner.spec("ontology.curate", decision), { confirm: true })
    if (!result.ok) throw new Error(result.error)
    draft.snapshot = result.snapshot
    draft.proposals = draft.proposals.filter(i => !ids.has(i.id))
    draft.proposals.forEach(i => i.requires = i.requires.filter(id => !ids.has(id)))
    ui.show(selected.length + " manual entries saved.")
  }

  var retries = Object.create(null)
  while (draft.proposals.length) {
    var labels = draft.proposals.map(i => [i.value.subject, i.value.predicate, i.value.object].join(" · "))
    var actions = writable ? ["Preview graph", "Approve multiple entries", "Back"] : ["Preview graph", "Back"]
    var selected = this.choose("Review ontology proposals", labels.concat(actions))
    if (selected === labels.length) {
      preview(this)
      continue
    }
    if (writable && selected === labels.length + 1) {
      batch(this)
      continue
    }
    var item = draft.proposals[selected]
    if (!item) return
    this.show({ proposal: item.value, rationale: item.rationale })
    item.evidence.forEach(e => this.show({ page: e.passage.page, line: e.passage.startLine, endLine: e.passage.endLine,
      quote: e.quote.replace(/[\x00-\x1f\x7f-\x9f]/g, " ") }))
    if (!writable) continue
    var choice = this.choose("Review proposal", ["Approve", "Edit before approval", "Dismiss proposal", "Back"])
    if (choice < 0 || choice >= 3) continue
    var decision = { snapshot: draft.snapshot, id: item.id, decision: choice === 2 ? "dismissAdvice" : "acceptAdvice" }
    var previous = retries[item.id] || {}
    if (choice === 1) {
      decision.subject = this.input("Subject", previous.subject || item.value.subject)
      decision.predicate = this.input("Predicate", previous.predicate || item.value.predicate)
      decision.object = this.input("Object", previous.object || item.value.object)
    }
    decision.author = this.input("Reviewer (self-reported)", previous.author)
    decision.note = this.input("Reason", previous.note)
    this.show({ proposal: item.value, review: decision })
    if (!this.yes(choice === 2 ? "Dismiss this proposal without changing any relationship?" : "Save this manual entry?")) continue
    var result = runner.execute(runner.spec("ontology.curate", decision), { confirm: true })
    if (!result.ok) {
      retries[item.id] = decision
      this.show(result.error)
      if (["advisor_stale", "advisor_scope_unavailable", "suggestion_unavailable"].includes(result.error)) return
      continue
    }
    draft.snapshot = result.snapshot
    draft.proposals.splice(selected, 1)
    if (choice === 0) draft.proposals.forEach(i => i.requires = i.requires.filter(id => id !== item.id))
    this.show(choice === 2 ? "Proposal dismissed." : "Manual entry saved.")
  }
}

// Choose from live grants. Keep the primary parent first and let the user
// narrow each selection without writing an operation profile.
MiniAWikiMan.prototype.familySelection = function(runner) {
  var names = {}
  var status = runner.execute(runner.spec("family.status", {}))
  if (!status.ok) throw new Error(status.error)
  if (!status.available.length) throw new Error("No approved bases for this wiki")
  status.bases.forEach(base => names[base.pin] = base.name + " v" + base.version + (base.ontology ? " · ontology" : "") + " · " + base.pin.slice(0, 12))
  this.show({ root: runner.args.wikiroot, revision: status.revision, active: status.selected.pins.map(pin => names[pin] || pin) })

  var self = this
  function select(label, options, initial) {
    var selected = initial.slice()
    while (true) {
      var rows = options.map(value => (selected.includes(value) ? "☑ " : "☐ ") + (names[value] || value))
      var choice = self.ui.choose(label, rows.concat(["Continue", "🔙 Back"]))
      if (choice < 0 || choice > options.length) throw new Error("cancelled")
      if (choice === options.length) {
        if (selected.length) return selected
        self.show("Select at least one entry.")
      } else {
        var value = options[choice]
        if (selected.includes(value)) selected.splice(selected.indexOf(value), 1)
        else selected.push(value)
      }
    }
  }

  return { pins: select("Approved bases", status.available, status.selected.pins),
    modules: select("Inherited modules", status.modules, status.selected.modules || status.modules),
    sources: this.input("Source labels, comma separated (blank for all)", (status.selected.sources || []).join(",")),
    revision: status.revision }
}

// Review a selection against the current one. Return the parameters to apply, or nothing if it cannot be applied.
MiniAWikiMan.prototype.reviewFamilies = function(runner, params, rebase, show) {
  var self = this
  show = show || (preview => self.show(preview))
  var preview = runner.execute(runner.spec("family.preview", params))
  if (!preview.ok) {
    this.show(preview)
    return
  }
  show(preview)
  // An exception whose statement changed needs a decision. Show the effect again afterwards.
  if (preview.staleExceptions) {
    params.exceptions = {}
    preview.staleExceptions.forEach(function(item) {
      var choice = self.choose("Exception: " + item.was + " (" + item.reason + ")", ["Keep for the new version", "Drop", "Back"])
      if (choice !== 0 && choice !== 1) throw new Error("cancelled")
      params.exceptions[item.id] = choice === 0 ? "keep" : "drop"
    })
    preview = runner.execute(runner.spec("family.preview", params))
    if (!preview.ok) {
      this.show(preview)
      return
    }
    show(preview)
  }
  // The reviewed effect on the ontology is what gets applied.
  if (preview.digest) params.digest = preview.digest
  if (preview.conflicts.length && !rebase) {
    this.show("Use Rebase to review local corrections.")
    return
  }
  if (preview.conflicts.length) {
    params.resolutions = {}
    preview.conflicts.forEach(function(key) {
      var choice = self.choose(key, ["Keep local", "Use incoming", "Back"])
      if (choice !== 0 && choice !== 1) throw new Error("cancelled")
      params.resolutions[key] = choice === 0 ? "local" : "incoming"
    })
  }
  return params
}

// Say what a change does to this wiki's ontology, with the same groups as Studio.
MiniAWikiMan.prototype.showOntologyEffect = function(result) {
  var self = this
  var effect = result.ontologyEffect
  this.separator()
  this.ui.print(ansiColor("BOLD", "🔗 Changes to this wiki's ontology"))
  if (!effect) this.show("This changes nothing in the combined ontology.")
  else if (!effect.available) this.show("No comparison available · " + effect.reason)
  else {
    var usage = item => isNumber(item.pages) ? " · " + item.entries + (item.entries === 1 ? " entry, " : " entries, ") + item.pages + (item.pages === 1 ? " page" : " pages") : ""
    var groups = {
      removed: ["Removed", item => item.name + usage(item)],
      contradicted: ["New contradictions", item => item.detail],
      ambiguous: ["Names to decide", item => item.detail],
      moved: ["Entries that change class", item => item.from + " → " + item.to + usage(item)],
      renamed: ["Renamed", item => item.from + " → " + item.to + usage(item)],
      deprecated: ["Deprecated", item => item.name + (item.replacement ? " → " + item.replacement : "") + usage(item)],
      added: ["Added", item => item.name + " · " + item.layer],
      folded: ["Labels that join an inherited class", item => item.label + " → " + item.class],
      settled: ["No longer contradicted", item => item.detail]
    }
    var shown = Object.keys(groups).filter(key => effect.totals[key])
    if (effect.partial) this.show("Some pages or ontologies are not included in this comparison.")
    if (!shown.length) this.show("Nothing changes in the classes and entries.")
    shown.forEach(function(key) {
      self.show(groups[key][0] + " · " + effect.totals[key])
      effect[key].slice(0, 10).forEach(item => self.show("  " + groups[key][1](item)))
      if (effect.totals[key] > 10) self.show("  … and " + (effect.totals[key] - 10) + " more")
    })
  }
  this.separator()
}

// Print the inherited versions once each, then what needs attention.
MiniAWikiMan.prototype.showLayers = function(status) {
  var self = this
  var seen = new Set()
  var count = (value, one, many) => value + " " + (value === 1 ? one : many)
  this.separator()
  this.ui.print(ansiColor("BOLD", "🌳 Inherited ontologies") + ansiColor("FG(249)", " · selection revision " + status.revision))

  function branch(pin, depth) {
    var base = status.versions[pin]
    var layer = (status.ontologies || []).find(item => item.pin === pin)
    self.show(repeat(depth, "   ") + "• " + base.name + " v" + base.version + (seen.has(pin) ? " (see above)" : layer ?
      " · " + [count(layer.classes, "class", "classes"), count(layer.entries, "entry", "entries"), count(layer.relations, "relation", "relations"), count(layer.rules, "rule", "rules")].join(", ") : ""))
    if (seen.has(pin)) return
    seen.add(pin)
    status.dependencies[pin].forEach(parent => branch(parent, depth + 1))
  }
  status.selected.pins.forEach(pin => branch(pin, 0))
  if (!status.selected.pins.length) this.show(status.unavailable ? "Selection unavailable. Detach it or restore access." : "No bases attached.")
  ;(status.upgrades || []).forEach(u => this.show("⬆️ " + u.name + " " + u.to + " is available" + (u.direct ? "" : " through a new version of a selected ontology")))
  if (status.ontologiesOmitted) this.show("Ontologies are not used while a source filter is set.")
  if (status.ontologies && status.ontologies.length && !status.ontologiesInModel) this.show("The ontology of this wiki is off, so pages do not use these ontologies yet.")
  if (status.exceptionsWaiting) this.show(status.exceptionsWaiting + " exceptions wait until an ontology is selected.")
  var issues = status.ontologyIssues || []
  issues.slice(0, 10).forEach(i => this.show("⚠️ " + i.detail))
  if (issues.length > 10) this.show("… and " + (issues.length - 10) + " more open questions")
  this.separator()
}

// Show what a decision changes, then save it. Without write access this stays a preview.
MiniAWikiMan.prototype.saveReviewed = function(runner, id, params, question) {
  var preview = runner.execute(runner.spec(id + "Preview", params))
  if (!preview.ok) throw new Error(preview.error)
  this.showOntologyEffect(preview)
  if (runner.args.wikiaccess !== "rw" || !preview.canSelect) {
    this.show("Preview only. This wiki or its grant does not allow changes.")
    return
  }
  if (!this.yes(question)) return
  var saved = runner.execute(runner.spec(id, Object.assign({ revision: preview.revision }, params)), { confirm: true })
  if (!saved.ok) throw new Error(saved.error)
  this.show("Saved as selection revision " + saved.revision + ". Rollback restores the earlier one.")
}

// Find an inherited statement and record what this wiki uses instead. A target skips the search.
MiniAWikiMan.prototype.exceptStatement = function(runner, status, target, decision) {
  if (!target) {
    var found = runner.execute(runner.spec("family.statements", { query: this.input("Words in the statement (blank lists all)", "") }))
    if (!found.ok) throw new Error(found.error)
    if (!found.total) {
      this.show("No inherited statement has these words.")
      return
    }
    if (found.total > found.statements.length) this.show("First " + found.statements.length + " of " + found.total + " listed. Use more words to narrow them.")
    target = found.statements[this.choose("Statement", found.statements.map(s => s.text + " · " + s.layer).concat("Back"))]
    if (!target) throw new Error("cancelled")
  }
  if (!decision) {
    var labels = { suppress: "Leave it out", replace: "Use something else", restore: "Use the original statement" }
    var inherited = (status.exceptions || []).some(e => e.id === target.id && e.by !== "this wiki")
    var actions = target.actions.concat(inherited ? "restore" : [])
    decision = actions[this.choose(target.text, actions.map(key => labels[key]).concat("Back"))]
    if (!decision) throw new Error("cancelled")
  }
  var params = { target: target.id, decision: decision }
  if (decision === "replace") params.value = this.input("Replacement")
  params.reason = this.input("Reason")
  params.author = this.input("Your name")
  params.reviewBy = this.input("Check again on, YYYY-MM-DD (optional)", "")
  this.saveReviewed(runner, "family.except", params, "Save this exception for this wiki?")
}

// Decide what a shared class name means, or that two classes are one.
MiniAWikiMan.prototype.meanName = function(runner, status) {
  var names = status.sharedNames || []
  var decided = status.meanings || []
  if (names.length) this.show(names.map(n => n.name + " could mean " + n.choices.map(c => c.name).join(" or ")).join("\n"))
  var rows = names.map(n => "Decide what " + n.name + " means").concat("Two classes are the same", decided.map(m => "Remove: " + m.text + " · " + m.state), "Back")
  var choice = this.choose("Shared class names", rows)
  if (choice < 0 || choice >= rows.length - 1) throw new Error("cancelled")
  if (choice > names.length) return this.saveReviewed(runner, "family.mean", { decision: "remove", name: decided[choice - names.length - 1].id }, "Remove this decision?")

  var params = { decision: "same" }
  if (choice === names.length) {
    params.name = this.input("Class to keep")
    params.means = this.input("Class that is the same")
  } else {
    var name = names[choice]
    var means = name.choices[this.choose(name.name + " means", name.choices.map(c => c.name + (c.definition ? " · " + c.definition : "")).concat("Back"))]
    if (!means) throw new Error("cancelled")
    var where = this.choose("Where", ["In the whole wiki", "In a folder", "On one page", "Back"])
    if (!(where >= 0 && where < 3)) throw new Error("cancelled")
    params = { decision: "use", name: name.name, means: means.id, path: where ? this.input(where === 1 ? "Folder" : "Page").trim() : "" }
    if (where === 1 && !params.path.endsWith("/")) params.path += "/"
  }
  params.author = this.input("Your name")
  params.reason = this.input("Reason (optional)", "")
  this.saveReviewed(runner, "family.mean", params, "Save this decision for this wiki?")
}

// List exceptions. This wiki's own can be removed, and a parent's can be undone for this wiki.
MiniAWikiMan.prototype.exceptionList = function(runner, status) {
  var list = status.exceptions
  var item = list[this.choose("Exceptions", list.map(e => e.by + " · " + e.was + (e.now ? " → " + e.now : " · " + e.action) + " · " + e.state + (e.due ? " · review due" : "")).concat("Back"))]
  if (!item) throw new Error("cancelled")
  this.show({ statement: item.was, now: item.now, by: item.by, action: item.action, state: item.state, reason: item.reason, author: item.author, reviewBy: item.reviewBy })
  var own = item.by === "this wiki"
  if (!own && item.state === "stale") return
  if (this.choose("Exception", [own ? "Remove this exception" : "Use the original here", "Back"]) !== 0) return
  if (own) this.saveReviewed(runner, "family.except", { target: item.id, decision: "remove" }, "Remove this exception?")
  else this.exceptStatement(runner, status, { id: item.id, text: item.was, actions: [] }, "restore")
}

// One screen for the layer graph, upgrades, open questions and decisions, like the Studio view.
MiniAWikiMan.prototype.manageLayers = function() {
  var self = this
  while (true) {
    var runner = this.runner()
    var status = runner.execute(runner.spec("family.status", {}))
    if (!status.ok) throw new Error(status.error)
    this.showLayers(status)
    var writable = runner.args.wikiaccess === "rw" && status.canSelect
    var choices = []

    // Preview first. Applying needs write access and a confirmation.
    function change(params) {
      var reviewed = self.reviewFamilies(runner, params, true, preview => self.showOntologyEffect(preview))
      if (!reviewed) return
      if (!writable) {
        self.show("Preview only. This wiki or its grant does not allow changes.")
        return
      }
      if (!self.yes("Use these bases in place of the current selection?")) return
      var saved = runner.execute(runner.spec("family.rebase", reviewed), { confirm: true })
      if (!saved.ok) throw new Error(saved.error)
      self.show("Saved as selection revision " + saved.revision + ". Rollback restores the earlier one.")
    }

    ;(status.upgrades || []).filter(u => u.direct).forEach(u => choices.push(["Review upgrade: " + u.name + " " + u.from + " → " + u.to, function() {
      var old = status.ontologies.find(layer => layer.name === u.name && layer.version === u.from)
      change({ pins: status.selected.pins.map(pin => pin === old.pin ? u.pin : pin), modules: status.selected.modules || status.modules,
        sources: (status.selected.sources || []).join(","), revision: status.revision })
    }]))
    if (status.available.length) choices.push(["Choose bases", () => change(self.familySelection(runner))])
    if (status.ontologies && status.ontologies.length) {
      var targets = [].concat.apply([], (status.ontologyIssues || []).map(i => i.targets || []))
      if (targets.length) choices.push(["Settle an open question (" + targets.length + ")", function() {
        var target = targets[self.choose("Statement to change", targets.map(t => t.text + " · " + t.layer).concat("Back"))]
        if (!target) throw new Error("cancelled")
        var found = runner.execute(runner.spec("family.statements", { query: target.text }))
        if (!found.ok) throw new Error(found.error)
        self.exceptStatement(runner, status, found.statements.find(s => s.id === target.id))
      }])
      choices.push(["Change an inherited statement", () => self.exceptStatement(runner, status)])
      if (status.exceptions.length) choices.push(["Exceptions (" + status.exceptions.length + ")", () => self.exceptionList(runner, status)])
      choices.push(["Shared class names (" + status.sharedNames.length + ")", () => self.meanName(runner, status)])
    }
    var pick = this.choose("Inherited ontologies", choices.map(c => c[0]).concat("Back"))
    if (!(pick >= 0 && pick < choices.length)) return
    try {
      choices[pick][1]()
    } catch (e) {
      if (String(e.message || e) !== "cancelled") this.ui.print(ansiColor("FG(196)", "❌ Operation failed: " + MiniAWikiOps.sanitize(String(e.message || e), this.args)))
    }
  }
}

// Page through the consolidated ontology and show the evidence of one entry.
MiniAWikiMan.prototype.browseModel = function(runner) {
  var views = ["classes", "concepts", "taxonomy", "instances", "relations", "axioms", "issues", "changes"]
  var summary = runner.execute(runner.spec("ontology.model", {}))
  if (!summary.ok) throw new Error(summary.error)
  this.show(summary.quality)
  if (summary.pending) this.show(summary.pending + " pages pending. Choose Refresh from current Wiki passages to include them.")
  if (summary.coverage && summary.coverage.trimmed) this.show(summary.coverage.trimmed + " pages have more mentions or links than the model shows. Their statements are complete.")
  if (summary.coverage && summary.coverage.withheld) this.show(summary.coverage.withheld + " pages have folded or hidden sections, which the model leaves out.")
  if (summary.coverage && summary.coverage.hidden) this.show(summary.coverage.hidden + " pages are left out because of their HTML markup.")
  while (true) {
    var pick = this.choose("Consolidated ontology", ["Classes", "Concepts", "Taxonomy", "Instances", "Relations", "Rules", "Issues", "Changes", "Back"])
    if (!(pick >= 0 && pick < views.length)) return summary
    var query = { view: views[pick], limit: 10, offset: 0 }
    var search = this.input("Search (blank lists all)", "")
    if (search.trim()) query.search = search.trim()
    while (true) {
      var page = runner.execute(runner.spec("ontology.model", query))
      if (!page.ok) throw new Error(page.error)
      if (query.view === "changes" && !query.offset) {
        if (!page.refreshes.length) this.show(page.since ? "No changes since " + new Date(page.since).toISOString() + "." : "Nothing recorded yet. Refresh from the pages first.")
        page.refreshes.slice(0, 5).forEach(r => this.show(new Date(r.at).toISOString() + " · " + r.added + " added, " + r.removed + " removed, " +
          r.retyped + " retyped" + (r.rulesChanged ? " · Mini-A reads pages differently since this refresh" : "") +
          (r.listed < r.added + r.removed + r.retyped ? " · first " + r.listed + " listed" : "")))
      }
      var labels = page.items.map(function(item) {
        if (item.change) return item.change + " · " + item.label + " · " + item.kind + (item.from ? " · " + item.from + " → " + item.to : "") + (item.page ? " · " + item.page : "")
        var kinds = (item.classes || []).map(c => c.label).join(", ")
        if (item.subject && item.object) return item.subject.label + " " + item.predicate + " " + item.object.label + " · " + item.status
        return (item.label || item.kind) + (item.layer ? " · from " + item.layer.name + " " + item.layer.version : "") + (kinds ? " · " + kinds : "") + (item.detail ? " · " + item.detail : "") +
          (isDef(item.value) ? " · " + item.kind + " " + [].concat(item.value).join(", ") : "")
      })
      var navigation = []
      if (query.offset) navigation.push("Previous page")
      if (page.more) navigation.push("Next page")
      var choice = this.choose(query.view + " (" + page.total + ")", labels.concat(navigation, "Back"))
      if (!(choice >= 0 && choice < labels.length + navigation.length)) break
      if (choice >= labels.length) {
        query.offset += navigation[choice - labels.length] === "Next page" ? 10 : -10
        continue
      }
      if (page.items[choice].change === "removed") {
        this.show("This entry is no longer in the model.")
        continue
      }
      var detail = runner.execute(runner.spec("ontology.model", { view: "detail", id: page.items[choice].id }))
      this.show(detail.error === "item_missing" ? "A later refresh changed this entry again." : detail)
    }
  }
}

// Look up one entry, list its links or connect it to another. An unclear name offers its matches.
MiniAWikiMan.prototype.exploreModel = function(runner) {
  var self = this
  var operations = ["describe", "neighbors", "path"]

  function ask(params) {
    while (true) {
      var result = runner.execute(runner.spec("ontology.explore", params))
      if (!result.ok) throw new Error(result.error === "same_entry" ? "Choose two different entries." : result.error)
      if (result.status === "ambiguous") {
        var labels = result.matches.map(m => [m.label, m.kind, (m.classes || []).join(", "), m.owner, m.page].filter(Boolean).join(" · "))
        var match = result.matches[self.choose(result.total + " entries match", labels.concat("Back"))]
        if (!match) throw new Error("cancelled")
        if (result.field === "to") {
          delete params.to
          params.toId = match.id
        } else {
          delete params.name
          params.id = match.id
        }
        continue
      }
      if (result.status === "not_found" && result.matches) {
        self.show("No entry has that exact name." + (result.similar && result.similar.length ? " Similar: " + result.similar.join(", ") : ""))
        return
      }
      return result
    }
  }

  while (true) {
    var operation = operations[this.choose("Explore the ontology", ["Describe an entry", "List its links", "Connect two entries", "Back"])]
    if (!operation) return { ok: true }
    // A cancelled prompt or an error returns to this menu.
    try {
      var params = { operation: operation, name: this.input("Exact entry name") }
      if (operation === "path") params.to = this.input("Connect to")
      var result = ask(params)
      if (!result) continue
      if (operation === "describe") {
        this.show(result.entry)
        result.issues.forEach(issue => self.show(issue.kind.replace(/_/g, " ") + ": " + issue.detail))
        result.evidence.forEach(e => self.show((e.page || e.source) + (e.line ? " · line " + e.line : "") + " · " + e.quote.replace(/[\x00-\x1f\x7f-\x9f]/g, " ")))
      } else if (operation === "neighbors") {
        result.links.forEach(link => self.show((link.direction === "out" ? "→ " : "← ") + link.predicate + " " + link.node.label + " · " + link.status))
        this.show(result.links.length + " of " + result.total + " links")
      } else if (result.status === "found") {
        result.steps.forEach(step => self.show(step.subject.label + " ──" + step.predicate + "──▶ " + step.object.label + " · " + step.status))
        if (result.weak) this.show("This route uses unverified links or shared pages.")
        if (!result.sameDirection) this.show("The links do not all point the same way, so the two may only share something.")
      } else this.show("No connection within four links.")
    } catch (e) {
      if (String(e.message) !== "cancelled") this.show(String(e.message || e))
    }
  }
}

// Review the shared class names. Suggestions and files follow the same preview, import and undo steps as Studio.
MiniAWikiMan.prototype.classVocabulary = function(runner) {
  var self = this
  var advisor = toBoolean(runner.args.wikiontologyadvisor) === true
  var writable = runner.args.wikiaccess === "rw"
  var reasons = {
    invalid_vocabulary: "The file is not a class list. Use YAML or JSON with classes, or Turtle.",
    invalid_turtle: "The Turtle could not be read. Check its prefixes and punctuation.",
    vocabulary_empty: "No classes were found.",
    vocabulary_limit: "The vocabulary is too large. Import up to 500 classes and 1 MB of text.",
    nothing_to_import: "These classes are already in the vocabulary.",
    revision_conflict: "The vocabulary changed. Preview it again.",
    advisor_stale: "The wiki changed during the request. Try again."
  }

  function run(operation, params) {
    var result = runner.execute(runner.spec("ontology." + operation, params), { confirm: true })
    if (!result.ok) throw new Error(reasons[result.error] || result.error)
    return result
  }

  // Creating the file first refuses to replace an existing one.
  function save(content) {
    var out = self.input("New local .yaml file")
    self._fileAccess.assert(out)
    java.nio.file.Files.createFile(new java.io.File(out).toPath())
    io.writeFileString(out, content)
    self.show("Saved " + out)
  }

  // Show the effect before asking for one attributed confirmation.
  function importing(content) {
    var modes = ["merge", "replace"]
    var mode = modes[self.choose("How to import", ["Add to the current vocabulary", "Replace the current vocabulary", "Back"])]
    if (!mode) return
    var preview = run("importPreview", { content: content, mode: mode })
    preview.classes.forEach(c => self.show(c.name + (c.parents.length ? " · kind of " + c.parents.join(", ") : "") +
      (c.labels.length ? " · also " + c.labels.join(", ") : "") + (c.definition ? " · " + c.definition : "")))
    preview.issues.forEach(issue => self.show("Skipped · " + issue.kind.replace(/_/g, " ") + ": " + issue.detail))
    var effect = preview.effect
    self.show({ added: preview.changes.added.length, changed: preview.changes.changed.length, removed: preview.changes.removed,
      modelClasses: effect.classes.join(" → "), entries: effect.entries.join(" → "), classesNotCovered: effect.uncoveredTotal })
    if (preview.partial) self.show("Some pages are pending or incomplete, so these counts can change.")
    if (!writable) return self.show("Read-only preview. Reopen with wikiaccess=rw to import.")
    if (![].concat(preview.changes.added, preview.changes.changed, preview.changes.removed).length) return self.show(reasons.nothing_to_import)
    var decision = { content: content, mode: mode, token: preview.token, author: self.input("Reviewer (self-reported)"), note: self.input("Reason") }
    if (!self.yes("Save " + preview.classes.length + " classes as the reviewed vocabulary? Pages stay unchanged.")) return
    run("importApply", decision)
    self.show("Vocabulary saved.")
  }

  function suggest() {
    var calls = Number(self.input("Maximum model calls (1–8)", 4))
    if (!Number.isInteger(calls) || calls < 1 || calls > 8) throw new Error("Choose 1–8 calls.")
    var guidance = self.input("Optional guidance", "")
    if (!self.yes("Send class names, example entries and definitions from this wiki to the main model? Charges may apply.")) return
    self.show("Suggesting classes…")
    var draft = run("induce", { maxCalls: calls, guidance: guidance })
    self.show(draft.content)
    self.show({ model: draft.model, calls: draft.modelCalls, inputTokens: draft.inputTokens, outputTokens: draft.outputTokens,
      costMicros: draft.costMicros, classesNotSent: draft.omitted, classesNotCovered: draft.uncoveredTotal })
    var next = self.choose("Suggested classes", ["Preview import", "Save to a file for editing", "Back"])
    if (next === 0) importing(draft.content)
    if (next === 1) save(draft.content)
  }

  while (true) {
    var state = run("vocabulary", {})
    self.show(state.classes.length ? "Reviewed classes: " + state.classes.map(c => c.name).join(", ") : "No reviewed vocabulary.")
    var steps = [["Import from a file", function() {
      var path = self.input("Local .yaml, .json or .ttl file")
      self._fileAccess.assert(path)
      if (!io.fileExists(path)) throw new Error("File not found")
      if (new java.io.File(path).length() > 4194304) throw new Error(reasons.vocabulary_limit)
      importing(io.readFileString(path))
    }]]
    if (advisor) steps.unshift(["Suggest classes with the model", suggest])
    if (state.classes.length) steps.push(["Save the vocabulary to a file", () => save(state.content)])
    var latest = state.versions.find(v => !v.undone)
    if (latest && writable) steps.push(["Undo the last import", function() {
      self.show({ author: latest.author, note: latest.note, classes: latest.classes })
      if (!self.yes("Return to the previous vocabulary?")) return
      run("importUndo", { id: latest.id, revision: state.revision })
      self.show("Import undone.")
    }])
    var pick = self.choose("Class vocabulary", steps.map(step => step[0]).concat("Back"))
    if (!steps[pick]) return { ok: true, classes: state.classes.length }
    // An error or a cancelled prompt returns to this menu.
    try {
      steps[pick][1]()
    } catch (e) {
      if (String(e.message) !== "cancelled") self.show(String(e.message || e))
    }
  }
}

// Import whole ontology files. Each file is one import with its own preview and undo.
MiniAWikiMan.prototype.importModel = function(runner) {
  var self = this
  var writable = runner.args.wikiaccess === "rw"
  var reasons = {
    invalid_ontology_import: "The file is not an exported ontology. Use JSON from Export or Turtle (OWL or SKOS).",
    invalid_turtle: "The Turtle could not be read. Check its prefixes and punctuation.",
    ontology_import_empty: "No classes or entries were found.",
    ontology_import_limit: "The file is too large. Import up to 16 MB, 2,000 classes and 20,000 entries.",
    nothing_to_import: "The ontology already contains everything in this file.",
    too_many_imports: "This wiki has 10 imports. Undo one first.",
    primary_import_exists: "Another file is already the basis. Undo that import first.",
    invalid_attribution: "Enter a reviewer and a reason.",
    revision_conflict: "The ontology changed. Preview the file again."
  }

  function run(operation, params) {
    var result = runner.execute(runner.spec("ontology." + operation, params), { confirm: true })
    if (!result.ok) throw new Error(reasons[result.error] || result.error)
    return result
  }

  function describe(counts) {
    return counts.classes + " classes, " + counts.entries + " entries, " + counts.relations + " relationships, " + counts.rules + " rules"
  }

  // Show the effect before asking for one attributed confirmation.
  function load() {
    var path = self.input("Local .ttl or .json file")
    self._fileAccess.assert(path)
    if (!io.fileExists(path)) throw new Error("File not found")
    if (new java.io.File(path).length() > 33554432) throw new Error(reasons.ontology_import_limit)
    var use = self.choose("How to use this file", ["Add to this ontology", "Use as the basis that pages fit into", "Back"])
    if (use !== 0 && use !== 1) return
    var primary = use === 1
    var params = Object.assign({ scope: "model", content: io.readFileString(path) }, primary ? { authority: "primary" } : {})
    var preview = run("importPreview", params)
    self.show("Found " + describe(preview.found) + ". New here: " + describe(preview.counts) + ".")
    preview.issues.forEach(issue => self.show("Skipped · " + issue.kind.replace(/_/g, " ") + ": " + issue.detail))
    if (preview.ignored) self.show(preview.ignored + " statements have no place in this ontology and are left out.")
    if (preview.empty) return self.show(reasons.nothing_to_import)
    if (preview.replaces) self.show("This file is already imported" + (primary ? "" : " as the basis") + ". Saving replaces that import.")
    if (preview.ownEntries) self.show(preview.ownEntries + " items came from this wiki. As the basis, they count as reviewed even if nobody checked them.")
    var effect = preview.effect
    effect.changes.slice(0, 20).forEach(c => self.show(c.change + " · " + c.kind + " · " + c.label))
    if (effect.total > 20) self.show("… and " + (effect.total - 20) + " more")
    if (effect.joinedTotal) self.show("Joined with existing entries: " + effect.joined.slice(0, 20).join(", ") + (effect.joinedTotal > 20 ? "…" : ""))
    if (primary) {
      if (effect.folded.length) self.show("Page labels renamed: " + effect.folded.slice(0, 20).map(f => f.label + " → " + f.class).join(", ") + (effect.folded.length > 20 ? "…" : ""))
      effect.overruled.slice(0, 20).forEach(text => self.show("Overruled by your edits · " + text))
      effect.conflicts.slice(0, 20).forEach(c => self.show("Differs from your pages · " + c.detail))
      if (effect.conflictsTotal > 20) self.show("… and " + (effect.conflictsTotal - 20) + " more differences")
    }
    self.show({ classes: effect.before[0] + " → " + effect.after[0], entries: effect.before[1] + " → " + effect.after[1],
      relationships: effect.before[2] + " → " + effect.after[2], newIssues: effect.newIssues, linksLeftOut: effect.skipped })
    if (preview.partial) self.show("Some pages are pending or incomplete, so these counts can change.")
    if (!writable) return self.show("Read-only preview. Reopen with wikiaccess=rw to import.")
    var decision = Object.assign({ token: preview.token, author: self.input("Reviewer (self-reported)"), note: self.input("Name or reason for this import") }, params)
    if (!self.yes((primary ? "Use as the basis: " : "Import ") + describe(preview.counts) + "? Pages stay unchanged, and answers never cite an import as proof.")) return
    run("importApply", decision)
    self.show(primary ? "Ontology imported as the basis." : "Ontology imported.")
  }

  function undo(state, active) {
    var item = active[self.choose("Undo which import", active.map(i => i.note + (i.authority === "primary" ? " · Basis" : "") + " · " + i.author + " · " + new Date(i.recorded).toISOString().slice(0, 10)).concat("Back"))]
    if (!item || !self.yes("Remove everything that \"" + item.note + "\" added (" + describe(item.counts) + ")? Import the file again to restore it.")) return
    run("importUndo", { scope: "model", id: item.id, revision: state.importRevision })
    self.show("Import undone.")
  }

  while (true) {
    var state = run("vocabulary", {})
    var active = state.imports.filter(i => !i.undone)
    active.forEach(i => self.show(i.note + " · " + i.author + " · " + describe(i.counts) + (i.authority === "primary" ? " · Basis" : "")))
    if (!active.length) self.show("No imported ontologies.")
    var steps = [["Import from a file", load]]
    if (active.length && writable) steps.push(["Undo an import", () => undo(state, active)])
    var pick = self.choose("Imported ontologies", steps.map(step => step[0]).concat("Back"))
    if (!steps[pick]) return { ok: true, imports: active.length }
    // An error or a cancelled prompt returns to this menu.
    try {
      steps[pick][1]()
    } catch (e) {
      if (String(e.message) !== "cancelled") self.show(String(e.message || e))
    }
  }
}

// Save the export to a new file instead of printing thousands of statements.
MiniAWikiMan.prototype.exportModel = function(runner) {
  var formats = ["turtle", "json"]
  var format = formats[this.choose("Export format", ["Turtle (OWL, SKOS, PROV)", "JSON", "Back"])]
  if (!format) throw new Error("cancelled")
  var out = this.input("New local ." + (format === "turtle" ? "ttl" : "json") + " file")
  this._fileAccess.assert(out)
  var result = runner.execute(runner.spec("ontology.export", { format: format }))
  if (!result.ok) throw new Error(result.error)

  // Creating the file first refuses to replace an existing one.
  java.nio.file.Files.createFile(new java.io.File(out).toPath())
  io.writeFileString(out, isString(result.data) ? result.data : JSON.stringify(result.data, __, 2))
  this.show("Exported " + out)
  return { ok: true, format: format, file: out, partial: result.partial }
}

// Browse the same repository, ref and folder inventory used by Wiki Studio.
MiniAWikiMan.prototype.gitSelection = function(kind) {
  loadLib(__miniAPath("js/studio/wiki-studio-git.js"))
  var config = { studiogitrepositories: this.args.studiogitrepositories }
  var repos = WikiStudio.gitRepositories(config)
  if (!repos.length) throw new Error("Set studiogitrepositories or STUDIO_GIT_REPOSITORIES to a JSON array of trusted HTTPS repository URLs.")
  var self = this
  function select(prompt, labels) {
    var index = self.choose(prompt, labels.concat("Back"))
    if (index < 0 || index >= labels.length) throw new Error("cancelled")
    return index
  }

  var cfg = this.runner().targetConfig()
  var local = (cfg.backend || "fs") === "fs" && !cfg.__catalog && !/\.(zip|okt)$/i.test(cfg.root)
  var root = local ? this._fileAccess.assert(cfg.root) : __
  // Browse one repository for either a new import or an edited selection.
  function browse(repository) {
    var refs = WikiStudio.readGit(config, { repository: repository }, "refs").refs
    var pick = select("Branch or tag", ["Default branch (HEAD)"].concat(refs, "Enter a ref or commit"))
    var ref = pick === 0 ? "HEAD" : pick <= refs.length ? refs[pick - 1] : self.input("Branch, tag or commit")
    var draft = { repository: repository, ref: ref }
    if (skillFoldersOnly) draft.ignoreNonSkills = true
    var tree = WikiStudio.readGit(config, draft, "folders")
    var folder = select("Repository folder · " + tree.commit.slice(0, 12), ["Repository root"].concat(tree.folders))
    draft.folder = folder ? tree.folders[folder - 1] : ""
    draft.commit = tree.commit
    return draft
  }

  var skillFoldersOnly = false

  // Check the moving ref, then pin the reviewed commit for the next import.
  function check(item) {
    var latest = WikiStudio.gitSelectionValues(item, config)
    if (skillFoldersOnly) latest.ignoreNonSkills = true
    return kind === "skills" ? self.skillRequest("gitUpdates", { git: latest }) : WikiStudio.gitContentUpdates(root, config, latest)
  }

  function showChanges(changes) {
    self.show(changes.previous ? "Changes since " + changes.previous : "First import · no recorded baseline")
    if (changes.ignored) return self.show("No skill folders found")
    if (changes.warning) self.show(changes.warning)
    if (!changes.warning && !changes.files.length && !changes.skills.length) self.show("No upstream changes")
    changes.skills.forEach(item => self.show(item.status + " skill · " + item.name))
    changes.files.forEach(item => self.show(item.status + " file · " + item.path))
  }

  // Check aliases once and isolate failures so every name gets a result.
  function reviewAll(saved) {
    var checked = new Map()
    var results = saved.map(function(item, index) {
      self.show("Checking " + (index + 1) + "/" + saved.length + " · " + item.name)
      var key = JSON.stringify([item.repository, item.ref, item.folder])
      if (checked.has(key)) return checked.get(key)
      var result
      try {
        var report = check(item)
        var status = !report.previous ? "First import" : report.files.length || report.skills.length ? "Changed" : "Up to date"
        var counts = report.files.length + (report.files.length === 1 ? " file" : " files")
        if (kind === "skills") counts += ", " + report.skills.length + (report.skills.length === 1 ? " skill" : " skills")
        result = { report: report, label: (report.warning ? "Review warning" : status) + " · " + counts }
      } catch (error) {
        result = { error: String(error.message || error), label: "Check failed" }
      }
      checked.set(key, result)
      return result
    })
    var rows = results.map((result, index) => ({ entry: saved[index], result: result }))
      .filter(row => !row.result.report?.ignored)
    if (!rows.length) return self.show("No skill folders found")
    function destinationLabel(row) {
      return kind === "skills" ? (row.entry.destination || "skills") + (row.entry.preserveHierarchy ? " (preserve)" : " (flat)") + " · " : ""
    }
    var labels = rows.map(row => destinationLabel(row) + row.result.label + " · " + row.entry.name)
    var changed = rows.filter(function(row) {
      var report = row.result.report
      return report && report.previous && !report.warning && (report.files.length || report.skills.length)
    })
    if (changed.length && cfg.access === "rw") labels.push("Review selected changes")

    // Keep the checked commit with every selection, including filtered skill reviews.
    function pinned(row) {
      var git = WikiStudio.gitSelectionValues(row.entry, config)
      git.commit = row.result.report.commit
      if (skillFoldersOnly) git.ignoreNonSkills = true
      return git
    }
    while (true) {
      var index = self.choose("Review saved Git selections · " + kind, labels.concat("Back"))
      if (index < 0 || index >= labels.length) return
      if (index === rows.length) {
        var selected = self.skillSelection(changed, row => row.entry.name + " · " + destinationLabel(row) + row.result.label)
        var unique = new Map()
        var batch = []
        selected.forEach(function(row) {
          var prior = unique.get(row.result)
          if (prior) {
            if (kind === "skills" && (prior.destination !== row.entry.destination || prior.preserveHierarchy !== row.entry.preserveHierarchy)) {
              throw new Error("Choose one destination for the same Git source. Select either " + prior.name + " or " + row.entry.name + ".")
            }
            return
          }
          unique.set(row.result, row.entry)
          batch.push({ name: row.entry.name, git: pinned(row), report: row.result.report })
        })
        if (batch.length) return { batch: batch }
        continue
      }
      var result = rows[index].result
      self.show(rows[index].entry)
      if (result.error) {
        self.show(result.error)
        continue
      }
      showChanges(result.report)
      if (self.choose("Reviewed commit " + result.report.commit.slice(0, 12), ["Use selection", "Back to results"]) === 0) {
        return pinned(rows[index])
      }
    }
  }

  var entry
  var selection
  while (true) {
    if (!selection) {
      var saved = local ? WikiStudio.gitSelections(root, config) : []
      var choices = repos.concat(saved.map(item => "Saved · " + item.name))
      if (saved.length) choices.unshift("Check all for updates")
      if (kind === "skills") choices.push(skillFoldersOnly ? "Include standalone skills" : "Ignore non-skill folders")
      var index = select("Repository or saved selection", choices)
      if (kind === "skills" && index === choices.length - 1) {
        skillFoldersOnly = !skillFoldersOnly
        self.show(skillFoldersOnly ? "Only folders with a skill template will be included." : "Standalone skills included.")
        continue
      }
      if (saved.length && index === 0) {
        var reviewed = reviewAll(saved)
        if (reviewed) return reviewed
        continue
      }
      if (saved.length) index--
      entry = saved[index - repos.length]
      selection = entry ? WikiStudio.gitSelectionValues(entry, config) : browse(repos[index])
      // Older saved selections omitted the flag for a flat layout.
      if (kind === "skills") selection.preserveHierarchy = entry ? entry.preserveHierarchy === true : true
    }
    if (skillFoldersOnly) selection.ignoreNonSkills = true
    if (!local) {
      if (kind === "skills") Object.assign(selection, this.skillDestination(selection))
      return selection
    }
    var actions = ["Use selection", "Check for updates"]
    if (kind === "skills") actions.push("Set skill destination")
    if (cfg.access === "rw") {
      actions.push("Save named selection")
      if (entry) actions.push("Edit selection", "Rename selection", "Delete selection")
    }
    this.show(entry ? Object.assign({ name: entry.name }, selection) : selection)
    var action = actions[select("Git import", actions)]
    if (action === "Use selection") return selection
    if (action === "Set skill destination") {
      var layout = this.skillDestination(selection)
      Object.assign(selection, layout)
      if (entry && cfg.access === "rw" && this.yes("Remember this destination and layout for " + entry.name + "?")) {
        var updated = Object.assign({ name: entry.name }, WikiStudio.gitSelectionValues(selection, config))
        WikiStudio.changeGitSelection(root, entry, updated, config)
        entry = updated
      }
    } else if (action === "Save named selection") {
      var name = this.input("Selection name").trim()
      var created = Object.assign({ name: name }, WikiStudio.gitSelectionValues(selection, config))
      WikiStudio.changeGitSelection(root, null, created, config)
      entry = created
      this.show("Selection saved")
    } else if (action === "Rename selection" || action === "Edit selection") {
      var rename = action === "Rename selection"
      var draft = rename ? entry : Object.assign(browse(repos[select("Repository for " + entry.name, repos)]), __miniASkillImportLayout(entry))
      var title = rename ? this.input("New name for " + entry.name, entry.name).trim() : entry.name
      var replacement = Object.assign({ name: title }, WikiStudio.gitSelectionValues(draft, config))
      if (!rename) {
        this.show(replacement)
        if (!this.yes("Save these changes to " + entry.name + "?")) continue
      }
      WikiStudio.changeGitSelection(root, entry, replacement, config)
      entry = replacement
      selection = draft
      this.show(rename ? "Selection renamed" : "Selection updated")
    } else if (action === "Delete selection") {
      if (!this.yes("Delete saved selection “" + entry.name + "” from this wiki? Imported pages and import history are kept.")) continue
      WikiStudio.changeGitSelection(root, entry, null, config)
      selection = null
      entry = null
      this.show("Selection deleted")
    } else {
      var changes = check(selection)
      showChanges(changes)
      selection.commit = changes.commit
    }
  }
}

// Preview all selected revisions and collect per-skill choices before any writes.
MiniAWikiMan.prototype.gitBatch = function(kind, items) {
  var runner = this.runner()
  var plans = []
  var results = []
  for (var item of items) {
    this.show({ selection: item.name, git: item.git, files: item.report.files, skills: item.report.skills })
    try {
      if (kind === "skills") {
        var reviewed = this.reviewSkillImport({ git: item.git })
        if (reviewed) plans.push({ name: item.name, request: reviewed.request })
        else results.push({ name: item.name, status: "skipped" })
      } else {
        var params = { source: item.git.repository, type: "repo", gitref: item.git.ref, gitfolder: item.git.folder,
          gitcommit: item.git.commit, section: this.input("Destination section for " + item.name, ""),
          layout: this.input("New-page layout: flat or source", "source"),
          indexpolicy: this.input("Folder indexes: preserve or manage", "preserve"), dryrun: true }
        var preview = this.record(runner, runner.spec("ingest.run", params), {})
        if (!preview.ok) throw new Error(preview.error || "Preview failed")
        params.dryrun = false
        plans.push({ name: item.name, request: params })
      }
    } catch (error) {
      if (error.message === "cancelled") throw error
      results.push({ name: item.name, status: "preview failed", error: String(error.message || error) })
    }
  }
  this.show({ ready: plans.map(plan => plan.name), excluded: results })
  if (!plans.length || !this.yes("Re-import all reviewed Git selections into this wiki?")) return

  // Each selection has its own verified revision and import receipt.
  for (var plan of plans) {
    try {
      var result = kind === "skills" ? this.skillRequest("importApply", plan.request, true) :
        this.record(runner, runner.spec("ingest.run", plan.request), { confirm: true })
      if (result.ok === false) throw new Error(result.error || result.status || "Import failed")
      var partial = result.skipped_model?.length || result.skipped_oversized?.length
      results.push({ name: plan.name, status: partial ? "partial" : "completed", warning: result.gitTrackingWarning })
    } catch (error) {
      results.push({ name: plan.name, status: "failed", error: String(error.message || error) })
    }
  }
  this.show({ selections: results })
  return results
}

// A Pages move can include skills. Offer the same opt-in picker and review the revised plan.
MiniAWikiMan.prototype.pageMovePreview = function(runner, id, params) {
  var preview = runner.execute(runner.spec(id, params))
  if (preview.ok && preview.skills && (preview.skillDestination || preview.skillParents?.length) && isUnDef(params.updateGitDestinations)) {
    this.show("Moving " + preview.skills + " skill(s) with " + preview.resources + " supporting file(s).")
    if (preview.skillParents?.length) {
      this.show("Parent folders move with all contents. Selected Git destinations keep their relative subfolders.")
      preview.skillParents.forEach(item => this.show(item.from + " → " + item.to))
    }
    if (preview.operation === "skill-move") this.show("Unrelated files in individually selected skill folders stay in place.")
    this.skillMoveDestinations(params, preview)
    if (params.updateGitDestinations) preview = runner.execute(runner.spec(id, params))
  }
  if (preview.ok && preview.gitDestinations?.length) {
    preview.gitDestinations.forEach(item => this.show("Git · " + item.name + " · " + item.from + " → " + item.to))
  }
  this.show(preview)
  return preview
}

MiniAWikiMan.prototype.runOperation = function(id, advanced) {
  if (id === "discovery.guided" && !advanced) return this.reviewFindings(this.runner())
  if (["ontology.advise", "ontology.incremental", "ontology.pending"].includes(id)) return this.reviewAdvisor(this.runner(), id)
  if (!advanced && ["ontology.importPreview", "ontology.importApply", "ontology.importUndo"].includes(id)) {
    var scope = this.choose("What to import or undo", ["Whole ontology (entries, relationships and rules)", "Class vocabulary only", "Back"])
    if (scope === 0) return this.importModel(this.runner())
    if (scope === 1) return this.classVocabulary(this.runner())
    throw new Error("cancelled")
  }
  if (!advanced && ["ontology.vocabulary", "ontology.induce"].includes(id)) {
    return this.classVocabulary(this.runner())
  }
  if (!advanced && id === "ontology.explore") return this.exploreModel(this.runner())
  if (!advanced && id === "ontology.model") return this.browseModel(this.runner())
  if (!advanced && id === "ontology.export") return this.exportModel(this.runner())
  if (!advanced && ["family.except", "family.exceptPreview", "family.mean", "family.meanPreview"].includes(id)) {
    var reader = this.runner()
    var status = reader.execute(reader.spec("family.status", {}))
    if (!status.ok) throw new Error(status.error)
    if (!status.ontologies || !status.ontologies.length) throw new Error("Select an ontology first")
    return id.startsWith("family.except") ? this.exceptStatement(reader, status) : this.meanName(reader, status)
  }
  var op = MiniAWikiOps.operation(id), runner = this.runner(), params = merge({}, op.defaults), self = this
  if (!advanced && ["family.attach", "family.preview", "family.rebase", "family.decomposePreview"].includes(id)) {
    params = this.familySelection(runner)
    if (id === "family.attach" || id === "family.rebase") {
      params = this.reviewFamilies(runner, params, id === "family.rebase")
      if (!params) return
    }
  } else {
    if (id === "ingest.run") {
      var choice = self.choose("Import content from", ["Folder, URL or connection", "Git repository", "Back"])
      if (choice < 0 || choice === 2) throw new Error("cancelled")
      if (choice === 1) {
        var git = self.gitSelection("content")
        if (git.batch) return self.gitBatch("content", git.batch)
        params.source = git.repository
        params.type = "repo"
        params.gitref = git.ref
        params.gitfolder = git.folder
        params.gitcommit = git.commit
      }
    }
    op.fields.forEach(function(field) {
      if (id === "ingest.run" && field[0] === "source" && params.gitref) return
      if (id === "wiki.write" && field[0] === "contentfile") return
      if (id === "absorb.plan" && field[0] === "spec") {
        params.spec = self.absorbSpec()
        return
      }
      params[field[0]] = field[3] === "boolean" ? self.yes(field[1] + "?") : self.input(field[1], field[2])
    })
  }
  if (id === "graph.build" || id === "graph.defaults" || id === "dream.graph") params = this.graphBuildControls(runner, id === "graph.defaults")
  // Offer short local controls without requiring advanced JSON.
  if (!advanced && id.indexOf("discovery.") === 0) {
    var action = id.slice("discovery.".length)
    if (["preview", "assess", "start", "refresh"].includes(action)) {
      var sources = this.input("Approved source IDs, comma separated (blank keeps selection)", "")
      if (sources.trim()) params.sources = MiniAWikiOps.items(sources)
    }
    if (["preview", "assess", "start", "refresh"].includes(action)) {
      var goal = this.input("Goal (optional)", "")
      if (goal.trim()) params.goal = goal
      if (goal.trim()) {
        // The same three choices as in Studio. A failed plan falls back to an unplanned run and says so.
        var how = action === "assess" ? 1 + this.choose("What should the assessment look for?", ["Everything on the pages", "Relations I enter", "Back"]) :
          this.choose("How should Discovery decide what to look for?", ["Plan it from the goal (one model call)", "Do not plan", "Relations I enter", "Back"])
        if (action === "assess" ? how < 1 || how > 2 : how < 0 || how > 2) throw new Error("cancelled")
        if (how === 0) params.focus = "auto"
        if (how === 2) {
          var relations = this.input("Relations, comma separated, for example service dependsOn service", "")
          if (!relations.trim()) throw new Error("cancelled")
          loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
          params.focus = MiniADiscoveryFocus.parse(relations, this.input("Words that signal them, comma separated (optional)", ""))
        }
      }
      var intro = ["preview", "assess"].includes(action) ? "" : this.input("Optional local ranking context", "")
      if (intro.trim()) params.introduction = intro
    }
    if (["start", "refresh", "resume", "redirect", "preview"].includes(action)) {
      var calls = this.input("Maximum calls (blank keeps current ceiling)", "")
      if (calls.trim()) params.calls = Number(calls)
    }
    if (action === "refresh" && this.yes("Reuse unchanged evidence?")) params.incremental = true
    if (action === "resume") {
      var approval = this.input("Approval ID from status if required", "")
      if (approval.trim()) params.approval = approval
    }
    if (action === "query") {
      var question = this.input("Question (blank lists claims)", "")
      if (question.trim()) params.question = question
    }
    if (action === "clarify") {
      var response = this.input("Ranking focus (blank defers the question)", "")
      if (response.trim()) params.goal = response
      else params.defer = true
    }
    if (["correct", "review"].includes(action)) params.revision = this.input("Review revision from history")
  }
  if (id === "wiki.answer" && !advanced && MiniAWikiManager.integrationSettings(this.args, runner.args.wikiroot).wikiontology) {
    var reasoning = this.choose("Ontology reasoning (manual leads are unverified)", ["Off", "Documented aliases", "Curated leads", "Both", "Back"])
    if (reasoning < 0 || reasoning >= 4) throw new Error("cancelled")
    if (reasoning) params.reasoning = ["off", "documented", "curated", "both"][reasoning]
  }
  if (id === "ontology.curate") params = this.curate(runner)
  if (id === "wiki.write") this.editPage(params)
  if (id === "dream.auto") params.dryrun = !this.yes("Run automatic repairs instead of previewing?")
  if (id === "dream.ontology" && !advanced && toBoolean(runner.args.wikiontologyadvisor) === true &&
      this.yes("Also send uncached passages to the main model and cache proposals for review? Charges may apply.")) {
    params.proposals = true
    params.maxCalls = Number(this.input("Model calls including consolidation (1–32)", 4))
    params.maxTokens = Number(this.input("Total token budget (1–655360)", 32768))
    params.maxSeconds = Number(this.input("Model time budget in seconds (1–1800)", 120))
  }
  if (id === "ingest.run") params.dryrun = !this.yes("Apply ingestion instead of previewing?")
  if (advanced === true) {
    this.show({ parameters: params })
    params = merge(params, MiniAWikiOps.parse(this.input("Parameter overrides as JSON/SLON", "{}")))
    if (id.indexOf("dream.") === 0 || id.indexOf("ingest.") === 0 || id.indexOf("absorb.") === 0 || id === "graph.build") {
      var tuning = MiniAWikiOps.parse(this.input("Model / limits overrides (model, modelvisual, debugvisualch, modeldec, usedecide, dreamwikillm, dreammaxsteps, maxcontext, contextguard, toolresultmaxinline, readresultmaxmatches, ingest..., absorb...)", "{}"))
      Object.keys(tuning).forEach(function(k) {
        if (!["model", "modelvisual", "debugvisualch", "modeldec", "usedecide", "dreamwikillm", "dreammaxsteps", "maxcontext", "contextguard", "toolresultmaxinline", "readresultmaxmatches"].includes(k) && !/^(ingest|absorb)/.test(k)) throw new Error("Unsupported tuning argument: " + k)
      })
      runner = new MiniAWikiOps(merge(clone(this.args), tuning), runner.log)
      runner.familyGrants = this._familyGrants
    }
  }
  // Pin the reviewed policy in the replay command as well as this operation.
  if (id.indexOf("dream.") === 0 && !runner.args.wikitarget) runner.args.dreamwikipolicy = MiniAWikiManager.dreamPolicy(runner.args)
  var preserving = id.indexOf("dream.") === 0 && runner.args.dreamwikipolicy === "preserve"
  if (preserving) this.show("Preserve existing pages is on. Dream skips edits, moves and repairs.")
  if (!preserving && (id === "dream.reorg" || id === "absorb.plan") && !runner.args.model && !getEnv("OAF_MODEL")) {
    runner.args.model = this.input("Configured model alias (or set OAF_MODEL before starting)")
  }
  if (id === "dream.reorg" && !preserving) {
    // Materialize the existing defaults so the review and replay show actual limits.
    var defaults = { dreammaxsteps: 40, maxcontext: 24000, contextguard: true, toolresultmaxinline: 4096, readresultmaxmatches: 20 }
    Object.keys(defaults).forEach(function(k) { if (isUnDef(runner.args[k])) runner.args[k] = defaults[k] })
    this.show("Default objective: inspect policy and lint, make surgical structural repairs, regenerate indexes and graph, then verify lint. Additional guidance is appended; existing tool restrictions remain.")
  }
  var spec = runner.spec(id, params), gates = {}, reason = runner.unavailable(spec)
  if (reason) throw new Error(reason)
  if (op.note && !preserving) this.show(op.note)
  if (id === "wiki.compact") {
    var preview = runner.spec(id, merge(clone(params), { dryRun: true, offline: false }))
    var result = this.record(runner, preview, {})
    if (result && result.ok === false || !this.yes("Apply this compaction preview?")) return
    if (!this.yes("Have all other readers and writers of this wiki stopped?")) return
    spec.params.dryRun = false; spec.params.offline = true; gates.confirm = true
  } else if (id === "wiki.folderMove" || id === "wiki.folderDelete" || id === "wiki.selectionMove") {
    var reviewId = id === "wiki.selectionMove" ? "wiki.selectionPreview" : "wiki.folderPreview"
    var folderPreview = this.pageMovePreview(runner, reviewId, spec.params)
    if (!folderPreview.ok) return
    if (!this.yes("Apply this reviewed operation after creating a verified recovery snapshot?")) return
    spec.params.expectedRevision = folderPreview.revision
    if (id === "wiki.folderDelete") {
      spec.params.confirmation = this.input("Type the exact source folder path to delete")
      if (spec.params.confirmation !== params.from) { this.show("Confirmation did not match; nothing changed."); return }
    }
    gates.confirm = true
  } else if (MiniAWikiOps.mutates(spec)) {
    this.show({ operation: id, target: runner.args.wikitarget || runner.args.wikiroot || runner.args.wikiurl || runner.args.wikibucket,
      access: runner.args.wikiaccess, params: spec.params, settings: runner.args })
    if (!this.yes(preserving ? "Maintain derived data and preserve existing pages?" : id === "dream.reorg" ? "Run reorg on this wiki with this objective and limits?" : "Execute this operation?")) return
    gates.confirm = true
    if (id === "dream.reorg" && !preserving) {
      if (!this.yes("A backup/recovery point exists, and I authorize live changes to this wiki. Continue?")) return
      gates.backupconfirmed = true
      runner.args.dreamwikireorg = true; runner.args.dreamwikiapproval = "auto"
    }
  }
  var completed = this.record(runner, spec, gates)
  if (!advanced && ["discovery.start", "discovery.refresh", "discovery.resume"].includes(id) &&
      completed.ok && completed.status === "completed" && this.yes("Review findings for " + completed.runId + "?")) {
    this.reviewFindings(runner, completed)
  }
}
MiniAWikiMan.prototype.exportRecord = function(index, output) {
  this._fileAccess.assert(output)
  if (io.fileExists(output)) throw new Error("Export destination exists; choose a new filename")
  var record = clone(this.history[index])
  if (!record.operation) throw new Error("Select a run record")
  // Export the reviewed content alongside the command, not a dangling temp path.
  if (record.operation === "wiki.write") {
    var source = this.tempFiles.filter(function(f) { return record.command.indexOf(f) >= 0 })[0]
    if (source) {
      var contentPath = String(new java.io.File(output + ".content.md").getCanonicalPath())
      if (io.fileExists(contentPath)) throw new Error("Content export already exists")
      this._fileAccess.assert(contentPath)
      io.writeFileString(contentPath, io.readFileString(source))
      var oldParams = MiniAWikiOps.quote("params=" + JSON.stringify(record.params))
      record.params.contentfile = contentPath
      record.command = record.command.split(oldParams).join(MiniAWikiOps.quote("params=" + JSON.stringify(record.params)))
      record.prerequisites = ["Keep the exported content file: " + contentPath]
    }
  }
  io.writeFileString(output, JSON.stringify(record, null, 2))
  this.show("Exported " + output)
}
MiniAWikiMan.prototype.session = function() {
  var choice = this.choose("Session", ["Switch wiki", "Adjust session settings", "Attach read-only mount", "Detach mount", "Run history / export", "Back"])
  if (choice === 0) this.selectTarget()
  if (choice === 1) {
    this.show(this.args)
    var next = MiniAWikiOps.settings(merge(clone(this.args), MiniAWikiOps.parse(this.input("Settings overrides as JSON/SLON", "{}"))))
    next.fileallow = this._fileallow
    new MiniAWikiOps(next).config(); this.args = next
  }
  if (choice === 2) {
    var mount = MiniAWikiOps.parse(this.input('Mount configuration, for example {name:"docs",backend:"fs",root:"/path"}'))
    mount.access = "ro"
    var mounts = this.mounts().filter(function(m) { return m.name !== mount.name }); mounts.push(mount)
    __miniAWikiPrimaryConfig({}, this.args.wikiroot, mounts)
    this.args.wikimounts = mounts
    var runner = this.runner(); this.record(runner, runner.spec("wiki.mounts", {}), {})
  }
  if (choice === 3) {
    var list = this.mounts(), selected = this.choose("Detach mount", list.map(function(m) { return m.name }).concat(["Back"]))
    if (selected >= 0 && selected < list.length) {
      if (this.args.wikitarget === list[selected].name) delete this.args.wikitarget
      list.splice(selected, 1); this.args.wikimounts = list
      var detachedRunner = this.runner(); this.record(detachedRunner, detachedRunner.spec("wiki.mounts", {}), {})
    }
  }
  if (choice === 4) {
    var index = this.choose("Run history", this.history.map(function(r) { return r.time + " " + r.operation }).concat(["Back"]))
    if (index >= 0 && index < this.history.length) {
      this.ui.print(this.history[index])
      if (this.yes("Export this record?")) this.exportRecord(index, this.input("New output JSON file"))
    }
  }
}
MiniAWikiMan.prototype.showCurrentWiki = function() {
  var header = { wiki: this.args.wikitarget ? "@" + this.args.wikitarget : "primary" }
  try {
    var selectedConfig = this.runner().targetConfig()
    header.root = selectedConfig.root || selectedConfig.url || selectedConfig.esurl || selectedConfig.bucket || "federation"
    header.backend = selectedConfig.__catalog ? "catalog" : selectedConfig.backend || "fs"
    header.access = selectedConfig.__catalog || /^(http|https)$/.test(header.backend) || /\.(zip|okt)$/i.test(String(selectedConfig.root || "")) ? "ro" : selectedConfig.access
    var skills = this.skillRequest("summary")
    header.skills = skills.count + " · " + skills.kind
    header.graph = toBoolean(selectedConfig.usegraph) === true
  } catch(headerError) { header.status = String(headerError.message || headerError) }
  this.separator()
  ow.loadFormat()
  // Use a uniform text palette so CSLON resets cannot interrupt the pale background.
  //var summary = af.toCSLON(MiniAWikiOps.sanitize(header, this.args)).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
  var summary = af.toCSLON(MiniAWikiOps.sanitize(header, this.args))
  this.ui.print(ow.format.withSideLine(summary, MiniAWikiMan.consoleWidth(), "FG(220)", "RESET", ow.format.withSideLineThemes().doubleLineBothSides))
}
// Interactive file-manager style browser: walk folders, mark pages/folders, then move, delete or create
// folders. Marks survive navigation, so "mark here, walk there, Move marked here" works like cut and paste.
MiniAWikiMan.prototype.organize = function() {
  var self = this, runner = self.runner(), path = "", offset = 0, size = 30, marked = [], kinds = {}
  var strip = function(p) { return String(p || "").replace(/\/+$/, "") }
  var base = function(p) { return p.substring(p.lastIndexOf("/") + 1) }
  var join = function(dir, name) { return (dir ? dir + "/" : "") + name }
  var parentOf = function(p) { return p.indexOf("/") < 0 ? "" : p.substring(0, p.lastIndexOf("/")) }
  var call = function(id, params) {
    var spec = runner.spec(id, params), reason = runner.unavailable(spec)
    if (reason) throw new Error(reason)
    return runner.execute(spec, {})
  }
  var reasonFor = function(id, params) { return runner.unavailable(runner.spec(id, params)) }
  var writeReason = reasonFor("wiki.folderCreate", { path: "x" }), selectionReason = reasonFor("wiki.selectionMove", { items: ["x"], to: "" })
  var effective = function() { return marked.filter(function(m) { return !marked.some(function(o) { return o !== m && m.indexOf(o + "/") === 0 }) }) }
  var toggle = function(p, kind) { var i = marked.indexOf(p); if (i >= 0) marked.splice(i, 1); else { marked.push(p); kinds[p] = kind } }
  var mutate = function(id, params, gates) {
    var spec = runner.spec(id, params)
    self.show({ operation: id, target: runner.args.wikitarget || runner.args.wikiroot || runner.args.wikiurl || runner.args.wikibucket, access: runner.args.wikiaccess, params: spec.params })
    if (!self.yes("Execute this operation?")) return null
    return self.record(runner, spec, merge({ confirm: true }, gates || {}))
  }
  // One page uses the page operations; several items or any folder use one previewed, snapshotted transaction.
  var transfer = function(items, destination) {
    var deleting = destination === null, single = items.length === 1 && kinds[items[0]] !== "folder"
    if (single) return deleting ? mutate("wiki.delete", { path: items[0] }) : mutate("wiki.move", { from: items[0], to: join(destination, base(items[0])) })
    if (selectionReason) throw new Error(selectionReason)
    var review = { items: items, to: deleting ? "" : destination, "delete": deleting }
    var preview = self.pageMovePreview(runner, "wiki.selectionPreview", review)
    if (!preview.ok) return null
    if (!self.yes((deleting ? "Delete" : "Move") + " these " + items.length + " items after creating a verified recovery snapshot?")) return null
    var params = { items: items, expectedRevision: preview.revision }
    if (review.updateGitDestinations) params.updateGitDestinations = review.updateGitDestinations
    if (deleting) {
      params.confirmation = self.input('Type "' + preview.confirmation + '" to delete')
      if (params.confirmation !== preview.confirmation) { self.show("Confirmation did not match; nothing changed."); return null }
    } else params.to = destination
    return self.record(runner, runner.spec(deleting ? "wiki.selectionDelete" : "wiki.selectionMove", params), { confirm: true })
  }
  var done = function(result, items) { if (result && result.ok !== false) items.forEach(function(p) { var i = marked.indexOf(p); if (i >= 0) marked.splice(i, 1) }) }
  if (writeReason) self.show("Browsing only: " + writeReason)
  while (true) {
    var listing = call("wiki.browse", { path: path })
    if (listing && listing.ok === false) throw new Error(listing.error || "Cannot browse " + (path || "the wiki root"))
    var sections = (listing.child_sections || []).filter(function(c) { return c.name && c.name.charAt(0) !== "@" && String(c.path).charAt(0) !== "@" })
    var pages = (listing.direct_pages || []).filter(function(c) { return !/(^|\/)index\.md$/i.test(c.path) })
    var mark = function(p) { return marked.indexOf(p) >= 0 || marked.some(function(o) { return p.indexOf(o + "/") === 0 }) ? "[x] " : "[ ] " }
    var rows = []
    if (path) rows.push({ label: "⬆️  ..  (" + (parentOf(path) || "wiki root") + ")", run: function() { path = parentOf(path); offset = 0 } })
    sections.forEach(function(c) {
      var folder = strip(c.path)
      rows.push({ label: mark(folder) + "📁 " + c.name + "/  (" + c.page_count + " pages)", run: function() { path = folder; offset = 0 } })
    })
    pages.forEach(function(c) {
      rows.push({ label: mark(c.path) + "📄 " + base(c.path), run: function() { toggle(c.path, "file") } })
    })
    var navigation = rows.slice(0, path ? 1 : 0), content = rows.slice(path ? 1 : 0), shown = content.slice(offset, offset + size)
    var choices = navigation.concat(shown)
    if (offset > 0) choices.push({ label: "◀ Previous " + size, run: function() { offset = Math.max(0, offset - size) } })
    if (offset + size < content.length) choices.push({ label: "▶ Next " + size + " (" + (content.length - offset - size) + " more)", run: function() { offset += size } })
    var chosen = effective()
    if (!writeReason) {
      choices.push({ label: "➕ New folder here", run: function() {
        var name = self.input("New folder name inside " + (path || "the wiki root")), made = mutate("wiki.folderCreate", { path: join(path, name.replace(/^\/+|\/+$/g, "")) })
        if (made && made.ok !== false) offset = 0
      } })
    }
    if (path) choices.push({ label: (marked.indexOf(path) >= 0 ? "☐ Unmark" : "☑ Mark") + " this folder", run: function() { toggle(path, "folder") } })
    if (sections.length) choices.push({ label: "☑ Mark/unmark a subfolder…", run: function() {
      var pick = self.ui.choose("Subfolder", sections.map(function(c) { return mark(strip(c.path)) + "📁 " + c.name }).concat(["🔙 Back"]))
      if (pick >= 0 && pick < sections.length) toggle(strip(sections[pick].path), "folder")
    } })
    if (pages.length) choices.push({ label: "☑ Mark all pages here", run: function() { pages.forEach(function(c) { if (marked.indexOf(c.path) < 0) { marked.push(c.path); kinds[c.path] = "file" } }) } })
    if (chosen.length && !writeReason) {
      var heavy = chosen.length > 1 || chosen.some(function(m) { return kinds[m] === "folder" }), gate = heavy && selectionReason ? " [unavailable: requires a local filesystem wiki]" : ""
      choices.push({ label: "📦 Move " + chosen.length + " marked here (" + (path || "wiki root") + ")" + gate, run: function() { done(transfer(chosen.slice(), path), chosen) } })
      choices.push({ label: "🗑️  Delete " + chosen.length + " marked" + gate, run: function() { done(transfer(chosen.slice(), null), chosen) } })
    }
    if (chosen.length === 1 && kinds[chosen[0]] !== "folder" && !writeReason) {
      choices.push({ label: "✏️  Rename marked page", run: function() {
        var to = self.input("New path for " + chosen[0], chosen[0]); if (to === chosen[0]) return
        done(mutate("wiki.move", { from: chosen[0], to: to }), chosen)
      } })
    }
    if (chosen.length) choices.push({ label: "✖ Clear " + marked.length + " mark(s)", run: function() { marked = [] } })
    choices.push({ label: "🔙 Back", run: null })
    self.separator()
    self.ui.print(ansiColor("BOLD", "📂 /" + path) + (marked.length ? ansiColor("FG(41)", "   " + marked.length + " marked: " + marked.slice(0, 3).join(", ") + (marked.length > 3 ? ", …" : "")) : ""))
    var pick = self.ui.choose("Browse & organize", choices.map(function(c) { return c.label }))
    if (pick < 0 || pick >= choices.length || !choices[pick].run) return
    try { choices[pick].run() }
    catch(e) { if (String(e.message || e) !== "cancelled") self.ui.print(ansiColor("FG(196)", "❌ Operation failed: " + MiniAWikiOps.sanitize(String(e.message || e), self.args))) }
  }
}
MiniAWikiMan.prototype.run = function() {
  this.ui.print(ansiColor("BOLD", " ._ _ " + ansiColor("FG(41)", "o") + "._ " + ansiColor("FG(41)", "o") + "   _\n | | ||| ||~~(_|") + ansiColor("FG(218)", " Wiki operations manager"))
  var self = this, groups = ["Inspect", "Browse & organize", "Pages & structure", "Indexes & storage", "Graph", "Dream", "Ingestion & absorption", "Session", "Exit"]
  groups.splice(groups.indexOf("Session"), 0, "Skills")
  if (MiniADiscoveryProfile.configured()) groups.splice(groups.indexOf("Session"), 0, "Discovery")
  else groups.splice(groups.indexOf("Session"), 0, "Discovery setup")
  if (!this.args.wikitarget && (this._familyGrants || getEnv("MINIA_FAMILY_GRANTS"))) {
    groups.splice(groups.indexOf("Session"), 0, "Ontology Families")
  }
  if (MiniAWikiManager.integrationSettings(this.args, this.args.wikiroot).wikiontology) groups.splice(groups.indexOf("Session"), 0, "Ontology")
  try {
    try { this.runner().targetConfig(); if (!this.args.wikitarget && this.mounts().length > 0) this.selectTarget() } catch(e) { this.show(String(e.message || e)); this.setup() }
    while (true) {
      this.showCurrentWiki()
      var selected = this.choose("Wiki operations", groups)
      if (selected < 0 || groups[selected] === "Exit") break
      try {
        if (groups[selected] === "Skills") {
          this.skills()
          continue
        }
        if (groups[selected] === "Session") { this.session(); continue }
        if (groups[selected] === "Discovery setup") { this.discoverySetup(); continue }
        if (groups[selected] === "Browse & organize") { this.organize(); continue }
        if (groups[selected] === "Dream") {
          var previous = this.args.dreamwikipolicy
          try {
            this.category("Dream")
          } finally {
            this.args.dreamwikipolicy = previous
          }
        } else this.category(groups[selected])
      } catch(e) { if (String(e.message || e) !== "cancelled") this.ui.print(ansiColor("FG(196)", "❌ Operation failed: " + MiniAWikiOps.sanitize(String(e.message || e), this.args))) }
    }
  } finally {
    this.tempFiles.forEach(function(file) { try { io.rm(file) } catch(ignore) {} })
  }
}

// Without a profile, explain how Discovery is enabled and offer to write a starter profile.
MiniAWikiMan.prototype.discoverySetup = function() {
  var root = this.args.wikiroot
  this.separator()
  this.ui.print(ansiColor("BOLD", "🧭 Discovery is off") + ansiColor("FG(249)", " · no profile was given (wikidiscoveryprofile= or MINIA_DISCOVERY_PROFILE)"))
  var backend = "fs"
  try {
    backend = String(this.runner().targetConfig().backend || "fs")
  } catch (ignored) {
  }
  if (isUnDef(root) || backend !== "fs") {
    this.ui.print(ansiColor("FG(214)", "⚠️ Discovery needs a local primary wiki (wikiroot=/path)."))
    return
  }
  root = String(new java.io.File(String(root)).getCanonicalPath())
  var pick = this.choose("Discovery setup", ["Create sample profile", "Show launch commands", "Back"])
  if (pick === 1) {
    this.show({ commands: MiniADiscoveryProfile.commands(__, root) })
    return
  }
  if (pick !== 0) return

  // Collect the few choices that matter; the profile starts with no sources.
  var suggested = MiniADiscoveryProfile.suggest(root)
  var out = this.input("Profile file (.yaml, .yml or .json; outside the wiki)", suggested.out)
  var store = this.input("Discovery store directory (outside the wiki)", suggested.store)
  var audience = ["public", "owner"][this.choose("Audience", ["Public (shared snapshots)", "Owner only (private, rw------- files)"])]
  this.show({ profile: out, store: store, audience: audience, wiki: root, sources: "none (nothing external is contacted)" })
  if (!this.yes("Write this profile? Missing private directories are created; existing files are never overwritten.")) return
  try {
    var result = MiniADiscoveryProfile.write({ root: root, store: store, out: out, audience: audience, createParents: true })
    this.ui.print(ansiColor("FG(41)", "✅ Wrote " + result.path))
    if (result.warnings.indexOf("owner_root_private") >= 0) this.ui.print(ansiColor("FG(214)", "⚠️ Owner profiles also need the wiki root to be rwx------ and owned by you, or the policy check fails with scope_denied."))
    this.ui.print(ansiColor("FG(249)", "Restart with the profile to see the 🧭 Discovery menu:"))
    this.show({ commands: MiniADiscoveryProfile.commands(result.path, root) })
  } catch (e) {
    var code = isMap(e) && isString(e.discoveryCode) ? e.discoveryCode : String(e.message || e)
    this.ui.print(ansiColor("FG(196)", "❌ Profile not written: " + code))
  }
}

// Both interfaces edit the same contract; force and resume never enter saved defaults.
MiniAWikiMan.prototype.graphBuildControls = function(runner, saveOnly) {
  var settings = runner.execute(runner.spec("graph.settings", {}), {}), self = this
  if (settings.ok === false) throw new Error(settings.error)
  var current = settings.result || settings
  while (current.result && !current.effective) current = current.result
  var base = current.effective || MiniAGraphBuild.defaults
  var extraction = this.choose("Extraction", ["Structural", "Semantic"])
  var options = merge(clone(base), { extraction: extraction === 1 ? "semantic" : "structural" })
  options.modelHelp = options.extraction === "semantic" && this.choose("Model assistance", ["Off", "Automatic"]) === 1 ? "auto" : "off"
  options.strategy = saveOnly ? "incremental" : ["incremental", "full", "resume"][this.choose("Build strategy", ["Incremental", "Full rebuild", "Resume pending work"])]
  var preset = ["small", "moderate", "large", "custom", "reset"][this.choose("Budgets", ["Small", "Moderate", "Large", "Custom", "Reset to built-in defaults"])]
  if (preset === "reset") options = clone(MiniAGraphBuild.defaults)
  else if (MiniAGraphBuild.presets[preset]) options = merge(options, MiniAGraphBuild.presets[preset])
  else ["maxCalls", "maxTokens", "maxMinutes"].forEach(function(k) { options[k] = Number(self.input(k, options[k])) })
  options.reconcile = ["off", "lexical", "hybrid"][this.choose("Relationship reconciliation", ["Off (legacy behavior)", "Lexical and grounded concepts", "Hybrid with optional embeddings"])]
  options.reconcileLlm = options.reconcile !== "off" && this.choose("Relationship validation model", ["Off (deterministic only)", "Automatic with bounded calls"]) === 1 ? "auto" : "off"
  if (options.reconcile !== "off" && this.yes("Customize relationship and embedding budgets?")) {
    ;["reconcileMaxCandidates", "reconcileMaxEdges", "reconcileMaxPages", "reconcileMaxCalls", "reconcileMaxTokens", "reconcileMaxMinutes", "embeddingMaxCalls"].forEach(function(key) {
      options[key] = Number(self.input(key, options[key]))
    })
  }
  options.force = !saveOnly && options.extraction === "semantic" && options.strategy !== "resume" && this.yes("Force extraction, ignoring semantic caches?")
  options.retryFailed = !saveOnly && options.extraction === "semantic" && options.modelHelp === "auto" && this.yes("Retry failed sections, preserving successes and resetting failure limits?")
  options = MiniAGraphBuild.resolve(options)
  this.show({ effective: options, models: current.models || MiniAGraphBuild.availability(), fallback: current.fallback })
  if (!saveOnly && this.yes("Save extraction, model assistance and budgets as defaults for this wiki?")) {
    var saved = runner.execute(runner.spec("graph.defaults", MiniAGraphBuild.preferences(options)), { confirm: true })
    if (saved.ok === false) throw new Error(saved.error)
  }
  return saveOnly ? MiniAGraphBuild.preferences(options) : options
}

// Reattach these methods when the executable manager is reloaded.
loadLib(__miniAPath("js/session/mini-a-wikiman-skills.js"), true)

if (!toBoolean(global.__mini_a_wikiman_lib_mode)) {
  plugin("Console")
  __initializeCon()
  var wikiManArgs = isDef(global._args) ? global._args : processExpr(" ")
  if (wikiManArgs.libs) __miniALoadLibraries(wikiManArgs.libs, log, logErr)
  new MiniAWikiMan(wikiManArgs).run()
}
