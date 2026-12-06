// Signed cross-site "continue in chat" handoff (webhandoffsecret).
// A trusted page, such as oJob-common's oJobSearch, form-POSTs {prompt, ts, nonce, sig} to /handoff.
// A valid request only pre-fills the prompt of a fresh conversation in that browser tab; it is never submitted.
var MiniAWebHandoff = {
  _bytes: function(s) { return new java.lang.String(String(s)).getBytes("UTF-8") },
  _hmac: function(secret, data) {
    var mac = javax.crypto.Mac.getInstance("HmacSHA256")
    mac.init(new javax.crypto.spec.SecretKeySpec(this._bytes(secret), "HmacSHA256"))
    var raw = mac.doFinal(this._bytes(data)), out = []
    for (var i = 0; i < raw.length; i++) { var b = raw[i] & 0xff; out.push((b < 16 ? "0" : "") + b.toString(16)) }
    return out.join("")
  },
  _origin: function(value) {
    try {
      var uri = new java.net.URI(String(value)), host = uri.getHost(), port = uri.getPort()
      if (uri.getScheme() === null || host === null) return __
      var scheme = String(uri.getScheme()).toLowerCase(), normalized = scheme + "://" + String(host).toLowerCase()
      if (port !== -1 && !(scheme === "https" && port === 443) && !(scheme === "http" && port === 80)) normalized += ":" + port
      return normalized
    } catch(e) { return __ }
  },
  init: function(args) {
    var secret = isString(args.webhandoffsecret) ? args.webhandoffsecret.trim() : ""
    var config = { enabled: secret.length > 0, origins: [], ttl: 300, maxPromptChars: Math.min(Number(args.maxpromptchars) || 120000, 8000) }
    if (config.enabled) {
      if (secret.length < 16) throw new Error("webhandoffsecret must have at least 16 characters")
      var origins = args.webhandofforigins
      if (isString(origins)) origins = origins.trim().charAt(0) === "[" ? af.fromJSSLON(origins) : origins.split(",").map(function(o) { return o.trim() })
      if (!isArray(origins) || !origins.length || origins.length > 32) throw new Error("webhandofforigins must contain 1 to 32 exact HTTP(S) origins")
      var self = this
      config.origins = origins.map(function(origin) {
        if (!isString(origin) || !/^https?:\/\/[^\s*'"<>\/]+$/.test(origin)) throw new Error("Invalid webhandofforigins origin (no paths or wildcards)")
        return self._origin(origin)
      }).filter(function(origin, index, list) { return isDef(origin) && list.indexOf(origin) === index })
      var ttl = Number(_$(args.webhandoffttl).default(300))
      config.ttl = isNaN(ttl) ? 300 : Math.max(30, Math.min(3600, ttl))
    }
    this._secret = secret
    this._used = new java.util.concurrent.ConcurrentHashMap()
    this.config = config
    return config
  },
  _reject: function(reason, status) {
    logWarn("mini-a web handoff rejected: " + reason)
    return { data: "Handoff rejected", mimetype: "text/plain", status: status || 403, header: { "Cache-Control": "no-store" } }
  },
  // Returns "ok" or a rejection reason
  verify: function(request, nowMs) {
    var config = this.config, header = request.header || {}, params = request.params || {}
    var origin = isString(header.origin) && header.origin.length && header.origin !== "null" ? this._origin(header.origin) : (isString(header.referer) ? this._origin(header.referer) : __)
    if (isUnDef(origin) || config.origins.indexOf(origin) < 0) return "origin not allowed"
    var prompt = params.prompt, ts = params.ts, nonce = params.nonce, sig = params.sig
    if (!isString(prompt) || !isString(ts) || !isString(nonce) || !isString(sig)) return "missing fields"
    if (!/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{16,64}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) return "malformed fields"
    if (prompt.trim().length === 0 || prompt.length > config.maxPromptChars) return "invalid prompt length"
    var expected = this._hmac(this._secret, "mini-a-handoff|" + ts + "|" + nonce + "|" + prompt)
    if (!java.security.MessageDigest.isEqual(this._bytes(sig), this._bytes(expected))) return "bad signature"
    var nowSec = Math.floor((isNumber(nowMs) ? nowMs : now()) / 1000), age = nowSec - Number(ts)
    if (age > config.ttl || age < -30) return "expired"
    var used = this._used
    if (used.size() > 1000) used.keySet().toArray().forEach(function(key) { if (nowSec - Number(String(key).split(".")[0]) > config.ttl + 30) used.remove(key) })
    if (used.putIfAbsent(ts + "." + nonce, true) !== null) return "replayed"
    return "ok"
  },
  handle: function(request) {
    if (!this.config || !this.config.enabled) return { data: "", mimetype: "text/plain", status: 404, header: {} }
    if (String(request.method || "").toUpperCase() !== "POST") return { data: "", mimetype: "text/plain", status: 405, header: { Allow: "POST" } }
    var result = this.verify(request)
    if (result !== "ok") return this._reject(result)
    ow.loadServer()
    // The draft travels in this tab's sessionStorage only: it is never placed in a URL.
    var draft = JSON.stringify(String(request.params.prompt)).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")
    var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>mini-a</title></head><body>' +
      '<script>try{sessionStorage.setItem("mini_a_handoff_draft",' + draft + ')}catch(e){}location.replace("./")</script>' +
      '<noscript>JavaScript is required to continue in mini-a.</noscript></body></html>'
    return ow.server.httpd.reply(String(html), 200, "text/html", {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    })
  }
}
