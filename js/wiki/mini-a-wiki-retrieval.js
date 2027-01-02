// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

// Author: OpenAF
// License: Apache 2.0
// Derived passage serving. Markdown remains the only editable authority.
var MiniAWikiRetrievalV2 = function(manager, config, preserveLegacyRanking) {
  this.manager = manager
  var legacyRank = manager.knowledgeRank
  loadLib(__miniAPath("js/wiki/mini-a-wiki-knowledge.js"))
  global.__miniAWikiKnowledge.install(manager)
  // Loading V2 must not add relevance scores or rerank an unpublished V1 wiki.
  // Preserve an existing legacy/custom ranker, including its absence.
  if (preserveLegacyRanking === true) manager.knowledgeRank = legacyRank
  this.config = MiniAWikiRetrievalV2.config(config)
  this.root = manager._getIndexRoot() + "/.mini-a-wiki-serving"
  this.lock = new java.util.concurrent.locks.ReentrantLock()
  this._resourceSlots=new java.util.concurrent.Semaphore(3)
  this._pendingClosures=new java.util.concurrent.ConcurrentLinkedQueue()
  this.serving = []; this.cache = {}; this.cacheOrder = []; this.cacheSizes = {}; this.cacheBytes = 0
  this.analyzers = java.util.Collections.synchronizedMap(new java.util.IdentityHashMap())
  this.closed = false
  this.metrics = { readerOpens: 0, resourceCloseFailures: 0, cacheHits: 0, cacheMisses: 0, bodyReads: 0, bytesRead: 0, parsedPages: 0, validationBlockReads: 0, validationBlockBytes: 0, validationReusedPages: 0, catalogueShardReads: 0, catalogueShardBytes: 0, catalogueLookups: 0 }
  this.metrics.catalogueCacheHits = 0; this.metrics.catalogueCacheMisses = 0; this.metrics.cacheEvictions = 0
  var closeFailures=new java.util.concurrent.atomic.AtomicLong(0)
  this._closeFailures=closeFailures
  Object.defineProperty(this.metrics,"resourceCloseFailures",{enumerable:true,get:function(){return Number(closeFailures.get())}})
  try {
    this.configuredAnalysis = this._analysisDescriptor(manager._lexicalConfig)
    this.indexContract = this.configuredAnalysis.indexContract
    this.fingerprint = this.configuredAnalysis.fingerprint
  } catch(capabilityError) { this.capabilityError = __miniAErrMsg(capabilityError); this.indexContract = { unavailable: true } }
}
// JSON object member order is not part of the frontmatter binding. Preserve
// array order and scalar types while comparing nested metadata from disk.
MiniAWikiRetrievalV2.sameMetadata = function(left, right) {
  if (left === right) return true
  if (isArray(left) || isArray(right)) {
    return isArray(left) && isArray(right) && left.length === right.length && left.every(function(value, index) {
      return MiniAWikiRetrievalV2.sameMetadata(value, right[index])
    })
  }
  if (!isMap(left) || !isMap(right)) return false
  var keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every(function(key) {
    return Object.prototype.hasOwnProperty.call(right, key) && MiniAWikiRetrievalV2.sameMetadata(left[key], right[key])
  })
}
MiniAWikiRetrievalV2.validatePageMetadata = function(path, parsed, metadata, page) {
  var fields = []
  if (!MiniAWikiRetrievalV2.sameMetadata(parsed.outline, page.outline)) fields.push("outline")
  if (!MiniAWikiRetrievalV2.sameMetadata(metadata, page.metadata)) fields.push("metadata")
  if (page.title !== (metadata.title || path)) fields.push("title")
  if (page.description !== (metadata.description || "")) fields.push("description")
  if (fields.length) {
    var error = new Error("page-metadata-binding-failure")
    // Keep the stable error code; report identifiers without disclosing body or metadata values.
    error.bindingFailure = { page: path, fields: fields }
    throw error
  }
}
// Request coordinator only: no mutable reader resources or synthetic publication.
MiniAWikiRetrievalV2.coordinator = function(manager) {
  var coordinator = Object.create(MiniAWikiRetrievalV2.prototype)
  coordinator.manager = manager
  coordinator.config = MiniAWikiRetrievalV2.config(manager._config.wikiretrievalconfig)
  coordinator.closed = false
  return coordinator
}
MiniAWikiRetrievalV2.config = function(value) {
  if (isString(value)) value = af.fromJSSLON(value)
  if (isUnDef(value)) value = {}
  if (!isMap(value)) throw new Error("wikiretrievalconfig must be a SLON/JSON object")
  var defaults = { readPolicy: "auto", passageChars: 1400, cacheBytes: 8388608, maxArtifactBytes: 268435456, maxArtifactFiles: 100000, maxMillis: 15000, telemetryFlushQueries: 16, telemetryRetentionDays: 30, linkImmutableFiles: true, sharedBlockStore: false, telemetrySampleQueries: false }
  Object.keys(value).forEach(function(k) {
    if (k === "readPolicy") { if (value[k] !== "auto" && value[k] !== "strict") throw new Error("Invalid wikiretrievalconfig option: " + k); defaults[k] = value[k]; return }
    if (k === "bundlePath") { if (!isString(value[k]) || !value[k].trim().length || value[k].length > 4096) throw new Error("Invalid wikiretrievalconfig option: " + k); defaults[k] = value[k]; return }
    if (k === "linkImmutableFiles" || k === "sharedBlockStore" || k === "telemetrySampleQueries") { if (!isBoolean(value[k])) throw new Error("Invalid wikiretrievalconfig option: " + k); defaults[k] = value[k]; return }
    if (isUnDef(defaults[k]) || !isFinite(Number(value[k])) || Number(value[k]) !== Math.floor(Number(value[k])) || Number(value[k]) < 1) throw new Error("Invalid wikiretrievalconfig option: " + k)
    defaults[k] = Number(value[k])
  })
  if (defaults.telemetryFlushQueries > 1000 || defaults.telemetryRetentionDays > 365 || defaults.passageChars < 64 || defaults.passageChars > 16000 || defaults.cacheBytes > 268435456 || defaults.maxArtifactBytes > 2147483647 || defaults.maxArtifactFiles > 1000000 || defaults.maxMillis > 120000) throw new Error("wikiretrievalconfig exceeds supported bounds")
  return defaults
}
// A reader's analysis belongs to its pinned generation, never to mutable manager state.
MiniAWikiRetrievalV2.prototype._analysisDescriptor = function(lexical, overrides) {
  if (!this.manager._ensureLucene()) throw new Error("lucene-unavailable")
  var options = this.manager._luceneLexicalOptions(lexical)
  if (overrides) {
    options.asciiFolding = overrides.enhancedAsciiFolding
    options.shingles = clone(overrides.shingles)
    options.characterNGrams = clone(overrides.characterNGrams)
  }
  var effective = ow.ch.__types.searchdb.__lexicalOptions(options), analyzer
  try {
    analyzer = this._analyzer(lexical, effective)
    var contract = { analyzer: String(this.analyzers.get(analyzer).get(0).getClass().getName()), exactAnalyzer: "org.apache.lucene.analysis.standard.StandardAnalyzer", analysisVersion: MiniAWikiRetrievalV2.majorMinorVersion(Packages.org.apache.lucene.util.Version.LATEST), enhancedAsciiFolding: effective.asciiFolding, shingles: {enabled:effective.shingles.enabled,minSize:effective.shingles.minSize,maxSize:effective.shingles.maxSize}, characterNGrams: {enabled:effective.characterNGrams.enabled,minGram:effective.characterNGrams.minGram,maxGram:effective.characterNGrams.maxGram} }
    var fields = ["prose", "title", "heading", "exact"]
    if (lexical.shingles) fields.push("prose__shingle")
    if (lexical.ngrams) fields.push("prose__ngram")
    return { lexical: clone(lexical), options: effective, indexContract: contract, fingerprint: sha1(stringify({ schema: 1, parser: 6, fields: fields, indexContract: contract }, __, "")) }
  } finally { if (analyzer) this._closeAnalyzer(analyzer) }
}
MiniAWikiRetrievalV2.prototype._resolveAnalysis = function(manifest) {
  var policy = this.manager._access === "ro" ? this.config.readPolicy : "strict"
  var failure = function(fields) {
    var error = new Error("incompatible-generation")
    error.analysis = { policy: policy, generation: manifest && manifest.generation, source: policy === "auto" ? "generation" : "configured", differingFields: fields }
    throw error
  }
  if (!isMap(manifest) || manifest.schema !== 3 || manifest.parser !== 6) failure(["schema/parser"])
  if (!/^[a-f0-9]{64}$/.test(manifest.merkle || "") || MiniAWikiRetrievalV2.manifestMerkle(manifest) !== manifest.merkle) throw new Error("manifest-merkle-failure")
  var resolved = this.configuredAnalysis, contract = manifest.indexContract, lexical = manifest.lexical
  if (policy === "auto") {
    // Select only index settings. Publisher synonyms/files and query preferences are not inputs.
    if (!isMap(lexical) || __MINI_A_WIKI_LEXICAL_LANGUAGES.indexOf(lexical.language) < 0 || typeof lexical.shingles !== "boolean" || typeof lexical.ngrams !== "boolean" || !isMap(contract) || typeof contract.enhancedAsciiFolding !== "boolean") failure(["lexical/indexContract"])
    var sizes = function(value, minKey, maxKey, minimum) {
      return isMap(value) && typeof value.enabled === "boolean" && typeof value[minKey] === "number" && typeof value[maxKey] === "number" && isFinite(value[minKey]) && isFinite(value[maxKey]) && Math.floor(value[minKey]) === value[minKey] && Math.floor(value[maxKey]) === value[maxKey] && value[minKey] >= minimum && value[maxKey] >= value[minKey] && value[maxKey] <= 1024
    }
    if (!sizes(contract.shingles, "minSize", "maxSize", 2) || !sizes(contract.characterNGrams, "minGram", "maxGram", 1) || lexical.shingles !== contract.shingles.enabled || lexical.ngrams !== contract.characterNGrams.enabled) failure(["shingles/characterNGrams"])
    var effective = clone(this.manager._lexicalConfig)
    effective.language = lexical.language; effective.shingles = lexical.shingles; effective.ngrams = lexical.ngrams
    try { resolved = this._analysisDescriptor(effective, contract) }
    catch(e) { failure(["analyzer-capability: " + __miniAErrMsg(e)]) }
  }
  var differences = function(expected, actual) {
    var keys = Object.keys(expected || {}).concat(Object.keys(actual || {}))
    return keys.filter(function(key, index) { return keys.indexOf(key) === index && !MiniAWikiRetrievalV2.sameMetadata((expected || {})[key], (actual || {})[key]) })
  }
  if (!resolved) failure(["analyzer-capability"])
  var incompatible = differences(contract, resolved.indexContract)
  if (manifest.fingerprint !== resolved.fingerprint) incompatible.push("fingerprint")
  if (incompatible.length || !MiniAWikiRetrievalV2.sameMetadata(contract, resolved.indexContract)) failure(incompatible.length ? incompatible : ["indexContract"])
  var differing = differences(contract, this.indexContract)
  return MiniAWikiRetrievalV2.immutable({ lexical: clone(resolved.lexical), options: clone(resolved.options), indexContract: clone(resolved.indexContract), fingerprint: resolved.fingerprint,
    status: { policy: policy, generation: manifest.generation, source: policy === "auto" ? "generation" : "configured", effective: merge({ language: resolved.lexical.language }, clone(resolved.indexContract)), differingFields: differing } })
}
// Lucene analyzers have taken no matchVersion parameter since Lucene 9, so a
// bugfix/patch release cannot change analysis output within the same major.minor
// line. Pinning the contract to major.minor (instead of the full patch string)
// lets independently-upgraded readers/writers share a generation across patch
// releases, while a real minor/major bump still forces a rebuild.
MiniAWikiRetrievalV2.majorMinorVersion = function(v) {
  var m = String(v).match(/^(\d+)\.(\d+)/)
  return m ? (m[1] + "." + m[2]) : String(v)
}
MiniAWikiRetrievalV2.bytes = function(text) { return Number(new java.lang.String(String(text)).getBytes("UTF-8").length) }
MiniAWikiRetrievalV2.digestText = function(text) {
  var bytes = java.security.MessageDigest.getInstance("SHA-256").digest(new java.lang.String(String(text)).getBytes("UTF-8")), out = ""
  for (var i = 0; i < bytes.length; i++) out += ("0" + ((Number(bytes[i]) + 256) % 256).toString(16)).slice(-2)
  return out
}
MiniAWikiRetrievalV2.immutable = function(value) {
  var pending = [value]
  while (pending.length) {
    var record = pending.pop()
    if (!record || typeof record !== "object" || Object.isFrozen(record)) continue
    Object.keys(record).forEach(function(key) { var child = record[key]; if (child && typeof child === "object") pending.push(child) })
    Object.freeze(record)
  }
  return value
}
MiniAWikiRetrievalV2.digest = function(path) {
  var digest = java.security.MessageDigest.getInstance("SHA-256"), stream = new java.io.FileInputStream(path)
  var buf = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 65536), n
  try { while ((n = stream.read(buf)) !== -1) digest.update(buf, 0, n) } finally { stream.close() }
  var bytes = digest.digest(), out = ""
  for (var i = 0; i < bytes.length; i++) out += ("0" + ((Number(bytes[i]) + 256) % 256).toString(16)).slice(-2)
  return out
}
// New manifests use recursively ordered JSON, independent of map iteration
// order after parsing or process restart. Unmarked manifests retain their
// original hashing contract; never accept a failed hash using another format.
MiniAWikiRetrievalV2.manifestMerkle = function(manifest) {
  var copy = {}, keys = Object.keys(manifest).filter(function(key) { return key !== "merkle" }).sort()
  keys.forEach(function(key) { copy[key] = manifest[key] })
  if (isUnDef(manifest.merkleFormat)) return MiniAWikiRetrievalV2.digestText(stringify(copy, __, ""))
  if (manifest.merkleFormat !== "canonical-json-v1") throw new Error("unsupported-manifest-merkle-format")
  return MiniAWikiRetrievalV2.digestText(MiniAWikiRetrievalV2.canonicalJSON(copy))
}
MiniAWikiRetrievalV2.canonicalJSON = function(value) {
  // Normalize omitted fields and JSON scalar types before ordering objects.
  // Emit JSON directly: a runtime serializer must not reorder the sorted maps.
  var canonical = function(value) {
    if (isArray(value)) return "[" + value.map(canonical).join(",") + "]"
    if (isMap(value)) return "{" + Object.keys(value).sort().map(function(key) {
      return JSON.stringify(key) + ":" + canonical(value[key])
    }).join(",") + "}"
    return JSON.stringify(value)
  }
  return canonical(JSON.parse(JSON.stringify(value)))
}
MiniAWikiRetrievalV2.slug = function(text) {
  return String(new java.lang.String(String(text).toLowerCase()).replaceAll("[^\\p{L}\\p{N} _-]", "")).trim().replace(/\s+/g, "-") || "section"
}
MiniAWikiRetrievalV2.positions = function(raw) {
  raw=String(raw)
  var lines=raw.split("\n"), starts=[], byteStarts=[], chars=0, bytes=0
  lines.forEach(function(line,index){starts.push(chars);byteStarts.push(bytes);var text=line+(index<lines.length-1?"\n":"");chars+=text.length;bytes+=MiniAWikiRetrievalV2.bytes(text)})
  var lineFor=function(position){var lo=0,hi=starts.length-1;while(lo<hi){var mid=Math.ceil((lo+hi)/2);if(starts[mid]<=position)lo=mid;else hi=mid-1}return lo+1}
  return {lines:lines,starts:starts,byteStarts:byteStarts,lineFor:lineFor,byteAt:function(position){var line=lineFor(position)-1;return byteStarts[line]+MiniAWikiRetrievalV2.bytes(raw.substring(starts[line],position))}}
}
// Bounded Markdown interpretation; raw UTF-16/UTF-8 positions are never normalized.
MiniAWikiRetrievalV2.contextLabel = function(line) {
  return /^ {0,3}(?:>\s*)?(?:\[!(?:warning|caution|important)\]\s*$|(?:\*\*|__)?(?:warnings?|caution|important|prerequisites?|aviso|atenção|pré[- ]requisitos?)(?:\s*:\s*(?:\*\*|__)?(?:\s|$)|\s*$))/i.test(String(line))
}
MiniAWikiRetrievalV2.fenceMarker = function(line) { return /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(String(line).replace(/\r$/, "")) }
MiniAWikiRetrievalV2.isIndentedCode = function(line) { return /^( {4}|\t)/.test(String(line)) }
// A pinned answer reader resolves just the positions probed by the binary searches.
MiniAWikiRetrievalV2.passageRecord = function(passages, id) {
  if (isUnDef(id)) return
  return isFunction(passages) ? passages(id) : passages[id]
}

// Page postings are validated in raw-position order. Locate the first possible
// overlap without enumerating preceding passages or unrelated corpus records.
MiniAWikiRetrievalV2.passageAt = function(page, passages, position, used) {
  var lo = 0, hi = page.passageIds.length
  while (lo < hi) {
    var mid = Math.floor((lo + hi) / 2)
    var passage = MiniAWikiRetrievalV2.passageRecord(passages, page.passageIds[mid])
    if (used) used.structuralContextLookupProbes = (Number(used.structuralContextLookupProbes) || 0) + 1
    if (passage.charEnd <= position) lo = mid + 1
    else hi = mid
  }
  return lo
}
MiniAWikiRetrievalV2.prerequisiteRange = function(page, passages, record, used) {
  if (!record.structure) return null
  var outline = page.outline || [], low = 0, high = outline.length, structureLine = record.structure.startLine
  var charge = function() { if (used) used.structuralContextLookupProbes = (Number(used.structuralContextLookupProbes) || 0) + 1 }
  while (low < high) { charge(); var middle = Math.floor((low + high) / 2); if (outline[middle].lineStart <= structureLine) low = middle + 1; else high = middle }
  var current = outline[low - 1], previous = null, cursor = low - 1, probes = 0
  if (!current || current.id !== record.headingId) return null
  // A nested step inherits the prerequisite immediately preceding its parent
  // procedure. Never cross an intervening sibling procedure to find support.
  while (cursor >= 0 && probes < 64) {
    current = outline[cursor]
    var preceding = cursor - 1
    while (preceding >= 0 && outline[preceding].level > current.level && probes < 64) { charge(); probes++; preceding-- }
    if (preceding < 0 || probes >= 64) return null
    var candidate = outline[preceding]; charge(); probes++
    if (structureLine - candidate.lineStart > 64) return null
    if (candidate.level === current.level && candidate.lineEnd === current.lineStart - 1 && /^(?:prerequisites?|pré-requisitos?)\s*:?$/i.test(candidate.title.trim())) { previous = candidate; break }
    while (preceding >= 0 && outline[preceding].level >= current.level && probes < 64) { charge(); probes++; preceding-- }
    cursor = preceding
  }
  if (!previous) return null
  var startFor = function(line) {
    var begin = 0, end = page.passageIds.length
    while (begin < end) {
      charge()
      var index = Math.floor((begin + end) / 2)
      var passage = MiniAWikiRetrievalV2.passageRecord(passages, page.passageIds[index])
      if (passage.startLine < line) begin = index + 1
      else end = index
    }
    var found = MiniAWikiRetrievalV2.passageRecord(passages, page.passageIds[begin])
    return found && found.startLine === line ? found.charStart : null
  }
  var start = startFor(previous.lineStart), end = startFor(current.lineStart)
  if (start === null || end === null || end <= start) return null
  return { kind: "prerequisite-section", charStart: start, charEnd: end, startLine: previous.lineStart, endLine: previous.lineEnd }
}
MiniAWikiRetrievalV2.supportRanges = function(page, passages, record, selectedStart, used) {
  var nearest = record.contextRange || (record.structure && record.structure.headerRange && selectedStart >= record.structure.headerRange.charEnd ? record.structure.headerRange : null)
  return MiniAWikiRetrievalV2.mergeSupportRanges([nearest, record.structure && record.structure.warningRange, MiniAWikiRetrievalV2.prerequisiteRange(page, passages, record, used)])
}
// Required structural spans can partially overlap after a parser improvement or
// when a page combines labels. Serve their raw union once, retaining every role
// so a caller never pays twice or loses why the context was selected.
MiniAWikiRetrievalV2.mergeSupportRanges = function(ranges) {
  var ordered = (ranges || []).filter(function(range) {
    return isMap(range) && isFinite(range.charStart) && isFinite(range.charEnd) && range.charStart >= 0 && range.charEnd > range.charStart
  }).map(function(range) {
    var copy = clone(range)
    copy.kinds = isArray(copy.kinds) ? copy.kinds.slice() : (isString(copy.kind) ? [copy.kind] : [])
    return copy
  })
  var merged = []
  ordered.forEach(function(range) {
    // Preserve caller priority for disjoint support (for example, a complete
    // table header before a warning) while collapsing truly overlapping spans.
    var target = merged.filter(function(previous) { return range.charStart < previous.charEnd && previous.charStart < range.charEnd })[0]
    if (!target) { merged.push(range); return }
    target.charStart = Math.min(target.charStart, range.charStart)
    target.charEnd = Math.max(target.charEnd, range.charEnd)
    target.startLine = Math.min(target.startLine, range.startLine)
    target.endLine = Math.max(target.endLine, range.endLine)
    range.kinds.forEach(function(kind) { if (target.kinds.indexOf(kind) < 0) target.kinds.push(kind) })
    target.kind = target.kinds.length === 1 ? target.kinds[0] : "structural-context"
    // A later range can bridge two earlier spans. Collapse that union without
    // reordering unrelated contexts.
    for (var i = merged.length - 1; i >= 0; i--) {
      var other = merged[i]
      if (other === target || !(target.charStart < other.charEnd && other.charStart < target.charEnd)) continue
      target.charStart = Math.min(target.charStart, other.charStart); target.charEnd = Math.max(target.charEnd, other.charEnd)
      target.startLine = Math.min(target.startLine, other.startLine); target.endLine = Math.max(target.endLine, other.endLine)
      other.kinds.forEach(function(kind) { if (target.kinds.indexOf(kind) < 0) target.kinds.push(kind) })
      target.kind = target.kinds.length === 1 ? target.kinds[0] : "structural-context"
      merged.splice(i,1)
    }
  })
  return merged
}
MiniAWikiRetrievalV2.parse = function(path, raw, target, outlineOnly, mappedPositions) {
  raw = String(raw); target = Number(target) || 1400
  var positions=mappedPositions||MiniAWikiRetrievalV2.positions(raw), lines=positions.lines, starts=positions.starts, byteStarts=positions.byteStarts, frontEnd=0
  if (/^---\r?$/.test(lines[0])) for (var f = 1; f < lines.length; f++) if (/^(---|\.\.\.)\r?$/.test(lines[f])) { frontEnd = f + 1; break }
  var headings = [], occurrences = Object.create(null), stack = [], fence = null, code = {}, section = {}, searchable = [], fenced = {}
  for (var l = frontEnd; l < lines.length; l++) {
    var line = lines[l].replace(/\r$/, ""), fm = MiniAWikiRetrievalV2.fenceMarker(line)
    if (fence) {
      code[l] = true
      fenced[l] = fence.id + 1
      if (fm && fm[1].charAt(0) === fence.char && fm[1].length >= fence.length && !fm[2].trim()) fence = null
      continue
    }
    if (fm) { fence = { id: l, char: fm[1].charAt(0), length: fm[1].length }; code[l] = true; fenced[l] = fence.id + 1; continue }
    if (MiniAWikiRetrievalV2.isIndentedCode(line)) { code[l] = true; continue }
    var atx = /^ {0,3}(#{1,6})(?:\s+|$)(.*?)\s*#*\s*\r?$/.exec(line), text = __, level = __, headingLine = l
    if (atx) { level = atx[1].length; text = atx[2].trim() }
    else if (/^ {0,3}(=+|-+)\s*\r?$/.test(line) && l > frontEnd && lines[l - 1].trim() && !code[l - 1] && !/^\s*(#|[-*+]>?|\||\d+\.)/.test(lines[l - 1])) {
      level = line.trim().charAt(0) === "=" ? 1 : 2; text = lines[l - 1].trim(); headingLine = l - 1
    }
    if (isDef(level)) {
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
      var base = MiniAWikiRetrievalV2.slug(text); occurrences[base] = (Object.prototype.hasOwnProperty.call(occurrences, base) ? occurrences[base] : 0) + 1
      var h = { id: base + (occurrences[base] > 1 ? "-" + occurrences[base] : ""), title: text, level: level, lineStart: headingLine + 1, lineEnd: lines.length }
      headings.push(h); stack.push(h); section[headingLine] = stack.map(function(x) { return { id: x.id, title: x.title, level: x.level } })
    }
    searchable.push(line)
  }
  headings.forEach(function(h, i) { for (var j = i + 1; j < headings.length; j++) if (headings[j].level <= h.level) { h.lineEnd = headings[j].lineStart - 1; break } })
  if (outlineOnly === true) return {revision:sha1(raw),outline:headings,linesTotal:lines.length,linkText:searchable.join("\n"),bodyStart:frontEnd<starts.length?starts[frontEnd]:raw.length}
  var revision = sha1(raw), passages = [], ancestry = [], begin = frontEnd, lastBoundary = frontEnd, lastStructureEnd = frontEnd, ordinals = {}
  var lineFor = positions.lineFor
  var instructionContext = function(start, kind) {
    var label = -1
    for (var before = start - 1; before >= Math.max(frontEnd, kind === "list" ? lastStructureEnd : frontEnd, start - 64); before--) {
      if (section[before] || code[before]) break
      if (MiniAWikiRetrievalV2.contextLabel(lines[before])) label = before
    }
    if (label < 0) return __
    return { kind: "instruction-context", charStart: starts[label], charEnd: starts[start], startLine: label + 1, endLine: start }
  }
  var emit = function(start, end, lineage, fragment, structure) {
    var startChar = starts[start], endChar = end < lines.length ? starts[end] : raw.length
    if (isUnDef(startChar) || endChar <= startChar) return
    for (var pos = startChar, piece = 0; pos < endChar;) {
      // A soft target may retain a complete bounded Markdown structure.
      var stop = structure && endChar - startChar <= target * 2 ? endChar : Math.min(endChar, pos + Math.max(target, 64))
      if (stop < endChar) {
        var nl = raw.lastIndexOf("\n", stop - 1)
        if (nl >= pos) stop = nl + 1
        // Never separate a UTF-16 surrogate pair.
        if (stop > pos && /[\uD800-\uDBFF]/.test(raw.charAt(stop - 1))) stop--
      }
      var text = raw.substring(pos, stop)
      if (text.trim()) {
        var identity = path + "#" + lineage.map(function(h) { return h.id }).join("/")
        var ordinal = ordinals[identity] || 0; ordinals[identity] = ordinal + 1
        var id = sha1(identity + "@" + ordinal)
        var record = { passageId: id, revision: revision, kind: fragment || pos > startChar || stop < endChar ? "fragment" : "passage", headingId: lineage.length ? lineage[lineage.length - 1].id : "", headingAncestry: lineage.map(function(h) { return h.title }), startLine: lineFor(pos), endLine: lineFor(Math.max(pos, stop - 1)), charStart: pos, charEnd: stop, byteStart: byteStarts[lineFor(pos) - 1] + MiniAWikiRetrievalV2.bytes(raw.substring(starts[lineFor(pos) - 1], pos)), byteEnd: byteStarts[lineFor(stop - 1) - 1] + MiniAWikiRetrievalV2.bytes(raw.substring(starts[lineFor(stop - 1) - 1], stop)), estimatedTokens: Math.ceil(text.length / 4), text: text, origin: "wiki-page" }
        if (structure) {
          record.structure = { kind: structure.kind, charStart: startChar, charEnd: endChar, startLine: start + 1, endLine: lineFor(Math.max(startChar,endChar - 1)), fragment: record.kind === "fragment" }
          if (structure.headerEnd) record.structure.headerRange = { kind: "table-header", charStart: startChar, charEnd: starts[structure.headerEnd], startLine: start + 1, endLine: structure.headerEnd }
          if (structure.headerEnd && pos >= starts[structure.headerEnd]) record.contextRange = { kind: "table-header", charStart: startChar, charEnd: starts[structure.headerEnd], startLine: start + 1, endLine: structure.headerEnd }
          if (structure.contextRange) record.contextRange = clone(structure.contextRange)
          if (structure.warningRange) record.structure.warningRange = clone(structure.warningRange)
        }
        passages.push(record)
      }
      pos = stop; piece++
    }
  }
  for (var p = frontEnd; p < lines.length; p++) {
    if (section[p]) { emit(begin, p, ancestry, false); begin = p; ancestry = section[p]; lastBoundary = p }
    var structure = null, structureEnd = p
    if (code[p]) {
      structure = { kind: fenced[p] ? "fenced-code" : "indented-code" }
      while (structureEnd < lines.length && code[structureEnd] && fenced[structureEnd] === fenced[p]) structureEnd++
    } else if (p + 1 < lines.length && /\|/.test(lines[p]) && /^ {0,3}\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*\r?$/.test(lines[p + 1])) {
      structure = { kind: "table", headerEnd: p + 2 }; structureEnd = p + 2
      while (structureEnd < lines.length && !code[structureEnd] && lines[structureEnd].trim() && /\|/.test(lines[structureEnd]) && !section[structureEnd]) structureEnd++
    } else if (!section[p - 1] && /^ {0,3}(?:[-*+]|\d+[.)])\s+/.test(lines[p])) {
      structure = { kind: "list" }; structureEnd = p + 1
      while (structureEnd < lines.length && !section[structureEnd] && !MiniAWikiRetrievalV2.fenceMarker(lines[structureEnd])) {
        var item = lines[structureEnd]
        if (/^ {0,3}(?:[-*+]|\d+[.)])\s+/.test(item) || /^ {2,}\S/.test(item)) { structureEnd++; continue }
        if (!item.trim() && structureEnd + 1 < lines.length && (/^ {0,3}(?:[-*+]|\d+[.)])\s+/.test(lines[structureEnd + 1]) || section[structureEnd + 1])) { structureEnd++; continue }
        break
      }
    }
    if (structure) {
      if (structure.kind !== "table") structure.contextRange = instructionContext(p, structure.kind)
      else { var tableContext = instructionContext(p, structure.kind); if (tableContext) { tableContext.kind = "table-context"; structure.warningRange = tableContext } }
      emit(begin,p,ancestry,false)
      emit(p,structureEnd,ancestry,false,structure)
      begin=structureEnd; lastBoundary=structureEnd; lastStructureEnd=structureEnd; p=structureEnd-1
      continue
    }
    if (!code[p] && !lines[p].trim()) lastBoundary = p + 1
    var next = p + 1 < lines.length ? starts[p + 1] : raw.length
    if (next - starts[begin] >= target && lastBoundary > begin) { emit(begin, lastBoundary, ancestry, false); begin = lastBoundary }
  }
  emit(begin, lines.length, ancestry, false)
  return { revision: revision, outline: headings, passages: passages, linkText: searchable.join("\n"), linesTotal: lines.length }
}
MiniAWikiRetrievalV2.prototype._guard = function(fn, deadline) {
  var remaining = isNumber(deadline) ? Math.floor(deadline - Date.now()) : 1000
  if (remaining <= 0) throw new Error("request-deadline-exhausted")
  if (!this.lock.tryLock(Math.min(1000, remaining), java.util.concurrent.TimeUnit.MILLISECONDS)) throw new Error(isNumber(deadline) && Date.now() >= deadline ? "request-deadline-exhausted" : "retrieval-busy")
  try {
    this._drainReleases()
    if (isNumber(deadline) && Date.now() >= deadline) throw new Error("request-deadline-exhausted")
    return fn()
  } finally {
    try { this._drainReleases() } finally { this.lock.unlock(); this._flushReleases() }
  }
}
// Releases cannot time out behind cold artifact or immutable-block reads.
// Only the serving lock owner changes refs or closes a managed reader.
MiniAWikiRetrievalV2.prototype._drainReleases = function() {
  this._drainPendingClosures()
  for (var i=this.serving.length-1;i>=0;i--) {
    var snapshot=this.serving[i]
    snapshot.refs-=Number(snapshot.pendingReleases.getAndSet(0))
    if((this.closed || snapshot._closePending) && snapshot.refs===0) {
      try { this._closeSnapshot(snapshot);this.serving.splice(i,1) }
      catch(closeError) {
        try{this.manager._logFn("warn","[wiki] serving resource closure deferred")}catch(ignoreLog){}
      }
    }
  }
}
MiniAWikiRetrievalV2.prototype._drainPendingClosures = function() {
  var count=Math.min(3,Number(this._pendingClosures.size()))
  for(var i=0;i<count;i++) {
    var snapshot=this._pendingClosures.poll();if(!snapshot)break
    snapshot._closeQueued.set(false)
    try{this._closeSnapshot(snapshot)}catch(e){try{this.manager._logFn("warn","[wiki] staged resource closure deferred")}catch(ignoreLog){}}
  }
}
MiniAWikiRetrievalV2.prototype._flushReleases = function() {
  // Recheck after unlocking: a release may arrive between the last drain and
  // unlock. If another owner wins the lock, its finally block drains the queue.
  do {
    if(!this.lock.tryLock())return
    try { this._drainReleases() } finally { this.lock.unlock() }
  } while(this.serving.some(function(snapshot){return snapshot.pendingReleases.get()>0}))
}
MiniAWikiRetrievalV2.prototype._path = function(base, relative) {
  if (!isString(relative) || !/^(catalogue\/(?:pages|passages|reverseLinks|moveReverse|blockRefs)\/[a-f0-9]{2}\.json|index\/[A-Za-z0-9_.-]+|blocks\/[a-f0-9]{40}\.md)$/.test(relative) || relative.indexOf("..") >= 0) throw new Error("unsafe-artifact-path")
  var file = new java.io.File(base, relative), canonical = String(file.getCanonicalPath())
  if (canonical.indexOf(String(new java.io.File(base).getCanonicalPath()) + "/") !== 0 || java.nio.file.Files.isSymbolicLink(file.toPath())) throw new Error("unsafe-artifact-path")
  return canonical
}
MiniAWikiRetrievalV2.prototype._writeServingFile = function(path, text) {
  if (isFunction(text)) return text(path)
  io.writeFileString(path, text)
}
MiniAWikiRetrievalV2.prototype._syncPath = function(path, directory) {
  var started = Number(java.lang.System.nanoTime()), channel, ok = false
  try {
    channel = java.nio.channels.FileChannel.open(new java.io.File(path).toPath(), directory ? java.nio.file.StandardOpenOption.READ : java.nio.file.StandardOpenOption.WRITE)
    channel.force(true)
    channel.close(); channel = null
    ok = true
  } finally {
    try { if (channel) channel.close() } finally {
      // force requests are observable here; the number of bytes written by the
      // kernel or persisted by the device is not available from FileChannel.
      this.manager._auditRetrieval("serving-sync", directory ? "directory" : "file", "", ok, 0, { operation: "force", protocol: "file", target: directory ? "directory" : "file", totalMillis: Math.max(0, (Number(java.lang.System.nanoTime()) - started) / 1000000) })
    }
  }
}
MiniAWikiRetrievalV2.prototype._syncGeneration = function(dir, manifest) {
  var self = this
  manifest.files.forEach(function(file) { self._syncPath(self._path(dir, file.path), false) })
  this._syncPath(dir + "/manifest.json", false)
  var directories = [dir + "/index"]
  manifest.files.forEach(function(file) { if (/^catalogue\//.test(file.path)) directories.push(String(new java.io.File(self._path(dir, file.path)).getParent())) })
  if (manifest.files.some(function(file) { return /^blocks\//.test(file.path) })) directories.push(dir + "/blocks")
  // The global block-store directory gains entries before a generation links
  // to them. Persist those names too, while keeping empty-store builds valid.
  if (this.config.sharedBlockStore && io.fileExists(this.root + "/.blocks")) directories.push(this.root + "/.blocks")
  directories.filter(function(path,index,all){return all.indexOf(path)===index}).concat([dir, this.root, String(new java.io.File(this.root).getParent())]).forEach(function(path) { self._syncPath(path, true) })
  this._publicationCheckpoint("generation-synchronized", dir)
}
MiniAWikiRetrievalV2.prototype._atomic = function(path, value, durable, quiet) {
  var tmp = path + ".tmp-" + java.util.UUID.randomUUID(), parent = String(new java.io.File(path).getParent()), moved = false
  try {
    this._writeServingFile(tmp, stringify(value, __, ""))
    if (durable === true) {
      if (quiet !== true) this._publicationCheckpoint("pointer-written", parent)
      this._syncPath(tmp, false)
      if (quiet !== true) this._publicationCheckpoint("pointer-synchronized", parent)
      // Probe directory synchronization before changing the usable pointer.
      if (quiet !== true) this._syncPath(parent, true)
    }
    java.nio.file.Files.move(new java.io.File(tmp).toPath(), new java.io.File(path).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    moved = true
    if (durable === true) {
      if (quiet !== true) this._publicationCheckpoint("pointer-renamed", parent)
      // The following active-pointer directory sync also persists a quiet
      // predecessor-pointer rename performed immediately beforehand.
      if (quiet !== true) this._syncPath(parent, true)
      if (quiet !== true) this._publicationCheckpoint("activation-directory-synchronized", parent)
    }
  } catch(e) {
    if (moved && durable === true) {
      var failure = new Error("activation-directory-sync-failed: " + __miniAErrMsg(e))
      failure._pointerActivated = true
      throw failure
    }
    throw e
  } finally { try { new java.io.File(tmp).delete() } catch(ignore) {} }
}
MiniAWikiRetrievalV2.prototype._files = function(dir, reused, work) {
  var out = [], self = this
  // Serving layout is fixed. Avoid recursively discovering a staged tree:
  // publication must not accidentally turn a small catalogue delta into a
  // corpus walk just to construct its manifest.
  var add = function(file, name) {
    if (java.nio.file.Files.isSymbolicLink(file.toPath())) throw new Error("unsafe-artifact-path")
    if (!file.isFile() || name === "index/write.lock") return
    var size=Number(file.length()), prior=reused&&reused[name], checksum
    if (prior && prior.bytes===size) {
      self._path(dir,name); checksum=prior.checksum
      if(work){work.reusedChecksums++;work.reusedChecksumBytes+=size}
    } else checksum=MiniAWikiRetrievalV2.digest(self._path(dir,name))
    out.push({path:name,bytes:size,checksum:checksum})
    if (out.length > self.config.maxArtifactFiles) throw new Error("artifact-file-budget")
  }
  var visitKnown = function(base, prefix, oneMoreLevel) {
    var files = new java.io.File(base).listFiles()
    for (var i = 0; files && i < files.length; i++) {
      var name = prefix + String(files[i].getName())
      if (java.nio.file.Files.isSymbolicLink(files[i].toPath())) throw new Error("unsafe-artifact-path")
      if (files[i].isDirectory()) { if (oneMoreLevel) visitKnown(String(files[i].getPath()), name + "/", false); else throw new Error("unsafe-artifact-path") }
      else add(files[i], name)
    }
  }
  visitKnown(dir + "/index", "index/", false)
  if (io.fileExists(dir + "/blocks")) visitKnown(dir + "/blocks", "blocks/", false)
  if (io.fileExists(dir + "/catalogue")) visitKnown(dir + "/catalogue", "catalogue/", true)
  out.sort(function(a,b) { return a.path < b.path ? -1 : 1 }); return out
}
MiniAWikiRetrievalV2.prototype._readVerifiedBlock = function(path, record) {
  var digest = java.security.MessageDigest.getInstance("SHA-256")
  var stream = new java.security.DigestInputStream(new java.io.FileInputStream(path), digest), reader
  try {
    var decoder = java.nio.charset.StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
    reader = new java.io.InputStreamReader(stream, decoder)
    // Valid UTF-8 contains no more UTF-16 code units than source bytes.
    // Tiny blocks do not need a 128 KiB char array; larger blocks stay bounded.
    var capacity = Math.max(1, Math.min(65536, record.bytes))
    var buffer = java.lang.reflect.Array.newInstance(java.lang.Character.TYPE, capacity), text = new java.lang.StringBuilder(), n
    while ((n = reader.read(buffer)) !== -1) {
      if (Number(text.length()) + n > record.bytes) throw new Error("generation-integrity-failure")
      text.append(buffer, 0, n)
    }
    var bytes = digest.digest(), checksum = ""
    for (var i = 0; i < bytes.length; i++) checksum += ("0" + ((Number(bytes[i]) + 256) % 256).toString(16)).slice(-2)
    if (checksum !== record.checksum) throw new Error("generation-integrity-failure")
    return String(text.toString())
  } finally { try { if (reader) reader.close() } finally { stream.close() } }
}
// A delta is deliberately a record-level operation log, rather than an
// inherited JavaScript map.  Tombstones make removal unambiguous when a base
// contains a key that a newer generation no longer exposes.
MiniAWikiRetrievalV2.prototype._catalogueDelta = function(base, next) {
  var maps = ["pages", "passages", "reverseLinks", "moveReverse", "blockRefs"], delta = { schema: 1, maps: {} }
  maps.forEach(function(name) {
    var before = isMap(base[name]) ? base[name] : {}, after = isMap(next[name]) ? next[name] : {}, upsert = {}, tombstones = []
    Object.keys(after).forEach(function(key) { if (!before[key] || stringify(before[key], __, "") !== stringify(after[key], __, "")) upsert[key] = after[key] })
    Object.keys(before).forEach(function(key) { if (!after[key]) tombstones.push(key) })
    delta.maps[name] = { upsert: upsert, tombstones: tombstones.sort() }
  })
  return delta
}
// Schema-3 records are partitioned by a stable digest prefix.  A shard is an
// immutable operation set, so an update writes only the keys it changed and a
// reader can follow one shard through its ancestry without opening a catalogue
// file (or an unrelated shard).
MiniAWikiRetrievalV2.prototype._catalogueShard = function(key) { return sha1(String(key)).substring(0, 2) }
MiniAWikiRetrievalV2.prototype._writeCatalogueShards = function(dir, delta, work) {
  var self = this, maps = ["pages", "passages", "reverseLinks", "moveReverse", "blockRefs"], descriptors = {}
  maps.forEach(function(name) {
    var shards = {}
    Object.keys(delta.maps[name].upsert).forEach(function(key) {
      var shard = self._catalogueShard(key)
      if (!shards[shard]) shards[shard] = { upsert: {}, tombstones: [] }
      shards[shard].upsert[key] = delta.maps[name].upsert[key]
    })
    delta.maps[name].tombstones.forEach(function(key) {
      var shard = self._catalogueShard(key)
      if (!shards[shard]) shards[shard] = { upsert: {}, tombstones: [] }
      shards[shard].tombstones.push(key)
    })
    descriptors[name] = {}
    Object.keys(shards).sort().forEach(function(shard) {
      var operation = shards[shard], relative = "catalogue/" + name + "/" + shard + ".json", path = self._path(dir, relative)
      operation.tombstones.sort()
      // A key cannot both remove and replace a record in one generation.
      operation.tombstones.forEach(function(key) { if (Object.prototype.hasOwnProperty.call(operation.upsert, key)) throw new Error("invalid-catalogue-delta") })
      var text = stringify({ schema: 1, map: name, shard: shard, upsert: operation.upsert, tombstones: operation.tombstones }, __, "")
      var parent = new java.io.File(path).getParentFile(); if (!parent.exists()) java.nio.file.Files.createDirectories(parent.toPath())
      self._writeServingFile(path, text)
      descriptors[name][shard] = { path: relative, bytes: MiniAWikiRetrievalV2.bytes(text), checksum: MiniAWikiRetrievalV2.digestText(text) }
      if (work) { work.catalogueShardWrites = (Number(work.catalogueShardWrites) || 0) + 1; work.catalogueShardBytes = (Number(work.catalogueShardBytes) || 0) + MiniAWikiRetrievalV2.bytes(text) }
    })
  })
  return descriptors
}
MiniAWikiRetrievalV2.prototype._readCatalogueShard = function(dir, name, shard, descriptor) {
  if (!isMap(descriptor) || descriptor.path !== "catalogue/" + name + "/" + shard + ".json" || !/^[a-f0-9]{64}$/.test(descriptor.checksum) || !isFinite(descriptor.bytes) || descriptor.bytes < 0) throw new Error("invalid-catalogue-shard")
  var started = Number(java.lang.System.nanoTime()), path = this._path(dir, descriptor.path), file = new java.io.File(path), raw, operation
  try {
    if (!file.isFile() || Number(file.length()) !== descriptor.bytes || MiniAWikiRetrievalV2.digest(path) !== descriptor.checksum) throw new Error("catalogue-shard-integrity-failure")
    raw = io.readFileString(path)
    operation = af.fromJson(raw)
    if (!isMap(operation) || operation.schema !== 1 || operation.map !== name || operation.shard !== shard || !isMap(operation.upsert) || !isArray(operation.tombstones)) throw new Error("invalid-catalogue-shard")
    operation.tombstones.forEach(function(key) { if (!isString(key) || sha1(key).substring(0,2) !== shard || Object.prototype.hasOwnProperty.call(operation.upsert, key)) throw new Error("invalid-catalogue-tombstone") })
    Object.keys(operation.upsert).forEach(function(key) { if (sha1(key).substring(0,2) !== shard) throw new Error("invalid-catalogue-shard") })
    this.metrics.catalogueShardReads++; this.metrics.catalogueShardBytes += Number(descriptor.bytes)
    this.manager._auditRetrieval("serving-catalogue-shard", name, "", true, Number(descriptor.bytes), { operation: "read", protocol: "file", verification: "sha256", totalMillis: Math.max(0, (Number(java.lang.System.nanoTime()) - started) / 1000000) })
    return operation
  } catch(e) {
    this.manager._auditRetrieval("serving-catalogue-shard", name, "", false, 0, { operation: "read", protocol: "file", verification: "sha256", totalMillis: Math.max(0, (Number(java.lang.System.nanoTime()) - started) / 1000000) })
    throw e
  }
}
// Bodies and decoded metadata share the configured payload-byte allowance.
// Call under _guard; entries are immutable and eviction releases their roots.
MiniAWikiRetrievalV2.prototype._cachePut = function(key, value, size) {
  if (Object.prototype.hasOwnProperty.call(this.cacheSizes,key)) {
    this.cacheBytes -= this.cacheSizes[key]; delete this.cache[key]; delete this.cacheSizes[key]
    this.cacheOrder.splice(this.cacheOrder.indexOf(key),1)
  }
  if (size > this.config.cacheBytes || this.closed) return
  while (this.cacheOrder.length && this.cacheBytes + size > this.config.cacheBytes) {
    var old = this.cacheOrder.shift(); this.cacheBytes -= this.cacheSizes[old]
    delete this.cache[old]; delete this.cacheSizes[old]; this.metrics.cacheEvictions++
  }
  this.cache[key] = value; this.cacheSizes[key] = size; this.cacheOrder.push(key); this.cacheBytes += size
}
MiniAWikiRetrievalV2.prototype._cachedCatalogueShard = function(dir, name, shard, descriptor) {
  if (!isMap(descriptor) || descriptor.path !== "catalogue/" + name + "/" + shard + ".json" || !/^[a-f0-9]{64}$/.test(descriptor.checksum) || !isFinite(descriptor.bytes) || descriptor.bytes < 0) throw new Error("invalid-catalogue-shard")
  var self = this
  return this._guard(function() {
    if (self.closed) throw new Error("retrieval-closed")
    var path = self._path(dir,descriptor.path), attrs
    try { attrs = java.nio.file.Files.readAttributes(new java.io.File(path).toPath(),java.nio.file.attribute.BasicFileAttributes) }
    catch(missingShard) { throw new Error("catalogue-shard-integrity-failure") }
    var token = String(attrs.fileKey()) + ":" + String(attrs.lastModifiedTime()) + ":" + Number(attrs.size())
    var key = "catalogue:" + path + ":" + descriptor.checksum, cached = self.cache[key]
    if (attrs.isRegularFile() && Number(attrs.size()) === descriptor.bytes && cached && cached.token === token) {
      self.metrics.catalogueCacheHits++; return cached.value
    }
    self.metrics.catalogueCacheMisses++
    // Full validators deliberately call _readCatalogueShard directly. Serving
    // reuse binds to the immutable descriptor and current file identity/stamp.
    var value = MiniAWikiRetrievalV2.immutable(self._readCatalogueShard(dir,name,shard,descriptor))
    self._cachePut(key,{token:token,value:value},Number(descriptor.bytes) + MiniAWikiRetrievalV2.bytes(key + token))
    return value
  })
}
MiniAWikiRetrievalV2.prototype._catalogueDescriptor = function(manifest) {
  var c = manifest.catalogue, maps = ["pages", "passages", "reverseLinks", "moveReverse", "blockRefs"]
  if (Object.isFrozen(manifest) && manifest._validatedCatalogue === c) return c
  if (!isMap(c) || !isFinite(c.depth) || c.depth < 0 || c.depth > 32) throw new Error("invalid-catalogue-lineage")
  if (c.base !== true && (!isMap(c.parent) || !/^[a-f0-9-]{36}$/.test(c.parent.generation) || !/^[a-f0-9]{64}$/.test(c.parent.checksum))) throw new Error("invalid-catalogue-lineage")
  if (c.base === true && c.depth !== 0) throw new Error("invalid-catalogue-lineage")
  if (c.schema !== 3 || c.transactionFormat !== "routed-delta-v1") throw new Error("reindex-required")
  if (!isMap(c.shards) || !isMap(c.stats) || !isFinite(c.stats.pageCount) || c.stats.pageCount < 0 || !isFinite(c.stats.passageCount) || c.stats.passageCount < 0) throw new Error("invalid-catalogue-lineage")
  maps.forEach(function(name) { if (!isMap(c.shards[name])) throw new Error("invalid-catalogue-lineage"); Object.keys(c.shards[name]).forEach(function(shard) { if (!/^[a-f0-9]{2}$/.test(shard)) throw new Error("invalid-catalogue-lineage") }) })
  return c
}
MiniAWikiRetrievalV2.prototype._sameCatalogue = function(left, right) {
  var maps = ["pages", "passages", "reverseLinks", "moveReverse", "blockRefs"]
  if (!left || !right || left.generation !== right.generation || left.wikiId !== right.wikiId || left.schema !== right.schema) return false
  return maps.every(function(name) {
    var a = isMap(left[name]) ? Object.keys(left[name]).sort() : [], b = isMap(right[name]) ? Object.keys(right[name]).sort() : []
    return a.length === b.length && a.every(function(key, index) { return key === b[index] && stringify(left[name][key], __, "") === stringify(right[name][key], __, "") })
  })
}
MiniAWikiRetrievalV2.prototype._resolveCatalogue = function(dir, manifest, seen, pagesOnly) {
  if (manifest.schema !== 3) throw new Error("reindex-required")
  var descriptor = this._catalogueDescriptor(manifest)
  seen = seen || {}
  if (seen[manifest.generation]) throw new Error("cyclic-catalogue-lineage")
  seen[manifest.generation] = true
  var catalog
  if (descriptor.base === true) catalog = { schema: 1, generation: manifest.generation, wikiId: manifest.catalogue.wikiId, pages: {}, passages: {}, reverseLinks: {}, moveReverse: {}, blockRefs: {} }
  else {
    var parentDir = this.root + "/" + manifest.catalogue.parent.generation, parentManifestPath = parentDir + "/manifest.json"
    if (!io.fileExists(parentManifestPath) || java.nio.file.Files.isSymbolicLink(new java.io.File(parentDir).toPath()) || MiniAWikiRetrievalV2.digest(parentManifestPath) !== manifest.catalogue.parent.checksum) throw new Error("catalogue-parent-unavailable")
    var parentManifest = af.fromJson(io.readFileString(parentManifestPath))
    if (parentManifest.parser !== manifest.parser || parentManifest.fingerprint !== manifest.fingerprint || !MiniAWikiRetrievalV2.sameMetadata(parentManifest.indexContract, manifest.indexContract) || MiniAWikiRetrievalV2.manifestMerkle(parentManifest) !== parentManifest.merkle) throw new Error("invalid-catalogue-lineage")
    catalog = this._resolveCatalogue(parentDir, parentManifest, seen, pagesOnly)
  }
  var self = this
  // Ontology inventory needs page revisions, without materializing unrelated posting lists.
  var maps = pagesOnly ? ["pages"] : ["pages", "passages", "reverseLinks", "moveReverse", "blockRefs"]
  maps.forEach(function(name) {
    Object.keys(descriptor.shards[name]).forEach(function(shard) {
      var operation = self._readCatalogueShard(dir, name, shard, descriptor.shards[name][shard])
      operation.tombstones.forEach(function(key) { if (!Object.prototype.hasOwnProperty.call(catalog[name], key)) throw new Error("invalid-catalogue-tombstone"); delete catalog[name][key] })
      Object.keys(operation.upsert).forEach(function(key) { catalog[name][key] = operation.upsert[key] })
    })
  })
  catalog.generation = manifest.generation
  return catalog
}
// Targeted resolver used by serving paths that only need one catalogue key.
// It intentionally verifies just the selected shard at first use.  Full
// catalogue materialization remains available for lint/export and legacy APIs.
MiniAWikiRetrievalV2.prototype._lookupCatalogue = function(dir, manifest, name, key, seen, requestShards) {
  var maps = ["pages", "passages", "reverseLinks", "moveReverse", "blockRefs"]
  if (maps.indexOf(name) < 0 || !isString(key)) throw new Error("invalid-catalogue-lookup")
  this.metrics.catalogueLookups++
  if (manifest.schema !== 3) throw new Error("reindex-required")
  var descriptor = this._catalogueDescriptor(manifest), lineage = seen || {}
  if (lineage[manifest.generation]) throw new Error("cyclic-catalogue-lineage")
  lineage[manifest.generation] = true
  var value
  if (descriptor.base === true) value = __
  else {
    var parentDir = this.root + "/" + descriptor.parent.generation, parentManifestPath = parentDir + "/manifest.json"
    if (!io.fileExists(parentManifestPath) || MiniAWikiRetrievalV2.digest(parentManifestPath) !== descriptor.parent.checksum) throw new Error("catalogue-parent-unavailable")
    var parentManifest = af.fromJson(io.readFileString(parentManifestPath)); value = this._lookupCatalogue(parentDir, parentManifest, name, key, lineage, requestShards)
  }
  var shard = this._catalogueShard(key), record = descriptor.shards[name][shard]
  if (!record) return value
  // A request may reuse a verified immutable shard across its selected keys.
  var requestKey = dir + ":" + name + ":" + shard
  var operation = requestShards && requestShards[requestKey]
  if (!operation) {
    operation = this._cachedCatalogueShard(dir, name, shard, record)
    if (requestShards) requestShards[requestKey] = operation
  }
  if (operation.tombstones.indexOf(key) >= 0) return __
  return Object.prototype.hasOwnProperty.call(operation.upsert, key) ? operation.upsert[key] : value
}
MiniAWikiRetrievalV2.prototype.lookupPage = function(snapshot, path) { return this._lookupCatalogue(snapshot.dir, snapshot.manifest, "pages", path) }
MiniAWikiRetrievalV2.prototype.lookupPassage = function(snapshot, id) { return this._lookupCatalogue(snapshot.dir, snapshot.manifest, "passages", id) }
MiniAWikiRetrievalV2.prototype.lookupBacklinks = function(snapshot, path) { return this._lookupCatalogue(snapshot.dir, snapshot.manifest, "reverseLinks", path) || [] }
MiniAWikiRetrievalV2.prototype.lookupMoveLinks = function(snapshot, path) { return this._lookupCatalogue(snapshot.dir, snapshot.manifest, "moveReverse", path) || [] }
MiniAWikiRetrievalV2.prototype.lookupBlockReference = function(snapshot, locator) { return this._lookupCatalogue(snapshot.dir, snapshot.manifest, "blockRefs", locator) }
MiniAWikiRetrievalV2.prototype._validate = function(dir, manifest, validatedParent, prepared) {
  if (!isMap(manifest) || manifest.schema !== 3) throw new Error("reindex-required")
  if (manifest.parser !== 6) throw new Error("incompatible-generation")
  this._catalogueDescriptor(manifest)
  this._resolveAnalysis(manifest)
  if (!isArray(manifest.files) || manifest.files.length > this.config.maxArtifactFiles) throw new Error("incompatible-generation")
  var count = 0, seen = {}, checksums={}, blockRecords={}, verifiedBlocks={}, self = this
  manifest.files.forEach(function(record) {
    if (!isMap(record) || seen[record.path] || !isFinite(record.bytes) || record.bytes < 0 || !/^[a-f0-9]{64}$/.test(record.checksum)) throw new Error("invalid-generation-manifest")
    seen[record.path] = true; count += record.bytes
    checksums[record.path]=record.checksum
    if (count > self.config.maxArtifactBytes) throw new Error("artifact-byte-budget")
    var p = self._path(dir, record.path), f = new java.io.File(p)
    if (!f.isFile() || Number(f.length()) !== record.bytes) throw new Error("generation-integrity-failure")
    if (/^blocks\//.test(record.path)) blockRecords[record.path] = record
    else if (MiniAWikiRetrievalV2.digest(p) !== record.checksum) throw new Error("generation-integrity-failure")
  })
  if (!Object.keys(seen).some(function(k) { return /^index\/segments_/.test(k) })) throw new Error("generation-files-missing")
  var catalog = prepared ? prepared.catalog : this._resolveCatalogue(dir, manifest)
  if (manifest.schema === 3 && prepared) {
    var resolved = this._resolveCatalogue(dir, manifest)
    if (!this._sameCatalogue(resolved, catalog)) throw new Error("catalogue-delta-binding-failure")
  }
  if (!isMap(catalog) || catalog.schema !== 1 || catalog.generation !== manifest.generation || !isMap(catalog.pages) || !isMap(catalog.passages) || !isMap(catalog.reverseLinks)) throw new Error("invalid-generation-catalog")
  Object.keys(catalog.blockRefs || {}).forEach(function(locator) {
    var record = catalog.blockRefs[locator]
    if (!isMap(record) || record.locator !== locator) throw new Error("invalid-block-postings")
    blockRecords[locator] = record; checksums[locator] = record.checksum
  })
  if (manifest.schema === 3 && (Object.keys(catalog.pages).length !== Number(manifest.catalogue.stats.pageCount) || Object.keys(catalog.passages).length !== Number(manifest.catalogue.stats.passageCount))) throw new Error("catalogue-count-mismatch")
  var blockRefs = {}, passageRefs={}, parentChecksums={}
  if(validatedParent)validatedParent.manifest.files.forEach(function(file){parentChecksums[file.path]=file.checksum})
  Object.keys(catalog.pages).forEach(function(path) {
    var page = catalog.pages[path]
    if (path !== self.manager._normalizeRetrievalPath(path) || !isMap(page) || page.path !== path || !/^[a-f0-9]{40}$/.test(page.revision) || page.locator!=="blocks/"+page.revision+".md" || !blockRecords[page.locator] || !isArray(page.passageIds)) throw new Error("invalid-page-record")
    blockRefs[page.locator] = (blockRefs[page.locator] || 0) + 1
    page.passageIds.forEach(function(id){var p=catalog.passages[id];if(passageRefs[id] || !p || p.passageId!==id || p.path!==path || p.pageId!==page.pageId || p.wikiId!==page.wikiId || page.wikiId!==catalog.wikiId)throw new Error("invalid-passage-ownership");passageRefs[id]=true})
    var previous=validatedParent&&validatedParent.catalog.pages[path]
    var sameRecords = previous && (prepared ? Object.isFrozen(previous) && page === previous && page.passageIds.every(function(id) { return Object.isFrozen(catalog.passages[id]) && catalog.passages[id] === validatedParent.catalog.passages[id] }) : stringify(page,__,"")===stringify(previous,__,"") && page.passageIds.every(function(id){return stringify(catalog.passages[id],__,"")===stringify(validatedParent.catalog.passages[id],__,"")}))
    if(sameRecords && checksums[page.locator]===parentChecksums[page.locator]){
      if (!verifiedBlocks[page.locator] && MiniAWikiRetrievalV2.digest(self._blockFile(dir,manifest,page.locator)) !== checksums[page.locator]) throw new Error("generation-integrity-failure")
      verifiedBlocks[page.locator] = true
      // In-process publication proof only: the complete immutable records are
      // unchanged and their staged block bytes passed the parent's checksum.
      // Fresh/read-only readers never receive this shortcut.
      self.metrics.validationReusedPages++;return
    }
    // Validate the semantic bindings as well as file integrity. A checksummed
    // catalogue must not attach a different text hash or range to a raw revision.
    // Keep one page's positional map at a time; never retain a corpus body copy.
    var raw=self._readVerifiedBlock(self._blockFile(dir,manifest,page.locator),blockRecords[page.locator]), positions=MiniAWikiRetrievalV2.positions(raw), lines=positions.lines
    verifiedBlocks[page.locator] = true
    self.metrics.validationBlockReads++; self.metrics.validationBlockBytes+=MiniAWikiRetrievalV2.bytes(raw)
    if(sha1(raw)!==page.revision || raw.length!==page.charLength || lines.length!==page.linesTotal)throw new Error("page-revision-binding-failure")
    var parsed=MiniAWikiRetrievalV2.parse(path,raw,manifest.passageChars,true,positions), metadata=af.fromJson(stringify(self.manager.parseFrontmatter(raw).meta,__,""))
    MiniAWikiRetrievalV2.validatePageMetadata(path, parsed, metadata, page)
    var lineFor=positions.lineFor
    var ids = {}
    page.passageIds.forEach(function(id) { var passage = catalog.passages[id]; if (ids[id] || !passage || passage.path !== path || passage.revision !== page.revision || !isFinite(passage.charStart) || !isFinite(passage.charEnd) || passage.charStart < 0 || passage.charEnd <= passage.charStart || passage.charEnd > page.charLength || passage.startLine < 1 || passage.endLine > page.linesTotal) throw new Error("invalid-passage-record"); ids[id] = true })
    page.passageIds.forEach(function(id){
      var passage=catalog.passages[id], startLine=lineFor(passage.charStart), endLine=lineFor(passage.charEnd-1)
      if(passage.charStart!==Math.floor(passage.charStart) || passage.charEnd!==Math.floor(passage.charEnd) || passage.startLine!==startLine || passage.endLine!==endLine || passage.textHash!==sha1(raw.substring(passage.charStart,passage.charEnd)) || passage.byteStart!==positions.byteAt(passage.charStart) || passage.byteEnd!==positions.byteAt(passage.charEnd))throw new Error("passage-revision-binding-failure")
    })
    var postingEnd = -1
    page.passageIds.forEach(function(id) { var passage = catalog.passages[id]; if (passage.charStart < postingEnd) throw new Error("invalid-passage-order"); postingEnd = passage.charEnd })
    page.passageIds.forEach(function(id) {
      var passage=catalog.passages[id], structure=passage.structure
      if (isDef(structure) && (!isMap(structure) || ["table","list","fenced-code","indented-code"].indexOf(structure.kind)<0 || !isFinite(structure.charStart) || !isFinite(structure.charEnd) || structure.charStart<0 || structure.charStart>passage.charStart || structure.charEnd<passage.charEnd || structure.charEnd>page.charLength || structure.startLine!==lineFor(structure.charStart) || structure.endLine!==lineFor(structure.charEnd-1))) throw new Error("invalid-structure-record")
      ;[passage.contextRange,structure&&structure.headerRange,structure&&structure.warningRange].forEach(function(range) {
        if (!range) return
        if (!isMap(range) || !structure || !isFinite(range.charStart) || !isFinite(range.charEnd) || range.charStart!==Math.floor(range.charStart) || range.charEnd!==Math.floor(range.charEnd) || range.charStart<0 || range.charEnd<=range.charStart || range.startLine!==lineFor(range.charStart) || range.endLine!==lineFor(range.charEnd-1)) throw new Error("invalid-context-range")
        if (range.kind === "table-header") {
          if (structure.kind!=="table" || range.charStart!==structure.charStart || range.charEnd>structure.charEnd) throw new Error("invalid-context-range")
        } else if (range.kind === "instruction-context" || range.kind === "table-context") {
          if ((range.kind === "table-context" ? structure.kind!=="table" : structure.kind==="table") || range.charEnd!==structure.charStart || range.charStart!==positions.starts[range.startLine-1] || range.endLine-range.startLine>=64 || !MiniAWikiRetrievalV2.contextLabel(lines[range.startLine-1])) throw new Error("invalid-context-range")
          for(var contextLine=range.startLine-1;contextLine<range.endLine;contextLine++) if(MiniAWikiRetrievalV2.fenceMarker(lines[contextLine]) || MiniAWikiRetrievalV2.isIndentedCode(lines[contextLine]) || parsed.outline.some(function(h){return h.lineStart===contextLine+1})) throw new Error("invalid-context-range")
        } else throw new Error("invalid-context-range")
      })
    })
  })
  var expectedReverse = {}
  Object.keys(catalog.pages).forEach(function(path) {
    var page = catalog.pages[path], targets = {}
    page.links.forEach(function(link) { if (!targets[link.resolved]) targets[link.resolved] = []; targets[link.resolved].push(link) })
    Object.keys(targets).forEach(function(target) {
      if (!expectedReverse[target]) expectedReverse[target] = []
      expectedReverse[target].push({path:path,title:page.title,links:targets[target],stamp:page.stamp})
    })
  })
  // Report the first mismatch without dumping a catalogue or page bodies.
  var backlinkFailure = function(reason, target, expected, actual, path) {
    var encode = function(value) { return isUnDef(value) ? "<missing>" : MiniAWikiRetrievalV2.canonicalJSON(value) }
    var expectedText = encode(expected), actualText = encode(actual), fields = []
    if (isMap(expected) && isMap(actual)) {
      var keys = {}; Object.keys(expected).concat(Object.keys(actual)).forEach(function(key) { keys[key] = true })
      Object.keys(keys).sort().forEach(function(key) { if (encode(expected[key]) !== encode(actual[key])) fields.push(key) })
    }
    var error = new Error("invalid-backlink-postings")
    error.details = { generation: manifest.generation, reason: reason, target: target, path: path || "",
      differing_fields: fields, expected: expectedText.substring(0, 2048), actual: actualText.substring(0, 2048),
      truncated: expectedText.length > 2048 || actualText.length > 2048 }
    throw error
  }
  var reverseTargets = {}
  Object.keys(expectedReverse).concat(Object.keys(catalog.reverseLinks)).forEach(function(target) { reverseTargets[target] = true })
  Object.keys(reverseTargets).sort().forEach(function(target) {
    var expected = expectedReverse[target], actual = catalog.reverseLinks[target]
    if (!isArray(expected) || !isArray(actual)) backlinkFailure("target-postings", target, expected, actual)
    if (expected.length !== actual.length) backlinkFailure("posting-count", target, expected.length, actual.length)
    actual.forEach(function(posting) { if (!isMap(posting) || !isString(posting.path)) backlinkFailure("invalid-posting", target, { path: "<source path>" }, posting) })
    var byPath = function(left,right) { return left.path < right.path ? -1 : left.path > right.path ? 1 : 0 }
    expected = expected.slice().sort(byPath); var sorted = actual.slice().sort(byPath)
    expected.forEach(function(posting,index) {
      if (MiniAWikiRetrievalV2.canonicalJSON(posting) !== MiniAWikiRetrievalV2.canonicalJSON(sorted[index])) backlinkFailure("posting-fields", target, posting, sorted[index], posting.path)
    })
  })
  if(Object.keys(passageRefs).length!==Object.keys(catalog.passages).length)throw new Error("unreferenced-passage-record")
  if (isDef(catalog.blockRefs) && (!isMap(catalog.blockRefs) || Object.keys(catalog.blockRefs).length !== Object.keys(blockRefs).length || !Object.keys(blockRefs).every(function(locator) {
    var record = catalog.blockRefs[locator]
    return isMap(record) && record.locator === locator && record.references === blockRefs[locator] &&
      (record.storage === "shared" || record.storage === "generation") && isFinite(record.bytes) && record.bytes >= 0 && /^[a-f0-9]{64}$/.test(record.checksum)
  }))) throw new Error("invalid-block-postings")
  Object.keys(blockRecords).forEach(function(locator) {
    if (!verifiedBlocks[locator] && MiniAWikiRetrievalV2.digest(self._blockFile(dir,manifest,locator)) !== checksums[locator]) throw new Error("generation-integrity-failure")
  })
  return MiniAWikiRetrievalV2.immutable(catalog)
}
// Cold open checks only the immutable envelope and reader contract.  Shard and
// block bytes are intentionally left for the resolver/body paths so opening a
// reader never walks a corpus-sized catalogue.
MiniAWikiRetrievalV2.prototype._validateStructural = function(dir, manifest, analysis) {
  analysis = analysis || this._resolveAnalysis(manifest)
  if (!isArray(manifest.files) || manifest.files.length > this.config.maxArtifactFiles) throw new Error("incompatible-generation")
  this._catalogueDescriptor(manifest)
  if (!/^[a-f0-9]{64}$/.test(manifest.merkle || '') || MiniAWikiRetrievalV2.manifestMerkle(manifest) !== manifest.merkle) throw new Error('manifest-merkle-failure')
  var seen={}, total=0, self=this
  manifest.files.forEach(function(record) {
    if (!isMap(record) || seen[record.path] || !isFinite(record.bytes) || record.bytes < 0 || !/^[a-f0-9]{64}$/.test(record.checksum)) throw new Error('invalid-generation-manifest')
    seen[record.path]=true; total+=Number(record.bytes); if(total>self.config.maxArtifactBytes)throw new Error('artifact-byte-budget')
    var file=new java.io.File(self._path(dir,record.path)); if(!file.isFile() || Number(file.length())!==Number(record.bytes))throw new Error('generation-integrity-failure')
  })
  if (!Object.keys(seen).some(function(path){return /^index\/segments_/.test(path)})) throw new Error('generation-files-missing')
  // Validate the complete routing lineage without opening data shards.  This
  // makes a cold open reject missing, cyclic and over-depth ancestry while
  // preserving first-use checksum validation for the selected data only.
  var cursor = manifest, cursorDir = dir, lineage = {}, depth = 0
  while (true) {
    if (lineage[cursor.generation]) throw new Error('cyclic-catalogue-lineage')
    lineage[cursor.generation] = true
    var descriptor = this._catalogueDescriptor(cursor)
    if (descriptor.base === true) break
    if (++depth > 32) throw new Error('catalogue-lineage-depth')
    var parentDir = this.root + '/' + descriptor.parent.generation, parentPath = parentDir + '/manifest.json'
    if (!io.fileExists(parentPath) || java.nio.file.Files.isSymbolicLink(new java.io.File(parentDir).toPath()) || MiniAWikiRetrievalV2.digest(parentPath) !== descriptor.parent.checksum) throw new Error('catalogue-parent-unavailable')
    cursor = af.fromJson(io.readFileString(parentPath)); cursorDir = parentDir
    if (!isMap(cursor) || cursor.schema !== 3 || cursor.parser !== 6 || cursor.fingerprint !== analysis.fingerprint || !MiniAWikiRetrievalV2.sameMetadata(cursor.indexContract, analysis.indexContract) || !/^[a-f0-9]{64}$/.test(cursor.merkle || '') || MiniAWikiRetrievalV2.manifestMerkle(cursor) !== cursor.merkle) throw new Error('invalid-catalogue-lineage')
  }
  return __
}
// Activation is intentionally narrower than lint/export validation.  The
// parent generation is immutable and was validated before its pointer became
// eligible for retention; publication only proves bytes and semantic bindings
// introduced by this transaction.  `_validate` remains the explicit complete
// closure validator used by lint/export and diagnostic callers.
MiniAWikiRetrievalV2.prototype._validatePublication = function(dir, manifest, prepared) {
  this._validateStructural(dir, manifest)
  if (!prepared || !isMap(prepared.changedPaths)) throw new Error("invalid-publication-proof")
  var self = this, catalog = prepared.catalog, transaction=prepared.transaction, changed = prepared.changedPaths, seen = {}
  // Every transaction-produced routed shard is checked now.  Parent shards are
  // checked when a reader resolves their selected key.
  ;["pages","passages","reverseLinks","moveReverse","blockRefs"].forEach(function(name) {
    Object.keys(manifest.catalogue.shards[name] || {}).forEach(function(shard) {
      var record = manifest.catalogue.shards[name][shard]
      self._readCatalogueShard(dir, name, shard, record)
    })
  })
  Object.keys(changed).forEach(function(path) {
    var page = transaction ? self._lookupCatalogue(dir,manifest,"pages",path) : catalog.pages[path]
    // A tombstoned page has no new byte binding. Lucene's page delete is
    // checked by the post-open probe below.
    if (!page) return
    if (!isMap(page) || page.path !== path || !isArray(page.passageIds)) throw new Error("invalid-page-record")
    var block = transaction ? self._lookupCatalogue(dir,manifest,"blockRefs",page.locator) : catalog.blockRefs[page.locator]
    if (!isMap(block) || block.locator !== page.locator || !isFinite(block.bytes) || !/^[a-f0-9]{64}$/.test(block.checksum)) throw new Error("invalid-block-postings")
    var raw = self._readVerifiedBlock(self._blockFile(dir, manifest, page.locator,block), block), positions = MiniAWikiRetrievalV2.positions(raw)
    self.metrics.validationBlockReads++; self.metrics.validationBlockBytes += MiniAWikiRetrievalV2.bytes(raw)
    if (sha1(raw) !== page.revision || raw.length !== page.charLength || positions.lines.length !== page.linesTotal) throw new Error("page-revision-binding-failure")
    var parsed = MiniAWikiRetrievalV2.parse(path, raw, manifest.passageChars, true, positions), metadata = af.fromJson(stringify(self.manager.parseFrontmatter(raw).meta, __, ""))
    MiniAWikiRetrievalV2.validatePageMetadata(path, parsed, metadata, page)
    page.passageIds.forEach(function(id) {
      if (seen[id]) throw new Error("invalid-passage-record")
      seen[id] = true
      var passage = transaction ? self._lookupCatalogue(dir,manifest,"passages",id) : catalog.passages[id]
      if (!isMap(passage) || passage.path !== path || passage.revision !== page.revision || passage.charStart < 0 || passage.charEnd <= passage.charStart || passage.charEnd > raw.length || passage.textHash !== sha1(raw.substring(passage.charStart, passage.charEnd)) || passage.startLine !== positions.lineFor(passage.charStart) || passage.endLine !== positions.lineFor(passage.charEnd - 1) || passage.byteStart !== positions.byteAt(passage.charStart) || passage.byteEnd !== positions.byteAt(passage.charEnd)) throw new Error("passage-revision-binding-failure")
    })
  })
  return catalog ? MiniAWikiRetrievalV2.immutable(catalog) : __
}
MiniAWikiRetrievalV2.prototype._openDirectory = function(dir) { return Packages.org.apache.lucene.store.FSDirectory.open(java.nio.file.Paths.get(dir+"/index")) }
MiniAWikiRetrievalV2.prototype._openReader = function(directory) { return Packages.org.apache.lucene.index.DirectoryReader.open(directory) }
MiniAWikiRetrievalV2.prototype._openSnapshot = function(dir, manifest, catalog, analysis) {
  if(this.closed)throw new Error("retrieval-closed")
  if (!this.manager._ensureLucene()) throw new Error("lucene-unavailable")
  this._drainPendingClosures()
  var L = Packages.org.apache.lucene, directory, reader, snapshot={refs:0,pendingReleases:new java.util.concurrent.atomic.AtomicInteger(0),_slotHeld:new java.util.concurrent.atomic.AtomicBoolean(false),_closeQueued:new java.util.concurrent.atomic.AtomicBoolean(false),_closeLock:new java.util.concurrent.locks.ReentrantLock(),_managed:false}
  if(!this._resourceSlots.tryAcquire())throw new Error("generation-resource-budget")
  snapshot._slotHeld.set(true)
  try {
    // A snapshot's manifest cannot change. Validate routing once, then retain
    // the proof outside its serialized/Merkle fields for repeated key lookups.
    var routing = this._catalogueDescriptor(manifest)
    if (!Object.isFrozen(manifest)) Object.defineProperty(manifest,"_validatedCatalogue",{value:routing,enumerable:false})
    MiniAWikiRetrievalV2.immutable(manifest)
    snapshot.analysis = analysis || this._resolveAnalysis(manifest)
    snapshot.generation=manifest.generation;snapshot.dir=dir;snapshot.manifest=manifest
    if (catalog) snapshot.catalog=catalog
    else {
      var self=this, hydrated=false
      Object.defineProperty(snapshot,'catalog',{enumerable:true,get:function(){
        if(!hydrated){ snapshot._catalog=self._validate(dir,manifest);hydrated=true }
        return snapshot._catalog
      }})
    }
    try {
      directory = this._openDirectory(dir);snapshot.directory=directory
      reader = this._openReader(directory);snapshot.reader=reader;this.metrics.readerOpens++
    } catch(openError) {
      // The relaxed major.minor indexContract check can pass while the actual
      // segment codecs are still unreadable by the running Lucene (e.g. a real
      // minor-version format change slipped through, or a build metadata bug).
      // Fold that into the same "incompatible-generation" signal callers and
      // reindex() already know how to react to, instead of leaking a raw
      // Lucene exception type.
      if (this.manager._isLuceneIndexCompatibilityError(openError)) throw new Error("incompatible-generation")
      throw openError
    }
    var expected = catalog ? Object.keys(catalog.passages).length : Number(manifest.catalogue && manifest.catalogue.stats && manifest.catalogue.stats.passageCount)
    if (!isFinite(expected) || Number(reader.numDocs()) !== expected) throw new Error("generation-index-count-mismatch")
    if (Number(reader.numDocs()) > 0) {
      var infos = L.index.FieldInfos.getMergedFieldInfos(reader), required = ["id","page","recordType","prose","exact","title","heading","text"]
      if (snapshot.analysis.lexical.shingles) required.push("prose__shingle")
      if (snapshot.analysis.lexical.ngrams) required.push("prose__ngram")
      required.forEach(function(field){var info = infos.fieldInfo(field); if (!info || field !== "text" && String(info.getIndexOptions()) === "NONE") throw new Error("generation-index-field-missing: " + field)})
    }
    snapshot.manifestChecksum=MiniAWikiRetrievalV2.digest(dir+"/manifest.json");snapshot.searcher=new L.search.IndexSearcher(reader)
    return snapshot
  } catch(e) { try{this._closeSnapshot(snapshot)}catch(ignoreClose){};throw e }
}
MiniAWikiRetrievalV2.prototype._closeSnapshot = function(snapshot) {
  if(snapshot.refs>0)throw new Error("generation-reader-in-use")
  snapshot._closePending=true
  if(!snapshot._closeLock.tryLock())throw new Error("resource-close-busy")
  try {
    var failure
    if(!snapshot.reader)snapshot._readerClosed=true
    if(!snapshot.directory)snapshot._directoryClosed=true
    if(!snapshot._readerClosed) {
      try { snapshot.reader.close();snapshot._readerClosed=true }
      catch(e) {
        // Lucene may report a close error after its reference count reached zero.
        try{if(Number(snapshot.reader.getRefCount())===0)snapshot._readerClosed=true}catch(ignoreRef){}
        failure=e
      }
    }
    if(snapshot._readerClosed && !snapshot._directoryClosed) {
      try { snapshot.directory.close();snapshot._directoryClosed=true }
      catch(directoryError){if(!failure)failure=directoryError}
    }
    if(snapshot._readerClosed && snapshot._directoryClosed) {
      if(snapshot._slotHeld.compareAndSet(true,false))this._resourceSlots.release()
      this._pendingClosures.remove(snapshot);snapshot._closeQueued.set(false)
    }
    if(failure){
      this._closeFailures.incrementAndGet()
      if(!snapshot._managed && snapshot._slotHeld.get() && snapshot._closeQueued.compareAndSet(false,true))this._pendingClosures.add(snapshot)
      throw failure
    }
  } finally {snapshot._closeLock.unlock()}
}
// Transfer the validated publication searcher to the managed generation pool.
// A pinned old reader is never evicted to retain the new one.
MiniAWikiRetrievalV2.prototype._retainValidatedSnapshot = function(snapshot) {
  var self = this
  return this._guard(function() {
    if (self.closed || snapshot._closePending || self.serving.some(function(existing) { return existing.generation === snapshot.generation && existing.dir === snapshot.dir })) return false
    for (var i=self.serving.length-1;i>=0;i--) if (!self.serving[i].refs && self.serving.length>=2) { self._closeSnapshot(self.serving[i]); self.serving.splice(i,1) }
    if(self.serving.length>=2)return false
    snapshot._managed=true;self.serving.push(snapshot); return true
  })
}
// Read serving metadata through the same pointer and path checks for readers and maintenance.
MiniAWikiRetrievalV2._readGenerationPointer = function(path) {
  if (java.nio.file.Files.isSymbolicLink(new java.io.File(path).toPath())) throw new Error("unsafe-generation-pointer")
  var pointer
  try { pointer = af.fromJson(io.readFileString(path)) } catch(e) { throw new Error("invalid-generation-pointer") }
  if (!pointer || pointer.schema !== 1 || !/^[a-f0-9-]{36}$/.test(pointer.generation)) throw new Error("invalid-generation-pointer")
  return pointer
}

// Bind the metadata to the published pointer before using its contents.
MiniAWikiRetrievalV2._readGenerationManifest = function(root, pointer) {
  var dir = root + "/" + pointer.generation
  var path = dir + "/manifest.json"
  if (java.nio.file.Files.isSymbolicLink(new java.io.File(dir).toPath()) ||
      java.nio.file.Files.isSymbolicLink(new java.io.File(path).toPath()) ||
      String(new java.io.File(dir).getCanonicalPath()).indexOf(String(new java.io.File(root).getCanonicalPath()) + "/") !== 0) throw new Error("unsafe-generation-path")
  if (!io.fileExists(path) || MiniAWikiRetrievalV2.digest(path) !== pointer.checksum) throw new Error("generation-integrity-failure")
  return af.fromJson(io.readFileString(path))
}

// Recover the configured index options without opening Lucene segments from an older runtime.
MiniAWikiRetrievalV2.publishedLexicalConfig = function(root) {
  var pointerPath = root + "/current.json"
  if (!io.fileExists(pointerPath)) return __
  var pointer = MiniAWikiRetrievalV2._readGenerationPointer(pointerPath)
  var manifest = MiniAWikiRetrievalV2._readGenerationManifest(root, pointer)
  if (!isMap(manifest) || manifest.schema !== 3 || manifest.generation !== pointer.generation ||
      !/^[a-f0-9]{64}$/.test(manifest.merkle || "") ||
      MiniAWikiRetrievalV2.manifestMerkle(manifest) !== manifest.merkle) return __
  var lexical = manifest.lexical
  if (!isMap(lexical) || __MINI_A_WIKI_LEXICAL_LANGUAGES.indexOf(lexical.language) < 0 ||
      !isBoolean(lexical.shingles) || !isBoolean(lexical.ngrams)) return __
  return { language: lexical.language, shingles: lexical.shingles, ngrams: lexical.ngrams }
}

// Pin a validated current or fallback generation for the life of the request.
MiniAWikiRetrievalV2.prototype.acquire = function(deadline, preferPrevious, options) {
  var self = this
  return this._guard(function() {
    if (self.closed) throw new Error("retrieval-closed")
    if (isFunction(self.manager._maybeRefreshArtifactBundle)) self.manager._maybeRefreshArtifactBundle()
    if (self.manager._access !== "rw" && isFunction(self.manager._activeBundleRoot)) self.root = self.manager._activeBundleRoot() + "/.mini-a-wiki-serving"
    var currentPath = self.root + "/current.json", previousPath = self.root + "/previous.json"
    var currentOnly = options && options.currentOnly === true || self.currentOnly === true
    if (!io.fileExists(currentPath) && (currentOnly || !io.fileExists(previousPath))) throw new Error("v2-build-required")
    // `previous.json` is a validated rollback candidate written before a new
    // pointer becomes active. It is only a read fallback: corruption must not
    // silently rewrite activation state or bypass normal writer recovery.
    var candidates = io.fileExists(currentPath) ? [{ path: currentPath, fallback: false }] : []
    if (!currentOnly && io.fileExists(previousPath)) candidates.push({ path: previousPath, fallback: true })
    if (preferPrevious === true && candidates.length === 2) candidates.reverse()
    var primaryFailure
    for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
      var candidate = candidates[candidateIndex]
      try {
        var pointer = MiniAWikiRetrievalV2._readGenerationPointer(candidate.path)
        var generationDir = self.root + "/" + pointer.generation
        var cached = self.serving.filter(function(s) { return s.generation === pointer.generation && s.dir === generationDir && !s._closePending })[0]
        if (cached && cached.manifestChecksum !== pointer.checksum) throw new Error("generation-checksum-mismatch")
        if (!cached) {
          // Never evict a pinned reader. Retain at most two open generations.
          for (var i = self.serving.length - 1; i >= 0; i--) if (!self.serving[i].refs && self.serving.length >= 2) { self._closeSnapshot(self.serving[i]); self.serving.splice(i, 1) }
          if (self.serving.length >= 2) throw new Error("generation-reader-budget")
          var dir = generationDir
          var manifest = MiniAWikiRetrievalV2._readGenerationManifest(self.root, pointer)
          var analysis = self._resolveAnalysis(manifest)
          var catalog = self._validateStructural(dir, manifest, analysis)
          cached = self._openSnapshot(dir, manifest, catalog, analysis); cached._managed = true; cached.recoveredPointer = candidate.fallback === true; self.serving.push(cached)
        }
        cached.recoveredPointer = candidate.fallback === true
        cached.refs++; return cached
      } catch(e) {
        if (!candidate.fallback) primaryFailure = e
      }
    }
    throw (primaryFailure || new Error("generation-fallback-unavailable"))
  }, deadline)
}
MiniAWikiRetrievalV2.prototype.release = function(snapshot) {
  snapshot.pendingReleases.incrementAndGet()
  this._flushReleases()
}
MiniAWikiRetrievalV2.prototype.close = function() {
  var self = this
  this._guard(function() { self._flushTelemetry(); self.closed = true; self.cache = {}; self.cacheOrder = []; self.cacheSizes = {}; self.cacheBytes = 0 })
}
// Read only suppression metadata, skipping potentially large chunk payloads.
MiniAWikiRetrievalV2.suppressionProjection = function(path, journal) {
  var out = {}, selected = function(parts) {
    return journal ? parts.length === 1 && parts[0] === "phase" || parts.length === 3 && parts[0] === "operations" && parts[2] === "path" : parts.length === 3 && parts[0] === "sources" && (parts[2] === "page" || parts[2] === "active")
  }
  // Assign literal keys so dots and brackets in source identifiers remain intact.
  var put = function(parts, value) {
    var target = out
    for (var i = 0; i < parts.length; i++) {
      var key = String(parts[i])
      if (i === parts.length - 1) Object.defineProperty(target, key, { value: value, enumerable: true, configurable: true, writable: true })
      else {
        if (!Object.prototype.hasOwnProperty.call(target, key)) Object.defineProperty(target, key, { value: {}, enumerable: true, configurable: true, writable: true })
        target = target[key]
      }
    }
  }
  if (isFunction(io.scanJSON) && isFunction(io.copyJSONRange)) {
    io.scanJSON(path, function(event) {
      var parts = event.path
      if (event.phase === "value") {
        if (parts.length === 0 && event.type !== "map") throw new Error("corrupt-suppression-root")
        if (parts.length === 1 && parts[0] === (journal ? "operations" : "sources")) {
          if (event.type !== (journal ? "array" : "map")) throw new Error("corrupt-suppression-container")
          put(parts, {})
        }
        if (selected(parts)) {
          if (event.type === "map" || event.type === "array") throw new Error("invalid-suppression-value")
        } else if (parts.length > 0 && !(parts[0] === (journal ? "operations" : "sources") && parts.length <= 2)) return "skip"
      } else if (selected(parts)) {
        var bytes = new java.io.ByteArrayOutputStream()
        try {
          io.copyJSONRange(path, event.start, event.end, bytes)
          put(parts, af.fromJson(String(bytes.toString("UTF-8"))))
        } finally { bytes.close() }
      }
    })
  } else {
    var reader = new java.io.InputStreamReader(new java.io.FileInputStream(path), "UTF-8")
    var json = new Packages.com.google.gson.stream.JsonReader(reader)
    // Traverse selected containers only; Gson validates skipped values too.
    var visit = function(parts) {
      var token = String(json.peek())
      if (selected(parts)) {
        if (token === "STRING") put(parts, String(json.nextString()))
        else if (token === "BOOLEAN") put(parts, Boolean(json.nextBoolean()))
        else if (token === "NULL") { json.nextNull(); put(parts, null) }
        else throw new Error("invalid-suppression-value")
      } else if (parts.length === 0 || parts[0] === (journal ? "operations" : "sources") && parts.length <= 2) {
        if (token === "BEGIN_OBJECT") {
          put(parts, {})
          json.beginObject()
          while (json.hasNext()) visit(parts.concat([String(json.nextName())]))
          json.endObject()
        } else if (journal && parts.length === 1 && token === "BEGIN_ARRAY") {
          put(parts, {})
          json.beginArray()
          var index = 0
          while (json.hasNext()) visit(parts.concat([index++]))
          json.endArray()
        } else throw new Error("corrupt-suppression-container")
      } else json.skipValue()
    }
    try {
      visit([])
      if (String(json.peek()) !== "END_DOCUMENT") throw new Error("trailing-suppression-data")
    } finally { json.close() }
  }
  if (!isMap(out[journal ? "operations" : "sources"])) throw new Error("missing-suppression-container")
  return out
}
MiniAWikiRetrievalV2.prototype._pending = function() {
  var m = this.manager, paths, state = m._getIndexRoot() + "/.mini-a-wiki-state/manifest.json", pending = {}, token = ""
  if (io.fileExists(m._getIndexRoot() + "/.mini-a-wiki-folders/pending.json")) return { _all: true }
  var stamp = function(p) { var f = new java.io.File(p); return f.isFile() ? String(java.nio.file.Files.readAttributes(f.toPath(), java.nio.file.attribute.BasicFileAttributes).fileKey()) + ":" + String(java.nio.file.Files.getLastModifiedTime(f.toPath())) + ":" + Number(f.length()) : "missing" }
  try { paths = m._ingestJournalPaths() } catch(e) { return { _all: true } }
  token = paths.map(function(path) { return path + ":" + stamp(path) }).join("|") + "|" + stamp(state)
  if (this.suppression && this.suppression.token === token) return this.suppression.pending
  try {
    paths.forEach(function(path) { var j = MiniAWikiRetrievalV2.suppressionProjection(path, true); if (j.phase !== "complete") Object.keys(j.operations).forEach(function(key) { pending[j.operations[key].path] = true }) })
    if (io.fileExists(state)) {
      var authority = MiniAWikiRetrievalV2.suppressionProjection(state, false)
      if (!isMap(authority) || !isMap(authority.sources)) throw new Error("corrupt-state")
      Object.keys(authority.sources).forEach(function(k) { var source = authority.sources[k]; if (source.active === false) pending[source.page] = true })
    }
  } catch(e) { pending._all = true }
  var after = paths.map(function(path) { return path + ":" + stamp(path) }).join("|") + "|" + stamp(state)
  if (after !== token) return { _all: true }
  this.suppression = { token: token, pending: pending }
  return pending
}
MiniAWikiRetrievalV2.prototype._stamp = function(path, canonicalRoot) {
  if (this.manager._archiveRoot || ["fs", "s3fs"].indexOf(this.manager._backendType) < 0) return __
  var file = new java.io.File(this.manager._backend.root, path), filePath = file.toPath()
  var root = canonicalRoot || String(new java.io.File(this.manager._backend.root).getCanonicalPath()), attrs
  try { attrs = java.nio.file.Files.readAttributes(filePath, java.nio.file.attribute.BasicFileAttributes, java.nio.file.LinkOption.NOFOLLOW_LINKS) }
  catch(missingSource) { return __ }
  if (!attrs.isRegularFile() || !java.nio.file.Files.isReadable(filePath) || String(file.getCanonicalPath()).indexOf(root + "/") !== 0) return __
  return { modified: String(attrs.lastModifiedTime()), size: Number(attrs.size()), fileKey: String(attrs.fileKey()) }
}
MiniAWikiRetrievalV2.prototype._backendCall = function(method, path, deadline, used) {
  var started = Number(java.lang.System.nanoTime()), result, failed = true
  try {
    if (isNumber(deadline) && Date.now() >= deadline) throw new Error("request-deadline-exhausted")
    result = this.manager._backend[method](path, isNumber(deadline) ? {maxMillis:Math.max(1,deadline-Date.now()),__deadline:deadline} : __)
    failed = false
    return result
  } finally {
    if (isMap(used)) {
      var key = method === "read" ? "backendRead" : "backendExists"
      used[key + "Calls"] = (Number(used[key + "Calls"]) || 0) + 1
      used[key + "Millis"] = (Number(used[key + "Millis"]) || 0) + Math.max(0,(Number(java.lang.System.nanoTime())-started)/1000000)
      if (method === "read" && isString(result)) used.backendReadBytes = (Number(used.backendReadBytes) || 0) + MiniAWikiRetrievalV2.bytes(result)
      if (failed) used.backendFailures = (Number(used.backendFailures) || 0) + 1
    }
  }
}
MiniAWikiRetrievalV2.prototype._active = function(page, pending, permissions, deadline, used, canonicalRoot, snapshot) {
  if (!page || this.closed || pending._all || pending[page.path] || this.manager._isSearchExcludedPath(page.path)) return false
  if (this.manager._archiveRoot) return true
  // A static HTTP wiki is served solely from the validated pinned bundle; it
  // has no page endpoint against which an additional source permission probe
  // could be made.
  if (this.manager._backendType === "http") return true
  if (["fs", "s3fs"].indexOf(this.manager._backendType) < 0) {
    permissions = isMap(permissions) ? permissions : {}
    if (isNumber(deadline) && deadline <= Date.now()) return false
    if (!isDef(permissions[page.path])) {
      var allowed = false
      try { allowed = this._backendCall("exists", page.path, deadline, used) === true } catch(permissionError) {}
      permissions[page.path] = allowed
      this.metrics.permissionChecks = Number(this.metrics.permissionChecks || 0) + 1
      this.manager._auditRetrieval("source-permission", page.path, page.path, allowed, 0)
    }
    return permissions[page.path]
  }
  var stamp = this._stamp(page.path, canonicalRoot)
  if (!stamp || !page.stamp) return false
  if (stamp.modified === page.stamp.modified && stamp.size === page.stamp.size && stamp.fileKey === page.stamp.fileKey) return true
  return this._verifySource(page, stamp, snapshot, canonicalRoot, deadline, used)
}
// A remount or copy can change file identity without changing authoritative bytes.
// Keep proofs in the bounded process cache; never rewrite a pinned generation.
MiniAWikiRetrievalV2.prototype._verifySource = function(page, stamp, snapshot, canonicalRoot, deadline, used) {
  var self = this, stream, verified = false, cacheHit = false, readStarted = false, bytes = 0, started = Number(java.lang.System.nanoTime())
  var expired = function() { return isNumber(deadline) && Date.now() >= deadline }
  if (!snapshot || expired()) return false
  try {
    if (!page.locator) page = this.lookupPage(snapshot, page.path)
    if (!page) return false
    var record = this.lookupBlockReference(snapshot, page.locator)
    if (!record || !isString(record.checksum) || !/^[a-f0-9]{64}$/.test(record.checksum) || stamp.size !== record.bytes) return false
    var key = "source-proof:" + stringify([snapshot.generation,page.path,page.revision,record.checksum,stamp],__,"")
    cacheHit = this._guard(function() { return self.cache[key] === true }, deadline)
    if (!cacheHit) {
      if (expired()) return false
      readStarted = true
      stream = io.readFileStream(String(new java.io.File(this.manager._backend.root, page.path)))
      var checksum = sha256(stream)
      bytes = stamp.size
      stream.close(); stream = __
      if (checksum !== record.checksum || expired()) return false
    }
    var after = this._stamp(page.path, canonicalRoot), pending = this._pending()
    if (!after || stringify(after,__,"") !== stringify(stamp,__,"") || this.closed || pending._all || pending[page.path] || this.manager._isSearchExcludedPath(page.path) || expired()) return false
    if (!cacheHit) this._guard(function() { self._cachePut(key,true,MiniAWikiRetrievalV2.bytes(key) + 8) },deadline)
    verified = true
    return true
  } catch(e) { return false }
  finally {
    if (stream) try { stream.close() } catch(closeError) {}
    var elapsed = Math.max(0,(Number(java.lang.System.nanoTime())-started)/1000000)
    this.metrics.sourceVerificationReads = Number(this.metrics.sourceVerificationReads || 0) + (readStarted ? 1 : 0)
    this.metrics.sourceVerificationBytes = Number(this.metrics.sourceVerificationBytes || 0) + bytes
    this.metrics.sourceVerificationMillis = Number(this.metrics.sourceVerificationMillis || 0) + elapsed
    this.metrics.sourceVerificationCacheHits = Number(this.metrics.sourceVerificationCacheHits || 0) + (cacheHit ? 1 : 0)
    if (isMap(used)) {
      used.sourceVerificationBytes = Number(used.sourceVerificationBytes || 0) + bytes
      used.sourceVerificationMillis = Number(used.sourceVerificationMillis || 0) + elapsed
    }
    this.manager._auditRetrieval("source-verification",page ? page.path : "",page ? page.path : "",verified,bytes,{operation:"read",protocol:"file",verification:"sha256",cacheHit:cacheHit,totalMillis:elapsed})
  }
}
MiniAWikiRetrievalV2.prototype._body = function(snapshot, page, deadline, used) {
  var key = snapshot.generation + ":" + page.revision, self = this
  if (isNumber(deadline) && deadline <= Date.now()) throw new Error("request-deadline-exhausted")
  if (!self._active(page, self._pending(), __, deadline, used, __, snapshot)) throw new Error("stale-or-revoked-evidence")
  if (self.manager._archiveRoot || ["fs", "s3fs"].indexOf(self.manager._backendType) < 0) {
    if (isNumber(deadline) && deadline <= Date.now()) throw new Error("request-deadline-exhausted")
    var current = self._backendCall("read", page.path, deadline, used)
    if (!isString(current)) throw new Error("source-read-unavailable")
    if (sha1(current) !== page.revision) throw new Error("stale-evidence")
  }
  return this._guard(function() {
    if (self.closed) throw new Error("retrieval-closed")
  if (isDef(self.cache[key])) { self.metrics.cacheHits++; self.manager._auditRetrieval("serving-cache", key, page.path, true, 0, { operation: "read", protocol: "memory", cacheHit: true, totalMillis: 0 }); return self.cache[key] }
    self.metrics.cacheMisses++
    var started = Number(java.lang.System.nanoTime()), text, size
    try {
      var record = self.lookupBlockReference(snapshot,page.locator)
      text = self._readVerifiedBlock(self._blockFile(snapshot.dir, snapshot.manifest, page.locator,record), record)
      if (sha1(text) !== page.revision || text.length !== page.charLength) throw new Error("page-revision-binding-failure")
    }
    catch(readError) {
      self.manager._auditRetrieval("serving-block", page.locator, page.path, false, 0, { operation: "read", protocol: "file", totalMillis: Math.max(0,(Number(java.lang.System.nanoTime())-started)/1000000) })
      throw readError
    }
    size = MiniAWikiRetrievalV2.bytes(text)
    self.metrics.bodyReads++; self.metrics.bytesRead += size
    self.manager._auditRetrieval("serving-block", page.locator, page.path, true, size, { operation: "read", protocol: "file", totalMillis: Math.max(0,(Number(java.lang.System.nanoTime())-started)/1000000) })
    if (sha1(text) !== page.revision) throw new Error("stale-evidence")
    self._cachePut(key,text,size)
    return text
  }, deadline)
}
MiniAWikiRetrievalV2.prototype._analyzer = function(lexical, options) {
  lexical = lexical || this.manager._lexicalConfig
  if (!this.manager._ensureLucene()) throw new Error("lucene-unavailable")
  var adapter = ow.ch.__types.searchdb
  if (!isFunction(adapter.__toAnalyzer) || !isFunction(adapter.__lexicalOptions) || (lexical.shingles || lexical.ngrams) && !isFunction(adapter.__customAnalyzer)) throw new Error("analyzer-capability-unavailable")
  var primary = adapter.__toAnalyzer({ analyzer: lexical.language }), fields = new java.util.HashMap(), exact = new Packages.org.apache.lucene.analysis.standard.StandardAnalyzer()
  fields.put("exact", exact)
  var delegates = new java.util.ArrayList(), wrapper
  delegates.add(primary); delegates.add(exact)
  try {
    options = options || adapter.__lexicalOptions(this.manager._luceneLexicalOptions(lexical))
    if (options.shingles.enabled) { var shingle = adapter.__customAnalyzer("shingle", options); fields.put("prose__shingle", shingle); delegates.add(shingle) }
    if (options.characterNGrams.enabled) { var ngram = adapter.__customAnalyzer("ngram", options); fields.put("prose__ngram", ngram); delegates.add(ngram) }
    wrapper = new Packages.org.apache.lucene.analysis.miscellaneous.PerFieldAnalyzerWrapper(primary, fields)
    this.analyzers.put(wrapper, delegates)
    return wrapper
  } catch(e) { for (var i = 0; i < delegates.size(); i++) delegates.get(i).close(); throw e }
}
MiniAWikiRetrievalV2.prototype._closeAnalyzer = function(analyzer) {
  var delegates = this.analyzers.remove(analyzer)
  try { analyzer.close() } finally { for (var i = 0; delegates && i < delegates.size(); i++) delegates.get(i).close() }
}
// Publication keeps old generations and legacy artifacts. Cleanup is deliberately explicit.
// Lucene committed segment files and revision blocks are immutable. A new writer
// creates new segment/commit names and unlinks retired files in its own directory.
MiniAWikiRetrievalV2.prototype._linkFile = function(source, target) {
  java.nio.file.Files.createLink(new java.io.File(target).toPath(), new java.io.File(source).toPath())
}
MiniAWikiRetrievalV2.prototype._reuseFile = function(source, target, record, work) {
  var immutable = /^blocks\//.test(record.path) || /^index\/(segments_[A-Za-z0-9]+|_[A-Za-z0-9_.-]+)$/.test(record.path)
  if (this.config.linkImmutableFiles && immutable) {
    try {
      this._linkFile(source, target)
      work.linkedFiles++; work.linkedBytes += record.bytes; return immutable
    } catch(linkError) {
      // Cross-device, unsupported and denied hard links use the portable copy path.
      if (new java.io.File(target).exists()) throw linkError
    }
  }
  java.nio.file.Files.copy(new java.io.File(source).toPath(), new java.io.File(target).toPath())
  work.copiedFiles++; work.copiedBytes += record.bytes
  return immutable
}
MiniAWikiRetrievalV2.prototype._sharedBlockPath = function(locator) {
  if (!/^blocks\/[a-f0-9]{40}\.md$/.test(locator)) throw new Error("unsafe-artifact-path")
  var root = this.root + "/.blocks", path = root + "/" + locator.substring("blocks/".length)
  if (String(new java.io.File(path).getCanonicalPath()).indexOf(String(new java.io.File(root).getCanonicalPath()) + "/") !== 0) throw new Error("unsafe-artifact-path")
  return path
}
MiniAWikiRetrievalV2.prototype._stageSharedText = function(locator, text) {
  var path = this._sharedBlockPath(locator), parent = new java.io.File(path).getParentFile(), checksum = MiniAWikiRetrievalV2.digestText(text)
  if (!parent.exists()) java.nio.file.Files.createDirectories(parent.toPath())
  if (io.fileExists(path)) { if (MiniAWikiRetrievalV2.digest(path) !== checksum) throw new Error("immutable-block-conflict"); return { bytes: MiniAWikiRetrievalV2.bytes(text), checksum: checksum } }
  var temporary = path + ".tmp-" + java.util.UUID.randomUUID()
  try {
    this._writeServingFile(temporary, text)
    if (MiniAWikiRetrievalV2.digest(temporary) !== checksum) throw new Error("immutable-block-integrity-failure")
    this._syncPath(temporary, false)
    try { java.nio.file.Files.move(new java.io.File(temporary).toPath(), new java.io.File(path).toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE) }
    catch(raced) { if (!io.fileExists(path) || MiniAWikiRetrievalV2.digest(path) !== checksum) throw raced }
    this._syncPath(String(parent.getPath()), true)
  } finally { try { java.nio.file.Files.deleteIfExists(new java.io.File(temporary).toPath()) } catch(ignore) {} }
  return { bytes: MiniAWikiRetrievalV2.bytes(text), checksum: checksum }
}
// Schema 3 keeps shared immutable revision bytes outside a generation. Routed
// block-reference records, rather than links in every generation directory,
// are the ownership edges.
MiniAWikiRetrievalV2.prototype._blockRecords = function(manifest) {
  var records = {}
  if (manifest.schema !== 3) throw new Error("reindex-required")
  // Schema 3 keeps ownership beside the routed page records.  A block is not
  // a manifest-wide list: that would make every publication rediscover the
  // corpus merely to describe an unchanged immutable byte sequence.
  var catalog = this._resolveCatalogue(this.root + "/" + manifest.generation, manifest)
  Object.keys(catalog.blockRefs || {}).forEach(function(locator) {
    var record = catalog.blockRefs[locator]
    if (isMap(record) && record.locator === locator) { record = clone(record); record.path = locator; records[locator] = record }
  })
  return records
}
MiniAWikiRetrievalV2.prototype._blockPath = function(dir, manifest, locator, record) {
  if (!record) throw new Error("generation-block-missing")
  if (!isFinite(record.bytes) || record.bytes < 0 || !/^[a-f0-9]{64}$/.test(record.checksum)) throw new Error("invalid-generation-manifest")
  if (record.storage === "shared") return this._sharedBlockPath(locator)
  if (record.storage !== "generation") throw new Error("invalid-generation-manifest")
  var owner = record.ownerGeneration || manifest.generation
  if (!/^[a-f0-9-]{36}$/.test(String(owner))) throw new Error("invalid-generation-manifest")
  return this._path(owner===manifest.generation?dir:this.root + "/" + owner, locator)
}
MiniAWikiRetrievalV2.prototype._blockFile = function(dir, manifest, locator, record) {
  if (!record) record = this._lookupCatalogue(dir, manifest, "blockRefs", locator)
  return this._blockPath(dir, manifest, locator, record)
}
// Return the exact recoverable generation closure.  A schema-3 child only owns
// a delta, so every parent named by its catalogue descriptor is part of the
// reader contract too.  Do not use "all directories" as a retention policy:
// that makes reclamation permanently ineffective and hides abandoned staging
// generations after a crash.
MiniAWikiRetrievalV2.prototype._retentionClosure = function() {
  var retained = {}, expected = {}, queue = [], self = this
  var add = function(generation, checksum) {
    if (!/^[a-f0-9-]{36}$/.test(String(generation || "")) || retained[generation]) return
    retained[generation] = true; if (checksum) expected[generation] = checksum; queue.push(String(generation))
  }
  ;["current.json", "previous.json"].forEach(function(name) {
    var path = self.root + "/" + name
    if (!io.fileExists(path)) return
    var pointer = af.fromJson(io.readFileString(path))
    if (!isMap(pointer) || pointer.schema !== 1 || !/^[a-f0-9-]{36}$/.test(String(pointer.generation || ""))) throw new Error("invalid-generation-pointer")
    if (!/^[a-f0-9]{64}$/.test(String(pointer.checksum || ""))) throw new Error("invalid-generation-pointer")
    add(pointer.generation, pointer.checksum)
  })
  this.serving.forEach(function(snapshot) { if (snapshot && snapshot.manifest) add(snapshot.manifest.generation, snapshot.manifestChecksum) })
  while (queue.length) {
    var generation = queue.shift(), manifestPath = self.root + "/" + generation + "/manifest.json"
    if (!io.fileExists(manifestPath)) throw new Error("reclamation-deferred-missing-generation")
    if (expected[generation] && MiniAWikiRetrievalV2.digest(manifestPath) !== expected[generation]) throw new Error("generation-integrity-failure")
    var manifest = af.fromJson(io.readFileString(manifestPath)), descriptor = self._catalogueDescriptor(manifest)
    if (manifest.schema !== 3) throw new Error("reindex-required")
    if (descriptor.base !== true) {
      add(descriptor.parent.generation, descriptor.parent.checksum)
    }
  }
  return retained
}
// Mark only the retained closure. This deliberately resolves complete
// block-reference maps during maintenance; publication and serving paths do
// not call it. A collector is re-run immediately before every delete.
MiniAWikiRetrievalV2.prototype._markSharedReachability = function(retained) {
  var reachable = {}, self = this
  Object.keys(retained).forEach(function(generation) {
    var manifestPath = self.root + "/" + generation + "/manifest.json", manifest = af.fromJson(io.readFileString(manifestPath))
    if (manifest.schema !== 3) throw new Error("reindex-required")
    Object.keys(self._blockRecords(manifest)).forEach(function(locator) { reachable[locator] = true })
  })
  return reachable
}
// Shared immutable blocks are reclaimed with a journalled mark/sweep. A
// malformed or interrupted journal never authorizes deletion. The final mark
// is made from disk while the publication lock is held, immediately before
// each unlink, so a stale candidate list cannot race a recovered pointer.
MiniAWikiRetrievalV2.prototype.reclaimSharedBlocks = function(options) {
  options = options || {}
  if (!this.config.sharedBlockStore && options.generations !== true) return { ok: true, skipped: "shared-block-store-disabled", removed: 0 }
  var store = this.root + "/.blocks", journal = store + "/reclaim.json", reachable = {}, removed = 0, removedGenerations = 0, self = this, channel, lock
  try {
    if (!io.fileExists(store) && options.generations !== true) return { ok: true, removed: 0 }
    if (io.fileExists(journal)) {
      var recovery = af.fromJson(io.readFileString(journal))
      // Schema 1 journals predate the exact-closure list. They contain no
      // authority to delete: recover by discarding their candidate set and
      // making a fresh mark below. Schema 2 records the retained roots too.
      if (!isMap(recovery) || [1,2].indexOf(recovery.schema) < 0 || ["planned","marked","deleting","complete"].indexOf(recovery.phase) < 0 || !isArray(recovery.candidates) || recovery.schema === 2 && !isArray(recovery.retainedGenerations)) return { ok: false, error: "reclamation-deferred-invalid-journal", removed: 0, recoveryJournal: true }
    }
    // Publication and sweep share one OS lock.  A failed or interrupted sweep
    // is conservative: its journal is retained and later runs re-mark first.
    channel = new java.io.RandomAccessFile(this.root + "/publish.lock", "rw").getChannel()
    lock = channel.tryLock(); if (!lock) throw new Error("publication-busy")
    var retained = this._retentionClosure(); reachable = this._markSharedReachability(retained)
    var candidates = [], blocks = new java.io.File(store).listFiles() || []
    for (var b=0; b<blocks.length; b++) if (blocks[b].isFile() && /^[a-f0-9]{40}\.md$/.test(String(blocks[b].getName()))) {
      var locator = "blocks/" + String(blocks[b].getName())
      if (!reachable[locator]) candidates.push(locator)
    }
    var generationCandidates = [], children = new java.io.File(this.root).listFiles() || []
    for (var g = 0; g < children.length; g++) {
      var child = children[g], name = String(child.getName())
      if (child.isDirectory() && !java.nio.file.Files.isSymbolicLink(child.toPath()) && /^[a-f0-9-]{36}$/.test(name) && !retained[name]) generationCandidates.push(name)
    }
    if (options.dryRun === true) return { ok: true, dryRun: true, generations: generationCandidates, blocks: candidates, retainedGenerations: Object.keys(retained) }
    io.mkdir(store)
    this._atomic(journal, { schema: 2, phase: "planned", candidates: candidates, retainedGenerations: Object.keys(retained).sort() }, true, true)
    this._atomic(journal, { schema: 2, phase: "marked", candidates: candidates, retainedGenerations: Object.keys(retained).sort() }, true, true)
    candidates.forEach(function(locator) {
      self._atomic(journal, { schema: 2, phase: "deleting", candidates: candidates, retainedGenerations: Object.keys(retained).sort(), deleting: locator }, true, true)
      reachable = self._markSharedReachability(self._retentionClosure())
      if (!reachable[locator]) { java.nio.file.Files.deleteIfExists(new java.io.File(self._sharedBlockPath(locator)).toPath()); removed++ }
    })
    // Generation directories outside the exact retention closure have no
    // recovery role once their blocks have been marked from retained roots.
    var children = new java.io.File(this.root).listFiles() || []
    for (var i=0; i<children.length; i++) {
      var child = children[i], generation = String(child.getName())
      if (child.isDirectory() && !java.nio.file.Files.isSymbolicLink(child.toPath()) && /^[a-f0-9-]{36}$/.test(generation) && !retained[generation]) { io.rm(String(child.getPath())); removedGenerations++ }
    }
    this._atomic(journal, { schema: 2, phase: "complete", candidates: candidates, retainedGenerations: Object.keys(retained).sort(), removed: removed, removedGenerations: removedGenerations }, true, true)
    java.nio.file.Files.deleteIfExists(new java.io.File(journal).toPath())
    return { ok: true, removed: removed, retained: Object.keys(reachable).length, removedGenerations: removedGenerations }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), removed: removed, recoveryJournal: io.fileExists(journal) } }
  finally { try { if(lock)lock.release() } catch(ignoreLock) {}; try { if(channel)channel.close() } catch(ignoreChannel) {} }
}
MiniAWikiRetrievalV2.prototype._publicationCheckpoint = function(step, dir) {
  if (isFunction(this._publicationFault)) this._publicationFault(step, dir)
}
// Called only while holding publish.lock. A generation without a manifest
// cannot have been served. Complete old generations still require offline
// reclamation because another process may hold a reader for them.
MiniAWikiRetrievalV2.prototype._removeAbandonedStaging = function() {
  var retained = this._retentionClosure(), children = new java.io.File(this.root).listFiles() || [], removed = 0
  for (var i = 0; i < children.length; i++) {
    var child = children[i], name = String(child.getName())
    if (/^[a-f0-9-]{36}$/.test(name) && !retained[name] && child.isDirectory() &&
        !java.nio.file.Files.isSymbolicLink(child.toPath()) && !io.fileExists(String(child.getPath()) + "/manifest.json")) {
      io.rm(String(child.getPath())); removed++
    }
  }
  return removed
}
MiniAWikiRetrievalV2.prototype._newWriter = function(directory, analyzer) {
  var L = Packages.org.apache.lucene
  return new L.index.IndexWriter(directory, new L.index.IndexWriterConfig(analyzer))
}
// A publication mutates an isolated view of catalogue records.  Keeping this
// behind a transaction boundary is important: readers only ever see immutable
// shard operations and future callers must not reach into a retained snapshot
// and modify one of its maps directly.
var RoutedCatalogueTransaction = function(engine, parent, generation, work) {
  this.engine=engine;this.parent=parent;this.generation=generation;this.work=work
  this.maps=["pages","passages","reverseLinks","moveReverse","blockRefs"]
  this.operations={};this.cache={};this.pageDelta=0;this.passageDelta=0
  var self=this;this.maps.forEach(function(name){self.operations[name]={upsert:{},tombstones:[]};self.cache[name]={}})
}
RoutedCatalogueTransaction.prototype.get=function(map,key){
  var op=this.operations[map]
  if(!op)throw new Error("invalid-catalogue-map")
  if(Object.prototype.hasOwnProperty.call(op.upsert,key))return op.upsert[key]
  if(op.tombstones.indexOf(key)>=0)return __
  if(Object.prototype.hasOwnProperty.call(this.cache[map],key))return this.cache[map][key]
  var value=this.engine._lookupCatalogue(this.parent.dir,this.parent.manifest,map,key)
  this.cache[map][key]=value;this.work.catalogueKeyLookups=(Number(this.work.catalogueKeyLookups)||0)+1
  return value
}
RoutedCatalogueTransaction.prototype.put=function(map,key,value){
  var op=this.operations[map], existed=isDef(this.get(map,key))
  op.tombstones=op.tombstones.filter(function(item){return item!==key});op.upsert[key]=value
  if(!existed){if(map==="pages")this.pageDelta++;if(map==="passages")this.passageDelta++}
  return value
}
RoutedCatalogueTransaction.prototype.tombstone=function(map,key){
  var op=this.operations[map], existed=isDef(this.get(map,key))
  delete op.upsert[key];if(existed&&op.tombstones.indexOf(key)<0)op.tombstones.push(key)
  if(existed){if(map==="pages")this.pageDelta--;if(map==="passages")this.passageDelta--}
}
RoutedCatalogueTransaction.prototype.delta=function(){var self=this;this.maps.forEach(function(name){self.operations[name].tombstones.sort()});return{schema:1,maps:this.operations}}
RoutedCatalogueTransaction.prototype.stats=function(){return{pageCount:Number(this.parent.manifest.catalogue.stats.pageCount)+this.pageDelta,passageCount:Number(this.parent.manifest.catalogue.stats.passageCount)+this.passageDelta}}
MiniAWikiRetrievalV2.prototype.build = function(changes, options) {
  if (options && options.authoritative === true) changes = __
  var m = this.manager, self = this
  if (this.capabilityError) return {ok:false,error:this.capabilityError}
  if (m._access !== "rw") return { ok: false, error: "wiki is read-only" }
  if (["fs", "s3fs"].indexOf(m._backendType) < 0 || m._archiveRoot) return { ok: false, error: "v2-backend-unsupported" }
  var work = { linkedFiles: 0, linkedBytes: 0, copiedFiles: 0, copiedBytes: 0, reusedChecksums: 0, reusedChecksumBytes: 0, reverseTargetsVisited: 0, legacyCataloguePagesVisited: 0, catalogueKeysCopied: 0, sharedPageRecords: 0, sharedPassageRecords: 0, retiredBlocksNotStaged: 0, retiredBlockBytesNotStaged: 0, retiredBlockUnlinksAvoided: 0, sameRevisionBlocksReused: 0 }, reused={}, oldBlocks={}, reusedPageBlocks={}, transaction
  work.publicationTimingsMillis={}
  var stageStarted=Number(java.lang.System.nanoTime()), finishStage=function(name){var now=Number(java.lang.System.nanoTime());work.publicationTimingsMillis[name]=(now-stageStarted)/1000000;stageStarted=now}
  var generation = String(java.util.UUID.randomUUID()), dir = this.root + "/" + generation, writer, directory, analyzer, old, snapshot, fileLock, channel, activated = false, cleanupAfterActivation = false
  try {
    io.mkdir(this.root)
    channel = new java.io.RandomAccessFile(this.root + "/publish.lock", "rw").getChannel()
    fileLock = channel.tryLock(); if (!fileLock) throw new Error("publication-busy")
    io.mkdir(dir); io.mkdir(dir + "/index"); if (!this.config.sharedBlockStore) io.mkdir(dir + "/blocks")
    this._publicationCheckpoint("staging-created", dir)
    var catalog = { schema: 1, generation: generation, wikiId: sha1(m._getBackendIdentity()), pages: {}, passages: {}, reverseLinks: {}, moveReverse: {}, blockRefs: {} }
    finishStage("preparation")
    if (isArray(changes)) {
      old = this.acquire()
      // Bound the parent chain without leaving successfully written source
      // pages permanently unsearchable after the 32nd incremental update.
      if (Number(old.manifest.catalogue.depth) >= 32) {
        changes = __
        work.automaticCompaction = true
      }
    }
    if (isArray(changes)) {
      transaction = new RoutedCatalogueTransaction(this,old,generation,work)
      finishStage("catalogueFork")
      old.manifest.files.forEach(function(file) {
        // Block retention is determined after applying the affected page set.
        if (/^index\//.test(file.path) && self._reuseFile(self._path(old.dir, file.path), self._path(dir, file.path), file, work)) reused[file.path]=file
      })
      finishStage("fileStaging")
    }
    // Stable logical identities are derived from the prior compatible catalogue.
    // An explicit full rebuild can repair missing/incompatible artifacts without
    // reading them as a serving generation.
    if (!old && !(options && options.authoritative === true) && io.fileExists(this.root + "/current.json")) {
      try { old = this.acquire() } catch(identityUnavailable) {}
    }
    analyzer = this._analyzer()
    var L = Packages.org.apache.lucene
    directory = L.store.FSDirectory.open(java.nio.file.Paths.get(dir + "/index"))
    writer = this._newWriter(directory, analyzer)
    this._publicationCheckpoint("writer-open", dir)
    finishStage("writerInitialization")
    var paths
    if (isArray(changes)) paths = changes.filter(function(p,i,a) { return a.indexOf(p) === i })
    else if (isFunction(m._backend.enumerate)) {
      var enumeration = m._backend.enumerate("")
      if (!enumeration || enumeration.ok !== true || !isArray(enumeration.pages)) throw new Error("source-enumeration-failed")
      paths = enumeration.pages.filter(function(path) { return !m._isHiddenPath(path) })
    } else paths = m.list("")
    var affectedBlocks = {}, writtenBlocks = {}, changedPaths = {}
    var getRecord=function(map,key){return transaction?transaction.get(map,key):catalog[map][key]}
    var putRecord=function(map,key,value){if(transaction)return transaction.put(map,key,value);catalog[map][key]=value;return value}
    var removeRecord=function(map,key){if(transaction)return transaction.tombstone(map,key);delete catalog[map][key]}
    var adjustBlock=function(locator,amount){
      var state=affectedBlocks[locator]
      if(!state){var prior=getRecord("blockRefs",locator);state=affectedBlocks[locator]={prior:prior,count:(prior?Number(prior.references):0)}}
      state.count+=amount;return state
    }
    var moveIdentityPages={},moveIdentityPassages={}
    if(transaction&&isMap(m._servingMoveOrigins))Object.keys(m._servingMoveOrigins).forEach(function(target){
      var origin=m._servingMoveOrigins[target], page=getRecord("pages",origin)
      if(!page)return
      moveIdentityPages[target]=page
      page.passageIds.forEach(function(id){var passage=getRecord("passages",id);if(passage)moveIdentityPassages[id]=passage})
    })
    paths.forEach(function(path) {
      path = self.manager._normalizeRetrievalPath(path)
      var previous = getRecord("pages",path)
      var excluded = m._isSearchExcludedPath(path), raw, sourceMissing = false, stamp
      if (!excluded) {
        var beforeRead = self._stamp(path)
        raw = m._backend.read(path)
        if (!isString(raw)) {
          var sourceStatus = isFunction(m._backend.sourceStatus) ? m._backend.sourceStatus(path) : __
          if (isArray(changes) && sourceStatus && sourceStatus.status === "missing") sourceMissing = true
          else throw new Error("source-read-failed")
        } else {
          stamp = self._stamp(path)
          if (stringify(beforeRead, __, "") !== stringify(stamp, __, "")) throw new Error("source-changed-during-build")
          if (previous && old && old.manifest.passageChars === self.config.passageChars && !m._servingMoveOrigins && sha1(raw) === previous.revision) {
            // A requested update with identical authoritative bytes needs no
            // parser, postings churn or Lucene delete/add. Keep the revision's
            // immutable records; only refresh the validated source stamp.
            if (stringify(previous.stamp, __, "") !== stringify(stamp, __, "")) {
              var refreshed = {}; Object.keys(previous).forEach(function(key) { refreshed[key] = previous[key] }); refreshed.stamp = stamp; putRecord("pages",path,refreshed)
              var refreshedTargets = {}
              previous.links.forEach(function(link) { refreshedTargets[link.resolved] = true })
              Object.keys(refreshedTargets).forEach(function(target) {
                var postings = getRecord("reverseLinks",target) || []
                putRecord("reverseLinks",target,postings.map(function(entry) {
                  if (entry.path !== path) return entry
                  return { path: entry.path, title: entry.title, links: entry.links, stamp: stamp }
                }))
                work.reverseTargetsVisited++
              })
            }
            work.unchangedPagesReused = Number(work.unchangedPagesReused || 0) + 1
            if (!reusedPageBlocks[previous.locator]) { reusedPageBlocks[previous.locator] = true; work.sameRevisionBlocksReused++ }
            var unchangedBlock=getRecord("blockRefs",previous.locator)
            if(unchangedBlock&&unchangedBlock.storage==="shared")work.sharedBlocksReferenced=(Number(work.sharedBlocksReferenced)||0)+1
            return
          }
        }
      }
      // This is the publication proof scope. It contains only source entries
      // whose binding, postings or deletion is emitted by this transaction.
      changedPaths[path] = true
      var previousPassages={}
      if (previous) {
        if (isMap(catalog.moveReverse)) (previous.moveTargets || []).forEach(function(target) {
          var posting = (getRecord("moveReverse",target) || []).filter(function(source) { return source !== path })
          if(posting.length)putRecord("moveReverse",target,posting)
          else removeRecord("moveReverse",target)
        })
        previous.passageIds.forEach(function(id) { var priorPassage=getRecord("passages",id);if(priorPassage){previousPassages[id]=priorPassage;if(priorPassage.path===path)removeRecord("passages",id)} })
        adjustBlock(previous.locator,-1)
        var priorTargets = {}
        previous.links.forEach(function(link) {
          if (priorTargets[link.resolved]) return
          priorTargets[link.resolved] = true; work.reverseTargetsVisited++
          var posting = (getRecord("reverseLinks",link.resolved) || []).filter(function(entry) { return entry.path !== path })
          if (posting.length) putRecord("reverseLinks",link.resolved,posting)
          else removeRecord("reverseLinks",link.resolved)
        })
      }
      var remove = java.lang.reflect.Array.newInstance(L.index.Term, 1); remove[0] = new L.index.Term("page", path)
      writer.deleteDocuments(remove); removeRecord("pages",path)
      if (excluded || sourceMissing) return
      var parsed = MiniAWikiRetrievalV2.parse(path, raw, self.config.passageChars), meta = af.fromJson(stringify(m.parseFrontmatter(raw).meta, __, ""))
      self.metrics.parsedPages++
      var locator = "blocks/" + parsed.revision + ".md"
      var blockPath = self.config.sharedBlockStore ? self._sharedBlockPath(locator) : self._path(dir, locator)
      var existingBlock=getRecord("blockRefs",locator)
      if(existingBlock) {
        // Raw source hashes to the existing immutable block. Defer its reuse
        // until retained-block staging, which still undergoes full validation.
        if(!reusedPageBlocks[locator]) { reusedPageBlocks[locator]=true;work.sameRevisionBlocksReused++ }
      } else {
        if (self.config.sharedBlockStore) {
          var staged = self._stageSharedText(locator, raw), sharedRecord = { path: locator, bytes: staged.bytes, checksum: staged.checksum }
          // Schema-2 generations reference this immutable store entry directly.
          // Do not recreate a generation-local hard link for every retained page.
          reused[locator] = sharedRecord
        } else if (!io.fileExists(blockPath)) self._writeServingFile(blockPath, raw)
        else if (sha1(io.readFileString(blockPath)) !== parsed.revision) throw new Error("immutable-block-conflict")
        writtenBlocks[locator]=true
      }
      var movedFrom = isMap(m._servingMoveOrigins) ? m._servingMoveOrigins[path] : __
      var identityPrevious = old ? (transaction?(movedFrom?moveIdentityPages[path]:previous):old.catalog.pages[movedFrom || path]) : __
      if (!movedFrom && isMap(m._servingMoveOrigins) && Object.keys(m._servingMoveOrigins).some(function(target) { return m._servingMoveOrigins[target] === path })) identityPrevious = __
      var stablePageId = identityPrevious ? identityPrevious.pageId : sha1(catalog.wikiId + ":" + path + (m._servingMoveOrigins ? ":" + parsed.revision : ""))
      var oldKeys = {}, newKeys = {}, oldRaw
      if (identityPrevious) {
        identityPrevious.passageIds.forEach(function(id) {
          var record = transaction?(previousPassages[id]||moveIdentityPassages[id]):old.catalog.passages[id]
          if (!record.textHash) {
            if (isUnDef(oldRaw)) oldRaw = io.readFileString(self._blockFile(old.dir, old.manifest, identityPrevious.locator))
            if (sha1(oldRaw) !== identityPrevious.revision) throw new Error("identity-block-mismatch")
          }
          var key = (record.textHash || sha1(oldRaw.substring(record.charStart, record.charEnd))) + ":" + stringify(record.headingAncestry, __, "") + ":" + record.kind
          if (!oldKeys[key]) oldKeys[key] = []
          oldKeys[key].push(id)
        })
      }
      parsed.passages.forEach(function(record) {
        record.textHash = sha1(record.text)
        var key = record.textHash + ":" + stringify(record.headingAncestry, __, "") + ":" + record.kind
        newKeys[key] = (newKeys[key] || 0) + 1
      })
      var page = { wikiId: catalog.wikiId, pageId: stablePageId, path: path, revision: parsed.revision, title: meta.title || path, description: meta.description || "", metadata: meta, outline: parsed.outline, linesTotal: parsed.linesTotal, charLength: raw.length, links: [], passageIds: [], locator: locator, stamp: stamp }
      m._extractLinkEntries(parsed.linkText).forEach(function(entry) { var resolved = entry.type === "wiki" ? entry.raw : m.resolveLink(path, entry.raw); if (resolved) page.links.push({ target: entry.raw, resolved: resolved }) })
      var scopes = MiniAWikiRetrievalV2.repositoryScopes(raw, meta.repository_source && meta.source_language)
      var firstScope = 0
      var openScopes = []
      parsed.passages.forEach(function(passage) {
        var text = passage.text; delete passage.text
        var identityKey = passage.textHash + ":" + stringify(passage.headingAncestry, __, "") + ":" + passage.kind
        passage.passageId = oldKeys[identityKey] && oldKeys[identityKey].length === 1 && newKeys[identityKey] === 1 ? oldKeys[identityKey][0] : sha1(page.pageId + ":" + passage.passageId + ":" + passage.textHash + ":" + parsed.revision)
        passage.path = path; passage.pageId = page.pageId; passage.wikiId = catalog.wikiId; passage.generation = generation
        putRecord("passages",passage.passageId,passage); page.passageIds.push(passage.passageId)
        var doc = new L.document.Document()
        doc.add(new L.document.StringField("id", passage.passageId, L.document.Field.Store.YES))
        doc.add(new L.document.StringField("page", path, L.document.Field.Store.YES))
        // Index identities once per page. A coverage marker detects mixed generations.
        doc.add(new L.document.StringField("vskillReady", "1", L.document.Field.Store.NO))
        if (page.passageIds.length === 1) {
          m._skillKeys(meta).forEach(function(key) {
            doc.add(new L.document.StringField("vskill0", key, L.document.Field.Store.NO))
          })
        }
        if (isString(meta.repository_source)) {
          var repository = (isString(meta.repository_name) ? meta.repository_name : meta.repository_source.split("/")[0]).toLowerCase()
          doc.add(new L.document.StringField("repository", repository, L.document.Field.Store.NO))
          // Only a configured name identifies a project. A leading folder may be ordinary, such as docs.
          if (isString(meta.repository_name)) doc.add(new L.document.StringField("repositoryNamed", repository, L.document.Field.Store.NO))
          doc.add(new L.document.StringField("sourceKind", meta.source_language ? "code" : "doc", L.document.Field.Store.NO))
          // Use the ordinary passage lifecycle for additions, changes and tombstones.
          while (firstScope < scopes.length && scopes[firstScope].start < passage.charEnd) openScopes.push(scopes[firstScope++])
          openScopes = openScopes.filter(scope => scope.end > passage.charStart)
          MiniAWikiRetrievalV2.indexRepositoryRules(doc, text, passage, openScopes, meta.source_language)
          var symbols = openScopes.map(scope => scope.name).slice(0, 64)
          var words = MiniAWikiRetrievalV2.repositoryWords
          var split = words(text)
          var facets = MiniAWikiRetrievalV2.repositoryFacets(split)
          var names = symbols.join(" ")
          doc.add(new L.document.TextField("repoBody", split, L.document.Field.Store.NO))
          doc.add(new L.document.TextField("repoSymbols", names + " " + words(names), L.document.Field.Store.NO))
          doc.add(new L.document.TextField("repoContext", words(meta.repository_source + " " + passage.headingAncestry.join(" ")), L.document.Field.Store.NO))
          doc.add(new L.document.TextField("repoFacets", facets, L.document.Field.Store.NO))
          doc.add(new L.document.StoredField("repoFunctions", names))
          doc.add(new L.document.StringField("repoProjection", "1", L.document.Field.Store.NO))
        }
        doc.add(new L.document.StringField("recordType", "passage", L.document.Field.Store.YES))
        doc.add(new L.document.TextField("prose", text, L.document.Field.Store.NO))
        if (m._lexicalConfig.shingles) doc.add(new L.document.TextField("prose__shingle", text, L.document.Field.Store.NO))
        if (m._lexicalConfig.ngrams) doc.add(new L.document.TextField("prose__ngram", text, L.document.Field.Store.NO))
        doc.add(new L.document.TextField("exact", text, L.document.Field.Store.NO))
        doc.add(new L.document.StoredField("text", text))
        doc.add(new L.document.TextField("title", String(page.title) + " " + String(meta.aliases || "") + " " + String(meta.tags || ""), L.document.Field.Store.NO))
        doc.add(new L.document.TextField("heading", passage.headingAncestry.join(" "), L.document.Field.Store.NO))
        writer.addDocument(doc)
      })
      page.moveTargets = []
      // Preserve legacy move rewrites inside examples/front matter independently
      // of prose-only navigation links.
      m._extractLinkEntries(raw).forEach(function(entry) {
        var target = entry.raw.split("#")[0], resolved = entry.type === "wiki" ? target : m.resolveLink(path, target)
        if (resolved && page.moveTargets.indexOf(resolved) < 0) page.moveTargets.push(resolved)
      })
      page.moveTargets.forEach(function(target) {
        putRecord("moveReverse",target,(getRecord("moveReverse",target) || []).concat([path]))
      })
      putRecord("pages",path,page)
      adjustBlock(locator,1)
      var targets = {}
      page.links.forEach(function(link) { if (!targets[link.resolved]) targets[link.resolved] = []; targets[link.resolved].push(link) })
      Object.keys(targets).forEach(function(target) {
        work.reverseTargetsVisited++
        putRecord("reverseLinks",target,(getRecord("reverseLinks",target) || []).concat([{ path: path, title: page.title, links: targets[target], stamp: stamp }]))
      })
    })
    // Direct reference counts remove only newly retired immutable blocks.
    Object.keys(affectedBlocks).forEach(function(locator) {
      var state=affectedBlocks[locator]
      if(state.count<=0){removeRecord("blockRefs",locator);if(state.prior){work.retiredBlocksNotStaged++;work.retiredBlockBytesNotStaged+=Number(state.prior.bytes)||0}if(writtenBlocks[locator]&&!self.config.sharedBlockStore)java.nio.file.Files.deleteIfExists(new java.io.File(self._path(dir,locator)).toPath());else work.retiredBlockUnlinksAvoided++;return}
      var prior=state.prior||reused[locator], blockPath=self.config.sharedBlockStore?self._sharedBlockPath(locator):self._path(dir,locator)
      if(!prior)prior={bytes:Number(new java.io.File(blockPath).length()),checksum:MiniAWikiRetrievalV2.digest(blockPath)}
      putRecord("blockRefs",locator,{locator:locator,bytes:Number(prior.bytes),checksum:prior.checksum,storage:self.config.sharedBlockStore?"shared":"generation",ownerGeneration:self.config.sharedBlockStore?__:((prior&&prior.ownerGeneration)||generation),references:state.count})
    })
    finishStage("pageUpdates")
    writer.commit(); writer.close(); writer = null; directory.close(); directory = null; this._closeAnalyzer(analyzer); analyzer = null
    finishStage("writerCommitClose")
    this._publicationCheckpoint("writer-closed", dir)
    if(isArray(changes))finishStage("blockStaging")
    // Do not publish or enumerate a flattened catalogue.  Schema-3 shards
    // are written from the transaction below; the in-memory view is retained
    // only until the newly-written generation has been bound to Lucene.
    var catalogueChecksum
    finishStage("catalogueWrite")
    // Schema 3 is the sole local serving format.  A full reindex is a
    // depth-zero base; an incremental build is a delta over its predecessor.
    var schema = 3
    var manifest = { schema: schema, merkleFormat: "canonical-json-v1", parser: 6, passageChars: this.config.passageChars, generation: generation, fingerprint: this.fingerprint, lexical: m._lexicalConfig, indexContract: this.indexContract, files: [] }
    // Turn publication-local reachability counters into immutable routed
    // descriptors only after all page mutations have completed.  This keeps
    // updates bounded while making every reference independently verifiable.
    if(!transaction)Object.keys(catalog.blockRefs).forEach(function(locator) {
      var references = isMap(catalog.blockRefs[locator]) ? Number(catalog.blockRefs[locator].references) : Number(catalog.blockRefs[locator])
      var prior = reused[locator], path = self.config.sharedBlockStore ? self._sharedBlockPath(locator) : self._path(dir, locator)
      if (!prior) prior = { bytes: Number(new java.io.File(path).length()), checksum: MiniAWikiRetrievalV2.digest(path) }
      catalog.blockRefs[locator] = { locator: locator, bytes: Number(prior.bytes), checksum: prior.checksum, storage: self.config.sharedBlockStore ? "shared" : "generation", ownerGeneration:self.config.sharedBlockStore?__:generation, references: references }
    })
    if (this.config.sharedBlockStore) manifest.files = manifest.files.filter(function(file) { return !/^blocks\//.test(file.path) })
    if (manifest.schema === 3) {
      var delta = transaction ? transaction.delta() : this._catalogueDelta({ pages:{}, passages:{}, reverseLinks:{}, moveReverse:{}, blockRefs:{} }, catalog), shards = this._writeCatalogueShards(dir, delta, work)
      // The schema-3 manifest is the immutable routing table.  The data
      // shards are deliberately not represented by a monolithic catalogue
      // record, which lets a cold reader validate metadata before touching
      // page/passages it will not serve.
      manifest.files = this._files(dir,reused,work)
      var stats=transaction?transaction.stats():{pageCount:Object.keys(catalog.pages).length,passageCount:Object.keys(catalog.passages).length}
      manifest.catalogue = { schema: 3, transactionFormat:"routed-delta-v1", base: !transaction, wikiId: catalog.wikiId, shards: shards, depth: transaction ? Number(old.manifest.catalogue.depth) + 1 : 0, stats: stats }
      if (transaction) manifest.catalogue.parent = { generation: old.generation, checksum: MiniAWikiRetrievalV2.digest(old.dir + "/manifest.json") }
      manifest.merkle = MiniAWikiRetrievalV2.manifestMerkle(manifest)
      work.catalogueDeltaRecords = Object.keys(delta.maps.pages.upsert).length + delta.maps.pages.tombstones.length
      work.catalogueDeltaBytes = Number(work.catalogueShardBytes) || 0
    }
    this._writeServingFile(dir + "/manifest.json", stringify(manifest, __, ""))
    finishStage("manifestWrite")
    this._publicationCheckpoint("manifest-written", dir)
    var bindingReads=this.metrics.validationBlockReads, bindingReused=this.metrics.validationReusedPages
    var validated = this._validatePublication(dir, manifest, {catalog:transaction?__:catalog,transaction:transaction,changedPaths:changedPaths,checksum:catalogueChecksum})
    finishStage("artifactValidation")
    work.bindingBlockReads=this.metrics.validationBlockReads-bindingReads;work.bindingReusedPages=this.metrics.validationReusedPages-bindingReused
    this._publicationCheckpoint("artifacts-validated", dir)
    snapshot = this._openSnapshot(dir, manifest, transaction?__:validated)
    var probe = snapshot.searcher.search(new L.search.MatchAllDocsQuery(), 2)
    for (var sample = 0; sample < probe.scoreDocs.length; sample++) {
      var stored = m._luceneStoredDoc(snapshot.searcher, probe.scoreDocs[sample].doc), passage = this.lookupPassage(snapshot,String(stored.get("id")))
      if (!passage || String(stored.get("recordType")) !== "passage") throw new Error("generation-probe-failed")
      var probePage=this.lookupPage(snapshot,passage.path), probeBlock=this.lookupBlockReference(snapshot,probePage.locator)
      var block = io.readFileString(self._blockFile(dir, manifest, probePage.locator,probeBlock))
      if (sha1(block) !== passage.revision || block.substring(passage.charStart, passage.charEnd) !== String(stored.get("text"))) throw new Error("generation-evidence-probe-failed")
    }
    this._publicationCheckpoint("searcher-verified", dir)
    finishStage("searcherVerification")
    // Fault hook is used only by local regression fixtures, never configuration.
    if (isFunction(this._beforeActivate)) this._beforeActivate(dir)
    this._syncGeneration(dir, manifest)
    finishStage("generationSynchronization")
    var pointerPath = this.root + "/current.json"
    // Keep exactly one prior, already-active pointer for safe reader recovery.
    // The backup is durable before activation; it never changes source content.
    if (io.fileExists(pointerPath)) {
      if (java.nio.file.Files.isSymbolicLink(new java.io.File(pointerPath).toPath())) throw new Error("unsafe-generation-pointer")
      var priorPointer, priorValid = false
      try {
        try { priorPointer = af.fromJson(io.readFileString(pointerPath)) } catch(priorParseError) { throw new Error("invalid-generation-pointer") }
        if (!priorPointer || priorPointer.schema !== 1 || !/^[a-f0-9-]{36}$/.test(priorPointer.generation)) throw new Error("invalid-generation-pointer")
        var priorDir = this.root + "/" + priorPointer.generation
        if (java.nio.file.Files.isSymbolicLink(new java.io.File(priorDir).toPath())) throw new Error("unsafe-generation-path")
        if (MiniAWikiRetrievalV2.digest(priorDir + "/manifest.json") !== priorPointer.checksum) throw new Error("generation-integrity-failure")
        // Explicit source recovery must not replace a healthy predecessor with
        // an invalid current publication.
        if (options && options.authoritative === true) this._validate(priorDir, af.fromJson(io.readFileString(priorDir + "/manifest.json")))
        priorValid = true
      } catch(priorError) {
        if (isArray(changes) || !(options && options.authoritative === true) || /unsafe-/.test(__miniAErrMsg(priorError))) throw priorError
      }
      if (priorValid) this._atomic(this.root + "/previous.json", priorPointer, true, true)
    }
    this._atomic(pointerPath, { schema: 1, generation: generation, checksum: MiniAWikiRetrievalV2.digest(dir + "/manifest.json") }, true)
    activated = true
    cleanupAfterActivation = this.config.sharedBlockStore === true && !isArray(changes)
    finishStage("activation")
    this._publicationCheckpoint("pointer-activated", dir)
    if(old){this.release(old);old=null}
    try { if (this._retainValidatedSnapshot(snapshot)) snapshot = null } catch(retentionBusy) { try { this.manager._logFn("warn", "[wiki] validated searcher retention deferred") } catch(ignoreLog) {} }
    if(snapshot){this._closeSnapshot(snapshot);snapshot=null}
    var pendingExport = this.manager._deferServingExport === true || this.manager._knowledgeJournalPending && this.manager._knowledgeJournalPending()
    var exported = this.config.bundlePath ? (pendingExport ? { ok: false, deferred: true, error: "ingest-pending" } : this.exportBundle(this.config.bundlePath)) : __
    finishStage("readerRetentionExport")
    return { ok: !exported || exported.ok || exported.deferred === true, activationSucceeded: true, localPublished: true, bundle: exported, generation: generation, pages: Number(manifest.catalogue.stats.pageCount), passages: Number(manifest.catalogue.stats.passageCount), updatedPages: paths.length, updateWork: work }
  } catch(e) { activated = activated || e._pointerActivated === true; return { ok: false, error: __miniAErrMsg(e), code: __miniAErrMsg(e).split(":")[0], bindingFailure: e.bindingFailure, previousGenerationPreserved: true, activationSucceeded: activated, localPublished: activated, generation: activated ? generation : __, updateWork: work } }
  finally {
    try { if (snapshot) this._closeSnapshot(snapshot) } catch(ignoreS) {}
    try { if (writer) writer.rollback() } catch(ignoreW) {}
    try { if (directory) directory.close() } catch(ignoreD) {}
    try { if (analyzer) this._closeAnalyzer(analyzer) } catch(ignoreA) {}
    try { if (old) this.release(old) } catch(ignoreO) {}
    // Only our own unpublished directory is safe to remove without tracking
    // readers in other processes. Post-rename failures are publications too.
    if (!activated && fileLock) try { io.rm(dir) } catch(ignoreFailedStaging) {}
    if (activated && !isArray(changes) && fileLock) try { work.abandonedGenerationsRemoved = this._removeAbandonedStaging() } catch(ignoreAbandonedStaging) {}
    try { if (fileLock) fileLock.release(); if (channel) channel.close() } catch(ignoreL) {}
    // Full rebuilds (including the depth-limit rebuild) are maintenance
    // boundaries. Ordinary deltas must not pay for full reachability scans.
    // Deferred residue remains until full reindex or explicit reclamation.
    // The sweeper reacquires the publication lock and preserves recovery roots.
    if (cleanupAfterActivation) try { this.reclaimSharedBlocks() } catch(ignoreCleanup) {}
  }
}
MiniAWikiRetrievalV2.terms = function(query) {
  var matcher = java.util.regex.Pattern.compile("[\\p{L}\\p{N}_-]+", java.util.regex.Pattern.UNICODE_CHARACTER_CLASS).matcher(String(query).toLowerCase()), out = []
  while (matcher.find() && out.length < 32) { var term = String(matcher.group()); if (out.indexOf(term) < 0) out.push(term) }
  return out
}
// Preserve explicit Lucene syntax across search and question answering.
MiniAWikiRetrievalV2.explicitQuery = function(query) {
  return /(^|\s)(?:title|heading|prose|content|exact):/i.test(query) || /\s(?:AND|OR|NOT)\s/.test(query) || /^"[\s\S]*"$/.test(query)
}

// Repeated titles and headings should not drown out a match in the passage itself.
MiniAWikiRetrievalV2.prototype._answerBoosts = function(boosts) {
  boosts.put("title", java.lang.Float.valueOf(0.25))
  boosts.put("heading", java.lang.Float.valueOf(0.5))
}

// Prefer prose on the named subject without allowing a title-only match.
MiniAWikiRetrievalV2.prototype._answerSubject = function(branch, parsed, qb) {
  var names = branch.text.match(/\b[A-Z][a-zA-Z0-9]{1,}\b/g)
  if (!names || !parsed) return parsed
  var title = qb.createBooleanQuery("title", names.slice(0, 3).join(" "))
  if (!title) return parsed
  branch.names = names.slice(0, 3).map(t => t.toLowerCase())
  var search = Packages.org.apache.lucene.search
  var ranked = new search.BooleanQuery.Builder()
  ranked.add(parsed, search.BooleanClause.Occur.MUST)
  ranked.add(new search.BoostQuery(title, java.lang.Float.valueOf(2)), search.BooleanClause.Occur.SHOULD)
  return ranked.build()
}

// Bridge conversational wording to documentation terms in the secondary
// English prose query only. These are recall hints, never identity aliases.
MiniAWikiRetrievalV2.prototype._answerAlternatives = function(text) {
  var hints = {
    chat: "conversation", modify: "change", deleting: "delete", remove: "delete",
    saved: "persist", locate: "find", fetch: "retrieve", display: "show",
    folder: "directory", setup: "install", startup: "start", execute: "run",
    cancelled: "cancel", continue: "resume", simultaneously: "concurrent",
    mandatory: "required", maximum: "limit", example: "sample", secrets: "credentials",
    check: "verify", permission: "access", cost: "price", spending: "cost"
  }
  var words = text.toLowerCase().match(/\b[a-z]+\b/g) || []
  var extra = []
  for (var i = 0; i < words.length && extra.length < 2; i++) {
    var hint = hints[words[i]]
    if (isString(hint) && !words.includes(hint) && !extra.includes(hint)) extra.push(hint)
  }
  return extra
}

// Prefer passages that actually connect the requested subjects. These are ranking
// hints only. A matching sentence never establishes a formal ontology edge.
MiniAWikiRetrievalV2.requirementQuestion = /\b(?:prerequisites?|required for|requirements? for|needs? to|depends? on|necessary for)\b/i

// Score only simple questions. Compound prompts keep their existing clause coverage.
MiniAWikiRetrievalV2.answerFocus = function(query) {
  if (/\band\b[\s\S]*\band\b|[?;]\s+\S/i.test(query)) return
  var pair = /\brelationship between (.+?) and (.+?)\s*[?.!]*$/i.exec(query)
  var need = MiniAWikiRetrievalV2.requirementQuestion
  if (!pair && !need.test(query)) return
  var words = function(text) {
    return text.toLowerCase().match(/[a-z0-9_-]+/g) || []
  }
  var subjects = pair ? pair.slice(1).map(part => words(part).filter(w => !/^(?:a|an|the)$/.test(w))) :
    [words(query.replace(need, "")).filter(w => w.length > 2 && !/^(?:the|what|how|are|which|does|for|and|with)$/.test(w))]
  if (subjects.some(group => !group.length)) return

  // Keep the original ranking for ties and unrelated passages.
  return function(text) {
    var tokens = new Set(words(text))
    if (pair) {
      if (!subjects.every(group => group.every(w => tokens.has(w)))) return 0
      return /\b(?:creates?|created|manages?|managed|uses?|depends? on|references?|contains?|owns?)\b/i.test(text) ? 2 : 1
    }
    if (!subjects[0].some(w => tokens.has(w))) return 0
    if (/^#{1,6}\s+(?:prerequisites?|requirements?|dependencies)\b/im.test(text)) return 3
    return /\b(?:must|requires?|needed|depends? on|necessary)\b/i.test(text) ? 1 : 0
  }
}

// Connect recurring question constructions to language used in documentation.
MiniAWikiRetrievalV2.answerPhrases = [
  [MiniAWikiRetrievalV2.requirementQuestion, "prerequisites", "must be", "requires", "depends on"],
  [/\b(?:at the same time|simultaneous\w*|in parallel|overlap\w*)\b/i, "one at a time", "concurrent execution", "wait for the end"],
  [/\b(?:beats? me to|another (?:editor|writer)|simultaneous edits)\b/i, "revision conflict", "concurrent modification"],
  [/\b(?:runs? out of|exceed\w*|go(?:es|ing)? over) (?:the |a |its )?(?:\w+ )?(?:budget|limit|quota)\b/i, "budget exhaustion", "limit exceeded", "over budget"],
  [/\b(?:cancel\w*|discard\w*|back out)\b/i, "last committed", "unsaved changes"],
  [/\b(?:without (?:a|an|the) (?:language )?model|no model)\b/i, "model free", "no model required"],
  [/\b(?:omit\w*|leave (?:out|blank)|not (?:been |yet )?(?:set up|configured|specified)|hasn.t been set up|nothing is specified)\b/i, "falls back", "when omitted", "default to"],
  [/\b(?:continue an interrupted|pick up where|carry on after|resume)\b/i, "resume from", "new budget", "last checkpoint"],
  [/\b(?:on disk|across restarts|survive a restart)\b/i, "persistent storage", "persist to disk"],
  [/\b(?:without (?:changing|writing|modifying)|preview)\b/i, "dry run", "read only"]
]

// Use a single phrase family to keep work bounded and avoid mixing intents.
MiniAWikiRetrievalV2.prototype._answerPhrases = function(text) {
  var match = MiniAWikiRetrievalV2.answerPhrases.find(row => row[0].test(text))
  return match ? match.slice(1) : []
}

// Put the answer cue in the existing supplementary search, alongside the body match.
MiniAWikiRetrievalV2.prototype._answerCueQuery = function(parsed, phrases, qb) {
  if (!parsed || !phrases.length) return parsed
  var search = Packages.org.apache.lucene.search
  var builder = new search.BooleanQuery.Builder()
  builder.add(parsed, search.BooleanClause.Occur.MUST)
  phrases.forEach(function(text) {
    var cue = qb.createPhraseQuery("prose", text, 2)
    if (cue) builder.add(new search.BoostQuery(cue, java.lang.Float.valueOf(2.5)), search.BooleanClause.Occur.SHOULD)
  })
  return builder.build()
}

// Reserve part of the existing seed pool for coverage across independent clauses.
MiniAWikiRetrievalV2.prototype._answerBranches = function(query) {
  var clean = function(text) {
    return text.replace(/\b(a|about|an|are|as|at|be|by|can|did|do|does|for|from|give|has|how|i|if|in|is|it|me|my|of|on|or|the|to|what|when|where|why|which|who|will|with|would)\b/ig, " ").trim()
  }
  var parts = String(query).split(/[?;]\s+/)
  if (parts.length === 1) parts = String(query).split(/\s+and\s+/i)
  if (parts.length === 2 && parts.every(p => /\S\s+\S/.test(clean(p)))) {
    return parts.map(part => ({ kind: "clause", text: part }))
  }

  // Only a literal identifier in a Markdown key column can win the definition search.
  var text = clean(String(query))
  var identifiers = text.match(/\b[a-z][a-z0-9_]{8,}\b/ig) || []
  if (identifiers.length && /\b(default|values?|option|setting|flag|parameter)\b/i.test(query)) {
    var name = identifiers.sort((a, b) => b.length - a.length)[0]
    return [{ kind: "definition", text: name, row: new RegExp("^\\s*\\|\\s*`?" + name + "\\b", "im") }]
  }
  return /\S\s+\S/.test(text) ? [{ kind: "body", text: text }] : []
}

// Split identifiers while keeping their literal form for exact API queries.
MiniAWikiRetrievalV2.repositoryWords = function(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_.\/-]+/g, " ")
}

// Assign a bounded set of technical concepts to each passage locally.
// These labels support search only. They are never assertions or citations.
MiniAWikiRetrievalV2.repositoryFacets = function(text) {
  var rules = [
    [/\b(?:return|returns|result|output|response)\b/i, "return output result response"],
    [/\b(?:raise|throw|error|exception|panic|fail(?:ed|ure)?|reject|invalid)\b/i, "failure exception error invalid reject"],
    [/\b(?:default|fallback|unset|otherwise)\b|\|\||\?\?|:-/i, "default fallback unspecified"],
    [/\b(?:getenv|environment|options?|config(?:uration)?|params?|flags?)\b|\$\{?[A-Z_]{3}/i, "settings options environment configuration"],
    [/\b(?:timeout|delay|duration|expires?|ttl|seconds?|deadline)\b/i, "timeout duration lifetime expiry"],
    [/\b(?:limit|maximum|capacity|quota|size|max)\b/i, "limit maximum capacity size"],
    [/\b(?:import|include|require|loadLib|dependencies)\b/i, "import dependency library"],
    [/\b(?:delete|remove|cleanup|free|clear|dispose|release)\b/i, "delete remove release cleanup"],
    [/\b(?:create|init|initialize|new|construct)\b/i, "create initialize constructor"],
    [/\b(?:parse|decode|unmarshal|deserialize)\b/i, "parse read decode input"],
    [/\b(?:serialize|encode|stringify|marshal)\b/i, "serialize encode write output"]
  ]
  return rules.filter(rule => rule[0].test(text)).map(rule => rule[1]).join(" ")
}

// Locate declaration lines once per changed page. Carry the nearest enclosing
// definition over passage boundaries, but never past a closing scope.
MiniAWikiRetrievalV2.repositoryScopes = function(raw, language) {
  if (!language) return []
  var scopes = []
  var active = []
  var offset = 0
  var depth = 0
  var python = language === "python"
  raw.split("\n").forEach(function(line) {
    var start = offset
    offset += line.length + 1
    if (!line.trim() || line.length > 8192) return
    var indent = line.search(/\S/)
    if (python) {
      while (active.length && active[active.length - 1].indent >= indent) active.pop().end = start
    }
    var match = line.match(/^\s*(?:(?:public|private|protected|static|abstract|async|export|default|final|synchronized)\s+)*(?:class|interface|enum|type|def|function|func(?:\s*\([^)]*\))?)\s+([\w$]+)/) ||
      line.match(/^\s*(?:(?:var|const|let)\s+)?([\w$.]+)\s*[:=]\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>)/) ||
      line.match(/^\s*(?:(?:[\w$<>\[\]*.,]+\s+)+\**)?([\w$]+)\s*\([^;{}]*\)\s*(?:throws\s+[\w., ]+)?\s*\{/) ||
      line.match(/^\s*-\s+name:\s*([^#]{1,120})/)
    if (match && !/^(?:if|else|switch|for|catch|while|try|return|synchronized)$/.test(match[1])) {
      var scope = { name: match[1].trim(), start: start, end: raw.length, depth: depth, indent: indent }
      scopes.push(scope)
      if (python || line.includes("{")) active.push(scope)
      else scope.end = offset
    }
    if (python) return
    var code = line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*$/g, "")
    depth = Math.max(0, depth + (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length)
    while (active.length && active[active.length - 1].depth >= depth) active.pop().end = offset
  })
  return scopes
}

// Keep flag spelling (including case), while folding configuration names.
MiniAWikiRetrievalV2.repositoryOption = function(name) {
  return name.startsWith("-") ? name : name.toLowerCase()
}

// Extract bounded, line-grounded search hints, not unconditional assertions.
// Preserve the containing function, guard and literal source span together.
MiniAWikiRetrievalV2.repositoryRules = function(text, start, scopes, language) {
  var rows = []
  var offset = start
  var shell = /^(?:sh|shell|bash)$/i.test(language || "")
  text.split("\n").some(function(line) {
    var position = offset
    offset += line.length + 1
    if (rows.length >= 64) return true
    if (!line.trim() || line.length > 4096) return false
    var names = new Set()
    var guard = /\b(?:if|unless|when|otherwise|case|provided|requires?)\b|\[\s+-[nz]\s|&&|\?\?|\s\?\s|\$\{[^}]*:-/i.test(line)
    var fallback = /\b(?:defaults?|fallback|unset|otherwise)\b|\|\||\?\?|\$\{[^}]*:-|\[\s+-z\s/i.test(line)
    var match

    // Keep explicit option references, including single-character flag names.
    function collect(pattern, prefix) {
      while ((match = pattern.exec(line)) && names.size < 12) {
        var name = (prefix || "") + match[1]
        if (name.length <= 96 && !/^(?:true|false|null|undefined|var|const|let|return)$/.test(name)) names.add(name)
      }
    }

    collect(/(?:\b(?:getenv|lookupenv|getproperty|flag\.(?:string|bool|int)|addoption)\s*\(\s*["']|\$\{?|\b(?:args|opts|options|config|cfg|env)\.)([A-Za-z_][\w.-]*)/gi)
    collect(/\bflag\.\w+Var\s*\(\s*[^,]+,\s*["']([a-zA-Z_][\w.-]*)/g)
    collect(/^\s*\|\s*[`"']?([a-zA-Z_][\w.-]*)[`"']?\s*\|/g)
    if (!shell || !/\[\[?\s+-[a-zA-Z]\s/.test(line)) {
      collect(/(?:^|[\s(`"',|])(--?[a-zA-Z][\w-]*)(?=$|[\s=`"',)|:])/g)
    }
    if (shell) collect(/(?:^|\|)\s*([a-zA-Z])\)/g, "-")
    if (guard || fallback) collect(/`([a-zA-Z_][\w.-]*)`/g)

    // Ordinary locals, schema descriptors and Go short declarations are not
    // configuration. Require a setting cue for an otherwise plain assignment.
    var bindings = /(?:^|[^\w.-])([A-Za-z_][\w.-]*)["']?\s*(:|=)(?!=|>)/g
    while ((match = bindings.exec(line)) && names.size < 12) {
      var key = match[1]
      if (key.length > 96 || /^(?:err|ok|_|type|name|description|default|desc|json|error|result|return|var|const|let|case|value|https?|true|false|null|undefined)$/i.test(key)) continue
      var setting = /^(?:args|opts|options|cfg|config|env)\./i.test(key) || /^[A-Z][A-Z0-9_]+$/.test(key)
      var schema = match[2] === ":" && (!language || /^(?:ya?ml|json)$/i.test(language) ||
        /\b(?:default|type|description|toNumber|toBoolean|toString)\b/i.test(line))
      if (setting || schema || shell || !language || fallback) names.add(key)
    }
    if (!names.size) return false

    // Prefer the innermost known declaration, and never leak a sibling's name.
    var owner
    scopes.forEach(function(scope) {
      if (scope.start < offset && scope.end > position) owner = scope.name
    })
    names.forEach(function(name) {
      if (rows.length >= 64) return
      var key = MiniAWikiRetrievalV2.repositoryOption(name)
      var dot = key.lastIndexOf(".")
      var row = { key: key, start: position, end: position + line.length }
      if (owner) row.owner = owner
      if (guard) row.conditional = true
      if (fallback) row.fallback = true
      if (key.startsWith("-")) row.flag = true
      if (dot > 0) row.leaf = key.substring(dot + 1)
      rows.push(row)
    })
    return false
  })
  return rows
}

// Keep exact options and function/option pairs out of the prose analyzer.
// The stored spans refer to the current passage revision and retire with it.
MiniAWikiRetrievalV2.indexRepositoryRules = function(doc, text, passage, scopes, language) {
  var L = Packages.org.apache.lucene
  var rows = MiniAWikiRetrievalV2.repositoryRules(text, passage.charStart, scopes, language)
  if (!rows.length) return
  var fields = new Map()
  var behavior = new Set()
  var indexed = new Set()

  // Deduplicate repeated mentions within one posting.
  function field(key, value) {
    if (!fields.has(key)) fields.set(key, new Set())
    fields.get(key).add(value)
  }

  rows.forEach(function(row) {
    field("repoOption", row.key)
    if (row.leaf) field("repoOption", row.leaf)
    if (row.owner) {
      var owner = row.owner.toLowerCase()
      field("repoBinding", owner + "/" + row.key)
      if (owner.includes(".")) field("repoBinding", owner.split(".").pop() + "/" + row.key)
    }
    if (row.flag) behavior.add("flag option command argument switch")
    if (row.fallback) {
      field("repoDefault", row.key)
      behavior.add("default fallback unset value")
    }
    if (row.conditional) {
      field("repoCondition", row.key)
      behavior.add("condition conditional require enabled when")
    }
    indexed.add(text.substring(row.start - passage.charStart, row.end - passage.charStart))
  })
  fields.forEach(function(values, name) {
    values.forEach(function(value) {
      doc.add(new L.document.StringField(name, value, L.document.Field.Store.NO))
    })
  })
  var context = MiniAWikiRetrievalV2.repositoryWords(Array.from(indexed).join(" "))
  doc.add(new L.document.TextField("repoRuleText", context + " " + Array.from(behavior).join(" "), L.document.Field.Store.NO))
  doc.add(new L.document.StoredField("repoRules", JSON.stringify(rows)))
}

// Distinguish an explicitly named file or declaration from a passing reference.
// Score only text already in the authorized pool. Never use model terms here.
MiniAWikiRetrievalV2.repositorySourceScore = function(metadata, text, query) {
  var source = metadata.repository_source
  if (!isString(source)) return 0
  var file = source.split("/").pop().toLowerCase()
  var stem = file.replace(/\.[a-z0-9]+$/, "")
  var tokens = (query.match(/[a-zA-Z0-9][\w.-]*/g) || []).slice(0, 40)
  var names = tokens.map(word => word.toLowerCase().replace(/\.$/, ""))
  var project = (isString(metadata.repository_name) ? metadata.repository_name : source.split("/")[0]).toLowerCase()
  var score = 0

  // The maximum two-rank score is 350. Move a bare source heading
  // below body matches even when the heading was the first lexical hit.
  if (metadata.source_language && /^\s*#+\s+[^\n]+\s*$/.test(text)) return -360
  if (file.length >= 4 && names.includes(file)) score += 100
  else if (stem !== project && stem.length >= 4 && names.includes(stem) && !/^(?:index|main|test|config|common|default|utils)$/.test(stem)) score += 45

  // Recognize a call or declaration of a qualified API member.
  if (metadata.source_language) {
    var qualified = tokens.find(word => /[a-zA-Z_]\.[a-zA-Z_]/.test(word))
    if (qualified) {
      var member = qualified.replace(/\.$/, "").split(".").pop()
      if (member.length >= 3 && member.length <= 96 && /^(?:[a-zA-Z_]\w*)$/.test(member) &&
          new RegExp("\\b" + member + "\\s*\\(").test(text)) score += 35
    }
  }

  // Definition questions often match many incidental uses of a project name.
  if (/\b(?:acronym|abbreviation|stands? for|short for)\b/i.test(query)) {
    var expansions = text.match(/\b[A-Z][A-Z0-9]{1,14}\s*\([A-Za-z][^()\n]{4,90}\)/g) || []
    if (expansions.some(value => names.includes(value.split(/[\s(]/)[0].toLowerCase()))) score += 360
  }
  return score
}

// Limit results to a configured repository name. Folder names only favor their pages,
// because words such as docs, test or scheduler often have their ordinary meaning.
MiniAWikiRetrievalV2.prototype._repositoryScope = function(reader, builder, names) {
  var L = Packages.org.apache.lucene
  if (names.length !== 1) return
  var named = new L.index.Term("repositoryNamed", names[0])
  if (reader.docFreq(named) > 0) {
    builder.add(new L.search.TermQuery(named), L.search.BooleanClause.Occur.FILTER)
    return
  }
  var folder = new L.search.ConstantScoreQuery(new L.search.TermQuery(new L.index.Term("repository", names[0])))
  builder.add(new L.search.BoostQuery(folder, java.lang.Float.valueOf(4)), L.search.BooleanClause.Occur.SHOULD)
}

// Build a literal, project-scoped BM25 query. Never parse generated search
// terms as Lucene syntax or let them select a different project.
MiniAWikiRetrievalV2.prototype._repositoryQuery = function(snapshot, analyzer, query, plan, structured, lexical) {
  var L = Packages.org.apache.lucene
  var reader = snapshot.reader
  var qb = new L.util.QueryBuilder(analyzer)
  var split = MiniAWikiRetrievalV2.repositoryWords
  var symbols = query.match(/[a-zA-Z0-9][a-zA-Z0-9_.-]*/g) || []
  var names = []
  symbols.slice(0, 40).forEach(function(word) {
    var name = word.toLowerCase().replace(/\.$/, "")
    if (!names.includes(name) && reader.docFreq(new L.index.Term("repository", name)) > 0) names.push(name)
  })
  var words = symbols.filter(word => !names.includes(word.toLowerCase()) && MiniAWikiRetrievalV2.focusTerms(word).length)
    .slice(0, 32)
  var content = words.join(" ") || query
  var parts = split(content)
  var body = new L.search.BooleanQuery.Builder()

  // Treat symbols, their components, section headings and intent as distinct signals.
  function add(field, text, weight) {
    if (!text.trim()) return
    var clause = qb.createBooleanQuery(field, text)
    if (clause) body.add(new L.search.BoostQuery(clause, java.lang.Float.valueOf(weight)), L.search.BooleanClause.Occur.SHOULD)
  }

  add("prose", content, 2)
  add("exact", content, 1)
  add("repoBody", parts, 1.4)
  add("repoSymbols", content, 1.1)
  add("repoContext", parts, 0.7)
  add("repoFacets", parts, 0.45)
  var identifiers = words.filter(word => /[a-z][A-Z]|[A-Z]{2}[a-z]|_|\./.test(word)).join(" ")
  add("exact", identifiers, 2)
  add("repoSymbols", identifiers, 2)

  // Reward phrases in source paths, headings and code. Use only the strongest
  // match per field so a verbose question cannot accumulate overlapping boosts.
  if (lexical) {
    var phrases = new Set()
    var previous
    symbols.slice(0, 40).forEach(function(word) {
      var name = word.toLowerCase().replace(/\.$/, "")
      if (names.includes(name) || !MiniAWikiRetrievalV2.focusTerms(word).length || name.length > 96) {
        previous = __
        return
      }
      var components = split(word).trim()
      if (components.includes(" ")) phrases.add(components)
      if (previous) phrases.add(previous + " " + components)
      previous = components
    })

    // Analyzer stopword removal can turn a phrase into a single generic token.
    function boostPhrases(field, weight) {
      var matches = new java.util.ArrayList()
      Array.from(phrases).slice(0, 12).forEach(function(phrase) {
        var match = qb.createPhraseQuery(field, phrase)
        if (match instanceof L.search.PhraseQuery) matches.add(match)
      })
      if (matches.isEmpty()) return
      var strongest = new L.search.DisjunctionMaxQuery(matches, java.lang.Float.valueOf(0))
      body.add(new L.search.BoostQuery(strongest, java.lang.Float.valueOf(weight)), L.search.BooleanClause.Occur.SHOULD)
    }

    boostPhrases("repoContext", 0.6)
    boostPhrases("repoBody", 0.35)
    boostPhrases("repoSymbols", 1.5)

    // A project may itself be the topic of a definition. Search its text
    // without relaxing the project filter or matching every source path.
    if (names.length === 1 && (/\b(?:acronym|abbreviation|stands? for|short for)\b/i.test(query) ||
        (!words.length && /\bwhat is\b/i.test(query)))) {
      add("exact", names[0], 1)
    }
  }

  // Match verbatim flags even when the language analyzer drops single letters.
  // Limit ordinary word boosts to distinctive names, especially in prose.
  if (structured) {
    var defaults = /\b(?:default\w*|fallback|unspecified|omitted|unset|otherwise)\b/i.test(query)
    var conditions = /\b(?:when|unless|if|condition\w*|require\w*|enabled|disabled|missing)\b/i.test(query)
    var settings = defaults || conditions || /\b(?:flags?|options?|settings?|config\w*|argument\w*|variable\w*|parameter\w*)\b/i.test(query)
    var keys = new Set()
    var flags = /(?:^|[\s(`"',|])(--?[a-zA-Z][\w-]*)(?=$|[\s=`"',)|:?.])/g
    var flag
    while ((flag = flags.exec(query)) && keys.size < 8) keys.add(flag[1])
    var owners = words.map(word => word.toLowerCase().replace(/\.$/, "")).slice(0, 8)

    // Generated plan terms never introduce a new structured key or constraint.
    words.forEach(function(word) {
      var key = word.toLowerCase().replace(/\.$/, "")
      if (keys.size >= 16 || key.length < 3 || key.length > 96 ||
          /^(?:default|defaults|configuration|type|options?|value|name|true|false|return|error|using|function|command|support|file|code|settings?)$/.test(key)) return
      var frequency = reader.docFreq(new L.index.Term("repoOption", key))
      var explicit = /[_.]|[a-z][A-Z]|^[A-Z]{3}/.test(word.replace(/\.$/, "")) || query.includes("`" + key + "`")
      if (frequency && (explicit || (settings && key.length >= 7 && frequency <= 32))) keys.add(key)
    })

    // Exact clauses are additive. Keep passage prose and symbol matches eligible.
    function boostRule(field, key, weight) {
      var term = new L.index.Term(field, key)
      if (!reader.docFreq(term)) return
      var exact = new L.search.TermQuery(term)
      body.add(new L.search.BoostQuery(exact, java.lang.Float.valueOf(weight)), L.search.BooleanClause.Occur.SHOULD)
    }

    keys.forEach(function(key) {
      boostRule("repoOption", key, key.startsWith("-") ? 8 : 1.1)
      if (defaults) boostRule("repoDefault", key, 2)
      if (conditions) boostRule("repoCondition", key, 1.5)
      owners.forEach(function(owner) {
        if (owner !== key) boostRule("repoBinding", owner + "/" + key, 4)
      })
    })
    // A generic word such as "when" must not favor every assignment in a file.
    if (keys.size) add("repoRuleText", parts, 0.35)
  }
  // The intent pass can only reweight already matched candidates.
  if (plan) {
    add("repoBody", split(plan.terms), 2)
    add("repoSymbols", plan.symbols, 2)
    add("exact", plan.symbols, 2)
    add("repoContext", split(plan.symbols), 0.6)
  }
  var scoped = new L.search.BooleanQuery.Builder()
  scoped.add(body.build(), L.search.BooleanClause.Occur.MUST)
  this._repositoryScope(reader, scoped, names)
  return scoped.build()
}

// Pick a passage from a distinct page using source context and API symbols.
// Use body overlap to choose evidence within that page.
MiniAWikiRetrievalV2.prototype._repositoryPageQuery = function(pin, analyzer, question, plan, excluded) {
  var L = Packages.org.apache.lucene
  var occur = L.search.BooleanClause.Occur
  var qb = new L.util.QueryBuilder(analyzer)
  var terms = MiniAWikiRetrievalV2.focusTerms(question).slice(0, 24)
  var projects = (question.toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) || []).slice(0, 40)
    .filter(term => pin.reader.docFreq(new L.index.Term("repository", term)) > 0)
  projects = Array.from(new Set(projects))
  var splits = new Set(MiniAWikiRetrievalV2.repositoryWords(projects.join(" ")).split(/\s+/))
  terms = terms.filter(term => !splits.has(term))
  if (!terms.length) return
  var page = new L.search.BooleanQuery.Builder()
  var query = new L.search.BooleanQuery.Builder()

  // Treat generated terms as secondary hints within the literal project scope.
  function add(builder, field, content, weight) {
    var clause = content.length && qb.createBooleanQuery(field, content)
    if (clause) builder.add(new L.search.BoostQuery(clause, java.lang.Float.valueOf(weight)), occur.SHOULD)
  }

  var words = terms.join(" ")
  var names = MiniAWikiRetrievalV2.repositoryWords(plan?.symbols || "")
  add(page, "repoContext", words, 3)
  add(page, "repoSymbols", words, 3)
  add(page, "title", words, 1)
  add(page, "heading", words, 1)
  add(page, "repoContext", names, 0.6)
  add(page, "repoSymbols", names, 0.6)
  var pageMatches = page.build()
  if (!pageMatches.clauses().size()) return
  query.add(pageMatches, occur.MUST)
  add(query, "repoBody", words, 1.5)
  add(query, "repoBody", MiniAWikiRetrievalV2.repositoryWords(plan?.terms || ""), 0.8)
  query.add(new L.search.TermQuery(new L.index.Term("repoProjection", "1")), occur.FILTER)
  this._repositoryScope(pin.reader, query, projects)
  excluded.forEach(function(path) {
    query.add(new L.search.TermQuery(new L.index.Term("page", path)), occur.MUST_NOT)
  })
  return query.build()
}

// Look for answer text inside leading source pages, independent of title,
// symbol and path boosts. Only the original question can supply search terms.
MiniAWikiRetrievalV2.prototype._repositorySelection = function(pin, analyzer, question, anchors) {
  var L = Packages.org.apache.lucene
  var occur = L.search.BooleanClause.Occur
  var builder = new L.search.BooleanQuery.Builder()
  var pages = new L.search.BooleanQuery.Builder()
  var qb = new L.util.QueryBuilder(analyzer)
  var paths = new Set()

  // Use literal terms for scope and exclusions, even for unusual file names.
  function exact(field, value) {
    return new L.search.TermQuery(new L.index.Term(field, value))
  }

  anchors.forEach(function(hit, index) {
    var record = hit.record
    paths.add(record.path)
    if (index < 10) builder.add(exact("id", record.passageId), occur.MUST_NOT)

    // Short introductions often leave the example in the next passage.
    if (index >= 2 || hit.text.length > 360 || !/(?:^#|:\s*$|\b(?:example|command|usage|run)\b)/im.test(hit.text)) return
    var page = this.lookupPage(pin, record.path)
    if (!page || page.revision !== record.revision || !page.metadata.repository_source || page.metadata.source_language) return
    var position = page.passageIds.indexOf(record.passageId)
    var next = page.passageIds[position + 1]
    if (position >= 0 && next) builder.add(new L.search.BoostQuery(exact("id", next), java.lang.Float.valueOf(40)), occur.SHOULD)
  }, this)
  paths.forEach(path => pages.add(exact("page", path), occur.SHOULD))
  builder.add(pages.build(), occur.FILTER)
  builder.add(exact("repoProjection", "1"), occur.FILTER)
  builder.setMinimumNumberShouldMatch(1)

  // A usage example often competes with the declarations it illustrates.
  if (/\b(?:example|tutorial|guide|instructions|walkthrough)\b/i.test(question)) {
    builder.add(exact("sourceKind", "doc"), occur.FILTER)
  }

  // Favor nearby terms and common implementation spellings over scattered
  // keyword matches. Never interpret user text as Lucene query syntax.
  var terms = MiniAWikiRetrievalV2.focusTerms(question)
    .slice(0, 24)
    .filter(term => !pin.reader.docFreq(new L.index.Term("repository", term)))
  var literal = qb.createBooleanQuery("repoBody", terms.join(" "))
  if (literal) builder.add(literal, occur.SHOULD)
  terms.slice(1, 13).forEach(function(term, index) {
    var pair = qb.createPhraseQuery("repoBody", terms[index] + " " + term)
    if (pair instanceof L.search.PhraseQuery) builder.add(new L.search.BoostQuery(pair, java.lang.Float.valueOf(2)), occur.SHOULD)
  })

  var alternatives = [
    [/\b(?:fallback|unavailable|unspecified|omitted|missing|otherwise)\b/i, "otherwise fallback default"],
    [/\b(?:no|none|never)\b.*\bmatch|\bmatch\w*\s+no\b/i, "unmatched default fallback"],
    [/\b(?:extract|archive|compress|restore)\w*\b/i, "tar unzip archive"],
    [/\b(?:escape|escaped|escaping|stringif\w*)\b/i, "case escape stringify append"],
    [/\b(?:store|supply|configure)\b.*\b(?:secret|credential|token|password)\b/i, "environment variable export"]
  ]
  alternatives.forEach(function(rule) {
    if (!rule[0].test(question)) return
    var hint = qb.createBooleanQuery("repoBody", rule[1])
    if (hint) builder.add(new L.search.BoostQuery(hint, java.lang.Float.valueOf(1.5)), occur.SHOULD)
  })
  return builder.build()
}

MiniAWikiRetrievalV2.prototype._query = function(snapshot, query, limit, expansionBudget, request) {
  this.manager._recordUsage("index", "passage_queries")
  var L = Packages.org.apache.lucene, analyzer = this._analyzer(snapshot.analysis.lexical, snapshot.analysis.options)
  try {
    var options = snapshot.analysis.options
    var routes = ["lexical", "exact"], omitted = [], extraAttempts = 0, seedCount = 0
    var checkDeadline = function() { if (request && Date.now() >= request.deadline) throw new Error("request-deadline-exhausted") }
    var typedQuery = function(value) { var typed = new L.search.BooleanQuery.Builder(); typed.add(value, L.search.BooleanClause.Occur.MUST); (request && request.excludePages || []).forEach(function(path){typed.add(new L.search.TermQuery(new L.index.Term("page",path)),L.search.BooleanClause.Occur.MUST_NOT)}); typed.add(new L.search.TermQuery(new L.index.Term("recordType", "passage")), L.search.BooleanClause.Occur.FILTER); return typed.build() }
    snapshot.searcher.setSimilarity(new L.search.similarities.BM25Similarity(Number(options.bm25.k1), Number(options.bm25.b)))
    var fields = java.lang.reflect.Array.newInstance(java.lang.String, 3); fields[0] = "prose"; fields[1] = "title"; fields[2] = "heading"
    var boosts = new java.util.HashMap(); boosts.put("prose", java.lang.Float.valueOf(1)); boosts.put("title", java.lang.Float.valueOf(2)); boosts.put("heading", java.lang.Float.valueOf(2))
    if (request && request.options && request.options.__answerPassages === true) this._answerBoosts(boosts)
    var escaped = String(L.queryparser.classic.QueryParser.escape(String(query)))
    var parser = new L.queryparser.classic.MultiFieldQueryParser(fields, analyzer, boosts), builder = new L.search.BooleanQuery.Builder()
    var syntax = MiniAWikiRetrievalV2.explicitQuery(query)
    var effectiveQuery = syntax ? String(query).replace(/(^|\s)content:/gi, "$1prose:") : escaped
    if (syntax) routes = ["explicit-lexical"]
    var repoSearch = !syntax && request?.options?.repositorySearch === true &&
      !request.options.__answerPassages && snapshot.reader.docFreq(new L.index.Term("repoProjection", "1")) > 0
    var plan = request?.options?.repositoryPlan
    if (!repoSearch || !isMap(plan) || plan.question !== sha256(query) ||
        ![plan.terms, plan.symbols].every(v => isString(v) && v.length <= 256 && /^[a-zA-Z0-9_. -]*$/.test(v))) plan = __
    var lexical = repoSearch && request.options.repositoryLexical !== false && !request.clauseRetry
    var structured = repoSearch && request.options.repositoryStructured !== false && snapshot.reader.getDocCount("repoOption") > 0
    if (repoSearch) {
      routes = ["repository-passages"]
      if (lexical) routes.push("repository-lexical")
      if (structured) routes.push("repository-structure")
    }
    var natural
    try { natural = parser.parse(effectiveQuery) } catch(queryError) { if ((queryError.javaException || queryError) instanceof Packages.org.apache.lucene.queryparser.classic.ParseException) throw new Error("invalid-query"); throw queryError }
    builder.add(natural, L.search.BooleanClause.Occur.SHOULD)
    var exact = new L.queryparser.classic.QueryParser("exact", analyzer)
    if (!syntax) builder.add(new L.search.BoostQuery(exact.parse("\"" + escaped + "\""), java.lang.Float.valueOf(8)), L.search.BooleanClause.Occur.SHOULD)
    // Deterministic, bounded whole-rule alternatives support multiword synonyms.
    var remainingAttempts = Math.max(0, Number(expansionBudget) || 0)
    var expansionLimit = Math.min(8, remainingAttempts)
    var charge = function() { extraAttempts++; remainingAttempts--; if (request && request.used) request.used.queries++ }
    // Explicit Lucene constraints must not be broadened by escaped alternatives.
    var expansions = [], alternatives = [], q = String(query).toLowerCase(), rules = syntax || repoSearch || request?.clauseRetry ? [] : snapshot.analysis.lexical.synonyms
    for (var r = 0; r < rules.length && alternatives.length < 8; r++) {
      for (var t = 0; t < rules[r].length && alternatives.length < 8; t++) {
        var term = String(rules[r][t]).toLowerCase()
        var matcher = java.util.regex.Pattern.compile("(?<![\\p{L}\\p{N}_])" + java.util.regex.Pattern.quote(term) + "(?![\\p{L}\\p{N}_])").matcher(q)
        if (matcher.find()) {
          for (var a = 0; a < rules[r].length && alternatives.length < 8; a++) if (a !== t) {
            var expanded = q.substring(0, matcher.start()) + String(rules[r][a]).toLowerCase() + q.substring(matcher.end())
            if (expanded !== q && alternatives.indexOf(expanded) < 0) alternatives.push(expanded)
          }
        }
      }
    }
    if (alternatives.length > expansionLimit) omitted.push("synonyms")
    alternatives.slice(0,expansionLimit).forEach(function(expanded) { checkDeadline(); charge(); expansions.push(expanded); builder.add(parser.parse(String(L.queryparser.classic.QueryParser.escape(expanded))),L.search.BooleanClause.Occur.SHOULD) })
    if (expansions.length) routes.push("synonyms")
    var specs = [{enabled:options.shingles.enabled,field:"prose__shingle",route:"shingles",boost:0.6},{enabled:options.characterNGrams.enabled,field:"prose__ngram",route:"ngrams",boost:0.3}]
    specs.forEach(function(spec) {
      if (!spec.enabled || syntax || repoSearch || request && request.trustedAlternativesOnly) return
      if (remainingAttempts < 1) { omitted.push(spec.route); return }
      checkDeadline()
      charge()
      var parsed = new L.queryparser.classic.QueryParser(spec.field, analyzer).parse(escaped)
      builder.add(new L.search.BoostQuery(parsed, java.lang.Float.valueOf(spec.boost)), L.search.BooleanClause.Occur.SHOULD)
      routes.push(spec.route)
    })
    var combined = builder.build(), hits, finalLimit = limit
    var feedback = !syntax && !repoSearch && !(request && request.trustedAlternativesOnly) && (options.queryExpansion.enabled || options.pseudoRelevanceFeedback.enabled)
    if (feedback) {
      var feedbackRoute = options.pseudoRelevanceFeedback.enabled ? "pseudoRelevanceFeedback" : "queryExpansion"
      if (remainingAttempts < 1 || options.pseudoRelevanceFeedback.enabled && limit < 2) omitted.push(feedbackRoute)
      else {
        checkDeadline()
        charge()
        var mlt, feedbackFields = java.lang.reflect.Array.newInstance(java.lang.String, 1)
        try { mlt = new L.queries.mlt.MoreLikeThis(snapshot.reader) } catch(feedbackError) { throw new Error("feedback-capability-unavailable: " + __miniAErrMsg(feedbackError)) }
        feedbackFields[0] = "prose"; mlt.setFieldNames(feedbackFields); mlt.setAnalyzer(analyzer); mlt.setMinTermFreq(1)
        mlt.setMinDocFreq(Number(options.queryExpansion.minDocFreq)); mlt.setMaxQueryTerms(Math.min(32,Number(options.queryExpansion.maxTerms)))
        mlt.setMaxDocFreq(Math.max(Number(options.queryExpansion.minDocFreq),Math.floor(Number(snapshot.reader.numDocs()) * Number(options.queryExpansion.maxDocFreqRatio))))
        var expandedQuery
        if (options.pseudoRelevanceFeedback.enabled) {
          var seeds = snapshot.searcher.search(typedQuery(combined), Math.min(5,Number(options.pseudoRelevanceFeedback.topDocuments),Math.floor(limit/2))), feedbackBuilder = new L.search.BooleanQuery.Builder(), eligible = 0
          seedCount = seeds.scoreDocs.length; finalLimit -= seedCount
          if (request && request.used) { request.used.candidates += seedCount; request.used.materializedPassages += seedCount }
          mlt.setMinTermFreq(Number(options.pseudoRelevanceFeedback.minTermFreq)); mlt.setMinDocFreq(Number(options.pseudoRelevanceFeedback.minDocFreq)); mlt.setMaxQueryTerms(Math.min(32,Number(options.pseudoRelevanceFeedback.maxTerms)))
          for (var si = 0; si < seedCount; si++) {
            checkDeadline()
            var seed = this.manager._luceneStoredDoc(snapshot.searcher,seeds.scoreDocs[si].doc), seedRecord=this.lookupPassage(snapshot,String(seed.get("id"))), seedPage = this.lookupPage(snapshot,String(seed.get("page")))
            if(!seedRecord || seedRecord.path!==String(seed.get("page")) || seedRecord.textHash!==sha1(String(seed.get("text")||"")))throw new Error("generation-index-text-mismatch")
            if (!this._active(seedPage,request ? request.pending : this._pending(),request && request.permissions,request && request.deadline,request && request.used, __, snapshot) || !this._constraints(seedPage,request ? request.options : {})) continue
            // Prose is not a stored field. Use bounded stored passage text; never a source chunk or full page.
            feedbackBuilder.add(mlt.like("prose",new java.io.StringReader(String(seed.get("text") || ""))),L.search.BooleanClause.Occur.SHOULD); eligible++
          }
          if (eligible) expandedQuery = feedbackBuilder.build()
        } else expandedQuery = mlt.like("prose",new java.io.StringReader(String(query)))
        if (expandedQuery) {
          var enriched = new L.search.BooleanQuery.Builder(); enriched.add(combined,L.search.BooleanClause.Occur.SHOULD); enriched.add(new L.search.BoostQuery(expandedQuery,java.lang.Float.valueOf(Number(options.pseudoRelevanceFeedback.enabled ? options.pseudoRelevanceFeedback.boost : options.queryExpansion.boost))),L.search.BooleanClause.Occur.SHOULD)
          combined = enriched.build(); routes.push(feedbackRoute)
        }
      }
    }
    checkDeadline()
    // Reserve both halves together. A tight budget falls back to one search
    // per clause, then just the original question.
    var branches = [], supplemental = []
    if (!syntax && request && request.options && request.options.__answerPassages === true &&
        snapshot.analysis.lexical.language === "english" && finalLimit >= 8 && remainingAttempts > 0) {
      branches = this._answerBranches(query)
    }
    var balanced = branches.length === 2 && remainingAttempts >= 4 && finalLimit >= 10
    if (branches.length && remainingAttempts >= branches.length) {
      // Reuse the parsed clause and pinned reader. Keep term frequency for
      // clauses but remove the length penalty on the second search only.
      var searcher = snapshot.searcher
      if (balanced || branches[0].kind !== "clause") {
        searcher = new L.search.IndexSearcher(snapshot.reader)
        searcher.setSimilarity(new L.search.similarities.BM25Similarity(balanced ? Number(options.bm25.k1) : 0, 0))
      }
      var qb = new L.util.QueryBuilder(analyzer)
      var owner = this
      if (branches[0].kind === "body" && !rules.length) {
        branches[0].extra = this._answerAlternatives(branches[0].text)
        if (!/\band\b[\s\S]*\band\b/i.test(query)) branches[0].phrases = this._answerPhrases(query)
      }
      var slots = balanced ? 2 : Math.floor(finalLimit / (2 * branches.length))
      branches.forEach(function(branch, index) {
        var parsed = branch.kind === "clause" ? parser.parse(String(L.queryparser.classic.QueryParser.escape(branch.text))) :
          qb.createBooleanQuery(branch.kind === "body" ? "prose" : "exact",
            branch.extra && branch.extra.length ? branch.text + " " + branch.extra.join(" ") : branch.text)
        if (branch.kind === "body") {
          if (branch.phrases && branch.phrases.length) parsed = owner._answerCueQuery(parsed, branch.phrases, qb)
          parsed = owner._answerSubject(branch, parsed, qb)
        }
        if (!parsed) return
        var constrained = typedQuery(parsed)
        var collect = function(reader, count, offset) {
          checkDeadline()
          charge()
          var matches = reader.search(constrained, count).scoreDocs
          for (var j = 0; j < matches.length; j++) {
            supplemental.push({ doc: matches[j].doc, branch: branch, index: index, rank: offset + j, balanced: balanced })
          }
        }
        if (balanced) collect(snapshot.searcher, 1, 0)
        collect(searcher, slots, balanced ? 1 : 0)
        if (index === 0) routes.push("answer-" + branch.kind)
      })
      checkDeadline()
    }
    var words = String(query).match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) || []
    var names = []
    if (!syntax && request?.options && !request.options.__answerPassages && finalLimit >= 6 && remainingAttempts > 0) {
      words.slice(0, 16).forEach(function(word) {
        var name = word.toLowerCase()
        if (names.length < 4 && !names.includes(name) && snapshot.reader.docFreq(new L.index.Term("repository", name)) > 0) names.push(name)
      })
    }
    var content = words.filter(word => !names.includes(word.toLowerCase())).join(" ")
    // Reserve at most a quarter of the pool for model-linked postings.
    // They pass through typedQuery, catalog integrity and live permission checks.
    var scores
    if (!repoSearch && !syntax && request?.options?.discoveryRun && request.primary && !request.options.__answerPassages &&
        finalLimit >= 8 && remainingAttempts > 0) {
      scores = this._discoveryScores(request.options.discoveryRun, content, snapshot, request.deadline, names)
      request.stages.push(scores ? "discovery" : "discovery-unavailable")
      if (scores && scores.size) {
        var ids = Array.from(scores.keys()).sort((a, b) => scores.get(b) - scores.get(a))
          .slice(0, Math.min(8, Math.floor(finalLimit / 4)))
        var selected = new L.search.BooleanQuery.Builder()
        ids.forEach(function(id) {
          selected.add(new L.search.TermQuery(new L.index.Term("id", id)), L.search.BooleanClause.Occur.SHOULD)
        })
        checkDeadline()
        charge()
        var linked = snapshot.searcher.search(typedQuery(selected.build()), ids.length).scoreDocs
        for (var n = 0; n < linked.length; n++) {
          supplemental.push({ doc: linked[n].doc, branch: { kind: "discovery" }, rank: n })
        }
      }
    }
    // Reserve body matches for named repositories and implementation identifiers.
    // These are normal Lucene candidates, subject to the same permissions and budgets.
    if (!repoSearch && !syntax && request && request.options && !request.options.__answerPassages && finalLimit >= 6 && remainingAttempts > 0) {
      // A question can name a class without naming its project. Search
      // the body independently so a common heading cannot crowd it out.
      var naturalQuestion = /\?\s*$/.test(query) && snapshot.reader.docFreq(new L.index.Term("sourceKind", "code")) > 0
      var filters = names.map(name => new L.index.Term("repository", name))
      if (!filters.length && words.some(word => /[a-z][A-Z]|[A-Z]{2}[a-z]|_/.test(word)) && snapshot.reader.docFreq(new L.index.Term("sourceKind", "code")) > 0) {
        filters.push(new L.index.Term("sourceKind", "code"))
      }
      if (naturalQuestion && !filters.length) filters.push(null)
      var slotsPerSource = Math.max(1, Math.floor(finalLimit / (2 * Math.max(1, filters.length))))
      filters.slice(0, remainingAttempts).forEach(function(filter) {
        checkDeadline()
        // The repository filter already carries the project identity. Rank body
        // text by the remaining terms so repeated project names cannot dominate.
        var subject = naturalQuestion ? content.split(" ").filter(word => MiniAWikiRetrievalV2.focusTerms(word).length).join(" ") : content
        var bodyQuery = new L.util.QueryBuilder(analyzer).createBooleanQuery("prose", subject || String(query))
        if (!bodyQuery) return
        var scoped = new L.search.BooleanQuery.Builder()
        scoped.add(bodyQuery, L.search.BooleanClause.Occur.MUST)
        if (filter) scoped.add(new L.search.TermQuery(filter), L.search.BooleanClause.Occur.FILTER)
        charge()
        var docs = snapshot.searcher.search(typedQuery(scoped.build()), slotsPerSource).scoreDocs
        for (var k = 0; k < docs.length; k++) supplemental.push({ doc: docs[k].doc, branch: { kind: "repository" }, rank: k })
        if (docs.length && !routes.includes("repository")) routes.push("repository")
      })
    }
    // Keep the entire lexical pool. The planned second query scores only
    // these postings and cannot remove a lexical answer from the first five.
    if (repoSearch) combined = this._repositoryQuery(snapshot, analyzer, query, __, structured, lexical)
    // A block cue may help a literal match enter the pool. It never suffices
    // by itself and cannot bypass the project constraint or page exclusions.
    if (repoSearch && request.primary && request.options.repositoryBlocks === true && !request.clauseRetry) {
      routes.push("repository-blocks")
      var hints = MiniAWikiRetrievalV2.repositoryActions(query).map(rule => rule[2]).join(" ")
      if (hints.length) {
        var hint = new L.util.QueryBuilder(analyzer).createBooleanQuery("repoBody", hints)
        if (hint) {
          var localized = new L.search.BooleanQuery.Builder()
          localized.add(combined, L.search.BooleanClause.Occur.MUST)
          localized.add(new L.search.BoostQuery(hint, java.lang.Float.valueOf(0.65)), L.search.BooleanClause.Occur.SHOULD)
          combined = localized.build()
        }
      }
    }
    // Four whole-question hits plus at most six clause hits leave room for graph and context.
    var primaryLimit = finalLimit - supplemental.length
    // Reserve room only for explicit single-wiki neighbor requests.
    if (repoSearch && request.primary && request.options.repositoryNeighbors === true && primaryLimit >= 16) {
      primaryLimit -= Math.min(4, Math.max(0, remainingAttempts - (plan ? 1 : 0)))
    }
    // Reserve four candidate slots for a single page-scoped probe. Keep the
    // same candidate universe in the wide pass and in subsequent vote replay.
    var selectPassages = lexical && request.primary && !supplemental.length && request.options.repositorySelection !== false &&
      request.options.repositoryNeighbors !== true && primaryLimit >= 24 && remainingAttempts > (plan ? 1 : 0)
    if (selectPassages) primaryLimit -= 4
    var pageSlots = selectPassages && finalLimit >= 28 && request.options.repositoryCoverage === true &&
      request.options.repositoryHierarchy !== true ? Math.min(3, remainingAttempts - (plan ? 2 : 1)) : 0
    if (pageSlots > 0) primaryLimit -= pageSlots
    // Reserve room for four page-local probes on the same pinned reader.
    if (selectPassages && request.options.repositoryHierarchy === true && primaryLimit >= 24) primaryLimit -= 4
    hits = snapshot.searcher.search(typedQuery(combined), balanced ? Math.min(4, primaryLimit) : primaryLimit)
    var planned = new Map()
    if (plan && hits.scoreDocs.length && remainingAttempts > 0 && !request.clauseRetry) {
      checkDeadline()
      charge()
      var pool = new L.search.BooleanQuery.Builder()
      for (var v = 0; v < hits.scoreDocs.length; v++) {
        var stored = this.manager._luceneStoredDoc(snapshot.searcher, hits.scoreDocs[v].doc)
        pool.add(new L.search.TermQuery(new L.index.Term("id", String(stored.get("id")))), L.search.BooleanClause.Occur.SHOULD)
      }
      var rerank = new L.search.BooleanQuery.Builder()
      rerank.add(pool.build(), L.search.BooleanClause.Occur.FILTER)
      rerank.add(this._repositoryQuery(snapshot, analyzer, query, plan, structured, lexical), L.search.BooleanClause.Occur.MUST)
      var sorted = snapshot.searcher.search(rerank.build(), hits.scoreDocs.length).scoreDocs
      for (var h = 0; h < sorted.length; h++) planned.set(sorted[h].doc, h)
      routes.push("repository-intent")
    }
    var out = [], seen = {}
    var primaryCount = hits.scoreDocs.length
    for (var i = 0; i < primaryCount + supplemental.length; i++) {
      var extra = supplemental[i - primaryCount]
      var key = extra ? extra.doc : hits.scoreDocs[i].doc
      if (extra && seen[key]) {
        seen[key].branches.push(extra)
        continue
      }
      var doc = this.manager._luceneStoredDoc(snapshot.searcher, key), id = String(doc.get("id")), record = this.lookupPassage(snapshot,id)
      if (!record) throw new Error("generation-record-missing")
      var text = String(doc.get("text") || "")
      if (record.path !== String(doc.get("page")) || String(doc.get("recordType")) !== "passage" || record.textHash !== sha1(text)) {
        throw new Error("generation-index-text-mismatch")
      }
      var hit = { record: record, nativeScore: extra ? 0 : Number(hits.scoreDocs[i].score), text: text, sourceRank: i + 1 }
      if (repoSearch && !extra) {
        hit.repositoryLexical = lexical
        hit.repositoryRank = i
        hit.intentRank = planned.get(key)
      }
      if (scores && scores.has(id)) hit.discoveryScore = scores.get(id)
      if (supplemental.length) {
        hit.branches = extra ? [extra] : []
        seen[key] = hit
      }
      out.push(hit)
    }
    // Each additional candidate goes through the same page, permission,
    // applicability and revision checks in _collect as a direct lexical hit.
    if (selectPassages && out.length) {
      checkDeadline()
      // Optional phrase expansion must not consume the primary results on
      // an analyzer clause limit or trigger a second full candidate scan.
      var selected
      try {
        var additional = this._repositorySelection(snapshot, analyzer, query, out.slice(0, 16))
        checkDeadline()
        charge()
        selected = snapshot.searcher.search(typedQuery(additional), 4).scoreDocs
        routes.push("repository-selection")
      } catch (selectionError) {
        if (!/TooMany(?:Nested)?Clauses|too many (?:nested |boolean )?clauses/i.test(__miniAErrMsg(selectionError))) throw selectionError
        selected = []
        routes.push("clause-limit-fallback")
      }
      var existing = new Map(out.map(hit => [hit.record.passageId, hit]))
      for (var j = 0; j < selected.length; j++) {
        checkDeadline()
        var candidate = this.manager._luceneStoredDoc(snapshot.searcher, selected[j].doc)
        var passageId = String(candidate.get("id"))
        var match = existing.get(passageId)
        if (match) {
          request.used.candidates++
        } else {
          var passage = this.lookupPassage(snapshot, passageId)
          var bodyText = String(candidate.get("text") || "")
          if (!passage || passage.passageId !== passageId || passage.path !== String(candidate.get("page")) ||
              String(candidate.get("recordType")) !== "passage" || passage.textHash !== sha1(bodyText)) {
            throw new Error("generation-index-text-mismatch")
          }
          match = { record: passage, nativeScore: Number(selected[j].score), text: bodyText,
            sourceRank: out.length + 1, repositoryRank: out.length }
          out.push(match)
        }
        match.selectionRank = j + 1
      }
    }
    // Diversify across pages beyond the strongest lexical anchors. All
    // extra hits follow the normal catalogue and authorization path.
    if (pageSlots > 0 && out.length) {
      var excluded = new Set(out.slice(0, 8).map(hit => hit.record.path))
      var probes = 0
      while (probes < pageSlots && remainingAttempts > 0) {
        checkDeadline()
        var pageQuery = this._repositoryPageQuery(snapshot, analyzer, query, plan, excluded)
        if (!pageQuery) break
        probes++
        charge()
        var found = snapshot.searcher.search(typedQuery(pageQuery), 1).scoreDocs
        if (!found.length) break
        var item = this.manager._luceneStoredDoc(snapshot.searcher, found[0].doc)
        var path = String(item.get("page"))
        var id = String(item.get("id"))
        var record = this.lookupPassage(snapshot, id)
        var text = String(item.get("text") || "")
        if (!record || record.passageId !== id || record.path !== path ||
            String(item.get("recordType")) !== "passage" || record.textHash !== sha1(text)) {
          throw new Error("generation-index-text-mismatch")
        }
        excluded.add(path)
        var prior = out.find(hit => hit.record.passageId === id)
        if (prior) {
          request.used.candidates++
        } else {
          prior = { record: record, text: text, nativeScore: Number(found[0].score),
            sourceRank: out.length + 1, repositoryRank: out.length }
          out.push(prior)
        }
        prior.repositoryPageRank = probes
      }
      if (probes) routes.push("repository-pages")
    }
    // Charge duplicate slots as well, even though each stored passage is loaded only once.
    if (supplemental.length) request.used.candidates += primaryCount + supplemental.length - out.length
    return { hits: out, expansions: expansions, routes: routes, omittedRoutes: omitted, extraAttempts: extraAttempts, seedCount: seedCount, totalHits: Number(isFunction(hits.totalHits.value) ? hits.totalHits.value() : hits.totalHits.value) }
  } catch (failure) {
    // Character n-grams and feedback can exceed Lucene's nested clause
    // ceiling. Retry the same literal question once on the same reader.
    // Charge all attempts and any slots already read, including duplicates.
    var overflow = /TooMany(?:Nested)?Clauses|too many (?:nested |boolean )?clauses/i.test(__miniAErrMsg(failure))
    if (!overflow || !request || request.clauseRetry || syntax || !(remainingAttempts > 0)) throw failure
    checkDeadline()
    var spent = supplemental ? supplemental.length : 0
    var available = limit - seedCount - spent
    if (available < 1) throw failure
    if (request.used) {
      request.used.queries++
      request.used.candidates += spent
    }
    var retry = Object.assign({}, request, { trustedAlternativesOnly: true, clauseRetry: true })
    var result = this._query(snapshot, query, available, remainingAttempts - 1, retry)
    result.routes.push("clause-limit-fallback")
    result.extraAttempts += extraAttempts + 1
    result.seedCount += seedCount
    return result
  } finally { this._closeAnalyzer(analyzer) }
}
// Select one query-ranked stored passage from a discovered page without a body scan.
MiniAWikiRetrievalV2.prototype._graphHit = function(snapshot, path, query) {
  var L = Packages.org.apache.lucene, analyzer = this._analyzer(snapshot.analysis.lexical, snapshot.analysis.options)
  try {
    var builder = new L.search.BooleanQuery.Builder()
    builder.add(new L.search.TermQuery(new L.index.Term("recordType","passage")),L.search.BooleanClause.Occur.FILTER)
    builder.add(new L.search.TermQuery(new L.index.Term("page",path)),L.search.BooleanClause.Occur.FILTER)
    builder.add(new L.search.MatchAllDocsQuery(),L.search.BooleanClause.Occur.MUST)
    var parser = new L.queryparser.classic.QueryParser("prose",analyzer)
    builder.add(parser.parse(String(L.queryparser.classic.QueryParser.escape(query))),L.search.BooleanClause.Occur.SHOULD)
    var found = snapshot.searcher.search(builder.build(),1)
    if (!found.scoreDocs.length) return null
    var doc = this.manager._luceneStoredDoc(snapshot.searcher,found.scoreDocs[0].doc), record = this.lookupPassage(snapshot,String(doc.get("id"))), text = String(doc.get("text") || "")
    if (!record || record.path !== path || String(doc.get("page")) !== path || record.textHash !== sha1(text)) throw new Error("generation-index-text-mismatch")
    return {record:record,text:text,nativeScore:Number(found.scoreDocs[0].score),sourceRank:1}
  } finally {this._closeAnalyzer(analyzer)}
}
MiniAWikiRetrievalV2.prototype._graphActive = function(hit, deadline, used) {
  var self = this
  if (hit.graphRoutes && !hit.graphRoutes.every(function(route) {var resolved=route.owner._resolveMountPath(route.path);return !!resolved && !!resolved.mount && resolved.mount.manager === route.manager})) return false
  return !hit.graphSupports || hit.graphSupports.every(function(support) {return self._authorised(support) && support.engine._active(support.page,support.engine._pending(),__,deadline,used,__,support.snapshot)})
}

MiniAWikiRetrievalV2.prototype._rank = function(hit, query) {
  var text = hit.text.toLowerCase(), page = hit.page, title = String(page.title).toLowerCase(), heading = hit.record.headingAncestry.join(" ").toLowerCase(), q = String(query).toLowerCase(), terms = MiniAWikiRetrievalV2.terms(query)
  var fraction = function(value) { return terms.length ? terms.filter(function(t) { return value.indexOf(t) >= 0 }).length / terms.length : 0 }
  var components = { exactTitle: title.trim() === q.trim() ? 2 : 0, phrase: text.indexOf(q) >= 0 ? 4 : 0, coverage: 3 * fraction(text), title: fraction(title), heading: 1.5 * fraction(heading), sourceRankFusion: 1 / (60 + hit.sourceRank), expansionAgreement: (hit.expansions || []).some(function(q) { return text.indexOf(q.toLowerCase()) >= 0 }) ? 3 : 0 }
  hit.scoreComponents = components
  hit.rankScore = components.exactTitle + components.phrase + components.coverage + components.title + components.heading + components.sourceRankFusion + components.expansionAgreement
  // Prefer literal implementation identifiers over filenames that merely mention them.
  var meta = page.metadata || {}
  if (isString(meta.repository_source)) {
    var repository = (isString(meta.repository_name) ? meta.repository_name : meta.repository_source.split("/")[0]).toLowerCase()
    var words = String(query).match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) || []
    if (words.some(word => word.toLowerCase() === repository)) hit.namedRepository = repository
    var question = /\?\s*$/.test(query) && !MiniAWikiRetrievalV2.explicitQuery(query)
    if (question && hit.namedRepository) words = words.filter(word => word.toLowerCase() !== repository)
    var symbols = words.filter(word => /[a-z][A-Z]|_/.test(word) && text.includes(word.toLowerCase()))
    components.repository = (hit.namedRepository ? 1 : 0) + (meta.source_language && symbols.length ? 2 : 0)
    // Favor the project overview for documentation and inline examples
    // under a matching heading when the query also matches their body.
    if (!meta.source_language && components.coverage > 0) {
      if (hit.namedRepository && /^(?:[^/]+\/)?readme\.md$/i.test(meta.repository_source)) components.repository += 0.8
      if (terms.some(term => heading.includes(term) && text.includes(term)) && text.includes("`")) components.repository += 0.6
    }
    // For natural questions use whole, distinctive terms and preserve
    // implementation names even if the body contains no prose description.
    if (question) {
      var focus = MiniAWikiRetrievalV2.focusTerms(words.join(" "))
      var bodyWords = new Set(MiniAWikiRetrievalV2.focusTerms(hit.text))
      var context = new Set(MiniAWikiRetrievalV2.focusTerms(heading + " " + meta.repository_source))
      var weight = 0
      focus.forEach(function(word) {
        var value = word.length >= 6 ? 1.2 : 0.7
        if (bodyWords.has(word)) weight += value
        if (context.has(word)) weight += value * 0.6
      })
      var literal = words.some(word => /[a-z][A-Z]|[A-Z]{2}[a-z]|_/.test(word) &&
        String(meta.repository_source).toLowerCase().includes(word.toLowerCase()))
      components.focus = weight + (literal ? 3 : 0)
      hit.rankScore += components.focus - components.coverage - components.title - components.heading
    }
    hit.rankScore += components.repository
  }
  if (hit.discoveryScore) {
    components.discovery = hit.discoveryScore
    hit.rankScore += hit.discoveryScore
  }
  // Reserve the first two lexical hits as a group. Explicit source cues
  // below can still demote bare headings or promote acronym definitions.
  if (isDef(hit.repositoryRank)) {
    var rank = hit.repositoryRank
    var position = isDef(hit.intentRank) ? hit.intentRank : rank
    components.repositoryRank = rank + 1
    if (isDef(hit.selectionRank)) components.selectionRank = hit.selectionRank
    components.intentRank = position + 1
    hit.rankScore = (rank < 2 ? 200 : 0) + 120 / (2 + rank) + 180 / (2 + position)
    if (hit.repositoryLexical) {
      var sourceScore = MiniAWikiRetrievalV2.repositorySourceScore(meta, hit.text, query)
      if (sourceScore) {
        components.repositorySource = sourceScore
        hit.rankScore += sourceScore
      }
    }
  }
  hit.retrievalMethod = components.phrase > 0 && /[_-]|[A-Z]/.test(String(query)) ? "exact" : "lexical"
  return hit
}
MiniAWikiRetrievalV2.retired = function(page) {
  var metadata = page && page.metadata || {}
  var status = isString(metadata.status) ? metadata.status.trim().toLowerCase() : ""
  return metadata.retired === true || ["retired", "superseded", "withdrawn", "rejected"].indexOf(status) >= 0 || metadata.superseded === true || isString(metadata.superseded_by) && metadata.superseded_by.trim().length > 0
}
// These fields are descriptive provenance for trusted evidence, never a claim
// that a page is current or factually verified. Restricted adapters must keep
// applying their opaque-reference projection before returning a record.
MiniAWikiRetrievalV2.trustedProvenance = function(metadata) {
  var source = isMap(metadata) ? metadata : {}, out = {}, fields = {
    status: "reviewStatus",
    authority: "authority",
    verified: "verificationDate",
    source_ref: "sourceRevision",
    ingested: "ingestedAt"
  }
  Object.keys(fields).forEach(function(field) {
    if (isString(source[field]) && source[field].trim().length) out[fields[field]] = source[field]
  })
  if (isString(source.source) && isString(source.source_locator) && /^[a-f0-9]{40}$/.test(String(source.ingest_source_key || ""))) {
    out.sourceFile = source.source.substring(0, 512)
    out.sourceLocation = source.source_locator.substring(0, 512)
  }
  return out
}
MiniAWikiRetrievalV2.prototype._constraints = function(page, options) {
  if (MiniAWikiRetrievalV2.retired(page)) return false
  var requested = options.applicability
  var validity = page.metadata.validity, at = requested && requested.validAt
  if (isDef(validity)) {
    if (!isMap(validity) || Object.keys(validity).some(function(k) { return k !== "from" && k !== "until" })) return false
    var from = isDef(validity.from) ? MiniAWikiRetrievalV2.validityDate(validity.from) : null
    var until = isDef(validity.until) ? MiniAWikiRetrievalV2.validityDate(validity.until) : null
    if (isDef(at) && from === null && until === null) return false
    if ((isDef(validity.from) && from === null) || (isDef(validity.until) && until === null) || (from !== null && until !== null && from > until)) return false
    var day = isDef(at) ? MiniAWikiRetrievalV2.validityDate(at) : Math.floor((isDef(options._evaluationTime) ? options._evaluationTime : new Date().getTime()) / 86400000)
    if (day === null || (from !== null && day < from) || (until !== null && day > until)) return false
  } else if (isDef(at)) return false
  if (isUnDef(requested)) return true
  if (!isMap(requested)) throw new Error("invalid-applicability")
  var actual = isMap(page.metadata.applicability) ? page.metadata.applicability : {}
  return Object.keys(requested).every(function(key) {
    if (key === "validAt") return MiniAWikiRetrievalV2.validityDate(requested[key]) !== null
    if (["product", "version", "platform", "environment"].indexOf(key) < 0 || !isString(requested[key])) throw new Error("invalid-applicability")
    // Missing information remains unknown; an explicit filter cannot confirm it.
    return isArray(actual[key]) ? actual[key].indexOf(requested[key]) >= 0 : actual[key] === requested[key]
  })
}
MiniAWikiRetrievalV2.validityDate = function(value) {
  if (!isString(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  try { return Number(java.time.LocalDate.parse(value).toEpochDay()) } catch(e) { return null }
}
// Expand only within the already-selected and pinned federation. Graph discovery
// never opens a new wiki, and each support keeps its own reader/permission scope.
MiniAWikiRetrievalV2.prototype._expandGraph = function(candidates, contexts, opts, budget, used, deadline, stopReasons, measure) {
  var self = this, cfg = this.manager._config, work = {used:0,limit:budget.maxGraphEdges,truncated:false}, known = {}, seeded = {}, secondHop = []
  contexts.forEach(function(context) {
    var manager=context.engine.manager
    try { context.engine._guard(function() {
      if (manager._access !== "rw" && manager._config.usegraph === true && manager._graphServingGeneration !== context.pin.generation) {
        manager._initializeGraph()
        manager._graphServingGeneration=context.pin.generation
      }
      context.graph=manager._graph
    },deadline) } catch(e) {
      context.graph=__
      context.source.status="partial";context.source.reason=Date.now()>=deadline?"graph-budget":"graph-unavailable"
      if(stopReasons.indexOf(context.source.reason)<0)stopReasons.push(context.source.reason)
    }
  })
  var number = function(value, fallback, max) {return isFinite(Number(value)) && isDef(value) ? Math.max(0,Math.min(max,Math.floor(Number(value)))) : fallback}
  var crossCap = number(cfg.wikigraphcrosscap,5,10), crossUsed = 0, depth = number(cfg.wikigraphcrossdepth,1,2)
  var maxDf = isDef(cfg.wikigraphcrossmaxdf) && isFinite(Number(cfg.wikigraphcrossmaxdf)) ? Math.max(0,Math.min(1,Number(cfg.wikigraphcrossmaxdf))) : 0.25
  var minKeyLen = number(cfg.wikigraphcrossminkeylen,3,2048), kinds = {}
  String(isString(cfg.wikigraphcrossjoin) ? cfg.wikigraphcrossjoin : "link,tag,alias,concept").split(",").forEach(function(kind){kinds[kind.trim().toLowerCase()] = true})
  var enabled = function(context) {var c=context.engine.manager._config;return crossCap > 0 && depth > 0 && cfg.wikigraphcross !== false && cfg.wikigraphmounts !== false && c.wikigraphcross !== false && c.wikigraphmounts !== false}
  var partial = function(context, reason) {context.source.status="partial";context.source.reason=reason;if(stopReasons.indexOf(reason)<0)stopReasons.push(reason)}
  var publicPath = function(context,path) {return context.target.name === "primary" ? path : "@" + context.target.name + "/" + path}
  var authorised = function(context,path) {return self._authorised({wiki:context.target.name,path:publicPath(context,path),engine:context.engine})}
  var sameWiki = function(a,b) {return a === b || a._backendType === b._backendType && a._getBackendIdentity() === b._getBackendIdentity() && String(a._config.url || a._config.esurl || "") === String(b._config.url || b._config.esurl || "")}
  var resolve = function(context,path) {
    if (path.indexOf("@") !== 0) return {context:context,path:path,routes:[]}
    if (!enabled(context) || !kinds.link) return null
    var owner=context.engine.manager, mounted=owner._resolveMountPath(path)
    if (!mounted || !mounted.mount) return null
    var target=contexts.filter(function(candidate) {
      // Root aliases must themselves be selected. A mounted wiki's private alias
      // can route only to a wiki already selected in the requesting federation.
      return owner === self.manager ? candidate.engine.manager === mounted.mount.manager : sameWiki(candidate.engine.manager,mounted.mount.manager)
    })[0]
    if (!target) return null
    return {context:target,path:mounted.localPath.split("#")[0],routes:[{owner:owner,path:path,manager:mounted.mount.manager}],cross:true,explicit:true}
  }
  var exhausted = function() {return used.graphExpansion >= budget.maxGraphExpansion || used.candidates >= budget.maxCandidates || used.queries >= budget.maxQueries || Date.now() >= deadline}
  var bind = function(context,support) {return {context:context,path:support.path,revision:support.revision}}
  var admit = function(entry, origin) {
    var target=entry.context, path=publicPath(target,entry.path)
    if (known[path] || opts.path && path !== opts.path || !authorised(target,entry.path)) return
    if (entry.cross && crossUsed >= crossCap || exhausted()) {partial(origin,"graph-budget");return}
    used.graphExpansion++;if(entry.cross)crossUsed++
    var page=target.engine.lookupPage(target.pin,entry.path)
    if (!page || !target.engine._constraints(page,opts)) return
    var supports=[], valid=entry.supports.every(function(support) {
      var context=support.context, source=context.engine.lookupPage(context.pin,support.path)
      if (!authorised(context,support.path) || !source || !support.revision || source.revision !== support.revision || !context.engine._active(source,context.pending,context.permissions,deadline,used,__,context.pin) || !context.engine._constraints(source,opts)) return false
      supports.push({engine:context.engine,snapshot:context.pin,wiki:context.target.name,path:publicPath(context,support.path),page:source});return true
    })
    if (!valid) {partial(origin,"stale-graph-evidence");return}
    if (!target.engine._active(page,target.pending,target.permissions,deadline,used,__,target.pin)) {partial(target,"stale-or-pending-evidence");return}
    used.queries++
    var hit=measure("search",function(){return target.engine._graphHit(target.pin,entry.path,opts.query)})
    if (!hit) return
    used.candidates++;used.materializedPassages++;target.source.candidates++
    hit.page=page;hit.engine=target.engine;hit.snapshot=target.pin;hit.wiki=target.target.name;hit.path=path;hit.graphSupports=supports;hit.graphRoutes=entry.routes || [];hit.graphExplanation=entry.explanation ? {relation:entry.relation,text:entry.explanation,evidenceLayer:entry.evidenceLayer} : null;hit.expansions=[]
    measure("rank",function(){target.engine._rank(hit,opts.query)})
    hit.scoreComponents.graph=entry.evidenceLayer === "grounded" ? 0.5 : entry.evidenceLayer === "inferred" ? 0.1 : 0.25;hit.rankScore+=hit.scoreComponents.graph;hit.retrievalMethod="graph"
    candidates.push(hit);known[path]=true
    if (entry.explicit && depth >= 2) secondHop.push({hit:hit,context:target,supports:entry.supports,routes:hit.graphRoutes})
  }
  var seeds=candidates.slice().sort(function(a,b){return b.rankScore-a.rankScore || (a.path<b.path?-1:a.path>b.path?1:0)})
  seeds.forEach(function(hit){known[hit.path]=true})
  var discover = function(seed, context, previous) {
    var graph=context.graph
    if (!graph || !isFunction(graph.expansionCandidates)) {partial(context,"graph-unavailable");return}
    var base=(previous ? previous.supports : []).concat([bind(context,{path:seed.record.path,revision:seed.page.revision})])
    var accept=function(path){var route=previous && path.indexOf("@")===0 ? null : resolve(context,path);return !!route && !known[publicPath(route.context,route.path)] && (!route.cross || crossUsed<crossCap)}
    context.engine.manager._recordUsage("graph", "retrieval_lookups")
    var related=graph.expansionCandidates(seed.record.path,{cap:budget.maxGraphExpansion-used.graphExpansion,budget:work,deadline:deadline,accept:accept})
    for(var i=0;i<related.length;i++) {
      if(exhausted()){partial(context,"graph-budget");return}
      var suggestion=related[i], route=resolve(context,suggestion.path)
      if(!route || previous && route.cross)continue
      route.explanation=suggestion.explanation;route.relation=suggestion.relation;route.evidenceLayer=suggestion.evidenceLayer
      route.supports=base.concat(suggestion.supports.map(function(s){return bind(context,s)}))
      if(previous){route.cross=true;route.routes=previous.routes}
      admit(route,context)
    }
    if(previous || !enabled(context) || crossUsed>=crossCap || exhausted())return
    var keys=graph.expansionJoinKeys(seed.record.path,{kinds:kinds,minKeyLen:minKeyLen,budget:work,deadline:deadline})
    for(var t=0;t<contexts.length && keys.length;t++) {
      var target=contexts[t], targetGraph=target.graph
      if(sameWiki(context.engine.manager,target.engine.manager) || !targetGraph || !authorised(target,""))continue
      if(exhausted() || crossUsed>=crossCap){partial(context,"graph-budget");break}
      var matches=targetGraph.expansionMatches(keys,{cap:Math.min(crossCap-crossUsed,budget.maxGraphExpansion-used.graphExpansion),maxDf:maxDf,pageCount:target.pin.manifest.catalogue.stats.pageCount,budget:work,deadline:deadline,accept:function(path){return !known[publicPath(target,path)]}})
      for(var m=0;m<matches.length;m++) {
        var match=matches[m]
        admit({context:target,path:match.path,cross:true,supports:base.concat([bind(context,match.sourceSupport),bind(target,match.targetSupport)])},context)
        if(exhausted() || crossUsed>=crossCap)break
      }
    }
  }
  for(var s=0;s<seeds.length;s++) {
    var seed=seeds[s], context=contexts.filter(function(entry){return entry.engine===seed.engine && entry.target.name===seed.wiki})[0]
    if(!context || seeded[seed.path])continue
    seeded[seed.path]=true
    if(exhausted()){partial(context,"graph-budget");break}
    try{discover(seed,context)}catch(error){partial(context,Date.now()>=deadline?"graph-budget":"graph-unavailable")}
    if(work.truncated)partial(context,"graph-budget")
    if(work.staleEvidence)partial(context,"stale-graph-evidence")
  }
  // Compatibility with crossdepth=2: one local hop after an explicit cross link,
  // never another cross link or an unbounded recursive walk.
  for(var h=0;h<secondHop.length;h++) {
    var next=secondHop[h]
    if(exhausted() || crossUsed>=crossCap){partial(next.context,"graph-budget");break}
    try{discover(next.hit,next.context,next)}catch(error){partial(next.context,Date.now()>=deadline?"graph-budget":"graph-unavailable")}
    if(work.truncated)partial(next.context,"graph-budget")
  }

  // Optional proximity re-ranking (wikigraphproximity=true): graph-discovered hits gain up to
  // 0.25 by personalized PageRank from the same wiki's lexical seeds, within the edge budget.
  if (toBoolean(cfg.wikigraphproximity) === true && work.used < work.limit && Date.now() < deadline) {
    contexts.forEach(function(context) {
      var graph = context.graph
      if (!graph || !isFunction(graph.proximity)) return
      var mine = function(hit) { return hit.engine === context.engine && hit.wiki === context.target.name && isMap(hit.record) }
      var seedPaths = seeds.filter(mine).map(function(hit) { return hit.record.path })
      var graphHits = candidates.filter(function(hit) { return mine(hit) && hit.retrievalMethod === "graph" })
      if (seedPaths.length === 0 || graphHits.length === 0) return
      var scores = graph.proximity(seedPaths, { budget: work, deadline: deadline })
      graphHits.forEach(function(hit) {
        var bonus = Number((0.25 * (scores[hit.record.path] || 0)).toFixed(4))
        if (bonus <= 0) return
        hit.scoreComponents.proximity = bonus
        hit.rankScore += bonus
      })
    })
  }
  used.graphEdges=work.used
}

// Keep technical identifiers intact as well as splitting their component words.
// Question scaffolding should not count as evidence for a technical passage.
MiniAWikiRetrievalV2.focusTerms = function(text) {
  var split = String(text).replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
  var words = (split + " " + text).toLowerCase().match(/[a-z0-9]{2,}/g) || []
  var unique = new Set()
  words.forEach(function(word) {
    if (/^(?:is|of|an|in|to|be|on|or|do|if|by|as|at|it|my|me|no|the|for|and|which|with|does|that|what|when|where|why|how|can|are|from|this|into|use|has|have|its|should|would|could|will|many|much|about|their|need|using)$/.test(word)) return
    unique.add(word.length > 4 ? word.replace(/(?:ing|ed|s)$/, "") : word)
  })
  return Array.from(unique)
}

// Resolve only a current public run against this exact pinned reader.
// Use compact passage IDs for a bounded search, never model text as a query.
MiniAWikiRetrievalV2.prototype._discoveryScores = function(runId, query, snapshot, deadline, names) {
  if (!isString(runId) || this.manager._backendType !== "fs") return
  if (typeof MiniADiscovery === "undefined") loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
  if (!MiniADiscoveryPolicy.identifier(runId)) return
  var cfg = Object.assign({}, this.manager._config, { wikiProjection: true, answerProjection: true,
    discoveryRanking: true, answerDeadline: deadline,
    projectionReader: { wm: this.manager, engine: this, pin: snapshot } })
  var result = MiniADiscovery.execute(cfg, "query", { runId: runId })
  if (!result.ok) return
  var eligible = new Set()
  result.claims.forEach(function(claim) {
    if (claim.state === "candidate" && claim.reason === "insufficient_evidence") {
      claim.evidence.forEach(id => eligible.add(id))
    }
  })

  // Favor matches in the quoted endpoints over model-generated synonyms.
  // Never sum across duplicates or let a repository name alone recall a hit.
  var terms = MiniAWikiRetrievalV2.focusTerms
  var words = terms(query)
  var scores = new Map()
  result.evidence.forEach(function(o) {
    if (o.method !== "model" || !eligible.has(o.id) || !o.passage || !o.subjectLabel || !o.objectLabel) return
    var meta = names.length ? this.lookupPage(snapshot, o.page)?.metadata : __
    if (names.length && meta?.repository_source) {
      var repository = meta.repository_name || meta.repository_source.split("/")[0]
      if (!names.includes(repository.toLowerCase())) return
    }
    var exact = new Set(terms(o.subjectLabel + " " + o.objectLabel))
    var hints = new Set(terms(o.search || ""))
    var context = new Set(terms(o.page))
    var score = 0
    var scope = 0
    words.forEach(function(word) {
      if (exact.has(word)) score += 1.5
      else if (hints.has(word)) score += 1
      else if (context.has(word)) scope += 0.6
    })
    if (!score) return
    var key = o.passage.passageId
    scores.set(key, Math.max(scores.get(key) || 0, Math.min(5, score + Math.min(1.2, scope))))
  }, this)
  return scores
}

// Both fields are written once per passage. Count live documents when
// incremental updates leave deleted postings in the pinned Lucene reader.
MiniAWikiRetrievalV2.repositoryOnly = function(pin) {
  if (isDef(pin.repositoryOnly)) return pin.repositoryOnly
  var L = Packages.org.apache.lucene

  // Term statistics alone include deletions until the next merge.
  function count(field, value) {
    var term = new L.index.Term(field, value)
    if (!pin.reader.hasDeletions()) return pin.reader.docFreq(term)
    return pin.searcher.count(new L.search.TermQuery(term))
  }

  var projected = count("repoProjection", "1")
  pin.repositoryOnly = projected > 0 && projected === count("recordType", "passage")
  return pin.repositoryOnly
}

MiniAWikiRetrievalV2.prototype._collect = function(query, options, materialize, present, retrieving) {
  var started = Number(java.lang.System.nanoTime())
  var opts = {}, evaluationTime = new Date().getTime()
  if (isMap(options)) Object.keys(options).forEach(function(k) { opts[k] = options[k] })
  opts._evaluationTime = evaluationTime
  var selection = this.manager.resolveWikiSelection(opts.wiki)
  if (!selection.ok) return selection
  selection.targets = selection.targets.filter(function(target) { return !target.manager._catalog })
  selection.targets.sort(function(a,b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0 })
  if (!isString(query) || !query.trim()) return { ok: false, error: "query-required" }
  if (query.length > 2048) return { ok: false, error: "query-too-long" }
  if (isDef(opts.applicability) && (!isMap(opts.applicability) || !Object.keys(opts.applicability).every(function(k) { return k === "validAt" ? MiniAWikiRetrievalV2.validityDate(opts.applicability[k]) !== null : ["product", "version", "platform", "environment"].indexOf(k) >= 0 && isString(opts.applicability[k]) }))) return { ok: false, error: "invalid-applicability" }
  var finite = function(value, fallback, max) { if (isUnDef(value)) return fallback; if (!isFinite(Number(value)) || Number(value) < 1) throw new Error("invalid-budget"); return Math.min(max, Math.floor(Number(value))) }
  var graphLimit = function(value, fallback, max) { if (isUnDef(value)) return fallback; if (!isFinite(Number(value)) || Number(value) < 0 || Math.floor(Number(value)) !== Number(value)) throw new Error("invalid-graph-budget"); return Math.min(max, Number(value)) }
  var budget
  try { budget = { maxCandidates: finite(opts.maxCandidates, 32, 512), maxQueries: finite(opts.maxQueries, 16, 64), maxInspected: finite(opts.maxInspected, 32, 512), maxBytes: finite(opts.maxBytes, 16000, 64000), maxMillis: finite(opts.maxMillis, this.config.maxMillis, this.config.maxMillis), maxGraphExpansion: (opts.expandGraph === true || isUnDef(opts.expandGraph) && this.manager._config.wikigraphsearchhints === true) ? graphLimit(opts.maxGraphExpansion, 5, 10) : 0, maxGraphEdges: (opts.expandGraph === true || isUnDef(opts.expandGraph) && this.manager._config.wikigraphsearchhints === true) ? graphLimit(opts.maxGraphEdges, 256, 4096) : 0 } } catch(e) { return { ok: false, error: String(e) } }
  var used = { queries: 0, candidates: 0, inspected: 0, materializedPassages: 0, bytes: 0, graphExpansion: 0, graphEdges: 0 }, deadline = evaluationTime + budget.maxMillis, vector = {}, sources = [], candidates = [], pins = [], stopReasons = [], stages = ["validate"], self = this
  var elapsed = function(at) { return Math.max(0,(Number(java.lang.System.nanoTime())-at)/1000000) }
  var timings = { validation: elapsed(started), pin: 0, search: 0, rank: 0, candidateOrdering: 0, evidenceSelection: 0, citationDecoration: 0 }
  var graphSources = []
  var packingMillis = 0, packingExecuted = false, presentationMillis = 0, presentationExecuted = false
  var measure = function(stage, fn) {
    var at = Number(java.lang.System.nanoTime())
    try { return fn() } finally {
      if (stage === "envelopePacking") { packingMillis += elapsed(at); packingExecuted = true }
      else if (stage === "contextPresentation") { presentationMillis += elapsed(at); presentationExecuted = true }
      else timings[stage] += elapsed(at)
    }
  }
  try {
    for (var i = 0; i < selection.targets.length; i++) {
      var target = selection.targets[i], remaining = budget.maxCandidates - used.candidates, source = { wiki: target.name, status: "omitted", candidates: 0 }
      sources.push(source)
      if (remaining < 1 || used.queries >= budget.maxQueries || new Date().getTime() >= deadline) { source.reason = "budget"; if (stopReasons.indexOf("budget") < 0) stopReasons.push("budget"); continue }
      var engine = target.manager._retrievalV2
      if (!engine) { source.status = "unavailable"; source.reason = "v2-build-required"; continue }
      if (engine.capabilityError && !(engine.manager._access === "ro" && engine.config.readPolicy === "auto")) { source.status = "unavailable"; source.reason = engine.capabilityError.substring(0,160); continue }
      var pin
      try {
        if (stages.indexOf("pin") < 0) stages.push("pin")
        pin = measure("pin", function() { return engine.acquire(deadline) }); pins.push({ engine: engine, snapshot: pin }); vector[target.name] = pin.generation
        if (pin.recoveredPointer) source.recoveredPointer = true
        if (target.manager._artifactStatus) source.artifact = clone(target.manager._artifactStatus)
        // Resolve against the actual generation, including predecessor recovery.
        // Leave ordinary search, mounted selections and explicit query routes alone.
        var resolveRepository = function(snapshot) {
          if (!retrieving) return
          if (isUnDef(options.repositorySearch)) {
            opts.repositorySearch = selection.targets.length === 1 && engine === self &&
              !opts.discoveryRun && !MiniAWikiRetrievalV2.explicitQuery(query) &&
              MiniAWikiRetrievalV2.repositoryOnly(snapshot)
          }
          if (opts.repositorySearch === true) delete opts.__answerPassages
          else if (isDef(options.__answerPassages)) opts.__answerPassages = options.__answerPassages
        }
        resolveRepository(pin)
        var allocation = Math.max(1, Math.floor(remaining / (selection.targets.length - i)))
        // Leave capacity for graph visits and required table or warning context.
        if (opts.__answerPassages === true) allocation = Math.min(allocation, 16)
        if (selection.targets.length > 1) allocation = Math.min(allocation, Math.max(2, Math.floor(budget.maxCandidates / (selection.targets.length * 2))))
        var pending = engine._pending(), permissions = {}
        used.queries++
        if (stages.indexOf("search") < 0) stages.push("search")
        var queryRequest = { primary: engine === self, stages: stages, pending: pending, permissions: permissions,
          deadline: deadline, options: opts, used: used, excludePages: opts.__excludePages }
        var found
        try {
          found = measure("search", function() { return engine._query(pin, query, allocation, selection.targets.length > 1 || opts.__baseOnly ? 0 : Math.max(0, budget.maxQueries - used.queries), queryRequest) })
        } catch(firstUseFailure) {
          var firstUseReason = __miniAErrMsg(firstUseFailure)
          // A structural cold open may discover a corrupt selected shard only
          // while resolving a hit. Re-run the complete Lucene/query binding on
          // the already-published predecessor; never mix generations.
          if (!/^(catalogue-(?:shard-)?integrity-failure|invalid-catalogue|generation-integrity-failure|generation-record-missing|generation-index-text-mismatch)/.test(firstUseReason)) throw firstUseFailure
          if (used.queries >= budget.maxQueries || Date.now() >= deadline) throw new Error("query-budget-exhausted")
          used.queries++
          engine.release(pin); pins.pop()
          pin = measure("pin", function(){ return engine.acquire(deadline,true) })
          pins.push({ engine: engine, snapshot: pin }); vector[target.name] = pin.generation
          resolveRepository(pin)
          found = measure("search", function() { return engine._query(pin, query, allocation, selection.targets.length > 1 || opts.__baseOnly ? 0 : Math.max(0, budget.maxQueries - used.queries), queryRequest) })
          source.recoveredPointer = true
        }
        source.status = "searched"; source.expansions = found.expansions; source.candidates = found.hits.length
        source.routes = found.routes; source.omittedRoutes = found.omittedRoutes; source.feedbackCandidates = found.seedCount
        source.analysis = clone(pin.analysis.status)
        source.analyzer = pin.analysis.lexical.language
        source.passageChars = pin.manifest.passageChars
        source.requestedRoutes = ["shingles","ngrams","queryExpansion","pseudoRelevanceFeedback"].filter(function(key){return pin.analysis.lexical[key] === true})
        if (pin.analysis.lexical.synonyms.length) source.requestedRoutes.push("synonyms")
        if (found.omittedRoutes.length && selection.targets.length === 1 && !opts.__baseOnly) { source.status = "partial"; source.reason = "query-budget"; stopReasons.push("query-budget") }
        if (found.totalHits > found.hits.length) { source.candidateLimitReached = true; source.status = "partial"; source.reason = "candidate-budget"; stopReasons.push("candidate-budget") }
        used.candidates += found.hits.length
        graphSources.push({engine:engine,pin:pin,target:target,source:source,pending:pending,permissions:permissions})
        found.hits.forEach(function(hit) {
          if (new Date().getTime() >= deadline) { source.status = "partial"; source.reason = "inspection-budget"; stopReasons.push("inspection-budget"); return }
          used.materializedPassages++
          hit.page = engine.lookupPage(pin,hit.record.path)
          if (!engine._active(hit.page, pending, permissions, deadline, used, __, pin)) { source.status = "partial"; source.reason = "stale-or-pending-evidence"; stopReasons.push("stale-or-pending-evidence"); return }
          if (!engine._constraints(hit.page, opts)) return
          hit.expansions = found.expansions; hit.engine = engine; hit.snapshot = pin; hit.wiki = target.name; hit.path = target.name === "primary" ? hit.record.path : "@" + target.name + "/" + hit.record.path
          if (stages.indexOf("rank") < 0) stages.push("rank")
          candidates.push(measure("rank", function() { return engine._rank(hit, query) }))
        })
      } catch(e) { if (e.analysis) source.analysis = e.analysis; source.reason = __miniAErrMsg(e).substring(0, 160); source.status = source.reason === "invalid-query" ? "invalid-query" : source.reason === "query-budget-exhausted" ? "partial" : "unavailable"; stopReasons.push(source.status === "invalid-query" ? "invalid-query" : source.status === "partial" ? "query-budget" : "source-unavailable") }
    }
    // Widen promising sources before fuzzy expansion. Compact page discovery
    // excludes already-seen pages so one long document cannot consume the pool.
    var hasStrong = candidates.some(function(hit){return hit.scoreComponents.coverage === 3})
    var followups = graphSources.filter(function(context) {
      return context.source.candidateLimitReached || (context.source.omittedRoutes || []).indexOf("synonyms") >= 0 || !hasStrong
    })
    var relevance = function(context) {return candidates.filter(function(hit){return hit.wiki===context.target.name}).reduce(function(score,hit){return Math.max(score,hit.rankScore)},0)}
    followups.sort(function(a,b){return relevance(b)-relevance(a) || (a.target.name<b.target.name?-1:1)})
    var graphReserve = candidates.length && budget.maxGraphExpansion > 0 && (opts.expandGraph === true || !hasStrong) ? Math.min(opts.expandGraph === true ? budget.maxGraphExpansion : 1, Math.max(0,budget.maxQueries-used.queries-1)) : 0
    if (selection.targets.length > 1) followups.forEach(function(context,index) {
      if (used.queries >= budget.maxQueries-graphReserve || used.candidates >= budget.maxCandidates || Date.now() >= deadline) return
      var allowance = Math.max(1,Math.floor((budget.maxCandidates-used.candidates)/(followups.length-index)))
      var excludePages = opts.__pageDiscovery ? candidates.filter(function(hit){return hit.wiki===context.target.name}).map(function(hit){return hit.record.path}) : []
      var remainingRoutes = hasStrong && (context.source.omittedRoutes || []).indexOf("synonyms") < 0 ? 0 : Math.max(0,budget.maxQueries-used.queries-1-graphReserve-(followups.length-index-1))
      var extra
      used.queries++
      try { extra = measure("search", function() { return context.engine._query(context.pin, query, allowance, remainingRoutes, {pending:context.pending,permissions:context.permissions,deadline:deadline,options:opts,used:used,excludePages:excludePages,trustedAlternativesOnly:hasStrong}) }) }
      catch(e) {context.source.status="partial";context.source.reason=__miniAErrMsg(e).substring(0,160);stopReasons.push("expansion-unavailable");return}
      context.source.expansions = extra.expansions
      context.source.candidates += extra.hits.length
      if (extra.totalHits <= extra.hits.length && !extra.omittedRoutes.length) {context.source.status="searched";delete context.source.reason;delete context.source.candidateLimitReached}
      extra.hits.forEach(function(hit) {
        if (used.candidates >= budget.maxCandidates || Date.now() >= deadline) return
        used.candidates++; used.materializedPassages++
        if (candidates.some(function(old) { return old.wiki === context.target.name && old.record.passageId === hit.record.passageId })) return
        hit.page = context.engine.lookupPage(context.pin,hit.record.path)
        if (!context.engine._active(hit.page,context.pending,context.permissions,deadline,used,__,context.pin) || !context.engine._constraints(hit.page,opts)) return
        hit.expansions=extra.expansions; hit.engine=context.engine; hit.snapshot=context.pin; hit.wiki=context.target.name
        hit.path=context.target.mounted ? "@"+context.target.name+"/"+hit.record.path : hit.record.path
        candidates.push(measure("rank",function(){return context.engine._rank(hit,query)}))
      })
    })
    var graphWanted = opts.expandGraph === true || (isUnDef(opts.expandGraph) && this.manager._config.wikigraphsearchhints === true && !candidates.some(function(hit){return hit.scoreComponents.coverage === 3}))
    if (graphWanted && budget.maxGraphExpansion > 0 && candidates.length) {
      stages.push("graph")
      this._expandGraph(candidates,graphSources,merge(opts,{query:query}),budget,used,deadline,stopReasons,measure)
    }
    measure("candidateOrdering", function() { candidates.sort(function(a,b) { return (b.scoreComponents.coverage > 0 ? 1 : 0) - (a.scoreComponents.coverage > 0 ? 1 : 0) || b.rankScore - a.rankScore || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.record.charStart - b.record.charStart) }) })
    var complete = sources.every(function(s) { return s.status === "searched" })
    var out = { ok: true, query: query, effectiveMode: "passage-v2", outcome: complete ? candidates.length ? "hits" : "zero" : "partial", generations: vector, sources: sources, stages: stages, timings: { unit: "milliseconds", clock: "monotonic-System.nanoTime", measured: timings }, stopReasons: stopReasons.filter(function(r,i,a) { return a.indexOf(r) === i }), budget: { limits: budget, used: used } }
    if (sources.length && sources.every(function(source) { return source.status === "invalid-query" })) { out.ok = false; out.error = "invalid-query" }
    var result = materialize(candidates, out, deadline, measure, opts)
    if (isFunction(present)) result = present(result, measure)
    // Public diagnostics may be omitted to preserve evidence under a small cap.
    // Keep the actual measured work independently for private accounting.
    var privateTimings = merge({}, timings)
    if (packingExecuted) privateTimings.envelopePacking = packingMillis
    if (presentationExecuted) privateTimings.contextPresentation = presentationMillis
    // Integrated answers are read-only even for a writer with ordinary search telemetry enabled.
    if (opts.__noTelemetry !== true) this._recordTelemetry(result, candidates.length, elapsed(started), { budget: out.budget, stopReasons: out.stopReasons, sources: out.sources, stages: out.stages, envelopePackingExecuted: packingExecuted, contextPresentationExecuted: presentationExecuted, timings: { measured: privateTimings } })
    return result
  } finally { pins.forEach(function(pin) { pin.engine.release(pin.snapshot) }) }
}
MiniAWikiRetrievalV2.prototype._authorised = function(hit) {
  if (hit.wiki === "primary") return !this.closed
  var mounted = this.manager._resolveMountPath(hit.path)
  return !!mounted && !!mounted.mount && mounted.mount.manager === hit.engine.manager && !hit.engine.closed
}
MiniAWikiRetrievalV2.prototype._reference = function(hit) {
  return { wiki: hit.wiki, wikiId: hit.record.wikiId, page: hit.path, revision: hit.record.revision, passageId: hit.record.passageId, generation: hit.snapshot.generation, startLine: hit.record.startLine, endLine: hit.record.endLine, charStart: hit.record.charStart, charEnd: hit.record.charEnd, positionConvention: "raw-1-based-inclusive-lines;utf16-character-offsets" }
}
MiniAWikiRetrievalV2.prototype.search = function(query, options) {
  var self = this, opts = merge({}, isMap(options) ? options : {}, {__pageDiscovery:true}), limit = Math.min(100, Math.max(1, Number(opts.limit) || 8))
  return this._collect(query, opts, function(candidates, out, deadline, measure) {
    var seen = {}, results = []
    candidates.forEach(function(hit) {
      if (results.length >= limit || seen[hit.path] || !self._authorised(hit)) return
      // Permission can change after candidate discovery. Recheck immediately
      // before indexed title/description and passage metadata are disclosed.
      var stillActive = false
      try { stillActive = self._graphActive(hit,deadline,out.budget.used) && hit.engine._active(hit.page, hit.engine._pending(), __, deadline, out.budget.used, __, hit.snapshot) } catch(permissionFailure) {}
      if (!stillActive) {
        out.outcome = "partial"
        if (out.stopReasons.indexOf("stale-or-revoked-evidence") < 0) out.stopReasons.push("stale-or-revoked-evidence")
        out.sources.forEach(function(source) {if (source.wiki === hit.wiki) {source.status = "partial";source.reason = "stale-or-revoked-evidence"}})
        return
      }
      seen[hit.path] = true
      var result = { path: hit.path, ref: self.manager._agenticRef(hit.path), wiki: hit.wiki, title: String(hit.page.title).substring(0, 512), description: String(hit.page.description).substring(0, 256), summary: String(hit.page.description).substring(0, 256), nativeScore: hit.nativeScore, rankScore: hit.rankScore, score: hit.rankScore, scoreComponents: hit.scoreComponents, retrievalMethod: hit.retrievalMethod, passage: self._reference(hit) }
      var provenance = MiniAWikiRetrievalV2.trustedProvenance(hit.page.metadata)
      if (provenance.sourceLocation) {
        result.sourceFile = provenance.sourceFile
        result.sourceLocation = provenance.sourceLocation
      }
      if (hit.graphExplanation) result.graphExplanation = clone(hit.graphExplanation)
      if (hit.graphSupports) result.graphReferences = hit.graphSupports.map(function(s) {return {path:s.path,revision:s.page.revision}})
      if (opts.compact === false || Number(opts.contextLines) > 0) {
        var pattern = new RegExp(String(query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
        var snippet = hit.engine.manager._snippetFromContent(hit.text, pattern, Math.min(10, Math.max(0, Number(opts.contextLines) || 0)))
        result.line = hit.record.startLine + snippet.line - 1
        result.snippet = snippet.snippet
        if (Number(opts.contextLines) > 0) { result.contextBefore = snippet.contextBefore; result.contextAfter = snippet.contextAfter }
      }
      if (isNumber(opts.evidenceChars) && opts.evidenceChars > 0) {
        var selected = MiniAWikiRetrievalV2.window(hit.text, query, opts.evidenceChars, opts.evidenceLines)
        result.passage.charStart += selected.start; result.passage.charEnd = hit.record.charStart + selected.end
        result.passage.startLine += (hit.text.substring(0,selected.start).match(/\n/g)||[]).length
        result.passage.endLine = result.passage.startLine + (selected.text.replace(/\n$/,"").match(/\n/g)||[]).length
      }
      if (opts.__wikiSuppressSource !== true) {
        if (out.stages.indexOf("cite") < 0) out.stages.push("cite")
        measure("citationDecoration", function() { self.manager._decorateEntry(result, { sourceBrowser: hit.page.metadata.source_browser }) })
      }
      results.push(result)
    })
    if (opts.__wikiSuppressSource !== true && results.length) measure("citationDecoration", function() { self.manager._applyInlineSource(results, "description") })
    results.forEach(function(r) { r.summary = r.description })
    out.results = results; out.truncated = out.outcome === "partial" || candidates.length > results.length
    return measure("envelopePacking", function() { return self._packSearch(out) })
  })
}
// Detailed settings are available through context even when the answer budget is small.
MiniAWikiRetrievalV2.prototype._omitAnalysisDiagnostics = function(out) {
  (out.sources || []).forEach(function(source) {
    if (source.analysis) { delete source.analysis; source.analysisOmitted = "output-budget" }
  })
}
MiniAWikiRetrievalV2.prototype._packSearch = function(out) {
  var size = function() {
    for (var account = 0; account < 4; account++) out.budget.used.bytes = MiniAWikiRetrievalV2.bytes(stringify(out, __, ""))
    return MiniAWikiRetrievalV2.bytes(stringify(out, __, ""))
  }
  if (size() > out.budget.limits.maxBytes) this._omitAnalysisDiagnostics(out)
  // Preserve the highest-ranked complete candidates and their source diagnostics.
  // A large result set must not turn a successful search into a total failure.
  while (size() > out.budget.limits.maxBytes && out.results.length > 0) {
    out.results.pop()
    out.outcome = "partial"; out.truncated = true
    if (out.stopReasons.indexOf("output-budget") < 0) out.stopReasons.push("output-budget")
  }
  if (size() > out.budget.limits.maxBytes) return { ok: false, error: "output-budget-too-small" }
  return out
}
// A bounded query-centred raw view. Offsets are relative UTF-16 positions; it
// never normalises or reconstructs source text.
MiniAWikiRetrievalV2.window = function(text, query, size, maxLines) {
  text = String(text); size = Math.max(0, Math.min(text.length, Math.floor(size)))
  var lower = text.toLowerCase(), anchor = lower.indexOf(String(query).toLowerCase())
  if (anchor < 0) {
    var terms = MiniAWikiRetrievalV2.terms(query).sort(function(a,b) { return b.length-a.length })
    for (var i=0;i<terms.length;i++) { anchor=lower.indexOf(terms[i]); if(anchor>=0)break }
  }
  if (anchor < 0) anchor = 0
  var start = Math.max(0, Math.min(text.length-size,anchor-Math.floor(size/3))), end = start+size
  if (isNumber(maxLines) && maxLines > 0) {
    var lineStarts = [start], cursor = start, newline
    while ((newline = text.indexOf("\n", cursor)) >= 0 && newline < end) { lineStarts.push(newline + 1); cursor = newline + 1 }
    var anchorLine = 0
    while (anchorLine + 1 < lineStarts.length && lineStarts[anchorLine + 1] <= anchor) anchorLine++
    var firstLine = Math.max(0, Math.min(lineStarts.length - Math.floor(maxLines), anchorLine - Math.floor(maxLines / 3)))
    start = lineStarts[firstLine]
    if (firstLine + Math.floor(maxLines) < lineStarts.length) end = lineStarts[firstLine + Math.floor(maxLines)] - 1
  }
  if (/[\uDC00-\uDFFF]/.test(text.charAt(start))) start++
  if (/[\uD800-\uDBFF]/.test(text.charAt(end-1))) end--
  return { start: start, end: Math.max(start,end), text: text.substring(start,Math.max(start,end)) }
}
MiniAWikiRetrievalV2.prototype._clipEvidence = function(record, window, query, chars) {
  // Only steer clipping when packing would otherwise truncate the passage.
  if (window.block && chars < window.text.length) {
    query = window.text.substring(window.block.start, window.block.end)
  }
  var selected = MiniAWikiRetrievalV2.window(window.text, query, chars)
  record.content = selected.text; record.charStart = window.charStart + selected.start; record.charEnd = window.charStart + selected.end
  record.lineStart = window.startLine + (window.text.substring(0,selected.start).match(/\n/g)||[]).length
  record.lineEnd = record.lineStart + (record.content.replace(/\n$/,"").match(/\n/g)||[]).length
  record.passage.charStart = record.charStart; record.passage.charEnd = record.charEnd; record.passage.startLine = record.lineStart; record.passage.endLine = record.lineEnd
  delete record.next; delete record.before
  if(record.charEnd<window.charEnd)record.next={path:record.ref,revision:record.revision,charStart:record.charEnd,charEnd:window.charEnd,maxChars:8000}
  if(record.structure&&record.charEnd<record.structure.charEnd)record.next={path:record.ref,revision:record.revision,charStart:record.charEnd,charEnd:record.structure.charEnd,maxChars:8000,reason:"remaining-structure"}
  if(record.charStart>window.charStart)record.before={path:record.ref,revision:record.revision,charStart:window.charStart,charEnd:record.charStart,maxChars:8000,reason:"omitted-prefix-output-budget"}
  delete record[this.manager._sourceField]; delete record.citation
  this.manager._decorateEntry(record,{section:window.headingId,lineStart:record.lineStart,lineEnd:record.lineEnd,startLine:record.lineStart,endLine:record.lineEnd,revision:record.revision,sourceBrowser:window.sourceBrowser})
  if(record[this.manager._sourceField])record.citation=record[this.manager._sourceField]
}

// Complete a two-passage note or a short introduction to an example.
// Keep the evidence bound to separate records in the same pinned section.
MiniAWikiRetrievalV2.prototype._answerExamples = function(ordered, query, budget, deadline) {
  var used = budget.used, limits = budget.limits
  var examples = [], probes = 0
  if (ordered[4] && ordered[4].branches && ordered[4].branches.length) return
  ordered.slice(0, 5).forEach(function(hit) {
    if (probes >= 2 || !hit.branches || hit.record.structure || hit.text.length > 220 ||
        hit.wiki !== "primary" || hit.graphSupports || !hit.engine._authorised(hit)) return
    var ids = hit.page.passageIds
    if (ids.length !== 2 && !/[:：]\s*$/.test(hit.text)) return
    if (Date.now() >= deadline || used.queries >= limits.maxQueries || used.candidates >= limits.maxCandidates) return
    var index = ids.indexOf(hit.record.passageId)
    if (index < 0 || index + 1 >= ids.length) return
    var id = ids[index + 1]
    var existing = ordered.findIndex(other => other.record.passageId === id)
    if (existing >= 0 && existing < 5) return
    probes++
    used.candidates++
    var engine = hit.engine, pin = hit.snapshot
    var r = existing >= 5 ? ordered[existing].record : engine.lookupPassage(pin, id)
    if (!r || !r.structure || r.passageId !== id || r.pageId !== hit.record.pageId ||
        r.path !== hit.record.path || r.revision !== hit.record.revision ||
        r.headingId !== hit.record.headingId || r.charStart !== hit.record.charEnd) return
    // On longer pages require agreement on the lead-in or the source.
    if (ids.length !== 2) {
      var code = /-code$/.test(r.structure.kind) && hit.branches.length > 0
      var list = r.structure.kind === "list" && ordered.length >= 2 &&
        ordered[0].path === hit.path && ordered[1].path === hit.path
      if (!code && !list) return
    }
    if (existing >= 5) {
      examples.push(ordered.splice(existing, 1)[0])
      return
    }
    if (!engine._active(hit.page, engine._pending(), __, deadline, used, __, pin)) return
    if (Date.now() >= deadline) return
    used.queries++
    var L = Packages.org.apache.lucene
    var found = pin.searcher.search(new L.search.TermQuery(new L.index.Term("id", id)), 1)
    if (!found.scoreDocs.length) return
    used.materializedPassages++
    var doc = engine.manager._luceneStoredDoc(pin.searcher, found.scoreDocs[0].doc)
    var text = String(doc.get("text") || "")
    if (String(doc.get("id")) !== id || String(doc.get("page")) !== r.path ||
        String(doc.get("recordType")) !== "passage" || sha1(text) !== r.textHash) return
    examples.push(engine._rank({ record: r, nativeScore: 0, text: text, page: hit.page, sourceRank: ordered.length + 1,
      engine: engine, snapshot: pin, wiki: hit.wiki, path: hit.path }, query))
  })
  examples.forEach((example, i) => ordered.splice(3 + i, 0, example))
}

// Share the budget between the whole question and its named subject.
MiniAWikiRetrievalV2.prototype._answerNamed = function(ordered, branch) {
  if (!branch.names) return
  var matches = ordered.filter(function(hit) {
    if (!hit.branches || !hit.branches.length || hit.branches[0].rank >= 3) return false
    // A word in a descriptive title can be incidental to the actual question.
    var title = String(hit.page.title).trim()
    // V2 uses the path for an untitled page. A folder README names its parent.
    if (title === hit.page.path) {
      title = title.replace(/\/readme\.md$/i, "").split("/").pop().replace(/\.md$/i, "")
    }
    return branch.names.includes(title.toLowerCase())
  })
  matches.sort((a, b) => a.branches[0].rank - b.branches[0].rank)
  matches.forEach(function(hit, index) {
    var pos = ordered.indexOf(hit)
    if (pos > 2 + index) ordered.splice(2 + index, 0, ordered.splice(pos, 1)[0])
  })
}

// Use the fifth slot for an answer cue backed by wording from the question.
MiniAWikiRetrievalV2.prototype._answerCueSelection = function(ordered, branch) {
  if (!branch.phrases || !branch.phrases.length || ordered.length <= 5 || !ordered[4].branches ||
      ordered.slice(0, 4).filter(hit => hit.path === ordered[4].path).length === 1) return
  var hasCue = function(hit) {
    var text = hit.text.toLowerCase()
    return branch.phrases.some(phrase => text.includes(phrase))
  }
  if (ordered.slice(0, 4).some(hasCue)) return
  var best = ordered.findIndex(function(hit, index) {
    return index >= 5 && hit.branches &&
      hit.branches.some(m => m.branch === branch && m.rank < 2) && hasCue(hit)
  })
  if (best >= 5) ordered.splice(4, 0, ordered.splice(best, 1)[0])
}

// Require a clearer gain to drop a passage from the highest-ranked page.
MiniAWikiRetrievalV2.prototype._answerMargin = function(leading) {
  return leading[4].path === leading[0].path ? 1 : 0
}

// Use a second source when it covers more of the user's wording than a
// weak fifth hit. Keep results supported by both lexical searches.
MiniAWikiRetrievalV2.prototype._answerCoverage = function(ordered, branch) {
  if (ordered.length <= 5 || !ordered[4].branches || ordered[4].branches.length) return
  // Leave coherent single-page results and duplicate suppression alone.
  var leading = ordered.slice(0, 5)
  if (leading.every(h => h.path === leading[0].path) ||
      leading.some((h, i) => leading.slice(0, i).some(a => a.path === h.path && a.text === h.text))) return
  var terms = branch.text.toLowerCase().match(/\b[a-z0-9_]{4,}\b/g) || []
  terms = terms.slice(0, 32).filter((t, i) => terms.indexOf(t) === i).slice(0, 16)
  if (terms.length < 2) return

  // Count each fragment once with an extra point for previously missing wording.
  var covered = Object.create(null)
  var best = -1, score = 2, margin = this._answerMargin(leading)
  ordered.forEach(function(hit, index) {
    if (index >= 5 && (!hit.branches || !hit.branches.length || leading.some(h => h.path === hit.path))) return
    var text = hit.text.toLowerCase(), count = 0
    terms.forEach(function(term) {
      if (!text.includes(term)) return
      count++
      if (index < 5) covered[term] = true
      else if (!covered[term]) count++
    })
    if (index === 4) score = Math.max(score, count + margin)
    if (index >= 5 && count >= 2 && branch.extra && branch.extra.some(t => text.includes(t))) count++
    if (index >= 5 && count > score) {
      best = index
      score = count
    }
  })
  if (best >= 5) ordered.splice(4, 0, ordered.splice(best, 1)[0])
}

// These scores are comparable within a single primary Wiki. Preserve the existing
// tie order and the small bounded graph contribution.
MiniAWikiRetrievalV2.prototype._answerOrder = function(candidates) {
  var ordered = candidates.slice().sort(function(a, b) {
    return b.nativeScore + (b.scoreComponents.graph || 0) - (a.nativeScore + (a.scoreComponents.graph || 0))
  })
  if (ordered.length <= 5) return ordered

  // Select within each branch after active-page and applicability checks.
  var best, paired = [], balanced = false
  var leading = ordered.slice(0, 5)
  ordered.forEach(function(hit) {
    if (!hit.branches) return
    hit.branches.forEach(function(match) {
      var branch = match.branch
      if (branch.kind === "clause") {
        balanced = match.balanced
        if (balanced || match.rank < 2) paired[match.rank * 2 + match.index] = hit
        return
      }
      if (branch.row && !branch.row.test(hit.text)) return
      if (branch.kind === "body" && (!/(^\s*\||`\w+=)/m.test(hit.text) ||
        !leading.some(other => other.path === hit.path))) return
      if (!best || match.rank < best.rank) best = { hit: hit, rank: match.rank }
    })
  })

  // Keep each clause's first choice and a joint match for shared context.
  // Alternate the remaining matches, counting a shared passage only once.
  if (paired.length) {
    if (balanced) paired.splice(2, 0, ordered[0])
    var distinct = paired.filter((hit, i) => paired.indexOf(hit) === i)
    return distinct.concat(ordered.filter(hit => !distinct.includes(hit)))
  }
  // Protect the leading pair. Demote a repeated page without independent
  // support before displacing a fifth distinct source.
  if (!best || leading.includes(best.hit)) return ordered
  var duplicate = leading.findIndex(function(hit, i) {
    return i >= 2 && hit.branches && !hit.branches.length && leading.slice(0, i).some(other => other.path === hit.path)
  })
  ordered.splice(ordered.indexOf(best.hit), 1)
  if (duplicate >= 2) ordered.splice(4, 0, ordered.splice(duplicate, 1)[0])
  ordered.splice(2, 0, best.hit)
  return ordered
}

// Match lifecycle operations and navigation idioms within a small source block.
// Keep expansion local to the literal question and the existing candidate set.
MiniAWikiRetrievalV2.repositoryActions = function(question) {
  var rules = [
    [/\b(?:exit\w*|cleanup|clean up|remov\w+|delet\w+|temporary)\b/i, /\b(?:trap|EXIT|rm|unlink|remove|delete|cleanup|finally|defer|mktemp)\b/, "trap unlink cleanup rm finally defer mktemp"],
    [/\b(?:backup|existing|replac\w*|overwrit\w*|renam\w*)\b/i, /\b(?:mv|cp|bak|backup|rename|replace|move|copy)\b/i, "backup bak rename mv cp copy"],
    [/\b(?:redirect\w*|persist\w*|stor\w+|sav\w*)\b/i, /\b(?:sessionStorage|localStorage|setItem|location|redirect|save|persist|writeFile)\b/i, "sessionStorage localStorage setItem redirect save"],
    [/\b(?:links?|linked|resources?|index|guides?|documentation)\b/i, /\[[^\]\n]+\]\(|\[\[|href=/i, "documentation guide index"],
    [/\b(?:parser?|parsing|terminat\w*|escap\w*|delimiter)\b/i, /\b(?:switch|case|break|continue|charAt|escape|token|scan)\b/i, "charAt escape token scan"],
    [/\b(?:fail\w*|error\w*|invalid|reject\w*|exception\w*)\b/i, /\b(?:throw|catch|except|err|error|panic|die|exit|reject)\b/i, "throw catch err panic reject"]
  ]
  return rules.filter(rule => rule[0].test(question)).slice(0, 3)
}

// Score contiguous groups of lines, resetting at declarations, headings,
// paragraphs and branch boundaries. Offsets are relative to the stored text.
MiniAWikiRetrievalV2.repositoryBlock = function(text, terms, actions) {
  var best = { score: 0 }
  var lines = []
  var offset = 0
  text.substring(0, 16384).split("\n").forEach(function(line) {
    var start = offset
    offset += line.length + 1
    if (!line.trim() || /^\s*(?:#{1,6}\s|```|(?:case|function|func|class|def|elif|else)\b|[\w-]+\)\s)/.test(line)) lines = []
    if (!line.trim()) return

    // Count each query term and action at most once per local window.
    var tokens = MiniAWikiRetrievalV2.focusTerms(line)
    var matches = tokens.filter(token => terms.has(token))
    var cues = actions.filter(rule => rule[1].test(line))
    lines.push({ start: start, matches: matches, cues: cues })
    while (lines.length > 1 && (lines.length > 8 || offset - lines[0].start > 700)) lines.shift()
    if (!matches.length && !cues.length) return
    var found = new Set()
    var behavior = new Set()
    var first = start
    lines.forEach(function(entry) {
      if (entry.matches.length || entry.cues.length) first = Math.min(first, entry.start)
      entry.matches.forEach(term => found.add(term))
      entry.cues.forEach(rule => behavior.add(rule))
    })
    if (!found.size && !behavior.size) return
    var score = behavior.size * 2
    found.forEach(term => score += term.length >= 7 ? 2 : 1)
    if (score > best.score) best = { score: score, start: first, end: start + line.length }
  })
  return best
}

// Revisit a bounded portion of the authorized pool. Preserve the two lexical
// anchors and promote up to three strong blocks past unrelated neighbors.
MiniAWikiRetrievalV2.prototype._repositoryBlocks = function(ordered, out, deadline) {
  var terms = new Set(MiniAWikiRetrievalV2.focusTerms(out.query).slice(0, 32))
  var actions = MiniAWikiRetrievalV2.repositoryActions(out.query)
  var choices = []
  ordered.slice(0, 32).some(function(hit, index) {
    if (Date.now() >= deadline) return true
    if (hit.wiki !== "primary" || !hit.page.metadata.repository_source ||
        (isUnDef(hit.repositoryRank) && isUnDef(hit.scoreComponents.neighbor)) || !hit.engine._authorised(hit)) return false
    var block = MiniAWikiRetrievalV2.repositoryBlock(hit.text, terms, actions)
    if (block.score >= 2) {
      hit.repositoryBlock = block
      if (index >= 2) choices.push({ hit: hit, score: block.score + 12 / (index + 1), index: index })
    }
    return false
  })
  if (!choices.length) return
  choices.sort((a, b) => b.score - a.score || a.index - b.index)
  choices.slice(0, 3).forEach(function(choice, i) {
    var index = ordered.indexOf(choice.hit)
    ordered.splice(index, 1)
    ordered.splice(2 + i, 0, choice.hit)
  })
  out.stages.push("repository-blocks")
}

// Look one passage either side of the leading hits in the pinned generation.
// Keep the original ranking when there is no budget for another stored lookup.
MiniAWikiRetrievalV2.prototype._repositoryNeighbors = function(ordered, out, deadline, hierarchy) {
  var used = out.budget.used
  var limits = out.budget.limits
  var additions = []
  var seen = new Set(ordered.map(hit => hit.record.passageId))
  var L = Packages.org.apache.lucene
  var first = ordered.slice(0, 2)
  if (hierarchy) {
    // Rank pages by their strongest hit, then visit one seed per page.
    var paths = new Set()
    first = ordered.filter(function(hit) {
      if (paths.has(hit.path) || paths.size >= 4) return false
      paths.add(hit.path)
      return true
    })
  }
  var probes = 0

  // Keep the search on the same live page. No full page reads or cross-wiki joins.
  first.forEach(function(hit) {
    if (hit.wiki !== "primary" || isUnDef(hit.repositoryRank) || !hit.page.metadata.repository_source ||
        !hit.engine._authorised(hit)) return
    var ids = hit.page.passageIds
    var index = ids.indexOf(hit.record.passageId)
    if (index < 0) return
    var engine = hit.engine
    var pin = hit.snapshot
    var adjacent = [ids[index + 1], ids[index - 1]]
    if (hierarchy) {
      // Skip passages already retrieved, including runs of adjacent matches.
      adjacent = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5]
        .map(delta => ids[index + delta])
        .filter(id => id && !seen.has(id))
        .slice(0, 2)
    }
    adjacent.forEach(function(id) {
      if (!id || seen.has(id) || Date.now() >= deadline || used.queries >= limits.maxQueries ||
          used.candidates >= limits.maxCandidates || probes >= 4) return
      probes++
      seen.add(id)
      used.candidates++
      var record = engine.lookupPassage(pin, id)
      if (!record || record.passageId !== id || record.pageId !== hit.record.pageId ||
          record.path !== hit.record.path || record.revision !== hit.record.revision ||
          !engine._active(hit.page, engine._pending(), __, deadline, used, __, pin)) return
      if (Date.now() >= deadline) return
      used.queries++
      var result = pin.searcher.search(new L.search.TermQuery(new L.index.Term("id", id)), 1)
      if (!result.scoreDocs.length) return
      used.materializedPassages++
      var doc = engine.manager._luceneStoredDoc(pin.searcher, result.scoreDocs[0].doc)
      var text = String(doc.get("text") || "")
      if (String(doc.get("id")) !== id || String(doc.get("page")) !== record.path ||
          String(doc.get("recordType")) !== "passage" || sha1(text) !== record.textHash) return
      var neighbor = engine._rank({ record: record, text: text, nativeScore: 0, page: hit.page,
        sourceRank: ordered.length + additions.length + 1, engine: engine, snapshot: pin,
        wiki: hit.wiki, path: hit.path }, out.query)
      neighbor.scoreComponents.neighbor = ids.indexOf(id) - index
      additions.push(neighbor)
    })
  })
  if (!additions.length) return
  out.stages.push("repository-neighbors")
  if (hierarchy) {
    var terms = MiniAWikiRetrievalV2.focusTerms(out.query).slice(0, 24)
    // Keep the first fourteen and fill the remaining slots by term support.
    var support = hit => terms.filter(term => hit.text.toLowerCase().includes(term)).length
    additions.sort((a, b) => support(b) - support(a))
  }
  additions.forEach((hit, i) => ordered.splice((hierarchy ? 14 : 8) + i, 0, hit))
}

// Widen only an ambiguous repository pool. Evidence comes from the same
// authorized, ranked candidates, with no second read or broader wiki scope.
MiniAWikiRetrievalV2.repositoryAmbiguous = function(ordered, question) {
  if (ordered.length <= 14) return false
  var leading = ordered.slice(0, 3)
  var terms = MiniAWikiRetrievalV2.focusTerms(question).slice(0, 24)
  var project = String(leading[0].page.metadata.repository_source || "").split("/")[0].toLowerCase()
  terms = terms.filter(term => term.length >= 3 && term !== project)
  if (!terms.length) return false

  // A close runner-up in another passage or poor body coverage justifies
  // spending more of the existing evidence budget.
  var scores = leading.map(function(hit) {
    var body = hit.text.toLowerCase()
    return terms.filter(term => body.includes(term)).length
  })
  return scores[0] < terms.length * 0.65 || scores.slice(1).some(value => value >= scores[0])
}

// An ambiguous question alone does not justify shortening every excerpt.
// Require a new source with multiple relevant terms, or a new combination
// of terms on an existing page. Ignore repeated samples and project names.
MiniAWikiRetrievalV2.repositoryExpansionAddsEvidence = function(ordered, question) {
  var project = String(ordered[0]?.page?.metadata?.repository_source || "").split("/")[0]
  var excluded = new Set(MiniAWikiRetrievalV2.focusTerms(project))
  var terms = MiniAWikiRetrievalV2.focusTerms(question)
    .slice(0, 24)
    .filter(term => term.length >= 3 && !excluded.has(term) &&
      !/^(?:option|command|example|function|configuration|default|current|after|before|beside|instead|through|value)$/.test(term))
  if (terms.length < 2) return false

  // Keep the comparison bounded to the maximum model pool.
  function matches(hit) {
    var text = hit.text.toLowerCase()
    return terms.filter(term => text.includes(term))
  }

  var leaders = ordered.slice(0, 14)
  var coverage = leaders.map(matches)
  return ordered.slice(14, 18).some(function(hit) {
    if (isUnDef(hit.repositoryRank) || leaders.some(other => other.text.trim() === hit.text.trim())) return false
    var found = matches(hit)
    if (found.length < 2) return false
    return !leaders.some((other, i) => other.path === hit.path && found.every(term => coverage[i].includes(term)))
  })
}

// Revalidate literal corroboration on the current reader. Never trust a
// provider's proposed path, citation, or equivalence across projects.
MiniAWikiRetrievalV2.repositorySharedAnswer = function(a, b, question, fragment) {
  if (!a || !b || a.path === b.path || a.snapshot !== b.snapshot ||
      a.record.wikiId !== b.record.wikiId || !a.page.metadata.repository_source ||
      !b.page.metadata.repository_source) return false
  // Prefer a declared project name and fall back to the source root.
  function project(hit) {
    var meta = hit.page.metadata
    return isString(meta.repository_name) ? meta.repository_name : String(meta.repository_source).split("/")[0]
  }
  if (project(a) !== project(b)) return false
  if (isString(fragment)) {
    return fragment.length >= 8 && fragment.length <= 120 && /[a-z0-9]/i.test(fragment) &&
      a.text.includes(fragment) && b.text.includes(fragment)
  }

  // Require a substantive shared line and a question-specific identifier.
  var terms = MiniAWikiRetrievalV2.focusTerms(question).filter(term => term.length >= 3 &&
    term !== project(a).toLowerCase() && !/^(?:option|command|default|function|configuration|example|return)$/.test(term))
  var lines = new Set(b.text.split("\n").map(line => line.trim()))
  return a.text.split("\n").some(function(value) {
    var line = value.trim()
    return line.length >= 16 && line.length <= 240 && !/^(?:#|\/\/|\*|<!--)/.test(line) &&
      lines.has(line) && terms.some(term => line.toLowerCase().includes(term))
  })
}

// Match opaque votes against current candidates only. A changed revision,
// generation, project, query or permission cannot resurrect old evidence.
MiniAWikiRetrievalV2.prototype._repositoryOrder = function(ordered, out, ranking, adaptive, coverage) {
  if (!isMap(ranking) || !isArray(ranking.order) || !ranking.order.length || ranking.order.length > 5 ||
      ranking.question !== sha256(out.query) || new Set(ranking.order).size !== ranking.order.length) return
  var current = new Map()
  ordered.forEach(function(hit) {
    if (hit.wiki !== "primary" || !hit.page.metadata.repository_source ||
        (isUnDef(hit.repositoryRank) && isUnDef(hit.scoreComponents.neighbor))) return
    var key = sha256(JSON.stringify([out.query, hit.record.wikiId, hit.snapshot.generation,
      hit.path, hit.record.revision, hit.record.passageId]))
    current.set(key, hit)
  })
  if (!ranking.order.every(key => current.has(key))) return
  var winners = ranking.order.map(key => current.get(key))

  // Keep the leading model votes and two lexical anchors. If a vote
  // already belongs to the top five it need not evict another strong hit.
  var anchors = ordered.slice(0, adaptive === true ? 5 : 2)
  var first = winners.slice(0, adaptive === true ? 2 : 3)
  var leader = winners[0]
  var shared
  if (adaptive === true && isArray(ranking.equivalent)) {
    ranking.equivalent.slice(0, 4).some(function(pair) {
      if (!isMap(pair) || pair.first !== ranking.order[0] || !isString(pair.fragment) ||
          pair.fragment.length > 120 || sha256(pair.fragment) !== pair.textHash) return false
      var other = current.get(pair.second)
      if (!MiniAWikiRetrievalV2.repositorySharedAnswer(leader, other, out.query, pair.fragment)) return false
      shared = other
      return true
    })
  }
  if (adaptive === true && !shared) {
    shared = ordered.slice(0, 18).find(hit => isDef(hit.repositoryRank) &&
      MiniAWikiRetrievalV2.repositorySharedAnswer(leader, hit, out.query))
  }
  if (shared) {
    out.stages.push("repository-corroboration")
    if (!first.includes(shared)) first.push(shared)
  }
  if (coverage) {
    // Reserve room for the first three semantic votes before lexical anchors.
    // Allocate spare slots to passages that cover a missing question clause.
    winners.slice(0, 3).forEach(function(hit) {
      if (!first.includes(hit)) first.push(hit)
    })
    var aspects = out.query.split(/(?:[?;]|\band\s+(?=(?:how|when|where|why|which|what|under|can|does|do|is|are)\b))/i)
      .map(clause => MiniAWikiRetrievalV2.focusTerms(clause).slice(0, 16))
      .filter(terms => terms.length >= 2)
    if (aspects.length > 1 && first.length < 5) {
      var support = function(hit, terms) {
        var body = hit.text.toLowerCase()
        return terms.filter(term => body.includes(term)).length / terms.length
      }
      var gain = function(hit) {
        return aspects.reduce(function(total, terms) {
          var best = Math.max.apply(null, first.map(prior => support(prior, terms)))
          return total + Math.max(0, support(hit, terms) - best)
        }, 0)
      }
      var choices = winners.concat(ordered.slice(0, 18)).filter(hit => !first.includes(hit))
      var next = choices.reduce((best, hit) => !best || gain(hit) > gain(best) ? hit : best, __)
      if (next && gain(next) >= 0.25) first.push(next)
    }
    out.stages.push("repository-coverage")
  }
  anchors.concat(winners).forEach(function(hit) {
    if (!first.includes(hit)) first.push(hit)
  })
  winners.forEach(function(hit, index) {
    hit.scoreComponents.passageRank = index + 1
  })
  if (isString(ranking.lexicalFirst) && current.get(ranking.lexicalFirst) === ordered[0] && first.includes(ordered[0])) {
    first.unshift(first.splice(first.indexOf(ordered[0]), 1)[0])
    out.stages.push("repository-arbitration")
  }
  first.forEach(function(hit, index) {
    ordered.splice(ordered.indexOf(hit), 1)
    ordered.splice(index, 0, hit)
  })
  out.stages.push("repository-rerank")
}

MiniAWikiRetrievalV2.prototype.retrieve = function(query, options, present) {
  var opts = isMap(options) ? options : {}, self = this, limit = Math.min(64, Math.max(1, Number(opts.chunks || opts.wikicontextchunks || opts.maxInspected) || 5)), tokenLimit = Number(opts.tokens || opts.wikicontexttokens) > 0 ? Number(opts.tokens || opts.wikicontexttokens) : 4000
  return this._collect(query, opts, function(candidates, out, deadline, measure, opts) {
    var evidence = [], citations = [], perPage = {}, seenText = {}, tokens = 0, bytes = 0, stop = [], windows = {}, inspectedBodies = {}, requestBodies = {}, requestContexts = {}, selectedSupport = {}
    var clip = function(record, window, query, chars) {
      if (out.stages.indexOf("cite") < 0) out.stages.push("cite")
      return measure("citationDecoration", function() { return self._clipEvidence(record, window, query, chars) })
    }
    out.stages.push("deduplicate", "select")
    measure("evidenceSelection", function() {
      // Relevance plus marginal query contribution, rather than one result per page.
      var pending = candidates.slice(), ordered = [], covered = {}, queryTerms = MiniAWikiRetrievalV2.terms(query)
      if (opts.__answerPassages === true) {
        ordered = self._answerOrder(pending)
        var body = ordered.find(hit => hit.branches && hit.branches.some(m => m.branch.kind === "body"))
        // Questions with several conjunctions fall back to whole-query ranking.
        // Their final source may be the only evidence for a separate subject.
        if (body && !/\band\b[\s\S]*\band\b/i.test(query)) {
          self._answerExamples(ordered, query, out.budget, deadline)
          self._answerCoverage(ordered, body.branches[0].branch)
          self._answerNamed(ordered, body.branches[0].branch)
          self._answerCueSelection(ordered, body.branches[0].branch)
        }
        // Promote one strong match from the authorized pool without additional reads.
        var focus = body && MiniAWikiRetrievalV2.answerFocus(query)
        if (focus && ordered.length) {
          var scores = ordered.map(hit => focus(hit.text))
          var bestMatch = scores.indexOf(Math.max.apply(null, scores))
          if (bestMatch > 0) ordered.unshift(ordered.splice(bestMatch, 1)[0])
        }
        pending = []
      }
      while (pending.length && ordered.length < 64 && new Date().getTime() < deadline) {
        var best = -1, utility = -Infinity, details
        pending.forEach(function(hit,index) {
          var text = hit.text.toLowerCase(), novelty = queryTerms.length ? 2 * queryTerms.filter(function(term) { return !covered[term] && text.indexOf(term) >= 0 }).length / queryTerms.length : 0
          var pagePenalty = Math.min(1.5, (perPage[hit.path] || 0) * 0.5)
          var duplicatePenalty = ordered.some(function(previous) { return previous.text.trim().toLowerCase() === text.trim() }) ? 1 : 0
          var score = hit.rankScore + novelty - pagePenalty - duplicatePenalty
          // Give each explicitly named project a turn before repeating one.
          if (hit.namedRepository && !ordered.some(other => other.namedRepository === hit.namedRepository)) score += 12
          if (score > utility) { best=index; utility=score; details={novelQueryCoverage:novelty,pageConcentrationPenalty:pagePenalty,identicalTextPenalty:duplicatePenalty,utility:score} }
        })
        var next = pending.splice(best,1)[0]; next.selectionComponents=details; ordered.push(next); perPage[next.path]=(perPage[next.path]||0)+1
        queryTerms.forEach(function(term) { if(next.text.toLowerCase().indexOf(term)>=0)covered[term]=true })
      }
      if (pending.length && new Date().getTime() >= deadline) stop.push("deadline")
      // Ranking is a local replay. Network access is confined to the separate
      // operator-authorized Discovery call, outside the retrieval snapshot.
      if (opts.repositorySearch === true && out.sources.length === 1 && ordered.some(hit => isDef(hit.repositoryRank))) {
        // Keep ten anchors and offer distinct answer passages to the reranker.
        var selected = ordered.filter(hit => isDef(hit.selectionRank))
          .sort((a, b) => a.selectionRank - b.selectionRank)
        var pages = ordered.filter(hit => isDef(hit.repositoryPageRank))
          .sort((a, b) => a.repositoryPageRank - b.repositoryPageRank)
        selected = selected.slice(0, 1).concat(pages, selected.slice(1))
        var slot = 10
        selected.forEach(function(hit) {
          var index = ordered.indexOf(hit)
          if (index < slot) return
          ordered.splice(index, 1)
          ordered.splice(slot++, 0, hit)
        })
        if (opts.repositoryNeighbors === true) self._repositoryNeighbors(ordered, out, deadline)
        if (opts.repositoryHierarchy === true && opts.repositoryNeighbors !== true &&
            out.sources[0].routes.includes("repository-selection")) {
          out.stages.push("repository-hierarchy")
          self._repositoryNeighbors(ordered, out, deadline, true)
        }
        if (opts.repositoryBlocks === true) self._repositoryBlocks(ordered, out, deadline)
        // The signed-off ranking carries the resolved mode, including on
        // five-result replay where the wider pool is no longer materialized.
        var adaptiveVote = opts.repositoryAdaptive === "auto" ? opts.repositoryRanking?.adaptive === true : opts.repositoryAdaptive
        self._repositoryOrder(ordered, out, opts.repositoryRanking, adaptiveVote, opts.repositoryCoverage === true)
      }
      // Explicit chunk limits remain upper bounds, including on vote replay.
      if ((opts.repositoryAdaptive === true || opts.repositoryAdaptive === "auto") && limit > 14) {
        if (out.sources.length === 1 && out.sources[0].routes?.includes("repository-selection") &&
            MiniAWikiRetrievalV2.repositoryAmbiguous(ordered, query) &&
            (opts.repositoryAdaptive === true || MiniAWikiRetrievalV2.repositoryExpansionAddsEvidence(ordered, query))) {
          limit = Math.min(limit, 18)
          out.stages.push("repository-expanded")
        } else {
          limit = 14
        }
      }
      ordered.forEach(function(hit) {
        if (evidence.length >= limit || new Date().getTime() >= deadline || !self._authorised(hit)) return
        var r = hit.record, raw, text, bodyKey = hit.engine.manager._instanceNonce + ":" + r.pageId + ":" + r.revision
        if (!inspectedBodies[bodyKey] && out.budget.used.inspected >= out.budget.limits.maxInspected) { stop.push("inspection-budget"); return }
        if (!inspectedBodies[bodyKey]) { inspectedBodies[bodyKey] = true; out.budget.used.inspected++ }
        try {
          if (!self._graphActive(hit,deadline,out.budget.used) || !hit.engine._active(hit.page, hit.engine._pending(), __, deadline, out.budget.used, __, hit.snapshot)) throw new Error("stale-or-revoked-evidence")
          if (!hit.engine.manager._archiveRoot && ["fs","s3fs","http"].indexOf(hit.engine.manager._backendType) >= 0 && r.textHash && sha1(hit.text) === r.textHash) {
            // The immutable generation validated these stored fields and positions.
            // Current source stat/access was checked above; no full page is needed.
            text = hit.text
            out.budget.used.indexedEvidencePassages = Number(out.budget.used.indexedEvidencePassages || 0) + 1
            hit.engine.manager._auditRetrieval("serving-index-passage", r.passageId, hit.path, true, MiniAWikiRetrievalV2.bytes(text), { operation: "read", protocol: "lucene-stored", totalMillis: 0 })
          } else {
            if (Object.prototype.hasOwnProperty.call(requestBodies, bodyKey)) raw = requestBodies[bodyKey]
            else { raw = hit.engine._body(hit.snapshot, hit.page, deadline, out.budget.used); requestBodies[bodyKey] = raw }
            text = raw.substring(r.charStart, r.charEnd)
          }
        } catch(e) { out.outcome = "partial"; var reason = __miniAErrMsg(e); stop.push(["stale-evidence","source-read-unavailable","request-deadline-exhausted","stale-or-revoked-evidence"].indexOf(reason) >= 0 ? reason : "evidence-read-failure"); return }
        var hash = sha1(text)
        var key = hit.path + ":" + r.pageId + ":" + r.revision + ":" + hash
        if (seenText[key]) return
        var record = { path: hit.path, ref: self.manager._agenticRef(hit.path), wiki: hit.wiki, title: hit.page.title, content: text, selectionComponents: hit.selectionComponents, lineStart: r.startLine, lineEnd: r.endLine, charStart: r.charStart, charEnd: r.charEnd, revision: r.revision, passage: self._reference(hit), origin: "wiki-page", applicability: clone(hit.page.metadata.applicability || {}), validity: isMap(hit.page.metadata.validity) ? clone(hit.page.metadata.validity) : null, nativeScore: hit.nativeScore, rankScore: hit.rankScore, score: hit.rankScore, scoreComponents: hit.scoreComponents, retrievalMethod: hit.retrievalMethod }
        if (hit.graphExplanation) record.graphExplanation = clone(hit.graphExplanation)
        if (hit.graphSupports) record.graphReferences = hit.graphSupports.map(function(s) {return {path:s.path,revision:s.page.revision}})
        var provenance = MiniAWikiRetrievalV2.trustedProvenance(hit.page.metadata)
        if (Object.keys(provenance).length) record.provenance = provenance
        var window = { text: text, charStart: r.charStart, charEnd: r.charEnd, startLine: r.startLine, headingId: r.headingId, sourceBrowser: hit.page.metadata.source_browser }
        if (hit.repositoryBlock) window.block = hit.repositoryBlock
        windows[r.wikiId + ":" + r.passageId] = window
        if (r.structure) record.structure = clone(r.structure)
        clip(record, window, query, text.length)
        var pagePassages
        // Probe just the postings needed for structural support. Enumerating
        // a whole source file for each candidate can exhaust the deadline.
        if (opts.__answerPassages === true || opts.repositorySearch === true) {
          var positions = Object.create(null)
          pagePassages = function(id) {
            if (!positions[id]) positions[id] = hit.engine.lookupPassage(hit.snapshot, id)
            return positions[id]
          }
        } else {
          pagePassages = {}
          hit.page.passageIds.forEach(function(id) { pagePassages[id] = hit.engine.lookupPassage(hit.snapshot, id) })
        }
        var requiredContexts = MiniAWikiRetrievalV2.supportRanges(hit.page, pagePassages, r, record.charStart, out.budget.used)
        if (requiredContexts.length) record.supportingContext = []
        requiredContexts.forEach(function(contextRange) {
          var supportStart = record.supportingContext.length, contextPosition = contextRange.charStart
          var contextKey = bodyKey + ":" + hit.path + ":" + contextRange.charStart + ":" + contextRange.charEnd
          if (Object.prototype.hasOwnProperty.call(requestContexts,contextKey)) {
            record.supportingContext=record.supportingContext.concat(clone(requestContexts[contextKey])); contextPosition=contextRange.charEnd
            out.budget.used.structuralContextCacheHits=Number(out.budget.used.structuralContextCacheHits||0)+1
            hit.engine.manager._auditRetrieval("request-context-cache",r.passageId,hit.path,true,0)
          } else {
          // Direct page posting, followed by bounded exact index lookups. No full
          // page body or unrelated corpus passage enumeration is needed.
          var contextPosting = MiniAWikiRetrievalV2.passageAt(hit.page, pagePassages, contextPosition, out.budget.used)
          hit.page.passageIds.slice(contextPosting, contextPosting + 8).some(function(id) {
            var context = MiniAWikiRetrievalV2.passageRecord(pagePassages, id)
            out.budget.used.structuralContextLookupProbes = (Number(out.budget.used.structuralContextLookupProbes) || 0) + 1
            if (!context || context.charEnd <= contextPosition || context.charStart >= contextRange.charEnd) return false
            if (context.charStart > contextPosition || Date.now() >= deadline || out.budget.used.queries >= out.budget.limits.maxQueries || out.budget.used.candidates >= out.budget.limits.maxCandidates || record.supportingContext.length >= 8) return true
            out.budget.used.queries++; out.budget.used.candidates++; out.budget.used.materializedPassages++
            try {
              var L = Packages.org.apache.lucene, foundContext = hit.snapshot.searcher.search(new L.search.TermQuery(new L.index.Term("id", id)), 1)
              if (foundContext.scoreDocs.length !== 1) return true
              var contextDoc = hit.engine.manager._luceneStoredDoc(hit.snapshot.searcher,foundContext.scoreDocs[0].doc), contextText = String(contextDoc.get("text") || "")
              if (sha1(contextText) !== context.textHash) return true
              var end = Math.min(context.charEnd,contextRange.charEnd), selectedText = contextText.substring(contextPosition-context.charStart,end-context.charStart)
              var selectedLine = context.startLine + (contextText.substring(0,contextPosition-context.charStart).match(/\n/g)||[]).length
              var contextRecord = { path: hit.path, ref: record.ref, wiki: hit.wiki, revision: r.revision, origin: "wiki-page", role: contextRange.kind, content: selectedText, charStart: contextPosition, charEnd: end, lineStart: selectedLine, lineEnd: selectedLine + (selectedText.replace(/\n$/,"").match(/\n/g)||[]).length, passage: self._reference({wiki:hit.wiki,snapshot:hit.snapshot,path:hit.path,record:context}) }
              if (contextRange.kinds && contextRange.kinds.length > 1) contextRecord.roles = contextRange.kinds.slice()
              clip(contextRecord,{text:selectedText,charStart:contextPosition,charEnd:end,startLine:selectedLine,headingId:context.headingId},"",selectedText.length)
              record.supportingContext.push(contextRecord); contextPosition=end
              out.budget.used.structuralContextPassages=Number(out.budget.used.structuralContextPassages||0)+1
              hit.engine.manager._auditRetrieval("serving-index-context",id,hit.path,true,MiniAWikiRetrievalV2.bytes(selectedText))
            } catch(contextFailure) { return true }
            return contextPosition >= contextRange.charEnd
          })
          if (contextPosition >= contextRange.charEnd) requestContexts[contextKey]=clone(record.supportingContext.slice(supportStart))
          }
          if (contextPosition < contextRange.charEnd) {
            // Partial headers can mislabel columns. Return an explicit omission
            // instead of presenting an incomplete header as sufficient context.
            record.supportingContext = record.supportingContext.slice(0,supportStart); record.contextOmitted = "structural-context-budget-or-unavailable"
            stop.push(record.contextOmitted)
          }
        })
        // Earlier selected records are retained before later ones during final
        // packing. Reuse only their exact support ranges; different wiki aliases,
        // revisions and provenance remain distinct. Charge the reference wrapper.
        if (record.supportingContext) record.supportingContext = record.supportingContext.filter(function(context) {
          var supportKey = record.wiki + ":" + record.path + ":" + context.revision + ":" + context.charStart + ":" + context.charEnd
          if (!selectedSupport[supportKey]) return true
          if (!record.contextReferences) record.contextReferences = []
          record.contextReferences.push(clone(selectedSupport[supportKey]))
          out.budget.used.structuralSupportDuplicatesAvoided = Number(out.budget.used.structuralSupportDuplicatesAvoided || 0) + 1
          return false
        })
        var remainingBytes = out.budget.limits.maxBytes - bytes, remainingChars = Math.floor((tokenLimit - tokens) * 4)
        var originalText = text
        // Count JSON wrappers/citations too. Keep at least a progressing fragment.
        while ((MiniAWikiRetrievalV2.bytes(stringify(record, __, "")) > remainingBytes || stringify(record, __, "").length > remainingChars) && record.content.length) {
          var reduce = Math.max(1, Math.ceil(record.content.length / 8))
          clip(record, window, query, record.content.length - reduce)
          if (!record.content && record.supportingContext && record.supportingContext.length) {
            record.supportingContext = []; record.contextOmitted = "structural-context-output-budget"
            out.outcome = "partial"
            stop.push(record.contextOmitted); clip(record,window,query,text.length)
          }
        }
        if (!record.content) { stop.push("output-budget"); return }
        var cost = MiniAWikiRetrievalV2.bytes(stringify(record, __, "")), tokenCost = Math.ceil(stringify(record, __, "").length / 4)
        bytes += cost; tokens += tokenCost; seenText[key] = true; evidence.push(record)
        if (record.citation && citations.indexOf(record.citation) < 0) citations.push(record.citation)
        ;(record.supportingContext || []).forEach(function(context) {
          selectedSupport[record.wiki + ":" + record.path + ":" + context.revision + ":" + context.charStart + ":" + context.charEnd] = context.passage
          if (context.citation && citations.indexOf(context.citation) < 0) citations.push(context.citation)
        })
        if (record.content !== originalText) stop.push("output-budget")
      })
    })
    out.evidence = evidence; out.citations = citations; out.estimatedTokens = tokens; out.tokenEstimator = "utf16-characters-divided-by-four-ceiling"; out.budget.used.bytes = bytes; out.budget.used.estimatedTokens = tokens; out.budget.limits.tokens = tokenLimit
    out.stopReasons = out.stopReasons.concat(stop).filter(function(s,i,a) { return a.indexOf(s) === i }); out.truncated = out.outcome === "partial" || stop.length > 0 || evidence.length < candidates.length
    if (stop.indexOf("structural-context-budget-or-unavailable")>=0) out.outcome="partial"
    if (out.truncated && (out.outcome === "zero" || !evidence.length)) out.outcome = "partial"
    return measure("envelopePacking", function() { return self._packEvidence(out, windows, query, tokenLimit, clip) })
  }, present, true)
}

MiniAWikiRetrievalV2.prototype._packEvidence = function(out, windows, query, tokenLimit, clip) {
  var evidence = out.evidence
  // Final accounting includes the entire envelope, not just passage records.
  var serialized = stringify(out, __, ""), cap = out.budget.limits.maxBytes
  if (MiniAWikiRetrievalV2.bytes(serialized) > cap || Math.ceil(serialized.length / 4) > tokenLimit) {
    // Diagnostics are optional; do not discard the only useful quote merely
    // to retain timing fields. The private request record still has them.
    if (evidence.length) { delete out.timings; out.timingsOmitted = "output-budget" }
    this._omitAnalysisDiagnostics(out)
    serialized = stringify(out, __, "")
  }
  while ((MiniAWikiRetrievalV2.bytes(serialized) > cap || Math.ceil(serialized.length / 4) > tokenLimit) && evidence.length) {
    var last = evidence[evidence.length - 1], decrease = Math.max(1, Math.ceil(last.content.length / 4))
    clip(last, windows[last.passage.wikiId + ":" + last.passage.passageId], query, last.content.length - decrease)
    if (!last.content && last.supportingContext && last.supportingContext.length) {
      last.supportingContext=[]; last.contextOmitted="structural-context-output-budget"
      out.outcome = "partial"
      if (out.stopReasons.indexOf(last.contextOmitted)<0)out.stopReasons.push(last.contextOmitted)
      var retainedWindow=windows[last.passage.wikiId+":"+last.passage.passageId]
      clip(last,retainedWindow,query,retainedWindow.text.length)
    }
    if (!last.content) evidence.pop()
    var retainedCitations=[]
    evidence.forEach(function(e) { if(e.citation)retainedCitations.push(e.citation); (e.supportingContext||[]).forEach(function(context){if(context.citation)retainedCitations.push(context.citation)}) })
    out.citations = retainedCitations.filter(function(c,i,a) { return a.indexOf(c) === i })
    out.truncated = true
    if (out.stopReasons.indexOf("output-budget") < 0) out.stopReasons.push("output-budget")
    if (!evidence.length) out.outcome = "partial"
    serialized = stringify(out, __, "")
  }
  if (MiniAWikiRetrievalV2.bytes(serialized) > cap || Math.ceil(serialized.length / 4) > tokenLimit) return { ok: false, error: "output-budget-too-small", minimumEnvelopeBytes: MiniAWikiRetrievalV2.bytes(serialized) }
  // Deduplicate only after output clipping/removal: references must always
  // point to support text that actually survives in this response.
  var retainedSupport={}
  evidence.forEach(function(record) {
    if (!record.supportingContext) return
    record.supportingContext=record.supportingContext.filter(function(context) {
      var identity=record.wiki+":"+record.path+":"+context.revision+":"+context.charStart+":"+context.charEnd
      if (retainedSupport[identity]) {
        if (!record.contextReferences) record.contextReferences=[]
        record.contextReferences.push(clone(retainedSupport[identity])); return false
      }
      retainedSupport[identity]=context.passage; return true
    })
  })
  for (var account = 0; account < 4; account++) {
    out.budget.used.bytes = MiniAWikiRetrievalV2.bytes(stringify(out, __, ""))
    out.estimatedTokens = Math.ceil(stringify(out, __, "").length / 4); out.budget.used.estimatedTokens = out.estimatedTokens
  }
  if (MiniAWikiRetrievalV2.bytes(stringify(out, __, "")) > cap || Math.ceil(stringify(out, __, "").length / 4) > tokenLimit) return { ok: false, error: "output-budget-too-small" }
  return out
}
MiniAWikiRetrievalV2.prototype.assemble = function(query, options) {
  var self = this
  return this.retrieve(query, options, function(out, measure) {
    if (!out.ok) return out
    return measure("contextPresentation", function() { return self._presentContext(out) })
  })
}
MiniAWikiRetrievalV2.prototype._presentContext = function(out) {
  var query = out.query
  var context = { query: query, chunks: out.evidence.map(function(e) { var c = merge(e, { text: e.content, estimatedTokens: Math.ceil(e.content.length / 4) }); delete c.content; return c }), estimatedTokens: out.estimatedTokens, budget: out.budget.limits.tokens, requestBudget: out.budget, effectiveMode: out.effectiveMode, outcome: out.outcome, citations: out.citations, generations: out.generations, sources: out.sources, stages: out.stages, timings: out.timings, stopReasons: out.stopReasons, truncated: out.truncated, tokenEstimator: out.tokenEstimator }
  if (out.timingsOmitted) context.timingsOmitted = out.timingsOmitted
  for (var i = 0; i < 4; i++) { context.requestBudget.used.bytes = MiniAWikiRetrievalV2.bytes(stringify(context, __, "")); context.estimatedTokens = Math.ceil(stringify(context, __, "").length / 4); context.requestBudget.used.estimatedTokens = context.estimatedTokens }
  var serialized = stringify(context, __, "")
  if (MiniAWikiRetrievalV2.bytes(serialized) > out.budget.limits.maxBytes || Math.ceil(serialized.length / 4) > context.budget) return { ok: false, error: "context-presentation-budget" }
  return context
}
MiniAWikiRetrievalV2.prototype._validatePageMetadata = function(snapshot, page) {
  var self = this, key = "page-metadata:" + snapshot.dir + ":" + page.path
  if (this._guard(function() { return !!self.cache[key] && self.cache[key].page === page })) return
  if (!isMap(page) || page.path !== self.manager._normalizeRetrievalPath(page.path) || page.locator !== "blocks/" + page.revision + ".md" || !isArray(page.outline) || !isArray(page.links)) throw new Error("invalid-page-record")
  // Metadata comes from the selected immutable block even for bundle/remote
  // readers. Source permission/activity is checked by open before and after;
  // opening an outline does not fetch a candidate source Markdown body.
  var raw, started = Number(java.lang.System.nanoTime()), bytes = 0, verified = false
  try {
    var block = this.lookupBlockReference(snapshot,page.locator)
    raw = this._readVerifiedBlock(this._blockFile(snapshot.dir,snapshot.manifest,page.locator,block),block)
    bytes = MiniAWikiRetrievalV2.bytes(raw); verified = true
    this.metrics.validationBlockReads++; this.metrics.validationBlockBytes += bytes
  } finally {
    this.manager._auditRetrieval("serving-block",page.locator,page.path,verified,bytes,{operation:"read",protocol:"file",totalMillis:Math.max(0,(Number(java.lang.System.nanoTime())-started)/1000000)})
  }
  var positions = MiniAWikiRetrievalV2.positions(raw)
  if (sha1(raw) !== page.revision || raw.length !== page.charLength || positions.lines.length !== page.linesTotal) throw new Error("page-revision-binding-failure")
  var parsed = MiniAWikiRetrievalV2.parse(page.path,raw,snapshot.manifest.passageChars,true,positions)
  var metadata = af.fromJson(stringify(self.manager.parseFrontmatter(raw).meta,__,""))
  MiniAWikiRetrievalV2.validatePageMetadata(page.path, parsed, metadata, page)
  this._guard(function() { self._cachePut(key,{page:page},MiniAWikiRetrievalV2.bytes(key + stringify(page,__,""))) })
}
MiniAWikiRetrievalV2.prototype.open = function(path, options) {
  var snapshot, self = this, deadline = options && options.__deadline
  try {
    snapshot = this.acquire(deadline); var page = this.lookupPage(snapshot,path)
    if (!page) return { path: path, error: "page-not-found" }
    if (page.path !== path) throw new Error("invalid-page-record")
    if (!this._active(page, this._pending(), __, deadline, __, __, snapshot)) return { path: path, error: "stale-evidence", restart: true }
    this._validatePageMetadata(snapshot,page)
    if (!this._active(page, this._pending(), __, deadline, __, __, snapshot)) return { path: path, error: "stale-evidence", restart: true }
    var limit = Math.min(100, Math.max(1, Number(options && options.maxHeadings) || 40))
    return { path: path, ref: this.manager._agenticRef(path), title: page.title, description: page.description, revision: page.revision, generation: snapshot.generation, frontmatter: clone(page.metadata), headings: clone(page.outline.slice(0, limit)), headingsTruncated: page.outline.length > limit, links: page.links.map(function(l) { return l.resolved }), size: page.stamp.size }
  } catch(e) { return { path: path, error: __miniAErrMsg(e), bindingFailure: e.bindingFailure } }
  finally { if (snapshot) this.release(snapshot) }
}
MiniAWikiRetrievalV2.prototype.backlinks = function(path, options) {
  var snapshot, deadline = options && options.__deadline
  try {
    snapshot = this.acquire(deadline); var pending = this._pending(), self = this
    var root = ["fs", "s3fs"].indexOf(this.manager._backendType) >= 0 && !this.manager._archiveRoot ? String(new java.io.File(this.manager._backend.root).getCanonicalPath()) : __
    var links = this.lookupBacklinks(snapshot,path).filter(function(link) {
      if (!isMap(link.stamp) || !isString(link.path) || !isArray(link.links)) throw new Error("reindex-required")
      return self._active({path:link.path,stamp:link.stamp},pending,__,deadline,__,root,snapshot)
    })
    return { target: path, count: links.length, backlinks: links.map(function(link) { return {path:link.path,title:link.title,links:clone(link.links)} }), generation: snapshot.generation }
  } catch(e) { return { target: path, error: __miniAErrMsg(e), backlinks: [], count: 0 } }
  finally { if (snapshot) this.release(snapshot) }
}
MiniAWikiRetrievalV2.prototype.maintenance = function(options) {
  var limit = Math.min(100, Math.max(1, Number(options && options.limit) || 25)), snapshot, findings = [], self = this, inspectedPages = 0, inspectedPassages = 0, exhausted = false
  try {
    snapshot = this.acquire()
    if (options && isDef(options.paths) && !isArray(options.paths)) throw new Error("invalid-maintenance-paths")
    if (options && isArray(options.paths) && options.paths.length > 100) exhausted = true
    var paths = options && isArray(options.paths) ? options.paths.slice(0, 100).map(function(path) { return self.manager._normalizeRetrievalPath(path) }) : Object.keys(snapshot.catalog.pages)
    var visited = {}
    paths.some(function(path) {
      if (visited[path] || !snapshot.catalog.pages[path]) return false
      visited[path] = true
      if (++inspectedPages > limit * 8) { exhausted = true; return true }
      var page = snapshot.catalog.pages[path]
      if (!page.outline.length) findings.push({ path: path, kind: "missing-heading", action: "propose", revision: page.revision })
      page.passageIds.some(function(id) { if (inspectedPassages >= limit * 16) { exhausted = true; return true }; inspectedPassages++; var p = snapshot.catalog.passages[id]; if (p.kind === "fragment" && findings.length < limit) findings.push({ path: path, kind: "oversized-structure", action: "propose", passageId: id, revision: p.revision }) })
      page.links.forEach(function(link) { if (/\.md$/.test(link.resolved) && !String(link.resolved).startsWith("@") && !snapshot.catalog.pages[link.resolved] && !self.manager._backend.exists(link.resolved) && findings.length < limit) findings.push({ path: path, kind: "broken-link", target: link.resolved, action: "propose", revision: page.revision }) })
      return exhausted || findings.length >= limit
    })
    var derivativeReport = isFunction(self.manager.knowledgeDerivativeCandidates) ? self.manager.knowledgeDerivativeCandidates({ limit: limit, paths: options && options.paths }, snapshot) : { ok: false, error: "knowledge-extension-unavailable", candidates: [] }
    var telemetry = self.telemetry
    if (!telemetry && toBoolean(self.manager._config.wikitelemetry) === true) { try { telemetry = af.fromJson(io.readFileString(self.manager._getIndexRoot() + "/.mini-a-wiki-state/telemetry.json")) } catch(ignoreTelemetry) {} }
    var weaknesses = []
    if (!(options && isDef(options.paths)) && isMap(telemetry) && self.config.telemetrySampleQueries === true && Date.now() - new Date(telemetry.started || telemetry.updated).getTime() <= self.config.telemetryRetentionDays * 86400000) {
      ;(isArray(telemetry.query_samples) ? telemetry.query_samples : []).slice(0,64).forEach(function(sample) { if (weaknesses.length < limit && isMap(sample) && Number(sample.count) >= 2) weaknesses.push({ kind: "repeated-zero-result-query", query: String(sample.query).substring(0,256), count: Number(sample.count), action: "review-aliases-or-coverage", resolution: "not-automated" }) })
    }
    var conflicts = self.manager.knowledgeConflictCandidates({ limit: limit, paths: options && options.paths }, snapshot)
    return { ok: true, mode: "report", knowledgeWeaknesses: weaknesses, conflicts: conflicts, derivatives: derivativeReport, modelCalls: 0, writes: 0, generation: snapshot.generation, candidates: findings.slice(0, limit), bounded: exhausted || findings.length >= limit, inspectedPages: inspectedPages, inspectedPassages: inspectedPassages }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), modelCalls: 0, writes: 0 } }
  finally { if (snapshot) this.release(snapshot) }
}
// Caller holds the bounded engine guard. Query and cursor telemetry share the
// same retention window, without treating a cursor restart as another search.
MiniAWikiRetrievalV2.prototype._prepareTelemetry = function(now) {
  var self = this
  if (!self.telemetry) {
    try { self.telemetry = af.fromJson(io.readFileString(self.manager._getIndexRoot() + "/.mini-a-wiki-state/telemetry.json")) } catch(ignore) {}
    if (!isMap(self.telemetry) || self.telemetry.version !== 1 || !self.telemetry.updated) self.telemetry = { version: 1, searches: 0, zero_results: 0, partial_results: 0, results: 0, total_millis: 0 }
  }
  var started = new Date(self.telemetry.started || self.telemetry.updated).getTime()
  if (!isFinite(started) || now - started > self.config.telemetryRetentionDays * 86400000) self.telemetry = { version: 1, started: new Date(now).toISOString(), searches: 0, zero_results: 0, partial_results: 0, results: 0, total_millis: 0 }
  if (!self.telemetry.started) self.telemetry.started = new Date(started).toISOString()
  if (self.config.telemetrySampleQueries !== true) delete self.telemetry.query_samples
}
MiniAWikiRetrievalV2.prototype._incrementTelemetryEvent = function(event) {
  if (["stale_reference_restarts", "revision_mismatch_requests", "generation_mismatch_requests", "evidence_rejected_requests"].indexOf(event) < 0) return
  if (!isMap(this.telemetry.events)) this.telemetry.events = {}
  this.telemetry.events[event] = (Number(this.telemetry.events[event]) || 0) + 1
  return true
}
MiniAWikiRetrievalV2.prototype._recordEvent = function(event) {
  if (toBoolean(this.manager._config.wikitelemetry) !== true || this.manager._access !== "rw") return
  var self = this
  try { this._guard(function() {
    var now = Date.now(); self._prepareTelemetry(now)
    if (!self._incrementTelemetryEvent(event)) return
    self.telemetry.updated = new Date(now).toISOString(); self.telemetryPending = (self.telemetryPending || 0) + 1
    if (self.telemetryPending >= self.config.telemetryFlushQueries) self._flushTelemetry()
  }) } catch(e) { try { self.manager._logFn("warn", "[wiki] event telemetry unavailable") } catch(ignoreLog) {} }
}
MiniAWikiRetrievalV2.prototype._recordRestrictedTelemetry = function(operation, outcome, millis, outputBytes) {
  if (toBoolean(this.manager._config.wikitelemetry) !== true || ["search","read"].indexOf(operation) < 0 || ["success","zero","incomplete","rejected","quota","invalid_reference","unavailable","error"].indexOf(outcome) < 0) return
  var self = this
  try { this._guard(function() {
    var now = Date.now(); self._prepareTelemetry(now)
    if (!isMap(self.telemetry.restricted)) self.telemetry.restricted = {}
    var key = operation + "_" + outcome
    self.telemetry.restricted[key] = (Number(self.telemetry.restricted[key]) || 0) + 1
    self.telemetry.restricted.total_millis = (Number(self.telemetry.restricted.total_millis) || 0) + (isFinite(millis) && millis >= 0 ? millis : 0)
    self.telemetry.restricted.output_bytes = (Number(self.telemetry.restricted.output_bytes) || 0) + (isFinite(outputBytes) && outputBytes >= 0 ? outputBytes : 0)
    self.telemetry.updated = new Date(now).toISOString()
    if (self.manager._access === "rw") {
      self.telemetryPending = (self.telemetryPending || 0) + 1
      if (self.telemetryPending >= self.config.telemetryFlushQueries) self._flushTelemetry()
    }
  }) } catch(ignoreTelemetry) {}
}
MiniAWikiRetrievalV2.prototype._recordTelemetry = function(result, count, millis, requestRecord) {
  if (toBoolean(this.manager._config.wikitelemetry) !== true || this.manager._access !== "rw") return
  var self = this
  try { this._guard(function() {
    var now = Date.now(); self._prepareTelemetry(now)
    if (self.config.telemetrySampleQueries === true && result.outcome === "zero" && isString(result.query)) {
      var samples = isArray(self.telemetry.query_samples) ? self.telemetry.query_samples : [], text = result.query.substring(0, 256), matched = false
      samples.forEach(function(sample) { if (sample.query === text) { sample.count++; sample.at = now; matched = true } })
      if (!matched) { if (samples.length >= 64) samples.shift(); samples.push({ query: text, count: 1, at: now }) }
      self.telemetry.query_samples = samples
    }
    self.telemetry.searches = (Number(self.telemetry.searches) || 0) + 1; self.telemetry.results = (Number(self.telemetry.results) || 0) + count; self.telemetry.total_millis = (Number(self.telemetry.total_millis) || 0) + millis
    var selected = isArray(result.evidence) ? result.evidence.length : isArray(result.results) ? result.results.length : isArray(result.chunks) ? result.chunks.length : 0
    self.telemetry.selected_records = (Number(self.telemetry.selected_records) || 0) + selected
    var accounting=isMap(requestRecord)?requestRecord:result, requestUsed=accounting.budget&&accounting.budget.used
    var reasons = isArray(accounting.stopReasons) ? accounting.stopReasons : [], sources = isArray(accounting.sources) ? accounting.sources : []
    if (reasons.indexOf("stale-evidence") >= 0) self._incrementTelemetryEvent("revision_mismatch_requests")
    if (reasons.indexOf("stale-or-revoked-evidence") >= 0 || sources.some(function(source) { return source.reason === "stale-or-pending-evidence" })) self._incrementTelemetryEvent("evidence_rejected_requests")
    if (sources.some(function(source) { return /^(generation-(index-(text-mismatch|count-mismatch)|evidence-probe-failed|record-missing)|passage-revision-binding-failure|page-revision-binding-failure)$/.test(String(source.reason || "")) })) self._incrementTelemetryEvent("generation_mismatch_requests")
    if(isMap(requestUsed)) {
      if(!isMap(self.telemetry.request_work))self.telemetry.request_work={}
      ;["queries","candidates","inspected","materializedPassages","indexedEvidencePassages","structuralContextPassages","structuralContextCacheHits","structuralContextLookupProbes","graphExpansion","graphEdges","backendReadCalls","backendExistsCalls","backendReadBytes","backendReadMillis","backendExistsMillis","backendFailures"].forEach(function(key){
        var amount=Number(requestUsed[key])
        if(isFinite(amount)&&amount>=0)self.telemetry.request_work[key]=(Number(self.telemetry.request_work[key])||0)+amount
      })
    }
    self.telemetry.output_bytes = (Number(self.telemetry.output_bytes) || 0) + MiniAWikiRetrievalV2.bytes(stringify(result, __, ""))
    if (isFinite(Number(result.estimatedTokens))) {
      self.telemetry.estimated_tokens = (Number(self.telemetry.estimated_tokens) || 0) + Number(result.estimatedTokens)
      self.telemetry.token_estimator = "utf16-characters-divided-by-four-ceiling"
    }
    if (!isMap(self.telemetry.stage_counts)) self.telemetry.stage_counts = {}
    if (!isMap(self.telemetry.stage_millis)) self.telemetry.stage_millis = {}
    if (isMap(accounting.timings) && isMap(accounting.timings.measured)) ["validation", "pin", "search", "rank", "candidateOrdering", "evidenceSelection", "citationDecoration", "envelopePacking", "contextPresentation"].forEach(function(stage) {
      var duration = Number(accounting.timings.measured[stage])
      if (isFinite(duration) && duration >= 0) self.telemetry.stage_millis[stage] = (Number(self.telemetry.stage_millis[stage]) || 0) + duration
    })
    if (accounting.envelopePackingExecuted === true) self.telemetry.stage_counts.envelopePacking = (Number(self.telemetry.stage_counts.envelopePacking) || 0) + 1
    if (accounting.contextPresentationExecuted === true) self.telemetry.stage_counts.contextPresentation = (Number(self.telemetry.stage_counts.contextPresentation) || 0) + 1
    ;["validate", "pin", "search", "rank", "deduplicate", "select", "cite"].forEach(function(stage) {
      if (isArray(accounting.stages) && accounting.stages.indexOf(stage) >= 0) self.telemetry.stage_counts[stage] = (Number(self.telemetry.stage_counts[stage]) || 0) + 1
    })
    if (result.outcome === "zero") self.telemetry.zero_results++
    if (result.ok === false || result.outcome === "partial") self.telemetry.partial_results = (Number(self.telemetry.partial_results) || 0) + 1
    self.telemetry.updated = new Date().toISOString(); self.telemetryPending = (self.telemetryPending || 0) + 1
    if (self.telemetryPending >= self.config.telemetryFlushQueries) self._flushTelemetry()
  }) } catch(e) { try { this.manager._logFn("warn", "[wiki] retrieval telemetry unavailable") } catch(ignoreLog) {} }
}
MiniAWikiRetrievalV2.prototype._flushTelemetry = function() {
  if (!this.telemetryPending) return
  try {
    var dir = this.manager._getIndexRoot() + "/.mini-a-wiki-state"; io.mkdir(dir)
    this.telemetry.reader_opens = this.metrics.readerOpens; this.telemetry.body_reads = this.metrics.bodyReads; this.telemetry.bytes_read = this.metrics.bytesRead; this.telemetry.cache_hits = this.metrics.cacheHits; this.telemetry.cache_misses = this.metrics.cacheMisses
    this._atomic(dir + "/telemetry.json", this.telemetry); this.telemetryPending = 0
  } catch(e) { try { this.manager._logFn("warn", "[wiki] retrieval telemetry not persisted") } catch(ignoreLog) {} }
}
// Export materializes each selected closure as an independent schema-3 base.
// The resulting archive never depends on an ancestor generation or .blocks.
MiniAWikiRetrievalV2.prototype._bundleBase = function(manifest, catalog) {
  if (!manifest || manifest.schema !== 3 || !catalog) throw new Error("bundle-schema3-required")
  var self = this, maps = ["pages","passages","reverseLinks","moveReverse","blockRefs"], shards = {}, texts = {}, bundleCatalog = clone(catalog)
  Object.keys(bundleCatalog.blockRefs || {}).forEach(function(locator) { bundleCatalog.blockRefs[locator].storage = "generation";bundleCatalog.blockRefs[locator].ownerGeneration=manifest.generation })
  maps.forEach(function(name) {
    var grouped = {}; shards[name] = {}
    Object.keys(bundleCatalog[name] || {}).forEach(function(key) { var shard = self._catalogueShard(key); if (!grouped[shard]) grouped[shard] = {}; grouped[shard][key] = bundleCatalog[name][key] })
    Object.keys(grouped).sort().forEach(function(shard) {
      var path = "catalogue/" + name + "/" + shard + ".json", text = stringify({ schema:1, map:name, shard:shard, upsert:grouped[shard], tombstones:[] },__,"")
      texts[path] = text; shards[name][shard] = { path:path, bytes:MiniAWikiRetrievalV2.bytes(text), checksum:MiniAWikiRetrievalV2.digestText(text) }
    })
  })
  var base = clone(manifest)
  base.files = manifest.files.filter(function(file) { return /^index\//.test(file.path) }).map(function(file) { return clone(file) })
  maps.forEach(function(name) { Object.keys(shards[name]).forEach(function(shard) { base.files.push(clone(shards[name][shard])) }) })
  Object.keys(bundleCatalog.blockRefs || {}).sort().forEach(function(locator) { var record = bundleCatalog.blockRefs[locator]; base.files.push({path:locator,bytes:record.bytes,checksum:record.checksum}) })
  base.files.sort(function(a,b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0 })
  base.catalogue = { schema:3, transactionFormat:"routed-delta-v1", base:true, wikiId:bundleCatalog.wikiId, shards:shards, depth:0, stats:{pageCount:Object.keys(bundleCatalog.pages || {}).length,passageCount:Object.keys(bundleCatalog.passages || {}).length} }
  delete base.catalogue.parent; base.merkleFormat = "canonical-json-v1"; base.merkle = MiniAWikiRetrievalV2.manifestMerkle(base)
  return { manifest:base, texts:texts }
}
MiniAWikiRetrievalV2.prototype.exportBundle = function(destination, options) {
  var includeGraph = isMap(options) && options.includeGraph === true, graphIncluded = false
  var snapshot, zip, output, temporary = String(destination) + ".tmp-" + java.util.UUID.randomUUID(), self = this, exportStage = "current"
  try {
    if (this.manager._knowledgeJournalPending && this.manager._knowledgeJournalPending()) throw new Error("ingest-pending")
    if (!isString(destination) || !destination.trim().length || destination.length > 4096) throw new Error("invalid-bundle-destination")
    snapshot = this.acquire(__, false, { currentOnly: true })
    this._validate(snapshot.dir, snapshot.manifest)
    var target = new java.io.File(destination).getCanonicalFile()
    if (target.exists() && !target.isFile()) throw new Error("invalid-bundle-destination")
    output = new java.io.FileOutputStream(temporary); zip = new java.util.zip.ZipOutputStream(output)
    var prefix = ".mini-a-wiki-serving/", buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 65536), activeBundle = this._bundleBase(snapshot.manifest, snapshot.catalog), expectedFiles = {}
    var pointer = stringify({ schema: 1, generation: snapshot.generation, checksum: MiniAWikiRetrievalV2.digestText(stringify(activeBundle.manifest, __, "")) }, __, "")
    expectedFiles[prefix + "current.json"] = MiniAWikiRetrievalV2.digestText(pointer)
    zip.putNextEntry(new java.util.zip.ZipEntry(prefix + "current.json")); zip.write(new java.lang.String(pointer).getBytes("UTF-8")); zip.closeEntry()
    var generations = [{ generation: snapshot.generation, dir: snapshot.dir, manifest: snapshot.manifest, bundle:activeBundle }], previousPath = this.root + "/previous.json"
    // A published bundle must retain the same bounded read-recovery contract as
    // its local source. Validate the predecessor before exposing it remotely.
    if (io.fileExists(previousPath)) {
      exportStage = "predecessor"
      if (java.nio.file.Files.isSymbolicLink(new java.io.File(previousPath).toPath())) throw new Error("unsafe-generation-pointer")
      var previousPointer
      try { previousPointer = af.fromJson(io.readFileString(previousPath)) } catch(previousParseError) { throw new Error("invalid-generation-pointer") }
      if (!previousPointer || previousPointer.schema !== 1 || !/^[a-f0-9-]{36}$/.test(previousPointer.generation)) throw new Error("invalid-generation-pointer")
      if (previousPointer.generation !== snapshot.generation) {
        var previousDir = this.root + "/" + previousPointer.generation, previousManifestPath = previousDir + "/manifest.json"
        if (java.nio.file.Files.isSymbolicLink(new java.io.File(previousDir).toPath()) || java.nio.file.Files.isSymbolicLink(new java.io.File(previousManifestPath).toPath()) || String(new java.io.File(previousDir).getCanonicalPath()).indexOf(String(new java.io.File(this.root).getCanonicalPath()) + "/") !== 0) throw new Error("unsafe-generation-path")
        if (!io.fileExists(previousManifestPath) || MiniAWikiRetrievalV2.digest(previousManifestPath) !== previousPointer.checksum) throw new Error("generation-integrity-failure")
        var previousManifest = af.fromJson(io.readFileString(previousManifestPath))
        this._validate(previousDir, previousManifest)
        var previousCatalog = this._resolveCatalogue(previousDir, previousManifest)
        var previousBundle = this._bundleBase(previousManifest, previousCatalog)
        generations.push({ generation: previousPointer.generation, dir: previousDir, manifest: previousManifest, bundle:previousBundle })
        previousPointer.checksum = MiniAWikiRetrievalV2.digestText(stringify(previousBundle.manifest, __, ""))
        expectedFiles[prefix + "previous.json"] = MiniAWikiRetrievalV2.digestText(stringify(previousPointer, __, ""))
        zip.putNextEntry(new java.util.zip.ZipEntry(prefix + "previous.json")); zip.write(new java.lang.String(stringify(previousPointer, __, "")).getBytes("UTF-8")); zip.closeEntry()
      }
    }
    exportStage = "archive"
    var fileCount = 1
    generations.forEach(function(generation) {
      var records = generation.bundle.manifest.files
      expectedFiles[prefix + generation.generation + "/manifest.json"] = MiniAWikiRetrievalV2.digestText(stringify(generation.bundle.manifest, __, ""))
      zip.putNextEntry(new java.util.zip.ZipEntry(prefix + generation.generation + "/manifest.json")); zip.write(new java.lang.String(stringify(generation.bundle.manifest, __, "")).getBytes("UTF-8")); zip.closeEntry(); fileCount++
      records.forEach(function(record) {
        expectedFiles[prefix + generation.generation + "/" + record.path] = record.checksum
        if (generation.bundle.texts[record.path]) { zip.putNextEntry(new java.util.zip.ZipEntry(prefix + generation.generation + "/" + record.path)); zip.write(new java.lang.String(generation.bundle.texts[record.path]).getBytes("UTF-8")); zip.closeEntry(); fileCount++; return }
        var path = /^blocks\//.test(record.path) ? self._blockFile(generation.dir, generation.manifest, record.path) : self._path(generation.dir, record.path)
        zip.putNextEntry(new java.util.zip.ZipEntry(prefix + generation.generation + "/" + record.path))
        var stream = new java.io.FileInputStream(path), n
        try { while ((n = stream.read(buffer)) !== -1) zip.write(buffer, 0, n) } finally { stream.close() }
        zip.closeEntry(); fileCount++
      })
    })
    if (includeGraph) {
      var graphFile = this.manager._getIndexRoot() + "/.mini-a-wiki-graph/graph.json"
      if (io.fileExists(graphFile)) {
        if (java.nio.file.Files.isSymbolicLink(new java.io.File(graphFile).toPath())) throw new Error("unsafe-graph-file")
        var graphText = io.readFileString(graphFile)
        if (!isMap(af.fromJson(graphText))) throw new Error("invalid-graph")
        expectedFiles[".mini-a-wiki-graph/graph.json"] = MiniAWikiRetrievalV2.digestText(graphText)
        zip.putNextEntry(new java.util.zip.ZipEntry(".mini-a-wiki-graph/graph.json")); zip.write(new java.lang.String(graphText).getBytes("UTF-8")); zip.closeEntry(); fileCount++; graphIncluded = true
      }
    }
    zip.close(); zip = null; output = null
    var preflight = this._verifyBundleFile(temporary, expectedFiles)
    if (!preflight.ok) return preflight
    java.nio.file.Files.move(new java.io.File(temporary).toPath(), target.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    return { ok: true, generation: snapshot.generation, fallbackGeneration: generations.length > 1 ? generations[1].generation : __, files: fileCount + (generations.length > 1 ? 1 : 0), bytes: Number(target.length()), preflight: preflight, graph: graphIncluded, delivery: "unverified" }
  } catch(e) { return { ok: false, error: __miniAErrMsg(e), code: __miniAErrMsg(e).split(":")[0], stage: exportStage } }
  finally { try { if (zip) zip.close(); else if (output) output.close() } catch(ignoreZip) {}; try { java.nio.file.Files.deleteIfExists(new java.io.File(temporary).toPath()) } catch(ignoreFile) {}; if (snapshot) this.release(snapshot) }
}

// Read back every staged ZIP entry against its source checksum before replacing
// the last accepted export. Limits match hydration, including pointer overhead.
MiniAWikiRetrievalV2.prototype._verifyBundleFile = function(path, expected) {
  var zip, report = { ok: false, compressedBytes: Number(new java.io.File(path).length()), expandedBytes: 0, files: 0,
    limits: { maxArtifactBytes: this.config.maxArtifactBytes, maxArtifactFiles: this.config.maxArtifactFiles } }, seen = {}
  try {
    zip = new java.util.zip.ZipFile(path)
    var entries = zip.entries()
    while (entries.hasMoreElements()) {
      var entry = entries.nextElement(), name = String(entry.getName())
      report.files++; report.expandedBytes += Math.max(0, Number(entry.getSize()))
      if (seen[name] || !expected[name]) throw new Error("bundle-entry-mismatch")
      seen[name] = true
      var stream = zip.getInputStream(entry)
      try { if (String(sha256(stream)) !== expected[name]) throw new Error("bundle-checksum-failure") } finally { stream.close() }
    }
    if (Object.keys(seen).length !== Object.keys(expected).length) throw new Error("bundle-entry-mismatch")
    if (report.compressedBytes > this.config.maxArtifactBytes || report.expandedBytes > this.config.maxArtifactBytes || report.files > this.config.maxArtifactFiles) throw new Error("bundle-artifact-budget")
    report.ok = true
  } catch(e) { report.error = __miniAErrMsg(e); report.code = report.error.split(":")[0] }
  finally { if (zip) zip.close() }
  return report
}

// Direct publishers participate in the same writer coordination as manager APIs.
;["build", "exportBundle"].forEach(function(name) {
  var original = MiniAWikiRetrievalV2.prototype[name]
  MiniAWikiRetrievalV2.prototype[name] = function() {
    var m = this.manager, lock
    try {
      if (m._backendType === "fs" && m._access === "rw" && !m._archiveRoot) lock = __miniAWikiWriterLock(m._backend.root)
      return original.apply(this, arguments)
    } catch(e) { return { ok: false, error: __miniAErrMsg(e) } }
    finally { if (lock) lock.release() }
  }
})

global.MiniAWikiRetrievalV2 = MiniAWikiRetrievalV2
