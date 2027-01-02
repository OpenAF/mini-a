// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/wiki/mini-a-ingest-outbound.js"))

// Keep the Studio transport entry point for source imports.
var WikiStudioOutbound = MiniAIngestOutbound

// Resolve a complete credential pair from one source. Never combine unrelated clients.
WikiStudio.youtubeClient = function(config) {
  if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(config.origin)) return
  var redirect = config.origin + "/oauth/youtube"
  var clientId = getEnv("STUDIO_YOUTUBE_CLIENT_ID")
  var secret = getEnv("STUDIO_YOUTUBE_CLIENT_SECRET")
  if (!clientId && !secret) {
    var web = WikiStudio.youtubeClientFile(config.home, redirect)
    if (!web) return
    clientId = web.client_id
    secret = web.client_secret
  }
  if (!isString(clientId) || !clientId.trim().length || !isString(secret) || !secret.trim().length) return
  return { clientId: clientId, clientSecret: secret, redirect: redirect }
}

// Accept Google's downloaded web-client JSON only from a private file under Studio home.
WikiStudio.youtubeClientFile = function(home, redirect) {
  var path = home + "/youtube-oauth.json"
  var file = new java.io.File(path)
  if (!file.isFile()) return
  try {
    WikiStudio.noLinks(path)
    var files = java.nio.file.Files
    var mode = String(java.nio.file.attribute.PosixFilePermissions.toString(files.getPosixFilePermissions(file.toPath())))
    if (!/^r[w-]-------$/.test(mode) || file.length() > 65536) return
    var web = JSON.parse(io.readFileString(path)).web
    if (isMap(web) && isArray(web.redirect_uris) && web.redirect_uris.includes(redirect)) return web
  } catch (ignore) {
    // Invalid local configuration must not break public imports or expose file contents.
    return
  }
}

// Advertise only public settings. The existing Studio origin owns the callback.
WikiStudio.youtubeOAuth = function(config) {
  var client = WikiStudio.youtubeClient(config)
  if (client) return { clientId: client.clientId, redirect: client.redirect }
}

// Use OpenAF's bounded, redirect-free exchange without starting its desktop loopback listener.
WikiStudio.youtubeToken = function(config, grant) {
  var settings = WikiStudio.youtubeClient(config)
  WikiStudio.assert(settings, 503, "youtube_disabled", "Configure Google OAuth for this Studio origin first.")
  WikiStudio.assert(isMap(grant) && isString(grant.code) && grant.code.length > 0 && grant.code.length <= 4096 &&
    isString(grant.verifier) && /^[A-Za-z0-9_-]{43}$/.test(grant.verifier), 400, "invalid_grant", "Restart Google sign-in.")
  ow.loadServer()
  WikiStudio.assert(ow.server.oauth && isFunction(ow.server.oauth.__exchange), 503, "oauth_unavailable",
    "Update OpenAF to a version with the OAuth token exchange helper.")
  var result
  try {
    result = ow.server.oauth.__exchange({
      clientId: settings.clientId, clientSecret: settings.clientSecret,
      tokenEndpointAuthMethod: "client_secret_post", tokenTimeoutMs: 15000
    }, "https://oauth2.googleapis.com/token", {
      grant_type: "authorization_code", code: grant.code, code_verifier: grant.verifier, redirect_uri: settings.redirect
    }, false)
  } catch (error) {
    WikiStudio.fail(502, "youtube_exchange", "Google sign-in failed. Check the client credentials and redirect URI, then sign in again.")
  }
  WikiStudio.assert(isString(result.access_token) && /^[A-Za-z0-9._~+\/-]+=*$/.test(result.access_token) &&
    /^Bearer$/i.test(result.token_type) && String(result.scope || "").split(/\s+/).includes("https://www.googleapis.com/auth/youtube.force-ssl"),
    403, "youtube_scope", "Sign in again and grant the requested YouTube permission.")
  return result.access_token
}

// Send the bearer only to the Data API. Never follow a redirect or expose a provider error body.
WikiStudio.youtubeData = function(path, token, raw) {
  var target = WikiStudioOutbound.parse("https://youtube.googleapis.com/youtube/v3/" + path)
  var res = WikiStudioOutbound.once(target, "GET", __, { Authorization: "Bearer " + token }, Date.now() + WikiStudioOutbound.timeoutMs)
  WikiStudio.assert(res.status !== 401, 401, "youtube_expired", "Google authorization expired. Sign in again.")
  WikiStudio.assert(res.status !== 403, 403, "youtube_forbidden",
    "YouTube denied access. Check caption editing permission, YouTube Data API enablement and quota.")
  WikiStudioOutbound.ok(res, "YouTube Data API")
  var text = String(new java.lang.String(res.bytes, "UTF-8"))
  if (raw) return text
  var data
  try { data = JSON.parse(text) } catch (ignore) {}
  WikiStudio.assert(isMap(data) && isArray(data.items), 502, "youtube_response", "Invalid YouTube Data API response.")
  return data.items
}

// Keep the grant local to one download. Only the normal caption document reaches staging.
WikiStudio.youtubeDownload = function(config, body) {
  var id = WikiStudioOutbound.videoId(body.video)
  var lang = String(body.lang || "en").trim()
  WikiStudio.assert(/^[a-zA-Z0-9_-]{1,20}$/.test(lang), 400, "invalid_language", "Invalid caption language code")
  var token = WikiStudio.youtubeToken(config, body.google)
  var items = WikiStudio.youtubeData("captions?part=snippet&videoId=" + id, token)
  var tracks = []
  items.forEach(function(item) {
    var snippet = item.snippet || {}
    if (snippet.videoId === id && snippet.status === "serving" && snippet.isDraft !== true &&
        isString(item.id) && item.id.length && isString(snippet.language)) {
      tracks.push({ language: snippet.language, source: snippet.trackKind === "ASR" ? "automatic" : "manual", id: item.id })
    }
  })
  var selected = WikiStudioOutbound.selectCaption(tracks, lang)
  var video = WikiStudio.youtubeData("videos?part=snippet&id=" + id, token)[0]
  WikiStudio.assert(video && video.id === id && isMap(video.snippet), 502, "youtube_response", "YouTube video metadata unavailable.")
  var srt = WikiStudio.youtubeData("captions/" + encodeURIComponent(selected.id) + "?tfmt=srt", token, true)
  var lines = []
  var timings = []

  // Preserve cue start times for Discovery citation links.
  srt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/).forEach(function(block) {
    var cue = block.trim().match(/^(?:\d+\n)?(\d+):(\d\d):(\d\d)[,.](\d{3})\s+-->[^\n]*\n([\s\S]+)$/)
    if (!cue) return
    lines.push(cue[5].replace(/\s+/g, " ").trim())
    timings.push(Number(cue[1]) * 3600000 + Number(cue[2]) * 60000 + Number(cue[3]) * 1000 + Number(cue[4]))
  })
  return WikiStudioOutbound.captionDocument(id, { title: video.snippet.title, author: video.snippet.channelTitle },
    selected, lines, timings, !config.reuseSnapshot)
}
