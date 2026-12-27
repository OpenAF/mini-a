"""Reproduce the release workflow in a fresh staging directory, without installation."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

out = Path(sys.argv[1]).resolve()
out.mkdir(mode=0o700)
stage = out / "mini-a"
stage.mkdir()
extra = {"docs/WIKI-FAMILIES.md", "docs/wiki-families-benchmark.json",
         "examples/wiki-family.js", "js/wiki/mini-a-families.js"}
tracked = set(subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")) - {""}
for name in sorted(tracked | extra):
    if name.split("/")[0] in {"tests", ".github", "development", "private", ".mini-a"}:
        continue
    (stage / name).parent.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(name, stage / name)

env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
subprocess.run(["oaf", "-c", """
ow.loadFormat()
oJob("clean.yaml")
oPack("genpack . --exclude .github,tests,development,private,.mini-a")
var pack = io.readFileYAML(".package.yaml")
pack.version = ow.format.fromDate(new Date(), "yyyyMMdd")
io.writeFileYAML(".package.yaml", pack)
oPack("pack . --exclude .github,tests,development,private,.mini-a")
io.writeFileJSON("../manifest.json", io.readFileYAML(".package.yaml"))
"""], cwd=stage, check=True, env=env)
archive, = out.rglob("*.opack")
manifest = json.loads((out / "manifest.json").read_text())
dest = out / "unpacked"
with zipfile.ZipFile(archive) as z:
    names = {name for name in z.namelist() if not name.endswith("/")}
    assert extra <= names and names <= tracked | extra, (extra - names, names - tracked - extra)
    assert z.read(".package.yaml") == (stage / ".package.yaml").read_bytes()
    hashes = manifest["filesHash"]
    assert names == set(hashes) | {".package.yaml"}, names ^ set(hashes)
    for name, digest in hashes.items():
        data = z.read(name)
        assert data == Path(name).read_bytes(), name
        assert digest.removeprefix("sha256:") in (hashlib.sha256(data).hexdigest(),
            hashlib.sha1(data).hexdigest(), hashlib.sha1(data.replace(b"\r", b"")).hexdigest()), name
    z.extractall(dest)
print(archive.name, hashlib.sha256(archive.read_bytes()).hexdigest(), len(names), "files verified")
grants = out / "grants.json"
grants.write_text("[]")
for name, expected in [("wikiFamilies", "Family checks passed"), ("wikiFamiliesLifecycle", "Family lifecycle checks passed")]:
    result = subprocess.check_output(["oaf", "-f", str(Path("tests", name + ".js").resolve())],
              env=dict(env, MINIA_FAMILY_GRANTS=str(grants)), cwd=dest, text=True)
    print(result)
    assert expected in result
