// Resolve, read and scaffold the operator's Discovery profile without loading Discovery itself.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

var MiniADiscoveryProfile = (function() {
  var ENV = "MINIA_DISCOVERY_PROFILE"
  var MAX_BYTES = 1048576

  // Errors carry only a stable code so callers can surface them without leaking file contents.
  function fail(code) {
    throw { discoveryCode: code }
  }

  // Read an optional string argument; ojob arguments can arrive as java.lang.String.
  function text(value) {
    if (isUnDef(value) || value === null) return __
    var s = String(value).trim()
    return s.length > 0 ? s : __
  }

  // The startup path lives in global state so module reloads keep it.
  function startupPath() {
    return text(global.__miniADiscoveryProfileStartup)
  }

  // Record the profile named on an operator command line.
  // Only entry jobs (Studio, console/wikiman startup, utility jobs) may call this;
  // request parameters, /set, modes and worker APIs never reach it.
  function register(value) {
    var path = text(value)
    if (isUnDef(path)) return
    var current = startupPath()
    var env = text(getEnv(ENV))
    if ((isDef(current) && current !== path) || (isDef(env) && env !== path)) {
      var error = new Error("wikidiscoveryprofile and MINIA_DISCOVERY_PROFILE name different files; set only one")
      error.discoveryCode = "profile_conflict"
      throw error
    }
    global.__miniADiscoveryProfileStartup = path
  }

  // True when either the startup argument or the environment names a profile.
  function configured() {
    return !!directory() || isDef(startupPath()) || isDef(text(getEnv(ENV)))
  }

  // Return the profile path; refuse when the argument and environment disagree.
  function path() {
    var arg = startupPath()
    var env = text(getEnv(ENV))
    if (isDef(arg) && isDef(env) && arg !== env) fail("profile_conflict")
    return isDef(arg) ? arg : env
  }

  // Report where the active path came from, for status displays.
  function source() {
    if (isDef(startupPath())) return "wikidiscoveryprofile"
    if (isDef(text(getEnv(ENV)))) return ENV
    return __
  }

  // Child processes do not share JS globals; hand them the path through their environment.
  function exportTo(builder) {
    if (directory()) builder.environment().put("MINIA_DISCOVERY_DIR", directory())
    var arg = startupPath()
    if (isDef(arg)) builder.environment().put(ENV, arg)
    return builder
  }

  // YAML aliases resolve to shared references; reject them so later
  // serialization (fingerprints, audits) cannot expand exponentially.
  function rejectAliases(value) {
    var seen = new java.util.IdentityHashMap()
    var stack = [value]
    while (stack.length > 0) {
      var item = stack.pop()
      if (item === null || typeof item !== "object") continue
      if (seen.containsKey(item)) fail("yaml_alias_denied")
      seen.put(item, true)
      Object.keys(item).forEach(k => stack.push(item[k]))
    }
  }

  // Decide the format from the file extension; anything else is JSON.
  function formatOf(file) {
    return /\.ya?ml$/i.test(String(file)) ? "yaml" : "json"
  }

  // Parse a profile or catalog file as JSON or YAML, bounded to 1 MiB.
  function read(file) {
    var f = new java.io.File(String(file))
    if (!f.isFile()) fail("profile_required")
    if (f.length() > MAX_BYTES) fail("scope_denied")
    return parse(io.readFileString(String(f)), formatOf(f.getName()))
  }

  function parse(content, format) {
    if (!isString(content) || content.length > MAX_BYTES || new java.lang.String(content).getBytes("UTF-8").length > MAX_BYTES) fail("profile_parse_error")
    var value
    try {
      value = format === "yaml" ? af.fromYAML(content) : JSON.parse(content)
    } catch (e) {
      if (isDef(e.discoveryCode)) throw e
      fail("profile_parse_error")
    }
    if (format === "yaml") rejectAliases(value)
    return value
  }

  // Canonical absolute directory, or undefined when it is not one.
  function canonicalDir(p) {
    var s = text(p)
    if (isUnDef(s) || !s.startsWith("/")) return __
    var f = new java.io.File(s)
    return f.isDirectory() ? String(f.getCanonicalPath()) : __
  }

  // True when child is the same path as parent or beneath it.
  function inside(child, parent) {
    return child === parent || child.startsWith(parent + "/")
  }

  // Build the minimal offline profile: no sources, so nothing external is contacted.
  function build(root, store, audience) {
    return {
      version: 1,
      root: root,
      store: store,
      audience: audience,
      control: true,
      defaultAccess: "rw",
      publish: false,
      calls: 4,
      seconds: 30,
      freshSeconds: 86400,
      sources: []
    }
  }

  // Render YAML with comments; strings are quoted so YAML never coerces them.
  function renderYAML(p) {
    var q = s => JSON.stringify(String(s))
    return [
      "# Mini-A Wiki Discovery profile (see docs/WIKI-DISCOVERY.md).",
      "# Keep this file outside the wiki root and outside Studio allowroots.",
      "# Start with: wikidiscoveryprofile=<this file> or MINIA_DISCOVERY_PROFILE=<this file>",
      "version: 1",
      "# Canonical absolute path of the one wiki this profile governs.",
      "root: " + q(p.root),
      "# Existing operator-only directory outside the wiki for Discovery state.",
      "store: " + q(p.store),
      "# public, owner or shared. owner/shared require rw------- files owned by you.",
      "audience: " + q(p.audience),
      "control: true",
      "defaultAccess: \"rw\"",
      "# Leave publication off until you have reviewed docs/WIKI-DISCOVERY.md.",
      "publish: false",
      "calls: 4",
      "seconds: 30",
      "freshSeconds: 86400",
      "# No sources: the policy check passes and nothing external is contacted.",
      "# Add reviewed, read-only gateways here. Example (all values illustrative):",
      "# - id: \"docs\"",
      "#   domain: \"billing\"",
      "#   url: \"http://127.0.0.1:8123/mcp\"",
      "#   inventory: true",
      "#   readOnly: true",
      "#   enforcedLimits: true",
      "#   publicRelease: true",
      "#   perMinute: 4",
      "#   deny: [\"approve\"]",
      "#   allow:",
      "#   - name: \"lookup\"",
      "#     effect: \"read\"",
      "#     kind: \"metadata\"",
      "#     support: \"documented\"",
      "#     lineage: \"manual\"",
      "#     predicate: \"mapsTo\"",
      "#     args: { size: 1 }",
      "#     schema:",
      "#       type: \"object\"",
      "#       properties: { size: { enum: [1] } }",
      "#       required: [\"size\"]",
      "#       additionalProperties: false",
      "sources: []",
      ""
    ].join("\n")
  }

  // Produce sample profile text for a wiki root without touching the filesystem.
  // A missing or invalid store is reported but still rendered so it can be edited.
  function sample(opts) {
    var o = opts || {}
    var root = canonicalDir(o.root)
    if (isUnDef(root)) fail("root_required")
    var audience = text(o.audience) || "public"
    if (["public", "owner", "shared"].indexOf(audience) < 0) fail("invalid_audience")
    var format = text(o.format) === "json" ? "json" : "yaml"
    var store = text(o.store)
    var warnings = []
    if (isUnDef(store)) {
      store = "/absolute/path/to/operator/discovery-store"
      warnings.push("store_placeholder")
    } else if (o.probe === false) {
      // Browser callers get their text back verbatim: no existence or symlink probing.
      store = String(store).replace(/\/+$/, "")
      if (!store.startsWith("/") || /(^|\/)\.\.?(\/|$)/.test(store)) fail("store_required")
      if (inside(store, root)) fail("store_denied")
    } else {
      var resolved = canonicalDir(store)
      if (isUnDef(resolved)) warnings.push("store_missing")
      else store = resolved
      if (inside(store, root)) fail("store_denied")
    }
    // Owner profiles also require the wiki root itself to be rwx------ and owned by you.
    if (audience === "owner") warnings.push("owner_root_private")
    var profile = build(root, store, audience)
    var content = format === "json" ? JSON.stringify(profile, __, 2) + "\n" : renderYAML(profile)
    return { ok: true, format: format, content: content, profile: profile, warnings: warnings }
  }

  // Write a sample profile for the operator. Never overwrites, never writes inside the wiki,
  // and creates the store (rwx------) only when its parent already exists.
  function write(opts) {
    var o = opts || {}
    var out = text(o.out)
    if (isUnDef(out) || !out.startsWith("/")) fail("output_required")
    var outFile = new java.io.File(out)
    if (outFile.exists()) fail("output_exists")
    var parent = outFile.getParentFile()
    // Interactive setup may create a private operator directory for the profile.
    if (o.createParents === true && parent !== null && !parent.exists()) {
      if (!parent.mkdirs()) fail("output_parent_missing")
      setPosix(parent, "rwx------")
    }
    if (parent === null || !parent.isDirectory()) fail("output_parent_missing")
    var outPath = String(parent.getCanonicalPath()) + "/" + String(outFile.getName())
    if (!/\.(json|ya?ml)$/i.test(outPath)) fail("output_extension")
    var root = canonicalDir(o.root)
    if (isUnDef(root)) fail("root_required")
    if (inside(outPath, root)) fail("scope_denied")

    // Create the store when asked, keeping it private and outside the wiki.
    var store = text(o.store)
    if (isUnDef(store) || !store.startsWith("/")) fail("store_required")
    var storeFile = new java.io.File(store)
    if (!storeFile.exists()) {
      var storeParent = storeFile.getParentFile()
      if (o.createParents === true && storeParent !== null && !storeParent.exists()) {
        if (!storeParent.mkdirs()) fail("store_missing")
        setPosix(storeParent, "rwx------")
      }
      if (storeParent === null || !storeParent.isDirectory()) fail("store_missing")
      if (inside(String(storeParent.getCanonicalPath()) + "/" + String(storeFile.getName()), root)) fail("store_denied")
      if (!storeFile.mkdir()) fail("store_missing")
      setPosix(storeFile, "rwx------")
    }

    var result = sample({ root: root, store: store, audience: o.audience, format: formatOf(outPath) })
    var blocking = result.warnings.filter(w => w !== "owner_root_private")
    if (blocking.length > 0) fail(blocking[0])
    if (inside(outPath, result.profile.store)) fail("scope_denied")
    io.writeFileString(outPath, result.content)
    setPosix(new java.io.File(outPath), "rw-------")
    result.path = outPath
    return result
  }

  // Apply POSIX permissions where the filesystem supports them.
  function setPosix(file, mode) {
    try {
      java.nio.file.Files.setPosixFilePermissions(file.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString(mode))
    } catch (ignored) {
    }
  }

  // Launch lines an operator can copy once the profile exists.
  function commands(file, root) {
    var f = isDef(text(file)) ? String(file) : "/absolute/path/to/discovery-profile.yaml"
    var parent = String(new java.io.File(String(root)).getParent())
    return [
      "ojob mini-a-wiki-studio.yaml wikidiscoveryprofile=" + f + " studioallowroots='[\"" + parent + "\"]'",
      "mini-a wikiman=true wikiroot=" + root + " wikidiscoveryprofile=" + f,
      "ojob utils/wikiOps.yaml operation=discovery.policy wikiroot=" + root + " wikidiscoveryprofile=" + f
    ]
  }

  // Private per-wiki defaults under the user's Mini-A home, outside wikis and Studio allowroots.
  function suggest(root) {
    var name = String(new java.io.File(String(root)).getName()).replace(/[^A-Za-z0-9_-]/g, "-") || "wiki"
    var base = String(java.lang.System.getProperty("user.home")) + "/.openaf-mini-a/discovery/" + name
    return { out: base + "/profile.yaml", store: base + "/store" }
  }

  // Bind the directory once at startup. Never accept a directory from a request.
  function directory() {
    return text(global.__miniADiscoveryDir) || text(getEnv("MINIA_DISCOVERY_DIR"))
  }

  function registerDir(value, roots) {
    var dir = text(value) || directory()
    if (!dir) return
    if (directory() && dir !== directory()) fail("profile_conflict")
    if (!dir.startsWith("/") || dir === "/" || String(new java.io.File(dir).getCanonicalPath()) !== dir) fail("directory_required")
    ;(roots || []).forEach(function(root) {
      if (inside(dir, root) || inside(root, dir)) fail("store_denied")
    })
    global.__miniADiscoveryDir = dir
  }

  // Explicit profiles remain authoritative only on the root they bind.
  function managed(root, authorizationScope) {
    var dir = directory()
    if (!dir || !root) return
    root = canonicalDir(root)
    if (!root) fail("root_required")
    registerDir(dir, [root])
    if (path()) {
      var bound = read(path())
      if (!isMap(bound) || !isString(bound.root)) fail("scope_denied")
      if (bound.root === root) return
    }
    var prefix = dir + "/" + sha256(authorizationScope ? JSON.stringify([root, authorizationScope]) : root)
    var paths = { file: prefix + ".json", store: prefix + ".store", previous: prefix + ".previous", audit: prefix + ".audit" }
    Object.keys(paths).forEach(function(k) {
      var f = new java.io.File(paths[k])
      if (java.nio.file.Files.isSymbolicLink(f.toPath()) || String(f.getCanonicalPath()) !== paths[k]) fail("store_denied")
    })
    return paths
  }

  function resolve(root, authorizationScope) {
    var files = managed(root, authorizationScope)
    return files ? files.file : path()
  }

  // Replace only private, same-directory files. Keep the prior complete revision.
  function replace(file, content) {
    var target = new java.io.File(file)
    var nio = java.nio.file.Files
    var tmp = nio.createTempFile(target.getParentFile().toPath(), "profile-", ".tmp").toFile()
    try {
      io.writeFileString(String(tmp), content)
      nio.setPosixFilePermissions(tmp.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))
      nio.move(tmp.toPath(), target.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    } finally {
      tmp.delete()
    }
  }

  // Only checkpoint metadata is exposed. Reservations prevent edits during dispatch.
  function latest(store, saving) {
    var last
    if (!io.fileExists(store)) return
    io.listFiles(store).files.forEach(function(item) {
      if (!/^[a-f0-9]{64}\.json$/.test(item.filename)) return
      var file = store + "/" + item.filename
      if (String(new java.io.File(file).getCanonicalPath()) !== file) fail("store_denied")
      var state = JSON.parse(io.readFileString(file))
      if (!state.runId || state.purged || state.retainUntil <= now()) return
      if (saving && (state.status === "running" || state.reservation && state.reservation.until > now())) fail("run_active")
      if (!last || last.started < state.started) last = { runId: state.runId, started: state.started, status: state.status }
    })
    return last
  }

  // Share validation, import, comparison and optimistic writes across both interfaces.
  function manage(cfg, request) {
    if (cfg.discoveryAuthorization && cfg.discoveryAuthorization.containsCredentials(request)) fail("mcp_sensitive_input")
    var root = canonicalDir(cfg.root)
    var scope = MiniADiscoveryExploration.authorizationScope(cfg)
    var files = managed(root, scope)
    if (!files || cfg.backend && cfg.backend !== "fs") fail("operator_managed")
    var access = new MiniAFileAccess(cfg.fileallow)
    if (!access.allows(root) || !access.allows(directory()) || Object.keys(files).some(k => !access.allows(files[k]))) fail("scope_denied")
    if (["stagePreview", "stagePrepare"].includes(request.action)) return MiniADiscoveryStaged.manage(cfg, request)
    if (request.action === "catalog") return MiniADiscoveryExploration.catalog(cfg, request.connection, request.review)
    var saving = ["save", "rollback", "saveDefaults"].includes(request.action)
    var lock
    try {
      if (saving) {
        if (cfg.access !== "rw" || request.confirm !== true) fail("confirmation_required")
        lock = __miniAWikiWriterLock(root)
      }
      var active = io.fileExists(files.file)
      if (active) MiniADiscovery.checkPrivate(files.file, false)
      if (io.fileExists(files.store)) MiniADiscovery.checkPrivate(files.store, true)
      var current = active ? read(files.file) : build(root, files.store, "public")
      if (!active) current.sources.push({ id: "current-wiki", domain: "wiki", inventory: true,
        wiki: { scope: "all", links: true, statements: true, modelAssistance: "off" } })
      if (current.audience !== "public" && !cfg.discoveryOwner) fail("scope_denied")
      var revision = active ? sha256(io.readFileString(files.file)) : "new"
      if (saving && request.action !== "saveDefaults" && revision !== request.revision) fail("revision_conflict")
      // Serialize admin changes with profile updates and active run reservations.
      if (request.action === "saveDefaults") {
        if (!cfg.saveDiscoveryDefaults || current.audience !== "public") fail("scope_denied")
        latest(files.store, true)
        return cfg.saveDiscoveryDefaults(request)
      }
      var candidate = request.profile || current
      if (request.action === "rollback") candidate = read(files.previous)
      if (isDef(request.content)) {
        if (request.action !== "validate") fail("invalid_parameters")
        candidate = parse(request.content, request.format)
      }
      if (!isMap(candidate) || candidate.root !== root || candidate.store !== files.store) fail("store_denied")
      if (request.action !== "get") {
        // Managed profiles may select catalog entries but never supply an MCP endpoint.
        if (!isArray(candidate.sources) || candidate.sources.some(s => !isString(s) && !(isMap(s) &&
            (s.wiki || s.mcp || s.stagedSource || s.document && isString(s.document.path) && inside(s.document.path, root) || s.studioImport)))) fail("connection_id_required")
        if (!isBoolean(candidate.control) || !isBoolean(candidate.publish) ||
            isDef(candidate.defaultAccess) && !["rw", "ro"].includes(candidate.defaultAccess)) fail("invalid_general")
        if (candidate.sources.length === 0) fail("source_required")
        candidate.sources.forEach(function(s) {
          if (s.document && (String(new java.io.File(s.document.path).getCanonicalPath()) !== s.document.path ||
              /\/\./.test(s.document.path.slice(root.length)))) fail("document_denied")
          if (s.studioImport && cfg.studioBinding) {
            if (s.studioImport.wikiId !== cfg.studioBinding.wikiId || s.studioImport.home !== cfg.studioBinding.home) fail("invalid_import_grant")
          }
        })
        MiniADiscovery.validateProfile(cfg, JSON.parse(JSON.stringify(candidate)))
      }
      var content = JSON.stringify(candidate, null, 2) + "\n"
      if (new java.lang.String(content).getBytes("UTF-8").length > MAX_BYTES) fail("scope_denied")
      var changes = Object.keys(Object.assign({}, current, candidate)).filter(k =>
        !active || JSON.stringify(current[k]) !== JSON.stringify(candidate[k]))
      var last = latest(files.store, saving)
      var comparison = changes.map(k => ({ field: k, before: active ? current[k] : __, after: candidate[k] }))
      if (saving) {
        ;[directory(), files.store].forEach(function(p) {
          var f = new java.io.File(p)
          if (!f.exists()) {
            var permissions = java.nio.file.attribute.PosixFilePermissions
            java.nio.file.Files.createDirectories(f.toPath(), permissions.asFileAttribute(permissions.fromString("rwx------")))
          }
          if (!f.isDirectory()) fail("directory_required")
        })
        if (active) replace(files.previous, io.readFileString(files.file))
        var audit = io.fileExists(files.audit) ? io.readFileString(files.audit).split("\n").slice(-99) : []
        audit.push(JSON.stringify({ at: now(), action: request.action, from: revision, to: sha256(content) }))
        replace(files.audit, audit.join("\n"))
        replace(files.file, content)
        revision = sha256(content)
      }
      var catalogIds
      if (request.action === "get" && cfg.studioBinding && !scope) catalogIds = MiniADiscovery.catalogIds(current, access)
      return { catalogIds: catalogIds, active: active || saving, revision: revision, rollback: io.fileExists(files.previous),
        binding: cfg.studioBinding, last: last, profile: candidate, changes: changes, comparison: comparison, content: request.format === "yaml" ? af.toYAML(candidate) : content }
    } finally {
      if (lock) lock.release()
    }
  }

  return {
    directory: directory, registerDir: registerDir, managed: managed, resolve: resolve, manage: manage,
    suggest: suggest,
    register: register,
    configured: configured,
    path: path,
    source: source,
    exportTo: exportTo,
    read: read,
    formatOf: formatOf,
    sample: sample,
    write: write,
    commands: commands
  }
})()
