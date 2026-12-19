"use strict"

// Keep chart measurements accessible in a scrollable table.
function dataTable(parent, headings) {
  var wrap = el("div", undefined, parent)
  wrap.className = "table-scroll"
  var table = el("table", undefined, wrap)
  table.className = "studio-table"
  var header = el("tr", undefined, el("thead", undefined, table))
  headings.forEach(heading => el("th", heading, header).scope = "col")
  return el("tbody", undefined, table)
}

// Use Studio theme colors and preserve the table if Chart.js is unavailable.
function metricChart(parent, title, values, unit) {
  unit = unit || "Count"
  var section = el("section", undefined, parent)
  el("h4", title, section)
  var entries = Object.entries(values).filter(entry => Number.isFinite(entry[1]))
  if (!entries.length) {
    el("p", "No data yet.", section)
    return
  }
  var valuesNode = el("disclosure", undefined, section)
  el("disclosure-toggle", "View values", valuesNode)
  var body = dataTable(valuesNode, ["Category", unit])
  entries.forEach(function(entry) {
    var row = el("tr", undefined, body)
    el("td", human(entry[0]), row)
    el("td", String(entry[1]), row)
  })
  if (typeof window.Chart !== "function") {
    valuesNode.open = true
    return
  }
  var frame = el("div", undefined, section)
  frame.className = "chart-frame"
  var canvas = el("canvas", undefined, frame)
  canvas.setAttribute("role", "img")
  canvas.setAttribute("aria-label", title + ". Exact values in the accompanying table.")
  var style = getComputedStyle(document.documentElement)
  var color = key => style.getPropertyValue(key).trim()
  try {
    charts.add(new window.Chart(canvas, {
      type: "bar",
      data: {
        labels: entries.map(entry => human(entry[0])),
        datasets: [{ label: unit, data: entries.map(entry => entry[1]), backgroundColor: color("--chart") }]
      },
      options: {
        indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { color: color("--ink"), precision: unit === "Count" ? 0 : undefined }, grid: { color: color("--line") } },
          y: { ticks: { color: color("--ink") }, grid: { display: false } }
        }
      }
    }))
  } catch (unavailable) {
    frame.remove()
    valuesNode.open = true
  }
}

// A deliberately small DOM renderer: raw HTML is always text. No innerHTML,
// embedded media, remote images or executable links enter the Studio origin.
function studioMarkdown(raw, parent, openRelative) {
  parent.replaceChildren()
  var lines = raw.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").split(/\r?\n/)
  var fence, pre, list

  // Keep inline formatting in text nodes so source HTML remains inert.
  function inline(parent, text) {
    var pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g
    var last = 0
    var match
    while ((match = pattern.exec(text))) {
      parent.append(document.createTextNode(text.slice(last, match.index)))
      var code = match[0][0] === "`"
      el(code ? "code" : "strong", match[0].slice(code ? 1 : 2, code ? -1 : -2), parent)
      last = pattern.lastIndex
    }
    parent.append(document.createTextNode(text.slice(last)))
  }

  // Split OpenAF's Markdown table cells while preserving escaped pipes and backslashes.
  function cells(line) {
    var values = [""]
    var text = line.trim().slice(1, -1)
    for (var i = 0; i < text.length; i++) {
      if (text[i] === "|") values.push("")
      else if (text[i] === "\\" && i + 1 < text.length) values[values.length - 1] += text[i] + text[++i]
      else values[values.length - 1] += text[i]
    }
    return values
  }

  // Insert cell content as text. Only the formatter's line break marker receives special treatment.
  function tableRow(group, values, tag) {
    var row = el("tr", undefined, group)
    values.forEach(function(value) {
      var cell = el(tag, undefined, row)
      if (tag === "th") cell.scope = "col"
      value.trim().replace(/\\([\\|])/g, "$1").split("<br>").forEach(function(part, index) {
        if (index) cell.append(document.createElement("br"))
        cell.append(document.createTextNode(part))
      })
    })
  }

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    if (fence) {
      if (line.trimEnd().startsWith(fence) && /^(`+|~+)\s*$/.test(line)) fence = ""
      else pre.append(document.createTextNode(line + "\n"))
      continue
    }
    var opening = line.match(/^(`{3,}|~{3,})/)
    if (opening) {
      fence = opening[1]
      list = null
      pre = el("pre", "", parent)
      var language = line.slice(fence.length).trim().toLowerCase()
      if (/^[a-z0-9_+-]{1,32}$/.test(language)) pre.dataset.language = language
      continue
    }
    if (!/^- /.test(line)) list = null
    if (/^\|.*\|\s*$/.test(line) && /^\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(lines[i + 1] || "")) {
      var scroll = el("div", undefined, parent)
      scroll.className = "table-scroll"
      var table = el("table", undefined, scroll)
      table.className = "studio-table"
      tableRow(el("thead", undefined, table), cells(line), "th")
      var tbody = el("tbody", undefined, table)
      i++
      while (i + 1 < lines.length && /^\|.*\|\s*$/.test(lines[i + 1])) {
        tableRow(tbody, cells(lines[++i]), "td")
      }
      continue
    }
    var heading = line.match(/^(#{1,6})\s+(.+)/)
    var body = heading ? heading[2] : line
    var block
    if (/^- /.test(line)) {
      if (!list) list = el("ul", undefined, parent)
      block = el("li", undefined, list)
      body = line.slice(2)
    } else {
      block = el(heading ? "h" + heading[1].length : "p", undefined, parent)
    }
    var last = 0
    var re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^\s)]+)\)/g
    var m
    while ((m = re.exec(body))) {
      inline(block, body.slice(last, m.index))
      var target = m[1] || m[4], label = m[2] || m[3] || m[1], wikiLink = !!m[1]
      if (/^https?:\/\//i.test(target)) { const a = el("a", label, block); a.href = target; a.target = "_blank"; a.rel = "noopener noreferrer"; }
      else if (!/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target)) {
        if (openRelative) button(block, label, () => openRelative(target, wikiLink))
        else block.append(document.createTextNode(label))
      } else block.append(document.createTextNode(label + " (blocked link)"));
      last = re.lastIndex;
    }
    inline(block, body.slice(last));
  }
}

// Line icons share Mini-A web Advanced's 24px, rounded, currentColor style (see public/advanced.js tabIcons).
const ICONS = {
  warning: "M12 3 2 21h20L12 3ZM12 9v5m0 3v.1",
  logo: "M12 5v16M12 5C9 3 5 3 3 4v15c3-1 6-1 9 2 3-3 6-3 9-2V4c-2-1-6-1-9 1Z",
  overview: "m3 11 9-8 9 8M5 9.5V20h14V9.5M10 20v-6h4v6",
  pages: "M5 3h14v18H5ZM8 7h8m-8 4h8m-8 4h6",
  ontology: "M9 3h6v5H9ZM3 16h6v5H3Zm12 0h6v5h-6ZM12 8v4M6 16v-4h12v4",
  graph: "M10 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0m12 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M11 8l-5 8m7-8 5 8M7 18h10",
  sources: "M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5",
  absorb: "M3 6h5v5M8 6l-5 5m18-5h-5v5m0-5 5 5M8 17h8m-6 3h4",
  dreams: "M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z",
  jobs: "M3 12h4l3-7 4 14 3-7h4",
  stats: "M4 3v17h17M8 16v-4m5 4V6m5 10V9",
  tokens: "m3 8 9-5 9 5-9 5Zm0 4 9 5 9-5M3 16l9 5 9-5",
  exchange: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
  minus: "M5 12h14",
  disconnect: "M10 4H4v16h6m-2-8h13m-4-4 4 4-4 4",
  health: "M12 20s-8-4.5-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.500-8 10-8 10ZM8 12h2l1.500-2.500 2 4L15 12h1",
  settings: "M4 7h7m4 0h5M4 17h3m4 0h9M11 4v6M7 14v6",
  lock: "M6 11h12v10H6ZM8 11V7a4 4 0 0 1 8 0v4",
  edit: "m4 16 12-12 4 4-12 12H4ZM13 7l4 4",
  back: "m11 6-6 6 6 6M5 12h14",
  add: "M12 5v14M5 12h14",
  check: "m5 12 4 4L19 6",
  cross: "m6 6 12 12M18 6 6 18",
  stop: "M7 7h10v10H7Z",
  save: "M4 3h13l3 3v15H4V3ZM8 3v6h8V3M8 21v-8h8v8",
  reset: "M3 5v5h5M3 10a9 9 0 1 1 1 7",
  refresh: "M21 5v5h-5M21 10a9 9 0 1 0-1 7",
  search: "M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l5 5",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6",
  download: "M12 3v12m-4-4 4 4 4-4M4 15v6h16v-6",
  upload: "M12 15V3m-4 4 4-4 4 4M4 15v6h16v-6",
  move: "M5 12h14m-4-4 4 4-4 4M5 5v14",
  open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  play: "m8 5 11 7-11 7Z",
  snapshot: "M3 7h4l2-3h6l2 3h4v13H3ZM12 10a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7Z",
  unlock: "M6 11h12v10H6ZM8 11V7a4 4 0 0 1 7.500-2",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4l3 2",
  tree: "M3 5h6v4H3ZM15 11h6v4h-6ZM15 17h6v4h-6ZM6 9v10h9M6 13h9",
  folder: "M3 6h7l2 3h9v11H3ZM3 6V4h7l2 2",
  info: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 11v5M12 8v.01",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2m0 16v2M4.900 4.900l1.400 1.400m11.400 11.400 1.400 1.400M2 12h2m16 0h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400",
  moon: "M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500Z",
  sync: "M20 11a8 8 0 0 0-14.500-4.500L4 8m0-4v4h4M4 13a8 8 0 0 0 14.500 4.500L20 16m0 4v-4h-4"
};
function svgIcon(name, size = 14) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false", class: "studio-icon" })) svg.setAttribute(k, v);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", ICONS[name] || ICONS.info); svg.append(path); return svg;
}
const withIcon = (node, name) => { if (name) node.prepend(svgIcon(name)); return node; };
