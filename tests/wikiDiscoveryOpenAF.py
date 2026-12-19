"""Inventory an unmodified Mini-A wiki MCP over loopback HTTP."""
import json
import shutil
import tempfile
from pathlib import Path
from types import SimpleNamespace
from wikiDiscovery import setup, invoke
from wikiMcpSkills import STARTER, server

with tempfile.TemporaryDirectory() as work, tempfile.TemporaryDirectory() as folder:
    root = Path(work)
    shutil.copytree(STARTER, root / "wiki")
    with server(root, transport="http", modern_env=True) as rpc:
        count = len(rpc("tools/list")["tools"])
        path = setup(folder, SimpleNamespace(server_port=rpc.port))
        policy = json.loads(path.read_text())
        policy["sources"][0].update(protocol="2026-07-28", allow=[], readOnly=False, enforcedLimits=False)
        path.write_text(json.dumps(policy))
        preview, = invoke(path, ["preview"])
        assert preview["inspected"] == count > 0 and not preview["eligible"], preview
        assert preview["traffic"]["requests"] == 2 and not list((path.parent/"state").iterdir())
        print("OpenAF modern inventory", count, "tools, zero grants PASS")
