// Discovery profile resolver, YAML loading, sample generator and Studio gating.
// Run from the repository root: oaf -f tests/wikiDiscoveryProfile.js
(function() {
  var base = String(new java.io.File(".").getCanonicalPath())
  loadLib(base + "/js/studio/wiki-studio-bootstrap.js")
  wikiStudioBootstrap(base)
  loadLib(base + "/js/studio/wiki-studio-config.js")
  loadLib(base + "/js/studio/wiki-studio-pages.js")
  loadLib(base + "/js/studio/wiki-studio-jobs.js")
  loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

  var passed = 0
  var failed = []

  // Record one named check without stopping the run.
  function check(name, fn) {
    try {
      fn()
      passed++
      print("✅ " + name)
    } catch (e) {
      failed.push(name)
      printErr("❌ " + name + ": " + (e.message || stringify(e, __, "")))
    }
  }

  function equal(actual, expected, note) {
    if (stringify(actual, __, "") !== stringify(expected, __, "")) throw new Error((note || "mismatch") + ": expected " + stringify(expected, __, "") + " got " + stringify(actual, __, ""))
  }

  // Return the discoveryCode thrown by fn, or undefined.
  function code(fn) {
    try {
      fn()
    } catch (e) {
      return isMap(e) || e instanceof Error ? e.discoveryCode : String(e)
    }
    return __
  }

  // Reset process-level state between checks.
  function reset() {
    delete global.__miniADiscoveryDir
    delete global.__miniADiscoveryProfileStartup
    delete global.__miniAWikiIntegrationDefaults
  }

  var temp = String(new java.io.File(String(io.createTempDir("discovery-profile-test-"))).getCanonicalPath())
  var wikis = temp + "/wikis"
  var root = wikis + "/main"
  var other = wikis + "/other"
  var op = temp + "/operator"
  ;[wikis, root, other, op, op + "/store"].forEach(d => io.mkdir(d))
  io.writeFileString(root + "/index.md", "# Main\n")
  io.writeFileString(other + "/index.md", "# Other\n")
  var hasEnv = isDef(getEnv("MINIA_DISCOVERY_PROFILE")) && String(getEnv("MINIA_DISCOVERY_PROFILE")) !== ""

  try {
    check("sample YAML and JSON describe the same profile", function() {
      var y = MiniADiscoveryProfile.sample({ root: root, store: op + "/store", format: "yaml" })
      var j = MiniADiscoveryProfile.sample({ root: root, store: op + "/store", format: "json" })
      io.writeFileString(op + "/twin.yaml", y.content)
      io.writeFileString(op + "/twin.json", j.content)
      var fromYaml = MiniADiscoveryProfile.read(op + "/twin.yaml")
      var fromJson = MiniADiscoveryProfile.read(op + "/twin.json")
      equal(JSON.stringify(fromYaml), JSON.stringify(fromJson), "YAML and JSON parse differently")
      equal(fromYaml.sources, [], "sample has sources")
      equal(y.warnings, [], "unexpected warnings")
    })

    check("sample warns about a placeholder or missing store and refuses a store inside the wiki", function() {
      equal(MiniADiscoveryProfile.sample({ root: root }).warnings, ["store_placeholder"])
      equal(MiniADiscoveryProfile.sample({ root: root, store: op + "/nope" }).warnings, ["store_missing"])
      equal(code(() => MiniADiscoveryProfile.sample({ root: root, store: root + "/state" })), "store_denied")
      equal(code(() => MiniADiscoveryProfile.sample({ root: temp + "/missing" })), "root_required")
    })

    check("YAML aliases and invalid documents are rejected", function() {
      io.writeFileString(op + "/alias.yaml", "version: 1\nshared: &s [1, 2]\ncopy: *s\n")
      equal(code(() => MiniADiscoveryProfile.read(op + "/alias.yaml")), "yaml_alias_denied")
      io.writeFileString(op + "/bad.yaml", "version: [1\n")
      equal(code(() => MiniADiscoveryProfile.read(op + "/bad.yaml")), "profile_parse_error")
      equal(code(() => MiniADiscoveryProfile.read(op + "/missing.yaml")), "profile_required")
      io.writeFileString(op + "/scalar.yaml", "no\n")
      equal(MiniADiscoveryProfile.read(op + "/scalar.yaml"), "no", "YAML 1.2 keeps no as a string")
    })

    check("write never overwrites, stays out of the wiki and is private", function() {
      var result = MiniADiscoveryProfile.write({ root: root, store: op + "/store-w", out: op + "/written.yaml" })
      equal(result.path, op + "/written.yaml")
      var perms = String(java.nio.file.attribute.PosixFilePermissions.toString(java.nio.file.Files.getPosixFilePermissions(new java.io.File(result.path).toPath())))
      equal(perms, "rw-------", "profile permissions")
      equal(new java.io.File(op + "/store-w").isDirectory(), true, "store created")
      equal(code(() => MiniADiscoveryProfile.write({ root: root, store: op + "/store-w", out: op + "/written.yaml" })), "output_exists")
      equal(code(() => MiniADiscoveryProfile.write({ root: root, store: op + "/store-w", out: root + "/p.yaml" })), "scope_denied")
      equal(code(() => MiniADiscoveryProfile.write({ root: root, store: op + "/store-w", out: op + "/p.txt" })), "output_extension")
      equal(code(() => MiniADiscoveryProfile.write({ root: root, store: op + "/a/b/store", out: op + "/deep.yaml" })), "store_missing")
      var nested = MiniADiscoveryProfile.write({ root: root, store: op + "/new/store", out: op + "/new/profile.json", createParents: true })
      equal(MiniADiscoveryProfile.read(nested.path).store, op + "/new/store")
    })

    check("startup registration refuses a second, different path", function() {
      reset()
      MiniADiscoveryProfile.register(op + "/written.yaml")
      MiniADiscoveryProfile.register(new java.lang.String(op + "/written.yaml"))
      equal(code(() => MiniADiscoveryProfile.register(op + "/twin.json")), "profile_conflict")
      equal(MiniADiscoveryProfile.source(), "wikidiscoveryprofile")
      MiniADiscoveryProfile.register("")
      equal(MiniADiscoveryProfile.path(), op + "/written.yaml")
      reset()
    })

    check("Discovery policy accepts a registered YAML profile and rejects a mismatched root", function() {
      if (hasEnv) throw new Error("unset MINIA_DISCOVERY_PROFILE before running this test")
      reset()
      MiniADiscoveryProfile.register(op + "/written.yaml")
      var ok = MiniADiscovery.execute({ root: root }, "policy", {})
      equal(ok.ok, true, "policy ok")
      var mismatch = MiniADiscovery.execute({ root: other }, "policy", {})
      equal(mismatch.error, "scope_denied")
      reset()
      equal(MiniADiscovery.execute({ root: root }, "policy", {}).error, "profile_required")
    })

    check("child processes receive the registered path", function() {
      reset()
      var builder = new java.lang.ProcessBuilder(["true"])
      MiniADiscoveryProfile.exportTo(builder)
      equal(builder.environment().containsKey("MINIA_DISCOVERY_PROFILE"), hasEnv, "no profile exported without registration")
      MiniADiscoveryProfile.register(op + "/written.yaml")
      MiniADiscoveryProfile.exportTo(builder)
      equal(String(builder.environment().get("MINIA_DISCOVERY_PROFILE")), op + "/written.yaml")
      reset()
    })

    // Studio fixture shared by the remaining checks.
    var home = temp + "/studio"
    WikiStudio.privateDir(home)
    var config = { home: home, roots: [wikis], base: base, port: 18893, host: "127.0.0.1", token: "test-token-with-more-than-32-characters", maxPageBytes: 1048576, maxBodyBytes: 2097152, maxSourceBytes: 8388608, workers: 1 }
    var server = new WikiStudioServer(config)
    var main = server.registry.add({ id: "main", name: "Main", root: root, access: "rw" })
    var second = server.registry.add({ id: "other", name: "Other", root: other, access: "rw" })
    var request = (method, path, query, body) => server.dispatch({ role: "admin", method: method, path: path, query: query || {}, body: body || {}, headers: {} })

    check("Studio hides Discovery without a profile and shows it for the bound root only", function() {
      reset()
      var off = server.publicWiki(main, "admin")
      equal([off.discovery, off.discoveryError, off.ontology], [__, __, __])
      equal(request("GET", "/api/v1/session").discoveryProfile, { configured: false })
      MiniADiscoveryProfile.register(op + "/written.yaml")
      equal(server.publicWiki(main, "admin").discovery, true)
      var unrelated = server.publicWiki(second, "admin")
      equal([unrelated.discovery, unrelated.discoveryError], [__, __], "unrelated root stays quiet")
      var status = request("GET", "/api/v1/session").discoveryProfile
      equal([status.configured, status.format, status.root, status.error], [true, "yaml", root, __])
      reset()
    })

    check("Studio reports why a bound profile was rejected", function() {
      reset()
      io.writeFileString(op + "/broken.yaml", MiniADiscoveryProfile.sample({ root: root, store: op + "/gone", format: "yaml" }).content)
      MiniADiscoveryProfile.register(op + "/broken.yaml")
      var w = server.publicWiki(main, "admin")
      equal([w.discovery, w.discoveryError], [__, "directory_required"])
      equal(server.publicWiki(second, "admin").discoveryError, __, "unrelated root has no hint")
      reset()
      io.writeFileString(op + "/alias-profile.yaml", "root: &r " + JSON.stringify(root) + "\nversion: 1\nlist: &l []\nsources: *l\n")
      MiniADiscoveryProfile.register(op + "/alias-profile.yaml")
      equal(request("GET", "/api/v1/session").discoveryProfile.error, "yaml_alias_denied")
      reset()
    })

    check("Studio sample route returns text for the wiki and writes nothing", function() {
      reset()
      var before = io.listFilenames(op).length
      var sample = request("GET", "/api/v1/wikis/main/discovery/sample", { format: "json", store: op + "/store" })
      equal(sample.format, "json")
      equal(JSON.parse(sample.content).root, root)
      equal(sample.warnings, [])
      equal(io.listFilenames(op).length, before, "no server-side files")
      var yaml = request("GET", "/api/v1/wikis/main/discovery/sample", {})
      equal([yaml.format, yaml.warnings], ["yaml", ["store_placeholder"]])
      // A browser-supplied store is echoed verbatim: no existence or symlink probing.
      var unprobed = request("GET", "/api/v1/wikis/main/discovery/sample", { format: "json", store: temp + "/does/not/exist/" })
      equal([JSON.parse(unprobed.content).store, unprobed.warnings], [temp + "/does/not/exist", []])
      var denied
      try { request("GET", "/api/v1/wikis/main/discovery/sample", { store: root + "/inner" }) } catch (e) { denied = e.code }
      equal(denied, "store_denied")
      var relative
      try { request("GET", "/api/v1/wikis/main/discovery/sample", { store: "../escape" }) } catch (e) { relative = e.code }
      equal(relative, "store_required")
    })

    check("launch-wide integration flags enable ontology routes in Studio", function() {
      reset()
      MiniAWikiManager.setIntegrationDefaults({ wikiontology: "true", wikidiscoverygaps: "review", unrelated: "x" })
      var w = server.publicWiki(main, "admin")
      equal([w.ontology, w.investigations, w.answers], [true, true, __])
      // Index the wiki first; ontology status needs the retrieval v2 index.
      io.writeFileString(root + "/Guide.md", "# Invoicing\n\nInvoice is a subtype of Record\nINV12 is a Invoice\n")
      var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
      var indexed = ops.execute(ops.spec("wiki.reindex", {}), { confirm: true })
      if (isMap(indexed) && indexed.ok === false) throw new Error("reindex failed: " + indexed.error)
      var routed = request("POST", "/api/v1/wikis/main/knowledge/status", {}, { params: {} })
      if (!isMap(routed) || routed.ok === false) throw new Error("ontology status via launch flags: " + stringify(routed, __, ""))
      equal(MiniAWikiManager.integrationSettings({ wikiontology: false }, root).wikiontology, false, "explicit args win")
      reset()
      equal(server.publicWiki(main, "admin").ontology, __, "defaults cleared")
    })

    check("Studio explains Discovery directory overlap at startup", function() {
      reset()
      // Studio blocks system temp directories on macOS, so use the checkout as a read-only fixture.
      var parent = String(new java.io.File(base).getParent())
      ;[base, base + "/profiles", parent].forEach(function(dir) {
        var message = ""
        try {
          wikiStudioConfig({ studiohome: home, studioallowroots: [base], wikidiscoverydir: dir }, base)
        } catch (e) {
          message = String(e.message)
        }
        equal(message.includes("wikidiscoverydir") && message.includes("studioallowroots"), true, message)
      })
    })

    check("managed Studio profiles isolate roots, validate, compare revisions and roll back", function() {
      reset()
      var service = MiniADiscoveryProfile
      equal(code(() => service.registerDir(root + "/bad", [wikis])), "store_denied")
      service.registerDir(op + "/managed", [wikis])
      equal(server.publicWiki(main, "admin").discoveryManaged, true)
      var route = "/api/v1/wikis/main/discovery/profile"
      var manage = body => request("POST", route, {}, body)
      var denied = false
      try {
        server.dispatch({ role: "reader", method: "POST", path: route, body: { action: "get" }, headers: {} })
      } catch (e) {
        denied = true
      }
      equal(denied, true)
      var initial = manage({ action: "get" })
      var draft = initial.profile
      var builder = new java.lang.ProcessBuilder(["true"])
      service.exportTo(builder)
      equal(String(builder.environment().get("MINIA_DISCOVERY_DIR")), op + "/managed")
      equal(service.resolve(root) !== service.resolve(other), true)
      var cfg = { root: root, access: "rw" }
      var save = { action: "save", profile: draft, revision: initial.revision, confirm: true }
      draft.calls = 0
      equal(code(() => service.manage(cfg, save)), "invalid_limit")
      draft.calls = 4
      var first = manage(save)
      equal(server.publicWiki(main, "admin").discovery, true)
      equal(code(() => service.manage(cfg, save)), "revision_conflict")
      equal(String(java.nio.file.attribute.PosixFilePermissions.toString(java.nio.file.Files.getPosixFilePermissions(new java.io.File(service.resolve(root)).toPath()))), "rw-------")
      ;["yaml", "json"].forEach(function(format) {
        var exported = manage({ action: "validate", profile: draft, format: format })
        var imported = manage({ action: "validate", content: exported.content, format: format })
        equal(imported.profile.sources[0].wiki.scope, "all")
      })
      draft.calls = 3
      save.revision = first.revision
      var changed = manage(save)
      equal(MiniADiscovery.execute(cfg, "policy", {}).maxCalls, 3)
      manage({ action: "rollback", revision: changed.revision, confirm: true })
      equal(MiniADiscovery.execute(cfg, "policy", {}).maxCalls, 4)
      service.register(op + "/written.yaml")
      equal(service.resolve(root), op + "/written.yaml")
      equal(service.resolve(other) !== service.path(), true)
      reset()
    })

    check("nested wiki evidence is grounded, resumable and invalidated on refresh", function() {
      var service = MiniADiscoveryProfile
      service.registerDir(op + "/managed")
      var cfg = { root: root, access: "rw" }
      var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
      var index = () => ops.execute(ops.spec("wiki.reindex", {}), { confirm: true })
      var run = (action, params) => MiniADiscovery.execute(cfg, action, Object.assign({ runId: "native" }, params))
      io.mkdir(root + "/nested")
      io.writeFileString(root + "/nested/Step.md", "# Steps\n\nDraft precedes Send\nDraft precedes Send\n\n[Guide](../Guide.md)\n")
      io.writeFileString(root + "/Map.md", "# Facts\n\nA maps to B\nA does not map to B\n")
      io.writeFileString(root + "/discovery-01234567890123456789.md", "# Report\n\nFake requires Evidence\n")
      index()
      var preview = run("preview")
      equal(preview.inventory[0].eligible, 3)
      var start = run("start")
      equal([start.calls, start.traffic.requests, start.modelCalls], [0, 0, 0])
      var answer = run("query")
      equal(answer.claims.filter(c => c.subject === "Draft").length, 1)
      equal(answer.claims.some(c => c.state === "disputed"), true)
      equal(answer.claims.some(c => c.predicate === "references"), true)
      equal(answer.evidence.every(o => o.passage.passageId && o.line && o.page && o.revision ? true : false), true)
      // Exercise older paired observations and newly recorded availability through the query API.
      var profile = service.manage(cfg, { action: "get" }).profile
      var path = profile.store + "/" + sha256(root + "/native") + ".json"
      var original = io.readFileString(path)
      try {
        var saved = JSON.parse(original)
        var first = saved.started + 1
        var paired = saved.observations.find(o => o.subject === "Draft")
        paired.observed = first
        paired.witness = Object.assign({}, paired, { observed: first + 1 })
        io.writeFileString(path, JSON.stringify(saved))
        equal(run("query", { asOf: first }).claims.some(c => c.subject === "Draft"), false)
        equal(run("query", { asOf: first + 1 }).claims.some(c => c.subject === "Draft"), true)
        paired.availableAt = first + 2
        io.writeFileString(path, JSON.stringify(saved))
        equal(run("query", { asOf: first + 1 }).claims.some(c => c.subject === "Draft"), false)
        equal(run("query", { asOf: first + 2 }).claims.some(c => c.subject === "Draft"), true)
      } finally {
        io.writeFileString(path, original)
      }

      io.writeFileString(root + "/nested/Step.md", "# Steps\n\nDraft precedes Review\n")
      io.rm(root + "/Map.md")
      equal(run("query").error, "wiki_refresh_required")
      index()
      var refreshed = run("refresh", { incremental: true })
      equal(refreshed.reused, 1)
      equal(run("query").claims.some(c => c.object === "Send" || c.subject === "A"), false)
      var withdrawn = answer.claims.find(c => c.object === "Send")
      var detail = run("query", { view: "ontology", browse: "detail", id: withdrawn.id })
      equal(detail.error, "wiki_refresh_required")

      io.writeFileString(root + "/Origin.md", "# Origin\n\nOrigin requires Review\n\n[Future](Future.md)\n")
      index()
      run("refresh", { incremental: true })
      equal(run("query").claims.some(c => c.predicate === "references" && c.object === "Future"), false)
      io.writeFileString(root + "/Future.md", "# Future\n")
      index()
      run("refresh", { incremental: true })
      equal(run("query").claims.some(c => c.predicate === "references" && c.object === "Future"), true)
      io.rm(root + "/Future.md")
      index()
      run("refresh", { incremental: true })
      equal(run("query").claims.some(c => c.predicate === "references" && c.object === "Future"), false)
      io.rm(root + "/Origin.md")
      reset()
    })

    check("bounded batches resume after interruption and preserve source scope", function() {
      var service = MiniADiscoveryProfile
      service.registerDir(op + "/managed")
      var cfg = { root: other, access: "rw" }
      var info = service.manage(cfg, { action: "get" })
      var draft = info.profile
      var ops = new MiniAWikiOps({ wikiroot: other, wikiaccess: "rw" })
      var run = (action, params) => MiniADiscovery.execute(cfg, action, Object.assign({ runId: "batch" }, params))
      io.mkdir(other + "/books")
      for (var i = 0; i < 102; i++) {
        io.writeFileString(other + "/books/Page" + i + ".md", "# Guide " + i + "\n\nBook" + i + " requires Review\n")
      }
      draft.sources[0].wiki = { scope: "folders", include: ["books"], exclude: ["books/Page0.md"] }
      var save = { action: "save", profile: draft, revision: info.revision, confirm: true }
      save.revision = service.manage(cfg, save).revision
      equal(run("preview").error, "wiki_reindex_required")
      ops.execute(ops.spec("wiki.reindex", {}), { confirm: true })
      equal(run("preview").inventory[0].eligible, 101)
      equal(run("start", { wikiBatchRounds: 5001 }).error, "invalid_limit")
      equal(run("start", { wikiCheckpointRounds: 65 }).error, "invalid_limit")
      var automatic = run("start", { runId: "default-batch" })
      equal([automatic.status, automatic.explored, automatic.calls], ["completed", 101, 0])
      var paused = run("start", { wikiBatchRounds: 100, wikiCheckpointRounds: 33 })
      equal([paused.status, paused.explored, paused.remaining], ["paused", 100, 1])
      equal(paused.reason, "wiki_batch")
      var file = draft.store + "/" + sha256(other + "/batch") + ".json"
      var state = JSON.parse(io.readFileString(file))
      state.status = "running"
      state.reservation = { tasks: [state.queue[state.cursor++]], until: now() - 1 }
      io.writeFileString(file, JSON.stringify(state))
      equal(code(() => service.manage(cfg, save)), "run_active")
      var finished = run("resume")
      equal([finished.status, finished.calls, finished.observations], ["completed", 0, 101])
      draft.calls = 2
      service.manage(cfg, save)
      equal(run("status").error, "scope_changed")
      reset()
    })

    check("Studio config persists integration flags for workers", function() {
      var c = wikiStudioConfig({ studiohome: temp + "/studio-config", studioallowroots: "[]", wikiontology: "true", wikiunifiedretrieval: false }, base)
      equal(c.integration, { wikiontology: "true", wikiunifiedretrieval: "false" })
      equal(WikiStudio.json(temp + "/studio-config/config.json").integration, c.integration)
    })
  } finally {
    reset()
    io.rm(temp)
  }

  print("\n" + passed + " passed, " + failed.length + " failed")
  if (failed.length > 0) exit(1)
})()
