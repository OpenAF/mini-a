// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/core/mini-a-common.js"))
loadLib(__miniAPath("js/studio/wiki-studio-common.js"))
loadLib(__miniAPath("js/studio/wiki-studio-outbound.js"))
loadLib(__miniAPath("js/wiki/mini-a-ingest-sources.js"))
loadLib(__miniAPath("js/wiki/mini-a-ingest-asciidoc.js"))
loadLib(__miniAPath("js/wiki/mini-a-source-links.js"))

// Allow common text snippets alongside documents in uploads and ZIP archives.
WikiStudio.isSourceFile = function(path) {
  return __miniASourceFile(path, true)
}

// Apply the same per-file policy to every snapshot and to worker revalidation.
WikiStudio.sourceByteLimit = function(config, path, allowZip) {
  if (allowZip && /\.zip$/i.test(path)) return 20971520
  if (__miniAIsOfficeDocument(path)) return config.maxOfficeSourceBytes || config.maxSourceBytes || 134217728
  return config.maxSourceBytes || 8388608
}

// Inventory source bytes before extraction, using their original paths.
WikiStudio.scanSource = function(config, root, metadataOnly, allowZip) {
  return WikiStudio.scan(root, true, metadataOnly, function(path) {
    return WikiStudio.sourceByteLimit(config, path, allowZip)
  }, config.maxBatchBytes || 268435456)
}

WikiStudioServer.prototype.streamUpload = function(req, input) {
  WikiStudio.authorize(req.role, "admin")
  var c = this.config, maxBatchBytes = c.maxBatchBytes || 268435456, id = req.headers["x-upload-id"], relative
  WikiStudio.assert(isString(id) && /^[a-f0-9-]{36}$/.test(id), 400, "invalid_upload", "Supply a UUID in X-Upload-ID")
  try { relative = decodeURIComponent(req.headers["x-upload-path"] || "") } catch(e) { WikiStudio.fail(400, "invalid_upload", "Invalid upload path") }
  WikiStudio.pagePath(relative, false)
  WikiStudio.assert(WikiStudio.isSourceFile(relative) || /\.zip$/i.test(relative), 415, "unsupported_file", "Upload a supported document, text snippet or ZIP archive")
  var dir = c.home + "/sources/uploads/" + id, self = this
  return WikiStudio.lock(c.home, "upload-" + id, function() {
    WikiStudio.assert(!io.fileExists(dir + "/sealed.json"), 409, "upload_sealed", "This upload revision is immutable")
    WikiStudio.privateDir(dir + "/files")
    var file = WikiStudio.safeFile(dir + "/files", relative, false)
    WikiStudio.assert(!io.fileExists(file), 409, "duplicate_upload", "Duplicate file path")
    var existing = WikiStudio.scanSource(c, dir + "/files", true, true)
    var total = Object.keys(existing).reduce(function(n,k) { return n + existing[k].size }, 0)
    var fileLimit = WikiStudio.sourceByteLimit(c, relative, true)
    WikiStudio.assert(!Object.keys(existing).some(function(p){return p.toLowerCase()===relative.toLowerCase()}),409,"duplicate_upload","Duplicate case-insensitive file path")
    WikiStudio.assert(Object.keys(existing).length < 2000, 413, "upload_count", "Upload file limit exceeded")
    var temp = dir + "/incoming-" + WikiStudio.id(), out = new java.io.FileOutputStream(temp), size = 0, n, buf = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192)
    try {
      while ((n = input.read(buf)) !== -1) {
        size += n
        WikiStudio.assert(size <= fileLimit, 413, "upload_limit", relative + " exceeds the " + fileLimit + " byte file limit")
        WikiStudio.assert(size <= maxBatchBytes - total, 413, "upload_limit", "Upload exceeds the " + maxBatchBytes + " byte batch limit")
        out.write(buf, 0, n)
      }
      out.getFD().sync(); out.close(); out = null
      WikiStudio.privateDir(String(new java.io.File(file).getParent()))
      java.nio.file.Files.move(WikiStudio.path(temp), WikiStudio.path(file), java.nio.file.StandardCopyOption.ATOMIC_MOVE)
      return { uploadId: id, path: relative, bytes: size, checksum: WikiStudio.hashFile(file) }
    } finally { input.close(); if (out) out.close(); new java.io.File(temp).delete() }
  })
}
// ZIP metadata is checked before any member is written. JDK ZipEntry does not
// expose Unix mode/encryption flags, so inspect the central directory as well.
WikiStudio.validateZip = function(file, config) {
  config = config || {}
  var maxBatchBytes = config.maxBatchBytes || 268435456
  WikiStudio.noLinks(file)
  var raf = new java.io.RandomAccessFile(file, "r"), size = Number(raf.length()), eocd = -1
  function u16() { return raf.readUnsignedByte() | raf.readUnsignedByte() << 8 }
  function u32() { return (u16() + u16() * 65536) >>> 0 }
  try {
    WikiStudio.assert(size <= 20971520 && size >= 22, 413, "zip_limit", "ZIP byte limit exceeded")
    for (var p = size - 22; p >= Math.max(0, size - 65557); p--) { raf.seek(p); if (u32() === 0x06054b50) { raf.seek(p + 20); if (p + 22 + u16() === size) { eocd = p; break } } }
    WikiStudio.assert(eocd >= 0, 400, "invalid_zip", "ZIP central directory missing")
    raf.seek(eocd + 4); var disk = u16(), cdDisk = u16(), countDisk = u16(), count = u16(), cdSize = u32(), start = u32()
    WikiStudio.assert(disk === 0 && cdDisk === 0 && countDisk === count && count <= 2000 && count > 0 && start + cdSize === eocd, 400, "invalid_zip", "Multipart, ZIP64 or oversized archives are unsupported")
    raf.seek(start)
    for (var i = 0; i < count; i++) {
      WikiStudio.assert(u32() === 0x02014b50, 400, "invalid_zip", "Invalid central directory")
      var made = u16(); u16(); var flags = u16(), method = u16(); raf.skipBytes(4); u32(); var compressed = u32(), expanded = u32(), nameLen = u16(), extra = u16(), comment = u16(), diskStart = u16(); u16(); var attrs = u32(); u32()
      var mode = (attrs >>> 16) & 0xf000
      WikiStudio.assert(!(flags & 1) && !(flags & 64) && diskStart === 0 && [0,8].indexOf(method) >= 0 && [0,0x8000,0x4000].indexOf(mode) >= 0 && expanded <= Math.max(1, compressed) * 100, 400, "unsafe_zip", "Encrypted, special, symlink or high-ratio ZIP entries are forbidden")
      raf.skipBytes(nameLen + extra + comment)
    }
    WikiStudio.assert(Number(raf.getFilePointer()) === start + cdSize, 400, "invalid_zip", "Invalid central directory bounds")
  } finally { raf.close() }
  var zip = new java.util.zip.ZipFile(file), names = {}, total = 0, entries = [], en = zip.entries()
  try {
    while (en.hasMoreElements()) {
      var entry = en.nextElement(), name = String(entry.getName()).replace(/\/$/, "")
      WikiStudio.pagePath(name, false)
      WikiStudio.assert(name.split("/").length <= 16 && !names[name.toLowerCase()], 400, "unsafe_zip", "Duplicate or deep ZIP path")
      names[name.toLowerCase()] = true
      WikiStudio.assert(entry.isDirectory() || WikiStudio.isSourceFile(name), 415, "unsupported_zip_file", "ZIP may contain supported documents and text snippets")
      total += Number(entry.getSize())
      WikiStudio.assert(total <= maxBatchBytes && entry.getSize() >= 0 && entry.getSize() <= WikiStudio.sourceByteLimit(config, name), 413, "zip_limit", "Uncompressed ZIP limit exceeded at " + name)
      entries.push(name)
    }
  } finally { zip.close() }
  return entries
}
WikiStudio.extractZip = function(file, destination, config) {
  config = config || {}
  var maxBatchBytes = config.maxBatchBytes || 268435456
  WikiStudio.validateZip(file, config)
  var zip = new java.util.zip.ZipFile(file), en = zip.entries(), total = 0
  WikiStudio.privateDir(destination)
  try {
    while (en.hasMoreElements()) {
      var entry = en.nextElement(), name = String(entry.getName()).replace(/\/$/, ""), path = WikiStudio.safeFile(destination, name, false)
      if (entry.isDirectory()) { WikiStudio.privateDir(path); continue }
      WikiStudio.privateDir(String(new java.io.File(path).getParent()))
      WikiStudio.assert(!io.fileExists(path), 400, "unsafe_zip", "ZIP member collision")
      var input = zip.getInputStream(entry), output = new java.io.FileOutputStream(path), digest = new java.util.zip.CRC32(), n, bytes = 0, buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192)
      try {
        var fileLimit = WikiStudio.sourceByteLimit(config, name)
        while ((n = input.read(buffer)) !== -1) {
          bytes += n
          total += n
          WikiStudio.assert(bytes <= fileLimit && total <= maxBatchBytes, 413, "zip_limit", "ZIP extraction limit exceeded at " + name)
          digest.update(buffer, 0, n)
          output.write(buffer, 0, n)
        }
        WikiStudio.assert(bytes === entry.getSize() && Number(digest.getValue()) === Number(entry.getCrc()), 400, "corrupt_zip", "ZIP member checksum mismatch")
        output.getFD().sync()
      } finally { output.close(); input.close() }
    }
  } finally { zip.close() }
}
WikiStudioServer.prototype.sourcePath = function(w, id) { return this.config.home + "/sources/records/" + WikiStudio.name(w.id) + "/" + WikiStudio.name(id) + ".json" }
WikiStudioServer.prototype.sourceGet = function(w, id) {
  var record = WikiStudio.json(this.sourcePath(w, id), null)
  WikiStudio.assert(record === null || isMap(record) && record.wikiId === w.id && record.id === id, 409, "foreign_source", "Source record ownership does not match its wiki and source ID")
  return record
}
WikiStudioServer.prototype.sourceList = function(w) {
  var self = this, dir = this.config.home + "/sources/records/" + WikiStudio.name(w.id)
  if (!io.fileExists(dir)) return []
  WikiStudio.noLinks(dir)
  return io.listFiles(dir).files.filter(function(f) { return f.isFile && /\.json$/.test(f.filename) }).map(function(f) { return self.sourceGet(w, f.filename.replace(/\.json$/, "")) }).sort(function(a,b) { return a.id.localeCompare(b.id) })
}
// Each record is atomically published, so interruption can restart this pass.
// Legacy filenames are not parsed: only the embedded owners identify a record.
WikiStudioServer.prototype.migrateSources = function() {
  var self = this, home = this.config.home, base = home + "/sources"
  return WikiStudio.lock(home, "source-migration", function() {
    WikiStudio.privateDir(base + "/records")
    var report = {version:1, checkedAt:WikiStudio.now(), migrated:0, retained:0, warnings:[]}
    io.listFiles(base).files.filter(function(f) { return f.isFile && /\.json$/.test(f.filename) }).sort(function(a,b) { return a.filename.localeCompare(b.filename) }).forEach(function(f) {
      var record
      try { record = WikiStudio.json(f.filepath); WikiStudio.name(record.wikiId); WikiStudio.name(record.id) }
      catch(e) { report.warnings.push({file:f.filename, code:"invalid_legacy_source", message:"Unreadable record or invalid embedded identifiers; registration was not reconstructed"}); return }
      WikiStudio.sourceLock(home, record.wikiId, record.id, function() {
        var owner = {id:record.wikiId}, existing = self.sourceGet(owner, record.id)
        if (existing) { report.retained++; return }
        WikiStudio.atomic(self.sourcePath(owner, record.id), record); report.migrated++
      })
      if (f.filename !== record.wikiId + "--" + record.id + ".json") report.warnings.push({file:f.filename, code:"legacy_name_mismatch", message:"Used embedded ownership; overwritten registrations cannot be recovered from filenames"})
    })
    // Seals identify missing registrations without guessing from ambiguous names.
    var uploads = base + "/uploads"
    if (io.fileExists(uploads)) io.listFiles(uploads).files.filter(function(f) { return f.isDirectory }).forEach(function(f) {
      var seal
      try { seal = WikiStudio.json(f.filepath + "/sealed.json", null); if (!seal) return; WikiStudio.name(seal.wikiId); WikiStudio.name(seal.sourceId) }
      catch(e) { report.warnings.push({upload:f.filename, code:"invalid_upload_owner"}); return }
      if (!self.sourceGet({id:seal.wikiId}, seal.sourceId)) report.warnings.push({wikiId:seal.wikiId, sourceId:seal.sourceId, upload:f.filename, code:"missing_source_registration", message:"Registration may have been overwritten in the legacy layout; restore a verified record or register a fresh upload"})
    })
    WikiStudio.atomic(base + "/records/migration-report.json", report)
    report.warnings.forEach(function(warning) { logWarn("Studio source migration: " + af.toSLON(warning)) })
    return report
  })
}
// Web clients may choose only exact HTTPS repositories configured by the operator.
WikiStudio.gitRepositories = function() {
  return WikiStudio.parseGitRepositories(getEnv("STUDIO_GIT_REPOSITORIES"))
}

// Validate the operator's JSON array. An unset value turns the feature off.
WikiStudio.parseGitRepositories = function(configured) {
  if (!configured) return []
  var repos
  try {
    repos = JSON.parse(configured)
  } catch (ignoreParse) {
    // Report malformed JSON with the same message as an invalid URL.
  }
  WikiStudio.assert(isArray(repos) && repos.every(url => isString(url) &&
    /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/[a-z0-9_./-]+$/i.test(url) && !url.includes("..")), 400, "invalid_repository", "STUDIO_GIT_REPOSITORIES must be a JSON array of HTTPS repository URLs. Correct it and restart Studio.")
  return repos
}

// Fetch one revision into a disposable bare repository. Never execute a checkout or follow submodules.
WikiStudio.gitSnapshot = function(config, body, skip) {
  var url = body.repository
  var ref = body.ref || "HEAD"
  var local = config.localGit === url && isString(url) && url.startsWith("/")
  WikiStudio.assert(local || WikiStudio.gitRepositories().includes(url), 403, "source_not_allowed", "Choose a configured repository")
  WikiStudio.assert(isString(ref) && /^[a-z0-9][a-z0-9_.\/-]{0,199}$/i.test(ref) && !ref.includes(".."), 400, "invalid_reference", "Choose a branch, tag or commit")
  var revision = WikiStudio.id()
  var dest = config.home + "/sources/uploads/" + revision + "/files"
  var temp = String(java.nio.file.Files.createTempDirectory("mini-a-git-"))
  var deadline = now() + 120000
  var maximum = config.maxBatchBytes || 268435456
  var output = new java.io.File(temp, "out")
  var files = java.nio.file.Files

  // Check the completed pack too, including a fetch faster than the polling interval.
  function checkPack() {
    var pack = new java.io.File(temp, "objects/pack").listFiles()
    if (pack) WikiStudio.assert(Array.from(pack).reduce((n, f) => n + Number(f.length()), 0) <= maximum,
      413, "source_limit", "Git pack exceeds the staging limit")
  }

  // Keep the environment independent of the server's credentials and Git settings.
  function git(args, limit) {
    var pb = new java.lang.ProcessBuilder(["git", "-c", "http.followRedirects=false", "-c", "gc.auto=0", "-c", "fetch.unpackLimit=1"].concat(args).map(value => String(value)))
    pb.directory(new java.io.File(temp))
    var env = pb.environment()
    env.clear()
    env.put("PATH", String(getEnv("PATH")))
    env.put("HOME", temp)
    env.put("GIT_CONFIG_NOSYSTEM", "1")
    env.put("GIT_TERMINAL_PROMPT", "0")
    env.put("GIT_ALLOW_PROTOCOL", local ? "file" : "https")
    pb.redirectOutput(output)
    pb.redirectError(java.lang.ProcessBuilder.Redirect.DISCARD)
    var proc = pb.start()
    try {
      while (!proc.waitFor(100, java.util.concurrent.TimeUnit.MILLISECONDS)) {
        WikiStudio.assert(now() < deadline && output.length() <= limit, 413, "source_limit", "Git transfer exceeded limits")
        checkPack()
      }
      if (args[0] === "fetch") checkPack()
      WikiStudio.assert(proc.exitValue() === 0 && output.length() <= limit && now() <= deadline,
        400, "git_failed", "Check the Git repository, reference and staging limits")
    } finally {
      if (proc.isAlive()) {
        proc.descendants().forEach(child => child.destroyForcibly())
        proc.destroyForcibly()
      }
    }
  }

  try {
    git(["init", "--bare", "--template=", "."], 4096)
    git(["fetch", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", url, ref], 4096)
    git(["rev-parse", "--verify", "FETCH_HEAD^{commit}"], 128)
    var commit = io.readFileString(String(output)).trim()
    WikiStudio.assert(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit), 400, "git_failed", "Invalid Git commit")
    git(["ls-tree", "-rlz", commit], 4194304)
    var entries = io.readFileString(String(output)).split("\u0000")
    var count = 0
    var total = 0
    WikiStudio.privateDir(dest)
    entries.forEach(function(entry) {
      var m = /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t(.+)$/.exec(entry)
      if (!m || !WikiStudio.isSourceFile(m[3]) || /(^|\/)(\.|AGENTS\.md$)/i.test(m[3]) || skip(m[3])) return
      if (config.acceptFile && !config.acceptFile(m[3])) return
      total += Number(m[2])
      WikiStudio.assert(++count <= 2000 && total <= maximum && Number(m[2]) <= WikiStudio.sourceByteLimit(config, m[3]),
        413, "source_limit", "Git selection exceeds the staging limit")
      var path = WikiStudio.safeFile(dest, m[3], false)
      files.createDirectories(WikiStudio.path(path).getParent())
      git(["cat-file", "blob", m[1]], Number(m[2]))
      files.copy(output.toPath(), WikiStudio.path(path))
    })
    WikiStudio.assert(count > 0, 400, "empty_source", "No supported files at this revision")
    return { revision: revision, git: { repository: local ? __ : url, ref: ref, commit: commit } }
  } catch (error) {
    if (io.fileExists(dest)) io.rm(dest)
    throw error
  } finally {
    io.rm(temp)
  }
}

WikiStudioServer.prototype.sourceAdd = function(w, body, mcpSource, browserOrigin) {
  WikiStudio.fields(body, ["id", "name", "type", "uploadId", "directoryId", "url", "video", "lang", "google", "filename", "adhoc", "remote", "excludeRegex", "format", "repository", "ref"])
  WikiStudio.name(body.id)

  if (Object.prototype.hasOwnProperty.call(body, "google")) {
    WikiStudio.assert(body.type === "youtube" && isMap(body.google) && isString(browserOrigin) && browserOrigin === this.config.origin,
      403, "youtube_origin", "Use Google sign-in from the configured Studio origin.")
  }

  // Ad-hoc sources are imported once and then discarded instead of kept in the library
  WikiStudio.assert(isUnDef(body.adhoc) || isBoolean(body.adhoc), 400, "invalid_source", "Ad-hoc must be true or false")
  var adhoc = body.adhoc === true

  // Optional caption file name: it becomes the page name inside the chosen wiki folder
  var fileName
  if (isDef(body.filename) && String(body.filename).trim().length > 0) {
    WikiStudio.assert(body.type === "youtube", 400, "invalid_source", "A file name can only be chosen for YouTube captions")
    fileName = WikiStudio.markdownFileName(body.filename)
  }

  var sourceType = mcpSource ? "mcp" : body.type
  var origin = mcpSource ? mcpSource.origin : __
  var filter = __miniAIngestPatterns(body.excludeRegex)
  var remote
  var skip = function(path) { return __miniAIngestExcluded(path, filter.patterns) }
  if (body.type === "s3" || body.type === "s3browse") {
    var prepared = this.stageRemoteSource(w, body, filter.values)
    remote = prepared.remote
    body = merge(body, { type: "upload", uploadId: prepared.revision })
  }
  if (body.type === "repository") {
    var snapshot = WikiStudio.gitSnapshot(this.config, body, skip)
    body = merge(body, { type: "upload", uploadId: snapshot.revision })
  }
  if (body.type === "web" || body.type === "youtube") {
    WikiStudio.assert(isString(body.name) && body.name.length <= 120, 400, "invalid_source", "Provide a source display name")
    var fetched
    if (body.type === "web") {
      WikiStudio.assert(isString(body.url) && body.url.length <= 2048, 400, "invalid_url", "Provide a URL")
      fetched = WikiStudioOutbound.webpage(body.url, body.format, skip, !this.config.reuseSnapshot)
    } else {
      WikiStudio.assert(isString(body.video), 400, "invalid_video", "Provide a YouTube URL or video ID")
      if (body.google) {
        fetched = WikiStudio.youtubeDownload(this.config, body)
      } else {
        // Only a public retrieval failure can offer consent. Never retry a staging error.
        try {
          fetched = WikiStudioOutbound.youtube(body.video, body.lang, !this.config.reuseSnapshot)
        } catch (error) {
          if (browserOrigin === this.config.origin && error.status >= 403 &&
              ["outbound_blocked", "upstream_error", "youtube_unavailable", "no_captions", "bad_response", "empty_conversion"].includes(error.code) &&
              WikiStudio.youtubeOAuth(this.config)) {
            error.details = { youtubeOAuth: true }
          }
          throw error
        }
      }
    }
    if (isDef(fileName)) fetched.name = fileName
    var webUpload=WikiStudio.id(),webStage=this.config.home+"/sources/uploads/"+webUpload+"/files"
    WikiStudio.privateDir(webStage)
    try{var webDest=WikiStudio.safeFile(webStage,fetched.name,true);java.nio.file.Files.write(WikiStudio.path(webDest),new java.lang.String(fetched.markdown).getBytes("UTF-8"))}catch(e){io.rm(String(new java.io.File(webStage).getParent()));throw e}
    Object.keys(fetched.includes || {}).forEach(function(path) {
      var included = WikiStudio.safeFile(webStage, path, false)
      java.nio.file.Files.createDirectories(WikiStudio.path(included).getParent())
      java.nio.file.Files.write(WikiStudio.path(included), new java.lang.String(fetched.includes[path]).getBytes("UTF-8"))
    })
    origin=fetched.origin
    body={id:body.id,name:body.name,type:"upload",uploadId:webUpload,adhoc:adhoc}
  }
  if(body.type==="directory"||body.type==="git") {
    var selected=(this.config.directories||[]).filter(function(d){return d.id===body.directoryId})[0]
    WikiStudio.assert(selected,403,"source_not_allowed","Select an operator-allowlisted source directory ID")
    WikiStudio.assert(!WikiStudio.inside(selected.path,w.root)&&!WikiStudio.inside(w.root,selected.path),400,"source_overlap","Source and wiki cannot contain each other")
    WikiStudio.assert(!this.registry.list().some(function(registered){return WikiStudio.inside(selected.path,registered.root)||WikiStudio.inside(registered.root,selected.path)}),400,"use_absorption","Use the saved-plan Absorb workflow for registered wikis")
    WikiStudio.assert(WikiStudio.identity(selected.path)===selected.identity,409,"source_changed","Source directory identity changed; restart after review")
    var uploadId=WikiStudio.id(),stage=this.config.home+"/sources/uploads/"+uploadId+"/files"
    WikiStudio.privateDir(stage)
    var count = 0, total = 0, config = this.config, maxBatchBytes = config.maxBatchBytes || 268435456
    // Snapshot supported source files with their paths relative to the configured root.
    var copy = function(dir, depth) {
      WikiStudio.assert(depth < 16, 413, "source_limit", "Source depth exceeded")
      io.listFiles(dir).files.forEach(function(f) {
        var rel = String(f.filepath).substring(selected.path.length + 1)
        if (skip(rel) || f.isDirectory && skip(rel + "/")) return
        if (String(f.filename).charAt(0) === "." || /^AGENTS\.md$/i.test(f.filename)) return
        WikiStudio.noLinks(f.filepath)
        if (f.isDirectory) {
          if (config.acceptDirectory && !config.acceptDirectory(rel + "/")) return
          copy(f.filepath, depth + 1)
          return
        }

        if (!WikiStudio.isSourceFile(rel) || config.acceptFile && !config.acceptFile(rel)) return
        count++
        var bytes = Number(new java.io.File(f.filepath).length())
        total += bytes
        WikiStudio.assert(count <= 2000 && total <= maxBatchBytes && bytes <= WikiStudio.sourceByteLimit(config, f.filename), 413, "source_limit", "Source byte/count limit exceeded at " + f.filename)
        var dest = WikiStudio.safeFile(stage, rel, false)
        WikiStudio.privateDir(String(new java.io.File(dest).getParent()))
        java.nio.file.Files.copy(WikiStudio.path(f.filepath), WikiStudio.path(dest))
      })
    }
    try{copy(selected.path,0)}catch(e){io.rm(String(new java.io.File(stage).getParent()));throw e}
    body={id:body.id,name:body.name,type:"upload",uploadId:uploadId,adhoc:adhoc}
  }
  WikiStudio.assert(body.type === "upload", 501, "adapter_unavailable", "Select a supported Studio source method.")
  WikiStudio.assert(isString(body.name) && body.name.length <= 120 && /^[a-f0-9-]{36}$/.test(String(body.uploadId)), 400, "invalid_source", "Provide a source name and upload revision UUID")
  var dir = this.config.home + "/sources/uploads/" + body.uploadId, self = this
  return WikiStudio.sourceLock(this.config.home, w.id, body.id, function() {
    return WikiStudio.lock(self.config.home, "upload-" + body.uploadId, function() {
      var existing = self.sourceGet(w, body.id)
      // A staged MCP update can only replace the revision the operator reviewed.
      if (mcpSource) WikiStudio.assert((existing ? existing.revision : null) === mcpSource.expectedRevision,
        409, "source_changed", "Source revision changed. Reopen the source library before staging.")
      WikiStudio.assert(!adhoc || !existing || existing.adhoc === true, 409, "source_exists", "A library source already uses this ID; choose another ID for an ad-hoc import")
      WikiStudio.assert(!io.fileExists(dir + "/sealed.json"), 409, "upload_sealed", "Upload is already sealed")
      WikiStudio.assert(io.fileExists(dir + "/files"), 404, "upload_not_found", "Upload not found")
      var staging = dir + "/files"
      var inventory = WikiStudio.scanSource(self.config, staging, false, true)
      var zips = Object.keys(inventory).filter(function(p) { return /\.zip$/i.test(p) })
      if (zips.length) {
        WikiStudio.assert(zips.length === 1 && Object.keys(inventory).length === 1, 400, "mixed_zip", "Submit a single ZIP separately from directory uploads")
        staging = dir + "/expanded"
        WikiStudio.assert(!io.fileExists(staging), 409, "staging_exists", "Failed extraction remains; use a new upload UUID")
        try { WikiStudio.extractZip(dir + "/files/" + zips[0], staging, self.config) } catch(e) { if (io.fileExists(staging)) io.rm(staging); throw e }
        inventory = WikiStudio.scanSource(self.config, staging, false, false)
      }
      var source = { id: body.id, wikiId: w.id, name: body.name, type: sourceType, origin: origin, revision: body.uploadId, inventoryChecksum: WikiStudio.fingerprint(inventory), staging: staging, createdAt: WikiStudio.now(), lineage: existing ? (existing.lineage || []).concat([existing.revision]).slice(-100) : [], files: inventory, status: "staged" }
      // A scheduled acquisition with identical inputs keeps the approved revision.
      if (self.config.reuseSnapshot && existing && existing.inventoryChecksum === source.inventoryChecksum &&
          existing.type === source.type && JSON.stringify(existing.git) === JSON.stringify(snapshot?.git) &&
          JSON.stringify(existing.captions) === JSON.stringify(fetched?.captions) && !mcpSource &&
          (!remote || existing.remote?.spec.origin === remote.spec.origin)) {
        io.rm(dir)
        return WikiStudioServer.publicSource(existing)
      }
      if (self.config.reviewInventory) {
        try {
          self.config.reviewInventory(source)
        } catch (error) {
          io.rm(dir)
          throw error
        }
      }
      if (remote) {
        source.remote = remote
        source.origin = remote.spec.origin
      }
      if (snapshot) source.git = snapshot.git
      if (fetched && fetched.captions) source.captions = fetched.captions
      if (filter.values.length) source.excludeRegex = filter.values
      if (adhoc) source.adhoc = true
      WikiStudio.atomic(dir + "/sealed.json", { wikiId: w.id, sourceId: source.id, checksum: source.inventoryChecksum })
      WikiStudio.atomic(self.sourcePath(w, source.id), source)
      if (existing && existing.remote && existing.remote.secretRef !== (remote && remote.secretRef)) {
        WikiStudio.removeSourceSecret(self.config, existing.remote.secretRef)
      }
      return WikiStudioServer.publicSource(source)
    })
  })
}
// Remove a source from the library: its record and its staged upload revisions.
// Pages already imported into the wiki stay; queued or running imports block deletion.
WikiStudioServer.prototype.sourceDelete = function(w, id, body) {
  var self = this, home = this.config.home
  WikiStudio.name(id)
  WikiStudio.fields(body, ["confirmation"])
  WikiStudio.assert(body.confirmation === id, 400, "confirmation_required", "Confirm deletion by exact source ID")
  return WikiStudio.lock(home, "queue", function() {
    return WikiStudio.sourceLock(home, w.id, id, function() {
      var record = self.sourceGet(w, id)
      WikiStudio.assert(record, 404, "source_not_found", "Source not found")

      // An unfinished import still needs the staged files
      var busy = self.jobs && self.jobs.list().some(function(j) {
        return j.wikiId === w.id && j.operation === "ingest.run" && isMap(j.params) && j.params.sourceId === id && WikiStudioJobs.terminal.indexOf(j.status) < 0
      })
      WikiStudio.assert(!busy, 423, "source_busy", "An import of this source is queued or running; wait for it to finish")

      return { id: id, deleted: true, revisionsRemoved: self.sourcePurge(w, record) }
    })
  })
}

// Remove a source record and its sealed upload revisions; the caller holds the source lock
WikiStudioServer.prototype.sourcePurge = function(w, record) {
  var home = this.config.home

  // Unregister first so an interrupted cleanup never leaves a record pointing at missing files
  var file = this.sourcePath(w, record.id)
  WikiStudio.noLinks(file)
  io.rm(file)
  if (record.remote) WikiStudio.removeSourceSecret(this.config, record.remote.secretRef)

  // Remove only upload revisions sealed for this wiki and source
  var revisions = (record.lineage || []).concat([record.revision])
  var removed = 0
  revisions.forEach(function(revision) {
    if (!isString(revision) || !/^[a-f0-9-]{36}$/.test(revision)) return
    var dir = home + "/sources/uploads/" + revision
    if (!io.fileExists(dir)) return
    var seal = WikiStudio.json(dir + "/sealed.json", null)
    if (!isMap(seal) || seal.wikiId !== w.id || seal.sourceId !== record.id) return
    WikiStudio.noLinks(dir)
    io.rm(dir)
    removed++
  })
  return removed
}
// Include one concrete citation example and bounded exclusion details.
WikiStudioServer.publicSource = function(s) {
  var out = JSON.parse(JSON.stringify(s))
  delete out.staging
  delete out.captions
  if (out.remote) {
    var path = Object.keys(out.files).filter(function(file) { return /\.(md|adoc|asciidoc|asc|txt|pdf|docx?)$/i.test(file) })[0]
    if (path) out.remote.example = __miniASourceLinkRender(__miniASourceLinkRecord(out.remote.spec, path, out.remote.links, out.id))
    var excluded = Object.keys(out.remote.skipped || {}).filter(function(file) { return out.remote.skipped[file].reason === "filtered" })
    out.remote.excluded = { count: excluded.length, examples: excluded.slice(0, 5) }
    delete out.remote.secretRef
    delete out.remote.skipped
  }
  return out
}

// Resolve write-only credentials separately from source metadata and job parameters.
WikiStudio.sourceSecrets = function(config) {
  var key = getEnv("MINIA_STUDIO_SOURCE_SECRET")
  if (!isString(key) || !key.length) return __
  return $sec("studio-source-" + sha256(config.home).substring(0, 16), "connections", __, key, config.home + "/source-secrets.yml")
}

// Credentials belong to the saved source and are retired with it.
WikiStudio.removeSourceSecret = function(config, reference) {
  if (!reference) return
  var store = WikiStudio.sourceSecrets(config)
  if (store) try {
    WikiStudio.lock(config.home, "source-secrets", function() { store.unset(reference) })
  } catch(ignore) {}
}

// Reuse the same outbound policy on initial staging and on prune rechecks.
WikiStudio.remoteConnection = function(spec, credentials) {
  var options = merge({}, credentials || {})
  options.configureClient = function(client) { WikiStudioOutbound.configureS3(spec, options, client) }
  options.openHttp = function(url, authorization) { return WikiStudioOutbound.browseObject(spec.endpoint, url, authorization) }
  return options
}

// Stage an S3 source revision without retaining request credentials in the plan.
WikiStudioServer.prototype.stageRemoteSource = function(w, body, patterns) {
  var input = body.remote
  WikiStudio.fields(input, ["bucket", "prefix", "endpoint", "region", "mount", "accesskey", "secret", "authorization", "browser", "browserPrefix", "raw", "reuseCredentials"])
  ;["bucket", "prefix", "endpoint", "region", "mount", "accesskey", "secret", "authorization", "browser", "browserPrefix"].forEach(function(key) {
    WikiStudio.assert(isUnDef(input[key]) || isString(input[key]) && input[key].length <= 2048 && !/[\x00-\x1f]/.test(input[key]), 400, "invalid_source", "Invalid " + key)
  })
  var direct = body.type === "s3", config = this.config
  var source = direct ? "s3://" + (input.bucket || "") + "/" + (input.prefix || "") : input.endpoint
  var spec = __miniAIngestRemoteSpec(source, body.type, input)
  var links = { browser: input.browser, prefix: input.browserPrefix || "", raw: input.raw === true }
  if (!direct && !links.browser) throw new Error("Provide the reader-facing browser URL")
  if (links.browser) __miniASourceLinkRecord(spec, "example.md", links, body.id)
  var revision = WikiStudio.id(), store = config.reuseSnapshot ? __ : WikiStudio.sourceSecrets(config), existing = this.sourceGet(w, body.id)
  if (existing && existing.remote) WikiStudio.assert(existing.remote.spec.origin === spec.origin, 409, "source_changed", "Use a new source ID for a different connection or prefix")
  var supplied = { accesskey: input.accesskey, secret: input.secret, authorization: input.authorization }
  var secretRef
  if (input.reuseCredentials === true && !input.accesskey && !input.secret && !input.authorization) {
    WikiStudio.assert(store && existing && existing.remote && existing.remote.secretRef, 400, "credentials_unavailable", "Enter credentials again")
    supplied = store.get(existing.remote.secretRef)
    WikiStudio.assert(isMap(supplied), 400, "credentials_unavailable", "Enter credentials again")
    secretRef = existing.remote.secretRef
  }
  var options = WikiStudio.remoteConnection(spec, supplied), filter = __miniAIngestPatterns(patterns)
  // Browse calls the same predicate before descending into a directory.
  options.skip = function(path) {
    if (__miniAIngestExcluded(path, filter.patterns)) return true
    if (path.endsWith("/")) return config.acceptDirectory ? !config.acceptDirectory(path) : false
    return config.acceptFile ? !config.acceptFile(path) : false
  }
  options.fileLimit = function(path) { return WikiStudio.sourceByteLimit(config, path) }
  options.count = 2000
  options.maxBytes = config.maxBatchBytes || 268435456
  var root = config.home + "/sources/uploads/" + revision + "/files"
  WikiStudio.privateDir(root)
  try {
    var skipped = __miniAIngestStage(spec, options, root)
    if (config.reuseSnapshot && Object.keys(skipped).some(path => skipped[path].reason === "oversized")) {
      throw new Error("Source contains oversized files")
    }
    if (store && !secretRef && (supplied.accesskey || supplied.authorization)) {
      secretRef = w.id + "--" + body.id + "--" + revision
      WikiStudio.lock(config.home, "source-secrets", function() {
        store.set(secretRef, supplied)
        java.nio.file.Files.setPosixFilePermissions(WikiStudio.path(config.home + "/source-secrets.yml"),
          java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))
      })
    }
    spec.studioRef = { sourceId: body.id, revision: revision }
    return { revision: revision, remote: { spec: spec, links: links, secretRef: secretRef, requiresCredentials: Boolean(supplied.accesskey || supplied.authorization), savedCredentials: Boolean(secretRef), skipped: skipped } }
  } catch(error) {
    io.rm(String(new java.io.File(root).getParent()))
    if (error.status) throw error
    // SDK failures can carry signed request details. Keep those out of Studio.
    WikiStudio.fail(502, "source_unavailable", /^(Invalid |Source |Unsupported |Duplicate |Browse API |S3 listing |Provide both)/.test(__miniAErrMsg(error)) ?
      __miniAErrMsg(error) : "Could not read the remote source. Check the endpoint, authentication and bucket or browse mount.")
  }
}

// Reopen a reviewed source for destructive reconciliation without exposing secrets.
WikiStudioServer.prototype.remoteSourceOptions = function(w, spec) {
  var record = this.sourceGet(w, spec.studioRef.sourceId)
  WikiStudio.assert(record && record.revision === spec.studioRef.revision && record.remote && record.remote.spec.origin === spec.origin,
    409, "source_changed", "Remote source revision changed")
  var store = WikiStudio.sourceSecrets(this.config)
  var credentials = store && record.remote.secretRef ? store.get(record.remote.secretRef) : __
  WikiStudio.assert(!record.remote.requiresCredentials || isMap(credentials), 409, "credentials_unavailable", "Save the source credentials to recheck this remote inventory")
  return WikiStudio.remoteConnection(spec, credentials)
}
