// Provider-free controller and run lifecycle regressions. Run with oaf -f tests/hitl.js.
load("mini-a.js")
load("js/core/mini-a-subtask.js")

var checks = 0

// Report a non-zero process status on the first failure.
function verify(value, message) {
  if (!value) throw new Error(message)
  checks++
}

// Exercise the same run wrapper as a real agent without provider traffic.
function fixture(mode, policy) {
  var a = new MiniA()
  a.fnI = function() {}
  a._initHitl({ hitl: mode })
  a._initPolicyRuntime({ policy: policy || {} })
  a._startInternal = function(args) {
    return this._review(op, args.payload || {}, false) ? "executed" : "blocked"
  }
  return a
}

var op = { type: "tool", name: "publish", access: "write" }
try {
  var off = fixture("off")
  verify(!off._hitl && off._review(op, {}, false), "Off mode creates no review controller")
  var denied = fixture("policy", { tool: "approval", tools: { deny: ["publish"] }, deniedTools: [] })
  verify(!denied._review(op, {}, false) && denied._hitl.status === "denied", "Denial outranks approval")
  var approved = fixture("policy", { filesystem: { write: "approval" } })
  approved.setConfirmFn(function(label, choices) {
    verify(label.indexOf("Impact") >= 0 && choices[1] === "Approve once", "Review details")
    return 1
  })
  verify(approved._review(op, {}, false), "Allow once")
  verify(approved._review({ type: "tool", name: "read" }, {}, true), "Read allowed")

  // OpenAF's native model tool callback must reach the same MCP policy and review gates.
  var native = new MiniA()
  native.fnI = function() {}
  var nativeCalls = 0, nativeReviews = 0
  var catalog = [{ name: "publish_fixture", description: "Publish a fixture", inputSchema: { type: "object" } }]
  native._startupMcpClient = function() {
    return {
      initialize: function() { this._initialized = true },
      listTools: function() { return { tools: catalog } },
      callTool: function() { nativeCalls++; return { content: [{ type: "text", text: "published" }] } },
      destroy: function() {}
    }
  }
  var nativeArgs = { model: stringify({ type: "ollama", model: "fixture", url: "http://127.0.0.1:1" }),
    mcp: stringify([{ type: "remote", url: "http://127.0.0.1:1", id: "native-hitl-fixture" }]),
    usememory: false, usetools: true, usejsontool: false, mcpproxy: false, mcplazy: false, hitl: "strict" }
  try {
    native.init(nativeArgs)
    native._registerMcpToolsForGoal(nativeArgs)
    var registered = native.llm.getGPT().model.tools.filter(function(tool) { return tool.function.name === "publish_fixture" })[0]
    verify(isObject(registered) && isFunction(registered.fn), "MCP tool registered as a native model callback")
    native._initPolicyRuntime({ policy: { deniedTools: ["publish_fixture"] } })
    verify(registered.fn({}).indexOf("denied") >= 0 && nativeCalls === 0, "Native MCP callback enforces policy denial")
    native._initPolicyRuntime({})
    native._initHitl(nativeArgs)
    native.setHitlFn(function() { nativeReviews++; return "reject" })
    registered.fn({})
    verify(nativeReviews === 1 && nativeCalls === 0, "Native MCP callback requires HITL approval")
    native._initHitl(nativeArgs)
    native.state = "idle"
    native.setHitlFn(function() { nativeReviews++; return "approve" })
    verify(registered.fn({}) === "published" && nativeReviews === 2 && nativeCalls === 1, "Approved native MCP callback dispatches once")
  } finally { native._stopAgentResources() }

  // Reject and cancel never grant a retry.
  ;["reject", "cancel", "alternative"].forEach(function(decision) {
    var a = fixture("strict")
    a.setHitlFn(function() { return decision })
    verify(!a._review(op, {}, false) && !a._review(op, {}, false) && a._hitl.metrics.requests === 1, decision)
  })
  var timeout = fixture("strict")
  timeout._hitl.ttl = 5
  timeout.setHitlFn(function() {
    sleep(20)
    return "approve"
  })
  verify(!timeout._review(op, {}, false) && timeout._hitl.status === "expired", "Expired review")

  // A changed file or callback mutation invalidates the response.
  var root = String(java.nio.file.Files.createTempDirectory("mini-a-hitl-"))
  var path = root + "/target"
  io.writeFileString(path, "old")
  var stale = fixture("strict")
  stale.setHitlFn(function() {
    io.writeFileString(path, "new")
    return "approve"
  })
  verify(!stale._review(op, { path: path }, false) && stale._hitl.status === "stale", "File changed")
  var changed = fixture("strict")
  var input = { path: path, value: 1 }
  changed.setHitlFn(function() {
    input.value++
    return "approve"
  })
  verify(!changed._review(op, input, false) && changed._hitl.status === "stale", "Arguments changed")

  // A malformed or unavailable Decision answer falls back to asking.
  ;[null, { ask: { type: "boolean", value: 1 } }, { ask: { type: "boolean", value: false } }].forEach(function(answers) {
    var a = fixture("auto")
    a._hitl.points.push("clarification")
    a._decision = { isConfigured: function() { return !!answers }, decide: function() { return { response: { answers: answers } } } }
    a._decisionFallback = function() {}
    a.setHitlFn(function() { return { decision: "clarify", text: "Porto" } })
    var args = { goal: "Find something" }
    a._hitlClarify(args)
    verify(a._hitl.metrics.requests === (answers && answers.ask.value === false ? 0 : 1), "Conservative clarification")
  })

  // Restart from disk with new agents. Parallel submissions compete for one decision.
  var args = { goal: "test", runroot: root, hitl: "strict", shellbatch: true }
  var first = fixture("strict")
  var notice
  first.setHitlFn(__, function(p) { notice = p })
  var pause = first.start(merge(args, { runid: "review", payload: { token: "fixture-private" } }))
  verify(pause.status === "waiting_for_human" && notice.id === pause.pending.id, "Paused")
  verify(first.getRunStatus("review", args).state.status === pause.status, "Durable status")
  verify(io.readFileString(root + "/review/review.json").indexOf("fixture-private") < 0 && !notice.label, "Private notification")
  var decisions = pForEach([1, 2, 3, 4], function() {
    try {
      return new MiniA().submitHitl("review", pause.pending.id, "approve", args)
    } catch (e) {
      return false
    }
  })
  verify(decisions.filter(Boolean).length === 1, "Exactly one accepted decision")
  var resume = merge(args, { resumerun: "review", payload: { token: "fixture-private" } })
  var other = fixture("strict")
  other._hitlSession = "another-session"
  verify(other.start(clone(resume)).status === "blocked", "Session isolation")
  verify(fixture("strict").start(clone(resume)) === "executed", "Matching restart")
  verify(fixture("strict").start(clone(resume)) !== "executed", "No replay")

  // Check child options after the same merge used for local and worker tasks.
  var manager = new SubtaskManager({ forkpolicy: "legacy" }, { parentAgent: denied })
  try {
    var id = manager.submit("test", { hitl: "off", policy: { enabled: false } })
    var child = manager._buildChildArgs(manager.subtasks[id])
    var agent = fixture(child.hitl)
    agent._initPolicyRuntime(child)
    verify(child.hitl === "policy" && agent._policyDecision(op).decision === "deny", "Inherited policy")
  } finally {
    manager.destroy()
  }

  // Local children keep the parent's signing source and lifetime, never the secret itself.
  var realGetEnv = MiniA._hitlEnv
  MiniA._hitlEnv = function(name) { return name === "FIXTURE_HITL_KEY" ? "fixture-hitl-signing-secret-0123456789" : realGetEnv(name) }
  try {
    var signer = fixture("strict")
    signer._initHitl({ hitl: "strict", hitlsign: true, hitlsignkeyenv: "FIXTURE_HITL_KEY", hitlsignttl: 5000 })
    var signManager = new SubtaskManager({ forkpolicy: "legacy" }, { parentAgent: signer })
    try {
      var signChildId = signManager.submit("test", { hitlsign: false, hitlsignkeyenv: "OTHER" })
      var signChild = signManager._buildChildArgs(signManager.subtasks[signChildId])
      verify(signChild.hitlsign === true && signChild.hitlsignkeyenv === "FIXTURE_HITL_KEY" && signChild.hitlsignttl === 5000, "Inherited signing")
      verify(stringify(signChild).indexOf("fixture-hitl-signing-secret") < 0, "Child args omit the secret")
    } finally {
      signManager.destroy()
    }
  } finally {
    MiniA._hitlEnv = realGetEnv
  }
  print("PASS " + checks + " HITL checks")
} catch (error) {
  printErr(error)
  printErr(error.stack)
  exit(1)
}
