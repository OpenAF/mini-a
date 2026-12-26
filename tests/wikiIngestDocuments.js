// Run with oaf -f tests/wikiIngestDocuments.js from the Mini-A checkout.
var local = String(new java.io.File(".").getCanonicalPath())
loadLib(local + "/js/mini-a-paths.js")
__miniAPackageRoot = __miniAResolvePackageRoot(local)
global.__mini_a_ingest_lib_mode = true
loadLib(__miniAPath("js/wiki/mini-a-ingest.js"))
loadLib(__miniAPath("js/wiki/mini-a-ingest-mcp.js"))

function requireThat(value, detail) {
  if (!value) throw new Error(detail)
}

// Exercise the real redirect loop without contacting YouTube.
var originalOnce = MiniAIngestOutbound.once
var watchUrl = "https://www.youtube.com/watch?v=abcdefghijk"
var redirects = ["/watch", "https://WWW.YOUTUBE.COM/next"]
var visited = []
try {
  // Record each request so a refused redirect cannot silently reach its target.
  MiniAIngestOutbound.once = function(parsed) {
    visited.push(parsed.href)
    if (redirects.length === 0) return { status: 200, headers: {} }
    return { status: 302, headers: { location: redirects.shift() } }
  }

  var response = MiniAIngestOutbound.request(watchUrl, { sameHost: true })
  requireThat(response.status === 200 && visited.length === 3, "Same-host redirects should succeed")

  // Report only the hosts, even if the redirect includes sensitive query parameters.
  redirects.push("https://consent.youtube.com/continue?token=private")
  var blocked
  try {
    MiniAIngestOutbound.request(watchUrl, { sameHost: true })
  } catch (e) {
    blocked = e
  }
  requireThat(blocked && blocked.status === 403 && blocked.code === "outbound_blocked" && visited.length === 4,
    "Cross-host redirect should be blocked before the next request")
  requireThat(blocked.message === "Cross-host redirect refused (www.youtube.com -> consent.youtube.com)",
    "Redirect error should identify only the hosts")

  // Identify Google's challenge without following it or exposing the continuation URL.
  redirects.push("https://www.google.com/sorry/index?continue=private")
  var challenge
  try {
    MiniAIngestOutbound.youtube("abcdefghijk", "en", false)
  } catch (e) {
    challenge = e
  }
  requireThat(challenge && challenge.status === 403 && challenge.code === "outbound_blocked" && visited.length === 5,
    "YouTube verification should stop at the watch page")
  requireThat(/unusual traffic check/.test(challenge.message) && !/private/.test(challenge.message),
    "YouTube verification should explain the challenge without leaking the redirect query")
} finally {
  MiniAIngestOutbound.once = originalOnce
}

// A page with usable metadata needs just the watch page and its caption track.
try {
  var embeddedCalls = []
  var embeddedInfo = {
    videoDetails: { videoId: "abcdefghijk", title: "Test }; title" },
    playabilityStatus: { status: "OK" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [
      { languageCode: "en", baseUrl: "https://www.youtube.com/api/timedtext?v=abcdefghijk&fmt=srv3" }
    ] } }
  }
  MiniAIngestOutbound.once = function(parsed, method, data, headers) {
    embeddedCalls.push(parsed.path)
    requireThat(method === "GET" && !headers?.Authorization, "Public downloads must not send OAuth credentials")
    var page = "<script>var ytInitialPlayerResponse = " + JSON.stringify(embeddedInfo) + ";</script>"
    var captions = JSON.stringify({ events: [{ tStartMs: 1200, segs: [{ utf8: "Embedded cue" }] }] })
    return { status: 200, headers: {}, bytes: MiniAIngestAdapter.bytes(parsed.path.includes("/watch?") ? page : captions) }
  }
  var document = MiniAIngestOutbound.youtube("abcdefghijk", "en", false)
  requireThat(embeddedCalls.length === 2 && embeddedCalls[1] === "/api/timedtext?v=abcdefghijk&fmt=json3" &&
    document.markdown.includes("Embedded cue") && document.captions.timings[0] === 1200, "Watch metadata should avoid the player POST")
  embeddedInfo.captions.playerCaptionsTracklistRenderer.captionTracks[0].baseUrl += "&exp=xpe"
  var proofError
  try {
    MiniAIngestOutbound.youtube("abcdefghijk", "en", false)
  } catch (error) {
    proofError = error
  }
  requireThat(proofError?.code === "youtube_unavailable" && embeddedCalls.length === 3, "Skip proof-bound captions")
  embeddedInfo.playabilityStatus.status = "LOGIN_REQUIRED"
  var denied
  try {
    MiniAIngestOutbound.youtube("abcdefghijk", "en", false)
  } catch (error) {
    denied = error
  }
  requireThat(denied?.code === "youtube_unavailable" && embeddedCalls.length === 4, "Stop at an explicit sign-in challenge")
} finally {
  MiniAIngestOutbound.once = originalOnce
}

var root = io.createTempDir("ingest_documents")
var originalMcp = MiniAIngestAdapter.openMcp, originalRequest = MiniAIngestOutbound.request
var calls = 0, label = "First", toolFailure = ""
var caption = "First caption", empty = false, foreign = false

// Use a counting client so validation and recovery can be checked independently of transport retries.
MiniAIngestAdapter.openMcp = function() {
  return {
    initialize: function() {},
    listTools: function() {
      return { tools: [{ name: "report", inputSchema: {
        type: "object", required: ["query"], properties: { query: { type: "string" } }
      } }] }
    },
    callTool: function() {
      calls++
      if (toolFailure === "timeout") throw new Error("timed out")
      if (toolFailure === "unsupported") return { content: [{ type: "image" }] }
      if (toolFailure === "text") return { content: [{ type: "text", text: "# Tool report\n\nPlain text output" }] }
      return { structuredContent: { rows: [{ label: label, private: "excluded" }, { label: "Second" }] } }
    },
    destroy: function() {}
  }
}

// Supply a watch page, player response and caption track at the transport boundary.
MiniAIngestOutbound.request = function(url, options) {
  var body
  if (url.indexOf("/watch?") >= 0) body = '{"INNERTUBE_API_KEY":"fixture-key","INNERTUBE_CLIENT_VERSION":"1"}'
  else if (url.indexOf("/player?") >= 0) {
    var host = foreign ? "example.org" : "www.youtube.com"
    body = JSON.stringify({
      playabilityStatus: { status: "OK" },
      videoDetails: { videoId: "abcdefghijk", title: "Test video" },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [
        { languageCode: "pt", kind: "asr", baseUrl: "https://" + host + "/api/timedtext?track=asr" },
        { languageCode: "pt-BR", baseUrl: "https://" + host + "/api/timedtext?track=manual" }
      ] } }
    })
  } else {
    requireThat(url.indexOf("track=manual") >= 0, "Manual language variant should win")
    body = JSON.stringify({ events: empty ? [] : [{ segs: [{ utf8: caption }] }] })
  }
  return { status: 200, headers: {}, bytes: MiniAIngestAdapter.bytes(body) }
}

var run = function(options) {
  return new MiniAIngest(merge({
    wikiroot: root, usewiki: true, ingestmode: "normalize", wikiretrievalv2: false
  }, options), function() {}).run()
}

try {
  var mcp = { ingestsource: "fixture", ingesttype: "mcp", ingesttool: "report",
    ingestargs: { query: "sample" }, ingestselection: [[0, "rows", "label"]],
    mcp: { id: "fixture", type: "dummy" } }
  var result = run(merge(clone(mcp), { ingestdryrun: true }))
  requireThat(result.ok && result.planned_call.call_executed === false && calls === 0, "MCP dry-run invoked the tool or failed " + stringify(result.failed))
  result = run(merge(clone(mcp), { ingestargs: { query: 42 } }))
  requireThat(!result.ok && calls === 0, "Invalid arguments reached the tool")
  result = run(mcp)
  requireThat(result.ok && result.written.length === 1 && calls === 1, "MCP import failed " + stringify(result.failed))
  var page = result.written[0], markdown = io.readFileString(root + "/" + page)
  requireThat(markdown.indexOf("First") >= 0 && markdown.indexOf("Second") >= 0 && markdown.indexOf("excluded") < 0, "Nested array projection failed")
  result = run(mcp)
  requireThat(result.ok && result.skipped_unchanged === 1 && calls === 2, "Unchanged tool result wrote a page")
  label = "Updated"
  result = run(mcp)
  requireThat(result.ok && result.written[0] === page && calls === 3, "Changed result failed to update the same page")
  result = run(merge(clone(mcp), { ingestargs: { query: "another" } }))
  requireThat(result.ok && result.written.length === 1 && result.written[0] !== page, "Different arguments reused the page")
  result = run(merge(clone(mcp), { ingestselection: [[0, "missing"]] }))
  requireThat(!result.ok && result.failed[0].error.indexOf("missing") >= 0, "Missing fields were silently ignored")
  toolFailure = "timeout"
  var before = calls
  result = run(mcp)
  requireThat(!result.ok && calls === before + 1 && io.fileExists(root + "/" + page), "Timeout retried the call or removed the page")
  toolFailure = "unsupported"
  result = run(mcp)
  requireThat(!result.ok, "Unsupported content was imported")
  before = calls
  result = run(merge(clone(mcp), { ingestprune: true }))
  requireThat(!result.ok && calls === before && io.fileExists(root + "/" + page), "Prune invoked a single-document source")

  toolFailure = ""
  label = "Recovered"
  var interrupted = new MiniAIngest(merge(clone(mcp), {
    wikiroot: root, usewiki: true, ingestmode: "normalize", wikiretrievalv2: false
  }), function() {})
  interrupted._applyJournal = function() { throw new Error("Injected pause before applying pages") }
  result = interrupted.run()
  requireThat(!result.ok && result.recovery_pending && calls === before + 1, "MCP journal was not left recoverable")
  before = calls
  result = run(mcp)
  requireThat(result.ok && result.recovery_only && calls === before, "Recovery invoked the MCP tool again")

  toolFailure = "text"
  result = run(merge(clone(mcp), { ingestselection: null, ingestargs: { query: "plain text" } }))
  requireThat(result.ok && result.written.length === 1 && io.readFileString(root + "/" + result.written[0]).indexOf("Plain text output") >= 0,
    "Whole-result text import failed")

  var youtube = { ingestsource: "https://youtu.be/abcdefghijk", ingestlang: "pt" }
  result = run(youtube)
  requireThat(result.ok && result.type === "youtube" && result.written.length === 1, "Caption import failed " + stringify(result.failed))
  var videoPage = result.written[0]
  result = run(merge(clone(youtube), { ingestsource: "abcdefghijk", ingesttype: "youtube" }))
  requireThat(result.ok && result.skipped_unchanged === 1, "Bare ID and URL did not resolve to the same transcript")
  requireThat(new MiniAIngest({ ingesttype: "url" })._resolveSourceType(youtube.ingestsource) === "url", "Explicit URL type lost precedence")
  caption = "Second caption"
  result = run(merge(clone(youtube), { ingestsource: "https://www.youtube.com/shorts/abcdefghijk" }))
  requireThat(result.ok && result.written[0] === videoPage, "Changed captions failed to update the same page")
  result = run(merge(clone(youtube), { ingestlang: "en" }))
  requireThat(!result.ok && result.failed[0].error.indexOf("No captions") >= 0, "Missing captions were silently ignored")
  empty = true
  result = run(youtube)
  requireThat(!result.ok && io.fileExists(root + "/" + videoPage), "Empty captions replaced the previous page")
  foreign = true
  result = run(youtube)
  requireThat(!result.ok && result.failed[0].error.indexOf("unexpected caption URL") >= 0, "Unexpected caption host was accepted")
  print("Wiki MCP and YouTube ingestion checks passed")
} catch (e) {
  printErr(e)
  exit(1)
} finally {
  MiniAIngestAdapter.openMcp = originalMcp
  MiniAIngestOutbound.request = originalRequest
  io.rm(root)
}
