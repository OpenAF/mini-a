// Assemble the portable instructions without adding a second auto-discovered local skill.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

function __miniAVSkillsGuide() {
  var guide = io.readFileString(__miniAPath("skills/mini-a-virtual-skills/SKILL.md"))
  return io.readFileString(__miniAPath("js/skills/vskills.md")) + "\n" + guide.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
}

// Validate selectors shared by exact search and client shortcuts. Never interpret a path.
function __miniAVSkillsSelector(value) {
  if (!isString(value) || value.length > 256) return
  var parts = /^(?:([A-Za-z0-9][A-Za-z0-9_.-]*)\/)?([^\s\/\\:*?"'<>|@#$`{};]+)$/.exec(value)
  if (!parts || /^[.\-]/.test(parts[2]) || /[\x00-\x1f\x7f]/.test(value)) return
  return { wiki: parts[1], query: parts[2] }
}

// Query only identity postings. Never trust a partially upgraded index to prove uniqueness.
function __miniAVSkillsPaths(manager, key) {
  manager._maybeRefreshArtifactBundle()
  manager._refreshRetrievalMode()
  var engine = manager._retrievalV2
  var directory, reader, snapshot
  try {
    var L = Packages.org.apache.lucene
    if (engine) {
      snapshot = engine.acquire()
      reader = snapshot.reader
    } else if (manager._ensureLucene() && manager._luceneIndexExists()) {
      directory = L.store.FSDirectory.open(java.nio.file.Paths.get(manager._getLuceneIndexPath()))
      reader = L.index.DirectoryReader.open(directory)
    }

    // searchdb uses single-valued keywords. V2 stores all keys on the first passage.
    if (reader) {
      var searcher = new L.search.IndexSearcher(reader)
      var coverage = engine ? new L.search.TermQuery(new L.index.Term("vskillReady", "1")) : new L.search.FieldExistsQuery("vskill0")
      if (searcher.count(coverage) === reader.numDocs()) {
        var query = new L.search.BooleanQuery.Builder()
        var fields = L.index.FieldInfos.getMergedFieldInfos(reader)
        for (var i = 0; i < 66 && fields.fieldInfo("vskill" + i) !== null; i++) {
          query.add(new L.search.TermQuery(new L.index.Term("vskill" + i, key)), L.search.BooleanClause.Occur.SHOULD)
        }
        var docs = searcher.search(query.build(), 65).scoreDocs
        if (docs.length > 64) throw new Error("Too many identity collisions")
        var paths = []
        for (var j = 0; j < docs.length; j++) {
          paths.push(String(manager._luceneStoredDoc(searcher, docs[j].doc).get(engine ? "page" : "id")))
        }
        return paths
      }
    }
  } finally {
    if (snapshot) engine.release(snapshot)
    else {
      if (reader) reader.close()
      if (directory) directory.close()
    }
  }

  // An ad hoc filesystem library can be small enough to prove uniqueness without Lucene.
  if (engine || manager._backendType !== "fs" || manager._archiveRoot) throw new Error("Reindex required")
  var pages = manager._safeListPages("").filter(path => !manager._isSearchExcludedPath(path))
  if (pages.length > 64) throw new Error("Reindex required")
  return pages.filter(function(path) {
    if (path.startsWith("@")) return false
    MiniASkillLibrary.publicationPath(manager, path)
    var record = manager._metaFor(path)
    if (!record) throw new Error("Missing record")
    return manager._skillKeys(Object.assign({}, record, { id: record.skillId })).includes(key)
  })
}

// Resolve across the complete authorized selection before applying client preferences.
function __miniAVSkillsExact(wm, opts) {
  var selector = __miniAVSkillsSelector(opts.query)
  if (!selector || selector.wiki && isDef(opts.wiki) && opts.wiki !== selector.wiki) return { error: "invalid-selector" }
  var selected = wm.resolveWikiSelection(selector.wiki || opts.wiki)
  if (!selected.ok) return []
  var hits = []
  try {
    loadLib(__miniAPath("js/skills/mini-a-skill-library.js"))
    selected.targets.forEach(function(target) {
      var manager = target.manager
      __miniAVSkillsPaths(manager, selector.query).forEach(function(path) {
        if (manager._isSearchExcludedPath(path) || path.startsWith("@")) return
        MiniASkillLibrary.publicationPath(manager, path)
        var view = manager.open(path, { includeRevision: true })
        if (!view || view.error || !view.revision || view.path !== path) return
        var meta = view.frontmatter
        if (!__miniASkillIsSkillMeta(meta) || !isString(meta.name) || !meta.name.trim() ||
            !manager._skillKeys(meta).includes(selector.query)) return
        if (manager._retrievalV2 && !manager._retrievalV2._constraints({ metadata: meta }, {})) return
        var record = manager._buildPageRecord(path, "", { meta: meta }).record
        var skill = __miniASkillNormalize(target.name, path, record)
        if (target.mounted) {
          var route = wm._resolveMountPath(skill.ref.substring(5))
          if (!route || !route.mount || route.mount.manager !== manager || route.localPath !== path) throw new Error("Mount changed")
        }
        skill.revision = view.revision
        hits.push(skill)
      })
    })
  } catch (error) {
    return { error: "exact-unavailable" }
  }
  if (hits.length > 1) return { error: "ambiguous-skill" }
  return hits.filter(skill => __miniASkillPassesFilters(skill, opts))
}
