"""Run the real one-shot job against a disposable repository without model credentials."""

import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def run(command, env):
    result = subprocess.run(command, cwd=ROOT, env=env, text=True,
                            capture_output=True, timeout=90, check=True)
    return next(json.loads(line) for line in result.stdout.splitlines()
                if line.startswith('{"ok"'))


with tempfile.TemporaryDirectory() as directory:
    env = dict(os.environ, TEST_ROOT=directory)
    for name in ("OAF_MODEL", "OAF_LC_MODEL"):
        env.pop(name, None)
    fixture = """
load("js/wiki/mini-a-wiki.js")
var wiki = new MiniAWikiManager({ root: getEnv("TEST_ROOT"), access: "rw", skipBootstrap: true })
try {
  wiki.write("start.md", { title: "Startup", repository_source: "amber/start.md" },
    "# Startup\\n\\nSet --listen to 8000 for the local server.")
  wiki.reindex()
} finally {
  wiki.close()
}
"""
    subprocess.run(["oaf", "-c", fixture], env=env, cwd=ROOT, check=True, timeout=90)
    base = ["ojob", "mini-a.yaml", "usewiki=true", "wikiroot=" + directory,
            "wikirepositorysearch=true", "wikirepositoryneighbors=true",
            "goal=How does amber configure the --listen option?"]
    result = run(base + ["wikirepositoryretrieve=local", "wikirepositoryblocks=true",
                         "wikirepositorylexical=true", "wikirepositorystructured=false"], env)
    routes = result["sources"][0]["routes"]
    assert {"repository-passages", "repository-lexical", "repository-blocks"} <= set(routes)
    assert "repository-structure" not in routes
    assert "8000" in result["evidence"][0]["content"]
    default = run(base + ["wikirepositoryretrieve=pool"], env)
    routes = default["sources"][0]["routes"]
    assert "repository-structure" in routes and "repository-lexical" not in routes
    assert "repository-blocks" not in routes
    print("PASS mini-a.yaml repository retrieval")
