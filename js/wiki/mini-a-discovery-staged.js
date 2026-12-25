// An approval identifies extracted bytes inside one sealed Studio upload.
var MiniADiscoveryStaged = (function() {
  var defaults = { maxFiles: 50, maxFileBytes: 8388608, maxTotalBytes: 33554432, maxExtractedBytes: 4194304 }
  var image = /\.(png|jpe?g)$/i

  // Keep filesystem and parser errors out of externally visible responses.
  function check(ok, code) {
    if (!ok) throw { discoveryCode: code || "invalid_staged_source" }
  }

  // Resolve the actual Studio registration even for a standalone CLI run.
  function binding(cfg, grant) {
    if (typeof WikiStudioRegistry === "undefined") loadLib(__miniAPath("js/studio/wiki-studio-registry.js"))
    var home = grant.home
    check(isString(home) && home.startsWith("/") && WikiStudio.canonical(home) === home &&
      !WikiStudio.inside(home, cfg.root) && !WikiStudio.inside(cfg.root, home))
    var access = new MiniAFileAccess(cfg.fileallow)
    check(access.allows(home + "/registry.json"), "scope_denied")
    if (cfg.studioBinding) check(home === cfg.studioBinding.home && grant.wikiId === cfg.studioBinding.wikiId, "scope_denied")
    var registry = new WikiStudioRegistry({ home: home })
    var wiki = registry.verify(registry.get(grant.wikiId))
    check(wiki.root === cfg.root, "scope_denied")
    var records = home + "/sources/records/" + wiki.id
    check(access.allows(records), "scope_denied")
    return { home: home, wikiId: wiki.id, records: records, access: access }
  }

  // Both active and superseded revisions require a live, owned registration.
  function locate(ctx, grant) {
    var recordPath = ctx.records + "/" + WikiStudio.name(grant.sourceId) + ".json"
    check(ctx.access.allows(recordPath) && isString(grant.revision) && /^[a-f0-9-]{36}$/.test(grant.revision))
    var record = WikiStudio.json(recordPath)
    check(record && record.id === grant.sourceId && record.wikiId === ctx.wikiId &&
      (record.revision === grant.revision || (record.lineage || []).includes(grant.revision)), "staged_revision_unavailable")
    var dir = ctx.home + "/sources/uploads/" + grant.revision
    check(ctx.access.allows(dir + "/sealed.json"), "scope_denied")
    var seal = WikiStudio.json(dir + "/sealed.json")
    check(seal && seal.sourceId === record.id && seal.wikiId === record.wikiId &&
      seal.checksum === grant.inventory, "staged_revision_changed")
    return { dir: dir, record: record, recordPath: recordPath }
  }

  // Check real paths and hashes before conversion and again before releasing evidence.
  function verify(ctx, root, entry) {
    var path = root + "/" + WikiStudio.pagePath(entry.path, false)
    check(ctx.access.allows(path), "scope_denied")
    WikiStudio.noLinks(path)
    var file = new java.io.File(path)
    check(file.isFile() && file.length() === entry.size && WikiStudio.hashFile(path) === entry.hash, "staged_file_changed")
    return path
  }

  // A prepared selection is immutable. A new source revision needs a fresh selection.
  function snapshot(cfg, grant, verifyBytes) {
    var ctx = binding(cfg, grant)
    var location = locate(ctx, grant)
    check(!location.record.adhoc && /^[a-f0-9]{64}$/.test(grant.digest))
    var file = location.dir + "/discovery/" + grant.digest + ".json"
    check(ctx.access.allows(file), "scope_denied")
    var data = MiniADiscoveryAcquisition.bytes(file, 29360128)
    check(sha256(data) === grant.digest, "staged_evidence_changed")
    var saved = JSON.parse(String(new java.lang.String(data, "UTF-8")))
    check(saved.privateOnly === grant.privateOnly && (!saved.privateOnly || cfg.discoveryOwner === true), "scope_denied")
    check(saved.scope === MiniADiscoveryExploration.authorizationScope(cfg), "scope_denied")
    check(saved.version === 1 && saved.revision === grant.revision && saved.inventory === grant.inventory &&
      ["files", "expanded"].includes(saved.folder))
    if (verifyBytes) saved.files.forEach(entry => verify(ctx, location.dir + "/" + saved.folder, entry))
    saved.current = location.record.revision
    return saved
  }

  // Apply the same path rules before transfer and again when granting evidence.
  function matchesSelection(path, selection) {
    var matches = p => path === p || path.startsWith(p.replace(/\/$/, "") + "/")
    if (path.endsWith("/")) {
      var dir = path.slice(0, -1)
      if (selection.exclude?.some(p => matches(p) || p === dir)) return false
      return !selection.include?.length || selection.include.some(p => matches(p) || p.startsWith(path) || p === dir)
    }
    return (!selection.include?.length || selection.include.some(matches)) &&
      !selection.exclude?.some(matches) &&
      (!selection.formats?.length || selection.formats.includes(path.split(".").pop().toLowerCase()))
  }

  // An operator may lower each ceiling independently.
  function select(record, selection) {
    var limits = {}
    Object.keys(defaults).forEach(function(key) {
      var n = isDef(selection[key]) ? selection[key] : defaults[key]
      check(isNumber(n) && Number.isInteger(n) && n > 0 && n <= (key === "maxFileBytes" ? defaults.maxTotalBytes : defaults[key]), "invalid_limit")
      limits[key] = n
    })
    var include = isDef(selection.include) ? selection.include : []
    var exclude = isDef(selection.exclude) ? selection.exclude : []
    var formats = isDef(selection.formats) ? selection.formats : []
    ;[include, exclude, formats].forEach(list => check(isArray(list) && list.length <= 512 &&
      list.every(s => isString(s) && s.length > 0 && s.length <= 512)))
    var parts = isDef(selection.officeParts) ? selection.officeParts : {}
    check(isMap(parts) && Object.keys(parts).every(path => __miniAIsOfficeDocument(path) &&
      Object.prototype.hasOwnProperty.call(record.files, path) && isArray(parts[path]) && parts[path].length > 0 && parts[path].length <= 4096 &&
      parts[path].every(n => Number.isInteger(n) && n > 0)), "invalid_selection")
    var result = { files: [], excluded: 0, deferred: [], bytes: 0, limits: limits }
    var reader = new MiniAIngest({ ingestexcluderegex: record.excludeRegex || [] }, function() {})
    var images = 0
    var calls = isDef(selection.visionCalls) ? selection.visionCalls : 0
    check(Number.isInteger(calls) && calls >= 0 && calls <= 8, "invalid_limit")
    Object.keys(record.files).sort().forEach(function(path) {
      var item = record.files[path]
      if (!__miniASourceFile(path, true) || /(^|\/)(\.|AGENTS\.md$)/i.test(path) || reader._shouldSkipPath(path, true) ||
          !matchesSelection(path, selection)) {
        result.excluded++
        return
      }
      var reason
      if (item.size > (__miniAIsOfficeDocument(path) ? limits.maxFileBytes : Math.min(defaults.maxFileBytes, limits.maxFileBytes)) || result.bytes + item.size > limits.maxTotalBytes) reason = "byte_limit"
      else if (result.files.length >= limits.maxFiles) reason = "file_limit"
      else if (image.test(path) && images >= calls) reason = "vision_limit"
      if (reason) {
        result.deferred.push({ path: path, reason: reason })
        return
      }
      if (image.test(path)) images++
      result.bytes += item.size
      result.files.push({ path: path, hash: item.hash, size: item.size })
    })
    result.visionCalls = images
    if (images) {
      var config = reader._imageModelConfig().config
      check(config.type && config.model, "vision_model_required")
      // Show the destination without URL credentials, path or query parameters.
      var label = config.type + "/" + config.model
      var endpoint = config.url || config.baseURL || config.baseUrl || config.endpoint
      if (isString(endpoint) && endpoint.length) {
        var url = new java.net.URI(endpoint)
        check(url.getHost() !== null, "vision_model_required")
        label += " at " + url.getHost() + (url.getPort() < 0 ? "" : ":" + url.getPort())
      }
      result.vision = { label: label, recipient: sha256(JSON.stringify(reader._publicImageSettings(config))) }
    }
    return result
  }

  // Keep the public locator, leaving credentials and signed query strings behind.
  function origin(record) {
    var value = { type: record.type, stagedAt: record.createdAt, git: record.git }
    if (record.remote) {
      var spec = record.remote.spec
      value.bucket = spec.bucket
      value.mount = spec.mount
      value.prefix = spec.prefix
    } else if (record.type === "mcp" && isMap(record.origin)) {
      value.connection = record.origin.connection
      value.tool = record.origin.tool
      value.fields = record.origin.selection
    } else if (record.type === "web" && isString(record.origin)) {
      value.url = record.origin.split(/[?#]/)[0]
    } else if (record.type === "youtube") {
      value.url = record.origin
    }
    return value
  }

  // Use ingestion's verified part inventory and preserve the parser's native labels.
  function office(reader, src, file, selected, maximum) {
    loadLib(__miniAPath("js/wiki/mini-a-office-parts.js"))
    var stage = reader._officeStage(src, defaults.maxTotalBytes, false)
    check(stage.hash === file.hash && selected.every(n => n <= stage.parts.length), "invalid_selection")
    var wanted = new Set(selected)
    var text = ""
    var used = 0
    file.parts = []
    stage.parts.forEach(function(part) {
      if (wanted.size && !wanted.has(part.ordinal)) return
      check(!java.nio.file.Files.isSymbolicLink(part.path), "staged_file_changed")
      var path = WikiStudio.canonical(String(part.path))
      var data = MiniADiscoveryAcquisition.bytes(path, 65536)
      var body = String(new java.lang.String(data, "UTF-8"))
      check(sha256(body) === part.hash, "staged_file_changed")
      var label = part.label.replace(/[\r\n]/g, " ").slice(0, 500)
      var block = "# " + label + "\n\n" + body + "\n"
      used += WikiStudio.bytes(block).length
      check(used <= maximum && file.parts.length < 4096, "extracted_limit")
      file.parts.push({ ordinal: part.ordinal, label: label, hash: part.hash, start: text.length, end: text.length + block.length })
      text += block
    })
    check(file.parts.length && stage.verify() === file.hash, "staged_file_changed")
    return text
  }

  // Only an explicit preparation may call vision. Page reads consume cached text.
  function prepare(ctx, location, plan, options) {
    var record = location.record
    var root = record.staging
    check(root === location.dir + "/files" || root === location.dir + "/expanded")
    var reader = new MiniAIngest({ fileallow: [root], ingestmaxfilekb: 8192 }, function() {})
    var selected = new Map(plan.files.map(file => [file.path, file]))
    var used = 0
    var prior = new Map()
    if (options.previous) {
      grants(options.previous)
      var old = options.previous
      check(old.home === ctx.home && old.wikiId === ctx.wikiId && old.sourceId === record.id)
      var previous = snapshot(options.cfg, old, false)
      previous.files.forEach(file => prior.set(file.path, file))
    }
    var delta = { added: [], changed: [], reused: [], removed: [] }
    prior.forEach(function(file, path) {
      if (!selected.has(path)) delta.removed.push(path)
    })
    // Check the whole selection before any model call. Run vision last.
    plan.files.forEach(file => verify(ctx, root, file))
    var ordered = plan.files.slice().sort((a, b) => Number(image.test(a.path)) - Number(image.test(b.path)))
    ordered.forEach(function(file) {
      var path = verify(ctx, root, file)
      var src = { path: path, rel: file.path, root: root }
      src.readInclude = function(name) {
        check(selected.has(name), "include_outside_selection")
        return io.readFileString(verify(ctx, root, selected.get(name)))
      }
      var earlier = prior.get(file.path)
      var selection = options.officeParts && options.officeParts[file.path]
      if (__miniAIsOfficeDocument(file.path) && (selection || file.size > defaults.maxFileBytes || options.structuredOffice === true)) {
        var requested = selection && Array.from(new Set(selection)).sort((a, b) => a - b)
        if (earlier?.parts && earlier.hash === file.hash &&
            JSON.stringify(requested) === JSON.stringify(earlier.selectedParts) &&
            (requested || earlier.allParts)) {
          file.text = earlier.text
          file.parts = earlier.parts
          delta.reused.push(file.path)
        } else {
          file.text = office(reader, src, file, selection || [], plan.limits.maxExtractedBytes - used)
          delta[earlier ? "changed" : "added"].push(file.path)
        }
        if (requested) file.selectedParts = requested
        else file.allParts = true
      } else if (earlier && !earlier.parts && earlier.hash === file.hash && !/\.csv$/i.test(file.path) && !image.test(file.path) && !earlier.dependencies) {
        file.text = earlier.text
        delta.reused.push(file.path)
      } else {
        if (image.test(file.path)) {
          var model = reader._imageModelConfig()
          check(plan.vision.recipient === options.recipient &&
            sha256(JSON.stringify(reader._publicImageSettings(model.config))) === options.recipient, "vision_consent_required")
          reader._extractImage = function(source, request) {
            request.rawBytes = MiniADiscoveryAcquisition.bytes(path, plan.limits.maxFileBytes)
            check(sha256(request.rawBytes) === file.hash, "staged_file_changed")
            // A retry after a later file fails reuses this exact image and recipient.
            var identity = sha256(JSON.stringify([file.hash, options.recipient, request.prompt, request.detail, request.mediaType]))
            var cache = location.dir + "/discovery/image-" + identity + ".json"
            check(ctx.access.allows(cache), "scope_denied")
            var stored = WikiStudio.json(cache)
            if (stored && stored.identity === identity && isString(stored.answer) &&
                sha256(stored.answer) === stored.hash) return stored.answer
            var answer = reader._describeImage(request, model)
            check(isString(answer) && answer.trim() && answer.length <= 1048576, "staged_extraction_failed")
            WikiStudio.atomic(cache, { identity: identity, answer: answer, hash: sha256(answer) })
            return answer
          }
          file.vision = plan.vision
        }
        try {
          file.text = reader._readSource(src)
        } catch (error) {
          check(false, error.discoveryCode || "staged_extraction_failed")
        }
        if (src.asciidoc) file.dependencies = src.asciidoc
        delta[earlier ? "changed" : "added"].push(file.path)
      }
      check(isString(file.text) && !!file.text.trim(), "staged_extraction_failed")
      used += new java.lang.String(file.text).getBytes("UTF-8").length
      check(used <= plan.limits.maxExtractedBytes, "extracted_limit")
      file.extraction = sha256(file.text)
    })
    plan.files.forEach(file => verify(ctx, root, file))
    var saved = { version: 1, privateOnly: options.privateOnly || __, scope: MiniADiscoveryExploration.authorizationScope(options.cfg), revision: record.revision, inventory: record.inventoryChecksum,
      origin: origin(record), captions: record.captions, folder: root.split("/").pop(), files: plan.files }
    var digest = sha256(JSON.stringify(saved, null, 2))
    var dest = location.dir + "/discovery/" + digest + ".json"
    check(ctx.access.allows(dest), "scope_denied")
    check(new java.lang.String(JSON.stringify(saved, null, 2)).getBytes("UTF-8").length <= 29360128, "extracted_limit")
    WikiStudio.atomic(dest, saved)
    if (record.adhoc) {
      delete record.adhoc
      WikiStudio.atomic(location.recordPath, record)
    }
    var grant = { home: ctx.home, wikiId: ctx.wikiId, sourceId: record.id,
      revision: record.revision, inventory: record.inventoryChecksum, digest: digest }
    if (options.privateOnly) grant.privateOnly = true
    // A repeat preparation can also revoke access to earlier selections.
    if (options.retainPrevious === true && options.previous) {
      if (options.previous.digest === digest) grant = options.previous
      else grant.previous = options.previous
      grants(grant)
    }
    return { stagedSource: grant, delta: delta, extractedBytes: used, count: plan.files.length }
  }

  // A refresh may retain explicitly approved snapshots of this same registration.
  function grants(grant) {
    var result = []
    var current = grant
    while (current) {
      check(result.length < 9 && isMap(current) && current.home === grant.home &&
        current.wikiId === grant.wikiId && current.sourceId === grant.sourceId &&
        Object.keys(current).every(k => ["home", "wikiId", "sourceId", "revision", "inventory", "digest", "previous", "privateOnly"].includes(k)) &&
        isString(current.digest) && /^[a-f0-9]{64}$/.test(current.digest), "invalid_staged_source")
      result.push(current)
      current = current.previous
    }
    return result
  }

  // Accept a completed checkpoint only if substituting explicitly retained grants
  // reconstructs its entire original policy, including all model and MCP permissions.
  function retained(policy, state) {
    if (state.status !== "completed" || !state.stagedDigests || state.reservation || state.uncertain) return false
    var prior = Object.assign({}, policy)
    delete prior.fingerprint
    var changed = false
    prior.sources = policy.sources.map(function(source) {
      if (!source.stagedSource) return source
      var dig = state.stagedDigests[source.id]
      var match = grants(source.stagedSource).find(item => item.digest === dig)
      if (!match || match === source.stagedSource) return source
      changed = true
      return Object.assign({}, source, { stagedSource: match })
    })
    return changed && sha256(JSON.stringify(prior)) === state.scope
  }

  // Store opaque IDs in checkpoints. Physical locations remain in the profile.
  function digests(policy) {
    var result = Object.create(null)
    policy.sources.forEach(function(source) {
      if (source.stagedSource) result[source.id] = source.stagedSource.digest
    })
    if (Object.keys(result).length) return result
  }

  // Shared admin interface for Studio, WikiMan and local automation.
  function manage(cfg, request) {
    check(cfg.access === "rw" && (!cfg.discoveryAuthorization || cfg.studioBinding), "scope_denied")
    var options = request.selection || {}
    check(isMap(options) && Object.keys(options).every(k => ["home", "wikiId", "sourceId", "revision", "inventory",
      "include", "exclude", "formats", "privateOnly", "officeParts", "structuredOffice", "visionCalls", "recipient", "previous", "keep", "retainPrevious"].includes(k) ||
      Object.prototype.hasOwnProperty.call(defaults, k)), "invalid_selection")
    if (isDef(options.privateOnly)) check(options.privateOnly === true && cfg.discoveryOwner === true, "scope_denied")
    if (isDef(options.structuredOffice)) check(isBoolean(options.structuredOffice), "invalid_selection")
    var ctx = binding(cfg, cfg.studioBinding || options)
    if (!options.sourceId) {
      if (!io.fileExists(ctx.records)) return { sources: [] }
      var sources = []
      io.listFiles(ctx.records).files.forEach(function(item) {
        if (!/^[a-z0-9][a-z0-9_-]{0,63}\.json$/.test(item.filename)) return
        var path = ctx.records + "/" + item.filename
        if (!ctx.access.allows(path)) return
        var r = WikiStudio.json(path)
        if (r && r.wikiId === ctx.wikiId && item.filename === r.id + ".json") {
          sources.push({ sourceId: r.id, name: r.name, revision: r.revision, inventory: r.inventoryChecksum, adhoc: !!r.adhoc })
        }
      })
      return { sources: sources }
    }
    if (typeof MiniAIngest === "undefined") {
      global.__mini_a_ingest_lib_mode = true
      loadLib(__miniAPath("js/wiki/mini-a-ingest.js"))
    }
    return WikiStudio.sourceLock(ctx.home, ctx.wikiId, options.sourceId, function() {
      var location = locate(ctx, options)
      var record = location.record
      check(record.revision === options.revision && record.inventoryChecksum === options.inventory && WikiStudio.fingerprint(record.files) === options.inventory, "staged_revision_changed")
      var plan = select(record, options)
      if (request.action === "stagePreview") {
        // Expose bounded native locators before a user authorizes a part selection.
        var remaining = 4096
        plan.files.forEach(function(file) {
          if (!__miniAIsOfficeDocument(file.path) ||
              !(options.structuredOffice || options.officeParts?.[file.path] || file.size > defaults.maxFileBytes)) return
          check(record.staging === location.dir + "/files" || record.staging === location.dir + "/expanded")
          var reader = new MiniAIngest({ fileallow: [record.staging] }, function() {})
          loadLib(__miniAPath("js/wiki/mini-a-office-parts.js"))
          var path = verify(ctx, record.staging, file)
          var stage = reader._officeStage({ path: path, rel: file.path }, defaults.maxTotalBytes, false)
          check(stage.hash === file.hash, "staged_file_changed")
          file.partCount = stage.parts.length
          file.parts = stage.parts.slice(0, Math.min(256, remaining)).map(p => [p.ordinal, p.label.slice(0, 120)])
          remaining -= file.parts.length
        })
        return plan
      }
      check(request.action === "stagePrepare" && request.confirm === true && plan.files.length &&
        (!record.adhoc || options.keep === true), "confirmation_required")
      return prepare(ctx, location, plan, Object.assign({}, options, { cfg: cfg }))
    })
  }


  // A staged grant never supplies a tool, a destination or a filesystem selector.
  function validate(cfg, policy, source, draft) {
    var grant = source.stagedSource
    var release = policy.audience === "public" ? "publicRelease" : "ownerRelease"
    check(!policy.publish && !policy.enrichment && source[release] === true &&
      source.inventory === true && Object.keys(source).every(k => ["id", "domain", "inventory", release, "stagedSource"].includes(k)))
    check(isMap(grant))
    var ctx = binding(cfg, grant)
    // Verify the actual evidence before activating a draft, including rollback.
    grants(grant).forEach(function(item) {
      check(!item.privateOnly || release === "ownerRelease", "scope_denied")
      if (draft) snapshot(cfg, item, true)
      else locate(ctx, item)
    })
  }

  // Share the file identity between scheduling, reuse and citation verification.
  function fileRevision(id, sourceId, file) {
    var identity = [id, sourceId, file.path, file.hash, file.extraction, file.dependencies]
    if (file.parts) identity.push(file.parts)
    return sha256(JSON.stringify(identity))
  }

  // The local queue uses one independent key per file, including identical copies.
  function inventory(cfg, source, plan, summary) {
    var saved = snapshot(cfg, source.stagedSource, true)
    summary.revision = saved.revision
    summary.currentRevision = saved.current
    summary.files = saved.files.map(f => ({ path: f.path, size: f.size }))
    summary.inspected = summary.eligible = summary.pages = saved.files.length
    plan.inspected += saved.files.length
    plan.pages += saved.files.length
    saved.files.forEach(function(file) {
      var revision = fileRevision(source.id, source.stagedSource.sourceId, file)
      var name = "file-" + sha256(file.path).slice(0, 24)
      plan.tasks.push({ source: source, staged: file, origin: saved.origin, captions: saved.captions, revision: revision,
        page: { path: file.path, revision: revision, passageIds: [] },
        rule: { name: name, predicate: "documentation", kind: "metadata" } })
    })
  }

  // Every citation carries its own immutable file and passage identity.
  function passage(task, start, end, number, last, heading) {
    var source = task.source
    var file = task.staged
    var grant = source.stagedSource
    var raw = file.text
    var excerpt = raw.slice(start, end)
    var hash = sha256(excerpt)
    var id = sha256(JSON.stringify([task.revision, start, end, hash]))
    var origin = Object.assign({}, task.origin)
    if (file.dependencies) origin.dependencies = Object.keys(file.dependencies).map(path => ({ path: path, hash: file.dependencies[path] }))
    if (task.captions) {
      origin.video = task.captions.video
      origin.language = task.captions.language
      var position = Math.max(0, number - task.captions.firstLine)
      if (last >= task.captions.firstLine) origin.startMs = task.captions.timings[position]
    }
    return { source: source.id, domain: source.domain, revision: task.revision, tool: task.rule.name,
      title: file.path, line: number, observed: now(), excerpt: excerpt, request: task.revision, charStart: start,
      staged: { sourceId: grant.sourceId, origin: origin, digest: grant.digest, revision: grant.revision, path: file.path, fileHash: file.hash,
        extractionHash: file.extraction, passageId: id, textHash: hash, start: start, end: end,
        line: number, lastLine: last, heading: heading, parts: partRefs(file, start, end), vision: file.vision?.label,
        kind: file.vision ? "description" : file.hash === file.extraction ? "lines" : "extracted" } }
  }

  // Keep the part numbers and labels attached to the exact quoted range.
  function partRefs(file, start, end) {
    if (file.parts) return file.parts.filter(p => p.start < end && p.end > start)
  }

  // Count lines without allocating an array per newline in a large document.
  function lineAt(text, position) {
    var line = 1
    for (var i = text.indexOf("\n"); i >= 0 && i < position; i = text.indexOf("\n", i + 1)) line++
    return line
  }

  // Numeric file IDs refer only to this run's approved inventory.
  function browse(tasks, read, deadline) {
    var files = tasks.filter(t => t.staged)
    var search = read.op === "searchFiles"
    check(Object.keys(read).every(k => ["op", "file", "start", "pattern"].includes(k)) &&
      (search || ["listFiles", "outline", "readPassage", "readAround", "listParts"].includes(read.op)), "invalid_decision")
    var start = isDef(read.start) ? read.start : 0
    check(Number.isInteger(start) && start >= 0 && start <= defaults.maxExtractedBytes, "invalid_decision")
    if (read.op === "listFiles") return { listing: files.slice(start, start + 8).map((t, i) =>
      [start + i, t.source.id, t.staged.path, t.staged.text.length]) }
    if (search) check(isString(read.pattern) && read.pattern.trim().length && read.pattern.length <= 128, "invalid_decision")
    if (!search || isDef(read.file)) check(Number.isInteger(read.file) && read.file >= 0 && read.file < files.length, "invalid_decision")
    for (var id = 0; id < files.length; id++) {
      if (isDef(read.file) && read.file !== id) continue
      check(now() < deadline, "deadline")
      var task = files[id]
      var file = task.staged
      var text = file.text
      if (read.op === "listParts") return { listing: (file.parts || []).slice(start, start + 8).map(p => [p.ordinal, p.label, p.start]) }
      if (read.op === "outline") {
        var headers = []
        var re = /^#{1,6}[ \t]+([^\r\n]{1,120})/gm
        re.lastIndex = start
        var match
        while (headers.length < 8 && (match = re.exec(text))) headers.push([match.index, match[1]])
        return { listing: headers }
      }
      var at = start
      if (search) {
        var pattern = java.util.regex.Pattern
        var matcher = pattern.compile(read.pattern, pattern.LITERAL | pattern.CASE_INSENSITIVE | pattern.UNICODE_CASE).matcher(text)
        if (start >= text.length || !matcher.find(start)) continue
        at = Number(matcher.start())
      }
      if (at >= text.length) continue
      var left = search || read.op === "readAround" ? Math.max(0, at - 320) : at
      if (/[\uDC00-\uDFFF]/.test(text.charAt(left))) left--
      var right = Math.min(left + 800, text.length)
      if (/[\uD800-\uDBFF]/.test(text.charAt(right - 1))) right--
      if (right <= left) continue
      return { passages: [passage(task, left, right, lineAt(text, left), lineAt(text, right - 1))],
        listing: [[id, file.path, left, right, at]] }
    }
    return { gap: "No match in the selected files at this position." }
  }

  // Reconstruct visibility without materializing the prefix or retaining model samples.
  // This path is restricted to incremental, deterministic, non-publishing scans.
  function advance(task, deadline, add) {
    var text = task.staged.text
    var start = task.resumeOffset
    var windows = task.coverageWindows || 1
    check(Number.isInteger(start) && start > 0 && start < text.length &&
      Number.isInteger(windows) && windows > 0 && windows <= 12, "invalid_offset")
    var stop = Math.min(start + windows * 32 * 800, text.length)
    if (/[\uD800-\uDBFF]/.test(text.charAt(stop - 1))) stop--
    var state = {}
    var line = 1
    var offset = 0
    var headings = 0
    var statements = 0
    var heading
    while (offset < stop) {
      if (line % 256 === 1) check(now() < deadline, "deadline")
      var end = text.indexOf("\n", offset)
      if (end < 0) end = text.length
      if (end > stop) {
        // Retry a split line intact. A line longer than a full window cannot be a claim.
        if (offset > start) stop = offset
        break
      }
      var value = text.slice(offset, end).replace(/\r$/, "")
      if (MiniADiscoveryAcquisition.visibleLine(state, value, line)) {
        var title = /^#{1,6}\s+(.{1,96})$/.exec(value)
        if (title) heading = title[1]
        if (offset >= start && value.length <= 800) {
          var claim = !task.staged.vision && MiniADiscoveryAcquisition.statement(value)
          if (title && ++headings > Math.min(96, 16 * windows) || claim && ++statements > 100) {
            stop = offset
            break
          }
          if (title || claim) {
            var ref = passage(task, offset, offset + value.length, line, line, heading)
            if (title) add(ref, task.rule.name, "covers", "term-" + sha256(heading).slice(0, 24), heading)
            else add(ref, claim.subject, claim.predicate, claim.object)
          }
        }
      }
      offset = end + 1
      line++
    }
    check(stop > start, "invalid_offset")
    task.nextOffset = stop
    task.truncated = stop < text.length
  }

  // Use extracted coordinates for conversions, never invent a PDF page or sheet number.
  function read(task, deadline) {
    var file = task.staged
    var source = task.source
    var rows = []
    if (task.resumeOffset) {
      advance(task, deadline, add)
      return finish()
    }
    // Bound the initial read before allocating line and sample arrays.
    var raw = file.text.slice(0, 32 * 800)
    var lines = raw.split("\n")
    var incomplete = raw.length < file.text.length && file.text.charAt(raw.length) !== "\n"
    var eligible = new Set()
    var choices = MiniADiscoveryAcquisition.reviewLines(new java.lang.String(raw).getBytes("UTF-8"), eligible).choices
    var heading
    var headingCount = 0
    var headings = []
    var offset = 0
    var line = 1
    var starts = [0]
    lines.forEach(function(value) { starts.push(starts[starts.length - 1] + value.length + 1) })
    var next = choices.length > 100 ? starts[choices[100].line - 1] : raw.length
    task.samples = []

    function sample(start, end, number, last) {
      return passage(task, start, end, number, last, headings[number])
    }

    // Keep unreviewed content tentative, including explicit-looking examples.
    function add(ref, subject, predicate, object, label) {
      rows.push(Object.assign({}, ref, { id: sha256(JSON.stringify([source.id, ref.staged.passageId, subject, predicate, object])),
        subject: subject, predicate: predicate, object: object, objectLabel: label,
        lineage: task.rule.name, method: "structure", kind: "inferred", confidence: 0.6, support: "candidate" }))
    }
    while (offset < raw.length && task.samples.length < 32) {
      check(now() < deadline, "deadline")
      var end = Math.min(raw.length, offset + 800)
      var newline = raw.lastIndexOf("\n", end - 1)
      if (end < raw.length && newline > offset) end = newline + 1
      if (/[\uD800-\uDBFF]/.test(raw.charAt(end - 1))) end--
      if (end <= offset) break
      var first = line
      while (line < lines.length && starts[line] < end) line++
      for (var i = first; i <= line; i++) {
        var match = /^#{1,6}\s+(.{1,96})$/.exec(lines[i - 1].replace(/\r$/, ""))
        if (!eligible.has(i) || (incomplete && i === lines.length)) match = null
        if (match && starts[i - 1] >= offset && starts[i] - 1 <= end) {
          heading = match[1]
          headings[i] = heading
          if (++headingCount > 16) {
            next = Math.min(next, starts[i - 1])
            continue
          }
          if (starts[i - 1] >= next) continue
          var ref = sample(starts[i - 1], starts[i] - 1, i, i)
          add(ref, task.rule.name, "covers", "term-" + sha256(heading).slice(0, 24), heading)
        } else {
          headings[i] = heading
        }
      }
      task.samples.push(sample(offset, end, first, line))
      offset = end
      if (starts[line] === end) line++
    }
    task.page.passageIds = task.samples.map(s => s.staged.passageId)
    next = Math.min(next, offset)
    // Retry an incomplete final line unless it alone exceeds the read window.
    if (next < file.text.length && file.text.charAt(next - 1) !== "\n") {
      var boundary = raw.lastIndexOf("\n", next - 1) + 1
      if (boundary > 0) next = boundary
    }
    task.nextOffset = next
    task.truncated = next < file.text.length
    if (!file.vision) choices.slice(0, 100).forEach(function(choice) {
      var n = choice.line
      if ((incomplete && n === lines.length) || starts[n] - 1 > next || lines[n - 1].length > 800) return
      var claim = choice.claim
      add(sample(starts[n - 1], starts[n] - 1, n, n), claim.subject, claim.predicate, claim.object)
    })
    return finish()

    // Backfill older checkpoints once. Only cite text inside the scanned prefix.
    function finish() {
      if (file.vision || !/rfc[0-9]+\.txt$/i.test(file.path)) return rows
      var complete = task.truncated ? file.text.lastIndexOf("\n", task.nextOffset - 1) + 1 : task.nextOffset
      var prefix = file.text.slice(0, complete)
      MiniADiscoveryAcquisition.rfcRows(prefix, file.path).forEach(function(row) {
        if (row.recognizedAt <= (task.rfcOffset || 0)) return
        var ref = passage(task, row.start, row.end, lineAt(prefix, row.start), lineAt(prefix, row.end - 1), row.context)
        var subject = MiniADiscoveryPolicy.identifier(row.subject) ? row.subject : "term-" + sha256(row.subject).slice(0, 24)
        var object = MiniADiscoveryPolicy.identifier(row.object) ? row.object : "term-" + sha256(row.object).slice(0, 24)
        add(ref, subject, row.predicate, object, row.object)
        rows[rows.length - 1].subjectLabel = row.subject
      })
      task.rfcOffset = complete
      return rows
    }
  }

  // Resolve only exact page associations after a later import of this revision.
  function pageLinks(cfg, policy, evidence, links) {
    var receipts = new Map()
    evidence.forEach(function(row) {
      ;[row, row.witness].forEach(function(ref) {
        if (!ref?.staged) return
        var cite = ref.staged
        var source = policy.sources.find(s => s.id === ref.source)
        var grant = grants(source.stagedSource).find(item => item.digest === cite.digest)
        var file = grant.home + "/sources/uploads/" + grant.revision + "/discovery-pages.json"
        var access = new MiniAFileAccess(cfg.fileallow)
        if (!access.allows(file)) return
        try {
          if (!receipts.has(file)) receipts.set(file, WikiStudio.json(file, {}))
          var entry = receipts.get(file)[sha256(cite.path)]
          if (!entry || !access.allows(cfg.root + "/" + entry.page)) return
          var path = WikiStudio.safeFile(cfg.root, WikiStudio.pagePath(entry.page), true)
          if (WikiStudio.hashFile(path) === entry.hash) links.push({ evidence: row.id, document: "doc:" + entry.page, job: entry.job })
        } catch (missing) {
          // A moved or edited page cannot invalidate the independent staged citation.
        }
      })
    })
  }

  // Recheck the approved selection, including dependencies and both sides of model claims.
  function verifyEvidence(cfg, policy, refs) {
    var checked = new Map()
    refs.forEach(function(ref) {
      if (!ref.staged) return
      var key = ref.source + "/" + ref.staged.digest
      if (!checked.has(key)) {
        var source = policy.sources.find(s => s.id === ref.source)
        check(source && source.stagedSource, "scope_denied")
        var grant = grants(source.stagedSource).find(item => item.digest === ref.staged.digest)
        check(grant, "scope_denied")
        var snapshotData = snapshot(cfg, grant, true)
        snapshotData.sourceId = grant.sourceId
        checked.set(key, snapshotData)
      }
      var saved = checked.get(key)
      var cite = ref.staged
      var file = saved.files.find(f => f.path === cite.path)
      if (file && !file.revisionId) file.revisionId = fileRevision(ref.source, saved.sourceId, file)
      // A repeated phrase at another offset must not validate a changed citation.
      check(file && saved.sourceId === cite.sourceId && saved.revision === cite.revision &&
        file.hash === cite.fileHash && file.extraction === cite.extractionHash &&
        Number.isInteger(cite.start) && Number.isInteger(cite.end) && cite.start >= 0 && cite.end <= file.text.length &&
        cite.end > cite.start && cite.end - cite.start <= 800 &&
        ref.revision === file.revisionId && JSON.stringify(cite.origin?.git) === JSON.stringify(saved.origin.git) &&
        cite.passageId === sha256(JSON.stringify([ref.revision, cite.start, cite.end, cite.textHash])) &&
        sha256(file.text.slice(cite.start, cite.end)) === cite.textHash &&
        (!isDef(ref.excerpt) || sha256(ref.excerpt) === cite.textHash), "staged_evidence_changed")
      check(JSON.stringify(cite.parts) === JSON.stringify(partRefs(file, cite.start, cite.end)), "staged_evidence_changed")
      if (!file.positions) file.positions = new Map()
      function line(position) {
        if (!file.positions.has(position)) file.positions.set(position, lineAt(file.text, position))
        return file.positions.get(position)
      }
      check(cite.line === line(cite.start) && cite.lastLine === line(cite.end - 1), "staged_evidence_changed")
    })
  }

  return { matchesSelection: matchesSelection, select: select, browse: browse, pageLinks: pageLinks, retained: retained, digests: digests, manage: manage, validate: validate, inventory: inventory, read: read, verifyEvidence: verifyEvidence }
})()
