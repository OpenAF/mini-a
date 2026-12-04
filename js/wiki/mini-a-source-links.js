// Build public source links from original object paths and deployment mappings.
function __miniASourceLinkPath(value) {
  return __miniAIngestRelative(value).split("/").map(function(part) {
    return encodeURIComponent(part).replace(/[!'()*]/g, function(c) { return "%" + c.charCodeAt(0).toString(16).toUpperCase() })
  }).join("/")
}

function __miniASourceLinkOrigin(value) {
  if (isUnDef(value) || value === "") return __
  return __miniAIngestHttpUrl(value)
}

// Store only public link configuration and the original decoded path.
function __miniASourceLinkRecord(spec, rel, settings, id) {
  if (!isMap(settings)) return __
  var base = __miniASourceLinkOrigin(settings.browser)
  var path = String(spec.prefix || "") + __miniAIngestRelative(rel)
  var prefix = String(settings.prefix || "").replace(/\/+$/, "")
  if (prefix) prefix = __miniAIngestRelative(prefix) + "/"
  if (base && path.indexOf(prefix) !== 0) throw new Error("Browser mount prefix does not contain the source document")
  return { id: id, path: path, prefix: prefix, browser: base, raw: toBoolean(settings.raw) === true }
}

// Runtime mappings may move browser origins or select a primary artifact citation.
function __miniASourceLinkRender(record, mappings) {
  if (!isMap(record) || !isString(record.path)) return {}
  var config = isMap(mappings) && Object.prototype.hasOwnProperty.call(mappings, record.id) ? mappings[record.id] : {}
  if (!isMap(config)) config = {}
  try {
    var base = __miniASourceLinkOrigin(isDef(config.browser) ? config.browser : record.browser)
    var prefix = isDef(config.prefix) ? String(config.prefix).replace(/\/+$/, "") : String(record.prefix || "").replace(/\/+$/, "")
    if (prefix) prefix = __miniAIngestRelative(prefix) + "/"
    var original = base && record.path.indexOf(prefix) === 0 ? base + "/" + __miniASourceLinkPath(record.path.substring(prefix.length)) : __
    var raw = original && (isDef(config.raw) ? config.raw === true : record.raw === true) ? original + "?raw=true" : __
    var artifacts = config.artifacts, artifact
    if (isMap(artifacts) && Object.prototype.hasOwnProperty.call(artifacts, record.path)) artifact = artifacts[record.path]
    if (!artifact && isMap(config.ecr)) {
      var ecrPrefix = String(config.ecr.prefix || "").replace(/\/+$/, "")
      if (ecrPrefix) ecrPrefix += "/"
      if (record.path.indexOf(ecrPrefix) === 0 && /\.md$/i.test(record.path)) {
        artifact = { type: "ecr", browser: config.ecr.browser, repository: record.path.substring(ecrPrefix.length).replace(/\.md$/i, "") }
      }
    }
    var primary = original
    try { primary = __miniASourceArtifactUrl(artifact, config) || original } catch(ignoreArtifact) {}
    return { primary: primary, original: original && primary !== original ? original : __, raw: raw }
  } catch(ignore) {
    return {}
  }
}

// Translate explicit artifact coordinates into the sibling jobs' browse routes.
function __miniASourceArtifactUrl(artifact, config) {
  if (!isMap(artifact)) return __
  var defaults = config[artifact.type]
  var base = __miniASourceLinkOrigin(artifact.browser || (isMap(defaults) ? defaults.browser : __))
  if (!base) return __
  if (artifact.type === "ecr") {
    var repo = base + "/" + __miniASourceLinkPath(artifact.repository)
    if (isUnDef(artifact.digest)) return repo
    if (!/^sha256:[0-9a-f]{64}$/.test(artifact.digest)) throw new Error("Invalid ECR image digest")
    return repo + "?image=" + encodeURIComponent(artifact.digest)
  }
  if (artifact.type === "codeartifact") {
    var parts = [artifact.domain, artifact.repository, artifact.format]
    if (artifact.namespace) parts.push(artifact.namespace)
    parts.push(artifact.package)
    if (artifact.version) parts.push(artifact.version)
    var path = parts.map(function(part) {
      if (!isString(part) || part.indexOf("/") >= 0) throw new Error("Invalid CodeArtifact path component")
      return __miniASourceLinkPath(part)
    }).join("/")
    return base + "/" + path + (artifact.version && artifact.asset ? "?asset=" + encodeURIComponent(artifact.asset) : "")
  }
  return __
}
