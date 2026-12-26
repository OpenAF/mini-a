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
        data = json.dumps(dict(choices=[dict(message=dict(content=json.dumps(claims)))])).encode()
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
    server.shutdown()
    print("Combined catalog and wiki sources, bounded prose candidates passed")
