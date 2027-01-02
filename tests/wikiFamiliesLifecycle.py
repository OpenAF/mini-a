"""Run lifecycle checks inside a private profile directory."""
import json
import os
from pathlib import Path
import tempfile
import subprocess

with tempfile.TemporaryDirectory() as work:
    file = Path(work).resolve() / "grants.json"
    file.write_text("[]")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
    env["MINIA_FAMILY_GRANTS"] = str(file)
    subprocess.run(["oaf", "-f", "tests/wikiFamiliesLifecycle.js"], check=True, env=env)

    # Launch from outside the checkout with a private file relative to the caller.
    directory = file.parent
    root = directory / "cli-wiki"
    root.mkdir()
    catalog = directory / "cli-catalog"
    catalog.mkdir()
    file.write_text(json.dumps([dict(root=str(root), directory=str(catalog), scope="cli",
                                     contract="cli-v1", pins=[], select=True)]))
    job = Path(__file__).resolve().parents[1] / "utils" / "wikiOps.yaml"
    command = ["ojob", str(job), "operation=family.status", "wikiroot=cli-wiki", "wikifamilies=grants.json"]

    def status():
        return subprocess.run(command, cwd=directory, env=env, text=True, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, timeout=30)

    # Equivalent paths are accepted. Conflicts fail before a catalog is selected.
    assert status().returncode == 0
    other = directory / "other.json"
    other.write_text("[]")
    env["MINIA_FAMILY_GRANTS"] = str(other)
    conflict = status()
    assert conflict.returncode != 0 and "name different files" in conflict.stdout, conflict.stdout
    env.pop("MINIA_FAMILY_GRANTS")
    result = status()
    assert result.returncode == 0 and "canSelect" in result.stdout, result.stdout
    assert "grants.json" not in result.stdout
    file.write_text('{"private-example": true}')
    invalid = status()
    assert invalid.returncode != 0 and "JSON array" in invalid.stdout, invalid.stdout
    assert "private-example" not in invalid.stdout
    file.unlink()
    missing = status()
    assert missing.returncode != 0 and "readable JSON grants file" in missing.stdout, missing.stdout
    print("WikiOps startup grants passed")
