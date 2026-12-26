// Pure local broker. Inventory and collection use the same fixed read decision.
// No transport, filesystem or model is reachable through this interface.
var MiniADiscoveryPolicy = (function() {
  // Stable identifiers may be cited as data but cannot supply paths or code.
  function identifier(value) {
    return isString(value) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value) && !/^(constructor|prototype)$/i.test(value)
  }

  // Reject ambiguous selectors and executable argument surfaces even on a reviewed host.
  function forbidden(name) {
    return /discover|approv|delete|update|insert|write|script|execute|query|statement|shell|command|eval|mutate|remove|destroy|truncate|drop|create|upsert/i.test(name)
  }

  // Legacy policies exclude defaults. Adaptive reads may retain scalar annotations only.
  function bounded(schema, allowDefaults) {
    var count = 0
    function visit(node, depth) {
      if (++count > 256 || depth > 8) return false
      if (isString(node)) return node.length <= 2048
      if (isArray(node)) return node.length <= 64 && node.every(item => visit(item, depth + 1))
      if (!isMap(node)) return true
      var keys = Object.keys(node)
      return keys.length <= 64 && keys.every(k => k.length <= 128 &&
        !/^(\$.*ref|pattern|patternProperties|__proto__|constructor|prototype)$/i.test(k) &&
        (!/^default$/i.test(k) || allowDefaults === true && k === "default" && !isMap(node[k]) && !isArray(node[k])) &&
        visit(node[k], depth + 1))
    }
    return isMap(schema) && schema.type === "object" && visit(schema, 0)
  }

  // Connection restrictions are necessary even for metadata reads.
  function restriction(source) {
    if (source.inventory !== true) return "inventory_denied"
    if (source.wiki || source.stagedSource) return
    if (!source.document && source.readOnly !== true) return "read_restriction_required"
    if (!source.document && source.enforcedLimits !== true && source.enforcedLimits !== "lease-v1") return "workload_unbounded"
    if (source.publicRelease !== true && source.ownerRelease !== true) return "release_denied"
    if (isDef(source.retention) && source.retention !== "permanent" && !(isNumber(source.retention) && source.ownerRelease === true && source.retention > 0 && Math.floor(source.retention) === source.retention)) return "retention_unsupported"
  }

  // A hint can veto a call. It can never create a grant.
  function decide(source, tool) {
    var denied = restriction(source)
    if (denied) return { reason: denied }
    var name = tool.name
    if (!identifier(name)) return { reason: "unsupported_name" }
    if ((source.deny || []).indexOf(name) >= 0) return { reason: "denied" }
    var hints = tool.annotations || {}
    if (!isMap(hints) || isDef(hints.destructiveHint) && !isBoolean(hints.destructiveHint) ||
        isDef(hints.readOnlyHint) && !isBoolean(hints.readOnlyHint)) return { reason: "invalid_annotations" }
    if (forbidden(name) || hints.destructiveHint === true || hints.readOnlyHint === false) return { reason: "descriptive_only" }
    var rule = (source.allow || []).filter(r => r.name === name)[0]
    if (!rule) return { reason: "unapproved" }
    if (rule.effect !== "read") return { reason: "descriptive_only" }
    if (!identifier(rule.lineage) || !identifier(rule.predicate)) return { reason: "missing_provenance" }
    if (["metadata", "aggregate", "masked"].indexOf(rule.kind) < 0) return { reason: "unsupported_kind" }
    if (rule.kind === "masked" && source.maskedAtSource !== true) return { reason: "masking_required" }
    if (rule.kind === "aggregate" && !(isNumber(source.minimumGroup) && source.minimumGroup >= 5)) return { reason: "minimum_group_required" }
    var fields = isDef(rule.fields) ? rule.fields : { subject: "subject", object: "object" }
    if (!isMap(fields) || !identifier(fields.subject) || !identifier(fields.object) ||
        fields.subject === fields.object || Object.keys(fields).length !== 2 ||
        (isDef(rule.collection) && !identifier(rule.collection))) return { reason: "fields_denied" }
    var columns = [fields.subject, fields.object]
    if (rule.kind === "aggregate") columns.push("count")
    if (source.allowedFields && columns.some(k => source.allowedFields.indexOf(k) < 0)) return { reason: "fields_denied" }
    if (!bounded(rule.schema) || !isMap(rule.args)) return { reason: "unsupported_schema" }
    var properties = rule.schema.properties || {}
    // A read template cannot itself be a generic tool or control dispatcher.
    if (!isMap(properties) || Object.keys(properties).some(k => !identifier(k) || forbidden(k) ||
        /^(tool|toolName|method|operation|action|code|program|expression|sql)$/i.test(k))) return { reason: "unsafe_parameters" }
    if (!bounded(tool.inputSchema) ||
        JSON.stringify(tool.inputSchema) !== JSON.stringify(rule.schema)) return { reason: "schema_changed" }

    // Only closed, flat administrator arguments are sent. Validate without
    // accepting schema coercions or injected values from an adapter.
    var values = clone(rule.args)
    var valid = Object.keys(rule.args).every(function(k) {
      var value = rule.args[k]
      return Object.prototype.hasOwnProperty.call(properties, k) &&
        (isBoolean(value) || isNumber(value) && isFinite(value) || identifier(value))
    })
    try {
      if (!valid || MiniAIngestAdapter.mcpSchema().schemaValidate(rule.schema, values) !== true ||
          JSON.stringify(values) !== JSON.stringify(rule.args)) return { reason: "invalid_arguments" }
    } catch (invalid) {
      return { reason: "invalid_arguments" }
    }
    return { rule: rule }
  }

  // Planner eligibility is calculated once for both the inspector and the planner.
  function canPlan(source, planner) {
    if (!planner || restriction(source)) return false
    if (isArray(source.planningProviders)) {
      return source.planningProviders.some(p => p.model === planner.model && p.url === planner.url)
    }
    return source.planningModel === planner.model &&
      (isUnDef(source.planningUrl) || source.planningUrl === planner.url)
  }

  // Never expose arbitrary descriptions, field values, schemas, URLs or arguments.
  function inspect(policy, cfg, calls) {
    return {
      ok: true, audience: policy.audience, execution: policy.sources.some(s => s.worker) || policy.concurrency > 1 ? "adaptive" : "sequential",
      concurrency: policy.concurrency || 1, workload: policy.workload || policy.calls * 100,
      responseBytes: policy.responseBytes || policy.calls * 65536,
      control: policy.control === true && cfg.access === "rw", publish: policy.publish === true,
      exploration: policy.explorer && (policy.explorer.label || policy.explorer.model),
      requireApproval: policy.requireApproval === true, seconds: policy.seconds, maxCalls: calls,
      maintenance: policy.maintenance ? {
        dream: policy.maintenance.dream === true, capture: !!policy.maintenance.capture && getEnv("MINIA_DISCOVERY_CAPTURE") === "true",
        online: policy.maintenance.online, historySeconds: policy.maintenance.historySeconds
      } : __,
      freshSeconds: policy.freshSeconds, stallRounds: policy.stallRounds || 3, modelCalls: 0, investigativeCalls: 0,
      limits: { sources: 16, pagesPerSource: 32, tools: 4096, schemaNodes: 256, schemaDepth: 8, inventoryNames: 128 },
      sources: policy.sources.map(function(source) {
        return {
          id: source.id, domain: source.domain, inventory: source.inventory === true, inventoryNames: source.inventoryNames === true,
          stagedSource: source.stagedSource?.sourceId,
          importSource: source.studioImport ? source.studioImport.sourceId : __,
          tools: source.mcp && source.mcp.map(t => t.name),
          writes: source.mcp && source.mcp.filter(t => t.write).map(t => t.name),
          wiki: source.wiki, restriction: source.mcp ? __ : restriction(source), templates: source.document ? 1 : (source.allow || []).length, document: !!source.document,
          perMinute: source.perMinute || 64, maxRows: source.maxRows || 100,
          maxResponseBytes: source.maxResponseBytes || 65536,
          maskedAtSource: source.maskedAtSource === true, minimumGroup: source.minimumGroup,
          retention: source.retention || "permanent",
          protocol: source.protocol, readLease: source.enforcedLimits === "lease-v1" ? 1 : __,
          planning: canPlan(source, policy.planner) || !!(policy.planner && (policy.planner.alternatives || []).some(p => canPlan(source, p)))
        }
      })
    }
  }

  return { restriction: restriction, identifier: identifier, decide: decide, forbidden: forbidden, inspect: inspect, bounded: bounded, canPlan: canPlan }
})()
