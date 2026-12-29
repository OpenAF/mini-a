// Source metadata is untrusted, including on imported and replayed conversations.
var MiniASources = (function() {
  // Match complete final messages in order, even when two turns have identical answers.
  function transform(text, events, render, answer) {
    var position = 0
    var output = ""
    events.forEach(function(event, index) {
      if (event.event !== "final" || !event.message) return
      var at = text.indexOf("\n" + event.message + "\n", position)
      if (at < 0) return
      output += render(text.slice(position, at + 1))
      output += answer(event.message, event.sources, index)
      position = at + event.message.length + 1
    })
    return output + render(text.slice(position))
  }

  // Never treat a stored URL as an instruction or an implicit network request.
  function link(value) {
    if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return ""
    try {
      var url = new URL(value)
      if (!url.username && !url.password) return url.href
    } catch (ignore) {}
    return ""
  }

  // Include a line range only when the source provides it.
  function label(row) {
    var path = row.page || row.reference || row.id || link(row.sourceUrl)
    if (row.line) path += ":" + row.line + (row.endLine > row.line ? "–" + row.endLine : "")
    if (row.id && row.page) path = row.id + " · " + path
    if (row.runId) path = row.runId + (row.source ? "/" + row.source : "") + " · " + path
    if (row.tool) path = row.tool + " · " + path
    return "[" + row.number + "] " + path + (row.cited === false ? " (uncited)" : "")
  }

  // Filter auto mode without renumbering a sparse selection.
  function rows(report, all) {
    if (!Array.isArray(report?.citations)) return []
    return report.citations.filter(row => row && Number.isInteger(row.number) && (all || row.cited || report.mode === "always"))
  }

  // Export plain source references without exposing uncited passages in auto mode.
  function footer(report) {
    var lines = rows(report).map(function(row) {
      var url = link(row.sourceUrl)
      return label(row) + (url && row.page ? " " + url : "")
    })
    if (Array.isArray(report?.unresolvedCitations) && report.unresolvedCitations.length) lines.push("Unresolved references: [" + report.unresolvedCitations.join(", ") + "]")
    if (report?.truncated) lines.push("Source list limit reached.")
    if (!lines.length && report?.mode === "always") lines.push("No sources recorded.")
    if (!lines.length) return ""
    return "\n\n**Sources**\n\n" + lines.map(function(line) {
      var prefix = /^\[\d+\] /.exec(line)
      var marker = prefix ? prefix[0] : ""
      var locator = line.slice(marker.length).replace(/[\x00-\x1f]/g, " ")
      return "- " + marker + locator.replace(/([\\`*_[\]<>])/g, "\\$1")
    }).join("\n")
  }

  // Preserve the Markdown answer and append its own references on copy and export.
  function exportText(text, events) {
    return transform(text, events, part => part, (body, report) => body + footer(report))
  }

  // Keep the source panel outside Markdown and diagram parsing.
  function conversation(text, events, render) {
    if (!events.some(event => event.sources)) return render(text)
    return transform(text, events, render, function(body, report, index) {
      if (!report) return render(body)
      return '<section data-source-answer="' + index + '">' + render(body) + '</section>'
    })
  }

  // Construct all evidence and errors with text nodes.
  function add(parent, tag, text) {
    var node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }

  // Read only a server-issued turn and number, never a path from the browser.
  async function openPage(button, output, turn, number) {
    button.disabled = true
    output.textContent = "Loading page…"
    try {
      var response = await fetch(resolveAppUrl("result"), {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ request: "source", uuid: currentSessionUuid || window.mini_a_session_uuid, turn: turn, number: number })
      })
      var data = await response.json()
      if (data.error || typeof data.text !== "string") throw new Error(data.error || "Page unavailable.")
      output.textContent = (data.changed ? "Revision changed since this answer. " : "") + "Current page · starting at line " + data.start + " of " + data.total
      add(output, "pre", data.text)
      button.textContent = "Refresh page"
    } catch (error) {
      output.textContent = error.message
      button.textContent = "Retry opening page"
    } finally {
      button.disabled = false
    }
  }

  // Bind links only in rendered prose. Leave existing links, literal code and diagrams intact.
  function inline(root, targets, panel) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    var nodes = []
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement.closest("code, pre, a, button, textarea, script, style, svg, math, .katex, .mermaid")) nodes.push(walker.currentNode)
    }
    nodes.forEach(function(node) {
      var text = node.nodeValue
      var offset = 0
      var parts = document.createDocumentFragment()
      for (var match of text.matchAll(/\[(\d{1,9}(?:\s*,\s*\d{1,9})*|[a-f0-9]{64})\]/g)) {
        if (/[\w$]/.test(text.charAt(match.index - 1))) continue
        var ids = match[1].split(/\s*,\s*/)
        if (!ids.some(id => targets.has(id))) continue
        parts.append(text.slice(offset, match.index))
        ids.forEach(function(id) {
          var target = targets.get(id)
          if (!target) {
            parts.append("[" + id + "]")
            return
          }
          var button = add(parts, "button", "[" + id + "]")
          button.type = "button"
          button.className = "citation-link"
          button.title = target.firstChild.textContent
          button.setAttribute("aria-label", "Show source " + id)
          button.onclick = function() {
            panel.open = true
            target.open = true
            target.firstChild.focus()
            target.scrollIntoView({ block: "nearest" })
          }
        })
        offset = match.index + match[0].length
      }
      if (offset) {
        parts.append(text.slice(offset))
        node.replaceWith(parts)
      }
    })
  }

  // Each answer owns its disclosure and reference targets, including in Advanced readers.
  function attach(root, report, all) {
    if (!report || root.querySelector(".citation-panel")) return
    var items = rows(report, all)
    var missing = Array.isArray(report.unresolvedCitations) ? report.unresolvedCitations : []
    if (!items.length && !missing.length && !report.truncated && report.mode !== "always" && !all) return
    var panel = document.createElement("details")
    panel.className = "citation-panel"
    panel.open = !!all
    add(panel, "summary", "Sources (" + items.length + ")" + (missing.length ? " · " + missing.length + " unresolved" : ""))
    var targets = new Map()
    items.forEach(function(row) {
      var card = add(panel, "details", "")
      add(card, "summary", label(row))
      if (row.cited) {
        targets.set(String(row.number), card)
        if (row.id) targets.set(row.id, card)
      }
      if (row.revision) add(card, "small", "Saved revision " + row.revision)
      add(card, "pre", row.excerpt || "No excerpt was supplied.")
      if (row.clipped) add(card, "p", "Excerpt truncated.")
      var url = link(row.sourceUrl)
      if (url) {
        var anchor = add(card, "a", "Open original")
        anchor.href = url
        anchor.target = "_blank"
        anchor.rel = "noopener noreferrer"
      }
      var copy = add(card, "button", "Copy reference")
      copy.type = "button"
      copy.onclick = async function() {
        try {
          await navigator.clipboard.writeText(label(row) + (url ? " " + url : ""))
          copy.textContent = "Copied"
        } catch (error) {
          copy.textContent = "Copy failed · Retry"
        }
      }
      if (row.type === "wiki" && row.page && report.turn) {
        var open = add(card, "button", "Open page")
        open.type = "button"
        var output = add(card, "div", "")
        output.setAttribute("aria-live", "polite")
        open.onclick = () => openPage(open, output, report.turn, row.number)
      }
    })
    if (missing.length) add(panel, "p", "Unresolved references: [" + missing.join(", ") + "]")
    if (report.truncated) add(panel, "p", "Source list limit reached.")
    if (!items.length && !missing.length) add(panel, "p", "No sources recorded.")
    inline(root, targets, panel)
    root.append(panel)
  }

  return { attach: attach, conversation: conversation, footer: footer, exportText: exportText }
})()
