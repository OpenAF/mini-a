// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

// Author: OpenAI Assistant
// License: Apache 2.0
// Description: Shared MCP wiki bootstrap helpers for standalone wiki MCP jobs.

loadLib(__miniAPath("js/core/mini-a-common.js"))
loadLib(__miniAPath("js/wiki/mini-a-wiki.js"))
loadLib(__miniAPath("js/core/mini-a-utils.js"))

var __miniAMcpWikiRestrictedCeilings = {
  searchLimit: 10, minQueryChars: 64, metaChars: 2000, readLines: 100,
  readChars: 16000, refTtl: 3600, maxSearches: 200, maxReads: 100,
  maxChars: 500000, window: 86400, pageCooldown: 86400
}

var __miniAMcpWikiRestrictionProfiles = {
  tight: {
    searchLimit: 3, minQueryChars: 4, metaChars: 300, readLines: 40,
    readChars: 6000, refTtl: 120, maxSearches: 30, maxReads: 15,
    maxChars: 60000, window: 3600, pageCooldown: 3600
  },
  moderate: {
    searchLimit: 5, minQueryChars: 3, metaChars: 600, readLines: 70,
    readChars: 10000, refTtl: 300, maxSearches: 60, maxReads: 30,
    maxChars: 150000, window: 3600, pageCooldown: 900
  },
  relaxed: {
    searchLimit: 10, minQueryChars: 2, metaChars: 1200, readLines: 100,
    readChars: 16000, refTtl: 600, maxSearches: 120, maxReads: 60,
    maxChars: 400000, window: 3600, pageCooldown: 0
  }
}

var __miniAMcpWikiRestrictionOptionMap = {
  wikirestrictsearchlimit : "searchLimit",
  wikirestrictminquerychars: "minQueryChars",
  wikirestrictmetachars   : "metaChars",
  wikirestrictreadlines   : "readLines",
  wikirestrictreadchars   : "readChars",
  wikirestrictrefttl      : "refTtl",
  wikirestrictmaxsearches : "maxSearches",
  wikirestrictmaxreads    : "maxReads",
  wikirestrictmaxchars    : "maxChars",
  wikirestrictwindow      : "window",
  wikirestrictpagecooldown: "pageCooldown"
}

function __miniAMcpWikiSafeChars(value, max) {
  var s = isDef(value) ? String(value) : ""
  if (!isNumber(max) || !isFinite(max) || max < 1) return ""
  max = Math.floor(max)
  if (s.length <= max) return s
  // The ledger charges String.length (UTF-16 units), not code points.
  // Shorten by one unit if the cap would bisect a surrogate pair.
  var last = s.charCodeAt(max - 1), next = s.charCodeAt(max)
  if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) max--
  return s.substring(0,max)
}

function __miniAMcpWikiRestrictedError(code) { return { ok: false, error: code } }

function __miniAMcpWikiRestrictedBudgetError(state, operation, chars) {
  state._purge()
  var now = Date.now()
  var resetAt = Number(state.usage.started || now) + state.policy.window * 1000
  var budget = operation === "search" ? "searches" : (operation === "read" ? "reads" : "characters")
  var used = operation === "search" ? state.usage.searches : (operation === "read" ? state.usage.reads : state.usage.chars)
  var limit = operation === "search" ? state.policy.maxSearches : (operation === "read" ? state.policy.maxReads : state.policy.maxChars)
  if (operation !== "search" && operation !== "read") {
    budget = "characters"
    used = state.usage.chars
    limit = state.policy.maxChars
  } else if (state.usage.chars + Math.max(0, Number(chars || 0)) > state.policy.maxChars) {
    budget = "characters"
    used = state.usage.chars
    limit = state.policy.maxChars
  }
  var retryAfterSeconds = Math.max(0, Math.ceil((resetAt - now) / 1000))
  return {
    ok: false,
    error: "restricted-budget-exhausted",
    operation: operation,
    budget: budget,
    used: used,
    limit: limit,
    windowSeconds: state.policy.window,
    retryAfterSeconds: retryAfterSeconds,
    message: "Restricted " + budget + " budget exhausted for " + operation + " (" + used + "/" + limit + " per " + state.policy.window + " seconds). Wait " + retryAfterSeconds + " seconds before retrying; avoid parallel fallback requests."
  }
}

function __miniAMcpWikiRestrictionProfileName(args) {
  var raw = isDef(args.wikirestrictprofile) ? String(args.wikirestrictprofile).trim() : "tight"
  var profile = raw.toLowerCase()
  if (!isMap(__miniAMcpWikiRestrictionProfiles[profile])) {
    throw "Invalid wikirestrictprofile '" + raw + "'. Expected one of: tight, moderate, relaxed."
  }
  return profile
}

function __miniAMcpWikiRestrictionDefault(args, argName, fieldName) {
  var profileName = __miniAMcpWikiRestrictionProfileName(args)
  var profile = __miniAMcpWikiRestrictionProfiles[profileName]
  var tight = __miniAMcpWikiRestrictionProfiles.tight
  return isDef(profile[fieldName]) ? profile[fieldName] : tight[fieldName]
}

function __miniAMcpWikiPositiveOption(args, name, fallback, ceiling, minimum) {
  var min = isDef(minimum) ? minimum : 1
  var value = isDef(args[name]) ? Number(args[name]) : fallback
  if (!isFinite(value) || value < min || Math.floor(value) !== value || value > ceiling) {
    throw "invalid restricted retrieval option: " + name
  }
  return value
}

function __miniAMcpWikiCreateChannelFromDef(rawDef, fallbackName, fallbackType) {
  var parsed = __
  try { parsed = af.fromJSSLON(__miniANormalizeChannelDef(rawDef)) } catch(ignoreParse) {}
  if (!isMap(parsed)) throw "invalid restricted reference channel definition"
  var cName = isString(parsed.name) && parsed.name.trim().length > 0 ? parsed.name.trim() : fallbackName
  var cType = isString(parsed.type) && parsed.type.trim().length > 0 ? parsed.type.trim() : (fallbackType || "simple")
  var cOpts = isMap(parsed.options) ? parsed.options : {}
  var exists = false
  try { exists = $ch().list().indexOf(cName) >= 0 } catch(ignoreList) {}
  if (!exists) {
    try { $ch(cName).create(cType, cOpts) } catch(e) { throw "restricted reference channel unavailable (" + cType + "): " + __miniAErrMsg(e) }
  }
  return cName
}

function __miniAMcpWikiParseChannelKey(rawKey) {
  if (isMap(rawKey)) return rawKey
  if (!isString(rawKey)) return __
  var text = rawKey.trim()
  if (text.length === 0) return __
  var parsed = __
  try { parsed = jsonParse(text, __, __, true) } catch(ignoreJsonParse) {}
  if (!isMap(parsed)) { try { parsed = af.fromJSSLON(text) } catch(ignoreJSSLONParse) {} }
  return isMap(parsed) ? parsed : __
}

function __miniAMcpWikiChannelUnset(ch, key) {
  if (isFunction(ch.unset)) { try { ch.unset(key); return } catch(ignoreUnset) {} }
  try { ch.set(key, __) } catch(ignoreClear) {}
}

// Shared restricted-retrieval channels can be used by more than one logical
// wiki. Keep the namespace human-configurable, but make the fallback stable so
// a standalone deployment needs no new setting.
function __miniAMcpWikiSafeBackendId(value) {
  if (!isString(value) || value.trim().length === 0) return ""
  var s = value.trim()
  try {
    var u = new java.net.URI(s)
    if (u.getScheme()) {
      var port = u.getPort() >= 0 ? ":" + u.getPort() : ""
      return String(u.getScheme()).toLowerCase() + "://" + (u.getHost() ? String(u.getHost()).toLowerCase() : "") + port + (u.getPath() || "")
    }
  } catch(ignoreUri) {}
  // Configuration URLs sometimes are not URI-shaped. Never put likely
  // credentials or query tokens into the fallback fingerprint.
  return s.replace(/\/\/[^/@]*@/, "//").replace(/[?#].*$/, "")
}

function __miniAMcpWikiDefaultWikiId(cfg) {
  cfg = isMap(cfg) ? cfg : {}
  var backend = isString(cfg.backend) ? cfg.backend.toLowerCase() : "fs"
  var identity
  if (cfg.__catalog) {
    identity = "catalog|" + stringify((cfg.__primaryMounts || []).map(function(m) { return { name: m.name, wiki: __miniAMcpWikiDefaultWikiId(m) } }), __, "")
  } else if (backend === "fs") {
    var root = isString(cfg.root) && cfg.root.trim().length > 0 ? cfg.root.trim() : "."
    try { root = String(new java.io.File(root).getCanonicalPath()) } catch(ignoreCanonicalRoot) {}
    identity = "fs|" + root
  } else if (backend === "s3" || backend === "s3fs") {
    identity = backend + "|" + String(cfg.bucket || "").trim() + "|" + String(cfg.prefix || "").trim() + "|" + __miniAMcpWikiSafeBackendId(cfg.url)
  } else if (backend === "es") {
    identity = "es|" + __miniAMcpWikiSafeBackendId(cfg.esurl) + "|" + String(cfg.esindex || "").trim()
  } else {
    identity = backend + "|" + __miniAMcpWikiSafeBackendId(cfg.url)
  }
  return "auto-" + sha256(identity).substring(0, 24)
}

function __miniAMcpWikiWikiId(args, cfg) {
  var supplied = isMap(args) && isString(args.wikiid) && args.wikiid.trim().length > 0 ? args.wikiid.trim().toLowerCase() : __
  if (isDef(supplied)) {
    if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(supplied)) throw "invalid wikiid: use 1-128 lowercase letters, numbers, dots, underscores, or hyphens"
    return supplied
  }
  return __miniAMcpWikiDefaultWikiId(cfg)
}

function MiniAMcpWikiRestriction(args, cfg) {
  args = isMap(args) ? args : {}
  this.enabled = toBoolean(args.wikirestrict) === true
  this.refs = {}
  this.cooldowns = {}
  this.audit = []
  this.stateId = sha1(nowNano() + "|" + genUUID())
  this.wikiId = __miniAMcpWikiWikiId(args, cfg)
  this.maxEntries = 2048
  this.profile = __miniAMcpWikiRestrictionProfileName(args)
  this.policy = {}
  for(var argName in __miniAMcpWikiRestrictionOptionMap) {
    var fieldName = __miniAMcpWikiRestrictionOptionMap[argName]
    this.policy[fieldName] = __miniAMcpWikiPositiveOption(
      args,
      argName,
      __miniAMcpWikiRestrictionDefault(args, argName, fieldName),
      __miniAMcpWikiRestrictedCeilings[fieldName],
      fieldName === "pageCooldown" ? 0 : 1
    )
  }
  this.statePath = isString(args.wikirestrictstate) && args.wikirestrictstate.trim().length > 0 ? args.wikirestrictstate.trim() : __
  if (this.statePath && cfg.backend === "fs" && !cfg.__catalog) {
    var root = String(new java.io.File(cfg.root).getCanonicalPath())
    var state = String(new java.io.File(this.statePath).getCanonicalPath())
    if (state === root || state.startsWith(root + java.io.File.separator)) throw "restricted state must be outside wikiroot"
    this.statePath = state
  }
  // Opt-in: unset (default) keeps references/cooldowns in this process's memory only,
  // today's behavior, correct for a single standalone instance. Set to a SLON/JSON
  // OpenAF channel definition (e.g. redis) so multiple replicas behind a load balancer
  // share one issue/consume ledger: a reference issued by one replica's search call can
  // be consumed by whichever replica later serves the matching read call. Channel-type
  // choice matters: per-key channel operations do not make a multi-operation
  // quota/reference transaction atomic across JVMs. Shared channels require one
  // writer JVM unless the configured provider supplies external coordination.
  this.refChName = isString(args.wikirestrictrefch) && args.wikirestrictrefch.trim().length > 0
    ? __miniAMcpWikiCreateChannelFromDef(args.wikirestrictrefch, "_mini_a_wiki_restrict_refs", "simple")
    : __
  this._lastSweep = 0
  this.usage = { started: Date.now(), searches: 0, reads: 0, chars: 0 }
  this._loadState()
}

MiniAMcpWikiRestriction.prototype._loadState = function() {
  if (!this.statePath) return
  try {
    if (!io.fileExists(this.statePath)) return
    var saved = af.fromJson(io.readFileString(this.statePath))
    if (!isMap(saved) || !isMap(saved.usage)) throw "invalid ledger"
    if (isDef(saved.wiki) && saved.wiki !== this.wikiId) throw "namespace mismatch"
    this.usage = saved.usage
    if (!this.refChName) this.cooldowns = isMap(saved.cooldowns) ? saved.cooldowns : {}
  } catch(e) { throw "restricted state unavailable" }
}

MiniAMcpWikiRestriction.prototype._saveState = function() {
  if (!this.statePath) return
  try {
    var parent = new java.io.File(this.statePath).getParentFile()
    if (!parent || (!parent.exists() && !parent.mkdirs())) throw "state directory unavailable"
    var temp = this.statePath + ".tmp-" + genUUID()
    // cooldowns move to the shared channel once configured; the local ledger keeps usage only
    io.writeFileString(temp, stringify({ wiki: this.wikiId, usage: this.usage, cooldowns: this.refChName ? {} : this.cooldowns }, __, ""))
    java.nio.file.Files.move(java.nio.file.Paths.get(temp), java.nio.file.Paths.get(this.statePath), java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE)
  } catch(e) { throw "restricted state unavailable" }
}

MiniAMcpWikiRestriction.prototype._sweepChannel = function(now) {
  var ch = $ch(this.refChName), wikiId = this.wikiId
  var keys = []
  try { keys = ch.getKeys() } catch(ignoreGetKeys) { return }
  keys.forEach(function(rawKey) {
    var key = __miniAMcpWikiParseChannelKey(rawKey)
    // Do not touch legacy or another wiki's keys: old entries expire lazily,
    // while active namespaces are exclusively owned by their wikiId.
    if (!isMap(key) || key.wiki !== wikiId) return
    try {
      var value = ch.get(key)
      if (isMap(value) && Number(value.expires || 0) <= now) __miniAMcpWikiChannelUnset(ch, key)
    } catch(ignoreSweepEntry) {}
  })
}

MiniAMcpWikiRestriction.prototype._purge = function() {
  var now = Date.now(), self = this
  if (this.refChName) {
    var shared = $ch(this.refChName).get({ wiki: this.wikiId, kind: "usage" })
    if (isMap(shared) && isMap(shared.usage) && Number(shared.expires) > now) {
      if (shared.policy && shared.policy !== sha1(stringify(this.policy, __, ""))) throw "restricted policy mismatch"
      this.usage = clone(shared.usage)
    }
  } else if (this.statePath) this._loadState()
  if (now - Number(this.usage.started || 0) >= this.policy.window * 1000) this.usage = { started: now, searches: 0, reads: 0, chars: 0 }
  if (this.audit.length > this.maxEntries) this.audit = this.audit.slice(-this.maxEntries)
  if (this.refChName) {
    // rate-limited: avoid a full channel scan (redis/s3/etc. round-trips) on every call
    var sweepEveryMs = Math.max(this.policy.refTtl, 30) * 1000
    if (now - Number(this._lastSweep || 0) >= sweepEveryMs) {
      this._lastSweep = now
      this._sweepChannel(now)
    }
    return
  }
  Object.keys(this.refs).forEach(function(k) { if (Number(self.refs[k].expires || 0) <= now) delete self.refs[k] })
  Object.keys(this.cooldowns).forEach(function(k) { if (Number(self.cooldowns[k]) <= now) delete self.cooldowns[k] })
}

MiniAMcpWikiRestriction.prototype._event = function(kind, value) {
  this.audit.push({ at: Date.now(), kind: kind, hash: sha1(String(value || "")) })
}

MiniAMcpWikiRestriction.prototype._can = function(kind, chars) {
  this._purge()
  if ((kind === "search" && this.usage.searches >= this.policy.maxSearches) ||
      (kind === "read" && this.usage.reads >= this.policy.maxReads) ||
      this.usage.chars + Math.max(0, Number(chars || 0)) > this.policy.maxChars) return false
  return true
}

MiniAMcpWikiRestriction.prototype.charge = function(kind, chars) {
  if (!this._can(kind, chars)) return false
  var searchesBefore = this.usage.searches, readsBefore = this.usage.reads, charsBefore = this.usage.chars
  if (kind === "search") this.usage.searches++
  if (kind === "read") this.usage.reads++
  this.usage.chars += Math.max(0, Number(chars || 0))
  try {
    this._saveState()
    if (this.refChName) $ch(this.refChName).set({ wiki: this.wikiId, kind: "usage" }, { wiki: this.wikiId, expires: this.usage.started + this.policy.window * 1000, policy: sha1(stringify(this.policy, __, "")), usage: clone(this.usage) })
  } catch(e) {
    // Roll back: a failed persist must not leave this charge counted in memory —
    // otherwise a denied call would still silently consume its slice of the budget.
    this.usage.searches = searchesBefore; this.usage.reads = readsBefore; this.usage.chars = charsBefore
    return false
  }
  return true
}

MiniAMcpWikiRestriction.prototype._cooldownActive = function(hash) {
  if (this.refChName) {
    var v
    try { v = $ch(this.refChName).get({ wiki: this.wikiId, kind: "cooldown", hash: hash }) } catch(ignoreGet) { return true }
    return isMap(v) && Number(v.expires || 0) > Date.now()
  }
  return isDef(this.cooldowns[hash]) && Number(this.cooldowns[hash]) > Date.now()
}

function __miniAMcpWikiPageCooldownHash(path) {
  var manager = global.__wikiManager
  if (!manager || !manager._retrievalV2 || manager._retrievalV2.closed) return sha1(String(path))
  var local = path
  if (String(path).startsWith("@")) { var resolved = manager._resolveMountPath(path); if (resolved && resolved.mount) { manager = resolved.mount.manager; local = resolved.localPath } }
  return sha1(manager._getBackendIdentity() + "|" + local)
}

MiniAMcpWikiRestriction.prototype.issue = function(path, passage, consumed) {
  this._purge()
  var hash = __miniAMcpWikiPageCooldownHash(path), pinnedRevision = isMap(passage) ? passage.revision : __
  if (global.__wikiManager && global.__wikiManager._retrievalV2 && !global.__wikiManager._retrievalV2.closed && !isMap(passage)) {
    var revisionDescriptor = global.__wikiManager.open(path)
    if (!revisionDescriptor || revisionDescriptor.error) return __
    pinnedRevision = revisionDescriptor.revision
  }
  // Only a consumed grant can rotate within its existing cooldown and revision.
  if (isDef(consumed)) {
    if (consumed.wiki !== this.wikiId || consumed.path !== path || consumed.pageIdentity !== hash ||
        consumed.revision !== pinnedRevision || !(consumed.expires > Date.now())) return __
  } else if (this._cooldownActive(hash)) return __
  var ref = sha256(this.stateId + "|" + nowNano() + "|" + genUUID()).substring(0, 32)
  var refExpires = Date.now() + this.policy.refTtl * 1000
  var cooldownExpires = Date.now() + this.policy.pageCooldown * 1000
  if (this.refChName) {
    $ch(this.refChName).set({ wiki: this.wikiId, kind: "ref", ref: ref }, { wiki: this.wikiId, path: path, pageIdentity: hash, revision: pinnedRevision, passage: isMap(passage) ? clone(passage) : __, expires: refExpires })
    $ch(this.refChName).set({ wiki: this.wikiId, kind: "cooldown", hash: hash }, { wiki: this.wikiId, expires: cooldownExpires })
  } else {
    this.refs[ref] = { wiki: this.wikiId, path: path, pageIdentity: hash, revision: pinnedRevision, passage: isMap(passage) ? clone(passage) : __, expires: refExpires }
    this.cooldowns[hash] = cooldownExpires
  }
  return ref
}

MiniAMcpWikiRestriction.prototype.consume = function(ref) {
  this._purge()
  if (!isString(ref)) return __
  var grant
  if (this.refChName) {
    var ch = $ch(this.refChName), key = { wiki: this.wikiId, kind: "ref", ref: ref }
    grant = ch.get(key)
    if (isMap(grant)) __miniAMcpWikiChannelUnset(ch, key)
  } else {
    grant = this.refs[ref]
    delete this.refs[ref]
  }
  if (!isMap(grant) || grant.wiki !== this.wikiId) return __
  return Number(grant.expires) > Date.now() ? grant : __
}

function __miniAMcpWikiObserveRestricted(operation, implementation, args) {
  var manager = global.__wikiManager, state = global.__miniAMcpWiki && global.__miniAMcpWiki.restriction
  if (!state || !state.enabled || !manager || !manager._retrievalV2 || toBoolean(manager._config && manager._config.wikitelemetry) !== true) return implementation(args)
  var started = Number(java.lang.System.nanoTime()), result
  try { result = implementation(args); return result }
  finally {
    try {
      var outcome = "error"
      if (isMap(result)) {
        if (result.error === "restricted-query-rejected") outcome = "rejected"
        else if (result.error === "restricted-budget-exhausted") outcome = "quota"
        else if (result.error === "invalid-or-expired-reference") outcome = "invalid_reference"
        else if (result.error === "restricted-unavailable") outcome = "unavailable"
        else if (result.incomplete === true) outcome = "incomplete"
        else if (isArray(result.results)) outcome = result.results.length ? "success" : "zero"
        else if (isString(result.content)) outcome = "success"
        else if (isString(result.title) || isArray(result.backlinks) || isArray(result.graph) || isArray(result.cross)) outcome = "success"
      }
      manager._retrievalV2._recordRestrictedTelemetry(operation,outcome,(Number(java.lang.System.nanoTime())-started)/1000000,global.MiniAWikiRetrievalV2.bytes(stringify(result || {},__,"")))
    } catch(ignoreTelemetry) {}
  }
}
function __miniAMcpWikiRestrictedSearch(args) { return __miniAMcpWikiObserveRestricted("search",__miniAMcpWikiRestrictedSearchImpl,args) }
function __miniAMcpWikiRestrictedRead(args) { return __miniAMcpWikiObserveRestricted("read",__miniAMcpWikiRestrictedReadImpl,args) }
function __miniAMcpWikiRestrictedSearchImpl(args) {
  var state = global.__miniAMcpWiki && global.__miniAMcpWiki.restriction
  if (!state || !state.enabled) return global.__wikiTool.wiki({ operation: "search", query: args.query, limit: args.limit, caseSensitive: args.caseSensitive, regex: args.regex, contextLines: args.contextLines, path: args.path, compact: args.contextLines === 0 })
  var q = isString(args.query) ? args.query.trim() : ""
  if (q.length < state.policy.minQueryChars || !/[A-Za-z0-9\u00c0-\uffff]/.test(q) || /[*?]{2,}|^\*|^\.$/.test(q)) return __miniAMcpWikiRestrictedError("restricted-query-rejected")
  if (/(^|\s)(?:title|heading|prose|content|exact):/i.test(q) || /\s(?:AND|OR|NOT)\s/.test(q) && /[*?]/.test(q)) return __miniAMcpWikiRestrictedError("restricted-query-rejected")
  if (!state._can("search", 0)) return __miniAMcpWikiRestrictedBudgetError(state, "search", 0)
  state._event("search", q)
  var hits
  try {
    var retrievalEngine = isFunction(global.__wikiManager._retrievalEngineFor) ? global.__wikiManager._retrievalEngineFor() : global.__wikiManager._retrievalV2
    if (retrievalEngine) {
      var improved = retrievalEngine.search(q, { limit: state.policy.searchLimit, expandGraph: !!global.__wikiManager._config && global.__wikiManager._config.wikigraphsearchhints === true, maxGraphExpansion: 5, maxGraphEdges: 256, evidenceChars: state.policy.readChars, evidenceLines: state.policy.readLines, __wikiSuppressSource: true })
      if (!improved.ok || improved.outcome === "partial" && !improved.results.length) return __miniAMcpWikiRestrictedError("restricted-unavailable")
      hits = improved.results
    } else hits = global.__wikiManager.search(q, { limit: state.policy.searchLimit, regex: false, caseSensitive: false, contextLines: 0, compact: true, path: "" }) } catch(e) { return __miniAMcpWikiRestrictedError("restricted-unavailable") }
  // Two-phase on purpose: compute every candidate's title/description/char cost and charge
  // the aggregate BEFORE issuing any ref/cooldown. issue() has a side effect (it starts the
  // page's pageCooldown window) — issuing it per-hit inside the loop that decides the final
  // char total, as before, meant a search that ultimately failed the budget check still spent
  // real pages' cooldowns and reference slots on results the caller never received. Computing
  // the total first keeps the original all-or-nothing budget contract (one clean
  // restricted-budget-exhausted error, no partial/truncated success) with no such side effect
  // on rejection. Reference tokens are a fixed-length sha256-truncated hex string (see
  // MiniAMcpWikiRestriction.prototype.issue) so their length can be counted before issuing.
  if (!isArray(hits)) return __miniAMcpWikiRestrictedError("restricted-unavailable")
  var REF_LEN = 32
  var candidates = [], chars = 0
  for (var hi = 0; hi < hits.length && candidates.length < state.policy.searchLimit; hi++) {
    var hit = hits[hi]
    if (!isMap(hit) || !isString(hit.path)) continue
    // Generated navigation exposes mount structure; restricted clients only
    // receive grants for authored pages through the existing opaque flow.
    if (global.__wikiManager._catalog && hit.path === "index.md") continue
    if (state._cooldownActive(__miniAMcpWikiPageCooldownHash(hit.path))) continue
    var title = __miniAMcpWikiSafeChars(hit.title === hit.path ? "Wiki result" : hit.title, state.policy.metaChars)
    // Graph-derived hits are an explicit opt-in in mcp-wiki-safe. Keep their
    // relationship, provenance, digest, and underlying path private; callers
    // receive the same opaque reference flow as for a direct search result.
    // Remove only generated source suffixes on the legacy adapter. Authored
    // page descriptions remain content; generated URLs must not disclose paths.
    var publicDescription = isString(hit.description) ? hit.description : "", sourceField = global.__wikiManager._sourceField
    if (isString(hit[sourceField])) {
      var suffix = " [" + sourceField + ": " + hit[sourceField] + "]"
      while (publicDescription.endsWith(suffix)) publicDescription = publicDescription.substring(0, publicDescription.length - suffix.length)
    }
    var isGraphHint = hit.retrievalMethod === "graph" || isString(hit.description) && hit.description.indexOf("[Related pages (graph") === 0
    var description = __miniAMcpWikiSafeChars(isGraphHint ? "Related page" : publicDescription, Math.max(0, state.policy.metaChars - title.length))
    chars += title.length + description.length + REF_LEN
    candidates.push({ path: hit.path, title: title, description: description, passage: hit.passage })
  }
  if (!state.charge("search", chars)) return __miniAMcpWikiRestrictedBudgetError(state, "search", chars)
  var results = []
  candidates.forEach(function(c) {
    var ref = state.issue(c.path, c.passage)
    if (!ref) return   // lost a race with a cooldown set between the check above and here
    results.push({ title: c.title, description: c.description, reference: ref })
  })
  return { results: results }
}

function __miniAMcpWikiRestrictedReadImpl(args) {
  // "reference" is an alias for "path": search results advertise the opaque token
  // under a "reference" field, so callers -- especially models without native
  // function-calling schemas, which never see the inputSchema's "path" property
  // name -- frequently send it back as "reference" instead. Accept either.
  if (isMap(args) && !isString(args.path) && isString(args.reference)) args.path = args.reference
  var state = global.__miniAMcpWiki && global.__miniAMcpWiki.restriction
  if (!state || !state.enabled) return global.__wikiTool.wiki({ operation: "read", path: args.path, lineStart: args.startLine, lineEnd: args.endLine, section: args.section, countLines: args.countLines, compact: args.compact, maxChars: args.maxChars, charOffset: args.charOffset, revision: args.revision, charStart: args.charStart, charEnd: args.charEnd })
  if (args.countLines === true) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
  var grant = state.consume(args.path)
  if (!grant) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
  if (!state._can("read", 0)) return __miniAMcpWikiRestrictedBudgetError(state, "read", 0)
  state._event("read", grant.path)
  var page
  try { page = global.__wikiManager.read(grant.path) } catch(e) { page = __ }
  if (!isMap(page) || !isString(page.body)) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
  if (isMap(grant.passage)) {
    if (grant.pageIdentity !== __miniAMcpWikiPageCooldownHash(grant.path)) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
    var pin = grant.passage, currentManager = global.__wikiManager, localPath = grant.path
    if (grant.path.startsWith("@")) { var location = currentManager._resolveMountPath(grant.path); if (!location || !location.mount) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference"); currentManager = location.mount.manager; localPath = location.localPath }
    if (!currentManager._retrievalV2 || currentManager._retrievalV2.closed || currentManager._isSearchExcludedPath(localPath) || sha1(String(page.raw)) !== pin.revision || currentManager._retrievalV2._pending()._all || currentManager._retrievalV2._pending()[localPath]) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
    // No caller-controlled passage/range identifiers: the issued selection is private.
    if (isDef(args.section) || isDef(args.startLine) || isDef(args.endLine)) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
    var serving, required, pinnedPage, pinnedPassage
    try {
      serving = currentManager._retrievalV2.acquire()
      pinnedPage = serving.catalog.pages[localPath]; pinnedPassage = serving.catalog.passages[pin.passageId]
      if (!pinnedPage || !pinnedPassage || pin.wikiId !== serving.catalog.wikiId || pinnedPage.revision !== pin.revision || pinnedPassage.path !== localPath || pinnedPassage.revision !== pin.revision || !isNumber(pin.charStart) || !isNumber(pin.charEnd) || !isFinite(pin.charStart) || !isFinite(pin.charEnd) || Math.floor(pin.charStart) !== pin.charStart || Math.floor(pin.charEnd) !== pin.charEnd || pin.charStart < pinnedPassage.charStart || pin.charEnd > pinnedPassage.charEnd || pin.charEnd <= pin.charStart || global.MiniAWikiRetrievalV2.retired(pinnedPage)) throw new Error("invalid-reference")
      required = global.MiniAWikiRetrievalV2.supportRanges(pinnedPage, serving.catalog.passages, pinnedPassage, pin.charStart)
    } catch(e) { return __miniAMcpWikiRestrictedError("invalid-or-expired-reference") }
    finally { if (serving) currentManager._retrievalV2.release(serving) }
    var selected = String(page.raw).substring(pin.charStart, pin.charEnd).split("\n").slice(0, state.policy.readLines).join("\n")
    var content = __miniAMcpWikiSafeChars(selected, state.policy.readChars), incomplete = false, included = []
    // Preserve the answer allocation. Complete support can use only remaining
    // disclosure space; never truncate a header or obtain a separate page quota.
    required.sort(function(a,b){return a.charStart-b.charStart}).forEach(function(range) {
      if (range.charStart >= pin.charStart && range.charEnd <= pin.charEnd) return
      var support = String(page.raw).substring(range.charStart,range.charEnd)
      var proposed = included.concat([support]).join("\n") + "\n" + content
      if (proposed.length > state.policy.readChars || proposed.split("\n").length > state.policy.readLines) { incomplete = true; return }
      included.push(support)
    })
    if (included.length) content = __miniAMcpWikiSafeChars(included.join("\n") + "\n" + content, state.policy.readChars)
    if (!state.charge("read", content.length)) return __miniAMcpWikiRestrictedBudgetError(state, "read", content.length)
    return incomplete ? { content: content, incomplete: true } : { content: content }
  }
  var lines = page.body.split("\n"), start = 0, end = Math.min(lines.length, state.policy.readLines)
  if (isString(args.section) && args.section.trim().length > 0) {
    var wanted = args.section.trim().toLowerCase(), found = -1, level = 7
    for (var i = 0; i < lines.length; i++) { var m = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i]); if (m && m[2].toLowerCase() === wanted) { found = i; level = m[1].length; break } }
    if (found < 0) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
    start = found; end = Math.min(lines.length, start + state.policy.readLines)
    for (var j = found + 1; j < end; j++) { var next = /^(#{1,6})\s+/.exec(lines[j]); if (next && next[1].length <= level) { end = j; break } }
  } else if (isNumber(args.startLine) || isNumber(args.endLine)) {
    start = Math.max(0, (isNumber(args.startLine) ? args.startLine : 1) - 1)
    end = Math.min(lines.length, isNumber(args.endLine) ? args.endLine : start + state.policy.readLines)
    if (end - start > state.policy.readLines || start >= lines.length || end <= start) return __miniAMcpWikiRestrictedError("invalid-or-expired-reference")
  }
  var content = __miniAMcpWikiSafeChars(lines.slice(start, end).join("\n"), state.policy.readChars)
  if (!state.charge("read", content.length)) return __miniAMcpWikiRestrictedBudgetError(state, "read", content.length)
  return { content: content }
}

function __miniAMcpWikiBuildConfig(args, options) {
  args = isMap(args) ? args : {}
  options = isMap(options) ? options : {}

  var backend = isDef(args.wikibackend) ? String(args.wikibackend).toLowerCase().trim() : "fs"
  if (backend === "https") backend = "http"
  if (["fs", "s3", "es", "s3fs", "http"].indexOf(backend) < 0) backend = "fs"

  var access = isString(options.access) ? options.access.toLowerCase().trim() : "ro"
  if (access !== "rw") access = "ro"
  if (toBoolean(options.readonly) === true) access = "ro"

  var wikiGraphHintCap = Number(args.wikigraphhintcap)
  var wikiGraphFalkorHost = isString(args.wikigraphfalkorhost) && args.wikigraphfalkorhost.trim().length > 0
    ? args.wikigraphfalkorhost.trim() : __
  var wikiGraphFalkorPort = Number(args.wikigraphfalkorport)

  var cfg = {
    access              : access,
    backend             : backend,
    indexdir            : isString(args.wikiindexdir) && args.wikiindexdir.trim().length > 0 ? args.wikiindexdir.trim() : __,
    wikilexical         : isDef(args.wikilexical) ? args.wikilexical : __,
    wikiretrievalv2      : args.wikiretrievalv2,
    wikiontology         : args.wikiontology,
    wikiunifiedretrieval : args.wikiunifiedretrieval,
    wikitelemetry: args.wikitelemetry,
    wikiretrievalconfig  : args.wikiretrievalconfig,
    s3artifactprefix    : isString(args.wikis3artifactprefix) && args.wikis3artifactprefix.trim().length > 0 ? args.wikis3artifactprefix.trim() : __,
    s3artifactbundle    : toBoolean(args.s3artifactbundle) === true,
    wikihttpindexurl    : isString(args.wikihttpindexurl) && args.wikihttpindexurl.trim().length > 0 ? args.wikihttpindexurl.trim() : __,
    wikihttptimeout     : isNumber(Number(args.wikihttptimeout)) ? Number(args.wikihttptimeout) : 30000,
    wikiartifactrefreshsecs: isNumber(Number(args.wikiartifactrefreshsecs)) ? Number(args.wikiartifactrefreshsecs) : 0,
    wikimetacache       : isDef(args.wikimetacache) ? toBoolean(args.wikimetacache) : true,
    wikisourceurl       : isString(args.wikisourceurl) && args.wikisourceurl.trim().length > 0 ? args.wikisourceurl.trim() : __,
    wikisourcefield     : isString(args.wikisourcefield) && args.wikisourcefield.trim().length > 0 ? args.wikisourcefield.trim() : __,
    wikisourceinline    : toBoolean(args.wikisourceinline) === true,
    graphBuildOverrides : __miniAWikiConfigFromArgs(args).graphBuildOverrides,
    usegraph            : (isDef(args.usewikigraph) ? toBoolean(args.usewikigraph) : false) || isString(wikiGraphFalkorHost),
    wikigraphcommunity  : isString(args.wikigraphcommunity) && args.wikigraphcommunity.trim().length > 0 ? args.wikigraphcommunity.trim() : __,
    wikigraphsearchhints: isDef(args.wikigraphsearchhints) ? toBoolean(args.wikigraphsearchhints) : true,
    wikigraphmounts     : isDef(args.wikigraphmounts) ? toBoolean(args.wikigraphmounts) : true,
    wikigraphhintcap    : isNumber(wikiGraphHintCap) && wikiGraphHintCap > 0 ? wikiGraphHintCap : 5,
    wikimountgraphttlms : isNumber(Number(args.wikimountgraphttlms)) ? Number(args.wikimountgraphttlms) : 60000,
    wikigraphcross      : isDef(args.wikigraphcross) ? toBoolean(args.wikigraphcross) : true,
    wikigraphcrossjoin  : isString(args.wikigraphcrossjoin) && args.wikigraphcrossjoin.trim().length > 0 ? args.wikigraphcrossjoin.trim() : "link,tag,alias,concept",
    wikigraphcrosscap   : isNumber(Number(args.wikigraphcrosscap)) ? Number(args.wikigraphcrosscap) : 5,
    wikigraphcrossdepth : isNumber(Number(args.wikigraphcrossdepth)) ? Number(args.wikigraphcrossdepth) : 1,
    wikigraphcrossmaxdf : isNumber(Number(args.wikigraphcrossmaxdf)) ? Number(args.wikigraphcrossmaxdf) : 0.25,
    wikigraphcrossminkeylen: isNumber(Number(args.wikigraphcrossminkeylen)) ? Number(args.wikigraphcrossminkeylen) : 3,
    wikigraphproximity  : toBoolean(args.wikigraphproximity) === true,
    wikigraphimplicitlinks: isDef(args.wikigraphimplicitlinks) ? toBoolean(args.wikigraphimplicitlinks) : true,
    wikigraphautoreconcile: isDef(args.wikigraphautoreconcile) ? toBoolean(args.wikigraphautoreconcile) : true,
    wikigraphautoreconcilemaxpages: isNumber(Number(args.wikigraphautoreconcilemaxpages)) && isDef(args.wikigraphautoreconcilemaxpages) ? Number(args.wikigraphautoreconcilemaxpages) : 200,
    wikigraphautosave   : isString(args.wikigraphautosave) && args.wikigraphautosave.trim().length > 0 ? args.wikigraphautosave.trim() : "always",
    wikigraphsavedebouncems: isNumber(Number(args.wikigraphsavedebouncems)) ? Number(args.wikigraphsavedebouncems) : 5000,
    wikilintstreamthreshold: isNumber(Number(args.wikilintstreamthreshold)) ? Number(args.wikilintstreamthreshold) : 2000,
    wikilintmaxpairs    : isNumber(Number(args.wikilintmaxpairs)) ? Number(args.wikilintmaxpairs) : 250000,
    wikigraphfalkor     : {
      host : wikiGraphFalkorHost,
      port : isNumber(wikiGraphFalkorPort) ? wikiGraphFalkorPort : 6379,
      graph: isString(args.wikigraphfalkorgraph) && args.wikigraphfalkorgraph.trim().length > 0 ? args.wikigraphfalkorgraph.trim() : "mini_a_wiki",
      user : isString(args.wikigraphfalkoruser) && args.wikigraphfalkoruser.trim().length > 0 ? args.wikigraphfalkoruser.trim() : __,
      pass : isString(args.wikigraphfalkorpass) && args.wikigraphfalkorpass.trim().length > 0 ? args.wikigraphfalkorpass.trim() : __
    }
  }

  return __miniAWikiConfigFromArgs(merge(args, { wikibackend: backend }), cfg)
}

function __miniAMcpWikiDefaultLabel(args, cfg) {
  args = isMap(args) ? args : {}
  cfg = isMap(cfg) ? cfg : {}

  if (isString(args.label) && args.label.trim().length > 0) return args.label.trim()
  if (cfg.backend === "s3") {
    if (isString(args.wikibucket) && args.wikibucket.length > 0) return "s3://" + args.wikibucket + "/" + args.wikiprefix
    return "S3 wiki"
  }
  if (cfg.__catalog) return "Wiki Mount Catalog"
  if (cfg.backend === "http") return cfg.url || "HTTP wiki"
  return cfg.root || "wiki"
}

function __miniAMcpWikiCreateTool(cfg, wikiManager) {
  var toolRoot = isString(cfg.root) && cfg.root.trim().length > 0 ? cfg.root.trim() : "."
  // MiniUtilsTool requires a directory, while the wiki backend also accepts
  // ZIP/OKT files as read-only roots. The helper is only the MCP facade, so
  // use the bundle's parent directory in that case.
  if (cfg.backend === "fs" && /\.(zip|okt)$/i.test(toolRoot)) {
    var rootFile = new java.io.File(toolRoot)
    if (rootFile.isFile()) {
      var parent = rootFile.getCanonicalFile().getParentFile()
      if (parent) toolRoot = String(parent.getCanonicalPath())
    }
  }
  // The facade needs a local root for its general utility initialization, but
  // HTTP wiki reads are routed exclusively through _wikiManager.
  if (cfg.backend === "http") toolRoot = "."
  var tool = new MiniUtilsTool({
    root     : toolRoot,
    readwrite: String(cfg.access || "").toLowerCase() === "rw"
  })
  tool._wikiManager = wikiManager
  // Only the normal read-only MCP opts into the agentic defaults. The safe
  // server owns a stricter opaque-reference contract and keeps its own path.
  tool._wikiAgenticRetrieval = cfg.agenticRetrieval === true
  return tool
}

// Same opt-in precedence as oJobMCP.yaml's per-tool-call audit (args.audit,
// falling back to env OJOB_MCP_AUDIT): args.audit is a raw/uncoerced value
// here since Init's check.in only declares it as default(__).
function __miniAMcpWikiAuditEnabled(args) {
  var raw = isDef(args.audit) ? args.audit : (getEnv("OJOB_MCP_AUDIT") || "false")
  return toBoolean(raw) === true
}

// Backend-resolved retrieval audit: logs every page actually fetched from a
// remote wiki store (s3/http/es), independent of and complementary to
// oJobMCP.yaml's per-tool-call audit -- which only sees the top-level MCP
// tool call, not internal fetches made while serving search/lint/list/etc.
function __miniAMcpWikiBuildAuditFn(auditEnabled, logPrefix) {
  if (!auditEnabled) return function() {}
  return function(event) {
    try { log("[audit] " + logPrefix + " retrieve " + af.toSLON({ backend: event.backend, id: event.identifier, path: event.path, ok: event.ok, bytes: event.bytes })) } catch(e) {}
  }
}

function __miniAMcpWikiBuildLoggerFn(auditEnabled, logPrefix) {
  if (!auditEnabled) return function(level, msg) {
    // Operator migration warnings must remain visible without enabling audit
    // logging. STDERR preserves the JSON-RPC stream on STDOUT.
    if (level === "warn" && (String(msg).indexOf("wikiretrievalv2=true requested") >= 0 || String(msg).indexOf("mount failed for @") >= 0)) java.lang.System.err.println("[" + logPrefix + "] " + msg)
  }
  return function(level, msg) {
    if (level == "warn") {
      try { logWarn("[" + logPrefix + "] " + level + ": " + msg) } catch(e) {}
    } else {
      try { log("[" + logPrefix + "] " + level + ": " + msg) } catch(e) {}
    }
  }
}

// Resolve explicitly configured guides within each successfully attached wiki.
function __miniAMcpWikiGuides(manager, primaryGuide) {
  var guides = Object.create(null)
  manager.resolveWikiSelection("*").targets.forEach(function(target) {
    var value = target.mounted ? target.manager._config.wikiguide : primaryGuide
    if (isUnDef(value)) return
    try {
      var folder = isString(value) && /[\\/]$/.test(value.trim())
      var path = __miniAWikiNormalizePath(value, { allowDirectory: folder, requireMarkdown: !folder })
      if (target.manager._catalog || target.manager._isHiddenPath(path) || path.split("/").some(function(part) { return part.startsWith(".") })) {
        throw new Error("expected a visible path in a configured wiki")
      }
      var entry = folder ? path + "/SKILL.md" : path
      guides[target.name] = { manager: target.manager, folder: folder ? path : __, entry: entry, path: (target.mounted ? target.mount.prefix : "") + entry }
    } catch(e) {
      printErrnl("[mcp-wiki] Invalid wikiguide for " + target.name + ": " + __miniAErrMsg(e))
    }
  })
  return guides
}

// Static HTTP exports can carry a V2 catalogue without a legacy Lucene index.
function __miniAMcpWikiGuidePaths(manager, prefix) {
  if (manager._backendType === "http") {
    manager._refreshRetrievalMode()
    var retrieval = manager._retrievalV2
    if (retrieval) {
      var snapshot = retrieval.acquire()
      try {
        return Object.keys(retrieval._resolveCatalogue(snapshot.dir, snapshot.manifest).pages)
      } finally {
        retrieval.release(snapshot)
      }
    }
  }
  return manager._safeListPages(prefix)
}

// Snapshot visible Markdown from the selected folder for OpenAF's skill manifest.
function __miniAMcpWikiGuideSkill(guide, mcp) {
  var prefix = guide.folder + "/"
  var paths = __miniAMcpWikiGuidePaths(guide.manager, prefix).filter(function(path) {
    return path.startsWith(prefix) && !path.substring(prefix.length).split("/").some(function(part) { return part.startsWith(".") })
  })
  if (paths.indexOf(guide.entry) < 0) {
    if (guide.manager._backend.type === "fs") throw new Error("SKILL.md is missing from the selected folder")
    paths.unshift(guide.entry)
  }
  if (paths.length > 512) throw new Error("skill exceeds the file limit")
  var files = Object.create(null)
  var remaining = mcp.skillFileLimit
  paths.forEach(function(path) {
    if (__miniAWikiNormalizePath(path, { requireMarkdown: true }) !== path) throw new Error("invalid skill path")
    var raw = guide.manager._backend.read(path)
    if (!isString(raw)) throw new Error("could not read " + path.substring(prefix.length))
    remaining -= af.fromString2Bytes(raw, "UTF-8").length
    if (remaining < 0) throw new Error("skill exceeds the byte limit")
    files[path.substring(prefix.length)] = raw
  })
  var metadata = mcp.parseSkillFrontmatter(af.fromString2Bytes(files["SKILL.md"], "UTF-8"), guide.folder)
  if (!isMap(metadata)) throw new Error("invalid SKILL.md frontmatter")
  var name = metadata.name
  if (!isString(name) || name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error("invalid SKILL.md name")
  if (!isString(metadata.description) || !metadata.description.trim() || metadata.description.length > 1024) {
    throw new Error("invalid SKILL.md description")
  }
  return { name: name, files: files }
}

// Keep legacy transports and older oJob-common installations tools-only.
function __miniAMcpSkillSupport(args, enabled) {
  var modern = isDef(args.modern) ? args.modern : getEnv("OJOB_MCP_MODERN")
  if (toBoolean(modern) !== true || toBoolean(enabled) === false) return
  ow.loadServer()
  var mcp = ow.server.mcp
  if (isMap(mcp) && isFunction(mcp.createSkillCatalog) && isFunction(mcp.withSkills) &&
      isFunction(mcp.parseSkillFrontmatter) && isDef(ow.oJob) && isFunction(ow.oJob.getJob) &&
      isMap(ow.oJob.getJob("Prepare MCP Skills"))) return mcp
}

// Serve the descriptor's own skills only when both MCP layers support publishing.
function __miniAMcpWikiSkills(args, info, safe) {
  info.skills = []
  var mcp = __miniAMcpSkillSupport(args, args.wikimcpskills)
  if (!mcp) return
  if (safe) {
    var name = "mini-a-wiki-safe-retrieval"
    var procedure = info.restriction.enabled
      ? "Search using specific terms, names or aliases. Choose a relevant hit and promptly pass its opaque reference to read once. Read returns a bounded excerpt. If the result is incomplete, expired or budget-limited, explain what evidence is missing. Cite the returned title when it identifies the evidence."
      : "Search using specific terms, names or aliases. Pass the returned page path to read. Read the relevant section or line range and cite that page. Report any gaps in the retrieved evidence."
    info.skills.push({ name: name, files: { "SKILL.md": [
      "---", "name: " + name, "description: Answer questions with the wiki search and read tools.",
      "---", "", "# Look up evidence", "", "Use the tool names advertised by this connection.", "", procedure, ""
    ].join("\n") } })
    return
  }
  var generic = "mini-a-wiki-retrieval"
  info.skills.push(__miniAPath("skills/" + generic))
  var names = Object.create(null)
  names[generic] = true
  Object.keys(info.guides).forEach(function(wiki) {
    var guide = info.guides[wiki]
    if (isUnDef(guide.folder)) return
    try {
      var source = __miniAMcpWikiGuideSkill(guide, mcp)
      if (names[source.name]) throw new Error("duplicate skill name " + source.name)
      names[source.name] = true
      info.skills.push(source)
    } catch(e) {
      printErrnl("[mcp-wiki] Could not publish guide for " + wiki + " (" + guide.folder + "): " + __miniAErrMsg(e))
    }
  })
}

// Add guide pointers to the reader's ordinary context response.
function __miniAMcpWikiContext(args) {
  var result = global.__wikiTool.wiki({ operation: "context", wiki: args.wiki, path: args.path })
  var guides = global.__miniAMcpWiki.guides
  if (isMap(result) && isArray(result.wikis)) {
    result.wikis.forEach(function(wiki) {
      if (guides[wiki.name]) wiki.guidePath = guides[wiki.name].path
    })
  }
  return result
}

// Find the lines below one exact heading. Code fences do not contain headings.
function __miniAMcpWikiSection(lines, title) {
  var wanted = String(title).replace(/^#{1,6}\s+/, "").trim().toLowerCase()
  var fence
  var headings = []
  lines.forEach(function(line, index) {
    var mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (mark) {
      if (isUnDef(fence)) fence = mark[1]
      else if (mark[1].charAt(0) === fence.charAt(0) && mark[1].length >= fence.length) fence = __
      return
    }
    var heading = isUnDef(fence) ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null
    if (heading) headings.push({ line: index, level: heading[1].length, title: heading[2].toLowerCase() })
  })
  var found = headings.filter(function(heading) { return heading.title === wanted })
  if (found.length !== 1) return { error: found.length ? "ambiguous-section" : "section-not-found", matches: found.length }
  var next = headings.filter(function(heading) { return heading.line > found[0].line && heading.level <= found[0].level })[0]
  return { start: found[0].line + 1, end: next ? next.line : lines.length }
}

// Build the new page text for exactly one way of editing.
function __miniAMcpWikiChange(raw, args) {
  var modes = [isString(args.oldText), isString(args.section), isString(args.append)].filter(function(used) { return used })
  if (modes.length !== 1) return { error: "invalid-edit", message: "Use oldText with newText, section with content, or append." }
  if (isString(args.append)) return { text: raw.replace(/\n*$/, "\n") + "\n" + args.append.replace(/\n*$/, "\n") }
  if (isString(args.section)) {
    if (!isString(args.content)) return { error: "invalid-edit", message: "section needs content." }
    var lines = raw.split("\n")
    var range = __miniAMcpWikiSection(lines, args.section)
    if (range.error) return range
    var body = args.content.replace(/^\n+|\n+$/g, "")
    return { text: lines.slice(0, range.start).concat("", body.length ? [body, ""] : [], lines.slice(range.end)).join("\n") }
  }
  if (!isString(args.newText) || args.oldText.length === 0) return { error: "invalid-edit", message: "oldText needs text, and newText is required (it can be empty)." }
  var count = raw.split(args.oldText).length - 1
  if (count === 0) return { error: "text-not-found", message: "oldText must match the page exactly. Read the page again." }
  if (count > 1 && args.replaceAll !== true) return { error: "text-not-unique", matches: count, message: "Add surrounding text, or set replaceAll." }
  return { text: raw.split(args.oldText).join(args.newText), replaced: count }
}

// Run a change of the maintenance server. Its revision is optional, so existing callers keep working.
function __miniAMcpWikiGuarded(path, revision, change) {
  var wm = global.__wikiManager
  if (!isString(revision) || revision.length === 0 || wm._access !== "rw" || String(path).trim().charAt(0) === "@") return change()
  var lock
  try {
    var page = __miniAWikiNormalizePath(path, { requireMarkdown: true })
    if (wm._backendType === "fs") lock = __miniAWikiWriterLock(wm._backend.root)
    var current = wm.read(page)
    if (!isObject(current)) return { ok: false, error: "page-not-found", path: page }
    if (revision !== sha1(String(current.raw || ""))) return { ok: false, error: "stale-revision", path: page, message: "The page changed. Read it again before changing it." }
    return change()
  } catch(e) {
    return { ok: false, error: __miniAErrMsg(e) }
  } finally {
    if (lock) lock.release()
  }
}

// Replace the text below one exact heading of an existing page.
function __miniAMcpWikiWriteSection(path, section, content) {
  var wm = global.__wikiManager
  if (wm._access !== "rw" || String(path).trim().charAt(0) === "@") return wm.write(path, content, __, { section: section })
  var current = wm.read(path)
  if (!isObject(current)) return { ok: false, error: "page-not-found", path: path }
  var change = __miniAMcpWikiChange(String(current.raw || ""), { section: section, content: content })
  return change.error ? Object.assign({ ok: false, path: path }, change) : wm.write(path, change.text)
}

// Change one page of the primary wiki. Existing pages need the revision that read returned, so a
// change made by someone else is never overwritten. The check and the write share one lock.
function __miniAMcpWikiEdit(action, args) {
  var wm = global.__wikiManager
  if (wm._access !== "rw" || wm._catalog) return { ok: false, error: "wiki-read-only" }
  var page = function(value) {
    var path = __miniAWikiNormalizePath(value, { requireMarkdown: true })
    if (wm._isHiddenPath(path) || path.split("/").some(function(part) { return part.charAt(0) === "." })) throw new Error("hidden path: " + path)
    return path
  }
  var lock
  try {
    if (String(args.path).trim().charAt(0) === "@") return { ok: false, error: "wiki-read-only", message: "Mounted wikis cannot be changed." }
    var path = action === "create_section" ? String(args.path) : page(args.path)
    if (wm._backendType === "fs") lock = __miniAWikiWriterLock(wm._backend.root)
    if (action === "create_section") return wm.init(path)

    var current = wm.read(path)
    var raw = isObject(current) ? String(current.raw || "") : __
    if (action === "create") {
      if (isDef(raw)) return { ok: false, error: "page-exists", path: path, message: "Use edit or replace." }
    } else {
      if (isUnDef(raw)) return { ok: false, error: "page-not-found", path: path }
      if (!isString(args.revision) || args.revision.length === 0) return { ok: false, error: "revision-required", path: path, message: "Read the page first and send its revision." }
      if (args.revision !== sha1(raw)) return { ok: false, error: "stale-revision", path: path, message: "The page changed. Read it again before editing." }
    }

    if (action === "delete") {
      var links = wm.backlinks(path)
      var deleted = wm.delete(path)
      if (deleted.ok === true && isMap(links) && links.count > 0) {
        deleted.brokenLinks = links.backlinks.slice(0, 50).map(function(link) { return link.path })
        deleted.brokenLinksTotal = links.count
      }
      return deleted
    }
    if (action === "move") {
      var to = page(args.to)
      if (isObject(wm.read(to))) return { ok: false, error: "page-exists", path: to }
      return wm.move(path, to, { leaveRedirect: args.leaveRedirect === true, overwrite: false })
    }

    var text = args.content
    var change = {}
    if (action === "edit") {
      change = __miniAMcpWikiChange(raw, args)
      if (change.error) return Object.assign({ ok: false, path: path }, change)
      text = change.text
    }
    if (!isString(text) || text.trim().length === 0) return { ok: false, error: "content-required", path: path }
    var saved = wm.write(path, text)
    if (!isObject(saved) || saved.ok !== true) return saved
    // Return the next revision, so several edits do not need a read in between.
    var out = { ok: true, path: path, revision: sha1(String(wm.read(path).raw || "")) }
    if (isDef(change.replaced)) out.replaced = change.replaced
    return out
  } catch(e) {
    return { ok: false, error: __miniAErrMsg(e) }
  } finally {
    if (lock) lock.release()
  }
}

// Initialize the selected wiki manager, tool and retrieval profile.
function __miniAMcpWikiInit(args, options) {
  args = isMap(args) ? args : {}
  options = isMap(options) ? options : {}

  var restricted = toBoolean(args.wikirestrict) === true
  if (restricted) {
    options.access = "ro"
    options.readonly = true
  }
  var cfg = __miniAWikiPrimaryConfig(__miniAMcpWikiBuildConfig(args, options), args.wikiroot, args.wikimounts)
  cfg.agenticRetrieval = options.agenticRetrieval === true
  // Modern skill discovery never needs an empty-library scan or mount counts.
  if (options.boundedStartup === true && cfg.access === "ro") {
    cfg.skipBootstrap = true
    cfg.deferMountCounts = true
  }
  if (restricted) {
    cfg.access = "ro"
    // Restricted retrieval never enables graph traversal implicitly. The safe
    // server may explicitly opt in, while still returning graph hits only as
    // opaque read references through the restricted search result filter.
    cfg.wikigraphsearchhints = options.allowRestrictedGraphHints === true && toBoolean(args.usewikigraph) === true
    // A citation URL embeds the real page path -- exactly what restricted mode's
    // opaque-reference contract exists to hide. Never let wikisourceurl leak it.
    delete cfg.wikisourceurl
    cfg.suppressSourceLinks = true
  }
  // Registers the Handlebars helper sets (addOpenAFHelpers/addConditionalHelpers) so
  // oJobMCP's tplDesc templification of tool descriptions ({{#if ($wikiHasSourceUrl)}}...)
  // can use them too, not just wikisourceurl page-URL templates.
  __miniAWikiEnsureTemplateHelpers()
  // Tool descriptions read live global.__wikiManager state through these two helpers
  // rather than through args.wikisourceurl/args.wikisourcefield directly: oJobMCP's
  // httpdMCP job renders descriptions against its own args snapshot, which does not see
  // mutations this Init job makes to args, nor OAF_MINI_A_WIKI_SOURCE_URL (an env var
  // MiniAWikiManager.configure() itself resolves, invisible to args either way).
  ow.template.addHelper("$wikiHasSourceUrl", function() { return isObject(global.__wikiManager) && !restricted })
  ow.template.addHelper("$wikiSourceField", function() { return isObject(global.__wikiManager) && isString(global.__wikiManager._sourceField) ? global.__wikiManager._sourceField : "sourceUrl" })

  // Opt-in mount catalog hint for tool descriptions; never in restricted mode, which hides wiki structure.
  var mountsHintEnabled = !restricted && toBoolean(args.wikimountshint) === true
  var mountsHintMax = isDef(args.wikimountshintmax) ? Number(args.wikimountshintmax) : 12
  ow.template.addHelper("$wikiMountsHint", function() {
    if (!mountsHintEnabled || !isObject(global.__wikiManager) || !isFunction(global.__wikiManager.mountHintText)) return ""
    var text = ""
    try { text = global.__wikiManager.mountHintText(mountsHintMax) } catch(e) {}
    return text.length > 0 ? " " + text : ""
  })
  var restriction = restricted ? new MiniAMcpWikiRestriction(args, cfg) : { enabled: false }
  var logPrefix = isString(options.logPrefix) ? options.logPrefix : "mcp-wiki"
  var auditEnabled = __miniAMcpWikiAuditEnabled(args)

  // Report a missing local root before the wiki manager can create it.
  var localRoot = cfg.backend === "fs" && cfg.__catalog !== true ? cfg.root || "." : __
  var missingRoot = isDef(localRoot) && !io.fileExists(localRoot)
  var rootHint = " Set wikiroot to the wiki path as seen by the server (inside the container when using Docker)."
  if (missingRoot) {
    printErrnl("[" + logPrefix + "] Wiki path does not exist: " + localRoot + "." + rootHint)
  }

  global.__wikiManager = __miniAWikiCreatePrimary(cfg,
    __miniAMcpWikiBuildLoggerFn(auditEnabled, logPrefix),
    __miniAMcpWikiBuildAuditFn(auditEnabled, logPrefix))
  global.__wikiTool = __miniAMcpWikiCreateTool(cfg, global.__wikiManager)

  // Empty wikis are valid, but an empty directory may be the wrong mount.
  if (isDef(localRoot) && !missingRoot) {
    if (global.__wikiTool._initialized !== true) {
      printErrnl("[" + logPrefix + "] Could not open wiki path: " + localRoot + ". Check that it is readable and is a wiki directory or a supported ZIP/OKT archive." + rootHint)
    } else if (!cfg.deferMountCounts) {
      try {
        if (global.__wikiManager._safeListPages("").length === 0) {
          printErrnl("[" + logPrefix + "] No wiki Markdown pages found at: " + localRoot + "." + rootHint)
        }
      } catch(e) {
        printErrnl("[" + logPrefix + "] Could not list wiki pages at: " + localRoot + ". " + __miniAErrMsg(e) + rootHint)
      }
    }
  }

  args.label = __miniAMcpWikiDefaultLabel(args, cfg)

  global.__miniAMcpWiki = {
    access: cfg.access,
    config: cfg,
    label : args.label,
    restriction: restriction,
    logPrefix: logPrefix
  }

  if (restricted) printErrnl("[" + logPrefix + "] restricted retrieval active (profile: " + restriction.profile + "; wiki namespace: " + restriction.wikiId + "; " + (restriction.statePath ? "persistent state" : "process-only state") + "; tools: search, read)")

  return global.__miniAMcpWiki
}

// The Java object is shared across OpenAF library scopes in this JVM. It is not
// a distributed lock; channel providers must not be advertised as CAS by inference.
if (!global.__miniAWikiRestrictionLock) global.__miniAWikiRestrictionLock = new java.util.concurrent.locks.ReentrantLock()
;["charge", "issue", "consume", "_can"].forEach(function(name) {
  var implementation = MiniAMcpWikiRestriction.prototype[name]
  MiniAMcpWikiRestriction.prototype[name] = function() {
    var lock = global.__miniAWikiRestrictionLock
    if (!lock.tryLock(1, java.util.concurrent.TimeUnit.SECONDS)) return name === "charge" || name === "_can" ? false : __
    try { return implementation.apply(this, arguments) }
    catch(e) { return name === "charge" || name === "_can" ? false : __ }
    finally { lock.unlock() }
  }
})
