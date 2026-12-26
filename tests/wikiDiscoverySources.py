"""Disposable standalone acquisition, Office locators and schedule checks."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch


def discover(*arguments, reject=False):
    env = dict(os.environ)
    for name in ("MINIA_DISCOVERY_DIR", "MINIA_DISCOVERY_PROFILE", "MINIA_DISCOVERY_CONNECTIONS"):
        env.pop(name, None)
    env.pop("MINIA_INGEST_AUTHORIZATION", None)
    proc = subprocess.run(["ojob", "utils/wikiDiscovery.yaml", *arguments], capture_output=True,
                          text=True, timeout=90, env=env)
    if reject:
        assert proc.returncode != 0, proc.stdout[:300]
        return proc.stderr + proc.stdout
    assert proc.returncode == 0, (proc.stderr, proc.stdout[:300])
    result = json.loads(proc.stdout.splitlines()[-1])["result"]
    assert result["ok"], result
    return result


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    wiki = root / "wiki"
    wiki.mkdir()
    target = "wikiroot=" + str(wiki)
    repo = root / "repo"
    repo.mkdir()
    guide = repo / "guide.md"
    guide.write_text("Invoice requires Payment\n")
    (repo / "private.jwt").write_text("not a token")
    (repo / "items.ndjson").write_text('{"label":"Invoice"}\n')
    (repo / "other.md").write_text("Shipping requires Payment\n")

    def git(*args):
        return subprocess.check_output(["git", "-C", str(repo), *args], text=True).strip()

    git("init", "-q")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "Fixture")
    git("tag", "v1")
    args = [target, "type=repository", "source=" + str(repo), "ref=v1", "state=" + str(root / "git")]
    result = discover(*args)
    assert result["explored"] == 3 and not result["failures"], result
    assert result["findings"]["evidence"][0]["staged"]["origin"]["git"]["commit"] == git("rev-parse", "HEAD")
    assert discover(*args)["reason"] == "unchanged"

    # A folder must be traversed even though its name has no file extension.
    class Browse(BaseHTTPRequestHandler):
        def do_GET(self):
            args = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
            path = args["path"][0]
            seen.append((args["action"][0], path))
            data = b"Invoice requires Payment\n"
            if args["action"] == ["list"]:
                names = ["docs", "private"] if not path else ["public.md", "other.txt"]
                rows = [{"isDirectory": not path, "values": {"name": name, "Size in bytes": len(data)}} for name in names]
                data = json.dumps(dict(isList=True, key="name", list=rows)).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    seen = []
    with ThreadingHTTPServer(("127.0.0.1", 0), Browse) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}"
        with patch.dict(os.environ, MINIA_STUDIO_SOURCE_ORIGINS=url):
            result = discover(target, "source=" + url + "/api", "type=s3browse", "state=" + str(root / "browse"),
                              "remote=" + json.dumps({"browser": url}),
                              "selection=" + json.dumps({"include": ["docs/public.md"], "formats": ["md"]}))
        server.shutdown()
    assert seen == [("list", ""), ("list", "docs/"), ("obj", "docs/public.md")], seen
    assert result["explored"] == 1 and not result["failures"], result

    for ext in ("xlsx", "docx"):
        result = discover(target, "source=tests/fixtures/documents/sample." + ext, "state=" + str(root / ext),
                          "selection=" + json.dumps({"officeParts": {"sample." + ext: [1]}}))
        part, = result["findings"]["evidence"][0]["staged"]["parts"]
        assert part["ordinal"] == 1 and part["label"] and part["hash"], part

    state = root / "scheduled"
    policy = root / "policy.json"
    spec = dict(wikiroot=str(wiki), source=str(repo), state=str(state), intervalSeconds=60,
                maxGrowthBytes=12, selection=dict(include=["guide.md", "other.md"], formats=["md"]))
    policy.write_text(json.dumps(spec))
    policy.chmod(0o600)
    schedule = "schedule=" + str(policy)
    assert discover(schedule)["explored"] == 2
    assert discover(schedule)["reason"] == "not_due"

    def due():
        marker = state / "contract.json"
        marker.write_text(json.dumps(dict(json.loads(marker.read_text()), at=0)))

    due()
    guide.write_text("Invoice requires Clearance\n")
    result = discover(schedule)
    assert result["reused"] == 1 and "Clearance" in str(result["findings"]), result
    due()
    record = state / "studio/sources/records/local/input.json"
    before = record.read_bytes()
    guide.write_text("Invoice requires Clearance\n" * 100)
    assert "growth" in discover(schedule, reject=True)
    assert record.read_bytes() == before and not list(wiki.rglob("*.md"))
    # Fill the remaining seven refresh slots and verify that an unchanged
    # tick still works while the next change leaves the registration intact.
    for index in range(7):
        due()
        guide.write_text(f"Invoice requires Approval{index}\n")
        assert discover(schedule)["reused"] == 1
    due()
    before = record.read_bytes()
    assert discover(schedule)["reason"] == "unchanged"
    due()
    guide.write_text("Invoice requires Approval7\n")
    assert "History limit" in discover(schedule, reject=True)
    assert record.read_bytes() == before
    print("Standalone, Git, Browse, Office and scheduled Discovery passed")
