"""Check that the standalone wiki jobs load operator libraries and keep stdout parseable."""
from pathlib import Path
import json
import os
import subprocess
import tempfile

base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="wiki-job-libs-") as tmp:
    root = Path(tmp).resolve()
    wiki = root / "wiki"
    wiki.mkdir()
    (wiki / "index.md").write_text("# Index\n")
    for name in ["first", "second", "explicit"]:
        (root / f"{name}.js").write_text(f'printErr("LIB_{name}")\n')

    jobs = {
        "wikiDiscover.yaml": [f"wikiroot={wiki}", "discoverypolicy=true"],
        "wikiDiscovery.yaml": [],
        "wikiOps.yaml": [f"wikiroot={wiki}", "operation=discovery.policy"],
        "wikiDiscoveryMaintenance.yaml": [f"wikiroot={wiki}", "trigger=dream"],
    }

    # Run the real job from an unrelated directory without model access.
    def run(job, libs=None, extra=()):
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("OAF_", "MINIA_"))}
        if libs is not None:
            env["OAF_MINI_A_LIBS"] = libs
        return subprocess.run(["ojob", str(base / "utils" / job), *jobs[job], *extra], cwd=root,
                              env=env, capture_output=True, text=True, timeout=120)

    env_libs = f"  {root}/first.js, , {root}/second.js  "
    for job in ["wikiDiscover.yaml", "wikiDiscovery.yaml", "wikiOps.yaml"]:
        plain = run(job)
        assert "LIB_" not in plain.stderr, plain.stderr

        loaded = run(job, env_libs)
        assert 0 <= loaded.stderr.find("LIB_first") < loaded.stderr.find("LIB_second"), loaded.stderr
        assert (loaded.returncode, loaded.stdout) == (plain.returncode, plain.stdout), loaded.stdout + loaded.stderr
        if job == "wikiDiscover.yaml":
            json.loads(loaded.stdout)

        override = run(job, env_libs, [f"libs={root}/explicit.js"])
        assert "LIB_explicit" in override.stderr and "LIB_first" not in override.stderr, override.stderr

        missing = run(job, "@NoSuchPack/none.js")
        assert "@NoSuchPack/none.js" in missing.stderr and missing.stdout == plain.stdout, missing.stderr
        print(f"PASS: {job}")

    # Maintenance deliberately stays closed to operator libraries.
    assert "LIB_" not in run("wikiDiscoveryMaintenance.yaml", env_libs).stderr
    print("PASS: wikiDiscoveryMaintenance.yaml ignores libraries")
