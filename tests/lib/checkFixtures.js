// Resolve harness assets relative to the checkout or keep an absolute fixture path.
function joinPath() {
  return Array.prototype.slice.call(arguments).join("/")
}

function absolutePath(path) {
  return String(new java.io.File(path).toPath().toAbsolutePath().normalize())
}

function resolvePath(base, path) {
  return String(java.nio.file.Paths.get(base).resolve(path).normalize())
}

function readFixture(path) {
  return io.readFileString(resolvePath(repoRoot, path))
}

// Load the browser build under its usual global export.
function browserLibrary(file, exportName) {
  return isolated.evaluate(readFixture(file) + "\n" + exportName)
}

// Inline the extracted prompt route for the web-job fixtures.
function webSource() {
  var prompt = readFixture("js/web/mini-a-web-session.js")
  var body = prompt.slice(prompt.indexOf("{") + 1, prompt.lastIndexOf("}")).trimEnd().replace(/^  /gm, "    ")
  return readFixture("mini-a-web.yaml").replace("    return MiniAWebPrompt(request)", "    " + body.trimStart())
}

// Encode fixture payloads using the same byte representation as the web transport.
function encodeBase64(value) {
  var bytes = typeof value === "string" ? af.fromString2Bytes(value, "UTF-8") : af.fromArray2Bytes(value)
  return String(java.util.Base64.getEncoder().encodeToString(bytes))
}

function encodeBinaryBase64(value) {
  return encodeBase64(Array.from(value, char => char.charCodeAt(0) & 255))
}

// Supply the browser APIs used by isolated scripts.
var webcrypto = {
  randomUUID: function() { return genUUID() },
  getRandomValues: function(array) {
    var bytes = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, array.length)
    new java.security.SecureRandom().nextBytes(bytes)
    for (var i = 0; i < array.length; i++) array[i] = bytes[i] & 255
    return array
  }
}

function TextEncoder() {}
TextEncoder.prototype.encode = function(value) {
  return new Uint8Array(af.fromBytes2Array(af.fromString2Bytes(value, "UTF-8")).map(b => b & 255))
}

function URLSearchParams(value) {
  this.items = []
  if (typeof value === "string") {
    value.replace(/^\?/, "").split("&").filter(Boolean).forEach(pair => {
      var parts = pair.split(/=(.*)/s)
      var decode = text => String(java.net.URLDecoder.decode(text, "UTF-8"))
      this.append(decode(parts[0]), decode(parts[1] || ""))
    })
  } else if (value) {
    Object.keys(value).forEach(key => this.append(key, value[key]))
  }
}

URLSearchParams.prototype.append = function(name, value) { this.items.push([String(name), String(value)]) }
URLSearchParams.prototype.get = function(name) {
  var item = this.items.find(pair => pair[0] === name)
  return item ? item[1] : null
}
URLSearchParams.prototype.has = function(name) { return this.items.some(pair => pair[0] === name) }
URLSearchParams.prototype.delete = function(name) { this.items = this.items.filter(pair => pair[0] !== name) }
URLSearchParams.prototype.set = function(name, value) {
  this.delete(name)
  this.append(name, value)
}
URLSearchParams.prototype.toString = function() {
  var encode = text => String(java.net.URLEncoder.encode(text, "UTF-8"))
  return this.items.map(pair => pair.map(encode).join("=")).join("&")
}

// Execute a fixture subprocess with the checkout as its working directory.
function runShell(command, args) {
  var result = $sh([command].concat(args || [])).pwd(repoRoot).timeout(60000).get(0)
  assert.equal(result.exitcode, 0, result.stderr)
  return result.stdout
}

// Host the optional activity fixture on loopback.
function serveFixture(html, port) {
  ow.loadServer()
  var server = ow.server.httpd.start(port, "127.0.0.1")
  var body = af.fromString2Bytes(html, "UTF-8")
  ow.server.httpd.route(server, { "/": function() {
    return ow.server.httpd.reply(body, 200, "text/html; charset=utf-8", {})
  } })
  print("Browser fixture: http://127.0.0.1:" + server.getPort())
  while (true) sleep(1000, true)
}

// Preserve environment-dependent checks in a fresh OpenAF process.
function runOpenAF(file, env, expected) {
  var result = $sh(["oaf", "-f", file])
    .pwd(repoRoot)
    .envs(env, true)
    .timeout(60000)
    .get(0)
  assert.equal(result.exitcode, 0, result.stdout + result.stderr)
  assert.match(result.stdout, expected)
  print(result.stdout.trimEnd())
}

// Convert arguments for Java APIs that require a List<String>.
function javaStrings(values) {
  var list = new java.util.ArrayList()
  values.forEach(value => list.add(String(value)))
  return list
}

// Mock browser abort signaling for Studio request fixtures with no network I/O.
function AbortController() {
  var listeners = new Set()
  this.signal = {
    aborted: false,
    reason: undefined,
    addEventListener: function(type, callback) {
      if (type === "abort") listeners.add(callback)
    },
    removeEventListener: function(type, callback) {
      if (type === "abort") listeners.delete(callback)
    },
    throwIfAborted: function() {
      if (this.aborted) throw this.reason
    }
  }
  this.abort = function(reason) {
    if (this.signal.aborted) return
    this.signal.aborted = true
    if (isUnDef(reason)) {
      reason = new Error("The operation was aborted")
      reason.name = "AbortError"
    }
    this.signal.reason = reason
    listeners.forEach(callback => callback())
    listeners.clear()
  }
}

// Format fixture byte counts without requiring Rhino's Intl implementation.
var checkIntl = {
  NumberFormat: function(locale, options) {
    var formatter = java.text.NumberFormat.getNumberInstance(java.util.Locale.US)
    formatter.setMaximumFractionDigits(options.maximumFractionDigits)
    this.format = function(value) { return String(formatter.format(value)) }
  }
}

// Represent the text blobs passed between the browser export fixtures and download mocks.
function checkBlob(parts, options) {
  var content = parts.join("")
  this.type = (options && options.type || "").toLowerCase()
  this.size = af.fromString2Bytes(content, "UTF-8").length
  this.text = function() { return Promise.resolve(content) }
}

// Resolve the relative asset URLs used by the loader fixture.
function checkURL(path, base) {
  var uri = typeof base === "undefined" ? new java.net.URI(path) : new java.net.URI(base).resolve(path)
  this.href = String(uri)
  this.toString = function() { return this.href }
}
