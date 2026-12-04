// Map Tika.extractParts failure codes to messages that never expose server paths or document contents.
function __miniAOfficeParserError(error) {
  var code = isDef(error) && isString(error.code) ? error.code : "failed"
  var messages = {
    limit: "Office staging limit exceeded",
    encrypted: "Office document is encrypted",
    empty: "Office document contains no extractable text",
    memory: "Office parser exceeded its 256 MiB heap",
    unsafe: "Office parser rejected an unusually compressed document entry",
    dependencies: "Office parser could not load its Java dependencies. Check the Studio server's Java, OpenAF and Tika oPack versions",
    unsupported: "Office document format is not supported",
    timeout: "Office extraction timed out",
    cancelled: "Office extraction cancelled"
  }
  if (isDef(messages[code])) return messages[code]
  return "Cannot extract Office document (" + String(isDef(error) && isDef(error.message) ? error.message : error) + ")"
}

// Load the Tika oPack's isolated parts extractor (added in Tika 20261130).
function __miniAOfficeExtractor() {
  if (typeof Tika !== "function") {
    includeOPack("Tika")
    loadLib("tika.js")
  }
  if (typeof Tika !== "function" || !isFunction(Tika.extractParts)) {
    throw new Error("Structured Office ingestion requires the Tika oPack 20261130 or newer (opack update Tika)")
  }
  return Tika.extractParts
}

// Read large Office sources in a bounded parser process and keep completed parts for Preview and Apply.
MiniAIngest.prototype._officeStage = function(src, maximum, pages) {
  var self = this, files = java.nio.file.Files
  var source = new java.io.File(this._fileAccess.assert(src.path)).toPath()
  var extension = src.rel.match(/\.[^.]+$/)[0].toLowerCase()
  var digest = function() {
    var stream = files.newInputStream(source)
    try { return String(sha256(stream)) } finally { stream.close() }
  }
  var hash = digest(), tika = getOPackPath("Tika")
  if (!isString(tika) || !tika.length) throw new Error("Structured Office ingestion requires the Tika oPack")
  var tikaManifest = tika + "/.package.yaml"
  var tikaVersion = io.fileExists(tikaManifest) ? sha256(io.readFileString(tikaManifest)) : tika
  // The Tika oPack version identifies the parser build, so a Tika update invalidates old stages.
  var image = pages ? String(getEnv("STUDIO_OFFICE_RENDER_IMAGE") || "") : ""
  if (pages && (extension !== ".docx" || !/^[a-zA-Z0-9._:/@-]+$/.test(image) || image.charAt(0) === "-")) throw new Error("Configure STUDIO_OFFICE_RENDER_IMAGE to render DOCX pages")
  var cacheKey = sha256("tika-office-parts-v2|" + image + "|" + tikaVersion + "|" + hash + "|" + extension + "|" + maximum)
  var root = java.nio.file.Paths.get(String(java.lang.System.getProperty("java.io.tmpdir")))
  var stage
  // Pick the newest valid stage by key. Unique directories allow safe concurrent writers.
  var completed = [], entries = root.toFile().listFiles()
  var owner = files.getOwner(java.nio.file.Paths.get(String(java.lang.System.getProperty("user.home"))))
  if (entries !== null) Array.prototype.forEach.call(entries, function(entry) {
    var name = String(entry.getName()), path = entry.toPath()
    if (!/^minia-office-[a-f0-9]{64}-[0-9]+$/.test(name) || files.isSymbolicLink(path) || !entry.isDirectory() ||
        !files.getOwner(path).equals(owner)) return
    if (files.getFileStore(path).supportsFileAttributeView("posix") &&
        String(java.nio.file.attribute.PosixFilePermissions.toString(files.getPosixFilePermissions(path))) !== "rwx------") return
    if (entry.lastModified() + 86400000 < Date.now()) {
      // Readers refresh the directory timestamp before consuming bounded parts.
      try { io.rm(String(entry)) } catch(ignoreCleanup) {}
      return
    }
    if (name.startsWith("minia-office-" + cacheKey + "-") && files.isRegularFile(path.resolve("parts.done"), java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
      completed.push(entry)
    }
  })
  completed.sort(function(left, right) { return Number(right.lastModified()) - Number(left.lastModified()) })
  if (completed.length) {
    stage = completed[0].toPath()
    files.setLastModifiedTime(stage, java.nio.file.attribute.FileTime.fromMillis(Date.now()))
    self._log("[ingest] Reusing staged Office parts for " + src.rel)
  }
  else {
    // Resolve the extractor before creating a stage so a missing Tika update leaves nothing behind.
    var extractParts = __miniAOfficeExtractor()
    stage = files.createTempDirectory(root, "minia-office-" + cacheKey + "-")
    var success = false
    try {
      self._log("[ingest] Extracting Office parts from " + src.rel)
      try {
        var input = source
        if (pages) {
          input = stage.resolve("rendered.pdf")
          self._renderOfficePages(source, input, image, maximum)
        }
        extractParts(String(input), {
          output: String(stage),
          format: pages ? "pdf" : extension.substring(1),
          maxBytes: pages ? maximum - Number(files.size(input)) : maximum,
          onProgress: function(used) {
            self._log("[ingest] Office staging for " + src.rel + ": " + used + " bytes")
          },
          isCancelled: function() {
            return isFunction(self._officeCancelled) && self._officeCancelled() === true
          }
        })
      } catch(extractError) {
        throw new Error(__miniAOfficeParserError(extractError))
      }
      if (digest() !== hash) throw new Error("Office source changed while extracting")
      success = true
    } finally {
      if (success) {
        files.move(stage.resolve("parts.tsv"), stage.resolve("parts.done"), java.nio.file.StandardCopyOption.ATOMIC_MOVE)
      } else {
        io.rm(String(stage))
      }
    }
  }
  var manifest = stage.resolve("parts.done")
  if (!files.isRegularFile(manifest) || Number(files.size(manifest)) > 4194304) throw new Error("Invalid Office parts manifest")
  var parts = io.readFileString(String(manifest)).trim().split("\n").map(function(line, idx) {
    var field = line.split("\t")
    if (field[0] !== String(idx + 1) || field.length !== 3 || !/^[a-f0-9]{64}$/.test(field[2])) throw new Error("Invalid Office part entry")
    var label = String(new java.lang.String(java.util.Base64.getDecoder().decode(field[1]), "UTF-8"))
    return { ordinal: idx + 1, path: stage.resolve(field[0] + ".txt"), label: label, hash: field[2] }
  })
  var usedBytes = Number(files.size(manifest)) + (pages ? Number(files.size(stage.resolve("rendered.pdf"))) : 0)
  parts.forEach(function(part) {
    if (!files.isRegularFile(part.path, java.nio.file.LinkOption.NOFOLLOW_LINKS)) throw new Error("Invalid staged Office part")
    usedBytes += Number(files.size(part.path))
    if (usedBytes > maximum) throw new Error("Office staging byte limit exceeded")
  })
  var dividersFile = stage.resolve("dividers.tsv")
  var dividers = []
  if (files.isRegularFile(dividersFile, java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
    usedBytes += Number(files.size(dividersFile))
    if (usedBytes > maximum || files.size(dividersFile) > 4194304) throw new Error("Office divider inventory exceeds limit")
    var next = 1
    dividers = io.readFileString(String(dividersFile)).trim().split("\n").map(function(line, index) {
      var columns = line.split("\t")
      var first = Number(columns[0])
      var last = Number(columns[1])
      if ((columns.length !== 3 && columns.length !== 4) || first !== next || Math.floor(last) !== last || last < first - 1 || last > parts.length) throw new Error("Invalid divider range")
      if (columns[3] && !/^(0|[1-9]\d*)$/.test(columns[3]) || Number(columns[3]) > index) throw new Error("Invalid divider parent")
      next = last + 1
      return { id: index + 1, parent: Number(columns[3]) || null, label: String(new java.lang.String(java.util.Base64.getDecoder().decode(columns[2]), "UTF-8")), first: first, last: last }
    })
    if (next !== parts.length + 1) throw new Error("Incomplete divider inventory")
  }
  var pdfHash
  if (pages) {
    var pdfStream = files.newInputStream(stage.resolve("rendered.pdf"), java.nio.file.LinkOption.NOFOLLOW_LINKS)
    try { pdfHash = String(sha256(pdfStream)) } finally { pdfStream.close() }
  }
  return { pdfHash: pdfHash, renderStage: pages ? String(stage.getFileName()) : __, rendered: pages, layoutHash: pages ? String(sha256(io.readFileString(String(manifest)) + io.readFileString(String(dividersFile)))) : __, hash: hash, parts: parts, dividers: dividers, verify: digest, bytes: usedBytes }
}

// Render in an offline, read-only container with bounded disposable scratch space.
MiniAIngest.prototype._renderOfficePages = function(source, output, image, maximum) {
  var name = "mini-a-office-" + String(java.util.UUID.randomUUID())
  var command = ["docker", "run", "--pull=never", "--rm", "--name", name, "--network=none", "--read-only",
    "--user", "65534:65534", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=128",
    "--memory=1g", "--cpus=1", "--tmpfs", "/tmp:rw,nosuid,nodev,size=" + maximum, "-e", "HOME=/tmp", "-i",
    "--entrypoint", "/bin/sh", image, "-ec",
    "cat >/tmp/input.docx && timeout 90 soffice -env:UserInstallation=file:///tmp/profile --headless --convert-to pdf --outdir /tmp /tmp/input.docx >&2 && cat /tmp/input.pdf"]
  function builder(args) {
    var list = new java.util.ArrayList()
    args.forEach(function(value) { list.add(new java.lang.String(value)) })
    return new java.lang.ProcessBuilder(list)
  }
  var process = builder(command).redirectInput(source.toFile()).redirectOutput(output.toFile())
                               .redirectError(java.lang.ProcessBuilder.Redirect.DISCARD).start()
  var deadline = Date.now() + 120000
  try {
    while (!process.waitFor(250, java.util.concurrent.TimeUnit.MILLISECONDS)) {
      if (Date.now() > deadline || output.toFile().length() >= maximum || isFunction(this._officeCancelled) && this._officeCancelled()) throw new Error("Word rendering stopped")
    }
    if (process.exitValue() !== 0 || !output.toFile().length() || output.toFile().length() >= maximum) throw new Error("Word renderer unavailable. Check the configured local image or choose headings.")
  } finally {
    if (process.isAlive()) {
      process.destroyForcibly()
      builder(["docker", "rm", "-f", name]).redirectErrorStream(true).redirectOutput(java.lang.ProcessBuilder.Redirect.DISCARD).start().waitFor(10, java.util.concurrent.TimeUnit.SECONDS)
    }
  }
}

// Keep large recovery payloads and source evidence out of the JSON journal and manifest.
MiniAIngest.prototype._officeBlob = function(wm, value) {
  var hash = String(sha256(value)), dir = new java.io.File(wm._getIndexRoot() + "/.mini-a-wiki-ingest/office-blobs")
  if (java.nio.file.Files.isSymbolicLink(dir.toPath()) || !dir.isDirectory() && !dir.mkdirs()) throw new Error("Cannot create Office payload directory")
  var target = new java.io.File(dir, hash + ".txt")
  if (target.isFile() && !java.nio.file.Files.isSymbolicLink(target.toPath()) && String(sha256(io.readFileString(String(target)))) === hash) return hash
  var temp = java.nio.file.Files.createTempFile(dir.toPath(), "part-", ".tmp")
  try {
    io.writeFileString(String(temp), value)
    this._syncState(String(temp), false)
    java.nio.file.Files.move(temp, target.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    this._syncState(String(dir), true)
  } finally { java.nio.file.Files.deleteIfExists(temp) }
  return hash
}

// Plan a single document revision. Each staged part is held only while its page is prepared.
MiniAIngest.prototype._planOffice = function(wm, src, stage, context) {
  var self = this, state = context.state, result = context.result, paths = context.paths
  var key = src.sourceKey, previous = state.sources[key], changes = []
  var index = previous && previous.page || this._wikiPathFor(context.section, src)
  if (!previous && (/(^|\/)(index|AGENTS|log)\.md$/i.test(index) || paths[index] || this._page(wm, index))) {
    index = index.replace(/\.md$/, "-" + key.substring(0, 12) + ".md")
  }
  var folder = index.replace(/\.md$/, "-parts")
  var title = src.rel.split("/").pop()
  var retained = {}, seen = {}
  var labelFor = function(label) {
    return String(label).replace(/[\r\n\x00-\x1f]/g, " ").replace(/[<>&]/g, function(c) {
      return { "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]
    }).replace(/[\\\x60*_[\]()]/g, "\\$&")
  }
  var describe = function(id, proposed, label, body, content) {
    var partKey = id === "" ? key : sha1(key + "|office|" + id)
    var prev = state.sources[partKey], path = prev && prev.page || proposed
    var page = self._page(wm, path), before = self._signature(page)
    if (seen[path] || paths[path] && paths[path] !== partKey || page && !prev ||
        prev && (prev.scopeId !== context.scope || prev.source !== src.rel || !prev.signature || page && prev.signature !== before)) {
      throw new Error("Office page ownership or local edit conflict: " + path)
    }
    seen[path] = true
    retained[partKey] = true
    var hash = String(sha1(body)), meta = {
      title: label, description: "Imported from " + title, type: "reference", tags: [], source: src.rel,
      source_ref: context.origin, source_hash: hash, ingest_scope: context.scope, ingest_source_key: partKey
    }
    if (src.sourceBrowser) meta.source_browser = src.sourceBrowser
    if (id !== "") meta.source_locator = label
    var after = self._signature({ meta: meta, body: body })
    if (prev && prev.officeParent === key && prev.officeDigest === stage.hash && before === after && prev.officeFingerprint === context.fingerprint && !context.force && (id !== "" || JSON.stringify(previousChoice) === JSON.stringify(choice))) return
    var change = { key: partKey, path: path, before: before, after: after, meta: meta, hash: hash, chunks: [] }
    if (!context.dry) change.bodyRef = self._officeBlob(wm, body)
    if (isString(content)) {
      var unit = { id: id, rel: src.rel, sourceKey: partKey }
      var chunks = self._chunkRecords(wm, unit, content), prior = Object.create(null)
      ;(prev && prev.chunks || []).forEach(function(chunk) { prior[chunk.id] = chunk.hash })
      result.chunks_discovered += chunks.length
      chunks.forEach(function(chunk) {
        if (prior[chunk.id] === chunk.hash) result.chunks_reused++
        else if (prior[chunk.id]) result.chunks_changed++
        else result.chunks_added++
        if (!context.dry) {
          chunk.textRef = self._officeBlob(wm, chunk.text)
          chunk.sourceLocator = label
          delete chunk.text
          change.chunks.push(chunk)
        }
      })
    }
    changes.push(change)
  }
  // Preserve original source provenance while using predictable child paths.
  var links = [], continuations = Object.create(null)
  var choice = context.selection
  var byPart = {}
  var groups = []
  var groupMembers = {}
  var partNumbers = {}
  var omitted = new Set(choice && choice.excludedParts || [])
  var inventory = stage.dividers || []
  if (!choice && context.grouped && inventory.length) {
    var all = inventory.map(function(item) { return item.id })
    var isRange = stage.rendered || /\.pptx?$/i.test(src.rel)
    var label = stage.rendered ? "Pages" : "Slides"
    var initial = isRange ? [{ name: label + " 1–" + all.length, ids: all }] : inventory.map(function(item) {
      return { name: item.label, ids: [item.id] }
    })
    choice = { digest: stage.hash, layoutHash: stage.layoutHash, rendered: !!stage.rendered, groups: initial }
  }
  var previousChoice = previous && previous.officeSelection
  // Changed documents need a fresh selection before applying positional ranges.
  var stale = choice && (choice.digest !== stage.hash || choice.layoutHash !== stage.layoutHash)
  if (stale && !context.dry) throw new Error("Office document changed. Choose its dividers again.")
  if (stale) choice = null
  if (choice) {
    var used = {}
    var folders = {}
    choice.groups.slice().sort(function(left, right) { return left.ids[0] - right.ids[0] }).forEach(function(group) {
      var groupId = "group-" + sha1(group.name + "|" + group.ids.join(",")).substring(0, 12)
      var slug = group.name.split(" / ").pop().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").substring(0, 45) || "group"
      var groupKey = sha1(key + "|office|" + groupId)
      var ancestor = (inventory[group.ids[0] - 1] || {}).parent
      while (ancestor && !folders[ancestor]) ancestor = inventory[ancestor - 1].parent
      var base = folders[ancestor] || folder
      var groupPath = (state.sources[groupKey] || {}).page || base + "/" + slug + "-" + groupId.substring(6) + "/contents.md"
      folders[group.ids[0]] = groupPath.substring(0, groupPath.lastIndexOf("/"))
      var entry = { id: groupId, path: groupPath, name: group.name, links: [], empty: [] }
      groups.push(entry)
      groupMembers[sha1(key + "|office|" + groupId)] = group.ids
      group.ids.forEach(function(id) {
        var divider = inventory[id - 1]
        if (!divider || used[id]) throw new Error("Unknown or overlapping Office divider")
        used[id] = true
        if (divider.last < divider.first && /^(Page|Slide) \d+$/.test(divider.label)) entry.empty.push(divider)
        for (var n = divider.first; n <= divider.last; n++) byPart[n] = entry
      })
    })
  }
  stage.parts.forEach(function(part) {
    var selected = byPart[part.ordinal]
    if (choice && (!selected || omitted.has(part.ordinal))) return
    var unit = part.label.replace(/, (rows|paragraphs) [0-9]+–[0-9]+$/, "")
    var ordinal = (continuations[unit] || 0) + 1
    continuations[unit] = ordinal
    var slug = unit.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").substring(0, 50) || "part"
    var id = slug + "-" + sha1(unit).substring(0, 10) + "-" + ordinal
    if (selected) id = selected.id + "-part-" + part.ordinal
    var childFolder = selected ? selected.path.substring(0, selected.path.lastIndexOf("/")) : folder
    var partKey = sha1(key + "|office|" + id)
    if (selected) partNumbers[partKey] = part.ordinal
    var filename = id
    if (selected) {
      var locator = part.label.match(/^(Slide|Page) (\d+)$|, (rows|paragraphs) (\d+)–(\d+)$/)
      if (locator) filename = locator[1] ? locator[1].toLowerCase() + "-" + locator[2] + (ordinal > 1 ? "-part-" + ordinal : "") : locator[3] + "-" + locator[4] + "-" + locator[5] + "-" + ordinal
      else filename = "part-" + part.ordinal
    }
    var path = state.sources[partKey] ? state.sources[partKey].page : childFolder + "/" + filename + ".md"
    if (java.nio.file.Files.isSymbolicLink(part.path) || Number(java.nio.file.Files.size(part.path)) > 65536) throw new Error("Invalid staged Office part")
    var text = io.readFileString(String(part.path))
    if (String(sha256(text)) !== part.hash) throw new Error("Office staged part checksum mismatch")
    var heading = String(part.label).substring(0, 500)
    var fence = String(text).match(/`+/g) || []
    var longest = fence.reduce(function(n, value) { return Math.max(n, value.length) }, 2)
    var delimiter = new Array(longest + 2).join("`")
    describe(id, path, heading, "# " + labelFor(heading) + "\n\n" + delimiter + "text\n" + text + "\n" + delimiter + "\n", text)
    ;(selected ? selected.links : links).push({ title: heading, path: path, order: part.ordinal })
  })
  var link = function(from, target, label) { return "- [" + labelFor(label) + "](" + wm._relativePath(from, target) + ")\n" }
  groups.forEach(function(group) {
    group.empty.forEach(function(divider) {
      var id = group.id + "-empty-" + divider.id
      var path = (state.sources[sha1(key + "|office|" + id)] || {}).page || group.path.substring(0, group.path.lastIndexOf("/") + 1) + divider.label.toLowerCase().replace(" ", "-") + ".md"
      describe(id, path, divider.label, "# " + labelFor(divider.label) + "\n\nNo extractable text.\n")
      group.links.push({ title: divider.label, path: path, order: divider.first - 0.5 })
    })
    group.links.sort(function(left, right) { return left.order - right.order })
    var body = "# " + labelFor(group.name) + "\n\n" + group.links.map(function(item) { return link(group.path, item.path, item.title) }).join("")
    describe(group.id, group.path, group.name, body)
    links.push({ title: group.name, path: group.path })
  })
  var indexBody = "# " + labelFor(title) + "\n\n"
  for (var offset = 0; offset < links.length; offset += 100) {
    var group = links.slice(offset, offset + 100)
    if (links.length <= 100) {
      group.forEach(function(item) { indexBody += link(index, item.path, item.title) })
    } else {
      var id = "contents-" + (Math.floor(offset / 100) + 1), pageKey = sha1(key + "|office|" + id)
      var path = state.sources[pageKey] ? state.sources[pageKey].page : folder + "/" + id + ".md"
      var label = "Parts " + (offset + 1) + "–" + (offset + group.length)
      var body = "# " + label + "\n\n"
      group.forEach(function(item) { body += link(path, item.path, item.title) })
      describe(id, path, label, body)
      indexBody += link(index, path, label)
    }
  }
  describe("", index, title, indexBody)
  var retired = []
  if (context.prune || choice) Object.keys(state.sources).forEach(function(id) {
    var old = state.sources[id]
    if (old.officeParent !== key || retained[id]) return
    var page = self._page(wm, old.page), before = self._signature(page)
    if (page && before !== old.signature || Object.keys(state.sources).some(function(other) { return other !== id && state.sources[other].page === old.page })) {
      throw new Error("Office child page ownership or local edit conflict: " + old.page)
    }
    retired.push({ kind: "delete", path: old.page, before: before, key: id })
  })
  if (stage.verify() !== stage.hash) throw new Error("Office source changed during reconciliation")
  changes.forEach(function(change) {
    paths[change.path] = change.key
    result.planned_writes.push(change.path)
  })
  retired.forEach(function(op) { result.planned_removals.push(op.path) })
  if (changes.length || retired.length) result.sources_changed++
  else result.skipped_unchanged++
  if (result.eligible_sources) result.eligible_sources.push(src.rel)
  if (!result.office_documents) result.office_documents = []
  var receipt = sha256(JSON.stringify([stage.hash, stage.pdfHash || null, choice || null, changes.map(function(c) { return [c.path, c.before, c.after] }), retired.map(function(c) { return [c.path, c.before] })]))
  if (!context.dry && (context.receipt || choice && retired.length) && receipt !== context.receipt) throw new Error("Office destinations changed. Preview the import again.")
  if (stage.rendered && context.dry) inventory.forEach(function(divider) {
    divider.preview = divider.first <= divider.last ? io.readFileString(String(stage.parts[divider.first - 1].path)).substring(0, 180) : ""
  })
  result.office_documents.push({ source: src.rel, index: index, parts: choice ? Object.keys(byPart).filter(function(n) { return !omitted.has(Number(n)) }).length : stage.parts.length, dividers: context.dry ? inventory : __, receipt: receipt, renderAvailable: !!getEnv("STUDIO_OFFICE_RENDER_IMAGE"), rendered: !!stage.rendered, renderStage: context.dry ? stage.renderStage : __, pdfHash: context.dry ? stage.pdfHash : __, layoutHash: stage.layoutHash, digest: stage.hash, selection: choice, selectionStale: !!stale, extraction: "structured", mode: "normalize" })
  return { partNumbers: partNumbers, groupMembers: groupMembers, selection: choice, path: index, changes: changes, retired: retired, verify: stage.verify, hash: stage.hash, key: key, source: src.rel }
}

// Commit prepared Office metadata and page references through the normal ingestion journal.
MiniAIngest.prototype._appendOfficeOperations = function(state, plan, operations, oldIds, generation, scope, fingerprint, discoveryConfig, result, allowPrune) {
  var self = this
  var revoke = function(key) {
    self._invalidate(state, key, result)
    ;(state.sources[key] && state.sources[key].chunks || []).forEach(function(c) { oldIds.push(c.id) })
  }
  plan.changes.forEach(function(change) {
    revoke(change.key)
    change.chunks.forEach(function(chunk) {
      chunk.page = change.path
      chunk.sourceKey = change.key
      chunk.generation = generation
      state.chunks[chunk.id] = chunk
    })
    state.sources[change.key] = { scopeId: scope, sourceKey: change.key, source: plan.source, sourceId: plan.source,
      officePartNumber: plan.partNumbers[change.key], officeGroupIds: plan.groupMembers[change.key], officeSelection: change.key === plan.key ? plan.selection : __, officeParent: plan.key, officeDigest: plan.hash, officeFingerprint: fingerprint,
      sourceHash: change.hash, fingerprint: fingerprint, discoveryConfig: discoveryConfig, page: change.path,
      chunks: change.chunks, generation: generation, signature: change.after, active: true }
    operations.push({ kind: "write", path: change.path, before: change.before, after: change.after, meta: change.meta, bodyRef: change.bodyRef })
  })
  plan.retired.forEach(function(op) {
    if (!allowPrune) {
      result.prune_blocked.push({ page: op.path, reason: "reconciliation has failures, deferrals or conflicts" })
      return
    }
    revoke(op.key)
    delete state.sources[op.key]
    delete state.pages[op.path]
    delete state.dependencies[op.path]
    operations.push(op)
  })
}
