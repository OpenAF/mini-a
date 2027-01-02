"""Paired ingestion and answer probes. Run in a new private R from the checkout."""
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import http.client
import tempfile
from wiki import base, here, render, manifest, targets

sys.path.insert(0, str(here.parent))
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup

questions = json.loads((here / "questions.json").read_text())
env = dict(os.environ, MINIA_DISCOVERY_DIR=str(base / "operator"))
for key in ["OAF_MODEL", "OAF_LC_MODEL", "OAF_EMBED_MODEL", "OAF_MINI_A_WIKI_LEXICAL",
            "MINIA_DISCOVERY_PROFILE", "MINIA_WIKI_INTEGRATION"]:
    env.pop(key, None)


def run(stage, **params):
    subprocess.run(["oaf", "-f", str(here / "answerFlow.js")],
                   env=dict(env, STAGE=stage, **params), timeout=150, check=True)


def ingest():
    files = manifest("k33")
    (base / "wiki").mkdir()
    for path in targets.values():
        dest = base / "src" / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(render("k33", path, files[path]))
    run("ingest")


def ask(label, graph=True, runs=(), ontology=True):
    (base / "questions.json").write_text(json.dumps([q[0] for q in questions]))
    config = dict(root=str(base / "wiki"), wikiontology=ontology, wikiunifiedretrieval=True, runs=list(runs))
    run("ask", GRAPH="yes" if graph else "no", LABEL=label, MINIA_WIKI_INTEGRATION=json.dumps(config))
    rows = json.loads((base / (label + ".json")).read_text())
    for i, row in enumerate(rows):
        result = row["result"]
        print(i, result.get("status", result.get("error")), str(result.get("answer"))[:60],
              [c.get("page", "mcp").split("/")[-1] for c in result.get("citations", [])])


def combine():
    # Keep a pinned response for repeatable local HTTP MCP runs.
    fixture = base / "repository.json"
    if not fixture.exists():
        client = http.client.HTTPSConnection("api.github.com", timeout=15)
        try:
            client.request("GET", "/repos/kubernetes/kubectl", headers={"User-Agent": "mini-a-acceptance"})
            response = client.getresponse()
            assert response.status == 200
            repo = json.loads(response.read(500000))
            assert repo["full_name"] == "kubernetes/kubectl" and repo["private"] is False
            fixture.write_text(json.dumps({k:repo[k] for k in ("full_name","name","language","updated_at")}))
        finally:
            client.close()
    repo = json.loads(fixture.read_text())
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        scratch = base / "gateway"
        scratch.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=scratch) as work:
            source = json.loads(setup(Path(work), server).read_text())["sources"][0]
        source.update(id="github", domain="language", allow=source["allow"][:1], deny=[])
        source["allow"][0]["lineage"] = "github"
        server.names = ["lookup"]
        server.rows = {"lookup":[dict(subject=repo["name"], object=repo["language"])]}
        profile, = (base / "operator").glob("*.json")
        contents = json.loads(profile.read_text())
        contents["sources"] = [contents["sources"][0], source]
        profile.write_text(json.dumps(contents))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            run("combine")
            ask("linkedAnswers", runs=["combined"])
            assert [v for k,v in server.trace if k=="tools/call"] == [{"name":"lookup","arguments":{"size":1}}]
        finally:
            server.shutdown()
            (base / "transport.json").write_text(json.dumps(dict(trace=server.trace, rows=server.rows)))


if __name__ == "__main__":
    if "ingest" in sys.argv:
        ingest()
    if "combine" in sys.argv:
        combine()
    if "ask" in sys.argv:
        ask("wikiAnswers", False, ontology=False)
        ask("graphAnswers", ontology=False)
        ask("ontologyAnswers", False)
        ask("bothAnswers")
        if "combine" not in sys.argv:
            ask("linkedAnswers", runs=["combined"])


# Exercise the real agent prompt builder with the repository's scripted responder.
def agent(label, checkout, runs):
    config = dict(root=str(base / "wiki"), wikiontology=True, wikiunifiedretrieval=True, runs=runs)
    goals = [dict(text=q, integrated=True, graph=True, recordEvidence=True) for q, _, _ in questions]
    args = dict(env, FIXTURE_ROOT=config["root"], FIXTURE_GOALS=json.dumps(goals),
                MINIA_WIKI_INTEGRATION=json.dumps(config))
    proc = subprocess.run(["oaf", "-f", str(here.parent / "wikiDiscoveryTasks.js")],
                          env=args, cwd=checkout, capture_output=True, text=True, timeout=220)
    rows = [json.loads(line[7:]) for line in proc.stdout.splitlines() if line.startswith("RESULT ")]
    (base / (label + ".json")).write_text(json.dumps(rows))
    if len(rows) != len(goals):
        raise RuntimeError((label, len(rows), proc.stderr[-250:]))
    print(label, [row["guided"] for row in rows], flush=True)


if __name__ == "__main__" and "numbered" in sys.argv:
    agent("numberedAgent", Path.cwd(), ["combined"])


if __name__ == "__main__" and "agent" in sys.argv:
    agent("priorAgent", base / "control", [])
    agent("numberedAgent", Path.cwd(), ["combined"])
