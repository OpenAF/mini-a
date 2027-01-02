// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

// Author: Nuno Aguiar
// License: Apache 2.0
// Description: Wiki manager for Mini-A. Supports filesystem, S3, Elasticsearch and static HTTP(S) backends.

loadLib(__miniAPath("js/wiki/mini-a-ingest-sources.js"))
loadLib(__miniAPath("js/wiki/mini-a-source-links.js"))
loadLib(__miniAPath("js/core/mini-a-common.js"))
loadLib(__miniAPath("js/wiki/mini-a-wiki-maintenance.js"))
loadLib(__miniAPath("js/wiki/mini-a-graph-options.js"))

// Keep wiki statistics with the requesting session across goals and mounted sources.
function MiniAWikiUsage() {
  this._counters = {}
  Object.keys(MiniAWikiUsage.keys).forEach(function(group) {
    var keys = MiniAWikiUsage.keys[group]
    this._counters[group] = {}
    keys.forEach(function(key) { this._counters[group][key] = $atomic(0, "long") }, this)
  }, this)
}

MiniAWikiUsage.keys = {
  wiki: ["ops_list", "ops_read", "ops_search", "ops_write", "ops_delete", "ops_lint", "ops_other", "ops_errors"],
  graph: ["ops_build", "ops_query", "ops_neighbors", "ops_path", "ops_communities", "ops_surprise", "ops_stats",
    "ops_export", "ops_falkor", "ops_retrieve", "ops_answer", "ops_cross", "ops_other", "ops_errors", "retrieval_lookups"],
  ontology: ["ops_query", "ops_answer", "ops_comparison", "ops_reconcile", "ops_other", "ops_errors"],
  index: ["legacy_queries", "passage_queries", "scan_searches"]
}

MiniAWikiUsage.wikiGroups = {
  list: ["list", "tree", "browse", "navigate", "context", "mounts"],
  read: ["read", "open"],
  search: ["grep", "related", "retrieve", "search", "backlinks", "answer", "ontology"],
  write: ["write", "move", "mv", "init", "reindex", "compact"],
  delete: ["delete", "remove", "rm"],
  lint: ["lint"]
}

// Count each request in one operation bucket, and count failures separately.
MiniAWikiUsage.prototype.start = function(group, operation) {
  var key = "ops_" + operation
  if (group === "wiki") {
    var groups = MiniAWikiUsage.wikiGroups
    var category = Object.keys(groups).find(function(name) { return groups[name].includes(operation) })
    key = "ops_" + (category || "other")
  }
  var counters = this._counters[group]
  var counter = Object.prototype.hasOwnProperty.call(counters, key) && key !== "ops_errors" ? counters[key] : counters.ops_other
  counter.inc()
}

// Record a backend lookup only when its retrieval path is reached.
MiniAWikiUsage.prototype.increment = function(group, key) {
  this._counters[group][key].inc()
}

// Recognize structured failures before presentation changes their type.
MiniAWikiUsage.failed = function(result) {
  return (isString(result) && result.indexOf("[ERROR]") === 0) ||
    (isMap(result) && (result.ok === false || isString(result.error) && result.error.length > 0))
}

// Count returned failures and exceptions consistently while preserving the original result.
MiniAWikiUsage.prototype.track = function(group, operation, run) {
  this.start(group, operation)
  var failed = true
  try {
    var result = run()
    failed = MiniAWikiUsage.failed(result) || group === "wiki" && operation === "read" && !isObject(result)
    return result
  } finally {
    if (failed) this.increment(group, "ops_errors")
  }
}

// Build the totals from the same values exposed in the detail view.
MiniAWikiUsage.prototype.snapshot = function(group) {
  var result = {}
  var total = 0
  MiniAWikiUsage.keys[group].forEach(function(key) {
    result[key] = this._counters[group][key].get()
    if (key.indexOf("ops_") === 0 && key !== "ops_errors") total += result[key]
  }, this)
  if (group !== "index") result.ops_total = total
  else result.queries_total = result.legacy_queries + result.passage_queries
  return result
}

// Keep the Wiki view and its JSON export on the same metric schema.
MiniAWikiUsage.prototype.wikiSnapshot = function(enabled) {
  return merge(this.snapshot("wiki"), {
    enabled: enabled,
    index: this.snapshot("index"),
    graph: this.snapshot("graph"),
    ontology: this.snapshot("ontology")
  })
}

// Reset counters in place because managers retain the session's collector.
MiniAWikiUsage.prototype.reset = function() {
  Object.keys(this._counters).forEach(function(group) {
    Object.keys(this._counters[group]).forEach(function(key) { this._counters[group][key].set(0) }, this)
  }, this)
}

// Preserve explicit boolean overrides when CLI values arrive as strings.
function __miniAWikiAdaptiveMode(value) {
  if (isUnDef(value)) return "auto"
  var mode = String(value).trim().toLowerCase()
  if (mode === "auto" || mode === "automatic") return "auto"
  if (mode === "true" || mode === "false") return mode === "true"
  throw new Error("Expected wikirepositoryadaptive=auto, true or false")
}

// Shared argument mapping. Entry points retain explicit access and model policies.
function __miniAWikiConfigFromArgs(args, overrides) {
  args = isMap(args) ? args : {}
  var backend = isString(args.wikibackend) ? args.wikibackend.trim().toLowerCase() : "fs"
  if (backend === "https") backend = "http"
  if (["fs", "s3", "s3fs", "es", "http"].indexOf(backend) < 0) backend = "fs"
  var graphOverrides = {}
  Object.keys(MiniAGraphBuild.reconcileDefaults).forEach(function(key) {
    var suffix = key === "embeddingMaxCalls" ? "embeddingmaxcalls" : key === "embeddingMaxComparisons" ? "embeddingmaxcomparisons" : key.toLowerCase()
    var name = "wikigraph" + suffix
    if (isDef(args[name])) graphOverrides[key] = args[name]
  })
  var cfg = { graphBuildOverrides: graphOverrides, fileallow: args.fileallow, access: args.wikiaccess, backend: backend, indexdir: args.wikiindexdir,
    s3artifactprefix: args.wikis3artifactprefix, s3artifactbundle: args.s3artifactbundle,
    usegraph: toBoolean(args.usewikigraph) === true || (isString(args.wikigraphfalkorhost) && args.wikigraphfalkorhost.trim().length > 0),
    graphTagPolicy: toBoolean(args.dreamwikisurgical) === true && toBoolean(args.usewikigraph) === true,
    graphModelAvailability: { main: isDef(args.model), decision: isDef(args.modeldec) },
    wikigraphsemantic: isDef(args.wikigraphsemantic) ? toBoolean(args.wikigraphsemantic) === true : __ }
  ;["wikiontology", "wikiontologyingest", "wikiontologydream", "wikiunifiedretrieval", "wikidiscoverygaps",
    "wikihttpindexurl", "wikihttptimeout", "wikiartifactrefreshsecs", "wikilexical", "wikiretrievalv2", "wikitelemetry", "wikiretrievalconfig",
    "wikisourceurl", "wikisourcefield", "wikisourceinline", "wikimetacache", "wikigraphcommunity", "wikigraphhintcap", "wikigraphsearchhints",
    "wikigraphmounts", "wikimountgraphttlms", "wikigraphcross", "wikigraphcrossjoin", "wikigraphcrosscap", "wikigraphcrossdepth",
    "wikigraphcrossmaxdf", "wikigraphcrossminkeylen", "wikigraphproximity", "wikigraphimplicitlinks", "wikigraphautoreconcile", "wikigraphautoreconcilemaxpages", "wikigraphautosave", "wikigraphsavedebouncems", "wikilintstreamthreshold", "wikilintmaxpairs"
  ].forEach(function(key) { cfg[key] = args[key] })
  // Keep one-shot model release data out of reusable wiki managers.
  var repository = {}
  ;["Search", "Structured", "Lexical", "Selection", "Coverage", "Blocks", "Neighbors"].forEach(function(suffix) {
    var value = args["wikirepository" + suffix.toLowerCase()]
    if (isDef(value)) repository["repository" + suffix] = toBoolean(value) === true
  })
  if (isDef(args.wikirepositoryadaptive)) repository.repositoryAdaptive = __miniAWikiAdaptiveMode(args.wikirepositoryadaptive)
  if (Object.keys(repository).length) cfg.repositoryOptions = repository
  cfg.wikigraphfalkor = { host: args.wikigraphfalkorhost, port: args.wikigraphfalkorport, graph: args.wikigraphfalkorgraph, user: args.wikigraphfalkoruser, pass: args.wikigraphfalkorpass }
  if (backend === "s3" || backend === "s3fs") {
    cfg.bucket = args.wikibucket; cfg.prefix = args.wikiprefix; cfg.url = args.wikiurl
    cfg.accessKey = args.wikiaccesskey; cfg.secret = args.wikisecret; cfg.region = args.wikiregion
    cfg.useVersion1 = args.wikiuseversion1; cfg.ignoreCertCheck = args.wikiignorecertcheck
  } else if (backend === "es") {
    cfg.esurl = args.wikiurl
    cfg.esindex = isString(args.wikiprefix) && args.wikiprefix.trim().length > 0 ? args.wikiprefix.trim() : "mini_a_wiki"
    cfg.esuser = args.wikiaccesskey; cfg.espass = args.wikisecret
  } else if (backend === "http") {
    cfg.url = args.wikiurl; cfg.accessKey = args.wikiaccesskey; cfg.secret = args.wikisecret
  }
  if (backend === "fs" || backend === "s3fs") cfg.root = isString(args.wikiroot) && args.wikiroot.trim().length > 0 ? args.wikiroot.trim() : "."
  Object.keys(overrides || {}).forEach(function(key) { cfg[key] = overrides[key] })
  return cfg
}


loadLib(__miniAPath("js/wiki/mini-a-wiki-retrieval.js"))

// ── Template version & helpers ────────────────────────────────────────────────

var __MINI_A_WIKI_AGENTS_VERSION = 6
var __MINI_A_WIKI_LEXICAL_SCHEMA_VERSION = 1
// Bumping this forces a one-time rebuild of any cached _metaFor() shard record
// whose stamp doesn't match, so new fields lifted out of frontmatter here start
// showing up in list(withMeta)/search decoration without a manual reindex.
var __MINI_A_WIKI_META_RECORD_VERSION = 3
var __MINI_A_WIKI_LEXICAL_LANGUAGES = [
  "arabic", "armenian", "basque", "bengali", "brazilian", "bulgarian", "catalan", "chinese", "cjk", "czech", "danish", "dutch", "english", "estonian", "finnish", "french", "galician", "german", "greek", "hindi", "hungarian", "indonesian", "irish", "italian", "latvian", "lithuanian", "norwegian", "persian", "polish", "portuguese", "romanian", "russian", "sorani", "spanish", "swedish", "tamil", "telugu", "thai", "turkish"
]

// Keep the on-disk index contract deliberately small and model-free. More
// expensive lexical features remain explicit opt-ins in wikilexical.
var __miniAWikiLexicalConfig = function(raw, wikiRoot, fileAccess) {
  var value = raw
  if (isUnDef(value) || value === null || (isString(value) && value.trim().length === 0)) value = { language: "english" }
  if (isString(value)) {
    try { value = af.fromJSSLON(value) } catch(e) { throw new Error("Invalid wikilexical configuration: expected SLON/JSON object: " + __miniAErrMsg(e)) }
  }
  if (!isMap(value)) throw new Error("Invalid wikilexical configuration: expected a SLON/JSON object")
  var allowed = { language: true, synonyms: true, synonymsfile: true, shingles: true, ngrams: true, queryexpansion: true, pseudorelevancefeedback: true }
  Object.keys(value).forEach(function(key) {
    if (allowed[String(key).toLowerCase()] !== true) throw new Error("Invalid wikilexical configuration: unsupported option '" + key + "'")
  })
  var language = isString(value.language) ? value.language.toLowerCase().trim() : "english"
  if (__MINI_A_WIKI_LEXICAL_LANGUAGES.indexOf(language) < 0) throw new Error("Invalid wikilexical language '" + String(value.language) + "'. Supported Lucene languages include english, french, german, portuguese and spanish.")
  var cfg = { language: language, synonyms: [], shingles: false, ngrams: false, queryExpansion: false, pseudoRelevanceFeedback: false }
  var normalizeRules = function(rules, source) {
    if (!isArray(rules)) throw new Error("Invalid wikilexical " + source + ": expected an array of synonym rules")
    return rules.map(function(rule, i) {
      var terms = isString(rule) ? rule.split(",") : rule
      if (!isArray(terms) || terms.length < 2 || !terms.every(function(t) { return isString(t) && t.trim().length > 0 })) throw new Error("Invalid wikilexical synonym rule at index " + i + " in " + source + ": use a comma-separated string or an array with at least two terms")
      return terms.map(function(t) { return t.trim().toLowerCase() })
    })
  }
  if (isDef(value.synonyms)) {
    cfg.synonyms = normalizeRules(value.synonyms, "synonyms")
  }
  var synonymsFile = isDef(value.synonymsFile) ? value.synonymsFile : value.synonymsfile
  if (isDef(synonymsFile)) {
    if (!isString(synonymsFile) || synonymsFile.trim().length === 0) throw new Error("Invalid wikilexical synonymsFile: expected a non-empty file path")
    var synonymsPath = synonymsFile.trim()
    if (!(new java.io.File(synonymsPath)).isAbsolute()) {
      var rootFile = isDef(wikiRoot) ? new java.io.File(String(wikiRoot)) : __
      if (isUnDef(rootFile) || !rootFile.isDirectory()) throw new Error("Invalid wikilexical synonymsFile: a relative path requires a filesystem wiki root")
      synonymsPath = rootFile.getCanonicalPath() + java.io.File.separator + synonymsPath
    }
    var synonymsJavaFile = new java.io.File(synonymsPath)
    if (!synonymsJavaFile.isFile()) throw new Error("Invalid wikilexical synonymsFile: file not found: " + synonymsPath)
    var synonymsRaw = io.readFileString(fileAccess ? fileAccess.assert(synonymsPath) : synonymsPath).trim()
    var fileRules
    try {
      fileRules = af.fromJSSLON(synonymsRaw)
    } catch(e) {
    }
    if (!isArray(fileRules)) fileRules = synonymsRaw.split(/\r?\n/).map(function(line) { return line.trim() }).filter(function(line) { return line.length > 0 && line.indexOf("#") !== 0 })
    cfg.synonyms = cfg.synonyms.concat(normalizeRules(fileRules, "synonymsFile"))
  }
  ;["shingles", "ngrams", "queryExpansion", "pseudoRelevanceFeedback"].forEach(function(key) {
    var sourceKey = key.toLowerCase()
    var provided = isDef(value[key]) ? value[key] : value[sourceKey]
    if (isDef(provided) && typeof provided !== "boolean") throw new Error("Invalid wikilexical " + key + ": expected boolean")
    if (isDef(provided)) cfg[key] = provided
  })
  return cfg
}

var __miniAWikiLexicalFingerprint = function(cfg) {
  var normalized = {
    language: cfg.language,
    synonyms: cfg.synonyms,
    shingles: cfg.shingles === true,
    ngrams: cfg.ngrams === true,
    queryExpansion: cfg.queryExpansion === true,
    pseudoRelevanceFeedback: cfg.pseudoRelevanceFeedback === true
  }
  return sha1(stringify(normalized, __, ""))
}

// These small helpers are deliberately standalone so callers can validate URL and
// bundle metadata behaviour without requiring a live HTTP or S3 service.
var __miniAWikiUrlJoin = function(base, path) {
  var b = isString(base) ? base.trim() : ""
  var p = isString(path) ? path.trim() : ""
  while (b.endsWith("/")) b = b.substring(0, b.length - 1)
  while (p.startsWith("/")) p = p.substring(1)
  return p.length > 0 ? b + "/" + p : b
}

var __miniAWikiBundleChanged = function(remote, local) {
  if (!isMap(remote) || !isMap(local)) return true
  if (isString(remote.etag) && remote.etag.length > 0) return remote.etag !== local.etag
  if (isString(remote.lastModified) && remote.lastModified.length > 0) return remote.lastModified !== local.lastModified
  return true
}

var __miniAWikiBundleEntryRelative = function(entry) {
  if (!isString(entry)) return __
  var value = String(entry).replace(/\\/g, "/")
  if (value.indexOf("..") >= 0 || value.startsWith("/")) return __
  if (value.indexOf(".mini-a-wiki-lucene/") === 0 || value.indexOf(".mini-a-wiki-graph/") === 0) return value
  return __
}

var __miniAWikiBasicAuth = function(accessKey, secret) {
  var raw = new java.lang.String(String(accessKey) + ":" + String(secret))
  return "Basic " + java.util.Base64.getEncoder().encodeToString(raw.getBytes("UTF-8"))
}

// ── Citation URL templating (wikisourceurl) ────────────────────────────────
// Handlebars is already used for MCP tool descriptions (oJobMCP's tplDesc/$t), so
// wikisourceurl reuses the same engine instead of inventing a syntax. Neither
// addOpenAFHelpers() nor addConditionalHelpers() is registered by templify() unless
// ow.template was previously undefined, so both are wired explicitly here. $escape
// (ow.template's built-in) only escapes quotes, not URL-unsafe characters, hence the
// three encoding helpers below.
var __miniAWikiTemplateHelpersReady = false
var __miniAWikiEnsureTemplateHelpers = function() {
  if (__miniAWikiTemplateHelpersReady) return
  ow.loadTemplate()
  ow.template.addOpenAFHelpers()
  ow.template.addConditionalHelpers()
  ow.template.addHelper("$encodeURI", function(v) { return encodeURI(String(v)) })
  ow.template.addHelper("$encodeURIComponent", function(v) { return encodeURIComponent(String(v)) })
  // per-segment percent-encoding that keeps "/" as a path separator
  ow.template.addHelper("$encodePath", function(v) { return String(v).split("/").map(encodeURIComponent).join("/") })
  __miniAWikiTemplateHelpersReady = true
}

// v1 stock fingerprint phrase — if AGENTS.md contains this verbatim it was never user-edited
var __MINI_A_WIKI_V1_STOCK_PHRASE = "This file defines how agents should read, distil, and contribute knowledge to this wiki."

var __miniAWikiAgentsTemplate = function(now) {
  return [
    "---",
    "title: Wiki Contribution Guidelines",
    "description: Rules and workflow for agents reading from and writing to this wiki.",
    "agentsVersion: " + __MINI_A_WIKI_AGENTS_VERSION,
    "created: " + now,
    "updated: " + now,
    "---",
    "",
    "<!-- mini-a:agents managed:start — content inside is overwritten on template upgrade -->",
    "",
    "# Wiki Contribution Guidelines",
    "",
    "## Quick start",
    "",
    "Start at [Wiki Home](index.md).",
    "",
    "1. **`context`** — call once to get a compact wiki overview before anything else.",
    "2. **`search`** — find compact candidates first. Do not read every hit.",
    "3. **`open` / `navigate`** — inspect metadata and headings before asking for content.",
    "4. **`read`** — retrieve one relevant section or range; use `grep` for exact names, IDs, and errors.",
    "5. **`write`** — distil and save knowledge. Fill all required frontmatter fields.",
    "6. **`lint`** — fix all error-severity issues before finishing.",
    "7. Never edit AGENTS.md, index.md, or log.md directly.",
    "",
    "## Operations in this surface",
    "",
    "Available agent action ops (`wiki op=\"...\"`):  ",
    "`context` · `retrieve` · `search` · `open` · `navigate` · `read` · `grep` · `related` · `list` · `browse` · `tree` · `backlinks` · `write` · `delete` · `move` · `init` · `lint` · `reindex` · `attach` · `detach` · `mounts`",
    "",
    "- `wiki op=\"context\"` — compact wiki overview (page count, sections, mounts, recent changes).",
    "- `wiki op=\"search\" query=\"...\"` — compact candidates with path/reference/title/summary and Lucene score when available.",
    "- `wiki op=\"retrieve\" query=\"...\"` — bounded Search → Inspect evidence with citations and inspectable score components.",
    "- `wiki op=\"open\" path=\"...\"` — inspect front matter, links, headings and ranges without body content.",
    "- `wiki op=\"navigate\" path=\"...\" section=\"...\"` — browse folders or heading relationships without body content.",
    "- `wiki op=\"read\" path=\"...\" section=\"...\"` — read one heading or range; bounded output has a continuation.",
    "- `wiki op=\"grep\" path=\"...\" pattern=\"...\"` — exact matching in a known page/folder with small context.",
    "- `wiki op=\"related\" path=\"...\"` — optional backlinks/graph follow-up when lexical evidence is insufficient.",
    "- `wiki op=\"list\"` — list pages; add `withMeta=true` for path+title+description+type+updated.",
    "- `wiki op=\"browse\"` — navigate section structure.",
    "- `wiki op=\"tree\"` — full hierarchy tree.",
    "- `wiki op=\"write\" path=\"...\" meta={...} body=\"...\"` — write or update a page.",
    "- `wiki op=\"delete\" path=\"...\"` — delete a page.",
    "- `wiki op=\"move\" from=\"...\" to=\"...\"` — move and rewrite all links.",
    "- `wiki op=\"init\" path=\"...\"` — create a section index.md.",
    "- `wiki op=\"lint\"` — health check; fix error-severity results.",
    "- `wiki op=\"attach\" name=\"...\" backend=\"fs\" root=\"...\"` — mount a read-only wiki at @name/.",
    "- `wiki op=\"detach\" name=\"...\"` — unmount.",
    "- `wiki op=\"mounts\"` — list active mounts.",
    "",
    "## Page schema",
    "",
    "Every page is a Markdown file with a YAML front-matter block.",
    "",
    "### Required front-matter fields",
    "",
    "```yaml",
    "---",
    "title: Human-readable title (string)",
    "description: One-sentence summary of the page (string)",
    "created: <ISO 8601 timestamp>",
    "updated: <ISO 8601 timestamp>   # refresh on every write",
    "type: concept | entity | comparison | summary | overview   # required by OKF; auto-filled to 'concept' if omitted",
    "---",
    "```",
    "",
    "`timestamp` is accepted as an alias of `updated` (OKF compatibility) — read as `updated` if `updated` is absent; written alongside `updated` on every save.",
    "",
    "### Optional front-matter fields",
    "",
    "```yaml",
    "tags: [tag1, tag2]              # lowercase slugs",
    "aliases: [alt-name]             # alternative names for search",
    "supersedes: path/to/old.md      # when this page replaces another",
    "status: draft | review | stable # omit for stable",
    "```",
    "",
    "### Provenance fields (set by the ingest pipeline)",
    "",
    "```yaml",
    "source: path/or/url             # the document this page was distilled from",
    "source_ref: <commit sha|origin> # repo commit or origin the source came from",
    "source_hash: <sha1>             # sha1 of the ingested source content",
    "ingested: <ISO 8601 timestamp>  # when the distillation ran",
    "```",
    "",
    "Pages carrying these fields are machine-ingested. Edit them freely, but expect a later",
    "ingest of a changed source to overwrite the page — record durable additions elsewhere.",
    "",
    "### Body conventions",
    "",
    "- Start with a single `# Title` heading matching `front-matter.title`.",
    "- Use `## Section` headings; never skip levels (h1 → h3 is wrong).",
    "- One concept per page. Split when a section exceeds ~300 words.",
    "- End with `## See also` listing related pages when relevant.",
    "",
    "## Ingestion workflow",
    "",
    "1. **Search first** — call search before creating anything. If a relevant page exists, update it.",
    "2. **Distil, do not dump** — extract the essential fact. Strip conversation context and ephemeral details.",
    "3. **One concept per page** — if knowledge spans multiple concepts, create one page per concept and link them.",
    "4. **Write or update:**",
    "   - New page: set `created` and `updated` to now.",
    "   - Existing page: update `updated`, preserve `created`.",
    "   - To supersede stale content: set `supersedes` in the new page and mark the old page body with `> **Superseded** — see [New Page](path.md)`.",
    "5. **Link** — add links from related pages. Use relative Markdown links or `[[Page Name]]` wiki-style links.",
    "6. **Lint** — run lint and fix all error-severity issues.",
    "",
    "## Retrieval conventions",
    "",
    "- Start with `context` to get a compact wiki overview before doing anything else.",
    "- Use `search` to find candidates; then `read` the most relevant result.",
    "- For long pages: call `read(path, countLines=true)` first, then `read(path, section=\"heading name\")` to fetch only what you need. Never read a full page when a section read suffices.",
    "- Use `browse` or `tree` to navigate folder structure when search does not surface results.",
    "- Use `read index.md` for the wiki entrypoint and catalog.",
    "- Prefer the most-recently-updated page when multiple pages cover similar ground.",
    "- Trust `status: stable` content; treat `status: draft` as provisional.",
    "",
    "## Folder structure (recommended, never enforced)",
    "",
    "Common folder names: `topics/`, `concepts/`, `entities/`, `comparisons/`.  ",
    "Use them when they fit; create others freely; never move pages just to match this taxonomy.  ",
    "Unfiled pages at the root are valid. Structure is emergent.",
    "",
    "## Attached wikis (read-only mounts)",
    "",
    "Other wikis may be mounted read-only. Mounted pages appear as `@name/path.md`.",
    "- Search, read, browse, and tree span all mounts automatically.",
    "- Writes always go to the primary wiki. `write @name/...` is rejected.",
    "- See `## Attached wikis` in `index.md` for a list of active mounts.",
    "- Each mount's home is readable via `read \"@name/index.md\"`.",
    "- When the wiki graph is enabled, related-page hints and `graph op=\"cross\"` can surface pages inside a mount via shared links, tags, aliases, or concepts — even without a lexical hit there.",
    "",
    "## Linking",
    "",
    "- Use relative Markdown links: `[Page Title](path/to/page.md)`.",
    "- Wiki-style links: `[[Page Title]]` (auto-slugified, root-relative).",
    "- Cross-wiki links to mounts: `@name/path.md` — resolved against the named mount.",
    "",
    "## log.md",
    "",
    "`log.md` is an append-only journal of all write, delete, and move operations.  ",
    "Never write to it directly. Read it to see recent changes.",
    "",
    "## index.md",
    "",
    "`index.md` (root and per-section) is a catalog of pages with summaries and section links.  ",
    "It is regenerated by the wiki dream apply pass. Run the dream to refresh it.",
    "",
    "## Content rules",
    "",
    "- Write concise, factual, durable content. State the fact once; link rather than restate.",
    "- Do not contradict existing pages without first marking the old content as superseded.",
    "- Do not duplicate information that already exists on another page — link instead.",
    "- Use neutral, encyclopaedic tone. No first-person ('I found…', 'we decided…').",
    "",
    "## Writing style — write like a plain reference, not an AI",
    "",
    "- Use plain verbs: `is` / `has`, not \"serves as\", \"stands as\", \"boasts\", \"features\".",
    "- Cut puffery: no \"pivotal\", \"crucial\", \"rich tapestry\", \"groundbreaking\", \"marks a turning point\", \"underscores\".",
    "- Drop trailing \"-ing\" significance clauses (\"…, highlighting its importance\").",
    "- No negative parallelism: avoid \"not only X but also Y\" / \"not X, but Y\".",
    "- Attribute specifically or not at all — no \"experts say\", \"some critics\", \"studies show\".",
    "- Avoid rule-of-three padding and forced synonym-swapping; repeat the plain term.",
    "- No editorialising wrap-ups or future speculation without sources.",
    "- Formatting: sentence-case headings; bold only for first-use definitions; straight quotes; minimal em dashes; no emoji; never skip heading levels.",
    "",
    "## Lint",
    "",
    "- Run lint before finishing to check for broken links, orphan pages, and stale content.",
    "- Fix all error-severity issues.",
    "- Address warning-severity issues where possible.",
    "- info-severity issues (near-duplicates, stale pages) are advisory; use judgement.",
    "",
    "<!-- mini-a:agents managed:end -->",
  ].join("\n")
}

var __miniAWikiIndexRootTemplate = function(now) {
  return [
    "---",
    "title: Wiki Home",
    "description: Main entrypoint and table of contents for this wiki.",
    "created: " + now,
    "updated: " + now,
    "tags:",
    "  - home",
    "  - index",
    "---",
    "",
    "# Wiki Home",
    "",
    "Main entrypoint for this wiki. Start with `context` or search, then read the most relevant page.",
    "",
    "## Start here",
    "",
    "- [AGENTS.md](AGENTS.md) — contribution rules, page schema, and workflow for agents.",
    "- [log.md](log.md) — append-only journal of recent writes and moves.",
    "",
    "## Sections",
    "",
    "- Add section index links here as the wiki grows.",
    "",
    "## Pages",
    "",
    "- Add top-level page links here.",
    "",
    "## Recent",
    "",
    "- See [log.md](log.md) for recent changes.",
  ].join("\n")
}

var __miniAWikiLogTemplate = function(now) {
  return [
    "---",
    "title: Wiki Log",
    "description: Append-only journal of wiki write, delete, and move operations.",
    "created: " + now,
    "updated: " + now,
    "tags:",
    "  - log",
    "---",
    "",
    "# Wiki Log",
    "",
    "Append-only. Do not edit this file directly.",
  ].join("\n")
}

var MiniAWikiManager = function(config, loggerFn, auditFn) {
  this._logFn  = isFunction(loggerFn) ? loggerFn : function() {}
  this._auditFn = isFunction(auditFn) ? auditFn : function() {}
  this._config = {}
  this._backend = __
  this.configure(config)
}

// Resolve mounts before constructing any filesystem backend. Invalid configuration
// fails closed; an empty list preserves the ordinary primary default.
var __miniAWikiPrimaryConfig = function(config, root, mountsRaw) {
  var cfg = merge({}, config), mounts = mountsRaw
  if (isString(mounts)) {
    if (!mounts.trim()) mounts = []
    else {
      try { mounts = JSON.parse(mounts) } catch(notJson) {
        try { mounts = af.fromJSSLON(mounts) } catch(e) { throw new Error("Invalid wikimounts configuration: " + __miniAErrMsg(e)) }
      }
    }
  }
  if (isUnDef(mounts) || mounts === null) mounts = []
  if (isMap(mounts)) mounts = [mounts]
  if (!isArray(mounts) || !mounts.every(function(m) { return isMap(m) && isString(m.name) && m.name.trim().length > 0 })) {
    throw new Error("Invalid wikimounts configuration: expected an array of named mounts")
  }
  var backend = isString(cfg.backend) ? cfg.backend.toLowerCase().trim() : "fs"
  cfg.__catalog = ["s3", "s3fs", "es", "http", "https"].indexOf(backend) < 0 && !(isString(root) && root.trim()) && mounts.length > 0
  cfg.__primaryMounts = mounts
  if (cfg.__catalog) { delete cfg.root; cfg.access = "ro" }
  return cfg
}

var __miniAWikiCreatePrimary = function(cfg, loggerFn, auditFn) {
  var manager = new MiniAWikiManager(cfg, loggerFn, auditFn)
  ;(cfg.__primaryMounts || []).forEach(function(mc) {
    var result = manager.attach(mc.name, merge({}, mc))
    if (!result.ok) manager._logFn("warn", "mount failed for @" + mc.name + ": " + result.error)
    else manager._logFn("info", "mounted @" + mc.name + (isNumber(result.pages) ? " (" + result.pages + " pages)" : ""))
  })
  return manager
}

MiniAWikiManager.prototype._readOnlyError = function(message) {
  return this._catalog ? "generated wiki catalog is read-only; configure wikiroot for persistent storage (wikiroot=. uses the current directory)" : (message || "wiki is read-only")
}

MiniAWikiManager.prototype._catalogIndex = function() {
  var escape = function(value) { return String(value || "").replace(/[\r\n]+/g, " ").replace(/[&<>\[\]\\]/g, function(c) { return "&#" + c.charCodeAt(0) + ";" }) }
  var lines = ["---", "title: Wiki Mount Catalog", "description: Generated read-only catalog of attached wikis.", "type: overview", "---", "", "# Wiki Mount Catalog", "", "Generated read-only primary wiki. Configure wikiroot for persistent storage.", ""]
  this._mounts.forEach(function(m) {
    var index, description = m.description
    try { index = m.manager.read("index.md") } catch(ignore) {}
    if (!description && index && index.meta) description = index.meta.description
    lines.push("- [" + escape(m.label || m.name) + "](@" + m.name + "/" + (index ? "index.md" : "") + ")" + (description ? " — " + escape(description) : ""))
  })
  if (!this._mounts.length) lines.push("No wikis are currently attached.")
  return lines.join("\n") + "\n"
}

MiniAWikiManager.prototype._makeCatalogBackend = function() {
  var self = this
  return {
    list: function(prefix) { return !prefix || "index.md".indexOf(prefix) === 0 ? ["index.md"] : [] },
    exists: function(path) { return path === "index.md" },
    read: function(path) { return path === "index.md" ? self._catalogIndex() : __ },
    write: function() { throw new Error(self._readOnlyError()) },
    delete: function() { throw new Error(self._readOnlyError()) }
  }
}

// Best-effort hook for backends that fetch page content from an external
// store (s3, http, es). Never lets a caller-supplied audit callback break
// retrieval. `identifier` is the backend-resolved location (s3://bucket/key,
// full URL, es:index/path) -- distinct from `path`, the wiki-relative path.
MiniAWikiManager.prototype._auditRetrieval = function(backend, identifier, path, ok, bytes, details) {
  try { this._auditFn(merge({ backend: backend, identifier: identifier, path: path, ok: ok === true, bytes: isNumber(bytes) ? bytes : 0 }, isMap(details) ? details : {})) } catch(e) {}
}

// Transport audit records describe the bytes actually represented by a text
// payload, not JavaScript UTF-16 code units. Keep timing measurement beside the
// backend boundary so source, archive and remote reads have one comparable
// protocol-accounting shape. Auditing remains best effort through _auditRetrieval.
var __miniAWikiAuditBytes = function(value) {
  return isString(value) ? Number(new java.lang.String(String(value)).getBytes("UTF-8").length) : 0
}
var __miniAWikiAuditMillis = function(started) {
  return (Number(java.lang.System.nanoTime()) - started) / 1000000
}


MiniAWikiManager.prototype._indexMeta = function() {
  return {
    hiddenNames: [
      ".mini-a-wiki-lucene.lock",
      ".mini-a-wiki-meta",
      ".mini-a-wiki-graph"
    ]
  }
}

MiniAWikiManager.prototype._isHiddenPath = function(path) {
  var p = isString(path) ? String(path).trim() : ""
  if (p.length === 0) return false
  var bn = p.split("/").pop()
  var meta = this._indexMeta()
  return p.split("/").some(function(part) { return /^\.mini-a-wiki-(serving|bundles|legacy|state|ingest|absorb|maintenance|folders|move|meta|lucene|graph)(?:$|\.)/.test(part) }) || meta.hiddenNames.indexOf(p) >= 0 || meta.hiddenNames.indexOf(bn) >= 0
}

MiniAWikiManager.prototype._isSearchExcludedPath = function(path) {
  var p = isString(path) ? String(path).trim() : ""
  if (p.length === 0) return false
  if (this._isHiddenPath(p)) return true
  var bn = p.split("/").pop()
  if (bn === "AGENTS.md" || bn === "index.md" || bn === "log.md") return true
  if (p.indexOf("/.mini-a-wiki-graph/") >= 0 || p.indexOf("/.mini-a-wiki-graph") === 0) return true
  return p.split("/").some(function(part) { return part.length > 0 && part.charAt(0) === "." })
}

// Control pages are source-backed navigation/rules, never passage-search evidence.
MiniAWikiManager.prototype._isControlPage = function(path) {
  try { path = this._normalizeRetrievalPath(path) } catch(e) { return false }
  if (this._isHiddenPath(path) || path.split("/").some(function(part) { return part.charAt(0) === "." })) return false
  return ["AGENTS.md", "index.md", "log.md"].indexOf(path.split("/").pop()) >= 0
}

MiniAWikiManager.prototype._safeListPages = function(prefix) {
  this._maybeRefreshArtifactBundle()
  var self = this
  return this._backend.list(prefix).filter(function(p) {
    return isString(p) && p.endsWith('.md') && !self._isHiddenPath(p)
  })
}

MiniAWikiManager.prototype._ensureIndexRuntime = function() {
  this._metaShards = isMap(this._metaShards) ? this._metaShards : {}
  this._metaDirty = isMap(this._metaDirty) ? this._metaDirty : {}
  this._luceneChannel = isString(this._luceneChannel) ? this._luceneChannel : ""
  this._luceneFallbackWarned = this._luceneFallbackWarned === true
  this._luceneNeedsRebuild = this._luceneNeedsRebuild === true
  this._lexicalReadOnlyWarned = this._lexicalReadOnlyWarned === true
  this._stats = isMap(this._stats) ? this._stats : { luceneFullRebuilds: 0, luceneSets: 0, luceneUnsets: 0, metaHits: 0, metaMisses: 0 }
}

MiniAWikiManager.prototype._getBackendIdentity = function() {
  if (this._catalog) return "catalog"
  if (this._backendType === "s3" || this._backendType === "s3fs") {
    return "s3|" + (this._config.bucket || "") + "|" + (this._config.prefix || "")
  }
  if (this._backendType === "es") {
    return "es|" + (this._config.esurl || "") + "|" + (this._config.esindex || "")
  }
  if (this._backendType === "http") return "http|" + (this._config.url || "")
  return "fs|" + (isObject(this._backend) && isString(this._backend.root) ? this._backend.root : ".")
}

MiniAWikiManager.prototype._getIndexRoot = function() {
  if (this._catalog) throw new Error(this._readOnlyError())
  if (this._archiveRoot && isString(this._config.indexdir) && this._config.indexdir.trim().length) return this._config.indexdir.trim()
  if (this._backendType === "fs" || this._backendType === "s3fs") return this._backend.root
  if (isString(this._config.indexdir) && this._config.indexdir.trim().length > 0) return this._config.indexdir.trim()
  var home = String(java.lang.System.getProperty("user.home") || ".")
  return home + "/.mini-a/wiki-index/" + sha1(this._getBackendIdentity())
}

// Include legacy and independent-scope journals in every recovery/read guard.
MiniAWikiManager.prototype._ingestJournalPaths = function() {
  if (this._catalog) return []
  var root = String(new java.io.File(this._getIndexRoot() + "/.mini-a-wiki-ingest").getCanonicalPath()), paths = []
  if (io.fileExists(root + "/journal.json")) paths.push(root + "/journal.json")
  if (io.fileExists(root + "/journals")) {
    var files = new java.io.File(root + "/journals").listFiles()
    if (files === null) throw new Error("ingestion journal directory is unreadable")
    for (var i = 0; i < files.length; i++) {
      if (String(files[i].getName()).match(/\.json$/)) {
        if (!files[i].isFile()) throw new Error("invalid ingestion journal entry")
        paths.push(String(files[i].getPath()))
      }
    }
  }
  return paths.sort()
}

MiniAWikiManager.prototype._ensureIndexRoot = function() {
  var root = this._getIndexRoot()
  // read-only wikis never create index storage: they consume whatever already exists
  if (this._access !== "rw") return root
  try { if (!io.fileExists(root)) io.mkdir(root) } catch(e) {}
  return root
}

MiniAWikiManager.prototype._metaRoot = function() {
  return this._ensureIndexRoot() + "/.mini-a-wiki-meta"
}

MiniAWikiManager.prototype._metaShardKey = function(path) {
  return sha1(String(path || "")).substring(0, 1)
}

MiniAWikiManager.prototype._metaShardPath = function(shardKey) {
  return this._metaRoot() + "/shard-" + shardKey + ".json"
}

MiniAWikiManager.prototype._loadMetaShard = function(shardKey) {
  this._ensureIndexRuntime()
  if (isMap(this._metaShards[shardKey])) return this._metaShards[shardKey]
  if (this._access === "rw") {
    try {
      var root = this._metaRoot()
      if (!io.fileExists(root)) io.mkdir(root)
    } catch(e) {}
  }
  var shard = {}
  try {
    var path = this._metaShardPath(shardKey)
    if (io.fileExists(path)) {
      var parsed = af.fromJson(io.readFileString(path))
      if (isMap(parsed)) shard = parsed
    }
  } catch(ignoreLoad) {}
  this._metaShards[shardKey] = shard
  return shard
}

MiniAWikiManager.prototype._saveMetaShard = function(shardKey) {
  this._ensureIndexRuntime()
  // read-only wikis keep the shard in memory only; never write into the source tree
  if (this._access !== "rw") { this._metaDirty[shardKey] = false; return }
  if (this._metaDirty[shardKey] !== true) return
  try {
    var root = this._metaRoot()
    if (!io.fileExists(root)) io.mkdir(root)
    io.writeFileString(this._metaShardPath(shardKey), stringify(this._metaShards[shardKey] || {}, __, ""))
    this._metaDirty[shardKey] = false
  } catch(e) {
    this._logFn("warn", "Failed to persist wiki metadata shard: " + __miniAErrMsg(e))
  }
}

MiniAWikiManager.prototype._buildPageRecord = function(path, raw, parsed) {
  var meta = isMap(parsed && parsed.meta) ? parsed.meta : {}
  var body = isString(parsed && parsed.body) ? parsed.body : ""
  var lines = body.split(/\r?\n/)
  var headings = []
  for (var i = 0; i < lines.length; i++) {
    var m = String(lines[i] || "").match(/^(#{1,6})\s+(.+)$/)
    if (m) headings.push({ level: m[1].length, text: String(m[2] || "").trim() })
  }
  // Skill-aware fields (mini-a.skill/v1-compatible frontmatter, see docs/VIRTUAL-SKILLS.md).
  // These are lifted generically -- any wiki page carrying them (not just type:skill
  // pages) gets them cached too, so a page authored before this metadata existed is
  // indistinguishable from one that simply omits it (all fall back to "" / [] / {}).
  var appliesToRaw = isDef(meta.applies_to) ? meta.applies_to : meta.appliesTo
  var intentRaw    = isDef(meta.intent) ? meta.intent : meta.intents
  return {
    path: path,
    meta: meta,
    body: body,
    raw: raw,
    links: this.extractLinks(body),
    record: {
      _mv: __MINI_A_WIKI_META_RECORD_VERSION,
      hash: sha1(String(raw || "")),
      mtime: __,
      size: String(raw || "").length,
      title: isString(meta.title) ? meta.title : path,
      description: isString(meta.description) ? meta.description : "",
      type: isString(meta.type) ? meta.type : "",
      updated: isDef(meta.updated) ? String(meta.updated) : "",
      tags: isArray(meta.tags) ? clone(meta.tags) : [],
      aliases: isArray(meta.aliases) ? clone(meta.aliases) : [],
      supersedes: isString(meta.supersedes) ? meta.supersedes : "",
      links: this.extractLinks(body),
      headings: headings,
      // ── skill-aware (additive; empty/absent on ordinary knowledge pages) ──
      schema     : isString(meta.schema) ? meta.schema : "",
      skillId    : isString(meta.id) ? meta.id : "",
      skillDependencies: [].concat(meta.depends_on || [], meta.dependsOn || [], meta.dependencies || []).filter(value => isString(value)),
      name       : isString(meta.name) ? meta.name : "",
      intent     : isArray(intentRaw) ? clone(intentRaw) : (isString(intentRaw) ? [intentRaw] : []),
      appliesTo  : isArray(appliesToRaw) ? clone(appliesToRaw) : (isString(appliesToRaw) ? [appliesToRaw] : []),
      requires   : isMap(meta.requires) ? clone(meta.requires) : {},
      compatibility: isMap(meta.compatibility) ? clone(meta.compatibility) : {},
      risk       : isString(meta.risk) ? meta.risk.toLowerCase() : "",
      trust      : isMap(meta.trust) ? clone(meta.trust) : {},
      version    : isDef(meta.version) ? String(meta.version) : ""
    }
  }
}

MiniAWikiManager.prototype._metaReadFastInfo = function(path) {
  if (this._backendType !== "fs" && this._backendType !== "s3fs") return __
  try {
    var base = this._backend.root
    var full = new java.io.File(base, path)
    if (!full.exists() || !full.isFile()) return __
    return { mtime: Number(full.lastModified()), size: Number(full.length()) }
  } catch(e) {
    return __
  }
}

MiniAWikiManager.prototype._metaFor = function(path, rawOpt, parsedOpt) {
  if (this._config.maintenanceSourceOnly === true) {
    var raw = this._backend.read(path)
    return isString(raw) ? this.parseFrontmatter(raw).meta : __
  }
  this._ensureIndexRuntime()
  if (this._catalog || this._config.wikimetacache === false) {
    var rawDirect = isString(rawOpt) ? rawOpt : this._backend.read(path)
    if (!isString(rawDirect)) return __
    var parsedDirect = isMap(parsedOpt) ? parsedOpt : this.parseFrontmatter(rawDirect)
    return this._buildPageRecord(path, rawDirect, parsedDirect).record
  }
  var shardKey = this._metaShardKey(path)
  var shard = this._loadMetaShard(shardKey)
  var fast = this._metaReadFastInfo(path)
  var cached = isMap(shard[path]) ? shard[path] : __
  if (isMap(cached) && isMap(fast) && cached.mtime === fast.mtime && cached.size === fast.size
      && cached._mv === __MINI_A_WIKI_META_RECORD_VERSION) {
    this._stats.metaHits++
    return cached
  }
  var raw = isString(rawOpt) ? rawOpt : this._backend.read(path)
  if (!isString(raw)) return cached
  var parsed = isMap(parsedOpt) ? parsedOpt : this.parseFrontmatter(raw)
  var built = this._buildPageRecord(path, raw, parsed).record
  if (isMap(fast)) {
    built.mtime = fast.mtime
    built.size = fast.size
  }
  shard[path] = built
  this._metaDirty[shardKey] = true
  this._saveMetaShard(shardKey)
  this._stats.metaMisses++
  return built
}

// deferSave skips the per-call _saveMetaShard flush — batch callers (e.g.
// _readAllPageDocs) set it and flush each touched shard once afterwards, instead
// of rewriting the whole shard JSON on every single page.
MiniAWikiManager.prototype._metaUpdate = function(path, raw, parsed, deferSave) {
  this._ensureIndexRuntime()
  if (this._config.wikimetacache === false) return __
  var built = this._buildPageRecord(path, raw, parsed).record
  var fast = this._metaReadFastInfo(path)
  if (isMap(fast)) {
    built.mtime = fast.mtime
    built.size = fast.size
  }
  var shardKey = this._metaShardKey(path)
  this._loadMetaShard(shardKey)[path] = built
  this._metaDirty[shardKey] = true
  if (deferSave !== true) this._saveMetaShard(shardKey)
  return built
}

MiniAWikiManager.prototype._metaRemove = function(path) {
  this._ensureIndexRuntime()
  if (this._config.wikimetacache === false) return
  var shardKey = this._metaShardKey(path)
  var shard = this._loadMetaShard(shardKey)
  if (isMap(shard) && isDef(shard[path])) {
    delete shard[path]
    this._metaDirty[shardKey] = true
    this._saveMetaShard(shardKey)
  }
}

MiniAWikiManager.prototype._luceneChName = function() {
  return "__mini_a_wiki_searchdb_" + sha1(this._getLuceneIndexPath()).substring(0, 8)
}

// _luceneIndexExists: true when a usable Lucene index is already on disk. Used to keep
// read-only wikis from creating (and locking) an index they are not allowed to maintain.
MiniAWikiManager.prototype._luceneIndexExists = function() {
  try {
    var idxPath = this._getLuceneIndexPath()
    if (!io.fileExists(idxPath)) return false
    var listing = io.listFiles(idxPath)
    var files = isMap(listing) && isArray(listing.files) ? listing.files : []
    return files.some(function(f) { return isString(f.filename) && f.filename.indexOf("segments") === 0 })
  } catch(e) {
    return false
  }
}

// Reuse installed adapter primitives with an explicitly read-only channel view.
// None of these helpers registers a channel or calls __ensureChannel/IndexWriter.
MiniAWikiManager.prototype._queryLexicalComponents = function(searcher, primary, query, limit) {
  var adapter = ow.ch.__types.searchdb, options = adapter.__lexicalOptions(this._luceneLexicalOptions()), L = Packages.org.apache.lucene
  var required = ["__enhancedComponent", "__synonymQuery", "__fuseLexical", "__customAnalyzer"]
  if (!required.every(function(k) { return isFunction(adapter[k]) })) throw new Error("lexical-query-capability-unavailable")
  var view = { options: { idField: "id", contentField: "content", payloadField: "payload", schema: {}, facetFields: [] }, primaryAnalyzer: primary }, sets = {}, analyzers = [], count = Math.min(100, Math.max(limit, 20)), parser = new L.queryparser.classic.QueryParser("content", primary), base = parser.parse(query)
  searcher.setSimilarity(new L.search.similarities.BM25Similarity(Number(options.bm25.k1), Number(options.bm25.b)))
  try {
    if (options.synonyms.enabled) { var synonyms = adapter.__synonymQuery(view, query, options); if (synonyms) { var combined = new L.search.BooleanQuery.Builder(); combined.add(base, L.search.BooleanClause.Occur.SHOULD); combined.add(synonyms, L.search.BooleanClause.Occur.SHOULD); base = combined.build() } }
    sets.baseLexical = adapter.__enhancedComponent(view, searcher, base, count)
    if (options.phrases.enabled) { var pp = new L.queryparser.classic.QueryParser("content__phrase", primary); pp.setPhraseSlop(Number(options.phrases.slop)); sets.phrase = adapter.__enhancedComponent(view, searcher, pp.parse('"' + L.queryparser.classic.QueryParser.escape(query) + '"'), count) }
    ;[{ option: "shingles", field: "content__shingle", type: "shingle", key: "shingle" }, { option: "characterNGrams", field: "content__ngram", type: "ngram", key: "ngram" }].forEach(function(spec) {
      if (!options[spec.option].enabled) return
      var analyzer = adapter.__customAnalyzer(spec.type, options); analyzers.push(analyzer)
      var p = new L.queryparser.classic.QueryParser(spec.field, analyzer)
      sets[spec.key] = adapter.__enhancedComponent(view, searcher, p.parse(L.queryparser.classic.QueryParser.escape(query)), count)
    })
    if (options.queryExpansion.enabled || options.pseudoRelevanceFeedback.enabled) {
      var mlt = new L.queries.mlt.MoreLikeThis(searcher.getIndexReader()), fields = java.lang.reflect.Array.newInstance(java.lang.String, 1); fields[0] = "content"
      mlt.setAnalyzer(primary); mlt.setFieldNames(fields); mlt.setMinTermFreq(Number(options.pseudoRelevanceFeedback.minTermFreq)); mlt.setMinDocFreq(Number(options.queryExpansion.minDocFreq)); mlt.setMaxQueryTerms(Number(options.queryExpansion.maxTerms))
      var expansion
      if (options.pseudoRelevanceFeedback.enabled && sets.baseLexical.length) {
        var eb = new L.search.BooleanQuery.Builder(); mlt.setMinDocFreq(Number(options.pseudoRelevanceFeedback.minDocFreq)); mlt.setMaxQueryTerms(Number(options.pseudoRelevanceFeedback.maxTerms))
        for (var i = 0; i < Math.min(Number(options.pseudoRelevanceFeedback.topDocuments), sets.baseLexical.length); i++) eb.add(mlt.like(sets.baseLexical[i].docId), L.search.BooleanClause.Occur.SHOULD)
        expansion = eb.build()
      } else expansion = mlt.like("content", new java.io.StringReader(query))
      sets.expansion = adapter.__enhancedComponent(view, searcher, expansion, count)
    }
    return adapter.__fuseLexical(view, sets, options, limit, true, true).map(function(hit) {
      hit.id = String(hit.id); hit.content = String(hit.content || "")
      var component = hit.explanation.components.baseLexical
      if (component) hit.nativeScore = Number(component.rawScore)
      hit.rankScore = Number(hit.score); hit.scoreComponents = {}
      Object.keys(hit.scoreDetails).forEach(function(k) { if (k !== "fused" && hit.scoreDetails[k]) hit.scoreComponents[k] = hit.scoreDetails[k] })
      hit.retrievalMethod = "lexical"; delete hit.scoreDetails; return hit
    })
  } finally { analyzers.forEach(function(analyzer) { analyzer.close() }) }
}

// _luceneQueryReadOnly: queries an existing Lucene index through a bare DirectoryReader.
// No IndexWriter is opened, so no write.lock is taken and nothing is created on disk.
// Reads the searchdb channel schema (id / content / payload) rather than the addFile schema.
MiniAWikiManager.prototype._luceneQueryReadOnly = function(query, limit) {
  if (!this._ensureLucene()) throw new Error("Lucene unavailable")
  if (!this._luceneIndexExists()) throw new Error("Lucene index missing")
  var max = isNumber(limit) && limit > 0 ? limit : 20
  var dir = __, reader = __, analyzer = __
  var out = []
  try {
    var L = Packages.org.apache.lucene
    dir = L.store.FSDirectory.open(java.nio.file.Paths.get(this._getLuceneIndexPath()))
    reader = L.index.DirectoryReader.open(dir)
    var searcher = new L.search.IndexSearcher(reader)
    var status = this._lexicalManifestStatus()
    var adapter = ow.ch.__types.searchdb
    var published = status.manifest || this._lexicalManifest()
    if (isMap(published) && published.schemaVersion === __MINI_A_WIKI_LEXICAL_SCHEMA_VERSION && isMap(published.lexical)) {
      if (!isFunction(adapter.__toAnalyzer)) throw new Error("Lucene analyzer capability unavailable for published lexical contract")
      analyzer = adapter.__toAnalyzer({ analyzer: published.lexical.language })
    } else {
      // Legacy manifests describe ordinary StandardAnalyzer artifacts.
      analyzer = new L.analysis.standard.StandardAnalyzer()
    }
    if (status.compatible && (this._lexicalConfig.synonyms.length || ["shingles", "ngrams", "queryExpansion", "pseudoRelevanceFeedback"].some(function(k) { return this._lexicalConfig[k] === true }, this))) return this._queryLexicalComponents(searcher, analyzer, query, max)
    var parsed = new L.queryparser.classic.QueryParser("content", analyzer).parse(query)
    var hits = searcher.search(parsed, max)
    var scoreDocs = hits.scoreDocs
    for (var i = 0; i < scoreDocs.length; i++) {
      var doc = this._luceneStoredDoc(searcher, scoreDocs[i].doc)
      if (isUnDef(doc) || doc == null) continue
      var payload = {}
      try { payload = af.fromJson(String(doc.get("payload") || "{}")) } catch(ep) { payload = {} }
      out.push({
        id     : String(doc.get("id") || ""),
        content: isDef(doc.get("content")) ? String(doc.get("content")) : "",
        payload: isMap(payload) ? payload : {},
        score  : Number(scoreDocs[i].score)
      })
    }
  } catch(e) {
    this._logFn("warn", "Read-only Lucene query failed: " + __miniAErrMsg(e))
    throw e
  } finally {
    try { if (isDef(analyzer) && analyzer != null) analyzer.close() } catch(ignoreA) {}
    try { if (isDef(reader) && reader != null) reader.close() } catch(ignoreR) {}
    try { if (isDef(dir) && dir != null) dir.close() } catch(ignoreD) {}
  }
  return out
}

MiniAWikiManager.prototype._luceneListAllReadOnly = function(prefix) {
  if (!this._ensureLucene() || !this._luceneIndexExists()) return []
  var pfx = isString(prefix) ? prefix.trim() : ""
  var dir = __, reader = __, out = [], seen = {}
  try {
    var L = Packages.org.apache.lucene
    dir = L.store.FSDirectory.open(java.nio.file.Paths.get(this._getLuceneIndexPath()))
    reader = L.index.DirectoryReader.open(dir)
    var searcher = new L.search.IndexSearcher(reader)
    var live = L.index.MultiBits.getLiveDocs(reader)
    for (var i = 0; i < reader.maxDoc(); i++) {
      if (isDef(live) && live != null && !live.get(i)) continue
      var doc = this._luceneStoredDoc(searcher, i)
      var id = isDef(doc) && doc != null ? String(doc.get("id") || "") : ""
      if (id.length > 0 && id.endsWith(".md") && id.indexOf(pfx) === 0 && seen[id] !== true) { seen[id] = true; out.push(id) }
    }
  } catch(e) {
    this._logFn("warn", "Read-only Lucene listing failed: " + __miniAErrMsg(e))
    return []
  } finally {
    try { if (isDef(reader) && reader != null) reader.close() } catch(ignoreR) {}
    try { if (isDef(dir) && dir != null) dir.close() } catch(ignoreD) {}
  }
  return out.sort()
}

// _luceneStoredDoc: stored-fields accessor across Lucene versions (storedFields() vs doc()).
MiniAWikiManager.prototype._luceneStoredDoc = function(searcher, docId) {
  try {
    if (isDef(searcher.storedFields) && typeof searcher.storedFields === "function") {
      var sf = searcher.storedFields()
      if (isDef(sf) && sf != null && typeof sf.document === "function") return sf.document(docId)
    }
  } catch(e) {}
  try { if (typeof searcher.doc === "function") return searcher.doc(docId) } catch(e2) {}
  return __
}

MiniAWikiManager.prototype._openLucene = function() {
  if (!this._ensureLucene()) return __
  // $ch(...).create("searchdb") always opens an IndexWriter (CREATE_OR_APPEND), which would
  // take the write lock and create the index directory. Read-only wikis must never get here;
  // they query through _luceneQueryReadOnly instead.
  if (this._access !== "rw") return __
  this._ensureIndexRuntime()
  var chName = this._luceneChName()
  if (this._luceneChannel === chName) return chName
  try {
    $ch(chName).create("searchdb", this._luceneOptions())
    this._luceneChannel = chName
    return chName
  } catch(e) {
    var msg = __miniAErrMsg(e)
    if (msg.toLowerCase().indexOf("lock") >= 0 || msg.indexOf("LockObtainFailedException") >= 0) {
      if (this._luceneFallbackWarned !== true) {
        this._logFn("warn", "Lucene writer lock held by another process; skipping incremental updates until it is released.")
        this._luceneFallbackWarned = true
      }
      // There is no safe per-operation writer when another process owns the
      // directory lock. Never return a fake channel name: callers would pass
      // it to $ch() and hide the actual lock with an unrelated channel error.
      return __
    }
    throw e
  }
}

MiniAWikiManager.prototype._closeLucene = function(chName) {
  var name = isString(chName) && chName.length > 0 ? chName : this._luceneChannel
  if (!isString(name) || name.length === 0) return
  try { $ch(name).destroy() } catch(ignoreDestroy) {}
  if (name === this._luceneChannel) this._luceneChannel = ""
}

MiniAWikiManager.prototype._isLuceneIndexCompatibilityError = function(e) {
  var msg = __miniAErrMsg(e).toLowerCase()
  return msg.indexOf("indexformattoooldexception") >= 0 ||
    msg.indexOf("format version is not supported") >= 0 ||
    msg.indexOf("could not load codec") >= 0 ||
    msg.indexOf("lucene-backward-codecs.jar") >= 0
}

MiniAWikiManager.prototype._handleLuceneIncrementalFailure = function(op, e) {
  this._luceneNeedsRebuild = true
  var msg = __miniAErrMsg(e)
  if (this._isLuceneIndexCompatibilityError(e)) {
    this._logFn("warn", "Failed incremental Lucene " + op + " due to incompatible index; rebuilding Lucene index: " + msg)
    this._rebuildSearchIndex({ resetLucene: true })
  } else {
    this._logFn("warn", "Failed incremental Lucene " + op + ": " + msg)
  }
}

// Keep identity keys out of analyzed content and its relevance scores.
MiniAWikiManager.prototype._skillKeys = function(meta) {
  var names = [meta.name]
  if (isString(meta.id) && meta.id.startsWith("skill:")) names.push(meta.id.substring(6))
  if (isArray(meta.aliases)) names = names.concat(meta.aliases)
  return names.filter(function(value) {
    return isString(value) && value.length > 0 && value.length <= 256
  })
}

// searchdb stores one keyword per field. Missing coverage forces a rebuild or bounded fallback.
MiniAWikiManager.prototype._lexicalDocument = function(path, raw, title) {
  var meta = this.parseFrontmatter(raw).meta
  var fields = {}
  var keys = this._skillKeys(meta)
  if (keys.length <= 66) {
    fields.vskill0 = ""
    keys.forEach(function(value, index) {
      fields["vskill" + index] = value
    })
  }
  return { content: raw, fields: fields, payload: { path: path, title: title, sourceBrowser: meta.source_browser } }
}

MiniAWikiManager.prototype._luceneSet = function(path, raw, title) {
  if (this._access !== "rw") return
  if (!this._ensureLucene()) return
  this._ensureIndexRuntime()
  try {
    var newIndex = !this._luceneIndexExists()
    var chName = this._openLucene(false)
    if (!isString(chName) || chName.length === 0) {
      this._luceneNeedsRebuild = true
      return false
    }
    try {
      $ch(chName).set({ id: path }, this._lexicalDocument(path, raw, title))
      this._stats.luceneSets++
      if (newIndex) this._writeLexicalManifest()
      return true
    } finally {
      // A long-lived interactive agent performs many reads between writes.
      // Do not retain an IndexWriter (and its filesystem lock) during those
      // reads; another manager can then safely rebuild or update the index.
      this._closeLucene(chName)
    }
  } catch(e) {
    this._handleLuceneIncrementalFailure("update", e)
  }
}

MiniAWikiManager.prototype._luceneUnset = function(path) {
  if (this._access !== "rw") return
  if (!this._ensureLucene()) return
  this._ensureIndexRuntime()
  try {
    var chName = this._openLucene(false)
    if (!isString(chName) || chName.length === 0) {
      this._luceneNeedsRebuild = true
      return false
    }
    try {
      $ch(chName).unset({ id: path })
      this._stats.luceneUnsets++
      return true
    } finally {
      this._closeLucene(chName)
    }
  } catch(e) {
    this._handleLuceneIncrementalFailure("delete", e)
  }
}

MiniAWikiManager.prototype._graphPayloadFromRecord = function(path, raw, parsed) {
  var built = this._buildPageRecord(path, raw, parsed)
  var catalog = this._graphLinkCatalog()
  catalog.add(path, built.meta)
  return {
    path: path,
    meta: built.meta,
    body: built.body,
    links: this._graphResolveLinks(path, built.body, catalog),
    revision: sha1(raw)
  }
}

// _graphLinkCatalog: lookup of existing page paths, basenames and titles used to resolve link
// targets. Seeded lazily from the graph's own document nodes so single-page updates stay cheap,
// and grown as pages are indexed. Pass `pages` ({path, meta}) to build a fresh one.
MiniAWikiManager.prototype._graphLinkCatalog = function(pages) {
  if (!isArray(pages) && isMap(this._linkCatalog)) return this._linkCatalog
  var cat = { paths: {}, bySlug: {}, byTitle: {} }
  var slugify = function(v) { return String(v || "").trim().toLowerCase().replace(/\s+/g, "-") }
  // unique: remember a key only while a single path claims it
  var unique = function(map, key, path) {
    if (key.length === 0) return
    if (!isDef(map[key])) map[key] = path
    else if (map[key] !== path) map[key] = null
  }
  cat.add = function(path, meta) {
    if (!isString(path) || path.length === 0) return
    cat.paths[path] = true
    unique(cat.bySlug, path.replace(/\.md$/i, "").split("/").pop().toLowerCase(), path)
    if (isMap(meta)) {
      if (isString(meta.title)) unique(cat.byTitle, slugify(meta.title), path)
      if (isArray(meta.aliases)) meta.aliases.forEach(function(a) { unique(cat.byTitle, slugify(a), path) })
    }
  }
  if (isArray(pages)) pages.forEach(function(pg) { cat.add(pg.path, pg.meta) })
  else {
    var state = isObject(this._graph) && isMap(this._graph._state) ? this._graph._state : __
    if (isDef(state)) {
      Object.keys(isMap(state.summaries && state.summaries.pages) ? state.summaries.pages : {}).forEach(function(path) {
        var node = state.nodes["doc:" + path]
        cat.add(path, isMap(node) && isMap(node.props) ? { title: node.props.title } : __)
      })
    }
    this._linkCatalog = cat
  }
  return cat
}

// _graphResolveLinks: link targets of a page body as graph targets. Markdown links resolve
// relative to the page, [[wiki]] links by path, basename, title or alias. Unresolved targets
// keep their raw spelling so lint and dangling-link counts can still see them.
MiniAWikiManager.prototype._graphResolveLinks = function(path, body, catalog) {
  var self = this
  var seen = {}
  var out = []
  this._extractLinkEntries(isString(body) ? body : "").forEach(function(entry) {
    var raw = String(entry.raw)
    var bits = raw.split("#")
    var target = bits.shift()
    var resolved = raw
    // A fragment alone refers to the current document, not another graph node.
    if (target.length === 0) return
    if (target.charAt(0) === "@") resolved = raw
    else if (entry.type === "md") {
      var md = self.resolveLink(path, target)
      // resolveLink accepts Markdown paths only. Probe explicit file and directory forms.
      if (!md && !/^[a-z][a-z0-9+.-]*:|^\/\/|\.md$/i.test(target)) {
        var stem = target.replace(/\/$/, "")
        var file = self.resolveLink(path, stem + ".md")
        var index = self.resolveLink(path, stem + "/index.md")
        if (!target.endsWith("/") && file && catalog.paths[file]) md = file
        else if (index && catalog.paths[index]) md = index
        else if (file && catalog.paths[file]) md = file
      }
      if (isString(md)) resolved = md
    } else if (!catalog.paths[target]) {
      var slug = target.replace(/\.md$/i, "").toLowerCase()
      var hit = catalog.bySlug[slug.split("/").pop()]
      if (slug.indexOf("/") < 0 && isString(hit)) resolved = hit
      else if (isString(catalog.byTitle[slug])) resolved = catalog.byTitle[slug]
    }
    if (!seen[resolved]) {
      seen[resolved] = true
      out.push(resolved)
    }
  })
  return out
}

MiniAWikiManager.prototype._readArchiveGraph = function() {
  if (this._archiveRoot !== true || !isObject(this._backend) || !isString(this._backend.root)) return __
  try {
    var raw = io.readFileString(this._backend.root + "::.mini-a-wiki-graph/graph.json")
    return isDef(raw) ? String(raw) : __
  } catch(e) { return __ }
}

MiniAWikiManager.prototype._mountGraph = function(mount) {
  if (!isMap(mount) || !isObject(mount.manager)) return __
  var ttl = isNumber(this._config.wikimountgraphttlms) ? this._config.wikimountgraphttlms : 60000
  var nowMs = now()
  if (isObject(mount.graph) && isNumber(mount.graphCheckedAt) && ttl > 0 && (nowMs - mount.graphCheckedAt) < ttl) return mount.graph
  mount.graphCheckedAt = nowMs
  try {
    loadLib(__miniAPath("js/wiki/mini-a-graph.js"))
    var graphDir = mount.manager._getGraphPath()
    var graphRaw = mount.manager._readArchiveGraph()
    if (!isString(graphRaw) && !io.fileExists(graphDir + "/graph.json")) {
      if (isObject(mount.graph)) mount.graph.close()
      mount.graph = __
      return __
    }
    if (isObject(mount.graph)) mount.graph.close()
    mount.graph = new MiniAWikiGraph({ graphDir: graphDir, graphRaw: graphRaw, readOnly: true }, this._logFn)
    return mount.graph
  } catch(e) {
    this._logFn("warn", "Failed to load mount graph for @" + mount.name + ": " + __miniAErrMsg(e))
    mount.graph = __
    return __
  }
}

// _crossWikiExpand: join this wiki's graph with its mounts' graphs at query time. Never
// persists anything (mount graphs stay readOnly:true) and never touches a backend — every
// input is already-loaded in-memory graph state (this._graph, plus each mount's
// TTL-cached _mountGraph()) — so this does NOT consume the shared search scan budget
// (wikisearchscanbudget/wikisearchscanmaxms). Joins on three kinds, controlled by
// wikigraphcrossjoin: explicit @name/ links already present as doc:@name/local nodes
// (score 2.0, "cross_link"), and shared tag: (1.0) / alias: (1.5) / concept: (0.75) keys
// via MiniAWikiGraph#docsForKeys. See mount fan-out prohibition on parallelizing this
// mount loop — js/wiki/mini-a-wiki.js:800-807 below.
MiniAWikiManager.prototype._crossWikiExpand = function(localPaths, opts, retrievalLookup) {
  var options = isObject(opts) ? opts : {}
  if (this._config.wikigraphcross === false) return []
  if (this._config.wikigraphmounts === false) return []
  if (!isObject(this._graph)) return []
  var mounts = isArray(this._mounts) ? this._mounts : []
  if (mounts.length === 0) return []
  var paths = (isArray(localPaths) ? localPaths : []).filter(function(p) { return isString(p) && !p.startsWith("@") })
  if (paths.length === 0) return []
  if (retrievalLookup) this._recordUsage("graph", "retrieval_lookups")

  var joinCsv = isString(options.join) ? options.join : (isString(this._config.wikigraphcrossjoin) ? this._config.wikigraphcrossjoin : "link,tag,alias,concept")
  var joinKinds = {}
  joinCsv.split(",").forEach(function(k) { joinKinds[String(k || "").trim().toLowerCase()] = true })
  var cap       = isNumber(options.cap)       ? options.cap       : (isNumber(this._config.wikigraphcrosscap)       ? this._config.wikigraphcrosscap       : 5)
  var depth     = isNumber(options.depth)     ? options.depth     : (isNumber(this._config.wikigraphcrossdepth)     ? this._config.wikigraphcrossdepth     : 1)
  var maxDf     = isNumber(options.maxDf)     ? options.maxDf     : (isNumber(this._config.wikigraphcrossmaxdf)     ? this._config.wikigraphcrossmaxdf     : 0.25)
  var minKeyLen = isNumber(options.minKeyLen) ? options.minKeyLen : (isNumber(this._config.wikigraphcrossminkeylen) ? this._config.wikigraphcrossminkeylen : 3)

  var self = this
  var byMountName = {}
  mounts.forEach(function(m) { byMountName[m.name] = m })

  // scores keyed by "@name/localPath" so link + key-overlap joins to the same page merge.
  var scores = {}
  var add = function(mountName, localPath, type, score, digest, title) {
    if (!isString(localPath) || localPath.length === 0) return
    var key = "@" + mountName + "/" + localPath
    if (!isMap(scores[key])) scores[key] = { mountName: mountName, localPath: localPath, score: 0, connection_types: {}, digest: localPath, title: __ }
    scores[key].score += score
    scores[key].connection_types[type] = true
    if (isString(digest) && digest.length > 0) scores[key].digest = digest
    if (isString(title) && title.length > 0) scores[key].title = title
  }

  // 1. Explicit @name/ links: already-present doc:@name/local nodes in the LOCAL graph
  //    (from resolveLink passing @-targets through as-is, js/wiki/mini-a-wiki.js:2518). The
  //    @name/ prefix must be stripped before looking the page up in the mount's OWN
  //    graph (which only ever holds doc:local, never doc:@name/local) and re-added on
  //    the way out — mirrors the existing graph() "neighbors" mount branch above.
  if (joinKinds.link) {
    paths.forEach(function(localPath) {
      var neighbors = self._graph.neighbors("doc:" + localPath)
      neighbors.forEach(function(e) {
        var otherId = e.from === ("doc:" + localPath) ? e.to : e.from
        var m = String(otherId).match(/^doc:@([^/]+)\/(.+)$/)
        if (!m) return
        var mount = byMountName[m[1]]
        if (!mount) return
        var mountGraph = self._mountGraph(mount)
        var info = isObject(mountGraph) && isFunction(mountGraph.docInfo) ? mountGraph.docInfo(m[2]) : { title: __, digest: m[2] }
        add(m[1], m[2], "cross_link", 2.0, info.digest, info.title)
        if (depth >= 2 && isObject(mountGraph) && isFunction(mountGraph.relatedFor)) {
          mountGraph.relatedFor([m[2]], { cap: cap }).forEach(function(r) {
            add(m[1], r.path, "cross_link_depth2", r.score * 0.5, r.digest, __)
          })
        }
      })
    })
  }

  // 2. Shared join keys: this wiki's own tag/alias/concept keys for the seed docs, then
  //    ask each mount's graph which of ITS docs carry any of those same keys.
  var keyKinds = []
  if (joinKinds.tag) keyKinds.push("tags")
  if (joinKinds.alias) keyKinds.push("aliases")
  if (joinKinds.concept) keyKinds.push("concepts")
  if (keyKinds.length > 0 && isFunction(this._graph.keysForDocs)) {
    var localKeys = this._graph.keysForDocs(paths)
    var seedKeys = {}
    var hasAnyKey = false
    keyKinds.forEach(function(kind) {
      seedKeys[kind] = localKeys[kind]
      if (isArray(localKeys[kind]) && localKeys[kind].length > 0) hasAnyKey = true
    })
    if (hasAnyKey) {
      mounts.forEach(function(mount) {
        var mountGraph = self._mountGraph(mount)
        if (!isObject(mountGraph) || !isFunction(mountGraph.docsForKeys)) return
        mountGraph.docsForKeys(seedKeys, { maxDf: maxDf, minKeyLen: minKeyLen, cap: cap * 3 }).forEach(function(r) {
          add(mount.name, r.path, r.connection, r.score, r.digest, __)
        })
      })
    }
  }

  return Object.keys(scores).map(function(key) {
    var info = scores[key]
    return {
      path: "@" + info.mountName + "/" + info.localPath,
      title: isString(info.title) && info.title.length > 0 ? info.title : info.localPath.replace(/\.md$/i, "").replace(/[-_/]/g, " "),
      score: Number(info.score.toFixed(4)),
      connection: Object.keys(info.connection_types).join(","),
      provenance: "EXTRACTED",
      digest: isString(info.digest) ? info.digest : info.localPath,
      mount: info.mountName
    }
  }).sort(function(a, b) { return b.score - a.score }).slice(0, cap)
}

// _readAllPageDocs: single read pass shared by reindex()'s search + graph rebuild
// so every page is fetched from the backend once instead of once per index — this
// alone halves the backend I/O regardless of concurrency. Reads are serial: an
// earlier pForEach-based version deadlocked the shared OpenAF thread pool under
// this file's own test suite (MiniAWikiManager's constructor calls
// listFilesRecursive, which blocks forever waiting on a pool worker occupied by a
// stuck nested read) — see reindex() call sites before reintroducing parallel reads.
MiniAWikiManager.prototype._readAllPageDocs = function() {
  var self = this
  var pages = this._safeListPages("").filter(function(p) { return !self._isSearchExcludedPath(p) })
  var readOne = function(p) {
    var raw = self._backend.read(p)
    if (!isString(raw)) return __
    var parsed = self.parseFrontmatter(raw)
    var body = isString(parsed.body) ? parsed.body : ""
    return {
      path  : p,
      raw   : raw,
      parsed: parsed,
      title : isString(parsed.meta.title) ? parsed.meta.title : p,
      body  : body,
      meta  : isMap(parsed.meta) ? parsed.meta : {},
      links : self.extractLinks(body)
    }
  }
  var results = pages.map(readOne)
  var docs = []
  var touchedShards = {}
  ;(isArray(results) ? results : []).forEach(function(r) {
    if (!isMap(r)) return
    docs.push(r)
    self._metaUpdate(r.path, r.raw, r.parsed, true)
    touchedShards[self._metaShardKey(r.path)] = true
  })
  // Each shard file holds many pages' metadata; flush once per shard instead of
  // once per page (_metaUpdate above deferred the save for exactly this reason).
  Object.keys(touchedShards).forEach(function(shardKey) { self._saveMetaShard(shardKey) })
  return docs
}

// _rebuildSearchIndex: pass a pre-read `pageDocs` (from _readAllPageDocs) to skip
// this function's own read pass entirely — used by reindex() to share one backend
// fetch with _rebuildGraphIndex. Falls back to reading pages itself when omitted,
// preserving the original single-caller behaviour (e.g. bootstrap/init).
MiniAWikiManager.prototype._rebuildSearchIndex = function(options, pageDocs) {
  if (this._access !== 'rw') return { ok: false, error: this._readOnlyError() }
  try {
    var opts = isObject(options) ? options : {}
    var self = this
    var docs
    if (isArray(pageDocs)) {
      docs = pageDocs.map(function(r) { return { path: r.path, title: r.title, raw: r.raw, body: r.body } })
    } else {
      var pages = this._safeListPages("").filter(function(p) { return !self._isSearchExcludedPath(p) })
      docs = []
      for (var i=0;i<pages.length;i++) {
        var raw = this._backend.read(pages[i])
        if (!isString(raw)) continue
        var parsed = this.parseFrontmatter(raw)
        docs.push({ path: pages[i], title: isString(parsed.meta.title) ? parsed.meta.title : pages[i], raw: raw, body: isString(parsed.body) ? parsed.body : "" })
        this._metaUpdate(pages[i], raw, parsed)
      }
    }
    return this._ensureSearchIndex().rebuild(docs, opts)
  } catch(e) {
    this._logFn('warn', 'Failed to rebuild wiki index: ' + __miniAErrMsg(e))
    return { ok: false, error: __miniAErrMsg(e) }
  }
}

MiniAWikiManager.prototype._getGraphPath = function() {
  return this._activeBundleRoot() + "/.mini-a-wiki-graph"
}

// _hydrateS3Artifacts downloads a separately stored, immutable search cache.
// Wiki pages remain under wikiprefix; Lucene and graph files use this explicit
// prefix so ordinary page listing/search never exposes implementation artifacts.
MiniAWikiManager.prototype._hydrateS3Artifacts = function() {
  if (this._backendType !== "s3" || !isString(this._config.s3artifactprefix) || this._config.s3artifactprefix.trim().length === 0) return
  var artifactPrefix = this._config.s3artifactprefix.trim()
  if (!artifactPrefix.endsWith("/")) artifactPrefix += "/"
  var bucket = isString(this._config.bucket) ? this._config.bucket.trim() : ""
  if (bucket.length === 0) return
  if (toBoolean(this._config.s3artifactbundle) === true) {
    var bundleKey = artifactPrefix + "mini-a-wiki-index.zip"
    var s3 = this._backend.client
    return this._hydrateArtifactBundle(function() {
      var stat = s3.statObject(bucket, bundleKey)
      return { etag: isDef(stat.etag) ? String(stat.etag) : "", lastModified: isDef(stat.modifiedTime) ? String(stat.modifiedTime) : "" }
    }, function() { return s3.getObjectStream(bucket, bundleKey) }, "s3", bundleKey)
  }
  var root = this._getIndexRoot(), temporary = root + "/.mini-a-wiki-s3-download-" + java.util.UUID.randomUUID() + ".zip", zip
  try {
    io.mkdir(root)
    var s3 = this._backend.client, objects = s3.listObjects(bucket, artifactPrefix, false, true)
    if (!isArray(objects)) return false
    var config = global.MiniAWikiRetrievalV2.config(this._config.wikiretrievalconfig), bytes = 0, count = 0, buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE,65536)
    zip = new java.util.zip.ZipOutputStream(new java.io.FileOutputStream(temporary))
    objects.forEach(function(obj) {
      var objectKey = isString(obj.filename) ? obj.filename : String(obj.canonicalPath || "")
      if (!objectKey.startsWith(artifactPrefix) || objectKey.endsWith("/")) return
      var relative = objectKey.substring(artifactPrefix.length)
      if (!relative.length || relative.startsWith("/") || relative.indexOf("..") >= 0 || relative.indexOf("\\") >= 0 || ++count > config.maxArtifactFiles) throw "unsafe or excessive S3 artifact paths"
      zip.putNextEntry(new java.util.zip.ZipEntry(relative))
      var stream = s3.getObjectStream(bucket,objectKey), n
      try { while ((n = stream.read(buffer)) !== -1) { bytes += n; if (bytes > config.maxArtifactBytes) throw "S3 artifact byte budget"; zip.write(buffer,0,n) } } finally { stream.close() }
      zip.closeEntry()
    })
    zip.close(); zip = null
    // No reliable collection revision is inferred from filenames alone.
    return this._hydrateArtifactBundle(function() { return {} }, function() { return new java.io.FileInputStream(temporary) }, "s3-objects", artifactPrefix)
  } catch(e) { this._logFn("warn", "Failed to hydrate staged S3 wiki artifacts: " + __miniAErrMsg(e)); return false }
  finally { try { if (zip) zip.close(); java.nio.file.Files.deleteIfExists(new java.io.File(temporary).toPath()) } catch(ignoreTemporary) {} }
}

// Hydrate a complete Lucene+graph cache without ever merging old segment files
// into a new index. remoteMetaFn must only perform a cheap metadata request.
// Immutable bundle directories and one small activation pointer. Readers keep
// their old paths/searchers until their request completes; nothing is removed.
MiniAWikiManager.prototype._activeBundleRoot = function() {
  var root = this._getIndexRoot(), pointer = root + "/.mini-a-wiki-bundles/current.json"
  if (!io.fileExists(pointer) || this._access === "rw") return root
  var file = new java.io.File(pointer)
  if (java.nio.file.Files.isSymbolicLink(file.toPath())) throw "unsafe bundle pointer"
  var stamp = String(java.nio.file.Files.getLastModifiedTime(file.toPath())) + ":" + Number(file.length())
  if (this._bundlePointer && this._bundlePointer.stamp === stamp) return this._bundlePointer.root
  var value = af.fromJson(io.readFileString(pointer))
  if (!isMap(value) || value.schema !== 1 || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value.generation)) throw "invalid bundle pointer"
  var dir = new java.io.File(root + "/.mini-a-wiki-bundles/" + value.generation)
  if (!dir.isDirectory() || java.nio.file.Files.isSymbolicLink(dir.toPath()) || !String(dir.getCanonicalPath()).startsWith(String(new java.io.File(root).getCanonicalPath()) + "/")) throw "unsafe bundle generation"
  this._bundlePointer = { stamp: stamp, root: String(dir.getCanonicalPath()) }
  return this._bundlePointer.root
}
MiniAWikiManager.prototype._hydrateArtifactBundle = function(remoteMetaFn, downloadFn, source, key) {
  var self = this, root = this._getIndexRoot(), config = global.MiniAWikiRetrievalV2.config(this._config && this._config.wikiretrievalconfig), started = Number(java.lang.System.nanoTime()), metadataMillis = 0, downloadMillis = 0, compressedBytes = 0
  var generation = String(java.util.UUID.randomUUID()), dir = root + "/.mini-a-wiki-bundles/" + generation, pointer = root + "/.mini-a-wiki-bundles/current.json", channel, lock, input, zip, temporaryEngine, reader, directory
  try {
    io.mkdir(root + "/.mini-a-wiki-bundles")
    channel = new java.io.RandomAccessFile(root + "/.mini-a-wiki-bundles/publish.lock", "rw").getChannel(); lock = channel.tryLock()
    if (!lock) throw "bundle refresh busy"
    var metadataStarted = Number(java.lang.System.nanoTime()), remote = remoteMetaFn(), local
    metadataMillis = (Number(java.lang.System.nanoTime()) - metadataStarted) / 1000000
    try { local = af.fromJson(io.readFileString(pointer)) } catch(ignoreMeta) {}
    var unchanged = !__miniAWikiBundleChanged(remote, local) && local.source === source && local.key === key, cacheHealthy = true
    if (unchanged) {
      // An ETag proves remote identity, not the health of local cache files.
      var healthEngine, healthSnapshot
      try {
        var cacheRoot = this._activeBundleRoot(), servingRoot = cacheRoot + "/.mini-a-wiki-serving"
        if (io.fileExists(servingRoot + "/current.json")) {
          var healthPointer = af.fromJson(io.readFileString(servingRoot + "/current.json"))
          if (!healthPointer || healthPointer.schema !== 1 || !/^[a-f0-9-]{36}$/.test(healthPointer.generation)) throw new Error("invalid-generation-pointer")
          var healthDir = servingRoot + "/" + healthPointer.generation, healthManifestPath = healthDir + "/manifest.json"
          if (java.nio.file.Files.isSymbolicLink(new java.io.File(healthDir).toPath()) || java.nio.file.Files.isSymbolicLink(new java.io.File(healthManifestPath).toPath())) throw new Error("unsafe-generation-path")
          if (global.MiniAWikiRetrievalV2.digest(healthManifestPath) !== healthPointer.checksum) throw new Error("generation-integrity-failure")
          var healthManifest = af.fromJson(io.readFileString(healthManifestPath))
          healthEngine = new global.MiniAWikiRetrievalV2(this, config)
          healthSnapshot = healthEngine._openSnapshot(healthDir, healthManifest, healthEngine._validate(healthDir, healthManifest))
        } else if (!io.fileExists(cacheRoot + "/.mini-a-wiki-lucene")) throw new Error("bundle-cache-missing")
      } catch(healthError) { cacheHealthy = false; this._bundlePointer = __ }
      finally { if (healthSnapshot) healthEngine._closeSnapshot(healthSnapshot); if (healthEngine) healthEngine.close() }
    }
    if (unchanged && cacheHealthy) {
      this._artifactStatus = { ok: true, status: "unchanged", source: source, key: key, checkedAt: new Date().toISOString(), cachedAt: local.fetchedAt }
      this._auditRetrieval(source + "-artifact", key, key, true, 0, { operation: "metadata", metadataMillis: metadataMillis, totalMillis: (Number(java.lang.System.nanoTime()) - started) / 1000000 })
      return false
    }
    io.mkdir(dir)
    var downloadStarted = Number(java.lang.System.nanoTime()); input = downloadFn()
    var downloaded = dir + "/download.zip", saved = new java.io.FileOutputStream(downloaded), compressed = 0, copyBuffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 65536), copied
    try { while ((copied = input.read(copyBuffer)) !== -1) { compressed += copied; if (compressed > config.maxArtifactBytes) throw "compressed bundle byte budget"; saved.write(copyBuffer, 0, copied) } } finally { saved.close(); input.close(); input = null; compressedBytes = compressed; downloadMillis = (Number(java.lang.System.nanoTime()) - downloadStarted) / 1000000 }
    // A missing/truncated central directory is not a complete downloaded object.
    var central = new java.util.zip.ZipFile(downloaded), declared = {}, declaredCount = 0, declaredBytes = 0
    try {
      var names = central.entries()
      while (names.hasMoreElements()) { var listed = names.nextElement(), listedName = String(listed.getName()); if (declared[listedName] || ++declaredCount > config.maxArtifactFiles) throw "duplicate or excessive bundle entries"; declared[listedName] = true; declaredBytes += Math.max(0, Number(listed.getSize())); if (declaredBytes > config.maxArtifactBytes) throw "declared bundle byte budget" }
    } finally { central.close() }
    input = new java.io.FileInputStream(downloaded); zip = new java.util.zip.ZipInputStream(input)
    var entry, seen = {}, files = 0, expanded = 0, buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 65536)
    while ((entry = zip.getNextEntry()) !== null) {
      var name = String(entry.getName())
      if (++files > config.maxArtifactFiles || name.indexOf("\\") >= 0 || name.startsWith("/") || name.indexOf("..") >= 0 || /^[A-Za-z]:/.test(name) || seen[name]) throw "unsafe or excessive bundle entries"
      if (!declared[name]) throw "conflicting bundle directory"
      seen[name] = true
      var supported = /^(?:\.mini-a-wiki-lucene\/[A-Za-z0-9_.-]+|\.mini-a-wiki-graph\/graph\.json|\.mini-a-wiki-serving\/(?:current\.json|previous\.json|[a-f0-9-]{36}\/(?:manifest\.json|catalog\.json|index\/[A-Za-z0-9_.-]+|blocks\/[a-f0-9]{40}\.md|catalogue\/(?:pages|passages|reverseLinks|moveReverse|blockRefs)\/[a-f0-9]{2}\.json)))$/.test(name)
      if (entry.isDirectory()) { zip.closeEntry(); continue }
      // A full wiki archive may include source Markdown; it is never extracted.
      // Visible content (pages, attachments, a nested index bundle) is skipped; engine/hidden paths must be supported.
      var visible = !name.split("/").some(function(part) { return part.charAt(0) === "." })
      if (!supported && !visible && (!/\.md$/.test(name) || name.startsWith(".mini-a-"))) throw "unsupported bundle layout"
      var output = __, target = new java.io.File(dir, name)
      if (supported) { io.mkdir(String(target.getParent())); output = new java.io.FileOutputStream(target) }
      try {
        var n
        while ((n = zip.read(buffer)) !== -1) { expanded += n; if (expanded > config.maxArtifactBytes) throw "bundle byte budget"; if (output) output.write(buffer, 0, n) }
      } finally { if (output) output.close() }
      zip.closeEntry()
    }
    zip.close(); zip = null; input = null
    if (files !== declaredCount) throw "truncated or conflicting bundle entries"
    java.nio.file.Files.delete(new java.io.File(downloaded).toPath())
    var v2 = io.fileExists(dir + "/.mini-a-wiki-serving/current.json"), legacy = io.fileExists(dir + "/.mini-a-wiki-lucene")
    if (!v2 && !legacy) throw "bundle has no search artifacts"
    if (v2) {
      var active = af.fromJson(io.readFileString(dir + "/.mini-a-wiki-serving/current.json"))
      if (!isMap(active) || active.schema !== 1 || !/^[a-f0-9-]{36}$/.test(active.generation)) throw "invalid serving pointer"
      temporaryEngine = new global.MiniAWikiRetrievalV2(this, config)
      var serving = dir + "/.mini-a-wiki-serving/" + active.generation, manifestPath = serving + "/manifest.json"
      if (global.MiniAWikiRetrievalV2.digest(manifestPath) !== active.checksum) throw "bundle checksum failure"
      var manifest = af.fromJson(io.readFileString(manifestPath)), catalog = temporaryEngine._validate(serving, manifest)
      var snapshot = temporaryEngine._openSnapshot(serving, manifest, catalog)
      try { snapshot.searcher.search(new Packages.org.apache.lucene.search.MatchAllDocsQuery(), 1) } finally { temporaryEngine._closeSnapshot(snapshot) }
      var previousPath = dir + "/.mini-a-wiki-serving/previous.json"
      if (io.fileExists(previousPath)) {
        if (java.nio.file.Files.isSymbolicLink(new java.io.File(previousPath).toPath())) throw "unsafe serving predecessor pointer"
        var previous = af.fromJson(io.readFileString(previousPath))
        if (!isMap(previous) || previous.schema !== 1 || !/^[a-f0-9-]{36}$/.test(previous.generation) || previous.generation === active.generation) throw "invalid serving predecessor pointer"
        var predecessor = dir + "/.mini-a-wiki-serving/" + previous.generation, predecessorManifestPath = predecessor + "/manifest.json"
        if (java.nio.file.Files.isSymbolicLink(new java.io.File(predecessor).toPath()) || java.nio.file.Files.isSymbolicLink(new java.io.File(predecessorManifestPath).toPath()) || String(new java.io.File(predecessor).getCanonicalPath()).indexOf(String(new java.io.File(dir + "/.mini-a-wiki-serving").getCanonicalPath()) + "/") !== 0) throw "unsafe serving predecessor path"
        if (global.MiniAWikiRetrievalV2.digest(predecessorManifestPath) !== previous.checksum) throw "bundle predecessor checksum failure"
        var predecessorManifest = af.fromJson(io.readFileString(predecessorManifestPath)), predecessorCatalog = temporaryEngine._validate(predecessor, predecessorManifest)
        var predecessorSnapshot = temporaryEngine._openSnapshot(predecessor, predecessorManifest, predecessorCatalog)
        try { predecessorSnapshot.searcher.search(new Packages.org.apache.lucene.search.MatchAllDocsQuery(), 1) } finally { temporaryEngine._closeSnapshot(predecessorSnapshot) }
      }
    }
    if (legacy) {
      if (!this._ensureLucene()) throw "Lucene unavailable for bundle validation"
      directory = Packages.org.apache.lucene.store.FSDirectory.open(java.nio.file.Paths.get(dir + "/.mini-a-wiki-lucene"))
      reader = Packages.org.apache.lucene.index.DirectoryReader.open(directory)
      new Packages.org.apache.lucene.search.IndexSearcher(reader).search(new Packages.org.apache.lucene.search.MatchAllDocsQuery(), 1)
      reader.close(); reader = null; directory.close(); directory = null
    }
    if (io.fileExists(dir + "/.mini-a-wiki-graph/graph.json") && !isMap(af.fromJson(io.readFileString(dir + "/.mini-a-wiki-graph/graph.json")))) throw "invalid bundle graph"
    if (isFunction(this._beforeBundleActivate)) this._beforeBundleActivate(dir)
    // Metadata and activation are one small atomic operation, never a directory swap.
    var activation = merge(remote, { schema: 1, generation: generation, source: source, key: key, fetchedAt: new Date().toISOString(), files: files, bytes: expanded })
    global.MiniAWikiRetrievalV2.prototype._atomic(pointer, activation)
    this._bundlePointer = __
    this._artifactStatus = { ok: true, status: unchanged && !cacheHealthy ? "cache-repaired" : "activated", source: source, key: key, checkedAt: new Date().toISOString(), cachedAt: activation.fetchedAt, generation: generation }
    this._auditRetrieval(source + "-artifact", key, key, true, compressedBytes, { operation: "hydrate", metadataMillis: metadataMillis, downloadMillis: downloadMillis, totalMillis: (Number(java.lang.System.nanoTime()) - started) / 1000000, expandedBytes: expanded })
    this._logFn("info", "Hydrated validated wiki artifact generation from " + source)
    return true
  } catch(e) { this._artifactStatus = { ok: false, status: "refresh-failed", error: __miniAErrMsg(e), source: source, key: key, cachedAt: local && local.fetchedAt, retainedGeneration: local && local.generation, cacheHealthy: cacheHealthy !== false, checkedAt: new Date().toISOString() }; this._auditRetrieval(source + "-artifact", key, key, false, compressedBytes, { operation: "hydrate", metadataMillis: metadataMillis, downloadMillis: downloadMillis, totalMillis: (Number(java.lang.System.nanoTime()) - started) / 1000000 }); this._logFn("warn", "Failed to hydrate wiki artifact generation: " + __miniAErrMsg(e)); return false }
  finally {
    try { if (zip) zip.close(); else if (input) input.close() } catch(ignoreInput) {}
    try { if (reader) reader.close(); if (directory) directory.close() } catch(ignoreReader) {}
    try { if (temporaryEngine) temporaryEngine.close() } catch(ignoreEngine) {}
    try { if (lock) lock.release(); if (channel) channel.close() } catch(ignoreLock) {}
    // Failed immutable staging is retained for diagnosis; explicit cleanup only.
  }
}

// _graphPages: pass a pre-read `pageDocs` (from _readAllPageDocs) to build the
// graph shape from it directly instead of re-reading every page from the backend.
// Falls back to its own read pass when omitted, preserving behaviour for the
// standalone `graph build`/`graph answer` callers.
MiniAWikiManager.prototype._graphPages = function(pageDocs) {
  var self = this
  if (isArray(pageDocs)) {
    var docCatalog = this._graphLinkCatalog(pageDocs)
    this._linkCatalog = docCatalog
    return pageDocs.map(function(r) {
      return { path: r.path, meta: r.meta, body: r.body, links: self._graphResolveLinks(r.path, r.body, docCatalog), revision: sha1(r.raw) }
    })
  }
  var pages = this._safeListPages("").filter(function(p) { return !self._isSearchExcludedPath(p) })
  var out = []
  for (var i = 0; i < pages.length; i++) {
    var raw = this._backend.read(pages[i])
    if (!isString(raw)) continue
    var parsed = this.parseFrontmatter(raw)
    out.push({
      path: pages[i],
      revision: sha1(raw),
      meta: isMap(parsed.meta) ? parsed.meta : {},
      body: isString(parsed.body) ? parsed.body : ""
    })
  }
  // Links resolve only once every page is known.
  var catalog = this._graphLinkCatalog(out)
  this._linkCatalog = catalog
  out.forEach(function(page) { page.links = self._graphResolveLinks(page.path, page.body, catalog) })
  return out
}

MiniAWikiManager.prototype._rebuildGraphIndex = function(pageDocs) {
  if (!isObject(this._graph)) return
  try {
    this._graph.buildStructural(this._graphPages(pageDocs))
  } catch(e) {
    this._logFn("warn", "Failed to rebuild graph index: " + __miniAErrMsg(e))
  }
}

MiniAWikiManager.prototype._getLuceneIndexPath = function() {
  if (this._legacyStaging && this._legacyStaging.get() !== null) return String(this._legacyStaging.get())
  var root = this._activeBundleRoot(), pointer = root + "/.mini-a-wiki-legacy/current.json"
  if (io.fileExists(pointer)) {
    if (java.nio.file.Files.isSymbolicLink(new java.io.File(pointer).toPath())) throw "unsafe legacy pointer"
    var value = af.fromJson(io.readFileString(pointer))
    if (!isMap(value) || value.schema !== 1 || !/^[a-f0-9-]{36}$/.test(value.generation)) throw "invalid legacy pointer"
    var path = root + "/.mini-a-wiki-legacy/" + value.generation + "/.mini-a-wiki-lucene", file = new java.io.File(path)
    if (!file.isDirectory() || java.nio.file.Files.isSymbolicLink(file.toPath()) || !String(file.getCanonicalPath()).startsWith(String(new java.io.File(root).getCanonicalPath()) + "/")) throw "unsafe legacy generation"
    return path
  }
  return root + "/.mini-a-wiki-lucene"
}

MiniAWikiManager.prototype._getLexicalManifestPath = function() {
  return this._getLuceneIndexPath() + "/mini-a-lexical.json"
}

MiniAWikiManager.prototype._lexicalManifest = function() {
  try {
    var path = this._getLexicalManifestPath()
    if (!io.fileExists(path)) return __
    var manifest = af.fromJson(io.readFileString(path))
    return isMap(manifest) ? manifest : __
  } catch(e) { return __ }
}

MiniAWikiManager.prototype._lexicalManifestStatus = function() {
  var manifest = this._lexicalManifest()
  if (!isMap(manifest)) return { compatible: false, reason: "missing" }
  if (manifest.schemaVersion !== __MINI_A_WIKI_LEXICAL_SCHEMA_VERSION) return { compatible: false, reason: "schema" }
  if (manifest.fingerprint !== this._lexicalFingerprint) return { compatible: false, reason: "configuration" }
  return { compatible: true, manifest: manifest }
}

MiniAWikiManager.prototype._lexicalManifestWarning = function(status) {
  var scope = isString(this._config.wikiMountName) && this._config.wikiMountName.length > 0
    ? "mount @" + this._config.wikiMountName
    : "wiki root '" + String(this._config.root || ".") + "'"
  var reason = isMap(status) && isString(status.reason) ? status.reason : "unknown"
  var configDetail = "the runtime lexical configuration differs from the published artifact"
  if (reason === "configuration") {
    var manifest = this._lexicalManifest()
    var published = isMap(manifest) && isMap(manifest.lexical) ? manifest.lexical : {}
    var fields = ["language", "synonyms", "shingles", "ngrams", "queryExpansion", "pseudoRelevanceFeedback"]
    var differences = fields.filter(function(field) {
      return stringify(published[field], __, "") !== stringify(this._lexicalConfig[field], __, "")
    }.bind(this)).map(function(field) {
      return field + " published=" + stringify(published[field], __, "") + ", runtime=" + stringify(this._lexicalConfig[field], __, "")
    }.bind(this))
    if (differences.length > 0) configDetail += " (" + differences.join("; ") + ")"
  }
  var detail = reason === "missing" ? "the lexical manifest is missing (legacy artifact)" :
    (reason === "schema" ? "the lexical manifest schema version is unsupported" :
      (reason === "configuration" ? configDetail : "the lexical manifest is incompatible"))
  return "Wiki Lucene index for " + scope + " cannot use enhanced lexical search because " + detail + "; using ordinary Lucene search. The publisher must run writable reindex with the runtime wikilexical configuration and republish the artifacts."
}

MiniAWikiManager.prototype._writeLexicalManifest = function() {
  if (this._access !== "rw") return false
  var indexPath = this._getLuceneIndexPath()
  if (!io.fileExists(indexPath)) io.mkdir(indexPath)
  var manifest = {
    schemaVersion: __MINI_A_WIKI_LEXICAL_SCHEMA_VERSION,
    lexical: this._lexicalConfig,
    fingerprint: this._lexicalFingerprint
  }
  io.writeFileString(this._getLexicalManifestPath(), stringify(manifest, __, ""))
  return true
}

MiniAWikiManager.prototype._hasEnhancedLexicalSupport = function() {
  try {
    var adapter = ow.ch.__types.searchdb
    return isDef(adapter) && isFunction(adapter.__enhancedLexicalSearch) && isFunction(adapter.__toAnalyzer) && isFunction(adapter.__lexicalOptions)
  } catch(e) { return false }
}

MiniAWikiManager.prototype._luceneOptions = function() {
  return {
    path: this._getLuceneIndexPath(),
    idField: "id",
    contentField: "content",
    analyzer: this._lexicalConfig.language,
    lexical: this._luceneLexicalOptions()
  }
}

MiniAWikiManager.prototype._luceneLexicalOptions = function(lexical) {
  lexical = lexical || this._lexicalConfig
  return {
    language: lexical.language,
    synonyms: {
      enabled: lexical.synonyms.length > 0,
      rules: lexical.synonyms.map(function(rule) { return rule.join(",") })
    },
    shingles: { enabled: lexical.shingles === true },
    characterNGrams: { enabled: lexical.ngrams === true },
    queryExpansion: { enabled: lexical.queryExpansion === true },
    pseudoRelevanceFeedback: { enabled: lexical.pseudoRelevanceFeedback === true }
  }
}

MiniAWikiManager.prototype._ensureLucene = function() {
  if (this._luceneReady === true) return true
  try {
    includeOPack("lucene")
    loadLib("lucene.js")
    this._luceneReady = true
    return true
  } catch(e) {
    this._luceneReady = false
    this._logFn("warn", "Lucene oPack not available: " + __miniAErrMsg(e))
    return false
  }
}

MiniAWikiManager.prototype._rebuildLuceneIndex = function(docs, options) {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError() }
  if (!this._ensureLucene()) return { ok: false, error: "Lucene oPack is not available" }
  var publicationChannel, publicationLock, stagedGeneration, publicationRoot, staged = false
  try {
    var opts = isObject(options) ? options : {}
    this._ensureIndexRuntime()
    if (opts.resetLucene === true) {
      publicationRoot = this._getIndexRoot() + "/.mini-a-wiki-legacy"
      io.mkdir(publicationRoot)
      publicationChannel = new java.io.RandomAccessFile(publicationRoot + "/publish.lock", "rw").getChannel(); publicationLock = publicationChannel.tryLock()
      if (!publicationLock) throw "legacy publication busy"
      stagedGeneration = String(java.util.UUID.randomUUID())
      var stagedPath = publicationRoot + "/" + stagedGeneration + "/.mini-a-wiki-lucene"; io.mkdir(stagedPath)
      if (!this._legacyStaging) this._legacyStaging = new java.lang.ThreadLocal()
      this._legacyStaging.set(stagedPath); staged = true
    }
    var idxPath = this._getLuceneIndexPath()
    var chName = this._luceneChName()
    this._closeLucene(chName)
    try {
      $ch(chName).create("searchdb", this._luceneOptions())
      var manager = this
      ;(isArray(docs) ? docs : []).forEach(function(d) {
        $ch(chName).set({ id: d.path }, manager._lexicalDocument(d.path, d.raw, d.title))
      })
      try {
        var known = {}
        ;(isArray(docs) ? docs : []).forEach(function(d) { known[d.path] = true })
        var keys = $ch(chName).getKeys()
        if (isArray(keys)) {
          keys.forEach(function(k) {
            var id = isMap(k) && isString(k.id) ? k.id : (isString(k) ? k : __)
            if (isString(id) && !known[id]) $ch(chName).unset({ id: id })
          })
        }
      } catch(ignoreKeys) {}
    } finally {
      this._closeLucene(chName)
    }
    if (staged) {
      this._writeLexicalManifest()
      var L = Packages.org.apache.lucene, validationDirectory = L.store.FSDirectory.open(java.nio.file.Paths.get(idxPath)), validationReader
      try { validationReader = L.index.DirectoryReader.open(validationDirectory); new L.search.IndexSearcher(validationReader).search(new L.search.MatchAllDocsQuery(), 1) }
      finally { if (validationReader) validationReader.close(); validationDirectory.close() }
      if (isFunction(this._beforeLegacyActivate)) this._beforeLegacyActivate(idxPath)
      global.MiniAWikiRetrievalV2.prototype._atomic(publicationRoot + "/current.json", { schema: 1, generation: stagedGeneration })
    }
    this._stats.luceneFullRebuilds++
    this._luceneNeedsRebuild = false
    return { ok: true }
  } catch(e) {
    this._logFn("warn", "Failed to rebuild Lucene index: " + __miniAErrMsg(e))
    return { ok: false, error: __miniAErrMsg(e) }
  } finally {
    if (staged) this._legacyStaging.remove()
    try { if (publicationLock) publicationLock.release(); if (publicationChannel) publicationChannel.close() } catch(ignorePublication) {}
  }
}

// ---------------------------------------------------------------------------
// Search index seam
//
// Full-text search is pluggable behind a duck-typed object mirroring the storage
// backend idiom: { type, writable, available, exists, query, set, unset, rebuild, close }.
// query() returns hits in the searchdb channel shape: { id, content, payload, score }.
// ---------------------------------------------------------------------------

MiniAWikiManager.prototype._makeLuceneSearchIndex = function() {
  var self = this
  return {
    type     : "lucene",
    writable : self._access === "rw",
    available: function() { return self._ensureLucene() },
    exists   : function() { return self._luceneIndexExists() },
    query    : function(q, limit) {
      var manifestStatus = self._lexicalManifestStatus()
      if (self._access !== "rw") {
        if (!manifestStatus.compatible) {
          if (self._luceneIndexExists() && self._lexicalReadOnlyWarned !== true) {
            self._logFn("warn", self._lexicalManifestWarning(manifestStatus))
            self._lexicalReadOnlyWarned = true
          }
          return self._luceneQueryReadOnly(q, limit)
        }
        // The enhanced searchdb API is channel-backed and opening it takes an
        // IndexWriter lock. Keep read-only/hydrated managers mutation-free.
        return self._luceneQueryReadOnly(q, limit)
      }
      // Searching must not acquire an IndexWriter.  A reader can search the
      // last committed index while an ingest/reindex writer is active, and it
      // prevents a quiet search from blocking a later write-mode manager.
      return self._luceneQueryReadOnly(q, limit)
    },
    set      : function(path, raw, title) { self._luceneSet(path, raw, title) },
    unset    : function(path) { self._luceneUnset(path) },
    rebuild  : function(docs, opts) { return self._rebuildLuceneIndex(docs, opts) },
    close    : function() { self._closeLucene() }
  }
}

MiniAWikiManager.prototype._makeNullSearchIndex = function() {
  return {
    type     : "none",
    writable : false,
    available: function() { return false },
    exists   : function() { return false },
    query    : function() { return [] },
    set      : function() {},
    unset    : function() {},
    rebuild  : function() {},
    close    : function() {}
  }
}

MiniAWikiManager.prototype._ensureSearchIndex = function() {
  if (isObject(this._searchIndex)) return this._searchIndex
  var kind = isString(this._config.wikisearch) ? String(this._config.wikisearch).toLowerCase().trim() : "auto"
  if (this._catalog || kind === "none") {
    this._searchIndex = this._makeNullSearchIndex()
    return this._searchIndex
  }
  if (kind === "opensearch") {
    // the seam exists but no OpenSearch implementation ships yet - say so rather than
    // silently behaving like local Lucene
    this._logFn("warn", "wikisearch=opensearch is not implemented yet; using the local Lucene index instead.")
  }
  this._searchIndex = this._makeLuceneSearchIndex()
  return this._searchIndex
}

// _searchIndexStatus: human-readable state of the full-text index, for context()/reporting.
MiniAWikiManager.prototype._searchIndexStatus = function() {
  var idx = this._ensureSearchIndex()
  if (idx.type === "none") return "none"
  if (!idx.available()) return "scan"
  if (!idx.exists()) return this._access === "rw" ? "empty" : "scan"
  return idx.type + (idx.writable ? "" : "-readonly")
}

// _graphUpdatePage: re-index one page; derived stats stay lazy (computed on next read).
MiniAWikiManager.prototype._graphUpdatePage = function(path, raw, parsed) {
  if (this._deferGraphUpdates === true) return
  if (!isObject(this._graph) || !isFunction(this._graph.updatePage)) return
  try {
    var payload = this._graphPayloadFromRecord(path, raw, parsed)
    if (isFunction(this._graph._updatePage)) this._graph._updatePage(payload, true)
    else this._graph.updatePage(payload)
  } catch(e) {
    this._logFn("warn", "Failed to update graph page index: " + __miniAErrMsg(e))
  }
}

// _graphRemovePage: drop one page from the graph; derived stats stay lazy.
MiniAWikiManager.prototype._graphRemovePage = function(path) {
  if (this._deferGraphUpdates === true) return
  if (!isObject(this._graph) || !isFunction(this._graph.removePage)) return
  if (isMap(this._linkCatalog) && isMap(this._linkCatalog.paths)) delete this._linkCatalog.paths[path]
  try {
    if (isFunction(this._graph._removePage)) this._graph._removePage(path, true)
    else this._graph.removePage(path)
  } catch(e) {
    this._logFn("warn", "Failed to remove graph page index: " + __miniAErrMsg(e))
  }
}

// _graphBatch: run fn with graph saves and derived recomputation deferred to one flush.
MiniAWikiManager.prototype._graphBatch = function(fn) {
  var graph = isObject(this._graph) && isFunction(this._graph.beginBatch) ? this._graph : __
  if (isDef(graph)) graph.beginBatch()
  try {
    return fn()
  } finally {
    if (isDef(graph)) {
      try {
        graph.endBatch()
      } catch(e) {
        this._logFn("warn", "Failed to flush graph batch: " + __miniAErrMsg(e))
      }
    }
  }
}

MiniAWikiManager.prototype._updatePageIndexes = function(path, raw, parsed) {
  if (this._config.maintenanceSourceOnly === true) return
  var meta = this._metaUpdate(path, raw, parsed)
  this._ensureSearchIndex().set(path, raw, isMap(meta) && isString(meta.title) ? meta.title : path)
  this._graphUpdatePage(path, raw, parsed)
  if (this._retrievalV2 && io.fileExists(this._retrievalV2.root + "/current.json")) {
    if (isMap(this._servingBatchChanges)) { this._servingBatchChanges[path] = true; return }
    this._lastServingUpdate = this._retrievalV2.build([path])
    if (!this._lastServingUpdate.ok) this._logFn("warn", "[wiki] passage update failed: " + this._lastServingUpdate.error)
  }
}

MiniAWikiManager.prototype._removePageIndexes = function(path) {
  if (this._config.maintenanceSourceOnly === true) return
  this._metaRemove(path)
  this._ensureSearchIndex().unset(path)
  this._graphRemovePage(path)
  if (this._retrievalV2 && io.fileExists(this._retrievalV2.root + "/current.json")) {
    if (isMap(this._servingBatchChanges)) { this._servingBatchChanges[path] = true; return }
    this._lastServingUpdate = this._retrievalV2.build([path])
    if (!this._lastServingUpdate.ok) this._logFn("warn", "[wiki] passage deletion publication failed: " + this._lastServingUpdate.error)
  }
}

// Offline maintenance: publication locks do not track readers in other processes.
MiniAWikiManager.prototype.compact = function(options) {
  options = options || {}
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError() }
  if (this._backendType !== "fs" || this._archiveRoot) return { ok: false, error: "compact-requires-local-filesystem" }
  if (!this._retrievalV2) return { ok: false, error: "compact-requires-retrieval-v2" }
  if (this._knowledgeJournalPending && this._knowledgeJournalPending()) return { ok: false, error: "ingest-pending" }
  var engine = this._retrievalV2
  if (!io.fileExists(engine.root + "/current.json")) return { ok: false, error: "reindex-required" }
  if (options.dryRun === true) return engine.reclaimSharedBlocks({ generations: true, dryRun: true })
  if (options.offline !== true) return { ok: false, error: "compact-requires-offline", detail: "Stop other wiki readers and writers, then pass offline=true." }
  var built = engine.build()
  if (!built.ok) return { ok: false, stage: "reindex", result: built }
  var cleanup = engine.reclaimSharedBlocks({ generations: true })
  return { ok: cleanup.ok, generation: built.generation, cleanup: cleanup, fallbackPreserved: true }
}

// Explicit maintenance proof: a new engine opens only the active pointer and
// checks the complete closure, all live Lucene records and authoritative pages.
MiniAWikiManager.prototype.verifyServing = function(options) {
  options = options || {}
  var active = this._retrievalV2 || this._legacyRetrievalV2, engine, pin
  if (!active) return { ok: true, skipped: "legacy-retrieval" }
  try {
    engine = new global.MiniAWikiRetrievalV2(this, active.config)
    engine.root = active.root; engine.currentOnly = true
    // A checksummed future contract needs a migration, not an automatic
    // downgrade to the parser/schema supported by this runtime.
    var pointerPath = engine.root + "/current.json", currentPointer
    try { currentPointer = af.fromJson(io.readFileString(pointerPath)) } catch(ignorePointer) {}
    if (currentPointer && /^[a-f0-9-]{36}$/.test(currentPointer.generation || "")) {
      var currentDir = engine.root + "/" + currentPointer.generation, manifestPath = currentDir + "/manifest.json"
      if (!java.nio.file.Files.isSymbolicLink(new java.io.File(currentDir).toPath()) && !java.nio.file.Files.isSymbolicLink(new java.io.File(manifestPath).toPath()) && io.fileExists(manifestPath) && global.MiniAWikiRetrievalV2.digest(manifestPath) === currentPointer.checksum) {
        var currentManifest = af.fromJson(io.readFileString(manifestPath))
        if (currentManifest.schema > 3 || currentManifest.parser > 6) throw new Error("unsupported-serving-schema")
      }
    }
    pin = engine.acquire(__, false, { currentOnly: true })
    var catalog = engine._validate(pin.dir, pin.manifest), self = this, seen = {}, L = Packages.org.apache.lucene
    var live = L.index.MultiBits.getLiveDocs(pin.reader)
    for (var i = 0; i < Number(pin.reader.maxDoc()); i++) {
      if (live && !live.get(i)) continue
      var doc = self._luceneStoredDoc(pin.searcher, i), id = String(doc.get("id")), passage = catalog.passages[id]
      if (seen[id] || !passage || String(doc.get("recordType")) !== "passage" || String(doc.get("page")) !== passage.path || sha1(String(doc.get("text"))) !== passage.textHash || Number(pin.searcher.count(new L.search.TermQuery(new L.index.Term("id", id)))) !== 1) throw new Error("generation-index-text-mismatch")
      seen[id] = true
    }
    if (Object.keys(seen).length !== Object.keys(catalog.passages).length) throw new Error("generation-index-count-mismatch")
    Object.keys(catalog.pages).forEach(function(path) {
      if (Number(pin.searcher.count(new L.search.TermQuery(new L.index.Term("page", path)))) !== catalog.pages[path].passageIds.length) throw new Error("generation-index-count-mismatch")
    })
    if (options.sources !== false) {
      var inventory = self._backend.enumerate ? self._backend.enumerate("") : { ok: true, pages: self.list("") }
      if (!inventory || inventory.ok !== true || !isArray(inventory.pages)) throw new Error("source-enumeration-failed")
      var paths = inventory.pages.filter(function(path) { return !self._isSearchExcludedPath(path) })
      if (paths.length !== Object.keys(catalog.pages).length) throw new Error("source-catalogue-count-mismatch")
      paths.forEach(function(path) {
        var raw = self._backend.read(path), record = catalog.pages[path]
        if (!isString(raw)) throw new Error("source-read-failed: " + path)
        if (!record || sha1(raw) !== record.revision) throw new Error("source-revision-mismatch: " + path)
      })
    }
    return { ok: true, generation: pin.generation, checksum: pin.manifestChecksum, pages: Object.keys(catalog.pages).length,
      passages: Object.keys(seen).length, fresh_reader: true, current_only: true, sources_checked: options.sources !== false }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), code: e.analysis && e.analysis.differingFields && e.analysis.differingFields.indexOf("analyzer-capability") >= 0 ? "analyzer-capability-unavailable" : __miniAErrMsg(e).split(":")[0], fresh_reader: true, current_only: true, details: e.details } }
  finally { if (pin) engine.release(pin); if (engine) engine.close() }
}

// Recover only derived artifacts. Ownership, source and runtime errors are
// deliberately excluded from this allowlist.
MiniAWikiManager.prototype._isServingRecoveryError = function(code) {
  var recoverable = /^(v2-build-required|invalid-generation-pointer|generation-(integrity-failure|checksum-mismatch|files-missing|index-count-mismatch|index-field-missing|index-text-mismatch|record-missing)|catalogue-(parent-unavailable|shard-integrity-failure|integrity-failure|count-mismatch|delta-binding-failure|lineage-depth)|invalid-(generation-catalog|catalogue|catalogue-lineage|page-record|passage-record|passage-ownership|passage-order|block-postings|backlink-postings|structure-record|context-range)|unreferenced-passage-record|page-(revision|metadata)-binding-failure|passage-revision-binding-failure|source-(catalogue-count|revision)-mismatch|incompatible-generation|reindex-required)$/
  var additional = ["manifest-merkle-failure", "invalid-generation-manifest", "generation-block-missing", "immutable-block-integrity-failure", "identity-block-mismatch", "cyclic-catalogue-lineage", "invalid-catalogue-delta", "invalid-catalogue-shard", "invalid-catalogue-tombstone"]
  return additional.indexOf(code) >= 0 || recoverable.test(code)
}
MiniAWikiManager.prototype.recoverServing = function() {
  if (!this._retrievalV2 && !this._legacyRetrievalV2) return { ok: false, error: "legacy-retrieval-recovery-unsupported", code: "legacy-retrieval-recovery-unsupported" }
  var proof = this.verifyServing()
  if (proof.ok) return proof
  if (!this._isServingRecoveryError(proof.code)) return proof
  if (isFunction(this.knowledgeLoadState) && this.knowledgeLoadState()._corrupt) return { ok: false, error: "knowledge-state-unavailable", code: "knowledge-state-unavailable" }
  var rebuilt = this.reindex({ authoritative: true })
  if (!rebuilt.ok) return rebuilt
  var verified = this.verifyServing(); verified.source_rebuild = true; verified.previous_error = proof.error
  return verified
}

MiniAWikiManager.prototype.reindex = function(options) {
  // Structural edits can refresh the current index without enabling a new retrieval mode.
  if (options && options.preserveRetrievalMode) this._refreshRetrievalMode()
  if (this._legacyRetrievalV2 && !(options && options.preserveRetrievalMode)) {
    var initial = this._legacyRetrievalV2.build(__, options)
    // A failed first build leaves legacy retrieval active unless publication
    // actually completed. Read-only attempts never change the effective mode.
    this._refreshRetrievalMode()
    return initial
  }
  if (this._retrievalV2) {
    var changes = isMap(this._servingBatchChanges) && io.fileExists(this._retrievalV2.root + "/current.json") ? Object.keys(this._servingBatchChanges) : __
    var built = this._retrievalV2.build(options && options.authoritative === true ? __ : changes, options)
    // Finalization batches normally reuse the prior generation. A changed
    // serving contract needs the same full rebuild as an explicit reindex.
    if (isArray(changes) && built.ok === false && built.activationSucceeded === false &&
        ["incompatible-generation", "reindex-required"].indexOf(built.error) >= 0) {
      return this._retrievalV2.build()
    }
    return built
  }
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError() }
  try {
    if (!this._ensureLucene() || !this._hasEnhancedLexicalSupport()) return { ok: false, error: "Lucene oPack does not support lexicalEnhanced search; upgrade the lucene oPack before publishing an enhanced wiki index." }
    var manifestStatus = this._lexicalManifestStatus()
    var pageDocs = this._readAllPageDocs()
    var rebuilt = this._rebuildSearchIndex({ resetLucene: !manifestStatus.compatible || !!(options && options.resetLucene) }, pageDocs)
    if (!isMap(rebuilt) || rebuilt.ok !== true) return isMap(rebuilt) ? rebuilt : { ok: false, error: "failed to rebuild lexical index" }
    this._writeLexicalManifest()
    // Callers that run a graph build right after (dream/ingest finalize) skip this pass.
    if (!(isMap(options) && options.skipGraph === true)) this._rebuildGraphIndex(pageDocs)
    return { ok: true }
  } catch(e) {
    return { ok: false, error: __miniAErrMsg(e) }
  }
}

// Share the collector with both existing and subsequently attached mounts.
MiniAWikiManager.prototype._setUsage = function(usage) {
  this._usage = usage
  ;(this._mounts || []).forEach(function(mount) { mount.manager._setUsage(usage) })
}

// Standalone managers can run without a session collector.
MiniAWikiManager.prototype._recordUsage = function(group, key) {
  if (this._usage) this._usage.increment(group, key)
}

MiniAWikiManager.prototype._withGraphHints = function(hits, options) {
  if (!isArray(hits) || this._retrievalV2) return hits
  var opts = isObject(options) ? options : {}
  // F12: undefined means enabled; only explicit false disables hints
  if (this._config.wikigraphsearchhints === false && opts.wikigraphsearchhints !== true) return hits
  var cap = isNumber(opts.wikigraphhintcap) ? opts.wikigraphhintcap : (isNumber(this._config.wikigraphhintcap) ? this._config.wikigraphhintcap : 5)
  var lim = isNumber(opts.limit) && opts.limit > 0 ? opts.limit : __
  if (isNumber(lim) && hits.length >= lim) return hits
  var combined = hits.slice()
  var primaryPaths = hits.map(function(h) { return h.path }).filter(function(p) { return isString(p) && !p.startsWith("@") })
  if (isObject(this._graph) && primaryPaths.length > 0) {
    this._recordUsage("graph", "retrieval_lookups")
    var related = this._graph.relatedFor(primaryPaths, { cap: cap })
    if (isArray(related) && related.length > 0) {
      combined = combined.concat(related.map(function(r) {
        return {
          path: r.path,
          title: r.path.replace(/\.md$/i, "").replace(/[-_/]/g, " "),
          description: "[Related pages (graph)] " + r.connection + " score=" + r.score + " provenance=" + r.provenance + " - " + r.digest
        }
      }))
    }
  }
  if (opts.__wikiNoMounts !== true && this._config.wikigraphmounts !== false) {
    var byMount = {}
    hits.forEach(function(h) {
      if (!isString(h.path) || !h.path.startsWith("@")) return
      var m = h.path.match(/^@([^/]+)\/(.+)$/)
      if (!m) return
      byMount[m[1]] = byMount[m[1]] || []
      byMount[m[1]].push(m[2])
    })
    var mounts = isArray(this._mounts) ? this._mounts : []
    mounts.forEach(function(mount) {
      var localPaths = byMount[mount.name]
      if (!isArray(localPaths) || localPaths.length === 0) return
      var graph = this._mountGraph(mount)
      if (!isObject(graph) || !isFunction(graph.relatedFor)) return
      this._recordUsage("graph", "retrieval_lookups")
      var related = graph.relatedFor(localPaths, { cap: cap })
      if (!isArray(related)) return
      related.forEach(function(r) {
        combined.push({
          path: "@" + mount.name + "/" + r.path,
          title: r.path.replace(/\.md$/i, "").replace(/[-_/]/g, " "),
          description: "[Related pages (graph @" + mount.name + ")] " + r.connection + " score=" + r.score + " provenance=" + r.provenance + " - " + r.digest
        })
      })
    }.bind(this))
  }
  // Cross-wiki: seeded from LOCAL hits (unlike the per-mount block above, which is seeded
  // from hits already landed inside that mount) — this is what lets a query that only
  // text-matches locally still surface related pages in a mount it never lexically hit.
  if (opts.__wikiNoMounts !== true && this._config.wikigraphcross !== false && this._config.wikigraphmounts !== false && primaryPaths.length > 0) {
    var cross = this._crossWikiExpand(primaryPaths, { cap: cap }, true)
    if (isArray(cross) && cross.length > 0) {
      combined = combined.concat(cross.map(function(r) {
        return {
          path: r.path,
          title: r.title,
          description: "[Related pages (graph @" + r.mount + ")] " + r.connection + " score=" + r.score + " provenance=" + r.provenance + " - " + r.digest,
          mount: r.mount
        }
      }))
    }
  }
  return isNumber(lim) ? combined.slice(0, lim) : combined
}

// Validate resume overrides against the pending run rather than current defaults.
MiniAWikiManager.prototype._graphResumeSettings = function(overrides) {
  var file = this._getIndexRoot() + "/.mini-a-wiki-full-rebuild.json"
  var state = io.fileExists(file) ? io.readFileJSON(file) : null
  if (state && state.phase !== "complete" && isMap(state.settings)) return MiniAGraphBuild.resolve(merge(state.settings, overrides || {}))
  return this.graphBuildSettings(overrides).effective
}

// Shared by Studio, wikiman, CLI, MCP and library callers. Stored alongside wiki state.
MiniAWikiManager.prototype.graphBuildSettings = function(overrides, save) {
  var file = this._getIndexRoot() + "/.mini-a-wiki-state/config.json", config = {}
  if (io.fileExists(file)) config = af.fromJson(io.readFileString(file))
  if (!isMap(config)) throw new Error("Invalid wiki state configuration")
  var run = merge(this._config.graphBuildOverrides || {}, overrides || {})
  var defaults = config.graphBuild || (this._config.wikigraphsemantic === true ? { extraction: "semantic", modelHelp: "auto" } : {})
  var effective = MiniAGraphBuild.resolve(run, defaults)
  if (save === true) {
    if (this._access !== "rw" || this._catalog) throw new Error("Saving graph defaults requires a writable wiki")
    config.graphBuild = MiniAGraphBuild.preferences(effective)
    var dir = new java.io.File(file).getParentFile(); dir.mkdirs()
    var temp = file + "." + java.util.UUID.randomUUID() + ".tmp"
    try {
      io.writeFileString(temp, stringify(config, __, ""))
      java.nio.file.Files.move(new java.io.File(temp).toPath(), new java.io.File(file).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    } finally { java.nio.file.Files.deleteIfExists(new java.io.File(temp).toPath()) }
  }
  var models = MiniAGraphBuild.availability(), configured = this._config.graphModelAvailability || {}
  Object.keys(configured).forEach(function(key) {if (configured[key]) models[key] = true})
  return { ok: true, effective: effective, saved: config.graphBuild || {}, presets: clone(MiniAGraphBuild.presets), models: models, fallback: "Semantic extraction always runs deterministically; models are optional. Time limits stop new calls; in-flight calls use their request timeout." }
}

// Borrow the existing lexical passage index for maintenance discovery without graph recursion.
MiniAWikiManager.prototype._graphLexicalCandidates = function(path, query, limit) {
  if (!this._retrievalV2 || !query || !io.fileExists(this._retrievalV2.root + "/current.json")) return []
  var engine = this._retrievalV2
  var snapshot
  try {
    snapshot = engine.acquire()
    return engine._query(snapshot, query, limit + 1, 0).hits
      .filter(function(hit) {
        return hit.record.path !== path
      })
      .slice(0, limit)
      .map(function(hit, rank) {
        return { path: hit.record.path, rank: rank, passageId: hit.record.passageId }
      })
  } catch(error) {
    return []
  } finally {
    if (snapshot) engine.release(snapshot)
  }
}

// Track graph operations independently of lookups made during retrieval.
MiniAWikiManager.prototype.graph = function(op, params) {
  var action = isString(op) ? op.toLowerCase().trim() : (isObject(params) && isString(params.op) ? params.op.toLowerCase().trim() : "stats")
  var run = this._graphOperation.bind(this, action, params)
  return this._usage ? this._usage.track("graph", action, run) : run()
}

// Execute the graph request, including internal fan-out for catalog statistics.
MiniAWikiManager.prototype._graphOperation = function(action, params, retrievalLookup) {
  this._maybeRefreshArtifactBundle()
  var p = isObject(params) ? params : {}
  if (action === "settings" || action === "defaults") return this.graphBuildSettings(p, action === "defaults")
  if (this._catalog && ["build", "reconcile", "upgrade", "resume", "rollback", "embeddings", "report", "falkor"].indexOf(action) >= 0) return { ok: false, error: this._readOnlyError() }
  var mountGraphRequest = (action === "neighbors" || action === "retrieve") && isString(p.path) && p.path.startsWith("@")
  if (this._catalog && action === "stats" && toBoolean(this._config.usegraph) === true) {
    // A generated catalog has no graph of its own. Count mounted graphs
    // independently; shared nodes and communities are not merged across wikis.
    var summary = { ok: true, scope: "mounts", available: 0, nodes: 0, edges: 0, communities: 0, provenance: { EXTRACTED: 0, INFERRED: 0, AMBIGUOUS: 0 }, mounts: [] }
    this._mounts.forEach(function(mount) {
      var stats
      try { stats = mount.manager._graphOperation("stats") }
      catch(e) { stats = { ok: false, error: __miniAErrMsg(e) } }
      summary.mounts.push(merge(stats, { name: mount.name }))
      if (stats.ok === false) return
      summary.available++
      ;["nodes", "edges", "communities"].forEach(function(key) { summary[key] += stats[key] || 0 })
      Object.keys(summary.provenance).forEach(function(key) { summary.provenance[key] += stats.provenance[key] || 0 })
    })
    return summary
  }
  if (action === "rollback") {
    if (typeof __miniAGraphRollback !== "function") loadLib(__miniAPath("js/wiki/mini-a-graph-upgrade.js"))
    return __miniAGraphRollback(this, p)
  }
  if (action === "upgrade" || action === "resume") {
    if (typeof __miniAGraphUpgrade !== "function") loadLib(__miniAPath("js/wiki/mini-a-graph-upgrade.js"))
    var previewGraph
    if (p.preview === true && !this._graph && this._config.usegraph === true) {
      loadLib(__miniAPath("js/wiki/mini-a-graph.js"))
      previewGraph = new MiniAWikiGraph({
        graphDir: this._getGraphPath(), graphRaw: "{}", autosave: "off", modelExtractors: [],
        implicitLinks: isUnDef(this._config.wikigraphimplicitlinks) || toBoolean(this._config.wikigraphimplicitlinks) !== false
      })
      this._graph = previewGraph
    }
    try {
      return __miniAGraphUpgrade(this, merge({ graphOnly: true, resumeOnly: action === "resume" }, p))
    } finally {
      if (previewGraph) {
        previewGraph._pendingSave = false
        previewGraph.close()
        this._graph = __
      }
    }
  }
  if (!isObject(this._graph) && !mountGraphRequest) {
    if (toBoolean(this._config.usegraph) !== true) return { ok: false, error: "wiki graph is not enabled (usewikigraph=true; manager config: usegraph=true)" }
    if (this._catalog) return { ok: false, error: "generated wiki catalog has no primary graph; use graph stats for mounted graphs or configure wikiroot for primary graph operations" }
    return { ok: false, error: "wiki graph is enabled but no graph is loaded; read-only wikis require an existing .mini-a-wiki-graph/graph.json or configured FalkorDB; check initialization warnings" }
  }
  // read-only wikis can query an existing graph (local graph.json or external FalkorDB)
  // but never build or persist one
  if (this._access !== "rw") {
    var mutating = ["build", "reconcile", "embeddings", "report"].indexOf(action) >= 0 && p.preview !== true || (action === "falkor" && !isString(p.query))
    if (mutating) return { ok: false, error: "wiki is read-only: graph '" + action + "' requires wikiaccess=rw" }
  }
  if (action === "embeddings") {
    var embeddingOptions = merge(p, this.graphBuildSettings(p).effective)
    return new MiniAGraphReconciler(this._graph).refreshEmbeddings(this._graphPages(), embeddingOptions)
  }
  if (action === "reconcile") {
    var reconcileOptions = merge({}, p)
    if (isUnDef(p.reconcile) && this.graphBuildSettings({}).effective.reconcile === "off") reconcileOptions.reconcile = "lexical"
    var reconcileEffective = this.graphBuildSettings(reconcileOptions).effective
    if (reconcileEffective.reconcile === "off") return { ok: true, status: "off", changed: false, calls: 0 }
    return this._graph.build(this._graphPages(), merge(reconcileOptions, reconcileEffective, { extraction: "structural", modelHelp: "off", lexicalCandidates: this._graphLexicalCandidates.bind(this) }))
  }
  if (action === "build") {
    var effective = this.graphBuildSettings(p).effective
    var result = this._graph.build(this._graphPages(), merge(p, effective, { lexicalCandidates: this._graphLexicalCandidates.bind(this) }))
    if (p.report === true && p.preview !== true && isFunction(this._graph.saveReport)) this._graph.saveReport()
    return result
  }
  if (action === "tags") {
    var page = this.read(p.path), node = this._graph._state.nodes["doc:" + p.path]
    if (!page || !node || node.props.revision !== sha1(page.raw)) return { ok: false, error: "stale-graph-evidence: rebuild graph first" }
    var vocabulary = Object.keys(this._graph._state.nodes).filter(function(id) { return id.indexOf("tag:") === 0 }).map(function(id) { return id.substring(4) })
    return this._graph.tagSuggestions(p.path, page.meta && page.meta.tags, vocabulary)
  }
  if (action === "report") return isFunction(this._graph.saveReport) ? this._graph.saveReport(p) : { ok: false, error: "report not supported" }
  if ((action === "neighbors" || action === "retrieve") && isString(p.path) && p.path.startsWith("@")) {
    var mres = this._resolveMountPath(p.path)
    if (!mres || !mres.mount) return { ok: false, error: "mount not found" }
    var mountGraph = this._mountGraph(mres.mount)
    if (!isObject(mountGraph)) return { ok: false, error: "mount graph not available" }
    if (action === "neighbors") {
      if (retrievalLookup) this._recordUsage("graph", "retrieval_lookups")
      var nres = mountGraph.neighbors("doc:" + mres.localPath)
      return nres.map(function(e) {
        var out = merge({}, e)
        if (String(out.from).startsWith("doc:")) out.from = "doc:@" + mres.name + "/" + String(out.from).substring(4)
        if (String(out.to).startsWith("doc:")) out.to = "doc:@" + mres.name + "/" + String(out.to).substring(4)
        return out
      })
    }
    var rres = mountGraph.retrieve(p.concepts || p.query || mres.localPath, p)
    if (isArray(rres.pages)) {
      rres.pages = rres.pages.map(function(pg) { return merge(pg, { path: "@" + mres.name + "/" + pg.path }) })
    }
    return rres
  }
  if (action === "query") return this._graph.query(isString(p.text) ? p.text : (isString(p.query) ? p.query : ""), p)
  if (action === "neighbors") {
    if (retrievalLookup) this._recordUsage("graph", "retrieval_lookups")
    return this._graph.neighbors(isString(p.node) ? p.node : (isString(p.path) ? ("doc:" + p.path) : ""), p)
  }
  if (action === "path") return this._graph.path(p.from || p.a || "", p.to || p.b || "", p)
  if (action === "communities") return this._graph.detectCommunities()
  if (action === "surprise") return this._graph.crossDocumentSurprise()
  if (action === "stats") return this._graph.stats(p)
  if (action === "export") return this._graph.export(isString(p.format) ? p.format : "mermaid")
  if (action === "falkor") {
    if (isString(p.query)) return this._graph.falkorQuery(p.query)
    var synchronized = this._graph.falkorSync()
    var syncMarker = this._graph._graphDir + "/remote-sync.json"
    if (synchronized && synchronized.ok === true && io.fileExists(syncMarker)) io.rm(syncMarker)
    return synchronized
  }
  if (action === "retrieve") return this._graph.retrieve(p.concepts || p.query || "", p)
  if (action === "answer") return this._graph.answer(p.question || p.query || "", p)
  if (action === "cross") {
    var seeds
    if (isString(p.path) && p.path.length > 0 && !p.path.startsWith("@")) {
      seeds = [p.path]
    } else if (isString(p.query) && p.query.length > 0) {
      seeds = this._graph.query(p.query).filter(function(h) { return isString(h.id) && h.id.startsWith("doc:") })
        .map(function(h) { return h.id.substring(4) }).slice(0, isNumber(p.cap) ? p.cap : 5)
    } else {
      return { ok: false, error: "graph op=\"cross\" requires path or query" }
    }
    return { ok: true, entries: this._crossWikiExpand(seeds, p) }
  }
  return { ok: false, error: "unknown graph op: " + action }
}

MiniAWikiManager.prototype.list = function(prefix, options) {
  var pfx  = isString(prefix) ? prefix : ""
  var opts = isObject(options) ? options : {}
  // Mount routing: @name/... → list that mount
  if (pfx.startsWith("@")) {
    var mres = this._resolveMountPath(pfx.endsWith("/") ? pfx + "_dummy.md" : pfx)
    if (mres && mres.mount) return mres.mount.manager.list(mres.localPath.replace(/_dummy\.md$/, ""), options)
    return []
  }
  var pages
  try { pages = this._safeListPages(pfx) } catch(e) { pages = [] }
  var offset = isNumber(opts.offset) && opts.offset > 0 ? Math.floor(opts.offset) : 0
  var limit = isNumber(opts.limit) && opts.limit > 0 ? Math.floor(opts.limit) : __
  var slicedPages = isNumber(limit) ? pages.slice(offset, offset + limit) : (offset > 0 ? pages.slice(offset) : pages)
  if (opts.withMeta !== true) return slicedPages
  var self = this
  return slicedPages.map(function(p) {
    var m = self._metaFor(p)
    return {
      path       : p,
      title      : isMap(m) && isString(m.title)       ? m.title       : p.replace(/\.md$/i, "").replace(/[-_/]/g, " "),
      description: isMap(m) && isString(m.description) ? m.description : "",
      type       : isMap(m) && isString(m.type)        ? m.type        : "",
      updated    : isMap(m) && isDef(m.updated)        ? __miniAWikiIsoDay(m.updated) : ""
    }
  })
}

// _resolveMountPath: parse @name/localpath → { mount, localPath } or null
MiniAWikiManager.prototype._resolveMountPath = function(path) {
  if (!isString(path) || !path.startsWith("@")) return null
  var withoutAt = path.substring(1)
  var slashIdx  = withoutAt.indexOf("/")
  var name      = slashIdx >= 0 ? withoutAt.substring(0, slashIdx) : withoutAt
  var localPath = slashIdx >= 0 ? withoutAt.substring(slashIdx + 1) : ""
  var mounts    = isArray(this._mounts) ? this._mounts : []
  for (var i = 0; i < mounts.length; i++) {
    if (mounts[i].name === name) return { mount: mounts[i], localPath: localPath, name: name }
  }
  return { mount: null, localPath: localPath, name: name }
}

// Resolve the public MCP/wiki selector in one place.  This deliberately only
// returns direct mounts: a mounted manager's own mounts are never implicitly
// inherited by its parent federation.
MiniAWikiManager.prototype.resolveWikiSelection = function(selector) {
  var mounts = isArray(this._mounts) ? this._mounts : []
  var available = ["primary"].concat(mounts.map(function(m) { return m.name }))
  var values = isUnDef(selector) || selector === null ? ["*"] : (isArray(selector) ? selector : [selector])
  var seen = {}, selected = [], unknown = []
  for (var i = 0; i < values.length; i++) {
    if (!isString(values[i])) return { ok: false, error: "invalid-wiki", available: available }
    var name = values[i].trim().replace(/^@/, "")
    if (name === "*") {
      available.forEach(function(n) { if (!seen[n]) { seen[n] = true; selected.push(n) } })
      continue
    }
    if (seen[name]) return { ok: false, error: "duplicate-wiki", wiki: name, available: available }
    if (available.indexOf(name) < 0) { unknown.push(name); continue }
    seen[name] = true; selected.push(name)
  }
  if (unknown.length > 0) return { ok: false, error: "unknown-wiki", wiki: unknown[0], available: available }
  if (selected.length === 0) return { ok: false, error: "invalid-wiki", available: available }
  return {
    ok: true,
    available: available,
    targets: selected.map(function(name) {
      if (name === "primary") return { name: "primary", manager: this, mounted: false }
      var mount = mounts.filter(function(m) { return m.name === name })[0]
      return { name: name, manager: mount.manager, mounted: true, mount: mount }
    }, this)
  }
}

MiniAWikiManager.prototype._withWikiIdentity = function(results, name) {
  return (isArray(results) ? results : []).map(function(hit) {
    var out = merge({}, hit)
    out.wiki = name
    if (name !== "primary" && !String(out.path || "").startsWith("@")) out.path = "@" + name + "/" + out.path
    if (isString(out.ref)) out.ref = "wiki:" + out.path
    if (isMap(out.passage)) { out.passage = merge({},out.passage,{wiki:name,page:out.path}) }
    return out
  })
}

// Search only the resolved managers.  Each manager supplies enough candidates;
// one shared request budget and a relevance merge precede the global display cap.
// Native scores are retained for diagnostics, never compared across indexes.
MiniAWikiManager.prototype.searchSelected = function(query, options) {
  if (options && isString(options.path) && options.path.indexOf("@") === 0) {
    var route=this._resolveMountPath(options.path), requested=this.resolveWikiSelection(options.wiki)
    if (!route || !route.mount) return {ok:false,error:"mount-not-found"}
    if (!requested.ok) return requested
    if (!requested.targets.some(function(target){return target.name===route.name})) return {ok:false,error:"conflicting-wiki-path"}
    options=merge(options,{wiki:route.name,path:route.localPath})
  }
  var retrievalEngine = this._retrievalEngineFor(options)
  if (options && isDef(options.applicability)) {
    if (!retrievalEngine) return {ok:false,error:"applicability-requires-v2"}
    if (options.forceScan || options.regex || options.caseSensitive || options.path || options.searchIn === "body") return {ok:false,error:"applicability-indexed-search-required"}
  }
  if (retrievalEngine && !(options && (options.forceScan || options.regex || options.caseSensitive || options.path || options.searchIn === "body"))) { var selectedV2 = retrievalEngine.search(query, options); return __miniAWikiSearchHits(selectedV2) }
  var opts = isObject(options) ? options : {}
  var selection = this.resolveWikiSelection(opts.wiki)
  if (!selection.ok) return selection
  var limit = isNumber(opts.limit) && opts.limit > 0 ? opts.limit : 20
  var all = [], sources = [], usedQueries = 0, usedCandidates = 0, truncated = false
  if (["maxQueries","maxCandidates","maxMillis"].some(function(key){return isDef(opts[key]) && (!isFinite(Number(opts[key])) || Number(opts[key])<1)})) return {ok:false,error:"invalid-budget"}
  var maxQueries = Math.min(64, Math.max(1, Number(opts.maxQueries) || 16))
  var maxCandidates = Math.min(512, Math.max(1, Number(opts.maxCandidates) || 32))
  var scanState = { scanned: 0, budget: Number(this._config.wikisearchscanbudget) > 0 ? Number(this._config.wikisearchscanbudget) : 1000,
    deadline: Date.now() + Math.min(Number(opts.maxMillis) || 15000, Number(this._config.wikisearchscanmaxms) || 15000), truncated: false }
  var targets = selection.targets.filter(function(target) { return !target.manager._catalog })
  targets.sort(function(a,b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0 })
  var searchTarget = function(target, index, followup, remainingSources) {
    var source = followup ? sources.filter(function(s){return s.wiki===target.name})[0] : {wiki:target.name,status:"omitted",candidates:0}
    if (!followup) sources.push(source)
    if (usedQueries >= maxQueries || usedCandidates >= maxCandidates || Date.now() >= scanState.deadline) {if(!followup)source.reason="budget";return}
    var allocation = Math.max(1, Math.floor((maxCandidates-usedCandidates)/(remainingSources || targets.length-index)))
    if (!followup && targets.length>1) allocation=Math.min(allocation,Math.max(2,Math.floor(maxCandidates/(targets.length*2))))
    var localOpts = merge(opts, { limit: Math.min(limit, allocation), maxCandidates:allocation, maxQueries:followup ? Math.max(1,maxQueries-usedQueries-(remainingSources-1)) : 1, maxMillis:Math.max(1,scanState.deadline-Date.now()), __baseOnly:!followup && targets.length>1, __wikiNoMounts:true, wiki:"primary" })
    localOpts.__scanState = scanState
    var result, hits, attemptsCharged=false
    try {
      var engine = target.manager._retrievalEngineFor(localOpts)
      if (engine && !(opts.forceScan || opts.regex || opts.caseSensitive || opts.path || opts.searchIn === "body")) {
        if (followup) localOpts.__excludePages=all.filter(function(hit){return hit.wiki===target.name}).map(function(hit){return target.mounted ? hit.path.substring(target.name.length+2) : hit.path})
        result = engine.search(query,localOpts)
      }
      else result = target.manager.search(query,localOpts)
      usedQueries += result && result.budget ? result.budget.used.queries : 1
      attemptsCharged=true
      hits = isArray(result) ? result : result && result.results
      if (!isArray(hits)) {source.status=result && result.error==="invalid-query"?"invalid-query":"unavailable";source.reason=result && result.error || "source-unavailable";return}
      source.status = result.outcome === "partial" ? "partial" : "searched"
      if (isArray(result.sources) && result.sources.length) {source.reason=result.sources[0].reason;source.status=result.sources[0].status;source.omittedRoutes=result.sources[0].omittedRoutes;source.candidateLimitReached=result.sources[0].candidateLimitReached}
      source.candidates+=hits.length
      usedCandidates += result && result.budget ? result.budget.used.candidates : hits.length
      truncated = truncated || result.truncated === true
      var identified = this._withWikiIdentity(hits,target.name)
      identified.forEach(function(hit, rank) {
        // Native scores from independent indexes are not comparable.
        var terms=global.MiniAWikiRetrievalV2.terms(query), text=(String(hit.title||"")+" "+String(hit.description||hit.summary||"")+" "+String(hit.snippet||"")).toLowerCase()
        var coverage=terms.length ? terms.filter(function(term){return text.indexOf(term)>=0}).length/terms.length : 0
        var components=hit.scoreComponents || {coverage:coverage*3,title:String(hit.title||"").toLowerCase()===query.toLowerCase()?2:0}
        hit.rankScore=Number(components.exactTitle||0)+Number(components.coverage||0)+Number(components.phrase||0)+Number(components.title||0)+Number(components.heading||0)+1/(61+rank)
        hit.scoreComponents=components
      },this)
      all=all.concat(identified.filter(function(hit){return !followup || !all.some(function(old){return old.path===hit.path})}))
    } catch(e) {if(!attemptsCharged)usedQueries+=localOpts.maxQueries;source.status="unavailable";source.reason=__miniAErrMsg(e).substring(0,160)}
  }.bind(this)
  targets.forEach(function(target,index){searchTarget(target,index,false)})
  var strong=all.some(function(hit){return hit.scoreComponents && hit.scoreComponents.coverage===3})
  var followups=targets.filter(function(target){var source=sources.filter(function(s){return s.wiki===target.name})[0];return !!target.manager._retrievalV2 && source.status!=="unavailable" && source.status!=="omitted" && (source.candidateLimitReached || !strong || (source.omittedRoutes || []).indexOf("synonyms")>=0)})
  var best=function(target){return all.filter(function(hit){return hit.wiki===target.name}).reduce(function(score,hit){return Math.max(score,hit.rankScore)},0)}
  followups.sort(function(a,b){return best(b)-best(a) || (a.name<b.name?-1:1)})
  followups.forEach(function(target,index){searchTarget(target,index,true,followups.length-index)})
  all.sort(function(a,b){return b.rankScore-a.rankScore || (a.path<b.path?-1:a.path>b.path?1:0)})
  var out = all.slice(0, limit), partial = sources.some(function(source){return source.status!=="searched"})
  out.sources=sources;out.outcome=partial?"partial":out.length?"hits":"zero"
  out.budget={limits:{maxQueries:maxQueries,maxCandidates:maxCandidates},used:{queries:usedQueries,candidates:usedCandidates}}
  out.stopReasons=sources.filter(function(source){return !!source.reason}).map(function(source){return source.reason})
  if (truncated || scanState.truncated || all.length > limit || partial) out.truncated=true
  if (scanState.truncated) {out.scanned=scanState.scanned;out.scanBudget=scanState.budget;out.stopReasons.push("scan-budget")}
  // Status envelopes preserve failures for older array-only callers while allowing
  // agentic callers to use successful evidence with explicit partial coverage.
  if (sources.length && sources.every(function(source){return source.status==="invalid-query"})) return {ok:false,error:"invalid-query",outcome:"invalid-query",results:[],sources:sources}
  if (sources.some(function(source){return source.status==="unavailable"})) return {ok:true,query:query,outcome:"partial",results:out.slice(),sources:sources,budget:out.budget,stopReasons:out.stopReasons,truncated:true}
  return out
}

// ── Citation URLs (wikisourceurl) ──────────────────────────────────────────
// Renders this manager's compiled wikisourceurl template for a wiki-relative path.
// Returns __ when no template is configured (feature off) or rendering fails (a bad
// template degrades to "no URL" rather than throwing on every result).
MiniAWikiManager.prototype.sourceUrl = function(path, extra) {
  if (isUnDef(this._sourceUrlTpl) || !isString(path) || path.length === 0) return __
  var data = merge({
    path       : path,
    pathNoExt  : path.replace(/\.[^./]+$/, ""),
    encodedPath: path.split("/").map(encodeURIComponent).join("/"),
    label      : isString(this._config.label) ? this._config.label : __,
    backend    : this._backendType,
    root       : isString(this._config.root) ? this._config.root : __,
    bucket     : isString(this._config.bucket) ? this._config.bucket : __,
    prefix     : isString(this._config.prefix) ? this._config.prefix : __,
    url        : isString(this._config.url) ? this._config.url : __
  }, isMap(extra) ? extra : {})
  try {
    return String(this._sourceUrlTpl(data))
  } catch(e) {
    this._logFn("warn", "wikisourceurl render failed; citation URLs disabled: " + __miniAErrMsg(e))
    this._sourceUrlTpl = __
    return __
  }
}

// Resolves which manager should render a (possibly @mount/-prefixed) path's citation
// URL, and the path local to that manager. Returns __ for an unknown mount name.
MiniAWikiManager.prototype._resolveSourceManager = function(path) {
  if (!isString(path) || path.charAt(0) !== "@") return { manager: this, localPath: path, mount: __ }
  var mr = this._resolveMountPath(path)
  if (!mr || !mr.mount) return __
  return { manager: mr.mount.manager, localPath: mr.localPath, mount: mr.name }
}

// Sets this._sourceField on entry from the owning manager's template, unless already
// present (e.g. copied through from a delegated read()/mount search() call). Resolves
// @mount/ paths to the mount's own manager/template so a mounted page never gets a
// confidently-wrong local URL. No-op when entry has no string path.
MiniAWikiManager.prototype._decorateEntry = function(entry, extra) {
  if (isMap(entry) && this._config.suppressSourceLinks === true) { delete entry._sourceBrowser; return entry }
  if (!isMap(entry) || !isString(entry.path) || entry.path.length === 0) return entry
  var field = this._sourceField
  if (isDef(entry[field])) { delete entry._sourceBrowser; return entry }
  var res = this._resolveSourceManager(entry.path)
  if (!res) return entry
  var browser = isMap(extra) && isDef(extra.sourceBrowser) ? extra.sourceBrowser : isMap(entry.meta) ? entry.meta.source_browser : isMap(entry.frontmatter) ? entry.frontmatter.source_browser : entry._sourceBrowser
  delete entry._sourceBrowser
  var links = __miniASourceLinkRender(browser, res.manager._sourceLinks)
  if (links.primary) {
    entry[field] = links.primary
    if (links.original && field !== "originalUrl") entry.originalUrl = links.original
    if (links.raw && field !== "rawUrl") entry.rawUrl = links.raw
    return entry
  }
  if (isUnDef(res.manager._sourceUrlTpl)) return entry
  var data = merge({}, isMap(extra) ? extra : {})
  if (isUnDef(data.mount) && isString(res.mount)) data.mount = res.mount
  // search/agenticSearch hits carry entry.title; read()'s page object carries
  // meta.title instead (open/agenticRead/grep build their results from read()).
  if (isUnDef(data.title)) {
    if (isString(entry.title)) data.title = entry.title
    else if (isMap(entry.meta) && isString(entry.meta.title)) data.title = entry.meta.title
  }
  var rendered = res.manager.sourceUrl(res.localPath, data)
  if (isDef(rendered)) entry[field] = rendered
  return entry
}

// Carry the primary and secondary citation links through sliced results.
MiniAWikiManager.prototype._copySourceLinks = function(target, source) {
  ;[this._sourceField, "originalUrl", "rawUrl"].forEach(function(field) {
    if (isDef(source[field])) target[field] = source[field]
  })
}

MiniAWikiManager.prototype._decorateEntries = function(list, extra) {
  if (!isArray(list)) return list
  var self = this
  list.forEach(function(entry) { self._decorateEntry(entry, extra) })
  return list
}

// Opt-in (wikisourceinline): appends the rendered URL into a result's prose field too,
// for models that attend to text more reliably than to sibling JSON keys. Only applied
// to discovery results (search description / agenticSearch summary), never to read/open
// bodies.
MiniAWikiManager.prototype._applyInlineSource = function(list, textField) {
  if (this._sourceInline !== true || !isArray(list)) return list
  var field = this._sourceField
  list.forEach(function(entry) {
    if (!isMap(entry) || isUnDef(entry[field]) || !isString(entry[textField])) return
    entry[textField] = entry[textField] + " [" + field + ": " + entry[field] + "]"
  })
  return list
}

MiniAWikiManager.prototype._normalizeRetrievalPath = function(path) { return __miniAWikiNormalizePath(path, { requireMarkdown: true }) }

MiniAWikiManager.prototype.configure = function(config) {
  if (this._federationV2) { this._federationV2.closed = true; this._federationV2 = __ }
  if (this._retrievalV2) this._retrievalV2.close()
  if (this._legacyRetrievalV2) this._legacyRetrievalV2.close()
  this._retrievalV2 = __
  this._legacyRetrievalV2 = __
  var cfg = isMap(config) ? config : {}
  this._fileAccess = new MiniAFileAccess(cfg.fileallow)
  if (cfg.__catalog !== true && (["s3", "es", "http", "https"].indexOf(String(cfg.backend || "fs").trim().toLowerCase()) < 0)) this._fileAccess.assert(cfg.root || ".")
  if (isString(cfg.indexdir) && cfg.indexdir.length) this._fileAccess.assert(cfg.indexdir)
  if (isUnDef(cfg.wikiretrievalv2) && isString(getEnv("OAF_MINI_A_WIKI_RETRIEVAL_V2"))) cfg.wikiretrievalv2 = getEnv("OAF_MINI_A_WIKI_RETRIEVAL_V2")
  // Keep launcher defaults unset so an explicit option or environment override wins.
  if (isUnDef(cfg.wikiretrievalv2)) cfg.wikiretrievalv2 = true
  if (isUnDef(cfg.wikiretrievalconfig) && isString(getEnv("OAF_MINI_A_WIKI_RETRIEVAL_CONFIG"))) cfg.wikiretrievalconfig = getEnv("OAF_MINI_A_WIKI_RETRIEVAL_CONFIG")
  var validatedRetrievalConfig = cfg.maintenanceSourceOnly !== true && toBoolean(cfg.wikiretrievalv2) === true ? global.MiniAWikiRetrievalV2.config(cfg.wikiretrievalconfig) : __
  // The explicit runtime value wins. The environment form is intentionally
  // read here too so direct manager/MCP construction has the same behaviour as
  // the Mini-A launcher.
  if (isUnDef(cfg.wikilexical) && isString(getEnv("OAF_MINI_A_WIKI_LEXICAL"))) cfg.wikilexical = getEnv("OAF_MINI_A_WIKI_LEXICAL")
  // The catalog has no lexical index. Resolve mount-relative resources only
  // inside each mount, never against the process working directory.
  this._lexicalConfig = __miniAWikiLexicalConfig(cfg.__catalog ? __ : cfg.wikilexical, cfg.root, this._fileAccess)
  this._lexicalFingerprint = __miniAWikiLexicalFingerprint(this._lexicalConfig)
  // Citation URLs (wikisourceurl): opt-in Handlebars template rendering a canonical
  // origin URL onto retrieval results. See "Citation URL templating" helpers above.
  if (isUnDef(cfg.wikisourceurl) && isString(getEnv("OAF_MINI_A_WIKI_SOURCE_URL"))) cfg.wikisourceurl = getEnv("OAF_MINI_A_WIKI_SOURCE_URL")
  this._sourceField  = isString(cfg.wikisourcefield) && cfg.wikisourcefield.trim().length > 0 ? cfg.wikisourcefield.trim() : "sourceUrl"
  this._sourceInline = toBoolean(cfg.wikisourceinline) === true
  this._sourceUrlTpl = __
  this._sourceLinks = {}
  var mappings = cfg.wikisourcelinks || getEnv("OAF_MINI_A_WIKI_SOURCE_LINKS")
  if (isDef(mappings) && cfg.suppressSourceLinks !== true) {
    try { this._sourceLinks = __miniAIngestData(mappings) }
    catch(ignore) { this._logFn("warn", "Invalid wiki source link mappings") }
  }
  if (cfg.suppressSourceLinks !== true && isString(cfg.wikisourceurl) && cfg.wikisourceurl.trim().length > 0) {
    try {
      __miniAWikiEnsureTemplateHelpers()
      // Compiled once here, not per-result: ow.template.parse()/getTemplate() both
      // re-enter __requireHB() on every call, which would mean ~20 Handlebars compiles
      // per search. Handlebars may not be thread-safe (see ow.template.parse's own
      // docstring), so this compiled template is only ever invoked from the single-
      // threaded decoration pass, never from the wikisearchparallel scan fan-out.
      this._sourceUrlTpl = ow.template.getTemplate(cfg.wikisourceurl.trim())
    } catch(e) {
      this._logFn("warn", "Invalid wikisourceurl template; citation URLs disabled: " + __miniAErrMsg(e))
      this._sourceUrlTpl = __
    }
  }
  var accessRaw  = isDef(cfg.access) ? String(cfg.access).toLowerCase().trim() : "ro"
  var backendRaw = isDef(cfg.backend) ? String(cfg.backend).toLowerCase().trim() : "fs"
  this._access      = accessRaw === "rw" ? "rw" : "ro"
  if (backendRaw === "https") backendRaw = "http"
  this._backendType = ["s3", "es", "s3fs", "http"].indexOf(backendRaw) >= 0 ? backendRaw : "fs"
  // A local ZIP-compatible filesystem root is a wiki bundle, not a writable
  // directory. Detect it before any bootstrap/index/graph work can write.
  this._archiveRoot = this._backendType === "fs" && this._isArchiveRoot(cfg.root)
  if (this._archiveRoot) this._access = "ro"
  if (this._backendType === "http") this._access = "ro"
  this._config  = cfg
  this._graph = __
  this._searchIndex = __
  this._mounts  = isArray(this._mounts) ? this._mounts : []
  this._ensureIndexRuntime()
  this._catalog = cfg.__catalog === true
  if (this._catalog) {
    this._access = "ro"
    this._backendType = "catalog"
    this._backend = this._makeCatalogBackend()
    return
  }
  this._backend = this._backendType === "s3" ? this._makeS3Backend(cfg) : (this._backendType === "es" ? this._makeEsBackend(cfg) : (this._backendType === "s3fs" ? this._makeS3FsBackend(cfg) : (this._backendType === "http" ? this._makeHttpBackend(cfg) : this._makeFsBackend(cfg))))
  // true per-instance nonce, not just the backend-identity hash: $cache(name) is a
  // process-global registry, and two managers can share the same backend identity
  // (e.g. tests constructing several managers against the same fixture root) — without
  // this, the second instance's cache setup would silently reuse the first instance's
  // loader closure/backend reference.
  this._instanceNonce = sha1(this._getBackendIdentity() + "|" + String(new Date().getTime()) + "|" + String(Math.random())).substring(0, 12)
  if (cfg.maintenanceSourceOnly === true) return // authoritative Markdown only; never a retrieval fallback
  if (this._archiveRoot && toBoolean(cfg.wikiretrievalv2) === true && isString(cfg.indexdir) && cfg.indexdir.trim().length) {
    var archive = String(this._backend.root), nestedBundle = false
    // A default-mode wiki export keeps its index in a nested mini-a-wiki-index.zip.
    try {
      var archiveFile = new java.util.zip.ZipFile(archive)
      try { nestedBundle = archiveFile.getEntry("mini-a-wiki-index.zip") !== null && archiveFile.getEntry(".mini-a-wiki-serving/current.json") === null && archiveFile.getEntry(".mini-a-wiki-lucene/") === null } finally { archiveFile.close() }
    } catch(ignoreNested) {}
    this._hydrateArtifactBundle(function() { var f = new java.io.File(archive); return { etag: String(java.nio.file.Files.getLastModifiedTime(f.toPath())) + ":" + Number(f.length()) } }, function() {
      if (!nestedBundle) return new java.io.FileInputStream(archive)
      var holder = new java.util.zip.ZipFile(archive), temp = java.io.File.createTempFile("mini-a-nested-", ".zip"), source = holder.getInputStream(holder.getEntry("mini-a-wiki-index.zip"))
      try { java.nio.file.Files.copy(source, temp.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING) } finally { source.close(); holder.close() }
      temp.deleteOnExit()
      return new java.io.FileInputStream(temp)
    }, "archive", archive)
  }
  this._hydrateS3Artifacts()
  if (this._backendType === "http") this._hydrateHttpArtifacts()
  this._artifactLastCheckAt = new Date().getTime()
  this._initializeGraph()
  this._bootstrapWiki()
  if (toBoolean(cfg.wikiretrievalv2) === true) {
    var unpublished = !this._hasRetrievalPublication({ root: this._getIndexRoot() + "/.mini-a-wiki-serving" })
    this._retrievalV2 = new global.MiniAWikiRetrievalV2(this, validatedRetrievalConfig, unpublished)
    // Only an unpublished wiki is legacy. Never downgrade a published but
    // incompatible/corrupt generation, or a publication with a rollback pointer.
    if (!this._hasRetrievalPublication(this._retrievalV2)) {
      this._legacyRetrievalV2 = this._retrievalV2
      this._retrievalV2 = __
      var wikiName = isString(cfg.wikiMountName) ? "@" + cfg.wikiMountName : "primary"
      if (this._bootstrappedEmptyWiki) {
        this._logFn("info", "[wiki " + wikiName + "] Initialized a new wiki with Markdown starter files. /wiki init creates the wiki structure; run /wiki reindex to build and enable V2 retrieval. Using legacy retrieval until then.")
      } else {
        this._logFn("warn", "[wiki " + wikiName + "] wikiretrievalv2=true requested, but no V2 serving generation exists (v2-build-required); using legacy retrieval. Run an explicit writable V2 reindex or publish compatible artifacts to enable V2.")
      }
    }
  }
}

MiniAWikiManager.prototype._hasRetrievalPublication = function(engine) {
  return ["current.json", "previous.json"].some(function(name) {
    var path = engine.root + "/" + name
    return io.fileExists(path) || java.nio.file.Files.isSymbolicLink(new java.io.File(path).toPath())
  })
}

// A fallback reader can observe a later explicit build or refreshed bundle.
// Once a publication exists, V2 owns errors; its removal must not trigger scans.
MiniAWikiManager.prototype._refreshRetrievalMode = function() {
  if (!this._legacyRetrievalV2) return
  this._maybeRefreshArtifactBundle()
  var engine = this._legacyRetrievalV2
  if (this._access !== "rw") engine.root = this._activeBundleRoot() + "/.mini-a-wiki-serving"
  if (this._hasRetrievalPublication(engine)) {
    global.__miniAWikiKnowledge.install(this)
    this._retrievalV2 = engine
    this._legacyRetrievalV2 = __
  }
}

// Mixed selections use the existing page-oriented federation adapter. Each
// source still searches with its own effective engine; no V2 failure is scanned.
MiniAWikiManager.prototype._retrievalEngineFor = function(options) {
  this._refreshRetrievalMode()
  var selection = this.resolveWikiSelection(options && options.__wikiNoMounts === true ? "primary" : options && options.wiki)
  var engine = this._retrievalV2 || this._legacyRetrievalV2
  if (!selection.ok) return engine
  var targets = selection.targets.filter(function(target) { return !target.manager._catalog })
  var allV2 = targets.length > 0
  targets.forEach(function(target) {
    target.manager._refreshRetrievalMode()
    if (!target.manager._retrievalV2) allV2 = false
  })
  if (!allV2) return __
  if (engine) return engine
  // A catalog coordinates published readers; it owns no index, analyzer or disk state.
  if (!this._federationV2) this._federationV2 = global.MiniAWikiRetrievalV2.coordinator(this)
  return this._federationV2
}

MiniAWikiManager.prototype.supportsRetrievalV2 = function(options) {
  return !!this._retrievalEngineFor(options)
}

MiniAWikiManager.prototype._initializeGraph = function() {
  var cfg = this._config
  if (toBoolean(cfg.usegraph) === true) {
    try {
      loadLib(__miniAPath("js/wiki/mini-a-graph.js"))
      var graphCfg = {
        graphDir: this._getGraphPath(),
        communityAlgo: isString(cfg.wikigraphcommunity) ? cfg.wikigraphcommunity : "louvain",
        falkor: isMap(cfg.wikigraphfalkor) ? cfg.wikigraphfalkor : __,
        llmExtractFn: isFunction(cfg.llmExtractFn) ? cfg.llmExtractFn : __,
        family: this._access === "rw" && isFunction(cfg.familySession) ? cfg.familySession() : __,
        modelExtractors: cfg.modelExtractors,
        decisionExtractor: cfg.decisionExtractor,
        modelFingerprint: cfg.modelFingerprint,
        readOnly: this._access !== "rw",
        autosave: isString(cfg.wikigraphautosave) ? cfg.wikigraphautosave : "always",
        saveDebounceMs: isNumber(cfg.wikigraphsavedebouncems) ? cfg.wikigraphsavedebouncems : 5000,
        // Unlinked page-title mentions become MENTIONS_PAGE edges unless explicitly disabled.
        implicitLinks: isDef(cfg.wikigraphimplicitlinks) ? toBoolean(cfg.wikigraphimplicitlinks) !== false : true
      }
      graphCfg.graphRaw = this._readArchiveGraph()
      // read-only wikis consume an existing graph (local graph.json or an external FalkorDB);
      // they never create one, so skip silently when there is nothing to consume.
      if (this._access !== "rw" &&
          !isString(graphCfg.graphRaw) &&
          !io.fileExists(graphCfg.graphDir + "/graph.json") &&
          !(isMap(graphCfg.falkor) && isString(graphCfg.falkor.host))) {
        this._graph = __
      } else {
        this._graph = new MiniAWikiGraph(graphCfg, function(level, msg) { this._logFn(level, msg) }.bind(this))
      }
    } catch(graphErr) {
      this._logFn("warn", "Graph support unavailable: " + __miniAErrMsg(graphErr))
      this._graph = __
    }
    // Cache identity only; acquire() still validates the publication and every
    // graph support is checked against its pinned page revision before use.
    this._graphServingGeneration = __
    try {
      var graphPointer = this._activeBundleRoot() + "/.mini-a-wiki-serving/current.json"
      if (io.fileExists(graphPointer)) this._graphServingGeneration = af.fromJson(io.readFileString(graphPointer)).generation
    } catch(ignoreGraphPointer) {}
  }
}

MiniAWikiManager.prototype._isArchiveRoot = function(root) {
  if (!isDef(root) || String(root).trim().length === 0) return false
  try {
    var file = new java.io.File(String(root).trim())
    return file.isFile() && /\.(zip|okt)$/i.test(String(file.getName()))
  } catch(e) { return false }
}

MiniAWikiManager.prototype._bootstrapWiki = function() {
  this._bootstrappedFiles = []
  this._bootstrappedEmptyWiki = false
  if (this._config.skipBootstrap === true) return
  try {
    var pages = this.list("")
    var hasAgents = this._backend.exists("AGENTS.md")
    var hasIndex  = this._backend.exists("index.md")
    if (this._access !== "rw") return

    // Bootstrap a brand-new wiki, or upgrade the legacy AGENTS-only bootstrap.
    if (pages.length > 0 && !(pages.length === 1 && hasAgents && !hasIndex)) return

    var now = new Date().toISOString()
    if (this._createMissing("AGENTS.md", __miniAWikiAgentsTemplate(now))) this._bootstrappedFiles.push("AGENTS.md")
    if (this._createMissing("index.md", __miniAWikiIndexRootTemplate(now))) this._bootstrappedFiles.push("index.md")
    if (this._createMissing("log.md", __miniAWikiLogTemplate(now))) this._bootstrappedFiles.push("log.md")
    this._bootstrappedEmptyWiki = pages.length === 0 && this._bootstrappedFiles.length > 0
  } catch(e) {}
}

MiniAWikiManager.prototype._normalizeSectionPath = function(path) {
  if (!isString(path) || path.trim().length === 0) return ""
  var value = String(path).trim().replace(/\\/g, "/")
  if (value.toLowerCase().endsWith("/index.md")) value = value.substring(0, value.length - "index.md".length)
  if (value.toLowerCase().endsWith(".md")) value = value.substring(0, value.lastIndexOf("/") + 1)
  if (value.length === 0) return ""
  value = __miniAWikiNormalizePath(value, { allowDirectory: true })
  if (value.length > 0 && !value.endsWith("/")) value = value + "/"
  return value
}

MiniAWikiManager.prototype._pageDir = function(path) {
  if (!isString(path) || path.indexOf("/") < 0) return ""
  return path.substring(0, path.lastIndexOf("/") + 1)
}

MiniAWikiManager.prototype._pageTitle = function(path) {
  var meta = this._metaFor(path)
  if (isMap(meta) && isString(meta.title) && meta.title.trim().length > 0) return meta.title.trim()
  return path.replace(/\.md$/i, "").replace(/.*\//, "").replace(/[-_]/g, " ")
}

MiniAWikiManager.prototype._relativePath = function(fromPage, targetPage) {
  var fromDir = this._pageDir(fromPage)
  var fromParts = fromDir.length > 0 ? fromDir.replace(/\/$/, "").split("/") : []
  var targetParts = targetPage.split("/")
  while (fromParts.length > 0 && targetParts.length > 0 && fromParts[0] === targetParts[0]) {
    fromParts.shift()
    targetParts.shift()
  }
  var rel = []
  for (var i = 0; i < fromParts.length; i++) rel.push("..")
  rel = rel.concat(targetParts)
  return rel.length > 0 ? rel.join("/") : targetPage.replace(/.*\//, "")
}

// _makeIndexContent: generates a section or root index page.
// pagesInfo (optional): { pages:[{path,title,description,type,updated,relPath}], sections:[{indexPath,title,pageCount,updated}], recent:[string], attachedWikis:[{name,description,backend,pages}] }
MiniAWikiManager.prototype._makeIndexContent = function(indexPath, title, description, pagesInfo) {
  var now = new Date().toISOString()
  var isoValue = function(value, fallback) {
    if (isUnDef(value) || value === null || String(value).trim().length === 0) return fallback
    try { if (isDate(value)) return value.toISOString() } catch(eDate) {}
    return String(value)
  }
  var created = isMap(pagesInfo) ? isoValue(pagesInfo.created, now) : now
  var updated = isMap(pagesInfo) ? isoValue(pagesInfo.updated, now) : now
  var isRoot = indexPath === "index.md"
  var sectionName = isString(title) && title.trim().length > 0 ? title.trim()
    : (isRoot ? "Wiki Home" : indexPath.replace(/\/index\.md$/i, "").replace(/[-_/]/g, " "))
  var desc = isString(description) && description.trim().length > 0 ? description.trim()
    : (isRoot ? "Main entrypoint and catalog for this wiki." : "Navigation index for this wiki section.")

  var lines = [
    "---",
    "title: " + sectionName,
    "description: " + desc,
    "created: " + created,
    "updated: " + updated,
    "tags:",
    "  - index",
    "---",
    "",
    "# " + sectionName,
    "",
    desc,
    ""
  ]

  var pi = isMap(pagesInfo) ? pagesInfo : null

  if (pi) {
    var sections = isArray(pi.sections) ? pi.sections : []
    var pages    = isArray(pi.pages)    ? pi.pages    : []
    var recent   = isArray(pi.recent)   ? pi.recent   : []
    var attached = isArray(pi.attachedWikis) ? pi.attachedWikis : []

    if (isRoot && attached.length > 0) {
      lines.push("## Attached wikis", "")
      attached.forEach(function(w) {
        lines.push("- @" + w.name + " — " + (w.description || "") + " (" + (w.backend || "fs") + ") · " + (w.pages || 0) + " pages")
      })
      lines.push("")
    }

    if (isRoot) {
      lines.push("## Start here", "")
      lines.push("- [AGENTS.md](AGENTS.md) — contribution rules, schema, and workflow for agents.")
      lines.push("- [log.md](log.md) — append-only journal of recent writes and moves.")
      lines.push("")
    }

    if (sections.length > 0) {
      lines.push("## Sections", "")
      lines.push("| Section | Pages | Updated |")
      lines.push("|---|---|---|")
      sections.forEach(function(s) {
        lines.push("| [" + s.title + "](" + s.indexPath + ") | " + (s.pageCount || 0) + " | " + (s.updated || "") + " |")
      })
      lines.push("")
    } else {
      lines.push("## Sections", "", "- Add section index links here as the wiki grows.", "")
    }

    if (pages.length > 0) {
      lines.push("## Pages", "")
      lines.push("| Page | Updated | Summary |")
      lines.push("|---|---|---|")
      pages.forEach(function(p) {
        lines.push("| [" + p.title + "](" + (p.relPath || p.path) + ") | " + (p.updated || "") + " | " + (p.description || "") + " |")
      })
      lines.push("")
    } else {
      lines.push("## Pages", "", "- Add top-level page links here.", "")
    }

    if (isRoot && recent.length > 0) {
      lines.push("## Recent", "")
      recent.forEach(function(e) { lines.push("- " + e) })
      lines.push("")
    } else if (isRoot) {
      lines.push("## Recent", "", "- See [log.md](log.md) for recent changes.", "")
    }
  } else {
    // Placeholder template (no live page data available yet)
    if (isRoot) {
      lines.push("## Start here", "")
      lines.push("- [AGENTS.md](AGENTS.md) — contribution rules, schema, and workflow for agents.")
      lines.push("- [log.md](log.md) — append-only journal of recent writes and moves.")
      lines.push("")
    }
    lines.push("## Sections", "", "- Add section index links here.", "", "## Pages", "", "- Add page links here.", "")
  }

  return lines.join("\n")
}

// _isoDay: YYYY-MM-DD from a front-matter `updated` value. af.fromYAML turns ISO date
// strings into Date objects, so a plain String(...).substring(0,10) yields "Sun Aug 02".
var __miniAWikiIsoDay = function(value) {
  if (isUnDef(value) || value === null) return ""
  try {
    if (isDate(value)) return value.toISOString().substring(0, 10)
  } catch(eDate) {}
  var s = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10)
  try {
    var d = new Date(s)
    if (!isNaN(d.getTime())) return d.toISOString().substring(0, 10)
  } catch(eParse) {}
  return s.substring(0, 10)
}

// _indexBodyExtras: pulls out the parts of an existing index page that regenerateIndexes does
// not own, so author-written content survives a regeneration:
//   intro    - prose between the `# Title` heading and the first `##` section
//   sections - whole `## ...` blocks whose heading is not one of the generated ones
MiniAWikiManager.prototype._indexBodyExtras = function(body) {
  var out = { intro: "", sections: "" }
  if (!isString(body) || body.length === 0) return out
  var generated = { "attached wikis": true, "start here": true, "sections": true, "pages": true, "recent": true }
  var lines = body.split(/\r?\n/)
  var intro = []
  var kept  = []
  var keeping = false
  var seenHeading = false
  for (var i = 0; i < lines.length; i++) {
    var line = String(lines[i])
    var m = line.match(/^##\s+(.+?)\s*$/)
    if (m) {
      seenHeading = true
      keeping = generated[String(m[1]).toLowerCase()] !== true
    }
    if (keeping) { kept.push(line); continue }
    if (!seenHeading && !/^#\s+/.test(line)) intro.push(line)
  }
  out.intro    = intro.join("\n").replace(/^\s+|\s+$/g, "")
  out.sections = kept.join("\n").replace(/^\s+|\s+$/g, "")
  return out
}

// regenerateIndexes: rebuilds root and section index.md bodies from live page metadata,
// driving the pagesInfo branch of _makeIndexContent. Existing title/description are preserved.
// options.paths may restrict regeneration to exact index paths. Unchanged pages are skipped,
// which makes repeated deterministic repair runs content-idempotent.
// Returns { ok, regenerated:[path], skipped:[path] }.
MiniAWikiManager.prototype.regenerateIndexes = function(options) {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError() }
  var opts = isObject(options) ? options : {}
  var self = this
  var out = { ok: true, regenerated: [], skipped: [] }

  var allPages = this._safeListPages("")
  var pages = allPages.filter(function(p) {
    var bn = p.split("/").pop()
    return bn !== "index.md" && bn !== "AGENTS.md" && bn !== "log.md"
  })

  // group pages by their immediate directory
  var byDir = {}
  pages.forEach(function(p) {
    var dir = self._pageDir(p)
    if (!isArray(byDir[dir])) byDir[dir] = []
    byDir[dir].push(p)
  })
  // every directory that holds pages gets an index, plus the root
  var dirs = Object.keys(byDir)
  var authoredIndexes = {}
  allPages.forEach(function(p) {
    if (!/(^|\/)index\.md$/.test(p)) return
    var raw = self._backend.read(p)
    if (!isString(raw) || self.parseFrontmatter(raw).meta.ingest_source_index !== true) return
    authoredIndexes[p] = true
    var dir = self._pageDir(p)
    if (dirs.indexOf(dir) < 0) dirs.push(dir)
  })
  if (dirs.indexOf("") < 0) dirs.push("")

  // A directory that holds only nested subdirectories (no direct page of its own, e.g. "a/"
  // when the only page is "a/b/c/page.md") would otherwise never get an index — synthesize a
  // pass-through entry (no direct pages, just child-section links) for every such ancestor, so
  // the index chain reaches root instead of permanently stranding lint's missing_index checks
  // on directories this function could never actually produce.
  var dirSet = {}
  dirs.forEach(function(d) { dirSet[d] = true })
  dirs.slice().forEach(function(d) {
    var parts = d.replace(/\/$/, "").split("/").filter(function(s) { return s.length > 0 })
    var acc = ""
    for (var pi = 0; pi < parts.length - 1; pi++) {
      acc += parts[pi] + "/"
      if (!dirSet[acc]) { dirSet[acc] = true; dirs.push(acc) }
    }
  })

  var infoFor = function(p) {
    var m = self._metaFor(p)
    return {
      path       : p,
      title      : isMap(m) && isString(m.title) && m.title.trim().length > 0 ? m.title.trim() : self._pageTitle(p),
      description: isMap(m) && isString(m.description) ? m.description : "",
      type       : isMap(m) && isString(m.type) ? m.type : "",
      updated    : isMap(m) && isDef(m.updated) ? __miniAWikiIsoDay(m.updated) : ""
    }
  }

  var requestedPaths = isArray(opts.paths) ? opts.paths : []
  // Regenerate children before parents so a parent catalog records the final child metadata
  // in the same pass (and a second identical pass has nothing left to change).
  dirs.sort(function(a, b) {
    var depthA = a.split("/").length, depthB = b.split("/").length
    if (depthA !== depthB) return depthB - depthA
    return a < b ? -1 : (a > b ? 1 : 0)
  }).forEach(function(dir) {
    var indexPath = dir + "index.md"
    if (requestedPaths.length > 0 && requestedPaths.indexOf(indexPath) < 0) return
    if (authoredIndexes[indexPath]) {
      out.skipped.push(indexPath)
      return
    }
    var isRoot    = indexPath === "index.md"

    // direct child pages of this directory
    var direct = (isArray(byDir[dir]) ? byDir[dir] : []).sort().map(function(p) {
      var info = infoFor(p)
      info.relPath = self._relativePath(indexPath, p)
      return info
    })

    // immediate child sections of this directory
    var childSections = dirs.filter(function(d) {
      if (d === dir || d.indexOf(dir) !== 0) return false
      var rest = d.substring(dir.length).replace(/\/$/, "")
      return rest.length > 0 && rest.indexOf("/") < 0
    }).sort().map(function(d) {
      var childIndex = d + "index.md"
      var cm = self._metaFor(childIndex)
      var childPages = self._safeListPages(d).filter(function(p) { return p.split("/").pop() !== "index.md" })
      return {
        indexPath: self._relativePath(indexPath, childIndex),
        title    : isMap(cm) && isString(cm.title) && cm.title.trim().length > 0 ? cm.title.trim()
                 : d.replace(/\/$/, "").replace(/.*\//, "").replace(/[-_]/g, " "),
        pageCount: childPages.length,
        updated  : isMap(cm) && isDef(cm.updated) ? __miniAWikiIsoDay(cm.updated) : ""
      }
    })

    var recent = []
    var attached = []
    if (isRoot) {
      try {
        var logRaw = pages.indexOf("log.md") >= 0 ? this._backend.read("log.md") : __
        if (isString(logRaw)) {
          logRaw.split("\n").forEach(function(line) { if (/^## \[/.test(line)) recent.push(line.replace(/^## /, "").trim()) })
          recent = recent.reverse().slice(0, isNumber(opts.maxRecent) ? opts.maxRecent : 10)
        }
      } catch(eLog) {}
      attached = (isArray(this._mounts) ? this._mounts : []).map(function(m) {
        var count = 0; try { count = m.manager._safeListPages("").length } catch(eC) {}
        var desc = ""
        try {
          var idx = m.manager.read("index.md")
          if (isObject(idx) && isObject(idx.meta) && isString(idx.meta.description)) desc = idx.meta.description
        } catch(eD) {}
        return { name: m.name, description: desc, backend: m.manager._backendType, pages: count }
      })
    }

    // preserve the human-authored title/description, intro prose and custom sections
    var title, description, created, updated, extras = { intro: "", sections: "" }
    try {
      var observed = self._observeMutation(indexPath)
      var existingRaw = observed.raw
      if (existingRaw !== null) {
        var existing = self.parseFrontmatter(existingRaw)
        if (existing.meta.ingest_source_index === true) {
          out.skipped.push(indexPath)
          return
        }
        if (isString(existing.meta.title)) title = existing.meta.title
        if (isString(existing.meta.description)) description = existing.meta.description
        if (isDef(existing.meta.created)) created = existing.meta.created
        if (isDef(existing.meta.updated)) updated = existing.meta.updated
        extras = self._indexBodyExtras(existing.body)
      }
      var makeContent = function(indexUpdated) {
        var content = self._makeIndexContent(indexPath, title, description, {
          pages: direct, sections: childSections, recent: recent, attachedWikis: attached,
          created: created, updated: indexUpdated
        })
      // put the author's intro back in place of the generated one-liner
        if (extras.intro.length > 0) {
          var hIdx = content.indexOf("\n# ")
          if (hIdx >= 0) {
            var afterHeading = content.indexOf("\n", hIdx + 1)
            var firstSection = content.indexOf("\n## ", hIdx)
            if (afterHeading >= 0 && firstSection > afterHeading) {
              content = content.substring(0, afterHeading + 1) + "\n" + extras.intro + "\n" + content.substring(firstSection)
            }
          }
        }
        if (extras.sections.length > 0) content = content.replace(/\s+$/, "") + "\n\n" + extras.sections + "\n"
        return content
      }
      // Generate once using the existing timestamp. If it is identical, do not write.
      var content = makeContent(updated)
      if (isString(existingRaw) && existingRaw === content) {
        out.skipped.push(indexPath)
        return
      }
      // A changed catalog needs a fresh `updated`, while preserving its original `created`.
      content = makeContent(new Date().toISOString())
      if (self._config.dreamPreserve === true) {
        if (self._backend.write(indexPath, content, __miniADreamIndexPermit) === false) {
          out.skipped.push(indexPath)
          return
        }
      } else self._commitMutation(indexPath, content, observed)
      self._updatePageIndexes(indexPath, content, self.parseFrontmatter(content))
      out.regenerated.push(indexPath)
    } catch(eWrite) {
      if (self._config.dreamPreserve === true) throw eWrite
      self._logFn("warn", "Failed to regenerate " + indexPath + ": " + __miniAErrMsg(eWrite))
      out.skipped.push(indexPath)
    }
  }.bind(this))

  return out
}

MiniAWikiManager.prototype.init = function(path) {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError() }
  var now = new Date().toISOString()
  if (isString(path) && path.trim().length > 0) {
    try {
      var section = this._normalizeSectionPath(path)
      var indexPath = section + "index.md"
      var content = this._makeIndexContent(indexPath)
      if (!this._createMissing(indexPath, content)) return { ok: true, created: [], skipped: [ indexPath ] }
      this._updatePageIndexes(indexPath, content, this.parseFrontmatter(content))
      return { ok: true, created: [ indexPath ], skipped: [] }
    } catch(sectionErr) {
      return { ok: false, error: __miniAErrMsg(sectionErr) }
    }
  }
  var bootstrapped = isArray(this._bootstrappedFiles) ? this._bootstrappedFiles : []
  this._bootstrappedFiles = []
  var created = []
  var skipped = []
  try {
    var bootstrapPageDocs = this._readAllPageDocs()
    this._rebuildSearchIndex(__, bootstrapPageDocs)
    this._rebuildGraphIndex(bootstrapPageDocs)
    if (this._createMissing("AGENTS.md", __miniAWikiAgentsTemplate(now)) || bootstrapped.indexOf("AGENTS.md") >= 0) {
      created.push("AGENTS.md")
    } else {
      skipped.push("AGENTS.md")
    }
    if (this._createMissing("index.md", __miniAWikiIndexRootTemplate(now)) || bootstrapped.indexOf("index.md") >= 0) {
      created.push("index.md")
    } else {
      skipped.push("index.md")
    }
    if (this._createMissing("log.md", __miniAWikiLogTemplate(now)) || bootstrapped.indexOf("log.md") >= 0) {
      created.push("log.md")
    } else {
      skipped.push("log.md")
    }
    return { ok: true, created: created, skipped: skipped }
  } catch(e) {
    return { ok: false, error: __miniAErrMsg(e) }
  }
}

var __miniAWikiFsListSerial = function(dir, normalizedPrefix, sep, work) {
  var root = String(new java.io.File(dir).getCanonicalPath()), boundary = root.endsWith(sep) ? root : root + sep
  var pending = [root], visited = {}, pages = {}, counters = work || {}
  while (pending.length) {
    var current = pending.pop(), canonical = String(new java.io.File(current).getCanonicalPath())
    if ((canonical !== root && canonical.indexOf(boundary) !== 0) || visited[canonical]) continue
    visited[canonical] = true
    var children = new java.io.File(canonical).listFiles()
    if (children === null) throw new Error("source-directory-unavailable")
    counters.directoryListings = (Number(counters.directoryListings) || 0) + 1
    for (var i = 0; children && i < children.length; i++) {
      var child = children[i], name = String(child.getName())
      if (/^\.mini-a-wiki-(serving|bundles|legacy|state|ingest|absorb|maintenance|folders|move|meta|lucene|graph)(?:$|\.)/.test(name)) {
        counters.derivedEntriesSkipped = (Number(counters.derivedEntriesSkipped) || 0) + 1; continue
      }
      var target = String(child.getCanonicalPath())
      if (target.indexOf(boundary) !== 0) continue
      if (target.substring(boundary.length).replace(/\\/g, "/").split("/").some(function(part) {
        return /^\.mini-a-wiki-(serving|bundles|legacy|state|ingest|absorb|maintenance|folders|move|meta|lucene|graph)(?:$|\.)/.test(part)
      })) {
        counters.derivedEntriesSkipped = (Number(counters.derivedEntriesSkipped) || 0) + 1; continue
      }
      if (child.isDirectory()) pending.push(target)
      else if (child.isFile() && target.endsWith(".md")) pages[normalizedPrefix + target.substring(boundary.length).replace(/\\/g, "/")] = true
    }
  }
  return Object.keys(pages).sort()
}
var __miniAWikiFsList = function(dir, normalizedPrefix, sep) {
  if (isUnDef(dir)) return []
  dir = String(dir)
  if (dir.length === 0) return []
  if (!io.fileExists(dir) || io.fileInfo(dir).isDirectory != true) return []

  var dirPrefix = dir.endsWith(sep) ? dir : dir + sep
  var raw = listFilesRecursive(dir)
  var entries = []
  if (isArray(raw)) {
    entries = raw
  } else if (isMap(raw) && isArray(raw.files)) {
    entries = raw.files
  } else if (isDef(raw) && isFunction(raw.forEach)) {
    raw.forEach(function(entry) { entries.push(entry) })
  }

  var dedup = []
  var seen = {}
  entries.forEach(function(entry) {
    if (!isMap(entry) || entry.isFile != true) return
    var entryPath = isString(entry.canonicalPath) ? entry.canonicalPath : ""
    if (entryPath.length === 0 && isString(entry.filepath)) entryPath = entry.filepath
    if (entryPath.length === 0 && isString(entry.path) && isString(entry.filename)) entryPath = entry.path + sep + entry.filename
    if (entryPath.length === 0) return

    try { entryPath = new java.io.File(entryPath).getCanonicalPath() } catch(e) {}
    if (!entryPath.endsWith(".md")) return
    if (!entryPath.startsWith(dirPrefix)) return

    var relPath = normalizedPrefix + String(entryPath).substring(dirPrefix.length).replace(/\\/g, "/")
    if (!isString(relPath) || relPath.length === 0 || seen[relPath] === true) return
    seen[relPath] = true
    dedup.push(relPath)
  })

  return dedup.sort()
}

var __miniAWikiEsRowsToPaths = function(rows) {
  if (!isArray(rows)) return []
  return rows.map(function(r) {
    return isMap(r) && isString(r.path) ? r.path : __
  }).filter(isString)
}

var __miniAWikiNormalizePath = function(path, options) {
  var opts = isMap(options) ? options : {}
  if (!isString(path)) throw "path is required"

  var value = String(path).trim().replace(/\\/g, "/")
  if (value.length === 0) throw "path is required"
  if (/[\x00-\x1f]/.test(value)) throw "path contains control characters"
  if (value.startsWith("/") || value.startsWith("//") || /^[A-Za-z]:\//.test(value)) throw "absolute paths are not allowed"
  if (opts.allowDirectory === true) {
    while (value.length > 0 && value.endsWith("/")) value = value.substring(0, value.length - 1)
  }
  if (!opts.allowDirectory && value.endsWith("/")) throw "path must target a file"

  var parts = value.split("/")
  var normalized = []

  for (var i = 0; i < parts.length; i++) {
    var part = String(parts[i] || "").trim()
    if (part.length === 0) throw "path contains empty segments"
    if (part === ".") continue
    if (part === "..") throw "path traversal is not allowed"
    if (part.startsWith("@")) throw "paths starting with @ are reserved for mounted wikis"
    normalized.push(part)
  }

  if (normalized.length === 0) throw "path is required"

  var finalPath = normalized.join("/")
  if (opts.requireMarkdown === true && !finalPath.toLowerCase().endsWith(".md")) {
    throw "path must end with .md"
  }

  return finalPath
}

// ── Filesystem backend ───────────────────────────────────────────────────────

// Resolve local Dream preferences independently of graph enablement or bootstrap.
MiniAWikiManager.dreamPolicy = function(args) {
  var value = args.dreamwikipolicy
  if (isUnDef(value) && String(args.wikibackend || "fs").trim().toLowerCase() === "fs") {
    var root = String(new java.io.File(String(args.wikiroot || ".").trim() || ".").getCanonicalPath())
    var file = new java.io.File(root, ".mini-a-wiki-state/dream.json")
    if (String(file.getCanonicalPath()) !== String(file.getAbsolutePath())) throw new Error("unsafe-dream-settings")
    if (file.exists()) {
      if (file.length() > 4096) throw new Error("invalid-dream-settings")
      var saved = JSON.parse(io.readFileString(new MiniAFileAccess(args.fileallow).assert(String(file))))
      if (!isMap(saved) || saved.version !== 1 || !isString(saved.policy)) throw new Error("invalid-dream-settings")
      value = saved.policy
    }
  }
  if (isUnDef(value)) return "manage"
  var policy = String(value).trim().toLowerCase()
  if (["manage", "preserve"].indexOf(policy) < 0) throw new Error("invalid-dreamwikipolicy")
  return policy
}

// Saving a preference never opens a Dream job or transfers page ownership.
MiniAWikiManager.prototype.saveDreamPolicy = function(value) {
  if (this._access !== "rw" || this._backendType !== "fs" || this._catalog || !isString(value)) throw new Error("Writable local wiki and explicit policy required")
  var policy = MiniAWikiManager.dreamPolicy({ dreamwikipolicy: value })
  var file = this._backend.root + "/.mini-a-wiki-state/dream.json"
  this._fileAccess.assert(file)
  __miniAWikiMaintenanceJson(file, { version: 1, policy: policy })
  return policy
}

// Only the catalog renderer can authorize an index replacement. Journal both
// fingerprints before atomic rename so interruption leaves either version usable.
var __miniADreamIndexPermit = {}
var __miniADreamIndexWrite = function(manager, root, path, full, content, permit) {
  if (permit !== __miniADreamIndexPermit || !/(^|\/)index\.md$/.test(path) || full !== root + java.io.File.separator + path.split("/").join(String(java.io.File.separator))) throw new Error("dream-page-protected")
  var state = root + "/.mini-a-wiki-state/dream-indexes.json"
  manager._fileAccess.assert(state)
  var file = new java.io.File(state)
  if (String(file.getCanonicalPath()) !== String(file.getAbsolutePath())) throw new Error("unsafe-index-registry")
  var registry = file.exists() ? JSON.parse(io.readFileString(state)) : { version: 1, indexes: {} }
  if (!isMap(registry) || registry.version !== 1 || !isMap(registry.indexes)) throw new Error("invalid-index-registry")
  var prior = registry.indexes[path]
  var before = io.fileExists(full) ? sha256(io.readFileBytes(full)) : null
  if (before !== null && (!isMap(prior) || before !== prior.after && before !== prior.pending)) return false
  registry.indexes[path] = { after: before, pending: sha256(content) }
  __miniAWikiMaintenanceJson(state, registry)
  return function(check) {
    if (check) {
      var current = io.fileExists(full) ? sha256(io.readFileBytes(full)) : null
      if (current !== before) throw new Error("dream-index-changed")
      return
    }
    registry.indexes[path] = { after: sha256(content) }
    __miniAWikiMaintenanceJson(state, registry)
  }
}

MiniAWikiManager.prototype._makeFsBackend = function(cfg) {
  var manager = this
  var sep  = String(java.io.File.separator)
  var rawRoot = isDef(cfg.root) ? String(cfg.root).trim() : ""
  var root = rawRoot.length > 0 ? rawRoot : "."
  var canonicalRoot = String(new java.io.File(root).getCanonicalPath())
  if (this._archiveRoot) return this._makeArchiveFsBackend(canonicalRoot)
  var canonicalRootPrefix = canonicalRoot.endsWith(sep) ? canonicalRoot : canonicalRoot + sep
  var normalizePrefix = function(value) {
    var prefix = isDef(value) ? String(value).trim().replace(/\\/g, "/") : ""
    if (prefix.length === 0) return ""
    prefix = __miniAWikiNormalizePath(prefix, { allowDirectory: true })
    if (prefix.startsWith("./")) prefix = prefix.substring(2)
    while (prefix.startsWith("/")) prefix = prefix.substring(1)
    if (prefix.length > 0 && !prefix.endsWith("/")) prefix = prefix + "/"
    return prefix
  }
  // asDirectory=true resolves a folder prefix (no .md leaf required);
  // allowMissingLeaf=true resolves a file that does not exist yet.
  var resolvePath = function(relPath, allowMissingLeaf, asDirectory) {
    var rel = (isDef(relPath) && String(relPath).length > 0) ? __miniAWikiNormalizePath(relPath, {
      allowDirectory  : asDirectory === true || allowMissingLeaf !== true,
      requireMarkdown : asDirectory !== true && allowMissingLeaf !== true
    }) : ""
    var candidate = rel.length > 0 ? new java.io.File(canonicalRoot, rel) : new java.io.File(canonicalRoot)
    var canonical
    if (allowMissingLeaf === true && !candidate.exists()) {
      var parent = candidate.getParentFile()
      var parentCanonical = isDef(parent) ? String(parent.getCanonicalPath()) : canonicalRoot
      canonical = parentCanonical + sep + candidate.getName()
    } else {
      canonical = String(candidate.getCanonicalPath())
    }
    if (canonical !== canonicalRoot && !canonical.startsWith(canonicalRootPrefix)) {
      throw "path escapes wikiroot"
    }
    return manager._fileAccess.assert(canonical)
  }
  return {
    type: "fs",
    root: canonicalRoot,
    enumerate: function(prefix) {
      var work = {}
      try {
        var normalizedPrefix = normalizePrefix(prefix), dir = resolvePath(normalizedPrefix, false, true)
        var pages = __miniAWikiFsListSerial(dir, normalizedPrefix, sep, work)
        this._lastListWork = work
        return { ok: true, pages: pages, work: work }
      } catch(e) {
        return { ok: false, pages: [], work: work, error: "source-enumeration-failed" }
      }
    },
    list: function(prefix) {
      try {
        var normalizedPrefix = normalizePrefix(prefix)
        var dir = resolvePath(normalizedPrefix, false, true)
        if (manager._retrievalV2) {
          return this.enumerate(prefix).pages
        }
        return __miniAWikiFsList(dir, normalizedPrefix, sep)
      } catch(e) { return [] }
    },
    read: function(path) {
      var started = Number(java.lang.System.nanoTime()), identifier = path
      try {
        var content = io.readFileString(resolvePath(path, false))
        content = isDef(content) ? String(content) : __
        manager._auditRetrieval("fs", identifier, path, isString(content), __miniAWikiAuditBytes(content), { operation: "read", protocol: "file", totalMillis: __miniAWikiAuditMillis(started) })
        return content
      } catch(e) { manager._auditRetrieval("fs", identifier, path, false, 0, { operation: "read", protocol: "file", totalMillis: __miniAWikiAuditMillis(started) }); return __ }
    },
    sourceStatus: function(path) {
      try {
        var attributes = java.nio.file.Files.readAttributes(new java.io.File(resolvePath(path, false)).toPath(), "basic:isRegularFile")
        return { status: String(attributes.get("isRegularFile")) === "true" ? "present" : "unavailable" }
      } catch(e) {
        return { status: (e.javaException || e) instanceof java.nio.file.NoSuchFileException ? "missing" : "unavailable" }
      }
    },
    observe: function(path) {
      try {
        var bytes = java.nio.file.Files.readAllBytes(new java.io.File(resolvePath(path, false)).toPath())
        var digest = String(sha256(bytes))
        return { raw: String(new java.lang.String(bytes, "UTF-8")), token: digest, digest: digest }
      } catch(e) {
        if ((e.javaException || e) instanceof java.nio.file.NoSuchFileException) return { raw: null }
        throw e
      }
    },
    mutate: function(path, content, observed, permit) {
      var current = this.observe(path)
      if (current.token !== observed.token) return false
      if (content === null) {
        this.delete(path)
        return true
      }
      if (this.write(path, content, permit) === false) throw new Error("wiki-write-refused")
      return { token: String(sha256(af.fromString2Bytes(content))) }
    },
    write: function(path, content, permit) {
      var full = resolvePath(path, true)
      var commit
      if (cfg.dreamPreserve === true) {
        commit = __miniADreamIndexWrite(manager, canonicalRoot, path, full, content, permit)
        if (commit === false) return false
      }
      var parent = new java.io.File(full).getParentFile()
      if (isDef(parent) && !io.fileExists(String(parent.getCanonicalPath()))) io.mkdir(String(parent.getCanonicalPath()))
      var temporary = full + ".tmp-" + java.util.UUID.randomUUID(), channel
      try {
        io.writeFileString(temporary, content)
        if (io.fileExists(full) && java.nio.file.Files.getFileStore(new java.io.File(full).toPath()).supportsFileAttributeView("posix")) {
          java.nio.file.Files.setPosixFilePermissions(new java.io.File(temporary).toPath(), java.nio.file.Files.getPosixFilePermissions(new java.io.File(full).toPath()))
        }
        channel = java.nio.channels.FileChannel.open(new java.io.File(temporary).toPath(), java.nio.file.StandardOpenOption.WRITE)
        channel.force(true)
        channel.close()
        channel = null
        if (commit) commit(true)
        java.nio.file.Files.move(new java.io.File(temporary).toPath(), new java.io.File(full).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        if (String(java.lang.System.getProperty("os.name")).toLowerCase().indexOf("windows") < 0) {
          channel = java.nio.channels.FileChannel.open(parent.toPath(), java.nio.file.StandardOpenOption.READ)
          channel.force(true)
        }
      } finally { if (channel) channel.close(); java.nio.file.Files.deleteIfExists(new java.io.File(temporary).toPath()) }
      if (commit) commit()
    },
    exists: function(path) {
      var started = Number(java.lang.System.nanoTime()), identifier = path
      try {
        var exists = io.fileExists(resolvePath(path, false))
        manager._auditRetrieval("fs", identifier, path, exists, 0, { operation: "exists", protocol: "file", totalMillis: __miniAWikiAuditMillis(started) })
        return exists
      } catch(e) { manager._auditRetrieval("fs", identifier, path, false, 0, { operation: "exists", protocol: "file", totalMillis: __miniAWikiAuditMillis(started) }); return false }
    },
    delete: function(path) {
      if (cfg.dreamPreserve === true) throw new Error("dream-page-protected")
      var full = resolvePath(path, false)
      var file = new java.io.File(full)
      if (!file.exists()) throw "file not found"
      if (!file.isFile()) throw "not a file"
      if (!file.delete()) throw "failed to delete file"
    }
  }
}

// ZIP and OKT files are transparent, read-only filesystem wiki roots. Paths are
// deliberately the archive entry names: bundles must place index.md at root.
MiniAWikiManager.prototype._makeArchiveFsBackend = function(archivePath) {
  plugin("ZIP")
  var parent = this
  var safeEntry = function(value) {
    if (!isString(value)) return __
    try {
      var normalized = __miniAWikiNormalizePath(value, { requireMarkdown: true })
      // Do not reinterpret entries (for example, backslashes or ./ prefixes).
      return normalized === value ? normalized : __
    } catch(e) { return __ }
  }
  var entries = function() {
    var zip = new ZIP()
    try {
      return Object.keys(zip.list(archivePath)).map(safeEntry).filter(function(p) { return isString(p) })
    } finally {
      try { zip.close() } catch(e) {}
    }
  }
  return {
    type: "archive",
    root: archivePath,
    readOnly: true,
    list: function(prefix) {
      var pfx = isDef(prefix) ? String(prefix).trim() : ""
      if (pfx.length > 0) {
        try { pfx = __miniAWikiNormalizePath(pfx, { allowDirectory: true }) } catch(e) { return [] }
        if (pfx.length > 0) pfx = pfx + "/"
      }
      return entries().filter(function(path) { return pfx.length === 0 || path.indexOf(pfx) === 0 }).sort()
    },
    read: function(path) {
      var entry = safeEntry(path)
      if (isUnDef(entry)) return __
      var started = Number(java.lang.System.nanoTime()), identifier = archivePath + "::" + entry
      try {
        var content = io.readFileString(archivePath + "::" + entry)
        content = isDef(content) ? String(content) : __
        parent._auditRetrieval("archive", identifier, entry, isString(content), __miniAWikiAuditBytes(content), { operation: "read", protocol: "archive", totalMillis: __miniAWikiAuditMillis(started) })
        return content
      } catch(e) { parent._auditRetrieval("archive", identifier, entry, false, 0, { operation: "read", protocol: "archive", totalMillis: __miniAWikiAuditMillis(started) }); return __ }
    },
    exists: function(path) {
      var entry = safeEntry(path)
      if (isUnDef(entry)) return false
      var started = Number(java.lang.System.nanoTime()), exists = entries().indexOf(entry) >= 0
      parent._auditRetrieval("archive", archivePath + "::" + entry, entry, exists, 0, { operation: "exists", protocol: "archive", totalMillis: __miniAWikiAuditMillis(started) })
      return exists
    },
    write: function() { throw "archive wiki is read-only" },
    delete: function() { throw "archive wiki is read-only" }
  }
}

// ── S3 backend ───────────────────────────────────────────────────────────────

MiniAWikiManager.prototype._makeS3Backend = function(cfg) {
  loadLib("s3.js")
  var parent = this
  var bucket  = isString(cfg.bucket) ? cfg.bucket.trim() : ""
  var prefix  = isString(cfg.prefix) ? cfg.prefix.trim() : "wiki/"
  if (prefix.length > 0 && !prefix.endsWith("/")) prefix = prefix + "/"
  var url     = isString(cfg.url) ? cfg.url : "https://s3.amazonaws.com"
  var s3client = new S3(url, cfg.accessKey, cfg.secret, cfg.region,
                        toBoolean(cfg.useVersion1) === true,
                        toBoolean(cfg.ignoreCertCheck) === true)
  var verified = {}
  // MinIO forwards explicit conditions with the signed request.
  var removeIfMatch = function(key, etag) {
    var args = Packages.io.minio.RemoveObjectArgs.builder()
      .bucket(bucket)
      .object(key)
      .extraHeaders(s3client._toStringMap({ "If-Match": etag }))
      .build()
    s3client.s3.removeObject(args)
  }

  // Read error codes without making access failures look like absent objects.
  var failure = function(error) {
    var cause = error.javaException || error
    if (cause instanceof Packages.io.minio.errors.ErrorResponseException) {
      return { status: Number(cause.response().code()), code: String(cause.errorResponse().code()) }
    }
    return {}
  }

  // Some S3-compatible servers accept but ignore conditions. Test each operation
  // on disposable non-page keys before allowing it to touch a real page.
  var verify = function(operation, path) {
    if (verified[operation] === true) return
    var key = prefix + ".mini-a-conditional/" + java.util.UUID.randomUUID()
    var wrong = '"' + String(java.util.UUID.randomUUID()).replace(/-/g, "") + '"'
    var cleanup = []
    // A successful request with an impossible condition means the endpoint is unsafe.
    var expectRefusal = function(action, absent) {
      try { action() }
      catch(e) {
        var failed = failure(e)
        if (failed.status === 412 || absent && failed.code === "NoSuchKey") return
        if (![400, 405, 501].includes(failed.status)) throw __miniAWikiMutationError("page-mutation-failed", path)
      }
      throw __miniAWikiMutationError("conditional-mutation-unsupported", path)
    }

    try {
      __miniAS3ConditionalPut(s3client, bucket, key, "probe", "text/plain", { "If-None-Match": "*" })
      cleanup.push(key)
      expectRefusal(function() {
        if (operation === "delete") removeIfMatch(key, wrong)
        else {
          var headers = operation === "create" ? { "If-None-Match": "*" } : { "If-Match": wrong }
          __miniAS3ConditionalPut(s3client, bucket, key, "check", "text/plain", headers)
        }
      }, false)
      if (operation === "replace") {
        // Older endpoints can check If-Match on existing objects yet recreate
        // a page that was deleted after we observed it.
        var absentKey = key + "-absent"
        expectRefusal(function() {
          __miniAS3ConditionalPut(s3client, bucket, absentKey, "check", "text/plain", { "If-Match": wrong })
          cleanup.push(absentKey)
        }, true)
      }
      verified[operation] = true
    } catch(e) {
      if (e.wikiMutation) throw e
      var status = failure(e).status
      throw __miniAWikiMutationError([400, 405, 501].includes(status) ? "conditional-mutation-unsupported" : "page-mutation-failed", path)
    } finally {
      cleanup.forEach(function(probe) {
        try { s3client.removeObject(bucket, probe) }
        catch(e) { if (isFunction(parent._logFn)) parent._logFn("warn", "Could not remove wiki conditional probe: " + probe) }
      })
    }
  }

  // Probe the specific operation before a structural journal starts applying pages.
  var operationFor = function(content, observed) {
    return content === null ? "delete" : (observed.raw === null ? "create" : "replace")
  }

  return {
    type  : "s3",
    bucket: bucket,
    prefix: prefix,
    client: s3client,
    listForMutation: function(pfx) {
      var p = prefix + (isString(pfx) && pfx.length > 0 ? pfx : "")
      var objs = s3client.listObjects(bucket, p, false, true)
      if (!isArray(objs)) throw new Error("s3-page-list-failed")
      return objs
        .map(function(o) { return isString(o.filename) ? o.filename : (isString(o.canonicalPath) ? o.canonicalPath : "") })
        .filter(function(n) { return n.length > 0 && n.endsWith(".md") && !n.endsWith("/") })
        .map(function(n) { return n.startsWith(prefix) ? n.substring(prefix.length) : n })
    },
    list: function(pfx) {
      try { return this.listForMutation(pfx) }
      catch(e) {
        if (isFunction(parent._logFn)) parent._logFn("warn", "Failed to list wiki S3 objects: " + __miniAErrMsg(e))
        return []
      }
    },
    read: function(path) {
      var identifier = "s3://" + bucket + "/" + prefix + path
      var started = Number(java.lang.System.nanoTime())
      try {
        var stream = s3client.getObjectStream(bucket, prefix + path)
        var content = af.fromInputStream2String(stream)
        parent._auditRetrieval("s3", identifier, path, true, __miniAWikiAuditBytes(content), { operation: "read", protocol: "s3", method: "GET", totalMillis: __miniAWikiAuditMillis(started) })
        return content
      } catch(e) {
        parent._auditRetrieval("s3", identifier, path, false, 0, { operation: "read", protocol: "s3", method: "GET", totalMillis: __miniAWikiAuditMillis(started) })
        return __
      }
    },
    observe: function(path) {
      var stream
      try {
        stream = s3client.getObjectStream(bucket, prefix + path)
        var etag = stream.headers().get("ETag")
        if (etag === null || !String(etag).length) throw __miniAWikiMutationError("conditional-mutation-unsupported", path)
        return { raw: String(af.fromInputStream2String(stream, "UTF-8")), token: String(etag) }
      } catch(e) {
        if (failure(e).code === "NoSuchKey") return { raw: null }
        throw e
      } finally { if (stream) stream.close() }
    },
    ensureMutation: function(path, content, observed) {
      verify(operationFor(content, observed), path)
    },
    mutate: function(path, content, observed) {
      var operation = operationFor(content, observed)
      verify(operation, path)
      try {
        if (operation === "delete") {
          removeIfMatch(prefix + path, observed.token)
          return true
        }
        var headers = operation === "create" ? { "If-None-Match": "*" } : { "If-Match": observed.token }
        var put = __miniAS3ConditionalPut(s3client, bucket, prefix + path, content, "text/markdown", headers)
        var etag = put.headers().get("ETag")
        return etag === null ? true : { token: String(etag) }
      } catch(e) {
        var failed = failure(e)
        if (failed.status === 412 || failed.status === 409 || failed.code === "NoSuchKey") return false
        if (failed.status === 501 || failed.code === "NotImplemented") throw __miniAWikiMutationError("conditional-mutation-unsupported", path)
        throw __miniAWikiMutationError("page-mutation-failed", path)
      }
    },
    write: function(path, content) {
      s3client.putObjectStream(bucket, prefix + path,
        af.fromString2InputStream(content), {}, "text/markdown")
    },
    exists: function(path) {
      var identifier = "s3://" + bucket + "/" + prefix + path, started = Number(java.lang.System.nanoTime())
      var method = isFunction(s3client.statObject) ? "HEAD" : "GET"
      try {
        var exists
        if (method === "HEAD") exists = isDef(s3client.statObject(bucket, prefix + path))
        else {
          var stream = s3client.getObjectStream(bucket, prefix + path)
          exists = isDef(stream)
          if (exists) try { stream.close() } catch(ig) {}
        }
        parent._auditRetrieval("s3", identifier, path, exists, 0, { operation: "exists", protocol: "s3", method: method, totalMillis: __miniAWikiAuditMillis(started) })
        return exists
      } catch(e) { parent._auditRetrieval("s3", identifier, path, false, 0, { operation: "exists", protocol: "s3", method: method, totalMillis: __miniAWikiAuditMillis(started) }); return false }
    },
    delete: function(path) {
      s3client.removeObject(bucket, prefix + path)
    },
    close: function() {
      try { s3client.close() } catch(e) {}
    }
  }
}

// ── Static HTTP(S) backend ──────────────────────────────────────────────────

MiniAWikiManager.prototype._makeHttpBackend = function(cfg) {
  var parent = this
  var base = isString(cfg.url) && cfg.url.trim().length ? cfg.url.trim() : (isString(cfg.root) ? cfg.root.trim() : "")
  var timeout = isNumber(Number(cfg.wikihttptimeout)) && Number(cfg.wikihttptimeout) > 0 ? Number(cfg.wikihttptimeout) : 30000
  var secret = isString(cfg.secret) && cfg.secret.length > 0 ? cfg.secret : (isString(getEnv("OAF_MINI_A_WIKI_SECRET")) ? getEnv("OAF_MINI_A_WIKI_SECRET") : __)
  var auth = function(connection) {
    if (isString(cfg.accessKey) && cfg.accessKey.length > 0 && isString(secret) && secret.length > 0) connection.setRequestProperty("Authorization", __miniAWikiBasicAuth(cfg.accessKey, secret))
    else if (isString(secret) && secret.length > 0) connection.setRequestProperty("Authorization", "Bearer " + secret)
  }
  var open = function(path, method, options) {
    options = __miniAWikiDeadlineOptions(options)
    if (isNumber(options.__deadline) && options.maxMillis <= 0) throw new Error("request-deadline-exhausted")
    var connection = new java.net.URL(__miniAWikiUrlJoin(base, path)).openConnection()
    var effectiveTimeout = isMap(options) && isFinite(Number(options.maxMillis)) && Number(options.maxMillis) > 0 ? Math.max(1, Math.min(timeout, Math.floor(Number(options.maxMillis)))) : timeout
    connection.setConnectTimeout(effectiveTimeout); connection.setReadTimeout(effectiveTimeout)
    if (isDef(connection.setRequestMethod)) connection.setRequestMethod(method)
    auth(connection)
    return connection
  }
  return {
    type: "http",
    url: base,
    list: function(prefix) { return parent._luceneListAllReadOnly(prefix) },
    read: function(path, options) {
      options = __miniAWikiDeadlineOptions(options)
      var identifier = __miniAWikiUrlJoin(base, path)
      var conn = __, started = Number(java.lang.System.nanoTime())
      try {
        conn = open(path, "GET", options)
        if (isNumber(options.__deadline)) {
          conn.connect()
          var headerBudget = options.__deadline - Date.now()
          if (headerBudget <= 0) throw new Error("request-deadline-exhausted")
          conn.setReadTimeout(Math.max(1, Math.min(timeout, Math.floor(headerBudget))))
        }
        var code = Number(conn.getResponseCode())
        if (code < 200 || code >= 300) {
          try {
            var errStream = conn.getErrorStream()
            if (isDef(errStream) && errStream != null) { errStream.close() }
          } catch(ignoreErrStream) {}
          parent._auditRetrieval("http", identifier, path, false, 0, { operation: "read", protocol: "http", method: "GET", status: code, totalMillis: __miniAWikiAuditMillis(started) })
          return __
        }
        if (isNumber(options.__deadline) && Date.now() >= options.__deadline) throw new Error("request-deadline-exhausted")
        var stream = conn.getInputStream()
        try {
          var content
          if (isNumber(options.__deadline)) {
            var bytes = new java.io.ByteArrayOutputStream()
            var buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192), count
            while (true) {
              var remaining = options.__deadline - Date.now()
              if (remaining <= 0) throw new Error("request-deadline-exhausted")
              conn.setReadTimeout(Math.max(1, Math.min(timeout, Math.floor(remaining))))
              count = stream.read(buffer)
              if (count < 0) break
              bytes.write(buffer, 0, count)
            }
            if (Date.now() >= options.__deadline) throw new Error("request-deadline-exhausted")
            content = String(bytes.toString("UTF-8"))
          } else content = af.fromInputStream2String(stream)
          parent._auditRetrieval("http", identifier, path, true, __miniAWikiAuditBytes(content), { operation: "read", protocol: "http", method: "GET", status: code, totalMillis: __miniAWikiAuditMillis(started) })
          return content
        } finally { try { stream.close() } catch(ignoreClose) {} }
      } catch(e) {
        parent._auditRetrieval("http", identifier, path, false, 0, { operation: "read", protocol: "http", method: "GET", totalMillis: __miniAWikiAuditMillis(started) })
        return __
      } finally {
        try { if (isDef(conn) && conn instanceof java.net.HttpURLConnection) conn.disconnect() } catch(ignoreDisconnect) {}
      }
    },
    exists: function(path, options) {
      options = __miniAWikiDeadlineOptions(options)
      var conn = __, identifier = __miniAWikiUrlJoin(base, path), started = Number(java.lang.System.nanoTime())
      try {
        conn = open(path, "HEAD", options)
        if (isNumber(options.__deadline)) {
          conn.connect()
          var headerBudget = options.__deadline - Date.now()
          if (headerBudget <= 0) throw new Error("request-deadline-exhausted")
          conn.setReadTimeout(Math.max(1, Math.min(timeout, Math.floor(headerBudget))))
        }
        var code = Number(conn.getResponseCode())
        var exists = code >= 200 && code < 300
        parent._auditRetrieval("http", identifier, path, exists, 0, { operation: "exists", protocol: "http", method: "HEAD", status: code, totalMillis: __miniAWikiAuditMillis(started) })
        return exists
      } catch(e) { parent._auditRetrieval("http", identifier, path, false, 0, { operation: "exists", protocol: "http", method: "HEAD", totalMillis: __miniAWikiAuditMillis(started) }); return false
      } finally {
        try { if (isDef(conn) && conn instanceof java.net.HttpURLConnection) conn.disconnect() } catch(ignoreDisconnect) {}
      }
    },
    write: function() { throw "http wiki is read-only" },
    delete: function() { throw "http wiki is read-only" },
    close: function() {}
  }
}

MiniAWikiManager.prototype._hydrateHttpArtifacts = function() {
  // HTTP callers historically configure the content base as root/wikiroot.
  // Prefer an explicit endpoint URL, but do not silently skip bundle hydration
  // when only that documented base is supplied.
  var base = isString(this._config.url) && this._config.url.trim().length ? this._config.url.trim() : (isString(this._config.root) ? this._config.root.trim() : "")
  if (base.length === 0) return
  var bundleUrl = isString(this._config.wikihttpindexurl) && this._config.wikihttpindexurl.trim().length > 0 ? this._config.wikihttpindexurl.trim() : __miniAWikiUrlJoin(base, "mini-a-wiki-index.zip")
  var timeout = isNumber(Number(this._config.wikihttptimeout)) && Number(this._config.wikihttptimeout) > 0 ? Number(this._config.wikihttptimeout) : 30000
  var secret = isString(this._config.secret) && this._config.secret.length > 0 ? this._config.secret : (isString(getEnv("OAF_MINI_A_WIKI_SECRET")) ? getEnv("OAF_MINI_A_WIKI_SECRET") : __)
  var auth = function(conn) {
    if (isString(this._config.accessKey) && this._config.accessKey.length > 0 && isString(secret) && secret.length > 0) conn.setRequestProperty("Authorization", __miniAWikiBasicAuth(this._config.accessKey, secret));
    else if (isString(secret) && secret.length > 0) conn.setRequestProperty("Authorization", "Bearer " + secret)
  }.bind(this)
  var connect = function(method) {
    var conn = new java.net.URL(bundleUrl).openConnection()
    conn.setConnectTimeout(timeout); conn.setReadTimeout(timeout); conn.setRequestMethod(method); auth(conn)
    return conn
  }
  return this._hydrateArtifactBundle(function() {
    var conn = connect("HEAD")
    try {
      var code = Number(conn.getResponseCode())
      if (code < 200 || code >= 300) throw "HTTP HEAD " + bundleUrl + " for bundle metadata returned " + code
      return { etag: String(conn.getHeaderField("ETag") || ""), lastModified: String(conn.getHeaderField("Last-Modified") || "") }
    } finally { try { conn.disconnect() } catch(ignoreDisconnect) {} }
  }, function() {
    var conn = connect("GET"), code = Number(conn.getResponseCode())
    if (code < 200 || code >= 300) {
      try { conn.disconnect() } catch(ignoreDisconnect) {}
      throw "HTTP GET " + bundleUrl + " for bundle download returned " + code
    }
    return conn.getInputStream()
  }, "http", bundleUrl)
}

// Remote artifact bundles are immutable snapshots. A long-lived server may
// cheaply probe their metadata between requests and replace the whole local
// snapshot only when it changed. Individual S3 artifacts deliberately do not
// participate: mixing files from two Lucene generations is unsafe.
MiniAWikiManager.prototype._maybeRefreshArtifactBundle = function() {
  var seconds = Number(this._config.wikiartifactrefreshsecs)
  if (!isNumber(seconds) || seconds <= 0 || this._artifactRefreshInProgress === true) return false
  var refreshable = this._backendType === "http" || (this._backendType === "s3" && toBoolean(this._config.s3artifactbundle) === true)
  if (!refreshable) return false
  var now = new Date().getTime()
  var last = isNumber(this._artifactLastCheckAt) ? this._artifactLastCheckAt : 0
  if (last > 0 && now - last < seconds * 1000) return false
  this._artifactLastCheckAt = now
  this._artifactRefreshInProgress = true
  try {
    var changed = this._backendType === "http" ? this._hydrateHttpArtifacts() : this._hydrateS3Artifacts()
    if (changed !== true) return false
    if (isObject(this._searchIndex) && isFunction(this._searchIndex.close)) this._searchIndex.close()
    this._searchIndex = __
    if (isObject(this._graph) && isFunction(this._graph.close)) this._graph.close()
    this._graph = __
    // a refreshed artifact bundle means backend.read() would now return different
    // content for the same paths — drop the read cache so it doesn't keep serving
    // pre-refresh bodies for up to wikisearchcachettlms. Guarded by isFunction, not just
    // called directly: this method is unit-tested via .call() against a plain-object
    // fake that doesn't implement every MiniAWikiManager prototype method.
    if (isFunction(this._invalidateReadCache)) this._invalidateReadCache()
    this._initializeGraph()
    this._logFn("info", "Refreshed wiki search/graph artifact bundle")
    return true
  } catch(e) {
    this._logFn("warn", "Failed to refresh wiki search/graph artifact bundle: " + __miniAErrMsg(e))
    return false
  } finally {
    this._artifactRefreshInProgress = false
  }
}

MiniAWikiManager.prototype._makeEsBackend = function(cfg) {
  var parent = this
  includeOPack("ElasticSearch")
  loadLib("elasticsearch.js")
  var esurl = isString(cfg.esurl) ? cfg.esurl : "http://127.0.0.1:9200"
  var index = isString(cfg.esindex) && cfg.esindex.length > 0 ? cfg.esindex : "mini_a_wiki"
  var es = new ElasticSearch(esurl, cfg.esuser, cfg.espass)
  var chName = "__mini_a_wiki_es_" + sha1(index + "|" + java.util.UUID.randomUUID()).substring(0, 16)
  es.createCh(index, "path", chName)

  // The Elasticsearch channel addresses documents by the encoded path.
  var request = function(method, endpoint, query, payload) {
    var http = ow.obj.rest.connectionFactory()
    var rest = $rest(Object.assign({}, es.restmap, { throwExceptions: true, uriQuery: true, httpClient: http }))
    try {
      var url = es.url + "/" + index + "/" + endpoint
      var data = method === "put" ? rest.put(url, payload, query) : rest[method](url, query)
      return { status: Number(http.responseCode()), data: data }
    } catch(e) {
      var body
      try { body = http.getErrorResponse(true) } catch(ignore) {}
      if (body && isNumber(body.responseCode)) {
        return { status: body.responseCode, data: body.response }
      }
      throw e
    } finally { http.close() }
  }

  // Sequence numbers must round-trip exactly through JavaScript before use as preconditions.
  var version = function(data, path) {
    if (!Number.isSafeInteger(data._seq_no) || data._seq_no < 0 ||
        !Number.isSafeInteger(data._primary_term) || data._primary_term < 1) {
      throw __miniAWikiMutationError("conditional-mutation-unsupported", path)
    }
    return { seqNo: data._seq_no, primaryTerm: data._primary_term }
  }

  return {
    type: "es",
    index: index,
    listForMutation: function(pfx) {
      var prefix = isString(pfx) ? pfx : ""
      var rows = $ch(chName).getAll({ query: { prefix: { path: prefix } }, size: 10000 })
      if (!isArray(rows) || rows.length >= 10000) throw new Error("elasticsearch-page-list-incomplete")
      return __miniAWikiEsRowsToPaths(rows)
    },
    list: function(pfx) {
      var prefix = isString(pfx) ? pfx : ""
      var rows = $ch(chName).getAll({ query: { prefix: { path: prefix } }, size: 10000 })
      if (isArray(rows) && rows.length >= 10000 && isFunction(parent._logFn)) {
        parent._logFn("warn", "Elastic wiki list reached the 10000 row cap; results may be truncated.")
      }
      return __miniAWikiEsRowsToPaths(rows)
    },
    read: function(path) {
      var started = Number(java.lang.System.nanoTime()), r = $ch(chName).get({ path: path })
      var raw = isMap(r) ? r.raw : __
      parent._auditRetrieval("es", "es:" + index + "/" + path, path, isDef(raw), __miniAWikiAuditBytes(raw), { operation: "read", protocol: "elasticsearch", totalMillis: __miniAWikiAuditMillis(started) })
      return raw
    },
    observe: function(path) {
      var response = request("get", "_doc/" + encodeURIComponent(path))
      var data = response.data || {}
      if (response.status === 404 && (data.found === false || data.error && data.error.type === "index_not_found_exception")) return { raw: null }
      if (response.status !== 200 || data.found !== true || !isMap(data._source) || !isString(data._source.raw)) {
        throw new Error("elasticsearch-page-read-failed")
      }
      return { raw: data._source.raw, token: version(data, path) }
    },
    mutate: function(path, content, observed) {
      var create = observed.raw === null, deleting = content === null
      var query = create ? {} : { if_seq_no: observed.token.seqNo, if_primary_term: observed.token.primaryTerm }
      var endpoint = (create ? "_create/" : "_doc/") + encodeURIComponent(path)
      var response = request(deleting ? "delete" : "put", endpoint, query, { path: path, raw: content })
      var data = response.data || {}
      if (response.status === 409 || deleting && response.status === 404 && data.result === "not_found") return false
      if (response.status < 200 || response.status >= 300 ||
          data.result !== (create ? "created" : deleting ? "deleted" : "updated")) {
        throw __miniAWikiMutationError(response.status === 400 || response.status === 405 || response.status === 501
          ? "conditional-mutation-unsupported" : "page-mutation-failed", path)
      }
      if (deleting) return true
      try { return { token: version(data, path) } }
      catch(e) { throw __miniAWikiMutationError("page-mutation-failed", path) }
    },
    write: function(path, content) { $ch(chName).set({ path: path }, { path: path, raw: content }) },
    exists: function(path) {
      var started = Number(java.lang.System.nanoTime()), exists = isMap($ch(chName).get({ path: path }))
      parent._auditRetrieval("es", "es:" + index + "/" + path, path, exists, 0, { operation: "exists", protocol: "elasticsearch", totalMillis: __miniAWikiAuditMillis(started) })
      return exists
    },
    delete: function(path) { $ch(chName).unset({ path: path }) },
    close: function() { try { $ch(chName).destroy() } catch(e) {} }
  }
}

MiniAWikiManager.prototype._makeS3FsBackend = function(cfg) {
  var fsb = this._makeFsBackend(cfg)
  if (this._access === "rw") {
    var s3b = this._makeS3Backend(cfg)
    try {
      var pages = s3b.list("")
      for (var i = 0; i < pages.length; i++) {
        var raw = s3b.read(pages[i])
        if (!isString(raw)) continue

        var current = fsb.observe(pages[i])
        if (raw !== current.raw && !fsb.mutate(pages[i], raw, current)) {
          throw new Error("s3fs-import-conflict: " + pages[i])
        }
      }
    } catch(e) {
      this._logFn("warn", "Failed to bootstrap s3fs wiki: " + __miniAErrMsg(e))
    } finally {
      try { s3b.close() } catch(ig) {}
    }
  }

  return fsb
}

MiniAWikiManager.prototype.close = function() {
  if (this._federationV2) { this._federationV2.closed = true; this._federationV2 = __ }
  if (this._retrievalV2) this._retrievalV2.close()
  if (this._legacyRetrievalV2) this._legacyRetrievalV2.close()
  var self = this
  Object.keys(this._metaDirty || {}).forEach(function(k) { self._saveMetaShard(k) })
  if (isObject(this._searchIndex)) { try { this._searchIndex.close() } catch(ignoreIdxClose) {} }
  this._closeLucene()
  if (isObject(this._graph) && isFunction(this._graph.close)) {
    try { this._graph.close() } catch(ignoreGraphClose) {}
  }
  this._invalidateReadCache()
  if (isObject(this._backend) && isFunction(this._backend.close)) {
    this._backend.close()
  }
  // pre-existing gap: mounts were never cascaded (only detach() closed a mount's
  // manager) — now more consequential since every mount also owns its own read-cache
  // channel in the process-global $cache registry
  if (isArray(this._mounts)) {
    this._mounts.forEach(function(m) {
      try { if (isObject(m.graph)) m.graph.close() } catch(ignoreMountGraphClose) {}
      try { if (isObject(m.manager) && isFunction(m.manager.close)) m.manager.close() } catch(ignoreMountClose) {}
    })
  }
}

// ── Front-matter ─────────────────────────────────────────────────────────────

MiniAWikiManager.prototype.parseFrontmatter = function(raw) {
  if (!isString(raw)) return { meta: {}, body: "" }
  var stripped = raw.replace(/\r\n/g, "\n")
  if (!stripped.startsWith("---\n")) return { meta: {}, body: stripped }
  var end = stripped.indexOf("\n---\n", 4)
  if (end < 0) {
    end = stripped.indexOf("\n---", 4)
    if (end < 0) return { meta: {}, body: stripped }
  }
  var yamlBlock = stripped.substring(4, end)
  var body = stripped.substring(end + 5)
  var meta = {}
  try { meta = af.fromYAML(yamlBlock) || {} } catch(e) {}
  if (!isObject(meta)) meta = {}
  if (isDef(meta.timestamp) && isUnDef(meta.updated)) meta.updated = meta.timestamp
  return { meta: meta, body: body }
}

MiniAWikiManager.prototype._serializeFrontmatter = function(meta, body) {
  var yaml = ""
  try { yaml = af.toYAML(meta) } catch(e) { yaml = "" }
  return "---\n" + yaml + "---\n" + (isString(body) ? body : "")
}

// Markdown headings outside fenced code blocks.  Keeping this parser here makes
// lint, anchor validation and deterministic dream repairs agree exactly.
MiniAWikiManager.prototype._markdownHeadings = function(body) {
  var out = [], fenced = false, fenceChar = ""
  String(body || "").split(/\r?\n/).forEach(function(line, lineNo) {
    var fence = String(line).match(/^\s*(```+|~~~+)/)
    if (fence) {
      var ch = fence[1].substring(0, 1)
      if (!fenced) { fenced = true; fenceChar = ch }
      else if (ch === fenceChar) { fenced = false; fenceChar = "" }
      return
    }
    if (fenced) return
    var m = String(line).match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (m) out.push({ line: lineNo, level: m[1].length, text: String(m[2]).trim() })
  })
  return out
}

MiniAWikiManager.prototype._headingAnchor = function(text) {
  return String(text || "").toLowerCase().trim().replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9\s_-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-")
}

// ── Link extraction ───────────────────────────────────────────────────────────

// Returns [{raw, type}] where type is "md" (page-relative) or "wiki" (root-relative).
// External https?:// targets are excluded here since they are never wiki-internal.
MiniAWikiManager.prototype._wikiLinkTarget = function(value) {
  var target = String(value || "").split("|")[0].split("#")[0].trim()
  if (target.length === 0) return ""
  if (target.toLowerCase().endsWith(".md")) return target.replace(/^\/+/, "")
  return target.toLowerCase().replace(/\s+/g, "-") + ".md"
}

MiniAWikiManager.prototype._extractLinkEntries = function(body) {
  if (!isString(body)) return []
  var entries = []
  var seenMd   = {}
  var seenWiki = {}
  var m
  var mdRe = /\[([^\]]*)\]\(([^)]+)\)/g
  while ((m = mdRe.exec(body)) !== null) {
    var target = m[2].trim()
    var pathPart = target.split("#")[0]
    var internal = target.charAt(0) === "#" || /\.md$/i.test(pathPart) || /\/$/.test(pathPart) || !/\.[a-z0-9]+$/i.test(pathPart)
    if (target.length > 0 && internal && !/^[a-z][a-z0-9+.-]*:/i.test(target) && !seenMd[target]) {
      seenMd[target] = true
      entries.push({ raw: target, type: "md" })
    }
  }
  // Wiki-style links: [[Page Name]] and [[path.md|label]] — always root-relative.
  // Uses its own dedup set (seenWiki) — separate from the md-style pass above — so a
  // page mixing [text](target) and [[target]] to the same raw target reports both.
  var wikiRe = /\[\[([^\]]+)\]\]/g
  while ((m = wikiRe.exec(body)) !== null) {
    var target = this._wikiLinkTarget(m[1])
    if (target.length > 0) {
      if (!seenWiki[target]) { seenWiki[target] = true; entries.push({ raw: target, type: "wiki" }) }
    }
  }
  return entries
}

// Public: returns raw link targets for backward-compatibility.
MiniAWikiManager.prototype.extractLinks = function(body) {
  return this._extractLinkEntries(body).map(function(e) { return e.raw })
}

// Resolve a Markdown link target relative to the source page's directory.
// Wiki-style ([[…]]) slugs are already root-relative — pass them directly without calling this.
// Returns the resolved wiki-root-relative path, or null if the link is not a valid
// internal wiki reference (external URL, absolute path, or escapes the wiki root).
MiniAWikiManager.prototype.resolveLink = function(sourcePage, target) {
  if (!isString(target) || target.length === 0) return null
  if (/^https?:\/\//i.test(target)) return null   // external URL
  // Cross-wiki mount link: @name/path.md — return as-is; lint validates separately
  if (target.startsWith("@")) return target

  // Bundle-root-relative link (OKF-style absolute path): resolve from the wiki root
  var pageDir
  if (target.startsWith("/")) {
    pageDir = ""
    target  = target.replace(/^\/+/, "")
  } else {
    pageDir = isString(sourcePage) && sourcePage.indexOf("/") > -1
      ? sourcePage.substring(0, sourcePage.lastIndexOf("/") + 1)
      : ""
  }
  var combined = pageDir + target
  var parts = combined.split("/")
  var normalized = []
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (normalized.length > 0) normalized.pop()
      else return null  // would escape wiki root
    } else {
      normalized.push(part)
    }
  }
  if (normalized.length === 0) return null
  var resolved = normalized.join("/")
  if (!resolved.toLowerCase().endsWith(".md")) return null
  return resolved
}

// ── Fingerprint / near-duplicate (mirrors MiniAMemoryManager) ────────────────

MiniAWikiManager.prototype._fingerprint = function(text) {
  if (!isString(text)) text = String(text || "")
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()
}

MiniAWikiManager.prototype._isNearDuplicate = function(a, b) {
  var fa = this._fingerprint(a), fb = this._fingerprint(b)
  if (fa.length === 0 || fb.length === 0) return false
  if (fa === fb) return true
  if (fa.length > 20 && fb.length > 20 && (fa.indexOf(fb) >= 0 || fb.indexOf(fa) >= 0)) return true
  var aw = fa.split(" "), bw = fb.split(" ")
  // Prototype-free so words like "constructor" are not counted as seen
  var seen = Object.create(null)
  aw.forEach(function(w) { if (w.length > 2) seen[w] = true })
  var overlap = 0, denom = 0
  bw.forEach(function(w) {
    if (w.length <= 2) return
    denom++
    if (seen[w]) overlap++
  })
  if (denom === 0) return false
  return (overlap / denom) >= 0.85
}

// Precomputes what _isNearDuplicate needs from one text so it is derived only once per page.
MiniAWikiManager.prototype._nearDuplicateProfile = function(text) {
  var fp = this._fingerprint(text)
  var tokens = fp.length > 0 ? fp.split(" ") : []
  var counts = Object.create(null), distinct = Object.create(null), denom = 0

  tokens.forEach(function(w) {
    distinct[w] = true
    if (w.length <= 2) return
    counts[w] = (counts[w] || 0) + 1
    denom++
  })
  return { fp: fp, tokens: tokens, counts: counts, distinct: Object.keys(distinct), denom: denom }
}

// Same rules as _isNearDuplicate(a, b), applied to two precomputed profiles.
MiniAWikiManager.prototype._isNearDuplicateProfile = function(pa, pb) {
  var fa = pa.fp, fb = pb.fp
  if (fa.length === 0 || fb.length === 0) return false
  if (fa === fb) return true
  if (fa.length > 20 && fb.length > 20 && (fa.indexOf(fb) >= 0 || fb.indexOf(fa) >= 0)) return true
  if (pb.denom === 0) return false

  var overlap = 0
  Object.keys(pb.counts).forEach(function(w) {
    if (pa.counts[w]) overlap += pb.counts[w]
  })
  return (overlap / pb.denom) >= 0.85
}

// Returns the [i, j] (i < j) pairs of texts that _isNearDuplicate(texts[i], texts[j]) accepts,
// in the same order a full pairwise scan would produce, verifying only indexed candidates.
MiniAWikiManager.prototype._nearDuplicatePairs = function(texts) {
  var self = this
  var profiles = texts.map(function(t) { return self._nearDuplicateProfile(t) })
  var postings = Object.create(null), byFp = Object.create(null), candidates = Object.create(null)

  // Index every page by fingerprint and by each distinct word
  profiles.forEach(function(p, k) {
    if (p.fp.length === 0) return
    if (!byFp[p.fp]) byFp[p.fp] = []
    byFp[p.fp].push(k)
    p.distinct.forEach(function(w) {
      if (!postings[w]) postings[w] = []
      postings[w].push(k)
    })
  })

  // Records an unordered candidate pair
  var add = function(x, y) {
    if (x === y) return
    var i = Math.min(x, y), j = Math.max(x, y)
    candidates[i * profiles.length + j] = [i, j]
  }

  profiles.forEach(function(p, k) {
    if (p.fp.length === 0) return

    // Identical fingerprints
    byFp[p.fp].forEach(function(o) { add(k, o) })

    // Containment: inner words of a contained text are whole words of its container
    if (p.fp.length > 20) {
      var inner = p.tokens.slice(1, p.tokens.length - 1), pool
      if (inner.length === 0) {
        pool = profiles.map(function(x, idx) { return idx })
      } else {
        var rarest = inner.reduce(function(best, w) { return postings[w].length < postings[best].length ? w : best }, inner[0])
        pool = postings[rarest]
      }
      pool.forEach(function(o) {
        if (o !== k && profiles[o].fp.length > 20 && profiles[o].fp.indexOf(p.fp) >= 0) add(k, o)
      })
    }

    // Overlap (asymmetric on b = p): a text missing all of b's rarest words worth
    // more than 15% of b's weight cannot reach the 0.85 ratio
    if (p.denom > 0) {
      var words = Object.keys(p.counts).sort(function(a, b) { return (postings[a].length - postings[b].length) || (a < b ? -1 : a > b ? 1 : 0) })
      var weight = 0, limit = p.denom * 0.15 + 1e-9
      for (var w = 0; w < words.length && weight <= limit; w++) {
        weight += p.counts[words[w]]
        postings[words[w]].forEach(function(o) { if (o < k) add(o, k) })
      }
    }
  })

  return Object.keys(candidates)
               .map(function(key) { return candidates[key] })
               .sort(function(a, b) { return (a[0] - b[0]) || (a[1] - b[1]) })
               .filter(function(pair) { return self._isNearDuplicateProfile(profiles[pair[0]], profiles[pair[1]]) })
}

// _sliceLines: slice an array of raw lines by range or section name.
// Returns { linesTotal, lineStart, lineEnd, linesRead, content } or { linesTotal } for countLines.
MiniAWikiManager.prototype._sliceLines = function(lines, options) {
  var total = lines.length
  var opts  = isObject(options) ? options : {}

  if (opts.countLines === true) return { linesTotal: total }

  var start, end

  if (isString(opts.section) && opts.section.trim().length > 0) {
    var sectionName = opts.section.trim().toLowerCase()
    var outline = global.MiniAWikiRetrievalV2.parse("", lines.join("\n"), 1400, true).outline
    var selected = outline.filter(function(heading) { return heading.id === sectionName || heading.title.toLowerCase().indexOf(sectionName) >= 0 })[0]
    if (!selected) return { linesTotal: total, lineStart: 0, lineEnd: 0, linesRead: 0, content: "" }
    start = selected.lineStart - 1
    end = selected.lineEnd - 1
    if (isNumber(opts.maxLines) && opts.maxLines > 0) end = Math.min(end, start + opts.maxLines - 1)
  } else {
    start = isNumber(opts.lineStart) && opts.lineStart > 0 ? opts.lineStart - 1 : 0
    if (isNumber(opts.maxLines) && opts.maxLines > 0) {
      end = start + opts.maxLines - 1
    } else if (isNumber(opts.lineEnd) && opts.lineEnd > 0) {
      end = opts.lineEnd - 1
    } else {
      end = lines.length - 1
    }
  }

  if (start < 0) start = 0
  end = Math.min(end, lines.length - 1)
  if (start > end) end = start

  var sliced = lines.slice(start, end + 1)
  return {
    linesTotal: total,
    lineStart : start + 1,
    lineEnd   : end + 1,
    linesRead : sliced.length,
    content   : sliced.join("\n")
  }
}

// Preserve one absolute deadline across mount and transport boundaries.
function __miniAWikiDeadlineOptions(options) {
  var opts = isObject(options) ? merge({}, options) : {}
  if (!isNumber(opts.__deadline) && isNumber(opts.maxMillis) && opts.maxMillis > 0) opts.__deadline = Date.now() + opts.maxMillis
  if (isNumber(opts.__deadline)) opts.maxMillis = Math.max(0, opts.__deadline - Date.now())
  return opts
}

// Decorate a page from the bytes used by the caller, including a committed write.
MiniAWikiManager.prototype._pageFromRaw = function(path, raw, parsed) {
  parsed = parsed || this.parseFrontmatter(raw)
  var self = this
  var npath = path.trim()
  var entries = self._extractLinkEntries(parsed.body)
  var seenLinks = {}
  var resolvedLinks = []
  entries.forEach(function(e) {
    var resolved = e.type === "wiki" ? e.raw : self.resolveLink(npath, e.raw)
    if (isString(resolved) && resolved.length > 0 && !seenLinks[resolved]) {
      seenLinks[resolved] = true
      resolvedLinks.push(resolved)
    }
  })
  return this._decorateEntry({ path: npath, meta: parsed.meta, body: parsed.body, raw: raw, links: resolvedLinks })
}

MiniAWikiManager.prototype.read = function(path, options) {
  options = __miniAWikiDeadlineOptions(options)
  if (isNumber(options.__deadline) && options.maxMillis <= 0) return __
  if (!isString(path) || path.trim().length === 0) return __
  this._maybeRefreshArtifactBundle()
  var trimmed = path.trim()
  // Mount routing: @name/localpath
  if (trimmed.startsWith("@")) {
    var mres = this._resolveMountPath(trimmed)
    if (!mres || !mres.mount) return __
    var mountedPage = mres.mount.manager.read(mres.localPath, options)
    if (isObject(mountedPage)) mountedPage.path = "@" + mres.name + "/" + mountedPage.path
    return mountedPage
  }
  try { path = __miniAWikiNormalizePath(path, { requireMarkdown: true }) } catch(e) { return __ }
  options = __miniAWikiDeadlineOptions(options)
  if (isNumber(options.__deadline) && options.maxMillis <= 0) return __
  var raw = this._backend.read(path, options)
  if (isUnDef(raw)) return __
  var parsed = this.parseFrontmatter(raw)

  var opts = isObject(options) ? options : {}
  var hasRangeOpts = opts.countLines === true
    || (isNumber(opts.lineStart) && opts.lineStart > 0)
    || (isNumber(opts.lineEnd)   && opts.lineEnd   > 0)
    || (isNumber(opts.maxLines)  && opts.maxLines  > 0)
    || (isString(opts.section)   && opts.section.trim().length > 0)

  if (!hasRangeOpts) {
    return this._pageFromRaw(path, raw, parsed)
  }

  var lines  = raw.split("\n")
  var sliced = this._sliceLines(lines, opts)

  if (opts.countLines === true) {
    return this._decorateEntry({ path: path.trim(), meta: parsed.meta, linesTotal: sliced.linesTotal })
  }

  return this._decorateEntry({
    path      : path.trim(),
    meta      : parsed.meta,
    body      : sliced.content,
    raw       : sliced.content,
    lineStart : sliced.lineStart,
    lineEnd   : sliced.lineEnd,
    linesTotal: sliced.linesTotal,
    linesRead : sliced.linesRead
  }, { section: opts.section })
}

// ── Agentic retrieval ───────────────────────────────────────────────────────
// These are deliberately thin views over the established read/search/tree/graph
// APIs. They neither maintain a second index nor change the compatibility of
// read(), whose historical default is a full page.
MiniAWikiManager.prototype._agenticPath = function(value) {
  var path = isString(value) ? value.trim() : ""
  return path.indexOf("wiki:") === 0 ? path.substring(5) : path
}

MiniAWikiManager.prototype._agenticRef = function(path) {
  return "wiki:" + String(path || "")
}

MiniAWikiManager.prototype._agenticLog = function(name, details) {
  if (toBoolean(this._config.debug) !== true && toBoolean(this._config.verbose) !== true) return
  var fields = []
  Object.keys(details || {}).forEach(function(k) { if (isDef(details[k])) fields.push(k + "=" + JSON.stringify(details[k])) })
  this._logFn("info", "wiki." + name + " " + fields.join(" "))
}

// search is compact by construction: the original Lucene score is retained but
// bodies/snippets are never included. `ref` is a stateless stable convenience;
// paths remain valid (including @mount paths).
MiniAWikiManager.prototype.agenticSearch = function(query, options) {
  var retrievalEngine = this._retrievalEngineFor(options)
  if (options && isDef(options.applicability)) {
    if (!retrievalEngine) return {ok:false,error:"applicability-requires-v2"}
    if (options.forceScan || options.regex || options.caseSensitive || options.path || options.searchIn === "body") return {ok:false,error:"applicability-indexed-search-required"}
  }
  if (retrievalEngine && !(options && (options.forceScan || options.regex || options.caseSensitive || options.path || options.searchIn === "body"))) return retrievalEngine.search(query, options)
  var opts = isObject(options) ? options : {}
  var limit = isNumber(opts.limit) && opts.limit > 0 ? Math.min(Math.floor(opts.limit), 20) : 8
  var searchOptions = merge(opts, { limit: limit, compact: true, contextLines: 0 })
  var hits = isDef(opts.wiki) ? this.searchSelected(query, searchOptions) : this.search(query, searchOptions)
  if (!isArray(hits)) return hits
  var self = this
  var results = hits.map(function(hit) {
    var out = { ref: this._agenticRef(hit.path), path: hit.path, title: hit.title || hit.path, summary: hit.description || "" }
    if (isDef(hit.score)) out.score = hit.score
    if (isDef(hit.nativeScore)) out.nativeScore = hit.nativeScore
    if (isDef(hit.rankScore)) out.rankScore = hit.rankScore
    if (isDef(hit.scoreComponents)) out.scoreComponents = hit.scoreComponents
    if (isDef(hit.passage)) out.passage = hit.passage
    if (isDef(hit.retrievalMethod)) out.retrievalMethod = hit.retrievalMethod
    if (isDef(hit.mount)) out.mount = hit.mount
    if (isDef(hit.wiki)) out.wiki = hit.wiki
    self._copySourceLinks(out, hit)
    return out
  }.bind(this))
  // summary inherits hit.description verbatim, incl. any wikisourceinline marker
  // search() already appended -- do not apply it again here.
  var engine = this._searchIndexStatus()
  this._agenticLog("search", { query: query, backend: engine, results: results.length, topScore: results.length > 0 ? results[0].score : __ })
  var out = { query: query, backend: engine, results: results }
  if (this._retrievalV2 || this._legacyRetrievalV2) out.effectiveMode = "legacy-federation"
  ;["sources","outcome","budget","stopReasons"].forEach(function(key){if(isDef(hits[key]))out[key]=hits[key]})
  if (hits.truncated === true) { out.truncated = true; out.scanned = hits.scanned; out.scanBudget = hits.scanBudget }
  return out
}

// Agent presentation is separate from the rich programmatic retrieval contract.
MiniAWikiManager.prototype.presentSearch = function(result) {
  if (result && result.ok === false) return {ok:false,error:String(result.error || "search-unavailable").substring(0,256),outcome:result.outcome || "unavailable"}
  if (!result || !isArray(result.results)) return result
  var self=this, sources=result.sources || [], partial=result.outcome==="partial" || result.truncated===true && isDef(result.scanBudget)
  var out={query:String(result.query||"").substring(0,256),outcome:partial?"partial":result.outcome || (result.results.length?"hits":"zero"),coverage:{searched:sources.filter(function(s){return s.status==="searched" || s.status==="partial"}).length,total:sources.length,complete:!partial},results:[]}
  if (partial) out.warning="Search coverage is incomplete; absence is not established."
  if (result.stopReasons && result.stopReasons.length) out.stopReasons=result.stopReasons.slice(0,6).map(function(reason){return String(reason).substring(0,160)})
  if (sources.some(function(s){return s.status==="unavailable" || s.status==="omitted"})) out.unavailable=sources.filter(function(s){return s.status==="unavailable" || s.status==="omitted"}).slice(0,8).map(function(s){return {wiki:String(s.wiki).substring(0,128),reason:String(s.reason).substring(0,160)}})
  result.results.slice(0,5).forEach(function(hit) {
    var item={ref:hit.ref || self._agenticRef(hit.path),title:String(hit.title||hit.path).substring(0,160),summary:String(hit.summary||hit.description||"").substring(0,256)}
    self._copySourceLinks(item, hit)
    item.match=hit.retrievalMethod==="graph"?"related evidence":hit.scoreComponents && hit.scoreComponents.coverage>0?"query match":"candidate"
    out.results.push(item)
    if (stringify(out,__,"").length>3700 || af.toTOON(out).length>3900) out.results.pop()
  })
  if (out.results.length<result.results.length || result.truncated) out.truncated=true
  while ((stringify(out,__,"").length>4000 || af.toTOON(out).length>4000) && out.unavailable && out.unavailable.length) out.unavailable.pop()
  return out
}

MiniAWikiManager.prototype.open = function(pathOrRef, options) {
  options = __miniAWikiDeadlineOptions(options)
  if (isNumber(options.__deadline) && options.maxMillis <= 0) return { error: "request-deadline-exhausted" }
  var path = this._agenticPath(pathOrRef)
  this._refreshRetrievalMode()
  if (path.startsWith("@")) {
    var mountedOpen = this._resolveMountPath(path)
    if (!mountedOpen || !mountedOpen.mount) return { error: "mount-not-found" }
    var opened = mountedOpen.mount.manager.open(mountedOpen.localPath, options)
    if (opened && !opened.error) { opened.path = path; opened.ref = this._agenticRef(path); this._decorateEntry(opened) }
    return opened
  }
  if (this._retrievalV2 && !this._isControlPage(path)) {
    return this._decorateEntry(this._retrievalV2.open(path, options))
  }
  var page = this.read(path, { __deadline: options.__deadline })
  if (!isObject(page)) return __
  var opts = isObject(options) ? options : {}
  var maxHeadings = isNumber(opts.maxHeadings) && opts.maxHeadings > 0 ? Math.min(Math.floor(opts.maxHeadings), 100) : 40
  var rawLines = String(page.raw || "").split("\n")
  var bodyLineCount = String(page.body || "").split("\n").length
  var headings = this._markdownHeadings(page.body).map(function(h, i, all) {
    var next = bodyLineCount
    for (var j = i + 1; j < all.length; j++) if (all[j].level <= h.level) { next = all[j].line; break }
    // body headings are offset by any front matter in raw content.
    var bodyOffset = rawLines.length - bodyLineCount
    return { id: this._headingAnchor(h.text), title: h.text, level: h.level, lineStart: h.line + bodyOffset + 1, lineEnd: next + bodyOffset }
  }.bind(this))
  var links = isArray(page.links) ? page.links.slice(0, 40) : []
  var size = new java.lang.String(String(page.raw || "")).getBytes("UTF-8").length
  var out = { ref: this._agenticRef(page.path), path: page.path, title: (page.meta && page.meta.title) || page.path, description: (page.meta && page.meta.description) || "", size: size, frontmatter: page.meta || {}, headings: headings.slice(0, maxHeadings), links: links }
  if (opts.includeRevision === true) out.revision = sha1(String(page.raw || ""))
  if (headings.length > maxHeadings) out.headingsTruncated = true
  if (links.length < (page.links || []).length) out.linksTruncated = true
  this._copySourceLinks(out, page)
  this._agenticLog("open", { path: page.path, size: size, headings: headings.length })
  return out
}

MiniAWikiManager.prototype.navigate = function(pathOrRef, options) {
  var path = this._agenticPath(pathOrRef)
  var opts = isObject(options) ? options : {}
  if (!/\.md$/i.test(path)) return this.browse(path)
  var descriptor = this.open(path, { maxHeadings: 100 })
  if (!isObject(descriptor) || descriptor.error) return descriptor
  var section = isString(opts.section) ? opts.section.trim() : ""
  var headings = descriptor.headings
  var index = -1
  if (section.length > 0) for (var i = 0; i < headings.length; i++) if (headings[i].title.toLowerCase() === section.toLowerCase() || headings[i].id === section || headings[i].id === this._headingAnchor(section)) { index = i; break }
  if (section.length > 0 && index < 0) return { path: descriptor.path, error: "section not found: " + section, headings: headings }
  if (index < 0) return { path: descriptor.path, headings: headings }
  var current = headings[index], parent = __, children = [], previous = __, next = __
  for (var p = index - 1; p >= 0; p--) if (headings[p].level < current.level) { parent = headings[p]; break }
  for (var c = index + 1; c < headings.length && headings[c].lineStart <= current.lineEnd; c++) if (headings[c].level === current.level + 1) children.push(headings[c])
  for (var a = index - 1; a >= 0; a--) if (headings[a].level === current.level) { previous = headings[a]; break }
  for (var n = index + 1; n < headings.length; n++) if (headings[n].level === current.level) { next = headings[n]; break }
  return { path: descriptor.path, section: current, parent: parent, children: children, previous: previous, next: next }
}

MiniAWikiManager.prototype.agenticRead = function(pathOrRef, options) {
  var path = this._agenticPath(pathOrRef), opts = __miniAWikiDeadlineOptions(options)
  if (isNumber(opts.__deadline) && opts.maxMillis <= 0) return { error: "request-deadline-exhausted" }
  this._refreshRetrievalMode()
  if (path.startsWith("@") && (this._catalog || this._retrievalV2 || this._legacyRetrievalV2)) {
    var mountedRead = this._resolveMountPath(path)
    if (!mountedRead || !mountedRead.mount) return { error: "mount-not-found" }
    var mountedResult = mountedRead.mount.manager.agenticRead(mountedRead.localPath, opts)
    if (!mountedResult) return mountedResult
    var qualified = this._qualifyMountedNavigation(mountedResult, mountedRead.name)
    if (isString(qualified.ref)) qualified.ref = this._agenticRef(path)
    if (isMap(qualified.next)) qualified.next.path = this._agenticRef(path)
    return qualified
  }
  var pinnedDescriptor
  if (this._retrievalV2 && !this._isControlPage(path)) {
    pinnedDescriptor = this.open(path, opts)
    if (!pinnedDescriptor || pinnedDescriptor.error) return pinnedDescriptor
  }
  var page = this.read(path, { __deadline: opts.__deadline })
  if (!isObject(page)) return __
  var revision = sha1(String(page.raw || ""))
  if (pinnedDescriptor && revision !== pinnedDescriptor.revision) return { path: path, error: "stale-evidence", restart: true }
  if (isString(opts.revision) && opts.revision !== revision) {
    if (this._retrievalV2) this._retrievalV2._recordEvent("stale_reference_restarts")
    return { path: path, error: "stale-reference", restart: true }
  }
  var lines = String(page.raw || "").split("\n")
  var exactRange = isNumber(opts.charStart) && isNumber(opts.charEnd)
  var range = this._sliceLines(lines, { section: opts.section, lineStart: opts.startLine || opts.lineStart, lineEnd: opts.endLine || opts.lineEnd, maxLines: opts.maxLines })
  if (this._retrievalV2 && isString(opts.section) && opts.section.trim()) {
    var parsedRange = global.MiniAWikiRetrievalV2.parse(path, String(page.raw), this._retrievalV2.config.passageChars)
    var matchingSection = parsedRange.outline.filter(function(h) { return h.id === opts.section || h.title.toLowerCase() === opts.section.toLowerCase() })[0]
    range = matchingSection ? this._sliceLines(lines, { lineStart: matchingSection.lineStart, lineEnd: matchingSection.lineEnd }) : { linesRead: 0 }
  }
  if (range.linesRead === 0) return isString(opts.section) ? { path: path, error: "section not found: " + opts.section } : { path: path, body: "", eof: true, lineStart: lines.length + 1, lineEnd: lines.length }
  var maxChars = isNumber(opts.maxChars) && opts.maxChars > 0 ? Math.min(Math.floor(opts.maxChars), 32000) : 8000
  if (isDef(opts.charOffset) && (!isNumber(opts.charOffset) || !isFinite(opts.charOffset) || opts.charOffset < 0 || Math.floor(opts.charOffset) !== opts.charOffset)) return { error: "invalid-character-offset" }
  var offset = isNumber(opts.charOffset) ? opts.charOffset : 0
  if (exactRange) {
    if (!isFinite(opts.charStart) || !isFinite(opts.charEnd) || opts.charStart < 0 || opts.charEnd < opts.charStart || opts.charEnd > String(page.raw).length) return { error: "invalid-reference-range" }
    range.lineStart = 1 + (String(page.raw).substring(0, opts.charStart).match(/\n/g) || []).length
    range.content = String(page.raw).substring(opts.charStart, opts.charEnd)
  }
  var selected = range.content
  if (!isFinite(offset) || offset > selected.length) return { error: "invalid-cursor" }
  var fragmentEnd = Math.min(selected.length, offset + maxChars)
  if (fragmentEnd < selected.length && selected.charCodeAt(fragmentEnd - 1) >= 0xD800 && selected.charCodeAt(fragmentEnd - 1) <= 0xDBFF && selected.charCodeAt(fragmentEnd) >= 0xDC00 && selected.charCodeAt(fragmentEnd) <= 0xDFFF) fragmentEnd--
  if (fragmentEnd === offset && offset < selected.length) return { error: "output-budget-too-small", minimumChars: 2 }
  var body = selected.substring(offset, fragmentEnd)
  var truncated = offset + body.length < selected.length
  var before = selected.substring(0, offset), startLine = range.lineStart + (before.match(/\n/g) || []).length
  var out = { ref: this._agenticRef(page.path), path: page.path, title: (page.meta && page.meta.title) || page.path, body: body, lineStart: startLine, lineEnd: startLine + (body.replace(/\n$/, "").match(/\n/g) || []).length, linesTotal: lines.length, chars: body.length, revision: revision, charOffset: offset }
  if (truncated) {
    out.truncated = true
    out.next = exactRange ? { path: out.ref, charStart: opts.charStart, charEnd: opts.charEnd, charOffset: offset + body.length, revision: revision, maxChars: maxChars } : { path: out.ref, startLine: range.lineStart, endLine: range.lineEnd, charOffset: offset + body.length, revision: revision, maxChars: maxChars }
  }
  this._copySourceLinks(out, page)
  this._agenticLog("read", { path: page.path, section: opts.section, chars: body.length, truncated: truncated })
  return out
}

// Explicit scan cursors retain bounded revision proofs for pages already visited.
MiniAWikiManager.prototype._grepRevisionStamp = function(path) {
  try {
    var mounted = this._resolveMountPath(path)
    if (mounted && mounted.mount) return mounted.mount.manager._grepRevisionStamp(mounted.localPath)
    if (this._archiveRoot || ["fs", "s3fs"].indexOf(this._backendType) < 0) return __
    var file = new java.io.File(this._backend.root, path), root = String(new java.io.File(this._backend.root).getCanonicalPath())
    if (!file.isFile() || !file.canRead() || java.nio.file.Files.isSymbolicLink(file.toPath()) || String(file.getCanonicalPath()).indexOf(root + "/") !== 0) return __
    var attrs = java.nio.file.Files.readAttributes(file.toPath(), java.nio.file.attribute.BasicFileAttributes)
    return String(attrs.lastModifiedTime()) + "|" + Number(attrs.size()) + "|" + String(attrs.fileKey())
  } catch(e) { return __ }
}

MiniAWikiManager.prototype.grep = function(pathOrRef, pattern, options) {
  var path = this._agenticPath(pathOrRef), opts = isObject(options) ? options : {}, self = this
  var stale = function() {
    if (self._retrievalV2) self._retrievalV2._recordEvent("stale_reference_restarts")
    return { error: "stale-reference", restart: true, matches: [] }
  }
  if (!isString(pattern) || !pattern.length) return { error: "pattern is required", matches: [] }
  if (path.startsWith("@") && !/\.md$/i.test(path)) {
    var mr = this._resolveMountPath(path.endsWith("/") ? path + "_dummy.md" : path + "/_dummy.md")
    if (!mr || !mr.mount) return { error: "mount not found", matches: [] }
    var delegated = mr.mount.manager.grep(mr.localPath.replace(/_dummy\.md$/, ""), pattern, opts), self = this
    if (delegated.error === "stale-reference") return stale()
    delegated.path = path
    delegated.matches.forEach(function(m) { m.path = "@" + mr.name + "/" + m.path; m.ref = self._agenticRef(m.path) })
    if (delegated.next) delegated.next.path = pathOrRef
    return delegated
  }
  var pages = (/\.md$/i.test(path) ? [path] : this.list(path || "")).slice().sort()
  var limit = isNumber(opts.limit) && opts.limit > 0 ? Math.min(Math.floor(opts.limit), 50) : 20
  var context = isNumber(opts.contextLines) && opts.contextLines >= 0 ? Math.min(Math.floor(opts.contextLines), 5) : 1
  var maxChars = isNumber(opts.maxChars) && opts.maxChars > 0 ? Math.min(Math.floor(opts.maxChars), 32000) : 8000
  var boundedContext = function(text) { var end = Math.min(text.length, maxChars); if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(end))) end--; return text.substring(0,end) }
  var regex = opts.regex === true, sensitive = opts.caseSensitive === true, rx
  try { rx = new RegExp(regex ? pattern : pattern.replace(/([.*+?^${}()|[\]\\])/g, "\\$1"), sensitive ? "" : "i") } catch(e) { return { error: "invalid pattern", matches: [] } }
  var binding = sha1(stringify({ wiki: this._getBackendIdentity(), path: path, pattern: pattern, regex: regex, caseSensitive: sensitive, context: context, maxChars: maxChars, pages: pages }, __, "")), cursor = opts.cursor
  if (isDef(cursor) && (!isMap(cursor) || (cursor.version !== 1 && cursor.version !== 2) || cursor.binding !== binding || !isFinite(cursor.pageIndex) || cursor.pageIndex < 0 || Math.floor(cursor.pageIndex) !== cursor.pageIndex || cursor.pageIndex > pages.length || !isFinite(cursor.line) || cursor.line < 0 || Math.floor(cursor.line) !== cursor.line)) return stale()
  if (cursor && isDef(cursor.charOffset) && (!isFinite(cursor.charOffset) || cursor.charOffset < 0 || Math.floor(cursor.charOffset) !== cursor.charOffset)) return stale()
  var matches = [], scanned = 0, budget = Number(this._config.wikisearchscanbudget) > 0 ? Number(this._config.wikisearchscanbudget) : 1000
  var deadline = Date.now() + (Number(this._config.wikisearchscanmaxms) > 0 ? Number(this._config.wikisearchscanmaxms) : 15000), nextCursor, startPage = cursor ? cursor.pageIndex : 0, skip = !cursor && isNumber(opts.offset) ? Math.max(0, Math.floor(opts.offset)) : 0
  var visited = cursor && isMap(cursor.visited) ? clone(cursor.visited) : {}, visitedPaths = Object.keys(visited)
  if (visitedPaths.length > budget || !visitedPaths.every(function(p) { return pages.indexOf(p) >= 0 && isMap(visited[p]) && isString(visited[p].revision) && /^[a-f0-9]{40}$/.test(visited[p].revision) })) return stale()
  for (var v = 0; v < visitedPaths.length; v++) {
    if (Date.now() >= deadline) return { error: "cursor-validation-budget", partial: true, matches: [], restart: true }
    var priorPath = visitedPaths[v], proof = visited[priorPath], currentStamp = this._grepRevisionStamp(priorPath)
    if (isDef(proof.stamp) && isDef(currentStamp) && proof.stamp === currentStamp) continue
    if (scanned >= budget) return { error: "cursor-validation-budget", partial: true, matches: [], restart: true }
    scanned++
    var currentPage = this.read(priorPath)
    if (!isObject(currentPage) || sha1(String(currentPage.raw || "")) !== proof.revision) return stale()
    // Changed stat proofs cannot establish that a cached raw read is current.
    if (isDef(proof.stamp) && proof.stamp !== currentStamp) return stale()
  }
  for (var i = startPage; i < pages.length; i++) {
    if (scanned >= budget || Date.now() >= deadline) { nextCursor = cursor && i === startPage ? clone(cursor) : { version: 1, binding: binding, pageIndex: i, line: 0 }; break }
    if (this._retrievalV2 && this.open(pages[i]).error) continue
    scanned++; var page = this.read(pages[i]); if (!isObject(page)) continue
    var revision = sha1(String(page.raw || "")), lines = String(page.raw || "").split("\n")
    if (cursor && i === startPage && cursor.revision && cursor.revision !== revision) return stale()
    visited[pages[i]] = { revision: revision, stamp: this._grepRevisionStamp(pages[i]) }
    var line = cursor && i === startPage ? cursor.line : 0
    for (var l = line; l < lines.length; l++) {
      rx.lastIndex = 0
      if (!rx.test(lines[l])) continue
      if (skip > 0) { skip--; continue }
      var charOffset = cursor && i === startPage && l === line ? Number(cursor.charOffset) || 0 : 0
      if (charOffset > lines[l].length) return stale()
      var charEnd = Math.min(lines[l].length, charOffset + maxChars)
      if (charEnd < lines[l].length && charEnd > charOffset && /[\uD800-\uDBFF]/.test(lines[l].charAt(charEnd - 1)) && /[\uDC00-\uDFFF]/.test(lines[l].charAt(charEnd))) charEnd--
      if (charEnd === charOffset && charEnd < lines[l].length) return { error: "output-budget-too-small", matches: [] }
      var match = { path: page.path, ref: this._agenticRef(page.path), line: l + 1, text: lines[l].substring(charOffset, charEnd), revision: revision, matchId: sha1(this._getBackendIdentity() + ":" + page.path + ":" + revision + ":" + l), textCharStart: charOffset, textCharEnd: charEnd, fragment: charOffset > 0 || charEnd < lines[l].length, matchContinuation: charOffset > 0, contextBefore: lines.slice(Math.max(0, l - context), l).map(boundedContext), contextAfter: lines.slice(l + 1, Math.min(lines.length, l + 1 + context)).map(boundedContext), contextTruncated: lines.slice(Math.max(0,l-context),l).concat(lines.slice(l+1,Math.min(lines.length,l+1+context))).some(function(text){return text.length>maxChars}) }
      this._copySourceLinks(match, page)
      matches.push(match)
      if (charEnd < lines[l].length) { nextCursor = { version: 2, binding: binding, pageIndex: i, line: l, charOffset: charEnd, revision: revision }; break }
      if (matches.length >= limit) { if (i + 1 < pages.length || l + 1 < lines.length) nextCursor = { version: 1, binding: binding, pageIndex: i, line: l + 1, revision: revision }; break }
    }
    if (nextCursor) break
  }
  var out = { path: path, pattern: pattern, matches: matches, scanned: scanned, eof: !nextCursor }
  if (nextCursor) { nextCursor.visited = visited; out.truncated = true; out.next = { path: pathOrRef, pattern: pattern, limit: limit, contextLines: context, maxChars: maxChars, regex: regex, caseSensitive: sensitive, cursor: nextCursor } }
  if (out.matches.length > 0 && out.matches[0].path === path) this._copySourceLinks(out, out.matches[0])
  this._decorateEntry(out, { pattern: pattern })
  this._agenticLog("grep", { path: path, matches: matches.length, scanned: scanned })
  return out
}

MiniAWikiManager.prototype.related = function(pathOrRef, options) {
  options = __miniAWikiDeadlineOptions(options)
  var expired = function() { return isNumber(options.__deadline) && Date.now() >= options.__deadline }
  if (expired()) return { backlinks: [], graph: [], outcome: "partial" }
  var path = this._agenticPath(pathOrRef), links = this.backlinks(path, options)
  var limit = isNumber(options && options.limit) ? options.limit : 10
  var out = { path: path, backlinks: links.backlinks.map(function(b) { return { ref: this._agenticRef(b.path), path: b.path, title: b.title } }.bind(this)), graph: [] }
  this._decorateEntries(out.backlinks)
  if (expired()) { out.outcome = "partial"; return out }
  try {
    var neighbors = this._graphOperation("neighbors", { path: path }, true)
    if (isArray(neighbors)) out.graph = neighbors.slice(0, limit)
  } catch(e) { out.graphAvailable = false }
  if (expired()) { out.outcome = "partial"; return out }
  try {
    if (isObject(this._graph) && isArray(this._mounts) && this._mounts.length > 0) {
      var cross = this._crossWikiExpand([path], { cap: limit }, true)
      if (isArray(cross) && cross.length > 0) out.cross = this._decorateEntries(cross)
    }
  } catch(e) {}
  return out
}

// Bounded, inspectable retrieval composition. This intentionally delegates to
// the established agentic search/read/related primitives rather than building
// another index or returning whole pages to the model.
MiniAWikiManager.prototype._retrievalTerms = function(query) {
  var seen = {}, terms = []
  String(query || "").toLowerCase().split(/[^a-z0-9_-]+/).forEach(function(term) {
    if (term.length < 2 || seen[term] === true) return
    seen[term] = true; terms.push(term)
  })
  return terms
}

MiniAWikiManager.prototype._rankRetrievalCandidates = function(results, query) {
  var terms = this._retrievalTerms(query)
  return (isArray(results) ? results : []).map(function(candidate, index) {
    var pathText = (String(candidate.path || "") + " " + String(candidate.title || "")).toLowerCase()
    var structural = terms.reduce(function(total, term) { return total + (pathText.indexOf(term) >= 0 ? 1 : 0) }, 0)
    var lexical = isNumber(candidate.nativeScore) && isFinite(candidate.nativeScore) ? candidate.nativeScore : isUnDef(candidate.rankScore) && isNumber(candidate.score) && isFinite(candidate.score) ? candidate.score : __
    var combined = isNumber(candidate.rankScore) ? candidate.rankScore : (isNumber(lexical) ? lexical : 0) + structural * 0.01
    return { candidate: candidate, score: combined, components: { lexical: lexical, structural: structural, metadata: 0, graph: 0, recency: 0 }, originalIndex: index }
  }).sort(function(a, b) {
    if (a.score !== b.score) return b.score - a.score
    return a.originalIndex - b.originalIndex
  })
}

// A host may bind a saved integration profile to one explicit primary root.
// A mount can take the read switches of its parent. Its own explicit values win.
MiniAWikiManager.prototype.wikiIntegration = function(parent) {
  var cfg = this._config
  var settings = {}
  if (this._backendType !== "fs" || this._archiveRoot || this._catalog || cfg.__catalog || !this._backend.root) return settings
  var root = String(new java.io.File(this._backend.root).getCanonicalPath())
  if (isMap(parent)) {
    var inherited = {}
    MiniAWikiManager.INTEGRATION_KEYS.forEach(function(k) {
      if (isDef(cfg[k])) inherited[k] = cfg[k]
      else if (["wikiontology", "wikiunifiedretrieval"].includes(k)) inherited[k] = parent[k]
    })
    cfg = inherited
  }
  return MiniAWikiManager.integrationSettings(cfg, root)
}

// Find the wikis that can serve a read. Only a mounts-only catalog includes its mounts
// by default. A real primary keeps its own scope unless the caller selects a mount.
MiniAWikiManager.prototype.ontologyTargets = function(action, selector) {
  var flag = action === "answer" ? "wikiunifiedretrieval" : "wikiontology"
  var selection = this.resolveWikiSelection(isDef(selector) ? selector : this._catalog ? "*" : "primary")
  if (!selection.ok) return selection
  var targets = []
  selection.targets.forEach(function(target) {
    if (target.manager._catalog) return
    var settings = target.manager.wikiIntegration(target.mounted ? this._config : __)
    if (settings[flag]) targets.push({ name: target.name, mounted: target.mounted, manager: target.manager, settings: settings })
  }, this)
  return { ok: true, targets: targets }
}

// Check availability first, so an unavailable feature is not recorded as a failed call.
MiniAWikiManager.prototype.supportsOntology = function(action) {
  var found = this.ontologyTargets(action)
  return found.ok && found.targets.length > 0
}

// Explain switches that were requested but cannot do anything on this wiki.
MiniAWikiManager.prototype.integrationWarnings = function() {
  var cfg = this._config
  var requested = function(key) { return toBoolean(cfg[key]) === true }
  var warnings = []
  var idle = [["wikiontology", "query"], ["wikiunifiedretrieval", "answer"]].filter(function(row) {
    return requested(row[0]) && !this.supportsOntology(row[1])
  }, this).map(row => row[0])
  if (idle.length) {
    warnings.push(idle.join(", ") + " has no effect: no attached wiki is a local folder with it enabled. Set wikiroot or mount a local wiki folder.")
  }
  if (this._catalog) {
    var writers = ["wikiontologyingest", "wikiontologydream"].filter(requested)
    if (["review", "auto"].includes(cfg.wikidiscoverygaps)) writers.push("wikidiscoverygaps")
    if (writers.length) warnings.push(writers.join(", ") + " has no effect on mounted wikis, which are read-only. Set wikiroot to the wiki to maintain.")
  }
  return warnings
}

// Resolve a host's startup option before handing work to another directory or process.
MiniAWikiManager.familyGrantsPath = function(value) {
  if (isUnDef(value)) return
  var path = String(value).trim()
  var file = new java.io.File(path)
  var env = getEnv("MINIA_FAMILY_GRANTS")
  if (!path.length || !file.isFile() || !file.canRead()) {
    throw new Error("wikifamilies requires a readable JSON grants file")
  }
  if (env && String(new java.io.File(env).getCanonicalPath()) !== String(file.getCanonicalPath())) {
    throw new Error("wikifamilies and MINIA_FAMILY_GRANTS name different files. Set only one.")
  }

  // Keep the operator's path so replacements and revocations are visible on every read.
  var absolute = String(file.getAbsolutePath())
  loadLib(__miniAPath("js/wiki/mini-a-families.js"))
  MiniAFamilies.readGrants(absolute)
  // Managers of this process, such as the agent's, read inherited ontologies with the same grants.
  MiniAWikiManager._familyGrants = absolute
  return absolute
}

// Capability flags shared by integration profiles, launch arguments and managers.
MiniAWikiManager.INTEGRATION_KEYS = ["wikiontology", "wikiontologyingest", "wikiontologydream", "wikiunifiedretrieval", "wikidiscoverygaps"]

// Apply integration flags from a host's launch arguments to every wiki the process opens.
// Hosts (Studio and its workers) call this once at startup; requests never reach it.
MiniAWikiManager.setIntegrationDefaults = function(args) {
  var defaults = {}
  MiniAWikiManager.INTEGRATION_KEYS.forEach(function(k) {
    if (isDef(args) && args !== null && isDef(args[k]) && args[k] !== null && String(args[k]) !== "") defaults[k] = String(args[k])
  })
  global.__miniAWikiIntegrationDefaults = defaults
  return defaults
}

// True when any integration source could enable a capability without explicit arguments.
MiniAWikiManager.integrationRequested = function() {
  var defaults = global.__miniAWikiIntegrationDefaults
  return !!getEnv("MINIA_WIKI_INTEGRATION") || (isMap(defaults) && Object.keys(defaults).length > 0)
}

// Resolve capability flags without opening a manager or creating a Wiki.
MiniAWikiManager.integrationSettings = function(cfg, root) {
  var settings = {}
  var profile = getEnv("MINIA_WIKI_INTEGRATION")
  var saved = {}
  if (profile) {
    try {
      var value = JSON.parse(profile)
      if (value.root === root) saved = value
    } catch (ignore) {
      return settings
    }
  }
  // Explicit arguments win, then launch-wide defaults, then the root-bound profile.
  var defaults = isMap(global.__miniAWikiIntegrationDefaults) ? global.__miniAWikiIntegrationDefaults : {}
  MiniAWikiManager.INTEGRATION_KEYS.forEach(function(k) {
    var v = isDef(cfg[k]) ? cfg[k] : (isDef(defaults[k]) ? defaults[k] : saved[k])
    settings[k] = k === "wikidiscoverygaps" ? (["review", "auto"].includes(v) ? v : "off") : toBoolean(v) === true
  })
  settings.root = root
  settings.runs = isArray(saved.runs) && saved.runs.length <= 8 ? saved.runs : []
  return settings
}

// Keep legacy reads free of new module loads, stores, telemetry and maintenance.
MiniAWikiManager.prototype.ontology = function(action, params) {
  var run = function() {
    if (this._catalog || isMap(params) && isDef(params.wiki)) {
      var selected = isMap(params) ? Object.assign({}, params) : {}
      delete selected.wiki
      var found = this.ontologyTargets(action, isMap(params) ? params.wiki : __)
      if (!found.ok) return found
      if (!found.targets.length) return { ok: false, error: "disabled" }
      loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))
      return MiniAWikiOntology.federate(found.targets, action, selected)
    }
    var settings = this.wikiIntegration()
    if (!settings[action === "answer" ? "wikiunifiedretrieval" : "wikiontology"]) return { ok: false, error: "disabled" }
    loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))
    return MiniAWikiOntology.execute(this, settings, action, params || {})
  }.bind(this)
  return this._usage ? this._usage.track("ontology", action, run) : run()
}

// Repeat the bounded page refresh until nothing is pending. Every pass saves its own
// progress and releases the writer lock, so a stopped run resumes where it ended.
MiniAWikiManager.prototype.refreshOntology = function(options) {
  options = options || {}
  var seconds = isDef(options.maxSeconds) ? Number(options.maxSeconds) : 600
  if (!isFinite(seconds) || seconds <= 0 || seconds > 3600) return { ok: false, error: "invalid_budget" }
  var deadline = now() + seconds * 1000
  var total = { ok: true, changed: 0, removed: 0, pending: 0, skipped: 0, statements: 0, proseCandidates: 0,
    writes: 0, modelCalls: 0, passes: 0 }

  while (true) {
    if (isFunction(options.isCancelled) && options.isCancelled()) {
      total.stopReason = "cancelled"
      break
    }
    if (total.passes > 0 && now() >= deadline) {
      total.stopReason = "maxSeconds"
      break
    }
    var pass = this.ontology("reconcile")

    // Fixed storage limits fail the same way again. Report them with the progress already saved.
    if (!isMap(pass) || pass.ok !== true) {
      total.ok = false
      total.error = isMap(pass) && isString(pass.error) ? pass.error : "ontology_unavailable"
      break
    }
    total.passes++
    ;["changed", "removed", "writes"].forEach(k => total[k] += pass[k])
    ;["pending", "skipped", "statements", "proseCandidates"].forEach(k => total[k] = pass[k])
    // Coverage describes the last complete inventory, not the sum of all passes.
    total.coverage = pass.coverage
    total.partial = pass.partial
    if (isFunction(options.onProgress)) options.onProgress(clone(total))
    if (!pass.pending) break
    if (!pass.changed) {
      total.stopReason = "no_progress"
      break
    }
  }
  return total
}

// A failed optional pass never changes the result of the authoritative source commit.
// Ingestion holds the writer, so it stops after a minute and reports the pages still pending.
MiniAWikiManager.prototype.enrichOntology = function(trigger, result, options) {
  var settings = this.wikiIntegration()
  if (settings.wikiontology && settings["wikiontology" + trigger]) {
    try {
      result.ontology = this.refreshOntology(trigger === "dream" ? options : { maxSeconds: 60 })
    } catch (e) {
      result.ontology = { ok: false, error: "ontology_unavailable" }
    }
  }
}

// Only agent goals can request a comparison across explicitly named local sources.
MiniAWikiManager.prototype.agentAnswer = function(goal) {
  if (this.supportsOntology("answer")) {
    loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))
    var comparison = MiniAWikiOntology.comparison(this, goal)
    if (comparison) {
      this._recordUsage("ontology", "ops_comparison")
      if (MiniAWikiUsage.failed(comparison)) this._recordUsage("ontology", "ops_errors")
      return comparison
    }

    // Keep trailing presentation instructions out of lexical scoring for a single question.
    // The full goal still reaches the agent and multiple questions retain their original scope.
    var question = isString(goal) && /^([^?\n]{4,500}\?)\s+(?:Cite|Keep|Respond|Answer|Use only|Verify)\b[^?\n]*$/i.exec(goal)
    if (question && goal.length <= 1000) return this.answer(question[1])
  }
  return this.answer(goal)
}

// The agent and trusted MCP share one bounded, read-only answer path.
MiniAWikiManager.prototype.answer = function(question, options) {
  var params = { question: question, applicability: options && options.applicability, reasoning: options && options.reasoning }
  if (options && isDef(options.ontologyLookup)) params.ontologyLookup = options.ontologyLookup
  if (options && isDef(options.wiki)) params.wiki = options.wiki
  return this.ontology("answer", params)
}

// Only the operator's rank workflow can consult a decision provider. Keep all
// query text, paths, identifiers and passages local to this routing step.
function __miniAWikiRepositoryAdvisor(args) {
  var mode = args.wikirepositorydecision || (toBoolean(args.usedecide) === true ? "hierarchy" : "off")
  if (!["off", "flags", "arbitrate", "hierarchy"].includes(mode)) throw new Error("Invalid wikirepositorydecision")
  if (mode === "off" || (isDef(args.usedecide) && !toBoolean(args.usedecide))) return
  if (typeof MiniADecision !== "function") loadLib(__miniAPath("js/core/mini-a-decision.js"))
  var client = new MiniADecision({ modeldec: args.modeldec })
  if (!client.isConfigured()) return
  var events = []

  // Invalid, late and uncertain replies leave the deterministic choice intact.
  function choose(stage, state, instructions, criteria) {
    var event = { stage: stage, choice: "fallback" }
    events.push(event)
    var started = Date.now()
    try {
      var questions = { route: { type: "choice", instructions: instructions, criteria: criteria } }
      MiniADecision.validateConsultation({ state: state, questions: questions })
      var result = client.bounded(3000).decide(state, questions)
      event.usage = __miniAReportedUsage(result.stats)
      var answer = result.response.answers.route
      if (answer.type === "choice" && isString(answer.value) &&
          Object.keys(criteria).includes(answer.value) && isNumber(answer.selectedProbability) &&
          answer.selectedProbability >= 0.65 && answer.selectedProbability <= 1 && Date.now() - started <= 3000) {
        event.choice = answer.value
        event.probability = answer.selectedProbability
        return answer.value
      }
    } catch (failure) {
      event.error = MiniADecision.sanitize(failure).code
    } finally {
      event.duration_ms = Date.now() - started
    }
  }

  return { mode: mode, events: events, choose: choose }
}

// Compare literal term support without sending text to the decision model.
function __miniAWikiRepositorySignals(question, pool) {
  var terms = MiniAWikiRetrievalV2.focusTerms(question).slice(0, 24)
  var counts = pool.evidence.map(function(hit) {
    var text = hit.content.toLowerCase()
    return terms.filter(term => text.includes(term)).length
  })
  return { terms: terms.length, matches: counts, pages: new Set(pool.evidence.map(hit => hit.path)).size }
}

// Resolve the automatic width after releasing the reader. A second bounded
// pass can search within leading pages when the initial evidence is weak.
MiniAWikiManager.prototype.repositoryDecisionPool = function(question, plan, advisor, initial) {
  var pool = initial || this.repositoryRetrieve(question, true, plan)
  var options = this._config.repositoryOptions || {}
  if (!advisor || __miniAWikiAdaptiveMode(options.repositoryAdaptive) !== "auto" ||
      !pool.sources[0]?.routes?.includes("repository-selection") || pool.evidence.length < 14) return pool
  var state = __miniAWikiRepositorySignals(question, pool)
  var best = Math.max.apply(null, state.matches)
  if (!state.terms || (state.matches[0] === best && best >= state.terms * 0.8 && state.matches[1] < best)) return pool
  state.expanded = pool.evidence.length > 14
  var width = advisor.choose("width", state, "Choose the pool width for passage reranking. Matches count distinct question terms in each passage.",
    { fixed: "Clear leading evidence. Preserve long excerpts for 14 candidates.",
      wide: "Weak coverage or competing matches. Consider up to 18 candidates." })
  if (!width) return pool
  // Never displace a full pool just to admit nearby passages.
  if (advisor.mode === "hierarchy" && pool.evidence.length < 18 && options.repositoryNeighbors !== true &&
      advisor.choose("sufficiency", state, "Is a second search inside leading pages justified?",
        { enough: "Strong coverage with clear support in the retrieved passages.",
          probe: "Missing terms or fragmented support. Search nearby passages on the strongest pages." }) === "probe") {
    var expanded = this.repositoryRetrieve(question, true, plan, __, "hierarchy")
    // A changed generation, reduced search budget or repacking can drop an
    // earlier hit. Only accept a strict extension of the original evidence.
    if (expanded.evidence.length > pool.evidence.length && pool.evidence.every(function(hit, index) {
      var candidate = expanded.evidence[index]
      return candidate.passage.generation === hit.passage.generation &&
        candidate.passage.passageId === hit.passage.passageId && candidate.revision === hit.revision &&
        candidate.content === hit.content
    })) return expanded
    return pool
  }
  if ((width === "wide") === state.expanded) return pool
  return this.repositoryRetrieve(question, true, plan, __, width)
}

// Arbitrate only a disagreement between two current, query-bound references.
// Retain both candidates and the original model order for audit and replay.
function __miniAWikiRepositoryArbitrate(question, pool, vote, advisor) {
  if (!advisor || advisor.mode === "flags" || vote?.question !== sha256(question) || !vote.order?.length) return
  var keys = pool.evidence.map(function(hit) {
    var p = hit.passage
    return sha256(JSON.stringify([question, p.wikiId, p.generation, p.page, p.revision, p.passageId]))
  })
  var index = keys.indexOf(vote.order[0])
  if (index <= 0 || !vote.order.every(key => keys.includes(key))) return
  var state = __miniAWikiRepositorySignals(question, pool)
  state.modelRank = index + 1
  state.samePage = pool.evidence[0].path === pool.evidence[index].path
  state.lexicalMatches = state.matches[0]
  state.modelMatches = state.matches[index]
  var choice = advisor.choose("arbitration", state, "Choose the strongest first result. The semantic reranker reviewed actual excerpts. Lexical matches measure term overlap only.",
    { semantic: "Prefer the semantic judgment unless substantially contradicted.",
      lexical: "The lexical leader has much stronger coverage and the model choice has weak support." })
  if (choice === "lexical" && state.lexicalMatches > state.modelMatches) vote.lexicalFirst = keys[0]
}

// Expose public-input inference only at the one-shot operator boundary. Never
// accept model release parameters from a wiki tool or a stored wiki page.
function __miniAWikiRepositoryCommand(args) {
  var mode = args.wikirepositoryretrieve
  var question = args.goal
  if (args.usewiki !== true || args.wikirepositorysearch === false || !isString(args.wikiroot) || !args.wikiroot.trim()) {
    throw new Error("Repository retrieval requires usewiki=true, wikiroot and repository search enabled")
  }
  if (!["local", "pool", "plan", "rank"].includes(mode)) throw new Error("Expected local, pool, plan or rank")
  if (!isString(question) || !question.trim() || question.length > 2048) throw new Error("Invalid repository question")

  // Accept a single row from the corresponding Discovery response.
  function row(value, field) {
    if (isUnDef(value)) return
    var item = isString(value) ? JSON.parse(value) : value
    if (!isMap(item) || item.question !== sha256(question) || isUnDef(item[field])) {
      throw new Error("Invalid or mismatched repository " + field)
    }
    return item
  }

  var plan = row(args.wikirepositoryplan, "terms")
  var ranking = row(args.wikirepositoryranking, "order")
  if (ranking && mode !== "local") throw new Error("Use wikirepositoryranking only with local retrieval")
  var cfg = __miniAWikiConfigFromArgs(args, { access: "ro", skipBootstrap: true })
  var wiki = new MiniAWikiManager(cfg)
  try {
    if (!wiki.supportsRetrievalV2({ wiki: "primary" })) throw new Error("A published V2 repository index is required")
    if (mode === "local" || mode === "pool") return wiki.repositoryRetrieve(question, mode === "pool", plan, ranking)

    // Preview the actual payload locally. Recompute it on approval, binding
    // consent to the role, endpoint, model, focus mode and current passages.
    if (args.wikiaccess !== "rw") throw new Error("Repository model assistance requires wikiaccess=rw")
    loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
    var role = args.wikirepositorymodel
    if (!["main", "lc"].includes(role)) throw new Error("Set wikirepositorymodel=main or lc")
    var operator = { access: "rw", discoveryOptions: function() { return args } }
    var model = MiniADiscoveryExploration.goalModels(operator).find(m => m.role === role)
    if (!model) throw new Error("Configured repository model unavailable")
    var focus = mode === "rank" && args.wikirepositoryfocus !== false
    var preview = { operation: mode, role: role, recipient: model.recipient, model: model.model, question: question }
    var items = [question]
    if (mode === "rank") {
      var advisor = __miniAWikiRepositoryAdvisor(args)
      var pool = wiki.repositoryDecisionPool(question, plan, advisor)
      if (pool.stages.includes("repository-hierarchy")) preview.hierarchy = true
      if (!pool.sources[0].routes.includes("repository-passages") || !pool.evidence.length) {
        throw new Error("No repository passages available for ranking")
      }
      preview.focus = focus
      if (toBoolean(args.wikirepositorycoverage) === true) preview.coverage = true
      // Bind approval to the resolved payload. Auto cannot grant model access.
      var profile = __miniAWikiAdaptiveMode(args.wikirepositoryadaptive)
      if (profile === true || (profile === "auto" && pool.evidence.length > 14)) preview.adaptive = true
      preview.candidates = pool.evidence.map(function(e) {
        return { path: e.path, revision: e.revision, passage: e.passage,
          excerpt: MiniADiscovery.repositoryRankExcerpt(e.content, question, focus, pool.evidence.length, preview.adaptive) }
      })
      items = [{ question: question, candidates: pool.evidence }]
    }
    var digest = sha256(JSON.stringify(preview))
    if (isUnDef(args.wikirepositoryrelease)) return { preview: preview, release: digest, decisions: advisor?.events }
    if (args.wikirepositoryrelease !== digest) throw new Error("Repository release mismatch. Review a new preview.")
    var grant = { operation: mode, recipient: model.recipient, focus: focus, coverage: preview.coverage, adaptive: preview.adaptive, publicRelease: true }
    var response = MiniADiscovery.repositoryAssist(operator, grant, items)
    if (mode === "rank") {
      var vote = response.rows[0]
      if (preview.hierarchy) vote.hierarchy = true
      __miniAWikiRepositoryArbitrate(question, pool, vote, advisor)
      response.result = wiki.repositoryRetrieve(question, false, plan, vote)
      if (advisor) response.decisions = advisor.events
    }
    return response
  } finally {
    wiki.close()
  }
}

// Run the same primary-wiki search for preview, local replay and model ranking.
// The wide pass and final pass each enforce their own retrieval budgets.
MiniAWikiManager.prototype.repositoryRetrieve = function(question, wide, plan, ranking, strategy) {
  // A wider preview changes the model payload and can reduce ranking precision.
  var adaptive = __miniAWikiAdaptiveMode(this._config.repositoryOptions?.repositoryAdaptive)
  var hierarchy = adaptive === "auto" && (strategy === "hierarchy" || ranking?.hierarchy === true)
  var limit = wide ? (adaptive === false || strategy === "fixed" ? 14 : 18) : 5
  return this.retrieve(question, {
    wiki: "primary", repositoryPlan: plan, repositoryRanking: ranking,
    maxCandidates: 32, maxQueries: 16, maxMillis: 5000,
    expandGraph: !!this._graph, maxGraphExpansion: 5, maxGraphEdges: 128,
    repositoryAdaptive: wide && (hierarchy || strategy === "wide") ? false : adaptive,
    repositoryCoverage: ranking?.coverage === true ? this._config.repositoryOptions?.repositoryCoverage !== false :
      !ranking && this._config.repositoryOptions?.repositoryCoverage === true,
    repositoryHierarchy: hierarchy, chunks: limit, maxInspected: limit,
    maxBytes: wide ? 64000 : 12000, tokens: wide ? 16000 : 3000
  })
}

MiniAWikiManager.prototype.retrieve = function(query, options) {
  // Explicit per-request values, including false, take priority over CLI defaults.
  if (this._config.repositoryOptions) {
    options = Object.assign({}, this._config.repositoryOptions, options)
  }
  var retrievalEngine = this._retrievalEngineFor(options)
  if (retrievalEngine) return retrievalEngine.retrieve(query, options)
  var opts = isObject(options) ? options : {}
  var budgets = {
    queries: isNumber(opts.maxQueries) ? Math.min(64, Math.max(1, Math.floor(opts.maxQueries))) : 16,
    candidatePages: isNumber(opts.maxCandidates) ? Math.max(1, Math.min(20, Math.floor(opts.maxCandidates))) : 8,
    inspectedPages: isNumber(opts.maxInspected) ? Math.max(1, Math.min(12, Math.floor(opts.maxInspected))) : 3,
    graphExpansion: isNumber(opts.maxGraphExpansion) ? Math.max(0, Math.min(10, Math.floor(opts.maxGraphExpansion))) : 0,
    bytes: isNumber(opts.maxBytes) ? Math.max(512, Math.min(64000, Math.floor(opts.maxBytes))) : 16000
  }
  var retrievalDeadline=Date.now()+Math.min(15000,Math.max(1,Number(opts.maxMillis)||15000))
  var search = this.agenticSearch(query, merge(opts, { maxMillis: Math.max(1, retrievalDeadline - Date.now()), __deadline: retrievalDeadline, limit: budgets.candidatePages, maxQueries:budgets.queries, maxCandidates:budgets.candidatePages }))
  if (!isObject(search) || !isArray(search.results)) return search
  var ranked = this._rankRetrievalCandidates(search.results, query)
  var graphExpansion = []
  // Graph/backlink traversal remains opt-in. Search is the deterministic first
  // pass; callers that have evidence a relationship matters can spend this
  // separate budget without making every retrieval wider or more expensive.
  if (opts.expandGraph === true && budgets.graphExpansion > 0 && ranked.length > 0) {
    var knownPaths = {}
    ranked.forEach(function(item) { knownPaths[item.candidate.path] = true })
    for (var seed = 0; seed < ranked.length && graphExpansion.length < budgets.graphExpansion && Date.now() < retrievalDeadline; seed++) {
      var related = this.related(ranked[seed].candidate.ref, { limit: budgets.graphExpansion - graphExpansion.length, __deadline: retrievalDeadline })
      var addGraphCandidate = function(path, relation) {
        if (!isString(path) || path.length === 0 || knownPaths[path] === true || graphExpansion.length >= budgets.graphExpansion) return
        knownPaths[path] = true
        var candidate = { ref: this._agenticRef(path), path: path, title: path.replace(/\.md$/i, "").replace(/[-_/]/g, " ") }
        ranked.push({ candidate: candidate, score: 0.001, components: { lexical: __, structural: 0, metadata: 0, graph: 1, recency: 0 }, originalIndex: ranked.length })
        graphExpansion.push({ path: path, relation: relation })
      }.bind(this)
      if (isArray(related.backlinks)) related.backlinks.forEach(function(item) { addGraphCandidate(item.path, "backlink") })
      if (isArray(related.cross)) related.cross.forEach(function(item) { addGraphCandidate(item.path, "cross-wiki") })
      if (isArray(related.graph)) related.graph.forEach(function(edge) {
        var from = isString(edge.from) ? edge.from.replace(/^doc:/, "") : ""
        var to = isString(edge.to) ? edge.to.replace(/^doc:/, "") : ""
        var seedPath = ranked[seed].candidate.path
        addGraphCandidate(from === seedPath ? to : from, "graph")
      })
    }
  }
  var evidence = [], citations = [], usedBytes = 0
  for (var i = 0; i < ranked.length && evidence.length < budgets.inspectedPages && usedBytes < budgets.bytes; i++) {
    if(Date.now()>=retrievalDeadline) {search.outcome="partial";search.stopReasons=(search.stopReasons || []).concat(["request-deadline-exhausted"]);break}
    var remaining = budgets.bytes - usedBytes
    var read = this.agenticRead(ranked[i].candidate.ref, merge({ maxChars: Math.min(6000, remaining), __deadline: retrievalDeadline, maxMillis: Math.max(1, retrievalDeadline - Date.now()) }, ranked[i].candidate.passage ? {charStart:ranked[i].candidate.passage.charStart,charEnd:ranked[i].candidate.passage.charEnd,revision:ranked[i].candidate.passage.revision} : {}))
    if (!isObject(read) || !isString(read.body) || read.body.length === 0) continue
    var bodyBytes = new java.lang.String(read.body).getBytes("UTF-8").length
    // maxChars is intentionally a compatibility-preserving character limit;
    // enforce the public byte budget separately for multi-byte content.
    if (bodyBytes > remaining) {
      var bodyLength = Math.max(0, Math.floor(read.body.length * remaining / bodyBytes))
      read.body = read.body.substring(0, bodyLength)
      bodyBytes = new java.lang.String(read.body).getBytes("UTF-8").length
      while (bodyBytes > remaining && read.body.length > 0) {
        read.body = read.body.substring(0, read.body.length - 1)
        bodyBytes = new java.lang.String(read.body).getBytes("UTF-8").length
      }
      read.truncated = true
    }
    if (read.body.length === 0) continue
    usedBytes += bodyBytes
    var source = read[this._sourceField] || ranked[i].candidate[this._sourceField]
    var item = { ref: read.ref, path: read.path, title: read.title, content: read.body, lineStart: read.lineStart, lineEnd: read.lineEnd, score: ranked[i].score, scoreComponents: ranked[i].components }
    if (isDef(source)) { item.citation = source; citations.push(source) }
    if (read.truncated === true) item.next = read.next
    evidence.push(item)
  }
  if (Date.now() >= retrievalDeadline) {
    search.outcome = "partial"
    search.stopReasons = search.stopReasons || []
    if (search.stopReasons.indexOf("request-deadline-exhausted") < 0) search.stopReasons.push("request-deadline-exhausted")
  }
  var out = {
    query: query,
    stages: graphExpansion.length ? ["query", "search", "expand", "inspect"] : ["query", "search", "inspect"],
    ranking: ranked.map(function(item) { return { ref: item.candidate.ref, path: item.candidate.path, title: item.candidate.title, score: item.score, scoreComponents: item.components } }),
    evidence: evidence,
    citations: citations.filter(function(value, index, all) { return all.indexOf(value) === index }),
    expansion: graphExpansion,
    budget: { limits: budgets, used: { queries: search.budget ? search.budget.used.queries : 1, candidatePages: search.budget ? search.budget.used.candidates : search.results.length, inspectedPages: evidence.length, graphExpansion: graphExpansion.length, bytes: usedBytes } }
  }
  ;["sources","outcome","stopReasons"].forEach(function(key){if(isDef(search[key]))out[key]=search[key]})
  if (search.effectiveMode) out.effectiveMode = search.effectiveMode
  if (search.truncated === true || evidence.length < ranked.length || usedBytes >= budgets.bytes) out.truncated = true
  this._agenticLog("retrieve", { query: query, candidates: ranked.length, inspected: evidence.length, bytes: usedBytes })
  return out
}

// Reorg-only guard: the main model chooses edits, but tag additions must be evidenced and bounded.
MiniAWikiManager.prototype._validateDreamTags = function(path, meta, body) {
  if (!this._config.graphTagPolicy) return
  var old = this.read(path)
  if (!old) return
  var before = isArray(old.meta.tags) ? old.meta.tags : [], after = isArray(meta.tags) ? meta.tags : []
  if (before.some(function(tag) { return after.indexOf(tag) < 0 })) throw new Error("Dream tags preserve existing tags; report removals/normalization separately")
  var added = after.filter(function(tag) {return before.indexOf(tag) < 0})
  if (!added.length) return
  if (!this._dreamTagBase) this._dreamTagBase = {}
  if (!this._dreamTagBase[path]) this._dreamTagBase[path] = before.slice()
  var base = this._dreamTagBase[path]
  if (after.filter(function(tag) {return base.indexOf(tag) < 0}).length > 5) throw new Error("Dream allows at most five new tags per page")
  var proposed = this.graph("tags", {path:path})
  if (proposed.ok === false) throw new Error(proposed.error)
  var accepted = [], self = this
  added.forEach(function(tag) {
    var suggestion = proposed.additions.filter(function(item) {return item.tag === tag})[0]
    if (!suggestion || String(body).substring(suggestion.evidence.start,suggestion.evidence.end) !== suggestion.evidence.quote) throw new Error("New dream tag requires current body evidence: " + tag)
    accepted.push(merge({path:path},suggestion))
  })
  return accepted
}

// Keep compatibility hashes at the API boundary and backend versions at the write boundary.
function __miniAWikiMutationError(code, path, details) {
  var error = new Error(code)
  error.wikiMutation = Object.assign({ ok: false, error: code, path: path }, details || {})
  return error
}

// Retain conflict details through the manager's existing result contract.
function __miniAWikiMutationResult(error) {
  return error && error.wikiMutation || { ok: false, error: __miniAErrMsg(error) }
}

// Observe the authoritative source without turning a failed read into an absent page.
MiniAWikiManager.prototype._observeMutation = function(path) {
  if (!isFunction(this._backend.observe) || !isFunction(this._backend.mutate)) {
    throw __miniAWikiMutationError("conditional-mutation-unsupported", path)
  }
  try {
    var observed = this._backend.observe(path)
    if (!isMap(observed) || observed.raw !== null && !isString(observed.raw)) throw new Error("invalid observation")
    return observed
  } catch(e) {
    if (e.wikiMutation) throw e
    throw __miniAWikiMutationError("page-read-failed", path)
  }
}

// SHA-256 Studio revisions cover the original bytes, including newline encoding.
MiniAWikiManager.prototype._mutationRevision = function(observed, algorithm) {
  if (observed.raw === null) return null
  return String(algorithm === "sha256" ? observed.digest || sha256(af.fromString2Bytes(observed.raw)) : sha1(observed.raw))
}

// Validate a caller revision against the same observation that supplies the CAS token.
MiniAWikiManager.prototype._checkMutation = function(path, opts, observe) {
  var condition = opts.condition
  if (!condition && !observe && !opts.observed) return
  var current = opts.observed || this._observeMutation(path)
  if (condition) {
    var actual = this._mutationRevision(current, condition.algorithm)
    var details = { currentRevision: actual }
    if (condition.create === true) {
      if (actual !== null) throw __miniAWikiMutationError("page-exists", path, details)
      if (condition.revision !== null) throw __miniAWikiMutationError("revision-required", path, details)
    } else {
      if (actual === null) throw __miniAWikiMutationError("page-not-found", path, details)
      if (!isString(condition.revision) || !condition.revision.length) throw __miniAWikiMutationError("revision-required", path, details)
      if (condition.revision !== actual) throw __miniAWikiMutationError("stale-revision", path, details)
    }
  }
  return current
}

// Gate all publication on the backend's acknowledgement of this exact mutation.
MiniAWikiManager.prototype._commitMutation = function(path, raw, observed, permit, capture) {
  if (!observed) {
    if (raw === null) this._backend.delete(path)
    else this._backend.write(path, raw, permit)
    return
  }
  if (observed.raw === null && raw === null) throw __miniAWikiMutationError("page-not-found", path)
  if (observed.raw !== null && isUnDef(observed.token)) throw __miniAWikiMutationError("conditional-mutation-unsupported", path)
  var receipt = this._backend.mutate(path, raw, observed, permit)
  if (!receipt) throw __miniAWikiMutationError(observed.raw === null ? "page-exists" : "stale-revision", path)
  if (capture && isMap(receipt)) capture.token = receipt.token
}

// Bootstrap and section creation share the backend's create-only primitive.
MiniAWikiManager.prototype._createMissing = function(path, raw) {
  var observed = this._observeMutation(path)
  if (observed.raw !== null) return false
  return !!this._backend.mutate(path, raw, observed)
}

// Carry committed bytes to in-process callers without changing legacy response shapes.
MiniAWikiManager.prototype._publishWrite = function(path, raw, meta, tagReasons, opts, modified) {
  var result = { ok: true, path: path }
  if (opts.capture) opts.capture.raw = raw
  if (opts.returnRevision === true) result.revision = this._mutationRevision({ raw: raw }, opts.condition && opts.condition.algorithm)
  if (modified && isDef(modified.replaced)) result.replaced = modified.replaced
  this._invalidateReadCache()
  if (opts.deferPublication === true) return result
  if (tagReasons && tagReasons.length) this._dreamTagReasons = (this._dreamTagReasons || []).concat(tagReasons)
  this._updatePageIndexes(path, raw, this.parseFrontmatter(raw))
  this._logWrite(path, meta)
  return result
}

MiniAWikiManager.prototype.write = function(path, metaOrRaw, body, options) {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError("wiki is read-only (wikiaccess=ro)") }
  if (!isString(path) || path.trim().length === 0) return { ok: false, error: "path is required" }
  if (path.trim().startsWith("@")) return { ok: false, error: "mounted wikis are read-only; cannot write to " + path.trim() }
  try {
    path = __miniAWikiNormalizePath(path, { requireMarkdown: true })
  } catch(e) {
    return __miniAWikiMutationResult(e)
  }

  var opts         = isObject(options) ? options : {}
  var doAppend     = opts.append === true
  var doInsert     = isNumber(opts.lineInsert) && opts.lineInsert > 0
  var doRangeEdit  = (isNumber(opts.lineStart) && opts.lineStart > 0) || (isNumber(opts.lineEnd) && opts.lineEnd > 0)
  var doSection    = isString(opts.section) && opts.section.trim().length > 0
  var now          = new Date().toISOString()

  var partial = doAppend || doInsert || doRangeEdit || doSection
  var observed, modified
  try {
    observed = this._checkMutation(path, opts, partial || isFunction(opts.transform))
    if (isFunction(opts.transform)) {
      if (observed.raw === null) return { ok: false, error: "page-not-found", path: path }
      modified = opts.transform(observed.raw)
      if (modified.error) return Object.assign({ ok: false, path: path }, modified)
      metaOrRaw = modified.text
    }
    if (opts.requireContent === true && (!isString(metaOrRaw) || !metaOrRaw.trim().length)) {
      return { ok: false, error: "content-required", path: path }
    }
  } catch(e) { return __miniAWikiMutationResult(e) }

  if (partial) {
    var existing = observed.raw === null ? __ : this.parseFrontmatter(observed.raw)
    if (existing) existing.raw = observed.raw
    if (!isObject(existing)) return { ok: false, error: "page not found: " + path }

    var rawLines   = existing.raw.split("\n")
    var newContent = isString(metaOrRaw) ? metaOrRaw : (isString(body) ? body : "")
    var newLines   = newContent.split("\n")
    var resultLines

    if (doAppend) {
      resultLines = rawLines.concat(newLines)
    } else if (doSection) {
      var sectionName  = opts.section.trim().toLowerCase()
      var sectionStart = -1
      var sectionLevel = 0
      for (var i = 0; i < rawLines.length; i++) {
        var sm = /^(#{1,6})\s+(.+)/.exec(rawLines[i])
        if (sm && sm[2].trim().toLowerCase().indexOf(sectionName) >= 0) {
          sectionStart = i; sectionLevel = sm[1].length; break
        }
      }
      if (sectionStart < 0) return { ok: false, error: "section not found: " + opts.section }
      var sectionEnd = rawLines.length
      for (var j = sectionStart + 1; j < rawLines.length; j++) {
        var em = /^(#{1,6})\s+/.exec(rawLines[j])
        if (em && em[1].length <= sectionLevel) { sectionEnd = j; break }
      }
      resultLines = rawLines.slice(0, sectionStart + 1).concat(newLines).concat(rawLines.slice(sectionEnd))
    } else if (doInsert) {
      var insertAt = Math.max(0, Math.min(opts.lineInsert - 1, rawLines.length))
      resultLines  = rawLines.slice(0, insertAt).concat(newLines).concat(rawLines.slice(insertAt))
    } else {
      var replStart = isNumber(opts.lineStart) && opts.lineStart > 0 ? opts.lineStart - 1 : 0
      var replEnd   = isNumber(opts.lineEnd)   && opts.lineEnd   > 0 ? opts.lineEnd        : replStart + 1
      replEnd       = Math.min(replEnd, rawLines.length)
      resultLines   = rawLines.slice(0, replStart).concat(newLines).concat(rawLines.slice(replEnd))
    }

    var fullRaw   = resultLines.join("\n")
    var reparsed  = this.parseFrontmatter(fullRaw)
    var updatedMeta = (isObject(reparsed.meta) && Object.keys(reparsed.meta).length > 0)
      ? reparsed.meta : (isObject(existing.meta) ? existing.meta : {})
    if (!updatedMeta.created && isObject(existing.meta) && existing.meta.created) updatedMeta.created = existing.meta.created
    updatedMeta.updated = now
    updatedMeta.timestamp = now
    if (!isString(updatedMeta.type) || updatedMeta.type.trim().length === 0) updatedMeta.type = "concept"

    try {
      var tagReasons = this._validateDreamTags(path, updatedMeta, reparsed.body)
      var updatedRaw = this._serializeFrontmatter(updatedMeta, reparsed.body)
      this._commitMutation(path, updatedRaw, observed, __, opts.capture)
      return this._publishWrite(path, updatedRaw, updatedMeta, tagReasons, opts, modified)
    } catch(e) {
      return __miniAWikiMutationResult(e)
    }
  }

  // Full-page write (existing behavior)
  // Raw editors explicitly opt in to byte/newline/frontmatter preservation. Keep
  // normal index, cache and provenance behavior without serializing YAML again.
  if (opts.preserveRaw === true && isString(metaOrRaw) && isUnDef(body)) {
    try {
      var rawParsed = this.parseFrontmatter(metaOrRaw)
      var tagReasons = this._validateDreamTags(path, rawParsed.meta, rawParsed.body)
      this._commitMutation(path, metaOrRaw, observed, __, opts.capture)
      return this._publishWrite(path, metaOrRaw, rawParsed.meta, tagReasons, opts, modified)
    } catch(rawError) { return __miniAWikiMutationResult(rawError) }
  }
  var meta, bodyText, parsedRaw
  if (isUnDef(body) && isString(metaOrRaw)) {
    parsedRaw = this.parseFrontmatter(metaOrRaw)
    meta      = isObject(parsedRaw.meta) ? parsedRaw.meta : {}
    bodyText  = parsedRaw.body
  } else {
    meta     = isObject(metaOrRaw) ? metaOrRaw : {}
    bodyText = isString(body) ? body : ""
  }

  var existingPage = observed ? (observed.raw === null ? __ : this.parseFrontmatter(observed.raw)) : this.read(path)
  if (!meta.created) {
    meta.created = (isObject(existingPage) && isObject(existingPage.meta) && existingPage.meta.created) ? existingPage.meta.created : now
  }
  meta.updated = now
  meta.timestamp = now
  if (!isString(meta.type) || meta.type.trim().length === 0) meta.type = "concept"

  if (!isString(meta.title) || meta.title.trim().length === 0) {
    if (isObject(existingPage) && isObject(existingPage.meta) && isString(existingPage.meta.title) && existingPage.meta.title.trim().length > 0) {
      meta.title = existingPage.meta.title.trim()
    } else {
      meta.title = path.replace(/\.md$/, "").replace(/[-_/]/g, " ")
    }
  }

  try {
    var tagReasons = this._validateDreamTags(path, meta, bodyText)
    var content = this._serializeFrontmatter(meta, bodyText)
    this._commitMutation(path, content, observed, __, opts.capture)
    return this._publishWrite(path, content, meta, tagReasons, opts, modified)
  } catch(e) {
    return __miniAWikiMutationResult(e)
  }
}

// _logWrite: internal helper — appends to log.md without triggering search reindex
MiniAWikiManager.prototype._logWrite = function(path, meta) {
  var SKIP = ["AGENTS.md", "log.md"]
  if (SKIP.indexOf(path) >= 0 || path === "index.md" || path.endsWith("/index.md")) return
  try { this.appendLog("write", isObject(meta) && isString(meta.title) ? meta.title : path, path) } catch(e) {}
}

MiniAWikiManager.prototype.delete = function(path, options) {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError("wiki is read-only (wikiaccess=ro)") }
  if (!isString(path) || path.trim().length === 0) return { ok: false, error: "path is required" }
  if (path.trim().startsWith("@")) return { ok: false, error: "mounted wikis are read-only; cannot delete " + path.trim() }
  try {
    path = __miniAWikiNormalizePath(path, { requireMarkdown: true })
  } catch(e) {
    return __miniAWikiMutationResult(e)
  }

  if (path === "AGENTS.md") return { ok: false, error: "cannot delete AGENTS.md (protected)" }
  if (path === "log.md") return { ok: false, error: "cannot delete log.md (protected)" }
  if (this._isHiddenPath(path)) return { ok: false, error: "cannot delete hidden wiki index files" }

  try {
    var opts = options || {}
    var observed = this._checkMutation(path, opts, false)
    this._commitMutation(path, null, observed)
    this._invalidateReadCache()
    if (opts.deferPublication !== true) {
      this._removePageIndexes(path)
      try { this.appendLog("delete", path, path) } catch(le) {}
    }
    return { ok: true, path: path }
  } catch(e) {
    return __miniAWikiMutationResult(e)
  }
}

// _snippetFromContent: finds the first line of an indexed document matching pattern and
// returns it as a scan-style snippet, so index-backed results are as usable as scan results.
MiniAWikiManager.prototype._snippetFromContent = function(content, pattern, contextN) {
  var empty = { line: 1, snippet: "", contextBefore: [], contextAfter: [] }
  if (!isString(content) || content.length === 0) return empty
  var lines = content.split(/\r?\n/)
  for (var i = 0; i < lines.length; i++) {
    pattern.lastIndex = 0
    var m = pattern.exec(lines[i])
    if (!m) continue
    var snippet = lines[i].substring(Math.max(0, m.index - 60), m.index + 120).trim()
    if (snippet.length === 0) snippet = lines[i].substring(0, 180).trim()
    var ctx = isNumber(contextN) && contextN > 0 ? contextN : 0
    pattern.lastIndex = 0   // never leave the shared regex advanced for the caller
    return {
      line         : i + 1,
      snippet      : snippet,
      contextBefore: ctx > 0 ? lines.slice(Math.max(0, i - ctx), i) : [],
      contextAfter : ctx > 0 ? lines.slice(i + 1, Math.min(lines.length, i + 1 + ctx)) : []
    }
  }
  // matched by the analyzer but not by the literal pattern (stemming, frontmatter, etc.)
  for (var first = 0; first < lines.length; first++) if (String(lines[first]).trim().length > 0) {
    empty.line = first + 1
    empty.snippet = String(lines[first]).substring(0, 180).trim()
    var ctx = isNumber(contextN) && contextN > 0 ? contextN : 0
    empty.contextBefore = ctx > 0 ? lines.slice(Math.max(0, first - ctx), first) : []
    empty.contextAfter = ctx > 0 ? lines.slice(first + 1, Math.min(lines.length, first + 1 + ctx)) : []
    break
  }
  return empty
}

// Keep Lucene result fields together at the adapter boundary. `score` is the
// native Lucene relevance score; graph/recentness ranking can consume it later
// without changing the Lucene index adapter or the public result shape again.
MiniAWikiManager.prototype._resultFromLuceneHit = function(hit, compact, pattern, contextN) {
  var hitPath = hit.id || (isMap(hit.payload) ? hit.payload.path : __)
  var hitTitle = isMap(hit.payload) && isString(hit.payload.title) ? hit.payload.title : (hit.id || "")
  var result
  if (compact) {
    result = { path: hitPath, title: hitTitle, description: "" }
  } else {
    // extract a real matching line out of the stored content instead of echoing the query
    var loc = this._snippetFromContent(hit.content, pattern, contextN)
    result = { path: hitPath, title: hitTitle, line: isNumber(hit.line) ? hit.line : loc.line, snippet: loc.snippet }
    if (contextN > 0) {
      result.contextBefore = loc.contextBefore
      result.contextAfter  = loc.contextAfter
    }
  }
  if (this._config.suppressSourceLinks !== true && isMap(hit.payload) && isMap(hit.payload.sourceBrowser)) result._sourceBrowser = hit.payload.sourceBrowser
  // Do not manufacture a score: only expose a finite score supplied by Lucene.
  if (isDef(hit.score) && hit.score != null && isFinite(Number(hit.score))) result.score = Number(hit.score)
  if (isNumber(hit.rankScore) && isFinite(hit.rankScore)) { result.rankScore = hit.rankScore; result.scoreComponents = clone(hit.scoreComponents || {}); result.retrievalMethod = hit.retrievalMethod; if (isNumber(hit.nativeScore)) result.nativeScore = hit.nativeScore }
  return result
}

// ── Scan-fallback read cache & budget ──────────────────────────────────────────
// Both exist for the same reason: search()'s scan-fallback path (forceScan/regex/scoped
// path, or an unavailable index) reads pages one at a time via backend.read() — cheap for
// local fs, but each call is a real network round-trip for s3/http backends, with only a
// per-request timeout (wikihttptimeout) and no cap on the total number/duration of reads.

MiniAWikiManager.prototype._ensureReadCache = function() {
  if (isObject(this._readCache)) return this._readCache
  var self = this
  var ttl = isNumber(Number(this._config.wikisearchcachettlms)) && Number(this._config.wikisearchcachettlms) > 0
    ? Number(this._config.wikisearchcachettlms) : 15000
  var maxSize = isNumber(Number(this._config.wikisearchcachemaxsize)) && Number(this._config.wikisearchcachemaxsize) > 0
    ? Number(this._config.wikisearchcachemaxsize) : 500
  // process-global $cache registry keyed by name: the identity hash is only for
  // debuggability, this._instanceNonce (set once in configure()) is what actually keeps
  // two managers from colliding on the same cache/loader closure.
  var name = "miniawikiread_" + sha1(this._getBackendIdentity()).substring(0, 8) + "_" + this._instanceNonce
  // $cache's "cache" channel type wraps the key it hands to .fn() as {key: <rawKey>} —
  // confirmed empirically (jstack-style probing, not documented), so the loader must
  // unwrap it back to a plain path.
  var c = $cache(name).ttl(ttl).maxSize(maxSize).fn(function(k) {
    return self._backend.read(isMap(k) && isString(k.key) ? k.key : k)
  }).create()
  this._readCache = c
  return c
}

// cacheEnabledFor: default the read cache on only for backends where each read is a
// real network round-trip (s3/http/es) — for fs/archive it would just add up to
// wikisearchcachettlms of staleness for pages edited outside this manager with no
// latency benefit to justify it. wikisearchcache, if explicitly set, always wins.
MiniAWikiManager.prototype._cacheEnabledFor = function() {
  // isDef/toBoolean, not === true/false: config can arrive as a CLI-supplied string
  // ("false"), same as wikisearchparallel's toBoolean() check elsewhere in this file.
  if (isDef(this._config.wikisearchcache)) return toBoolean(this._config.wikisearchcache) === true
  return this._backendType === "s3" || this._backendType === "http" || this._backendType === "es"
}

MiniAWikiManager.prototype._cachedBackendRead = function(path) {
  if (!this._cacheEnabledFor()) return this._backend.read(path)
  // .set()/.unset() on a "cache"-type channel do not reliably invalidate .get() (verified
  // empirically — neither raw nor {key:...}-wrapped forms round-trip); only destroying and
  // recreating the whole channel does, which is what write()/delete() do below instead.
  var entry = this._ensureReadCache().get(path)
  return isMap(entry) ? entry.result : entry
}

// _invalidateReadCache: the only proven-reliable way to invalidate this cache type is to
// destroy the whole channel and let the next _cachedBackendRead() call lazily recreate
// it — coarser than per-key invalidation, but write()/delete() are rare relative to
// reads, and per-key .set()/.unset() do not actually work against .get()'s cache state.
MiniAWikiManager.prototype._invalidateReadCache = function() {
  if (!isObject(this._readCache)) return
  try { this._readCache.destroy() } catch(e) {}
  this._readCache = __
}

MiniAWikiManager.prototype._scanBudgetExceeded = function(scanState) {
  return scanState.scanned >= scanState.budget || new Date().getTime() >= scanState.deadline
}

// The legacy search API returns hits on success and a retrieval-v2 status when
// the selected index is unavailable. Callers that display hits must keep the
// status reason instead of treating the status map as an array.
function __miniAWikiSearchHits(result) {
  if (!result || !result.ok || !isArray(result.results) || result.outcome === "partial" && (!result.results.length || (result.sources || []).some(function(source){return source.status === "unavailable"}))) return result
  var hits=result.results
  ;["sources","outcome","budget","stopReasons","truncated","effectiveMode"].forEach(function(key){if(isDef(result[key]))hits[key]=result[key]})
  return hits
}

// Keep the source name and incompatible analysis fields in console errors.
function __miniAWikiRequireSearchHits(result) {
  if (isArray(result)) return result
  var reasons = []
  var mismatches = []
  if (isMap(result)) {
    if (isString(result.error) && result.error.length > 0) reasons.push(result.error)
    ;(isArray(result.sources) ? result.sources : []).forEach(function(source) {
      if (!isMap(source)) return
      if (isString(source.reason) && source.reason.length > 0 && reasons.indexOf(source.reason) < 0) reasons.push(source.reason)
      if (source.reason === "incompatible-generation" && isMap(source.analysis) &&
          isArray(source.analysis.differingFields) && source.analysis.differingFields.length > 0) {
        mismatches.push((source.wiki || "primary") + " differs in " + source.analysis.differingFields.join(", "))
      }
    })
    ;(isArray(result.stopReasons) ? result.stopReasons : []).forEach(function(reason) {
      if (isString(reason) && reason.length > 0 && reasons.indexOf(reason) < 0) reasons.push(reason)
    })
    if (reasons.length === 0 && isString(result.outcome) && result.outcome.length > 0) reasons.push(result.outcome)
  }
  var message = "wiki-search-unavailable"
  if (reasons.length > 0) message += ": " + reasons.join(", ")
  if (mismatches.length > 0) message += " (" + mismatches.join(" / ") + ")"
  throw new Error(message)
}

MiniAWikiManager.prototype.search = function(query, options) {
  if (options && isString(options.path) && options.path.indexOf("@") === 0) return this.searchSelected(query,options)
  if (options && options.__wikiNoMounts === true) options = merge(options, { wiki: "primary" })
  var retrievalEngine = this._retrievalEngineFor(options)
  if (retrievalEngine && !(options && (options.forceScan || options.regex || options.caseSensitive || options.searchIn === "body" || options.path))) { var searchV2 = retrievalEngine.search(query, options); return __miniAWikiSearchHits(searchV2) }
  // Preserve the original V1 fan-out and graph hints for an entirely legacy
  // default scope. The selected adapter is needed for explicit or mixed scopes.
  var selectedAdapter = this._catalog || this._retrievalV2 || this._legacyRetrievalV2 &&
    (options && isDef(options.wiki) || (this._mounts || []).some(function(mount) { return !!mount.manager._retrievalV2 }))
  if (selectedAdapter && !(options && options.__wikiNoMounts === true)) return this.searchSelected(query, options)
  if (options && isDef(options.applicability)) return { ok: false, error: "applicability-requires-v2" }
  if (this._retrievalV2) {
    var scanPin
    try {scanPin=this._retrievalV2.acquire()}
    catch(e) {return {ok:false,outcome:"partial",error:__miniAErrMsg(e),sources:[{wiki:"primary",status:"unavailable",reason:__miniAErrMsg(e)}]}}
    finally {if(scanPin)this._retrievalV2.release(scanPin)}
  }
  if (!isString(query) || query.trim().length === 0) return []
  this._maybeRefreshArtifactBundle()
  var opts       = isObject(options) ? options : {}
  var limit      = isNumber(opts.limit)        && opts.limit        > 0 ? opts.limit        : 20
  var contextN   = isNumber(opts.contextLines) && opts.contextLines > 0 ? Math.min(opts.contextLines, 10) : 0
  // compact=true by default: returns [{path,title,description}] per page (no per-line snippets)
  // compact=false (or contextLines>0): returns full per-line results with snippets
  var compact    = opts.compact !== false && contextN === 0
  var caseSens   = opts.caseSensitive === true
  var forceScan  = opts.forceScan === true
  var searchIn   = isString(opts.searchIn) && opts.searchIn.toLowerCase() === "body" ? "body" : "all"
  var scopedPath = ""
  if (isString(opts.path) && opts.path.trim().length > 0) {
    try { scopedPath = __miniAWikiNormalizePath(opts.path, { requireMarkdown: true }) } catch(e) { return [] }
  }

  var q = query.trim()
  var pattern
  try {
    var re = opts.regex === true ? q : q.replace(/([.*+?^${}()|[\]\\])/g, "\\$1")
    pattern = new RegExp(re, caseSens ? "g" : "gi")
  } catch(e) {
    this._logFn("warn", "Invalid regex '" + q + "', falling back to literal: " + e)
    pattern = new RegExp(q.replace(/([.*+?^${}()|[\]\\])/g, "\\$1"), caseSens ? "g" : "gi")
  }

  var self = this
  var pages = []
  if (scopedPath.length > 0) {
    pages = [scopedPath]
  }
  var results = []

  // Shared count+time budget for the scan-fallback path, propagated through mount
  // fan-out (not reset per mount) via opts.__scanState. Constructed unconditionally,
  // before the Lucene branch, because a mount can fall back to scanning even when the
  // root call hit its own index — the shared budget must be live in both branches.
  var scanState = isObject(opts.__scanState) && isNumber(opts.__scanState.budget) && isNumber(opts.__scanState.deadline)
    ? opts.__scanState
    : {
        scanned: 0,
        budget: isNumber(Number(this._config.wikisearchscanbudget)) && Number(this._config.wikisearchscanbudget) > 0
          ? Number(this._config.wikisearchscanbudget) : 1000,
        deadline: new Date().getTime() + (isNumber(Number(this._config.wikisearchscanmaxms)) && Number(this._config.wikisearchscanmaxms) > 0
          ? Number(this._config.wikisearchscanmaxms) : 15000),
        truncated: false
      }

  var searchIdx = this._retrievalV2 ? null : this._ensureSearchIndex()
  var useIndex  = searchIdx && searchIdx.available() && (searchIdx.writable || searchIdx.exists())
  if (!this._retrievalV2 && !forceScan && !opts.regex && !caseSens && searchIn !== "body" && scopedPath.length === 0 && useIndex) {
    try {
      var luceneQuery = q.replace(/(&&|\|\||[+\-!(){}\[\]^"~*?:\\/])/g, "\\$1")
      this._recordUsage("index", "legacy_queries")
      var luceneHits = searchIdx.query(luceneQuery, limit)
      // A completed indexed query is authoritative even when it has no hits.
      // Only unavailable/failed queries enter the explicit fallback below.
      if (isArray(luceneHits) && luceneHits.length === 0) {
        var emptyHits = opts.__wikiNoMounts === true ? [] : this._searchMounts(query, opts, compact, limit, scanState)
        this._decorateEntries(emptyHits)
        this._applyInlineSource(emptyHits, "description")
        if (isFunction(this.knowledgeRecordTelemetry)) this.knowledgeRecordTelemetry(query, emptyHits, toBoolean(this._config.wikitelemetry) === true)
        if (scanState.truncated) { emptyHits.truncated = true; emptyHits.scanned = scanState.scanned; emptyHits.scanBudget = scanState.budget }
        return emptyHits
      }
      if (isArray(luceneHits) && luceneHits.length > 0) {
        var self = this
        var validHits = luceneHits.map(function(h) {
          return self._resultFromLuceneHit(h, compact, pattern, contextN)
        }).map(function(r) {
          if (!compact) return r
          var hitMeta = self._metaFor(r.path)
          r.description = isMap(hitMeta) && isString(hitMeta.description) ? hitMeta.description : ""
          return r
        }).filter(function(r) { return isString(r.path) && r.path.length > 0 && !self._isSearchExcludedPath(r.path) })
        if (validHits.length > 0) {
          // Fan out to mounts after primary results
          var mountResults = opts.__wikiNoMounts === true ? [] : this._searchMounts(query, opts, compact, limit - validHits.length, scanState)
          var luceneOut = this._withGraphHints(validHits.concat(mountResults), opts)
          if (scanState.truncated === true) { luceneOut.truncated = true; luceneOut.scanned = scanState.scanned; luceneOut.scanBudget = scanState.budget }
          // Decorated before knowledgeRank (not after): knowledgeRank's own re-ranked
          // array is built via merge(hit, {score}) per entry, which preserves
          // whatever keys are already on hit -- so decorating here still survives.
          this._decorateEntries(luceneOut)
          this._applyInlineSource(luceneOut, "description")
          if (isFunction(this.knowledgeRank)) luceneOut = this.knowledgeRank(query, luceneOut, opts.debug === true)
          if (isFunction(this.knowledgeRecordTelemetry)) this.knowledgeRecordTelemetry(query, luceneOut, toBoolean(this._config.wikitelemetry) === true)
          var taggedLuceneOut = luceneOut.map(function(hit) {
            if (!isString(hit.wiki)) hit.wiki = isString(hit.mount) ? hit.mount : "primary"
            return hit
          })
          if (luceneOut.truncated === true) { taggedLuceneOut.truncated = true; taggedLuceneOut.scanned = luceneOut.scanned; taggedLuceneOut.scanBudget = luceneOut.scanBudget }
          return taggedLuceneOut
        }
      }
    } catch(le) {
      this._logFn("warn", "Lucene search fallback to scan: " + __miniAErrMsg(le))
    }
  }

  this._recordUsage("index", "scan_searches")
  pages = pages.length > 0 ? pages : this.list("")
  pages = pages.filter(function(p) { return !self._isSearchExcludedPath(p) })

  var seenPaths = {}  // for compact dedup

  if (toBoolean(this._config.wikisearchparallel) === true) {
    // PARALLEL SCAN CAVEAT (wikisearchparallel, default false): this pForEach call submits
    // work to the shared ForkJoinPool (__getThreadPool(), non-virtual) — the same pool an
    // earlier pForEach-based read path used before it was reverted to serial reads after a
    // deadlock reproduced only on the SECOND consecutive full `ojob tests/wiki.yaml` run in
    // the same JVM (see the comment above _readAllPageDocs, ~line 797). That incident's root
    // cause was never conclusively isolated: a jstack capture showed a stuck worker from an
    // earlier pForEach batch starving a later listFilesRecursive call — but listFilesRecursive
    // actually runs on a SEPARATE virtual-thread executor ($doV / __getThreadPool(true)), not
    // the pool pForEach uses, so the literal "same pool" explanation does not cleanly match the
    // runtime. A companion fix is proposed upstream (see openaf/PFOREACH_PLAN.md: pForEach's
    // completion wait is currently unbounded in two places, and cancellation on timeout is
    // best-effort). Until that lands, treat this as an unconfirmed-root-cause, empirically
    // reproducible failure class — NOT something this design "fixes" or "avoids." This is why
    // wikisearchparallel defaults to false, and why any locking here uses only bounded
    // tryLock()/atomic primitives, never a blocking lock. Before flipping the default, or
    // trusting this path in a long-lived process, run the full test suite twice in one JVM
    // (see tests/wiki.yaml verification notes) and inspect a jstack after the second run.
    var scanCounter   = $atomic(0)   // pages read, for the budget
    var hitsCounter   = $atomic(0)   // results contributed, for early stop near `limit`
    var localBudget   = scanState.budget - scanState.scanned
    var localDeadline = scanState.deadline
    // workers only ever read scanState.budget/deadline (captured above as immutable
    // locals) and never write to scanState itself — only this single-threaded merge
    // phase, after pForEach returns, updates scanState.scanned/.truncated
    var perPageResults = pForEach(pages, function(p) {
      if (scanCounter.get() >= localBudget || new Date().getTime() >= localDeadline) return __
      if (hitsCounter.get() >= limit) return __
      scanCounter.inc()
      var raw = self._cachedBackendRead(p)
      if (!isString(raw)) return __
      var parsed = self.parseFrontmatter(raw)
      // per-worker RegExp clone: pattern.lastIndex is stateful and racy if shared, and
      // pattern.flags is unreliable under Rhino, so rebuild explicitly from caseSens
      var localPattern = new RegExp(pattern.source, caseSens ? "g" : "gi")
      var hit = self._scanPageForMatches(p, raw, parsed, localPattern, searchIn, compact, contextN)
      if (!hit) return __
      if (compact) { hitsCounter.inc(); return { path: p, raw: raw, parsed: parsed, hit: hit } }
      hitsCounter.getAdd(hit.length)
      return { path: p, hit: hit, parsed: parsed }
    }, function(perr) { self._logFn("warn", "Parallel wiki scan read failed: " + __miniAErrMsg(perr)) }, false)

    // single-threaded merge, preserves original page order — no lock needed here since
    // nothing else runs concurrently with this loop
    for (var pi = 0; pi < perPageResults.length && results.length < limit; pi++) {
      var pr = perPageResults[pi]
      if (!pr) continue
      if (compact) {
        if (!seenPaths[pr.path]) {
          seenPaths[pr.path] = true
          var cm = this._metaFor(pr.path, pr.raw, pr.parsed)
          results.push({ path: pr.path, title: pr.hit.title, description: isMap(cm) && isString(cm.description) ? cm.description : "", _sourceBrowser: pr.parsed.meta.source_browser })
        }
      } else {
        for (var sj = 0; sj < pr.hit.length && results.length < limit; sj++) results.push(merge(pr.hit[sj], { _sourceBrowser: pr.parsed.meta.source_browser }))
      }
    }
    scanState.scanned += scanCounter.get()
    if (scanCounter.get() >= localBudget || new Date().getTime() >= localDeadline) scanState.truncated = true
  } else {
    for (var i = 0; i < pages.length && results.length < limit; i++) {
      if (this._scanBudgetExceeded(scanState)) { scanState.truncated = true; break }
      scanState.scanned++
      var raw = this._cachedBackendRead(pages[i])
      if (!isString(raw)) continue
      var parsed = this.parseFrontmatter(raw)
      var hit = this._scanPageForMatches(pages[i], raw, parsed, pattern, searchIn, compact, contextN)
      if (!hit) continue

      if (compact) {
        if (!seenPaths[pages[i]]) {
          seenPaths[pages[i]] = true
          var cachedMeta = this._metaFor(pages[i], raw, parsed)
          results.push({
            path: pages[i],
            title: hit.title,
            description: isMap(cachedMeta) && isString(cachedMeta.description) ? cachedMeta.description : "",
            _sourceBrowser: parsed.meta.source_browser
          })
        }
      } else {
        for (var si = 0; si < hit.length && results.length < limit; si++) results.push(merge(hit[si], { _sourceBrowser: parsed.meta.source_browser }))
      }
    }
  }

  var mountResults = opts.__wikiNoMounts === true ? [] : this._searchMounts(query, opts, compact, limit - results.length, scanState)
  var out = this._withGraphHints(results.concat(mountResults), opts)
  if (scanState.truncated === true) { out.truncated = true; out.scanned = scanState.scanned; out.scanBudget = scanState.budget }
  this._decorateEntries(out)
  this._applyInlineSource(out, "description")
  if (isFunction(this.knowledgeRank)) out = this.knowledgeRank(query, out, opts.debug === true)
  if (isFunction(this.knowledgeRecordTelemetry)) this.knowledgeRecordTelemetry(query, out, toBoolean(this._config.wikitelemetry) === true)
  var taggedOut = out.map(function(hit) {
    if (!isString(hit.wiki)) hit.wiki = isString(hit.mount) ? hit.mount : "primary"
    return hit
  })
  if (out.truncated === true) { taggedOut.truncated = true; taggedOut.scanned = out.scanned; taggedOut.scanBudget = out.scanBudget }
  return taggedOut
}

// _scanPageForMatches: shared per-page match logic used by both the sequential and
// (wikisearchparallel) parallel scan paths — kept in exactly one place so they can't
// silently diverge (see testSearchParallelMatchesSequentialResults). Returns, for
// compact mode, {path,title} on the first matching line (or __ if none); for non-compact
// mode, the full array of per-line snippet results (or __ if none). Non-compact mode
// intentionally scans every matching line in the page rather than stopping at the
// caller's overall `limit` mid-page — the caller truncates on push — trading a little
// wasted scanning on the last matched page for one shared implementation.
MiniAWikiManager.prototype._scanPageForMatches = function(path, raw, parsed, localPattern, searchIn, compact, contextN) {
  if (this._retrievalV2) {
    var descriptor=this.open(path)
    if (!descriptor || descriptor.error || descriptor.revision!==sha1(raw) || !this._retrievalV2._constraints({metadata:descriptor.frontmatter},{})) return __
  }
  var title = isString(parsed.meta.title) ? parsed.meta.title : path
  var lines = raw.split("\n")
  var bodyStartLine = 0
  if (searchIn === "body" && raw.startsWith("---\n")) {
    var fmEnd = raw.indexOf("\n---\n", 4)
    if (fmEnd >= 0) bodyStartLine = raw.substring(0, fmEnd + 5).split("\n").length - 1
  }
  if (compact) {
    for (var li = bodyStartLine; li < lines.length; li++) {
      localPattern.lastIndex = 0
      if (localPattern.exec(lines[li])) return { path: path, title: title }
    }
    return __
  }
  var snippetResults = []
  for (var lj = bodyStartLine; lj < lines.length; lj++) {
    localPattern.lastIndex = 0
    var m = localPattern.exec(lines[lj])
    if (!m) continue
    var matchIdx = m.index
    var snippet  = lines[lj].substring(Math.max(0, matchIdx - 60), matchIdx + 120).replace(/\n/g, " ").trim()
    if (snippet.length === 0) snippet = lines[lj].substring(0, 180).trim()
    var result = { path: path, title: title, line: lj + 1, snippet: snippet }
    if (contextN > 0) {
      result.contextBefore = lines.slice(Math.max(0, lj - contextN), lj)
      result.contextAfter  = lines.slice(lj + 1, Math.min(lines.length, lj + 1 + contextN))
    }
    snippetResults.push(result)
  }
  return snippetResults.length > 0 ? snippetResults : __
}

// _searchMounts: fan search out to all mounts, prefix paths with @name/. The scanState
// budget is shared across the whole fan-out, not reset per mount.
MiniAWikiManager.prototype._searchMounts = function(query, opts, compact, remaining, scanState) {
  if (remaining <= 0) return []
  var mounts = isArray(this._mounts) ? this._mounts : []
  if (mounts.length === 0) return []
  if (isObject(scanState) && this._scanBudgetExceeded(scanState)) { scanState.truncated = true; return [] }
  var combined = []
  var mountOpts = merge({}, opts)
  mountOpts.limit = remaining
  // assigned AFTER merge(), not folded into it — relying on merge()'s recursive clone to
  // pass this object through by reference for this shape is unverified and fragile
  mountOpts.__scanState = scanState
  for (var mi = 0; mi < mounts.length && combined.length < remaining; mi++) {
    if (isObject(scanState) && this._scanBudgetExceeded(scanState)) { scanState.truncated = true; break }
    var m = mounts[mi]
    try {
      var hits = m.manager.search(query, mountOpts)
      hits.forEach(function(h) {
        var prefixed = merge({}, h)
        prefixed.path = "@" + m.name + "/" + h.path
        prefixed.mount = m.name
        prefixed.wiki = m.name
        combined.push(prefixed)
      })
    } catch(e) {
      this._logFn("warn", "Mount search failed for @" + m.name + ": " + __miniAErrMsg(e))
    }
  }
  return combined
}

// Navigation results must retain the mount namespace so their paths can be
// passed straight back to read/open/tree/browse on the parent manager.
MiniAWikiManager.prototype._qualifyMountedNavigation = function(result, name) {
  var out = clone(result), prefix = "@" + name + "/"
  var qualify = function(path) { return isString(path) && !path.startsWith("@") ? prefix + path : path }
  var visit = function(node) {
    if (!isObject(node)) return
    if (isString(node.path)) node.path = qualify(node.path)
    if (isString(node.prefix)) node.prefix = qualify(node.prefix)
    if (isObject(node.index)) visit(node.index)
    if (isObject(node.nearest_index)) visit(node.nearest_index)
    ;["pages", "sections", "direct_pages", "child_sections"].forEach(function(key) {
      if (isArray(node[key])) node[key].forEach(visit)
    })
    if (isArray(node.suggested_next_reads)) node.suggested_next_reads = node.suggested_next_reads.map(qualify)
  }
  visit(out)
  return out
}

MiniAWikiManager.prototype.tree = function(prefix, depth) {
  prefix = this._agenticPath(prefix)
  var mountPrefix = isString(prefix) ? prefix.trim() : ""
  if (mountPrefix.startsWith("@")) {
    var mountResult = this._resolveMountPath(mountPrefix)
    if (mountResult && mountResult.mount) return this._qualifyMountedNavigation(mountResult.mount.manager.tree(mountResult.localPath, depth), mountResult.name)
    return { path: mountPrefix, error: "mount not found: " + (mountResult ? mountResult.name : mountPrefix), pages: [], sections: [] }
  }
  var sectionPrefix = ""
  try { sectionPrefix = this._normalizeSectionPath(prefix) } catch(e) { sectionPrefix = "" }
  var maxDepth = isNumber(depth) && depth >= 0 ? depth : 3
  var pages = this.list(sectionPrefix).filter(function(p) { return isString(p) && p.endsWith(".md") })
  var self = this
  var nodeBudget = isNumber(this._config.wikitreebudget) && this._config.wikitreebudget > 0 ? this._config.wikitreebudget : 5000
  var nodeCount = 0
  var truncated = false

  var buildNode = function(dir, level) {
    if (nodeCount >= nodeBudget) {
      truncated = true
      return { path: dir, name: dir.length === 0 ? "" : dir.replace(/\/$/, "").replace(/.*\//, ""), index: { path: dir + "index.md", exists: self._backend.exists(dir + "index.md") }, page_count: 0, direct_page_count: 0, child_section_count: 0, pages: [], sections: [], truncated: true }
    }
    nodeCount++
    var indexPath = dir + "index.md"
    var directPages = []
    var childMap = {}
    var totalPages = 0

    pages.forEach(function(p) {
      if (p.indexOf(dir) !== 0) return
      var rest = p.substring(dir.length)
      if (rest.length === 0) return
      totalPages++
      if (rest.indexOf("/") < 0) {
        if (rest !== "index.md") directPages.push({
          path: p,
          title: self._pageTitle(p)
        })
      } else {
        var childName = rest.substring(0, rest.indexOf("/"))
        childMap[childName] = dir + childName + "/"
      }
    })

    directPages.sort(function(a, b) { return a.path.localeCompare(b.path) })
    var childNames = Object.keys(childMap).sort()
    var sections = []
    if (level < maxDepth) {
      childNames.forEach(function(name) { sections.push(buildNode(childMap[name], level + 1)) })
    } else {
      childNames.forEach(function(name) {
        var childDir = childMap[name]
        var childIndex = childDir + "index.md"
        var count = 0
        pages.forEach(function(p) { if (p.indexOf(childDir) === 0) count++ })
        sections.push({
          path: childDir,
          name: name,
          index: { path: childIndex, exists: self._backend.exists(childIndex) },
          page_count: count,
          direct_page_count: 0,
          child_section_count: 0,
          pages: [],
          sections: []
        })
      })
    }

    var idx = { path: indexPath, exists: self._backend.exists(indexPath) }
    if (idx.exists) {
      var idxPage = self.read(indexPath)
      if (isObject(idxPage) && isObject(idxPage.meta)) {
        idx.title = isString(idxPage.meta.title) ? idxPage.meta.title : indexPath
        idx.updated = idxPage.meta.updated
      }
    }

    return {
      path: dir,
      name: dir.length === 0 ? "" : dir.replace(/\/$/, "").replace(/.*\//, ""),
      index: idx,
      page_count: totalPages,
      direct_page_count: directPages.length,
      child_section_count: childNames.length,
      pages: directPages,
      sections: sections
    }
  }

  var root = buildNode(sectionPrefix, 0)
  root.prefix = sectionPrefix
  root.depth = maxDepth
  root.truncated = truncated
  return root
}

MiniAWikiManager.prototype.browse = function(path) {
  path = this._agenticPath(path)
  // Mount routing: @name/... browse
  var trimmedPath = isString(path) ? path.trim() : ""
  if (trimmedPath.startsWith("@")) {
    var mres = this._resolveMountPath(trimmedPath)
    if (mres && mres.mount) return this._qualifyMountedNavigation(mres.mount.manager.browse(mres.localPath), mres.name)
    return { path: trimmedPath, error: "mount not found: " + (mres ? mres.name : trimmedPath) }
  }

  var section = ""
  try { section = this._normalizeSectionPath(path) } catch(e) { section = "" }
  var nearest = section
  while (nearest.length > 0 && !this._backend.exists(nearest + "index.md")) {
    nearest = nearest.replace(/\/$/, "")
    nearest = nearest.indexOf("/") >= 0 ? nearest.substring(0, nearest.lastIndexOf("/") + 1) : ""
  }
  if (nearest.length === 0 && this._backend.exists("index.md")) nearest = ""
  var node = this.tree(section, 1)
  var indexPath = nearest + "index.md"
  var suggested = []
  if (this._backend.exists(indexPath)) suggested.push(indexPath)
  node.pages.slice(0, 5).forEach(function(p) { suggested.push(p.path) })
  node.sections.slice(0, 5).forEach(function(s) {
    if (isObject(s.index) && s.index.exists) suggested.push(s.index.path)
  })

  // Append mounts as virtual sections at the root
  var mountSections = []
  if (section === "") {
    var mounts = isArray(this._mounts) ? this._mounts : []
    mounts.forEach(function(m) {
      var count = 0; try { count = m.manager._safeListPages("").length } catch(e) {}
      mountSections.push({ path: "@" + m.name + "/", name: "@" + m.name, mount: true, page_count: count,
        index: { path: "@" + m.name + "/index.md", exists: m.manager._backend.exists("index.md") } })
    })
  }

  return {
    path: section,
    nearest_index: {
      path: indexPath,
      exists: this._backend.exists(indexPath),
      title: this._backend.exists(indexPath) ? this._pageTitle(indexPath) : __
    },
    child_sections: node.sections.map(function(s) {
      return { path: s.path, name: s.name, index: s.index, page_count: s.page_count }
    }).concat(mountSections),
    direct_pages: node.pages,
    suggested_next_reads: suggested
  }
}

MiniAWikiManager.prototype.backlinks = function(path, options) {
  options = __miniAWikiDeadlineOptions(options)
  if (isNumber(options.__deadline) && options.maxMillis <= 0) return { target: path, count: 0, backlinks: [] }
  this._refreshRetrievalMode()
  if (this._retrievalV2) return this._retrievalV2.backlinks(path, options)
  var target
  try { target = __miniAWikiNormalizePath(path, { requireMarkdown: true }) } catch(e) { return { target: path, count: 0, backlinks: [] } }
  var self = this
  var results = []
  this.list("").forEach(function(p) {
    var remaining = __miniAWikiDeadlineOptions(options)
    if (isNumber(remaining.__deadline) && remaining.maxMillis <= 0) return
    var raw = self._backend.read(p, remaining)
    if (!isString(raw)) return
    var parsed = self.parseFrontmatter(raw)
    var entries = self._extractLinkEntries(parsed.body)
    var matches = []
    entries.forEach(function(entry) {
      var resolved = entry.type === "wiki" ? entry.raw : self.resolveLink(p, entry.raw)
      if (resolved === target) matches.push({ target: entry.raw, resolved: resolved })
    })
    if (matches.length > 0) {
      results.push({
        path: p,
        title: isString(parsed.meta.title) ? parsed.meta.title : p,
        links: matches
      })
    }
  })
  return { target: target, count: results.length, backlinks: results }
}

MiniAWikiManager.prototype._rewriteLinksForMove = function(raw, sourcePage, fromPath, toPath, rebaseOnly) {
  if (!isString(raw)) return raw
  var self = this
  var body = raw
  body = body.replace(/\[([^\]]*)\]\(([^)]+\.md([^)]*)?)\)/g, function(full, label, target) {
    var parts = target.split("#")
    var cleanTarget = parts[0].trim()
    var anchor = parts.length > 1 ? "#" + parts.slice(1).join("#") : ""
    if (/^https?:\/\//i.test(cleanTarget) || cleanTarget.startsWith("/")) return full
    var resolved = self.resolveLink(sourcePage, cleanTarget)
    if (!isString(resolved)) return full
    if (resolved === fromPath) resolved = toPath
    else if (rebaseOnly !== true) return full
    return "[" + label + "](" + self._relativePath(rebaseOnly === true ? toPath : sourcePage, resolved) + anchor + ")"
  })
  body = body.replace(/\[\[([^\]]+)\]\]/g, function(full, label) {
    var target = self._wikiLinkTarget(label)
    if (target !== fromPath) return full
    var pipe = String(label).indexOf("|")
    var text = pipe >= 0 ? String(label).substring(pipe + 1).trim() : label
    return "[" + text + "](" + self._relativePath(rebaseOnly === true ? toPath : sourcePage, toPath) + ")"
  })
  return body
}

MiniAWikiManager.prototype.move = function(from, to, options) {
  if (this._catalog || this._access !== "rw") return this._movePages(from, to, options)
  if (!global.__miniAWikiKnowledge) loadLib(__miniAPath("js/wiki/mini-a-wiki-knowledge.js"))
  global.__miniAWikiKnowledge.install(this)
  if (this.knowledgeMovePending()) {
    try {
      var capture = {}
      var recovered = this.knowledgeRecoverMove(capture)
      if (recovered.ok !== true) return recovered
      if (recovered.from === from && recovered.to === to) {
        if (options && options.capture) options.capture.raw = capture.raw
        if (options && options.returnRevision === true && isString(capture.raw)) {
          recovered.revision = this._mutationRevision(capture, options.condition && options.condition.algorithm)
        }
        return recovered
      }
    } catch(e) { return Object.assign(__miniAWikiMutationResult(e), { recovery_pending: this.knowledgeMovePending() }) }
  }
  if (!this._retrievalV2 || this._access !== "rw" || !io.fileExists(this._retrievalV2.root + "/current.json")) return this._movePages(from, to, options)
  if (isMap(this._servingBatchChanges)) return { ok: false, error: "move-during-journal-not-supported" }
  var fromPath, toPath, snapshot, priorOrigins = this._servingMoveOrigins, priorBatch = this._servingBatchChanges, priorSnapshot = this._servingMoveSnapshot
  try {
    fromPath = __miniAWikiNormalizePath(from, {requireMarkdown:true})
    toPath = __miniAWikiNormalizePath(to, {requireMarkdown:true})
    snapshot = this._retrievalV2.acquire(); this._servingMoveSnapshot = snapshot
    this._servingBatchChanges = {}; this._servingMoveOrigins = {}
    this._servingMoveOrigins[toPath] = fromPath
    var result = this._movePages(from, to, options)
    this._retrievalV2.release(snapshot); snapshot = null; this._servingMoveSnapshot = __
    var changes = Object.keys(this._servingBatchChanges)
    if (changes.length) {
      this._lastServingUpdate = this._retrievalV2.build(changes)
      result.servingPublication = this._lastServingUpdate
      if (!this._lastServingUpdate.ok) { result.ok = false; result.error = "move-serving-publication-failed: " + this._lastServingUpdate.error }
    }
    if (result.ok && this.knowledgeMovePending()) {
      this._knowledgeFinishMove()
      result.recovery_pending = false
    }
    return result
  } catch(e) { return {ok:false,error:__miniAErrMsg(e),recovery_pending:this.knowledgeMovePending()} }
  finally {
    this._servingMoveOrigins = priorOrigins; this._servingBatchChanges = priorBatch; this._servingMoveSnapshot = priorSnapshot
    if(snapshot)this._retrievalV2.release(snapshot)
  }
}

MiniAWikiManager.prototype._movePages = function(from, to, options) {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError("wiki is read-only (wikiaccess=ro)") }
  if (isString(from) && from.trim().startsWith("@")) return { ok: false, error: "mounted wikis are read-only; cannot move " + from.trim() }
  if (isString(to)   && to.trim().startsWith("@"))   return { ok: false, error: "mounted wikis are read-only; cannot move to " + to.trim() }
  var opts = isObject(options) ? options : {}
  var fromPath, toPath
  try {
    fromPath = __miniAWikiNormalizePath(from, { requireMarkdown: true })
    toPath = __miniAWikiNormalizePath(to, { requireMarkdown: true })
  } catch(e) {
    return { ok: false, error: __miniAErrMsg(e) }
  }
  if (fromPath === "AGENTS.md" || toPath === "AGENTS.md") return { ok: false, error: "cannot move AGENTS.md (protected)" }
  if (fromPath === "log.md"    || toPath === "log.md")    return { ok: false, error: "cannot move log.md (protected)" }
  if (this._isHiddenPath(fromPath) || this._isHiddenPath(toPath)) return { ok: false, error: "cannot move hidden wiki index files" }
  if (!global.__miniAWikiKnowledge) loadLib(__miniAPath("js/wiki/mini-a-wiki-knowledge.js"))
  global.__miniAWikiKnowledge.install(this)
  try {
    var moved = this.knowledgeMove(fromPath, toPath, opts)
    if (moved.ok && this._dreamTagBase && this._dreamTagBase[fromPath]) {
      this._dreamTagBase[toPath] = this._dreamTagBase[fromPath]; delete this._dreamTagBase[fromPath]
    }
    return moved
  }
  catch(e) {
    var failed = __miniAWikiMutationResult(e)
    if (failed.error === "page-exists" && failed.path === toPath && opts.targetConflict) failed.error = opts.targetConflict
    return Object.assign(failed, { recovery_pending: this.knowledgeMovePending() })
  }

}

// ── Lint ──────────────────────────────────────────────────────────────────────

MiniAWikiManager.prototype.lint = function(memoryManager, options) {
  var opts      = isObject(options) ? options : {}
  var staleDays = isNumber(opts.staleDays) ? opts.staleDays : 90
  var LINT_SKIP = ["AGENTS.md", "log.md"]
  var pages     = this.list("").filter(p => LINT_SKIP.indexOf(p) < 0) // skip policy/journal docs
  var issues    = []
  var pageData  = {}   // path -> { meta, body, linkEntries }
  var incomingCount = {}

  pages.forEach(function(p) { incomingCount[p] = 0 })

  // Pass 1: parse all pages and collect link entries
  var self = this
  pages.forEach(function(p) {
    var raw = self._backend.read(p)
    if (!isString(raw)) return
    var parsed = self.parseFrontmatter(raw)
    var linkEntries = self._extractLinkEntries(parsed.body)
    pageData[p] = { meta: parsed.meta, body: parsed.body, linkEntries: linkEntries }
  })

  // Pass 2: run checks
  var nowMs = Date.now()
  pages.forEach(function(p) {
    var pd = pageData[p]
    if (!pd) return

    // Check 1: Broken internal links
    // md links are page-relative; wiki-style links are always root-relative; @name/... are cross-wiki
    // linkedTargetsFromThisPage: incomingCount counts distinct source pages linking to a target,
    // not raw link occurrences — a page linking to the same target via both [text](t.md) and
    // [[t.md]] (now two separate linkEntries, see _extractLinkEntries) must still only count once.
    var linkedTargetsFromThisPage = {}
    pd.linkEntries.forEach(function(entry) {
      var bits = String(entry.raw).split("#"), linkPath = bits.shift(), anchor = bits.join("#")
      var resolved = linkPath.length === 0 ? p : (entry.type === "wiki" ? linkPath : self.resolveLink(p, linkPath))
      var nonCanonical = false
      if (resolved === null && linkPath.length > 0 && entry.type === "md") {
        var withMd = self.resolveLink(p, linkPath + ".md")
        var withIndex = self.resolveLink(p, linkPath.replace(/\/$/, "") + "/index.md")
        if (isString(withMd) && self._backend.exists(withMd)) { resolved = withMd; nonCanonical = true }
        else if (isString(withIndex) && self._backend.exists(withIndex)) { resolved = withIndex; nonCanonical = true }
        else resolved = withMd
      }
      if (resolved === null) return  // external URL, absolute path, or escapes root — not wiki-internal
      if (nonCanonical) {
        issues.push({ severity: "error", type: "broken_link", page: p, target: entry.raw, resolved: resolved, detail: "non-canonical internal path", linkType: entry.type })
        return
      }
      // Cross-wiki mount link
      if (isString(resolved) && resolved.startsWith("@")) {
        var mres = self._resolveMountPath(resolved.endsWith(".md") ? resolved : resolved + "/index.md")
        if (!mres || !mres.mount) {
          issues.push({ severity: "info", type: "unresolved_mount_link", page: p, target: entry.raw, mount: mres ? mres.name : resolved, linkType: entry.type })
        }
        return
      }
      var exists = self._backend.exists(resolved)
      if (!exists) {
        issues.push({ severity: "error", type: "broken_link", page: p, target: entry.raw, resolved: resolved, linkType: entry.type })
      } else {
        if (!linkedTargetsFromThisPage[resolved]) {
          linkedTargetsFromThisPage[resolved] = true
          if (!isNumber(incomingCount[resolved])) incomingCount[resolved] = 0
          incomingCount[resolved]++
        }
        if (anchor.length > 0 && pageData[resolved]) {
          var wanted = anchor.toLowerCase(), anchors = self._markdownHeadings(pageData[resolved].body).map(function(h) { return self._headingAnchor(h.text) })
          if (anchors.indexOf(wanted) < 0) issues.push({ severity: "error", type: "invalid_anchor", page: p, target: entry.raw, resolved: resolved, anchor: anchor, linkType: entry.type })
        }
      }
    })

    // Check 2: Missing front-matter fields
    if (!isString(pd.meta.title) || pd.meta.title.trim().length === 0) {
      issues.push({ severity: "warning", type: "missing_frontmatter", page: p, field: "title" })
    }
    if (!isString(pd.meta.description) || pd.meta.description.trim().length === 0) {
      issues.push({ severity: "info", type: "missing_frontmatter", page: p, field: "description" })
    }
    if (isUnDef(pd.meta.created) || String(pd.meta.created).trim().length === 0) {
      issues.push({ severity: "warning", type: "missing_frontmatter", page: p, field: "created" })
    }
    if (isUnDef(pd.meta.updated) || String(pd.meta.updated).trim().length === 0) {
      issues.push({ severity: "warning", type: "missing_frontmatter", page: p, field: "updated" })
    }
    if ((!isString(pd.meta.type) || pd.meta.type.trim().length === 0) && p !== "index.md" && !p.endsWith("/index.md")) {
      issues.push({ severity: "info", type: "missing_frontmatter", page: p, field: "type" })
    }

    // Check 3: one title-synchronised H1 and a non-skipping hierarchy.
    var headings = self._markdownHeadings(pd.body)
    var h1s = headings.filter(function(h) { return h.level === 1 })
    if (h1s.length === 0) issues.push({ severity: "warning", type: "missing_h1", page: p })
    if (h1s.length > 1) issues.push({ severity: "warning", type: "multiple_h1", page: p, count: h1s.length })
    if (h1s.length > 0 && isString(pd.meta.title) && pd.meta.title.trim().length > 0 && h1s[0].text !== pd.meta.title.trim()) {
      issues.push({ severity: "warning", type: "title_h1_mismatch", page: p, title: pd.meta.title, heading: h1s[0].text })
    }
    for (var hi = 0; hi < headings.length; hi++) {
      var previousLevel = hi > 0 ? headings[hi - 1].level : 0
      if (headings[hi].level > previousLevel + 1) {
        issues.push({ severity: "warning", type: "heading_hierarchy", page: p, line: headings[hi].line + 1, from: previousLevel, to: headings[hi].level })
      }
    }

    // Check 4: Stale pages
    if (staleDays > 0) {
      var rawAnchor = isDef(pd.meta.updated) ? pd.meta.updated : (isDef(pd.meta.created) ? pd.meta.created : __)
      if (isDef(rawAnchor)) {
        var anchorMs
        try {
          anchorMs = isString(rawAnchor) ? new Date(rawAnchor).getTime() : new Date(String(rawAnchor)).getTime()
        } catch(dateErr) { anchorMs = NaN }
        if (!isNaN(anchorMs)) {
          var ageDays = Math.floor((nowMs - anchorMs) / 86400000)
          if (ageDays > staleDays) {
            issues.push({ severity: "info", type: "stale", page: p, age_days: ageDays })
          }
        }
      }
    }
  })

  // Check 5: Hierarchy/index health
  var folders = { "": true }
  pages.forEach(function(p) {
    var parts = p.split("/")
    if (parts.length <= 1) return
    var accum = ""
    for (var i = 0; i < parts.length - 1; i++) {
      accum += parts[i] + "/"
      folders[accum] = true
    }
  })
  Object.keys(folders).sort().forEach(function(dir) {
    var directPages = []
    var childIndexes = []
    pages.forEach(function(p) {
      if (p.indexOf(dir) !== 0) return
      var rest = p.substring(dir.length)
      if (rest.length === 0) return
      if (rest.indexOf("/") < 0) {
        if (rest !== "index.md") directPages.push(p)
      } else {
        var childIndex = dir + rest.substring(0, rest.indexOf("/")) + "/index.md"
        if (pages.indexOf(childIndex) >= 0 && childIndexes.indexOf(childIndex) < 0) childIndexes.push(childIndex)
      }
    })
    if (directPages.length === 0 && childIndexes.length === 0) return

    var indexPath = dir + "index.md"
    var indexData = pageData[indexPath]
    if (!indexData) {
      issues.push({ severity: "warning", type: "missing_index", section: dir, page: indexPath, direct_pages: directPages.length, child_indexes: childIndexes.length })
      directPages.forEach(function(required) {
        issues.push({ severity: "warning", type: "structural_orphan", section: dir, page: required, parent: indexPath })
      })
      return
    }

    // A source-owned landing page need not list every child like a generated catalog.
    if (indexData.meta.ingest_source_index === true) return

    var linked = {}
    indexData.linkEntries.forEach(function(entry) {
      var indexTarget = String(entry.raw).split("#")[0]
      var resolved = entry.type === "wiki" ? indexTarget : self.resolveLink(indexPath, indexTarget)
      if (isString(resolved)) linked[resolved] = true
    })
    directPages.concat(childIndexes).forEach(function(required) {
      if (!linked[required]) {
        issues.push({ severity: "warning", type: "index_missing_links", section: dir, page: indexPath, target: required })
        if (!/\/index\.md$/i.test(required) && required !== "index.md") issues.push({ severity: "warning", type: "structural_orphan", section: dir, page: required, parent: indexPath })
      }
    })

    if (isDef(indexData.meta.updated)) {
      var indexMs = new Date(String(indexData.meta.updated)).getTime()
      if (!isNaN(indexMs)) {
        directPages.concat(childIndexes).forEach(function(child) {
          var childData = pageData[child]
          if (!childData || isUnDef(childData.meta.updated)) return
          var childMs = new Date(String(childData.meta.updated)).getTime()
          if (!isNaN(childMs) && childMs > indexMs) {
            issues.push({ severity: "info", type: "stale_index", section: dir, page: indexPath, newer_child: child })
          }
        })
      }
    }
  })

  // Check 6: Pages represented only by their parent catalogue remain semantic advice.
  pages.forEach(function(p) {
    var name = p.replace(/.*\//, "").toLowerCase()
    if (name === "index.md" || name === "readme.md" || name === "log.md") return
    var parent = self._pageDir(p) + "index.md"
    var parentLinks = pageData[parent] ? pageData[parent].linkEntries.some(function(e) {
      var ep = String(e.raw).split("#")[0]
      return (e.type === "wiki" ? ep : self.resolveLink(parent, ep)) === p
    }) : false
    if (parentLinks && (incomingCount[p] || 0) <= 1) issues.push({ severity: "info", type: "semantic_orphan", page: p, parent: parent })
  })

  // Check 7: Near-duplicate page bodies (indexed candidates instead of every pair,
  // so large wikis do not hold read locks for minutes)
  var pageList = Object.keys(pageData).filter(function(p) { return pageData[p] })
  var dupPairs = self._nearDuplicatePairs(pageList.map(function(p) { return pageData[p].body }))
  dupPairs.forEach(function(pair) {
    issues.push({ severity: "info", type: "near_duplicate", page: pageList[pair[0]], similar: pageList[pair[1]] })
  })

  // Check 8: Memory cross-check (optional)
  if (isObject(memoryManager) && isFunction(memoryManager.getSectionEntries)) {
    var factSections = ["facts", "decisions"]
    factSections.forEach(function(section) {
      var entries = memoryManager.getSectionEntries(section)
      if (!isArray(entries)) return
      entries.forEach(function(entry) {
        if (!isString(entry.value) || entry.value.length < 20) return
        pages.forEach(function(p) {
          if (!pageData[p]) return
          // Only check body lines that look like factual claims
          pageData[p].body.split("\n").forEach(function(line) {
            if (line.trim().length < 20) return
            if (self._isNearDuplicate(line, entry.value)) {
              var existing = issues.find(function(iss) {
                return iss.type === "memory_conflict" && iss.page === p && iss.memoryId === entry.id
              })
              if (!existing) {
                issues.push({
                  severity     : "warning",
                  type         : "memory_conflict",
                  page         : p,
                  memorySection: section,
                  memoryId     : entry.id,
                  wikiExcerpt  : line.trim().substring(0, 120),
                  memoryValue  : entry.value.substring(0, 120)
                })
              }
            }
          })
        })
      })
    })
  }

  var summary = { pages: pages.length, errors: 0, warnings: 0, info: 0 }
  issues.forEach(function(iss) {
    if (iss.severity === "error")   summary.errors++
    else if (iss.severity === "warning") summary.warnings++
    else summary.info++
  })

  return { summary: summary, issues: issues }
}

// ── appendLog ─────────────────────────────────────────────────────────────────

// appendLog: append-only write to log.md via backend (no search reindex, no self-logging)
MiniAWikiManager.prototype.appendLog = function(op, title, path) {
  if (this._access !== "rw") return
  try {
    var dateStr = new Date().toISOString().substring(0, 10)
    var entry   = "## [" + dateStr + "] " + String(op) + " | " + (isString(title) ? title : path) + " — " + path
    for (var attempt = 0; attempt < 8; attempt++) {
      var observed = this._observeMutation("log.md")
      var existing = observed.raw === null
        ? __miniAWikiLogTemplate(new Date().toISOString())
        : observed.raw.replace(/\s+$/, "")
      var content = existing + "\n\n" + entry
      if (this._backend.mutate("log.md", content, observed)) return
    }
    throw new Error("log-write-conflict")
  } catch(e) {
    this._logFn("warn", "Failed to append to log.md: " + __miniAErrMsg(e))
  }
}

// ── upgradeAgents ─────────────────────────────────────────────────────────────

// upgradeAgents: safely re-render AGENTS.md to the current template version
// - stock v1 (fingerprint match) → wholesale-replace with v2
// - user-edited (no markers, no fingerprint) → prepend managed block, preserve user content
// - has managed markers → replace only managed region, keep user content outside
// - already at current version → no-op
MiniAWikiManager.prototype.upgradeAgents = function() {
  if (this._access !== "rw") return { ok: false, error: this._readOnlyError() }
  var CURRENT  = __MINI_A_WIKI_AGENTS_VERSION
  var MANAGED_START_STR = "<!-- mini-a:agents managed:start"
  var MANAGED_END_STR   = "<!-- mini-a:agents managed:end -->"
  var now = new Date().toISOString()

  var observed
  try { observed = this._observeMutation("AGENTS.md") }
  catch(e) { return __miniAWikiMutationResult(e) }
  var self = this
  var save = function(content, action) {
    try {
      self._commitMutation("AGENTS.md", content, observed)
      return { ok: true, action: action, agentsVersion: CURRENT }
    } catch(e) { return __miniAWikiMutationResult(e) }
  }

  if (observed.raw === null) {
    return save(__miniAWikiAgentsTemplate(now), "created")
  }

  var parsed = this.parseFrontmatter(observed.raw)
  var curVer = isNumber(parsed.meta.agentsVersion) ? parsed.meta.agentsVersion : 0
  if (curVer >= CURRENT) return { ok: true, action: "noop", agentsVersion: curVer }

  var body = isString(parsed.body) ? parsed.body : ""

  // Case 1: has managed markers → replace only managed region
  var startIdx = body.indexOf(MANAGED_START_STR)
  var endIdx   = body.indexOf(MANAGED_END_STR)
  if (startIdx >= 0 && endIdx > startIdx) {
    var newTpl       = __miniAWikiAgentsTemplate(now)
    var newParsed    = this.parseFrontmatter(newTpl)
    var newBody      = isString(newParsed.body) ? newParsed.body : ""
    var newStartIdx  = newBody.indexOf(MANAGED_START_STR)
    var newEndIdx    = newBody.indexOf(MANAGED_END_STR)
    var newManaged   = newBody.substring(newStartIdx, newEndIdx + MANAGED_END_STR.length)
    var beforeManaged = body.substring(0, startIdx)
    var afterManaged  = body.substring(endIdx + MANAGED_END_STR.length)
    var meta = merge({}, isObject(parsed.meta) ? parsed.meta : {})
    meta.agentsVersion = CURRENT
    meta.updated = now
    return save(this._serializeFrontmatter(meta, beforeManaged + newManaged + afterManaged), "upgraded")
  }

  // Case 2: no markers, stock v1 fingerprint → wholesale replace
  if (body.indexOf(__MINI_A_WIKI_V1_STOCK_PHRASE) >= 0) {
    return save(__miniAWikiAgentsTemplate(now), "upgraded")
  }

  // Case 3: no markers, user-customized → prepend managed block, preserve user content
  var newTpl2      = __miniAWikiAgentsTemplate(now)
  var newParsed2   = this.parseFrontmatter(newTpl2)
  var newBody2     = isString(newParsed2.body) ? newParsed2.body : ""
  var ns2          = newBody2.indexOf(MANAGED_START_STR)
  var ne2          = newBody2.indexOf(MANAGED_END_STR)
  var managedBlock = newBody2.substring(ns2, ne2 + MANAGED_END_STR.length)
  var meta2 = merge({}, isObject(parsed.meta) ? parsed.meta : {})
  meta2.agentsVersion = CURRENT
  meta2.updated = now
  var userContent = body.trim()
  var newFullBody = "\n" + managedBlock + "\n\n<!-- Your customizations below are never overwritten -->\n\n" + userContent + "\n"
  return save(this._serializeFrontmatter(meta2, newFullBody), "preserved")
}

// ── Federation (attach / detach / mounts) ─────────────────────────────────────

MiniAWikiManager.prototype.attach = function(name, config) {
  if (!isString(name) || name.trim().length === 0) return { ok: false, error: "name is required" }
  name = name.trim().replace(/^@/, "")
  this._mounts = isArray(this._mounts) ? this._mounts : []
  // Replace only after the new manager initialises; close displaced readers.
  var cfg = isMap(config) ? config : {}
  cfg.access = "ro"
  var mountBackend = isString(cfg.backend) ? cfg.backend.toLowerCase().trim() : "fs"
  if (this._catalog && ["s3", "s3fs", "es", "http", "https"].indexOf(mountBackend) < 0) {
    if (!(isString(cfg.root) && cfg.root.trim())) return { ok: false, error: "filesystem mount root is required" }
    var mountRoot = new java.io.File(cfg.root.trim())
    if (!mountRoot.isDirectory() && !this._isArchiveRoot(cfg.root)) return { ok: false, error: "filesystem mount root must be an existing directory or .zip/.okt archive" }
  }
  // Inherit reader preferences; V2 auto readers resolve index analysis per generation.
  // Explicit mount options can select strict matching or different query preferences.
  if (isUnDef(cfg.usegraph)) cfg.usegraph = this._config.usegraph
  if (isUnDef(cfg.wikiretrievalv2)) cfg.wikiretrievalv2 = this._config.wikiretrievalv2
  if (isUnDef(cfg.wikiretrievalconfig)) cfg.wikiretrievalconfig = this._config.wikiretrievalconfig
  if (isUnDef(cfg.wikilexical)) cfg.wikilexical = this._catalog ? this._config.wikilexical : this._lexicalConfig
  Object.keys(this._config).forEach(function(key) {
    if (key.indexOf("wikigraph") === 0 && isUnDef(cfg[key])) cfg[key] = this._config[key]
  }, this)
  cfg.wikiMountName = name
  try {
    cfg.fileallow = this._config.fileallow
    var deferred = this._config.deferMountCounts === true && this._access === "ro"
    if (deferred) cfg.skipBootstrap = true
    var manager = new MiniAWikiManager(cfg, this._logFn, this._auditFn)
    if (this._usage) manager._setUsage(this._usage)
    var count = deferred ? __ : manager._safeListPages("").length
    this._mounts = this._mounts.filter(function(m) {
      if (m.name !== name) return true
      try { if (isObject(m.graph)) m.graph.close() } catch(closeGraphError) {}
      try { m.manager.close() } catch(closeError) {}
      return false
    })
    this._mounts.push({ name: name, manager: manager, prefix: "@" + name + "/", label: isString(cfg.label) ? cfg.label : name, description: isString(cfg.description) ? cfg.description : "" })
    return { ok: true, name: name, pages: count }
  } catch(e) {
    return { ok: false, error: __miniAErrMsg(e) }
  }
}

MiniAWikiManager.prototype.detach = function(name) {
  if (!isString(name) || name.trim().length === 0) return { ok: false, error: "name is required" }
  name = name.trim().replace(/^@/, "")
  this._mounts = isArray(this._mounts) ? this._mounts : []
  var found = false
  this._mounts = this._mounts.filter(function(m) {
    if (m.name !== name) return true
    found = true
    try { if (isObject(m.graph)) m.graph.close() } catch(closeGraphError) {}
    try { if (isFunction(m.manager.close)) m.manager.close() } catch(e2) {}
    return false
  })
  if (!found) return { ok: false, error: "no mount named '" + name + "'" }
  return { ok: true, name: name }
}

MiniAWikiManager.prototype.mounts = function() {
  this._mounts = isArray(this._mounts) ? this._mounts : []
  return this._mounts.map(function(m) {
    var count = 0; try { count = m.manager._safeListPages("").length } catch(e) {}
    return { name: m.name, prefix: m.prefix, pages: count, label: m.label || m.name, description: m.description || "" }
  })
}

// Compact mount entries for opt-in prompt/tool-description hints: the configured description,
// else the mount index.md front-matter description (same fallback as context()). Never lists pages.
MiniAWikiManager.prototype.mountHints = function(maxCount) {
  var mounts = isArray(this._mounts) ? this._mounts : []
  var max = isNumber(maxCount) && maxCount > 0 ? Math.floor(maxCount) : 12
  var clean = function(value, limit) {
    var text = String(isDef(value) && value !== null ? value : "")
               .replace(/\s+/g, " ")
               .replace(/"/g, "'")
               .trim()
    return text.length > limit ? text.substring(0, limit - 1).trim() + "…" : text
  }

  var items = mounts.slice(0, max).map(function(m) {
    var desc = isString(m.description) ? m.description : ""
    if (desc.trim().length === 0) {
      try {
        var idx = m.manager._metaFor("index.md")
        if (isObject(idx) && isString(idx.description)) desc = idx.description
      } catch(e) {}
    }
    var label = isString(m.label) && m.label !== m.name ? m.label : ""
    return { name: m.name, label: clean(label, 60), description: clean(desc, 120) }
  })
  return { items: items, more: Math.max(0, mounts.length - items.length) }
}

// Single-line mount catalog hint; empty when nothing is mounted.
MiniAWikiManager.prototype.mountHintText = function(maxCount) {
  var hints = this.mountHints(maxCount)
  if (hints.items.length === 0) return ""
  var parts = hints.items.map(function(item) {
    var text = "@" + item.name
    if (item.label.length > 0) text += " \"" + item.label + "\""
    if (item.description.length > 0) text += " — " + item.description
    return text
  })
  var more = hints.more > 0 ? " (+" + hints.more + " more; call context())" : ""
  return "Mounted wikis (wiki selector or @name/ prefix): " + parts.join("; ") + more + ". Prefer the wiki for questions on these topics."
}

// ── context ───────────────────────────────────────────────────────────────────

MiniAWikiManager.prototype.context = function(options) {
  var opts        = isObject(options) ? options : {}
  var scope = opts.wiki, contextPath = this._agenticPath(opts.path)
  if (isUnDef(scope) && contextPath.charAt(0) === "@") scope = contextPath.substring(1).split("/")[0]
  if (isDef(scope)) {
    var selection = this.resolveWikiSelection(scope)
    if (!selection.ok) return selection
    if (selection.targets.length !== 1) return { ok: false, error: "context-requires-single-wiki" }
    var target = selection.targets[0]
    if (target.mounted) {
      var localOptions = merge({}, opts)
      delete localOptions.wiki; delete localOptions.path
      var scoped = target.manager.context(localOptions)
      scoped.wiki = target.name; scoped.retrieval.wiki = target.name
      scoped.wikis[0].name = target.name; scoped.wikis[0].primary = false
      return scoped
    }
  }
  var maxSections = isNumber(opts.maxSections) && opts.maxSections > 0 ? opts.maxSections : 10
  var maxRecent   = isNumber(opts.maxRecent)   && opts.maxRecent   > 0 ? opts.maxRecent   : 5

  var pages = this._safeListPages("")
  var sectionSet = {}
  pages.forEach(function(p) {
    var parts = p.split("/")
    if (parts.length > 1) sectionSet[parts[0] + "/"] = true
  })
  var sections = Object.keys(sectionSet).sort().slice(0, maxSections)

  // Last N log entries (most recent first)
  var recent = []
  try {
    var logRaw = pages.indexOf("log.md") >= 0 ? this._backend.read("log.md") : __
    if (isString(logRaw)) {
      logRaw.split("\n").forEach(function(line) {
        if (/^## \[/.test(line)) recent.push(line.replace(/^## /, "").trim())
      })
      recent = recent.reverse().slice(0, maxRecent)
    }
  } catch(e) {}

  var mounts = isArray(this._mounts) ? this._mounts : []
  var mountList = mounts.map(function(m) {
    var mountPages = []; try { mountPages = m.manager._safeListPages("") } catch(e) {}
    var count = mountPages.length
    var desc = isString(m.description) ? m.description : ""
    if (desc.length === 0 && mountPages.indexOf("index.md") >= 0) {
      try {
        var idx = m.manager._metaFor("index.md")
        if (isObject(idx) && isString(idx.description)) desc = idx.description
      } catch(e) {}
    }
    return { name: m.name, pages: count, label: isString(m.label) ? m.label : m.name, description: desc }
  })
  var catalog = [{ name: "primary", label: isString(this._config.label) ? this._config.label : "wiki", primary: true, readOnly: this._access !== "rw", pageCount: pages.length, description: isString(this._config.description) ? this._config.description : "" }]
  if (this._catalog) { catalog[0].generated = true; catalog[0].label = "Wiki Mount Catalog"; catalog[0].description = "Generated read-only primary; configure wikiroot for persistent storage." }
  mountList.forEach(function(m) { catalog.push({ name: m.name, label: m.label, primary: false, readOnly: true, pageCount: m.pages, description: m.description }) })

  // Retrieval capability: tells the agent up-front whether search is index-backed or a full scan,
  // and whether a knowledge graph is available as an entry point.
  this._refreshRetrievalMode()
  var searchStatus = "scan", lexicalCapabilities = { requested: clone(this._lexicalConfig), effective: { language: "standard", synonyms: false, shingles: false, ngrams: false, queryExpansion: false, pseudoRelevanceFeedback: false } }
  if (this._retrievalV2) {
    var capabilityPin, analysisStatus
    try { capabilityPin = this._retrievalV2.acquire(); searchStatus = "passage-v2"; analysisStatus = clone(capabilityPin.analysis.status); lexicalCapabilities.effective.language = capabilityPin.analysis.lexical.language; lexicalCapabilities.effective.synonyms = capabilityPin.analysis.lexical.synonyms.length > 0; ["shingles","ngrams","queryExpansion","pseudoRelevanceFeedback"].forEach(function(key){lexicalCapabilities.effective[key]=capabilityPin.analysis.lexical[key]===true}) }
    catch(capabilityError) { analysisStatus = capabilityError.analysis; searchStatus = __miniAErrMsg(capabilityError); lexicalCapabilities.effective = { available: false } }
    finally { if (capabilityPin) this._retrievalV2.release(capabilityPin) }
  } else {
    try { searchStatus = this._searchIndexStatus(); var publishedCapabilities = this._lexicalManifest(); if (publishedCapabilities && publishedCapabilities.lexical) lexicalCapabilities.effective.language = publishedCapabilities.lexical.language } catch(e) {}
  }
  var graphStatus = "none"
  var entryPoints = []
  if (isObject(this._graph)) {
    graphStatus = isFunction(this._graph._hasFalkorRead) && this._graph._hasFalkorRead() ? "falkor" : "local"
    try {
      var comms = this._graph.detectCommunities()
      var list  = isArray(comms) ? comms : (isMap(comms) && isArray(comms.communities) ? comms.communities : [])
      entryPoints = list.slice(0, 5).map(function(c) {
        return {
          label: isString(c.label) ? c.label : (isString(c.name) ? c.name : String(c.id || "")),
          size : isNumber(c.size) ? c.size : (isArray(c.members) ? c.members.length : 0)
        }
      }).filter(function(c) { return c.label.length > 0 })
    } catch(ec) {}
  }

  return {
    wiki     : "primary",
    backend  : this._backendType,
    pages    : pages.length,
    sections : sections,
    mounts   : mountList.slice(0,10),
    mountsTruncated: mountList.length > 10,
    mountCount: mountList.length,
    wikis    : catalog,
    recent   : recent,
    access   : this._access,
    retrieval: {
      wiki   : "primary",
      search : searchStatus,
      mode   : this._retrievalV2 ? "v2" : "legacy",
      federation: mounts.length ? { mode: this._retrievalEngineFor() ? "passage-v2" : "mixed-or-legacy", sources: mounts.map(function(m){return {wiki:m.name,mode:m.manager._retrievalV2?"v2":"legacy"}}) } : __,
      fallbackReason: this._legacyRetrievalV2 ? "v2-build-required" : __,
      nextAction: this._legacyRetrievalV2 ? (this._access === "rw" ? "Run /wiki reindex to publish Retrieval V2." : "Ask the wiki publisher to run a writable reindex; this reader remains in legacy mode.") :
        (searchStatus !== "passage-v2" && this._retrievalV2 ? "Inspect the retrieval error and ask the publisher to validate or rebuild the artifacts." : __),
      lexical: lexicalCapabilities,
      analysis: analysisStatus,
      graph  : graphStatus,
      entries: entryPoints
    },
    hint     : "Call search() first, then read() the best match by path. For long pages use section= to read only the heading you need." +
               (searchStatus === "scan" ? " (search is a full scan here - prefer narrow queries)" : "")
  }
}

MiniAWikiManager.prototype.assembleContext = function(query, options) {
  var retrievalEngine = this._retrievalEngineFor(options)
  if (retrievalEngine) return retrievalEngine.assemble(query, options)
  if (this._catalog) {
    loadLib(__miniAPath("js/wiki/mini-a-wiki-knowledge.js"))
    return global.__miniAWikiKnowledge.methods.assembleContext.call(this,query,options)
  }
  return { ok: false, error: "knowledge-extension-required" }
}
// Explicit identity allows another module scope to install the extension without
// guessing from function source or overwriting a caller's custom implementation.
MiniAWikiManager.prototype._assembleContextPlaceholder = MiniAWikiManager.prototype.assembleContext

loadLib(__miniAPath("js/wiki/mini-a-wiki-folders.js"), true)
loadLib(__miniAPath("js/wiki/mini-a-wiki-export.js"), true)

// _autoReconcileGraph: keep graph connections current after single edits on small local wikis.
// One bounded, CPU-only reconciliation runs at the end of the outermost write/delete/move, at most
// once per interval (force skips the interval). Queued pages settle on a later write or the next build. Larger wikis, model- or embedding-assisted settings
// and deferred batches keep pages queued for the next graph build, which always reconciles them.
MiniAWikiManager.prototype._autoReconcileGraph = function(force) {
  try {
    var cfg = this._config || {}
    if (!isObject(this._graph) || this._access !== "rw" || this._graph._readOnly === true || this._deferGraphUpdates === true || this._catalog) return __
    // Local filesystem wikis only: remote backends would re-read every page per write, unlocked.
    if (this._backendType !== "fs" || !isObject(this._backend) || new java.io.File(String(this._backend.root)).isFile()) return __
    if (isDef(cfg.wikigraphautoreconcile) && toBoolean(cfg.wikigraphautoreconcile) === false) return __
    var state = this._graph._state.reconciliation
    if (isMap(state) && !(state.dirtyCount > 0)) return __
    var interval = isDef(cfg.wikigraphautoreconcileintervalms) && isNumber(Number(cfg.wikigraphautoreconcileintervalms)) ? Number(cfg.wikigraphautoreconcileintervalms) : 10000
    if (force !== true && now() - (this._lastAutoReconcileAt || 0) < interval) return __
    var effective = this.graphBuildSettings({}).effective
    if (effective.reconcile !== "lexical" || effective.reconcileLlm !== "off") return __

    // A fresh or incomplete graph can undercount the pages on disk.
    var maxPages = isDef(cfg.wikigraphautoreconcilemaxpages) && isNumber(Number(cfg.wikigraphautoreconcilemaxpages)) ? Number(cfg.wikigraphautoreconcilemaxpages) : 200
    if (!isFunction(this._graph._pageCount) || this._graph._pageCount() > maxPages) return __
    var self = this
    var pages = this._safeListPages("").filter(function(path) { return !self._isSearchExcludedPath(path) })
    if (pages.length > maxPages) return __
    this._lastAutoReconcileAt = now()
    return this.graph("reconcile", { reconcileMaxMinutes: 0.05 })
  } catch(e) {
    // Logging is best-effort after the mutation has committed.
    try { this._logFn("warn", "Graph auto-reconciliation skipped: " + __miniAErrMsg(e)) } catch(ignoreLog) {}
    return __
  }
}

// Reconcile once the outermost mutating call finishes, inside the writer lock installed below.
;["write", "delete", "move"].forEach(function(name) {
  var original = MiniAWikiManager.prototype[name]
  if (!isFunction(original)) return
  MiniAWikiManager.prototype[name] = function() {
    this._autoReconcileDepth = (this._autoReconcileDepth || 0) + 1
    var result
    try {
      result = original.apply(this, arguments)
    } finally {
      this._autoReconcileDepth--
    }
    if (this._autoReconcileDepth === 0 && isMap(result) && result.ok !== false) this._autoReconcileGraph(false)
    return result
  }
})

// Hold one shared lock across complete operations, including link rewrites and
// publication. Nested manager operations and journal recovery are reentrant.
;["saveDreamPolicy", "configure", "write", "delete", "move", "init", "regenerateIndexes", "reindex", "compact", "appendLog", "upgradeAgents", "_bootstrapWiki", "graph"].forEach(function(name) {
  var original = MiniAWikiManager.prototype[name]
  if (!isFunction(original)) return
  MiniAWikiManager.prototype[name] = function() {
    // Refuse source operations before opening any move journal or touching metadata.
    if (this._config && this._config.dreamPreserve === true && ["write", "delete", "move", "init", "appendLog", "upgradeAgents"].indexOf(name) >= 0) {
      return { ok: false, error: "dream-page-protected" }
    }
    var writesGraph = name !== "graph" || ["build", "reconcile", "upgrade", "resume", "rollback", "embeddings", "report", "falkor"].indexOf(String(arguments[0])) >= 0 && !(arguments[1] && arguments[1].preview === true)
    var pendingMove = function(manager) {
      return writesGraph && name !== "configure" && name !== "move" && manager._knowledgeRecoveringMove !== true &&
        manager._backend && !manager._catalog && io.fileExists(manager._getIndexRoot() + "/.mini-a-wiki-move/journal.json")
    }
    if (pendingMove(this)) return { ok: false, error: "structural-move-recovery-required" }
    var cfg = name === "configure" ? arguments[0] || {} : this._config || {}
    var backend = name === "configure" ? String(cfg.backend || "fs").toLowerCase().trim() : this._backendType
    var local = ["fs", "s3fs"].indexOf(backend) >= 0
    var sharesIndex = name !== "configure" && ["s3", "es"].indexOf(backend) >= 0
    var writable = name === "configure" ? String(cfg.access || "").toLowerCase().trim() === "rw" : this._access === "rw"
    if ((!local && !sharesIndex) || !writable || !writesGraph || cfg.__catalog === true || name !== "configure" && this._catalog) return original.apply(this, arguments)
    var root = name === "configure" ? cfg.root || "." : this._getIndexRoot()
    if (new java.io.File(String(root)).isFile()) return original.apply(this, arguments)
    var lock
    try { lock = __miniAWikiWriterLock(root, {folderRecovery: name === "configure" && cfg.folderRecovery === true && cfg.maintenanceSourceOnly === true}) }
    catch(e) {
      if (name === "configure") throw e
      return { ok: false, error: __miniAErrMsg(e) }
    }
    try {
      if (pendingMove(this)) return { ok: false, error: "structural-move-recovery-required" }
      return original.apply(this, arguments)
    } finally { lock.release() }
  }
})

// Explicit, resumable reconstruction of all derived wiki artifacts.
MiniAWikiManager.prototype.fullRebuild = function(options) {
  return __miniAWikiFullRebuild(this, options)
}
