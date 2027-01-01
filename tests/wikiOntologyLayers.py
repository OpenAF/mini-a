"""Run the ontology layer checks and the operator release commands in a private directory."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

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
