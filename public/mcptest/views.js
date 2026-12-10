"use strict"

// Small DOM adapters also used by Studio's schema form, Markdown reader and charts.
var testerFormats = ["json", "yaml", "toon", "slon"]
var charts = new Set()
var human = value => String(value)
var byId = id => document.getElementById(id)
var own = (value, key) => Object.prototype.hasOwnProperty.call(value, key)

function el(tag, text, parent) {
  var node = document.createElement(({ disclosure: "details", "disclosure-toggle": "summary" })[tag] || tag)
  if (text !== undefined) node.textContent = text
  if (parent) parent.append(node)
  return node
}

function notice(text, error) {
  byId("notice").textContent = text
  byId("notice").className = error ? "error" : "muted"
}

function button(parent, title, action) {
  var node = el("button", title, parent)
  node.type = "button"
  node.onclick = async function() {
    if (node.dataset.working) return
    node.dataset.working = "1"
    try { await action() } catch (error) { notice(error.message, true) }
    finally { delete node.dataset.working }
  }
  return node
}

// Keep common actions short while giving the icon and label a descriptive accessible name.
function iconButton(parent, text, icon, title, action) {
  var node = withIcon(button(parent, text, action), icon)
  node.title = title
  node.setAttribute("aria-label", title)
  return node
}

function field(parent, title, choices, initial) {
  var label = el("label", title, parent)
  var input = el(Array.isArray(choices) ? "select" : "input", undefined, label)
  if (choices) choices.forEach(value => { el("option", value, input).value = value })
  if (initial !== undefined) input.value = initial
  return input
}

function check(parent, title) {
  var label = el("label", title, parent)
  label.className = "check-field"
  var input = el("input")
  input.type = "checkbox"
  label.prepend(input)
  return input
}

function disclosure(parent, title) {
  var box = el("details", undefined, parent)
  el("summary", title, box)
  return box
}

function advancedOptions(parent) { return disclosure(parent, "Advanced options") }

function textArea(parent, title, value) {
  var input = el("textarea", undefined, el("label", title, parent))
  input.value = value === undefined ? "" : value
  return input
}

function isDark() {
  var mode = document.documentElement.dataset.theme
  return mode ? mode === "dark" : matchMedia("(prefers-color-scheme: dark)").matches
}

// Use lazy expansion for wide or deeply nested results, including lists of flat records.
function largeTree(value) {
  var remaining = 60
  var pending = [{ data: value, depth: 0 }]
  while (pending.length) {
    var item = pending.pop()
    if (!item.data || typeof item.data !== "object") continue
    var keys = Object.keys(item.data)
    remaining -= keys.length
    if (remaining < 0 || item.depth >= 5) return true
    keys.forEach(key => pending.push({ data: item.data[key], depth: item.depth + 1 }))
  }
  return false
}

// Every structured display passes typed data to OpenAF. Source formats require a deliberate selection.
function tree(parent, value, large) {
  if (value === null || typeof value !== "object") return el("pre", value === undefined ? "(empty result)" : String(value), parent)
  var target = el("div", undefined, parent)
  target.className = "json-view keep-property-words" + (isDark() ? " njsmap_dark" : "")
  try { window.nJSMap.mount(target, value, { collapseAll: large === true || largeTree(value), keepPropertyWords: true }) }
  catch (error) { target.textContent = "Tree viewer unavailable. Choose a source format to inspect this value." }
  return target
}

function preview(parent, title, value) {
  if (value !== null && typeof value === "object") tree(disclosure(parent, title), value)
  else el("small", title + " · " + String(value), parent)
}

// Structured fields support the shared visual editor and explicit typed paste.
function structuredField(parent, title, initial, spec) {
  var box = el("fieldset", undefined, parent)
  el("legend", title, box)
  var array = spec && spec.type === "array"
  var fixed = spec && ["array", "object"].includes(spec.type)
  var value = initial === undefined ? array ? [] : {} : initial
  var host = el("div", undefined, box)
  var visual
  function draw() {
    host.replaceChildren()
    visual = null
    if (value !== null && typeof value === "object") {
      visual = el("mini-a-data-editor", undefined, host)
      try { visual.value = value } catch (error) {
        visual.remove()
        visual = null
        tree(host, value, true)
        el("p", "This value exceeds the visual editor limit. Use Paste a value to replace it.", host)
      }
    } else tree(host, value)
  }
  draw()
  var paste = disclosure(box, "Paste a value")
  var format = field(paste, "Input format", testerFormats.concat("text"))
  var source = textArea(paste, "Value")
  button(paste, "Use value", async function() {
    var parsed = (await api("convert", { source: source.value, from: format.value, to: "json" })).value
    if (fixed && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed) !== array)) throw Error("Enter " + (array ? "an array" : "a map") + " for " + title)
    value = parsed
    draw()
    paste.open = false
  })
  box.read = function() {
    if (visual && !visual.valid) throw Error("Correct the fields in " + title)
    return visual ? visual.value : value
  }
  return box
}

function schemaForm(parent, schema, draft) {
  return mcpArguments(parent, schema || { type: "object" }, {
    draft: draft, editor: structuredField, preview: preview, optional: host => disclosure(host, "Optional arguments")
  })
}

// The stored snapshot contains only the request and captured output, with no connection configuration.
function resultPayload(result) {
  if (result !== null && typeof result === "object" && own(result, "structuredContent")) return result.structuredContent
  if (!Array.isArray(result?.content)) return result
  if (result.content.every(block => block?.type === "text")) return result.content.map(block => block.text).join("\n")
  return result.content
}

function saveJson(name, value) {
  downloadDiagramBlob(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }), name.replace(/[^\w.-]/g, "-") + ".json")
}

function importFile(parent, title, read) {
  var input = field(parent, title)
  input.type = "file"
  input.accept = ".json,application/json"
  input.onchange = async function() {
    try {
      if (!input.files.length) return
      if (input.files[0].size > 6 * 1024 * 1024) throw Error("Choose a JSON file smaller than 6 MiB")
      await read(JSON.parse(await input.files[0].text()))
    } catch (error) { notice(error.message, true) }
    finally { input.value = "" }
  }
}

// Use OpenAF's Markdown highlighter and theme; supplement languages absent from its bundle.
function sourceLanguage(name) {
  name = name === "pretty" ? "json" : name
  var hl = window.hljs
  if (!hl || hl.getLanguage(name)) return name
  if (name === "slon" || name === "toon") {
    hl.registerLanguage(name, function(h) {
      var key = { scope: "attr", match: /"(?:\\.|[^"\\])*"(?=\s*:)|'(?:\\.|[^'\\])*'(?=\s*:)|\b[\w.-]+(?=\s*[:\[])/ }
      var fields = { scope: "attr", begin: /\{/, end: /\}/ }
      var parts = [key, h.QUOTE_STRING_MODE, h.APOS_STRING_MODE, { scope: "literal", match: /\b(?:true|false|null)\b/ }, h.C_NUMBER_MODE]
      if (name === "toon") parts.unshift(fields)
      return { contains: parts }
    })
  } else if (name === "mermaid") {
    hl.registerLanguage(name, function(h) {
      return { keywords: "sequenceDiagram participant actor as par and end loop opt alt else Note over right left of autonumber",
        contains: [h.QUOTE_STRING_MODE, h.COMMENT(/%%/, /$/), { scope: "symbol", match: /--?>>?|<<-?-|--?x/ }] }
    })
  }
  return name
}

// Copy and export the selected representation directly from its value, including collapsed rows.
function resultActions(parent, selected, response) {
  var bar = el("div", undefined, parent)
  bar.className = "copy-actions show"
  bar.setAttribute("role", "group")
  bar.setAttribute("aria-label", "Result actions")
  function action(icon, label, execute) {
    var control = miniAResultButton(icon, label)
    bar.append(control)
    control.onclick = async function() {
      try { await execute(control) } catch (error) { notice(error.message, true) }
    }
  }
  action("copy", "Copy result", async function(control) {
    await copyToClipboard(selected().text)
    miniAConfirmCopy(control)
  })
  if (response) action("copyAll", "Copy full MCP response", async function(control) {
    await copyToClipboard(JSON.stringify(response, null, 2))
    miniAConfirmCopy(control)
  })
  action("download", "Download result", function() {
    var value = selected()
    var types = { json: "application/json", yaml: "application/yaml", mermaid: "text/plain", md: "text/markdown" }
    downloadDiagramBlob(new Blob([value.text], { type: (types[value.format] || "text/plain") + ";charset=utf-8" }),
      "result." + (value.format === "mermaid" ? "mmd" : value.format))
  })
}

// Highlight the initial preview. Reveal the remaining source without tokenizing a multi-MiB document on the UI thread.
function sourceBlock(parent, source, format, ownActions) {
  var language = sourceLanguage(format)
  var box = el("div", undefined, parent)
  box.className = "tester-source"
  var pre = el("pre", undefined, box)
  var end = Math.min(source.length, 32768)
  if (end < source.length) {
    var line = source.lastIndexOf("\n", end - 1)
    if (line >= 0) end = line + 1
    else if (/[\uD800-\uDBFF]/.test(source.charAt(end - 1))) end--
  }
  var code = el("code", source.slice(0, end), pre)
  code.className = "language-" + language
  if (window.hljs?.getLanguage(language)) window.hljs.highlightElement(code)
  code.classList.toggle("hljs_dark", isDark())

  // Keep the scroll position at the start of the newly revealed text.
  if (end < source.length) {
    pre.classList.add("large-source")
    var more = button(box, "Show more", function() {
      var tail = document.createTextNode(source.slice(end))
      pre.append(tail)
      more.remove()
      pre.tabIndex = 0
      pre.focus({ preventScroll: true })
      var start = document.createRange()
      start.setStart(tail, 0)
      start.setEnd(tail, 1)
      pre.scrollTop += start.getBoundingClientRect().top - pre.getBoundingClientRect().top
    })
  }
  if (ownActions !== false) resultActions(box, () => ({ text: source, format: language }))
  return box
}

// Handle sequence sources returned directly by a tool or inside an unlabelled Markdown fence.
function isSequenceSource(source) {
  return typeof source === "string" && /^\s*(?:%%[^\n]*\n\s*)*sequenceDiagram\b[^\S\n]*(?:\r?\n|$)/.test(source)
}

// Load the locally installed Mermaid bundle on first use; the event table works independently.
var mermaidLoad
var diagramSequence = 0
async function diagram(host, source) {
  var output = el("div", undefined, host)
  var raw = disclosure(host, "Diagram source")
  raw.addEventListener("toggle", function() {
    if (raw.open && raw.children.length === 1) sourceBlock(raw, source, "mermaid")
  })
  if (!tester.mermaid) {
    output.textContent = "Install the Mermaid oPack to enable diagram previews."
    return
  }
  var generation = 0
  output.dataset.testerDiagram = ""
  output.refreshDiagram = async function() {
    var version = ++generation
    try {
      if (source.length > 48000 || /^\s*---|%%\s*\{/m.test(source)) throw Error("Diagram configuration or size is unsupported")
      if (!mermaidLoad) mermaidLoad = new Promise(function(resolve, reject) {
        var script = el("script")
        script.src = "/mermaid.js"
        script.onload = resolve
        script.onerror = function() {
          mermaidLoad = null
          reject(Error("Mermaid could not load"))
        }
        document.head.append(script)
      })
      await mermaidLoad
      window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, theme: isDark() ? "dark" : "default", flowchart: { htmlLabels: false } })
      await window.mermaid.parse(source)
      var result = await window.mermaid.render("testerDiagram" + (++diagramSequence), source)
      if (output.isConnected && generation === version) {
        output.replaceChildren()
        renderMermaidPreview(output, result.svg)
      }
    } catch (error) {
      if (generation === version) output.textContent = "Could not render the diagram. " + String(error.message || error).split("\n").slice(0, 3).join(" ").slice(0, 320)
    }
  }
  await output.refreshDiagram()
}

function markdown(parent, text, openRelative) {
  if (isSequenceSource(text)) return diagram(parent, text.trim())
  var article = el("article", undefined, parent)
  article.className = "page-preview"
  studioMarkdown(text, article, openRelative)
  article.querySelectorAll("pre").forEach(function(pre) {
    var lang = pre.dataset.language
    var source = pre.textContent
    if (lang === "sequencediagram" && !isSequenceSource(source)) source = "sequenceDiagram\n" + source
    var mermaid = lang === "mermaid" || lang === "sequencediagram" || ((!lang || lang === "text") && isSequenceSource(source))
    if (!mermaid && !testerFormats.includes(lang)) return
    var host = el("div")
    pre.replaceWith(host)
    if (mermaid) diagram(host, source)
    else sourceBlock(host, source, lang)
  })
}

// Parse large JSON text locally so the result does not have to fit in a second HTTP request.
function inspectDocument(source) {
  if (source.length >= 1024 * 1024) {
    try {
      var fence = /^\s*(`{3,}|~{3,})json[ \t]*\r?\n([\s\S]*?)\r?\n\1\s*$/i.exec(source)
      return { format: "json", value: JSON.parse(fence ? fence[2] : source) }
    } catch (invalidJson) {
      if (source.length >= 8 * 1024 * 1024) return { format: "raw" }
    }
  }
  return api("detect", { source: source }).catch(() => ({ format: "raw" }))
}

// Normalize a tool document only for presentation. The capture remains the source for replay and accounting.
function inspector(parent, result, envelope) {
  var controls = el("div", undefined, parent)
  controls.className = "row"
  var full = envelope ? check(controls, "Full MCP response") : null
  var formats = field(controls, "Display", [])
  var output = el("div", undefined, parent)
  var payload = envelope ? resultPayload(result) : result
  var detection
  var generation = 0

  // Keep the received text accessible even when detection or a serializer fails.
  async function render(reset) {
    var version = ++generation
    var value = full?.checked ? result : payload
    function rawSource() {
      return typeof value === "string" ? value : JSON.stringify(value, null, 2)
    }
    var doc = { format: "json", value: value }
    if (typeof value === "string") {
      if (!detection) detection = inspectDocument(value)
      doc = await detection
    }
    if (version !== generation) return
    if (reset) {
      var prior = formats.value
      formats.replaceChildren()
      var choices = doc.format === "raw" ? ["Raw"] : ["Tree", "Raw"].concat(testerFormats.map(f => f.toUpperCase()))
      choices.forEach(choice => { el("option", choice, formats).value = choice })
      formats.value = choices.includes(prior) ? prior : choices[0]
    }
    output.replaceChildren()
    var format = formats.value
    var selected
    if (format === "Raw") {
      var language = doc.format === "raw" ? "txt" : doc.format
      var rawText = rawSource()
      sourceBlock(output, rawText, language, false)
      selected = () => ({ text: rawText, format: language })
    } else if (format === "Tree") {
      tree(output, doc.value)
      selected = () => ({ text: JSON.stringify(doc.value, null, 2), format: "json" })
    } else {
      try {
        var converted = format === "JSON" ? { text: JSON.stringify(doc.value, null, 2) } :
          await api("convert", { value: doc.value, textOnly: true, to: format.toLowerCase() })
        if (version !== generation) return
        sourceBlock(output, converted.text, format.toLowerCase(), false)
        selected = () => ({ text: converted.text, format: format.toLowerCase() })
      } catch (error) {
        if (version !== generation) return
        formats.value = "Raw"
        rawText = rawSource()
        sourceBlock(output, rawText, "txt", false)
        selected = () => ({ text: rawText, format: "txt" })
      }
    }
    resultActions(output, selected, envelope ? result : null)
  }
  formats.onchange = () => render(false)
  if (full) full.onchange = () => render(true)
  render(true)
}

// The renderer receives only presentation helpers and session-owned measurements.
var callViews = MiniACallViews({ el: el, button: button, disclosure: disclosure, table: dataTable, chart: metricChart, diagram: diagram })
