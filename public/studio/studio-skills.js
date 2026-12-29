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
    el("p", "Moving changes the path. Edit the skill name separately. Supporting pages are retained.", box)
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

  // Import selected files as bytes. The server verifies format, paths and source revisions.
  async function importSkills() {
    var installed = await call("installed", {}, true)
    host.replaceChildren()
    action(host, "Back to skills", browse, "", "back")
    el("h3", "Import skills", host)
    var source = field(host, "Source", ["Files or ZIP", "Folder", "Installed skills"])
    var picker = el("div", undefined, host)
    var review = el("div", undefined, host)
    var selectedLocal = []
    var input

    function chooseSource() {
      picker.replaceChildren()
      review.replaceChildren()
      if (source.selectedIndex === 2) {
        if (!installed.items.length) el("p", "Start Studio with wikilocalskillroots set to a JSON array of approved skill directories.", picker)
        selectedLocal = installed.items.map(function(item) {
          return { item: item, control: check(picker, item.name + " · directory " + item.root) }
        })
      } else {
        el("p", "Select SKILL.md, YAML or JSON files. Use a folder or ZIP for supporting files. Up to 1 MiB per file and 20 MiB per batch.", picker)
        input = field(picker, "Browser upload")
        input.type = "file"
        input.multiple = true
        if (source.selectedIndex === 1) input.setAttribute("webkitdirectory", "")
      }
    }
    source.onchange = chooseSource
    picker.onchange = () => review.replaceChildren()
    chooseSource()

    async function upload(file) {
      var bytes = new Uint8Array(await file.arrayBuffer())
      var data = ""
      for (var i = 0; i < bytes.length; i += 32768) data += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return { name: file.webkitRelativePath || file.name, data: btoa(data) }
    }

    var preview = action(host, "Preview import", async function() {
      source.disabled = true
      picker.inert = true
      review.replaceChildren()
      try {
        var request
        if (source.selectedIndex === 2) {
          request = { installed: selectedLocal.filter(entry => entry.control.checked).map(entry => entry.item.id) }
        } else {
          var files = Array.from(input.files)
          if (files.reduce((sum, file) => sum + file.size, 0) > 20971520) throw new Error("Choose a batch of at most 20 MiB.")
          request = { files: await Promise.all(files.map(upload)) }
        }
        var plan = await call("importPreview", request)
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
          return field(card, "Action for " + item.name, item.status === "new" ? ["Add", "Skip"] :
            ["Skip", "Copy as " + item.copy].concat(item.status === "changed" ? ["Replace"] : []))
        })
        if (choices.some(Boolean)) action(review, "Import selected", async function() {
          request.choices = choices.map(choice => choice ? choice.value.toLowerCase().split(" ")[0] : "skip")
          request.revision = plan.revision
          request.skipUnsupported = !!skip?.checked
          if (!request.choices.some(c => c !== "skip")) throw new Error("Select at least one skill.")
          if (!(await askConfirmation("Apply the reviewed changes to " + currentWiki.name + "?"))) return
          var result = await call("importApply", request)
          message("Imported " + studioCount(result.written.length, "page"))
          await browse()
        })
      } finally {
        source.disabled = false
        picker.inert = false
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
    var query = field(search, "Search skills", undefined, filters.query || "")
    var tag = field(search, "Tag", ["All tags"].concat(data.tags), filters.tag || "All tags")
    var status = field(search, "Status", ["All statuses", "Ready", "Warning", "Invalid"], filters.status || "All statuses")
    var find = action(search, "Search", function() {
      filters = { query: query.value, tag: tag.selectedIndex ? tag.value : "", status: status.selectedIndex ? status.value : "", offset: 0, limit: 25 }
      selected.clear()
      return browse()
    })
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
