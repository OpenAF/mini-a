// Fixed, source-bound questions. The worker never receives a goal, wiki path,
// credentials, tool arguments, model configuration or an executable subtask.
var MiniADiscoveryCoordinator = (function() {
  var identifier = MiniADiscoveryPolicy.identifier

  // Keep transport failures independent of upstream bodies and secrets.
  function check(condition, code) {
    if (!condition) throw { discoveryCode: code || "worker_denied" }
  }

  // Load delegation only for explicitly distributed or parallel work.
  function manager(width) {
    if (typeof SubtaskManager === "undefined") loadLib(__miniAPath("js/core/mini-a-subtask.js"))
    return new SubtaskManager({}, { maxConcurrent: width, maxAttempts: 1 })
  }

  // Remote transfer is restricted to public metadata from an exact reviewed
  // contract. The source endpoint is only present in the worker's profile.
  function validate(policy) {
    var agent = policy.agent
    if (Object.prototype.hasOwnProperty.call(policy, "agent")) {
      check(isMap(agent) && Object.keys(agent).length === 2 && identifier(agent.id) && identifier(agent.zone))
      check(policy.sources.length === 1 && policy.control === false && policy.publish === false &&
        !policy.requireApproval && !policy.planner && !policy.concurrency)
    }
    policy.sources.forEach(function(source) {
      var worker = agent || source.worker
      if (!agent && !Object.prototype.hasOwnProperty.call(source, "worker")) return
      check(isMap(worker) && identifier(worker.id) && identifier(worker.zone) && policy.audience === "public")
      check(!source.document && !MiniADiscoveryPolicy.restriction(source) &&
        isArray(source.allow) && source.allow.length <= 64 && source.allow.every(r => r.kind === "metadata"))
      if (agent) {
        check(!Object.prototype.hasOwnProperty.call(source, "worker") && isString(source.url))
      } else {
        check(Object.keys(worker).length === 3 && !isDef(source.url) && isString(worker.url) &&
          /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/discovery$/.test(worker.url))
      }
    })
  }

  // Bind both administrators to the same fields, schema, privacy and limits.
  function contract(source) {
    var copy = {}
    Object.keys(source).sort().forEach(function(k) {
      if (k !== "url" && k !== "worker") copy[k] = source[k]
    })
    return sha256(JSON.stringify(copy))
  }

  // Use a dedicated process secret per trusted worker, never a model key.
  function secret(id) {
    var key = getEnv("MINIA_DISCOVERY_TOKEN_" + id)
    check(isString(key) && key.length >= 32 && key.length <= 256, "worker_key_required")
    return key
  }

  // Authenticate the exact UTF-8 envelope, including direction and request nonce.
  function mac(key, direction, payload) {
    var signer = javax.crypto.Mac.getInstance("HmacSHA256")
    signer.init(new javax.crypto.spec.SecretKeySpec(af.fromString2Bytes(key), "HmacSHA256"))
    return signer.doFinal(af.fromString2Bytes(direction + "\n" + payload))
  }

  function seal(key, direction, value) {
    var payload = JSON.stringify(value)
    return { payload: payload, tag: String(java.util.Base64.getEncoder().encodeToString(mac(key, direction, payload))) }
  }

  function open(key, direction, envelope) {
    check(isMap(envelope) && isString(envelope.payload) && isString(envelope.tag) && envelope.tag.length === 44)
    check(java.security.MessageDigest.isEqual(mac(key, direction, envelope.payload),
      java.util.Base64.getDecoder().decode(String(envelope.tag))))
    return JSON.parse(envelope.payload)
  }

  // Never negotiate ordinary goal execution as a fallback.
  function send(source, operation, question, deadline, post, meter) {
    var worker = source.worker
    var key = secret(worker.id)
    var request = {
      version: 1, id: worker.id, zone: worker.zone, source: source.id, contract: contract(source),
      nonce: genUUID(), operation: operation, until: deadline, question: question
    }
    var reply = post(worker.url, seal(key, "request", request), deadline, false, 65536, meter)
    var value = open(key, "response", reply)
    check(value.nonce === request.nonce && value.ok === true, "worker_denied")
    return value.data
  }

  // Only coordinator-approved template names can enter the queue.
  function inventory(source, deadline, post, meter) {
    var card = send(source, "inventory", {}, deadline, post, meter)
    check(manager(1)._isWorkerProfileCompatible(card, { requiresDiscovery: true, requiresBudget: true }), "worker_incompatible")
    check(isString(card.scope) && /^[a-f0-9]{64}$/.test(card.scope) && isArray(card.grants) &&
      card.grants.length <= source.allow.length && card.capacity === 1, "worker_incompatible")
    var seen = Object.create(null)
    return card.grants.map(function(item) {
      var rule = source.allow.filter(r => r.name === item.name)[0]
      check(rule && !seen[item.name] && (!isDef(item.revision) || /^[a-f0-9]{64}$/.test(item.revision)))
      seen[item.name] = true
      check(MiniADiscoveryPolicy.decide(source, { name: rule.name, inputSchema: rule.schema }).rule === rule)
      return { source: source, rule: rule, revision: item.revision, workerScope: card.scope }
    })
  }

  // If the reply was lost, ask only for its receipt, never execute again.
  function verify(task, lease, until, post, meter) {
    var q = { lease: lease, scope: task.workerScope, name: task.rule.name, revision: task.revision }
    var result
    try {
      result = send(task.source, "verify", q, until, post, meter)
    } catch (e) {
      if (e.discoveryCode === "worker_denied" || now() >= until) throw e
      meter.recoveries = 1
      try {
        result = send(task.source, "receipt", q, until, post, meter)
      } catch (missing) {
        throw { discoveryCode: "worker_uncertain" }
      }
    }
    check(result.lease === lease && result.scope === task.workerScope && result.name === task.rule.name &&
      result.revision === task.revision && isArray(result.pairs) && result.pairs.length <= (task.source.maxRows || 100))
    check(Number.isInteger(result.bytes) && result.bytes >= 0 && result.bytes <= (task.source.maxResponseBytes || 65536))
    meter.sourceBytes = result.bytes
    var fields = task.rule.fields || { subject: "subject", object: "object" }
    var block = {}
    block[task.rule.collection || "rows"] = result.pairs.map(function(pair) {
      check(isArray(pair) && pair.length === 2 && pair.every(identifier))
      var row = {}
      row[fields.subject] = pair[0]
      row[fields.object] = pair[1]
      return row
    })
    return block
  }

  // Worker policy is loaded independently. A matching lease can only recover
  // the same completed response within the original time window.
  function receive(policy, envelope, handle) {
    var agent = policy.agent
    check(agent)
    var key = secret(agent.id)
    var request = open(key, "request", envelope)
    var source = policy.sources[0]
    var answer = { nonce: request.nonce, ok: false }
    try {
      check(request.version === 1 && request.id === agent.id && request.zone === agent.zone &&
        request.source === source.id && request.contract === contract(source) && identifier(request.nonce))
      check(isNumber(request.until) && request.until > now() && request.until <= now() + 300000)
      check(isMap(request.question) && ["inventory", "verify", "receipt"].includes(request.operation))
      if (request.operation !== "inventory") {
        var q = request.question
        check(q.scope === policy.fingerprint && identifier(q.lease) && identifier(q.name) &&
          Object.keys(q).every(k => ["name", "lease", "scope", "revision"].includes(k)))
      }
      answer.data = handle(request)
      answer.ok = true
    } catch (ignored) {
      // Return the same authenticated denial for all policy and upstream errors.
    }
    return seal(key, "response", answer)
  }

  // Enforce one active batch per wiki and one child per connection. Hold
  // uncertain work against the original window even after process failure.
  function reserve(ledger, source, token, until) {
    var key = sha256(source.id)
    if (ledger.pending && ledger.pending[key] > now()) return false
    var usage = ledger.sources[key] || { times: [], failures: 0 }
    var cap = source.perMinute || 64
    usage.times = usage.times.filter(t => t > now() - 60000)
    // Never retroactively apply a reduced rate to successful work before
    // the failure. Every charge still counts against the hard minute cap.
    var recent = usage.times.filter(t => t > (usage.reducedAt || 0))
    if (usage.times.length >= cap || recent.length >= (usage.rate || cap) || usage.retryAfter > now()) return false
    usage.times.push(now())
    ledger.sources[key] = usage
    if (!ledger.slot) ledger.slot = { token: token, until: until, keys: [] }
    check(ledger.slot.token === token && !ledger.slot.keys.includes(key), "source_busy")
    ledger.slot.keys.push(key)
    return true
  }

  // Multiplicative reduction after failure, additive recovery after success.
  function settle(ledger, token, children) {
    check(ledger.slot && ledger.slot.token === token, "lease_lost")
    children.forEach(function(child) {
      var key = sha256(child.source.id)
      check(ledger.slot.keys.includes(key), "lease_lost")
      if (child.uncertain) {
        if (!ledger.pending) ledger.pending = {}
        ledger.pending[key] = ledger.slot.until
      }
      var usage = ledger.sources[key]
      var cap = child.source.perMinute || 64
      var rate = Math.min(cap, usage.rate || cap)
      usage.rate = child.success ? Math.min(cap, rate + 1) : Math.max(1, Math.floor(rate / 2))
      if (!child.success) usage.reducedAt = now()
      usage.failures = child.success ? 0 : usage.failures + 1
      usage.retryAfter = child.success ? 0 : now() + (usage.failures >= 3 ? 60000 : usage.failures * 1000)
    })
    delete ledger.slot
  }

  return { validate: validate, inventory: inventory, verify: verify, receive: receive,
    manager: manager, reserve: reserve, settle: settle }
})()
