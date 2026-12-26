// Human review belongs to one run. Only the trusted host installs callbacks.
MiniA.prototype.setHitlFn = function(fn, notify) {
  this._hitlFn = isFunction(fn) ? fn : __
  this._hitlNotify = isFunction(notify) ? notify : __
}

// Keep request records separate from snapshots, which can be rewritten by checkpoints.
function miniAReviewFile(root, id, update) {
  if (!isString(id) || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,159}$/.test(id)) throw new Error("Invalid review run ID")
  var dir = new java.io.File(root, id)
  var files = java.nio.file.Files
  if (files.isSymbolicLink(dir.toPath())) throw new Error("Invalid review directory")
  var path = new java.io.File(dir, "review.json")
  var lock = new java.io.RandomAccessFile(new java.io.File(dir, "review.lock"), "rw")
  try {
    if (!lock.getChannel().tryLock()) throw new Error("Review busy")
    if (files.isSymbolicLink(path.toPath())) throw new Error("Invalid review file")
    var record = path.exists() ? io.readFileJSON(String(path)) : { version: 1, decisions: [], dispatched: {} }
    if (record.version !== 1) throw new Error("Unsupported review version")
    if (!update) return record
    update(record)
    var tmp = files.createTempFile(dir.toPath(), "review-", ".tmp")
    try {
      io.writeFileJSON(String(tmp), record)
      files.move(tmp, path.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    } finally {
      files.deleteIfExists(tmp)
    }
    return record
  } finally {
    lock.close()
  }
}

// Local filesystem access is the authority for durable approval.
MiniA.prototype.submitHitl = function(runId, requestId, decision, args) {
  if (!isString(runId) || !isString(requestId)) throw new Error("Missing review identity")
  var root = this._runHome(args || {})
  miniAReviewFile(root, runId, function(record) {
    var p = record.pending
    if (!p || p.id !== requestId || p.decision || p.expires <= now() ||
        record.owner !== String(java.lang.System.getProperty("user.name")) ||
        ["approve", "reject", "alternative", "cancel"].indexOf(decision) < 0) throw new Error("Invalid or expired review")
    p.decision = decision
    p.decided = now()
  })
  return true
}

// Normalize options once, including sessions that reuse an agent.
MiniA.prototype._initHitl = function(args) {
  var mode = String(isDef(args.hitl) ? args.hitl : "off").trim().toLowerCase()
  if (["off", "policy", "auto", "strict"].indexOf(mode) < 0) throw new Error("Invalid hitl mode")
  this._hitl = __
  if (mode === "off") return
  var ttl = Number(isDef(args.hitltimeout) ? args.hitltimeout : 300000)
  if (!isFinite(ttl) || ttl < 1 || ttl > 86400000) throw new Error("Invalid hitltimeout")
  var points = String(isDef(args.hitlcheckpoints) ? args.hitlcheckpoints : "action").toLowerCase().split(/[,\s]+/)
  if (points.some(k => ["action", "clarification", "plan", "result"].indexOf(k) < 0)) throw new Error("Invalid hitlcheckpoints")
  if (mode === "strict" && points.indexOf("action") < 0) points.push("action")
  this._hitl = { mode: mode, points: points, ttl: ttl, session: this._hitlSession || genUUID(),
    lock: new java.util.concurrent.locks.ReentrantLock(), args: args, rejected: {},
    metrics: { requests: 0, approvals: 0, waiting_ms: 0, blocked: 0 },
    sign: this._initHitlSign(args) }
}

// Environment lookup for the signing secret; tests replace it because OpenAF's getEnv is a constant.
MiniA._hitlEnv = function(name) {
  return getEnv(name)
}

// Opt-in signing reads the HS256 secret from the environment so it never enters args, logs or snapshots.
MiniA.prototype._initHitlSign = function(args) {
  if (toBoolean(isDef(args.hitlsign) ? args.hitlsign : false) !== true) return __
  var envName = String(isDef(args.hitlsignkeyenv) && String(args.hitlsignkeyenv).trim().length > 0 ? args.hitlsignkeyenv : "MINI_A_HITL_SIGN_KEY").trim()
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(envName)) throw new Error("Invalid hitlsignkeyenv")
  var secret = MiniA._hitlEnv(envName)
  var bytes = isDef(secret) && secret !== null ? af.fromString2Bytes(String(secret)) : null
  if (bytes === null || bytes.length < 32) throw new Error("hitlsign requires a secret of at least 32 bytes in " + envName)
  var signTtl = Number(isDef(args.hitlsignttl) ? args.hitlsignttl : 60000)
  if (!isFinite(signTtl) || signTtl < 1000 || signTtl > 3600000) throw new Error("Invalid hitlsignttl")
  ow.loadServer()
  return { key: Packages.io.jsonwebtoken.security.Keys.hmacShaKeyFor(bytes), ttl: signTtl, env: envName }
}

// Canonical argument digest that an OpenAF MCP server can recompute from the received arguments.
MiniA._hitlArgsDigest = function(params) {
  return sha256(stringify(sortMapKeys(isMap(params) ? params : {}, true), __, ""))
}

// The header value is the plain request ID, or a short-lived JWT bound to the tool and its arguments.
MiniA.prototype._hitlApprovalToken = function(id, toolName, params) {
  var h = this._hitl
  if (!h || !h.sign) return id
  var issued = new Date()
  var claims = { tool: String(toolName), args_sha256: MiniA._hitlArgsDigest(params) }
  if (isString(h.runId)) claims.run = h.runId
  return ow.server.jwt.sign(h.sign.key, {
    id: id,
    issuer: "mini-a",
    subject: String(toolName),
    issuedAt: issued,
    expiration: new Date(issued.getTime() + h.sign.ttl),
    claims: claims
  })
}

// Attach the authorization only to the actual HTTP dispatch.
MiniA.prototype._mcpApprovalMeta = function(grant, name, params, meta) {
  if (!isString(grant.id)) return meta
  var call = Object.assign({}, isMap(meta) ? meta : {})
  call.requestHeaders = Object.assign({}, isMap(call.requestHeaders) ? call.requestHeaders : {}, {
    "hitl-approval-id": this._hitlApprovalToken(grant.id, name, params)
  })
  return call
}

// Bind a restart to the original authority and take an exclusive execution lease.
MiniA.prototype._bindHitl = function(run, args) {
  var h = this._hitl
  if (h) h.runId = run.runId
  if (!run.persist) return
  if (!h) {
    if (run.state.hitl) throw new Error("Resume requires original HITL settings")
    return
  }
  var root = this._runHome(args)
  if (java.nio.file.Files.isSymbolicLink(new java.io.File(run.runDir).toPath())) throw new Error("Invalid review directory")
  if (!args.resumerun && java.nio.file.FileSystems.getDefault().supportedFileAttributeViews().contains("posix")) {
    java.nio.file.Files.setPosixFilePermissions(new java.io.File(run.runDir).toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("rwx------"))
  }
  h.lease = new java.io.RandomAccessFile(run.runDir + "/review.active", "rw")
  if (!h.lease.getChannel().tryLock()) throw new Error("Review run already active")
  var owner = String(java.lang.System.getProperty("user.name"))
  var scope = sha256(this._stableStringify([owner, run.runId, h.mode, h.points, h.ttl, args.goal, this._hitlSession,
    this._policyRuntime.definitions || this._policyRuntime.definition, args.fileallow, args.utilsroot, args.wiki, args.mcp, args.readwrite, args.useshell]))
  var ledger = miniAReviewFile(root, run.runId, function(r) {
    if (r.scope && (r.scope !== scope || !args.resumerun || r.closed)) throw new Error("Stale or incompatible review")
    if (args.resumerun && !r.scope) throw new Error("Missing review record")
    r.scope = scope
    r.owner = owner
    r.session = r.session || h.session
  })
  h.session = ledger.session
  h.id = run.runId
  h.root = root
  h.resume = ledger.pending
  h.previous = ledger.dispatched
  h.completed = ledger.decisions.filter(d => d.decision === "approve").map(d => d.key)
  run.state.hitl = { mode: h.mode, version: 1 }
}

// Only the human adapter receives previews. Notifications carry opaque identifiers.
function miniAReviewPreview(value) {
  var s = String(value).replace(/[\x00-\x1f\x7f]/g, " ")
  if (/password|secret|credential|token|authorization|bearer|api[-_]?key|private key|:\/\/[^/ ]+@|sk-[\w-]{10}/i.test(s)) return "[sensitive details withheld]"
  return s.substring(0, 1200)
}

// Record terminal state even when a tool adapter converts an exception into an observation.
MiniA.prototype._blockHitl = function(status) {
  var h = this._hitl
  if (!h.status) {
    h.status = status
    h.metrics.blocked++
    this.state = "stop"
    this.fnI("warn", "Human review " + status + (h.id ? " · " + h.id : ""))
  }
  return false
}

// Use the existing rate-limited decision gate only for ambiguous requirement signals.
MiniA.prototype._hitlClarify = function(args) {
  var h = this._hitl
  if (!h || h.points.indexOf("clarification") < 0) return
  if (h.resume && h.resume.checkpoint !== "clarification") return
  var goal = String(args.goal || "")
  if (h.mode === "auto" && !h.resume && !/\b(TBD|unspecified|either|whichever|maybe|something|somewhere)\b|\{\{[^}]+\}\}/i.test(goal)) return
  if (h.mode === "auto" && !h.resume && !/\b(TBD|unspecified)\b|\{\{/.test(goal)) {
    if (!this._decision) this._initDecisionRuntime(args)
    var answer = this._decisionGate("hitl", { usedecide: String(args.usedecide) !== "false" },
      { alternatives: /\beither\b/i.test(goal), discretion: /\bwhichever\b/i.test(goal), vagueTarget: /somewhere|something/i.test(goal) },
      { ask: { type: "boolean", instructions: "Is there an unresolved choice or missing target without explicit discretion?" } },
      a => Object.keys(a).length === 1 && a.ask.type === "boolean" && isBoolean(a.ask.value))
    if (answer && answer.ask.value === false) return
  }
  if (this._review({ type: "clarification", name: "Clarify goal" }, { goal: goal }, true, "clarification") && h.feedback) {
    args.goal = goal + "\nUser clarification: " + h.feedback
  }
}

// Recompute local target identity after the human returns and on restart.
MiniA.prototype._reviewKey = function(op, input, point) {
  var h = this._hitl
  var paths = [input.path, input.file, input.filePath, input.destination, input.to]
  if (isString(input.patchText)) {
    input.patchText.split(/\r?\n/).forEach(function(line) {
      var match = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/.exec(line)
      if (match) paths.push(match[1].trim())
    })
  }
  var root = h.args.utilsroot || "."
  if ((op.type === "wiki_write" || op.wiki) && this._wikiManager && this._wikiManager._config) root = this._wikiManager._config.root || root
  if (op.type === "filesystem") root = "."
  var agent = this
  var resource = paths.filter(path => isString(path) && path.length > 0 && !/:\/\//.test(path)).map(function(path) {
    var file = new java.io.File(path)
    if (!file.isAbsolute()) file = new java.io.File(String(root), path)
    file = file.getCanonicalFile()
    var canonical = agent._filePath(String(file))
    var state = [canonical, file.exists(), file.lastModified(), file.length()]
    if (file.isFile()) {
      var digest = java.security.MessageDigest.getInstance("SHA-256")
      var stream = new java.security.DigestInputStream(new java.io.FileInputStream(file), digest)
      try {
        stream.transferTo(java.io.OutputStream.nullOutputStream())
        state.push(String(java.util.Base64.getEncoder().encodeToString(digest.digest())))
      } finally {
        stream.close()
      }
    }
    return state
  })
  var policy = this._policyRuntime || {}
  return sha256(this._stableStringify([h.session, h.runId, point, op, input, resource, policy.definitions || policy.definition,
    h.args.wikiaccess, h.args.wikiroot, h.args.utilsroot, h.args.fileallow, h.args.readwrite, h.args.shellallow,
    h.args.usesandbox, h.args.sandboxprofile, h.args.utilsallow, h.args.utilsdeny, h.args.mcp,
    h.args.policyfile ? sha256(io.readFileBytes(this._filePath(h.args.policyfile))) : null]))
}

// Serialize prompts per agent. A grant is consumed before returning to the caller.
// An optional grant map receives the request ID after an explicit human approval.
MiniA.prototype._review = function(op, input, safe, checkpoint, required, grant) {
  var h = this._hitl
  if (!h) return true
  var point = checkpoint || "action"
  h.lock.lock()
  try {
    if (h.status || this._stopRequested) return this._blockHitl("cancelled")
    if (h.alternative && point === "result") return this._blockHitl("alternative")
    var decision = this._policyDecision(op)
    if (decision.decision === "deny") return this._blockHitl("denied")
    if (h.reviewing) return this._blockHitl("blocked")
    var needsReview = required || decision.decision === "approval" || (h.points.indexOf(point) >= 0 &&
      (point !== "action" || h.mode !== "policy" && !safe))
    if (!needsReview && (!h.id || safe)) {
      if (point === "action") h.alternative = false
      return true
    }
    var key = this._reviewKey(op, input, point)
    // A changed risk estimate or catalog must not revive an uncertain dispatch.
    var effect = sha256(this._stableStringify([op.type, op.name, op.action, input]))
    if (point !== "action" && h.completed && h.completed.indexOf(key) >= 0) return true
    if (h.rejected[effect] || h.previous && h.previous[effect]) return this._blockHitl("blocked")
    var p = h.resume
    if (p && p.checkpoint !== point && point !== "action") return this._blockHitl("stale")
    if (p && p.key !== key) return this._blockHitl("stale")
    if (needsReview) {
      var target = input.path || input.url || input.command || input.goal || op.name
      var label = "Pending human review · " + point + "\nOperation " + miniAReviewPreview(op.name) +
        "\nTarget " + miniAReviewPreview(target) + "\nReason " + (decision.decision === "approval" ? decision.reason : required ? "Required by guard" : h.mode + " review") +
        "\nRisk " + (op.risk || (safe ? "low" : "unknown")) + " · Impact " + (point !== "action" ? "accept " + point : safe ? "inspection" : "may change resources") +
        "\n" + miniAReviewPreview(stringify(input, __, ""))
      if (!p) {
        p = { id: genUUID(), key: key, checkpoint: point, operation: op.type, name: miniAReviewPreview(op.name),
          target: input.command || input.goal || input.url ? "[private]" : miniAReviewPreview(target), risk: op.risk || (safe ? "low" : "unknown"), expires: now() + h.ttl }
        h.metrics.requests++
        if (h.id) miniAReviewFile(h.root, h.id, function(r) {
          if (r.pending) throw new Error("Review already pending")
          r.pending = p
        })
        if (this._hitlNotify) {
          try {
            this._hitlNotify({ run: h.runId, id: p.id, checkpoint: point, expires: p.expires })
          } catch (ignoreNotify) {
            this.fnI("warn", "Review notification failed")
          }
        }
      }
      h.pending = p
      h.reviewing = true
      var started = now()
      var choice = p.decision
      if (!choice && p.expires > started) {
        var choices = ["Reject", "Approve once", "Request alternative", "Cancel"]
        if (point === "clarification") choices.push("Clarify")
        var reply
        if (this._hitlFn) reply = this._hitlFn(merge(clone(p), { label: label, choices: choices }))
        else if (this._confirmFn || java.lang.System.console() !== null && !toBoolean(h.args.shellbatch)) {
          var selected = this._confirmFn ? this._confirmFn(label, choices, p.expires) : askChoose(label, choices)
          reply = ["reject", "approve", "alternative", "cancel", "clarify"][selected]
        } else if (h.id) return this._blockHitl("waiting_for_human")
        if (isMap(reply)) {
          h.feedback = reply.text
          reply = reply.decision
        }
        if (reply === "clarify" && point === "clarification") {
          if (!h.feedback && this._userInputFn) h.feedback = this._userInputFn({ private: true, label: "Clarify the goal" })
          else if (!h.feedback && java.lang.System.console() !== null) {
            var prompt = function() { return ask("Clarify the goal ") }
            h.feedback = isString(this._terminalInputLock) ? syncFn(prompt, this._terminalInputLock) : prompt()
          }
          if (isString(h.feedback) && h.feedback.trim()) reply = "approve"
        }
        choice = reply
      }
      h.metrics.waiting_ms += now() - started
      if (p.expires <= now()) choice = "expired"
      h.reviewing = false
      if (this._stopRequested || h.status) choice = "cancel"
      if (choice === "approve" && (key !== this._reviewKey(op, input, point) || this._policyDecision(op).decision === "deny")) choice = "stale"
      if (h.id) miniAReviewFile(h.root, h.id, function(r) {
        if (!r.pending || r.pending.id !== p.id || r.pending.decision !== p.decision) throw new Error("Review changed")
        r.decisions.push({ id: p.id, key: key, decision: choice || "blocked", at: now() })
        delete r.pending
        if (choice === "approve" && !safe && point === "action") r.dispatched[effect] = true
        if (choice !== "approve") r.closed = true
      })
      h.pending = h.resume = __
      if (choice !== "approve") {
        h.rejected[effect] = true
        // Let the model propose a distinct action without exposing the private reply.
        if (choice === "alternative" && point === "action" && !h.id) {
          h.alternative = true
          return false
        }
        return this._blockHitl(["alternative", "expired", "stale", "clarify"].indexOf(choice) >= 0 ? choice : choice === "cancel" ? "cancelled" : "rejected")
      }
      h.metrics.approvals++
      if (isMap(grant)) grant.id = p.id
    } else if (h.id && !safe) {
      miniAReviewFile(h.root, h.id, function(r) { r.dispatched[effect] = true })
    }
    if (point === "action") h.alternative = false
    return true
  } catch (e) {
    return this._blockHitl(h.pending && h.pending.expires <= now() ? "expired" : "blocked")
  } finally {
    h.lock.unlock()
  }
}

// Expose only fixed status strings in tool observations.
MiniA.prototype._reviewMessage = function() {
  return this._hitl.alternative ? "Human requested a different operation. Do not retry this action." : "Human review " + this._hitl.status
}

// Both response formats share this wiki gate.
MiniA.prototype._reviewWiki = function(path, action, params) {
  var op = { type: "wiki_write", name: path, action: action }
  if (!this._hitl) return this._policyDecision(op)
  return { decision: this._review(op, params, false) ? "allow" : "deny", reason: this._reviewMessage() }
}
