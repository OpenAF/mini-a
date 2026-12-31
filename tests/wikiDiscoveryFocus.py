"""Run focused Discovery against a local model stand-in that only repeats relations present in the text it is shown."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOME = Path(__file__).resolve().parent
EXPECTED = json.loads((HOME / "wiki-discovery-org/expected.json").read_text())
OWNERS = {"entities": ["service", "team"], "relations": [{"name": "ownedBy", "from": "service", "to": "team"}],
          "cues": ["owned by", "owns"]}


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def answer(self, system, prompt):
        if system.startswith("Plan what an ontology"):
            assert set(prompt) == {"goal"}, prompt
            return OWNERS if "squad" in prompt["goal"] else {"entities": ["<script>"], "relations": []}
        rows = []
        focused = "Extract ONLY these relations" in system
        for item in prompt.get("evidence", []):
            text = item["excerpt"] + " " + item.get("title", "")
            if "reportsTo" in system:
                pairs = EXPECTED["reportsTo"] if item["page"].startswith("org/") else [["Pedro Lima", "Carla Nunes"]] + [
                    [a, b] for a, b in EXPECTED["reportsTo"] if f"{a} reports to {b}" in item["excerpt"] or f"{b} manages {a}" in item["excerpt"]]
                rows += [[item["id"], a, "reportsTo", item["id"], b, 0.9] for a, b in pairs if a in text and b in text]
                # The host must drop relations that the goal does not ask for and names that are not shown.
                if "Ana Rocha" in text and "Diogo Alves" in text:
                    rows += [[item["id"], "Ana Rocha", "helped", item["id"], "Diogo Alves", 0.9],
                             [item["id"], "Ana Rocha", "reportsTo", item["id"], "Nobody Known", 0.9]]
            elif "ownedBy" in system and "Search Index" in text:
                rows.append([item["id"], "Search Index", "ownedBy", item["id"], "Data", 0.9])
            elif not focused and "Search Index" in text:
                rows.append([item["id"], "Search Index", "near", item["id"], "Consul", 0.9])
        # Prefer links that no earlier batch found, and then the report pages.
        known = prompt.get("known", {}).get("links", [])
        pages = {item["id"]: item["page"] for item in prompt.get("evidence", [])}
        rows = sorted((r for r in rows if [r[1], r[2], r[4]] not in known), key=lambda r: pages[r[0]].startswith("org/"))
        return {"claims": rows[:16], "gap": "none stated"}

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        prompt = json.loads(body["messages"][-1]["content"])
        system = " ".join(m["content"] for m in body["messages"] if m["role"] != "user").removeprefix("output json").strip()
        self.server.calls.append((system, prompt))
        message = {"role": "assistant", "content": json.dumps(self.answer(system, prompt))}
        data = json.dumps(dict(model="m", choices=[dict(index=0, finish_reason="stop", message=message)],
                               usage=dict(prompt_tokens=100, completion_tokens=50, total_tokens=150))).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


SCRIPT = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var args = { wikiroot: getEnv("ROOT"), wikiaccess: "rw", wikiontology: true, wikiunifiedretrieval: true }
var runner = new MiniAWikiOps(args)
var cfg = runner.targetConfig()
function report(key, value) { print("RESULT " + key + " " + JSON.stringify(value)) }
function run(action, params, other) { return (other || runner).execute((other || runner).spec(action, params), { confirm: true }) }
try {
  var catalog = MiniADiscoveryProfile.manage(cfg, { action: "catalog" })
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var p = active.profile
  p.calls = 12
  p.sources[0].wiki.semantic = true
  p.exploration = { inputTokens: 8192, outputTokens: 2048, recipient: catalog.models.find(m => m.role === "main").recipient }
  active = MiniADiscoveryProfile.manage(cfg, { action: "save", profile: p, revision: active.revision, confirm: true })
  run("wiki.reindex")
  var goal = "Capture the team organization"
  var focus = { entities: ["person"], relations: [{ name: "reportsTo", from: "person", to: "person" }], cues: ["reports to", "organization", "lead"] }
  report("assess", run("discovery.assess", { goal: goal, focus: focus }))
  report("preview", run("discovery.preview", { runId: "people", goal: goal, focus: focus }))
  report("people", run("discovery.start", { runId: "people", goal: goal, focus: focus }))
  var view = { runId: "people", view: "ontology", browse: "index", limit: 500 }
  report("index", run("discovery.query", view))
  report("topics", run("discovery.query", Object.assign({ topics: true }, view)))
  report("claims", run("discovery.query", { runId: "people", predicate: "reportsTo", limit: 100 }))
  report("auto", run("discovery.start", { runId: "auto", goal: "Which squad runs each service", focus: "auto" }))
  report("broken", run("discovery.start", { runId: "broken", goal: "Trace the search setup", focus: "auto" }))
  report("small", run("discovery.start", { runId: "small", goal: "Which squad runs each service", focus: "auto", calls: 2 }))
  report("extended", run("discovery.resume", { runId: "small", calls: 6 }))
  report("invalid", run("discovery.start", { runId: "invalid", goal: goal, focus: { entities: ["a<b"], relations: [] } }))
  report("none", run("discovery.start", { runId: "none", goal: goal, focus: "none", calls: 1 }))
  var saved = run("discovery.status", { runId: "none" })
  report("again", run("discovery.refresh", { runId: "none", reprocess: true, revision: saved.revision, focus: {
    entities: ["person"], relations: [{ name: "reportsTo", from: "person", to: "person" }], cues: ["reports to"] } }))
  report("kept", run("discovery.refresh", { runId: "auto" }))
  // Only the findings of the run connect these pages, so remove what the page reader already knows.
  var linked = new MiniAWikiOps(Object.assign({ wikiontologyruns: "people" }, args))
  run("ontology.reconcile", {}, linked)
  report("peers", run("ontology.explore", { operation: "describe", name: "Carla Nunes" }, linked))
  report("model", run("ontology.model", { view: "relations", predicate: "reportsTo", limit: 500 }, linked))
} catch (e) {
  printErr("Fixture failed " + (e.discoveryCode || e) + " " + e.stack)
}
"""


def exercise():
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        server.calls = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = Path(folder).resolve()
        root = base / "wiki"
        shutil.copytree(HOME / "wiki-discovery-org", root, ignore=shutil.ignore_patterns("*.json"))
        model = dict(type="openai", url=f"http://127.0.0.1:{server.server_port}", model="m", key="fake")
        env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
        env.update(ROOT=str(root), MINIA_DISCOVERY_DIR=str(base / "operator"), OAF_MODEL=json.dumps(model))
        for key in ["MINIA_DISCOVERY_PROFILE", "OAF_MINI_A_WIKI_LEXICAL"]:
            env.pop(key, None)
        proc = subprocess.run(["oaf", "-c", SCRIPT], text=True, env=env, timeout=100, capture_output=True)
        results = {k: json.loads(v) for line in proc.stdout.splitlines() if line.startswith("RESULT ")
                   for _, k, v in [line.split(" ", 2)]}
        assert "model" in results, (list(results), {k: v.get("error") for k, v in results.items()}, proc.stderr[-1500:])
        server.shutdown()

        # The assessment is local. A chosen focus needs no planning call and ranks its evidence first.
        assert results["assess"]["ok"] and 0 <= results["assess"]["readiness"]["score"] <= 100, results["assess"]
        assert results["assess"]["ontology"] == "included", results["assess"]
        assert results["preview"]["focus"]["origin"] == "edited"
        people = results["people"]
        assert people["ok"] and people["status"] == "completed" and people["readiness"]["parts"], people
        focused = [prompt for system, prompt in server.calls if "ONLY" in system]
        assert focused, (people, [system[:200] for system, _ in server.calls], proc.stderr[-800:])
        first = focused[0]
        assert first["evidence"][0]["page"].startswith("org/"), [e["page"] for e in first["evidence"]]
        assert people["exploration"]["claims"]["reasons"]["off_focus"] >= 1
        assert people["exploration"]["claims"]["reasons"]["label_not_found"] >= 1
        found = {row["name"]: row["links"] for row in people["focusCoverage"]["relations"]}
        assert found["reportsTo"] >= 8, people["focusCoverage"]

        # Later batches receive names that they already show, and links found by earlier batches.
        assert any(prompt.get("known", {}).get("links") for prompt in focused), [prompt.get("known") for prompt in focused]
        for prompt in focused:
            shown = json.dumps(prompt["evidence"], ensure_ascii=False)
            assert all(name in shown for name in prompt.get("known", {}).get("names", [])), prompt["known"]

        # A full name is one entry of the run, whatever page states the relation.
        ids = {}
        for claim in results["claims"]["claims"]:
            for end in ("subject", "object"):
                ids.setdefault(claim[end + "Label"], set()).add(claim[end])
        assert len(ids) > 9 and all(len(v) == 1 for v in ids.values()), ids

        # Page topics stay available but do not crowd out the findings.
        index = results["index"]
        assert index["pageTopics"] > 0 and not any(e["predicate"] in ("covers", "describes", "mentions") for e in index["edges"])
        assert len(results["topics"]["edges"]) == len(index["edges"]) + index["pageTopics"]

        # A name from a title cites the title line, not the excerpt below it.
        cited = [e for e in results["claims"]["evidence"] if e.get("subjectLabel") == "Pedro Lima" and e.get("objectLabel") == "Carla Nunes"
                 and e["page"].startswith("reports/")]
        assert cited and all(e["witness"]["passage"]["charEnd"] - e["witness"]["passage"]["charStart"] == len("# Weekly report: Carla Nunes")
                             for e in cited), cited

        # Other goals plan once. An unusable plan or a small budget falls back and says so.
        assert results["auto"]["focus"]["origin"] == "model" and results["auto"]["focusCoverage"]["relations"][0]["links"] == 1, results["auto"]
        assert results["broken"]["status"] == "completed" and results["broken"].get("focus") is None
        assert results["broken"]["exploration"]["focusError"] == "invalid_focus", results["broken"]["exploration"]
        assert results["small"].get("focus") is None and results["small"]["exploration"]["focusError"] == "budget", results["small"]
        assert results["extended"]["ok"] or results["extended"]["error"] in ("terminal_run", "deadline"), results["extended"]
        assert results["kept"]["focus"] == results["auto"]["focus"], results["kept"]
        assert results["invalid"]["error"] == "invalid_focus"
        assert results["none"].get("focus") is None
        assert results["again"]["ok"], (results["again"], results["none"])
        assert results["again"]["focusCoverage"]["relations"][0]["links"] >= 1, results["again"]

        # Names join across pages in the consolidated model.
        pairs = {(r["subject"]["label"], r["object"]["label"]) for r in results["model"]["items"]}
        assert {tuple(p) for p in EXPECTED["reportsTo"]} == pairs, pairs ^ {tuple(p) for p in EXPECTED["reportsTo"]}
        peers = {name for group in results["peers"]["peers"] for name in group["entries"]}
        assert {"Ana Silva", "Bruno Costa", "Diogo Alves"} <= peers, results["peers"]
        plans = sum(system.startswith("Plan what") for system, _ in server.calls)
        assert plans == 2, plans
        print("Focused Discovery preset, planned focus, fallback, budget, title citations, reprocess and joined people PASS")


if __name__ == "__main__":
    exercise()
