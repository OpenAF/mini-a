"""Paired V2 discovery against a bounded loopback adapter. Only generated text reaches Ollama."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

parser = argparse.ArgumentParser()
parser.add_argument("--live", action="store_true", help="use installed gemma4:e2b on localhost")
args = parser.parse_args()
model = "gemma4:e2b" if args.live else "fixture"
usage = []


class Gateway(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert self.path == "/v1/chat/completions" and body["model"] == model
        assert body["max_tokens"] <= 256 and len(json.dumps(body)) <= 2048
        prompt = body["messages"][0]["content"]
        if args.live:
            schema = dict(type="array", maxItems=3, items=dict(type="object",
                properties={k: dict(type="integer" if k == "line" else "string")
                            for k in ["line", "subject", "predicate", "object"]},
                required=["line", "subject", "predicate", "object"]))
            request = dict(model=model, messages=body["messages"], stream=False, think=False,
                           format=schema, options=dict(num_predict=256, num_ctx=2048, temperature=0, seed=7))
            req = urllib.request.Request("http://127.0.0.1:11434/api/chat", json.dumps(request).encode(),
                                         {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as response:
                out = json.load(response)
            content = out["message"]["content"]
            usage.append([out["prompt_eval_count"], out["eval_count"]])
        else:
            time.sleep(.075)
            usage.append([0, 0])
            content = json.dumps([] if "Neutral" in prompt else [
                dict(line=3, subject="Widget", predicate="requires", object="Copper" if "Copper" in prompt else "Steel")])
        data = json.dumps(dict(choices=[dict(message=dict(content=content))])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with tempfile.TemporaryDirectory() as work, HTTPServer(("127.0.0.1", 0), Gateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = Path(work).resolve()
    catalog = base / "catalog"
    catalog.mkdir()
    pin = ""
    reports = {}
    for case in ["cold", "seed", "exact", "renamed", "mixed"]:
        directory = base / case
        root = directory / "wiki"
        root.mkdir(parents=True)
        (directory / "state").mkdir()
        for i in range(4):
            path = ("other" if case == "renamed" else "doc") + str(i) + ".md"
            line = "Neutral" if i == 3 else "Widget requires " + ("Copper" if case == "mixed" and i == 1 else "Steel")
            (root / path).write_text(f"# Example {i}\n\n{line}\n")
        source = dict(id="local", domain="wiki", inventory=True, wiki=dict(scope="all", modelAssistance="on"))
        profile = dict(root=str(root), version=1, store=str(directory / "state"), audience="public",
                       calls=4, seconds=120, sources=[source], control=True, publish=False, defaultAccess="rw")
        path = directory / "profile.json"
        path.write_text(json.dumps(profile))
        config = dict(model=model, url=f"http://127.0.0.1:{server.server_port}/v1/chat/completions",
                      inputTokens=1536, outputTokens=256, terms=[], zeroCost=True, enforcedLimits=True)
        env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
        grant = directory / "grant.json"
        grant.write_text(json.dumps([dict(root=str(root), directory=str(catalog), pins=[pin] if pin else [],
                                          scope="test", contract="test-v1", select=True,
                                          capture=case == "seed", publish=case == "seed")]))
        env.update(FIXTURE_ROOT=str(root), FAMILY_PIN=pin, MINIA_FAMILY_GRANTS=str(grant),
                   FAMILY_RUN=case, MINIA_DISCOVERY_PROFILE=str(path), MINIA_DISCOVERY_WIKI_MODEL=json.dumps(config))
        usage.clear()
        out = subprocess.check_output(["oaf", "-f", "tests/wikiFamiliesDelta.js"], env=env, text=True, timeout=150)
        report = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
        if case == "seed":
            pin = report["pin"]
        ids = {e["passage"]["wikiId"] for e in report["evidence"]}
        assert len(ids) == 1 and not any(ids & prior for prior in reports.values())
        reports[case] = ids
        prefix = "other" if case == "renamed" else "doc"
        assert sorted(e["page"] for e in report["evidence"]) == [f"{prefix}{i}.md" for i in range(3)], report
        for e in report["evidence"]:
            text = (root / e["page"]).read_text()
            p = e["passage"]
            quote = text[p["charStart"]:p["charEnd"]]
            assert (e["subject"], e["predicate"], e["line"]) == ("Widget", "requires", 3)
            assert quote.strip() == f"Widget requires {e['object']}" and e["page"] == p["page"]
            assert e["revision"] == p["revision"] and p["pageId"] and p["passageId"]
        assert all((c["subject"], c["predicate"]) == ("Widget", "requires") for c in report["claims"])
        assert {c["object"] for c in report["claims"]} == ({"Copper", "Steel"} if case == "mixed" else {"Steel"}), (case, report, usage)
        print(case, report["ms"], report["cpuMs"], report["calls"], len(usage), list(map(sum, zip(*usage))),
              len(report["evidence"]), report.get("family"), flush=True)
        if case != "cold":
            assert report["family"]["reused"] + report["family"]["unmatched"] == 4
            assert report["family"]["unexplored"] == report["family"]["unavailable"] == 0
        assert not report["failures"] and len(usage) == report["calls"] == dict(cold=4, seed=4, exact=0, renamed=0, mixed=1)[case]
    server.shutdown()
