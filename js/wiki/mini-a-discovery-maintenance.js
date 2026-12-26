// Maintenance runs only from a local operator job. Never dispatch a goal,
// infer authorisation from a session or send session observations upstream.
var MiniADiscoveryMaintenance = (function() {
  var identifier = MiniADiscoveryPolicy.identifier

  // Keep diagnostics free of profile and session content.
  function check(condition, code) {
    if (!condition) throw { discoveryCode: code || "invalid_maintenance" }
  }

  // An absent schedule grants no background or online Dream authority.
  function validate(policy, limit) {
    var m = policy.maintenance
    if (!Object.prototype.hasOwnProperty.call(policy, "maintenance")) return
    var fields = ["runId", "historySeconds", "dream", "capture", "online"]
    check(isMap(m) && !policy.agent && policy.control === true && identifier(m.runId) &&
      Object.keys(m).every(k => fields.includes(k)))
    limit(m.historySeconds, 31536000)
    if (isDef(m.dream)) check(isBoolean(m.dream))
    if (isDef(m.capture)) {
      check(m.dream === true && isArray(m.capture) && m.capture.length <= 64 && m.capture.every(identifier))
    }
    if (!isDef(m.online)) return
    var o = m.online
    check(isMap(o) && !policy.planner && !policy.requireApproval &&
      Object.keys(o).every(k => ["modes", "calls", "dailyCalls", "seconds", "intervalSeconds", "idleSeconds"].includes(k)))
    check(isArray(o.modes) && o.modes.length > 0 && o.modes.length <= 4 &&
      o.modes.every(mode => ["scheduled", "change", "idle", "onlineDream"].includes(mode)))
    limit(o.calls, policy.calls)
    limit(o.dailyCalls, 1024)
    check(o.calls <= o.dailyCalls)
    limit(o.seconds, policy.seconds)
    limit(o.intervalSeconds, 31536000)
    if (o.modes.includes("idle")) limit(o.idleSeconds, 86400)
  }

  // Scope and retention apply to previous snapshots even before physical
  // compaction. Never discard the current receipt or a human correction.
  function trim(state, policy) {
    var m = policy.maintenance
    if (!m || state.runId !== m.runId) return
    var cutoff = now() - m.historySeconds * 1000
    state.previous = (state.previous || []).filter(v => v.completed > cutoff)
    state.strategies = (state.strategies || []).filter(s => s.expires > now())
  }

  // Keep only fixed template references. Arguments always come from a fresh
  // inventory and the broker, never from prior observations or session data.
  function remember(state, policy, task, accepted) {
    if (!policy.maintenance || state.runId !== policy.maintenance.runId) return
    var items = state.strategies || []
    var name = task.source.id + "/" + task.rule.name
    var item = items.filter(s => s.template === name)[0]
    if (!item) {
      item = { template: name, successes: 0, failures: 0, calls: 0 }
      items.push(item)
    }
    item.calls++
    item[accepted ? "successes" : "failures"]++
    item.expires = now() + policy.maintenance.historySeconds * 1000
    state.strategies = items
  }

  // Break ties within the same goal priority and breadth round only.
  function rank(tasks, previous) {
    if (!previous || !previous.strategies || !previous.strategies.length) return
    var scores = Object.create(null)
    previous.strategies.forEach(function(s) {
      if (s.expires > now()) scores[s.template] = (s.successes - s.failures) / s.calls
    })
    // Unknown templates start with neutral priority.
    function score(task) {
      return scores[task.source.id + "/" + task.rule.name] || 0
    }
    tasks.sort((a, b) => b.priority - a.priority || a.position - b.position || score(b) - score(a) || a.index - b.index)
  }

  // Capture exact, administrator-approved topics only. Store the observation
  // that a search found something or left a gap, never paths, text or counts.
  function capture(records, m, signal) {
    check(isArray(m.capture) && m.capture.includes(signal.topic) && isBoolean(signal.found), "capture_denied")
    var kind = signal.found ? "hit" : "gap"
    if (!records.some(r => r.topic === signal.topic && r.kind === kind)) {
      records.push({ topic: signal.topic, kind: kind, recorded: now() })
    }
  }

  // Require a host-owned activity marker. Missing information is not idle.
  function idle(o, store) {
    var path = store + "/activity"
    var marker = new java.io.File(path)
    check(String(marker.getCanonicalPath()) === path && marker.isFile() && marker.lastModified() > 0, "activity_required")
    return now() - marker.lastModified() >= o.idleSeconds * 1000
  }

  // One shared rolling budget across all online triggers. Charge the worst
  // case before inventory. A crash or uncertain completion cannot refund it.
  function reserve(log, o, mode, store) {
    var at = now()
    check(!log.active || log.active.until <= at, "maintenance_busy")
    if (mode === "idle" && !idle(o, store)) return "active"
    log.charges = (log.charges || []).filter(c => c.at > at - 86400000)
    if (log.next > at) return "not_due"
    if (log.charges.reduce((sum, c) => sum + c.calls, 0) + o.calls > o.dailyCalls) return "daily_budget"
    log.active = { token: genUUID(), until: at + o.seconds * 1000 }
    log.next = at + o.intervalSeconds * 1000
    log.charges.push({ at: at, calls: o.calls })
  }

  return { idle: idle, validate: validate, trim: trim, rank: rank, remember: remember, capture: capture, reserve: reserve }
})()
