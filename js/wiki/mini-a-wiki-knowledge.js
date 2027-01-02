// Author: OpenAF
// License: Apache 2.0
// Description: Wiki incremental knowledge primitives. Kept dependency-free so it can run
//              on every Mini-A wiki backend; mutable state always lives in the index cache.

var MINI_A_WIKI_KNOWLEDGE = { manifest: 2, chunker: 2, semantic: 1, prompt: 1, ranking: 1 }

var MiniAWikiKnowledgeBudget = function(args, scope) {
  args = isMap(args) ? args : {}
  var total = Number(args.wikillmbudget)
  var local = Number(args[scope === "dream" ? "wikidreambudget" : "wikiingestbudget"])
  this.limit = !isNaN(local) && local >= 0 ? local : (!isNaN(total) && total >= 0 ? total : -1)
  this.maxPrompt = isFinite(Number(args.wikimaxprompttokens)) && Number(args.wikimaxprompttokens) > 0 ? Number(args.wikimaxprompttokens) : 0
  this.used = 0; this.estimatedInput = 0; this.estimatedOutput = 0
  this.attempted = 0; this.executed = 0; this.deferred = []
}
MiniAWikiKnowledgeBudget.prototype.reserve = function(candidate, input, output, promptTokens) {
  input = Math.max(0, Number(input) || 0); output = Math.max(0, Number(output) || 0)
  promptTokens = isNumber(promptTokens) ? promptTokens : input
  this.attempted++; this.estimatedInput += input; this.estimatedOutput += output
  if ((this.maxPrompt > 0 && promptTokens > this.maxPrompt) || (this.limit >= 0 && this.used + input + output > this.limit)) {
    this.deferred.push({ candidate: candidate, input_tokens: input, output_tokens: output, reason: this.maxPrompt > 0 && promptTokens > this.maxPrompt ? "max-prompt-tokens" : "budget" })
    return false
  }
  this.used += input + output; this.executed++; return true
}
MiniAWikiKnowledgeBudget.prototype.stats = function() { return { limit: this.limit, remaining: this.limit < 0 ? -1 : Math.max(0, this.limit - this.used), estimated_input_tokens: this.estimatedInput, estimated_output_tokens: this.estimatedOutput, calls_attempted: this.attempted, calls_executed: this.executed, calls_deferred: this.deferred.length, deferred: this.deferred } }

MiniAWikiManager.prototype._knowledgeStatePath = function() { return this._getIndexRoot() + "/.mini-a-wiki-state/manifest.json" }
MiniAWikiManager.prototype._knowledgeEmptyState = function() { return { version: MINI_A_WIKI_KNOWLEDGE.manifest, versions: MINI_A_WIKI_KNOWLEDGE, sources: {}, chunks: {}, pages: {}, dependencies: {}, derivativeRegistry: { byPage: {}, byClaim: {}, claimIndexVersion: 0 }, facts: {}, summaries: { pages: {}, sections: {} }, telemetry: { queries: {}, zero_results: 0 }, updated: new Date().toISOString() } }
MiniAWikiManager.prototype.knowledgeLoadState = function() {
  if (this._catalog) return this._knowledgeEmptyState()
  if (this._access !== "rw" && !io.fileExists(this._knowledgeStatePath())) return this._knowledgeEmptyState()
  if (!io.fileExists(this._knowledgeStatePath())) return this._knowledgeEmptyState()
  try {
    var v = af.fromJson(io.readFileString(this._knowledgeStatePath()))
    if (!isMap(v) || !isMap(v.sources) || isDef(v.chunks) && !isMap(v.chunks) || isDef(v.dependencies) && !isMap(v.dependencies)) throw new Error("invalid manifest")
    // Merge onto a fresh empty state so a manifest from an older schema version (missing
    // e.g. dependencies/telemetry/summaries) still has every key downstream code
    // dereferences without a guard (knowledgeDirtySet's state.dependencies[id], etc.).
    return merge(this._knowledgeEmptyState(), v)
  } catch(e) { this._logFn("warn", "[wiki] manifest unreadable; starting with safe empty state: " + __miniAErrMsg(e)); var empty = this._knowledgeEmptyState(); empty._corrupt = true; return empty }
}
MiniAWikiManager.prototype.knowledgeSaveState = function(state) {
  if (this._access !== "rw" || state._corrupt || this._knowledgeRecoveringMove !== true && this.knowledgeMovePending()) return false
  var p = this._knowledgeStatePath(), dir = p.substring(0, p.lastIndexOf("/")), tmp = p + ".tmp-" + java.util.UUID.randomUUID()
  try {
    if (!io.fileExists(dir)) io.mkdir(dir)
    state.updated = new Date().toISOString()
    io.writeFileString(tmp, stringify(state, __, ""))
    java.nio.file.Files.move(new java.io.File(tmp).toPath(), new java.io.File(p).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    return true
  } catch(e) {
    try { new java.io.File(tmp).delete() } catch(ignore) {}
    this._logFn("warn", "[wiki] manifest was not saved atomically: " + __miniAErrMsg(e))
    return false
  }
}
// Structural moves preserve ingestion ownership only across verified link-only changes.
MiniAWikiManager.prototype.knowledgePageSignature = function(page) {
  if (!isMap(page)) return ""
  var stable = {}, meta = page.meta || {}
  Object.keys(meta).sort().forEach(function(k) {
    if (["created", "updated", "timestamp", "ingested"].indexOf(k) < 0) stable[k] = meta[k]
  })
  return sha1(stringify(stable, __, "") + "\n" + String(page.body || "").trim())
}
// Managed repairs may advance ownership only from a verified ingestion baseline.
// Never adopt an existing manual edit, even when the repair itself succeeds.
MiniAWikiManager.prototype.knowledgeWriteRepair = function(path, meta, body, expectedSignature) {
  if (this._access !== "rw") return { ok: false, error: "wiki-read-only" }
  var lock = __miniAWikiWriterLock(this._getIndexRoot())
  try {
    if (this._knowledgeJournalPending()) return { ok: false, error: "ingest-pending" }
    var state = this.knowledgeLoadState()
    if (state._corrupt) return { ok: false, error: "ingest-state-corrupt" }
    var observed = this._observeMutation(path)
    var raw = observed.raw
    var before = isString(raw) ? this.knowledgePageSignature(this.parseFrontmatter(raw)) : ""
    if (isString(expectedSignature) && before !== expectedSignature) return { ok: false, error: "repair-page-changed" }
    var owners = Object.keys(state.sources).filter(function(k) { return state.sources[k].page === path })
    var owner = owners.length === 1 ? state.sources[owners[0]] : null
    var verified = owner && owner.signature && owner.signature === before
    var capture = {}
    var result = this.write(path, meta, body, { observed: observed, capture: capture })
    if (!result || result.ok !== true || !verified) return result
    var actual = capture.raw
    owner.signature = this.knowledgePageSignature(this.parseFrontmatter(actual))
    // Failure leaves the old signature authoritative, so later overwrites remain blocked.
    if (!this.knowledgeSaveState(state)) throw new Error("repair ownership manifest persistence failed")
    return result
  } finally { lock.release() }
}
MiniAWikiManager.prototype.knowledgeMovePending = function() {
  return io.fileExists(this._getIndexRoot() + "/.mini-a-wiki-move/journal.json")
}
MiniAWikiManager.prototype._knowledgeMoveAtomic = function(path, value) {
  var dir = new java.io.File(path).getParentFile(), tmp = path + ".tmp-" + java.util.UUID.randomUUID()
  if (!dir.exists() && !dir.mkdirs()) throw new Error("cannot create structural journal directory")
  try {
    io.writeFileString(tmp, stringify(value, __, ""))
    java.nio.file.Files.move(new java.io.File(tmp).toPath(), new java.io.File(path).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
  } finally { if (io.fileExists(tmp)) io.rm(tmp) }
}
MiniAWikiManager.prototype.knowledgeRecoverMove = function(capture) {
  if (!this.knowledgeMovePending()) return { ok: true, recovered: false }
  if (this._access !== "rw") throw new Error("structural move recovery requires writable wiki")
  var self = this, lock = __miniAWikiWriterLock(this._getIndexRoot()), journalPath = this._getIndexRoot() + "/.mini-a-wiki-move/journal.json"
  try {
    if (!io.fileExists(journalPath)) return { ok: true, recovered: false }
    var j = af.fromJson(io.readFileString(journalPath))
    if ([1, 2].indexOf(j.version) < 0 || j.destination !== this._getBackendIdentity() || !isArray(j.operations) || !isMap(j.state)) throw new Error("invalid structural move journal")
    var stateHash = function(state) { var copy = af.fromJson(stringify(state, __, "")); delete copy.updated; return sha1(stringify(copy, __, "")) }
    var state = this.knowledgeLoadState()
    if (state._corrupt || [j.beforeState, stateHash(j.state)].indexOf(stateHash(state)) < 0) throw new Error("structural move manifest conflict")
    var applied = [], remaining = []
    var conflict = function(op, result) {
      // A definitive refusal before any page changed needs no recovery authority.
      if (j.version === 2 && !j.operations.some(function(step) { return step.started })) io.rm(journalPath)
      return __miniAWikiMutationError(result && result.error || "structural-move-page-conflict", op.path, {
        from: j.from, to: j.to, applied_pages: applied.slice(), partial_conflict: applied.length > 0, recovery_pending: io.fileExists(journalPath)
      })
    }

    // A native receipt binds a completed operation to its exact backend version.
    var committed = function(op, observed) {
      return observed.raw === op.raw &&
        (isUnDef(op.afterToken) || stringify(observed.token) === stringify(op.afterToken))
    }

    // Preflight every page, retaining the observations for native CAS during replay.
    // V1 journals recorded semantic signatures only. V2 also requires exact bytes
    // and the original backend token, even when a replacement has the same text.
    for (var i = 0; i < j.operations.length; i++) {
      var op = j.operations[i]
      if (!isString(op.path) || op.path !== __miniAWikiNormalizePath(op.path, { requireMarkdown: true }) || /(^|\/)(\.|@)/.test(op.path) || /(^|\/)(AGENTS|log)\.md$/i.test(op.path)) throw new Error("unsafe structural move path")
      if (op.raw !== null && !isString(op.raw) || (op.raw === null ? "" : self.knowledgePageSignature(self.parseFrontmatter(op.raw))) !== op.after) throw new Error("invalid structural move payload")
      var observed = self._observeMutation(op.path)
      if (j.version === 2) {
        if (op.started && committed(op, observed)) {
          applied.push(op.path)
          continue
        }
        if (op.committed || self._mutationRevision(observed, "sha256") !== op.beforeRevision ||
            stringify(observed.token) !== stringify(op.token)) {
          throw conflict(op)
        }
      } else {
        var signature = observed.raw === null ? "" : self.knowledgePageSignature(self.parseFrontmatter(observed.raw))
        if (signature === op.after) {
          applied.push(op.path)
          continue
        }
        if (signature !== op.before) throw conflict(op)
      }
      remaining.push({ op: op, observed: observed })
    }

    if (isFunction(self._backend.ensureMutation)) {
      remaining.forEach(function(step) {
        try { self._backend.ensureMutation(step.op.path, step.op.raw, step.observed) }
        catch(e) { throw conflict(step.op, __miniAWikiMutationResult(e)) }
      })
    }

    // Keep source, backlink and destination conflicts recoverable on remote stores.
    // No index, graph, ownership or log changes are published during partial replay.
    this._knowledgeRecoveringMove = true
    for (var i = 0; i < remaining.length; i++) {
      var step = remaining[i], op = step.op
      if (j.version === 2 && !op.started) {
        op.started = true
        this._knowledgeMoveAtomic(journalPath, j)
      }
      var receipt = {}
      var options = { observed: step.observed, preserveRaw: j.version === 2, deferPublication: true, capture: receipt }
      var result = op.raw === null ? self.delete(op.path, options) : self.write(op.path, op.raw, __, options)
      if (!result || !result.ok) {
        // A definitive refusal cannot later be mistaken for an acknowledged write.
        if (j.version === 2 && result && ["stale-revision", "page-exists", "conditional-mutation-unsupported"].indexOf(result.error) >= 0) {
          delete op.started
          this._knowledgeMoveAtomic(journalPath, j)
        }
        throw conflict(op, result)
      }
      applied.push(op.path)
      if (j.version === 2) {
        op.committed = true
        op.afterToken = receipt.token
        this._knowledgeMoveAtomic(journalPath, j)
      }
    }
    // A competing remote writer can still change an earlier page during replay.
    // Preserve the journal and the original manifest if a completed page diverged.
    for (var i = 0; i < j.operations.length; i++) {
      var op = j.operations[i], observed = self._observeMutation(op.path)
      if (j.version === 2 ? !committed(op, observed) :
          (observed.raw === null ? "" : self.knowledgePageSignature(self.parseFrontmatter(observed.raw))) !== op.after) {
        throw conflict(op)
      }
    }
    var latest = this.knowledgeLoadState()
    if (latest._corrupt || stateHash(latest) !== stateHash(state)) throw new Error("structural move manifest changed during replay")
    if (stateHash(state) !== stateHash(j.state) && !this.knowledgeSaveState(j.state)) throw new Error("structural move manifest save failed")
    // Normal V2 moves publish once in move(); a restarted replay rebuilds before completion.
    if (isMap(this._servingBatchChanges)) {
      j.operations.forEach(function(op) {
        if (op.raw === null) self._removePageIndexes(op.path)
        else {
          var raw = j.version === 2 ? op.raw : self._observeMutation(op.path).raw
          self._updatePageIndexes(op.path, raw, self.parseFrontmatter(raw))
        }
      })
      return merge(j.result, { recovery_pending: true })
    }
    var priorOrigins = this._servingMoveOrigins, indexed
    try {
      this._servingMoveOrigins = {}; this._servingMoveOrigins[j.to] = j.from
      indexed = this._config.maintenanceSourceOnly === true ? null : this.reindex()
    } finally { this._servingMoveOrigins = priorOrigins }
    if (this._config.maintenanceSourceOnly !== true && (!indexed || indexed.ok !== true)) throw new Error("structural move publication failed")
    if (capture) capture.raw = j.version === 2 ? j.operations[0].raw : this._observeMutation(j.to).raw
    this._knowledgeFinishMove(j)
    return merge(j.result, { recovered: true })
  } finally { this._knowledgeRecoveringMove = false; lock.release() }
}
MiniAWikiManager.prototype._knowledgeFinishMove = function(j) {
  var path = this._getIndexRoot() + "/.mini-a-wiki-move/journal.json"
  if (!j) j = af.fromJson(io.readFileString(path))
  this._knowledgeRecoveringMove = true
  try {
    this.appendLog("move", j.from + " → " + j.to, j.to)
    io.rm(path)
    if (io.fileExists(path)) throw new Error("structural move journal cleanup failed")
  } finally { this._knowledgeRecoveringMove = false }
}
MiniAWikiManager.prototype.knowledgeMove = function(fromPath, toPath, opts) {
  var lock = __miniAWikiWriterLock(this._getIndexRoot())
  try {
    var self = this
    if (this._ingestJournalPaths().length) return { ok: false, error: "move-during-ingestion-recovery-not-supported" }
    if (io.fileExists(this._getIndexRoot() + "/.mini-a-wiki-absorb/journal.json")) return { ok: false, error: "move-during-absorption-recovery-not-supported" }
    if (/(^|\/)(AGENTS|index|log)\.md$/i.test(fromPath) || /(^|\/)(AGENTS|index|log)\.md$/i.test(toPath)) return { ok: false, error: "cannot move structural wiki pages" }
    var state = this.knowledgeLoadState()
    if (state._corrupt) return { ok: false, error: "corrupt manifest: move ownership cannot be verified" }
    if (Object.keys(state.sources).filter(function(key) { return state.sources[key].page === fromPath }).length > 1) return { ok: false, error: "ambiguous-ingestion-move-owner" }
    if (Object.keys(state.sources).some(function(key) { return state.sources[key].page === toPath })) return { ok: false, error: "move-target-owned-by-ingestion" }
    var baseline = af.fromJson(stringify(state, __, "")); delete baseline.updated
    var operations = [], changed = [], now = new Date().toISOString()
    var sourcePage = this._checkMutation(fromPath, opts, true)
    var raw = sourcePage.raw
    if (raw === null) return { ok: false, error: "page not found: " + fromPath }
    if (fromPath === toPath && !opts.targetConflict) return { ok: true, from: fromPath, to: toPath, pages_moved: 0, pages_changed: 0, redirect_created: false }
    var target = fromPath === toPath ? sourcePage : this._observeMutation(toPath)
    if (target.raw !== null && opts.overwrite !== true) {
      return { ok: false, error: opts.targetConflict || "target exists: " + toPath, path: toPath }
    }

    // Serialize the final bytes once so journal replay and returned revisions agree.
    var add = function(path, before, afterRaw) {
      if (isString(afterRaw)) {
        var parsed = self.parseFrontmatter(afterRaw)
        var previous = self.parseFrontmatter(before.raw).meta
        if (!isString(parsed.meta.type) || !parsed.meta.type.trim()) parsed.meta.type = "concept"
        if (!isString(parsed.meta.title) || !parsed.meta.title.trim()) parsed.meta.title = path.replace(/\.md$/, "").replace(/[-_/]/g, " ")
        if (!parsed.meta.created) parsed.meta.created = previous.created || now
        parsed.meta.updated = now
        parsed.meta.timestamp = now
        afterRaw = self._serializeFrontmatter(parsed.meta, parsed.body)
      }
      operations.push({
        path: path, raw: afterRaw, token: before.token,
        beforeRevision: self._mutationRevision(before, "sha256"),
        before: before.raw === null ? "" : self.knowledgePageSignature(self.parseFrontmatter(before.raw)),
        after: afterRaw === null ? "" : self.knowledgePageSignature(self.parseFrontmatter(afterRaw))
      })
    }
    add(toPath, target, this._rewriteLinksForMove(raw, fromPath, fromPath, toPath, true))
    var candidates, linkDiscovery = "legacy-full-scan"
    if (isFunction(this._backend.listForMutation)) candidates = this._backend.listForMutation("")
    else {
      var inventory = this._backend.enumerate("")
      if (inventory.ok !== true) throw new Error("structural-move-page-list-failed")
      candidates = inventory.pages
    }
    candidates = candidates.filter(function(path) { return !self._isHiddenPath(path) })
    if (this._servingMoveSnapshot && isMap(this._servingMoveSnapshot.catalog.moveReverse)) {
      var catalog = this._servingMoveSnapshot.catalog, incoming = catalog.moveReverse[fromPath] || [], pending = this._retrievalV2._pending()
      candidates = candidates.filter(function(path) {
        return incoming.indexOf(path) >= 0 || !catalog.pages[path] || !self._retrievalV2._active(catalog.pages[path], pending, __, __, __, __, self._servingMoveSnapshot)
      })
      linkDiscovery = "derived-with-changed-page-validation"
    }
    candidates.forEach(function(path) {
      if (path === fromPath || path === toPath || /(^|\/)(AGENTS|log)\.md$/i.test(path)) return
      var before = self._observeMutation(path)
      if (before.raw === null) return
      var after = self._rewriteLinksForMove(before.raw, path, fromPath, toPath, false)
      if (after !== before.raw) { add(path, before, after); changed.push(path) }
    })
    var redirect = opts.leaveRedirect === true || opts.redirect === true || opts.stub === true
    if (redirect) {
      var page = this.parseFrontmatter(raw), meta = page.meta || {}; meta.superseded_by = toPath
      // Match the normal writer's frontmatter serialization without mutating the page.
      var stub = "---\n" + af.toYAML(meta) + "---\n\n> Superseded - this page moved to [" + toPath + "](" + this._relativePath(fromPath, toPath) + ").\n"
      add(fromPath, sourcePage, stub)
    } else add(fromPath, sourcePage, null)
    Object.keys(state.sources).forEach(function(key) {
      var source = state.sources[key], oldPath = source.page
      var op = operations.filter(function(x) { return x.path === (oldPath === fromPath ? toPath : oldPath) })[0]
      if (!op || oldPath === toPath && oldPath !== fromPath) return
      var before = oldPath === fromPath ? self.knowledgePageSignature(self.parseFrontmatter(raw)) : op.before
      source.page = op.path
      if (source.signature && source.signature === before) source.signature = op.after
      ;(source.chunks || []).forEach(function(chunk) { chunk.page = op.path })
      Object.keys(state.chunks || {}).forEach(function(id) { if (state.chunks[id].sourceKey === key) state.chunks[id].page = op.path })
    })
    // Structural changes invalidate summaries and derived page support; source chunks stay original.
    var affected = [fromPath, toPath].concat(changed)
    affected.forEach(function(path) { delete state.pages[path] })
    var dirty = {}
    affected.forEach(function(path) {
      ;(state.dependencies[path] || []).forEach(function(key) { dirty[key] = true })
      ;(state.derivativeRegistry && state.derivativeRegistry.byPage[path] || []).forEach(function(key) { dirty[key] = true })
    })
    var ancestors = { "": true, "index.md": true }
    affected.forEach(function(path) {
      var parts = path.split("/"); parts.pop()
      while (parts.length) { var dir = parts.join("/"); ancestors[dir] = true; ancestors[dir + "/"] = true; ancestors[dir + "/index.md"] = true; parts.pop() }
    })
    ;[{ map: state.summaries.pages, kind: "page-summary" }, { map: state.summaries.sections, kind: "section-summary" }].forEach(function(summary) {
      Object.keys(summary.map || {}).forEach(function(id) {
        var record = summary.map[id], typed = summary.kind + ":" + id
        if (!dirty[typed] && affected.indexOf(id) < 0 && !(summary.kind === "section-summary" && ancestors[id]) &&
            !(isMap(record) && (record.passageSupports || []).some(function(ref) { return affected.indexOf(ref.page) >= 0 }))) return
        ;(isMap(record) && record.passageSupports || []).forEach(function(ref) {
          if (state.derivativeRegistry && state.derivativeRegistry.byPage[ref.page]) state.derivativeRegistry.byPage[ref.page] = state.derivativeRegistry.byPage[ref.page].filter(function(key) { return key !== typed })
          if (state.dependencies[ref.page]) state.dependencies[ref.page] = state.dependencies[ref.page].filter(function(key) { return key !== typed })
        })
        delete summary.map[id]
      })
    })
    ;["facts", "concepts"].forEach(function(kind) {
      Object.keys(state[kind] || {}).forEach(function(key) {
        var item = state[kind][key]
        if (isMap(item) && (dirty[(kind === "facts" ? "fact:" : "concept:") + key] ||
            (item.passageSupports || []).some(function(ref) { return affected.indexOf(ref.page) >= 0 }))) item.invalidated = true
      })
    })
    var result = { ok: true, from: fromPath, to: toPath, pages_moved: 1, pages_changed: changed.length, changed_pages: changed, link_discovery: linkDiscovery, redirect_created: redirect }
    if (opts.returnRevision === true) result.revision = this._mutationRevision({ raw: operations[0].raw }, opts.condition && opts.condition.algorithm)
    this._knowledgeMoveAtomic(this._getIndexRoot() + "/.mini-a-wiki-move/journal.json", { version: 2, destination: this._getBackendIdentity(), from: fromPath, to: toPath, beforeState: sha1(stringify(baseline, __, "")), state: state, operations: operations, result: result })
    var recovered = this.knowledgeRecoverMove()
    if (recovered.ok && opts.capture) opts.capture.raw = operations[0].raw
    return recovered
  } finally { lock.release() }
}

MiniAWikiManager.prototype.knowledgeEstimateTokens = function(text) { return Math.max(1, Math.ceil(String(text || "").length / 4)) }
MiniAWikiManager.prototype.knowledgeNormalize = function(text) {
  var s = String(text || "").replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "")
  // Navigation lists are non-knowledge, but retain code fences exactly.
  s = s.replace(/^\s*(\[?table of contents\]?|\[?toc\]?)\s*$/gim, "").replace(/^\s*\[[^\]]+\]\([^)]*\)\s*\|\s*/gm, "")
  return s.replace(/\n{3,}/g, "\n\n").trim() + "\n"
}
MiniAWikiManager.prototype.knowledgeChunks = function(source, text, options) {
  options = isMap(options) ? options : {}; var max = Number(options.maxChars) > 0 ? Number(options.maxChars) : 24000
  var body = this.knowledgeNormalize(text), lines = body.split("\n"), out = [], stack = [], cur = [], ordinal = 0, occurrences = {}, self = this
  var emit = function(parts) { var x = parts.join("\n").trim(); if (!x) return; var section = stack.length ? stack.map(function(h) { return h.text }).join(" > ") : String(source); var anchor = stack.length ? stack[stack.length - 1].anchor : self._headingAnchor(String(source).replace(/\.[^.]+$/, "")); var structural = stack.map(function(h) { return h.text }).join(" > ") || String(source); occurrences[structural] = (occurrences[structural] || 0) + 1; var occurrence = occurrences[structural]; var add = function(t, suffix) { var n = self.knowledgeNormalize(t); if (!n.trim()) return; ordinal++; var ident = String(options.namespace || source) + "#" + structural + "@" + occurrence + (suffix ? "-" + suffix : ""); out.push({ id: sha1(ident), source: source, sourceId: sha1(String(source)), section: section, anchor: anchor, kind: "section", hash: sha1(t), normalizedHash: sha1(n), text: t, chars: t.length, estimatedTokens: self.knowledgeEstimateTokens(t), ordinal: ordinal, identity: ident, ancestry: stack.map(function(h) { return h.text }) }) }
    if (x.length <= max) { add(x, ""); return }
    var paras = x.split(/\n\s*\n/), b = "", ix = 0
    paras.forEach(function(p) { if (b && b.length + p.length + 2 > max) { add(b, String(++ix)); b = p } else b += (b ? "\n\n" : "") + p })
    if (b) { if (b.length <= max) add(b, String(++ix)); else for (var i = 0; i < b.length; i += max) add(b.substring(i, i + max), String(++ix)) }
  }
  // Reuse only source-independent heading boundaries. Recompute ancestry, anchors,
  // chunk hashes, namespaces and local fallback section names from destination text.
  var family = options.family
  var headingPattern = /^(#{1,6})\s+(.+?)\s*#*\s*$/
  var positions = []
  var key
  var saved
  if (family) {
    key = family.key("sections", [MINI_A_WIKI_KNOWLEDGE.chunker, sha256(body)])
    saved = family.lookup(key)
    if (!isArray(saved) || !saved.every(function(index, n) {
      return Number.isInteger(index) && index >= 0 && index < lines.length &&
        (!n || index > saved[n - 1]) && headingPattern.test(lines[index])
    })) saved = __
  }
  var cursor = 0
  lines.forEach(function(line, index) {
    var m
    if (!saved || saved[cursor] === index || line.startsWith("#")) m = line.match(headingPattern)
    if (m) {
      positions.push(index)
      cursor++
      if (cur.length) {
        emit(cur)
        cur = []
      }
      var lvl = m[1].length
      var heading = m[2].trim()
      while (stack.length && stack[stack.length - 1].level >= lvl) stack.pop()
      stack.push({ level: lvl, text: heading, anchor: self._headingAnchor(heading) })
    }
    cur.push(line)
  })
  emit(cur)
  if (family && !saved) family.record(key, positions, String(source))
  return out
}
MiniAWikiManager.prototype.knowledgeNeedsDistillation = function(chunk) {
  var t = String(chunk.text || ""), score = 0
  if (!/^#{1,6}\s/m.test(t)) score += 0.35
  if (/<(?:nav|header|footer|script)\b/i.test(t)) score += 0.35
  if ((t.match(/\[[^\]]+\]\([^)]*\)/g) || []).length > 20) score += 0.2
  if (t.length > 16000 && (t.match(/\n\s*\n/g) || []).length < 6) score += 0.3
  return { score: Math.min(1, score), needs: score >= 0.5 }
}
MiniAWikiManager.prototype.knowledgeDirtySet = function(changed, options) {
  options = isMap(options) ? options : {}; var max = Number(options.maxAffected) || 100, depth = Number(options.maxDepth) || 2, state = this.knowledgeLoadState(), q = [], seen = {}, affected = []
  ;(isArray(changed) ? changed : [changed]).forEach(function(x) { if (x) q.push({ id: String(x), depth: 0, reason: "changed" }) })
  while (q.length && affected.length < max) { var e = q.shift(); if (seen[e.id]) continue; seen[e.id] = true; affected.push(e); if (e.depth >= depth) continue; var ds = state.dependencies[e.id] || []; ds.forEach(function(d) { if (!seen[d]) q.push({ id: d, depth: e.depth + 1, reason: "dependency" }) }) }
  return { dirty: (isArray(changed) ? changed : [changed]).filter(function(x) { return !!x }), affected: affected, bounded: q.length > 0 }
}
// Aggregate only: query text, hashes, paths and document content are not persisted.
MiniAWikiManager.prototype._knowledgeTelemetryPath = function() { return this._getIndexRoot() + "/.mini-a-wiki-state/telemetry.json" }
MiniAWikiManager.prototype._knowledgeLoadTelemetry = function() {
  try { var t = af.fromJson(io.readFileString(this._knowledgeTelemetryPath())); if (isMap(t) && t.version === 1) return t } catch(ignore) {}
  return { version: 1, searches: 0, zero_results: 0, results: 0 }
}
MiniAWikiManager.prototype.knowledgeRecordTelemetry = function(query, hits, enabled) {
  if (enabled !== true || this._access !== "rw") return
  var p = this._knowledgeTelemetryPath(), tmp = p + ".tmp-" + java.util.UUID.randomUUID()
  try {
    var t = this._knowledgeLoadTelemetry(), count = isArray(hits) ? hits.length : 0
    t.searches++; t.results += count; if (!count) t.zero_results++
    io.mkdir(p.substring(0, p.lastIndexOf("/")))
    io.writeFileString(tmp, stringify(t, __, ""))
    java.nio.file.Files.move(new java.io.File(tmp).toPath(), new java.io.File(p).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
  } catch(e) { this._logFn("warn", "[wiki] telemetry not saved: " + __miniAErrMsg(e)) }
  finally { try { new java.io.File(tmp).delete() } catch(ignore) {} }
}
MiniAWikiManager.prototype.knowledgeRank = function(query, hits, debug) {
  var q = String(query || "").toLowerCase(), terms = q.split(/\s+/).filter(function(x) { return x.length > 1 }), self = this, evaluatedAt = new Date().getTime()
  var ranked = (isArray(hits) ? hits : []).map(function(h) {
    if (isFinite(h.rankScore) && isNumber(h.rankScore)) return h
    var path = String(h.path || "").toLowerCase(), title = String(h.title || "").toLowerCase(), meta = self._metaFor(h.path) || {}
    var native = isNumber(h.nativeScore) && isFinite(h.nativeScore) ? h.nativeScore : isNumber(h.score) && isFinite(h.score) ? h.score : __
    var lexical = isNumber(native) ? native : 0, titleScore = terms.some(function(t) { return title.indexOf(t) >= 0 }) ? 1 : 0, pathScore = terms.some(function(t) { return path.indexOf(t) >= 0 }) ? 1 : 0
    // Headings are already in the compact metadata record. Never fetch each body again.
    var heading = (meta.headings || []).some(function(hd) { return terms.some(function(t) { return String(hd.text || "").toLowerCase().indexOf(t) >= 0 }) }) ? 1 : 0
    var updated = new Date(meta.updated).getTime(), recency = isFinite(updated) ? Math.max(0, Math.min(1, 1 - (evaluatedAt - updated) / (365 * 86400000))) : 0
    var components = { lexical: 0.45 * lexical, title: 0.12 * titleScore, path: 0.08 * pathScore, heading: 0.15 * heading, recency: 0.10 * recency }
    var final = components.lexical + components.title + components.path + components.heading + components.recency
    var out = merge(h, { rankScore: final, score: final, scoreComponents: components, retrievalMethod: isNumber(native) ? "lexical" : "explicit-fallback" })
    if (isNumber(native)) out.nativeScore = native
    if (debug === true) out.score_debug = merge(components, { final: final })
    return out
  })
  ranked.sort(function(a, b) { return b.rankScore - a.rankScore })
  if (hits && hits.truncated === true) { ranked.truncated = true; ranked.scanned = hits.scanned; ranked.scanBudget = hits.scanBudget }
  return ranked
}
MiniAWikiManager.prototype.knowledgeStats = function(resetTelemetry) {
  var s = this.knowledgeLoadState()
  if (resetTelemetry === true && this._access === "rw") {
    if (this._retrievalV2) this._retrievalV2._guard(function() { this.telemetry = null; this.telemetryPending = 0 }.bind(this._retrievalV2))
    try { io.rm(this._knowledgeTelemetryPath()) } catch(ignore) {}
  }
  return { versions: MINI_A_WIKI_KNOWLEDGE, sources: Object.keys(s.sources).length, chunks: Object.keys(s.chunks).length, facts: Object.keys(s.facts).length, summaries: Object.keys(s.summaries.pages).length, telemetry: this._knowledgeLoadTelemetry() }
}
MiniAWikiManager.prototype.assembleContext = function(query, options) {
  var retrievalEngine = this._retrievalEngineFor(options)
  if (retrievalEngine) return retrievalEngine.assemble(query, options)
  options = isMap(options) ? options : {}
  var limit = Number(options.wikicontextchunks || options.chunks || 5), budget = Number(options.wikicontexttokens || options.tokens || 2400)
  var selection = this.resolveWikiSelection(options.wiki)
  if (!selection.ok) return selection
  if (isDef(options.applicability)) return { ok: false, error: "applicability-requires-v2", chunks: [] }
  if (selection.targets.some(function(target) { return target.mounted })) {
    var requestQueries=Math.min(64,Math.max(1,Number(options.maxQueries)||16)), requestCandidates=Math.min(512,Math.max(1,Number(options.maxCandidates)||32))
    var deadline=Date.now()+Math.min(15000,Math.max(1,Number(options.maxMillis)||15000))
    var discovery = this.agenticSearch(query,{wiki:options.wiki,limit:20,maxQueries:Math.max(1,requestQueries-Math.min(limit,selection.targets.length)),maxCandidates:Math.max(1,requestCandidates-limit),maxMillis:Math.max(1,deadline-Date.now())})
    if (!discovery || !isArray(discovery.results)) return discovery
    var sourceRank = {}
    discovery.results.forEach(function(hit,index){var wiki=hit.wiki || (String(hit.path).match(/^@([^/]+)\//)||[])[1] || "primary";if(isUnDef(sourceRank[wiki]))sourceRank[wiki]=index})
    selection.targets=selection.targets.filter(function(target){return !target.manager._catalog && isDef(sourceRank[target.name])})
    selection.targets.sort(function(a,b){return sourceRank[a.name]-sourceRank[b.name]})
    var chunks = [], tokens = 0, failure, truncated = discovery.truncated === true
    var usedQueries=discovery.budget ? discovery.budget.used.queries : 1, usedCandidates=discovery.budget ? discovery.budget.used.candidates : discovery.results.length
    var stopReasons=(discovery.stopReasons || []).slice()
    selection.targets.some(function(target) {
      if (chunks.length >= limit || tokens >= budget) { truncated = true; return true }
      if (usedQueries>=requestQueries || usedCandidates>=requestCandidates || Date.now()>=deadline) {truncated=true;stopReasons.push("context-budget");return true}
      var localOptions = merge(options, { maxQueries:requestQueries-usedQueries, maxCandidates:requestCandidates-usedCandidates, maxMillis:Math.max(1,deadline-Date.now()), wiki: "primary", chunks: limit - chunks.length, wikicontextchunks: limit - chunks.length, tokens: budget - tokens, wikicontexttokens: budget - tokens })
      var context = target.manager.assembleContext(query, localOptions)
      usedQueries+=context && context.requestBudget ? context.requestBudget.used.queries : 1
      usedCandidates+=context && context.requestBudget ? context.requestBudget.used.candidates : context && context.chunks ? context.chunks.length : 0
      if (!context || context.ok === false || !isArray(context.chunks)) { failure = context || {ok:false,error:"context-unavailable"}; return true }
      truncated = truncated || context.truncated === true
      context.chunks.forEach(function(chunk) {
        var cost = Number(chunk.estimatedTokens) || Math.ceil(String(chunk.text || "").length / 4)
        if (chunks.length >= limit || tokens + cost > budget) { truncated = true; return }
        var item = clone(chunk)
        if (target.mounted) {
          ;["path", "wikiPath"].forEach(function(key) { if (isString(item[key])) item[key] = "@" + target.name + "/" + item[key] })
          if (isString(item.ref)) item.ref = "wiki:" + item.path
          if (isMap(item.passage)) item.passage.wiki = target.name
        }
        item.wiki = target.name
        chunks.push(item); tokens += cost
      })
      return false
    })
    if (failure) return failure
    return { query: query, chunks: chunks, estimatedTokens: tokens, budget: budget, effectiveMode: "legacy-federation", truncated: truncated, outcome:stopReasons.indexOf("context-budget")>=0?"partial":discovery.outcome, sources:discovery.sources, stopReasons:stopReasons, requestBudget:{limits:{maxQueries:requestQueries,maxCandidates:requestCandidates},used:{queries:usedQueries,candidates:usedCandidates}} }
  }
  var state = this.knowledgeLoadState(), out = [], used = 0, seen = {}, pending = {}, self = this
  try {
    this._ingestJournalPaths().forEach(function(journalPath) {
      var journal = af.fromJson(io.readFileString(journalPath))
      if (!isMap(journal) || !isArray(journal.operations)) throw new Error("invalid recovery journal")
      if (journal.phase !== "complete") journal.operations.forEach(function(op) { pending[op.path] = true })
    })
  } catch(e) { state._corrupt = true }
  if (state._corrupt) return { ok: false, error: "knowledge-state-unavailable", outcome: "unavailable", query: query, chunks: [], estimatedTokens: 0, budget: budget }
  var hits = this.searchSelected(query, merge(options, { limit: Math.max(limit * 4, 20), debug: true }))
  if (!isArray(hits)) return { ok: false, error: hits && hits.error || "search-unavailable", outcome: hits && hits.outcome || "unavailable", query: query, chunks: [], estimatedTokens: 0, budget: budget }
  hits.forEach(function(h) {
    if (pending[h.path]) return
    var raw = self._backend.read(h.path), page = isString(raw) ? self.parseFrontmatter(raw) : __
    var cs = Object.keys(state.chunks).map(function(k) { return state.chunks[k] }).filter(function(c) { return c.page === h.path && self.knowledgeChunkActive(state, c) && (!c.sourceKey || page && page.meta.source_hash === state.sources[c.sourceKey].sourceHash && page.meta.ingest_source_key === c.sourceKey) })
    cs.forEach(function(c) {
      if (out.length >= limit || seen[c.normalizedHash] || used + c.estimatedTokens > budget) return
      seen[c.normalizedHash] = true; used += c.estimatedTokens
      // The path/anchor fields are legacy navigation mappings, not evidence
      // positions in the distilled page. Never invent source quotation locators.
      out.push({ path: c.page, source: c.source, anchor: c.anchor, heading: c.section, text: c.textRef ? self._officePayload(c.textRef) : c.text, sourceLocator: c.sourceLocator, estimatedTokens: c.estimatedTokens, score: h.score,
        origin: c.sourceKey ? "original-source" : "unknown", evidenceRole: c.sourceKey ? "ingestion-input" : "legacy-context",
        wikiPath: c.page, quotationStatus: "not-a-verbatim-wiki-quotation", sourceLocatorStatus: c.sourceLocator ? "located" : "unverified", scoreOrigin: "parent-wiki-page" })
    })
  })
  return { query: query, chunks: out, estimatedTokens: used, budget: budget, requestBudget:hits.budget }
}

// Passage provenance extends the existing fact/summary authority, never the page store.
MiniAWikiManager.prototype._knowledgeDerivativeMap = function(state, kind) {
  if (kind === "fact") return state.facts
  if (kind === "page-summary") return state.summaries.pages
  if (kind === "section-summary") return state.summaries.sections
  throw new Error("invalid-derivative-kind")
}
MiniAWikiManager.prototype._knowledgeJournalPending = function() {
  try {
    return this._ingestJournalPaths().some(function(path) {
      var journal = af.fromJson(io.readFileString(path))
      return !isMap(journal) || !isArray(journal.operations) || journal.phase !== "complete"
    })
  } catch(e) { return true }
}
MiniAWikiManager.prototype.knowledgeRecordDerivative = function(kind, id, record, supports, options) {
  var opts = isMap(options) ? options : {}, engine = this._retrievalV2, snapshot, self = this
  if (this._access !== "rw" && opts.dryRun !== true) return { ok: false, error: "wiki-read-only" }
  if (!engine) return { ok: false, error: "v2-required" }
  if (!isString(id) || !id.length || id.length > 256 || /^(?:__proto__|constructor|prototype)$/.test(id) || !isMap(record) || !isArray(supports) || !supports.length || supports.length > 16) return { ok: false, error: "invalid-derivative" }
  if (this._knowledgeJournalPending()) return { ok: false, error: "ingest-pending" }
  try {
    var state = this.knowledgeLoadState(), map = this._knowledgeDerivativeMap(state, kind)
    if (state._corrupt || !isMap(map) || !isMap(state.derivativeRegistry) || !isMap(state.derivativeRegistry.byPage)) throw new Error("knowledge-state-unavailable")
    if (kind === "fact" && (state.derivativeRegistry.claimIndexVersion !== 1 || !isMap(state.derivativeRegistry.byClaim))) {
      state.derivativeRegistry.byClaim = {}
      Object.keys(state.facts).forEach(function(factId) {
        var fact = state.facts[factId]
        if (!isMap(fact) || !isString(fact.claimKey)) return
        var claimKey = "$" + fact.claimKey
        if (!state.derivativeRegistry.byClaim[claimKey]) state.derivativeRegistry.byClaim[claimKey] = []
        state.derivativeRegistry.byClaim[claimKey].push(factId)
      })
      state.derivativeRegistry.claimIndexVersion = 1
    }
    snapshot = engine.acquire(); var pending = engine._pending(), selected = [], seen = {}
    supports.forEach(function(ref) {
      if (!isMap(ref) || !isString(ref.page) || ref.page.startsWith("@") || ref.wiki && ref.wiki !== "primary") throw new Error("nonlocal-support")
      if (ref.wikiId !== snapshot.catalog.wikiId) throw new Error("nonlocal-support")
      var path = self._normalizeRetrievalPath(ref.page), page = snapshot.catalog.pages[path], passage = snapshot.catalog.passages[ref.passageId]
      if (!page || !passage || passage.path !== path || page.revision !== ref.revision || !engine._constraints(page, {}) || !engine._active(page, pending, __, __, __, __, snapshot)) throw new Error("stale-support")
      if (!isNumber(ref.charStart) || !isNumber(ref.charEnd) || !isFinite(ref.charStart) || !isFinite(ref.charEnd) || Math.floor(ref.charStart) !== ref.charStart || Math.floor(ref.charEnd) !== ref.charEnd || ref.charStart < passage.charStart || ref.charEnd > passage.charEnd || ref.charEnd <= ref.charStart) throw new Error("invalid-support-range")
      var raw = engine._body(snapshot, page), key = path + ":" + ref.charStart + ":" + ref.charEnd
      if (seen[key]) return
      seen[key] = true
      selected.push({ wikiId: snapshot.catalog.wikiId, pageId: page.pageId, page: path, passageId: ref.passageId, revision: ref.revision, charStart: ref.charStart, charEnd: ref.charEnd, textHash: sha1(raw.substring(ref.charStart, ref.charEnd)) })
    })
    var candidate = merge(record, { origin: "derived", passageSupports: selected, invalidated: false }), key = kind + ":" + id, previous = map[id]
    if (opts.dryRun === true) return { ok: true, dryRun: true, writes: 0, kind: kind, id: id, candidate: candidate }
    ;(isMap(previous) && isArray(previous.passageSupports) ? previous.passageSupports : []).forEach(function(ref) {
      if (!isMap(ref) || !isString(ref.page)) return
      var list = (state.derivativeRegistry.byPage[ref.page] || []).filter(function(k) { return k !== key })
      if (list.length) state.derivativeRegistry.byPage[ref.page] = list; else delete state.derivativeRegistry.byPage[ref.page]
      state.dependencies[ref.page] = (state.dependencies[ref.page] || []).filter(function(k) { return k !== key })
    })
    if (kind === "fact" && isMap(previous) && isString(previous.claimKey)) {
      var oldClaim = "$" + previous.claimKey
      state.derivativeRegistry.byClaim[oldClaim] = (state.derivativeRegistry.byClaim[oldClaim] || []).filter(function(value) { return value !== id })
      if (!state.derivativeRegistry.byClaim[oldClaim].length) delete state.derivativeRegistry.byClaim[oldClaim]
    }
    map[id] = candidate
    if (kind === "fact" && isString(candidate.claimKey)) {
      var claim = "$" + candidate.claimKey
      if (!isArray(state.derivativeRegistry.byClaim[claim])) state.derivativeRegistry.byClaim[claim] = []
      if (state.derivativeRegistry.byClaim[claim].indexOf(id) < 0) state.derivativeRegistry.byClaim[claim].push(id)
    }
    selected.forEach(function(ref) {
      if (!state.derivativeRegistry.byPage[ref.page]) state.derivativeRegistry.byPage[ref.page] = []
      if (state.derivativeRegistry.byPage[ref.page].indexOf(key) < 0) state.derivativeRegistry.byPage[ref.page].push(key)
      if (!state.dependencies[ref.page]) state.dependencies[ref.page] = []
      if (state.dependencies[ref.page].indexOf(key) < 0) state.dependencies[ref.page].push(key)
    })
    return this.knowledgeSaveState(state) ? { ok: true, writes: 1, kind: kind, id: id, supports: selected.length } : { ok: false, error: "knowledge-save-failed" }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e) } }
  finally { if (snapshot) engine.release(snapshot) }
}
MiniAWikiManager.prototype._knowledgeDerivativeStatus = function(record, snapshot, pending) {
  if (!isMap(record) || !isArray(record.passageSupports) || !record.passageSupports.length) return { active: false, reason: "unknown-provenance" }
  if (record.passageSupports.length > 16) return { active: false, reason: "invalid-provenance" }
  if (record.invalidated === true) return { active: false, reason: "invalidated" }
  var engine = this._retrievalV2
  for (var i = 0; i < record.passageSupports.length; i++) {
    var ref = record.passageSupports[i]
    if (!isMap(ref) || !isString(ref.page) || !isString(ref.passageId) || !/^[a-f0-9]{40}$/.test(String(ref.textHash)) || !isNumber(ref.charStart) || !isNumber(ref.charEnd) || !isFinite(ref.charStart) || !isFinite(ref.charEnd) || Math.floor(ref.charStart) !== ref.charStart || Math.floor(ref.charEnd) !== ref.charEnd) return { active: false, reason: "invalid-provenance" }
    var page = snapshot.catalog.pages[ref.page], passage = snapshot.catalog.passages[ref.passageId]
    if (!page || ref.wikiId !== snapshot.catalog.wikiId || ref.pageId !== page.pageId || ref.revision !== page.revision || !passage || passage.path !== ref.page || !engine._constraints(page, {}) || !engine._active(page, pending, __, __, __, __, snapshot)) return { active: false, reason: "stale-support", page: ref.page }
    if (ref.charStart < passage.charStart || ref.charEnd > passage.charEnd || ref.charEnd <= ref.charStart) return { active: false, reason: "invalid-provenance" }
  }
  for (var j = 0; j < record.passageSupports.length; j++) {
    var support = record.passageSupports[j], raw = engine._body(snapshot, snapshot.catalog.pages[support.page])
    if (sha1(raw.substring(support.charStart, support.charEnd)) !== support.textHash) return { active: false, reason: "invalid-provenance", page: support.page }
  }
  return { active: true, reason: "current-support" }
}
MiniAWikiManager.prototype.knowledgeGetDerivative = function(kind, id) {
  var engine = this._retrievalV2, snapshot
  if (!engine) return { ok: false, error: "v2-required" }
  try {
    var state = this.knowledgeLoadState(); if (state._corrupt) throw new Error("knowledge-state-unavailable")
    if (!isString(id) || !id.length || id.length > 256 || /^(?:__proto__|constructor|prototype)$/.test(id)) throw new Error("invalid-derivative")
    var map = this._knowledgeDerivativeMap(state, kind), record = Object.prototype.hasOwnProperty.call(map, id) ? map[id] : __
    if (!record) return { ok: false, error: "derivative-not-found" }
    snapshot = engine.acquire(); var status = this._knowledgeDerivativeStatus(record, snapshot, engine._pending())
    return status.active ? { ok: true, origin: "derived", record: clone(record), generation: snapshot.generation, evidence: "navigation-or-claim; not-a-verbatim-quotation" } : { ok: false, error: status.reason, restart: status.reason === "stale-support" }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e) } }
  finally { if (snapshot) engine.release(snapshot) }
}
MiniAWikiManager.prototype.knowledgeDerivativeCandidates = function(options, snapshot) {
  var opts = isMap(options) ? options : {}, limit = Math.min(100, Math.max(1, Math.floor(Number(opts.limit) || 25))), owned = !snapshot, engine = this._retrievalV2, self = this
  if (!engine) return { ok: false, error: "v2-required", candidates: [] }
  try {
    if (!snapshot) snapshot = engine.acquire()
    var state = this.knowledgeLoadState(); if (state._corrupt) throw new Error("knowledge-state-unavailable")
    var keys = [], selected = {}, pending = engine._pending(), inspected = 0, findings = [], discoveryBounded = false
    if (isDef(opts.paths) && !isArray(opts.paths)) throw new Error("invalid-maintenance-paths")
    if (isArray(opts.paths)) {
      discoveryBounded = opts.paths.length > 100
      opts.paths.slice(0, 100).some(function(path) {
        path = self._normalizeRetrievalPath(path)
        var postings = state.derivativeRegistry.byPage[path] || []
        for (var j = 0; j < postings.length; j++) {
          if (keys.length >= limit * 8) { discoveryBounded = true; return true }
          var key = postings[j]; if (!selected[key]) { selected[key] = true; keys.push(key) }
        }
        return false
      })
    } else {
      ;["fact", "page-summary", "section-summary"].forEach(function(kind) { Object.keys(self._knowledgeDerivativeMap(state, kind)).forEach(function(id) { keys.push(kind + ":" + id) }) })
    }
    for (var i = 0; i < keys.length && inspected < limit * 8 && findings.length < limit; i++) {
      var split = keys[i].indexOf(":"), kind = keys[i].substring(0, split), id = keys[i].substring(split + 1), record = this._knowledgeDerivativeMap(state, kind)[id]
      if (!record) continue
      inspected++; var status = this._knowledgeDerivativeStatus(record, snapshot, pending)
      if (!status.active) findings.push({ kind: status.reason === "unknown-provenance" ? "ungrounded-derivative" : "stale-derivative", derivativeKind: kind, id: id, reason: status.reason, action: "propose", origin: "derived" })
    }
    return { ok: true, mode: "report", candidates: findings, inspected: inspected, bounded: discoveryBounded || inspected < keys.length, modelCalls: 0, writes: 0 }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), candidates: [], writes: 0, modelCalls: 0 } }
  finally { if (owned && snapshot) engine.release(snapshot) }
}

// Deterministic, bounded comparison of explicitly recorded scalar claims. This
// reports disagreement; it does not extract claims or choose a true source.
MiniAWikiManager.prototype.knowledgeConflictCandidates = function(options, snapshot) {
  var opts = isMap(options) ? options : {}, limit = Math.min(100, Math.max(1, Math.floor(Number(opts.limit) || 25))), engine = this._retrievalV2, owned = !snapshot, self = this
  var overlap = function(left, right) {
    if (isUnDef(left) || isUnDef(right)) return null
    var a = isArray(left) ? left : [left], b = isArray(right) ? right : [right]
    return a.some(function(value) { return b.indexOf(value) >= 0 })
  }
  if (!engine) return { ok: false, error: "v2-required", candidates: [] }
  try {
    if (isDef(opts.paths) && !isArray(opts.paths)) throw new Error("invalid-maintenance-paths")
    if (!snapshot) snapshot = engine.acquire()
    var state = this.knowledgeLoadState(); if (state._corrupt) throw new Error("knowledge-state-unavailable")
    var ids = [], seen = {}, affected = {}, bounded = false, inspected = 0, groups = {}, findings = [], pending = engine._pending()
    if (isArray(opts.paths)) {
      bounded = opts.paths.length > 100
      opts.paths.slice(0, 100).some(function(path) {
        var postings = state.derivativeRegistry.byPage[self._normalizeRetrievalPath(path)] || []
        for (var j = 0; j < postings.length; j++) { if (Object.keys(affected).length >= limit * 8) { bounded = true; return true }; if (!String(postings[j]).startsWith("fact:")) continue; var id = String(postings[j]).substring(5); affected[id] = true }
        return false
      })
      Object.keys(affected).forEach(function(id) {
        var fact = state.facts[id], claim = isMap(fact) && isString(fact.claimKey) ? "$" + fact.claimKey : null
        var peers = claim && isMap(state.derivativeRegistry.byClaim) && isArray(state.derivativeRegistry.byClaim[claim]) ? state.derivativeRegistry.byClaim[claim] : []
        // Existing manifests can predate the claim posting. Scan only those
        // manifests; newly recorded facts use the direct dependency posting.
        if ((state.derivativeRegistry.claimIndexVersion !== 1 || !isMap(state.derivativeRegistry.byClaim)) && claim) peers = Object.keys(state.facts).filter(function(key) { return isMap(state.facts[key]) && state.facts[key].claimKey === fact.claimKey })
        peers.forEach(function(key) { if (!seen[key]) { seen[key] = true; ids.push(key) } })
      })
    } else ids = Object.keys(state.facts)
    for (var i = 0; i < ids.length && inspected < limit * 8 && findings.length < limit; i++) {
      var id = ids[i], fact = state.facts[id]; inspected++
      if (!isMap(fact) || !isString(fact.claimKey) || !fact.claimKey.length || fact.claimKey.length > 128 || !(isString(fact.value) || isNumber(fact.value) && isFinite(fact.value) || isBoolean(fact.value)) || !self._knowledgeDerivativeStatus(fact, snapshot, pending).active) continue
      var applicability = isMap(fact.applicability) ? fact.applicability : {}, key = "$" + fact.claimKey, peers = groups[key] || []
      for (var k = 0; k < peers.length && findings.length < limit; k++) {
        var peer = peers[k], other = isMap(peer.fact.applicability) ? peer.fact.applicability : {}
        if (stringify(fact.value, __, "") === stringify(peer.fact.value, __, "")) continue
        if (["product", "platform", "environment"].some(function(field) { return overlap(applicability[field], other[field]) === false })) continue
        if (isArray(opts.paths) && !affected[id] && !affected[peer.id]) continue
        var versioned = overlap(applicability.version, other.version) === false
        var known = ["product", "version", "platform", "environment"].every(function(field) { return overlap(applicability[field], other[field]) === true })
        findings.push({ kind: versioned ? "version-guidance-divergence" : "recorded-claim-disagreement", claimKey: fact.claimKey, action: "review", reason: "differing-recorded-values", applicabilityOverlap: known ? "exact" : versioned ? "different-versions" : "unknown", evidence: [{ id: peer.id, applicability: clone(other), supports: clone(peer.fact.passageSupports) }, { id: id, applicability: clone(applicability), supports: clone(fact.passageSupports) }], origin: "derived", resolution: "not-automated" })
      }
      peers.push({ id: id, fact: fact }); groups[key] = peers
    }
    return { ok: true, mode: "report", candidates: findings, inspected: inspected, bounded: bounded || inspected < ids.length, writes: 0, modelCalls: 0 }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), candidates: [], writes: 0, modelCalls: 0 } }
  finally { if (owned && snapshot) engine.release(snapshot) }
}

// Only explicit approved reconciliation mutates derivative authority; reports never do.
MiniAWikiManager.prototype.knowledgeReconcileDerivatives = function(options) {
  var opts = isMap(options) ? options : {}, report = this.knowledgeDerivativeCandidates(opts), snapshot, engine = this._retrievalV2
  if (!report.ok) return report
  if (opts.dryRun !== false) return merge(report, { dryRun: true })
  if (opts.approved !== true) return { ok: false, error: "approval-required", candidates: report.candidates, writes: 0, modelCalls: 0 }
  if (this._access !== "rw") return { ok: false, error: "wiki-read-only", writes: 0 }
  if (this._knowledgeJournalPending()) return { ok: false, error: "ingest-pending", writes: 0 }
  try {
    var state = this.knowledgeLoadState(); if (state._corrupt) throw new Error("knowledge-state-unavailable")
    snapshot = engine.acquire(); var pending = engine._pending(), invalidated = [], self = this
    report.candidates.forEach(function(candidate) {
      var record = self._knowledgeDerivativeMap(state, candidate.derivativeKind)[candidate.id]
      if (!record || record.invalidated === true) return
      var status = self._knowledgeDerivativeStatus(record, snapshot, pending)
      // Never infer support or automatically delete an ungrounded legacy summary.
      if (status.reason === "stale-support" || status.reason === "invalid-provenance") { record.invalidated = true; invalidated.push({ kind: candidate.derivativeKind, id: candidate.id }) }
    })
    if (invalidated.length && !this.knowledgeSaveState(state)) throw new Error("knowledge-save-failed")
    return { ok: true, mode: "deterministic-repair", writes: invalidated.length ? 1 : 0, modelCalls: 0, invalidated: invalidated, bounded: report.bounded }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), writes: 0, modelCalls: 0 } }
  finally { if (snapshot) engine.release(snapshot) }
}

// Legacy ingestion records are usable only when referenced by their complete source list.
// Other producers retain their existing contract.
// Resolve Office evidence and journal payloads against the wiki-local content store.
MiniAWikiManager.prototype._officePayload = function(ref) {
  if (!isString(ref) || !/^[a-f0-9]{64}$/.test(ref)) return __
  var file = new java.io.File(this._getIndexRoot() + "/.mini-a-wiki-ingest/office-blobs/" + ref + ".txt")
  if (!file.isFile() || java.nio.file.Files.isSymbolicLink(file.toPath()) || file.length() > 1048576) return __
  try {
    var text = io.readFileString(String(file))
    return String(sha256(text)) === ref ? text : __
  } catch(error) {
    return __
  }
}

MiniAWikiManager.prototype.knowledgeChunkActive = function(state, chunk) {
  var key = chunk.sourceKey
  if (!key) {
    var owners = Object.keys(state.sources).filter(function(k) { return state.sources[k].page === chunk.page })
    if (!owners.length) return true
    return owners.some(function(k) { return (state.sources[k].chunks || []).some(function(c) { return c.id === chunk.id && c.hash === chunk.hash }) })
  }
  var source = state.sources[key]
  return isMap(source) && source.active !== false && source.page === chunk.page && source.generation === chunk.generation && sha1(String((chunk.textRef ? this._officePayload(chunk.textRef) : chunk.text) || "")) === chunk.hash &&
    (source.chunks || []).some(function(c) { return c.id === chunk.id && c.hash === chunk.hash })
}

// Explicit revision-bound repair; no model, inferred trust or editorial timestamp.
MiniAWikiManager.prototype.knowledgeRepairStructure = function(options) {
  var opts = isMap(options) ? options : {}, engine = this._retrievalV2, snapshot, self = this, wrote = false
  if (!engine) return { ok: false, error: "v2-required", writes: 0, modelCalls: 0 }
  try {
    var path = this._normalizeRetrievalPath(opts.path)
    if (String(opts.path).startsWith("@") || this._isSearchExcludedPath(path)) throw new Error("protected-repair-path")
    if (opts.kind !== "missing-heading") throw new Error("unsupported-structural-repair")
    if (!isString(opts.revision) || !/^[a-f0-9]{40}$/.test(opts.revision)) throw new Error("repair-revision-required")
    snapshot = engine.acquire()
    var page = snapshot.catalog.pages[path]
    if (!page || page.revision !== opts.revision) throw new Error("stale-repair-proposal")
    if (!engine._active(page,engine._pending(),__,__,__,__,snapshot)) throw new Error("stale-or-pending-evidence")
    var raw = this._backend.read(path)
    if (!isString(raw) || sha1(raw) !== opts.revision) throw new Error("stale-repair-proposal")
    var parsed = global.MiniAWikiRetrievalV2.parse(path,raw,engine.config.passageChars,true)
    if (parsed.outline.length) throw new Error("repair-no-longer-applicable")
    var title = isString(page.metadata.title) ? page.metadata.title.trim() : ""
    if (!title || title.length > 240 || /[\x00-\x1f\x7f#`]/.test(title)) throw new Error("heading-title-required")
    var newline = raw.indexOf("\r\n") >= 0 ? "\r\n" : "\n", offset = parsed.bodyStart
    var insertion = (offset && raw.charAt(offset-1) !== "\n" ? newline : "") + "# " + title + newline + newline
    var proposed = raw.substring(0,offset) + insertion + raw.substring(offset)
    var proposal = { kind: opts.kind, path: path, revision: opts.revision, charOffset: offset, insertedText: insertion, proposedRevision: sha1(proposed) }
    if (opts.dryRun !== false) return { ok: true, mode: "propose", dryRun: true, proposal: proposal, writes: 0, modelCalls: 0 }
    if (opts.approved !== true) return { ok: false, error: "approval-required", proposal: proposal, writes: 0, modelCalls: 0 }
    if (this._access !== "rw") throw new Error("wiki-read-only")
    if (this._knowledgeJournalPending()) throw new Error("ingest-pending")
    return engine._guard(function() {
      if (self._knowledgeJournalPending()) throw new Error("ingest-pending")
      var saved = self.write(path, proposed, __, { preserveRaw: true, condition: { revision: opts.revision } })
      if (!saved.ok) throw new Error(saved.error === "stale-revision" || saved.error === "page-not-found" ? "stale-repair-proposal" : saved.error)
      wrote = true
      return { ok: !self._lastServingUpdate || self._lastServingUpdate.ok === true, mode: "deterministic-repair", proposal: proposal, writes: 1, modelCalls: 0, publication: self._lastServingUpdate }
    })
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), writes: wrote ? 1 : 0, modelCalls: 0 } }
  finally { if(snapshot)engine.release(snapshot) }
}

// OpenAF load()/require() callers may hold a constructor from another library scope.
// Install the shared primitives on that instance without opening another manager.
var __miniAKnowledgeSaveUnlocked = MiniAWikiManager.prototype.knowledgeSaveState
MiniAWikiManager.prototype.knowledgeSaveState = function(state) {
  var lock
  try {
    if (["fs", "s3fs"].indexOf(this._backendType) >= 0 && this._access === "rw" && !this._archiveRoot) lock = __miniAWikiWriterLock(this._backend.root)
    return __miniAKnowledgeSaveUnlocked.call(this, state)
  } finally { if (lock) lock.release() }
}
global.__miniAWikiKnowledge = { versions: MINI_A_WIKI_KNOWLEDGE, Budget: MiniAWikiKnowledgeBudget, methods: {} }
Object.keys(MiniAWikiManager.prototype).forEach(function(k) {
  if (/^(knowledge|_knowledge|assembleContext)/.test(k)) global.__miniAWikiKnowledge.methods[k] = MiniAWikiManager.prototype[k]
})

global.__miniAWikiKnowledge.install = function(manager) {
  Object.keys(global.__miniAWikiKnowledge.methods).forEach(function(key) {
    if (!isFunction(manager[key]) || key === "assembleContext" && manager[key] === manager._assembleContextPlaceholder) manager[key] = global.__miniAWikiKnowledge.methods[key]
  })
  return manager
}
