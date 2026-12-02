"use strict"

// Capture text that a model could receive. Native media has provider-specific accounting.
function capture(call, full) {
  var payload = full ? call.result : resultPayload(call.result)
  var blocks = call.result?.content
  var incomplete = !full && !own(call.result || {}, "structuredContent") && Array.isArray(blocks) &&
    blocks.some(block => ["image", "audio"].includes(block.type) || block.resource?.blob)
  if (incomplete) payload = blocks.filter(block => !["image", "audio"].includes(block.type) && !block.resource?.blob)
  return { name: call.name, server: call.server, time: call.time, description: call.description, schema: call.schema,
    arguments: call.arguments, payload: payload, incomplete: incomplete, format: typeof payload === "string" ? "text" : "json", includeSchema: true }
}

function encodingField(parent) {
  var fieldNode = field(parent, "Counting method", ["approx"].concat(tester.encodings), tester.encoding)
  fieldNode.options[0].textContent = "Local estimate · about 4 characters per token"
  return fieldNode
}

function tokenMethod(host, encoding) {
  el("p", encoding === "approx" ? "Estimated locally at about four characters per token. Message framing varies by provider." :
    "Text counted with " + encoding + ". Message framing is estimated.", host).className = "muted"
}

async function comparison(panel, call) {
  var instance = el("div", undefined, panel)
  el("h3", "Compare token use", instance)
  var options = disclosure(instance, "Comparison settings")
  var full = check(options, "Compare full MCP response")
  var encoding = encodingField(options)
  var rows = el("div", undefined, instance)
  var generation = 0
  async function draw() {
    var version = ++generation
    var item = capture(call, full.checked)
    tester.encoding = encoding.value
    var result = await api("compare", Object.assign({}, item, { encoding: encoding.value }))
    if (version !== generation || !instance.isConnected) return
    rows.replaceChildren()
    tokenMethod(rows, encoding.value)
    if (item.incomplete) el("p", "Partial estimate. Native media tokens depend on the provider.", rows)
    el("strong", "Captured exchange · " + result.captured.total.toLocaleString() + " tokens", rows)
    el("p", result.captured.result.toLocaleString() + " result tokens before display conversion.", rows)
    if (!result.rows.length) return
    el("h4", "If sent in another format", rows)
    var max = Math.max(...result.rows.map(row => row.total))
    var baseline = result.rows.find(row => row.format === "json").result
    result.rows.forEach(function(row) {
      var delta = row.result - baseline
      var label = row.format.toUpperCase() + " · " + row.total.toLocaleString() + " tokens"
      if (row.format !== "json") label += " (" + (delta > 0 ? "+" : "") + delta + " vs compact JSON)"
      callViews.bands(rows, label, [
        { name: "Tool call", value: row.invocation }, { name: "Result", value: row.result }, { name: "Tool message framing", value: row.framing }
      ], max)
    })
    var table = dataTable(disclosure(rows, "Token counts by format"), ["Format", "Result text", "Tool call", "Message framing", "Total contribution"])
    result.rows.forEach(function(row) {
      var tr = el("tr", undefined, table)
      ;[row.format, row.result, row.invocation, row.framing, row.total].forEach(value => el("td", value, tr))
    })
  }
  full.onchange = encoding.onchange = () => draw().catch(error => notice(error.message, true))
  await draw()
}

function newSimulation(name) {
  return { version: 1, kind: "mini-a-mcp-session", name: name, calls: [], system: "", user: "", budget: 0, reserve: 0, encoding: "approx" }
}

// Preview a separate draft. Cancel, an invalid name or a failed estimate never changes a saved session.
function addToSession(items) {
  if (!Array.isArray(items)) items = [items]
  var dialog = el("dialog", undefined, document.body)
  dialog.className = "session-preview"
  var heading = el("h3", "Group calls", dialog)
  heading.id = uuid()
  dialog.setAttribute("aria-labelledby", heading.id)
  var pick = field(dialog, "Virtual session", [])
  tester.simulations.forEach((s, i) => { el("option", s.name, pick).value = String(i) })
  el("option", "New session", pick).value = "new"
  pick.value = tester.activeSim === undefined ? "new" : String(tester.activeSim)
  var name = field(dialog, "Session name", null, "Session " + (tester.simulations.length + 1))
  var full = check(advancedOptions(dialog), "Use the full MCP response as text")
  var preview = el("div", undefined, dialog)
  preview.setAttribute("aria-label", "Virtual session preview")
  var status = el("p", undefined, dialog)
  status.setAttribute("role", "status")
  var footer = el("div", undefined, dialog)
  footer.className = "preview-actions"
  iconButton(footer, "Cancel", "cross", "Cancel grouping", () => dialog.close())
  var draft, version = 0
  var save = iconButton(footer, "Save", "save", "Save virtual session", function() {
    if (!draft || (pick.value === "new" && !name.value.trim())) return
    if (pick.value === "new") {
      draft.name = name.value.trim()
      tester.activeSim = tester.simulations.push(draft) - 1
    } else {
      tester.activeSim = Number(pick.value)
      tester.simulations[tester.activeSim] = draft
    }
    dialog.close()
    page("Virtual sessions")
  })
  save.className = "primary"
  function enableSave() {
    save.disabled = !draft || (pick.value === "new" && !name.value.trim())
  }
  async function update() {
    var generation = ++version
    draft = null
    enableSave()
    preview.replaceChildren()
    name.parentElement.hidden = pick.value !== "new"
    status.textContent = "Calculating preview…"
    try {
      var base = pick.value === "new" ? newSimulation(name.value.trim()) : tester.simulations[Number(pick.value)]
      var proposed = Object.assign({}, base, { calls: base.calls.concat(items.map(item => capture(item, full.checked))) })
      if (proposed.calls.length > 100) throw Error("Use at most 100 captured calls")
      if (new Blob([JSON.stringify(proposed)]).size > 5 * 1024 * 1024) throw Error("This session exceeds 5 MiB. Choose fewer calls or a smaller result.")
      var result = await api("simulate", proposed)
      if (generation !== version || !dialog.open) return
      el("h4", "Session preview", preview)
      var list = el("ol", undefined, preview)
      proposed.calls.forEach(function(call) {
        var when = Number.isFinite(call.time) ? new Date(call.time).toLocaleTimeString() : ""
        var row = disclosure(el("li", undefined, list), [call.name, call.server, when].filter(Boolean).join(" · "))
        row.ontoggle = function() {
          if (row.open && row.children.length === 1) tree(row, { arguments: call.arguments, result: call.payload }, true)
        }
      })
      simulationResult(preview, proposed, result, true)
      draft = proposed
      status.textContent = ""
      enableSave()
    } catch (error) {
      if (generation === version) status.textContent = error.message
    }
  }
  pick.onchange = full.onchange = update
  name.oninput = enableSave
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
  update()
}

function sessionView(panel, display) {
  var current = tester.simulations[tester.activeSim]
  if (current) display.firstElementChild.textContent = current.name
  // Keep importing visible beside the session even when the controls pane is out of view.
  var files = disclosure(display, "Session files")
  files.open = true
  importFile(files, "Import virtual session", async function(file) {
    if (file.kind !== "mini-a-mcp-session" || file.version !== 1 || typeof file.name !== "string" || !Array.isArray(file.calls)) throw Error("Choose a version 1 MCP virtual session")
    var sim = newSimulation(file.name)
    ;["system", "user"].forEach(key => { if (typeof file[key] === "string") sim[key] = file[key] })
    ;["budget", "reserve"].forEach(key => { if (Number.isSafeInteger(file[key]) && file[key] >= 0) sim[key] = file[key] })
    sim.encoding = tester.encodings.includes(file.encoding) ? file.encoding : "approx"
    sim.calls = file.calls.map(function(call) {
      if (!call || typeof call.name !== "string") throw Error("Invalid captured call")
      return { name: call.name, server: String(call.server || ""), time: Number.isFinite(call.time) ? call.time : undefined, description: String(call.description || ""),
        arguments: call.arguments, schema: call.schema || {}, payload: call.payload, incomplete: call.incomplete === true,
        format: call.format || (typeof call.payload === "string" ? "text" : "json"),
        includeSchema: call.includeSchema !== false, parallel: call.parallel === true }
    })
    await api("simulate", sim)
    tester.activeSim = tester.simulations.push(sim) - 1
    page("Virtual sessions")
  })
  if (!current) {
    el("p", "Choose Group on a tool result, or open History and choose Group calls.", display)
    return
  }
  var options = disclosure(panel, "Simulation settings")
  var name = field(options, "Session name", null, current.name)
  name.onchange = function() {
    if (name.value.trim()) current.name = name.value.trim()
    display.firstElementChild.textContent = current.name
    refreshWorkspaceTree()
  }
  var encoding = encodingField(options)
  encoding.value = current.encoding
  var system = textArea(options, "System instructions", current.system)
  var user = textArea(options, "User prompt", current.user)
  var budget = field(options, "Context window (tokens, 0 to omit)", null, current.budget)
  var reserve = field(options, "Reserve for model output", null, current.reserve)
  budget.type = reserve.type = "number"
  budget.min = reserve.min = "0"
  var list = el("div", undefined, panel)
  current.calls.forEach(function(call, index) {
    var row = disclosure(list, (index + 1) + ". " + call.name + " · " + call.format.toUpperCase())
    var text = typeof call.payload === "string"
    var formats = text ? ["text"] : testerFormats.slice()
    if (!formats.includes(call.format)) formats.push(call.format)
    var format = field(row, "Result format", formats, call.format)
    if (text) {
      format.options[0].textContent = "As captured"
      // Read document options on demand. A saved session always retains its chosen format.
      row.addEventListener("toggle", async function loadFormats() {
        if (!row.open) return
        row.removeEventListener("toggle", loadFormats)
        try {
          var document = await api("detect", { source: call.payload })
          if (document.format === "raw") return
          testerFormats.forEach(function(name) {
            var choice = "document-" + name
            var option = Array.from(format.options).find(o => o.value === choice) || el("option", undefined, format)
            option.value = choice
            option.textContent = "Document as " + name.toUpperCase()
          })
        } catch (error) { if (row.isConnected) notice(error.message, true) }
      })
    }
    format.onchange = function() {
      call.format = format.value
      row.firstChild.textContent = (index + 1) + ". " + call.name + " · " + call.format.toUpperCase()
      refresh()
    }
    var schema = check(row, "Include tool definition in each request")
    schema.checked = call.includeSchema !== false
    schema.onchange = function() {
      call.includeSchema = schema.checked
      refresh()
    }
    if (index > 0) {
      var parallel = check(row, "Run in the same model round as the previous call")
      parallel.checked = !!call.parallel
      parallel.onchange = function() {
        call.parallel = parallel.checked
        refresh()
      }
    }
    function move(step) {
      current.calls.splice(index + step, 0, current.calls.splice(index, 1)[0])
      page("Virtual sessions")
    }
    if (index) iconButton(row, "Up", "move", "Move call up", () => move(-1))
    if (index + 1 < current.calls.length) iconButton(row, "Down", "move", "Move call down", () => move(1))
    iconButton(row, "Remove", "trash", "Remove from session", function() {
      current.calls.splice(index, 1)
      page("Virtual sessions")
    })
  })
  var output = el("div", undefined, display)
  var review = disclosure(display, "Captured calls and export")
  var data = el("div", undefined, review)
  function reviewExport() {
    data.replaceChildren()
    if (!review.open) return
    tree(data, current, true)
    iconButton(data, "Download", "download", "Download session JSON", () => saveJson(current.name, current))
  }
  review.ontoggle = reviewExport
  var generation = 0
  async function compute() {
    var version = ++generation
    current.system = system.value
    current.user = user.value
    current.budget = Math.max(0, Number(budget.value))
    current.reserve = Math.max(0, Number(reserve.value))
    current.encoding = encoding.value
    var result = await api("simulate", current)
    if (version !== generation || !panel.isConnected) return
    output.replaceChildren()
    simulationResult(output, current, result)
    if (review.open) reviewExport()
  }
  function refresh() { compute().catch(error => notice(error.message, true)) }
  ;[system, user, budget, reserve, encoding].forEach(node => { node.onchange = refresh })
  refresh()
}

// Render the same estimate for an unsaved group and its saved session.
function simulationResult(output, session, result, brief) {
  var totals = el("div", undefined, output)
  totals.className = "totals"
  ;[["Context in the next request", result.next], ["Total input across simulated requests", result.cumulative]].forEach(function(pair) {
    var card = el("div", undefined, totals)
    el("span", pair[0], card)
    el("strong", pair[1].toLocaleString() + " tokens", card)
  })
  tokenMethod(output, session.encoding)
  el("p", "Each request carries the earlier exchanges. A result first appears in the request after its tool returns.", output)
  if (session.budget) el("p", (session.budget - session.reserve - result.next).toLocaleString() + " tokens remaining after the output reserve.", output)
  if (result.incomplete) el("p", "Partial estimate. Native media token usage depends on the provider.", output)
  callViews.requests(brief ? disclosure(output, "Request breakdown") : output, result.rows, session.calls.map(call => call.name))
}
