"""Exercise the advisor CLI against a local OpenAI-compatible fixture without external credentials."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from wikiIntegrated import op


class Provider(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(body)
        proposal = dict(subject="Vessel", predicate="declaredAs", object="class",
                        rationale="Vessels are named in the guide.",
                        evidence=[dict(id=0, quote="The Pilot navigates a Vessel.")])
        proposals = [proposal]
        if body["model"] == "studio-advisor":
            proposals = [dict(subject=name, predicate="declaredAs", object="class",
                              rationale="Review this class.", evidence=[dict(id=0, quote="Invoice is a subtype of Record")])
                         for name in ("Invoice", "Record")]
        if body["model"] == "studio-advisor" and json.loads(body["messages"][-1]["content"]).get("limit") == 24:
            proposals = [dict(subject="Document", predicate="declaredAs", object="class",
                              rationale="Cached candidate.", evidence=[dict(id=0, quote="Record is a subtype of Document")])]
        if body["model"] == "studio-advisor" and "Payment vocabulary" in str(body):
            proposals = [dict(subject=name, predicate=predicate, object=obj, rationale="Check the classification.",
                              evidence=[dict(id=0, quote="INV12 requires Payment")])
                         for name, predicate, obj in [("INV12", "type", "Payment"), ("Payment", "declaredAs", "class")]]
        content = dict(proposals=proposals)
        if "shared class vocabulary" in str(body["messages"]):
            inventory = [row["label"] for row in json.loads(body["messages"][-1]["content"])["inventory"]]
            content = dict(classes=[dict(name="Business record", definition="A document the business keeps.", parent=None, labels=inventory[:2] + ["invented"])])
        message = dict(role="assistant", content=json.dumps(content))
        response = dict(model="fixture", choices=[dict(index=0, finish_reason="stop", message=message)],
                        usage=dict(prompt_tokens=220, completion_tokens=55, total_tokens=275))
        data = json.dumps(response).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        server.requests = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        root = Path(work).resolve()
        (root / "Guide.md").write_text("The Pilot navigates a Vessel.\n")
        (root / "Other.md").write_text("ExcludedPage requires Key\n")
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
        env["OAF_MODEL"] = json.dumps(dict(type="openai", url=f"http://127.0.0.1:{server.server_port}",
                                           model="fixture", key="fake-secret",
                                           params=dict(tools=[dict(type="web_search")], previous_response_id="prior"),
                                           pricing=dict(input_per_million=2, output_per_million=4)))
        cli = ["ojob", "utils/wikiOps.yaml", f"wikiroot={root}", "wikiontology=true"]
        try:
            subprocess.run(cli + ["operation=wiki.reindex", "wikiaccess=rw", "confirm=true"],
                           env=env, check=True, stdout=subprocess.PIPE, timeout=60)
            result = subprocess.run(cli + ["operation=ontology.advise", "wikiontologyadvisor=true",
                                           'params={"pages":["Guide.md"],"limit":4}'],
                                    env=env, text=True, capture_output=True, timeout=90)
            assert result.returncode == 0, (result.stdout, result.stderr)
            assert len(server.requests) == 1
            request, = server.requests
            assert request["model"] == "fixture" and request["max_tokens"] == 4096
            assert "tools" not in request and "previous_response_id" not in request
            assert "ExcludedPage" not in str(request) and "The Pilot navigates a Vessel." in str(request)
            assert all(x in result.stdout for x in ("declaredAs", "candidate", "Guide.md", "inputTokens", "660"))
            assert "fake-secret" not in result.stdout + result.stderr
            slon = "params=(pages: ['Guide.md'], guidance: Focus on maritime terminology, limit: 4)"
            second = subprocess.run(cli + ["operation=ontology.advise", "wikiontologyadvisor=true", slon],
                                    env=env, text=True, capture_output=True, timeout=90)
            assert second.returncode == 0 and "candidate" in second.stdout, (second.stdout, second.stderr)
            assert len(server.requests) == 2 and "ExcludedPage" not in str(server.requests[1])
            assert "Focus on maritime terminology" in str(server.requests[1])
            update = cli + ["operation=ontology.incremental", "wikiaccess=rw", "wikiontologyadvisor=true",
                            "confirm=true", 'params={"maxCalls":1}']
            first = subprocess.run(update, env=env, text=True, capture_output=True, timeout=90)
            assert first.returncode == 0 and "maxCalls" in first.stdout, first
            cached = subprocess.run(cli + ["operation=ontology.pending", "wikiontologyadvisor=true"],
                                    env=env, text=True, capture_output=True, timeout=90)
            assert cached.returncode == 0 and "candidate" in cached.stdout and len(server.requests) == 3, cached
            assert "ExcludedPage" not in str(server.requests[2])
            dream = cli + ["operation=dream.apply", "wikiaccess=rw", "confirm=true", "dreamwikipolicy=preserve",
                           "wikiontologydream=true", "wikiontologyadvisor=true", "wikiontologyadvisordream=true",
                           "wikiontologyadvisorcalls=1", "dreamwikillm=true", "usewikigraph=false"]
            run = subprocess.run(dream, env=env, text=True, capture_output=True, timeout=90)
            assert run.returncode == 0 and len(server.requests) == 4 and "cacheHits" in run.stdout, run
            assert "ExcludedPage" in str(server.requests[3]) and "The Pilot navigates" not in str(server.requests[3])
            assert not (root / ".mini-a-wiki-state/ontology-edits.json").exists()
            assert (root / "Guide.md").read_text() == "The Pilot navigates a Vessel.\n"
            # The primary import names its classes in the request and filters proposals that repeat it.
            env["MINIA_WIKI_INTEGRATION"] = os.environ["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(root=str(root), wikiontology=True, runs=[]))
            basis = dict(scope="model", authority="primary", content=json.dumps(dict(instances=[], relations=[],
                         classes=[dict(id="x:Vessel", label="Vessel"), dict(id="x:Harbour", label="Harbour")])))
            _, ready, shown = op(root, ["wiki.reindex"], ["ontology.reconcile"], ["ontology.importPreview", basis])
            assert ready["ok"] and shown["ok"], (ready, shown)
            saved, = op(root, ["ontology.importApply", dict(basis, token=shown["token"], author="Ana", note="Register")])
            assert saved["ok"], saved
            known = subprocess.run(cli + ["operation=ontology.advise", "wikiontologyadvisor=true", 'params={"pages":["Guide.md"],"limit":4}'],
                                   env=env, text=True, capture_output=True, timeout=90)
            assert known.returncode == 0 and "existing_relationship" in known.stdout, known
            assert json.loads(server.requests[-1]["messages"][-1]["content"])["classes"] == ["Vessel", "Harbour"]
            print("Advisor CLI, isolated model request, usage, pricing, citation and Dream resume passed")
        finally:
            server.shutdown()
