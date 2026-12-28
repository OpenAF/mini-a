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
  // Matching pages with equal coverage exercise the automatic expansion gate.
  for (var n = 0; n < 20; n++) {
    var path = "retry-" + n + ".md"
    wiki.write(path, { title: "Retry", repository_source: "amber/" + path }, "RetryPolicy example " + n)
  }
  wiki.reindex()
} finally {
  wiki.close()
}
"""
    subprocess.run(["oaf", "-c", fixture], env=env, cwd=ROOT, check=True, timeout=90)
    base = ["ojob", "mini-a.yaml", "usewiki=true", "wikiroot=" + directory,
            "goal=How does amber configure the --listen option?"]
    result = run(base + ["wikirepositoryretrieve=local", "wikirepositoryblocks=true",
                         "wikirepositorylexical=true", "wikirepositorystructured=false"], env)
    routes = result["sources"][0]["routes"]
    assert {"repository-passages", "repository-lexical", "repository-blocks"} <= set(routes)
    assert "repository-structure" not in routes
    assert "8000" in result["evidence"][0]["content"]
    default = run(base + ["wikirepositoryretrieve=pool"], env)
    routes = default["sources"][0]["routes"]
    assert "repository-structure" in routes and "repository-lexical" in routes
    assert "repository-blocks" not in routes
    assert "repository-selection" in routes
    previous = run(base + ["wikirepositoryretrieve=pool", "wikirepositoryselection=false"], env)
    assert "repository-selection" not in previous["sources"][0]["routes"]
    assert "repository-lexical" in previous["sources"][0]["routes"]
    disabled = run(base + ["wikirepositoryretrieve=local", "wikirepositorylexical=false"], env)
    assert "repository-lexical" not in disabled["sources"][0]["routes"]
    pool = base[:-1] + ["goal=How does amber RetryPolicy choose the timeout?", "wikirepositoryretrieve=pool"]
    fixed = run(pool + ["wikirepositoryadaptive=false"], env)
    automatic = run(pool, env)
    explicit = run(pool + ["wikirepositoryadaptive=auto"], env)
    alias = run(pool + ["wikirepositoryadaptive=automatic"], env)
    weak = run(base[:-1] + ["goal=amber retry", "wikirepositoryretrieve=pool"], env)
    assert len(weak["evidence"]) == 14 and "repository-expanded" not in weak["stages"]
    assert len(automatic["evidence"]) == 18
    assert automatic["evidence"] == explicit["evidence"] == alias["evidence"]
    expanded = run(pool + ["wikirepositoryadaptive=true"], env)
    assert len(fixed["evidence"]) == 14 and "repository-expanded" not in fixed["stages"]
    assert len(expanded["evidence"]) == 18 and "repository-expanded" in expanded["stages"]
    assert expanded["budget"]["used"]["candidates"] <= 32
    coverage = run(pool + ["wikirepositorycoverage=true"], env)
    assert "repository-pages" in coverage["sources"][0]["routes"]
    assert "repository-pages" not in automatic["sources"][0]["routes"]
    assert coverage["budget"]["used"]["candidates"] <= 32
    print("PASS mini-a.yaml repository retrieval")
