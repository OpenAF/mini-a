"""Check advisor replay against independent V2 indexes and the existing model fixture."""
import json
import os
from pathlib import Path
import tempfile
import threading
import subprocess
from wikiOntologyAdvisor import Provider, ThreadingHTTPServer

with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
    server.requests = []
    threading.Thread(target=server.serve_forever, daemon=True).start()
    home = Path(work).resolve()
    catalog = home / "catalog"
    catalog.mkdir()
    grants = home / "grants.json"
    pin = ""
    for case in ["seed", "exact", "dream", "changed"]:
        root = home / case
        root.mkdir()
        (root / "Guide.md").write_text("The Pilot navigates a Vessel.\n" + ("Change\n" if case == "changed" else ""))
        grants.write_text(json.dumps([dict(root=str(root), directory=str(catalog), scope="fixture", contract="advisor",
                                         capture=not pin, publish=not pin, select=True, pins=[pin] if pin else [])]))
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
        env.update(MINIA_FAMILY_GRANTS=str(grants), FIXTURE_ROOT=str(root), FAMILY_PIN=pin, FAMILY_RUN=case,
                   OAF_MODEL=json.dumps(dict(type="openai", url=f"http://127.0.0.1:{server.server_port}",
                                              model="fixture", key="fake-secret")))
        before = len(server.requests)
        result = subprocess.check_output(["oaf", "-f", "tests/wikiFamiliesAdvisor.js"], text=True, env=env)
        data = json.loads(next(line[7:] for line in result.splitlines() if line.startswith("RESULT ")))
        if not pin:
            pin = data["pin"]
        assert len(server.requests) - before == data["calls"] == (0 if case in ("exact", "dream") else 1), data
        assert data["hits"] == (1 if case in ("exact", "dream") else 0)
        assert not (root / ".mini-a-wiki-state/ontology-edits.json").exists()
        print(case, data["calls"], "calls", data["hits"], "rebound")
    server.shutdown()
