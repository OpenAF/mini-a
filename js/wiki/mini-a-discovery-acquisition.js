// Local acquisition helpers never invoke a model or execute text from a source.
var MiniADiscoveryAcquisition = (function() {
  var identifier = MiniADiscoveryPolicy.identifier

  // Keep file and parser failures independent of the protected filename and contents.
  function check(condition, code) {
    if (!condition) throw { discoveryCode: code }
  }

  // Bind a reviewed UTF-8 document to a revision. The caller cannot supply a path.
  function validate(source, cfg, policy) {
    var doc = source.document
    check(isMap(doc) && Object.keys(doc).every(k => ["path", "sha256", "lineage", "lines", "reviewer"].includes(k)), "invalid_document")
    check(isString(doc.path) && doc.path.startsWith("/") && /\.(md|txt)$/i.test(doc.path) &&
      isString(doc.sha256) && /^[a-f0-9]{64}$/.test(doc.sha256) && identifier(doc.lineage), "invalid_document")
    check(isArray(doc.lines) && doc.lines.length <= (source.maxRows || 100) &&
      doc.lines.every(n => isNumber(n) && Math.floor(n) === n && n >= 1 && n <= 65536), "invalid_lines")
    check(!doc.path.startsWith(policy.store + "/") && !/\/discovery-[a-f0-9]{20}\.md$/i.test(doc.path) &&
      new MiniAFileAccess(cfg.fileallow).allows(doc.path), "document_denied")
    if (isDef(doc.reviewer)) {
      check(identifier(doc.reviewer) && source.publicRelease === true && policy.publish === true &&
        doc.path.startsWith(policy.root + "/") && /^[a-zA-Z0-9_-]+\.md$/.test(doc.path.slice(policy.root.length + 1)), "invalid_enrichment")
    }
    check(Object.keys(source).every(k => ["id", "domain", "document", "inventory", "publicRelease", "ownerRelease",
      "retention", "maxResponseBytes", "maxRows", "perMinute"].includes(k)), "invalid_document_policy")
  }

  // No symlink traversal. Hash the exact bytes that are parsed, with a bounded read.
  function bytes(path, cap) {
    var file = new java.io.File(path)
    check(String(file.getCanonicalPath()) === path && file.isFile() && file.length() <= cap, "document_denied")
    var input = java.nio.file.Files.newInputStream(file.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)
    try {
      var data = input.readNBytes(cap + 1)
      check(data.length <= cap, "response_limit")
      return data
    } finally {
      input.close()
    }
  }

  // Review and collection share the same exact statement grammar.
  function statement(text) {
    var match = /^(?:[-*] )?(?:manual: )?([A-Za-z0-9_-]+) (maps to|does not map to|precedes|requires|is a|is an alias of|is a subtype of|has maximum cardinality|on failure|has outcome|when) ([A-Za-z0-9_-]+)\.?$/.exec(text.trim())
    if (!match || !identifier(match[1]) || !identifier(match[3])) return
    var predicate = {
      "maps to": "mapsTo", "does not map to": "notMapsTo", precedes: "nextStep",
      requires: "requires", "is a": "type", "is an alias of": "aliasOf",
      "is a subtype of": "subClassOf", "has maximum cardinality": "maxCardinality",
      "on failure": "onFailure", "has outcome": "outcome", when: "condition"
    }[match[2]]
    return { subject: match[1], predicate: predicate, object: match[3] }
  }

  // Recognize IETF plain text by its name and masthead. A mention is not a dependency.
  function rfcRows(text, name) {
    var id = /(?:^|\/)rfc([1-9]\d{0,4})\.txt$/i.exec(name)
    if (!id || text.length > 1048576 || /^(?: {0,3})(?:```|~~~)|<!--|<(?:pre|script|code|details)\b/im.test(text)) return []
    var header = /^[\s\uFEFF]*Internet Engineering Task Force \(IETF\)[^\n]*\nRequest for Comments: +(\d+)\b/.exec(text)
    if (!header || header[1] !== id[1]) return []
    var abstract = /^Abstract\s*$/m.exec(text.slice(0, 2048))
    if (!abstract) return []
    var raw = text.slice(0, abstract.index)
    var title = /\n {5,}([^\s][^\r\n]{0,100})\s*$/.exec(raw)
    if (!title) return []
    var doc = "RFC" + id[1]
    var rows = []
    var seen = new Set()

    // Keep distinct predicates and direction, including multiple predecessors per header.
    function emit(subject, predicate, object, at, quote, context, recognizedAt) {
      var key = JSON.stringify([subject, predicate, object])
      if (seen.has(key) || subject === object || rows.length >= 192 || quote.length > 800 || at < 0) return
      seen.add(key)
      rows.push({ subject: subject, predicate: predicate, object: object, start: at,
        end: at + quote.length, recognizedAt: recognizedAt || at + quote.length, context: doc + " / " + context })
    }

    var label = title[1].trim()
    emit(doc, "hasTitle", label, raw.lastIndexOf(label), label, "Title")
    var field = /^(Obsoletes|Updates): +([0-9, ]+)(?:[^\n]*\n {10,15}(\d[\d, ]*))?/gm
    var m
    while ((m = field.exec(raw))) {
      var values = (m[2] + (m[3] || "")).replace(/ /g, "")
      if (!/^\d{1,5}(,\d{1,5})*$/.test(values)) continue
      var from = 0
      values.split(",").forEach(function(n) {
        var pos = m[0].indexOf(n, from)
        if (pos < 0) return
        from = pos + n.length
        emit(doc, m[1].toLowerCase(), "RFC" + n, m.index + pos, n, m[1])
      })
    }

    // Only numbered bibliography sections count. Require matching RFC and DOI numbers.
    var section = /^(?:\d+\.)+ +([^\r\n]+)|^(?:Appendix [A-Z]\.|Acknowledgments|Authors?' Addresses)/gm
    var kind
    var firstRef = text.length
    var begin = 0
    var previous
    while ((m = section.exec(text))) {
      if (kind) references(begin, m.index, kind, previous)
      previous = m[1]
      kind = previous === "Normative References" ? "normativelyReferences" :
        previous === "Informative References" ? "informativelyReferences" : __
      if (kind) firstRef = Math.min(firstRef, m.index)
      begin = section.lastIndex
    }
    if (kind) references(begin, text.length, kind, previous)

    // Bind only the identifying span. Titles of cited documents may mention other RFCs.
    function references(start, end, predicate, heading) {
      var range = text.slice(start, end)
      var re = /\bRFC[ \r\n]+(\d{1,5}),[ \r\n]+DOI[ \r\n]+10\.17487\/RFC0*(\d{1,5})\b/g
      var hit
      while ((hit = re.exec(range)) && rows.length < 192) {
        if (hit[1] === hit[2] && hit[0].length <= 160) {
          emit(doc, predicate, "RFC" + hit[1], start + hit.index, hit[0].split(",")[0], heading, start + re.lastIndex)
        }
      }
    }

    // Classify only direct children of an explicit definition section. Ignore the indented TOC.
    var sections = Object.create(null)
    var definition = /^((?:\d+\.)+)  ([^\r\n]{1,120})\r?$/gm
    while ((m = definition.exec(text)) && m.index < firstRef) {
      var index = m[1].slice(0, -1)
      var path = index.split(".")
      path.pop()
      var parent = sections[path.join(".")]
      path.pop()
      var grand = sections[path.join(".")]
      var term = m[2]
      sections[index] = term
      var at = m.index + m[1].length + 2
      if (parent === "Method Definitions" && /^[A-Z][A-Z_-]+$/.test(term)) {
        emit(doc, "definesMethod", term, at, term, parent)
      } else if (grand === "Status Codes" && /^.+ [1-5]xx$/.test(parent) && /^[1-5]\d\d [A-Za-z -]+$/.test(term) &&
          term[0] === parent.slice(-3)[0]) {
        emit(term, "statusClass", parent, at, term, grand)
      } else if (grand === "Cache-Control" && /^(Request|Response) Directives$/.test(parent) && /^[a-z][a-z-]+$/.test(term)) {
        emit(grand, parent === "Request Directives" ? "requestDirective" : "responseDirective", term, at, term, parent)
      } else if (parent === "Frame Definitions" && /^[A-Z][A-Z_]+$/.test(term)) {
        emit(label, "definesFrame", term, at, term, parent)
      } else if (parent === "Transfer Codings" && /^[A-Za-z-]+ Transfer Coding$/.test(term)) {
        emit(label, "definesTransferCoding", term.split(" ")[0].toLowerCase(), at, term, parent)
      }
    }

    // Match direct affirmative statements about the titled protocol, including RFC line wraps.
    if (/^HTTP\/\d+(?:\.\d+)?$/.test(label)) {
      var sentence = /(?:^   |\.  )(HTTP\/\d+(?:\.\d+)? (?:relies on ([A-Z][A-Z0-9-]+) (?:to provide|version \d+ as the underlying transport)|uses ([A-Z][A-Z0-9-]+) to compress|is a connection-oriented application-layer protocol that runs\s+over a ([A-Z][A-Z0-9-]+) connection))/gm
      while ((m = sentence.exec(text)) && m.index < firstRef) {
        if (!m[1].startsWith(label + " ")) continue
        emit(label, m[2] ? "reliesOn" : m[3] ? "uses" : "runsOver", m[2] || m[3] || m[4],
          m.index + m[0].length - m[1].length, m[1], "Protocol")
      }
    }
    return rows
  }

  // Check HTML outside closed Markdown examples. Keep the original body for all citations.
  // Closed examples become empty lines on request, so line numbers still match the page.
  function outsideExamples(raw, keepLines) {
    if (!raw.includes("<") || raw.length > 2097152) return raw

    // CLI tables often use a literal angle-bracket placeholder inside a short code span.
    // Require one unambiguous pair on the line and leave surrounding HTML untouched.
    raw = raw.replace(/^([^`\r\n]*)`([^`<>\r\n]{0,80})<code>`(?=[^`\r\n]*\r?$)/gim, "$1`$2value`")
    if (!raw.includes("```") && !raw.includes("~~~")) return raw
    var marker
    var start
    var offset = 0
    var chunks = []
    var lines = raw.split("\n")
    var header = lines[0].trim() === "---"
    for (var i = 0; i < lines.length; i++) {
      if (header) {
        if (i && lines[i].trim() === "---") header = false
        continue
      }
      var line = lines[i].replace(/\r$/, "")
      var match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (marker) {
        if (match && match[1].startsWith(marker) && !match[2].trim()) {
          chunks.push(lines.slice(offset, start).join("\n"))
          if (keepLines) chunks.push("\n".repeat(i - start))
          offset = i + 1
          marker = __
        }
      } else if (match) {
        if (match[1][0] === "`" && match[2].includes("`")) return raw
        start = i
        marker = match[1]
      } else if (line.includes("<!--")) {
        // Avoid interpreting fence-like lines in comments as Markdown delimiters.
        return raw
      }
    }
    return chunks.concat(lines.slice(offset)).join("\n")
  }

  // An attribute can span lines or follow a long value containing a quoted ">".
  // Scan each tag once, without imposing an attribute-length cutoff.
  function hiddenAttribute(text) {
    var attribute = /\b(?:hidden|style|aria-hidden)\b/i
    if (!attribute.test(text)) return false
    var tag = /<[a-z][\w:.-]*(?=[\s/>])/ig
    while (tag.exec(text)) {
      var first = tag.lastIndex
      var quote
      for (var i = first; i < text.length; i++) {
        var ch = text[i]
        if (quote) {
          if (ch === quote) quote = __
        } else if (ch === '"' || ch === "'") quote = ch
        else if (ch === ">" || ch === "<") break
      }
      if (attribute.test(text.slice(first, i))) return true
      tag.lastIndex = i
    }
    return false
  }

  // Apply the same conservative visibility decision to every wiki projection.
  // Isolated comments and inline code can still have safe prose on either side.
  function visibility(raw) {
    if (!raw.includes("<")) return { hidden: false, skipped: false }
    var visible = outsideExamples(raw)
    var structure = visible.replace(/<code>[^<>\r\n]{0,512}<\/code>/gi, "")
    var hidden = /<(?:pre|script|code|details|style|template|textarea)\b/i.test(structure) || hiddenAttribute(visible)
    if (hidden) return { hidden: true, skipped: true }
    if (!/<!--|<code\b/i.test(visible)) return { hidden: false, skipped: false }

    // Excerpts can keep the surrounding prose without revealing comments or code.
    var blocked = new Set()
    var state = {}
    var comment = false
    raw.split("\n").forEach(function(line, i) {
      if (!comment && !visibleLine(state, line, i + 1)) return
      if (comment || /<!--|<code\b/i.test(line)) blocked.add(i + 1)
      if (line.includes("<!--")) comment = true
      if (line.lastIndexOf("-->") > line.lastIndexOf("<!--")) comment = false
    })
    return { hidden: false, skipped: true, blocked: blocked }
  }

  // A style counts as harmless only when every declaration is a known layout property with a plain value.
  // Sizes of zero, negative offsets, colors and anything unrecognized can hide text.
  function harmlessStyle(attributes) {
    var rest = attributes.replace(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i, function(all, a, b) {
      var value = isDef(a) ? a : b
      return value.split(";").every(d => !d.trim() ||
        /^\s*(?:text-align|vertical-align|float|clear|(?:max-)?width|margin(?:-\w+)?|padding(?:-\w+)?|font-(?:weight|style)|list-style(?:-type)?|white-space)\s*:\s*(?:[a-z][a-z-]*|(?:[1-9]\d*(?:\.\d+)?|0(?=\s|$))(?:px|em|rem|%)?)(?:\s+(?:auto|\d+(?:px|em|rem|%)?))*\s*$/i.test(d) &&
        !/width\s*:\s*0/i.test(d)) ? " " : all
    })
    return !/\bstyle\s*=/i.test(rest)
  }

  var voidTags = new Set("area base br col embed hr img input link meta param source track wbr".split(" "))
  // Scripts and styles can hide other parts of the page. The rest have their own parsing rules, which
  // makes the end of a hidden region uncertain. Any of them keeps the whole page hidden.
  var oddTags = new Set("script style title xmp iframe noembed noframes noscript plaintext select svg math table template frameset object".split(" "))
  // Markdown keeps these elements whole even when they contain blank lines.
  var blockTags = new Set("div details section article aside main nav header footer figure blockquote pre textarea".split(" "))
  var hidingTags = new Set("pre script code details style template textarea".split(" "))

  // Find the lines of hidden regions that have an unquestionable end. Return nothing when any part is
  // ambiguous: an unclosed or badly nested tag, a comment, or markup that Markdown could show literally.
  function hiddenRegions(raw) {
    var text = outsideExamples(raw, true).replace(/<code>[^<>\r\n]{0,512}<\/code>/gi, m => " ".repeat(m.length))
    if (text.split("\n").length !== raw.split("\n").length || /<!--|-->|<!\[CDATA\[|<\?/.test(text)) return
    var lines = text.split("\n")
    // A fence that is still here was never closed, so the rest of the page may be an example.
    if (lines.some(l => /^\s*(?:`{3,}|~{3,})/.test(l))) return
    var source = raw.split("\n")
    var blocked = new Set()
    var pattern = /<(\/?)([a-z][\w:.-]*)(?=[\s\/>])/ig
    var stack = []
    var from = 0
    var raws = false
    var line = 0
    var offset = 0
    var match

    // Tags arrive in order, so the line counter only moves forward.
    function lineOf(index) {
      while (offset + lines[line].length < index) {
        offset += lines[line].length + 1
        line++
      }
      return line
    }

    // An indented, quoted or escaped tag, or one beside a code mark or link, may be literal text instead of markup.
    function literal(number, index) {
      return /[`\]]/.test(lines[number]) || /^(?: {4}|\s*\t|\s*>)/.test(lines[number]) || text[index - 1] === "\\"
    }

    while ((match = pattern.exec(text))) {
      var name = match[2].toLowerCase()
      var quote
      for (var end = pattern.lastIndex; end < text.length; end++) {
        var ch = text[end]
        if (quote) {
          if (ch === quote) quote = __
        } else if (ch === "\"" || ch === "'") {
          // A quote starts a value only after an equals sign. A stray one can swallow later tags.
          if (!/=\s*$/.test(text.slice(Math.max(pattern.lastIndex, end - 8), end))) return
          quote = ch
        } else if (ch === ">" || ch === "<") break
      }
      var attributes = text.slice(pattern.lastIndex, end)
      if (attributes.includes("<")) return
      var hides = !match[1] && (hidingTags.has(name) || /\b(?:hidden|aria-hidden)\b/i.test(attributes) || !harmlessStyle(attributes))
      var closed = text[end] === ">" && !quote
      quote = __
      if (!stack.length && !hides) {
        // An unfinished tag can swallow the markup after it.
        if (!closed) return
        pattern.lastIndex = Math.max(end, pattern.lastIndex)
        continue
      }
      var at = lineOf(match.index)
      if (!closed || name.includes(":") || literal(at, match.index)) return
      pattern.lastIndex = end + 1
      if (voidTags.has(name)) {
        if (!stack.length) for (var n = at; n <= lineOf(end); n++) blocked.add(n + 1)
        continue
      }
      if (match[1]) {
        var opened = stack.pop()
        if (opened.name !== name) return
        // A blank line, list or heading ends the paragraph of an inline tag before the tag itself ends.
        if (!blockTags.has(name) && opened.line !== at) return
        if (stack.length) continue
        var last = lineOf(end)
        // A code span that crosses lines can turn a closing tag into text.
        // A fence inside the region is an example only after a blank line in an element that allows Markdown.
        for (var k = from; k <= last; k++) {
          blocked.add(k + 1)
          if (/`/.test(lines[k].replace(/`[^`]*`/g, "")) || raws && source[k] !== lines[k] && !/<code>/i.test(source[k])) return
          if (source[k] !== lines[k] && /^ {0,3}(?:`{3,}|~{3,})/.test(source[k]) && k > from && lines[k - 1].trim() && lines[k - 1] === source[k - 1]) return
        }
        continue
      }
      if (oddTags.has(name)) return
      if (!stack.length) {
        from = at
        raws = false
      }
      stack.push({ name: name, line: at })
      // Text inside pre and textarea is literal, and a fence there does not start an example.
      if (name === "pre" || name === "textarea") raws = true
      if (name === "textarea") {
        var close = /<\/textarea\s*>/ig
        close.lastIndex = pattern.lastIndex
        var found = close.exec(text)
        if (!found) return
        pattern.lastIndex = found.index
      }
    }
    if (stack.length) return
    // Keep the existing rule that a line with inline HTML code is never quoted.
    source.forEach(function(value, i) {
      if (/<code\b/i.test(value)) blocked.add(i + 1)
    })
    return blocked
  }

  // Let the ontology read the visible part of a page with folded or hidden sections.
  // Discovery, documented claims and every other strict reader keep using visibility().
  function readable(raw) {
    var view = api.visibility(raw)
    if (!view.hidden || raw.length > 2097152) return view
    var blocked = hiddenRegions(raw)
    if (!blocked) return view
    // A page without any other text is hidden as a whole.
    var state = {}
    var visible = raw.split("\n").some((line, i) => visibleLine(state, line, i + 1) && !blocked.has(i + 1) && line.trim())
    return visible ? { hidden: false, skipped: true, partial: blocked.size > 0, blocked: blocked } : view
  }

  // Replace withheld lines with spaces. Offsets, and so every citation, stay the same.
  function mask(raw, view) {
    if (!view.blocked || !view.blocked.size) return raw
    return raw.split("\n").map((line, i) => view.blocked.has(i + 1) ? " ".repeat(line.length) : line).join("\n")
  }

  // Share the exclusion grammar between ordinary review and resumed staged scans.
  function visibleLine(state, value, number) {
    if (number === 1 && value.trim() === "---") state.header = true
    if (state.header) {
      if (number > 1 && value.trim() === "---") {
        state.header = false
        state.firstLine = number + 1
      }
      return false
    }
    var marker = /^ {0,3}(`{3,}|~{3,})/.exec(value)
    if (state.fence) {
      if (marker && marker[1].startsWith(state.fence) && value.trim() === marker[1]) delete state.fence
      return false
    }
    if (marker) state.fence = marker[1]
    return !marker && !/^(?: {4}|\t)/.test(value)
  }

  // Never offer hidden markup, frontmatter or examples as documented facts.
  function reviewLines(data, eligible, partial) {
    var text = String(java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)))
    var view = partial || visibility(text)
    var lines = text.split(/\r?\n/)
    var state = { firstLine: 1 }
    var choices = []
    lines.forEach(function(value, i) {
      if (!visibleLine(state, value, i + 1) || view.hidden || view.blocked?.has(i + 1)) return
      if (eligible) eligible.add(i + 1)
      var claim = statement(value)
      if (claim) choices.push({ line: i + 1, claim: claim })
    })
    check(!state.header, "invalid_frontmatter")
    return { text: lines.slice(state.firstLine - 1).join("\n"), firstLine: state.firstLine, choices: choices }
  }

  // Only a profile can nominate a Studio registration. It cannot double as an MCP.
  function validateImport(source, cfg, policy) {
    var grant = source.studioImport
    check(policy.audience === "public" && source.publicRelease === true && source.inventory === true &&
      Object.keys(source).every(k => ["id", "domain", "studioImport", "inventory", "publicRelease", "maxRows", "maxResponseBytes", "perMinute"].includes(k)) &&
      isMap(grant) && Object.keys(grant).length === 3 && identifier(grant.wikiId) && identifier(grant.sourceId) &&
      isString(grant.home) && grant.home.startsWith("/") && grant.home !== policy.root &&
      !grant.home.startsWith(policy.root + "/") && String(new java.io.File(grant.home).getCanonicalPath()) === grant.home &&
      new MiniAFileAccess(cfg.fileallow).allows(recordPath(grant)), "invalid_import_grant")
    source.document = {}
  }

  // The registration remains authoritative after approval, including for CLI reads.
  function recordPath(grant) {
    return grant.home + "/sources/records/" + grant.wikiId + "/" + grant.sourceId + ".json"
  }

  // Keep the approval separate from both the page and the mutable run state.
  function receiptPath(policy, source, runId) {
    return policy.store + "/" + sha256(JSON.stringify([policy.root, source.id, runId])) + ".import"
  }

  // Apply the same registration and page checks at approval and on later reads.
  function importPath(policy, source, receipt, cfg) {
    var grant = source.studioImport
    var path = policy.root + "/" + receipt.page
    check(isString(receipt.page) && receipt.page.length <= 512 && new MiniAFileAccess(cfg.fileallow).allows(path) &&
      receipt.page.split("/").every(p => p.length && p[0] !== ".") && /\.md$/i.test(receipt.page) &&
      !/\\|(?:^|\/)(?:AGENTS|discovery-[a-f0-9]{20})\.md$/i.test(receipt.page), "import_review_required")
    var record = JSON.parse(String(new java.lang.String(bytes(recordPath(grant), 4194304), "UTF-8")))
    check(!record.adhoc && record.wikiId === grant.wikiId && record.id === grant.sourceId &&
      record.revision === receipt.revision && record.inventoryChecksum === receipt.inventory, "import_changed")
    return path
  }

  // Resolve only the approved page. Replacing or deleting the source revokes the receipt.
  function bindImport(policy, source, runId, cfg) {
    var file = receiptPath(policy, source, runId)
    if (!io.fileExists(file)) return false
    var receipt = JSON.parse(String(new java.lang.String(bytes(file, 16384), "UTF-8")))
    check(receipt.version === 1 && receipt.scope === policy.fingerprint && receipt.source === source.id &&
      receipt.runId === runId, "import_review_required")
    source.document = {
      path: importPath(policy, source, receipt, cfg), sha256: receipt.hash,
      lines: receipt.lines, note: receipt.note, lineage: source.studioImport.sourceId,
      job: receipt.job, reviewedBy: receipt.reviewer, importRevision: receipt.revision,
      importId: sha256(JSON.stringify(receipt))
    }
    return true
  }

  // Only reviewed line numbers and typed annotations survive the review step.
  function read(source) {
    var doc = source.document
    var data = bytes(doc.path, source.maxResponseBytes || 65536)
    check(sha256(data) === doc.sha256, "document_changed")
    var text = String(java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)))
    var lines = text.split(/\r?\n/)
    var observations = []
    doc.lines.forEach(function(line) {
      check(line <= lines.length, "invalid_lines")
      var note = doc.note && doc.note.line === line ? doc.note : null
      var claim = note || statement(lines[line - 1])
      if (!claim) return
      var selector = sha256(JSON.stringify(doc.importId ? [doc.importId, doc.sha256, line, claim] : [doc.sha256, line]))
      observations.push({
        id: sha256(JSON.stringify([source.id, source.domain, doc.lineage, selector, claim.predicate])),
        source: source.id, domain: source.domain, lineage: doc.lineage, tool: "document",
        schema: "document-v1", selector: selector, revision: doc.sha256, line: line, observed: now(),
        subject: claim.subject, predicate: claim.predicate, object: claim.object, method: "metadata", support: note ? "candidate" : "documented"
      })
      if (doc.importId) {
        observations[observations.length - 1].imported = {
          revision: doc.importRevision, job: doc.job, reviewer: doc.reviewedBy, receipt: doc.importId
        }
      }
    })
    return observations
  }

  // Reduce human guidance to local matches. Never checkpoint raw introductions
  // or goals. A planner receives only administrator-consented focus terms.
  function focus(policy, text) {
    var words = text.toLowerCase().split(/[^a-z0-9_-]+/).filter(t => t.length > 1)
    var labels = policy.planner ? policy.planner.terms.slice() : []
    if (policy.planner && policy.planner.alternatives) {
      policy.planner.alternatives.forEach(route => labels = labels.concat(route.terms))
    }
    policy.sources.forEach(function(source) {
      labels.push(source.id, source.domain)
      if (source.document) labels.push("document", "documentation")
      ;(source.allow || []).forEach(function(rule) {
        if (identifier(rule.name)) labels.push(rule.name)
        if (identifier(rule.predicate)) labels.push(rule.predicate)
      })
    })
    var allowed = Object.create(null)
    labels.forEach(label => allowed[label.toLowerCase()] = true)
    return words.filter((word, i) => words.indexOf(word) === i && allowed[word]).slice(0, 32).join(" ")
  }

  // Sample each capability family before repeating one. Stable input order
  // breaks ties. Goals take precedence only among already authorised tasks.
  function order(tasks, goal) {
    var terms = goal.split(" ").filter(t => t.length)
    var groups = {}
    tasks.forEach(function(task, index) {
      var family = [task.source.domain, task.rule.predicate, task.rule.kind].join("/")
      var label = [task.source.id, task.source.domain, task.rule.name, task.rule.predicate].join(" ").toLowerCase()
      task.priority = terms.filter(t => label.includes(t)).length
      task.index = index
      task.position = groups[family] || 0
      groups[family] = task.position + 1
    })
    return tasks.sort((a, b) => b.priority - a.priority || a.position - b.position || a.index - b.index)
  }

  // A plateau is a resumable checkpoint, never a claim of exhaustive coverage.
  function stalled(state, window) {
    return state.cursor < state.queue.length && state.calls < state.limit &&
      state.rounds.length - (state.resumedAt || 0) >= window &&
      state.rounds.slice(-window).every(r => r.ok && r.gained === 0)
  }

  var api = {
    visibility: visibility, readable: readable, mask: mask,
    validate: validate, bytes: bytes, reviewLines: reviewLines, rfcRows: rfcRows, visibleLine: visibleLine, statement: statement, read: read, focus: focus, order: order, stalled: stalled,
    validateImport: validateImport, bindImport: bindImport, receiptPath: receiptPath, importPath: importPath
  }
  return api
})()
