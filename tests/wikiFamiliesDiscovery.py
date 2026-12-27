"""Paired real loopback MCP inventories. No model or inherited tool access."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup, invoke

with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    directory = Path(folder).resolve()
    path = setup(directory, server)
    profile = json.loads(path.read_text())
    source = profile["sources"][0]
    server.names = ["lookup", "details", "denied", "write"]
    source["allow"].append(dict(source["allow"][0], name="details"))
    server.rows["details"] = [{"subject": "new", "object": "y20"}]
    profile["publish"] = False
    path.write_text(json.dumps(profile))
    os.environ.pop("MINIA_FAMILY_GRANTS", None)
    catalog = directory / "catalog"
    catalog.mkdir()
    entries = {
        "playbook:details": dict(predicate="mapsTo", domain="billing"),
        "playbook:denied": dict(predicate="mapsTo", domain="billing"),
        "structure:docs/lookup": dict(kind="metadata", fields=[dict(name="size", type="unknown", required=True)])
    }
    raw = json.dumps(dict(format=1, name="core", version=1, imports=[], entries=entries,
                          scope=hashlib.sha256(b"test").hexdigest()))
    pin = hashlib.sha256(raw.encode()).hexdigest()
    (catalog / (pin + ".json")).write_text(raw)
    grant = directory / "grants.json"
    grant.write_text(json.dumps([dict(root=profile["root"], directory=str(catalog),
                                     scope="test", pins=[pin], select=True, contract="test-v1")]))
    os.environ["MINIA_FAMILY_GRANTS"] = str(grant)
    for index, modules in enumerate([[], ["structure"], ["playbook"], ["playbook", "structure"]]):
        if index:
            params = dict(pins=[pin], modules=modules, revision=index - 1)
            cmd = ["ojob", "utils/wikiOps.yaml", "operation=family.attach", "wikiaccess=rw",
                   "wikiroot=" + profile["root"], "params=" + json.dumps(params), "confirm=true"]
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
        server.trace = []
        result, = invoke(path, ["start", dict(runId="test" + str(index))], timed=True)
        calls = [p["name"] for method, p in server.trace if method == "tools/call"]
        print(modules, calls, result.get("_testMs"), result.get("observations"))
        assert sorted(calls) == ["details", "lookup"] and result["observations"] == 2, result
        assert calls[0] == ("details" if modules else "lookup")
    server.shutdown()
