// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/wiki/mini-a-ingest-adapter.js"))

// Bounded outbound transport for wiki source adapters (webpage, YouTube captions).
// Every connection goes to an IP that this code resolved and validated itself, so
// DNS rebinding between "check" and "connect" cannot redirect a request to a
// private network. TLS still validates the certificate against the original host.
var MiniAIngestOutbound = {
  maxBytes: 5242880, maxHeaderBytes: 65536, maxRedirects: 5, timeoutMs: 30000, ports: [80, 443]
}
MiniAIngestOutbound.fail = function(code, message) { MiniAIngestAdapter.fail(502, code, message) }
MiniAIngestOutbound.publicAddress = function(addr) {
  if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isLinkLocalAddress() || addr.isSiteLocalAddress() || addr.isMulticastAddress()) return false
  var b = [], raw = addr.getAddress()
  for (var i = 0; i < raw.length; i++) b.push(raw[i] & 255)
  if (b.length === 4) {
    if (b[0] === 0 || b[0] >= 240) return false
    if (b[0] === 100 && b[1] >= 64 && b[1] <= 127) return false
    if (b[0] === 192 && b[1] === 0 && b[2] === 0) return false
    if (b[0] === 192 && b[1] === 0 && b[2] === 2 || b[0] === 198 && b[1] === 51 && b[2] === 100 || b[0] === 203 && b[1] === 0 && b[2] === 113) return false
    if (b[0] === 198 && (b[1] === 18 || b[1] === 19)) return false
    return true
  }
  if ((b[0] & 254) === 252) return false                                   // fc00::/7 unique local
  if (b[0] === 32 && b[1] === 1 && b[2] === 13 && b[3] === 184) return false // 2001:db8::/32 documentation
  if (b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 0 && b[4] === 0 && b[5] === 0 && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0 && b[10] === 255 && b[11] === 255) return false // v4-mapped
  if (b[0] === 100 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return false // NAT64
  return true
}
MiniAIngestOutbound.parse = function(target) {
  var uri
  try { uri = new java.net.URI(String(target)) } catch(e) { MiniAIngestAdapter.fail(400, "invalid_url", "Provide a valid absolute http(s) URL") }
  var scheme = String(uri.getScheme()).toLowerCase(), host = uri.getHost()
  MiniAIngestAdapter.assert(["http", "https"].indexOf(scheme) >= 0 && host, 400, "invalid_url", "Only absolute http(s) URLs are accepted")
  MiniAIngestAdapter.assert(uri.getUserInfo() === null, 400, "invalid_url", "Credentials in URLs are not accepted")
  var port = uri.getPort() < 0 ? (scheme === "https" ? 443 : 80) : Number(uri.getPort())
  MiniAIngestAdapter.assert(this.ports.indexOf(port) >= 0, 400, "invalid_url", "Only ports 80 and 443 are allowed")
  var path = String(uri.getRawPath() || "/") || "/", query = uri.getRawQuery()
  return { uri: uri, scheme: scheme, host: String(host), port: port, path: path + (query ? "?" + query : ""), href: String(uri.toString()) }
}
MiniAIngestOutbound.resolve = function(host) {
  var addrs
  try { addrs = java.net.InetAddress.getAllByName(host) } catch(e) { MiniAIngestOutbound.fail("dns_failure", "Host could not be resolved") }
  var list = []
  for (var i = 0; i < addrs.length; i++) list.push(addrs[i])
  MiniAIngestAdapter.assert(list.length > 0, 502, "dns_failure", "Host could not be resolved")
  var self = this
  // Strict: if any answer is non-public the whole host is refused (no mixed-answer tricks).
  MiniAIngestAdapter.assert(list.every(function(a) { return self.publicAddress(a) }), 403, "outbound_blocked", "Host resolves to a non-public address")
  return list[0]
}
MiniAIngestOutbound.once = function(p, method, body, headers, deadline) {
  var addr = this.resolve(p.host), remaining = function() { var r = deadline - new Date().getTime(); if (r <= 0) MiniAIngestOutbound.fail("timeout", "Outbound request timed out"); return r }
  var socket = new java.net.Socket()
  try {
    socket.connect(new java.net.InetSocketAddress(java.net.InetAddress.getByAddress(p.host, addr.getAddress()), p.port), Math.min(remaining(), 10000))
    socket.setSoTimeout(Math.min(remaining(), 15000))
    var active = socket
    if (p.scheme === "https") {
      var ssl = javax.net.ssl.SSLSocketFactory.getDefault().createSocket(socket, p.host, p.port, true), params = ssl.getSSLParameters()
      params.setEndpointIdentificationAlgorithm("HTTPS")
      params.setServerNames(java.util.Collections.singletonList(new javax.net.ssl.SNIHostName(p.host)))
      ssl.setSSLParameters(params); ssl.startHandshake(); active = ssl
    }
    var payload = isDef(body) ? new java.lang.String(body).getBytes("UTF-8") : null
    var lines = [method + " " + p.path + " HTTP/1.1", "Host: " + p.host + (p.port === (p.scheme === "https" ? 443 : 80) ? "" : ":" + p.port),
      "User-Agent: Mozilla/5.0 (compatible; Mini-A-Wiki-Studio)", "Accept-Encoding: identity", "Connection: close"]
    Object.keys(headers || {}).forEach(function(k) { lines.push(k + ": " + String(headers[k]).replace(/[\r\n]/g, " ")) })
    if (payload) lines.push("Content-Length: " + payload.length)
    var out = active.getOutputStream()
    out.write(new java.lang.String(lines.join("\r\n") + "\r\n\r\n").getBytes("ISO-8859-1"))
    if (payload) out.write(payload)
    out.flush()
    var input = new java.io.BufferedInputStream(active.getInputStream()), head = new java.io.ByteArrayOutputStream(), tail = 0, c
    while ((c = input.read()) >= 0) {
      head.write(c); tail = (c === 13 || c === 10) ? (tail + 1) : 0
      if (tail === 4) break
      MiniAIngestAdapter.assert(head.size() <= this.maxHeaderBytes, 502, "response_too_large", "Response headers exceed limit")
    }
    MiniAIngestAdapter.assert(tail === 4, 502, "bad_response", "Malformed HTTP response")
    var rows = String(head.toString("ISO-8859-1")).split(/\r\n/), status = Number((rows[0].match(/^HTTP\/1\.[01] (\d{3})/) || [])[1])
    MiniAIngestAdapter.assert(status > 0, 502, "bad_response", "Malformed HTTP status line")
    var hdr = {}
    rows.slice(1).forEach(function(r) { var i = r.indexOf(":"); if (i > 0) hdr[r.substring(0, i).trim().toLowerCase()] = r.substring(i + 1).trim() })
    var data = new java.io.ByteArrayOutputStream(), buf = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192), max = this.maxBytes
    var append = function(n) { MiniAIngestAdapter.assert(data.size() + n <= max, 413, "response_too_large", "Response exceeds the " + max + " byte limit") }
    if (method !== "HEAD" && status !== 204 && status !== 304) {
      if (/chunked/i.test(hdr["transfer-encoding"] || "")) {
        for (;;) {
          remaining()
          var size = "", ch
          while ((ch = input.read()) >= 0 && ch !== 10) if (ch !== 13) size += String.fromCharCode(ch)
          var len = parseInt(size.split(";")[0].trim(), 16)
          MiniAIngestAdapter.assert(isFinite(len) && len >= 0, 502, "bad_response", "Malformed chunk")
          if (len === 0) break
          append(len)
          while (len > 0) { var n = input.read(buf, 0, Math.min(8192, len)); MiniAIngestAdapter.assert(n > 0, 502, "bad_response", "Truncated chunk"); data.write(buf, 0, n); len -= n }
          input.read(); input.read()
        }
      } else {
        var expected = isDef(hdr["content-length"]) ? Number(hdr["content-length"]) : -1, got = 0, n
        MiniAIngestAdapter.assert(expected < 0 || isFinite(expected) && expected >= 0, 502, "bad_response", "Malformed Content-Length")
        append(Math.max(expected, 0))
        while ((n = input.read(buf, 0, 8192)) > 0) { remaining(); append(n); data.write(buf, 0, n); got += n; if (expected >= 0 && got >= expected) break }
      }
    }
    return { status: status, headers: hdr, bytes: data.toByteArray(), url: p.href }
  } catch(e) {
    if (e && e.status) throw e
    var m = String(e && e.javaException ? e.javaException : e)
    if (/Timeout/i.test(m)) MiniAIngestOutbound.fail("timeout", "Outbound request timed out")
    MiniAIngestOutbound.fail("network_error", "Outbound request failed (network or TLS error)")
  } finally { try { socket.close() } catch(ignore) {} }
}
// GET/POST with manual redirect following; every hop is re-parsed, re-resolved and re-validated.
MiniAIngestOutbound.request = function(target, opts) {
  opts = opts || {}
  var deadline = new Date().getTime() + (opts.timeout || this.timeoutMs), method = opts.body !== undefined ? "POST" : "GET", url = target
  for (var hop = 0; hop <= this.maxRedirects; hop++) {
    var current = this.parse(url)
    var res = this.once(current, method, opts.body, opts.headers, deadline)
    if ([301, 302, 303, 307, 308].indexOf(res.status) >= 0 && res.headers.location) {
      var next
      try {
        next = current.uri.resolve(new java.net.URI(res.headers.location))
      } catch (e) {
        MiniAIngestOutbound.fail("bad_redirect", "Invalid redirect location")
      }

      // Compare hostname values, since OpenAF can wrap identical Java strings separately.
      if (opts.sameHost) {
        var fromHost = current.host.toLowerCase()
        var toHost = String(next.getHost() || "").toLowerCase()

        // A Google traffic challenge requires an interactive browser and cannot supply captions.
        if (/(^|\.)youtube\.com$/.test(fromHost) && toHost === "www.google.com" && /^\/sorry(?:\/|$)/.test(String(next.getPath()))) {
          MiniAIngestAdapter.fail(403, "outbound_blocked",
            "YouTube redirected to Google's unusual traffic check (" + fromHost + " -> " + toHost +
            "). Mini-A cannot complete browser verification. Retry later or import a saved transcript as a .txt file.")
        }

        MiniAIngestAdapter.assert(fromHost === toHost, 403, "outbound_blocked",
          "Cross-host redirect refused (" + fromHost + " -> " + (toHost || "invalid host") + ")")
      }

      url = String(next.toString())
      if (res.status === 303 || (res.status !== 307 && res.status !== 308)) method = "GET"
      if (method === "GET") opts = { timeout: opts.timeout, headers: opts.headers, sameHost: opts.sameHost }
      continue
    }
    res.finalUrl = url
    return res
  }
  MiniAIngestOutbound.fail("too_many_redirects", "Too many redirects")
}
MiniAIngestOutbound.text = function(res, fallbackCharset) {
  var type = String(res.headers["content-type"] || ""), cs = (type.match(/charset=["']?([\w.:-]+)/i) || [])[1]
  var head = String(new java.lang.String(res.bytes, 0, Math.min(res.bytes.length, 4096), "ISO-8859-1"))
  if (!cs) cs = (head.match(/<meta[^>]+charset=["']?([\w.:-]+)/i) || [])[1]
  var set = "UTF-8"
  try { set = String(java.nio.charset.Charset.forName(cs || fallbackCharset || "UTF-8").name()) } catch(e) {}
  return String(new java.lang.String(res.bytes, set))
}
MiniAIngestOutbound.ok = function(res, stage) {
  MiniAIngestAdapter.assert(res.status >= 200 && res.status < 300, 502, "upstream_error", stage + " returned HTTP " + res.status + (res.status === 429 ? " (rate limited; retry later)" : ""))
  return res
}
// Use Tika for both HTML sources so ingestion never loads mdconvert's PDFBox.
MiniAIngestOutbound.tikaMarkdown = function(html) {
  if (typeof Tika !== "function") {
    if (isUnDef(getOPackPath("Tika"))) throw new Error("Install the Tika oPack (20261217 or newer) for Markdown conversion")
    loadLib("tika.js")
  }
  var extractor = new Tika({ output: "markdown", maxChars: -1 })
  if (extractor.output !== "markdown") throw new Error("Update the Tika oPack to 20261217 or newer for Markdown conversion")

  // The caller already decoded the source. Replace stale charset hints before re-encoding.
  var doc = Packages.org.jsoup.Jsoup.parse(String(html))
  doc.select("script,style,iframe,object,embed,meta[charset],meta[http-equiv]").remove()
  doc.head().prependElement("meta").attr("charset", "UTF-8")
  doc.outputSettings().prettyPrint(false)
  var bytes = new java.lang.String(String(doc.outerHtml())).getBytes("UTF-8")
  return extractor.extractBytes(bytes, "page.html").text
}

// Keep the basic webpage fallback for installations without Markdown support.
MiniAIngestOutbound.htmlToMarkdown = function(html) {
  try {
    var md = MiniAIngestOutbound.tikaMarkdown(html)
    if (isString(md) && md.trim().length > 0) return md
  } catch (e) {}
  return String(html).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, function(_, l, t) { return "\n" + new Array(Number(l) + 1).join("#") + " " + t.replace(/<[^>]+>/g, "").trim() + "\n" })
    .replace(/<li[^>]*>/gi, "\n- ").replace(/<(br|\/p|\/div)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
}
// Webpage → { name, markdown, origin }
MiniAIngestOutbound.webpage = function(target, format, skip, includeRetrieved) {
  var res = this.ok(this.request(target, { headers: { Accept: "text/html,application/xhtml+xml,text/markdown,text/plain;q=0.8", "Accept-Language": "en-US,en;q=0.9" } }), "Page")
  var type = String(res.headers["content-type"] || "text/html").toLowerCase()
  if (format === "asciidoc" || /\.(adoc|asciidoc|asc)(?:[?#]|$)/i.test(res.finalUrl) || /^(?:text|application)\/(?:x-)?asciidoc\b/.test(type)) {
    var url = new java.net.URI(res.finalUrl), base = String(url.resolve(".")), name = String(url.getPath()).split("/").pop() || "index.adoc"
    if (!/\.(adoc|asciidoc|asc)$/i.test(name)) name += ".adoc"
    __miniAIngestRelative(name)
    var self = this, raw = this.text(res), includes = Object.create(null)
    __miniAIngestAsciiDoc(name, raw, function(path) {
      if (skip && skip(path)) throw new Error("file is excluded")
      if (!Object.prototype.hasOwnProperty.call(includes, path)) {
        var item = self.once(self.parse(base + __miniASourceLinkPath(path)), "GET", __, {}, now() + self.timeoutMs)
        if (item.status === 404) return __
        includes[path] = self.text(self.ok(item, "AsciiDoc include"))
      }
      return includes[path]
    })
    return { name: name, markdown: raw, origin: res.finalUrl, includes: includes }
  }
  MiniAIngestAdapter.assert(/^(text\/(html|plain|markdown)|application\/xhtml\+xml)/.test(type), 415, "unsupported_content", "Only HTML, text or Markdown pages can be converted")
  var raw = this.text(res), isHtml = /html/.test(type), title = ((isHtml ? raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) : null) || [])[1]
  title = title ? title.replace(/\s+/g, " ").replace(/<[^>]+>/g, "").trim() : ""
  var md = isHtml ? this.htmlToMarkdown(raw) : raw
  MiniAIngestAdapter.assert(md.trim().length > 0, 422, "empty_conversion", "The page produced no Markdown text")
  var p = this.parse(res.finalUrl), slug = (p.host + p.path.split("?")[0]).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").substring(0, 80) || "page"
  var front = "# " + (title || p.host) + "\n\nSource: " + res.finalUrl.replace(/[()\s]/g, encodeURIComponent) + (includeRetrieved === false ? "" : "\nRetrieved: " + new Date().toISOString()) + "\n\n"
  return { name: slug + ".md", markdown: front + md.trim() + "\n", origin: res.finalUrl }
}
// YouTube captions (existing tracks only) → { name, markdown, origin }. Mirrors personal/ytTranscript.yaml.
MiniAIngestOutbound.videoId = function(video) {
  video = String(video || "").trim()
  if (/^[a-zA-Z0-9_-]{11}$/.test(video)) return video
  var uri
  try { uri = new java.net.URI(video) } catch(e) { MiniAIngestAdapter.fail(400, "invalid_video", "Provide a YouTube URL or 11-character video ID") }
  var host = String(uri.getHost()).toLowerCase(), path = String(uri.getPath()), id = ""
  MiniAIngestAdapter.assert(["http", "https"].indexOf(String(uri.getScheme()).toLowerCase()) >= 0 && uri.getUserInfo() === null && uri.getPort() === -1, 400, "invalid_video", "Provide a YouTube HTTP(S) video URL or ID")
  if (host === "youtu.be" || host === "www.youtu.be") id = path.replace(/^\//, "").replace(/\/$/, "")
  else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].indexOf(host) >= 0) {
    if (path === "/watch") { var q = String(uri.getRawQuery()).match(/(?:^|&)v=([^&]+)/); id = q ? decodeURIComponent(q[1]) : "" }
    else { var m = path.match(/^\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})\/?$/); id = m ? m[1] : "" }
  } else MiniAIngestAdapter.fail(400, "invalid_video", "Only YouTube video URLs are supported")
  MiniAIngestAdapter.assert(/^[a-zA-Z0-9_-]{11}$/.test(id), 400, "invalid_video", "Invalid YouTube video ID; playlists are not supported")
  return id
}

// Read only the JSON assignment inside the watch page. Never execute page scripts.
MiniAIngestOutbound.watchPlayer = function(page) {
  var marker = /\bytInitialPlayerResponse\s*=\s*(?=\{)/.exec(page)
  if (!marker) return
  var start = marker.index + marker[0].length
  var end = page.indexOf("</script>", start)
  if (end < 0) return
  var json = page.slice(start, end).trim().replace(/;$/, "")
  try { return JSON.parse(json) } catch (ignore) {}
}

// Proof-bound tracks can return HTTP 200 with no payload. Do not fetch them anonymously.
MiniAIngestOutbound.publicTracks = function(info) {
  var tracks = info?.captions?.playerCaptionsTracklistRenderer?.captionTracks
  if (!isArray(tracks)) return []
  return tracks.filter(t => isString(t?.languageCode) && isString(t.baseUrl) && t.baseUrl.length > 0)
               .map(t => ({ language: t.languageCode, source: t.kind === "asr" ? "automatic" : "manual",
                 url: t.baseUrl, proof: /[?&]exp=xpe(?:&|$)/.test(t.baseUrl) }))
}

// Use embedded public tracks when possible. Stop immediately on a sign-in challenge.
MiniAIngestOutbound.youtube = function(video, lang, includeRetrieved) {
  var self = this
  var id = this.videoId(video)
  lang = String(lang || "en").trim()
  MiniAIngestAdapter.assert(/^[a-zA-Z0-9_-]{1,20}$/.test(lang), 400, "invalid_language", "Invalid caption language code")
  var url = "https://www.youtube.com/watch?v=" + id
  var json = function(res, stage) {
    try {
      return JSON.parse(self.text(res))
    } catch (e) {
      MiniAIngestAdapter.fail(502, "bad_response", stage + " returned invalid JSON")
    }
  }
  var page = this.text(this.ok(this.request(url, { sameHost: true, headers: { "Accept-Language": "en-US,en;q=0.9" } }), "Watch page"))
  var info = this.watchPlayer(page)
  var status = info?.playabilityStatus?.status
  var tracks = this.publicTracks(info)
  var eligible = tracks.filter(t => !t.proof && this.captionMatches(t, lang))
  if (!status || (status === "OK" && !eligible.length && page.includes('"INNERTUBE_API_KEY"'))) {
    var key = page.match(/"INNERTUBE_API_KEY"\s*:\s*"([a-zA-Z0-9_-]+)"/)
    MiniAIngestAdapter.assert(key, 502, "youtube_unavailable", "YouTube player configuration is unavailable (consent page, bot check or changed page format)")
    info = json(this.ok(this.request("https://www.youtube.com/youtubei/v1/player?key=" + key[1], {
      sameHost: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ context: { client: { clientName: "ANDROID", clientVersion: "20.10.38", hl: "en" } }, videoId: id })
    }), "Player"), "Player")
    tracks = this.publicTracks(info)
  }
  MiniAIngestAdapter.assert(isMap(info) && (info.playabilityStatus || {}).status === "OK", 502, "youtube_unavailable", "YouTube cannot serve this video: " + ((info.playabilityStatus || {}).reason || "unknown status"))
  var details = info.videoDetails || {}
  MiniAIngestAdapter.assert(details.videoId === id, 502, "youtube_unavailable", "YouTube returned unexpected video metadata")
  var matching = tracks.filter(t => this.captionMatches(t, lang))
  MiniAIngestAdapter.assert(!matching.length || matching.some(t => !t.proof), 403, "youtube_unavailable",
    "YouTube requires verification to download this caption track. You can import a saved transcript as a .txt file.")
  var sel = this.selectCaption(matching.filter(t => !t.proof), lang)
  var cu
  try { cu = new java.net.URI(sel.url) } catch(e) { MiniAIngestAdapter.fail(502, "bad_response", "Unexpected caption URL") }
  var ch = String(cu.getHost()).toLowerCase()
  MiniAIngestAdapter.assert(String(cu.getScheme()) === "https" && (ch === "youtube.com" || /\.youtube\.com$/.test(ch)) && cu.getUserInfo() === null && cu.getPort() === -1 && String(cu.getPath()) === "/api/timedtext", 502, "bad_response", "YouTube returned an unexpected caption URL")
  var capUrl = sel.url.replace(/([?&])fmt=[^&]*&?/g, "$1").replace(/[?&]$/, "")
  capUrl += (capUrl.indexOf("?") >= 0 ? "&" : "?") + "fmt=json3"
  var response = this.ok(this.request(capUrl, { sameHost: true }), "Captions")
  MiniAIngestAdapter.assert(response.bytes.length > 0, 502, "youtube_unavailable",
    "YouTube returned an empty caption response. You can import a saved transcript as a .txt file.")
  var caps = json(response, "Captions")
  var lines = []
  var timings = []
  MiniAIngestAdapter.assert(isMap(caps) && isArray(caps.events), 502, "bad_response", "Invalid caption response")
  caps.events.forEach(function(e) {
    if (!isArray(e.segs)) return
    var text = e.segs.map(function(s) { return isString(s.utf8) ? s.utf8 : "" }).join("").replace(/\s+/g, " ").trim()
    if (text) {
      lines.push(text)
      timings.push(isNumber(e.tStartMs) && e.tStartMs >= 0 ? e.tStartMs : null)
    }
  })
  return this.captionDocument(id, details, sel, lines, timings, includeRetrieved)
}

// A base language request also accepts regional variants.
MiniAIngestOutbound.captionMatches = function(track, lang) {
  var language = track.language.toLowerCase()
  var low = lang.toLowerCase()
  return language === low || language.indexOf(low + "-") === 0
}

// Prefer manual tracks, then an exact language match within the same kind.
MiniAIngestOutbound.selectCaption = function(tracks, lang) {
  var low = lang.toLowerCase()
  var candidates = tracks.filter(track => this.captionMatches(track, lang))
  var rank = function(track) {
    return (track.source === "manual" ? 0 : 10) + (track.language.toLowerCase() === low ? 0 : 1)
  }
  candidates.sort((a, b) => rank(a) - rank(b))
  MiniAIngestAdapter.assert(candidates.length, 404, "no_captions", "No captions for language '" + lang + "'. This adapter retrieves existing captions; it does not transcribe audio.")
  return candidates[0]
}

// Share page layout and citation offsets across public and authorized downloads.
MiniAIngestOutbound.captionDocument = function(id, details, sel, lines, timings, includeRetrieved) {
  var url = "https://www.youtube.com/watch?v=" + id
  MiniAIngestAdapter.assert(lines.length, 422, "empty_conversion", "The selected caption track contains no text")
  var title = String(details.title || id).replace(/\s+/g, " ").trim()
  var md = "# " + title + "\n\nChannel: " + String(details.author || "").replace(/\s+/g, " ") + "\nSource: " + url + "\nCaptions: " + sel.language + " (" + sel.source + ")" + (includeRetrieved === false ? "" : "\nRetrieved: " + new Date().toISOString()) + "\n\n## Transcript\n\n" + lines.join("\n") + "\n"
  return { name: "youtube-" + id + ".md", markdown: md, origin: url,
    captions: { video: id, language: sel.language, firstLine: md.split("\n").length - lines.length, timings: timings } }
}

// Permit operator-configured internal source origins alongside public HTTPS.
MiniAIngestOutbound.sourceOriginAllowed = function(value) {
  var uri = new java.net.URI(value)
  var origin = String(uri.getScheme()).toLowerCase() + "://" + String(uri.getRawAuthority()).toLowerCase()
  return String(getEnv("MINIA_STUDIO_SOURCE_ORIGINS") || "").split(",").some(function(entry) {
    return entry.trim().toLowerCase().replace(/\/+$/, "") === origin
  })
}

// Configure a pinned S3 client for user-supplied public hosts.
MiniAIngestOutbound.configureS3 = function(spec, options, client) {
  if (this.sourceOriginAllowed(spec.endpoint)) {
    client.getObj().setTimeout(10000, 15000, 15000)
    return
  }
  var p = this.parse(spec.endpoint)
  MiniAIngestAdapter.assert(p.scheme === "https", 400, "invalid_url", "Use HTTPS or configure an internal source origin")
  if (/^s3(?:[.-][a-z0-9.-]+)?\.amazonaws\.com(?:\.cn)?$/i.test(p.host)) {
    client.getObj().setTimeout(10000, 15000, 15000)
    return
  }

  var address = this.resolve(p.host)
  var dns = new JavaAdapter(Packages.okhttp3.Dns, {
    lookup: function(host) {
      if (String(host).toLowerCase() !== p.host.toLowerCase()) throw new java.net.UnknownHostException(String(host))
      return java.util.Collections.singletonList(address)
    }
  })
  client.httpClient = client.httpClient.newBuilder().dns(dns).proxy(java.net.Proxy.NO_PROXY)
    .followRedirects(false).followSslRedirects(false)
    .callTimeout(30000, java.util.concurrent.TimeUnit.MILLISECONDS).build()
  var builder = Packages.io.minio.MinioClient.builder().endpoint(spec.endpoint).httpClient(client.httpClient)
  if (spec.region) builder = builder.region(spec.region)
  if (options.accesskey) builder = builder.credentials(Packages.openaf.AFCmdBase.afc.dIP(options.accesskey), Packages.openaf.AFCmdBase.afc.dIP(options.secret))
  client.s3 = builder.build()
}

// Use the bounded outbound transport for public Browse API requests.
MiniAIngestOutbound.browseObject = function(endpoint, url, authorization) {
  if (this.sourceOriginAllowed(endpoint)) return __miniAIngestHttpOpen(url, authorization)
  var target = this.parse(url)
  MiniAIngestAdapter.assert(target.scheme === "https", 400, "invalid_url", "Use HTTPS or configure an internal source origin")
  var headers = authorization ? { Authorization: authorization } : {}
  var response = this.ok(this.once(target, "GET", __, headers, now() + this.timeoutMs), "Browse API")
  return { stream: new java.io.ByteArrayInputStream(response.bytes) }
}
