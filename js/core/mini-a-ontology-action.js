// Built-in "wiki_ontology" action. It works on named things and their typed facts, while "graph"
// works on pages and topics. The operation names differ on purpose, so a model cannot mix them up.

// Read operations and the names that other ontology and graph tools use for them.
MiniA._ontologyAliases = { neighbors: "links", neighbours: "links", path: "connect", query: "facts", curate: "edit", reconcile: "refresh" }
MiniA._ontologyDecisions = ["add", "correct", "reject", "restore", "approve", "dismiss", "reopen", "merge", "separate"]

// Map an operation to its canonical name.
MiniA._ontologyOperation = function(value) {
  var op = String(value || "describe").toLowerCase().trim()
  return Object.prototype.hasOwnProperty.call(MiniA._ontologyAliases, op) ? MiniA._ontologyAliases[op] : op
}

MiniA._ontologyReadOperation = function(value) {
  return ["describe", "links", "connect", "facts"].indexOf(MiniA._ontologyOperation(value)) >= 0
}

// Offer the action only when a wiki can serve it.
MiniA.prototype._ontologyEnabled = function(args) {
  var wm = this._wikiManager
  return isMap(args) && toBoolean(args.usewiki) === true && isObject(wm) && isFunction(wm.supportsOntology) && wm.supportsOntology("explore")
}

// Only a writable primary wiki can be edited. Mounts are always read-only.
MiniA.prototype._ontologyWritable = function(args) {
  return this._ontologyEnabled(args) && args.wikiaccess === "rw" && this._wikiManager._access === "rw" && !this._wikiManager._catalog
}

// Describe the parameters once for every prompt.
MiniA.prototype._ontologyUsage = function(args) {
  var rw = this._ontologyWritable(args)
  var text = "Look up NAMED THINGS in the wiki (a service, person, job or class) and their typed facts (params: " +
    "{\"op\":\"describe|links|connect|facts" + (rw ? "|edit|refresh" : "") + "\",\"name\":\"exact name\",\"wiki\":\"optional mount\"}). " +
    "describe: definition, classes, properties and source lines. links: typed relations of name (optional predicate, limit, offset). " +
    "connect: shortest route from name to \"to\" (optional depth). " +
    "facts: stored statements with ids, filtered by exact subject, predicate or object, or by view \"suggestions\" or \"identities\". " +
    "If several entries match, choose one with id or page. Results are leads, and candidate means unverified: read the page before relying on them."
  if (rw) {
    text += " edit: change one fact after the user approves it (params: {\"op\":\"edit\",\"decision\":\"" + MiniA._ontologyDecisions.join("|") +
      "\",\"snapshot\":\"from facts\",\"note\":\"reason\"}). add needs subject, predicate and object. correct needs those and id. The others need only id. " +
      "Call facts first for the ids and snapshot, and never retry a denied edit. Edits do not change pages. " +
      "refresh: read changed pages again after you write them."
  }
  return text
}

// Say which action answers which question when both are available.
MiniA.prototype._ontologyRouting = function(graph) {
  var text = "Choose the wiki action by what the question names. Text or cited proof: \"wiki\". " +
    "A named thing and its typed relations, such as what Billing depends on or who owns it: \"wiki_ontology\". "
  if (graph) {
    text += "Pages or topics, such as what to read next or how two pages connect: \"graph\". " +
      "\"graph\" takes page paths and \"wiki_ontology\" takes names. Their ids are not interchangeable. "
  }
  return text.trim()
}

// Keep statements short. The full evidence stays available with an id.
MiniA._ontologyFact = function(edge) {
  var label = function(node) { return isMap(node) ? (isDef(node.label) ? node.label : isDef(node.value) ? node.value : node.id) : node }
  var row = { id: edge.claim, subject: label(edge.subject), predicate: edge.predicate, object: label(edge.object), state: edge.state }
  var page = isMap(edge.subject) ? edge.subject.sourceLabel : __
  if (isDef(page)) row.page = page
  if (edge.violations) row.violations = edge.violations
  return row
}

// Explain refusals in terms of the next useful step.
MiniA._ontologyHint = function(result, name) {
  var hints = {
    revision_conflict: "The ontology changed. Run facts again and use its new snapshot.",
    claim_missing: "Use an id from facts.",
    invalid_relationship: "subject, predicate and object must be names of up to 64 letters, digits, hyphens or underscores.",
    invalid_attribution: "note is required, with up to 500 characters.",
    wiki_read_only: "Only a writable primary wiki can be edited.",
    wiki_required: "Select one wiki with the wiki parameter."
  }
  if (isMap(result) && isString(result.error) && isDef(hints[result.error])) return hints[result.error]
  if (isMap(result) && result.status === "not_found" && isString(name) && /\.md(#.*)?$/i.test(name.trim())) {
    return "No entry matches. Use names, not page paths. Use wiki read, or graph when it is enabled, for a page."
  }
}

// Show the whole change in plain lines. The values come from the model or from pages, so drop control characters.
MiniA._ontologyEditLabel = function(change) {
  var clean = function(value) {
    var text = isString(value) ? value : stringify(value, __, "")
    return text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").substring(0, 1200)
  }
  var lines = ["Save this ontology edit? (" + clean(change.decision) + ")"]
  if (isDef(change.current)) lines.push("Now: " + clean(change.current))
  if (isDef(change.subject)) {
    var where = [change.subjectPage, change.objectPage].filter(isString).join(", ")
    lines.push("New: " + [change.subject, change.predicate, change.object].map(clean).join(" ") + (where.length > 0 ? " (" + clean(where) + ")" : ""))
  }
  lines.push("Reason given by the agent: " + clean(change.note))
  return lines.join("\n")
}

// Ask a person about one exact change. Without someone to ask, the answer is no.
MiniA.prototype._approveOntologyEdit = function(change, args) {
  var op = { type: "wiki_write", name: "ontology " + change.decision, action: "ontology-edit" }
  if (this._hitl) return this._review(op, change, false, "action", true) ? __ : this._reviewMessage()
  var policy = this._policyDecision(op)
  if (policy.decision === "deny") return "Denied by policy: " + policy.reason
  var confirmFn = isFunction(this._confirmFn) ? this._confirmFn : __
  if (isUnDef(confirmFn) && (java.lang.System.console() === null || toBoolean(args.shellbatch) === true)) {
    return "Nobody is available to approve this edit"
  }
  var label = MiniA._ontologyEditLabel(change)
  var choices = ["Deny", "Allow once"]
  var ask = function() { return askChoose(label, choices) }
  var choice = isDef(confirmFn) ? confirmFn(label, choices) : isString(this._terminalInputLock) ? syncFn(ask, this._terminalInputLock) : ask()
  return choice === 1 ? __ : "The user denied this edit. Do not retry it"
}

// Save one reviewed decision. The approval shows the current statement, not only its id.
MiniA.prototype._editOntology = function(params, args) {
  var wm = this._wikiManager
  if (!this._ontologyWritable(args) || isDef(params.wiki) && params.wiki !== "primary") return { ok: false, error: "wiki_read_only" }
  if (MiniA._ontologyDecisions.indexOf(params.decision) < 0) {
    return { ok: false, error: "invalid_decision", hint: "Use " + MiniA._ontologyDecisions.join(", ") + "." }
  }
  if (!isString(params.snapshot)) return { ok: false, error: "snapshot_required", hint: "Run facts first and use its snapshot." }
  if (!isString(params.note) || params.note.trim().length === 0 || params.note.length > 500) return { ok: false, error: "invalid_attribution" }

  var request = { author: "Mini-A, approved by user" }
  ;["decision", "snapshot", "id", "anchor", "subject", "predicate", "object", "subjectPage", "objectPage", "note"].forEach(function(key) {
    if (isDef(params[key])) request[key] = params[key]
  })
  var change = Object.assign({}, request)
  if (["correct", "reject", "restore"].indexOf(params.decision) >= 0) {
    var detail = wm.ontology("query", { browse: "detail", id: params.id })
    if (!isMap(detail) || detail.ok !== true) return detail
    change.current = detail.claim.subject + " " + detail.claim.predicate + " " + detail.claim.object
  } else if (params.decision !== "add") {
    var view = ["merge", "separate"].indexOf(params.decision) >= 0 ? "identities" : params.decision === "reopen" ? "dismissed" : "suggestions"
    var item = this._findOntologyItem(view, params.id)
    if (isUnDef(item)) return { ok: false, error: "claim_missing", hint: "Use an id from facts with view " + view + "." }
    change.current = item
  }

  // Do not ask about a change that is already out of date.
  var latest = wm.ontology("query", { browse: "index", limit: 1 })
  if (!isMap(latest) || latest.ok !== true) return latest
  if (latest.snapshot !== params.snapshot) return { ok: false, error: "revision_conflict" }

  // Do not ask about a change that cannot be saved either.
  if (["add", "correct"].indexOf(params.decision) >= 0) {
    var valid = [params.subject, params.predicate, params.object].every(function(value) {
      return isString(value) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)
    })
    if (!valid) return { ok: false, error: "invalid_relationship" }
    var known = latest.predicates.concat(latest.constraints, "declaredAs")
    if (known.indexOf(params.predicate) < 0) {
      return { ok: false, error: "unknown_predicate", predicates: known,
        hint: "Use one of predicates. For a new one, first add subject=" + params.predicate + " predicate=declaredAs object=predicate." }
    }
  }
  // Attach a new fact to the entries that pages already describe, so it does not start a second entry.
  if (params.decision === "add" && isUnDef(params.anchor) && latest.constraints.concat("declaredAs").indexOf(params.predicate) < 0) {
    var unclear = this._bindOntologyEntries(request)
    if (isDef(unclear)) return unclear
    ;["subjectPage", "objectPage"].forEach(function(key) { if (isDef(request[key])) change[key] = request[key] })
  }
  var refused = this._approveOntologyEdit(change, args)
  if (isDef(refused)) return { ok: false, error: "approval_denied", message: refused }
  return wm.ontology("curate", request)
}

// Fill in the page of each named entry. Report a name that several pages describe instead of guessing.
MiniA.prototype._bindOntologyEntries = function(request) {
  var wm = this._wikiManager
  var unclear
  ;["subject", "object"].forEach(function(side) {
    if (isDef(unclear) || isDef(request[side + "Page"])) return
    var found = wm.ontology("explore", { operation: "describe", name: request[side] })
    if (!isMap(found) || found.ok !== true) return
    var pages = (isMap(found.entry) ? [found.entry] : found.matches || []).filter(function(item) {
      return item.kind === "instance" && isString(item.page)
    }).map(function(item) { return item.page })
    if (pages.length === 1 && (isUnDef(found.total) || found.total <= 10)) request[side + "Page"] = pages[0]
    else if (pages.length > 1) {
      unclear = { ok: false, error: "ambiguous_name", field: side, pages: pages, hint: "Set " + side + "Page to one of pages." }
    }
  })
  return unclear
}

// Find one reviewable item, page by page.
MiniA.prototype._findOntologyItem = function(view, id) {
  var offset = 0
  while (true) {
    var page = this._wikiManager.ontology("query", { browse: view, offset: offset, limit: 200 })
    if (!isMap(page) || page.ok !== true) return __
    var found = page.items.filter(function(item) { return item.id === id })[0]
    if (isDef(found) || !page.more || page.items.length === 0) return found
    offset += page.items.length
  }
}

// Agent loop, chatbot loop and utility tool all end here.
MiniA.prototype._ontologyAction = function(params, args) {
  params = isMap(params) ? params : {}
  var op = MiniA._ontologyOperation(isDef(params.op) ? params.op : params.operation)
  var wm = this._wikiManager
  if (!this._ontologyEnabled(args)) return { ok: false, error: "disabled", hint: "Start with usewiki=true wikiontology=true." }
  var pick = function(keys) {
    var out = {}
    keys.concat("wiki").forEach(function(key) { if (isDef(params[key]) && params[key] !== null) out[key] = params[key] })
    return out
  }
  var node = ["name", "id", "page"]
  this._trace("ontology_call", { op: op, params: params })
  var result
  if (op === "describe") {
    result = wm.ontology("explore", Object.assign({ operation: "describe" }, pick(node)))
  } else if (op === "links") {
    result = wm.ontology("explore", Object.assign({ operation: "neighbors" }, pick(node.concat("predicate", "limit", "offset"))))
  } else if (op === "connect") {
    result = wm.ontology("explore", Object.assign({ operation: "path" }, pick(node.concat("to", "toId", "toPage", "depth"))))
  } else if (op === "facts") {
    if (isDef(params.view) && ["suggestions", "dismissed", "identities"].indexOf(params.view) < 0) {
      result = { ok: false, error: "invalid_params", hint: "view is suggestions, dismissed or identities." }
    } else if (isString(params.id)) {
      result = wm.ontology("query", Object.assign({ browse: "detail" }, pick(["id"])))
    } else {
      var limit = isNumber(params.limit) ? Math.max(1, Math.min(50, Math.floor(params.limit))) : 25
      var query = Object.assign(isDef(params.view) ? pick(["offset"]) : pick(["subject", "predicate", "object", "offset"]), { limit: limit })
      if (isDef(params.view)) query.browse = params.view
      // A general name is accepted as the subject.
      else if (isUnDef(query.subject) && isString(params.name)) query.subject = params.name
      result = wm.ontology("query", query)
      if (isMap(result) && isArray(result.edges)) {
        result = { ok: result.ok, snapshot: result.snapshot, partial: result.partial, facts: result.edges.map(MiniA._ontologyFact), more: result.more }
      }
    }
  } else if (op === "edit") {
    result = this._editOntology(params, args)
  } else if (op === "refresh") {
    var policy = this._ontologyWritable(args) ? this._reviewWiki("ontology refresh", "reindex", {}) : __
    if (isUnDef(policy)) result = { ok: false, error: "wiki_read_only" }
    else if (policy.decision !== "allow") result = { ok: false, error: "policy_denied", message: policy.reason }
    else result = wm.refreshOntology({ maxSeconds: 60 })
  } else {
    result = { ok: false, error: "unknown_operation", hint: "Use describe, links, connect, facts" + (this._ontologyWritable(args) ? ", edit, refresh." : ".") }
  }
  // Answer with the name that was offered. The shared lookup uses the names of the graph operations.
  if (isMap(result) && ["describe", "links", "connect"].indexOf(op) >= 0) {
    result = Object.assign({}, result)
    if (isDef(result.operation)) result.operation = op
    delete result.ontologySources
  }
  var hint = MiniA._ontologyHint(result, params.name)
  if (isDef(hint)) result = Object.assign({}, result, { hint: hint })
  this._trace("ontology_result", { op: op, params: params, result: result, error: MiniAWikiUsage.failed(result) })
  return result
}
