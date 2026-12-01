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
      part.className = "band band-" + i
      part.style.width = (100 * entry.value / Math.max(scale, 1)) + "%"
      part.title = entry.name + " · " + entry.value + " tokens"
      var text = entry.name + " " + entry.value.toLocaleString()
      var key = select ? button(legend, text, () => select(i)) : el("span", text, legend)
      key.className = "band-key key-" + i
    })
  }

  // Limit free-form server labels to diagram text, never Mermaid syntax.
  function flowLabel(value) {
    return String(value).replace(/[^\p{L}\p{N} _./·-]/gu, " ").slice(0, 100)
  }

  function flow(parent, events) {
    if (!events.length) return el("p", "No recorded operations yet.", parent)
    var participants = { app: "T", mcp: "S", llm: "L", user: "U" }
    var source = ["sequenceDiagram", "participant T as Application", "participant S as MCP server"]
    if (events.some(event => event.from === "llm" || event.to === "llm")) source.push("participant L as Model")
    if (events.some(event => ["input", "answer"].includes(event.direction) || event.from === "user" || event.to === "user")) source.push("actor U as User")
    var tableBox = disclosure(parent, "Events and timestamps")
    var table = tableFor(tableBox, ["Time", "Operation", "Count", "Repeated polls (UTC)"])
    events.forEach(function(event) {
      var direction = { input: "S->>U", answer: "U-->>S", reply: "S-->>T", request: "T->>S" }[event.direction]
      if (Object.hasOwn(participants, event.from) && Object.hasOwn(participants, event.to)) {
        direction = participants[event.from] + (event.direction === "reply" ? "-->>" : "->>") + participants[event.to]
      }
      if (!direction) return
      source.push(direction + ": " + flowLabel(event.name) + (event.count > 1 ? " × " + event.count : ""))
      var row = el("tr", undefined, table)
      ;[new Date(event.time).toLocaleTimeString(), event.name, event.count || 1, event.times?.length ? event.times.map(t => new Date(t).toISOString().slice(11, 23)).join(", ") : "—"]
        .forEach(value => el("td", value, row))
    })
    diagram(parent, source.join("\n"))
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
      var source = ["sequenceDiagram", "participant A as Application", "participant L as Model", "participant T as Tools"]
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

  // Render provider-reported per-request counts without inventing missing measurements.
  function providerUsage(parent, requests) {
    var counts = value => Number.isSafeInteger(value) && value >= 0
    var rows = requests.map(function(request, index) {
      var values = [
        { name: "Input", value: request.prompt_tokens },
        { name: "Output", value: request.completion_tokens }
      ].filter(item => counts(item.value))
      var sum = values.reduce((total, item) => total + item.value, 0)
      var total = counts(request.total_tokens) ? request.total_tokens : values.length === 2 ? sum : null
      if (!values.length && total !== null) values.push({ name: "Reported total", value: total })
      return { label: "Model request " + (index + 1), values: values, total: total, sum: sum }
    })
    var scale = rows.reduce((max, row) => Math.max(max, row.total || 0, row.sum), 1)
    rows.forEach(function(row) {
      var label = row.label + " · " + (row.total === null ? "total unavailable" : row.total.toLocaleString() + " tokens reported")
      bandChart(parent, label, row.values, scale)
    })
  }

  return Object.freeze({ bands: bandChart, flow: flow, requests: requests, statistics: statistics, providerUsage: providerUsage })
}
