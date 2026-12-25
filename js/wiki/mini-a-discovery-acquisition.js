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

  // Never offer frontmatter, fenced examples or indented code as documented facts.
  function reviewLines(data, eligible) {
    var text = String(java.nio.charset.StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)))
    var lines = text.split(/\r?\n/)
    var header = lines[0].trim() === "---"
    var firstLine = 1
    var fence
    var choices = []
    lines.forEach(function(value, i) {
      if (header) {
        if (i && value.trim() === "---") {
          header = false
          firstLine = i + 2
        }
        return
      }
      var marker = /^ {0,3}(`{3,}|~{3,})/.exec(value)
      if (fence) {
        if (marker && marker[1].startsWith(fence) && value.trim() === marker[1]) fence = __
        return
      }
      if (marker) {
        fence = marker[1]
        return
      }
      if (/^(?: {4}|\t)/.test(value)) return
      if (eligible) eligible.add(i + 1)
      var claim = statement(value)
      if (claim) choices.push({ line: i + 1, claim: claim })
    })
    check(!header, "invalid_frontmatter")
    return { text: lines.slice(firstLine - 1).join("\n"), firstLine: firstLine, choices: choices }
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

  return {
    validate: validate, bytes: bytes, reviewLines: reviewLines, read: read, focus: focus, order: order, stalled: stalled,
    validateImport: validateImport, bindImport: bindImport, receiptPath: receiptPath, importPath: importPath
  }
})()
