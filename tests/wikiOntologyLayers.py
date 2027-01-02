"""Run the ontology layer checks and the operator release commands in a private directory."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading


class Model(BaseHTTPRequestHandler):
    """Answer like a model that names one of two classes with the same name."""
    def do_POST(self):
        self.server.requests.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        passages = json.loads(self.server.requests[-1]["messages"][-1]["content"])["passages"]
        cited = next(i for i, row in enumerate(passages) if "| Position | Country |" in row["text"])
        proposal = dict(subject="investments-Position", predicate="subClassOf", object="Country", rationale="Column names.",
                        evidence=[dict(id=cited, quote="| Position | Country |")])
        data = json.dumps(dict(model="fixture", usage=dict(prompt_tokens=1, completion_tokens=1, total_tokens=2),
                               choices=[dict(index=0, finish_reason="stop", message=dict(role="assistant", content=json.dumps(dict(proposals=[proposal]))))])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


repo = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as work:
    home = Path(work).resolve()
    (home / "grants.json").write_text("[]")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
    env["MINIA_FAMILY_GRANTS"] = str(home / "grants.json")
    # A failed script can still exit with 0, so the final count is required.
    done = subprocess.run(["oaf", "-f", "tests/wikiOntologyLayers.js"], cwd=repo, env=env, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=300)
    assert done.returncode == 0 and re.search(r"wiki ontology layers: \d+ checks passed", done.stdout), done.stdout
    print(re.search(r"wiki ontology layers: .*", done.stdout).group(0))

    def release(*args, ok=True):
        run = subprocess.run(["ojob", str(repo / "utils" / "wikiOntologyRelease.yaml"), *args], cwd=home, env=env,
                             text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
        assert (run.returncode == 0) is ok, run.stdout
        return json.loads(run.stdout) if ok else run.stdout

    file = home / "banking.json"
    export = ["action=export", f"directory={home / 'base'}", "scope=base-scope", "layers=banking@1", f"file={file}"]
    made = release(*export)
    assert [row["name"] for row in made["layers"]] == ["finance-core", "banking"], made
    release(*export, ok=False)
    target = home / "cli-customer"
    target.mkdir()
    install = ["action=import", f"directory={target}", "scope=cli", f"file={file}"]
    preview = release(*install)
    assert preview["digest"] == made["digest"] and not preview["applied"] and not list(target.iterdir()), preview
    release(*install, "confirm=true", ok=False)
    applied = release(*install, "confirm=true", f"digest={preview['digest']}")
    assert applied["applied"] and len(applied["layers"]) == 2, applied
    print("Ontology release commands passed")

    # The advisor can name either class of a shared name, while its quote has only the word on the page.
    with ThreadingHTTPServer(("127.0.0.1", 0), Model) as server:
        server.requests = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        advise = subprocess.run(["ojob", "utils/wikiOps.yaml", f"wikiroot={home / 'shared'}", f"wikifamilies={home / 'grants.json'}", "wikiontology=true",
                                 "wikiretrievalv2=true", "wikiontologyadvisor=true", "operation=ontology.advise", 'params={"pages":["trading/book.md"],"limit":4}'],
                                cwd=repo, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=90,
                                env=dict(env, OAF_MODEL=json.dumps(dict(type="openai", url=f"http://127.0.0.1:{server.server_port}", model="fixture", key="none"))))
        server.shutdown()
    assert advise.returncode == 0 and len(server.requests) == 1, advise.stdout
    sent = json.loads(server.requests[0]["messages"][-1]["content"])
    assert "investments-Position" in sent["classes"] and dict(name="banking-Position", word="Position") in sent["areas"], sent
    assert "investments-Position" in advise.stdout and "candidate" in advise.stdout and "missing_endpoint" not in advise.stdout, advise.stdout
    print("Ontology advisor with a shared class name passed")
