// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/studio/wiki-studio-common.js"))
loadLib(__miniAPath("js/studio/wiki-studio-registry.js"))
loadLib(__miniAPath("js/studio/wiki-studio-usage.js"))
loadLib(__miniAPath("js/wiki/mini-a-discovery-profile.js"))
var WikiStudioServer = function(config) { this.config = config; this.registry = new WikiStudioRegistry(config) }
WikiStudioServer.prototype.auth = function(headers, method) {
  var c = this.config, host = headers.host || "", origin = headers.origin
  var suffix = c.port === 80 ? "" : ":" + c.port
  var origins = ["http://127.0.0.1" + suffix, "http://localhost" + suffix]
  if (c.origin) origins.push(c.origin)
  var matching = origins.filter(function(candidate) {
    return candidate.split("//")[1] === host
  })
  WikiStudio.assert(matching.length > 0, 403, "invalid_host", "Host rejected")
  if (origin) WikiStudio.assert(matching.indexOf(origin) >= 0, 403, "invalid_origin", "Cross-origin requests are denied")
  WikiStudio.assert(java.security.MessageDigest.isEqual(WikiStudio.bytes(headers.authorization || ""), WikiStudio.bytes("Bearer " + c.token)), 401, "unauthorized", "A valid bearer token is required")
  return "admin"
}
// Use the same host registry for the navigation check, profiles, runs and answers.
WikiStudioServer.prototype.discoveryRunner = function(w, req) {
  var runner = new MiniAWikiOps({ wikiroot: w.root, wikiaccess: w.access, usewikigraph: w.graph && w.graph.enabled })
  runner.familyGrants = this.config.familyGrants
  if (this.config.ontologyAdvisor && w.access === "rw") {
    runner.args.wikiontologyadvisor = true
    if (!this.advisorSessions) this.advisorSessions = Object.create(null)
    if (!this.advisorSessions[w.id]) this.advisorSessions[w.id] = {}
    runner.advisorSession = this.advisorSessions[w.id]
  }
  var authorization
  if (req && this.discoveryMcpHeaders) {
    try {
      authorization = this.discoveryMcpHeaders.bind(req.headers["x-mini-a-session-id"], req.headers)
    } catch (e) {
      WikiStudio.fail(403, "mcp_auth_required", "Discovery requires the configured MCP headers and the original session identity")
    }
    WikiStudio.assert(!authorization.containsCredentials(req.body), 400, "mcp_sensitive_input", "Discovery inputs must exclude MCP credentials")
  }
  runner.discoveryAuthorization = authorization
  if (this.discoveryReview) {
    runner.discoveryReview = pending => this.discoveryReview(pending, authorization && authorization.scope())
  }
  runner.discoveryOptions = () => this.config.mcpOptions
  runner.discoveryMcp = () => this.discoveryConnections(w, __, authorization)
  runner.saveDiscoveryDefaults = update => this.discoveryConnections(w, update, authorization)
  return runner
}

WikiStudioServer.prototype.publicWiki = function(w, role) {
  var result = JSON.parse(JSON.stringify(w)); delete result.identity
  if (role !== "admin") delete result.root
  if (role === "admin" && w.root) {
    if (this.config.familyGrants || getEnv("MINIA_FAMILY_GRANTS")) {
      loadLib(__miniAPath("js/wiki/mini-a-families.js"))
      if (MiniAFamilies.host({ root: w.root, backend: w.backend || "fs" }, this.config.familyGrants)) result.families = true
    }
    // Integration flags come from launch arguments or the root-bound MINIA_WIKI_INTEGRATION profile.
    if (MiniAWikiManager.integrationRequested()) {
      var integration = MiniAWikiManager.integrationSettings({}, w.root)
      if (integration.wikiontology) result.ontology = true
      if (integration.wikiontology && this.config.ontologyAdvisor && w.access === "rw") result.ontologyAdvisor = true
      if (integration.wikiunifiedretrieval) result.answers = true
      if (integration.wikiontology && ["review", "auto"].includes(integration.wikidiscoverygaps)) result.investigations = true
    }
    // Hide the workspace on unrelated roots and private owner profiles.
    // A profile bound to this root that fails its check reports the code to the admin instead.
    if (MiniADiscoveryProfile.configured()) {
      var bound = WikiStudioServer.discoveryProfileRoot()
      try {
        if (MiniADiscoveryProfile.managed(w.root)) result.discoveryManaged = true
        var runner = this.discoveryRunner(w)
        var policy = runner.execute(runner.spec("discovery.policy", {}))
        if (policy.ok) {
          result.discovery = true
          var imports = policy.sources.filter(s => s.importSource)
          if (policy.control && imports.length) result.discoveryImports = imports.map(s => ({ id: s.id, sourceId: s.importSource }))
        } else if (bound === WikiStudio.canonical(w.root)) {
          result.discoveryError = String(policy.error || "discovery_failed")
        }
      } catch (e) {
        delete result.discovery
        if (bound === WikiStudio.canonical(w.root)) result.discoveryError = "discovery_failed"
      }
    }
    try {
      result.dreamwikipolicy = MiniAWikiManager.dreamPolicy({ wikiroot: w.root })
    } catch(e) {
      result.dreamwikipolicy = "blocked"
    }
  }
  result.capabilities = WikiStudioRegistry.capabilities(w); return result
}
// Root named by the active Discovery profile, or undefined when it cannot be read.
WikiStudioServer.discoveryProfileRoot = function() {
  try {
    var policy = MiniADiscoveryProfile.read(MiniADiscoveryProfile.path())
    return isMap(policy) && isString(policy.root) ? WikiStudio.canonical(policy.root) : __
  } catch (ignored) {
    return __
  }
}

// Process-level Discovery profile state for the admin session; codes only, never contents.
WikiStudioServer.discoveryStatus = function() {
  if (!MiniADiscoveryProfile.configured()) return { configured: false }
  if (!MiniADiscoveryProfile.path()) return { configured: false, managed: true }
  var status = { configured: true, source: MiniADiscoveryProfile.source() }
  try {
    var path = MiniADiscoveryProfile.path()
    status.path = path
    status.format = MiniADiscoveryProfile.formatOf(path)
    var policy = MiniADiscoveryProfile.read(path)
    if (!isMap(policy) || !isString(policy.root)) status.error = "scope_denied"
    else status.root = policy.root
  } catch (e) {
    status.error = isMap(e) && isString(e.discoveryCode) ? e.discoveryCode : "profile_parse_error"
  }
  return status
}

WikiStudioServer.prototype.audit = function(id, role, action, wikiId) {
  var c = this.config, file = c.home + "/audit/" + WikiStudio.now().substring(0, 10) + ".ndjson"
  WikiStudio.lock(c.home, "audit", function() {
    WikiStudio.noLinks(file)
    if (new java.io.File(file).length() > 8388608) WikiStudio.fail(507, "audit_full", "Audit log limit reached; archive it locally before further writes")
    var out = new java.io.FileOutputStream(file, true)
    try { out.write(WikiStudio.bytes(JSON.stringify({ requestId: id, time: WikiStudio.now(), role: role, action: action, wikiId: wikiId || null }) + "\n")); out.getFD().sync() } finally { out.close() }
  })
}
WikiStudioServer.prototype.dispatch = function(req) {
  var role = req.role || this.auth(req.headers, req.method), p = req.path.split("/").filter(Boolean), q = req.query || {}, body = req.body || {}, self = this
  var read = req.method === "GET", c = this.config
  WikiStudio.assert(p[0] === "api" && p[1] === "v1", 404, "not_found", "Route not found")
  if (read && p.length === 3 && p[2] === "health") return { ok: true, version: 1 }
  if (read && p.length === 3 && p[2] === "token-usage" && this.tokenUsage) return this.tokenUsage.snapshot()
  if (read && p.length === 3 && p[2] === "session") {
    var models = WikiStudio.modelAvailability()
    var repositories = []
    var repositoryWarning
    if (role === "admin") {
      // This optional setting must not prevent sign-in.
      try {
        repositories = WikiStudio.gitRepositories(c)
      } catch (e) {
        if (e.code !== "invalid_repository") throw e
        repositoryWarning = e.message
      }
    }
    var youtubeOAuth = role === "admin" && isFunction(WikiStudio.youtubeOAuth) ? WikiStudio.youtubeOAuth(c) : __
    return {
      role: role, version: 1, browseUri: c.browseUri || "/browse", models: models,
      webJob: c.base + "/mini-a-web.yaml", canTestWiki: models.actions.test,
      importCommand: role === "admin" ? [String(new java.io.File(getOpenAFPath(), "ojob")), c.base + "/utils/wikiOps.yaml", "studiohome=" + c.home] : __,
      discoveryProfile: role === "admin" ? WikiStudioServer.discoveryStatus() : __,
      csrf: "bearer-header-and-same-origin",
      backends: {
        fs: "supported", mounts: "unavailable in Studio", s3: "unavailable in Studio",
        es: "unavailable in Studio", http: "unavailable in Studio", archive: "unavailable in Studio"
      },
      adapters: {
        upload: true, directory: (c.directories || []).map(d => ({ id: d.id })),
        skillTemplates: __miniASkillTemplateNames,
        git: "allowlisted", repositories: repositories, repositoryWarning: repositoryWarning,
        url: true, youtube: true, youtubeOAuth: youtubeOAuth, s3: true, s3browse: true
      },
      limits: { pageBytes: c.maxPageBytes }
    }
  }
  if (p[2] === "wikis" && p.length === 3) {
    // The list carries each root's health so the dashboard can offer Change root for moved wikis.
    if (read) return WikiStudioServer.paginate(this.registry.list().map(function(w) { var out = self.publicWiki(w, role); out.rootState = self.registry.rootState(w); return out }), q)
    if (req.method === "POST") { WikiStudio.authorize(role, "admin"); return this.publicWiki(this.registry.add(body), role) }
  }
  // Root picker: browse directories beneath studioallowroots for wiki registration.
  if (read && p.length === 4 && p[2] === "roots" && p[3] === "browse") {
    WikiStudio.authorize(role, "admin")
    return this.registry.browse(q)
  }
  if(read&&p.length===3&&p[2]==="search") {
    WikiStudio.assert(isString(q.q)&&q.q.length>0&&q.q.length<=1000,400,"invalid_query","A search query is required")
    var hits=[],coverage=[],wikis=this.registry.list()
    wikis.slice(0,20).forEach(function(w){
      try {
        var result=self.wikiRoute({method:"GET",query:{q:q.q,limit:100,mode:q.mode}},self.registry.verify(w),["search"],role)
        var items=isArray(result)?result:result.results||[]
        items.forEach(function(hit){var decorated=JSON.parse(JSON.stringify(hit));decorated.wikiId=w.id;decorated.sourceNamespace=w.id+":";hits.push(decorated)})
        coverage.push({wikiId:w.id,outcome:result.outcome||"not-reported",warning:result.warning||null,sources:result.sources||result.coverage||null,truncated:result.truncated===true})
      } catch(e){coverage.push({wikiId:w.id,outcome:"unavailable",warning:e.status?e.message:"Wiki search unavailable"})}
    })
    hits.sort(function(a,b){var fusedMode=isDef(a.fused)||isDef(b.fused);return (fusedMode?Number(b.fused||0)-Number(a.fused||0):Number(b.score||0)-Number(a.score||0))||a.wikiId.localeCompare(b.wikiId)||String(a.path).localeCompare(String(b.path))})
    var aggregate=WikiStudioServer.paginate(hits,q);aggregate.coverage=coverage;aggregate.warning="Coordinated per-wiki search; absence does not establish complete coverage.";aggregate.wikisOmitted=Math.max(0,wikis.length-20);return aggregate
  }
  if (p[2] === "audit" && p.length === 3 && read) {
    WikiStudio.authorize(role, "admin")
    var events = []
    io.listFiles(c.home + "/audit").files.filter(function(f) { return /\.ndjson$/.test(f.filename) }).sort(function(a, b) { return b.filename.localeCompare(a.filename) }).slice(0, 7).forEach(function(f) { io.readFileString(f.filepath).split("\n").filter(Boolean).forEach(function(l) { events.push(JSON.parse(l)) }) })
    return WikiStudioServer.paginate(events.reverse(), q)
  }
  if (p[2] === "wikis" && p.length >= 4) {
    // Registry-only repair and removal must work when the root no longer exists.
    var repointing = p.length === 4 && req.method === "PATCH" && isDef(body.root)
    var unregistering = p.length === 4 && req.method === "DELETE"
    var w = repointing || unregistering ? this.registry.get(p[3]) : this.registry.verify(this.registry.get(p[3]))
    if (p.length === 4) {
      if (read) return this.publicWiki(w, role)
      WikiStudio.authorize(role, "admin")
      return WikiStudio.wikiLock(c.home, w.id, function() {
        // Keep queued or running jobs attached to their registered wiki and root.
        if ((repointing || unregistering) && self.assertIdle) self.assertIdle(w.id, false, true)
        if (req.method === "PATCH") return self.registry.update(w.id, body, false)
        if (req.method === "DELETE") return self.registry.update(w.id, {}, true)
        WikiStudio.fail(405, "method_not_allowed", "Method not allowed")
      })
    }
    if (p.length === 6 && p[4] === "git" && p[5] === "selections") {
      WikiStudio.authorize(role, "admin", read ? __ : w)
      if (read) return { items: WikiStudio.gitSelections(w.root, c) }
      if (req.method === "PUT" || req.method === "DELETE") {
        var deleting = req.method === "DELETE"
        WikiStudio.fields(body, deleting ? ["expected", "confirmation"] : ["expected", "name", "selection"])
        WikiStudio.assert(isMap(body.expected), 400, "invalid_selection", "Provide the saved selection being changed")
        if (deleting) {
          WikiStudio.assert(isString(body.confirmation) && body.confirmation === body.expected.name, 400, "confirmation_required", "Confirm the saved selection name")
          return { items: WikiStudio.changeGitSelection(w.root, body.expected, null, c) }
        }
        WikiStudio.assert(isMap(body.selection), 400, "invalid_selection", "Choose a repository selection")
        return { items: WikiStudio.changeGitSelection(w.root, body.expected, Object.assign({}, body.selection, { name: body.name }), c) }
      }
      WikiStudio.assert(req.method === "POST", 405, "method_not_allowed", "Use GET, POST, PUT or DELETE")
      WikiStudio.fields(body, ["name", "selection"])
      WikiStudio.assert(isMap(body.selection), 400, "invalid_selection", "Choose a repository selection")
      return { items: WikiStudio.changeGitSelection(w.root, null, Object.assign({}, body.selection, { name: body.name }), c) }
    }
    if (p.length === 6 && p[4] === "git" && p[5] === "updates") {
      WikiStudio.authorize(role, "admin")
      WikiStudio.assert(req.method === "POST", 405, "method_not_allowed", "Use POST")
      WikiStudio.fields(body, ["repository", "ref", "folder", "sourceId"])
      var selected = WikiStudio.gitSelectionValues(body, c)
      var prior
      // Older Studio sources retain verified file hashes even without a shared Git receipt.
      if (body.sourceId) {
        var record = this.sourceGet(w, body.sourceId)
        if (record && record.git && record.lastStatus === "ingested" && record.lastInventoryChecksum === record.inventoryChecksum &&
            record.git.repository === selected.repository && record.git.ref === selected.ref && (record.git.folder || "") === selected.folder) {
          prior = { legacy: true, commit: record.git.commit, excludeRegex: record.excludeRegex,
            files: Object.keys(record.files).map(path => ({ path: path, blob: record.files[path].hash })) }
        }
      }
      return WikiStudio.gitContentUpdates(w.root, c, selected, prior)
    }
    // Browse configured repositories without registering a source or taking a wiki write lock.
    if (p.length === 6 && p[4] === "git" && ["refs", "folders"].includes(p[5])) {
      WikiStudio.authorize(role, "admin")
      WikiStudio.assert(req.method === "POST", 405, "method_not_allowed", "Use POST")
      WikiStudio.fields(body, ["repository", "ref", "ignoreNonSkills"])
      return WikiStudio.readGit(c, body, p[5])
    }
    if (p.length === 6 && p[4] === "settings") {
      WikiStudio.authorize(role, "admin")
      WikiStudio.assert(read || req.method === "PUT", 405, "method_not_allowed", "Use GET or PUT")
      var workflow = p[5]
      WikiStudio.assert(isDef(WikiStudio.tuningDefaults[workflow]), 404, "not_found", "Unknown workflow")
      var defaults = clone(WikiStudio.tuningDefaults[workflow])
      if (workflow === "ingestion") defaults.maxfilesize = c.maxSourceBytes
      return WikiStudio.lock(c.home, "settings-" + w.id, function() {
        var file = c.home + "/settings/" + w.id + ".json"
        var saved = WikiStudio.json(file, {})
        if (saved.identity !== w.identity) saved = { identity: w.identity, workflows: {} }
        if (!read) {
          WikiStudio.authorize(role, "admin", w)
          var preferences = WikiStudio.validateTuning(workflow, body, Math.max(c.maxSourceBytes, c.maxOfficeSourceBytes || c.maxSourceBytes))
          if (preferences.maxfilesize === null) delete preferences.maxfilesize
          saved.workflows[workflow] = preferences
          WikiStudio.atomic(file, saved)
        }
        var response = { defaults: defaults, effective: self.resolveTuning(w, workflow), limits: {} }
        if (workflow === "ingestion") {
          var officeBytes = c.maxOfficeSourceBytes || c.maxSourceBytes
          response.limits = { maxfilesize: Math.max(c.maxSourceBytes, officeBytes), ordinaryBytes: c.maxSourceBytes, officeBytes: officeBytes }
          response.maxfilesizeInherited = isUnDef(response.effective.maxfilesize)
          if (response.maxfilesizeInherited) response.effective.maxfilesize = defaults.maxfilesize
        }
        return response
      })
    }
    if (p.length === 5 && p[4] === "test" && req.method === "POST") return this.testWiki(w, body, role)
    if (p.length === 5 && p[4] === "test" && (read || req.method === "DELETE")) {
      WikiStudio.authorize(role, "admin")
      return WikiStudio.lock(c.home, "test-" + w.id, function() {
        var servers = self.testServers || {}, items = []
        if (req.method === "DELETE") { WikiStudio.fields(body, ["advanced"]); WikiStudio.assert(isBoolean(body.advanced), 400, "invalid_options", "Advanced must be boolean") }
        ;[false, true].forEach(function(advanced) {
          var key = w.id + ":" + advanced, server = servers[key]
          if (!server) return
          if (req.method === "DELETE" && body.advanced === advanced) {
            WikiStudio.stopTestProcess(server.process)
            delete servers[key]
            return
          }
          if (!server.process.isAlive()) { delete servers[key]; return }
          items.push({ advanced: advanced, url: server.url, mode: server.mode })
        })
        return {items:items}
      })
    }
    // Family selections require the same verified primary root and mutation gates as ontology edits.
    if (p.length === 6 && p[4] === "families" && req.method === "POST") {
      WikiStudio.authorize(role, "admin")
      this.registry.verify(w)
      WikiStudio.fields(body, ["params", "confirm"])
      WikiStudio.assert(MiniAWikiOps.catalog.some(entry => entry.id === "family." + p[5]), 400, "invalid_operation", "Unknown operation")
      // A browser sends the content of a file. Only the command line may name a file on the server.
      WikiStudio.assert(!(isMap(body.params) && body.params.contentfile), 400, "invalid_params", "Send content instead of a server file")
      var familyRunner = this.discoveryRunner(w)
      // Reject configuration overrides as invalid input before opening a family catalog.
      var request
      try {
        request = familyRunner.spec("family." + p[5], body.params || {})
      } catch (e) {
        WikiStudio.fail(400, "invalid_params", "Invalid family operation parameters")
      }
      var mutation = MiniAWikiOps.mutates(request)
      if (mutation) WikiStudio.authorize(role, "admin", w)
      if (this.assertIdle) this.assertIdle(w.id, !mutation)
      return familyRunner.execute(request, { confirm: body.confirm === true })
    }
    // Run investigations through the same revision, approval and budget checks as WikiOps.
    if (p.length === 6 && p[4] === "knowledge" && req.method === "POST") {
      WikiStudio.authorize(role, "admin")
      this.registry.verify(w)
      var operation = p[5]
      WikiStudio.assert(["answer", "query", "status", "gaps", "review", "investigate", "reconcile", "restart", "delete",
        "mergeCandidates", "mergePreview", "mergeApply", "mergeHistory", "mergeUndo",
        "sources", "previewSources", "saveSources", "curate", "advise", "incremental", "pending", "model", "explore", "export",
        "vocabulary", "induce", "importPreview", "importApply", "importUndo"].includes(operation), 400, "invalid_operation", "Unknown operation")
      WikiStudio.fields(body, ["params", "confirm"])
      if (operation === "investigate") {
        WikiStudio.assert(body.confirm === true, 400, "confirmation_required", "Confirm the online investigation.")
        WikiStudio.assert(isMap(body.params) && isString(body.params.revision) && /^[a-f0-9]{64}$/.test(body.params.revision),
          400, "revision_required", "Refresh the investigation queue before running it.")
        // Maintenance cannot inherit credentials forwarded by a browser session.
        WikiStudio.assert(!this.discoveryMcpHeaders, 403, "maintenance_denied",
          "Online maintenance requires a host-configured connection without browser-forwarded MCP credentials.")
      }
      var runner = this.discoveryRunner(w)
      if (["advise", "incremental", "induce"].includes(operation)) {
        WikiStudio.authorize(role, "admin", w)
        WikiStudio.assert(this.config.ontologyAdvisor && body.confirm === true, 403, "advisor_disabled", "Confirm model access")
      }
      var spec = runner.spec(operation === "answer" ? "wiki.answer" : "ontology." + operation, body.params || {})
      var writes = MiniAWikiOps.mutates(spec)
      if (writes) WikiStudio.authorize(role, "admin", w)
      if (this.assertIdle) this.assertIdle(w.id, !writes)
      var result = runner.execute(spec, { confirm: body.confirm === true })
      if (operation === "gaps" && result.ok && this.discoveryMcpHeaders) {
        result.calls = 0
        result.ready = false
        result.maintenanceUnavailable = "browser_credentials"
      }
      return result
    }
    // Only administrators can view a managed draft. Keep storage and import bindings server-side.
    if (p.length === 6 && p[4] === "discovery" && p[5] === "profile" && req.method === "POST") {
      WikiStudio.authorize(role, "admin")
      this.registry.verify(w)
      WikiStudio.fields(body, ["action", "profile", "revision", "confirm", "format", "content", "connection", "defaults", "review", "confirmWrites", "selection"])
      WikiStudio.assert(MiniADiscoveryProfile.directory() && ["get", "validate", "save", "rollback", "catalog", "saveDefaults", "stagePreview", "stagePrepare"].includes(body.action),
        403, "disabled", "Managed Discovery requires wikidiscoverydir")
      if (["save", "rollback", "catalog", "saveDefaults", "stagePreview", "stagePrepare"].includes(body.action)) {
        WikiStudio.authorize(role, "admin", w)
        this.assertIdle(w.id, false)
      }
      var profileRunner = this.discoveryRunner(w, req)
      try {
        loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
        var cfg = profileRunner.targetConfig()
        cfg.studioBinding = { wikiId: w.id, home: c.home }
        return MiniADiscoveryProfile.manage(cfg, body)
      } catch (e) {
        // Keep transport failures actionable without exposing server responses or credentials.
        if (body.action === "catalog" && isDef(body.connection)) {
          var messages = {
            mcp_auth_required: "This connection is outside the verified gateway session's MCP configuration.",
            mcp_sensitive_result: "The MCP server returned credential material. Check the server response.",
            mcp_unavailable: "Cannot list tools. Check that the MCP server is running and accessible from Studio, then retry.",
            mcp_timeout: "Listing tools timed out. Check the MCP server and retry.",
            mcp_busy: "Another MCP operation is running. Retry when it finishes.",
            mcp_catalog: "The MCP server returned an invalid tool list.",
            policy_denied: "The host policy blocks listing tools for this connection.",
            invalid_catalog: "The MCP server returned missing or duplicate tool names.",
            inventory_limit: "The MCP tool list is too large for Discovery."
          }
          var reason = e.discoveryCode || e.code
          if (Object.prototype.hasOwnProperty.call(messages, reason)) {
            WikiStudio.fail(e.status || 400, reason, messages[reason])
          }
          if (!e.discoveryCode) WikiStudio.fail(502, "mcp_unavailable", messages.mcp_unavailable)
        }
        var code = e.discoveryCode || "profile_unavailable"
        var hints = {
          staged_revision_unavailable: "Reload the source library and select a retained revision.",
          staged_revision_changed: "The source changed. Preview the current revision again.",
          staged_file_changed: "The staged bytes changed. Stage a new revision.",
          staged_extraction_failed: "Check document format, installed extractors and selected includes. Try a smaller selection.",
          extracted_limit: "Select fewer files or reduce the input size.",
          vision_model_required: "Configure a vision model or set vision calls to zero.",
          vision_consent_required: "Preview the vision recipient and approve it again.",
          invalid_staged_source: "Select a retained source with a public profile and disable automatic publication.",
          invalid_defaults: "Select up to 64 distinct tools. A read-only account cannot authorize writes.",
          write_confirmation_required: "Confirm the selected automatic writes before saving.",
          read_restriction_required: "Review the read-only Discovery settings for this MCP connection.",
          revision_conflict: "Reload the profile before saving.",
          run_active: "Finish or cancel the active run before saving.",
          invalid_wiki_scope: "Select at least one relative page or folder path.",
          wiki_model_consent_required: "Review the configured recipient and authorize sharing again. Legacy prose extraction requires the local gateway.",
          model_pricing_required: "Configure model pricing on the host before setting a USD limit.",
          connection_unavailable: "Remove the unavailable source and choose a connection under Add source. Template IDs require MINIA_DISCOVERY_CONNECTIONS.",
          scope_denied: "Check directory permissions and use Wiki Manager for private profiles.",
          store_denied: "Keep the original root and store paths for this wiki.",
          source_required: "Add Current wiki or another approved source."
        }
        WikiStudio.fail(["revision_conflict", "run_active"].includes(code) ? 409 : 400, code,
          "Discovery profile · " + code + " · " + (hints[code] || "Check the profile fields."))
      }
    }
    // Sample profile text for this root, returned for browser download only; nothing is written server-side.
    if (read && p.length === 6 && p[4] === "discovery" && p[5] === "sample") {
      WikiStudio.authorize(role, "admin")
      this.registry.verify(w)
      try {
        var sample = MiniADiscoveryProfile.sample({ root: w.root, store: q.store, audience: q.audience, format: q.format, probe: false })
        return { format: sample.format, content: sample.content, warnings: sample.warnings, commands: MiniADiscoveryProfile.commands(__, w.root) }
      } catch (e) {
        WikiStudio.fail(400, isMap(e) && isString(e.discoveryCode) ? e.discoveryCode : "invalid_parameters", "Cannot build a sample profile for this wiki")
      }
    }
    // Discovery coordinates its own writes. Do not hold Studio locks during MCP requests.
    if (p.length === 6 && p[4] === "discovery" && req.method === "POST") {
      WikiStudio.authorize(role, "admin")
      WikiStudio.assert(MiniADiscoveryProfile.configured(), 403, "disabled", "Configure a discovery profile first")
      this.registry.verify(w)
      WikiStudio.fields(body, ["params", "confirm", "background"])
      WikiStudio.assert(isMap(body.params), 400, "invalid_parameters", "Provide a parameters object")
      WikiStudio.assert(isUnDef(body.background) || isBoolean(body.background), 400, "invalid_parameters", "Background must be boolean")
      WikiStudio.assert(!body.background || ["start", "resume", "refresh"].includes(p[5]), 400, "invalid_parameters",
        "Only start, resume and refresh can run in the background")
      var runner = this.discoveryRunner(w, req)
      if (p[5] === "import") {
        WikiStudio.authorize(role, "admin", w)
        this.assertIdle(w.id, false)
        return this.discoveryImport(w, runner, body)
      }
      // Re-read the active policy and recipient on each explicit suggestion request.
      if (["suggestGoal", "deriveFocus"].includes(p[5])) {
        WikiStudio.authorize(role, "admin", w)
        var planning = p[5] === "deriveFocus"
        WikiStudio.fields(body.params, planning ? ["goal", "recipient"] : ["sources", "recipient"])
        WikiStudio.assert(body.confirm === true, 403, "confirmation_required", "Confirm the model request.")
        var policy = runner.execute(runner.spec("discovery.policy", {}))
        WikiStudio.assert(policy.ok && policy.control && policy.audience === "public", 403, "control_denied",
          "Goal suggestions require a public Discovery profile with controls enabled.")
        try {
          if (planning) return MiniADiscoveryExploration.deriveFocus(runner.targetConfig(), policy, body.params)
          return MiniADiscoveryExploration.suggestGoal(runner.targetConfig(), policy, body.params)
        } catch (error) {
          var hints = {
            invalid_sources: "Select available sources and retry.",
            goal_input_limit: "Select fewer sources or tools for this suggestion.",
            goal_output_limit: "The model reached its output limit. Check the configured token cap or choose another model.",
            goal_too_long: "The suggested goal exceeded 512 characters. Retry or select fewer sources.",
            invalid_goal: planning ? "Enter a goal of up to 512 characters first." : "The model returned an empty or malformed goal. Retry or choose another model.",
            invalid_focus: "The model returned an unusable plan. Retry, choose another model or enter the relations yourself.",
            invalid_decision: "The model returned an unreadable response. Retry or choose another model.",
            model_context_limit: "The request is longer than the model's context window. Select fewer sources or another model.",
            model_usage_exceeded: "The model exceeded the token allowance. Select fewer sources or another model.",
            wiki_model_consent_required: "The model changed. Reopen Sources and select it again.",
            model_usage_required: "Select a model that reports token usage.",
            deadline: "The model timed out. Retry or select another model."
          }
          WikiStudio.fail(400, planning ? "focus_unavailable" : "goal_unavailable", hints[error.discoveryCode] || (planning ?
            "Could not plan the search. Retry, choose another model or enter the relations yourself." :
            "Could not generate a goal. Retry, choose another model or enter a goal manually."))
        }
      }
      var spec = runner.spec("discovery." + p[5], body.params)
      if (MiniAWikiOps.mutates(spec)) WikiStudio.authorize(role, "admin", w)
      if (this.assertIdle) this.assertIdle(w.id, !MiniAWikiOps.mutates(spec))
      if (body.background) {
        WikiStudio.assert(body.confirm === true, 400, "confirmation_required", "Confirm the Discovery run")
        return this.startDiscovery(w, runner, spec, req.headers["idempotency-key"], role)
      }
      var result = runner.execute(spec, { confirm: body.confirm === true })
      if (p[5] === "policy" && result.ok && result.control && result.audience === "public") {
        // An unavailable model policy must leave manual goal entry usable.
        try {
          result.goalModels = MiniADiscoveryExploration.goalModels(runner.targetConfig())
        } catch (error) {
          result.goalModels = []
        }
      }
      return result
    }
    if (p.length === 6 && p[4] === "mcp") return this.mcpSourceRoute(req, w, p[5], role)
    if (this.wikiRoute) return this.wikiRoute(req, w, p.slice(4), role)
  }
  if (this.extraRoute) return this.extraRoute(req, p, role)
  WikiStudio.fail(405, "method_not_allowed", "Unknown route or method")
}
WikiStudioServer.paginate = function(items, q) {
  var offset = Number(q.offset || 0), limit = Number(q.limit || 100)
  WikiStudio.assert(isFinite(offset) && Math.floor(offset) === offset && offset >= 0 && isFinite(limit) && Math.floor(limit) === limit && limit > 0 && limit <= 200, 400, "invalid_paging", "Invalid offset/limit")
  return { items: items.slice(offset, offset + limit), total: items.length, offset: offset, limit: limit, truncated: offset + limit < items.length }
}
WikiStudioServer.prototype.start = function() {
  var self = this, c = this.config
  java.lang.System.setProperty("sun.net.httpserver.maxReqTime", "60")
  java.lang.System.setProperty("sun.net.httpserver.maxRspTime", "60")
  java.lang.System.setProperty("sun.net.httpserver.maxConnections", "64")
  if (!new java.net.InetSocketAddress(c.host, c.port).getAddress().isLoopbackAddress()) {
    logWarn((c.title || "Wiki Studio") + " is binding to " + c.host + ":" + c.port + ". Anyone with access to this listener and its token can use its configured connections.")
    logWarn("Studio serves plain HTTP. Publish the container port on host loopback or restrict access behind a trusted HTTPS proxy.")
  }
  var server = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress(c.host, c.port), 32)
  server.createContext("/", new com.sun.net.httpserver.HttpHandler({ handle: function(ex) { self.handle(ex) } }))
  this._httpExecutor=java.util.concurrent.Executors.newFixedThreadPool(8)
  server.setExecutor(this._httpExecutor); this.http = server
  if (this.startMcpSources) this.startMcpSources()
  if (this.startJobs) this.startJobs()
  server.start()
  var url = c.origin || "http://127.0.0.1:" + c.port
  print((c.title || "Wiki Studio") + ": " + url)
  if (c.openBrowser) this.openBrowser(url + "/#token=" + encodeURIComponent(c.token))
}
WikiStudioServer.prototype.openBrowser = function(url) {
  // The token travels in the URL fragment, which browsers never send to the server.
  try {
    if (java.awt.Desktop.isDesktopSupported()) {
      java.awt.Desktop.getDesktop().browse(new java.net.URI(url))
      return
    }
  } catch(ignoreDesktop) {}
  logWarn("Could not open the browser automatically. Open " + url.split("#")[0] + " and paste the access token.")
}
WikiStudioServer.prototype.stop = function() {
  var server=this.http;this.http=null
  if(server)server.stop(5)
  if(this._httpExecutor)this._httpExecutor.shutdown()
  if(this._lease){try{this._lease.lock.release()}finally{this._lease.channel.close();this._lease.file.close();this._lease=null}}
  // Workers retain their own wiki locks and durable records. Do not kill an
  // active engine or claim that shutting down the listener undoes its writes.
}
WikiStudioServer.prototype.handle = function(ex) {
  var id = WikiStudio.id(), status = 200, mime = "application/json; charset=utf-8", result, c = this.config, headers = {}, role
  var response = ex.getResponseHeaders()
  response.set("Cache-Control", "no-store"); response.set("X-Content-Type-Options", "nosniff"); response.set("Referrer-Policy", "no-referrer")
  response.set("Content-Security-Policy", "default-src 'none'; script-src 'self' 'nonce-" + c.graphNonce + "'; style-src 'self' 'nonce-" + c.graphNonce + "'; connect-src 'self'; img-src 'self' data: blob:; frame-src blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'self'")
  response.set("X-Request-ID", id)
  try {
    var uri = ex.getRequestURI(), path = String(uri.getPath()), method = String(ex.getRequestMethod()), rawPath = String(uri.getRawPath())
    WikiStudio.assert(!/%|[\x00-\x1f]/.test(rawPath) && !/\/\//.test(path), 400, "invalid_route", "Encoded route paths are not accepted")
    var iterator = ex.getRequestHeaders().entrySet().iterator()
    while (iterator.hasNext()) { var item = iterator.next(); WikiStudio.assert(item.getValue().size() === 1, 400, "duplicate_header", "Duplicate headers are not accepted"); headers[String(item.getKey()).toLowerCase()] = String(item.getValue().get(0)) }
    // A public callback page relays the code only on the initiating tab’s random channel. Never interpolate the query or load Studio credentials here.
    if (path === "/oauth/youtube" && method === "GET" && isFunction(WikiStudio.youtubeOAuth) && WikiStudio.youtubeOAuth(c)) {
      mime = "text/html; charset=utf-8"
      result = `<!doctype html><meta charset="utf-8"><title>Wiki Studio</title>
        <p>Return to Wiki Studio to continue. You can close this window.</p>
        <script nonce="${c.graphNonce}">
          var query = new URLSearchParams(location.search)
          history.replaceState(null, "", location.pathname)
          var state = query.get("state")
          if (/^[a-f0-9-]{36}$/.test(state) && query.getAll("state").length === 1) {
            var channel = new BroadcastChannel("studio-youtube-" + state)
            var ok = !query.has("error") && query.getAll("code").length === 1
            channel.postMessage({ code: ok ? query.get("code") : null })
            channel.close()
            window.close()
          }
        </script>`
    } else if (path.indexOf("/api/") !== 0) {
      WikiStudio.assert(method === "GET", 405, "method_not_allowed", "Method not allowed")
      var assets = c.assets || {
        "/": ["index.html", "text/html"],
        "/studio-skills.js": ["studio-skills.js", "text/javascript"],
        "/studio-ontology.js": ["studio-ontology.js", "text/javascript"],
        "/studio.js": ["studio.js", "text/javascript"],
        "/studio-browse.js": ["studio-browse.js", "text/javascript"],
        "/mcp-arguments.js": ["../mcp-arguments.js", "text/javascript"],
        "/workspace-views.js": ["../workspace-views.js", "text/javascript"],
        "/studio-mcp.js": ["studio-mcp.js", "text/javascript"],
        "/studio-theme.js": ["studio-theme.js", "text/javascript"],
        "/studio.css": ["studio.css", "text/css"],
        "/advanced.css": ["../advanced.css", "text/css"],
        "/data-editor.js": ["../data-editor.js", "text/javascript"],
        "/js/openafsigil.js": ["js/openafsigil.js", "text/javascript", 1],
        "/js/chart.js": ["js/chart.js", "text/javascript", 1],
        "/js/njsmap.js": ["js/njsmap.js", "text/javascript", 1]
      }
      // Serve a static reader shell. Wiki data still goes through authenticated API routes.
      var browseUri = c.browseUri || "/browse"
      var asset = path === browseUri || path === browseUri + "/" ? ["browse.html", "text/html"] :
        Object.prototype.hasOwnProperty.call(assets, path) ? assets[path] : null
      WikiStudio.assert(asset, 404, "not_found", "Asset not found")
      mime = asset[1] + "; charset=utf-8"; result = asset[2] === 2 ? io.readFileString(asset[0]) : asset[2] ? io.readFileString(getOpenAFJar() + "::" + asset[0]) : io.readFileString(c.base + "/public/studio/" + asset[0])
    } else {
      role = this.auth(headers, method)
      var query = {}, rawQuery = String(uri.getRawQuery() || "")
      if (rawQuery !== "null" && rawQuery) rawQuery.split("&").forEach(function(pair) {
        var pos = pair.indexOf("="), key = decodeURIComponent(pos < 0 ? pair : pair.substring(0, pos)), value = decodeURIComponent(pos < 0 ? "" : pair.substring(pos + 1).replace(/\+/g, " "))
        WikiStudio.assert(!Object.prototype.hasOwnProperty.call(query, key) && ["__proto__", "constructor", "prototype", "token"].indexOf(key) < 0, 400, "invalid_query", "Duplicate or forbidden query key")
        query[key] = value
      })
      var req = { method: method, path: path, query: query, headers: headers, requestId: id, role: role }
      if (this.streamUpload && path === "/api/v1/uploads" && method === "POST") { this.audit(id,role,"POST /api/v1/uploads"); result = this.streamUpload(req, ex.getRequestBody()) }
      else if (this.streamResult && method === "GET" && path === "/api/v1/tester/result") {
        this.streamResult(req, ex)
        return
      }
      else if (this.streamOfficePreview && method === "GET" && /^\/api\/v1\/wikis\/[^/]+\/office-preview\/[a-f0-9-]{36}$/.test(path)) {
        this.streamOfficePreview(req, ex, role)
        return
      }
      else if (this.streamExport && method === "GET" && /^\/api\/v1\/wikis\/[^/]+\/exports\/[a-f0-9-]{36}\/download$/.test(path)) { this.streamExport(req, ex, role); return }
      else if (this.streamEvents && /^\/api\/v1\/jobs\/[a-z0-9-]+\/events$/.test(path) && method === "GET") { this.streamEvents(req, ex); return }
      else {
        var stream = ex.getRequestBody(), out = new java.io.ByteArrayOutputStream(), buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192), n, size = 0
        // Skill batches transport bounded base64 data, including selected directories.
        var maxBody = /^\/api\/v1\/wikis\/[^/]+\/skills\/import(Preview|Apply)$/.test(path) && role === "admin" ? 31457280 : c.maxBodyBytes
        // An ontology file of 16 MB grows when it is quoted as JSON.
        if (/^\/api\/v1\/wikis\/[^/]+\/knowledge\/import(Preview|Apply)$/.test(path) && role === "admin") maxBody = Math.max(maxBody, 31457280)
        try { while ((n = stream.read(buffer)) !== -1) { size += n; WikiStudio.assert(size <= maxBody, 413, "payload_limit", "Request exceeds byte limit"); out.write(buffer, 0, n) } } finally { stream.close() }
        if (size) {
          WikiStudio.assert(/^application\/json(?:;|$)/i.test(headers["content-type"] || ""), 415, "content_type", "Use application/json")
          try { req.body = JSON.parse(String(out.toString("UTF-8"))) } catch(e) { WikiStudio.fail(400, "invalid_json", "Malformed JSON") }
          WikiStudio.assert(isMap(req.body), 400, "invalid_body", "Expected JSON object")
        }
        if (method !== "GET") this.audit(id, role, method + " " + path, path.split("/")[4])
        result = this.dispatch(req)
      }
      // Large graph artifacts are streamed from the authenticated wiki route.
      if (result && result.studioGraphFile) {
        var input = result.studioGraphFile
        try {
          response.set("Content-Type", "application/octet-stream")
          response.set("Content-Disposition", 'attachment; filename="wiki-graph.html"')
          response.set("X-Graph-Nonce", c.graphNonce)
          ex.sendResponseHeaders(200, input.getChannel().size())
          input.transferTo(ex.getResponseBody())
        } finally {
          input.close()
          ex.close()
        }
        return
      }
      if (result && result.studioHtml) { mime = "text/html; charset=utf-8"; result = result.studioHtml }
    }
  } catch(e) {
    status = e.status || 500
    mime = "application/json; charset=utf-8"
    result = { error: { code: e.code || "internal_error", message: e.status ? e.message : "Operation failed; inspect local state and job history", details: e.details }, requestId: id }
  }
  try {
    var bytes = WikiStudio.bytes(mime.indexOf("application/json") === 0 ? JSON.stringify(result) : result)
    // A listener can allow larger responses on individual routes.
    var limit = c.responseLimits && Object.prototype.hasOwnProperty.call(c.responseLimits, path) ? c.responseLimits[path] : 8388608
    if (/^\/api\/v1\/wikis\/[^/]+\/skills\/(export|importPreview)$/.test(path)) limit = 31457280
    if (bytes.length > limit) {
      status = 413
      mime = "application/json"
      bytes = WikiStudio.bytes('{"error":{"code":"result_limit","message":"Result exceeds byte limit"}}')
    }
    response.set("Content-Type", mime); ex.sendResponseHeaders(status, bytes.length); ex.getResponseBody().write(bytes)
  } finally { ex.close() }
}

// ojob may be a shell wrapper waiting for the Web JVM. Stop both within a bounded interval.
WikiStudio.stopTestProcess = function(child) {
  if (!child.isAlive()) return
  var processes = []
  child.descendants().forEach(process => processes.push(process))
  processes.reverse().forEach(process => process.destroy())
  child.destroy()
  var deadline = Date.now() + 3000
  while ((child.isAlive() || processes.some(process => process.isAlive())) && Date.now() < deadline) {
    java.lang.Thread.sleep(50)
  }
  processes.forEach(function(process) {
    if (process.isAlive()) process.destroyForcibly()
  })
  if (child.isAlive()) child.destroyForcibly()
  child.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)
}

// Limit the utility surface to the tools requested for this test.
WikiStudio.skillTestArgs = function(mode, root) {
  var tools = mode === "both" ? "wiki,skillwiki" : mode === "skills" ? "skillwiki" : "wiki"
  return ["usewiki=" + (mode !== "skills"), "useskillswiki=" + (mode !== "wiki"),
    "useutils=true", "utilsallow=" + tools, (mode === "skills" ? "skillwikiroot=" : "wikiroot=") + root]
}

// Test servers inherit model credentials through the environment, never the response.
WikiStudioServer.prototype.testWiki = function(w, body, role) {
  WikiStudio.authorize(role, "admin")
  WikiStudio.fields(body, ["advanced", "tuning", "mode"])
  var mode = isDef(body.mode) ? body.mode : "auto"
  WikiStudio.assert(["auto", "wiki", "both", "skills"].includes(mode), 400, "invalid_mode", "Choose a wiki test mode")
  if (mode === "auto") {
    var summary = this.wikiRoute({ method: "GET", query: {} }, w, ["skills", "summary"], role)
    mode = summary.count > 0 ? "both" : "wiki"
  }
  var tuning = this.resolveTuning(w, "test", body.tuning || {})
  WikiStudio.assert(isBoolean(body.advanced), 400, "invalid_options", "Advanced must be boolean")
  WikiStudio.assert(WikiStudio.modelAvailability().actions.test, 422, "model_required", "Configure OAF_MODEL before testing a wiki")
  var self = this
  return WikiStudio.lock(this.config.home, "test-" + w.id, function() {
    self.testServers = self.testServers || {}
    var key = w.id + ":" + body.advanced, existing = self.testServers[key]
    if (existing && existing.process.isAlive()) {
      WikiStudio.assert(existing.mode === mode && existing.identity === w.identity, 409, "test_mode_changed", "Stop this test server before changing its wiki or tools")
      WikiStudio.assert(JSON.stringify(existing.tuning || {}) === JSON.stringify(tuning), 409, "test_settings_changed", "Stop server to apply changed settings")
      return { url: existing.url, mode: mode }
    }
    var socket = new java.net.ServerSocket(0), port = socket.getLocalPort(); socket.close()
    var token = WikiStudio.id() + WikiStudio.id(), command = new java.util.ArrayList()
    var launch = [String(getOpenAFPath()) + "/ojob", self.config.base + "/mini-a-web.yaml", "onport=" + port,
      "wikiaccess=ro", "wikiretrievalv2=true", "useshell=false", "webadvanced=" + body.advanced, "webtoken=" + token]
    launch.concat(WikiStudio.skillTestArgs(mode, w.root)).forEach(arg => command.add(String(arg)))
    Object.keys(tuning).sort().forEach(function(key) { command.add(key + "=" + tuning[key]) })
    var builder = new java.lang.ProcessBuilder(command).directory(new java.io.File(self.config.base)).redirectOutput(java.lang.ProcessBuilder.Redirect.DISCARD).redirectError(java.lang.ProcessBuilder.Redirect.DISCARD)
    if (self.tokenUsage) self.tokenUsage.attach(builder)
    var child = builder.start()
    var url = "http://localhost:" + port + "/#token=" + encodeURIComponent(token), ready = false
    try {
      for (var i = 0; i < 120 && child.isAlive(); i++) {
        var probe = new java.net.Socket()
        try { probe.connect(new java.net.InetSocketAddress("127.0.0.1", port), 100); ready = true; break } catch(ignore) {} finally { probe.close() }
        java.lang.Thread.sleep(250)
      }
      WikiStudio.assert(ready, 503, "test_start_failed", "Test server did not start within 30 seconds")
      java.lang.Runtime.getRuntime().addShutdownHook(new java.lang.Thread(function() { WikiStudio.stopTestProcess(child) }))
      self.testServers[key] = { process: child, url: url, tuning: tuning, mode: mode, identity: w.identity }
      return { url: url, mode: mode }
    } catch(e) {
      WikiStudio.stopTestProcess(child)
      throw e
    }
  })
}

// Workflow defaults contain only engine-supported tuning, never approvals or secrets.
WikiStudio.tuningDefaults = {
  ingestion: { maxfiles: 2000, wikiingestmaxcalls: 32, wikiingestbudget: -1, wikimaxprompttokens: 0, chunkchars: 24000, concurrency: 4 },
  absorption: { absorbmaxpages: 100, absorbmaxtokens: 100000 },
  reorg: { dreammaxsteps: 40, maxcontext: 24000, contextguard: true, toolresultmaxinline: 4096, readresultmaxmatches: 20 },
  auto: { dreammaxsteps: 40 },
  test: {},
  search: { limit: 100 }
}

// Validate both saved preferences and run overrides through the same allowlist.
WikiStudio.validateTuning = function(workflow, values, maxSourceBytes) {
  var defaults = WikiStudio.tuningDefaults[workflow]
  var fields = workflow === "test" ? ["maxsteps", "maxcontext"] : Object.keys(defaults)
  if (workflow === "ingestion") fields.push("maxfilesize")
  WikiStudio.fields(values, fields)
  Object.keys(values).forEach(function(key) {
    var value = values[key]
    if (key === "maxfilesize" && value === null) return
    if (key === "contextguard") {
      WikiStudio.assert(isBoolean(value), 400, "invalid_options", "Expected boolean: " + key)
      return
    }
    var minimum = key === "wikiingestbudget" ? -1 : /^(wikiingestmaxcalls|wikimaxprompttokens)$/.test(key) ? 0 : 1
    var maximum = key === "maxfiles" ? 2000 : key === "maxfilesize" ? maxSourceBytes : key === "dreammaxsteps" ? 100 : key === "limit" ? 200 : 2147483647
    WikiStudio.assert(isNumber(value) && isFinite(value) && Math.floor(value) === value && value >= minimum && value <= maximum, 400, "invalid_options", "Invalid tuning value: " + key)
  })
  return clone(values)
}

// Freeze effective tuning at submission rather than reading preferences in a worker.
WikiStudioServer.prototype.resolveTuning = function(w, workflow, values) {
  var saved = WikiStudio.json(this.config.home + "/settings/" + w.id + ".json", {})
  var preferences = saved.identity === w.identity ? (saved.workflows || {})[workflow] || {} : {}
  var effective = merge(clone(WikiStudio.tuningDefaults[workflow]), preferences)

  // Preserve explicit preferences while allowing an import to use inherited limits.
  var maximum = Math.max(this.config.maxSourceBytes, this.config.maxOfficeSourceBytes || this.config.maxSourceBytes)
  if (isNumber(effective.maxfilesize)) effective.maxfilesize = Math.min(effective.maxfilesize, maximum)
  var overrides = WikiStudio.validateTuning(workflow, values || {}, maximum)
  Object.keys(overrides).forEach(function(key) { effective[key] = overrides[key] })
  if (effective.maxfilesize === null) delete effective.maxfilesize
  return effective
}
