"use strict"

// Read-only call visualizations. Each host supplies DOM, chart and diagram adapters.
// Callers authorize and scope snapshots before rendering. No transport or storage is needed.
function MiniACallViews(ui) {
  var el = ui.el
  var button = ui.button
  var disclosure = ui.disclosure
  var tableFor = ui.table
  var chart = ui.chart
  var diagram = ui.diagram

  // Accessible colored bands use the same scale within each comparison.
  function bandChart(host, label, entries, scale, select) {
    var group = el("div", undefined, host)
    group.className = "band-row"
    el("strong", label, group)
    var bar = el("div", undefined, group)
    bar.className = "bands"
    var legend = el("div", undefined, group)
    legend.className = "band-legend"
    entries.forEach(function(entry, i) {
      var part = el("span", undefined, bar)
      part.className = "band band-" + (entry.color ?? i)
      part.style.width = (100 * entry.value / Math.max(scale, 1)) + "%"
      part.title = entry.name + " · " + entry.value + " tokens"
      var text = entry.name + " " + entry.value.toLocaleString()
      var key = select ? button(legend, text, () => select(i)) : el("span", text, legend)
      key.className = "band-key key-" + (entry.color ?? i)
    })
  }

  // Limit free-form server labels to diagram text, never Mermaid syntax.
  function flowLabel(value) {
    return String(value).replace(/[^\p{L}\p{N} _,./·-]/gu, " ").slice(0, 100)
  }

  function flow(parent, events, measured) {
    if (!events.length) return el("p", "No recorded operations yet.", parent)
    var participants = { app: "T", mcp: "S", llm: "L", user: "U" }
    var source = ["sequenceDiagram", "participant T as Application"]
    if (events.some(event => !event.from || event.from === "mcp" || event.to === "mcp")) source.push("participant S as MCP server")
    if (events.some(event => event.from === "llm" || event.to === "llm")) source.push("participant L as Model")
    if (events.some(event => ["input", "answer"].includes(event.direction) || event.from === "user" || event.to === "user")) source.push("actor U as User")
    var preview = measured ? el("div", undefined, parent) : parent
    var tableBox = disclosure(parent, "Events and timestamps")
    var table = tableFor(tableBox, measured ? ["Time", "Operation", "Measurement"] : ["Time", "Operation", "Count", "Repeated polls (UTC)"])
    events.forEach(function(event) {
      var direction = { input: "S->>U", answer: "U-->>S", reply: "S-->>T", request: "T->>S" }[event.direction]
      if (Object.hasOwn(participants, event.from) && Object.hasOwn(participants, event.to)) {
        direction = participants[event.from] + (event.direction === "reply" ? "-->>" : "->>") + participants[event.to]
      }
      if (!direction) return
      source.push(direction + ": " + flowLabel(event.name) + (event.measurement ? " · " + flowLabel(event.measurement) : "") + (event.count > 1 ? " × " + event.count : ""))
      var row = el("tr", undefined, table)
      var cells = [new Date(event.time).toLocaleTimeString(), event.name]
      if (measured) cells.push(event.measurement || "—")
      else cells.push(event.count || 1, event.times?.length ? event.times.map(t => new Date(t).toISOString().slice(11, 23)).join(", ") : "—")
      cells.forEach(value => el("td", value, row))
    })
    diagram(preview, source.join("\n"))
  }

  // Group MCP calls into requests. The caller supplies only the tool display names.
  function requests(output, rows, names) {
    var max = Math.max(...rows.map(r => r.total), 1)
    var explain = el("p", undefined, output)
    var prior = []
    rows.forEach(function(r) {
      var earlier = prior.slice()
      var added = r.calls.map(i => names[i])
      bandChart(output, "Model request " + r.request + " · " + r.total.toLocaleString() + " tokens", [
        { name: "Prompts & definitions", value: r.base }, { name: "Earlier exchanges", value: r.earlier }, { name: "New exchange", value: r.added }
      ], max, function(part) {
        explain.textContent = part === 0 ? "Includes the entered instructions, user text, and selected tool definitions." :
          ((part === 1 ? earlier : added).join(", ") || "No contributing tool calls.")
      })
      prior.push(...added)
    })
    var timeline = disclosure(output, "LLM session flow")
    timeline.ontoggle = function() {
      if (!timeline.open || timeline.children.length > 1) return
      // Keep the application between its peers so messages do not cross a third lifeline.
      var source = ["sequenceDiagram", "participant L as Model", "participant A as Application", "participant T as Tools"]
      rows.forEach(function(r, index) {
        source.push("A->>L: Request " + r.request + " · " + r.total + " tokens")
        var next = rows[index + 1]
        if (!next) return
        next.calls.forEach(function(i, groupIndex) {
          if (next.calls.length > 1) source.push((groupIndex ? "and " : "par ") + flowLabel(names[i]))
          source.push("L-->>A: Select " + flowLabel(names[i]), "A->>T: " + flowLabel(names[i]), "T-->>A: Tool result " + (i + 1))
        })
        if (next.calls.length > 1) source.push("end")
      })
      diagram(timeline, source.join("\n"))
    }
  }

  // Chart a scoped catalog and aggregate timings. Return the same measurements for export.
  function statistics(panel, tools, stats, pendingTool) {
    var access = { "Read-only": 0, "Potentially modifying": 0, Unspecified: 0 }
    var coverage = { Tested: 0, Untested: 0 }
    tools.forEach(function(tool) {
      access[tool.testerAccess || "Unspecified"]++
      coverage[Object.prototype.hasOwnProperty.call(stats, tool.name) || (pendingTool === tool.name) ? "Tested" : "Untested"]++
    })
    var outcomes = { Completed: 0, Failed: 0, Cancelled: 0, Pending: pendingTool ? 1 : 0 }
    var timings = Object.create(null)
    var rows = Object.entries(stats).map(function(pair) {
      var row = pair[1]
      outcomes.Completed += row.completed
      outcomes.Failed += row.failed
      outcomes.Cancelled += row.cancelled
      var first = row.replies ? Math.round(row.firstMs / row.replies) : null
      var final = row.completed ? Math.round(row.completedMs / row.completed) : null
      if (first !== null) timings[pair[0] + " · first reply"] = first
      if (final !== null) timings[pair[0] + " · completion"] = final
      return { tool: pair[0], calls: row.calls, meanFirstMs: first, replies: row.replies, meanCompletedMs: final, completed: row.completed, failed: row.failed, cancelled: row.cancelled, userWaitMs: row.waitMs }
    })
    var grid = el("div", undefined, panel)
    grid.className = "call-stat-charts"
    chart(grid, "Advertised tool access", access)
    chart(grid, "Tools tested", coverage)
    chart(grid, "Call outcomes", outcomes)
    chart(grid, "Mean response time", timings, "Milliseconds")
    var table = tableFor(panel, ["Tool", "Calls", "First reply (n)", "Completion (n)", "Waiting for input"])
    rows.forEach(function(item) {
      var r = el("tr", undefined, table)
      ;[item.tool, item.calls, (item.meanFirstMs ?? "—") + " ms (" + item.replies + ")", (item.meanCompletedMs ?? "—") + " ms (" + item.completed + ")", item.userWaitMs + " ms"]
        .forEach(value => el("td", value, r))
    })
    return { access: access, coverage: coverage, outcomes: outcomes, tools: rows }
  }

  // Inclusive caches partition input. Additional cache reads and writes are added once.
  function reported(request) {
    var count = value => Number.isSafeInteger(value) && value >= 0
    var raw = request.prompt_tokens, output = request.completion_tokens
    var separate = count(request.cache_read_tokens) || count(request.cache_creation_tokens)
    var cached = separate ? request.cache_read_tokens : request.cached_tokens
    var written = request.cache_creation_tokens
    var input = count(raw) ? raw + (separate ? (cached || 0) + (written || 0) : 0) : null
    var total = count(request.total_tokens) ? request.total_tokens : count(input) && count(output) ? input + output : null
    var values = []
    function add(name, value, color) {
      if (count(value)) values.push({ name: name, value: value, color: color })
    }
    if (!separate && count(cached) && count(raw) && cached > raw) {
      // Retain inconsistent provider counters in the table without stacking an impossible subdivision.
      add("Input", raw, 0)
    } else {
      add(count(cached) || count(written) ? "Uncached input" : "Input", count(raw) && !separate && count(cached) ? raw - cached : raw, 0)
      add("Cached input", cached, 2)
      add("Cache write", written, 3)
    }
    add("Output", output, 1)
    if (!values.length) add("Reported total", total, 0)
    return { input: input, output: output, cached: cached, written: written, total: total, values: values }
  }

  // Render provider-reported per-request counts without inventing missing measurements.
  function providerUsage(parent, requests) {
    var rows = requests.map(reported)
    var scale = rows.reduce((max, row) => Math.max(max, row.total || 0, row.values.reduce((n, item) => n + item.value, 0)), 1)
    rows.forEach(function(row, index) {
      var label = requests[index].label || "Model request " + (index + 1)
      var total = row.total === null ? "total unavailable" : row.total.toLocaleString() + " tokens" + (Number.isSafeInteger(requests[index].total_tokens) ? " reported" : "")
      bandChart(parent, label + " · " + total, row.values, scale)
    })
  }

  // Present observed exchanges using the same Mermaid flow and token bands as the tester.
  function liveFlow(parent, calls) {
    var events = [], models = []
    var number = value => Number.isSafeInteger(value) ? value.toLocaleString() : "—"
    function bytes(row, input) {
      var side = input ? "input" : "output"
      var value = row["reported_" + side + "_bytes"]
      if (Number.isSafeInteger(value)) return number(value) + " B reported"
      value = row[side + "_bytes"]
      if (!Number.isSafeInteger(value)) return "—"
      return number(value) + " B " + (!input && row.stream ? "stream" : row.boundary === "content" ? "content" : "JSON")
    }
    var diagramBox = el("div", undefined, parent)
    var measurements = disclosure(parent, "Call measurements")
    measurements.open = true
    var table = tableFor(measurements, ["Call", "Status", "Input tokens", "Cached read", "Cache write", "Output tokens", "Bytes sent", "Bytes received"])
    calls.forEach(function(call) {
      var model = call.kind === "llm"
      var usage = reported(call)
      var label = (model ? "Model" : "Tool") + " · " + call.name
      var status = !call.reply ? "Running" : call.failed ? "Failed" : "Completed"
      var sent = bytes(call, true), received = bytes(call, false)
      var outgoing = [sent === "—" ? "" : sent]
      var incoming = [received === "—" ? "" : received]
      if (Number.isSafeInteger(usage.input)) outgoing.push(number(usage.input) + " input tokens")
      if (Number.isSafeInteger(usage.cached)) outgoing.push(number(usage.cached) + " cached")
      if (Number.isSafeInteger(usage.output)) incoming.push(number(usage.output) + " output tokens")
      var target = model ? "llm" : "mcp"
      events.push({ seq: call.id, time: call.start, from: "app", to: target, name: label, measurement: outgoing.filter(Boolean).join(" · ") })
      if (call.reply) events.push({ seq: call.reply, time: call.end, from: target, to: "app", direction: "reply", name: call.name + " " + status.toLowerCase(), measurement: incoming.filter(Boolean).join(" · ") })
      var row = el("tr", undefined, table)
      var cells = [label, status, number(usage.input), number(usage.cached), number(usage.written), number(usage.output), sent, received].map(value => el("td", value, row))
      if (model && call.reply && !Number.isSafeInteger(usage.output)) cells[5].title = "Provider output token count unavailable for this request."
      if (model) models.push(Object.assign({ label: label }, call))
    })
    events.sort((a, b) => a.time - b.time || a.seq - b.seq)
    flow(diagramBox, events, true)
    if (models.length) providerUsage(disclosure(parent, "Token breakdown"), models)
  }

  return Object.freeze({ bands: bandChart, flow: flow, requests: requests, statistics: statistics, providerUsage: providerUsage, liveFlow: liveFlow })
}
