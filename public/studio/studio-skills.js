// Share selection controls and the exact review with the Pages folder workflows.
function studioSkillMoveGit(git, picks, action, active, invalidate, move) {
  if (studioSession.role === "admin") {
    action(git, "Update saved Git destinations", async function() {
      var saved = await StudioApi.request(wikiPath("git/selections"))
      if (!active() || !git.isConnected) return
      git.replaceChildren()
      // Collection moves keep each selected destination relative to its original parent.
      var parents = move?.skillParents || []
      var items = saved.items.filter(function(item) {
        var from = item.destination || "skills"
        return !parents.length || move.skillDestination ||
          parents.some(parent => from === parent.from || from.startsWith(parent.from + "/"))
      })
      if (!items.length) {
        el("p", parents.length ? "No saved Git destinations match these folders." : "No saved Git selections are available for this wiki.", git)
        return
      }
      el("h4", "Update saved Git destinations", git)
      el("p", parents.length ? "Selected destinations follow their moved parent, keeping any subfolders. Leave all unchecked to keep current destinations." :
        "Choose which selections should use the new folder for future skills and copies. Leave all unchecked to keep current destinations.", git)
      items.forEach(function(item) {
        var option = check(git, item.name + " · " + (item.destination || "skills"))
        el("small", item.repository + " · " + item.ref + " · " + (item.folder || "/") +
          (item.preserveHierarchy ? " · Preserve source hierarchy" : ""), git)
        option.onchange = function() {
          if (option.checked) picks.add(item.name)
          else picks.delete(item.name)
          invalidate()
        }
      })
    }, "", "folder")
  }
}

// List every actual write, including the skill resources and any other marked items.
function studioSkillMovePreview(output, preview) {
  el("h4", studioCount(preview.skills, "skill") + " · " + studioCount(preview.resources, "supporting file"), output)
  var entries = el("ul", undefined, output)
  preview.entries.forEach(item => el("li", item.from + " → " + item.to, entries))
  if (preview.skillParents?.length) {
    el("p", preview.pages + " pages, " + preview.files + " files and " + preview.folders + " folders affected.", output)
    el("h4", "Skills in this move", output)
    var skills = el("ul", undefined, output)
    preview.affectedSkills.forEach(item => el("li", item.path + " → " + item.to, skills))
  }
  el("h4", "Pages with updated references (" + preview.updatedPages.length + ")", output)
  var references = el("ul", undefined, output)
  preview.updatedPages.forEach(path => el("li", path, references))
  if (preview.removedFolders.length) {
    el("h4", "Empty folders to remove", output)
    var folders = el("ul", undefined, output)
    preview.removedFolders.forEach(path => el("li", path, folders))
  }
  if (preview.gitDestinations.length) {
    el("h4", "Saved Git destinations", output)
    var changes = el("ul", undefined, output)
    preview.gitDestinations.forEach(item => el("li", item.name + " · " + item.from + " → " + item.to, changes))
  }
}

// Pages reviews the same skill mappings, while the existing Pages worker owns the snapshot and publication.
async function studioPageSkillMove(route, body, first, active) {
  if (!active()) return null
  var previous = document.activeElement
  var dialog = el("dialog", undefined, document.body)
  dialog.className = "skill-workspace"
  dialog.setAttribute("aria-label", "Move skill folders")
  el("h3", "Move skill folders", dialog)
  var details = el("div", undefined, dialog)
  details.className = "skill-move-content"
  details.tabIndex = 0
  if (first.skillParents?.length) {
    el("p", "Parent folders move with all their contents, including ordinary pages, attachments and empty folders. Skill names and IDs stay the same.", details)
  }
  if (first.operation === "skill-move") {
    el("p", "Individually selected skills move with their supporting files. Unrelated files in those skill folders stay in place. Other marked items move normally.", details)
  }
  var picks = new Set()
  var git = el("div", undefined, details)
  var output = el("section", undefined, details)
  var status = el("p", "", dialog)
  status.setAttribute("role", "status")
  var controls = row(dialog)
  var request = body
  var preview = first
  var busy = false

  // Changing the selected Git destinations invalidates the displayed revision.
  function show() {
    output.replaceChildren()
    if (preview) studioSkillMovePreview(output, preview)
    status.textContent = preview ? "A verified snapshot will be created before the move." : "Preview the updated destinations before applying."
    apply.disabled = !preview
    review.hidden = !!preview
  }

  // Keep the dialog open on a rejected preview so selections can be corrected.
  function action(parent, title, fn, reason, icon) {
    var control = button(parent, title, async function() {
      if (busy || !active()) return
      busy = true
      git.inert = true
      control.disabled = true
      try {
        await fn()
      } catch (error) {
        status.textContent = error.message
      } finally {
        busy = false
        git.inert = false
        control.disabled = false
      }
    }, icon)
    return control
  }

  button(controls, "Cancel", () => dialog.close("cancel"), "cross")
  var review = action(controls, "Preview move", async function() {
    request = { ...body }
    if (picks.size) request.updateGitDestinations = Array.from(picks)
    status.textContent = "Checking files and references…"
    var updated = await StudioApi.wiki(route + "/preview", "POST", request)
    if (!active() || !dialog.open) return
    if (!updated.skills) throw new Error("The skill folders changed. Cancel and select them again.")
    preview = updated
    show()
  }, "", "play")
  var apply = button(controls, "Apply move", function() {
    if (!busy && preview && active()) dialog.close("apply")
  }, "folder")
  apply.classList.add("primary")
  if (first.skillDestination || first.skillParents?.length) {
    studioSkillMoveGit(git, picks, action, active, function() {
      preview = null
      show()
    }, first)
  }
  show()
  var result = new Promise(resolve => dialog.addEventListener("close", function() {
    var accepted = dialog.returnValue === "apply" && active() && preview
    dialog.remove()
    previous?.focus()
    resolve(accepted ? { ...request, expectedRevision: preview.revision } : null)
  }, { once: true }))
  dialog.showModal()
  return result
}

// Bind every request to the original wiki and discard late results after navigation.
async function studioSkills(content, path) {
  var version = navigationVersion
  var endpoint = wikiPath("skills/")
  var host = el("section", undefined, content)
  host.className = "skill-workspace"
  var busy = false
  var selected = new Set()
  var filters = { offset: 0, limit: 25 }
  var validating = false
  var starter = "# When to use\n\n# Procedure\n1. \n\n# Acceptance checks\n"
  var reason = writeReason() || (studioSession.role === "viewer" ? "Editing requires an editor" : "")
  var transferReason = studioSession.role === "admin" ? "" : "Import and export require an administrator"

  function active() {
    return version === navigationVersion && host.isConnected
  }

  // Read operations use GET so browsing does not invalidate Studio's summary cache.
  async function call(action, body, read) {
    var url = endpoint + action
    var result = read ? await StudioApi.request(url + "?" + new URLSearchParams(body)) :
      await StudioApi.request(url, "POST", body)
    if (!active()) throw new DOMException("Wiki changed", "AbortError")
    return result
  }

  function action(parent, title, fn, blocked, icon) {
    var control = button(parent, title, async function() {
      if (busy || !active()) return
      busy = true
      control.disabled = true
      host.setAttribute("aria-busy", "true")
      try {
        await fn()
      } finally {
        busy = false
        control.disabled = false
        host.removeAttribute("aria-busy")
      }
    }, icon)
    if (blocked) disable(control, blocked)
    return control
  }

  function area(parent, name, value, lines) {
    var label = el("label", name, parent)
    var input = el("textarea", undefined, label)
    input.rows = lines
    input.value = value
    return input
  }

  function notes(parent, report) {
    for (var problem of report.errors || []) el("p", problem, parent).className = "error"
    for (var warning of report.warnings || []) el("p", "⚠ " + warning, parent)
  }

  // Leave raw YAML alone unless the corresponding guided control changed.
  function edit(doc, copy) {
    host.replaceChildren()
    var meta = doc?.meta || {}
    var creating = !doc || copy
    var converting = doc && !doc.skill
    el("h3", converting ? "Convert page to skill" : creating ? "New skill" : "Edit skill", host)
    var form = el("div", undefined, host)
    var name = field(form, "Skill name", undefined, (meta.name || "") + (copy ? "-copy" : ""))
    var description = field(form, "Description", undefined, meta.description || "")
    var tags = field(form, "Tags (comma separated)", undefined, [meta.tags || []].flat().join(", "))
    var intent = field(form, "Example intents (comma separated)", undefined, [meta.intent || meta.intents || []].flat().join(", "))
    var body = area(form, "Instructions (Markdown)", doc?.body ?? starter, 12)
    var advanced = advancedOptions(form)
    var destination = field(advanced, "Wiki page path", undefined, creating ? "" : doc.path)
    destination.disabled = !creating
    el("p", "Use YAML for id, inputs, depends_on, capabilities, compatibility, risk, trust and version. Changed form fields take precedence.", advanced)
    var yaml = area(advanced, "Front matter (YAML)", doc?.yaml || "type: skill", 8)
    var originalBody = body.value
    var originalYaml = yaml.value
    var initial = [name, description, tags, intent].map(input => input.value)
    var preview = el("div", undefined, host)
    var reviewed

    function values() {
      var changes = {}
      if (creating || converting || name.value !== initial[0]) changes.name = name.value.trim()
      if (description.value !== initial[1]) changes.description = description.value.trim()
      if (tags.value !== initial[2]) changes.tags = tags.value.split(",").map(s => s.trim()).filter(Boolean)
      if (intent.value !== initial[3]) changes[meta.intents && !meta.intent ? "intents" : "intent"] = intent.value.split(",").map(s => s.trim()).filter(Boolean)
      if (copy && meta.id) changes.id = "skill:" + changes.name
      var slug = name.value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-")
      // Textareas normalize CRLF. Preserve untouched source exactly.
      return { path: destination.value || "skills/" + slug + "/skill.md",
        yaml: doc?.yaml && yaml.value === originalYaml ? doc.yaml : yaml.value,
        body: doc && body.value === originalBody ? doc.body : body.value,
        fields: changes, convert: !!converting, expectedRevision: creating ? null : doc.revision }
    }

    form.oninput = function() {
      dirty = true
      reviewed = undefined
      preview.replaceChildren()
    }
    var tools = row(host)
    action(tools, "Preview changes", async function() {
      var draft = values()
      var data = await call("preview", draft)
      if (JSON.stringify(draft) !== JSON.stringify(values())) return
      preview.replaceChildren()
      el("h4", data.path, preview)
      notes(preview, data)
      el("pre", data.content, preview)
      if (!data.errors.length) {
        reviewed = draft
        action(preview, "Save skill", async function() {
          form.inert = true
          try {
            await call("save", reviewed)
            dirty = false
            message("Saved " + draft.path)
            await browse()
          } finally {
            form.inert = false
          }
        })
      }
    })
    action(tools, "Cancel", async function() {
      if (!(await mayLeave())) return
      dirty = false
      await browse()
    })
    name.focus()
  }

  // Show incoming links and prerequisites before structural changes.
  async function inspect(target) {
    var doc = await call("inspect", { path: target }, true)
    if (!doc.skill) return edit(doc, false)
    host.replaceChildren()
    var tools = row(host)
    action(tools, "Back to skills", browse, "", "back")
    action(tools, "Edit", () => edit(doc, false), reason)
    action(tools, "Duplicate", () => edit(doc, true), reason)
    action(tools, "Test skill", () => trial("wiki:" + target), "", "play")
    exportsFor(tools, [target])
    el("h3", doc.meta.name || target, host)
    el("p", target, host).className = "muted"
    notes(host, doc.validation)
    el("p", doc.meta.description || "", host)
    el("pre", doc.body, host)
    if (Array.isArray(doc.meta.skill_files)) {
      var resources = disclosure(host, "Supporting files")
      doc.meta.skill_files.forEach(function(file) {
        action(resources, file.name, () => navigate("Pages", true, file.path), "", "pages")
      })
    }
    technical(doc.details, host, "Metadata and headings")
    var impacts = doc.dependents.concat(doc.backlinks.map(item => item.path))
    el("p", "Referenced by " + (impacts.join(", ") || "no other pages"), host)
    var box = disclosure(host, "Rename / move or delete")
    el("p", "Rename / move changes only this page’s path. Use Move selected in the skills list to move supporting files too.", box)
    var to = field(box, "Destination", undefined, target)
    action(box, "Rename / move", async function() {
      if (!(await askConfirmation("Move " + target + " to " + to.value + "?"))) return
      await call("move", { path: target, destination: to.value, expectedRevision: doc.revision })
      selected.delete(target)
      await browse()
    }, reason)
    action(box, "Delete skill", async function() {
      if (!(await askConfirmation("Delete " + target + "? Supporting pages will remain."))) return
      await call("delete", { path: target, confirmation: target, expectedRevision: doc.revision })
      selected.delete(target)
      await browse()
    }, reason)
  }

  // Keep the wiki destination separate from the source directory in every importer.
  function layoutFields(parent) {
    var box = el("section", undefined, parent)
    var fields = row(box)
    var destination = field(fields, "Wiki destination folder", null, "skills")
    button(fields, "Choose folder…", async function() {
      var picked = await pickFolder("Skill destination", [], "New skills and copies will be created here.", {
        accept: "Import here", allowRoot: false
      })
      if (isFolderPath(picked) && active() && destination.isConnected) {
        destination.value = picked
        destination.dispatchEvent(new Event("input", { bubbles: true }))
      }
    }, "folder")
    var layout = field(fields, "Skill layout", ["Preserve source hierarchy", "Flatten hierarchy"])
    el("p", "New skills and copies use this folder. Existing skills update in place. Preserve keeps the grouping folders below the source.", box).className = "muted"
    return {
      read: function() {
        return { destination: destination.value.trim(), preserveHierarchy: layout.selectedIndex === 0 }
      },
      load: function(entry) {
        destination.value = entry.destination || "skills"
        layout.selectedIndex = entry.preserveHierarchy ? 0 : 1
      }
    }
  }

  // Import selected files as bytes. The server verifies format, paths and source revisions.
  async function importSkills() {
    host.replaceChildren()
    action(host, "Back to skills", browse, "", "back")
    el("h3", "Import skills", host)
    var methods = ["Files or ZIP", "Folder", "Installed skills", "Local directory / checkout"]
    if (studioSession.adapters.repositories?.length) methods.push("Git repository")
    var source = field(host, "Source", methods)
    var picker = el("div", undefined, host)
    var placement = el("div", undefined, host)
    var layout
    var review = el("div", undefined, host)
    var selectedLocal = []
    var input
    var gitSelection
    var directory
    var subfolder
    var ignoreNonSkills

    async function chooseSource() {
      picker.replaceChildren()
      placement.replaceChildren()
      layout = source.value === "Git repository" ? null : layoutFields(placement)
      review.replaceChildren()
      ignoreNonSkills = null
      if (source.value === "Git repository") {
        gitSelection = studioGitPicker(picker, "skills", { reviewBatch: reviewSelected, layoutFields: layoutFields })
      } else if (source.value === "Local directory / checkout") {
        var dirs = (studioSession.adapters.directory || []).map(dir => dir.id)
        directory = null
        if (!dirs.length) {
          el("p", "Configure studiosourcedirs on the server to import from a local directory or checkout.", picker)
          return
        }
        directory = field(picker, "Configured server directory", dirs)
        subfolder = field(picker, "Skill subfolder (blank for root)")
        ignoreNonSkills = check(picker, "Ignore non-skill folders")
      } else if (source.selectedIndex === 2) {
        selectedLocal = []
        el("p", "Loading installed skills…", picker)
        var installed
        try {
          installed = await call("installed", {}, true)
        } catch (error) {
          if (active() && source.selectedIndex === 2) picker.textContent = error.message || String(error)
          return
        }
        if (!active() || source.selectedIndex !== 2) return
        picker.replaceChildren()
        if (!installed.items.length) el("p", "Start Studio with wikilocalskillroots set to a JSON array of approved skill directories.", picker)
        selectedLocal = installed.items.map(function(item) {
          return { item: item, control: check(picker, item.name + " · directory " + item.root) }
        })
      } else {
        el("p", "Select SKILL.md, YAML or JSON files. Use a folder or ZIP for supporting files. Up to 1 MiB per file and 20 MiB per batch.", picker)
        input = field(picker, "Browser upload")
        input.type = "file"
        input.multiple = true
        if (source.selectedIndex === 1) {
          input.setAttribute("webkitdirectory", "")
          ignoreNonSkills = check(picker, "Ignore non-skill folders")
        }
      }
    }
    source.onchange = chooseSource
    picker.oninput = picker.onchange = () => review.replaceChildren()
    placement.oninput = placement.onchange = () => review.replaceChildren()
    chooseSource()

    async function upload(file) {
      var bytes = new Uint8Array(await file.arrayBuffer())
      var data = ""
      for (var i = 0; i < bytes.length; i += 32768) data += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return { name: file.webkitRelativePath || file.name, data: btoa(data) }
    }

    // Keep unrelated folders on the user's machine, before enforcing the upload limit.
    function skillFolderFiles(files) {
      var templates = studioSession.adapters.skillTemplates
      var roots = new Set()
      files.forEach(function(file) {
        var path = file.webkitRelativePath
        if (templates.includes(file.name)) roots.add(path.slice(0, -file.name.length))
      })
      if (!roots.size) throw new Error("No skill folders found. Choose another folder or include standalone skills.")
      return files.filter(function(file) {
        var path = file.webkitRelativePath
        for (var i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) {
          if (roots.has(path.slice(0, i + 1))) return true
        }
        return false
      })
    }

    // Each selection has its own conflict choices and verification token.
    async function reviewSelected(items) {
      if (busy || !active()) return
      await studioGitBatch(host, items, function(detail, item) {
        return reviewPlan(detail, { git: item.git }, true, item.entry)
      }, importSkills)
    }

    async function reviewPlan(review, request, batch, saved) {
      var plan = await call("importPreview", request)
      if (plan.git) el("p", plan.git.ref + " · " + (plan.git.folder || "Repository root") + " · " + plan.git.commit.slice(0, 12), review)
      el("p", "Destination for new skills and copies · " + plan.layout.destination +
        (plan.layout.preserveHierarchy ? " · Preserve source hierarchy" : " · Flatten hierarchy"), review)
      var skip
      if (plan.unsupported.length) {
        el("p", "Unsupported files · " + plan.unsupported.join(", "), review).className = "error"
        skip = check(review, "Exclude these files and continue")
      }
      el("h4", studioCount(plan.items.length, "skill") + " to review", review)
      var choices = plan.items.map(function(item) {
        var card = el("section", undefined, review)
        el("strong", item.name + " · " + item.status, card)
        el("p", item.source + " → " + item.path, card)
        item.changes.forEach(function(change) {
          var title = change.status + " · " + change.path
          if (change.diff) el("pre", change.diff, disclosure(card, title))
          else el("p", title, card)
        })
        if (item.status === "identical") return null
        if (item.status !== "new") el("small", "Copy destination · " + item.copyPath, card)
        return field(card, "Action for " + item.name, item.status === "new" ? ["Add", "Skip"] :
          ["Skip", "Copy as " + item.copy].concat(item.status === "changed" ? ["Replace"] : []))
      })
      var matching = plan.git && plan.items.length > 0 && plan.items.every(item => item.status === "identical")
      function prepare() {
        request.choices = choices.map(choice => choice ? choice.value.toLowerCase().split(" ")[0] : "skip")
        request.revision = plan.revision
        request.skipUnsupported = !!skip?.checked
        if (!matching && !request.choices.some(c => c !== "skip")) return null
        if (skip && !skip.checked) throw new Error("Review unsupported files and confirm their exclusion.")
        return async function() {
          var result = await call("importApply", request)
          return result.gitTrackingWarning || (matching ? "Matching revision recorded" : "Imported " + studioCount(result.written.length, "page"))
        }
      }
      if (!batch && (choices.some(Boolean) || matching)) action(review, matching ? "Record matching revision" : "Import selected", async function() {
        var apply = prepare()
        if (!apply) throw new Error("Select at least one skill.")
        if (!(await askConfirmation(matching ? "Use this matching Git revision for future update checks?" : "Apply the reviewed changes to " + currentWiki.name + "?"))) return
        if (!active() || !review.isConnected) return
        message(await apply())
        await browse()
        if (automation && active()) host.append(automation)
      })

      // Browser bytes and one-time revision tokens never belong in scheduler commands.
      if (studioSession.importCommand) {
        var automation = el("div", undefined, review)
        var show = studioImportAutomation(automation)
        var input = { ...request }
        var selectionName
        if (input.git) {
          input.git = { ...input.git }
          delete input.git.commit
          if (saved && studioGitKey(saved) === studioGitKey(input.git) &&
              (saved.destination || "skills") === input.git.destination &&
              (saved.preserveHierarchy === true) === input.git.preserveHierarchy) selectionName = saved.name
        }

        // Match by skill, original file and destination, independent of future inventory order.
        function updateAutomation() {
          if (input.files) return show(null, "Browser files are available once. Choose installed skills, a server directory or a Git repository for recurring imports.")
          if (plan.unsupported.length) return show(null, "Remove unsupported files from the source before scheduling this selection.")
          if (choices.some(choice => choice?.value.startsWith("Copy"))) return show(null, "Copies need a new name each time. Choose Add, Replace or Skip for recurring imports.")
          var selected = plan.items.filter((item, index) => !choices[index] || choices[index].value !== "Skip")
            .map(item => [item.name, item.source, item.path])
          if (!selected.length) return show(null, "Choose at least one skill to automate.")
          var label = selectionName ? "Saved Git selection “" + selectionName + "” · " : ""
          show({ input, selectionName, selected }, label + studioCount(selected.length, "skill") +
            " including existing matches. Identical skills are skipped. New arrivals need a separate review.")
        }
        choices.forEach(function(choice) {
          if (choice) choice.addEventListener("change", updateAutomation)
        })
        updateAutomation()
      }
      if (batch) return prepare
    }

    var preview = action(host, "Preview import", async function() {
      source.disabled = true
      picker.inert = true
      placement.inert = true
      review.replaceChildren()
      try {
        var request
        if (source.value === "Git repository") {
          request = { git: gitSelection() }
        } else if (source.value === "Local directory / checkout") {
          if (!directory) throw new Error("Configure studiosourcedirs and restart Studio.")
          request = { directoryId: directory.value, folder: subfolder.value, ignoreNonSkills: ignoreNonSkills.checked }
        } else if (source.selectedIndex === 2) {
          request = { installed: selectedLocal.filter(entry => entry.control.checked).map(entry => entry.item.id) }
        } else {
          var files = Array.from(input.files)
          if (ignoreNonSkills?.checked) files = skillFolderFiles(files)
          if (files.reduce((sum, file) => sum + file.size, 0) > 20971520) throw new Error("Choose a batch of at most 20 MiB.")
          request = { files: await Promise.all(files.map(upload)), browserFolder: source.value === "Folder", ignoreNonSkills: ignoreNonSkills?.checked }
        }
        if (layout) Object.assign(request, layout.read())
        await reviewPlan(review, request, false, request.git && gitSelection.saved())
      } finally {
        source.disabled = false
        picker.inert = false
        placement.inert = false
      }
    })
    host.insertBefore(preview, review)
  }

  async function download(paths, format) {
    var result = await call("export", { paths: paths, format: format })
    var bytes = Uint8Array.from(atob(result.data), c => c.charCodeAt(0))
    var url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }))
    var link = el("a", undefined, host)
    link.href = url
    link.download = currentWiki.id + "-skills.zip"
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  // Fetch all matching paths explicitly, without relying on search's ranked result cap.
  async function selectAll() {
    var offset = 0
    var paths = []
    do {
      var page = await call("list", Object.assign({}, filters, { offset: offset, limit: 100 }), true)
      page.items.forEach(item => paths.push(item.path))
      offset += page.items.length
    } while (offset < page.total && page.items.length)
    selected = new Set(paths)
    await browse()
  }

  // Bind confirmation to the reviewed selection and destination across pages.
  function moveSelected() {
    var paths = Array.from(selected)
    if (!paths.length) throw new Error("Select at least one skill.")
    if (paths.some(path => path.startsWith("@"))) throw new Error("Select skills from the writable primary wiki only.")
    host.replaceChildren()
    action(host, "Back to skills", browse, "", "back")
    el("h3", "Move " + studioCount(paths.length, "skill"), host)
    el("p", "Choose a wiki folder or enter a new one. Each skill keeps its declared supporting files. Other files stay in place.", host)
    var fields = row(host)
    var destination = field(fields, "Destination folder", null, "")
    destination.placeholder = "skills/engineering"
    action(fields, "Choose folder", async function() {
      var picked = await pickFolder("Skill destination", [], "Each skill will have its own folder here.", {
        accept: "Use folder", allowRoot: false
      })
      if (isFolderPath(picked) && active()) {
        destination.value = picked
        output.replaceChildren()
      }
    }, "", "folder")
    // Load only operator-approved selections on request. Default to keeping every saved layout.
    var picks = new Set()
    var git = el("div", undefined, host)
    studioSkillMoveGit(git, picks, action, active, () => output.replaceChildren())
    var output = el("section", undefined, host)
    output.setAttribute("aria-live", "polite")
    destination.oninput = () => output.replaceChildren()
    action(fields, "Preview move", async function() {
      var request = { paths: paths, destination: destination.value }
      if (picks.size) request.updateGitDestinations = Array.from(picks)
      function current() {
        var names = request.updateGitDestinations || []
        return active() && destination.value === request.destination && names.length === picks.size && names.every(name => picks.has(name))
      }
      output.replaceChildren()
      el("p", "Checking files and references…", output)
      var preview
      try {
        preview = await call("movePreview", request)
      } finally {
        output.replaceChildren()
      }
      if (!current()) return
      studioSkillMovePreview(output, preview)
      action(output, "Apply move", async function() {
        var extra = picks.size ? " and change " + studioCount(picks.size, "saved Git destination") : ""
        if (!(await askConfirmation("Move " + studioCount(preview.skills, "skill") + " to " + request.destination + ", update references" + extra + "?"))) return
        if (!current()) return
        destination.disabled = true
        git.inert = true
        try {
          var result = await call("moveBatch", { ...request, expectedRevision: preview.revision })
          selected.clear()
          filters = { folder: result.destination, offset: 0, limit: 25 }
          await browse()
          message("Moved " + studioCount(result.skills, "skill") + " to " + result.destination +
            (result.gitDestinations.length ? " · Updated " + studioCount(result.gitDestinations.length, "saved Git destination") : ""))
        } finally {
          destination.disabled = false
          git.inert = false
        }
      }, reason, "folder")
    })
    destination.focus()
  }

  function exportsFor(parent, paths) {
    var format = field(parent, "Export format", ["Markdown folders", "Self-contained YAML"])
    action(parent, "Export selected", function() {
      var items = paths || Array.from(selected)
      if (!items.length) throw new Error("Select at least one skill.")
      return download(items, format.selectedIndex ? "yaml" : "markdown")
    }, transferReason, "download")
  }

  // No model, embeddings, tools or scripts run when a user tries a task.
  function trial(ref) {
    host.replaceChildren()
    action(host, "Back to skills", browse, "", "back")
    el("h3", "Try a task", host)
    el("p", "Preview discovery and arguments without running the skill or calling a model.", host)
    var task = field(host, "Task or keywords")
    var method = field(host, "Match using", ["Recommend", "Search"])
    var results = el("div", undefined, host)
    var detail = el("section", undefined, host)

    async function show(reference) {
      var result = await call("try", { ref: reference })
      detail.replaceChildren()
      el("h4", result.skill.name, detail)
      el("p", result.skill.summary, detail)
      notes(detail, { errors: result.skill.validation.issues, warnings: result.unresolved.map(key => "Unresolved prerequisite " + key) })
      technical(result.skill, detail, "Metadata and headings")
      technical(result.prerequisites, detail, "Prerequisites" + (result.omitted ? " · " + result.omitted + " more" : ""))
      if (result.skill.headings.length) {
        var section = field(detail, "Section", result.skill.headings)
        var excerpt = el("pre", "", detail)
        action(detail, "Read section", async function() {
          var piece = await call("try", { ref: reference, section: section.value })
          excerpt.textContent = piece.section.error || piece.section.body + (piece.section.truncated ? "\n…" : "")
        })
      }
      var args = field(detail, "Sample arguments")
      var invocation = field(detail, "Explicit Mini-A prompt", undefined, result.invocation)
      invocation.readOnly = true
      invocation.onclick = () => invocation.select()
      var rendered = el("pre", "", detail)
      args.oninput = function() {
        invocation.value = "$" + reference + " " + args.value
        rendered.textContent = ""
      }
      action(detail, "Render preview", async function() {
        var value = args.value
        var sample = await call("try", { ref: reference, args: value })
        if (value === args.value) rendered.textContent = sample.rendered
      })
    }

    var start = action(host, "Find skills", async function() {
      var data = await call("try", { task: task.value, search: method.selectedIndex === 1 })
      results.replaceChildren()
      detail.replaceChildren()
      if (!data.items.length) el("p", "No matches. Try a name, intent or tag and check the wiki index.", results)
      data.items.forEach(function(item, index) {
        var line = row(results)
        action(line, (index + 1) + ". " + item.name, () => show(item.ref))
        el("span", Number(item.score).toFixed(2) + " · " + item.ref, line)
      })
    })
    host.insertBefore(start, results)
    if (ref) return show(ref)
    task.focus()
  }

  // Only an administrator can edit domain vocabulary. Publication is a separate operator decision.
  async function guides() {
    var catalog = await call("guides", {}, true)
    host.replaceChildren()
    action(host, "Back to skills", browse, "", "back")
    el("h3", "Domain guides", host)
    el("p", "Review search terms from selected skills. Approval creates a revision for an operator to publish on a standard MCP server.", host)
    var list = row(host)
    if (!catalog.items.length) el("p", "No guides yet. Choose up to eight local skill paths.", list)
    var id = field(host, "Domain identifier")
    var paths = area(host, "Skill paths (one per line)", Array.from(selected).join("\n"), 3)
    var ontology = field(host, "Ontology classes", ["Skip", "Include"])
    var graph = field(host, "Graph communities and mounted neighbors", ["Skip", "Include"])
    var output = el("div", undefined, host)
    var revision = 0

    // Invalidate an old preview immediately when its evidence selection changes.
    function invalidate() {
      revision++
      output.replaceChildren()
    }
    for (var input of [id, paths, ontology, graph]) input.addEventListener("input", invalidate)

    async function preview() {
      invalidate()
      var request = { id: id.value.trim(), paths: paths.value.split("\n").map(s => s.trim()).filter(Boolean),
        ontology: ontology.value === "Include", graph: graph.value === "Include" }
      var current = revision
      var draft = await call("guidePreview", request)
      if (current !== revision) return
      el("h4", draft.id + " · " + draft.status + " · v" + draft.version + (draft.stale ? " · stale" : ""), output)
      el("p", "Suggested terms — " + draft.generated.join(", "), output)
      technical({ sources: draft.evidence, relationships: draft.reasons, history: draft.history }, output, "Evidence and review history")
      var terms = field(output, "Reviewed terms (comma separated)", undefined, draft.terms.join(", "))
      var author = field(output, "Reviewer")
      var controls = row(output)

      // Submit the exact preview token and preserve the form when validation fails.
      function decision(label, status) {
        action(controls, label, async function() {
          if (!(await askConfirmation(label + " for " + draft.id + "? This supersedes its previous revision."))) return
          if (!active() || current !== revision) return
          var result = await call("guideReview", Object.assign({}, request, { status: status, snapshot: draft.snapshot,
            author: author.value, terms: terms.value.split(",").map(s => s.trim()).filter(Boolean) }))
          await guides()
          el("p", result.id + " · " + result.status + " · v" + result.version, host)
          if (result.status === "approved") technical({ wiki: "primary", review: result.id, revision: result.revision }, host, "MCP domain selection")
        }, reason)
      }
      decision("Save draft", "draft")
      decision("Approve guide", "approved")
      decision("Reject guide", "rejected")
    }

    catalog.items.forEach(function(item) {
      action(list, item.id + " · " + item.status + (item.stale ? " · stale" : ""), function() {
        id.value = item.id
        paths.value = item.paths.join("\n")
        ontology.value = item.options.ontology ? "Include" : "Skip"
        graph.value = item.options.graph ? "Include" : "Skip"
        return preview()
      })
    })
    host.insertBefore(action(host, "Generate preview", preview), output)
  }

  // Selection persists across pages, but a new search starts a fresh selection.
  async function browse() {
    var data = await call(validating ? "validate" : "list", filters, true)
    if (filters.offset && filters.offset >= data.total) {
      filters.offset = Math.max(0, Math.ceil(data.total / filters.limit) - 1) * filters.limit
      return browse()
    }
    host.replaceChildren()
    el("p", data.summary.kind + " · " + studioCount(data.summary.count, "skill"), host).className = "badge"
    var tools = row(host)
    action(tools, data.summary.count ? "New skill" : "Create first skill", () => edit(null, false), reason)
    action(tools, "Try a task", () => trial(), "", "play")
    action(tools, "Domain guides", guides, studioSession.role === "admin" ? "" : "Guide review requires an administrator")
    action(tools, "Import skills", importSkills, reason || transferReason, "sources")
    action(tools, validating ? "Back to list" : "Validate library", function() {
      validating = !validating
      filters.offset = 0
      return browse()
    })
    if (validating) el("p", data.issues + " of " + data.total + " matching skills have warnings or errors.", host)
    if (!data.summary.count) el("p", "Create a skill or convert an existing page from Pages.", host)
    var search = row(host)
    var folder = field(search, "Skill folder", ["All folders"].concat(data.folders))
    folder.options[0].value = ""
    folder.value = filters.folder || ""
    var query = field(search, "Search skills", undefined, filters.query || "")
    var tag = field(search, "Tag", ["All tags"].concat(data.tags), filters.tag || "All tags")
    var status = field(search, "Status", ["All statuses", "Ready", "Warning", "Invalid"], filters.status || "All statuses")
    var find = action(search, "Search", function() {
      filters = { folder: folder.value, query: query.value, tag: tag.selectedIndex ? tag.value : "", status: status.selectedIndex ? status.value : "", offset: 0, limit: 25 }
      selected.clear()
      return browse()
    })
    folder.onchange = () => find.click()
    query.onkeydown = function(event) {
      if (event.key === "Enter") find.click()
    }
    if (!data.items.length && data.summary.count) el("p", "No matching skills.", host)
    var count
    if (data.total) {
      var batch = row(host)
      action(batch, "Select all matching", selectAll)
      action(batch, "Clear selection", function() {
        selected.clear()
        return browse()
      })
      count = el("span", selected.size + " selected", batch)
      action(batch, "Move selected", moveSelected, reason, "folder")
      exportsFor(batch)
    }
    data.items.forEach(function(item) {
      var card = el("section", undefined, host)
      var line = row(card)
      line.classList.add("skill-title")
      var mark = check(line, "")
      mark.setAttribute("aria-label", "Select " + item.name)
      mark.checked = selected.has(item.path)
      mark.onchange = function() {
        if (mark.checked) selected.add(item.path)
        else selected.delete(item.path)
        count.textContent = selected.size + " selected"
      }
      action(line, item.name, () => inspect(item.path), "", "open")
      el("span", item.status, line).className = "badge"
      el("p", item.description || item.path, card)
      el("small", [item.path].concat(item.tags).join(" · "), card)
      notes(card, item)
    })
    var pager = row(host)
    if (filters.offset) action(pager, "Previous", function() {
      filters.offset -= filters.limit
      return browse()
    })
    if (data.total) el("span", (filters.offset + 1) + "–" + (filters.offset + data.items.length) + " of " + data.total, pager)
    if (filters.offset + data.items.length < data.total) action(pager, "Next", function() {
      filters.offset += filters.limit
      return browse()
    })
  }

  el("p", "Loading skills…", host)
  try {
    if (path) await inspect(path)
    else await browse()
  } catch (error) {
    if (!active()) return
    host.replaceChildren()
    el("p", error.message, host).className = "error"
    action(host, "Reload skills", browse)
  }
}
