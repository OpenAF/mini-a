// One registry per top-level goal. Never put source metadata in the model's saved messages.
function MiniACitations(mode) {
  this.mode = String(mode === undefined ? "auto" : mode).trim().toLowerCase()
  if (!["auto", "always", "strict", "off"].includes(this.mode)) throw new Error("Use citations=auto, always, strict or off")
  this.rows = []
  this.remaining = 96000
  this.lock = new java.util.concurrent.locks.ReentrantLock()
}

// Ignore code, link labels, reference definitions and array subscripts. Keep adjacent markers.
MiniACitations.markers = function(text, replace) {
  var fence
  return text.split("\n").map(function(line) {
    var delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (delimiter && delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = undefined
      return line
    }
    if (delimiter) fence = delimiter[1]
    if (delimiter || /^(?:    |\t|\s*\[[^\]]+\]:)/.test(line)) return line
    return line.replace(/(`+).*?\1|\\\[|<[^>]*>|!?\[[^\]]*\]\([^)]*\)|\[(\d{1,9}(?:\s*,\s*\d{1,9})*|[a-f0-9]{64})\](?!\(|\[[a-zA-Z])/g,
      function(match, code, ids, offset) {
        if (!ids || /[\w$]/.test(line.charAt(offset - 1))) return match
        return replace(ids.split(/\s*,\s*/), match, line)
      })
  }).join("\n")
}

// Keep only public locators and bounded literal excerpts. Restricted reads never acquire a local path.
MiniACitations.prototype.add = function(item, local, manager, tool) {
  if (this.rows.length >= 128) {
    this.truncated = true
    return
  }
  var row = { number: this.rows.length + 1, type: local ? "wiki" : "mcp" }
  var passage = item.passage || {}
  function field(key, value) {
    if (typeof value === "string" && value.length && value.length <= 2048 && !/[\x00-\x1f\x7f]/.test(value)) row[key] = value
  }
  field("reference", item.reference)
  if (item.reference && !row.reference) return
  if (!row.reference) {
    field("page", item.page || item.path || (local && /^wiki:/.test(item.ref) ? item.ref.slice(5) : undefined))
    field("wiki", item.wiki || passage.wiki)
    field("revision", item.revision || passage.revision)
    field("id", item.id)
    field("runId", item.runId)
    field("source", item.source)
    if (row.runId || row.id && !row.page && local) row.type = "discovery"
    var start = item.line || item.lineStart || passage.lineStart
    var end = item.endLine || item.lineEnd || passage.lineEnd
    if (Number.isInteger(start) && start > 0) row.line = start
    if (Number.isInteger(end) && end >= row.line) row.endLine = end
    var url = item.sourceUrl || item.citation || item.url
    if (local && manager && manager._decorateEntry && row.page) {
      url = item[manager._sourceField] || url || manager._decorateEntry({ path: row.page })[manager._sourceField]
    }
    if (typeof url === "string" && /^https?:\/\/[^\s/@\\]+(?:[/?#][^\s<>]*)?$/i.test(url)) field("sourceUrl", url)
  }
  if (!local) field("tool", tool)
  if (!row.page && !row.reference && !row.sourceUrl && !row.id) return
  // A generic search record identifier alone need not represent a source.
  if (!local && !row.page && !row.reference && !row.sourceUrl && !item.excerpt && !item.quote) return
  var excerpt = item.excerpt || item.body || item.content || item.quote || item.snippet || item.description || item.summary
  if (typeof excerpt === "string") {
    row.excerpt = excerpt.slice(0, Math.min(this.remaining, 16000)).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, " ")
    this.remaining -= row.excerpt.length
    if (row.excerpt.length < excerpt.length || item.clipped || item.truncated) row.clipped = true
  }
  this.rows.push(row)
  return row.number
}

// Renumber local answer references together with their records, without changing cached tool payloads.
MiniACitations.prototype.packet = function(value, local, manager, tool) {
  var self = this
  var out = Array.isArray(value) ? value.slice() : Object.assign({}, value)
  function number(item) {
    if (!item || typeof item !== "object") return item
    var n = self.add(item, local, manager, tool)
    if (n === undefined) {
      if (item.number === undefined) return item
      var unnumbered = Object.assign({}, item)
      delete unnumbered.number
      return unnumbered
    }
    var next = Object.assign({}, item, { number: n })
    if (Array.isArray(item.supportingContext)) next.supportingContext = item.supportingContext.map(number)
    return next
  }
  if (Array.isArray(out.citations) && out.citations.some(c => c && typeof c === "object")) {
    out.citations = out.citations.map(number)
    if (typeof out.answer === "string") {
      out.answer = MiniACitations.markers(out.answer, function(ids, match) {
        var mapped = ids.map(id => out.citations[Number(id) - 1]?.number)
        if (ids.some(id => id.length === 64)) return match
        return mapped.map(n => n ? "[" + n + "]" : "[source unavailable]").join("")
      })
    }
    if (out.guidance) out.guidance = Object.assign({}, out.guidance, { relatedPassage: out.citations[out.guidance.relatedPassage - 1]?.number })
  }
  if (out.ontologyLookup && Array.isArray(out.ontologyLookup.citations)) {
    out.ontologyLookup = Object.assign({}, out.ontologyLookup, { citations: out.ontologyLookup.citations.map(number) })
  }
  if (Array.isArray(out.evidence)) out.evidence = out.evidence.map(number)
  if (Array.isArray(out.results)) out.results = out.results.map(number)
  if (Array.isArray(out)) return out.map(number)
  if (out.body || out.reference || out.path && typeof out.content === "string") return number(out)
  return out
}

// Decorate the model-facing MCP copy after caching. Ignore unrelated tools and protocol errors.
MiniACitations.prototype.tool = function(result, name, params, local, manager) {
  params = params || {}
  var op = name === "wiki" ? params.operation || params.op : name
  if (this.mode === "off" || !result || result.error || result.isError || result.ok === false) return result
  var wiki = /^(?:wiki[._-])?(?:read|retrieve|search|answer)$/.test(op)
  if (local && (!wiki || name !== "wiki")) return result
  if (local && wiki) this.attempted = true
  this.lock.lock()
  try {
    var text = Array.isArray(result.content) && result.content.length === 1 && result.content[0].text
    var structured = result.structuredContent
    if (!structured && !wiki && text && !text.includes('"citations"')) return result
    var data = structured || (text ? JSON.parse(text) : result)
    if (!data || typeof data !== "object" || data.error || data.ok === false) return result
    if (!wiki && !Array.isArray(data.citations)) return result
    // A restricted read can return only the excerpt. Reuse its previously disclosed handle.
    var handle = params.reference || params.path
    if (!local && op === "read" && typeof data.content === "string" && handle &&
        this.rows.some(row => row.reference === handle)) {
      data = Object.assign({}, data, { reference: handle })
    }
    var before = this.rows.length
    var packet = this.packet(data, local, manager, name)
    if (before === this.rows.length && !this.truncated) return result
    if (!text && !structured) return packet
    var output = Object.assign({}, result)
    if (structured) output.structuredContent = packet
    if (text && (!structured || text.trim().startsWith("{"))) {
      output.content = [Object.assign({}, result.content[0], { text: JSON.stringify(packet) })]
    }
    return output
  } catch (ignoreNonJson) {
    return result
  } finally {
    this.lock.unlock()
  }
}

// Resolve references against this goal only. Unknown markers cannot become links.
MiniACitations.prototype.resolve = function(answer) {
  if (this.mode === "off" || this.mode === "auto" && !this.rows.length && !this.attempted) return
  var rows = this.rows
  var used = new Set()
  var unknown = new Set()
  function scan(value) {
    if (typeof value === "string") {
      MiniACitations.markers(value, function(ids, match) {
        ids.forEach(function(id) {
          var row = id.length === 64 ? rows.find(r => r.id === id) : rows[Number(id) - 1]
          if (row) used.add(row.number)
          else if (unknown.size < 100) unknown.add(id)
        })
        return match
      })
    } else if (value && typeof value === "object") Object.keys(value).forEach(key => scan(value[key]))
  }
  scan(answer)
  if (this.mode === "strict" && (unknown.size || !used.size)) {
    var error = new Error("Citation check failed. " + (unknown.size ? "Unresolved references: [" + Array.from(unknown).join(", ") + "]" : "No resolvable source was cited."))
    error.citationFailure = true
    throw error
  }
  if (!rows.length && !unknown.size && this.mode !== "always") return
  return { mode: this.mode, citations: rows.map(row => Object.assign({}, row, { cited: used.has(row.number) })),
    unresolvedCitations: Array.from(unknown), truncated: this.truncated === true }
}

// A plain locator is also suitable for terminals without link support.
MiniACitations.label = function(row) {
  var range = row.line ? ":" + row.line + (row.endLine > row.line ? "-" + row.endLine : "") : ""
  var label = row.page ? row.page + range : row.reference || row.sourceUrl || row.id
  if (row.id && row.page) label = row.id + " · " + label
  if (row.runId) label = row.runId + (row.source ? "/" + row.source : "") + " " + label
  if (row.tool) label = row.tool + " · " + label
  if (row.sourceUrl && row.sourceUrl !== label) label += " · " + row.sourceUrl
  return "[" + row.number + "] " + label + (row.cited ? "" : " (uncited)")
}

// Keep the normal answer compact. /sources all includes the other supplied passages.
MiniACitations.list = function(report, all) {
  if (!report || !Array.isArray(report.citations)) return ""
  var lines = report.citations.filter(row => all || row.cited || report.mode === "always").map(MiniACitations.label)
  if (report.unresolvedCitations?.length) lines.push("Unresolved references: [" + report.unresolvedCitations.join(", ") + "]")
  if (report.truncated) lines.push("Source list limit reached.")
  if (!lines.length && (all || report.mode === "always")) lines.push("No sources recorded.")
  return lines.length ? "\n\nSources\n\n- " + lines.join("\n- ") : ""
}
