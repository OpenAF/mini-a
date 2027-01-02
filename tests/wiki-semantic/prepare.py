"""Populate a new disposable directory with the public, hash-pinned test inputs."""
import csv
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

here = Path(__file__).parent
root = Path(sys.argv[1]).resolve()
root.mkdir()
sources = {
    "kube": "https://raw.githubusercontent.com/kubernetes/website/b9ab6105d0e3b6824dc368d3dd3b101fb4774575/content/en/docs/concepts/workloads/controllers/{}",
    "python": "https://raw.githubusercontent.com/python/cpython/3.13/Doc/library/{}.rst",
    "air": "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/{}",
    "rfc": "https://www.rfc-editor.org/rfc/{}.txt",
    "pet": "https://petstore3.swagger.io/api/v3/openapi.json",
}
for relative, digest in json.loads((here / "sha256.json").read_text()).items():
    corpus, name = relative.split("/")
    dest = root / relative
    dest.parent.mkdir(exist_ok=True)
    url = sources[corpus].format(dest.stem if corpus in ("python", "rfc") else name)
    subprocess.run(["curl", "-fsSL", "--retry", "2", url, "-o", str(dest)], check=True)
    if hashlib.sha256(dest.read_bytes()).hexdigest() != digest:
        raise ValueError(f"{relative} changed upstream. Use the archived input for a paired comparison.")

# Split at CSV record boundaries to respect the default wiki page limit on both checkouts.
(root / "air-split").mkdir()
for path in sorted((root / "air").glob("*.csv")):
    with path.open(encoding="utf-8-sig", newline="") as src:
        header, *rows = csv.reader(src)
    for i in range(0, len(rows), 2000):
        name = path.stem + (f"-{1 + i // 2000}" if i else "") + ".csv"
        with (root / "air-split" / name).open("w", encoding="utf-8", newline="") as out:
            csv.writer(out).writerows([header, *rows[i:i+2000]])
(root / "text").mkdir()
for path in (root / "rfc").glob("*.md"):
    shutil.copyfile(path, root / "text" / (path.stem + ".txt"))
shutil.copytree(here / "heldout", root / "blind")
