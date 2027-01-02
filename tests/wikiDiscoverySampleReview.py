"""Model review of bounded wiki samples, including restart and OpenAPI provenance."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

SCRIPT = r"""
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw" })
var cfg = runner.targetConfig()
var mode = getEnv("MODE")
var params = { runId: "review" }
var seen = []
var proposed = []

// Keep the normal policy, reservation, extraction and checkpoint paths. Replace only inference.
MiniADiscoveryModel.complete = function(config, model, body) {
  var context = JSON.parse(body.messages[1].content)
  var claims = []
  context.evidence.forEach(function(entry) {
    if (JSON.stringify(entry).includes("SECRET_PAGE")) throw new Error("unapproved excerpt")
    seen.push(entry.id)
    if (entry.candidate && mode === "spread") proposed.push(entry.id)
    if (entry.candidate && mode === "standard") {
      proposed.push(entry.candidate)
      claims.push({ id: entry.id, supported: true, confidence: 0.9 })
      claims.push({ id: entry.id, supported: false, confidence: 1 })
    }
    if (mode === "negative" && entry.excerpt.includes("QUIC")) {
      claims.push([entry.id, "QUIC", "uses", entry.id, "TLS", 0.9])
    }
    if (mode === "fragment" && entry.excerpt.includes("required")) {
      claims.push([entry.id, "required", "type", entry.id, "true", 0.9])
    }
    if (entry.candidate && mode === "api") {
      proposed.push(entry.candidate)
      claims.push({ id: entry.id, supported: true, confidence: 0.9 })
      claims.push([entry.id, entry.candidate.subject, "hasPath", entry.id, "/unrelated", 0.9])
    }
  })
  return { input: 120, output: 100, content: JSON.stringify({ claims: claims, gap: "No further facts" }) }
}

// Require each operation to succeed, even on runtimes that mask script exit codes.
function run(action, args) {
  var response = runner.execute(runner.spec(action, args), { confirm: true })
  if (!response.ok) throw new Error(action + ": " + response.error)
  return response
}

var results = []
if (mode !== "continue") {
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = active.profile
  var model = MiniADiscoveryProfile.manage(cfg, { action: "catalog" }).models.find(m => m.role === "lc")
  profile.sources[0].wiki.semantic = true
  profile.sources[0].wiki.exclude = ["Hidden"]
  profile.calls = 3
  profile.seconds = 90
  profile.exploration = { recipient: model.recipient, tokens: 48000, inputTokens: 14800, outputTokens: 768 }
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: active.revision, confirm: true })
  run("wiki.reindex")
  results.push(run("discovery.start", { runId: "review", goal: "Identify transport and API paths" }))
} else {
  var last = run("discovery.status", params)
  var stale = last.revision
  for (var i = 0; i < 8 && last.exploration.sampleCoverage.pendingReview; i++) {
    last = run("discovery.refresh", { runId: "review", reprocess: true, revision: last.revision })
    results.push(last)
  }
  var rejected = runner.execute(runner.spec("discovery.refresh", { runId: "review",
    reprocess: true, revision: stale }), { confirm: true })
  if (rejected.ok || rejected.error !== "revision_conflict") throw new Error(JSON.stringify(rejected))
}
print("RESULT " + JSON.stringify({ seen: seen, results: results, proposed: proposed }))
"""


def exercise(base, mode):
    env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
    env.update(ROOT=str(base / "wiki"), MINIA_DISCOVERY_DIR=str(base / "state"), MODE=mode,
               OAF_LC_MODEL=json.dumps(dict(type="openai", url="http://127.0.0.1:1", key="fake", model="fixture")))
    output = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=120)
    result = [json.loads(line[7:]) for line in output.splitlines() if line.startswith("RESULT ")]
    assert len(result) == 1, output[-1500:]
    return result[0]


with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    wiki = base / "wiki"
    (wiki / "Hidden").mkdir(parents=True)
    (wiki / "Hidden/private.md").write_text("# SECRET_PAGE")
    for page in range(5):
        (wiki / f"spec{page}.md").write_text("".join(
            f"## Section {n}\n\nTransport details for protocol {page} section {n}.\n\n" for n in range(40)))
    first = exercise(base, "start")
    rest = exercise(base, "continue")
    windows = first["results"] + rest["results"]
    assert first["seen"] + rest["seen"] == list(range(160)), windows[-1]
    assert [w["exploration"]["inspected"] for w in windows] == [36, 72, 108, 144, 160]
    for i, window in enumerate(windows):
        details = window["exploration"]
        coverage = details["sampleCoverage"]
        assert details["truncated"] and window["status"] == "completed" and not window["failures"]
        assert coverage["remaining"] == 160 - details["inspected"] and coverage["refreshesLeft"] == 8 - i
        assert coverage["complete"] == (i == 4) and coverage["pendingReview"] == (i != 4)
        assert window["modelCalls"] <= 3 and window["budget"]["childTokens"] <= 48000
        assert not i or window["reused"] == 160

with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    wiki = base / "wiki"
    wiki.mkdir()
    api = {"openapi": "3.0.4", "paths": {
        "/pet/{petId}": {"get": {"description": "Compare /unrelated", "operationId": "getPetById"}},
        "/other": {"get": {"operationId": "duplicate"}},
        "/another": {"put": {"operationId": "duplicate"}}}}
    # Only managed JSON pages qualify for structured extraction.
    front = "---\ningest_source_key: " + "a" * 40 + "\n---\n"
    (wiki / "petstore.md").write_text(front + "# Petstore\n\n```json\n" + json.dumps(api, indent=2) + "\n```\n")
    # A preceding method separates POST from the path key. Its local schema reference is visible.
    order = {"openapi": "3.0.4", "paths": {"/store/order": {"get": {}, "post": {
        "operationId": "placeOrder", "description": "Compare /unrelated",
        "requestBody": {"content": {"application/json": {"schema": {"$ref": "#/components/schemas/Order"}}}}
    }}}, "components": {"schemas": {"Order": {"type": "object"}}}}
    header = front.replace("a" * 40, "b" * 40)
    (wiki / "order.md").write_text(header + "# Order\n\n```json\n" + json.dumps(order) + "\n```\n")
    result = exercise(base, "api")
    assert sorted(result["proposed"], key=lambda row: row["subject"]) == [
        {"subject": "getPetById", "predicate": "hasPath", "object": "/pet/{petId}"},
        {"subject": "placeOrder", "predicate": "requestSchema", "object": "Order"}
    ], result["proposed"]
    claims = result["results"][0]["exploration"]["claims"]
    assert claims["accepted"] == 2 and claims["reasons"] == {"statement_mismatch": 2}, claims

with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    wiki = base / "wiki"
    wiki.mkdir()
    api = {"openapi": "3.0.4", "paths": {"/pet": {"post": {"requestBody": {"required": True}}}}}
    (wiki / "petstore.md").write_text(front + "# Petstore\n\n```json\n" + json.dumps(api) + "\n```\n")
    claims = exercise(base, "fragment")["results"][0]["exploration"]["claims"]
    assert claims["accepted"] == 0 and claims["reasons"] == {"statement_mismatch": 1}, claims

with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    wiki = base / "wiki"
    wiki.mkdir()
    (wiki / "rfc9114.md").write_text("QUIC also\n   incorporates TLS 1.3 ([TLS]) at the transport layer.\n")
    (wiki / "rfc9112.md").write_text("     BWS = <BWS, see [HTTP], Section 5.6.3>\n")
    (wiki / "rfc9113.md").write_text('HTTP/2 over TLS uses the "h2" protocol identifier.\n')
    result = exercise(base, "standard")
    assert sorted(result["proposed"], key=lambda row: row["subject"]) == [
        {"subject": "BWS", "predicate": "references", "object": "HTTP"},
        {"subject": "HTTP/2 over TLS", "predicate": "uses", "object": '"h2" protocol identifier'},
        {"subject": "QUIC", "predicate": "incorporates", "object": "TLS 1.3"}
    ], result["proposed"]
    claims = result["results"][0]["exploration"]["claims"]
    assert claims["accepted"] == 3 and claims["reasons"] == {"statement_mismatch": 3}, claims

with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    wiki = base / "wiki"
    wiki.mkdir()
    (wiki / "rfc9999.md").write_text("QUIC uses TLS only if configured. QUIC does not use TLS. QUIC uses TLS")
    claims = exercise(base, "negative")["results"][0]["exploration"]["claims"]
    assert claims["accepted"] == 0 and claims["reasons"] == {"statement_mismatch": 1}, claims
with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    wiki = base / "wiki"
    wiki.mkdir()
    # Three high-ranked statements would otherwise compete in the first batch.
    (wiki / "rfc9114.md").write_text(
        "QUIC incorporates TLS 1.3.\n\n## Second\n\nHTTP/3 provides transport for HTTP semantics.\n\n"
        "## Third\n\nQPACK uses separate unidirectional streams to modify state, while encoded fields refer to")
    (wiki / "rfc9112.md").write_text("".join(
        f"## Section {n}\n\nOther prose for section {n}.\n\n" for n in range(32)))
    result = exercise(base, "spread")
    assert result["proposed"] == [0, 12, 24], result["proposed"]
    assert result["seen"] == list(range(35)), result["seen"]

print("PASS: 160 saved excerpts, restart, revision checks, OpenAPI and RFC review")
