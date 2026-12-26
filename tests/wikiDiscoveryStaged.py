"""Exercise sealed file preparation and Discovery through the public runner."""
import hashlib
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
import json
import os
import subprocess
import tempfile
from pathlib import Path
from types import SimpleNamespace
from wikiDiscovery import setup, invoke

PREPARE = r'''
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-discovery.js")
load("js/studio/wiki-studio-registry.js")
load("js/studio/wiki-studio-sources.js")
var policy = io.readFileJSON(getEnv("MINIA_DISCOVERY_PROFILE"))
var cfg = { root: policy.root, access: "rw" }
var home = policy.root + "-studio"
var binding = { home: home, wikiId: "test" }
var id = "manual"
var revision = genUUID()
var dir = home + "/sources/uploads/" + revision
var root = dir + "/files"
WikiStudio.atomic(home + "/registry.json", { version: 1, wikis: [
  { id: "test", root: cfg.root, enabled: true, backend: "fs", identity: WikiStudio.identity(cfg.root) }
] })
WikiStudio.privateDir(root + "/docs")
io.writeFileString(root + "/docs/a.md", "# Orders\nInvoice requires Payment\n~~~\n# Example only\n~~~\n" + "# More\n".repeat(16))
io.writeFileString(root + "/docs/b.txt", "Payment precedes Delivery\n" + "x".repeat(28000) + "\nSettlement requires Audit\n")
io.writeFileString(root + "/manual.adoc", "= Billing\n\ninclude::part.inc[]\n")
io.writeFileString(root + "/part.inc", "Payment requires Review\n")
io.writeFileString(root + "/hidden.md", "Never requires Exposure\n")
io.writeFileString(root + "/info.json", JSON.stringify({ order: "123" }))
var bitmap = new java.awt.image.BufferedImage(4, 4, java.awt.image.BufferedImage.TYPE_INT_RGB)
javax.imageio.ImageIO.write(bitmap, "png", new java.io.File(root + "/diagram.png"))
bitmap.flush()
var files = WikiStudio.scanSource({}, root, false, false)
var inventory = WikiStudio.fingerprint(files)
var selection = Object.assign({}, binding, { sourceId: id, revision: revision, inventory: inventory, include: ["docs"] })
WikiStudio.atomic(dir + "/sealed.json", { wikiId: "test", sourceId: id, checksum: inventory })
WikiStudio.atomic(home + "/sources/records/test/manual.json", {
  id: id, wikiId: "test", staging: root, files: files, inventoryChecksum: inventory, revision: revision, type: "upload", adhoc: !policy.sources[0].stagedSource
})
var preview = MiniADiscoveryStaged.manage(cfg, { action: "stagePreview", selection: selection })
if (preview.files.length !== 2 || preview.excluded !== 5) throw "Invalid selection"
// A one-time upload needs a separate retention decision.
if (!policy.sources[0].stagedSource) {
  var refused = false
  try {
    MiniADiscoveryStaged.manage(cfg, { action: "stagePrepare", selection: selection, confirm: true })
  } catch (error) {
    refused = error.discoveryCode === "confirmation_required"
  }
  if (!refused) throw "Ad-hoc source retained without consent"
  selection.keep = true
}
var prepared = MiniADiscoveryStaged.manage(cfg, { action: "stagePrepare", selection: selection, confirm: true })
// The host session, never a request parameter, controls snapshot reuse.
if (!prepared.stagedSource.previous) {
  // Reserve on-demand capacity even when earlier sources fill the initial window.
  var x = MiniADiscoveryExploration.begin(null, { observations: [] }, [], [], false, "fixture", true)
  var many = Array(2048).fill({ source: "input" })
  MiniADiscoveryExploration.accept({ exploration: x }, {
    page: { path: "long.md", revision: "r", passageIds: [] }, source: { id: "input" }, samples: many
  }, {})
  if (!x.truncated || x.samples.length !== 2016) throw "Missing passage reserve"
  var session = "first"
  var scoped = Object.assign({}, cfg, { studioBinding: binding, discoveryAuthorization: { scope: function() { return session } } })
  var isolated = MiniADiscoveryStaged.manage(scoped, { action: "stagePrepare", selection: selection, confirm: true })
  var source = { id: "input", domain: "test", stagedSource: isolated.stagedSource }
  var plan = { tasks: [], inspected: 0, pages: 0 }
  MiniADiscoveryStaged.inventory(scoped, source, plan, {})
  var outline = MiniADiscoveryStaged.browse(plan.tasks, { op: "outline", file: 0 }, now() + 5000)
  if (outline.listing[0][1] !== "Orders") throw "Missing outline"
  session = "second"
  var deniedScope = false
  try {
    MiniADiscoveryStaged.inventory(scoped, source, plan, {})
  } catch (error) {
    deniedScope = error.discoveryCode === "scope_denied"
  }
  if (!deniedScope) throw "Session isolation failed"
}
// Include dependencies must also be authorized by the selection.
var manual = Object.assign({}, binding, { sourceId: id, revision: revision, inventory: inventory, include: ["manual.adoc"] })
var blocked = false
try {
  MiniADiscoveryStaged.manage(cfg, { action: "stagePrepare", selection: manual, confirm: true })
} catch (error) {
  blocked = true
}
if (!blocked) throw "Unselected include was read"
manual.include.push("part.inc")
var included = MiniADiscoveryStaged.manage(cfg, { action: "stagePrepare", selection: manual, confirm: true })
var doc = WikiStudio.json(dir + "/discovery/" + included.stagedSource.digest + ".json").files[0]
if (!doc.dependencies["part.inc"] || !doc.text.includes("Payment requires Review")) throw "Include not cited"
// Inspect a real PNG with a counted, local stub. Preview never spends a call.
var calls = 0
MiniAIngest.prototype._imageModelConfig = function() {
  return { config: { type: "fixture", model: "image", url: "https://example.test:9443/model?key=private" } }
}
MiniAIngest.prototype._describeImage = function(request) {
  calls++
  if (!request.rawBytes) throw "Missing pinned image"
  return "Orders diagram"
}
var extra = Object.assign({}, selection, { include: ["diagram.png", "info.json"] })
var skipped = MiniADiscoveryStaged.manage(cfg, { action: "stagePreview", selection: extra })
if (skipped.deferred.length !== 1 || calls) throw "Vision should be off"
extra.visionCalls = 1
var plan = MiniADiscoveryStaged.manage(cfg, { action: "stagePreview", selection: extra })
if (plan.vision.label !== "fixture/image at example.test:9443") throw "Invalid recipient label"
var denied = false
try {
  MiniADiscoveryStaged.manage(cfg, { action: "stagePrepare", selection: extra, confirm: true })
} catch (error) {
  denied = error.discoveryCode === "vision_consent_required"
}
if (!denied || calls) throw "Recipient was not reviewed"
extra.recipient = plan.vision.recipient
var approved = { action: "stagePrepare", selection: extra, confirm: true }
var images = MiniADiscoveryStaged.manage(cfg, approved)
var replay = MiniADiscoveryStaged.manage(cfg, approved)
if (calls !== 1 || images.stagedSource.digest !== replay.stagedSource.digest) throw "Unexpected vision replay"
policy.publish = false
policy.sources = [{ id: "manual", domain: "billing", publicRelease: true, inventory: true, stagedSource: prepared.stagedSource }]
// A missing snapshot must not be accepted as a managed profile draft.
var invalid = JSON.parse(JSON.stringify(policy))
invalid.sources[0].stagedSource.digest = "0".repeat(64)
MiniADiscovery.validateProfile(cfg, JSON.parse(JSON.stringify(policy)))
var rejected = false
try {
  MiniADiscovery.validateProfile(cfg, invalid)
} catch (error) {
  rejected = true
}
if (!rejected) throw "Missing snapshot accepted"
if (prepared.stagedSource.previous) {
  var revoke = Object.assign({}, selection, { previous: prepared.stagedSource, retainPrevious: false })
  var fresh = MiniADiscoveryStaged.manage(cfg, { action: "stagePrepare", selection: revoke, confirm: true })
  if (fresh.stagedSource.digest !== prepared.stagedSource.digest || fresh.stagedSource.previous) throw "History retained"
}
io.writeFileJSON(getEnv("MINIA_DISCOVERY_PROFILE"), policy)
'''

class Model(BaseHTTPRequestHandler):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        context = json.loads(request["messages"][1]["content"])
        self.server.requests.append(context)
        evidence = context["evidence"]
        if len(self.server.requests) == 1:
            assert len(context["stagedFiles"]) == 2, context.keys()
            assert "Settlement" not in str(evidence)
            result = dict(readresult=dict(op="searchFiles", pattern="Settlement"))
        elif len(self.server.requests) == 2:
            a = next(item["id"] for item in evidence if "Invoice" in item["excerpt"])
            b = next(item["id"] for item in evidence if "Settlement" in item["excerpt"])
            result = dict(finish=True, claims=[[a, "Invoice", "precedes", b, "Settlement", .85]])
        else:
            result = dict(finish=True, claims=[], gap="No more claims")
        data = json.dumps(dict(model="fixture", choices=[dict(finish_reason="stop",
            message=dict(role="assistant", content=json.dumps(result)))],
            usage=dict(prompt_tokens=310, completion_tokens=120, total_tokens=430))).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def autonomous(path):
    original = path.read_text()
    policy = json.loads(original)
    with ThreadingHTTPServer(("127.0.0.1", 0), Model) as server:
        server.requests = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/v1/chat/completions"
        config = dict(model="fixture", url=url, inputTokens=8192, outputTokens=256,
                      terms=[], enforcedLimits=True, zeroCost=True)
        recipient = hashlib.sha256(json.dumps(["fixture", url], separators=(",", ":")).encode()).hexdigest()
        policy.update(exploration=dict(recipient=recipient))
        path.write_text(json.dumps(policy))
        with patch.dict(os.environ, MINIA_DISCOVERY_WIKI_MODEL=json.dumps(config)):
            result, query = invoke(path, ["start", dict(runId="assisted", goal="Trace orders")],
                                   ["query", dict(runId="assisted", view="ontology")])
        assert server.requests and "Exposure" not in json.dumps(server.requests), result
        assert result["exploration"].get("fileReads") == 1, str(result)[:1200]
        assert any(o.get("witness", {}).get("staged", {}).get("start", 0) > 25600 and o["staged"]
                   for o in query["evidence"]), str(result)[:1200]
        server.shutdown()
    path.write_text(original)


def manager(path):
    # Exercise the actual WikiMan prompts with a scripted terminal adapter.
    script = r"""
global.__mini_a_wikiman_lib_mode = true
load("js/session/mini-a-wikiman.js")
load("js/wiki/mini-a-discovery.js")
var cfg = { root: getEnv("FIXTURE_ROOT"), access: "rw" }
var choices = [2, 1, 5, 0, 1, 0, 1]
var answers = ["manual", "billing", cfg.root + "-studio", "test", "docs", "-", "-", "2", "0"]
var ui = {
  choose: function(prompt, labels) {
    if (!choices.length) return -1
    var choice = choices.shift()
    print(prompt + " " + labels[choice])
    return choice
  },
  ask: function(prompt) { return answers.shift() },
  print: function(value) { if (isString(value)) print(value) }
}
var initial = MiniADiscoveryProfile.manage(cfg, { action: "get" })
new MiniAWikiMan({ wikiroot: cfg.root, wikiaccess: "rw" }, ui).manageDiscovery(cfg, initial)
var saved = MiniADiscoveryProfile.manage(cfg, { action: "get" })
if (!saved.profile.sources[1]?.stagedSource || answers.length || choices.length) throw "Picker failed"
print("WikiMan staged selection passed")
"""
    env = dict(os.environ, MINIA_DISCOVERY_DIR=str(path.parent / "managed"), FIXTURE_ROOT=str(path.parent / "wiki"))
    env.pop("MINIA_DISCOVERY_PROFILE", None)
    output = subprocess.check_output(["oaf", "-c", script], env=env, text=True)
    assert "WikiMan staged selection passed" in output, output


with tempfile.TemporaryDirectory() as folder:
    path = setup(folder, SimpleNamespace(server_port=1))
    env = dict(os.environ, MINIA_DISCOVERY_PROFILE=str(path))
    subprocess.run(["oaf", "-c", "var WikiStudioServer = function() {}\n" + PREPARE], env=env, check=True)
    assert "stagedSource" in path.read_text()
    grant = json.loads(path.read_text())["sources"][0]["stagedSource"]
    selected = dict(grant, include=["docs"], maxFiles=1)
    selected.pop("digest")
    listing = subprocess.check_output(["ojob", "utils/wikiDiscoveryProfile.yaml", "wikiroot=" + str(path.parent / "wiki"),
                                       "staged=" + json.dumps(selected)], text=True)
    assert "file_limit" in listing and "hidden.md" not in listing, listing
    preview, result, repeat, query = invoke(path, ["preview"], ["start"], ["start"], ["query", {"subject": "Invoice"}])
    assert len(preview.get("eligible", [])) == 2, preview
    assert result == repeat and result["explored"] == 2 and result["calls"] == 0, result
    assert [f.name for f in (path.parent / "wiki").rglob("*") if f.is_file()] in ([], ["writer.lock"])
    assert not result["failures"] and not list((path.parent / "wiki").rglob("*.md")), result
    state = json.loads(next((path.parent / "state").glob("*.json")).read_text())
    assert {o["staged"]["path"] for o in state["observations"]} == {"docs/a.md", "docs/b.txt"}, state
    assert all(o["support"] == "candidate" for o in state["observations"])
    assert "Exposure" not in json.dumps(state)
    assert all(o.get("objectLabel") != "Example only" for o in state["observations"])
    assert any(r.get("truncated") and r["file"] == "docs/a.md" for r in result["rounds"]), result
    assert query["evidence"][0]["staged"]["line"] == 2
    # The text is still intact. A forged line number must invalidate the citation.
    checkpoint = next((path.parent / "state").glob("*.json"))
    original_checkpoint = checkpoint.read_bytes()
    state["observations"][0]["staged"]["line"] += 1
    checkpoint.write_text(json.dumps(state))
    invalid, = invoke(path, ["query"])
    assert invalid.get("error") == "staged_evidence_changed", invalid
    checkpoint.write_bytes(original_checkpoint)
    manager(path)
    autonomous(path)
    # Resume in a fresh process against the same approved files.
    original_policy = path.read_text()
    path.write_text(json.dumps(dict(json.loads(original_policy), requireApproval=True)))
    paused, = invoke(path, ["start", {"runId": "review"}])
    assert paused.get("approval") and paused["explored"] == 0, paused
    resumed, = invoke(path, ["resume", {"runId": "review", "approval": paused["approval"]}])
    assert resumed.get("explored") == 2 and not resumed.get("failures"), resumed
    path.write_text(original_policy)
    # Activate a second sealed revision with one change and explicit history consent.
    old = json.loads(path.read_text())
    first = old["sources"][0]["stagedSource"]
    update = PREPARE.replace("Payment precedes Delivery", "Payment precedes Shipping")
    update = update.replace('id: id, wikiId: "test", staging:', 'lineage: [policy.sources[0].stagedSource.revision], id: id, wikiId: "test", staging:')
    update = update.replace("var prepared =", "selection.previous = policy.sources[0].stagedSource\nselection.retainPrevious = true\nvar prepared =")
    subprocess.run(["oaf", "-c", "var WikiStudioServer = function() {}\n" + update], env=env, check=True)
    revised = json.loads(path.read_text())
    assert revised["sources"][0]["stagedSource"].get("previous") == first
    history, refreshed, current = invoke(path, ["query"], ["refresh", {"incremental": True}], ["query"])
    assert history.get("ok") and "Delivery" in str(history), history
    assert refreshed.get("reused") == 1 and refreshed["explored"] == 1, refreshed
    assert [r["file"] for r in refreshed.get("reusedPartial", [])] == ["docs/a.md"], refreshed
    assert "Shipping" in str(current) and "Delivery" not in str(current), current
    revised["calls"] = 5
    path.write_text(json.dumps(revised))
    denied, = invoke(path, ["query"])
    assert denied.get("error") == "scope_changed", denied
    revised.pop("calls")
    path.write_text(json.dumps(revised))
    original = path.parent / "wiki-studio" / "sources" / "uploads" / first["revision"]
    (original / "files/docs/a.md").write_text("Changed")
    denied, = invoke(path, ["query"])
    assert denied.get("error") == "staged_file_changed", denied
    record = path.parent / "wiki-studio/sources/records/test/manual.json"
    record.unlink()
    revoked, = invoke(path, ["query"])
    assert not revoked.get("ok") and "evidence" not in revoked, revoked
    print("Staged Discovery passed")
