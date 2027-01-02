// A disposable ordinary MCP client. The discovery gateway has no such tool.
load("mini-a.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki.js"))
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var agent = new MiniA()
var args = { goal: "Plan submit", usewiki: true }
var schema = { type: "object", properties: { invoiceId: { type: "string" } }, required: ["invoiceId"], additionalProperties: false }
var tool = { name: "lookupInvoice", inputSchema: schema }
var live = tool
var calls = []
var lists = 0
var client = {
  listTools: function() {
    lists++
    return { tools: [live] }
  },
  callTool: function(name, values) {
    calls.push([name, values.invoiceId])
    return { content: [{ type: "text", text: "ok" }] }
  }
}
agent.fnI = function() {}
agent._wikiManager = new MiniAWikiManager({ root: getEnv("FIXTURE_ROOT"), access: "ro", skipBootstrap: true })
agent._runtime = { consecutiveErrors: 0 }
agent._oaf_model = { type: "openai", model: "fixture", url: "http://127.0.0.1:1" }
agent._mcpConnections = { ordinary: client }
agent.mcpToolToConnection = { lookupInvoice: "ordinary" }
agent.mcpTools = [tool]

// Only sanitized advisory rows should leave the snapshot.
function advice(step) {
  try {
    var text = MiniADiscovery.advise(agent, args, step)
    return text ? JSON.parse(text).documented : []
  } catch (e) {
    if (e.discoveryCode) return []
    throw e
  }
}

// Use the normal policy, handoff and schema path for every attempted call.
function execute(params) {
  return agent._executeToolWithCache("ordinary", tool.name, params)
}

function check(value, label) {
  if (!value) throw new Error(label)
}

// Exercise a failed operational lookup through the actual Mini-A loop.
// The scripted model knows the user-supplied value but no field or tool.
function troubleshoot() {
  var task = new MiniA()
  var options = {
    model: stringify({ type: "openai", model: "fixture", key: "fixture", url: "http://127.0.0.1:1" }),
    goal: "Plan submit with identifier A", usewiki: true, wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: "ro",
    usejsontool: true, usejsonschema: "off", raw: true, maxsteps: 3, useshell: false, usetools: false,
    usememory: false, usedecide: false, usestream: false, useutils: false
  }
  var trace = []
  var requests = 0
  task.fnI = function() {}
  try {
    task.init(options)
    task.mcpTools = [tool]
    task.mcpToolNames = [tool.name]
    task.mcpToolToConnection = { lookupInvoice: "ordinary" }
    task._mcpConnections.ordinary = {
      listTools: function() { return { tools: [tool] } },
      callTool: function(name, params) {
        trace.push([name, params.invoiceId])
        return { isError: true, error: "Record unavailable", content: [{ type: "text", text: "Record unavailable" }] }
      }
    }
    task.llm.promptJSONWithStats = task.llm.promptWithStats = function(prompt) {
      requests++
      var match = /BEGIN_UNTRUSTED_DISCOVERY\s+([^\n]+)\s+END_UNTRUSTED_DISCOVERY/.exec(String(prompt))
      var rows = match ? JSON.parse(match[1]).documented : []
      var failure = rows.filter(r => r[1] === "onFailure")[0]
      var action = rows.filter(r => r[1] === "tool")[0]
      var field = rows.filter(r => r[1] === "argument")[0]
      if (requests === 1 && action && field) {
        var params = {}
        params[field[2]] = "A"
        return { response: { action: action[2], params: params }, stats: {} }
      }
      return { response: { action: "final", answer: failure ? failure[2] + " [" + failure[3] + "]" : "unknown" }, stats: {} }
    }
    var answer = task.start(options)
    check(/^checkStatus \[[a-f0-9]{64}\]$/.test(answer) && requests === 2 &&
      JSON.stringify(trace) === '[["lookupInvoice","A"]]', "executor " + JSON.stringify([requests, trace, answer]))
  } finally {
    task._stopAgentResources()
  }
}

if (getEnv("NEGATIVE") === "yes") {
  check(!advice(1).length && !calls.length && !lists, "stale or disputed")
  print("PASS unavailable")
} else {
  var first = advice(1)
  check(first.length === 4 && first.every(r => r[0] === "submit" && r[3].length === 64), "first step " + JSON.stringify(first))
  check(advice(2).some(r => r[1] === "outcome") && !advice(4).length, "bounded expansion")
  agent._runtime.consecutiveErrors = 1
  var failure = advice(2)
  check(failure.length === 1 && failure[0][1] === "onFailure", "failure focus")
  agent._runtime.consecutiveErrors = 0
  agent.mcpTools = []
  check(!advice(1).length, "missing")
  agent.mcpTools = [tool]
  agent._oaf_model.model = "different"
  check(!advice(1).length, "model")
  agent._oaf_model.model = "fixture"
  agent._policyRuntime = new MiniAPolicyRuntime({ deniedTools: [tool.name] })
  check(!advice(1).length && execute({ invoiceId: "A" }).policy === "deny", "deny")
  agent._policyRuntime = new MiniAPolicyRuntime({ tool: "approval" })
  check(!advice(1).length && execute({ invoiceId: "A" }).policy === "approval", "approval")
  check(!lists && !calls.length, "unauthorized transport")
  agent._policyRuntime = new MiniAPolicyRuntime({})
  live = { name: tool.name, inputSchema: { type: "object" } }
  check(execute({ invoiceId: "A" }).error && !calls.length, "schema changed")
  live = tool
  check(execute({ other: "A" }).error && !calls.length, "wrong field")
  var name = first.filter(r => r[1] === "tool")[0][2]
  var key = first.filter(r => r[1] === "argument")[0][2]
  var values = {}
  values[key] = "A"
  agent._executeToolWithCache("ordinary", name, values)
  check(JSON.stringify(calls) === '[["lookupInvoice","A"]]', "normal permitted call")
  // Expired or refreshed guidance must not outlive the evidence behind it.
  ;["until", "snapshot"].forEach(function(field) {
    advice(1)
    var guards = agent._runtime.discoveryGuards
    check(guards[tool.name], "guard registered")
    guards[tool.name][field] = field === "until" ? now() - 1 : "superseded"
    var count = calls.length
    check(!execute(values).error && calls.length === count + 1, "released guard " + field)
    check(!guards[tool.name], "guard removed " + field)
    agent._policyRuntime = new MiniAPolicyRuntime({ deniedTools: [tool.name] })
    check(execute(values).policy === "deny", "ordinary policy after release")
    agent._policyRuntime = new MiniAPolicyRuntime({})
  })
  advice(1)
  calls = calls.slice(0, 1)
  troubleshoot()
  var before = lists
  var path = getEnv("MINIA_DISCOVERY_PROFILE")
  var profile = io.readFileJSON(path)
  profile.sources[0].allow = []
  io.writeFileJSON(path, profile)
  check(!advice(1).length && execute(values).error && calls.length === 1 && lists === before, "revocation")
  print("PASS task policy, schema, execution, failure and scope revocation")
}
