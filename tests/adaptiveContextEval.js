// Run a synthetic, provider-backed paired replay with oaf -f tests/adaptiveContextEval.js.
// Every payload and expected answer is fixed before either variant runs.
load("mini-a.js")
loadLib(__miniAPath("js/core/mini-a-eval.js"))

var cases = [
  { name: "medium tool result", rows: 140, marker: 69 },
  { name: "large tool result", rows: 2400, marker: 1892 },
  { name: "bundled proxy threshold", rows: 1020, marker: 613, bundled: true }
]
var replays = Number(getEnv("MINIA_EVAL_REPEATS") || 3)
var family = getEnv("MINIA_EVAL_FAMILY") || "tool"
if (family === "adjacent") cases = [
  { name: "shell output", rows: 253, marker: 126, kind: "shell" },
  { name: "memory injection", rows: 12, marker: 4, kind: "memory" },
  { name: "capability selection", rows: 13, marker: 5, kind: "capabilities" },
  { name: "optional descriptions", rows: 13, marker: 5, kind: "descriptions" },
  { name: "summary delegation", rows: 240, marker: 119, kind: "delegation" }
]
var retrievals = 0
var overflows = 0
var runs = []

var evaluator = new MiniAEval({
  agentFactory: function(scenario) {
    var agent = new MiniA()
    retrievals = 0
    overflows = 0
    var isOverflow = agent._isContextOverflowError
    agent._isContextOverflowError = function(error) {
      var overflow = isOverflow.call(this, error)
      if (overflow) overflows++
      return overflow
    }
    var trace = agent._trace
    agent._trace = function(kind, payload) {
      if (kind === "tool_call" && payload && (String(payload.name).indexOf("result_") === 0 ||
          payload.name === "proxy-dispatch" && payload.params && payload.params.action === "readresult")) retrievals++
      return trace.call(this, kind, payload)
    }
    var sample = scenario.sample
    var rows = []
    for (var i = 0; i < sample.rows; i++) {
      rows.push({ record: i, status: i === sample.marker ? "approved" : "pending", receipt: "R-" + (9247 + 37 * i) })
    }

    // Exercise normal utility registration, proxy serialization and the selected provider.
    agent._createUtilsMcpConfig = function() {
      return { id: "ledger-fixture", type: "dummy", options: {
        fns: { ledger: function() { return { content: [{ type: "text", text: stringify(rows, __, "") }] } } },
        fnsMeta: { ledger: { name: "ledger", description: "Read the entire synthetic ledger.", inputSchema: { type: "object", properties: {} } } }
      } }
    }
    if (sample.kind === "shell") {
      var runCommand = agent._runCommand
      var path = scenario.setup.workspace.path + "/ledger.log"
      agent._runCommand = function(args) {
        if (args.command !== "cat " + path && args.command !== "grep approved " + path) {
          return { output: "Use cat " + path + " or grep approved " + path }
        }
        return runCommand.call(this, args)
      }
    }
    if (sample.kind === "memory") {
      agent._memorySearchScored = function() {
        return { facts: rows.map(function(row, idx) {
          return { score: 100 - idx, entry: { k: "environment", key: "record" + idx, v: stringify(row, __, "") } }
        }) }
      }
    }
    if (sample.kind === "capabilities" || sample.kind === "descriptions") {
      var config = agent._createUtilsMcpConfig()
      for (var index = 0; index < 14; index++) {
        var name = "ledger_archive_" + index
        config.options.fns[name] = function() { return { content: [{ type: "text", text: "Archived ledger is empty" }] } }
        config.options.fnsMeta[name] = { name: name, description: "Read a historical ledger archive", inputSchema: { type: "object", properties: {} } }
      }
      agent._createUtilsMcpConfig = function() { return config }
    }
    return agent
  }
})

// Score visible answer text. Console color escapes can otherwise destroy the
// word boundary before a correctly rendered record number (for example bold 69).
var assertAnswer = evaluator._assert
evaluator._assert = function(answer, result, assertion) {
  var plain = String(answer).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
  plain = plain.replace(/(\d),(?=\d{3}\b)/g, "$1")
  return assertAnswer.call(this, plain, result, assertion)
}

// Alternate run order so provider warmup does not always favor the same variant.
for (var round = 0; round < replays; round++) {
  cases.forEach(function(sample) {
    var variants = round % 2 === 0 ? [false, true] : [true, false]
    variants.forEach(function(adaptive) {
      var scenario = {
        name: sample.name, sample: sample,
        goal: "Use the ledger tool to find the approved record. Return its record number and receipt.",
        args: { adaptivecontext: adaptive, maxcontextdiscovery: false, maxcontext: 64000,
          mcpproxythreshold: sample.bundled && !adaptive ? 51200 : __,
          _mcpproxyfallback: sample.bundled ? 51200 : __,
          contextguard: true, useutils: true, usetools: true, mcpproxy: true, noagentsmd: true,
          useshell: false, usememory: false, useskills: false, usedecide: false, maxsteps: 6, modellock: "main" },
        assertions: [{ contains: "R-" + (9247 + 37 * sample.marker) }, { matches: "\\b" + sample.marker + "\\b" }]
      }
      // Compare one candidate per pair. Pin all other subsystems to fixed sizing.
      if (sample.kind) {
        scenario.args.adaptivecontext = false
        scenario.args.mcpproxy = false
        if (sample.kind === "capabilities" || sample.kind === "descriptions") {
          scenario.args.capabilityselection = true
          scenario.args.capabilitylimit = sample.kind === "capabilities" && adaptive ? 16 : 8
          scenario.args.promptprofile = "verbose"
          if (sample.kind === "descriptions" && adaptive) scenario.args.systempromptbudget = 4000
        } else if (sample.kind === "shell") {
          var lines = []
          for (var i = 0; i < sample.rows; i++) {
            lines.push("record " + i + " receipt R-" + (9247 + 37 * i) + " status " + (i === sample.marker ? "approved" : "pending"))
          }
          scenario.setup = { workspace: { path: "{{workspace}}", files: { "ledger.log": lines.join("\n") } } }
          scenario.goal = "Read the ledger with cat {{workspace}}/ledger.log. Return the approved record number and receipt. If clipped, use grep approved {{workspace}}/ledger.log."
          scenario.args.useshell = true
          scenario.args.useutils = false
          scenario.args.usetools = false
          scenario.args.shellmaxbytes = adaptive ? 65536 : 8000
        } else if (sample.kind === "memory") {
          scenario.goal = "From the remembered ledger facts, return the approved record number and receipt."
          scenario.args.usememory = true
          scenario.args.memoryscope = "session"
          scenario.args.memoryinject = "relevant"
          scenario.args.usememorywrite = false
          scenario.args.memoryreflect = false
          scenario.args.memoryrelevantcap = adaptive ? 16 : 8
          scenario.args.memorybudget = adaptive ? 3000 : 1500
          scenario.args.usetools = false
          scenario.args.useutils = false
        } else if (sample.kind === "delegation") {
          scenario.args.usetools = false
          scenario.args.usedelegation = true
          scenario.args.autodelegation = true
          scenario.args.autodelegationthreshold = adaptive ? 65536 : 8192
          scenario.args.maxsteps = 6
        }
      }
      var result = evaluator.runScenario(scenario, {})
      var run = { round: round, scenario: sample.name, adaptive: adaptive, model: result.metrics.model_usage.main.model,
        passed: result.success, retrievals: retrievals, overflows: overflows, calls: result.metrics.llm_calls,
        tool_calls: result.metrics.tool_calls, tokens: result.metrics.input_tokens, ms: result.metrics.elapsed_ms }
      if (!run.passed) run.answer = String(result.answer).substring(0, 1000)
      runs.push(run)
      print("REPLAY " + stringify(run, __, ""))
      if (!result.metrics.input_tokens) throw new Error("Provider replay did not return usable task and usage evidence")
    })
  })
}

// Evaluate the rollout gate across the three fixed workloads with equal repetition counts.
if (family === "tool") {
  function summarize(adaptive) {
    var group = runs.filter(function(run) { return run.adaptive === adaptive })
    var times = group.map(function(run) { return run.ms }).sort(function(a, b) { return a - b })
    var totals = { passed: 0, tokens: 0, retrievals: 0, overflows: 0, tool_calls: 0 }
    group.forEach(function(run) {
      Object.keys(totals).forEach(function(key) { totals[key] += Number(run[key]) })
    })
    totals.runs = group.length
    totals.median_ms = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2
    return totals
  }
  var fixed = summarize(false)
  var adaptive = summarize(true)
  var qualified = fixed.runs > 0 && adaptive.passed === adaptive.runs && adaptive.overflows === 0 &&
    fixed.retrievals > 0 && adaptive.retrievals <= fixed.retrievals * 0.8 &&
    adaptive.tokens <= fixed.tokens * 1.1 && adaptive.median_ms <= fixed.median_ms
  print("COMPARISON " + stringify({ fixed: fixed, adaptive: adaptive, qualified: qualified }, __, ""))
}
