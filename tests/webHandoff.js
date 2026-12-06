// Signed cross-site goal handoff (POST /handoff) with real JVM crypto; no model or listener.
// Run: oaf -f tests/webHandoff.js
load("mini-a.js")
loadLib(__miniAPath("js/web/mini-a-web-handoff.js"))
var checks = 0
function check(value, message) { checks++; if (!value) throw new Error(message) }
function rejects(fn, message) { var failed = false; try { fn() } catch(e) { failed = true }; check(failed, message) }

var secret = "handoff-shared-secret-123"
var nonceN = 0
function signed(prompt, tsSec, nonce) {
  var ts = String(isDef(tsSec) ? tsSec : Math.floor(now() / 1000))
  nonce = nonce || ("0123456789abcdef" + String(1000 + nonceN++))
  return { prompt: prompt, ts: ts, nonce: nonce, sig: MiniAWebHandoff._hmac(secret, "mini-a-handoff|" + ts + "|" + nonce + "|" + prompt) }
}
function post(params, headers) { return { method: "POST", uri: "/handoff", params: params, header: headers || { origin: "https://search.example" } } }

// Disabled by default
MiniAWebHandoff.init({})
check(MiniAWebHandoff.handle(post(signed("x"))).status === 404, "disabled without secret")

// Configuration validation
rejects(function() { MiniAWebHandoff.init({ webhandoffsecret: "short", webhandofforigins: "https://a.example" }) }, "short secret")
rejects(function() { MiniAWebHandoff.init({ webhandoffsecret: secret }) }, "origins required")
;["*", "https://a.example/path", "https://*.example", "ftp://a.example"].forEach(function(o) {
  rejects(function() { MiniAWebHandoff.init({ webhandoffsecret: secret, webhandofforigins: o }) }, "reject origin " + o)
})
var config = MiniAWebHandoff.init({ webhandoffsecret: secret, webhandofforigins: "https://SEARCH.example:443, http://localhost:8090", webhandoffttl: 5 })
check(config.origins[0] === "https://search.example" && config.origins[1] === "http://localhost:8090", "normalize origins")
check(config.ttl === 30, "ttl clamped to 30s minimum")

// Valid handoff renders a draft-only page
var ok = MiniAWebHandoff.handle(post(signed("find </script><b>the report</b>")))
check(ok.status === 200 && ok.mimetype === "text/html", "valid handoff")
check(ok.data.indexOf("</script><b>") < 0, "prompt escaped for script context")
check(ok.data.indexOf("mini_a_handoff_draft") > 0, "stores draft in sessionStorage")
check(ok.data.indexOf("location.replace") > 0 && ok.data.indexOf("prompt=") < 0, "no prompt in URL")
check(/frame-ancestors 'none'/.test(ok.header["Content-Security-Policy"]), "not frameable")
check(ok.header["Cache-Control"] === "no-store", "not cached")

// Rejections
check(MiniAWebHandoff.verify(post(signed("x"), { origin: "https://evil.example" })) === "origin not allowed", "foreign origin")
check(MiniAWebHandoff.verify(post(signed("x"), {})) === "origin not allowed", "missing origin")
check(MiniAWebHandoff.verify(post(signed("x"), { referer: "http://localhost:8090/search" })) === "ok", "referer fallback")
var tampered = signed("x"); tampered.prompt = "y"
check(MiniAWebHandoff.verify(post(tampered)) === "bad signature", "tampered prompt")
check(MiniAWebHandoff.verify(post(signed("x", Math.floor(now() / 1000) - 120))) === "expired", "expired")
check(MiniAWebHandoff.verify(post(signed("x", Math.floor(now() / 1000) + 120))) === "expired", "future")
var once = signed("x")
check(MiniAWebHandoff.verify(post(once)) === "ok", "first use")
check(MiniAWebHandoff.verify(post(once)) === "replayed", "replayed nonce")
check(MiniAWebHandoff.verify(post(signed(new Array(9000).join("a")))) === "invalid prompt length", "oversized prompt")
check(MiniAWebHandoff.verify(post(signed("   "))) === "invalid prompt length", "blank prompt")
check(MiniAWebHandoff.verify(post({ prompt: "x", ts: "1", nonce: "zz", sig: "00" })) === "malformed fields", "malformed")
check(MiniAWebHandoff.handle(post(tampered)).status === 403, "rejected status")
check(MiniAWebHandoff.handle({ method: "GET", uri: "/handoff", params: {}, header: {} }).status === 405, "GET not allowed")

print("webHandoff: " + checks + " checks passed")
