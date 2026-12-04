// Accept the wire forms used by CLI arguments and Studio jobs.
function __miniAIngestData(value) {
  if (!isString(value)) return value
  try { return JSON.parse(value) } catch(ignore) { return af.fromSLON(value) }
}

// Parse a JSON or SLON array once and compile path exclusions.
function __miniAIngestPatterns(value) {
  if (isUnDef(value) || value === "") value = []
  value = __miniAIngestData(value)
  if (!isArray(value) || value.length > 64) throw new Error("Expected an array of up to 64 exclusion patterns")
  return { values: value, patterns: value.map(function(pattern, index) {
    if (!isString(pattern) || !pattern.length || pattern.length > 256) throw new Error("Invalid exclusion pattern " + (index + 1))
    try { return new RegExp(pattern) } catch(ignore) { throw new Error("Invalid regular expression at entry " + (index + 1)) }
  }) }
}

// Match source-relative files and their ancestors consistently across providers.
function __miniAIngestExcluded(relative, patterns) {
  if (!patterns.length) return false
  var segments = relative.split("/"), path = ""
  return segments.some(function(segment, index) {
    path += (index ? "/" : "") + segment
    return patterns.some(function(pattern) { return pattern.test(path) || index < segments.length - 1 && pattern.test(path + "/") })
  })
}

// Keep provider names intact while preventing filesystem path aliases.
function __miniAIngestRelative(path) {
  if (!isString(path) || !path.length || /[\\\x00-\x1f\x7f]/.test(path) || path.split("/").some(function(part) {
    return !part.length || part === "." || part === ".."
  })) throw new Error("Unsupported source path")
  return path
}

// Accept HTTP endpoints without embedded credentials or fragments.
function __miniAIngestHttpUrl(value) {
  var url = new java.net.URI(String(value))
  if (!/^https?$/i.test(String(url.getScheme())) || !url.getHost() || url.getUserInfo() !== null || url.getRawFragment() !== null || url.getRawQuery() !== null) {
    throw new Error("Expected an absolute HTTP(S) URL without credentials, query or fragment")
  }
  return String(url.toASCIIString()).replace(/\/+$/, "")
}

// Normalize connection settings separately from the reader-facing browser URL.
function __miniAIngestRemoteSpec(source, type, options) {
  var spec = { type: type }
  if (type === "s3") {
    var match = /^s3:\/\/([^/]+)(?:\/(.*))?$/i.exec(source)
    if (!match || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(match[1])) throw new Error("Expected s3://bucket/prefix/")
    spec.bucket = match[1]
    spec.prefix = (match[2] || "").replace(/\/+$/, "")
    if (spec.prefix) spec.prefix = __miniAIngestRelative(spec.prefix) + "/"
    spec.endpoint = options.endpoint ? __miniAIngestHttpUrl(options.endpoint) : "https://s3.amazonaws.com"
    spec.region = options.region || ""
    spec.origin = spec.endpoint + "|" + spec.bucket + "/" + spec.prefix
  } else {
    spec.endpoint = __miniAIngestHttpUrl(source)
    spec.mount = String(options.mount || "/").replace(/\/+$/, "") || "/"
    if (spec.mount !== "/") {
      if (spec.mount.charAt(0) !== "/") throw new Error("Browse mount must begin with /")
      __miniAIngestRelative(spec.mount.substring(1))
    }
    spec.prefix = String(options.prefix || "").replace(/\/+$/, "")
    if (spec.prefix) spec.prefix = __miniAIngestRelative(spec.prefix) + "/"
    spec.origin = spec.endpoint + "|" + spec.mount + "|" + spec.prefix
  }
  return spec
}

// Open a streaming HTTP connection with no redirects.
function __miniAIngestHttpOpen(url, authorization) {
  var connection = new java.net.URL(url).openConnection()
  connection.setInstanceFollowRedirects(false)
  connection.setConnectTimeout(10000)
  connection.setReadTimeout(15000)
  if (authorization) connection.setRequestProperty("Authorization", authorization)
  try {
    var status = Number(connection.getResponseCode())
    if (status !== 200) throw new Error("Browse API returned HTTP " + status)
    return { stream: connection.getInputStream(), close: function() { connection.disconnect() } }
  } catch(error) {
    connection.disconnect()
    throw error
  }
}

// Copy complete bytes with per-object and collection limits.
function __miniAIngestCopy(input, output, maxBytes, deadline) {
  var buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192), bytes = 0, count
  while ((count = input.read(buffer)) !== -1) {
    bytes += count
    if (bytes > maxBytes || now() >= deadline) throw new Error("Source transfer limit exceeded")
    output.write(buffer, 0, count)
  }
  return bytes
}

// List S3 objects or traverse an oJob Browse API directory tree.
function __miniAIngestRemote(spec, options, visit) {
  var deadline = now() + 120000, scanned = 0, client
  if (spec.type === "s3") {
    if (Boolean(options.accesskey) !== Boolean(options.secret)) throw new Error("Provide both S3 access key and secret")
    loadLib("s3.js")
    // Only the AWS endpoint family may inherit the server's AWS credentials.
    var host = String(new java.net.URI(spec.endpoint).getHost()).toLowerCase()
    var aws = /^(?:s3|s3[.-][a-z0-9.-]+)\.amazonaws\.com(?:\.cn)?$/.test(host)
    if (!aws && !options.accesskey && spec.endpoint.indexOf(".amazonaws.com") >= 0) throw new Error("Use a canonical S3 endpoint or provide explicit credentials")
    client = new S3(spec.endpoint, options.accesskey || __, options.secret || __, spec.region || __)
    try {
      if (!isFunction(client.walkObjects)) throw new Error("Update the S3 oPack to use bounded enumeration")
      if (isFunction(options.configureClient)) options.configureClient(client)
      else client.getObj().setTimeout(10000, 15000, 15000)
      var report = client.walkObjects(spec.bucket, spec.prefix, function(row) {
        if (!row.isDirectory) {
          if (row.filename.indexOf(spec.prefix) !== 0) throw new Error("Object is outside the selected prefix")
          var rel = __miniAIngestRelative(row.filename.substring(spec.prefix.length))
          visit(rel, row.size, function() {
            var stream = client.getObjectStream(spec.bucket, row.filename)
            if (isFunction(stream.headers)) {
              var etag = stream.headers().get("ETag")
              if (etag !== null && row.etag && String(etag).replace(/^"|"$/g, "") !== row.etag.replace(/^"|"$/g, "")) {
                stream.close()
                throw new Error("Source changed during transfer: " + rel)
              }
            }
            return { stream: stream }
          }, deadline)
        }
      }, { maxScanned: 10000, timeoutMs: 120000 })
      if (!report.complete) throw new Error("S3 listing was incomplete")
    } finally { client.close() }
    return
  }

  // API paths are query values. The public browser path is encoded separately.
  var open = options.openHttp || __miniAIngestHttpOpen
  var request = function(action, path) {
    if (now() >= deadline) throw new Error("Browse API listing timed out")
    return open(spec.endpoint + "?browseUri=" + encodeURIComponent(spec.mount) + "&action=" + action + "&path=" + encodeURIComponent(path), options.authorization)
  }
  var walk = function(dir, depth) {
    if (depth > 32 || ++scanned > 10000) throw new Error("Browse API listing limit exceeded")
    var res = request("list", spec.prefix + dir), list
    try {
      var output = new java.io.ByteArrayOutputStream()
      __miniAIngestCopy(res.stream, output, 8388608, deadline)
      list = JSON.parse(String(output.toString("UTF-8")))
    } finally { try { res.stream.close() } finally { if (res.close) res.close() } }
    if (!list.isList || list.truncated || list.complete === false || !isString(list.key) || !isArray(list.list)) throw new Error("Browse API returned an incomplete or invalid list")
    list.list.forEach(function(row) {
      if (++scanned > 10000 || now() >= deadline) throw new Error("Browse API listing limit exceeded")
      var name = __miniAIngestRelative(row.values && row.values[list.key])
      if (name.indexOf("/") >= 0 || !isBoolean(row.isDirectory)) throw new Error("Invalid Browse API entry")
      var rel = dir + name
      if (row.isDirectory) {
        if (!options.skip || !options.skip(rel + "/")) walk(rel + "/", depth + 1)
      } else {
        var size = row.values["Size in bytes"]
        if (isUnDef(size) || size === "" || !isFinite(Number(size)) || Number(size) < 0) throw new Error("Invalid Browse API file size")
        visit(rel, Number(size), function() { return request("obj", spec.prefix + rel) }, deadline)
      }
    })
  }
  walk("", 0)
}

// Prepare an immutable local snapshot for the existing file readers.
function __miniAIngestStage(spec, options, root) {
  var seen = Object.create(null), total = 0, skipped = Object.create(null), count = 0
  __miniAIngestRemote(spec, options, function(rel, size, open, deadline) {
    var diskKey = String(new java.lang.String(rel).toLowerCase(java.util.Locale.ROOT))
    if (seen[diskKey]) throw new Error("Duplicate source path: " + rel)
    seen[diskKey] = true
    var excluded = options.skip(rel)
    if (excluded || size > options.fileLimit(rel)) {
      skipped[rel] = { ignored: true, directory: false, size: size, reason: excluded ? "filtered" : "oversized" }
      return
    }
    if (++count > (options.count || 10000) || size > options.maxBytes - total) throw new Error("Source staging limit exceeded")
    var target = new java.io.File(root, rel).getCanonicalFile()
    if (!target.toPath().startsWith(new java.io.File(root).getCanonicalFile().toPath())) throw new Error("Source path leaves staging")
    java.nio.file.Files.createDirectories(target.toPath().getParent())
    var sink = java.nio.file.Files.newOutputStream(target.toPath(), java.nio.file.StandardOpenOption.CREATE_NEW, java.nio.file.StandardOpenOption.WRITE)
    try {
      var res = open()
      try {
        var copied = __miniAIngestCopy(res.stream, sink, Math.min(options.fileLimit(rel), options.maxBytes - total), deadline)
        if (copied !== size) throw new Error("Source size changed during transfer: " + rel)
        total += copied
      } finally { try { res.stream.close() } finally { if (res.close) res.close() } }
    } finally { sink.close() }
  })
  return skipped
}
