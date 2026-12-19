// Model-free retrieval for an explicitly bound public executor. Nothing
// returned by this module can register a tool or supply argument values.
var MiniADiscoveryTasks = (function() {
  var identifier = MiniADiscoveryPolicy.identifier

  // Pin the recipient and source outside the agent's arguments and prompts.
  function validate(policy) {
    if (!Object.prototype.hasOwnProperty.call(policy, "assist")) return
    var a = policy.assist
    if (!isMap(a) || policy.agent || policy.audience !== "public" ||
        Object.keys(a).length !== 4 || !identifier(a.runId) || !identifier(a.source) ||
        !policy.sources.some(s => s.id === a.source && !MiniADiscoveryPolicy.restriction(s)) ||
        !isString(a.model) || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,95}$/.test(a.model) ||
        !isString(a.url) || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(a.url)) {
      throw { discoveryCode: "invalid_assist" }
    }
  }

  // Keep the direction explicit. "What requires X" is the inverse of
  // "What does X require". Free text is never interpreted as an action.
  function question(text) {
    if (!isString(text) || text.length > 512) return
    var q = text.trim().replace(/\?$/, "")
    var match = /^what (precedes|follows|requires) ([a-z0-9_-]+)$/i.exec(q)
    if (match) {
      var verb = match[1].toLowerCase()
      return { value: match[2], key: verb === "follows" ? "subject" : "object",
        predicate: verb === "requires" ? "requires" : "nextStep" }
    }
    var forms = [
      [/^what does ([a-z0-9_-]+) map to$/i, "mapsTo"],
      [/^what does ([a-z0-9_-]+) require$/i, "requires"],
      [/^what (?:happens|should I do) if ([a-z0-9_-]+) fails$/i, "onFailure"],
      [/^which tool (?:does|should) ([a-z0-9_-]+) use$/i, "tool"],
      [/^what arguments? does ([a-z0-9_-]+) take$/i, "argument"],
      [/^what is the (outcome|condition) (?:of|for) ([a-z0-9_-]+)$/i, "detail"]
    ]
    for (var i = 0; i < forms.length; i++) {
      var parts = forms[i][0].exec(q)
      if (parts) return { value: parts[2] || parts[1], key: "subject",
        predicate: parts[2] ? parts[1].toLowerCase() : forms[i][1] }
    }
  }

  // A hint must describe one registered, permitted tool with an exact
  // closed argument surface. Unknown required fields invalidate the hint.
  function binding(agent, name, fields) {
    var id = agent.mcpToolToConnection[name]
    var client = agent._mcpConnections[id]
    if (!client || !isFunction(client.listTools) || !isFunction(client.callTool) ||
        agent.mcpTools.filter(t => t.name === name).length !== 1 ||
        !agent._isMcpHandoffToolAllowed(name, {}) ||
        agent._policyDecision(agent._policyToolOperation(name, {})).decision !== "allow") return
    var schema = agent._resolveMcpToolInfo(id, client, name).inputSchema
    if (!isMap(schema) || !MiniADiscoveryPolicy.bounded(schema) || schema.type !== "object" ||
        schema.additionalProperties !== false || !isMap(schema.properties) ||
        !fields.every(k => Object.prototype.hasOwnProperty.call(schema.properties, k)) ||
        !(schema.required || []).every(k => fields.includes(k))) return
    return { connection: id, schema: sha256(JSON.stringify(schema)) }
  }

  // Select a single exact workflow identifier. Broad or ambiguous goals
  // cannot cause a scan of unrelated steps to be included in the prompt.
  function project(agent, goal, step, failed, scope, state, claims, workflow) {
    var a = scope.assist
    var q = question(goal)
    var words = goal.split(/[^a-zA-Z0-9_-]+/).slice(0, 128)
    var local = claims.filter(c => c.source === a.source && !c.targetSource)
    var rows = []
    var guards = Object.create(null)
    var trouble = failed || /\b(failed|fails|failure|troubleshoot|error)\b/i.test(goal)
    if (q && !["tool", "argument"].includes(q.predicate)) {
      var facts = local.filter(c => c[q.key] === q.value && c.predicate === q.predicate)
      if (!facts.length || facts.length > 6 || facts.some(c => c.state !== "documented")) return
      facts.forEach(c => rows.push([c.subject, c.predicate, c.object, c.evidence[0]]))
    } else {
      var names = []
      local.forEach(function(c) {
        if (words.includes(c.subject) && !names.includes(c.subject)) names.push(c.subject)
      })
      if (names.length !== 1) return
      var flow = workflow(local, state, { source: a.source, workflow: names[0], limit: 3 })
      if (!flow.steps.length || flow.continuation) return
      // Validate the bounded chain before selecting its visible prefix.
      for (var i = 0; i < flow.steps.length; i++) {
        var item = flow.steps[i]
        var tools = item.relations.filter(r => r.predicate === "tool")
        var fields = item.relations.filter(r => r.predicate === "argument").map(r => r.value)
        if (tools.length > 1 || fields.length && !tools.length) return
        if (tools.length) {
          var name = tools[0].value
          var guard = binding(agent, name, fields)
          if (!guard) return
          if (!trouble && i < step) guards[name] = guard
        }
        if (i >= step && !trouble) continue
        item.relations.forEach(function(r) {
          if (trouble ? r.predicate !== "onFailure" : r.predicate === "onFailure") return
          rows.push([item.subject, r.predicate, r.value, r.evidence[0]])
        })
      }
    }
    if (!rows.length || rows.length > 12) return
    var text = JSON.stringify({ source: a.source, documented: rows })
    if (text.length > 2048) return
    return { text: text, guards: guards, references: rows.map(r => r[3]) }
  }

  return { validate: validate, project: project, question: question }
})()
