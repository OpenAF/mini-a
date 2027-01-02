"""Replay a two-source discovery and verify a tentative merge in a fresh JVM."""
import json
import os
from pathlib import Path
import subprocess
import tempfile


SCRIPT = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var sample = JSON.parse(io.readFileString(getEnv("FIXTURE")))
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw", usewikigraph: true,
  mcp: JSON.parse(getEnv("CONNECTIONS")) })
var cfg = runner.targetConfig()
var cursor = 0

// Supply the recorded catalog and reply at the transport boundary only.
MiniAIngestAdapter.withMcpTool = function(adapter, body) {
  var item = sample.sources.find(s => s.id === adapter.label)
  adapter.reviewCatalog([item.tool])
  if (body) {
    if (body.tool !== item.tool.name) throw "unexpected tool"
    adapter.beforeCall(item.tool, body.arguments)
    return item.reply
  }
}

// A relay can normalize arguments. Restore whole original samples only after checking the response.
var originalRead = MiniADiscoveryExploration.readTool
MiniADiscoveryExploration.readTool = function(cfg, task, deadline, authorize, meter) {
  var read = originalRead(cfg, task, deadline, authorize, meter)
  var saved = sample.sources.find(s => s.id === task.source.id).samples
  if (isUnDef(saved)) return read
  var fields = ["source", "domain", "tool", "block", "charStart", "excerpt", "revision"]
  if (saved.length !== read.samples.length || saved.some((s, i) => fields.some(k => s[k] !== read.samples[i][k]))) {
    throw "checkpoint differs from recorded response"
  }
  read.samples = saved
  return read
}

// Replay the recorded proposal only when both cited ranges are visible.
MiniADiscoveryModel.complete = function(cfg, model, body) {
  if (getEnv("STAGE") !== "write") throw "model called after reload"
  var context = JSON.parse(body.messages[1].content)
  var decision = { finish: true }
  if (cursor < sample.sources.length) {
    var item = sample.sources[cursor++]
    decision = { call: { toolId: context.tools.find(t => t.source === item.id).toolId, args: item.args } }
  } else if (context.phase === "consolidation") {
    var ids = context.evidence.map(e => e.id)
    var visible = ids.includes(sample.claim.from) && ids.includes(sample.claim.to)
    decision = visible ? { claims: [sample.claim] } : { claims: [], gap: "No further matches" }
  }
  return { input: 100, output: 100, content: JSON.stringify(decision) }
}

// Exercise the public operation and fail on any unexpected denial.
function run(action, params) {
  var value = runner.execute(runner.spec(action, params || {}), { confirm: true })
  if (!value.ok) throw action + " " + JSON.stringify(value)
  return value
}

if (getEnv("STAGE") === "write") {
  run("wiki.reindex")
  run("ontology.reconcile")
  var initial = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = initial.profile
  profile.calls = 12
  profile.exploration = { recipient: MiniADiscoveryExploration.catalog(cfg).models[0].recipient,
    inputTokens: 16384, outputTokens: 2048, tokens: 184320 }
  profile.sources = sample.sources.map(function(item) {
    var pins = MiniADiscoveryExploration.catalog(cfg, item.id).items.filter(t => t.approved)
    return { id: item.id, domain: "public", inventory: true, maxResponseBytes: 65536,
      mcp: pins.map(t => ({ name: t.name, digest: t.digest })) }
  })
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: initial.revision, confirm: true })
  var started = run("discovery.start", { runId: "trial", goal: sample.goal })
}

// No live run is selected for the wiki. Only an explicit tentative merge can supply this edge.
var query = run("discovery.query", { runId: "trial", view: "ontology", layer: "cross-source" })
if (query.edges.length !== 1 || query.answer !== "unknown") throw JSON.stringify(started || query)
var edge = query.edges[0]
var exported = run("discovery.export", { runId: "trial", view: "ontology", format: "graph" })
if (exported.data.edges.length || exported.data.evidence.length) throw "candidate leaked into documented graph"
if (started) {
  var params = { runId: "trial", selected: [edge.claim] }
  var excluded = run("ontology.mergePreview", params)
  if (excluded.count !== 0) throw "tentative merge did not require opt-in"
  params.tentative = true
  var preview = run("ontology.mergePreview", params)
  if (preview.count !== 1) throw JSON.stringify(preview)
  run("ontology.mergeApply", Object.assign({}, params, { token: preview.token }))
} else {
  run("ontology.reconcile")
}
var view = run("ontology.query", { browse: "index" })
var detail = run("ontology.query", { browse: "detail", id: edge.claim })
var merged = view.edges.find(e => e.claim === edge.claim)

// Interrupt a dense single-source batch twice, once across a process restart and once across generations.
if (sample.dense) {
  var readCount = 0
  var transport = MiniAIngestAdapter.withMcpTool
  MiniAIngestAdapter.withMcpTool = function(adapter, body) {
    if (!started) throw "unexpected inventory or read on continuation"
    if (body) readCount++
    return transport(adapter, body)
  }
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    var context = JSON.parse(body.messages[1].content)
    var decision = { finish: true }
    if (context.phase === "consolidation") {
      if (context.tools.length || context.evidence.length !== 1) throw "changed window"
      var first = context.recent.length
      if (context.recent.some((row, i) => row[2] !== "field" + i)) throw "lost progress"
      var claims = []
      for (var i = first; i < Math.min(sample.dense, first + 16); i++) {
        claims.push([0, "Delta", "hasField", 0, "field" + i, 1])
      }
      decision = { claims: claims }
    } else if (started && !readCount) {
      decision = { call: { toolId: context.tools.find(t => t.source === "catalog").toolId, args: { query: "Delta" } } }
    } else if (!started) {
      throw "unexpected exploration"
    }
    return { input: 100, output: 100, content: JSON.stringify(decision) }
  }
  if (started) {
    var paused = run("discovery.start", { runId: "dense", calls: 4, goal: "Compare Delta fields" })
    if (paused.reason !== "budget" || paused.observations !== 16 || readCount !== 1 ||
        paused.exploration.consolidation.page !== 2 || paused.exploration.consolidation.cursor !== 0) throw JSON.stringify(paused)
  } else {
    var large = sample.dense > 64
    var turns = large ? 7 : 5
    var resumed = run("discovery.resume", { runId: "dense", calls: turns })
    var phase = resumed.exploration.consolidation
    if (large && (phase.cursor !== 1 || phase.revisit !== 0)) throw "lost deferred window"
    if (resumed.observations !== (large ? 64 : 32) || phase.page !== (large ? 5 : 3) ||
        resumed.calls !== turns || resumed.modelCalls !== turns - 1) throw JSON.stringify(resumed)
    var remaining = large ? 2 : 1
    var completed = run("discovery.refresh", { runId: "dense", reprocess: true, revision: resumed.revision, calls: remaining })
    if (completed.observations !== sample.dense || completed.calls !== remaining || completed.modelCalls !== remaining ||
        completed.reason !== "exhausted" || completed.exploration.consolidation.cursor !== 1) throw JSON.stringify(completed)
    var dense = run("discovery.query", { runId: "dense", view: "ontology", predicate: "hasField", limit: 100 })
    if (new Set(dense.edges.map(e => e.object.label)).size !== sample.dense || dense.evidence.length !== sample.dense) throw "lost dense rows"
  }
}
print("RESULT " + JSON.stringify({ edge: edge, merged: merged, evidence: query.evidence, detail: detail }))
"""


def exercise(sample):
    with tempfile.TemporaryDirectory() as folder:
        base = Path(folder).resolve()
        root = base / "wiki"
        root.mkdir()
        (root / "Notes.md").write_text("# Notes\n")
        fixture = base / "fixture.json"
        fixture.write_text(json.dumps(sample))
        connections = []
        for source in sample["sources"]:
            name = source["tool"]["name"]
            grant = dict(readOnly=True, publicRelease=True, enforcedLimits=True, zeroCost=True,
                         reads=[name], generatedQueries={name: ["query"]})
            connections.append(dict(id=source["id"], type="remote",
                                    url="http://127.0.0.1:1/" + source["id"], discovery=grant))
        env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
        env.update(ROOT=str(root), FIXTURE=str(fixture), CONNECTIONS=json.dumps(connections),
                   MINIA_DISCOVERY_DIR=str(base / "operator"),
                   OAF_MODEL=json.dumps(dict(type="openai", model="fixture", key="fake",
                                             url="http://127.0.0.1:1")),
                   MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root), wikiontology=True, runs=[])))
        for stage in ("write", "reload"):
            out = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, timeout=90, env=dict(env, STAGE=stage))
            result = next((json.loads(line[7:]) for line in out.splitlines() if line.startswith("RESULT ")), None)
            assert result, out[-1500:]
            edge, merged = result["edge"], result["merged"]
            assert merged["merges"][0]["runId"] == "trial"
            for key in ("claim", "subject", "predicate", "object", "state"):
                assert edge[key] == merged[key], key
            assert edge["state"] == "candidate" and edge["predicate"] == sample["claim"]["predicate"]
            detail = result["detail"]
            observation, = result["evidence"]
            assert detail["claim"]["evidence"] == [observation["id"]]
            assert detail["evidence"] == [dict(observation, runId="trial")]
            for ref, source, field in zip((observation, observation["witness"]), sample["sources"], ("subject", "object")):
                assert ref["source"] == source["id"] == edge[field]["source"]
                assert ref["tool"] == source["tool"]["name"] and ref["request"] and ref["revision"]
                assert sample["claim"][field] == edge[field]["label"]
                assert edge[field]["label"] in ref["excerpt"]
                if "expected" in source:
                    for key in ("block", "charStart", "revision", "request", "excerpt"):
                        assert ref[key] == source["expected"][key], (field, key, ref[key][:12] if isinstance(ref[key], str) else ref[key])
            if stage == "write":
                saved = result
            else:
                assert result == saved
        print("Tentative cross-source edge and both citations survived reload and reconciliation")


if __name__ == "__main__":
    sources = []
    for name, text in [("catalog", "ID37 Delta"), ("directory", "Delta ID37 https://example.net/delta")]:
        schema = dict(type="object", properties=dict(query=dict(type="string")), required=["query"])
        sources.append(dict(id=name, tool=dict(name="search", inputSchema=schema),
                            args=dict(query="Delta"), reply=dict(content=[dict(type="text", text=text)])))
    claim = {"from": 0, "subject": "ID37", "predicate": "hasResource", "to": 1,
             "object": "https://example.net/delta", "confidence": 0.8}
    for count in (33, 81):
        sources[0]["reply"]["content"][0]["text"] = "ID37 Delta" + "".join(f" field{i}" for i in range(count))
        exercise(dict(sources=sources, claim=claim, goal="Compare Delta records", dense=count))
        print(f"{count} claims survived a budget stop, fresh-process resume and reprocess")
