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
  var reason = writeReason()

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
    var intent = field(form, "Example intents (one per line or comma separated)", undefined, [meta.intent || meta.intents || []].flat().join(", "))
    var body = area(form, "Instructions (Markdown)", doc?.body ?? starter, 12)
    var advanced = advancedOptions(form)
    var destination = field(advanced, "Wiki page path", undefined, creating ? "" : doc.path)
    destination.disabled = !creating
    el("p", "Use YAML for id, inputs, depends_on, capabilities, compatibility, risk, trust and version. Changed form fields take precedence.", advanced)
    var yaml = area(advanced, "Front matter (YAML)", doc?.yaml || "type: skill", 8)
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
      return { path: destination.value || "skills/" + slug + "/skill.md", yaml: yaml.value,
        body: body.value, fields: changes, convert: !!converting, expectedRevision: creating ? null : doc.revision }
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
    el("h3", doc.meta.name || target, host)
    el("p", target, host).className = "muted"
    notes(host, doc.validation)
    el("p", doc.meta.description || "", host)
    el("pre", doc.body, host)
    technical(doc.details, host, "Metadata, headings and resources")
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

  // Selection persists across pages, but a new search starts a fresh selection.
  async function browse() {
    var data = await call(validating ? "validate" : "list", filters, true)
    host.replaceChildren()
    el("p", data.summary.kind + " · " + studioCount(data.summary.count, "skill"), host).className = "badge"
    var tools = row(host)
    action(tools, data.summary.count ? "New skill" : "Create first skill", () => edit(null, false), reason)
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
    data.items.forEach(function(item) {
      var card = el("section", undefined, host)
      var line = row(card)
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
  if (path) return inspect(path)
  return browse()
}
