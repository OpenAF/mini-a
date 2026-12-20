// Build the allowlist from the server's original descriptors, before Advanced overrides or plugin discovery.
function MiniAWebMcpHeaders(args) {
  var names = args.mcpheaders.split(",")
    .map(name => name.trim().toLowerCase())
    .filter((name, index, list) => name.length > 0 && list.indexOf(name) === index)
  if (!names.length || isUnDef(args.mcp)) return

  // Match OpenAF's HTTP aliases, including URL-only descriptors. Local transports never receive credentials.
  function remote(config) {
    return isMap(config) && isString(config.url) && /^https?:\/\//i.test(config.url) &&
      ["remote", "http", "sse", "streamable-http"].indexOf(__miniAMcpType(config)) >= 0
  }

  var configs = isString(args.mcp) ? af.fromJSSLON(args.mcp) : args.mcp
  var list = isArray(configs) ? configs : [configs]
  if (list.some(config => !isMap(config))) throw new Error("Invalid server MCP configuration for mcpheaders")
  var targets = list.filter(remote)
  if (!targets.length) return
  var reserved = /^(mcp-|hitl-|x-mini-a-|proxy-|sec-|content-)|^(host|connection|accept|accept-encoding|transfer-encoding|upgrade|te|trailer|expect|keep-alive|last-event-id|__proto__|constructor|prototype)$/
  names.forEach(function(name) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name) || reserved.test(name)) throw new Error("Invalid or reserved mcpheaders name")
    if (name === global.__memorysessionheader) throw new Error("mcpheaders cannot include memorysessionheader")
  })

  // Foreground init and prewarm round-trip the mcp argument through SLON during job path resolution.
  var allowed = targets.map(__miniAMcpStable)
  if (isString(args.mcp)) {
    targets.forEach(function(config) {
      allowed.push(__miniAMcpStable(af.fromJSSLON(af.toSLON(config))))
    })
  }
  var sessions = Object.create(null)

  // OpenAF clones plain REST maps (including functions) but retains class instances.
  // Give each RPC its own copy so protocol headers and approvals never survive a call.
  function RequestOptions(http, headers, url) {
    Object.assign(this, http)
    this.requestHeaders = Object.assign({}, headers)
    // OpenAF REST OAuth already prohibits redirects and rejects custom login callbacks.
    if (isDef(http.auth)) return
    this.login = function(client) {
      client.client = client.client.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .build()
      if (isFunction(http.login)) http.login(client)
      else if (isString(http.login) && isString(http.pass)) client.login(http.login, http.pass, false, url)
    }
    delete this.pass
  }

  // Verify that the runtime can retain the per-request HTTP client hook.
  if (!isFunction(clone(new RequestOptions({}, {})).login)) throw new Error("Cannot restrict MCP redirects")

  // Keep the values private to the client factory. Never add them to agent arguments or tool metadata.
  function binding(values) {
    return {
      matches: function(candidate) {
        return names.every(name => values[name] === candidate[name])
      },
      transport: function(config, options) {
        if (!remote(config) || allowed.indexOf(__miniAMcpStable(config)) < 0) return
        var http = Object.assign({}, options.options)
        // OpenAF can generate an additional Authorization header from bearer, OAuth or Basic options.
        if (names.indexOf("authorization") >= 0) {
          delete options.auth
          delete http.auth
          delete http.login
          delete http.pass
        }
        var headers = {}
        Object.keys(http.requestHeaders || {}).forEach(function(key) {
          var name = key.toLowerCase()
          if (name !== "hitl-approval-id" && names.indexOf(name) < 0) headers[key] = http.requestHeaders[key]
        })
        Object.assign(headers, values)
        // $mcp and $jsonrpc assign their validated options back before every request.
        Object.defineProperty(options, "options", {
          enumerable: true,
          get: function() { return new RequestOptions(http, headers, config.url) },
          set: function() {}
        })
        if (__miniAMcpType(config) === "streamable-http") options.type = "remote"
        return names
      }
    }
  }

  // Reject ambiguous or incomplete requests before reserving any external resources.
  function bind(uuid, headers) {
    var values = {}
    Object.keys(headers || {}).forEach(function(key) {
      var name = key.toLowerCase()
      if (names.indexOf(name) < 0) return
      var value = headers[key]
      if (isDef(values[name]) || !isString(value) || /[^\x20-\x7e]/.test(value)) throw new Error("Invalid MCP request header")
      values[name] = value.trim()
    })
    if (names.some(name => !values[name])) throw new Error("Missing required MCP request header")
    global.__sessionLock.lock()
    try {
      if (sessions[uuid]) {
        if (!sessions[uuid].matches(values)) throw new Error("MCP identity changed. Start a new session.")
      } else {
        sessions[uuid] = binding(values)
        global.__lastActivity[uuid] = Date.now()
      }
      return sessions[uuid].transport
    } finally {
      global.__sessionLock.unlock()
    }
  }

  return {
    names: names,
    bind: bind,
    forget: function(uuid) {
      global.__sessionLock.lock()
      try {
        delete sessions[uuid]
      } finally {
        global.__sessionLock.unlock()
      }
    }
  }
}
