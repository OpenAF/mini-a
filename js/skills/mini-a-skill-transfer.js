// Files are data. Never render templates, resolve ambient paths or run imported code.
function MiniASkillTransfer(wm, action, p, host) {
  var library = MiniASkillLibrary
  var ensure = library.require
  var access = new MiniAFileAccess(host.fileallow)
  var Files = java.nio.file.Files
  var max = 20 * 1024 * 1024
  var total = 0
  var files = Object.create(null)
  var seen = Object.create(null)
  var unsupported = []
  var candidates = ["SKILL.yaml", "SKILL.yml", "SKILL.json", "SKILL.md", "skill.md"]

  function bytes(text) {
    return new java.lang.String(String(text)).getBytes("UTF-8")
  }

  // Reject aliases and traversal before decoding text or allocating archive output.
  function relative(name) {
    library.safePath(name, true)
    ensure(!/(^|\/)(__proto__|constructor|prototype)(\/|$)/i.test(name) && name.split("/").length <= 16, "Invalid resource path " + name)
    return name
  }

  function file(path, internal) {
    var f = __miniAWikiFolder.noLinks(String(path))
    if (!internal) access.assert(String(f.getCanonicalPath()))
    if (f.isFile()) ensure(Number(Files.getAttribute(f.toPath(), "unix:nlink")) === 1, "Hard links are not supported")
    return f
  }

  function add(name, data) {
    var key = relative(name).toLowerCase()
    ensure(!seen[key] && Object.keys(seen).length < 2000, "Duplicate path or too many files: " + name)
    seen[key] = true
    total += data.length
    ensure(total <= max && data.length <= 1048576, "Skill file or batch too large: " + name)
    var text = String(new java.lang.String(data, "UTF-8"))
    if (/[\x00-\x08\x0b\x0e-\x1f]/.test(text) || !java.util.Arrays.equals(bytes(text), data)) {
      unsupported.push(name)
      return
    }
    files[name] = text
  }

  // Never follow directory links or import hidden configuration.
  function collect(f, prefix, internal) {
    if (f.isDirectory()) {
      var children = f.listFiles()
      ensure(children !== null, "Directory is unreadable")
      for (var i = 0; i < children.length; i++) {
        var name = String(children[i].getName())
        if (__miniAShouldIgnoreSkillEntryName(name, false)) continue
        relative(prefix + name)
        collect(file(children[i], internal), prefix + name + (children[i].isDirectory() ? "/" : ""), internal)
      }
    } else {
      ensure(f.isFile() && f.length() <= 1048576, "Unavailable or oversized skill file: " + prefix)
      add(prefix, Files.readAllBytes(f.toPath()))
    }
  }

  // Reuse Studio's bounded ZIP validation and private extraction for both launchers.
  function archive(data) {
    loadLib(__miniAPath("js/studio/wiki-studio-archive.js"))
    var tmp = String(Files.createTempDirectory("mini-a-skill-").toFile().getCanonicalPath())
    try {
      var input = tmp + "/skills.zip"
      Files.write(new java.io.File(input).toPath(), data)
      WikiStudio.extractZip(input, tmp + "/files", { skillText: true, maxBatchBytes: max })
      collect(file(tmp + "/files", true), "", true)
    } finally {
      io.rm(tmp)
    }
  }

  // Return opaque selectors and names only. Recompute the allowlist for every preview/apply.
  function installed() {
    var roots = host.wikilocalskillroots || []
    if (isString(roots)) roots = JSON.parse(roots)
    ensure(isArray(roots), "wikilocalskillroots must be a JSON array")
    var entries = []
    roots.forEach(function(root, i) {
      ensure(isString(root) && new java.io.File(root).isAbsolute(), "Use absolute local skill directories")
      var dir = file(root)
      ensure(dir.isDirectory() && dir.getParentFile() !== null, "Invalid local skill directory")
      var children = dir.listFiles()
      ensure(children !== null, "Unreadable skill directory")
      for (var n = 0; n < children.length; n++) {
        var name = String(children[n].getName())
        if (__miniAShouldIgnoreSkillEntryName(name, false) || Files.isSymbolicLink(children[n].toPath())) continue
        var item = file(children[n])
        if (item.isDirectory() ? !candidates.some(c => new java.io.File(item, c).isFile()) : !/\.(md|ya?ml|json)$/i.test(name)) continue
        var id = sha256(String(item.getCanonicalPath()))
        entries.push({ id: id, name: name, root: i + 1 })
        if (action !== "installed" && p.installed.includes(id)) collect(item, (i + 1) + "/" + name + (item.isDirectory() ? "/" : ""), false)
      }
    })
    if (action !== "installed") ensure(p.installed.every(id => entries.some(item => item.id === id)), "Installed selection changed")
    return { items: entries }
  }

  function gather() {
    if (isArray(p.installed)) installed()
    else if (isArray(p.files)) {
      p.files.forEach(function(entry) {
        var data = java.util.Base64.getDecoder().decode(String(entry.data))
        if (p.files.length === 1 && /\.zip$/i.test(entry.name)) archive(data)
        else add(entry.name, data)
      })
    } else {
      ensure(!host.studio && isString(p.source), "Select files or approved local skills")
      var source = file(p.source)
      if (source.isFile() && /\.zip$/i.test(p.source)) {
        ensure(source.length() <= max, "ZIP exceeds 20 MiB")
        archive(Files.readAllBytes(source.toPath()))
      } else collect(source, source.isDirectory() ? "" : String(source.getName()), false)
    }
  }

  // Check original keys before the local loader normalizes nested child paths.
  function checkRefs(node) {
    Object.keys(node.refs || {}).forEach(function(path) {
      relative(path)
      var value = node.refs[path]
      if (isMap(value)) checkRefs(value)
    })
    ;(node.children || []).forEach(function(child) {
      relative(child.path)
      checkRefs(child)
    })
  }

  // Each template owns its subtree except for nested skill directories.
  function documents() {
    var templates = Object.create(null)
    var paths = Object.keys(files).sort()
    paths.forEach(function(path) {
      var dir = path.substring(0, path.lastIndexOf("/") + 1)
      var rank = candidates.indexOf(path.substring(dir.length))
      if (rank >= 0 && (!templates[dir] || rank < templates[dir].rank)) templates[dir] = { path: path, rank: rank }
    })
    var dirs = Object.keys(templates).sort((a, b) => b.length - a.length)
    var owners = Object.create(null)
    paths.forEach(function(path) {
      var owner = dirs.find(d => path.startsWith(d))
      if (isDef(owner)) {
        var key = templates[owner].path
        if (!owners[key]) owners[key] = []
        if (!candidates.includes(path.substring(owner.length))) owners[key].push(path)
      } else if (/\.(md|ya?ml|json)$/i.test(path)) owners[path] = []
      else unsupported.push(path)
    })
    return Object.keys(owners).sort().map(function(path) {
      var doc = __miniAParseSkillTemplateDocument(path, files[path])
      ensure(doc && doc.bodyTemplate.trim(), "Missing instructions in " + path)
      var meta = Object.assign({}, doc.meta)
      var dir = path.substring(0, path.lastIndexOf("/") + 1)
      if (doc.skillData) {
        checkRefs(doc.skillData)
        meta.name = doc.skillData.name || meta.name
        if (doc.description) meta.description = doc.description
      }
      meta.name = meta.name || (dir ? dir.split("/").slice(-2)[0] : path.replace(/\.[^.]+$/, ""))
      ensure(/^[a-z0-9][a-z0-9_-]*$/.test(meta.name), "Use a portable skill name in " + path)
      meta.type = "skill"
      delete meta.skill_files
      var validation = __miniASkillValidation(meta)
      ensure(validation.valid, path + " " + validation.issues.join(", "))
      var refs = Object.create(null)
      Object.keys(doc.virtualFiles).forEach(function(key) {
        refs[relative(key)] = doc.virtualFiles[key]
      })
      owners[path].forEach(function(child) {
        var key = child.substring(dir.length)
        ensure(isUnDef(refs[key]), "Conflicting resource " + key)
        refs[key] = files[child]
      })
      return { source: path, meta: meta, body: doc.format === "markdown" ? library.split(files[path]).body : doc.bodyTemplate, refs: refs }
    })
  }

  // Resource pages are inert, with reversible names and text. Never follow arbitrary wiki links on export.
  function pages(doc, path, name) {
    var meta = Object.assign({}, doc.meta, { name: name })
    if (name !== doc.meta.name && meta.id) meta.id = "skill:" + name
    var body = doc.body
    var resources = []
    var result = []
    var base = path.replace(/[^/]+$/, "")
    Object.keys(doc.refs).sort().forEach(function(key) {
      var text = doc.refs[key]
      ensure(isString(text) && !text.includes("\u0000"), "Invalid text resource " + key)
      var markdown = /\.md$/i.test(key)
      var target = base + (path.endsWith("/skill.md") ? "" : name + "/") + key + (markdown ? "" : ".md")
      library.safePath(target)
      var link = "[[" + target + "|@" + key + "]]"
      var escaped = key.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&")
      body = body.replace(new RegExp("(^|[\\s(])@" + escaped + "(?=[\\s.,;:!?)]|$)", "g"), function(_, before) { return before + link })
      var fence = markdown ? "" : (text.match(/~{3,}/g) || []).reduce((a, b) => a.length > b.length ? a : b + "~", "~~~")
      resources.push({ name: key, path: target })
      var raw = wm._serializeFrontmatter({ type: "skill-resource", skill_file: key, fence: fence },
        fence ? fence + "\n" + text + "\n" + fence + "\n" : text)
      result.push({ path: target, raw: raw })
    })
    if (resources.length) meta.skill_files = resources
    result.push({ path: path, raw: wm._serializeFrontmatter(meta, body) })
    return result
  }

  // Compare parsed data without depending on YAML style or property order.
  function stable(value) {
    if (isArray(value)) return value.map(stable)
    if (!isMap(value)) return value
    var obj = Object.create(null)
    Object.keys(value).sort().forEach(function(key) { obj[key] = stable(value[key]) })
    return obj
  }

  function normalized(raw) {
    var page = library.split(raw)
    return JSON.stringify([stable(page.meta), page.body])
  }

  function diff(before, after) {
    var left = before.split("\n")
    var right = after.split("\n")
    var first = 0
    while (first < left.length && first < right.length && left[first] === right[first]) first++
    while (left.length > first && right.length > first && left[left.length - 1] === right[right.length - 1]) {
      left.pop()
      right.pop()
    }
    return ["Line " + (first + 1)].concat(left.slice(first).map(s => "- " + s), right.slice(first).map(s => "+ " + s)).join("\n")
  }

  // Bind the review to all inputs and destinations, including supporting pages.
  function prepare(docs) {
    var catalog = library.inventory(wm)
    var versions = []
    var used = Object.create(null)
    // Reserve all incoming names before suggesting copy destinations.
    docs.forEach(function(doc) {
      ensure(!used[doc.meta.name], "Duplicate skill " + doc.meta.name)
      used[doc.meta.name] = true
    })
    var items = docs.map(function(doc) {
      var name = doc.meta.name
      var matches = catalog.items.filter(i => !i.path.startsWith("@") && (i.name === name || doc.meta.id && i.id === doc.meta.id))
      ensure(matches.length <= 1, "Ambiguous skill " + name)
      var path = matches.length ? matches[0].path : "skills/" + name + "/skill.md"
      var old = matches.length ? library.read(wm, path) : null
      var owned = old ? old.meta.skill_files || [] : []
      var changes = []
      var blocked = false
      var writes = pages(doc, path, name)
      writes.forEach(function(entry) {
        var dest = entry.path
        __miniAWikiFolder.path(wm, dest)
        var current = wm._backend.exists(dest) ? library.read(wm, dest) : null
        versions.push([dest, sha256(entry.raw), current && current.revision])
        ensure(bytes(entry.raw).length <= 1048576, "Page exceeds 1 MiB: " + dest)
        if (!current) changes.push({ path: dest, status: "new" })
        else if (current.meta.ingest_source_key || (dest === path ? !old : current.meta.type !== "skill-resource" ||
            !owned.some(f => f.path === dest && f.name === current.meta.skill_file))) {
          blocked = true
          changes.push({ path: dest, status: "protected" })
        } else if (normalized(current.raw) !== normalized(entry.raw)) {
          changes.push({ path: dest, status: "changed", diff: diff(current.raw, entry.raw) })
        } else entry.skip = true
      })
      var copy = name + "-copy"
      var suffix = 2
      while (catalog.names[copy] || used[copy] || wm._backend.exists("skills/" + copy + "/skill.md")) copy = name + "-copy-" + suffix++
      used[copy] = true
      return { name: name, path: path, source: doc.source, copy: copy,
        status: blocked ? "protected" : !old ? "new" : changes.length ? "changed" : "identical", changes: changes }
    })
    ensure(items.length || unsupported.length, "No supported skill documents found")
    return { items: items, unsupported: unsupported, revision: sha256(JSON.stringify([versions, items, unsupported])) }
  }

  // Leave the standard recovery journal in place if any page or index fails.
  function apply(docs, plan) {
    ensure(plan.revision === p.revision, "Import changed. Preview again.")
    ensure(isArray(p.choices) && p.choices.length === docs.length, "Review each skill")
    ensure(!unsupported.length || p.skipUnsupported === true, "Review unsupported files first")
    var pending = []
    var targets = Object.create(null)
    var names = Object.create(null)
    plan.items.forEach(function(item, index) {
      var choice = p.choices[index]
      if (choice === "skip" || item.status === "identical") return
      var copy = choice === "copy"
      ensure(copy || choice === "add" && item.status === "new" || choice === "replace" && item.status === "changed", "Invalid choice for " + item.name)
      var path = copy ? "skills/" + item.copy + "/skill.md" : item.path
      var name = copy ? item.copy : item.name
      ensure(!names[name], "Duplicate destination skill")
      names[name] = true
      pages(docs[index], path, name).forEach(function(entry) {
        var key = entry.path.toLowerCase()
        __miniAWikiFolder.path(wm, entry.path)
        ensure(!targets[key], "Duplicate destination " + entry.path)
        targets[key] = true
        if (copy) ensure(!wm._backend.exists(entry.path), "Copy destination exists: " + entry.path)
        if (copy || item.changes.some(change => change.path === entry.path)) pending.push(entry)
      })
    })
    if (!pending.length) return { ok: true, written: [] }
    var journal = wm._beginSkillImport()
    try {
      ensure(prepare(docs).revision === plan.revision, "Wiki changed during snapshot")
      pending.forEach(function(entry) {
        var result = wm.write(entry.path, entry.raw, __, { preserveRaw: true })
        ensure(result && result.ok, result && result.error || "Failed to write " + entry.path)
      })
      Files.delete(new java.io.File(journal.path).toPath())
      return { ok: true, written: pending.map(entry => entry.path) }
    } catch(e) {
      throw new Error("Import interrupted. Restore folder snapshot " + journal.id + " before continuing. " + String(e.message || e))
    }
  }

  // Verify content with the same loader used by local skills, never a bounded runtime read.
  function exportBatch() {
    ensure(["markdown", "yaml"].includes(p.format) && isArray(p.paths) && p.paths.length, "Select skills and format")
    var output = new java.io.ByteArrayOutputStream()
    var zip = new java.util.zip.ZipOutputStream(output)
    function put(path, text) {
      relative(path)
      var data = bytes(text)
      total += data.length
      ensure(total <= max && !seen[path.toLowerCase()] && Object.keys(seen).length < 2000, "Duplicate or oversized export: " + path)
      seen[path.toLowerCase()] = true
      zip.putNextEntry(new java.util.zip.ZipEntry(path))
      zip.write(data)
      zip.closeEntry()
    }

    try {
      p.paths.forEach(function(path) {
        var doc = library.read(wm, path)
        var meta = doc.meta
        var name = meta.name
        ensure(doc.skill && /^[a-z0-9][a-z0-9_-]*$/.test(name), "Choose a portable skill name first: " + path)
        var refs = Object.create(null)
        var body = __miniASkillResourceText(wm, path, doc, relative, function(key, text) {
          refs[key] = text
          if (p.format === "markdown") put(name + "/" + key, text)
        })
        delete meta.skill_files
        delete meta.type
        var filename = p.format === "markdown" ? "SKILL.md" : "SKILL.yaml"
        var raw = p.format === "markdown" ? wm._serializeFrontmatter(meta, body) :
          af.toYAML({ schema: "mini-a.skill/v1", name: name, summary: meta.description || "", meta: meta, body: body, refs: refs })
        var loaded = __miniAParseSkillTemplateDocument(filename, raw)
        ensure(loaded && loaded.meta.name === name && loaded.bodyTemplate.trim() === body.trim(), "Unable to verify export " + path)
        if (p.format === "yaml") ensure(JSON.stringify(stable(loaded.virtualFiles)) === JSON.stringify(stable(refs)), "Reference verification failed " + path)
        put(name + "/" + filename, raw)
      })
    } finally {
      zip.close()
    }
    if (host.studio) return { data: String(java.util.Base64.getEncoder().encodeToString(output.toByteArray())) }
    ensure(isString(p.output) && /\.zip$/i.test(p.output), "Choose a new ZIP path")
    var dest = file(p.output)
    ensure(!dest.exists(), "Destination exists")
    Files.write(dest.toPath(), output.toByteArray(), java.nio.file.StandardOpenOption.CREATE_NEW)
    return { ok: true, output: p.output, count: p.paths.length }
  }

  if (action === "installed") return installed()
  if (action === "export") return exportBatch()
  ensure(wm._backendType === "fs" && !wm._catalog && !wm._archiveRoot, "Batch import requires a local wiki")
  gather()
  var docs = documents()
  if (action === "importPreview") return prepare(docs)
  ensure(wm._access === "rw" && action === "importApply", "A writable primary is required")
  var lock = __miniAWikiWriterLock(wm._backend.root)
  try {
    ensure(!__miniAWikiFolder.pending(wm), "Recover pending operations first")
    return apply(docs, prepare(docs))
  } finally {
    lock.release()
  }
}


// Restore imported references from declared, same-mount resource pages only.
function __miniASkillResourceText(wm, path, doc, relative, accept) {
  var library = MiniASkillLibrary
  var ensure = library.require
  var meta = doc.meta
  var prefix = path.startsWith("@") ? path.substring(0, path.indexOf("/") + 1) : ""
  var refs = Object.create(null)
  var body = doc.body
  ;(meta.skill_files || []).forEach(function(mapping) {
    var key = relative(mapping.name)
    var resource = library.read(wm, prefix + library.safePath(mapping.path))
    ensure(resource.meta.type === "skill-resource" && resource.meta.skill_file === key && isUnDef(refs[key]), "Missing or changed supporting page " + key)
    var text = resource.body
    var fence = resource.meta.fence
    if (fence) {
      ensure(text.startsWith(fence + "\n") && text.endsWith("\n" + fence + "\n"), "Resource wrapper changed: " + key)
      text = text.substring(fence.length + 1, text.length - fence.length - 2)
    }
    refs[key] = text
    body = body.split("[[" + mapping.path + "|@" + key + "]]").join("@" + key)
    accept(key, text, mapping.path, resource)
  })
  return body
}
