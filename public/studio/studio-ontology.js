// As with background reads, a short Studio lock can delay a read. Never retry a mutation.
async function knowledgeRead(op, params, discovery) {
  var path = wikiPath((discovery ? "discovery/" : "knowledge/") + op)
  var token = StudioApi.token
  var version = navigationVersion
  for (var attempt = 0; ; attempt++) {
    if (token !== StudioApi.token || version !== navigationVersion) throw new Error("Session changed")
    try {
      return await StudioApi.request(path, "POST", { params: params }, { silent: true })
    } catch (error) {
      if (error.status !== 423 || attempt >= 3) throw error
      await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 400))
    }
  }
}

// Render text and citations separately. Never render evidence as HTML.
function showWikiAnswer(parent, result) {
  var titles = { supported: "Documented answer", unknown: "More evidence needed", ambiguous: "Multiple sources match",
    disputed: "Conflicting evidence", excerpts: "Relevant passages" }
  withIcon(el("h4", titles[result.status] || "Answer", parent), "pages")
  if (result.status === "supported") {
    var steps = row(parent)
    result.claims.forEach(function(edge) {
      var line = el("span", undefined, steps)
      line.className = "onto-citation"
      el("strong", edge.subject.value, line)
      line.append(" " + ontologyRelation(edge.predicate) + " ")
      el("strong", String(edge.object.value), line)
    })
  } else if (result.status === "ambiguous") {
    el("p", "Open Ontology and select the source to distinguish these names.", parent)
  } else if (result.status !== "excerpts") {
    el("p", result.status === "unknown" ? "No verified answer. Try a more specific name or check the sources." : result.answer, parent)
  }
  if (result.partial) el("p", "Coverage is incomplete. Check the index and linked sources.", parent).className = "muted"
  var sources = row(parent)
  result.citations.forEach(function(c, i) {
    var entry = el("div", undefined, sources)
    if (c.excerpt) el("p", c.excerpt, entry)
    var label = "[" + (i + 1) + "] " + (c.page || c.source) + (c.line ? " · Line " + c.line : "")
    if (c.page) button(entry, label, () => navigate("Pages", true, c.page), "pages")
    else el("strong", label, entry)
  })
  if (result.ontologyLookup) {
    var lookup = result.ontologyLookup
    el("h4", "Ontology passages", parent)
    if (lookup.citations.length) {
      el("p", [lookup.label, human(lookup.property)].join(" · "), parent)
      lookup.citations.forEach(function(citation) {
        var entry = el("div", undefined, parent)
        entry.className = "onto-citation"
        el("p", citation.excerpt, entry)
        button(entry, citation.page + " · Line " + citation.line, () => navigate("Pages", true, citation.page), "pages")
      })
    } else {
      var lookupMessages = { ambiguous: "Several entries match. Specify the kind, owner or page.",
        scope_required: "Specify a page path to narrow the lookup.", stale: "Reindex this wiki and update its ontology.",
        not_found: "No matching ontology entry in this scope.", limit: "The lookup hit its limit. Try specifying a page.",
        unavailable: "No current source passage was available for this entry." }
      el("p", lookupMessages[lookup.status] || lookupMessages.unavailable, parent).className = "muted"
    }
  }
  if (result.claims.length && currentWiki.ontology) {
    button(parent, "Inspect evidence", () => navigate("Ontology", true, undefined, "@wiki/" + result.claims[0].claim), "ontology")
  }
  if (result.guidance) {
    el("h4", "Curated lead", parent)
    el("p", "Passage [" + result.guidance.relatedPassage + "] mentions related terms. The manual steps still need verification.", parent)
    result.guidance.steps.forEach(function(edge) {
      var label = human(edge.state) + " · " + edge.subject.value + " " + ontologyRelation(edge.predicate) + " " + edge.object.value
      button(parent, label, () => navigate("Ontology", true, undefined, "@wiki/" + edge.claim), "ontology")
    })
  }
  if (result.leads?.length) {
    el("h4", "Tentative relationships", parent)
    result.leads.forEach(function(lead) {
      var edge = lead.edge
      var label = (edge.subject.label || edge.subject.value) + " " + ontologyRelation(edge.predicate) +
        " " + (edge.object.label || edge.object.value)
      button(parent, label, () => navigate("Ontology", true, undefined, lead.runId + "/" + edge.claim), "ontology")
    })
  }
  technical(result, parent, "Citations and retrieval details")
}

// Review the queue and explicitly authorize one maintenance batch.
function investigationQueue(parent) {
  var box = el("disclosure", undefined, parent)
  box.classList.add("investigations")
  var toggle = el("disclosure-toggle", "Investigations", box)
  var count = el("span", "", toggle)
  count.className = "badge"
  count.setAttribute("aria-hidden", "true")
  box.open = !currentWiki.discovery && !currentWiki.discoveryManaged
  var title = row(box)
  var run = button(title, "Run online maintenance", () => update(undefined, true), "play")
  var refresh = button(title, "Refresh queue", () => update(), "refresh")
  var feedback = el("p", "", box)
  feedback.setAttribute("role", "status")
  var items = el("div", undefined, box)
  var token = StudioApi.token
  var session = StudioApi.mcpSession
  var wiki = currentWiki
  var version = navigationVersion
  var busy = false
  var queue
  run.disabled = true

  // Keep the queue bound to its original session and generation.
  function active() {
    return box.isConnected && version === navigationVersion && wiki === currentWiki &&
      token === StudioApi.token && session === StudioApi.mcpSession
  }

  // Keep the command tied to the queue shown when the operator confirms it.
  async function update(change, investigate) {
    if (busy || !active() || investigate && (wiki.access !== "rw" || !queue?.ready)) return
    busy = true
    refresh.disabled = run.disabled = true
    try {
      if (investigate && (!await askConfirmation("Run online maintenance for " + wiki.name + " using " + queue.runId +
        "? Studio will investigate one eligible item with up to " + studioCount(queue.calls, "call") +
        ". The run can contact approved sources or use its configured model.") || !active())) return
      feedback.className = ""
      feedback.textContent = investigate ? "Running online maintenance…" : change ? "Saving decision…" : "Checking evidence…"
      var outcome
      if (investigate) {
        outcome = await StudioApi.wiki("knowledge/investigate", "POST", { params: { revision: queue.revision }, confirm: true })
        if (!active()) return
        feedback.textContent = maintenanceResult(outcome)
        if (!outcome.ok || outcome.uncertain || outcome.incompleteReason) feedback.className = "error"
      }
      if (change) {
        var saved = await StudioApi.wiki("knowledge/review", "POST", { params: change, confirm: true })
        if (!active()) return
        if (!saved.ok) throw new Error(saved.error)
      }
      var data = await knowledgeRead("gaps", {})
      if (!active()) return
      if (!data.ok) throw new Error(data.error)
      queue = data
      count.textContent = data.items.length + (data.more ? "+" : "")
      toggle.setAttribute("aria-description", count.textContent + " in the queue")
      if (!investigate) feedback.textContent = change ? "Decision saved." : ""
      items.replaceChildren()
      var note = data.calls ? "Run " + data.runId + " · Up to " + data.calls +
        (data.calls === 1 ? " call" : " calls") + " per batch." :
        "Online investigation is unavailable. Configure an approved maintenance run to enable it."
      if (data.maintenanceUnavailable === "browser_credentials") {
        note = "Online maintenance requires a host connection without browser-forwarded MCP credentials."
      }
      el("p", (data.mode === "auto" ? "Automatic · " : "Review first · ") + note, items).className = "muted"
      if (!data.items.length) el("p", "No unresolved investigations.", items)
      else if (data.calls && wiki.access === "rw" && !data.ready) {
        el("p", data.mode === "review" ? "Approve an investigation to run online maintenance." :
          "No investigations are ready for online maintenance.", items)
      }
      data.items.forEach(function(item) {
        var actions = row(items)
        el("strong", item.claim ? item.topic.replace(/ (\w+)$/, (match, key) => " · " + ontologyRelation(key)) : item.topic, actions)
        el("span", human(item.reason) + " · " + human(item.state), actions).className = "muted"
        if (item.review) el("span", "Feedback · " + human(item.review), actions).className = "badge"
        if (item.claim) button(actions, "Evidence", () => navigate("Ontology", true, undefined, "@wiki/" + item.claim), "ontology")
        if (wiki.access !== "rw" || item.state === "investigated") return
        var reserved = item.state === "reserved"
        if (reserved) el("p", "The last run did not confirm a result. Check it in Discovery, then defer or dismiss to release this item.", items).className = "muted"
        ;[["Approve", "approved", "check"], ["Defer", "deferred", "clock"], ["Dismiss", "dismissed", "cross"]].forEach(function(option) {
          if (option[1] === item.state || (reserved || !data.calls) && option[1] === "approved") return
          button(actions, option[0], () => update({ id: item.id, revision: data.revision, decision: option[1] }), option[2])
        })
      })
      if (data.more) el("p", "Showing the first 100 investigations.", items)
    } catch (error) {
      if (!active()) return
      queue = undefined
      count.textContent = ""
      toggle.removeAttribute("aria-description")
      box.open = true
      feedback.className = "error"
      feedback.textContent = error.message === "revision_conflict" ? "The queue changed. Refresh it and review the current decisions." :
        outcome ? feedback.textContent + " The queue could not be refreshed. Use Refresh queue." :
        investigate ? "Studio could not confirm the maintenance result. Refresh the queue before retrying." :
        "Could not update the queue. Check access and refresh."
    } finally {
      busy = false
      refresh.disabled = false
      run.hidden = wiki.access !== "rw"
      run.disabled = !queue?.ready
    }
  }

  // Explain declined batches and distinguish a partial run from a completed one.
  function maintenanceResult(result) {
    var reason = result.error || result.incompleteReason || result.reason
    var messages = {
      no_work: "No investigations are ready for online maintenance.",
      not_due: "The minimum interval is still in effect. Try again later.",
      daily_budget: "The daily maintenance budget is exhausted. Try again after the budget window resets.",
      active: "Another maintenance batch is active. Wait for it to finish.",
      maintenance_busy: "The maintenance run is busy or unfinished. Check its status in Discovery.",
      maintenance_denied: "Online maintenance is unavailable. Review the approved maintenance configuration.",
      revision_conflict: "The queue changed. Review the refreshed queue before running maintenance again."
    }
    if (messages[reason]) return messages[reason]
    if (!result.ok || result.uncertain) return "Studio could not confirm the maintenance result. Check the Discovery run before retrying."
    if (result.incompleteReason || result.status !== "completed" || result.reason === "incomplete") {
      return "Online maintenance is incomplete. Check the Discovery run for details."
    }
    return "Online maintenance completed. " + result.calls + (result.calls === 1 ? " call used." : " calls used.")
  }

  run.hidden = wiki.access !== "rw"
  update()
  return () => update()
}

// Keep run selection in the active view. No evidence is stored across sessions.
function currentOntologyRun() {
  var id = document.querySelector('#view [data-discovery-run="true"]')?.value.trim()
  return id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ? id : undefined
}

// Relationships retain the engine's direction and role-specific identifiers.
function ontologyRelation(name) {
  var names = new Map([
    ["subClassOf", "subclass of"], ["type", "instance of"], ["aliasOf", "alias of"],
    ["declaredAs", "declared as"], ["domainClass", "subject class"], ["rangeClass", "object class"],
    ["nextStep", "precedes"], ["maxCardinality", "maximum targets"], ["notMapsTo", "does not map to"]
  ])
  return names.get(name) || name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
}

// Resolve containment once per authorized snapshot. Filters must never resolve ambiguity.
function ontologyMembers(edges) {
  var predicates = new Set(["partOf", "memberOf", "fieldOf", "attributeOf", "propertyOf", "componentOf", "columnOf"])
  var members = new Map()
  edges.forEach(function(edge) {
    var child = edge.subject
    var owner = edge.object
    if (edge.state !== "documented" || !predicates.has(edge.predicate) ||
        child.kind !== "entity" || owner.kind !== "entity" ||
        child.domain !== owner.domain || child.source !== owner.source) return
    if (members.has(child.id)) {
      if (members.get(child.id)?.owner !== owner.id) members.set(child.id, null)
      return
    }
    var prefix = owner.value + "-"
    var local = child.value.startsWith(prefix) && child.value.length > prefix.length ? child.value.slice(prefix.length) : undefined
    members.set(child.id, { owner: owner.id, local, label: local ? owner.value + "." + local : child.value })
  })

  // Keep cyclic and ambiguous claims inspectable without hiding their nodes under each other.
  var visited = new Set()
  members.forEach(function(member, id) {
    if (!member) return members.delete(id)
    var path = new Set()
    while (members.get(id) && !visited.has(id)) {
      visited.add(id)
      path.add(id)
      id = members.get(id).owner
    }
    while (path.has(id) && members.has(id)) {
      var next = members.get(id).owner
      members.delete(id)
      id = next
    }
  })
  return members
}

// Only supported declarations form hierarchy edges. Keep all other states inspectable.
function ontologyIndex(edges, members = ontologyMembers(edges)) {
  var nodes = new Map()
  var links = new Map()
  var roots = new Map()
  var children = new Map()
  var parents = new Map()
  var incident = new Map()

  // Deduplicate tree entries without coalescing separate assertions.
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, new Set())
    map.get(key).add(value)
  }

  edges.forEach(function(edge) {
    links.set(edge.claim, edge)
    var a = edge.subject
    var b = edge.object
    nodes.set(a.id, a)
    nodes.set(b.id, b)
    add(incident, a.id, edge)
    add(incident, b.id, edge)
    if (edge.state === "documented" && ["type", "subClassOf", "aliasOf"].includes(edge.predicate) ||
        edge.state === "manual" && ["type", "subClassOf"].includes(edge.predicate)) {
      add(children, b.id, a.id)
      add(parents, a.id, b.id)
    }
  })
  // A member is visible under its owner whenever both endpoints pass the filters.
  nodes.forEach(function(node) {
    var member = members.get(node.id)
    if (member && nodes.has(member.owner)) {
      add(children, member.owner, node.id)
      add(parents, node.id, member.owner)
    }
    if (parents.has(node.id)) return
    var group = node.kind === "type" ? "Classes" : node.kind === "entity" ? "Other entities" :
      node.kind === "alias" ? "Aliases" : node.kind === "role" ? "Declaration kinds" : node.kind === "predicate" ? "Predicates" : "Constraints"
    var scope = node.domain + " / " + (node.sourceLabel || node.source)
    if (!roots.has(scope)) roots.set(scope, new Map())
    add(roots.get(scope), group, node.id)
  })

  // Leave raw typed nodes intact for routing, review, citations and technical details.
  function label(node) {
    return node.label ?? members.get(node.id)?.label ?? String(node.value)
  }
  return { nodes, links, roots, children, parents, incident, label }
}

// Source colours remain stable when filtering the current run.
function ontologyColour(index) {
  return ["#23835a", "#4277c9", "#b36923", "#9551b1", "#188899", "#c34e70", "#808a31", "#735ec8",
    "#368c83", "#aa5a49", "#5588ac", "#987720", "#bc537f", "#3c8960", "#9574b9", "#4d7995"][index % 16]
}

// Use SVG primitives and text nodes for every untrusted label.
function ontologySvg(parent, tag, attrs, value) {
  var node = document.createElementNS("http://www.w3.org/2000/svg", tag)
  Object.keys(attrs).forEach(k => node.setAttribute(k, attrs[k]))
  if (value !== undefined) node.textContent = String(value)
  parent.append(node)
  return node
}

// The same shapes identify node roles in the explorer, graph and key.
function ontologyShape(parent, kind, color, x, y) {
  var paths = {
    type: "M-8 -5Q-8 -8 -5 -8H5Q8 -8 8 -5V5Q8 8 5 8H-5Q-8 8 -8 5Z",
    entity: "M-8 0a8 8 0 1 0 16 0a8 8 0 1 0 -16 0",
    alias: "M0 -9L9 0 0 9 -9 0Z",
    predicate: "M-9 0L-5 -8H5L9 0 5 8H-5Z",
    integer: "M-8 -5H8V5H-8Z"
  }
  ontologySvg(parent, "path", { d: paths[kind] || paths.integer, fill: color, transform: "translate(" + x + " " + y + ")" })
}

// Render a small role marker outside the graph.
function ontologyGlyph(parent, kind, color) {
  var svg = ontologySvg(parent, "svg", { width: 14, height: 14, viewBox: "-11 -11 22 22", "aria-hidden": true })
  ontologyShape(svg, kind, color, 0, 0)
}

// One run, one retained generation and one selection drive all three panes.
function ontologyView(content, pane) {
  var wiki = currentWiki
  var session = StudioApi.mcpSession
  var token = StudioApi.token
  var version = navigationVersion
  var route = String(pane || "").split("/")
  var root = el("div", undefined, content)
  root.className = "ontology"
  var controls = row(root)
  controls.classList.add("onto-controls")
  var wide = wiki.ontology && (!wiki.discovery || !pane || route[0] === "@wiki")
  if (wiki.ontology && wiki.discovery) {
    controls.classList.add(wide ? "wiki-scope" : "run-scope")
    var scope = field(controls, "Scope", ["Wiki-wide", "Discovery run"], wide ? "Wiki-wide" : "Discovery run")
    scope.onchange = () => navigate("Ontology", true, undefined, scope.value === "Wiki-wide" ? "@wiki" : "@runs")
  }
  var run = field(controls, "Run", [wide ? "@wiki" : "Loading runs…"])
  if (!wide) run.options[0].value = ""
  run.parentElement.className = "discovery-picker"
  run.parentElement.hidden = !!wide
  run.disabled = true
  var generation = field(controls, "Snapshot", ["Current"])
  generation.parentElement.hidden = !!wide
  var source = field(controls, "Source", ["All sources"])
  var relation = field(controls, "Relationship", ["All relationships"])
  var originFilter = wide ? field(controls, "Origin", ["All origins"]) : undefined
  var state = field(controls, "Status", ["All statuses"])
  var actions = el("div", undefined, controls)
  actions.className = "onto-actions"
  var reload = button(actions, wide ? "Refresh" : "Load run", () => loadRuns(run.value), "refresh")
  if (!wide && wiki.access === "rw") {
    var manage = button(actions, "Manage run in Discovery", function() {
      navigate("Discovery", true, undefined, run.value ? "run/" + run.value : undefined)
    }, "open")
    manage.title = "This ontology comes from a Discovery run. Start a new run or delete the selected run in Discovery."
    manage.disabled = true
  }
  var local
  var predicates
  var constraintNames
  var changing = false
  var reviewRequest = 0

  // Keep the explorer close to the filters, with infrequent tools folded away.
  if (wide) {
    var tools = row(root)
    tools.classList.add("studio-tools")
    var current = function() {
      return root.isConnected && wiki === currentWiki && version === navigationVersion &&
        token === StudioApi.token && session === StudioApi.mcpSession
    }
    if (wiki.access === "rw") {
      var update = button(tools, "Update from pages", () => changeOntology("reconcile"), "sync")
      var toggle = button(tools, "Edit mode", function() {
        editing = !editing
        toggle.setAttribute("aria-pressed", String(editing))
        additions.hidden = !editing
        if (!editing) closeEditor()
        if (model) filter(claimId)
      }, "edit")
      toggle.setAttribute("aria-pressed", "false")
      button(tools, "Merge history", () => mergePanel(true), "clock")
    }
    var refreshModel = ontologyModelPanel(tools, current)
  }
  if (wide && wiki.access === "rw") {
    ontologySourcePicker(tools, current, () => load())
    ontologyVocabularyPanel(tools, current, () => refreshModel(), wiki)
    ontologyImportPanel(tools, current, () => refreshModel())
    var maintenance = disclosure(tools, "Restart or delete")
    var destructive = row(maintenance)
    var restart = button(destructive, "Restart ontology", () => changeOntology("restart"), "refresh")
    restart.classList.add("danger")
    var remove = button(destructive, "Delete ontology", () => changeOntology("delete"))
    var editing = false
    var additions = row(root)
    additions.hidden = true
    button(additions, "Add relationship", () => editRelationship("add"))
    button(additions, "Define alias", () => editRelationship("add", undefined, true), "exchange")
    button(additions, "Version history", () => versionHistory(0), "clock")
    button(additions, "Suggestions", () => reviewSuggestions(false, 0), "graph")
    if (wiki.ontologyAdvisor) button(additions, "Suggest ontology", () => openAdvisor(), "graph")
    var creation = field(additions, "Taxonomy", ["Entity", "Class", "Subclass", "Instance", "Predicate", "Constraint"])
    button(additions, "Create", () => editRelationship("add", undefined, false, creation.value), "add")
    var editor = el("section", undefined, root)
    editor.className = "onto-editor"
    editor.hidden = true
    var feedback = el("p", "", root)
    feedback.setAttribute("role", "status")
    feedback.className = "ontology-feedback"
  }

  // Keep the draft across tree and graph navigation within one snapshot.
  var picked = new Set()
  var concepts = new Set()
  var mergeBusy = false
  if (!wide && wiki.ontology && wiki.access === "rw") {
    var mergeButton = button(actions, "Merge into wiki-wide…", () => mergePanel(false), "add")
    mergeButton.disabled = true
    var editor = el("section", undefined, root)
    editor.className = "onto-editor"
    editor.hidden = true
  }

  // Show explicit source identities when equal display names occur.
  function mergeLabel(edge) {
    return edge.subject.source + " · " + edge.subject.value + " " + ontologyRelation(edge.predicate) + " " +
      (edge.object.source !== edge.subject.source ? edge.object.source + " / " : "") + edge.object.value
  }

  // Only count explicit picks. A run with none can still merge all eligible objects.
  function showMergeCount() {
    var total = picked.size + concepts.size
    mergeButton.replaceChildren(svgIcon("add"), "Merge into wiki-wide…" + (total ? " (" + total + ")" : ""))
  }

  // Keep the inspector and the batch picker in sync.
  function showMergePick(control) {
    var checked = picked.has(control.dataset.mergeId) || concepts.has(control.dataset.mergeId)
    control.replaceChildren(svgIcon(checked ? "minus" : "add"), checked ? "Remove from merge" : "Select for merge")
    control.setAttribute("aria-pressed", String(checked))
  }

  // Share the inspector action between the graph, tree and relationship list.
  function pickForMerge(parent, item, edge) {
    var set = edge ? picked : concepts
    var id = edge ? item.claim : item.id
    if (!edge && !["entity", "type", "predicate"].includes(item.kind)) return
    var toggle = button(parent, "", function() {
      if (set.has(id)) set.delete(id)
      else set.add(id)
      closeEditor()
      showMergePick(toggle)
      showMergeCount()
    })
    toggle.dataset.mergeId = id
    showMergePick(toggle)
  }

  // Bind preview, apply and undo to the active authenticated view.
  async function mergePanel(history) {
    if (mergeBusy) return
    closeEditor()
    var ticket = serial
    var requestId = reviewRequest
    editor.hidden = false
    el("h3", history ? "Merge history" : "Merge into wiki-wide ontology", editor)
    var panel = el("fieldset", undefined, editor)
    panel.className = "onto-merge"
    var status = el("p", "Loading…", editor)
    status.setAttribute("role", "status")
    button(editor, "Close", closeEditor, "cross")
    editor.scrollIntoView({ block: "nearest" })
    var base = { runId: run.value, asOf: time, snapshot: stamp }

    // Only the confirmed commands can change persistent state.
    async function send(op, params, write) {
      if (mergeBusy || !active(ticket) || requestId !== reviewRequest) return
      mergeBusy = panel.disabled = true
      status.textContent = write ? "Saving…" : "Loading…"
      try {
        var result = write ? await StudioApi.wiki("knowledge/" + op, "POST", { params: params, confirm: true }) :
          await knowledgeRead(op, params)
        if (!active(ticket) || requestId !== reviewRequest) return
        if (!result.ok) throw new Error(result.error)
        status.textContent = ""
        return result
      } catch (error) {
        if (active(ticket) && requestId === reviewRequest) status.textContent = ({
          revision_conflict: "The source or wiki changed. Reload and preview again.",
          ontology_run_unavailable: "Choose a completed snapshot from an accessible public run.",
          merge_limit: "The ontology storage limit was reached. Select fewer objects."
        })[error.message] || "Could not complete the request. Check access and refresh the ontology."
      } finally {
        mergeBusy = panel.disabled = false
      }
    }

    if (history) {
      var log = await send("mergeHistory", {})
      if (!log) return
      if (!log.items.length) el("p", "No Discovery merges yet.", panel)
      log.items.forEach(function(batch) {
        var details = disclosure(panel, batch.runId + " · " + date(batch.recorded) + " · " +
          studioCount(batch.edges.length, "object") + (batch.undone ? " · Undone" : ""))
        el("p", "Source snapshot · " + date(batch.generation), details)
        batch.edges.forEach(edge => el("p", mergeLabel(edge), details))
        if (batch.undone) return
        button(details, "Undo merge", async function() {
          if (!await studioDialog("Undo merge from " + batch.runId + "?", "", true, {
            message: "Edits that depend on removed objects will be hidden. Other sources and edit history are preserved.",
            label: "Remove contributions"
          })) return
          if (await send("mergeUndo", { id: batch.id, revision: log.revision }, true)) {
            await load()
            feedback.textContent = "Merge undone."
          }
        })
      })
      return
    }

    var sourceData = await send("mergeCandidates", base)
    if (!sourceData) return
    el("p", run.value + " · " + date(sourceData.generation) +
      " · Objects survive run deletion. Citations require accessible, current evidence.", panel)
    var tools = row(panel)
    var mode = field(tools, "Include", ["Selected objects", "All eligible objects", "Current filtered results"],
      picked.size + concepts.size ? "Selected objects" : "All eligible objects")
    var find = field(tools, "Search objects")
    find.type = "search"
    var tentative = checkbox(panel, "Include tentative relationships", false)
    var connected = checkbox(panel, "Include relationships connected to selected entities", false)
    var batchControls = row(panel)
    var selectRelationships = button(batchControls, "Select matching relationships", function() {
      matchingEdges().filter(eligible).forEach(e => picked.add(e.claim))
      render()
    }, "graph")
    var selectObjects = button(batchControls, "Select matching nodes", function() {
      matchingNodes().forEach(n => concepts.add(n.id))
      render()
    }, "add")
    var deselect = button(batchControls, "Deselect matching", function() {
      matchingEdges().forEach(e => picked.delete(e.claim))
      matchingNodes().forEach(function(n) {
        concepts.delete(n.id)
        mappings.delete(n.id)
      })
      render()
    }, "minus")
    var list = el("div", undefined, panel)
    list.className = "onto-merge-list"
    var nodes = new Map()
    sourceData.edges.forEach(function(edge) {
      ;[edge.subject, edge.object].forEach(function(n) {
        if (["entity", "type", "predicate"].includes(n.kind)) nodes.set(n.id, n)
      })
    })
    var mappings = new Map()
    var disputed = new Set()
    var controls = row(panel)
    button(controls, "Clear selection", function() {
      picked.clear()
      concepts.clear()
      mappings.clear()
      mode.selectedIndex = 0
      render()
    }, "cross")
    button(controls, "Preview merge", preview, "search").classList.add("primary")
    var review = el("div", undefined, panel)
    mode.onchange = tentative.onchange = connected.onchange = render
    find.oninput = render
    render()

    // Use native checkboxes and labels so every selection works from the keyboard.
    function checkbox(parent, text, checked) {
      var label = el("label", undefined, parent)
      label.className = "check-field onto-batch-item"
      var input = el("input", undefined, label)
      input.type = "checkbox"
      input.checked = checked
      label.append(document.createTextNode(text))
      return input
    }

    // Keep batch selection and the displayed list on the same search.
    function matches(name) {
      return name.toLowerCase().includes(find.value.trim().toLowerCase())
    }

    function nodeName(n) {
      return n.source + " · " + n.value + " · " + typeNames[n.kind]
    }

    function edgeName(e) {
      return mergeLabel(e) + " · " + displayStatus(e.state)
    }

    function matchingNodes() {
      return Array.from(nodes.values()).filter(n => matches(nodeName(n)))
    }

    function matchingEdges() {
      return sourceData.edges.filter(e => (mode.selectedIndex !== 2 || model.links.has(e.claim)) && matches(edgeName(e)))
    }

    // Apply the same eligibility rules to manual picks and automatic selections.
    function eligible(e) {
      return e.state === "documented" || tentative.checked && e.state === "candidate"
    }

    function selectedEdges() {
      return sourceData.edges.filter(function(e) {
        if (!eligible(e)) return false
        if (mode.selectedIndex === 1) return true
        if (mode.selectedIndex === 2) return model.links.has(e.claim)
        return picked.has(e.claim) || connected.checked && (concepts.has(e.subject.id) || concepts.has(e.object.id))
      })
    }

    // Changing any input invalidates the previously reviewed token.
    function render() {
      review.replaceChildren()
      list.replaceChildren()
      disputed.clear()
      inspector.querySelectorAll("[data-merge-id]").forEach(showMergePick)
      var ids = new Set(selectedEdges().map(e => e.claim))
      var custom = mode.selectedIndex === 0
      var shownNodes = custom ? matchingNodes() : []
      var shownEdges = matchingEdges()
      batchControls.hidden = !custom
      selectRelationships.disabled = !shownEdges.some(e => eligible(e) && !picked.has(e.claim))
      selectObjects.disabled = !shownNodes.some(n => !concepts.has(n.id))
      deselect.disabled = !shownEdges.some(e => picked.has(e.claim)) && !shownNodes.some(n => concepts.has(n.id))
      showMergeCount()
      shownNodes.forEach(function(n) {
        checkbox(list, nodeName(n), concepts.has(n.id)).onchange = function() {
          if (this.checked) concepts.add(n.id)
          else {
            concepts.delete(n.id)
            mappings.delete(n.id)
          }
          render()
        }
        if (concepts.has(n.id) && n.kind === "entity") {
          var mapping = field(list, "Map " + n.value + " to", ["Keep separate"])
          sourceData.targets.forEach(function(target) {
            if (target.id !== n.id) el("option", target.source + " · " + target.value, mapping).value = target.id
          })
          if (mappings.has(n.id)) mapping.value = mappings.get(n.id)
          mapping.onchange = function() {
            if (mapping.selectedIndex) mappings.set(n.id, mapping.value)
            else mappings.delete(n.id)
            render()
          }
        }
      })
      shownEdges.forEach(function(e) {
        var choice = checkbox(list, edgeName(e), ids.has(e.claim))
        choice.disabled = !custom || !eligible(e) ||
          connected.checked && (concepts.has(e.subject.id) || concepts.has(e.object.id))
        choice.onchange = function() {
          if (choice.checked) picked.add(e.claim)
          else picked.delete(e.claim)
          render()
        }
      })
      if (!list.children.length) el("p", "No matching objects.", list)
      status.textContent = studioCount(ids.size, "relationship") + (custom ? " and " + studioCount(concepts.size, "explicit node") : "") +
        " selected. Endpoints and required evidence are included automatically."
    }

    // Require a second preview after accepting a conflict.
    async function preview() {
      review.replaceChildren()
      var params = { ...base, selected: selectedEdges().map(e => e.claim), tentative: tentative.checked,
        entities: mode.selectedIndex ? [] : Array.from(concepts), disputed: Array.from(disputed),
        mappings: mode.selectedIndex ? [] : Array.from(mappings, ([from, to]) => ({ from, to })) }
      var result = await send("mergePreview", params)
      if (!result) return
      el("h4", "Preview · " + studioCount(result.count, "contribution"), review)
      var changes = el("div", undefined, review)
      changes.className = "onto-merge-list"
      result.rows.forEach(function(item) {
        el("p", mergeLabel(item.edge) + " · " + item.result + (item.required ? " · required" : ""), changes)
        if (item.rival || item.contradicts || item.result === "cycle" || item.result === "missing dependency") {
          button(changes, "Skip this relationship", function() {
            var remaining = selectedEdges().filter(e => e.claim !== item.edge.claim)
            mode.selectedIndex = 0
            connected.checked = false
            picked = new Set(remaining.map(e => e.claim))
            if (item.edge.state === "manual") mappings.delete(item.edge.subject.id)
            render()
            preview()
          }).disabled = !!item.required
        }
        if (!item.rival && !item.contradicts) return
        if (item.rival) el("p", "Conflicts with " + mergeLabel(item.rival), changes)
        if (item.contradicts) el("p", "Differs from your basis: " + item.contradicts, changes)
        checkbox(changes, item.rival ? "Keep both as disputed" : "Merge anyway and keep both", item.accepted).onchange = function() {
          if (this.checked) disputed.add(item.edge.claim)
          else disputed.delete(item.edge.claim)
          preview()
        }
      })
      if (result.full) {
        var evidence = result.relationships <= result.maximum
        status.textContent = "This merge would bring the wiki-wide ontology to " +
          (evidence ? result.evidence : result.relationships).toLocaleString() + (evidence ? " evidence records" : " relationships") +
          ". The limit is " + (evidence ? result.maximumEvidence : result.maximum).toLocaleString() +
          ". Select fewer objects, or remove a run in Ontology sources."
        return
      }
      if (!result.ready) {
        status.textContent = result.count ? "Resolve conflicts or deselect blocked relationships and preview again." : "Nothing new to merge."
        return
      }
      button(review, "Apply merge", async function() {
        var saved = await send("mergeApply", { ...params, token: result.token }, true)
        if (!saved) return
        closeEditor()
        picked.clear()
        concepts.clear()
        showMergeCount()
        notice.textContent = "Merged " + studioCount(saved.count, "object") + ". "
        button(notice, "Open wiki-wide ontology", () => navigate("Ontology", true, undefined, "@wiki"))
        if (model) filter(claimId)
      })
    }
  }

  // Review a temporary model draft. Only an explicit decision can change the wiki.
  function openAdvisor(draft, options) {
    if (changing || !stamp || !editing) return
    var ticket = serial
    var requestId = ++reviewRequest
    editor.replaceChildren()
    editor.hidden = false
    editor.oninput = null
    if (!draft) feedback.textContent = ""
    var heading = row(editor)
    el("h4", "Ontology advisor", heading)
    button(heading, "Close advisor", closeEditor, "cross")
    var message = el("p", "", editor)
    message.setAttribute("role", "status")
    var fields = row(editor)
    var scope = field(fields, "Analysis scope", ["Sample or selected pages", "Whole wiki", "Incremental update"],
      options?.maxTokens ? "Incremental update" : options?.scope === "wiki" ? "Whole wiki" : "Sample or selected pages")
    var calls = field(fields, "Maximum model calls", null, String(options?.maxCalls || 8))
    calls.type = "number"
    calls.min = "1"
    calls.max = "32"
    var tokens = field(fields, "Total token budget", null, String(options?.maxTokens || 32768))
    tokens.type = "number"
    tokens.min = "1"
    tokens.max = "655360"
    var seconds = field(fields, "Time budget (seconds)", null, String(options?.maxSeconds || 120))
    seconds.type = "number"
    seconds.min = "1"
    seconds.max = "1800"
    var paths = field(fields, "Indexed pages (comma separated)", null, options?.pages?.join(", ") || "")
    paths.placeholder = "First 12 eligible pages"
    var guidance = field(fields, "Optional guidance", null, options?.guidance || "")
    guidance.maxLength = 500
    var limit = field(fields, "Maximum proposals", null, String(options?.limit || 12))
    limit.type = "number"
    limit.min = "1"
    limit.max = "24"
    var sharingNote = el("p", "", editor)
    sharingNote.className = "muted"
    var controls = row(editor)
    var generateButton = button(controls, "Generate proposals", () => generate(false), "graph")
    button(controls, "Review cached proposals", () => generate(true), "open")
    scope.onchange = function() {
      var whole = scope.value === "Whole wiki"
      var update = scope.value === "Incremental update"
      paths.parentElement.hidden = whole || update
      calls.parentElement.hidden = !whole && !update
      if (!options?.maxCalls) calls.value = update ? "4" : "8"
      tokens.parentElement.hidden = seconds.parentElement.hidden = !update
      guidance.parentElement.hidden = limit.parentElement.hidden = update
      generateButton.title = update ? "Update the persistent proposal cache" : "Create a temporary draft"
      if (update) {
        sharingNote.textContent = "Send uncached pages and consolidation evidence to the main model. Charges may apply. Progress is saved for later review. Reviewing cached proposals makes no model calls."
        return
      }
      sharingNote.textContent = (whole ? "All eligible indexed passages are sent in batches for consolidation." :
        "One request sends sampled passages and guidance to the main model.") + " Charges may apply. Drafts expire after 15 minutes."
    }
    scope.onchange()
    var review = el("div", undefined, editor)
    if (draft) renderDraft()

    // Ignore results after scope changes or a newer editor request.
    function current() {
      return requestId === reviewRequest && active(ticket)
    }

    // Prevent duplicate requests while keeping entered values available for a retry.
    function busy(value) {
      changing = value
      reload.disabled = value
      editor.inert = value
      additions.inert = value
      maintenanceState()
    }

    async function generate(pending) {
      if (!current() || changing) return
      var action = pending ? "pending" : scope.value === "Incremental update" ? "incremental" : "advise"
      var params = {}
      if (pending) {
        if (draft?.proposals.length && !await askConfirmation("Replace this draft with cached proposals?")) return
      } else if (action === "incremental") {
        if (![calls, tokens, seconds].every(input => input.value && input.checkValidity())) {
          message.textContent = "Choose 1–32 calls, 1–655360 tokens and 1–1800 seconds."
          return
        }
        params = { maxCalls: Number(calls.value), maxTokens: Number(tokens.value), maxSeconds: Number(seconds.value) }
        if (!await askConfirmation("Send uncached passages from " + wiki.name + " and consolidation evidence in up to " +
          params.maxCalls + " calls? This saves review candidates and replaces the pending draft.")) return
      } else {
        var pages = paths.value.split(",").map(s => s.trim()).filter(Boolean)
        params = { guidance: guidance.value.trim(), limit: Number(limit.value) }
        if (scope.value === "Whole wiki") {
          if (!calls.value || !calls.checkValidity()) {
            message.textContent = "Choose a maximum of 1–32 calls."
            return
          }
          params.scope = "wiki"
          params.maxCalls = Number(calls.value)
          pages = []
        }
        if (pages.length) params.pages = pages
        if (new Set(pages).size !== pages.length || pages.length > 12 || !limit.value || !limit.checkValidity()) {
          message.textContent = "Choose up to 12 distinct page paths and a limit from 1 to 24."
          return
        }
        var sending = params.scope === "wiki" ? "Send all eligible passages in up to " + params.maxCalls + " calls from " : "Send passages from "
        if (!await askConfirmation(sending + wiki.name + " to the main model and replace any pending draft?") || !current()) return
      }
      if (!current() || changing) return
      busy(true)
      feedback.textContent = ""
      message.textContent = pending ? "Checking cached proposals…" : "Generating proposals…"
      try {
        var result = await StudioApi.wiki("knowledge/" + action, "POST", { params: params, confirm: !pending })
        if (!current()) return
        if (!result.ok) throw new Error(result.error)
        if (!pending) options = params
        draft = result
        message.textContent = ""
        renderDraft()
      } catch (error) {
        if (!current()) return
        var errors = {
          advisor_call_limit: "The whole wiki exceeds this call limit. Increase the limit or select specific pages.",
          advisor_no_evidence: "No eligible passages. Check page selection and refresh the V2 index.",
          advisor_scope_unavailable: "Check that every path is accessible and indexed, including the .md extension.",
          advisor_model_required: "Configure OAF_MODEL on the Studio host.",
          advisor_invalid_response: "The model returned an invalid draft. Try fewer proposals.",
          advisor_stale: "Sources changed. Refresh and generate a new draft."
        }
        message.textContent = errors[error.message] || "Could not generate proposals. Check model access, usage reporting and the wiki index."
      } finally {
        busy(false)
      }
    }

    // Present the source text separately from the model's interpretation.
    function renderDraft() {
      review.replaceChildren()
      el("p", draft.model + " · " + draft.modelCalls + (draft.modelCalls === 1 ? " call · " : " calls · ") +
        draft.pages + (draft.pages === 1 ? " page · " : " pages · ") + draft.passages + (draft.passages === 1 ? " excerpt · " : " excerpts · ") + draft.inputTokens + " input / " +
        draft.outputTokens + " output tokens" + (typeof draft.costMicros === "number" ?
          " · $" + (draft.costMicros / 1000000).toFixed(6) : "") + (draft.partial ? " · Partial coverage" : ""), review)
      if (draft.budget) {
        el("p", draft.cacheHits + (draft.cacheHits === 1 ? " cached batch reused · " : " cached batches reused · ") + draft.remaining + " pending", review)
        if (draft.remaining) el("p", "Choose Incremental update to continue." + (draft.stopReason === "maxTokens" ?
          " Increase the token budget if no request fits." : ""), review)
        if (draft.failed) el("p", studioCount(draft.failed, "batch", "batches") + " skipped after three unusable replies. Changing the page or the model retries them.", review)
      }
      if (draft.merged || draft.omitted) el("p", draft.merged + " duplicates merged · " + draft.omitted + " above the proposal limit", review)
      if (draft.rejected.length) {
        var checks = disclosure(review, studioCount(draft.rejected.length, "proposal") + " filtered")
        draft.rejected.forEach(r => el("p", "Call " + r.call + " · #" + (r.index + 1) + " · " + human(r.reason), checks))
      }
      if (!draft.proposals.length) {
        el("p", "No pending proposals. Try a different selection or focus.", review)
        return
      }
      el("p", "Approvals create independent manual entries, excluded from cited proofs. Dismissal leaves relationships unchanged.", review)
      var labels = draft.proposals.map((i, n) => (n + 1) + ". " + i.value.subject + " · " +
        ontologyRelation(i.value.predicate) + " · " + i.value.object)
      var select = field(review, "Pending proposals (" + labels.length + ")", labels)
      // Build a separate view from proposed edges and existing manual neighbours.
      var preview = el("disclosure", undefined, review)
      var graphToggle = el("disclosure-toggle", "Preview graph", preview)
      el("p", "Dashed links are proposals. Select a node to explore its neighbours or a proposed link to inspect its evidence.", preview)
      var graphPreview = el("div", undefined, preview)
      graphPreview.className = "onto-canvas"
      var proposed = draft.proposals.map(i => i.edge)
      var graphModel = ontologyIndex(proposed.concat(all.filter(e => e.state === "manual" && e.subject.source === "manual:wiki")))
      graphToggle.addEventListener("click", function() {
        if (preview.open) drawPreview()
      })

      function drawPreview(node) {
        graphPreview.replaceChildren()
        var focus = proposed[select.selectedIndex]
        var centre = node || focus.subject.id
        var edges = Array.from(graphModel.incident.get(centre)).slice(0, 40)
        ontologyDiagram(graphPreview, graphModel, centre, edges, new Map([["manual:wiki", ontologyColour(0)]]),
          focus.claim, function(next, id) {
            var index = proposed.findIndex(edge => edge.claim === id)
            if (index >= 0) {
              select.selectedIndex = index
              showProposal()
            } else if (!id) drawPreview(next)
          }, portrait.matches)
      }

      // Require explicit visibility of every prerequisite before confirmation.
      var group = disclosure(review, "Approve multiple entries")
      el("p", "Select original proposals. Required declarations are checked automatically. Review each entry before saving.", group)
      var checksById = new Map()
      draft.proposals.forEach(function(entry, i) {
        var label = el("label", undefined, group)
        label.className = "check-field onto-batch-item"
        var box = el("input", undefined, label)
        box.type = "checkbox"
        checksById.set(entry.id, box)
        el("span", labels[i], label)
        box.onchange = function() {
          if (box.checked) {
            entry.requires.forEach(id => {
              if (checksById.has(id)) checksById.get(id).checked = true
            })
          } else {
            draft.proposals.filter(other => other.requires.includes(entry.id)).forEach(other => checksById.get(other.id).checked = false)
          }
          updateBatch()
        }
      })
      var batchInfo = el("p", "", group)
      var batchFields = row(group)
      var batchAuthor = field(batchFields, "Batch author")
      var batchNote = field(batchFields, "Batch reason")
      var applyBatch = button(group, "Approve selected", () => submitBatch(), "check")
      var batchStatus = el("p", "", group)
      batchStatus.setAttribute("role", "status")
      var chosen
      updateBatch()

      function updateBatch() {
        chosen = draft.proposals.filter(i => checksById.get(i.id).checked)
        var blocked = chosen.some(i => i.requires.some(id => !checksById.get(id)?.checked))
        batchInfo.textContent = blocked ? "A required declaration is unavailable. Regenerate the draft." :
          chosen.length + " selected · Declarations will be saved first."
        applyBatch.disabled = blocked || !chosen.length
      }

      async function submitBatch() {
        if (changing || !current() || applyBatch.disabled) return
        var params = { decision: "acceptBatch", snapshot: draft.snapshot, ids: chosen.map(i => i.id),
          author: batchAuthor.value.trim(), note: batchNote.value.trim() }
        if (!params.author || !params.note) {
          batchStatus.textContent = "Enter a batch author and reason."
          return
        }
        var names = chosen.map(i => [i.value.subject, i.value.predicate, i.value.object].join(" ")).join(" · ")
        if (!await askConfirmation("Save " + chosen.length + " manual entries together? " + names) || !current()) return
        await commit(params, batchStatus)
      }

      // Refresh exactly once after a successful atomic write.
      async function commit(params, status) {
        busy(true)
        status.textContent = "Saving decision…"
        try {
          var result = await StudioApi.wiki("knowledge/curate", "POST", { params: params, confirm: true })
          if (!current()) return
          if (!result.ok) throw new Error(result.error)
          var ids = params.ids || [params.id]
          var dismiss = params.decision === "dismissAdvice"
          draft.snapshot = result.snapshot
          draft.proposals = draft.proposals.filter(i => !ids.includes(i.id))
          if (!dismiss && !params.subject) draft.proposals.forEach(i => i.requires = i.requires.filter(id => !ids.includes(id)))
          feedback.textContent = dismiss ? "Proposal dismissed." : params.ids ? ids.length + " manual entries saved." : "Manual entry saved."
          var next = serial + 1
          await load()
          if (active(next) && stamp && editing) {
            busy(false)
            openAdvisor(draft, options)
          }
        } catch (error) {
          if (current()) status.textContent = ["advisor_stale", "advisor_scope_unavailable", "suggestion_unavailable"].includes(error.message) ?
            "The draft expired or sources changed. Generate a new draft." : error.message === "advisor_dependency_required" ?
              "Approve the required declarations first or include them in a batch." :
              "Unable to save. Check the names, predicate, hierarchy and write access."
        } finally {
          busy(false)
        }
      }

      var detail = el("div", undefined, review)
      select.onchange = showProposal
      showProposal()

      // Keep the original value visible while editing the proposed manual entry.
      function showProposal() {
        var item = draft.proposals[select.selectedIndex]
        detail.replaceChildren()
        if (preview.open) drawPreview()
        if (item.requires.length) el("p", "Requires " + item.requires.map(id =>
          draft.proposals.find(i => i.id === id)?.value.subject || "a removed declaration").join(", "), detail)
        el("p", item.rationale, detail)
        item.evidence.forEach(function(e) {
          var p = e.passage
          el("strong", p.page + " · " + p.startLine + (p.endLine === p.startLine ? "" : "–" + p.endLine), detail)
          el("blockquote", e.quote, detail).className = "onto-advisor-quote"
        })
        var values = row(detail)
        var subject = field(values, "Subject", null, item.value.subject)
        var predicate = field(values, "Predicate", Array.from(new Set(predicates.concat("declaredAs", item.value.predicate))), item.value.predicate)
        Array.from(predicate.options).forEach(o => o.textContent = ontologyRelation(o.value))
        var object = field(values, "Object", null, item.value.object)
        var attribution = row(detail)
        var author = field(attribution, "Reviewer (self-reported)")
        var note = field(attribution, "Reason")
        author.maxLength = 80
        note.maxLength = 500
        var controls = row(detail)
        button(controls, "Approve entry", () => decide(false), "check")
        button(controls, "Dismiss proposal", () => decide(true), "cross")
        var status = el("p", "", detail)
        status.setAttribute("role", "status")

        // Submit only the draft identifiers and any deliberate changes.
        async function decide(dismiss) {
          if (!current() || changing) return
          var params = { decision: dismiss ? "dismissAdvice" : "acceptAdvice", snapshot: draft.snapshot,
            id: item.id, author: author.value.trim(), note: note.value.trim() }
          if (!params.author || !params.note) {
            status.textContent = "Enter a reviewer and reason."
            return
          }
          var value = { subject: subject.value.trim(), predicate: predicate.value, object: object.value.trim() }
          if (!dismiss && Object.keys(value).some(k => value[k] !== item.value[k])) Object.assign(params, value)
          if (!await askConfirmation(dismiss ? "Dismiss the original proposal?" :
            "Save manual entry " + [value.subject, value.predicate, value.object].join(" · ") + "?") || !current()) return
          await commit(params, status)
        }
      }
    }
  }

  // Bind history, diff and confirmation to one wiki and one displayed snapshot.
  async function versionHistory(offset, target) {
    if (changing || !stamp || !editing) return
    var ticket = serial
    var requestId = ++reviewRequest
    var limit = 10
    var comparing = typeof target === "number"
    editor.hidden = false
    editor.textContent = comparing ? "Comparing versions…" : "Loading versions…"

    // Navigation and newer editor requests supersede this view.
    function current() {
      return active(ticket) && requestId === reviewRequest
    }

    try {
      var page = await request(comparing ? { browse: "diff", version: target } : { browse: "versions", offset: offset, limit: limit })
      if (!current()) return
      if (page.snapshot !== stamp) throw new Error("revision_conflict")
      editor.replaceChildren()
      var header = row(editor)
      el("h4", comparing ? "Current v" + page.current + " → v" + target : "Edit history · v" + page.current, header)
      if (comparing) button(header, "Back to versions", () => versionHistory(offset))
      button(header, "Close", closeEditor, "cross")
      if (!comparing) {
        if (!page.current) el("p", "No relationship edits yet.", editor)
        page.items.forEach(function(item) {
          var line = row(editor)
          var title = item.version ? human(item.decision) + (item.count > 1 ? " × " + item.count : "") : "Before edits"
          if (item.decision === "rollback") title += " to v" + item.target
          el("strong", "v" + item.version + " · " + title, line)
          if (item.version) {
            el("small", date(item.recorded) + " · " + item.author + " (self-reported)", line)
            el("span", item.note, line)
          }
          if (item.version !== page.current) button(line, "Compare v" + item.version, () => versionHistory(offset, item.version))
        })
        if (offset) button(editor, "Newer versions", () => versionHistory(offset - limit))
        if (page.more) button(editor, "Older versions", () => versionHistory(offset + limit))
        return
      }
      if (!page.changes.length) return el("p", "No relationship changes.", editor)
      el("p", "This restores manual edits only. Pages, linked sources and dismissals stay unchanged.", editor)
      page.changes.forEach(function(change) {
        var box = el("div", undefined, editor)
        box.className = "onto-version-change"
        var scope = change.before || change.after
        el("small", scope.sources ? scope.sources.length + " wiki pages" : scope.domain + " / " + scope.source, box)
        if (change.before) describe(box, change.before, "− Current", "before")
        if (change.after) describe(box, change.after, "+ Restored", "after")
      })
      var fields = row(editor)
      var author = field(fields, "Author (self-reported)")
      var note = field(fields, "Reason")
      var message = el("p", "", editor)
      message.setAttribute("role", "status")
      button(editor, "Restore v" + target, restore)
    } catch (error) {
      if (!current()) return
      editor.textContent = "Version unavailable. Refresh the ontology and check source access."
      button(editor, "Close", closeEditor, "cross")
    }

    // Render values as text, with explicit labels in both themes.
    function describe(box, value, label, side) {
      var line = el("div", label + " · " + value.subject + " " + ontologyRelation(value.predicate) +
        " " + value.object + " · " + human(value.state), box)
      line.className = side
    }

    // Require explicit confirmation after the diff, without replaying failed writes.
    async function restore() {
      if (changing || !current()) return
      if (!author.value.trim() || !note.value.trim()) {
        message.textContent = "Enter an author and reason."
        return
      }
      changing = reload.disabled = editor.inert = true
      maintenanceState()
      try {
        if (!await studioDialog("Restore v" + target + "?", "", true, { label: "Confirm rollback",
          message: "Apply " + page.changes.length + " changes as a new version of " + wiki.name + "?" }) || !current()) return
        message.textContent = "Restoring edits…"
        var params = { decision: "rollback", version: target, diffToken: page.diffToken, snapshot: page.snapshot,
          author: author.value.trim(), note: note.value.trim() }
        var result = await StudioApi.wiki("knowledge/curate", "POST", { params: params, confirm: true })
        if (!current()) return
        if (!result.ok) throw new Error(result.error)
        feedback.textContent = "Restored v" + target + " as v" + result.version + "."
        await load()
      } catch (error) {
        if (current()) message.textContent = "Rollback failed. Check access and attribution, then refresh and compare again."
      } finally {
        changing = editor.inert = false
        if (active(ticket)) reload.disabled = false
        maintenanceState()
      }
    }
  }

  // Review one local proposal at a time, keeping source inspection separate from the decision.
  async function reviewSuggestions(dismissed, offset) {
    if (changing || !stamp || !editing) return
    var ticket = serial
    feedback.textContent = ""
    var requestId = ++reviewRequest
    var browse = dismissed ? "dismissed" : "suggestions"
    var limit = 20
    editor.hidden = false
    editor.textContent = "Checking current relationships…"
    try {
      var page = await request({ browse: browse, offset: offset, limit: limit })
      if (!active(ticket) || requestId !== reviewRequest) return
      if (page.snapshot !== stamp) return failed(new Error("revision_conflict"))
      editor.replaceChildren()
      var header = row(editor)
      el("h4", (dismissed ? "Dismissed suggestions" : "Suggestions") + " (" + page.total + ")", header)
      button(header, dismissed ? "Pending suggestions" : "Dismissed suggestions", () => reviewSuggestions(!dismissed, 0))
      button(header, "Close", closeEditor, "cross")
      if (page.partial) el("p", "Some sources are unavailable. Suggestions use visible relationships only.", editor)
      if (!page.items.length) {
        el("p", dismissed ? "No current suggestions are dismissed." : "No pending suggestions for this snapshot.", editor)
        return
      }
      var actions = { add: "Add", adopt: "Adopt as manual", reject: "Suppress" }
      var reasons = {
        contradiction: "The same mapping is affirmed and denied. Review both before choosing which to suppress.",
        competing_targets: "This relationship has competing targets. Check the alternatives before suppressing one.",
        cardinality_exceeded: "This subject has more targets than the limit allows. Check the limit and all targets first.",
        tentative_relationship: "The source suggests this relationship. Adopting it records a manual assertion without promoting the evidence.",
        subject_type_missing: "The subject lacks the required class. Confirm membership before adding it.",
        object_type_missing: "The object lacks the required class. Confirm membership before adding it."
      }
      var picker = field(editor, "Proposed change", [])
      page.items.forEach(function(item, i) {
        var v = item.value
        var title = actions[item.action] + " · " + v.subject + " " + ontologyRelation(v.predicate) + " " + v.object
        el("option", (offset + i + 1) + ". " + title, picker).value = String(i)
      })
      if (offset || page.more) {
        var pages = row(editor)
        if (offset) button(pages, "Previous suggestions", () => reviewSuggestions(dismissed, offset - limit))
        if (page.more) button(pages, "More suggestions", () => reviewSuggestions(dismissed, offset + limit))
      }
      var details = el("div", undefined, editor)
      var attribution = row(editor)
      var author = field(attribution, "Reviewer (self-reported)")
      var note = field(attribution, "Reason")
      author.maxLength = 80
      note.maxLength = 500
      var controls = row(editor)
      var message = el("p", "", editor)
      message.setAttribute("role", "status")

      // Explain the proposed effect and make all contributing statements inspectable.
      function display() {
        var item = page.items[picker.selectedIndex]
        details.replaceChildren()
        controls.replaceChildren()
        note.value = ""
        message.textContent = ""
        el("p", reasons[item.reason], details)
        el("strong", picker.selectedOptions[0].textContent, details)
        el("p", item.domain + " / " + (item.page || item.source), details).className = "muted"
        related(details, "Review supporting relationships", all.filter(e => item.basis.includes(e.claim)), true)
        if (item.reason === "cardinality_exceeded") {
          related(details, "Other targets", all.filter(e => e.subject.source === item.source && e.subject.domain === item.domain &&
            e.subject.value === item.value.subject && e.predicate === item.value.predicate && e.claim !== item.basis[0] &&
            ["documented", "manual"].includes(e.state)), true)
        }
        if (item.dismissed) {
          el("p", "Dismissed by " + item.dismissed.author + " (self-reported) · " + item.dismissed.note, details)
          button(controls, "Reopen suggestion", () => decide("reopen"))
        } else {
          button(controls, item.action === "reject" ? "Approve suppression" : "Approve suggestion", () => decide("approve"), "check")
          button(controls, "Dismiss suggestion", () => decide("dismiss"), "cross")
          el("small", "Dismissal hides this suggestion and leaves the relationships unchanged.", details)
        }
      }

      // Never replay a decision against a changed snapshot or a different selection.
      async function decide(decision) {
        if (changing || !active(ticket) || requestId !== reviewRequest) return
        var item = page.items[picker.selectedIndex]
        var params = { decision: decision, id: item.id, snapshot: page.snapshot, author: author.value.trim(), note: note.value.trim() }
        if (!params.author || !params.note) {
          message.textContent = "Enter a reviewer and reason."
          return
        }
        changing = reload.disabled = true
        maintenanceState()
        editor.inert = true
        message.textContent = "Saving decision…"
        try {
          var result = await StudioApi.wiki("knowledge/curate", "POST", { params: params, confirm: true })
          if (!active(ticket) || requestId !== reviewRequest) return
          if (!result.ok) throw new Error(result.error)
          feedback.textContent = { approve: "Suggestion approved.", dismiss: "Suggestion dismissed.", reopen: "Suggestion reopened." }[decision]
          show("Evidence")
          await load(result.id)
        } catch (error) {
          if (active(ticket)) message.textContent = error.message === "revision_conflict" ?
            "The ontology changed. Refresh and review the current suggestion." : "Decision unavailable. Check the source, constraints and write access."
        } finally {
          changing = editor.inert = false
          if (active(ticket)) reload.disabled = false
          maintenanceState()
        }
      }
      picker.onchange = display
      display()
      picker.focus()
    } catch (error) {
      if (!active(ticket) || requestId !== reviewRequest) return
      editor.textContent = "Suggestions unavailable. Refresh and check your access."
      button(editor, "Close", closeEditor, "cross")
    }
  }

  // Bind the form to the displayed snapshot and keep drafts after validation failures.
  function editRelationship(decision, claim, alias, kind, identity) {
    if (changing || !stamp) return
    var ticket = serial
    reviewRequest++
    var params = { decision: decision, snapshot: stamp }
    var adding = decision === "add"
    var titles = { add: alias ? "Define alias" : "Add relationship", correct: "Correct relationship",
      reject: "Reject relationship", restore: "Restore relationship",
      merge: "Merge entities", separate: "Keep separate", auto: "Use automatic matching" }
    var declaration = ["Entity", "Class", "Predicate"].includes(kind) ? kind.toLowerCase() :
      !adding && claim?.predicate === "declaredAs" ? claim.object : undefined
    var constraint = kind === "Constraint" || !adding && constraintNames.includes(claim?.predicate)
    if (kind) titles.add = "Create " + kind.toLowerCase()
    feedback.textContent = ""
    editor.replaceChildren()
    editor.hidden = false
    el("h4", titles[decision], editor)
    if (claim) {
      if (!adding) params.id = claim.id
      else if (!claim.added) params.anchor = claim.id
      else if (claim.anchor) params.anchor = claim.anchor
      el("p", claim.subject + " " + ontologyRelation(claim.predicate) + " " + claim.object + " · " + claim.source, editor)
    }
    if (adding || decision === "correct") {
      if (!claim && constraint) el("p", "Checks independent entries. To check a page or run, select a relationship in Evidence and choose Add constraint.", editor)
      else if (!claim && !kind) el("p", "Independent wiki entry. To use an existing source, choose Add related or Add alias in Evidence.", editor)
      else if (adding && params.anchor) el("p", "Visible while the selected source relationship is available.", editor)
      var fields = row(editor)
      var subject
      var predicate
      var object
      var subjectPage
      var objectPage
      if (declaration) {
        subject = field(fields, "Name", null, claim?.subject || "")
        params.predicate = "declaredAs"
        params.object = declaration
        el("p", declaration === "predicate" ? "This name becomes available in the relationship and constraint menus." :
          "Use this exact name in the same source to connect relationships. Entity and class names have separate identities.", editor)
      } else if (constraint) {
        var propertyName = claim?.predicate === "declaredAs" ? claim.subject : claim?.predicate
        var ruleKind = adding ? "maxCardinality" : claim.predicate
        predicate = field(fields, "Constraint", constraintNames, ruleKind)
        Array.from(predicate.options).forEach(o => o.textContent = ontologyRelation(o.value))
        var ends = row(fields)
        var ruleNote = el("p", "", editor)

        // Each rule takes different values, so rebuild both ends when the rule changes.
        function constraintFields() {
          var pairs = { maxCardinality: "Maximum targets", inverseOf: "Inverse predicate", characteristic: "Characteristic",
            disjointWith: "Class that shares nothing with it" }
          var classes = predicate.value === "disjointWith"
          var kept = predicate.value === ruleKind && !adding
          // Keep the chosen predicate when only the kind of rule changes.
          var chosen = subject && subject.tagName === "SELECT" ? subject.value : propertyName || predicates[0]
          var choices = predicate.value === "inverseOf" ? predicates : predicate.value === "characteristic" ? ["transitive", "symmetric"] : null
          ends.replaceChildren()
          subject = classes ? field(ends, "First class", null, kept ? claim.subject : "") :
            field(ends, "Constrained predicate", predicates, kept ? claim.subject : chosen)
          object = field(ends, pairs[predicate.value] || "Required class", choices, kept ? claim.object : choices ? choices[0] : "")
          if (!choices) {
            object.inputMode = predicate.value === "maxCardinality" ? "numeric" : "text"
            object.placeholder = predicate.value === "maxCardinality" ? "0–999999999" : "Class name"
          }
          ruleNote.textContent = choices ? "This describes the predicate for reviewers and exports. It does not add relationships." :
            "Checks apply within this source. Violations are flagged for review and do not block a save."
        }
        constraintFields()
        predicate.onchange = constraintFields
      } else {
        var preset = kind === "Subclass" ? "subClassOf" : kind === "Instance" ? "type" : ""
        subject = field(fields, alias ? "Alias" : preset ? kind : "Subject", null, alias || preset ? "" : claim?.subject || "")
        var selectedPredicate = claim?.predicate === "declaredAs" && claim.object === "predicate" ? claim.subject : "requires"
        predicate = field(fields, "Predicate", predicates, alias ? "aliasOf" : preset || (adding ? selectedPredicate : claim.predicate))
        Array.from(predicate.options).forEach(o => o.textContent = ontologyRelation(o.value))
        predicate.disabled = !!alias || !!preset
        object = field(fields, alias ? "Canonical name" : preset === "type" ? "Class" : preset ? "Parent class" : "Object",
          null, alias || preset ? claim?.subject || "" : adding ? "" : claim.object)

        // A wiki-wide name can match several entries. A page says which one is meant.
        if (adding && !params.anchor && preset !== "subClassOf") {
          var pages = disclosure(editor, "Link to existing entries")
          el("p", "Enter the page that describes each entry. Leave blank to create an independent entry.", pages).className = "muted"
          var pageFields = row(pages)
          subjectPage = field(pageFields, "Subject page")
          if (preset !== "type") objectPage = field(pageFields, "Object page")
          ;[subjectPage, objectPage].filter(Boolean).forEach(input => input.placeholder = "folder/page.md")
        }
      }
      el("p", "Use identifiers of up to 64 letters, digits, hyphens or underscores. Manual statements are excluded from cited proofs.", editor).className = "muted"
    } else if (identity) {
      params.id = identity.id
      el("p", identity.name + " · " + identity.pages.join(", "), editor)
      el("p", "This applies to all listed pages. Manual merges cannot establish a cited answer.", editor)
    } else {
      el("p", decision === "reject" ? "Exclude this relationship from proofs. You can restore it later." :
        claim.state === "suppressed" ? "Undo the rejection." : "Discard the correction and return to the original relationship.", editor)
    }
    var attribution = row(editor)
    var author = field(attribution, "Author (self-reported)")
    var note = field(attribution, "Reason")
    author.maxLength = 80
    note.maxLength = 500
    var controls = row(editor)
    var save = button(controls, adding ? kind ? "Save " + kind.toLowerCase() : alias ? "Save alias" : "Save relationship" :
      decision === "correct" ? "Save correction" : titles[decision], submit)
    var cancel = button(controls, "Cancel", closeEditor, "cross")
    var message = el("p", "", editor)
    message.setAttribute("role", "status")
    editor.oninput = () => message.textContent = ""
    ;(subject || author).focus()

    // Keep the draft and report conflicts without retrying against a newer revision.
    async function submit() {
      if (changing || !active(ticket)) return
      params.author = author.value.trim()
      params.note = note.value.trim()
      if (subject) {
        params.subject = subject.value.trim()
        if (predicate) params.predicate = predicate.value
        if (object) params.object = object.value.trim()
        ;[["subjectPage", subjectPage], ["objectPage", objectPage]].forEach(function(entry) {
          delete params[entry[0]]
          if (entry[1]?.value.trim()) params[entry[0]] = entry[1].value.trim()
        })
      }
      changing = true
      save.disabled = cancel.disabled = reload.disabled = true
      maintenanceState()
      message.textContent = "Saving…"
      try {
        var result = await StudioApi.wiki("knowledge/curate", "POST", { params: params, confirm: true })
        if (!active(ticket)) return
        if (!result.ok) throw new Error(result.error)
        feedback.textContent = identity ? "Entity matching saved." : kind ? kind + " saved." : "Relationship saved."
        show("Evidence")
        await load(identity ? undefined : result.id, identity?.localId)
      } catch (error) {
        var errors = {
          invalid_resolution: "Refresh the ontology and check that all sources are available.",
          hierarchy_cycle: "That parent would create a subclass cycle. Choose another class.",
          reserved_predicate: "Choose a new predicate name outside the built-in vocabulary.",
          predicate_in_use: "Remove or change the relationships and constraints using this predicate first.",
          invalid_cardinality: "Enter a whole number from 0 to 999999999 without leading zeros.",
          constraint_exists: "That rule already exists. Correct it instead.",
          related_classes: "One of these classes is a kind of the other, so they cannot share nothing.",
          unknown_predicate: "Choose an active predicate.",
          invalid_attribution: "Enter an author and reason.",
          invalid_relationship: "Check both identifiers. Start with a letter or digit and use distinct names.",
          invalid_endpoint_page: "Use the path of an indexed page you can read, including .md.",
          duplicate_relationship: "This relationship already exists in this source.",
          revision_conflict: "The ontology changed. Refresh and review the current relationship before saving."
        }
        if (active(ticket)) message.textContent = errors[error.message] || "Unable to save. Check write access and refresh the ontology."
      } finally {
        changing = false
        if (active(ticket)) save.disabled = cancel.disabled = reload.disabled = false
        maintenanceState()
      }
    }
  }

  // Clear a draft when leaving its authorized snapshot.
  function closeEditor() {
    if (!editor) return
    reviewRequest++
    editor.hidden = true
    editor.replaceChildren()
  }

  // Destructive actions apply only to the local wiki projection, never to a linked run.
  function maintenanceState() {
    if (!maintenance) return
    toggle.disabled = update.disabled = changing || reload.disabled
    maintenance.hidden = !local?.saved
    if (!reload.disabled && maintenance.hidden) maintenance.open = false
    restart.disabled = remove.disabled = update.disabled || !!local?.reserved
    if (local?.reserved) feedback.textContent = "An investigation is reserved. Resolve it before restarting or deleting the ontology."
  }

  // Hold the displayed revision across confirmation. Recheck it under the wiki writer lock.
  async function changeOntology(action) {
    if (changing || reload.disabled) return
    var ticket = serial
    var params = {}
    var deleting = action === "delete"
    var label = deleting ? "Delete ontology" : "Restart ontology"
    changing = true
    maintenanceState()
    try {
      if (action !== "reconcile") {
        if (!local?.saved || local.reserved) return
        params.revision = local.revision
        var warning = "This permanently removes the saved ontology for " + local.pages + (local.pages === 1 ? " page" : " pages") +
          " and " + local.decisions + (local.decisions === 1 ? " investigation decision." : " investigation decisions.") +
          " This cannot be undone. " +
          (local.decisions ? "Previously reviewed questions can return to the queue. " : "") +
          (deleting ? "Later updates or automatic maintenance can recreate it. " :
            "Studio will rebuild from current indexed pages, up to 100 pages in this pass. ") +
          "Manual edits, merged objects, wiki pages, graph data and Discovery runs stay intact. Linked runs can still contribute relationships."
        if (!await studioDialog(label + " for " + wiki.name + "?", "", true, { message: warning, label: label }) || !active(ticket)) return
      }
      reload.disabled = true
      feedback.textContent = deleting ? "Deleting ontology…" : "Updating ontology…"
      var result = await StudioApi.wiki("knowledge/" + action, "POST", { params: params, confirm: true })
      if (!active(ticket)) return
      if (!result.ok) throw new Error(result.error)
      feedback.textContent = deleting ? "Saved ontology deleted." :
        (action === "restart" ? "Ontology restarted. " : "Ontology updated. ") + result.statements +
          (result.statements === 1 ? " statement · " : " statements · ") +
          result.skipped + " skipped." + (result.pending ? " " + result.pending + " pages pending. Choose Update from pages to continue." : "")
      await load()
    } catch (error) {
      if (!active(ticket)) return
      var errors = {
        revision_conflict: "The ontology changed. Refresh before trying again.",
        investigation_reserved: "An investigation is unresolved. Defer or dismiss it under Investigations on the Discovery page, then try again.",
        pending_writes: "Finish pending wiki writes before trying again."
      }
      feedback.textContent = errors[error.message] || "Operation unavailable. Refresh and check the wiki index and write access."
    } finally {
      changing = false
      if (active(ticket)) reload.disabled = false
      maintenanceState()
    }
  }
  var notice = el("p", undefined, root)
  notice.setAttribute("role", "status")
  var views = row(root)
  views.classList.add("onto-switch")
  var workspace = el("div", undefined, root)
  workspace.className = "onto-workspace"
  var panels = {}
  var switches = {}
  var serial = 0
  var inspection = 0
  var all = []
  var members = new Map()
  var model
  var colors = new Map()
  var stamp
  var selected
  var claimId
  var time = Number(route[2]) || undefined
  var expanded = new Set()
  var loadCount = new Map()
  var preferredPath
  var selectionPath
  var portrait = matchMedia("(max-width: 600px)")
  var mode = "Explorer"
  var neighbors = 8
  var topics = false
  var typeNames = { role: "Declaration kind", entity: "Entity", type: "Class", alias: "Alias", predicate: "Property", integer: "Integer", invalid: "Invalid value" }

  // The pane switch is only needed on narrow screens.
  function show(name) {
    mode = name
    workspace.dataset.view = name
    Object.keys(switches).forEach(label => switches[label].setAttribute("aria-pressed", String(name === label)))
  }

  ;[["Explorer", "tree"], ["Graph", "graph"], ["Evidence", "pages"]].forEach(function(item) {
    var name = item[0]
    switches[name] = button(views, name, () => show(name), item[1])
    var panel = el("section", undefined, workspace)
    panel.dataset.panel = name
    panels[name] = panel
    withIcon(el("h4", name === "Graph" ? "Semantic graph" : name, panel), item[1])
  })
  show(route[1] && !["subject", "object"].includes(route[3]) ? "Evidence" : mode)
  var search = field(panels.Explorer, "Find a concept")
  search.type = "search"
  search.placeholder = "Search names or aliases"
  var tree = el("div", undefined, panels.Explorer)
  tree.className = "page-tree onto-tree"
  tree.setAttribute("role", "tree")
  tree.setAttribute("aria-label", "Ontology explorer")
  var graph = el("div", undefined, panels.Graph)
  var inspector = el("div", undefined, panels.Evidence)
  inspector.className = "onto-inspector"

  // Reflow on rotation even if the graph is behind a mobile pane switch.
  var resize = typeof ResizeObserver === "function" && new ResizeObserver(function() {
    if (!root.isConnected) return resize.disconnect()
    if (model?.nodes.size && graph.dataset.portrait !== String(portrait.matches)) drawGraph()
  })
  if (resize) resize.observe(root)

  // Never apply a response to a different authenticated view.
  function active(ticket) {
    if (ticket !== serial || !root.isConnected) return false
    if (wiki === currentWiki && version === navigationVersion && token === StudioApi.token && session === StudioApi.mcpSession) return true
    clear("Session changed. Reopen Ontology to continue.")
    return false
  }

  // Only previously acquired data is read, through the same scoped service as Findings.
  async function request(params) {
    var path = "wikis/" + encodeURIComponent(wiki.id) + "/discovery/query"
    var body = { params: { runId: run.value.trim(), view: "ontology", asOf: time, ...params } }
    if (wide) {
      var page = await knowledgeRead("query", params)
      if (!page.ok) throw new Error(page.error)
      return page
    }
    var result = await StudioApi.perform(path, "POST", { silent: true }, signal => StudioApi.send(path, "POST", body, signal))
    if (!result.ok) throw new Error(result.error)
    return result
  }

  // Clear names, counts, links and filters together on scope loss.
  function clear(message) {
    serial++
    inspection++
    closeEditor()
    picked.clear()
    concepts.clear()
    if (mergeButton) {
      mergeButton.disabled = true
      showMergeCount()
    }
    stamp = undefined
    model = undefined
    all = []
    members.clear()
    colors.clear()
    tree.replaceChildren()
    graph.replaceChildren()
    inspector.replaceChildren()
    search.value = ""
    expanded.clear()
    loadCount.clear()
    workspace.hidden = views.hidden = true
    root.classList.remove("onto-wide")
    ;[generation, source, relation, state, originFilter].filter(Boolean).forEach(function(control) {
      control.options.length = 1
      control.disabled = true
    })
    notice.textContent = message
    reload.disabled = false
  }

  // Avoid returning raw server errors, paths or stale content.
  function failed(error) {
    var missing = ["run_missing", "run_deleted"].includes(error.message)
    clear(missing ? "Run unavailable. Choose a saved run or start a run in Discovery." :
      "This snapshot is unavailable or changed. Check access and load the run again.")
    if (missing) button(notice, "Open Discovery", () => navigate("Discovery"), "graph")
  }

  // Rebuild filter choices solely from this authorized snapshot.
  function choices(control, items, label) {
    Array.from(items).sort().forEach(value => el("option", label ? label(value) : value, control).value = value)
    control.disabled = false
  }

  // Retain explicit links, including historical claim selections.
  async function loadRuns(id, initial) {
    topics = false
    if (wide) {
      if (feedback) feedback.textContent = ""
      return load(initial)
    }
    clear("Loading saved runs…")
    reload.disabled = run.disabled = true
    if (manage) manage.disabled = true
    var ticket = serial
    try {
      await loadDiscoveryRuns(run, id === "@runs" ? undefined : id, false)
      if (!active(ticket)) return
      if (manage) manage.disabled = false
      await load(initial)
    } catch (error) {
      if (active(ticket)) clear("Cannot load saved runs. Choose Load run to retry.")
    }
  }

  // Load compact edge pages. Never join pages from different assessments.
  async function load(initial, localId) {
    clear("Loading ontology…")
    if (refreshModel) refreshModel()
    var ticket = serial
    reload.disabled = true
    var generations
    try {
      local = undefined
      maintenanceState()
      if (!wide && !run.value) return clear("No saved runs. Start a run in Discovery.")
      var page
      do {
        page = await request(topics ? { browse: "index", offset: all.length, topics: true } : { browse: "index", offset: all.length })
        if (!active(ticket)) return
        if (wide && !stamp) {
          local = page.local
          predicates = page.predicates
          constraintNames = page.constraints || []
        }
        if (stamp && stamp !== page.snapshot) throw new Error("revision_conflict")
        stamp = page.snapshot
        generations = page.generations
        all.push(...page.edges)
        if (page.more && !page.edges.length) throw new Error("empty_page")
      } while (page.more)
      if (time) {
        var current = await request({ browse: "index", limit: 1, asOf: undefined })
        if (!active(ticket)) return
        generations = current.generations
      }
      generations.slice().reverse().forEach(function(v) {
        var option = el("option", date(v.completed), generation)
        option.value = String(v.completed)
      })
      if (time) {
        if (!generations.some(v => v.completed === time)) el("option", date(time), generation).value = String(time)
        generation.value = String(time)
      }
      generation.disabled = false
      members = ontologyMembers(all)
      var sources = new Set()
      all.forEach(function(e) {
        sources.add(e.subject.source)
        sources.add(e.object.source)
      })
      var labels = new Map()
      all.forEach(e => labels.set(e.subject.source, e.subject.sourceLabel || e.subject.source))
      choices(source, sources, name => labels.get(name) || name)
      Array.from(sources).sort().forEach((name, i) => colors.set(name, ontologyColour(i)))
      choices(relation, new Set(all.map(e => e.predicate)), ontologyRelation)
      choices(state, new Set(all.map(e => e.state)), displayStatus)
      if (originFilter) choices(originFilter, new Set(all.map(e => e.origin)))
      if (mergeButton) mergeButton.disabled = !all.length
      if (wide && all.some(e => e.violations)) el("option", "Constraint issues", state).value = "@issues"
      reload.disabled = false
      notice.textContent = all.length ? "" : "No relationships recorded for this snapshot."

      // A run with a goal lists its findings first. Page topics only say where a word is written.
      if (page.pageTopics || topics) {
        el("span", topics ? "Page topics are included. " : studioCount(page.pageTopics, "page topic") + " hidden. ", notice)
        button(notice, topics ? "Hide page topics" : "Show page topics", function() {
          topics = !topics
          load()
        }, "pages")
      }
      if (!all.length) return
      workspace.hidden = views.hidden = false
      if (initial && !all.some(e => e.claim === initial)) {
        notice.textContent = "The selected relationship is unavailable in this snapshot. Load the run to browse all relationships."
        workspace.hidden = views.hidden = true
        return
      }
      // Keep focus on the same page occurrence when its shared identity changes.
      if (localId) {
        var occurrence = all.flatMap(link => [link.subject, link.object]).find(end => (end.localId || end.id) === localId)
        if (occurrence) selected = occurrence.id
      }
      filter(initial)
    } catch (error) {
      if (active(ticket)) failed(error)
    } finally {
      maintenanceState()
    }
  }

  // Keep the hierarchy stable when an edge is selected from another view.
  function filter(initial) {
    inspection++
    expanded.clear()
    loadCount.clear()
    preferredPath = undefined
    var rows = all.filter(e => (!source.selectedIndex || [e.subject.source, e.object.source].includes(source.value)) &&
      (state.value === "@issues" ? e.violations : state.selectedIndex ? e.state === state.value : editing || e.state !== "suppressed") &&
      (!originFilter?.selectedIndex || e.origin === originFilter.value) &&
      (!relation.selectedIndex || e.predicate === relation.value))
    model = ontologyIndex(rows, members)
    var edge = model.links.get(initial)
    if (!rows.length) {
      tree.textContent = "No matching concepts."
      graph.textContent = "Try another filter."
      inspector.replaceChildren()
      return
    }
    var best = rows[0].subject.id
    model.incident.forEach(function(list, key) {
      if (list.size > model.incident.get(best).size) best = key
    })
    var focus = edge ? (route[3] === "object" ? edge.object.id : edge.subject.id) : model.nodes.has(selected) ? selected : best
    select(focus, edge && route[3] !== "object" && route[3] !== "subject" ? edge.claim : undefined, false)
  }

  // Record only an opaque claim reference in navigation history.
  function select(id, link, remember, path) {
    if (!model?.nodes.has(id) || !active(serial)) return
    if (selected !== id) neighbors = 8
    selected = id
    claimId = link
    preferredPath = path
    if (!path) search.value = ""
    var anchor = model.links.get(link) || model.incident.get(id).values().next().value
    var role = link ? "edge" : anchor.subject.id === id ? "subject" : "object"
    var location = [run.value.trim(), anchor.claim, time || "", role].join("/")
    var saved = { wikiId: wiki.id, view: "Ontology", pane: location }
    var url = "#wiki=" + encodeURIComponent(wiki.id) + "&view=Ontology&pane=" + encodeURIComponent(location)
    if (remember && history.state?.pane !== location) history.pushState(saved, "", url)
    else history.replaceState(saved, "", url)
    drawTree()
    drawGraph()
    inspect(anchor)
  }

  // The captions stay readable even for technical predicates.
  function displayStatus(value) {
    return value === "candidate" ? "Tentative" : human(value)
  }


  // A path identifies a tree occurrence only. All other views use the typed URN.
  function ancestry(id) {
    var path = [id]
    while (model.parents.has(path[0])) {
      var parent = model.parents.get(path[0]).values().next().value
      if (path.includes(parent)) break
      path.unshift(parent)
    }
    var node = model.nodes.get(path[0])
    var scope = node.domain + " / " + (node.sourceLabel || node.source)
    var groups = model.roots.get(scope)
    if (!groups) return []
    for (var entry of groups) {
      if (entry[1].has(path[0])) return [scope, entry[0], ...path]
    }
    return []
  }

  // Open the selected branch and materialize siblings in small batches.
  function drawTree(reveal = true) {
    tree.replaceChildren()
    if (!model?.nodes.size) return
    var query = search.value.toLowerCase().trim()
    if (reveal) {
      selectionPath = preferredPath || ancestry(selected)
      for (var i = 1; i < selectionPath.length; i++) expanded.add(JSON.stringify(selectionPath.slice(0, i)))
    }
    var items = []
    var current

    // Support both structured groups and multiple occurrences of a class.
    function branch(parent, path, key, label, kids, node) {
      var steps = path.concat(key)
      var code = JSON.stringify(steps)
      var open = expanded.has(code)
      var item = el("div", undefined, parent)
      item.setAttribute("role", "treeitem")
      item.setAttribute("aria-level", String(steps.length))
      item.tabIndex = -1
      item.dataset.path = code
      items.push(item)
      var line = el("div", undefined, item)
      line.className = "tree-label"
      var arrow = el("span", undefined, line)
      arrow.className = "tree-arrow"
      if (kids?.size) {
        item.setAttribute("aria-expanded", String(open))
        arrow.append(chevronIcon())
      }
      var title = el("span", undefined, line)
      if (node) {
        item.dataset.node = node.id
        var chosen = node.id === selected && (query || code === JSON.stringify(selectionPath))
        item.setAttribute("aria-selected", String(!!chosen))
        if (chosen) current = item
        ontologyGlyph(title, node.kind, colors.get(node.source))
        if (wide) {
          var states = new Set(Array.from(model.incident.get(node.id)).map(e => e.state))
          if (states.has("manual")) el("small", " · Manual", line)
          else if (states.has("suppressed")) el("small", " · Suppressed", line)
        }
        line.title = model.label(node) + " · " + node.domain + " / " + node.source + " · " + node.value
      } else {
        withIcon(title, path.length ? "folder" : "tokens")
      }
      el("span", label, title)
      if (node && model.parents.get(node.id)?.size > 1) withIcon(el("span", undefined, title), "tree").title = "Multiple parents"

      // Keyboard focus follows the occurrence even if a different branch is selected.
      function toggle() {
        if (open) expanded.delete(code)
        else expanded.add(code)
        drawTree(false)
        Array.from(tree.querySelectorAll("[role=treeitem]")).find(n => n.dataset.path === code)?.focus()
      }
      line.onclick = function(event) {
        if (!node || arrow.contains(event.target) && kids?.size) return toggle()
        if (kids?.size) expanded.add(code)
        select(node.id, undefined, true, query ? undefined : steps)
        if (mode === "Explorer" && matchMedia("(max-width: 1000px)").matches) show("Graph")
      }
      if (!open || !kids?.size) return
      var children = el("div", undefined, item)
      children.setAttribute("role", "group")
      if (kids instanceof Map) {
        kids.forEach((list, name) => branch(children, steps, name, name, list))
      } else {
        entries(children, steps, Array.from(kids))
      }
    }

    // Defer both hidden descendants and long sibling lists.
    function entries(parent, path, ids) {
      var key = JSON.stringify(path)
      var limit = loadCount.get(key) || 40
      ids.sort((a, b) => String(model.nodes.get(a).value).localeCompare(String(model.nodes.get(b).value)))
      var shown = ids.slice(0, limit)
      var target = selectionPath[path.length]
      if (!query && ids.includes(target) && !shown.includes(target)) shown.push(target)
      shown.forEach(function(id) {
        if (path.includes(id)) return
        var node = model.nodes.get(id)
        var member = members.get(id)
        var label = model.label(node)
        if (query) label += " · " + (node.sourceLabel || node.source)
        else if (member?.local && path[path.length - 1] === member.owner) label = member.local
        branch(parent, path, id, label, query ? null : model.children.get(id), node)
      })
      if (ids.length > shown.length) {
        button(parent, "Load more", function() {
          loadCount.set(key, limit + 40)
          drawTree(false)
        }, "add")
      }
    }
    if (query) {
      var ids = Array.from(model.nodes.keys()).filter(function(id) {
        var node = model.nodes.get(id)
        return String(node.value).toLowerCase().includes(query) || model.label(node).toLowerCase().includes(query)
      })
      entries(tree, [], ids)
      if (!ids.length) el("p", "No matching names.", tree)
    } else {
      model.roots.forEach((groups, scope) => branch(tree, [], scope, scope, groups))
    }
    if (items.length) (current || items[0]).tabIndex = 0
    if (current && reveal) tree.scrollTop += current.getBoundingClientRect().top - tree.getBoundingClientRect().top - tree.clientHeight / 2
  }

  // Follow the same arrow, Home, End and activation conventions as Pages.
  tree.onkeydown = function(event) {
    var item = event.target
    if (item.getAttribute("role") !== "treeitem") return
    var items = Array.from(tree.querySelectorAll("[role=treeitem]"))
    var index = items.indexOf(item)
    var next
    if (event.key === "ArrowDown") next = items[index + 1]
    else if (event.key === "ArrowUp") next = items[index - 1]
    else if (event.key === "Home") next = items[0]
    else if (event.key === "End") next = items[items.length - 1]
    else if (event.key === "ArrowRight" && item.hasAttribute("aria-expanded")) {
      if (item.getAttribute("aria-expanded") === "false") item.querySelector(".tree-arrow").click()
      else next = items[index + 1]
    } else if (event.key === "ArrowLeft") {
      if (item.getAttribute("aria-expanded") === "true") item.querySelector(".tree-arrow").click()
      else next = item.parentElement.closest("[role=treeitem]")
    } else if (["Enter", " "].includes(event.key)) {
      item.firstElementChild.click()
      next = tree.querySelector('[aria-selected=true]')
    } else return
    event.preventDefault()
    if (next) {
      item.tabIndex = -1
      next.tabIndex = 0
      next.focus()
    }
  }

  // Focus the graph on one typed identity. Expansion never issues a source call.
  function drawGraph() {
    var edges = Array.from(model.incident.get(selected))
    var focus = model.links.get(claimId)
    graph.dataset.portrait = String(portrait.matches)
    graph.replaceChildren()
    var tools = row(graph)
    var nodes = new Set([selected])
    var shown = []
    var others = new Set()
    edges.forEach(function(edge) {
      var other = edge.subject.id === selected ? edge.object.id : edge.subject.id
      if (other !== selected) others.add(other)
      if (shown.length < 80 && (nodes.size <= neighbors || nodes.has(other))) {
        nodes.add(other)
        shown.push(edge)
      }
    })
    // Bring a distant claim into view without rearranging visible neighbours.
    if (focus && !shown.includes(focus)) {
      shown[shown.length - 1] = focus
      nodes = new Set(shown.flatMap(e => [e.subject.id, e.object.id]))
    }
    var caption = el("span", studioCount(nodes.size, "node") + " · " + (shown.length < edges.length ? shown.length + " of " : "") +
      studioCount(edges.length, "link"), tools)
    caption.className = "muted"
    var canvas = el("div", undefined, graph)
    canvas.className = "onto-canvas"
    var picture = ontologyDiagram(canvas, model, selected, shown, colors, claimId, function(node, edge) {
      if (edge) {
        root.classList.remove("onto-wide")
        show("Evidence")
      }
      select(node, edge, true)
    }, portrait.matches)
    var actions = row(graph)
    button(actions, "Zoom out", () => picture.zoom(0.8), "minus")
    button(actions, "Zoom in", () => picture.zoom(1.25), "add")
    button(actions, "Fit", picture.fit, "reset")
    if (others.size > neighbors && shown.length < 80) {
      button(actions, "Expand", function() {
        neighbors = Math.min(80, neighbors + 8)
        drawGraph()
      }, "add")
    }
    if (!portrait.matches) button(tools, root.classList.contains("onto-wide") ? "Restore" : "Enlarge", function() {
      root.classList.toggle("onto-wide")
      drawGraph()
    }, "open")
    var legend = el("disclosure", undefined, graph)
    el("disclosure-toggle", "Graph key", legend)
    var key = row(legend)
    colors.forEach(function(color, name) {
      var entry = el("span", undefined, key)
      ontologyGlyph(entry, "entity", color)
      entry.append(document.createTextNode(name))
    })
    var roles = row(legend)
    ;["type", "entity", "alias", "predicate", "integer"].forEach(function(kind) {
      var entry = el("span", undefined, roles)
      ontologyGlyph(entry, kind, "currentColor")
      entry.append(document.createTextNode(typeNames[kind]))
    })
    el("p", "Arrows show direction. Double-dashed lines are manual, solid lines documented, dashed lines tentative, red lines disputed and dotted lines inactive. Select a node to explore its neighbours.", legend)
  }


  // A claim's status is supplied by the service, never calculated from visible lines.
  function relationship(edge) {
    return model.label(edge.subject) + " " + ontologyRelation(edge.predicate) + " " + model.label(edge.object)
  }

  // Compact lists keep high-degree nodes navigable without instantiating every link.
  function related(parent, label, edges, open) {
    if (!edges.length) return
    var box = el("disclosure", undefined, parent)
    el("disclosure-toggle", label + " (" + edges.length + ")", box)
    box.open = open
    var offset = 0

    // Continue through every incident relationship even beyond the graph display cap.
    function more() {
      var slice = edges.slice(offset, offset + 12)
      slice.forEach(function(edge) {
        var control = button(box, relationship(edge), function() {
          if (!model.links.has(edge.claim)) {
            source.selectedIndex = relation.selectedIndex = state.selectedIndex = 0
            model = ontologyIndex(all, members)
          }
          if (editor?.contains(control)) show("Evidence")
          select(edge.subject.id, edge.claim, true)
        }, "graph")
        control.className = "onto-related"
        control.title = edge.subject.domain + " / " + edge.subject.source + " · " + displayStatus(edge.state)
        el("small", displayStatus(edge.state) + (edge.violations ? " · ⚠ " + edge.violations : ""), control)
      })
      offset += slice.length
      if (offset < edges.length) {
        var next = button(box, "More relationships", function() {
          next.remove()
          more()
        }, "add")
      }
    }
    more()
  }

  // Every inspection rechecks the run, including source registration and page hashes.
  async function inspect(anchor) {
    var ticket = serial
    var task = ++inspection
    var node = model.nodes.get(selected)
    var edge = model.links.get(claimId)
    inspector.scrollTop = 0
    inspector.textContent = "Checking evidence…"
    try {
      var response = await request({ browse: "detail", id: anchor.claim })
      if (!active(ticket) || task !== inspection) return
      if (response.snapshot !== stamp) throw new Error("revision_conflict")
      inspector.replaceChildren()
      var heading = el("h3", undefined, inspector)
      // The selected node can be the target of an incoming cross-source assertion.
      var origin = edge ? edge.subject : node
      ontologyGlyph(heading, origin.kind, colors.get(origin.source))
      el("span", edge ? relationship(edge) : model.label(node), heading)
      var kind = typeNames[node.kind]
      if (members.has(selected)) kind = "Member"
      else if (node.kind === "entity" && model.parents.has(selected)) kind = "Instance"
      el("p", (edge ? "Relationship" : kind) + " · " + origin.domain + " / " + (origin.sourceLabel || origin.source), inspector).className = "muted"
      if (mergeButton) pickForMerge(inspector, edge || node, !!edge)
      if (!edge) {
        // Include filtered pages in the review because decisions apply to the entire group.
        if (wide && node.resolution) {
          var match = node.resolution
          var pages = new Set()
          all.forEach(function(link) {
            ;[link.subject, link.object].forEach(function(end) {
              if (end.resolution?.id === match.id) pages.add(end.sourceLabel || end.source)
            })
          })
          var identity = { id: match.id, name: node.value, pages: Array.from(pages).sort(), localId: node.localId || node.id }
          var status = match.decision === "auto" ? match.merged ? "Matched automatically" : "Possible match" :
            match.merged ? "Merged manually" : "Kept separate"
          el("p", status + " · " + identity.pages.join(", "), inspector)
          if (editing) {
            var actions = row(inspector)
            if (!match.merged) button(actions, "Merge entities", () => editRelationship("merge", null, false, null, identity), "add")
            if (match.decision !== "separate") button(actions, "Keep separate", () => editRelationship("separate", null, false, null, identity), "disconnect")
            if (match.decision !== "auto") button(actions, "Use automatic matching", () => editRelationship("auto", null, false, null, identity), "reset")
          }
        }
        var relations = Array.from(model.incident.get(selected))
        related(inspector, "Relationships", relations, true)
        el("p", "Select a relationship to inspect its evidence and history.", inspector).className = "muted"
        var names = relations.filter(e => e.predicate === "aliasOf" && ["documented", "manual"].includes(e.state)).map(e => e.subject.value)
        if (names.length && node.kind !== "alias") el("p", "Aliases · " + names.join(", "), inspector)
        if (relations.length !== 1) return
        el("h4", relationship(anchor), inspector)
      }
      var claim = response.claim
      if (mergeButton && !edge) pickForMerge(inspector, anchor, true)
      ;(claim.merges || []).forEach(function(batch) {
        el("p", "Merged from " + batch.runId + " · snapshot " + date(batch.generation) +
          " · originally " + batch.state + " · merged " + date(batch.recorded), inspector)
      })
      if (editing) {
        var edits = row(inspector)
        if (claim.state !== "suppressed") {
          if (claim.predicate === "declaredAs" && claim.object === "class") {
            button(edits, "Add subclass", () => editRelationship("add", claim, false, "Subclass"))
            button(edits, "Add instance", () => editRelationship("add", claim, false, "Instance"))
          } else if (!constraintNames.includes(claim.predicate)) {
            button(edits, "Add related", () => editRelationship("add", claim))
            if (claim.predicate !== "declaredAs" || claim.object === "entity") {
              button(edits, "Add alias", () => editRelationship("add", claim, true))
            }
            if (predicates.includes(claim.predicate) || claim.predicate === "declaredAs" && claim.object === "predicate") {
              button(edits, "Add constraint", () => editRelationship("add", claim, false, "Constraint"))
            }
          }
          button(edits, "Correct", () => editRelationship("correct", claim), "edit")
          button(edits, "Reject", () => editRelationship("reject", claim), "cross")
        }
        if (claim.state === "suppressed" || claim.original || claim.corrected) {
          button(edits, "Restore", () => editRelationship("restore", claim))
        }
      }
      var badge = el("span", displayStatus(claim.state), inspector)
      badge.className = "badge"
      badge.dataset.state = claim.state === "documented" ? "completed" : claim.state === "disputed" ? "failed" : "running"
      var reasons = {
        merged_evidence_unavailable: "The source no longer verifies this merged relationship. It cannot support a cited answer.",
        merged_conflict: "A merged relationship conflicts with another assertion in the same source.",
        contradiction: "The sources both affirm and deny this mapping.",
        competing_targets: "The evidence names competing targets for this relationship.",
        insufficient_evidence: "The evidence suggests a relationship but does not establish it.",
        hierarchy_cycle: "This parent link would create a cycle.",
        human_correction: "A human correction challenges this claim.",
        human_feedback: "A reviewer challenges this tentative relationship.",
        independent_target_required: "The target needs independent type evidence.",
        documented_denial: "A documented denial contradicts this proposal.",
        recheck_required: "The evidence needs a fresh check.",
        incomplete_run: "The investigation is incomplete.",
        cardinality_exceeded: "Documented targets exceed the declared maximum.",
        not_observed: "This relationship was no longer observed. Its earlier evidence is shown below."
      }
      if (claim.kind) el("p", human(claim.kind) + " · Confidence " + Math.round(claim.confidence * 100) + "%", inspector)
      if (claim.anchor) button(inspector, "Inspect source relationship", () => load(claim.anchor))
      if (claim.review) el("p", "Discovery feedback · " + human(claim.review), inspector)
      if (claim.reason) el("p", reasons[claim.reason] || human(claim.reason), inspector)
      if (claim.targetSource) el("p", "Target · " + claim.targetDomain + " / " + claim.targetSource, inspector)

      // Keep direct observations and opposing observations separate, with their origins.
      function citations(label, ids) {
        if (!ids?.length) return
        withIcon(el("h4", label, inspector), label === "Counterevidence" ? "warning" : "pages")
        ids.forEach(function(id) {
          var o = response.evidence.find(item => item.id === id)
          if (!o) return el("p", "Observation unavailable.", inspector)
          var card = el("div", undefined, inspector)
          card.className = "onto-citation"
          el("strong", o.staged ? stagedCitation(o) : o.page || o.source + " / " + o.tool, card)
          if (o.excerpt) el("pre", o.excerpt, card)
          if (o.witness) {
            el("strong", o.witness.staged ? stagedCitation(o.witness) : o.witness.page || o.witness.source + " / " + o.witness.tool, card)
            el("pre", o.witness.excerpt, card)
          }
          // Match each observation independently, including opposing and cross-source evidence.
          var cited = all.find(e => e.subject.source === o.source && e.subject.domain === o.domain &&
            e.subject.value === o.subject && e.predicate === o.predicate && String(e.object.value) === o.object &&
            e.object.source === (o.targetSource || o.source) && e.object.domain === (o.targetDomain || o.domain))
          var raw = o.subject + " " + ontologyRelation(o.predicate) + " " + o.object
          el("div", cited ? relationship(cited) : raw, card).title = raw
          var originLabel = o.page ? "Line " + o.line : o.lineage + (o.line ? " · Line " + o.line : "")
          el("small", originLabel + " · " + date(o.observed), card)
          if (o.imported) el("small", "Reviewed by " + o.imported.reviewer + " (self-reported)", card)
        })
      }
      if (claim.original) {
        var old = claim.original
        el("p", "Original · " + old.subject + " " + ontologyRelation(old.predicate) + " " + old.object + " · " + displayStatus(old.state), inspector)
      }
      citations(claim.original ? "Original evidence" : "Supporting evidence", claim.evidence)
      citations("Counterevidence", claim.counterevidence)
      response.links.forEach(function(link) {
        var path = link.document.slice(4)
        button(inspector, link.claim ? "Open summary" : "Open source", () => navigate("Pages", true, path), "pages").title = path
      })
      if (claim.violations?.length) {
        var issues = new Set(claim.violations.map(v => v.reason))
        var messages = { cardinality_exceeded: "Too many targets for one subject.",
          subject_type_missing: "Required subject class not established.", object_type_missing: "Required object class not established.",
          disjoint_classes: "The entry belongs to two classes that should share nothing." }
        issues.forEach(issue => el("p", messages[issue], inspector).className = "warning")
        var affected = new Set(claim.violations.map(v => v.id))
        related(inspector, "Constraint issues", all.filter(e => affected.has(e.claim)), true)
      }
      if (claim.predicate === "declaredAs" && claim.object === "predicate") {
        related(inspector, "Uses", all.filter(e => e.predicate === claim.subject && e.state !== "suppressed"), true)
      }
      var constraints = all.filter(e => e.predicate === "maxCardinality" && e.state !== "suppressed" && e.subject.value === claim.predicate &&
        e.subject.domain === claim.domain && e.subject.source === claim.source)
      related(inspector, "Cardinality constraints", constraints, true)
      related(inspector, "Class constraints", all.filter(e => ["domainClass", "rangeClass"].includes(e.predicate) &&
        e.state !== "suppressed" && e.subject.value === claim.predicate && e.subject.source === claim.source &&
        e.subject.domain === claim.domain), true)
      related(inspector, "Predicate rules", all.filter(e => ["inverseOf", "characteristic"].includes(e.predicate) && e.state !== "suppressed" &&
        [e.subject.value, e.object.value].includes(claim.predicate) && e.subject.source === claim.source && e.subject.domain === claim.domain), true)
      related(inspector, "Violating claims", all.filter(e => claim.counterclaims?.includes(e.claim)), true)
      related(inspector, "Dependencies", all.filter(e => claim.dependencies?.includes(e.claim)), false)
      withIcon(el("h4", "History", inspector), "clock")
      el("p", "Observed " + date(claim.observed), inspector).className = "muted"
      ;(response.history || []).forEach(function(event) {
        if (event.proposal) {
          el("p", "Approved suggestion · " + human(event.proposal.reason), inspector)
          related(inspector, "Proposal basis", all.filter(e => e.claim !== claim.id && event.proposal.basis.includes(e.claim)), false)
        }
        var value = event.value
        var text = value ? " · " + value.subject + " " + ontologyRelation(value.predicate) + " " + value.object : ""
        el("p", human(event.decision) + text + " · " + event.author + " (self-reported) · " +
          date(event.recorded) + " · " + event.note, inspector)
      })
      response.changes.forEach(function(change) {
        var title = (change.from ? displayStatus(change.from) + " → " : "") + displayStatus(change.state)
        var event = el("div", undefined, inspector)
        el("strong", title, event)
        el("small", date(change.recorded) + " · " + human(change.reason), event)
      })
      response.corrections.forEach(function(c) {
        var author = c.author + (c.authorBound ? "" : " (self-reported)")
        var reviewer = c.reviewer ? " by " + c.reviewer + (c.reviewerBound ? "" : " (self-reported)") : ""
        el("p", author + " proposed " + c.value + " · " + c.status + reviewer, inspector)
      })
      if (!time && claim.state !== "withdrawn" && (!wide || claim.runId && !claim.added && claim.reason !== "merged_evidence_unavailable")) {
        button(inspector, "Review in Discovery", () => navigate("Discovery", true, undefined, "history/" + (claim.runId || run.value.trim()) + "/" + claim.id), "open")
      }
      var details = el("disclosure", undefined, inspector)
      el("disclosure-toggle", "Technical details", details)
      structuredResult({ edge: anchor, claim: claim, evidence: response.evidence }, details)
    } catch (error) {
      if (active(ticket) && task === inspection) failed(error)
    }
  }

  // Changes of context discard old data immediately, before the next request.
  run.onchange = function() {
    time = undefined
    selected = undefined
    load()
  }
  generation.onchange = function() {
    time = Number(generation.value) || undefined
    load()
  }
  ;[source, relation, state, originFilter].filter(Boolean).forEach(function(control) {
    control.onchange = function() {
      if (mergeButton) closeEditor()
      search.value = ""
      filter()
    }
  })
  search.oninput = () => drawTree(false)
  loadRuns(route[0], route[1])
}

// Browse the classes, individuals and rules combined from every page and completed Discovery run.
function ontologyModelPanel(root, active) {
  var panel = el("disclosure", undefined, root)
  panel.classList.add("onto-model")
  var toggle = el("disclosure-toggle", "Consolidated model", panel)
  var figures = el("dl", undefined, panel)
  figures.className = "onto-figures"
  var qualityReport = el("div", undefined, panel)
  var tabs = row(panel)
  var controls = row(panel)
  var search = field(controls, "Find in model")
  search.type = "search"
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var list = el("div", undefined, panel)
  var actions = row(panel)
  var views = { classes: "Classes", concepts: "Concepts", taxonomy: "Taxonomy", instances: "Instances", relations: "Relations", axioms: "Rules", issues: "Issues", changes: "Changes" }
  var icons = { classes: "tree", concepts: "pages", taxonomy: "tree", instances: "pages", relations: "graph", axioms: "pages", issues: "search", changes: "clock" }
  var kinds = { oneOf: "allowed values", domainClass: "subject class", rangeClass: "object class", inverseOf: "inverse of",
    characteristic: "characteristic", disjointWith: "shares nothing with", maxCardinality: "maximum", expectedProperty: "usually has",
    notMapsTo: "does not map to" }
  var view = "classes"
  var filter
  var offset = 0
  var serial = 0
  var loaded = false
  var timer
  var size = 25

  Object.keys(views).forEach(function(name) {
    var tab = button(tabs, views[name], () => open(name), icons[name])
    tab.dataset.view = name
  })
  var download = button(actions, "Download Turtle", () => save("turtle"), "download")
  var json = button(actions, "Download JSON", () => save("json"), "download")

  // Start a new list. A class filter applies only to its instances.
  function open(name, only) {
    view = name
    filter = only
    offset = 0
    search.value = ""
    return load()
  }

  function mark() {
    Array.from(tabs.children).forEach(tab => tab.setAttribute("aria-pressed", String(tab.dataset.view === view)))
  }

  // Explain the known failures without exposing server details.
  function explain(error) {
    var messages = {
      v2_required: "Reindex this wiki in Maintenance, then choose Update from pages.",
      ontology_run_unavailable: "A selected run is unavailable. Review Ontology sources.",
      item_missing: "A later refresh changed this entry again. Choose a tab to continue."
    }
    return messages[error.message] || "The model could not be loaded. Choose a tab to retry."
  }

  // Describe one entry as text. Page content is never rendered as HTML.
  function describe(item) {
    if (view === "classes") return [item.label, studioCount(item.members, "instance") + " · " + studioCount(item.sources.length, "source")]
    if (view === "concepts") return [item.label, (item.definitions || [])[0] || studioCount(item.sources.length, "source")]
    if (view === "taxonomy") return [item.subject.label + " is a kind of " + item.object.label, item.basis || ""]
    if (view === "relations") return [item.subject.label + " " + ontologyRelation(item.predicate) + " " + item.object.label, item.sources.join(", ")]
    if (view === "axioms") {
      var value = Array.isArray(item.value) ? item.value.join(", ") : item.value
      return [(item.label || item.property || item.subject) + " · " + (kinds[item.kind] || item.kind), [item.label ? item.property : undefined, value].filter(v => v !== undefined).join(": ")]
    }
    if (view === "issues") return [human(item.kind), item.detail]
    if (view === "changes") return [human(item.change) + " · " + item.label, [item.from ? item.from + " → " + item.to : item.kind, item.page].filter(Boolean).join(" · ")]
    return [item.label + " · " + item.classes.map(c => c.label).join(", "), (item.definitions || [])[0] || item.sources.join(", ")]
  }

  // Ignore a response after navigation or a newer selection.
  async function load() {
    var ticket = ++serial
    mark()
    list.replaceChildren()
    status.textContent = "Loading model…"
    try {
      if (!loaded) {
        var summary = await knowledgeRead("model", {})
        if (ticket !== serial || !active()) return
        if (!summary.ok) throw new Error(summary.error)
        showFigures(summary)
        loaded = true
      }
      var params = { view: view, limit: size, offset: offset }
      if (search.value.trim()) params.search = search.value.trim()
      if (filter) params["class"] = filter.id
      var page = await knowledgeRead("model", params)
      if (ticket !== serial || !active()) return
      if (!page.ok) throw new Error(page.error)
      drawList(page)
    } catch (error) {
      if (ticket === serial && active()) status.textContent = explain(error)
    }
  }

  function showFigures(summary) {
    var quality = summary.quality
    figures.replaceChildren()
    qualityReport.replaceChildren()
    ;[["Domain classes", quality.classes], ["Instances", quality.instances], ["Semantic relations", quality.relations],
      ["Document links", quality.documentLinks], ["Rules", quality.axioms], ["Issues", quality.issues]].forEach(function(entry) {
      var box = el("div", undefined, figures)
      el("dt", entry[0], box)
      el("dd", entry[1].toLocaleString(), box)
    })
    var coverage = summary.coverage || {}
    var counts = [["pending", "pages awaiting fact extraction"], ["stalePages", "pages need reindexing"],
      ["declarationTruncated", "pages exceed declaration limits"], ["truncated", "pages exceed structural extraction limits"],
      ["invalid", "pages have invalid structured data"], ["unreadable", "pages could not be read"], ["unavailable", "page fact files need repair"],
      ["unsupportedDeclarations", "pages skipped by declaration extraction"]]
    var gaps = counts.filter(entry => coverage[entry[0]] > 0).map(entry => coverage[entry[0]] + " " + entry[1])
    if (coverage.trimmed) el("p", studioCount(coverage.trimmed, "page") + " with more mentions or links than shown. Statements are complete.", qualityReport).className = "muted"
    if (coverage.withheld) el("p", studioCount(coverage.withheld, "page") + " with folded or hidden sections, which are left out.", qualityReport).className = "muted"
    if (coverage.hidden) el("p", studioCount(coverage.hidden, "page") + " left out because of HTML markup.", qualityReport).className = "muted"
    if (summary.partial) el("p", gaps.length ? "Coverage is incomplete. " + gaps.join(" · ") : "Coverage is incomplete. Check linked sources.", qualityReport)
    var scope = summary.ontologySources
    if (scope) {
      el("p", [scope.pages ? "Wiki pages" : "Wiki pages excluded", scope.runs.length ? "Discovery runs " + scope.runs.join(", ") : "",
        scope.mergedRuns.length ? "Imports from " + scope.mergedRuns.join(", ") : "",
        scope.unavailableRuns.length ? "Unavailable runs " + scope.unavailableRuns.join(", ") : ""].filter(Boolean).join(" · "), qualityReport)
    }
    if (!quality.statements) return
    var details = el("disclosure", undefined, qualityReport)
    el("disclosure-toggle", "Statement quality", details)
    var statements = quality.statements
    var states = ["documented", "candidate", "manual", "disputed", "suppressed", "stale", "rejected"]
    var table = el("table", undefined, details)
    table.className = "onto-quality-table"
    var header = el("tr", undefined, el("thead", undefined, table))
    ;["State", "Domain statements", "Document references"].forEach(label => el("th", label, header))
    var body = el("tbody", undefined, table)
    states.forEach(function(state) {
      var line = el("tr", undefined, body)
      el("th", human(state), line).scope = "row"
      el("td", String(statements.domain[state] || 0), line)
      el("td", String(statements.document[state] || 0), line)
    })
    el("p", studioCount(statements.reviewedCorrections, "reviewed correction") + " · " +
      studioCount(statements.documentedQuestionPredicates, "documented statement") +
      " match supported question forms. Actual answers depend on identity, freshness and citations.", details)
    if (quality.identities) {
      el("p", [studioCount(quality.identities.unresolved, "unresolved identity"), studioCount(quality.identities.conflicting, "conflicting identity"),
        quality.noncontributingDocuments + " pages without domain classes or instances"].join(" · "), details)
    }
    if (summary.proofSample?.examined) {
      var sample = summary.proofSample
      el("p", "Cited proof on " + sample.cited + " of " + sample.examined + " sampled direct questions · " +
        sample.ambiguous + " ambiguous · " + sample.disputed + " disputed", details)
    }
    var reasons = { unresolvedEndpoint: "Unresolved endpoints", propertyFragment: "Property fragments", alreadyRepresented: "Already represented",
      retired: "Retired by review", invalidEndpointKind: "Incompatible endpoint kinds", excludedHierarchy: "Excluded hierarchy links",
      sameEndpoint: "Both ends refer to the same entry" }
    var omissions = Object.entries(quality.candidateOmissions || {})
    if (omissions.length) {
      el("h4", "Candidates omitted from the model", details)
      var items = el("ul", undefined, details)
      omissions.forEach(entry => el("li", (reasons[entry[0]] || human(entry[0])) + " · " + entry[1], items))
    }
  }

  function drawList(page) {
    status.textContent = page.total ? (offset + 1) + "–" + (offset + page.items.length) + " of " + page.total.toLocaleString() +
      (filter ? " in class " + filter.label : "") : search.value.trim() ? "No matches." : "Nothing here yet. Choose Update from pages to refresh."
    if (page.pending) status.textContent += " · " + studioCount(page.pending, "page") + " pending. Choose Update from pages to include pending evidence."
    if (view === "changes") showRefreshes(page)
    var entries = el("div", undefined, list)
    entries.className = "onto-model-list"
    page.items.forEach(function(item) {
      var text = describe(item)
      // A removed entry has nothing left to open.
      if (item.change === "removed") {
        var line = el("p", undefined, entries)
        el("strong", text[0], line)
        el("small", " " + text[1], line)
        return
      }
      var entry = el("button", undefined, entries)
      entry.type = "button"
      entry.className = "onto-related"
      ontologyGlyph(entry, ["classes", "concepts", "taxonomy"].includes(view) ? "type" : "entity", "var(--green)")
      el("strong", text[0], entry)
      el("small", [text[1], item.status].filter(Boolean).join(" · "), entry)
      entry.onclick = safely(() => inspect(item))
    })
    if (!offset && !page.more) return
    var pager = row(list)
    if (offset) button(pager, "Previous", () => turn(-size), "back")
    if (page.more) button(pager, "Next", () => turn(size), "open")
  }

  // Summarize the last refreshes above the entries they changed.
  function showRefreshes(page) {
    if (!page.total && !search.value.trim()) {
      status.textContent = page.since ? "No changes since " + new Date(page.since).toLocaleString() + "." : "Nothing recorded yet. Choose Update from pages."
    }
    if (offset) return
    page.refreshes.slice(0, 5).forEach(function(refresh) {
      var count = refresh.added + refresh.removed + refresh.retyped
      el("p", [new Date(refresh.at).toLocaleString(), refresh.added + " added, " + refresh.removed + " removed, " + refresh.retyped + " retyped",
        refresh.rulesChanged ? "Mini-A reads pages differently since this refresh" : "",
        refresh.listed < count ? "first " + refresh.listed + " listed" : ""].filter(Boolean).join(" · "), list).className = "muted"
    })
  }

  function turn(step) {
    offset = Math.max(0, offset + step)
    return load()
  }

  // Show the exact words that support an entry, with its nearest links.
  async function inspect(item) {
    var ticket = ++serial
    status.textContent = "Loading evidence…"
    try {
      var result = await knowledgeRead("model", { view: "detail", id: item.id })
      if (ticket !== serial || !active()) return
      if (!result.ok) throw new Error(result.error)
      list.replaceChildren()
      status.textContent = ""
      var tools = row(list)
      button(tools, "Back to list", () => load(), "back")
      if (result.kind === "classes") button(tools, "Show instances", () => open("instances", item), "pages")
      el("h4", describe(item)[0], list)
      if (result.item.authority === "primary") el("p", result.item.layer ? "Inherited from " + result.item.layer.name + " " + result.item.layer.version : "Part of the imported basis", list).className = "muted"
      if (result.item.exception) el("p", "Changed by " + result.item.exception.by + ". Inherited: " + result.item.exception.was, list).className = "muted"
      Object.entries(result.item.properties || {}).forEach(entry => el("p", human(entry[0]) + ": " + entry[1].join(" / "), list))
      result.issues.forEach(issue => el("p", human(issue.kind) + ": " + issue.detail, list))
      result.evidence.slice(0, 20).forEach(function(ref) {
        var citation = el("div", ref.quote || (ref.unavailable ? "Evidence unavailable" : "Discovery evidence"), list)
        citation.className = "onto-citation"
        el("small", (ref.page || ref.source) + (ref.line ? " · line " + ref.line : ""), citation)
      })
      if (!result.evidence.length) el("p", "Derived from other entries. It has no direct quotation.", list)
      if (["classes", "concepts", "instances"].includes(result.kind)) connector(item)
      if (result.relations.length) el("h4", "Links", list)
      result.relations.slice(0, 20).forEach(link =>
        el("p", link.subject.label + " " + ontologyRelation(link.predicate) + " " + link.object.label + " · " + link.status, list))
    } catch (error) {
      if (ticket === serial && active()) status.textContent = explain(error)
    }
  }

  // Find the shortest route to another entry. Several matches ask for a choice instead of a guess.
  function connector(item) {
    var box = disclosure(list, "Connect to another entry")
    var controls = row(box)
    var target = field(controls, "Exact name")
    var find = button(controls, "Find connection", () => search({ to: target.value.trim() }), "graph")
    var answer = el("div", undefined, box)
    answer.setAttribute("role", "status")

    async function search(goal) {
      if (find.disabled) return
      if (goal.to === "") {
        answer.textContent = "Enter the name of another entry."
        target.focus()
        return
      }
      find.disabled = true
      answer.textContent = "Looking for a connection…"
      try {
        var result = await knowledgeRead("explore", Object.assign({ operation: "path", id: item.id }, goal))
        if (!box.isConnected || !active()) return
        if (!result.ok) throw new Error(result.error)
        show(result)
      } catch (error) {
        if (box.isConnected && active()) answer.textContent = error.message === "same_entry" ? "Choose a different entry." : "The search failed. Try again."
      } finally {
        find.disabled = false
      }
    }

    function show(result) {
      answer.replaceChildren()
      if (result.status === "found") {
        result.steps.forEach(step => el("p", step.subject.label + " " + ontologyRelation(step.predicate) + " " + step.object.label + " · " +
          [step.status, step.page].filter(Boolean).join(" · "), answer))
        if (result.weak) el("p", "This route uses unverified links or shared pages.", answer).className = "muted"
        if (!result.sameDirection) el("p", "The links do not all point the same way, so the two may only share something.", answer).className = "muted"
      } else if (result.status === "ambiguous") {
        el("p", studioCount(result.total, "entry", "entries") + " match. Choose one.", answer)
        var choices = row(answer)
        result.matches.forEach(match => button(choices, [match.label, (match.classes || [match.kind]).join(", "), match.owner || match.page].filter(Boolean).join(" · "),
          () => search({ toId: match.id })))
      } else if (result.matches) {
        el("p", "No entry has that exact name." + (result.similar?.length ? " Similar: " + result.similar.join(", ") : ""), answer)
      } else el("p", "No connection within four links.", answer)
    }
  }

  // Export the whole model, not the filtered list.
  async function save(format) {
    download.disabled = json.disabled = true
    status.textContent = "Preparing download…"
    try {
      var result = await knowledgeRead("export", { format: format })
      if (!active()) return
      if (!result.ok) throw new Error(result.error)
      var data = typeof result.data === "string" ? result.data : JSON.stringify(result.data, null, 2)
      var url = URL.createObjectURL(new Blob([data], { type: format === "turtle" ? "text/turtle" : "application/json" }))
      var link = el("a", undefined, actions)
      link.href = url
      link.download = "ontology." + (format === "turtle" ? "ttl" : "json")
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      status.textContent = "Download ready."
    } catch (error) {
      if (active()) status.textContent = explain(error)
    } finally {
      download.disabled = json.disabled = false
    }
  }

  search.oninput = function() {
    clearTimeout(timer)
    timer = setTimeout(function() {
      offset = 0
      if (active()) load()
    }, 250)
  }

  // Building the model reads many pages, so wait until the user opens the panel.
  toggle.addEventListener("click", function() {
    if (panel.open && !loaded) load()
  })

  // Discard the previous snapshot on refresh or after changing the wiki.
  return function() {
    clearTimeout(timer)
    serial++
    loaded = false
    offset = 0
    figures.replaceChildren()
    list.replaceChildren()
    if (panel.open) load()
  }
}

// Review shared class names. Every import is previewed first and can be undone.
function ontologyVocabularyPanel(root, active, reload, wiki) {
  var panel = el("disclosure", undefined, root)
  panel.classList.add("onto-vocabulary")
  var toggle = el("disclosure-toggle", "Class vocabulary", panel)
  el("p", "Give the wiki one name for each kind of thing, with a definition, a parent and the other labels that mean the same. Pages stay unchanged.", panel)
  var summary = el("p", "", panel)
  var starts = row(panel)
  var suggest = wiki.ontologyAdvisor ? button(starts, "Suggest classes", () => draft(), "graph") : undefined
  var edit = button(starts, "Edit current", () => fill(state.content), "edit")
  var upload = button(starts, "Open file", () => picker.click(), "upload")
  var undo = button(starts, "Undo last import", () => revert(), "back")
  var picker = el("input", undefined, panel)
  picker.type = "file"
  picker.accept = ".yaml,.yml,.json,.ttl"
  picker.hidden = true
  var label = el("label", "Classes (YAML, JSON or Turtle)", panel)
  var content = el("textarea", undefined, label)
  content.rows = 10
  content.spellcheck = false
  content.placeholder = "classes:\n  - name: Service\n    definition: A program that answers requests.\n    parent: Component\n    labels: [web service, daemon]"
  var options = row(panel)
  var mode = field(options, "Import", ["Add to current", "Replace current"], "Add to current")
  var check = button(options, "Preview import", () => preview(), "search")
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var review = el("div", undefined, panel)
  var state
  var busy = false
  var messages = {
    invalid_vocabulary: "This is not a class list. Use YAML or JSON with classes, or Turtle.",
    invalid_turtle: "The Turtle could not be read. Check its prefixes and punctuation.",
    vocabulary_empty: "No classes were found.",
    vocabulary_limit: "The vocabulary is too large. Import up to 500 classes and 1 MB of text.",
    revision_conflict: "The vocabulary changed. Preview it again.",
    nothing_to_import: "These classes are already in the vocabulary.",
    invalid_attribution: "Enter a reviewer and a reason.",
    pending_writes: "Finish pending wiki writes before trying again.",
    v2_required: "Reindex this wiki in Maintenance first.",
    advisor_no_evidence: "There are no classes yet. Choose Update from pages first.",
    advisor_model_required: "Configure OAF_MODEL on the Studio host.",
    advisor_invalid_response: "The model returned an unusable reply. Try again.",
    advisor_deadline: "The model took too long. Try again with fewer calls.",
    advisor_stale: "The wiki changed during the request. Try again."
  }

  // Keep the entered text stable while a request is in flight.
  function setBusy(value) {
    busy = value
    review.inert = value
    ;[suggest, upload, content, mode, check].filter(Boolean).forEach(node => node.disabled = value || !state)
    edit.disabled = value || !state?.content
    undo.disabled = value || !state?.versions.some(v => !v.undone)
  }

  function fill(text) {
    content.value = text
    changed()
    content.focus()
  }

  // A preview describes one exact text. Drop it as soon as the text or the mode changes.
  function changed() {
    review.replaceChildren()
    status.textContent = ""
  }

  // Run one request, keep the entered text on failure and ignore a reply after navigation.
  async function request(message, work) {
    if (busy || !active()) return
    setBusy(true)
    status.textContent = message
    try {
      await work()
    } catch (error) {
      if (active()) status.textContent = messages[error.message] || "The request failed. Check the wiki index and try again."
    } finally {
      if (active()) setBusy(false)
    }
  }

  function accept(result) {
    if (!result.ok) throw new Error(result.error)
    return result
  }

  async function refresh() {
    var result = accept(await knowledgeRead("vocabulary", {}))
    if (!active()) return
    state = result
    var latest = state.versions.find(v => !v.undone)
    summary.textContent = latest ? studioCount(state.classes.length, "reviewed class", "reviewed classes") + " · saved by " + latest.author + " · " + latest.note :
      "No reviewed vocabulary."
  }

  toggle.addEventListener("click", function() {
    if (!panel.open || busy || state) return
    request("Loading vocabulary…", async function() {
      await refresh()
      if (active()) status.textContent = ""
    })
  })

  picker.onchange = async function() {
    var file = picker.files[0]
    picker.value = ""
    if (!file) return
    if (file.size > 4194304) {
      status.textContent = messages.vocabulary_limit
      return
    }
    var text = await file.text()
    if (active() && !busy) fill(text)
  }
  content.oninput = changed
  mode.onchange = changed

  // The reply is only text in the editor. Nothing is saved until the person imports it.
  async function draft() {
    if (!await askConfirmation("Send class names, example entries and definitions from " + wiki.name + " to the main model in up to 4 calls? Charges may apply." +
      (content.value.trim() ? " The suggestion replaces the text in the editor." : ""))) return
    request("Suggesting classes…", async function() {
      var result = accept(await StudioApi.wiki("knowledge/induce", "POST", { params: { maxCalls: 4 }, confirm: true }))
      if (!active()) return
      content.value = result.content
      changed()
      status.textContent = [studioCount(result.classes.length, "suggested class", "suggested classes"),
        result.omitted ? studioCount(result.omitted, "label") + " not sent" : "", studioCount(result.uncoveredTotal, "label") + " not covered"]
        .filter(Boolean).join(" · ") + ". Edit the text, then preview it."
    })
  }

  function parameters() {
    return { content: content.value, mode: mode.value === "Replace current" ? "replace" : "merge" }
  }

  function preview() {
    if (!content.value.trim()) {
      status.textContent = "Enter classes or open a file first."
      return
    }
    review.replaceChildren()
    return request("Checking classes…", async function() {
      var params = parameters()
      var result = accept(await knowledgeRead("importPreview", params))
      if (!active()) return
      status.textContent = ""
      show(result, params)
    })
  }

  // Show what changes in the vocabulary and in the model, with every skipped row.
  function show(result, params) {
    var effect = result.effect
    var changes = result.changes
    el("h4", "Preview", review)
    el("p", [changes.added.length + " added", changes.changed.length + " changed", changes.removed.length + " removed",
      "Model classes " + effect.classes.join(" → "), "Entries " + effect.entries.join(" → ")].join(" · "), review)
    if (changes.removed.length) el("p", "Removed: " + changes.removed.join(", "), review)
    if (result.partial) el("p", "Some pages are pending or incomplete, so these counts can change.", review).className = "muted"
    var members = new Map(effect.members.map(item => [item.name, item.entries]))
    var list = el("div", undefined, review)
    list.className = "onto-vocabulary-list"
    result.classes.forEach(function(item) {
      var card = el("div", undefined, list)
      el("strong", item.name, card)
      if (item.definition) el("p", item.definition, card)
      el("small", [studioCount(members.get(item.name) || 0, "entry", "entries"), item.parents.length ? "kind of " + item.parents.join(", ") : "",
        item.labels.length ? "also " + item.labels.join(", ") : ""].filter(Boolean).join(" · "), card)
    })
    if (result.issues.length) {
      var skipped = disclosure(review, studioCount(result.issues.length, "skipped item"))
      var rows = el("ul", undefined, skipped)
      result.issues.forEach(issue => el("li", human(issue.kind) + ": " + issue.detail, rows))
    }
    if (effect.uncoveredTotal) {
      var left = disclosure(review, studioCount(effect.uncoveredTotal, "class", "classes") + " not covered")
      el("p", effect.uncovered.join(", ") + (effect.uncoveredTotal > effect.uncovered.length ? "…" : ""), left)
    }
    if (!changes.added.length && !changes.changed.length && !changes.removed.length) {
      el("p", messages.nothing_to_import, review)
      return
    }
    var attribution = row(review)
    var author = field(attribution, "Reviewer (self-reported)")
    var note = field(attribution, "Reason")
    author.maxLength = 80
    note.maxLength = 500
    button(attribution, "Import classes", function() {
      if (!author.value.trim() || !note.value.trim()) {
        status.textContent = messages.invalid_attribution
        ;(author.value.trim() ? note : author).focus()
        return
      }
      return request("Importing classes…", async function() {
        accept(await StudioApi.wiki("knowledge/importApply", "POST", { confirm: true,
          params: Object.assign({ token: result.token, author: author.value.trim(), note: note.value.trim() }, params) }))
        if (!active()) return
        await finish("Vocabulary saved.")
      })
    }, "save")
  }

  async function finish(message) {
    await refresh()
    if (!active()) return
    review.replaceChildren()
    status.textContent = message
    reload()
  }

  async function revert() {
    var latest = state.versions.find(v => !v.undone)
    if (!latest || !await askConfirmation("Undo the import by " + latest.author + " (" + latest.note + ")?")) return
    request("Undoing import…", async function() {
      accept(await StudioApi.wiki("knowledge/importUndo", "POST", { confirm: true, params: { id: latest.id, revision: state.revision } }))
      if (!active()) return
      await finish("Import undone.")
    })
  }

  setBusy(false)
}

// Import whole ontology files. Each file is one import with its own preview and undo.
function ontologyImportPanel(root, active, reload) {
  var panel = el("disclosure", undefined, root)
  panel.classList.add("onto-import")
  var toggle = el("disclosure-toggle", "Import ontology", panel)
  el("p", "Add the entries, relationships and rules of another ontology. Use a file from Export, or Turtle with OWL or SKOS. " +
    "Pages stay unchanged, and answers never cite an import as proof.", panel)
  var saved = el("div", undefined, panel)
  saved.className = "onto-vocabulary-list"
  var actions = row(panel)
  var open = button(actions, "Open ontology file", () => picker.click(), "upload")
  var picker = el("input", undefined, panel)
  picker.type = "file"
  picker.accept = ".ttl,.json"
  picker.hidden = true
  picker.setAttribute("aria-label", "Ontology file")
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var review = el("div", undefined, panel)
  var state
  var busy = false
  var messages = {
    invalid_ontology_import: "This is not an exported ontology. Use JSON from Export, or Turtle.",
    invalid_turtle: "The Turtle could not be read. Check its prefixes and punctuation.",
    ontology_import_empty: "No classes or entries were found.",
    ontology_import_limit: "The file is too large. Import up to 16 MB, 2,000 classes and 20,000 entries.",
    payload_limit: "The file is too large. Import up to 16 MB, 2,000 classes and 20,000 entries.",
    nothing_to_import: "The ontology already contains everything in this file.",
    too_many_imports: "This wiki has 10 imports. Undo one first.",
    primary_import_exists: "Another file is already the basis. Undo that import first.",
    revision_conflict: "The ontology changed. Open the file again to preview it.",
    invalid_attribution: "Enter a reviewer and a name or reason.",
    pending_writes: "Finish pending wiki writes before trying again.",
    v2_required: "Reindex this wiki in Maintenance first."
  }

  function describe(counts) {
    return [studioCount(counts.classes, "class", "classes"), studioCount(counts.entries, "entry", "entries"),
      studioCount(counts.relations, "relationship"), studioCount(counts.rules, "rule")].join(" · ")
  }

  // Keep the review stable while a request is in flight.
  function setBusy(value) {
    busy = value
    review.inert = value
    saved.inert = value
    open.disabled = value || !state
  }

  // Run one request, keep the review on failure and ignore a reply after navigation.
  async function request(message, work) {
    if (busy || !active()) return
    setBusy(true)
    status.textContent = message
    try {
      await work()
    } catch (error) {
      if (active()) status.textContent = messages[error.message] || messages[error.code] || "The request failed. Check the wiki index and try again."
    } finally {
      if (active()) setBusy(false)
    }
  }

  function accept(result) {
    if (!result.ok) throw new Error(result.error)
    return result
  }

  // List the current imports. Each can be undone without touching the others.
  async function refresh() {
    var result = accept(await knowledgeRead("vocabulary", {}))
    if (!active()) return
    state = result
    saved.replaceChildren()
    state.imports.filter(item => !item.undone).forEach(function(item) {
      var card = el("div", undefined, saved)
      el("strong", item.note, card)
      if (item.authority === "primary") el("p", "Basis of this ontology", card)
      el("p", describe(item.counts), card)
      el("small", item.author + " · " + new Date(item.recorded).toLocaleDateString(), card)
      button(row(card), "Undo import", () => revert(item), "back")
    })
  }

  toggle.addEventListener("click", function() {
    if (!panel.open || busy || state) return
    request("Loading imports…", async function() {
      await refresh()
      if (active()) status.textContent = saved.childElementCount ? "" : "No imported ontologies."
    })
  })

  picker.onchange = async function() {
    var file = picker.files[0]
    picker.value = ""
    if (!file || !active()) return
    review.replaceChildren()
    if (file.size > 33554432) {
      status.textContent = messages.ontology_import_limit
      return
    }
    request("Checking " + file.name + "…", async function() {
      var params = { scope: "model", content: await file.text() }
      var result = accept(await knowledgeRead("importPreview", params))
      if (!active()) return
      status.textContent = ""
      show(result, params, file.name)
    })
  }

  // Preview the same file again with the other choice. A refused choice keeps the review as it was.
  async function change(use, params, name, attribution) {
    var primary = use.selectedIndex === 1
    var next = { scope: "model", content: params.content }
    if (primary) next.authority = "primary"
    var done = false
    await request("Updating the preview…", async function() {
      var result = accept(await knowledgeRead("importPreview", next))
      if (!active()) return
      done = true
      status.textContent = ""
      review.replaceChildren()
      show(result, next, name, attribution())
    })
    if (!active()) return
    if (!done) use.selectedIndex = primary ? 0 : 1
    review.querySelector("select").focus()
  }

  // Show what the file adds, what it joins and everything that was left out.
  function show(result, params, name, entered) {
    var effect = result.effect
    var primary = params.authority === "primary"
    var author
    var note
    el("h4", "Preview · " + name, review)
    var use = field(row(review), "How to use this file", ["Add to this ontology", "Use as the basis"], primary ? "Use as the basis" : "Add to this ontology")
    use.onchange = () => change(use, params, name, () => author ? { author: author.value, note: note.value } : entered)
    el("p", primary ? "Pages fit into this file: they join its entries and use its class names. Manual edits and the class vocabulary still come first." :
      "The file adds to what your pages already say. It never changes how they are read.", review).className = "muted"
    el("p", "In the file: " + describe(result.found), review)
    if (result.replaces) el("p", "This file is already imported" + (primary ? "" : " as the basis") + ". Saving replaces that import.", review)
    if (result.ownEntries) el("p", studioCount(result.ownEntries, "item") + " came from this wiki. As the basis, they count as reviewed even if nobody checked them.", review)
    if (result.empty) el("p", messages.nothing_to_import, review)
    else {
      el("p", "New here: " + describe(result.counts), review)
      el("p", ["Classes " + effect.before[0] + " → " + effect.after[0], "Entries " + effect.before[1] + " → " + effect.after[1],
        "Relationships " + effect.before[2] + " → " + effect.after[2], effect.newIssues ? studioCount(effect.newIssues, "new issue") : ""].filter(Boolean).join(" · "), review)
      list(studioCount(effect.total, "change"), effect.changes.map(c => human(c.change) + " " + c.kind + ": " + c.label), effect.total)
      list("Joined with " + studioCount(effect.joinedTotal, "existing entry", "existing entries"), effect.joined, effect.joinedTotal)
      if (primary) {
        list(studioCount(effect.conflictsTotal, "difference") + " from your pages", effect.conflicts.map(c => c.detail), effect.conflictsTotal)
        list(studioCount(effect.folded.length, "page label") + " renamed", effect.folded.map(f => f.label + " → " + f.class), effect.folded.length)
        list(studioCount(effect.overruled.length, "statement") + " overruled by your edits", effect.overruled, effect.overruled.length)
      }
      list(studioCount(result.counts.rules, "rule"), effect.rules.map(r => r.subject + " · " + human(r.kind) + " · " + r.value), result.counts.rules)
      if (effect.skipped) el("p", studioCount(effect.skipped, "link") + " left out because an entry is missing here.", review).className = "muted"
    }
    list(studioCount(result.issues.length, "skipped item"), result.issues.map(issue => human(issue.kind) + ": " + issue.detail), result.issues.length)
    if (result.ignored) el("p", studioCount(result.ignored, "statement") + " with no place in this ontology left out.", review).className = "muted"
    if (result.partial) el("p", "Some pages are pending or incomplete, so these counts can change.", review).className = "muted"
    if (result.empty) return
    var attribution = row(review)
    author = field(attribution, "Reviewer (self-reported)", undefined, entered && entered.author)
    note = field(attribution, "Name or reason", undefined, entered && entered.note)
    author.maxLength = 80
    note.maxLength = 500
    button(attribution, "Save import", function() {
      if (!author.value.trim() || !note.value.trim()) {
        status.textContent = messages.invalid_attribution
        ;(author.value.trim() ? note : author).focus()
        return
      }
      return request("Importing ontology…", async function() {
        accept(await StudioApi.wiki("knowledge/importApply", "POST", { confirm: true,
          params: Object.assign({ token: result.token, author: author.value.trim(), note: note.value.trim() }, params) }))
        if (active()) await finish("Ontology imported.")
      })
    }, "save")
  }

  function list(label, rows, total) {
    if (!rows.length) return
    var items = el("ul", undefined, disclosure(review, label))
    rows.forEach(text => el("li", text, items))
    if (total > rows.length) el("li", "… and " + (total - rows.length) + " more", items)
  }

  async function finish(message) {
    await refresh()
    if (!active()) return
    review.replaceChildren()
    status.textContent = message
    reload()
  }

  async function revert(item) {
    if (!await askConfirmation("Remove everything that \"" + item.note + "\" added (" + describe(item.counts) + ")? Import the file again to restore it.")) return
    request("Undoing import…", async function() {
      accept(await StudioApi.wiki("knowledge/importUndo", "POST", { confirm: true, params: { scope: "model", id: item.id, revision: state.importRevision } }))
      if (active()) await finish("Import undone.")
    })
  }

  setBusy(false)
}

// Edit the source selection without changing the saved Wiki-wide view until Save succeeds.
function ontologySourcePicker(root, active, reload) {
  var panel = el("disclosure", undefined, root)
  panel.classList.add("onto-source-picker")
  var toggle = el("disclosure-toggle", "Ontology sources", panel)
  el("p", "Wiki-wide Ontology and the wiki MCP use this selection. Discovery runs require a public profile accessible to both.", panel)
  var inputs = el("fieldset", undefined, panel)
  el("legend", "Include evidence from", inputs)
  var pages = option(inputs, "Wiki pages")
  var runs = el("div", undefined, inputs)
  var actions = row(panel)
  var preview = button(actions, "Preview sources", () => submit(false), "search")
  var save = button(actions, "Save sources", () => submit(true), "save")
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var revision
  var busy = false

  // Keep each checkbox associated with its visible source name.
  function option(parent, name) {
    var label = el("label", undefined, parent)
    label.className = "check-field"
    var input = el("input", undefined, label)
    input.type = "checkbox"
    label.append(document.createTextNode(name))
    return input
  }

  // Load the run catalog only when the user opens the editor.
  toggle.addEventListener("click", async function() {
    if (!panel.open || busy || revision) return
    setBusy(true)
    status.textContent = "Loading sources…"
    try {
      var result = await knowledgeRead("sources", {})
      if (!active()) return
      if (!result.ok) throw new Error(result.error)
      revision = result.revision
      pages.checked = result.selection.pages
      runs.replaceChildren()
      var available = new Set(result.runs.map(item => item.runId))
      var ids = new Set([...available, ...result.selection.runs])
      ids.forEach(function(id) {
        var input = option(runs, available.has(id) ? id : id + " (unavailable)")
        input.value = id
        input.checked = result.selection.runs.includes(id)
      })
      status.textContent = result.discoveryAvailable ?
        (ids.size ? "" : "There are no saved Discovery runs.") : "No public Discovery profile is available to this wiki."
    } catch (error) {
      if (active()) status.textContent = "Sources could not be loaded. Reopen Ontology sources to retry."
    } finally {
      setBusy(false)
    }
  })

  // Keep the draft stable while preview or save is in flight.
  function setBusy(value) {
    busy = value
    inputs.disabled = preview.disabled = save.disabled = busy || !revision
  }

  inputs.onchange = function() {
    status.textContent = "Selection has unsaved changes."
  }
  setBusy(false)

  // Show evidence counts and availability before the user commits a selection.
  async function submit(write) {
    if (busy || !revision || !active()) return
    var selected = Array.from(runs.querySelectorAll("input:checked"), input => input.value)
    if (selected.length > 8 || (!pages.checked && !selected.length)) {
      status.textContent = "Choose at least one source and up to eight Discovery runs."
      return
    }
    var params = { pages: pages.checked, runs: selected }
    if (write) params.revision = revision
    setBusy(true)
    status.textContent = write ? "Saving sources…" : "Checking sources…"
    try {
      var result = write ? await StudioApi.wiki("knowledge/saveSources", "POST", { params: params, confirm: true }) :
        await knowledgeRead("previewSources", params)
      if (!active()) return
      if (!result.ok) throw new Error(result.error)
      if (write) {
        revision = result.revision
        status.textContent = "Sources saved."
        await reload()
        return
      }
      var counts = [studioCount(result.claims, "relationship") + " · " + result.disputed + " disputed"]
      if (params.pages) counts.push("Wiki pages · " + studioCount(result.pageClaims, "relationship") + ", " + studioCount(result.pagePending, "page") + " pending")
      result.runs.forEach(function(run) {
        counts.push(run.runId + (run.available ? " · " + studioCount(run.claims, "relationship") + ", " +
          run.documented + " documented, " + run.stale + " stale" : " · unavailable"))
      })
      status.textContent = counts.join(" · ")
    } catch (error) {
      if (!active()) return
      var messages = {
        revision_conflict: "The saved selection changed. Reopen Ontology to load the latest selection.",
        ontology_run_unavailable: "A selected run is unavailable. Preview the sources and remove unavailable runs.",
        v2_required: "Reindex this wiki in Maintenance before selecting ontology sources.",
        pending_writes: "Finish pending wiki writes before trying again."
      }
      status.textContent = messages[error.message] || "Could not check or save sources. Check the wiki index and Discovery access."
    } finally {
      setBusy(false)
    }
  }
}


// Measure with the Studio font even when a narrow layout has the graph hidden.
// Prefer breaks at qualifiers and word boundaries, falling back to character wraps.
function ontologyTextLayout(svg, portrait) {
  var pen = document.createElement("canvas").getContext("2d")
  var family = getComputedStyle(svg).fontFamily
  var limit = portrait ? 94 : 150

  function lines(text, size, weight) {
    pen.font = weight + " " + size + "px " + family
    var rows = []
    while (text.length) {
      var end = text.length
      if (pen.measureText(text).width > limit) {
        end = 1
        while (end < text.length && pen.measureText(text.slice(0, end + 1)).width <= limit) end++
        var boundary = text.slice(0, end).match(/^.*[._-]/)
        if (boundary) end = boundary[0].length
      }
      var row = text.slice(0, end)
      rows.push({ text: row, width: Math.ceil(pen.measureText(row).width) })
      text = text.slice(end)
    }
    return rows
  }

  // Include source labels in the bounds so distinct origins remain legible.
  return function(name, source) {
    var names = lines(name, portrait ? 14 : 12, 600)
    var origins = lines(source, portrait ? 13 : 11, 400)
    var rows = names.concat(origins)
    var w = Math.max(68, Math.ceil(Math.max(...rows.map(r => r.width)) / 2) + 22)
    var h = 22 + (rows.length - 2) * 8
    return { names, origins, w, h }
  }
}

// A deterministic radial neighbourhood keeps direction and parallel claims legible.
function ontologyDiagram(parent, model, centre, edges, colors, active, select, portrait) {
  var markerPrefix = parent.closest(".onto-editor") ? "advisor-arrow-" : "onto-arrow-"
  var svg = ontologySvg(parent, "svg", { role: "group", "aria-label": "Semantic relationships" })
  var defs = ontologySvg(svg, "defs", {})
  var layer = ontologySvg(svg, "g", {})
  var positions = new Map()
  var lanes = new Map()
  var scale = 1
  var x = 0
  var y = 0
  var drag
  var moved
  var paths = []
  var boxes = []
  edges.forEach(function(e) {
    var other = e.subject.id === centre ? e.object.id : e.subject.id
    if (!lanes.has(other)) lanes.set(other, [])
    lanes.get(other).push(e)
  })
  var keys = Array.from(lanes.keys()).filter(id => id !== centre)
  // Lay out only the visible neighbourhood and use its actual label sizes for arrow clipping.
  var measure = ontologyTextLayout(svg, portrait)
  var extraWidth = 0
  var extraHeight = 0
  ;[centre, ...keys].forEach(function(id) {
    var node = model.nodes.get(id)
    var box = measure(model.label(node), node.sourceLabel || node.source)
    extraWidth = Math.max(extraWidth, box.w - 68)
    extraHeight = Math.max(extraHeight, box.h - 22)
    positions.set(id, { x: 0, y: 0, ...box })
  })

  // Use labelled rows on phones and for large expansions so rays never hide behind inner nodes.
  keys.sort((a, b) => lanes.get(b).length - lanes.get(a).length)
  var columns = portrait || keys.length > 8 || keys.filter(id => lanes.get(id).length > 1).length > 1
  var width = (portrait ? 458 : columns ? 790 : 704) + extraWidth * (portrait ? 4 : 6)
  var height = (portrait ? 610 : 496) + extraHeight * 6
  svg.setAttribute("viewBox", [-width / 2, -height / 2, width, height].join(" "))
  var count = portrait ? keys.length : Math.ceil(keys.length / 2)
  keys.forEach(function(id, i) {
    var pos = positions.get(id)
    if (columns) {
      var index = i % count
      pos.x = (i < count ? 1 : -1) * (302 + extraWidth * 2)
      pos.y = (index - (count - 1) / 2) * (78 + extraHeight * 2)
    } else {
      var angle = 2 * Math.PI * i / keys.length - (keys.length === 2 && lanes.get(keys[0]).length === 1 ? 0 : Math.PI / 2)
      pos.x = Math.cos(angle) * (272 + extraWidth * 2)
      pos.y = Math.sin(angle) * (197 + extraHeight * 2)
    }
  })

  // Provide a label, focus and keyboard activation for each graph target.
  function target(label, type, fn) {
    var group = ontologySvg(layer, "g", { class: type, role: "button", tabindex: 0, "aria-label": label })
    ontologySvg(group, "title", {}, label)
    group.onclick = function() {
      if (!moved) fn()
    }
    group.onkeydown = function(event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault()
        fn()
      }
    }
    return group
  }

  // Clip arrows at the node border, retaining the actual subject and object.
  function end(a, b) {
    var dx = b.x - a.x
    var dy = b.y - a.y
    var t = Math.min((a.w + 3) / Math.abs(dx), (a.h + 3) / Math.abs(dy), 0.95)
    return { x: a.x + dx * t, y: a.y + dy * t }
  }

  edges.forEach(function(edge, index) {
    var label = ontologyRelation(edge.predicate)
    var node = edge.subject.id === centre ? edge.object.id : edge.subject.id
    var lane = lanes.get(node)
    var bend = (lane.indexOf(edge) - (lane.length - 1) / 2) * 158
    var group = target(model.label(edge.subject) + " " + label + " " + model.label(edge.object) + " · " + edge.state,
      "onto-edge", () => select(centre, edge.claim))
    group.dataset.state = edge.state
    group.dataset.kind = ["type", "subClassOf"].includes(edge.predicate) ? "hierarchy" : edge.predicate
    group.setAttribute("aria-pressed", String(edge.claim === active))
    var marker = ontologySvg(defs, "marker", { id: markerPrefix + index, viewBox: "0 0 10 10",
      refX: 9, refY: 5, orient: "auto", markerWidth: 6, markerHeight: 6 })
    ontologySvg(marker, "path", { d: "M0 0L10 5 0 10Z", fill: "context-stroke" })
    var path = ontologySvg(group, "path", { "marker-end": "url(#" + markerPrefix + index + ")" })
    var tag = ontologySvg(group, "g", {})
    var caption = label.length > 18 ? label.slice(0, 17) + "…" : label
    var labelWidth = caption.length * (portrait ? 7 : 6.2) + 14
    ontologySvg(tag, "rect", { x: -labelWidth / 2, y: -11, width: labelWidth, height: 22, rx: 5 })
    ontologySvg(tag, "text", { "text-anchor": "middle", y: 4 }, caption)

    // Separate opposing arrows and give self-references a selectable loop.
    paths.push(function() {
      var a = positions.get(edge.subject.id)
      var b = positions.get(edge.object.id)
      var point = positions.get(node)
      var hub = positions.get(centre)
      var dx = point.x - hub.x
      var dy = point.y - hub.y
      var length = Math.hypot(dx, dy) || 1
      var mid = { x: (a.x + b.x) / 2 - bend * dy / length, y: (a.y + b.y) / 2 + bend * dx / length }
      var from = end(a, mid)
      var to = end(b, mid)
      var d = "M" + from.x + " " + from.y + "Q" + mid.x + " " + mid.y + " " + to.x + " " + to.y
      var tx = (from.x + to.x + 2 * mid.x) / 4
      var ty = (from.y + to.y + 2 * mid.y) / 4
      if (columns && a !== b) {
        var side = point.x >= hub.x ? 1 : -1
        var shift = (lane.indexOf(edge) - (lane.length - 1) / 2) * 30
        var start = end(hub, { x: hub.x + side * (hub.w + 17), y: point.y + shift })
        var stop = { x: point.x - side * (point.w + 2), y: point.y + shift * 0.6 }
        tx = point.x - side * (point.w + 75)
        ty = point.y + shift
        var curve = [start, { x: hub.x + side * (hub.w + 37), y: ty }, { x: tx - side * 62, y: ty }, { x: tx, y: ty }, stop]
        if (a !== hub) curve.reverse()
        var coords = curve.map(p => p.x + " " + p.y)
        d = a === hub ? "M" + coords[0] + "C" + coords.slice(1, 4).join(" ") + "L" + coords[4] :
          "M" + coords[0] + "L" + coords[1] + "C" + coords.slice(2).join(" ")
      }
      if (a === b) {
        d = "M" + (a.x - 30) + " " + (a.y - a.h - 1) + "c-80 -85 140 -85 60 0"
        ty = a.y - a.h - 64
      }
      path.setAttribute("d", d)
      tag.setAttribute("transform", "translate(" + tx + " " + ty + ")")
    })
  })

  positions.forEach(function(pos, id) {
    var node = model.nodes.get(id)
    var name = model.label(node)
    var group = target(name + " · " + node.kind + " · " + node.source, "onto-node", () => select(id))
    group.dataset.node = id
    group.setAttribute("aria-pressed", String(id === centre))
    ontologySvg(group, "rect", { x: -pos.w, y: -pos.h, width: pos.w * 2, height: pos.h * 2, rx: 9 })
    ontologyShape(group, node.kind, colors.get(node.source), 17 - pos.w, 0)
    var baseline = 20 - pos.h
    ;[pos.names, pos.origins].forEach(function(rows, i) {
      var text = ontologySvg(group, "text", { class: i ? "onto-origin" : "onto-name" })
      rows.forEach(function(row) {
        ontologySvg(text, "tspan", { x: 32 - pos.w, y: baseline }, row.text)
        baseline += 16
      })
    })
    boxes.push(() => group.setAttribute("transform", "translate(" + pos.x + " " + pos.y + ")"))
  })

  // Redraw geometry during dragging without replacing focusable elements.
  function transform() {
    layer.setAttribute("transform", "translate(" + x + " " + y + ") scale(" + scale + ")")
  }
  function draw() {
    paths.forEach(fn => fn())
    boxes.forEach(fn => fn())
  }
  function fit() {
    var points = Array.from(positions.values())
    var xs = points.map(p => p.x)
    var ys = points.map(p => p.y)
    var left = Math.min(...xs)
    var right = Math.max(...xs)
    var top = Math.min(...ys, lanes.has(centre) ? positions.get(centre).y - 85 : Infinity)
    var bottom = Math.max(...ys)
    scale = Math.min(1, width / (right - left + 156 + extraWidth * 2), height / (bottom - top + 90 + extraHeight * 2))
    x = -(left + right) * scale / 2
    y = -(top + bottom) * scale / 2
    transform()
  }
  function zoom(factor) {
    scale = Math.min(4, Math.max(0.08, scale * factor))
    transform()
  }
  svg.onpointerdown = function(event) {
    if (event.button !== 0) return
    moved = false
    var group = event.target.closest(".onto-node")
    drag = { id: event.pointerId, node: group && positions.get(group.dataset.node), x: event.clientX, y: event.clientY }
    event.target.setPointerCapture(event.pointerId)
  }
  svg.onpointermove = function(event) {
    if (!drag || drag.id !== event.pointerId) return
    var dx = event.clientX - drag.x
    var dy = event.clientY - drag.y
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
    moved = true
    var ratio = svg.getScreenCTM().a
    if (drag.node) {
      drag.node.x += dx / (scale * ratio)
      drag.node.y += dy / (scale * ratio)
      draw()
    } else {
      x += dx / ratio
      y += dy / ratio
      transform()
    }
    drag.x = event.clientX
    drag.y = event.clientY
  }
  svg.onpointerup = svg.onpointercancel = () => { drag = undefined }
  draw()
  fit()
  return { zoom: zoom, fit: fit }
}
