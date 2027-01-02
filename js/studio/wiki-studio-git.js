// Shared Git transport for Studio staging, WikiMan ingestion and virtual skills.
loadLib(__miniAPath("js/studio/wiki-studio-common.js"))
loadLib(__miniAPath("js/wiki/mini-a-ingest-sources.js"))

// Web clients may choose only exact HTTPS repositories configured by the operator.
WikiStudio.gitRepositories = function(config) {
  var configured = config && config.studiogitrepositories
  if (isUnDef(configured)) return WikiStudio.parseGitRepositories(getEnv("STUDIO_GIT_REPOSITORIES"))

  // OpenAF processExpr strips double quotes from compact command-line arrays.
  if (isString(configured) && /^\[https:\/\/[^"'\[\]]+\]$/i.test(configured)) {
    configured = configured.slice(1, -1).split(",").map(url => url.trim())
  }
  return WikiStudio.parseGitRepositories(configured)
}

// Validate the operator's JSON array. An unset value turns the feature off.
WikiStudio.parseGitRepositories = function(configured) {
  if (!configured) return []
  var repos
  try {
    repos = isArray(configured) ? configured : JSON.parse(configured)
  } catch (ignoreParse) {
    // Report malformed JSON with the same message as an invalid URL.
  }
  WikiStudio.assert(isArray(repos) && repos.every(url => isString(url) &&
    /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/[a-z0-9_./-]+$/i.test(url) && !url.includes("..")), 400, "invalid_repository", "studiogitrepositories or STUDIO_GIT_REPOSITORIES must be a JSON array of HTTPS repository URLs.")
  return repos
}

// Keep refs within Git's refname grammar and outside the fetch refspec syntax.
WikiStudio.gitRefAllowed = function(ref) {
  return isString(ref) && ref.length > 0 && ref.length <= 255 && !/^[-+.]/.test(ref) &&
    !/[\s\x00-\x1f\x7f~^:?*\[\\]/.test(ref) && !ref.includes("..") && !ref.includes("@{") &&
    !ref.endsWith(".") && ref.split("/").every(part => part.length && !part.startsWith(".") && !part.endsWith(".lock"))
}

// Read a bounded Git tree as data, excluding links, submodules and hidden instructions.
WikiStudio.readGit = function(config, body, mode, consumer) {
  var url = body.repository
  var ref = isUnDef(body.ref) || body.ref === "" ? "HEAD" : body.ref
  var folder = isDef(body.folder) ? body.folder : ""
  var local = config.localGit === url && isString(url) && url.startsWith("/")
  WikiStudio.assert(local || WikiStudio.gitRepositories(config).includes(url), 403, "source_not_allowed", "Choose a configured repository")
  WikiStudio.assert(WikiStudio.gitRefAllowed(ref), 400, "invalid_reference", "Choose a branch, tag or commit")
  if (folder !== "") WikiStudio.pagePath(folder, false)
  var temp = String(java.nio.file.Files.createTempDirectory("mini-a-git-"))
  var deadline = now() + 120000
  var maximum = config.maxBatchBytes || 268435456
  var output = new java.io.File(temp, "out")

  // Check the completed pack too, including a fetch faster than the polling interval.
  function checkPack() {
    var pack = new java.io.File(temp, "objects/pack").listFiles()
    if (pack) WikiStudio.assert(Array.from(pack).reduce((n, f) => n + Number(f.length()), 0) <= maximum,
      413, "source_limit", "Git pack exceeds the staging limit")
  }

  // Keep the environment independent of the server's credentials and Git settings.
  function git(args, limit) {
    var pb = new java.lang.ProcessBuilder(["git", "--literal-pathspecs", "-c", "http.followRedirects=false", "-c", "gc.auto=0", "-c", "fetch.unpackLimit=1"].concat(args).map(value => String(value)))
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
    var proc
    try {
      proc = pb.start()
    } catch (error) {
      WikiStudio.fail(503, "git_unavailable", "Git could not start. Install git and check the launcher's PATH.")
    }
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
    if (mode === "refs") {
      git(["ls-remote", "--refs", "--heads", "--tags", "--", url], 4194304)
      var refs = io.readFileString(String(output)).split("\n")
        .map(line => line.split("\t")[1])
        .filter(ref => WikiStudio.gitRefAllowed(ref))
      return { refs: refs.sort() }
    }
    git(["init", "--bare", "--template=", "."], 4096)
    git(["fetch", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", url, ref], 4096)
    git(["rev-parse", "--verify", "FETCH_HEAD^{commit}"], 128)
    var commit = io.readFileString(String(output)).trim()
    WikiStudio.assert(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit), 400, "git_failed", "Invalid Git commit")
    WikiStudio.assert(isUnDef(body.commit) || body.commit === commit, 409, "git_changed", "The reference changed. Browse the revision again.")
    if (mode === "folders") {
      var paths
      if (body.ignoreNonSkills === true) {
        // Keep collection ancestors so a single import can still cover many skill directories.
        git(["ls-tree", "-rz", commit], 4194304)
        var parents = new Set()
        io.readFileString(String(output)).split("\u0000").forEach(function(line) {
          var match = /^100(?:644|755) blob [a-f0-9]+\t(.+)$/.exec(line)
          if (!match) return
          var parts = match[1].split("/")
          if (!__miniASkillTemplateNames.includes(parts.pop()) || parts.some(part => __miniAShouldIgnoreSkillEntryName(part, false))) return
          while (parts.length) {
            parents.add(parts.join("/"))
            parts.pop()
          }
        })
        paths = Array.from(parents).sort()
      } else {
        git(["ls-tree", "-rdz", "--name-only", commit], 4194304)
        paths = io.readFileString(String(output)).split("\u0000")
      }
      var folders = paths.filter(function(path) {
        try {
          return !!WikiStudio.pagePath(path, false)
        } catch (invalidPath) {
          return false
        }
      })
      return { folders: folders, commit: commit }
    }

    // Address the selected tree directly so siblings never enter the file inventory.
    var tree = folder ? commit + ":" + folder : commit
    var checking = ["inventory", "skillUpdates", "legacyUpdates"].includes(mode)
    var origin = { repository: local ? __ : url, ref: ref, commit: commit }
    if (folder) {
      origin.folder = folder
      // An upstream folder can disappear. Report its previous files as removed.
      if (checking) {
        git(["ls-tree", "-z", commit, "--", folder], 4096)
        if (!io.readFileString(String(output)).startsWith("040000 tree ")) return origin
      }
      git(["cat-file", "-t", tree], 32)
      WikiStudio.assert(io.readFileString(String(output)).trim() === "tree", 400, "invalid_folder", "Choose a directory in this revision")
    }
    git(["ls-tree", "-rlz", tree], 4194304)
    var count = 0
    var total = 0
    var entries = io.readFileString(String(output)).split("\u0000")
    // Give skill discovery a chance to exclude unrelated trees before reading any blobs.
    var blobs = entries.map(entry => /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t(.+)$/.exec(entry))
      .filter(m => m && !/(^|\/)(\.|AGENTS\.md$)/i.test(m[3]) && consumer.accept(m[3]))
    if (consumer.selectPaths) {
      var included = consumer.selectPaths(blobs.map(m => m[3]))
      blobs = blobs.filter(m => included(m[3]))
    }
    blobs.forEach(function(m) {
      var path = WikiStudio.pagePath(m[3], false)
      var size = Number(m[2])
      total += size
      count++
      WikiStudio.assert(count <= 2000 && total <= maximum && size <= consumer.limit(path),
        413, "source_limit", "Git selection exceeds the staging limit at " + path)
      if (consumer.track) consumer.track(path, m[1])
      if (mode !== "inventory") {
        git(["cat-file", "blob", m[1]], size)
        consumer.write(path, output.toPath())
      }
    })
    WikiStudio.assert(checking || count > 0, 400, "empty_source", consumer.selectPaths ?
      "No skill folders found. Choose another folder or include standalone skills." : "No supported files in the selected Git folder")
    return origin
  } finally {
    io.rm(temp)
  }
}

// Materialize only eligible documents in the importer's private staging directory.
WikiStudio.copyGitContent = function(config, selection, dest, skip, inventory) {
  WikiStudio.privateDir(dest)
  return WikiStudio.readGit(config, selection, "files", {
    accept: path => __miniASourceFile(path, true) && (!skip || !skip(path)) && (!config.acceptFile || config.acceptFile(path)),
    limit: path => WikiStudio.sourceByteLimit(config, path),
    track: (path, blob) => inventory && inventory.push({ path: path, blob: blob }),
    write: function(relative, blob) {
      var path = WikiStudio.path(WikiStudio.safeFile(dest, relative, false))
      java.nio.file.Files.createDirectories(path.getParent())
      java.nio.file.Files.copy(blob, path)
    }
  })
}

// Named selections follow a ref. The commit belongs to one review or import only.
WikiStudio.gitSelectionValues = function(value, config) {
  WikiStudio.assert(isMap(value) && WikiStudio.gitRepositories(config).includes(value.repository), 403, "source_not_allowed", "Choose a configured repository")
  var ref = value.ref || "HEAD"
  var folder = isDef(value.folder) ? value.folder : ""
  WikiStudio.assert(WikiStudio.gitRefAllowed(ref), 400, "invalid_reference", "Choose a branch, tag or commit")
  if (folder !== "") WikiStudio.pagePath(folder, false)
  var selection = { repository: value.repository, ref: ref, folder: folder }
  if (isDef(value.destination) || isDef(value.preserveHierarchy)) {
    try {
      var layout = __miniASkillImportLayout(value)
      if (layout.destination !== "skills" || layout.preserveHierarchy) Object.assign(selection, layout)
    } catch (error) {
      WikiStudio.fail(400, "invalid_destination", error.message)
    }
  }
  return selection
}

// Keep operator metadata in the local wiki so both launchers see the same selections.
WikiStudio.gitSelections = function(root, config, value) {
  // Support the original (root, name, selection) call from local scripts.
  if (isDef(value)) return WikiStudio.changeGitSelection(root, null, Object.assign({}, value, { name: config }))
  var allowed = WikiStudio.gitRepositories(config)
  return WikiStudio.json(root + "/.mini-a-wiki-git/selections.json", []).filter(entry => allowed.includes(entry.repository))
}

// Compare the caller's saved entry under the lock before replacing or removing it.
WikiStudio.changeGitSelection = function(root, expected, replacement, config) {
  var home = root + "/.mini-a-wiki-git"
  var path = home + "/selections.json"

  // Validate both the saved and proposed repository against the current allowlist.
  function entry(value) {
    WikiStudio.assert(isMap(value) && isString(value.name) && value.name.trim().length > 0 && value.name.trim().length <= 100 && !/[\x00-\x1f\x7f]/.test(value.name),
      400, "invalid_name", "Enter a selection name of 1 to 100 characters")
    return Object.assign({ name: value.name.trim() }, WikiStudio.gitSelectionValues(value, config))
  }
  function same(a, b) {
    return a.repository === b.repository && a.ref === b.ref && a.folder === b.folder &&
      a.destination === b.destination && a.preserveHierarchy === b.preserveHierarchy
  }
  var before = expected && entry(expected)
  var after = replacement && entry(replacement)
  WikiStudio.assert(before || after, 400, "invalid_selection", "Choose a saved selection")
  WikiStudio.noLinks(home + "/locks")
  return WikiStudio.lock(home, "selections", function() {
    var entries = WikiStudio.json(path, [])
    var index = before ? entries.findIndex(item => item.name === before.name) : -1
    if (before) {
      WikiStudio.assert(index >= 0 && same(entries[index], before), 409, "selection_changed",
        "This saved selection changed or was deleted. Reopen the picker to review the current selections.")
    }
    if (after) {
      var conflict = entries.findIndex(item => item.name === after.name)
      if (!before && conflict >= 0 && same(entries[conflict], after)) return WikiStudio.gitSelections(root, config)
      WikiStudio.assert(conflict < 0 || conflict === index, 409, "selection_exists", "This name already identifies another selection. Choose a new name.")
      WikiStudio.assert(before || entries.length < 500, 413, "selection_limit", "Saved selection limit reached")
      if (before) entries[index] = after
      else entries.push(after)
      entries.sort((a, b) => a.name.localeCompare(b.name))
    } else {
      entries.splice(index, 1)
    }
    WikiStudio.atomic(path, entries)
    return WikiStudio.gitSelections(root, config)
  })
}

// Review exact saved names. Keep the registry lock through the journaled move so an
// edit cannot race the revision check or replace an unrelated saved selection.
WikiStudio.withGitDestinations = function(root, config, names, writing, run) {
  var home = root + "/.mini-a-wiki-git"
  var path = home + "/selections.json"

  // Use the canonical saved layout, including the implicit default of skills.
  function prepare() {
    var entries = WikiStudio.json(path, [])
    var selected = names.slice().sort().map(function(name) {
      var index = entries.findIndex(item => item.name === name)
      WikiStudio.assert(index >= 0, 409, "selection_changed", "Saved Git selection changed. Preview the move again.")
      var before = WikiStudio.gitSelectionValues(entries[index], config)
      return { index: index, name: name, before: before, layout: __miniASkillImportLayout(before) }
    })

    // Resolve each destination against the verified folder plan on every revision check.
    function resolve(parents, directDestination) {
      return selected.map(function(item) {
        var from = item.layout.destination
        var parent = parents.find(move => from === move.from || from.startsWith(move.from + "/"))
        var to = parent ? parent.to + from.slice(parent.from.length) : directDestination
        WikiStudio.assert(!!to, 409, "invalid_destination",
          "Choose a saved Git destination inside a moved skill collection. Check " + item.name + " and preview again.")
        var after = WikiStudio.gitSelectionValues(Object.assign({}, item.before, { destination: to }), config)
        entries[item.index] = Object.assign({ name: item.name }, after)
        return { name: item.name, repository: item.before.repository, ref: item.before.ref, folder: item.before.folder,
          preserveHierarchy: item.layout.preserveHierarchy, from: from, to: to }
      })
    }

    return run(resolve, function() { WikiStudio.atomic(path, entries) })
  }

  WikiStudio.noLinks(home + "/locks")
  if (!writing) return prepare()
  WikiStudio.assert(io.fileExists(path), 409, "selection_changed", "Saved Git selections changed. Preview the move again.")
  return WikiStudio.lock(home, "selections", prepare)
}

// Keep content and skill imports independent, including when a selection has several names.
WikiStudio.gitReceiptPath = function(root, kind, git) {
  var key = sha256(JSON.stringify([kind, git.repository, git.ref, git.folder || ""]))
  return root + "/.mini-a-wiki-git/imports/" + key + ".json"
}

// Called under the importer's wiki writer lock after successful application.
WikiStudio.recordGitImport = function(root, kind, git, files, options, result) {
  var path = WikiStudio.gitReceiptPath(root, kind, git)
  options = options || {}
  try {
    if (options.skillPaths || options.skipped?.length) {
      var previous = WikiStudio.json(path, { files: [] })
      // Filtered imports do not advance the history of standalone files outside skill trees.
      if (options.skillPaths) {
        var included = options.skillPaths(previous.files.concat(files).map(item => item.path))
        files = files.concat(previous.files.filter(item => !included(item.path)))
      }
    }
    if (options.skipped?.length) {
      var skipped = new Set(options.skipped)
      var pendingPaths = new Set(files.filter(item => skipped.has(item.skill)).map(item => item.path))
      files = files.filter(item => !skipped.has(item.skill))
      var accepted = new Set(files.map(item => item.path))
      files = files.concat(previous.files.filter(item => !accepted.has(item.path) && (skipped.has(item.skill) || pendingPaths.has(item.path))))
    }
    WikiStudio.atomic(path, { commit: git.commit, files: files, legacy: options.legacy === true, excludeRegex: options.excludeRegex || [] })
  } catch (error) {
    // The wiki changes have committed. Keep that outcome visible if tracking fails.
    result.gitTrackingWarning = "Import succeeded but its Git update baseline could not be saved: " + String(error.message || error)
  }
}

// Compare file identities, then report which named skills own changed templates or resources.
WikiStudio.gitChanges = function(previous, git, files) {
  var before = Object.create(null)
  var after = Object.create(null)
  var oldNames = new Set()
  var newNames = new Set()
  var affected = new Set()
  function index(entries, paths, names) {
    entries.forEach(function(item) {
      paths[item.path] = item
      if (item.skill) names.add(item.skill)
    })
  }
  index(previous ? previous.files : [], before, oldNames)
  index(files, after, newNames)
  var changes = []
  Array.from(new Set(Object.keys(before).concat(Object.keys(after)))).sort().forEach(function(path) {
    var old = before[path]
    var next = after[path]
    if (old && next && old.blob === next.blob && old.skill === next.skill) return
    if (old && old.skill) affected.add(old.skill)
    if (next && next.skill) affected.add(next.skill)
    if (old && next && old.blob === next.blob) return
    changes.push({ path: path, status: !old ? "added" : !next ? "removed" : "modified" })
  })
  var skills = Array.from(affected).sort().map(function(name) {
    return { name: name, status: !oldNames.has(name) ? "added" : !newNames.has(name) ? "removed" : "modified" }
  })
  return { previous: previous ? previous.commit : null, commit: git.commit, files: changes, skills: skills }
}

// Listing Git blobs compares content even across rewritten history, without reading each file.
WikiStudio.gitContentUpdates = function(root, config, selection, prior) {
  var git = WikiStudio.gitSelectionValues(selection, config)
  var previous = WikiStudio.json(WikiStudio.gitReceiptPath(root, "content", git), null) || prior
  var patterns = __miniAIngestPatterns(previous && previous.excludeRegex || []).patterns
  var files = []
  var legacy = previous && previous.legacy === true
  var origin = WikiStudio.readGit(config, git, legacy ? "legacyUpdates" : "inventory", {
    accept: path => __miniASourceFile(path, true) && !__miniAIngestExcluded(path, patterns),
    limit: path => WikiStudio.sourceByteLimit(config, path),
    track: (path, blob) => files.push({ path: path, blob: blob }),
    write: (path, blob) => { files[files.length - 1].blob = WikiStudio.hashFile(String(blob)) }
  })
  return WikiStudio.gitChanges(previous, origin, files)
}
