// Keep skill contents out of replay history. Confirm only fully assembled requests.
MiniAWikiMan.prototype.skillRequest = function(action, params, confirmed) {
  var runner = this.runner()
  var spec = runner.spec("skills." + action, params || {})
  var result = runner.execute(spec, { confirm: confirmed === true })
  if (result.ok === false) throw new Error(result.error)
  return result
}

// The editor receives a copy. Nothing reaches the wiki until the final review.
MiniAWikiMan.prototype.skillEdit = function(doc, copy) {
  var meta = doc ? doc.meta : {}
  var create = !doc || copy
  var name = this.input("Skill name", (meta.name || "") + (copy ? "-copy" : ""))
  var fields = { name: name }
  if (copy && meta.id) fields.id = "skill:" + name
  var slug = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")
  var path = create ? this.input("Wiki path", "skills/" + slug + "/skill.md") : doc.path
  var description = this.input("Description", meta.description || "")
  if (description !== (meta.description || "")) fields.description = description
  var self = this
  ;["tags", meta.intents && !meta.intent ? "intents" : "intent"].forEach(function(key) {
    var previous = [].concat(meta[key] || []).join(", ")
    var value = self.input(key + " (comma separated)", previous)
    if (value !== previous) fields[key] = value.split(",").map(s => s.trim()).filter(Boolean)
  })
  var p = { path: path, expectedRevision: create ? null : doc.revision, fields: fields,
    yaml: doc ? doc.yaml : "type: skill", body: doc ? doc.body : "# When to use\n\n# Procedure\n1. \n\n# Acceptance checks\n",
    convert: !!doc && !doc.skill }
  while (true) {
    var pick = this.choose("Instructions", ["Preview current draft", "Enter procedure", "Import content file", "Open configured external editor", "Back"])
    if (pick < 0 || pick === 4) return
    try {
      if (pick === 1) p.body = "# Procedure\n" + this.input("Procedure")
      if (pick === 2) p.body = io.readFileString(this._fileAccess.assert(this.input("Markdown body file")))
      if (pick === 3) {
        var file = String(io.createTempFile("mini-a-skill-", ".md"))
        this.tempFiles.push(file)
        io.writeFileString(file, MiniASkillLibrary.render(p.yaml, p.body, p.fields))
        var argv = MiniAWikiMan.editorArgs(String(this.args.editor || getEnv("EDITOR") || "vi"))
        var args = new java.util.ArrayList()
        argv.concat([file]).forEach(arg => args.add(arg))
        if (new java.lang.ProcessBuilder(args).inheritIO().start().waitFor() !== 0) throw new Error("Editor failed")
        var edited = MiniASkillLibrary.split(io.readFileString(file))
        p.body = edited.body
        p.yaml = edited.yaml
        p.fields = {}
      }
      var review = this.skillRequest("preview", p)
      this.show(review)
      if (!review.errors.length && this.yes("Save this skill to " + path + "?")) {
        this.show(this.skillRequest("save", p, true))
        return
      }
    } catch(e) {
      if (String(e.message || e) === "cancelled") return
      this.show(String(e.message || e))
    }
  }
}

// The folder covers descendants, with search and pagination applied inside it.
MiniAWikiMan.prototype.skillFolder = function(folders) {
  if (!folders.length) return ""
  var index = this.choose("Skill folder", ["All folders"].concat(folders, "Back"))
  if (index < 0 || index > folders.length) throw new Error("cancelled")
  return index ? folders[index - 1] : ""
}

// Browse one bounded page at a time and preserve exact mount-qualified references.
MiniAWikiMan.prototype.skillBrowse = function() {
  var p = { query: this.input("Search (blank lists all)", ""), limit: 15, offset: 0 }
  while (true) {
    var data = this.skillRequest("list", p)
    var labels = data.items.map(item => item.name + " · " + item.path + " · " + item.status)
    if (!labels.length) this.show("No matching skills.")
    if (p.offset) labels.push("Previous")
    if (p.offset + p.limit < data.total) labels.push("Next")
    if (data.folders.length) labels.push("Filter by folder")
    labels.push("Back")
    var index = this.choose("Skills · " + (p.folder || "All folders") + " · " + data.total, labels)
    if (index < 0 || index === labels.length - 1) return
    if (labels[index] === "Filter by folder") {
      p.folder = this.skillFolder(data.folders)
      p.offset = 0
      continue
    }
    if (!data.items[index]) {
      p.offset += labels[index] === "Next" ? p.limit : -p.limit
      continue
    }
    var item = data.items[index]
    var doc = this.skillRequest("inspect", { path: item.path })
    this.show({ path: doc.path, metadata: doc.meta, instructions: doc.body, validation: doc.validation,
      backlinks: doc.backlinks, dependents: doc.dependents })
    var writable = item.path.charAt(0) !== "@" && !this.runner().unavailable(this.runner().spec("skills.save"))
    var actions = writable ? ["Edit", "Rename / move", "Duplicate", "Delete skill"] : []
    actions.push("Test skill", "Export skills", "Back")
    var op = actions[this.choose(item.name, actions)]
    if (op === "Test skill") this.skillTry(item.ref)
    if (op === "Export skills") this.skillExport(doc.path)
    if (op === "Edit" || op === "Duplicate") this.skillEdit(doc, op === "Duplicate")
    if (op === "Rename / move") {
      var to = this.input("New path (edit the name separately)")
      if (this.yes("Move " + doc.path + " to " + to + "?")) this.show(this.skillRequest("move", { path: doc.path, expectedRevision: doc.revision, destination: to }, true))
    }
    if (op === "Delete skill" && this.yes("Delete " + doc.path + "? Supporting pages will remain.")) {
      var confirmation = this.input("Type the exact page path")
      if (confirmation === doc.path) this.show(this.skillRequest("delete", { path: doc.path, expectedRevision: doc.revision, confirmation: confirmation }, true))
    }
  }
}

// Operation names stay separate from the terminal decorations.
MiniAWikiMan.prototype.skills = function() {
  while (true) {
    var actions = ["Browse and search", "Validate library", "Try a task", "Export skills"]
    var runner = this.runner()
    var blocked = runner.unavailable(runner.spec("skills.save"))
    if (!blocked) actions.push("Create skill", "Convert page to skill", "Import skills", "Domain guides", "Move skills")
    else this.show(blocked)
    actions.push("Back")
    var op = actions[this.choose("Virtual skills", actions)]
    if (!op || op === "Back") return
    try {
      if (op === "Browse and search") this.skillBrowse()
      if (op === "Export skills") this.skillExport()
      if (op === "Import skills") this.skillImport()
      if (op === "Move skills") this.skillMove()
      if (op === "Domain guides") this.skillGuides()
      if (op === "Try a task") this.skillTry()
      if (op === "Create skill") this.skillEdit()
      if (op === "Convert page to skill") this.skillEdit(this.skillRequest("inspect", { path: this.input("Existing wiki page") }))
      if (op === "Validate library") {
        var folder = this.skillFolder(this.skillRequest("list", { limit: 1 }).folders)
        var offset = 0
        do {
          var result = this.skillRequest("validate", { folder: folder, offset: offset })
          this.show({ total: result.total, issues: result.issues, findings: result.items.filter(item => item.status !== "Ready") })
          offset += result.items.length
        } while (offset < result.total && this.yes("Next page?"))
      }
    } catch(e) {
      if (String(e.message || e) !== "cancelled") this.show(String(e.message || e))
    }
  }
}

// A numbered selection also works with console adapters that only support single choices.
MiniAWikiMan.prototype.skillSelection = function(items, label) {
  items.forEach((item, index) => this.show((index + 1) + ". " + label(item)))
  if (!items.length) return []
  var input = this.input("Choose numbers separated by commas or * for all")
  if (input.trim() === "*") return items
  var numbers = input.split(",").map(s => s.trim())
  if (numbers.some(n => !/^[1-9][0-9]*$/.test(n) || !items[Number(n) - 1])) throw new Error("Choose listed numbers")
  return items.filter((item, index) => numbers.includes(String(index + 1)))
}

// Configure new skill and copy paths without relocating existing skills.
MiniAWikiMan.prototype.skillDestination = function(current) {
  var destination = this.input("Wiki destination folder for new skills and copies", current?.destination || "skills")
  var layouts = ["Preserve source hierarchy", "Flatten hierarchy"]
  if (current?.preserveHierarchy === false) layouts.reverse()
  var index = this.choose("Skill layout", layouts.concat("Back"))
  if (index < 0 || index >= layouts.length) throw new Error("cancelled")
  return __miniASkillImportLayout({ destination: destination, preserveHierarchy: layouts[index] === "Preserve source hierarchy" })
}

// Keep the approved source selector, re-read it and verify the review revision on apply.
MiniAWikiMan.prototype.skillImport = function() {
  var pick = this.choose("Import skills", ["File or ZIP", "Installed skills", "Local directory / checkout", "Git repository", "Local directory / checkout · skill folders only", "Back"])
  if (pick < 0 || pick === 5) return
  var p = {}
  if (pick === 1) {
    var entries = this.skillRequest("installed").items
    if (!entries.length) return this.show("Set wikilocalskillroots to a JSON array of approved skill directories.")
    p.installed = this.skillSelection(entries, item => item.name + " · directory " + item.root).map(item => item.id)
    if (!p.installed.length) return
  } else if (pick === 3) {
    p.git = this.gitSelection("skills")
    if (p.git.batch) return this.gitBatch("skills", p.git.batch)
  } else {
    if (pick === 4) p.ignoreNonSkills = true
    if (pick === 2 || pick === 4) p.checkout = this.input("Local directory or checkout folder")
    else p.source = this.input("Local file or ZIP")
  }
  if (!p.git) Object.assign(p, this.skillDestination())
  var reviewed = this.reviewSkillImport(p)
  if (reviewed && this.yes(reviewed.matching ? "Record this matching revision for future update checks?" : "Apply these reviewed changes?")) {
    this.show(this.skillRequest("importApply", p, true))
  }
}

// Collect conflict decisions without writing until the user confirms the complete review.
MiniAWikiMan.prototype.reviewSkillImport = function(p) {
  var plan = this.skillRequest("importPreview", p)
  this.show({ skills: plan.items.length, layout: plan.layout, unsupported: plan.unsupported })
  if (plan.unsupported.length) {
    if (!this.yes("Exclude unsupported files?")) return
    p.skipUnsupported = true
  }
  // Choose new skills in one pass. Each conflict still needs its own review.
  var additions = plan.items.filter(item => item.status === "new")
  var chosen = additions.length ? this.skillSelection(additions, item => item.source + " → " + item.path) : []
  p.choices = []
  p.revision = plan.revision
  for (var item of plan.items) {
    if (item.status === "new") {
      p.choices.push(chosen.includes(item) ? "add" : "skip")
      continue
    }
    this.show(item)
    var options = ["Skip", "Copy as " + item.copy]
    if (item.status === "changed") options.push("Replace")
    if (item.status === "identical") {
      p.choices.push("skip")
      continue
    }
    var choice = this.choose(item.name, options.concat(["Back"]))
    if (choice < 0 || choice >= options.length) return
    p.choices.push(options[choice].toLowerCase().split(" ")[0])
  }
  var matching = plan.git && plan.items.length > 0 && plan.items.every(item => item.status === "identical")
  if (matching || p.choices.some(c => c !== "skip")) {
    return { matching: matching, request: p }
  }
}

// Search across all matching pages, excluding mounts for local moves.
MiniAWikiMan.prototype.skillPaths = function(localOnly) {
  var query = this.input("Search (blank lists all)", "")
  var folder = this.skillFolder(this.skillRequest("list", { limit: 1 }).folders)
  var items = []
  do {
    var page = this.skillRequest("list", { query: query, folder: folder, limit: 100, offset: items.length })
    items = items.concat(page.items)
  } while (items.length < page.total && page.items.length)
  if (localOnly) items = items.filter(item => !item.path.startsWith("@"))
  if (!items.length) this.show(localOnly ? "No matching skills in the primary wiki." : "No matching skills.")
  return this.skillSelection(items, item => item.name + " · " + item.path).map(item => item.path)
}

// Pages and Skills use the same named selection picker and opt-in default.
MiniAWikiMan.prototype.skillMoveDestinations = function(request, preview) {
  var saved = this.skillRequest("gitSelections").items
  if (preview?.skillParents?.length && !preview.skillDestination) {
    saved = saved.filter(function(item) {
      var from = item.destination || "skills"
      return preview.skillParents.some(parent => from === parent.from || from.startsWith(parent.from + "/"))
    })
    if (!saved.length) this.show("No saved Git destinations match these folders.")
  }
  if (saved.length && this.yes("Update saved Git destinations for future skills and copies?")) {
    request.updateGitDestinations = this.skillSelection(saved, function(item) {
      return item.name + " · " + (item.destination || "skills") + " · " + item.repository + " · " + item.ref +
        " · " + (item.folder || "/") + (item.preserveHierarchy ? " · Preserve source hierarchy" : "")
    }).map(item => item.name)
  }
}

// Review every destination and affected reference before one batch confirmation.
MiniAWikiMan.prototype.skillMove = function() {
  var paths = this.skillPaths(true)
  if (!paths.length) return
  var request = { paths: paths, destination: this.input("Destination wiki folder (existing or new)") }
  this.skillMoveDestinations(request)
  var preview = this.skillRequest("movePreview", request)
  this.show({ skills: preview.skills, supportingFiles: preview.resources, destination: preview.destination })
  preview.entries.forEach(entry => this.show(entry.from + " → " + entry.to))
  this.show({ updatedReferences: preview.updatedPages })
  if (preview.removedFolders.length) this.show({ emptyFoldersToRemove: preview.removedFolders })
  preview.gitDestinations.forEach(item => this.show("Git · " + item.name + " · " + item.from + " → " + item.to))
  var extra = preview.gitDestinations.length ? " and change the listed Git destinations" : ""
  if (!this.yes("Move selected skills and supporting files to " + preview.destination + ", update references" + extra + "?")) return
  request.expectedRevision = preview.revision
  var result = this.skillRequest("moveBatch", request, true)
  this.show({ moved: result.skills, supportingFiles: result.resources, destination: result.destination,
    removedFolders: result.removedFolders.length, updatedGitSelections: result.gitDestinations.map(item => item.name) })
}

// A download never installs the exported skills.
MiniAWikiMan.prototype.skillExport = function(path) {
  var paths = path ? [path] : this.skillPaths(false)
  if (!paths.length) return
  var pick = this.choose("Export format", ["Markdown folders", "Self-contained YAML", "Back"])
  if (pick < 0 || pick === 2) return
  var output = this.input("New ZIP path")
  this.show(this.skillRequest("export", { paths: paths, output: output, format: pick ? "yaml" : "markdown" }))
}

// Inspect recommendations or a selected skill without activating it.
MiniAWikiMan.prototype.skillTry = function(ref) {
  if (!ref) {
    var task = this.input("Task or keywords")
    var method = this.choose("Match using", ["Recommend", "Search", "Back"])
    if (method < 0 || method > 1) return
    var items = this.skillRequest("try", { task: task, search: method === 1 }).items
    if (!items.length) return this.show("No matches. Try a keyword or check the wiki index.")
    var pick = this.choose("Ranked skills", items.map(i => i.name + " · " + i.score.toFixed(2) + " · " + i.ref).concat(["Back"]))
    if (!items[pick]) return
    ref = items[pick].ref
  }
  var result = this.skillRequest("try", { ref: ref })
  this.show(result)
  while (true) {
    var actions = ["Render preview"].concat(result.skill.headings, ["Back"])
    var selected = this.choose("Preview only · no execution", actions)
    if (selected < 0 || selected === actions.length - 1) return
    if (selected === 0) {
      var sample = this.skillRequest("try", { ref: ref, args: this.input("Sample arguments", "") })
      this.show({ prompt: sample.invocation, rendered: sample.rendered })
    } else this.show(this.skillRequest("try", { ref: ref, section: actions[selected] }).section)
  }
}

// Confirm a reviewed revision separately from the server operator's publication selection.
MiniAWikiMan.prototype.skillGuides = function() {
  var items = this.skillRequest("guides").items
  var choices = items.map(item => item.id + " · " + item.status + " · v" + item.version + (item.stale ? " · stale" : ""))
  var selected = this.choose("Domain guides", choices.concat(["New guide", "Back"]))
  if (selected < 0 || selected > items.length) return
  var previous = items[selected]
  var request = { id: previous ? previous.id : this.input("Domain identifier") }
  var paths = this.input("Local skill paths (comma separated)", previous ? previous.paths.join(",") : "")
  request.paths = paths.split(",").map(s => s.trim()).filter(Boolean)
  request.ontology = this.yes("Use available ontology classes?")
  request.graph = this.yes("Use graph communities and mounted neighbors?")
  var draft = this.skillRequest("guidePreview", request)
  this.show(draft)
  var pick = this.choose("Review " + request.id, ["Save draft", "Approve guide", "Reject guide", "Back"])
  if (pick < 0 || pick > 2) return
  request.status = ["draft", "approved", "rejected"][pick]
  request.terms = this.input("Reviewed terms (comma separated)", draft.terms.join(",")).split(",").map(s => s.trim()).filter(Boolean)
  request.author = this.input("Reviewer")
  request.snapshot = draft.snapshot
  this.show({ id: request.id, terms: request.terms, status: request.status })
  if (!this.yes("Supersede the prior revision? Publication requires separate MCP configuration.")) return
  this.show(this.skillRequest("guideReview", request, true))
}
