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
  if (result.claims.length && currentWiki.ontology) {
    button(parent, "Inspect evidence", () => navigate("Ontology", true, undefined, "@wiki/" + result.claims[0].claim), "ontology")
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

// Review changes local decisions only. A separate authorized tick performs the investigation.
function investigationQueue(parent) {
  var box = el("section", undefined, parent)
  box.className = "card"
  var title = row(box)
  withIcon(el("h4", "Investigations", title), "search")
  var refresh = button(title, "Refresh queue", () => update(), "refresh")
  var items = el("div", undefined, box)
  var token = StudioApi.token
  var session = StudioApi.mcpSession
  var wiki = currentWiki
  var version = navigationVersion
  var busy = false

  // Keep the queue bound to its original session and generation.
  function active() {
    return box.isConnected && version === navigationVersion && wiki === currentWiki &&
      token === StudioApi.token && session === StudioApi.mcpSession
  }

  async function update(change) {
    if (busy || !active()) return
    busy = true
    refresh.disabled = true
    items.textContent = change ? "Saving decision…" : "Checking evidence…"
    try {
      if (change) {
        var saved = await StudioApi.wiki("knowledge/review", "POST", { params: change, confirm: true })
        if (!active()) return
        if (!saved.ok) throw new Error("review")
      }
      var data = await knowledgeRead("gaps", {})
      if (!active()) return
      if (!data.ok) throw new Error("queue")
      items.replaceChildren()
      if (!data.items.length) return el("p", "No unresolved investigations.", items)
      var note = data.calls ? "Run " + data.runId + " · Up to " + data.calls + " reads per maintenance job." :
        "Online investigation is unavailable. Configure an approved maintenance run to enable it."
      el("p", (data.mode === "auto" ? "Automatic · " : "Review first · ") + note, items).className = "muted"
      data.items.forEach(function(item) {
        var actions = row(items)
        el("strong", item.claim ? item.topic.replace(/ (\w+)$/, (match, key) => " · " + ontologyRelation(key)) : item.topic, actions)
        el("span", human(item.reason) + " · " + human(item.state), actions).className = "muted"
        if (item.claim) button(actions, "Evidence", () => navigate("Ontology", true, undefined, "@wiki/" + item.claim), "ontology")
        if (wiki.access !== "rw" || ["reserved", "investigated"].includes(item.state)) return
        ;[["Approve", "approved", "check"], ["Defer", "deferred", "clock"], ["Dismiss", "dismissed", "close"]].forEach(function(option) {
          if (option[1] === item.state || !data.calls && option[1] === "approved") return
          button(actions, option[0], () => update({ id: item.id, revision: data.revision, decision: option[1] }), option[2])
        })
      })
      if (data.more) el("p", "Showing the first 100 investigations.", items)
    } catch (error) {
      if (active()) items.textContent = "The queue is unavailable or changed. Check access and refresh."
    } finally {
      busy = false
      refresh.disabled = false
    }
  }
  update()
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
    ["nextStep", "precedes"], ["maxCardinality", "maximum"], ["notMapsTo", "does not map to"]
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
    if (edge.state === "documented" && ["type", "subClassOf", "aliasOf"].includes(edge.predicate)) {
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
      node.kind === "alias" ? "Aliases" : "Constraints"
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
  var state = field(controls, "Status", ["All statuses"])
  var reload = button(controls, wide ? "Refresh" : "Load run", () => loadRuns(run.value), "refresh")
  if (!wide && wiki.access === "rw") {
    var manage = button(controls, "Manage run in Discovery", function() {
      navigate("Discovery", true, undefined, run.value ? "run/" + run.value : undefined)
    }, "open")
    manage.title = "This ontology comes from a Discovery run. Start a new run or delete the selected run in Discovery."
    manage.disabled = true
  }
  var local
  var changing = false
  if (wide && wiki.access === "rw") {
    var maintenance = row(root)
    var update = button(maintenance, "Update from pages", () => changeOntology("reconcile"), "sync")
    var restart = button(maintenance, "Restart ontology", () => changeOntology("restart"), "refresh")
    restart.classList.add("danger")
    var remove = button(maintenance, "Delete ontology", () => changeOntology("delete"))
    var feedback = el("p", "", root)
    feedback.setAttribute("role", "status")
    feedback.className = "ontology-feedback"
  }

  // Destructive actions apply only to the local wiki projection, never to a linked run.
  function maintenanceState() {
    if (!maintenance) return
    update.disabled = changing || reload.disabled
    restart.hidden = remove.hidden = !local?.saved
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
          "Wiki pages, graph data and Discovery runs stay intact. Linked runs can still contribute relationships."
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
        investigation_reserved: "An investigation is reserved. Resolve it before trying again.",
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
  var typeNames = { entity: "Entity", type: "Class", alias: "Alias", predicate: "Property", integer: "Integer", invalid: "Invalid value" }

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
    ;[generation, source, relation, state].forEach(function(control) {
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
  async function load(initial) {
    clear("Loading ontology…")
    var ticket = serial
    reload.disabled = true
    var generations
    try {
      local = undefined
      maintenanceState()
      if (!wide && !run.value) return clear("No saved runs. Start a run in Discovery.")
      var page
      do {
        page = await request({ browse: "index", offset: all.length })
        if (!active(ticket)) return
        if (wide && !stamp) local = page.local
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
        var option = el("option", new Date(v.completed).toLocaleString(), generation)
        option.value = String(v.completed)
      })
      if (time) {
        if (!generations.some(v => v.completed === time)) el("option", new Date(time).toLocaleString(), generation).value = String(time)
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
      reload.disabled = false
      if (!all.length) {
        notice.textContent = "No relationships recorded for this snapshot."
        return
      }
      notice.textContent = ""
      workspace.hidden = views.hidden = false
      if (initial && !all.some(e => e.claim === initial)) {
        notice.textContent = "The selected relationship is unavailable in this snapshot. Load the run to browse all relationships."
        workspace.hidden = views.hidden = true
        return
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
      (!state.selectedIndex || e.state === state.value) && (!relation.selectedIndex || e.predicate === relation.value))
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
    var caption = el("span", nodes.size + " nodes · " + shown.length + " of " + edges.length + " links", tools)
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
    el("p", "Arrows show direction. Solid lines are documented, dashed lines tentative, red lines disputed and dotted lines inactive. Select a node to explore its neighbours.", legend)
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
          select(edge.subject.id, edge.claim, true)
        }, "graph")
        control.className = "onto-related"
        control.title = edge.subject.domain + " / " + edge.subject.source + " · " + displayStatus(edge.state)
        el("small", displayStatus(edge.state), control)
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
      if (!edge) {
        var relations = Array.from(model.incident.get(selected))
        related(inspector, "Relationships", relations, true)
        el("p", "Select a relationship to inspect its evidence and history.", inspector).className = "muted"
        var names = relations.filter(e => e.predicate === "aliasOf" && e.state === "documented").map(e => e.subject.value)
        if (names.length && node.kind !== "alias") el("p", "Aliases · " + names.join(", "), inspector)
        if (relations.length !== 1) return
        el("h4", relationship(anchor), inspector)
      }
      var claim = response.claim
      var badge = el("span", displayStatus(claim.state), inspector)
      badge.className = "badge"
      badge.dataset.state = claim.state === "documented" ? "completed" : claim.state === "disputed" ? "failed" : "running"
      var reasons = {
        contradiction: "The sources both affirm and deny this mapping.",
        competing_targets: "The evidence names competing targets for this relationship.",
        insufficient_evidence: "The evidence suggests a relationship but does not establish it.",
        hierarchy_cycle: "This parent link would create a cycle.",
        human_correction: "A human correction challenges this claim.",
        independent_target_required: "The target needs independent type evidence.",
        documented_denial: "A documented denial contradicts this proposal.",
        recheck_required: "The evidence needs a fresh check.",
        incomplete_run: "The investigation is incomplete.",
        cardinality_exceeded: "Documented targets exceed the declared maximum.",
        not_observed: "This relationship was no longer observed. Its earlier evidence is shown below."
      }
      if (claim.kind) el("p", human(claim.kind) + " · Confidence " + Math.round(claim.confidence * 100) + "%", inspector)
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
          el("strong", o.page || o.source + " / " + o.tool, card)
          if (o.excerpt) el("pre", o.excerpt, card)
          if (o.witness) {
            el("strong", o.witness.page || o.witness.source + " / " + o.witness.tool, card)
            el("pre", o.witness.excerpt, card)
          }
          // Match each observation independently, including opposing and cross-source evidence.
          var cited = all.find(e => e.subject.source === o.source && e.subject.domain === o.domain &&
            e.subject.value === o.subject && e.predicate === o.predicate && String(e.object.value) === o.object &&
            e.object.source === (o.targetSource || o.source) && e.object.domain === (o.targetDomain || o.domain))
          var raw = o.subject + " " + ontologyRelation(o.predicate) + " " + o.object
          el("div", cited ? relationship(cited) : raw, card).title = raw
          var originLabel = o.page ? "Line " + o.line : o.lineage + (o.line ? " · Line " + o.line : "")
          el("small", originLabel + " · " + new Date(o.observed).toLocaleString(), card)
          if (o.imported) el("small", "Reviewed by " + o.imported.reviewer + " (self-reported)", card)
        })
      }
      citations("Supporting evidence", claim.evidence)
      citations("Counterevidence", claim.counterevidence)
      response.links.forEach(function(link) {
        var path = link.document.slice(4)
        button(inspector, link.claim ? "Open summary" : "Open source", () => navigate("Pages", true, path), "pages").title = path
      })
      var constraints = all.filter(e => e.predicate === "maxCardinality" && e.subject.value === claim.predicate &&
        e.subject.domain === claim.domain && e.subject.source === claim.source)
      related(inspector, "Cardinality constraints", constraints, true)
      related(inspector, "Violating claims", all.filter(e => claim.counterclaims?.includes(e.claim)), true)
      related(inspector, "Dependencies", all.filter(e => claim.dependencies?.includes(e.claim)), false)
      withIcon(el("h4", "History", inspector), "clock")
      el("p", "Observed " + new Date(claim.observed).toLocaleString(), inspector).className = "muted"
      response.changes.forEach(function(change) {
        var title = (change.from ? displayStatus(change.from) + " → " : "") + displayStatus(change.state)
        var event = el("div", undefined, inspector)
        el("strong", title, event)
        el("small", new Date(change.recorded).toLocaleString() + " · " + human(change.reason), event)
      })
      response.corrections.forEach(function(c) {
        var author = c.author + (c.authorBound ? "" : " (self-reported)")
        var reviewer = c.reviewer ? " by " + c.reviewer + (c.reviewerBound ? "" : " (self-reported)") : ""
        el("p", author + " proposed " + c.value + " · " + c.status + reviewer, inspector)
      })
      if (!time && claim.state !== "withdrawn" && (!wide || claim.runId)) {
        button(inspector, "Review in Discovery", () => navigate("Discovery", true, undefined, "history/" + (claim.runId || run.value.trim()) + "/" + claim.id), "open")
      }
      var details = el("disclosure", undefined, inspector)
      el("disclosure-toggle", "Technical details", details)
      el("pre", JSON.stringify({ edge: anchor, claim: claim, evidence: response.evidence }, null, 2), details)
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
  ;[source, relation, state].forEach(function(control) {
    control.onchange = function() {
      search.value = ""
      filter()
    }
  })
  search.oninput = () => drawTree(false)
  loadRuns(route[0], route[1])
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
    var marker = ontologySvg(defs, "marker", { id: "onto-arrow-" + index, viewBox: "0 0 10 10",
      refX: 9, refY: 5, orient: "auto", markerWidth: 6, markerHeight: 6 })
    ontologySvg(marker, "path", { d: "M0 0L10 5 0 10Z", fill: "context-stroke" })
    var path = ontologySvg(group, "path", { "marker-end": "url(#onto-arrow-" + index + ")" })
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
