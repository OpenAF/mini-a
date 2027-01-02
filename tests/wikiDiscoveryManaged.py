"""Offline combined inventory and candidate-only prose extraction with a loopback fixture."""
import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path
from unittest.mock import patch
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


class ModelGateway(Gateway):
    def do_POST(self):
        if self.path != "/v1/chat/completions":
            return super().do_POST()
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.models.append(body)
        claims = [dict(subject="Issue", predicate="requires", object="Receipt", line=3),
                  dict(subject="Issue", predicate="requires", object="Invented", line=3)]
        if self.server.models and "Scoped" in str(body):
            claims = [dict(subject="Issue", predicate="requires", object="Receipt", line=6),
                      dict(subject="Issue", predicate="aliasOf", object="Receipt", line=6),
                      dict(subject="Secret", predicate="requires", object="Hidden", line=3)]
        data = json.dumps(dict(choices=[dict(message=dict(content=json.dumps(claims)))])).encode()
        if body["model"] in ("main-fixture", "lc-fixture"):
            # Reject the invented endpoint, partial match and frontmatter even if the provider returns them.
            proposals = [dict(subject=name, predicate="uses", object=target, line=n, end=n, search="voucher redemption")
                         for name, target, n in [("Issue", "Receipt", 6), ("Issue", "Invalid", 6),
                                                 ("Issue", "Rece", 6), ("Secret", "Hidden", 3)]]
            message = dict(role="assistant", content=json.dumps(dict(claims=proposals)))
            data = json.dumps(dict(model=body["model"], choices=[dict(index=0, finish_reason="stop", message=message)],
                                   usage=dict(prompt_tokens=90, completion_tokens=20, total_tokens=110))).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), ModelGateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    server.models = []
    path = setup(folder, server)
    server.names = ["lookup"]
    root = path.parent / "wiki"
    (root / "Guide.md").write_text("# Guide\n\nIssue may need a Receipt.\n\nInvoice requires Record\n")
    subprocess.run(["ojob", "utils/wikiOps.yaml", "operation=wiki.reindex", "wikiaccess=rw",
                    "wikiroot=" + str(root), "confirm=true"], stdout=subprocess.DEVNULL, check=True)
    policy = json.loads(path.read_text())
    remote = policy["sources"][0]
    catalog = path.parent / "connections.json"
    catalog.write_text(json.dumps([dict(id=remote.pop("id"), type="remote", url=remote.pop("url"), discovery=remote)]))
    wiki = dict(id="local", domain="wiki", inventory=True, wiki=dict(scope="all"))
    policy.update(publish=False, sources=[wiki, "docs"])
    path.write_text(json.dumps(policy))
    with patch.dict(os.environ, MINIA_DISCOVERY_CONNECTIONS=str(catalog)):
        started, query = invoke(path, ["start"], ["query"])
        assert started["calls"] == 1 and started["modelCalls"] == 0, started
        assert {o["source"] for o in query["evidence"]} == {"local", "docs"}, query
        wiki["wiki"]["modelAssistance"] = "on"
        policy.update(sources=[wiki], calls=1)
        path.write_text(json.dumps(policy))
        model = dict(model="fixture", url=f"http://127.0.0.1:{server.server_port}/v1/chat/completions",
                     zeroCost=True, enforcedLimits=True, terms=[], inputTokens=1024, outputTokens=128)
        with patch.dict(os.environ, MINIA_DISCOVERY_WIKI_MODEL=json.dumps(model)):
            preview, started, query = invoke(path, ["preview"], ["start", dict(runId="assisted")],
                                             ["query", dict(runId="assisted")])
            assert preview["maxModelCalls"] == started["modelCalls"] == len(server.models) == 1, started
            assert server.models[0]["max_tokens"] == 128
            assert {c["object"]: c["state"] for c in query["claims"]} == {
                "Record": "documented", "Receipt": "candidate"}, query
            assert all(o["passage"]["passageId"] for o in query["evidence"])
            # Require a matching direction and relation on repository pages. Never send metadata.
            (root / "Guide.md").write_text("---\nrepository_source: project/Guide.md\ndescription: Secret requires Hidden\n---\n# Scoped\nIssue needs Receipt.\n")
            subprocess.run(["ojob", "utils/wikiOps.yaml", "operation=wiki.reindex", "wikiaccess=rw",
                            "wikiroot=" + str(root), "confirm=true"], stdout=subprocess.DEVNULL, check=True)
            started, query = invoke(path, ["start", dict(runId="scoped")], ["query", dict(runId="scoped")])
            assert started["ok"] and "Secret" not in str(server.models[-1]), started
            assert [(e["predicate"], e["line"]) for e in query["evidence"] if e["method"] == "model"] == [("requires", 6)], query
        # Bind each native role separately and verify its usage without contacting a cloud provider.
        config = dict(type="openai", url=f"http://127.0.0.1:{server.server_port}", key="fake-secret",
                      pricing=dict(input_per_million=2, output_per_million=4))
        with patch.dict(os.environ, OAF_MODEL=json.dumps(dict(config, model="main-fixture")),
                        OAF_LC_MODEL=json.dumps(dict(config, model="lc-fixture"))):
            script = """load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
print(JSON.stringify(MiniADiscoveryExploration.goalModels({})))"""
            choices = json.loads(subprocess.check_output(["oaf", "-c", script], text=True))
            assert len(choices) == 2
            for choice in choices:
                role = choice["role"]
                wiki["wiki"].update(semantic=True, searchHints=role == "main", modelRecipient=choice["recipient"])
                path.write_text(json.dumps(policy))
                before = len(server.models)
                preview, started, query = invoke(path, ["preview"], ["start", dict(runId=role)],
                                                 ["query", dict(runId=role)])
                assert preview["modelRole"] == role and preview["maxTokens"] == 9728, preview
                assert len(server.models) == before + 1 and server.models[-1]["model"] == role + "-fixture"
                assert "Secret" not in str(server.models[-1]) and "fake-secret" not in str(query)
                assert started["budget"]["estimatedCostUsd"] == 0.00026, started
                evidence = [o for o in query["evidence"] if o["method"] == "model"]
                assert [(o["subjectLabel"], o["objectLabel"], o["support"]) for o in evidence] == [
                    ("Issue", "Receipt", "candidate")], query
                assert bool(evidence[0].get("search")) == (role == "main")
                if role == "main":
                    # A hint-only match can recall a citation. The hint is never evidence.
                    check = """load("js/wiki/mini-a-wiki.js")
var wiki = new MiniAWikiManager({ root: getEnv("ROOT"), backend: "fs", access: "ro", skipBootstrap: true })
try {
  var options = { wiki: "primary", discoveryRun: "main", maxQueries: 8, maxCandidates: 16, maxMillis: 10000 }
  var result = wiki.retrieve("voucher redemption", options)
  print("RESULT " + JSON.stringify(result.evidence))
} finally {
  wiki.close()
}"""
                    env = dict(os.environ, MINIA_DISCOVERY_PROFILE=str(path), ROOT=str(root))
                    output = subprocess.check_output(["oaf", "-c", check], text=True, env=env)
                    hits = json.loads(next(line[7:] for line in output.splitlines() if line.startswith("RESULT ")))
                    assert hits and "Issue needs Receipt" in hits[0]["content"] and hits[0]["scoreComponents"]["discovery"]
                    assert "voucher" not in hits[0]["content"] and len(server.models) == before + 1
            wiki["wiki"]["modelRecipient"] = "0" * 64
            path.write_text(json.dumps(policy))
            denied, = invoke(path, ["preview"])
            assert denied["error"] == "wiki_model_consent_required", denied
    server.shutdown()
    print("Combined catalog and wiki sources, bounded prose candidates passed")
