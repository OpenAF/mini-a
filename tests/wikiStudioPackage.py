#!/usr/bin/env python3
"""Build/extract the explicit oPack manifest and run isolated HTTP smoke checks.

Does not install into or modify the operator's existing OpenAF package registry.
"""
from pathlib import Path
import argparse
import os
import shutil
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("--tester", action="store_true", help="Exercise tester and chat isolation on the extracted package")
parser.add_argument("--browser", action="store_true", help="Exercise tester browser workflows from the extracted package")
options = parser.parse_args()
base = Path(__file__).resolve().parents[1]
manifest = (base / ".package.yaml").read_text()
section = manifest.split("\nfiles:\n", 1)[1].split("\nfilesHash:", 1)[0]
files = [line[2:].strip() for line in section.splitlines() if line.startswith("- ")]
assert len(files) == len(set(files)), "Duplicate package members"
required = [p.relative_to(base).as_posix() for p in (base / "js/studio").glob("wiki-studio-*.js")]
required += ["mini-a-wiki-studio.yaml", "mini-a-wiki-studio-worker.yaml", "js/core/mini-a-launcher.js",
             "utils/wikiOps.yaml"]
required += [p.relative_to(base).as_posix() for p in (base / "public/studio").rglob("*") if p.is_file()]
required += ["public/workspace-views.js", "public/mcp-arguments.js", "mini-a-mcptest-web.yaml", "js/session/mini-a-mcp-client.js", "js/web/mini-a-mcp-context.js",
             "js/web/mini-a-mcptest-web.js", "js/web/mini-a-call-flow.js", "public/call-views.js", "public/call-views.css",
             "public/result-actions.js", "public/result-actions.css", "public/slon.js", "public/pane-dock.js", "public/diagram-preview.js", "public/diagram-preview.css"]
required += [p.relative_to(base).as_posix() for p in (base / "public/mcptest").glob("*") if p.is_file()]
assert all(name in files for name in required), "Production file missing from manifest"
temp = Path(tempfile.mkdtemp(prefix="wiki-studio-package-test-", dir="/private/tmp"))
try:
    package = temp / "package"
    package.mkdir()
    for name in files:
        source = base / name
        assert source.is_file(), "Missing package file: " + name
        target = package / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
    result = subprocess.run(["opack", "pack", str(package)], cwd=temp, capture_output=True, text=True, timeout=90)
    assert result.returncode == 0, result.stdout + result.stderr
    archive = next(temp.glob("*.opack"))
    installed = temp / "installed"
    with zipfile.ZipFile(archive) as z:
        assert all(not n.startswith("/") and ".." not in Path(n).parts for n in z.namelist())
        z.extractall(installed)
    assert all((installed / name).is_file() for name in required)
    if options.tester:
        subprocess.run(["python3", "-B", str(base / "tests/mcpTesterWeb.py"), "--base", str(installed), "--chat",
                        *(["--browser"] if options.browser else [])],
                       cwd=temp, check=True, timeout=180)
    else:
        result = subprocess.run(["python3", str(base / "tests/wikiStudioHttp.py"), "--base", str(installed)],
                                cwd=temp, capture_output=True, text=True, timeout=240)
        print(result.stdout)
        assert result.returncode == 0, result.stderr
    print(f"PASS: explicit manifest ({len(files)} files), generated oPack and extracted install workflow")
finally:
    if os.environ.get("STUDIO_KEEP_TESTS"):
        print("Retained package fixture:", temp)
    else:
        shutil.rmtree(temp)
