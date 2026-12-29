"""Run real OpenAF batch jobs against synthetic local evidence and a loopback model."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]
GOAL = "What is the oriole delivery setting?"


class Provider(BaseHTTPRequestHandler):
    streams = []

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"id":"fixture","object":"model"}')

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        stream = bool(request.get("stream"))
        self.streams.append(stream)
        text = json.dumps(request)
        answer = "Delivery [2][3]."
        if "BADMARKER" in text:
            answer = "Rejected [88]."
        if "STRUCTURED" in text:
            answer = {"value": "Delivery [2]"}
        content = json.dumps({"action": "final", "answer": answer})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream" if stream else "application/json")
        self.end_headers()
        if stream:
            # Split the first marker between chunks.
            split = content.index("[") + 1
            for piece in (content[:split], content[split:], ""):
                choice = dict(index=0, delta=dict(role="assistant", content=piece),
                              finish_reason=None if piece else "stop")
                self.wfile.write(("data: " + json.dumps(dict(model="fixture", choices=[choice])) + "\n\n").encode())
                self.wfile.flush()
            self.wfile.write(b"data: [DONE]\n\n")
        else:
            choice = dict(index=0, finish_reason="stop", message=dict(role="assistant", content=content))
            self.wfile.write(json.dumps(dict(model="fixture", choices=[choice])).encode())


def check(server, directory):
    env = {key: value for key, value in os.environ.items() if not key.startswith("OAF_")}
    env["OAF_MODEL"] = json.dumps(dict(type="openai", model="fixture", key="synthetic",
                                      url=f"http://127.0.0.1:{server.server_port}/v1"))
    wiki = directory / "wiki"
    wiki.mkdir()
    for color in ("amber", "jade", "violet"):
        (wiki / f"{color}.md").write_text(f"# {color}\n\nThe oriole delivery setting is {color} for the example.\n")

    def run(job, *args, status=0):
        result = subprocess.run(["ojob", job, f"homedir={directory}", f"wikiroot={wiki}", *args],
                                cwd=ROOT, env=env, capture_output=True, text=True, timeout=100)
        assert result.returncode == status, (result.stdout, result.stderr)
        return result.stdout

    run("utils/wikiOps.yaml", "operation=wiki.reindex", "wikiaccess=rw", "confirm=true")

    def batch(*args, suffix="", status=0):
        return run("mini-a.yaml", "usewiki=true", "wikiunifiedretrieval=true", "usememory=false",
                   "usejsonschema=off", "usejsontool=true", "usedecide=false", "usetools=false",
                   "maxsteps=3", "useshell=false", "goal=" + GOAL + suffix, *args, status=status)

    conversation = directory / "conversation.json"
    output = batch("usestream=true", f"conversation={conversation}")
    assert Provider.streams[-1], "Expected the provider to stream the split marker"
    assert output.count("Sources") == output.count("Delivery") == 1 and "[2]" in output, output
    saved = json.loads(conversation.read_text())
    assert saved["last"]["sources"]["citations"][1]["cited"]
    assert saved["sourceTurns"][str(len(saved["c"]) - 1)] == saved["last"]["sources"]
    assert all("sources" not in msg for msg in saved["c"])
    check_missing = batch("usestream=false", suffix=" BADMARKER")
    assert "Unresolved references: [88]" in check_missing and ".md:1-" not in check_missing
    output = batch("citations=off")
    assert "Sources" not in output and "Delivery" in output
    output = batch("citations=always", "usestream=false")
    assert "(uncited)" in output and "Sources" in output, output
    envelope = json.loads(batch("citationsenvelope=true", "usestream=true"))
    assert envelope["answer"].strip() == "Delivery [2][3]."
    assert [row["number"] for row in envelope["citations"] if row["cited"]] == [2, 3]
    assert not Provider.streams[-1]
    path = directory / "answer"
    batch("citations=strict", "usestream=true", f"outfile={path}", suffix=" BADMARKER", status=1)
    assert not path.exists() and not Provider.streams[-1]
    batch("citations=strict", f"outfile={path}")
    assert path.read_text().count("Sources") == 1
    for fmt in ("json", "yaml", "slon", "toon", "raw"):
        sidecar = directory / (fmt + ".sources")
        batch(f"format={fmt}", f"outfile={path}", f"citationsfile={sidecar}",
              suffix="" if fmt == "raw" else " STRUCTURED")
        body = path.read_text()
        assert "Sources" not in body and "Delivery" in body, (fmt, body)
        assert json.loads(sidecar.read_text())["citations"][1]["cited"]
        if fmt == "json":
            assert json.loads(body) == {"value": "Delivery [2]"}
    print("PASS batch modes, conversation, structured formats and source files")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            check(server, Path(tmp))
        finally:
            server.shutdown()
