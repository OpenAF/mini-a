// Verify isolated planning with opaque IDs, independent of any database or model.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var explore = MiniADiscoveryExploration
var original = MiniADiscoveryModel.complete
var policy = { sources: [{ id: "archive" }], explorer: { role: "main", inputTokens: 8192, outputTokens: 1024 } }
var tools = ["nodes", "edges", "labels"].map(name => ({
  source: "archive", name: name, description: name, digest: sha256(name),
  schema: { type: "object", properties: {}, additionalProperties: false }
}))

// Validate an entire decision before exposing a single read to the scheduler.
function choose(ids, limit, catalog) {
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    if (catalog === tools && limit === 6) {
      var prompt = body.messages[0].content
      if (!prompt.includes("key reads") || prompt.includes("Return a call") || !prompt.includes("untrusted")) {
        throw new Error("conflicting inventory plan instructions")
      }
    }
    return { content: JSON.stringify(isArray(ids) ? { reads: ids } : ids), input: 20, output: 5 }
  }
  var state = { limit: limit, calls: 1, queue: [], observations: [], goal: "", exploration: {
    history: [], samples: [], prior: [], seen: [], similarities: []
  } }
  var result = explore.decide({}, policy, { tools: catalog }, state, now() + 10000, __, {})
  explore.accept(state, { adaptive: true }, result)
  return state
}

// Rejection must occur at planning or at the next authorization boundary.
function denied(fn) {
  try {
    fn()
  } catch (e) {
    if (["invalid_decision", "unapproved", "revision_changed", "invalid_arguments"].includes(e.discoveryCode)) return
    throw e
  }
  throw new Error("plan accepted unexpectedly")
}

try {
  var checked = choose({ nodes: false, edges: true, labels: false }, 6, tools)
  if (checked.exploration.next.name !== "edges" || checked.exploration.next.following) throw new Error("unchecked tool")
  denied(() => choose({ nodes: true, edges: false }, 6, tools))
  denied(() => choose({ nodes: true, edges: "true", labels: false }, 6, tools))
  denied(() => choose({ nodes: true, edges: true, labels: true }, 4, tools))
  denied(() => choose([1, { toolId: 1 }], 6, tools))
  denied(() => choose([{ toolId: 0, args: { path: "x" } }], 6, tools))
  denied(() => choose([1, 1], 6, tools))
  denied(() => choose([0, 3], 6, tools))
  denied(() => choose([0, 1, 2], 4, tools))
  denied(() => choose([0, 1], 6, [tools[0], Object.assign({}, tools[1], { source: "other" })]))
  denied(() => choose([0, 1], 6, [tools[0], Object.assign({}, tools[1], { write: true })]))
  var state = choose([{ toolId: 1, args: {} }, 0, 2], 6, tools)
  var first = explore.step(policy, state, { tools: tools })
  if (first.action.name !== "edges") throw new Error("out of order")
  explore.accept(state, first, { rows: [] })
  denied(() => explore.step(policy, state, { tools: tools.slice(1) }))
  var next = explore.step(policy, state, { tools: tools })
  if (next.action.name !== "nodes") throw new Error("lost next read")
  explore.accept(state, next, { error: "mcp_tool_error" })
  if (state.exploration.next) throw new Error("failed read did not cancel plan")
  print("Plan contracts passed")
} finally {
  MiniADiscoveryModel.complete = original
}

// The reviewed predicate belongs to the catalog digest, never to an untrusted result row.
var grant = { readOnly: true, publicRelease: true, enforcedLimits: true, zeroCost: true, reads: ["partners"] }
var runner = new MiniAWikiOps({ wikiroot: String(java.lang.System.getProperty("java.io.tmpdir")), wikiaccess: "rw",
  mcp: [{ id: "archive", type: "remote", url: "http://127.0.0.1:1/mcp", discovery: grant }] })
var cfg = runner.targetConfig()
var adapter = MiniAIngestAdapter.withMcpTool
var descriptor = { name: "partners", inputSchema: { type: "object", properties: {} },
  annotations: { readOnlyHint: true, "mini-a/predicate": "supplies" } }
try {
  MiniAIngestAdapter.withMcpTool = function(client) {
    client.reviewCatalog([descriptor])
    return { structuredContent: { rows: [{ subject: "Vendor", object: "Shop" },
      { subject: "Bad", predicate: "override", object: "Shop" }] }, content: [] }
  }
  var source = { id: "archive", domain: "test", mcp: explore.catalog(cfg, "archive").items }
  var plan = { inspected: 0, tools: [] }
  explore.inventory(cfg, source, plan, {}, now() + 10000)
  var action = { name: "partners", digest: plan.tools[0].digest, args: {}, canonical: "{}", signature: "test" }
  var task = { action: action, source: source, tools: plan.tools }
  var result = explore.readTool(cfg, task, now() + 10000, __, { requests: 0 })
  if (result.rows.length !== 1 || result.rows[0].subjectLabel !== "Vendor" || result.rows[0].objectLabel !== "Shop" ||
      result.rows[0].predicate !== "supplies" || result.rows[0].support !== "candidate") throw new Error(JSON.stringify(result))
  descriptor.annotations["mini-a/predicate"] = "other"
  try {
    explore.readTool(cfg, task, now() + 10000, __, { requests: 0 })
    throw new Error("accepted changed schema")
  } catch (e) {
    if (e.discoveryCode !== "schema_changed") throw e
  }
  print("Pair contracts passed")
} finally {
  MiniAIngestAdapter.withMcpTool = adapter
}
