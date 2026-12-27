"""Run lifecycle checks inside a private profile directory."""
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
