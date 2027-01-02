// Management is separate from runtime consultation and never grants execution.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")
loadLib(__miniAPath("js/skills/mini-a-skills.js"))

var MiniASkillLibrary = (function() {
  var api = {}
  api.reads = ["guides", "guidePreview", "summary", "list", "inspect", "validate", "preview", "try", "installed", "movePreview", "gitUpdates", "importPreview", "export"]
  api.writes = ["guideReview", "save", "move", "moveBatch", "delete", "importApply"]

  // Reject ambiguous targets before the manager gets a path.
  function requireValue(ok, message) {
    if (!ok) throw new Error(message)
  }

  function safePath(path, file) {
    requireValue(isString(path) && path.length <= 512 && !/^[\/@]|[\\%:\x00-\x1f\x7f?#]/.test(path) &&
      path.split("/").every(part => part.length && part.charAt(0) !== ".") &&
      (file || /\.md$/.test(path) && !/(^|\/)(index|log|agents)\.md$/i.test(path)), "Unsafe or reserved path: " + path)
    return path
  }

  // Resolve only the selected source. Mount-qualified paths are never writable.
  function locate(wm, path) {
    var match = /^@([^/]+)\/(.+)$/.exec(path)
    var target = match ? wm._mounts.filter(m => m.name === match[1])[0] : null
    requireValue(!match || target, "Unknown mount")
    return { wm: match ? target.manager : wm, path: safePath(match ? match[2] : path) }
  }

  // Use cached page records, independent of lexical search limits and index state.
  function inventory(wm) {
    var items = []
    var ordinary = 0
    var names = Object.create(null)
    var paths = Object.create(null)
    var targets = wm.resolveWikiSelection("*").targets
    targets.forEach(function(target) {
      var manager = target.manager
      var prefix = target.name === "primary" ? "" : "@" + target.name + "/"
      manager._safeListPages("").sort().forEach(function(path) {
        if (manager._isControlPage(path) || /(^|\/)\./.test(path)) return
        var record = manager._metaFor(path)
        requireValue(isMap(record), "Unreadable page " + path)
        paths[prefix + path] = true
        if (!__miniASkillIsSkillMeta(record)) {
          if (record.type !== "skill-resource") ordinary++
          return
        }
        var skill = __miniASkillNormalize(target.name, path, record)
        var item = { name: skill.name, path: prefix + path, ref: skill.ref, description: skill.summary,
          id: skill.skillId, tags: skill.tags, risk: skill.risk, warnings: [], errors: [] }
        if (!String(record.name || "").trim()) item.errors.push("name is required")
        if (!item.description) item.warnings.push("Missing description")
        ;[item.name, item.id].filter(Boolean).forEach(function(key) {
          if (!names[key]) names[key] = []
          names[key].push(item)
        })
        items.push(item)
      })
    })
    Object.keys(names).forEach(function(key) {
      if (names[key].length > 1) names[key].forEach(item => item.warnings.push("Duplicate identity " + key))
    })
    var kind = items.length ? (ordinary ? "Mixed wiki" : "Skills library") : (ordinary ? "Knowledge wiki" : "Empty wiki")
    return { summary: { kind: kind, count: items.length, ordinary: ordinary }, items: items, names: names, paths: paths }
  }

  // Keep the original YAML and body alongside parsed fields for lossless editing.
  function split(raw) {
    var match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)
    requireValue(match || !/^---\r?\n/.test(raw), "Missing closing front matter delimiter")
    var yaml = match ? match[1] : ""
    var meta = yaml.trim() ? af.fromYAML(yaml) : {}
    requireValue(isMap(meta), "Expected a YAML map")
    return { yaml: yaml, meta: meta, body: match ? raw.substring(match[0].length) : raw }
  }

  function read(wm, path) {
    var source = locate(wm, path)
    var page = source.wm.read(source.path)
    requireValue(page && isString(page.raw), "Page unavailable: " + path)
    var doc = split(page.raw)
    doc.path = path
    doc.revision = sha256(page.raw)
    doc.skill = __miniASkillIsSkillMeta(doc.meta)
    doc.raw = page.raw
    return doc
  }

  // Publication may not follow aliases into a different page or mount.
  function publicationPath(wm, path) {
    var source = locate(wm, path)
    var manager = source.wm
    var local = source.path
    requireValue(!manager._catalog && !manager._isSearchExcludedPath(local) && !local.trim().startsWith("@") &&
      __miniAWikiNormalizePath(local, { requireMarkdown: true }) === local, "Invalid source")
    if (manager._backendType === "fs" && !manager._archiveRoot) {
      var file = new java.io.File(manager._backend.root, local)
      requireValue(String(file.getCanonicalPath()) === String(file.getAbsolutePath()) && file.isFile() &&
        manager._fileAccess.allows(String(file.getCanonicalPath())) && file.length() <= 1048576, "Invalid publication file")
    }
    return path
  }

  // Server publication must agree with the live serving generation, including withdrawals.
  function servingPage(wm, path, doc) {
    var source = locate(wm, path)
    var manager = source.wm
    manager._refreshRetrievalMode()
    if (manager._retrievalV2) {
      var descriptor = manager.open(source.path)
      requireValue(descriptor && !descriptor.error && descriptor.revision === sha1(doc.raw), "Unpublished or stale source")
    }
    return doc
  }

  // Replace only changed top-level fields. Refuse ambiguous YAML instead of losing data.
  function render(yaml, body, changes, moving) {
    var newline = /\r\n/.test(yaml + body) ? "\r\n" : "\n"
    var original = split("---\n" + yaml + "\n---\n").meta
    var lines = yaml ? yaml.split(/\r?\n/) : []
    Object.keys(changes).forEach(function(key) {
      var relationship = moving === true && /^(depends_on|dependsOn|dependencies|supersedes|related|uses|alternative)$/.test(key)
      requireValue(relationship || /^(name|description|tags|intent|intents|type|id|skill_files)$/.test(key), "Use advanced YAML for " + key)
      var value = changes[key]
      if (JSON.stringify(value) === JSON.stringify(original[key])) return
      var pattern = new RegExp("^" + key + "\\s*:")
      var index = lines.findIndex(line => pattern.test(line))
      var next = key + ": " + JSON.stringify(value)
      if (index < 0) {
        requireValue(isUnDef(original[key]), "Edit the quoted or inherited key in advanced YAML: " + key)
        lines.push(next)
      } else {
        var end = index + 1
        while (end < lines.length && /^(?:\s+|-\s)/.test(lines[end]) && !/^\s*#/.test(lines[end])) end++
        var comment = lines[index].match(/\s+#[^'"]*$/)
        lines.splice(index, end - index, next + (comment ? comment[0] : ""))
      }
      original[key] = value
    })
    var raw = "---" + newline + lines.join(newline) + newline + "---" + newline + body
    var parsed = split(raw)
    Object.keys(original).forEach(function(key) {
      requireValue(JSON.stringify(parsed.meta[key]) === JSON.stringify(original[key]), "Review advanced YAML for " + key)
    })
    return raw
  }

  // Check explicit dependencies and internal Markdown links without opening external documents.
  function validate(wm, doc, catalog, item) {
    var check = __miniASkillValidation(doc.meta)
    item.errors = check.issues
    if (!doc.body.trim()) item.errors.push("Instructions are empty")
    check.dependsOn.forEach(function(key) {
      var found = /^wiki:/.test(key) ? catalog.items.filter(i => i.ref === key) :
        catalog.items.filter(i => i.name === key.replace(/^skill:/, "") || i.id === key || i.id === "skill:" + key)
      if (!found || found.length !== 1) item.warnings.push("Missing or ambiguous prerequisite " + key)
    })
    var target = locate(wm, doc.path)
    var prefix = doc.path.substring(0, doc.path.length - target.path.length)
    if (isArray(doc.meta.skill_files)) doc.meta.skill_files.forEach(function(file) {
      if (!file || !catalog.paths[prefix + file.path]) item.warnings.push("Missing resource " + (file && file.path || "path"))
    })
    target.wm._extractLinkEntries(doc.body).forEach(function(entry) {
      var link = entry.raw.split("#")[0]
      if (!link || /^(?!wiki:)[a-z]+:|^\/\//i.test(link)) return
      var resolved = entry.type === "wiki" ? link.replace(/^wiki:/, "") : target.wm.resolveLink(target.path, link)
      if (!resolved || !catalog.paths[resolved.charAt(0) === "@" ? resolved : prefix + resolved]) item.warnings.push("Broken link " + link)
    })
    return item
  }

  function list(wm, p, full) {
    var catalog = inventory(wm)
    var query = String(p.query || "").toLowerCase()
    // Enumerate the whole library before filtering so the user can switch between branches.
    var folders = new Set()
    var folder = String(p.folder || "").replace(/\/+$/, "")
    var tags = []
    var offset = Math.max(0, Number(p.offset) || 0)
    var limit = Math.min(100, Math.max(1, Number(p.limit) || 25))
    var matched = 0
    var items = catalog.items.filter(function(item) {
      var parent = item.path.split("/")
      parent.pop()
      while (parent.length) {
        folders.add(parent.join("/"))
        parent.pop()
      }
      item.tags.forEach(function(tag) {
        if (tags.indexOf(tag) < 0) tags.push(tag)
      })
      if (folder && !item.path.startsWith(folder + "/")) return false
      if (p.tag && !item.tags.includes(p.tag)) return false
      if (![item.name, item.path, item.description, item.tags.join(" ")].join(" ").toLowerCase().includes(query)) return false
      // Validate just the current page unless the filter requires a complete check.
      var visible = matched >= offset && matched < offset + limit
      matched++
      if (full || p.status || visible) {
        try {
          validate(wm, read(wm, item.path), catalog, item)
        } catch(e) {
          item.errors.push(String(e.message || e))
        }
      }
      item.status = item.errors.length ? "Invalid" : item.warnings.length ? "Warning" : "Ready"
      return !p.status || item.status === p.status
    })
    return { summary: catalog.summary, folders: Array.from(folders).sort(), tags: tags.sort(), total: items.length, offset: offset,
      items: items.slice(offset, offset + limit), issues: items.filter(item => item.status !== "Ready").length }
  }

  // Build the exact page to review. A conversion requires an explicit source revision.
  function draft(wm, p) {
    var path = safePath(p.path)
    var current = wm._backend.exists(path) ? read(wm, path) : null
    requireValue(current ? current.revision === p.expectedRevision : p.expectedRevision === null, "Page changed or destination exists. Reload before saving.")
    requireValue(!current || current.skill || p.convert === true, "Preview conversion before replacing a knowledge page")
    requireValue(isString(p.body) && isString(p.yaml), "Provide YAML and instructions")
    var fields = Object.assign({}, p.fields || {})
    if (!current || !current.skill) fields.type = "skill"
    var raw = render(p.yaml, p.body, fields)
    var doc = split(raw)
    doc.path = path
    var cat = inventory(wm)
    var item = validate(wm, doc, cat, { warnings: [] })
    ;[doc.meta.name, doc.meta.id].filter(Boolean).forEach(function(key) {
      if ((cat.names[key] || []).some(i => i.path !== path)) item.warnings.push("Duplicate identity " + key)
    })
    return { path: path, content: raw, errors: item.errors, warnings: item.warnings }
  }

  // Recheck target revisions under the same writer lock used for publication.
  function mutate(wm, action, p) {
    requireValue(wm._access === "rw" && !wm._catalog && !wm._archiveRoot, "Requires a writable primary wiki")
    var lock = wm._backendType === "fs" ? __miniAWikiWriterLock(wm._backend.root) : null
    try {
      if (lock) requireValue(!__miniAWikiFolder.pending(wm), "Recover pending wiki operations first")
      var path = safePath(p.path)
      if (lock) __miniAWikiFolder.path(wm, path)
      if (action === "save") {
        var data = draft(wm, p)
        requireValue(!data.errors.length, data.errors.join(", "))
        requireValue(new java.lang.String(data.content).getBytes("UTF-8").length <= 1048576, "Skill exceeds the 1 MiB editor limit")
        return wm.write(path, data.content, __, { preserveRaw: true })
      }
      var doc = read(wm, path)
      requireValue(doc.skill && doc.revision === p.expectedRevision, "Skill changed. Refresh first.")
      if (action === "delete") {
        requireValue(p.confirmation === path, "Confirm deletion by exact path")
        requireValue(!doc.meta.ingest_source_key, "Delete source-managed pages through Pages")
        return wm.delete(path)
      }
      var to = safePath(p.destination)
      if (lock) __miniAWikiFolder.path(wm, to)
      requireValue(!wm._backend.exists(to), "Destination already exists")
      return wm.move(path, to)
    } finally {
      if (lock) lock.release()
    }
  }

  // Match runtime lexical ranking and bounded reads. Never send the task to a model.
  function trySkill(wm, p) {
    var provider = new MiniAWikiSkillProvider(wm)
    if (!p.ref) {
      requireValue(isString(p.task) && p.task.trim().length, "Enter a task")
      var options = { limit: 10, skillsembeddings: "off", _skipSemantic: true }
      if (p.search === true) return { items: provider.search(Object.assign(options, { query: p.task })) }
      return { items: provider.recommend(Object.assign(options, { task: p.task })) }
    }
    requireValue(isString(p.ref) && p.ref.startsWith("wiki:"), "Use a wiki skill reference")
    locate(wm, p.ref.slice(5))
    var descriptor = provider.open(p.ref, { cacheTtlMs: 0 })
    requireValue(descriptor && !descriptor.error, "Skill is unavailable")
    var composition = provider.compose(p.ref, { cacheTtlMs: 0, limit: 8, _skipSemantic: true })
    var out = { skill: descriptor, prerequisites: composition.dependencies, unresolved: composition.unresolved,
      omitted: composition.omitted, invocation: "$" + p.ref + (p.args ? " " + p.args : "") }
    if (p.section) out.section = provider.read(p.ref, { section: p.section, maxChars: 4000, cacheTtlMs: 0 })
    if (isDef(p.args)) {
      requireValue(isString(p.args) && p.args.length <= 2048, "Arguments exceed 2048 characters")
      var parsed = __miniAParseSkillArgs(p.args)
      requireValue(parsed.ok, parsed.error)
      var resolved = provider.resolve(p.ref, { maxChars: 32000, cacheTtlMs: 0 })
      requireValue(resolved && !resolved.error && !resolved.truncated, "Full template unavailable. Inspect sections instead.")
      out.rendered = __miniARenderSkillTemplate(resolved.bodyTemplate, parsed)
    }
    return out
  }

  // Dispatch a fixed set of operations. Paths and credentials come from the host.
  api.run = function(wm, action, p, host) {
    p = p || {}
    if (["guides", "guidePreview", "guideReview"].includes(action)) {
      loadLib(__miniAPath("js/skills/mini-a-skill-guides.js"))
      return MiniASkillGuides.run(wm, action, p)
    }
    if (action === "try") return trySkill(wm, p)
    if (action === "summary") return inventory(wm).summary
    if (action === "list" || action === "validate") return list(wm, p, action === "validate")
    if (action === "preview") return draft(wm, p)
    if (action === "inspect") {
      var doc = read(wm, p.path)
      if (doc.skill) {
        var catalog = inventory(wm)
        var provider = new MiniAWikiSkillProvider(wm)
        doc.details = provider.open("wiki:" + p.path, { cacheTtlMs: 0 })
        doc.validation = validate(wm, doc, catalog, { warnings: [] })
        doc.dependents = catalog.items.filter(function(item) {
          var source = locate(wm, item.path)
          var record = source.wm._metaFor(source.path)
          // Older metadata shards predate dependency fields.
          var meta = isArray(record.skillDependencies) ? { depends_on: record.skillDependencies } : read(wm, item.path).meta
          return __miniASkillDependencyValues(meta).some(key => [doc.meta.name, "skill:" + doc.meta.name, doc.meta.id, "wiki:" + p.path].includes(key))
        }).map(item => item.path)
        var source = locate(wm, p.path)
        doc.backlinks = source.wm.backlinks(source.path).backlinks || []
      }
      return doc
    }
    if (["save", "move", "delete"].includes(action)) return mutate(wm, action, p)
    if (["installed", "gitUpdates", "importPreview", "importApply", "export", "movePreview", "moveBatch"].includes(action)) {
      loadLib(__miniAPath("js/skills/mini-a-skill-transfer.js"))
      return MiniASkillTransfer(wm, action, p, host || {})
    }
    throw new Error("Unknown skill operation " + action)
  }

  // Keep metadata separate from Markdown and skip fenced and inline code in the body.
  api.rewriteTransferPage = function(wm, raw, path, next, mapping, refs, options, affected) {
    var front = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(raw)
    var header = front ? front[0] : ""
    var changes = {}

    // Explicit runtime references use wiki-root paths, including in prerequisites.
    function reference(value) {
      if (!isString(value)) return value
      return value.replace(/(^|[\s("'[<])(\$?wiki:)([^\s"'<>?#\]]+?\.md)(?=$|[\s"'<>?#\]|),.;!])/g, function(full, before, prefix, source) {
        if (!(source in mapping)) return full
        refs[source] = true
        return mapping[source] === null ? full : before + prefix + mapping[source]
      })
    }

    // Relationship fields can also contain exact paths with spaces.
    function relationship(value, allowPath) {
      if (!isString(value)) return value
      var token = value.trim()
      var prefix = token.startsWith("wiki:") ? "wiki:" : ""
      var target = token.slice(prefix.length)
      if ((prefix || allowPath) && target in mapping) {
        refs[target] = true
        return mapping[target] === null ? value : prefix + mapping[target]
      }
      return value
    }

    // A recursive Pages operation may include skills inside an ordinary collection.
    // Reject partial transfers so a resource cannot be left dangling or orphaned.
    var selected = path in mapping
    var portable = false
    if (header && (selected || /skill_files|depends_on|dependsOn|dependencies|supersedes|related|uses|alternative/.test(header))) {
      var meta = wm.parseFrontmatter(raw).meta
      portable = selected && (meta.type === "skill-resource" || __miniASkillIsSkillMeta(meta))
      if (selected && __miniASkillIsSkillMeta(meta)) {
        affected.push({ path: path, to: mapping[path], resources: isArray(meta.skill_files) ? meta.skill_files.length : 0 })
      }
      if (isArray(meta.skill_files)) {
        var files = meta.skill_files.map(function(file) {
          if (!isMap(file) || !isString(file.path)) return file
          var included = file.path in mapping
          if (included && options.owners && options.owners[file.path]) {
            requireValue(options.owners[file.path] === path, "Shared supporting page " + file.path + " declared by " + path)
          }
          requireValue(selected === included, "Select the complete skill folder for " + path + " and " + file.path)
          if (!included || mapping[file.path] === null) return file
          return Object.assign({}, file, { path: mapping[file.path] })
        })
        if (files.some((file, i) => file !== meta.skill_files[i])) changes.skill_files = files
      }
      ;["depends_on", "dependsOn", "dependencies", "supersedes", "related", "uses", "alternative"].forEach(function(key) {
        var value = meta[key]
        if (!isString(value) && !isArray(value)) return
        var allowPath = !/^depend/.test(key)
        var updated = isArray(value) ? value.map(item => relationship(item, allowPath)) : relationship(value, allowPath)
        if (JSON.stringify(value) !== JSON.stringify(updated)) changes[key] = updated
      })
    }
    var body = wm._rewriteFolderLinks(raw.slice(header.length), path, next, mapping, refs, {
      rewriteText: reference, portable: portable, aliases: options.aliases
    })
    if (!Object.keys(changes).length) return header + body
    return render(split(raw).yaml, body, changes, true)
  }

  api.inventory = inventory
  api.safePath = safePath
  api.read = read
  api.publicationPath = publicationPath
  api.servingPage = servingPage
  api.render = render
  api.split = split
  api.require = requireValue
  return api
})()
