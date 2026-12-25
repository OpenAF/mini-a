"""Stream pinned upstream archives. Copy only regular Markdown documents."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile

pins = {
    "k32": ("kubernetes/website","a6b9d383dfe5cba5d846d3f05475c6cc25f3d2d7","content/en/docs/"),
    "k33": ("kubernetes/website","b9ab6105d0e3b6824dc368d3dd3b101fb4774575","content/en/docs/"),
    "prom": ("prometheus/prometheus","a9f5f406aa6be5115dd2ef721a17ce57c5b49c45","docs/"),
    "otel": ("open-telemetry/opentelemetry.io","a24b8c5d6144482ee53aa18e9363199c4d6afd51","content/en/docs/"),
    "grafana": ("grafana/grafana","135da22061b1e665b8e7871186b179b2923ca87d","docs/sources/"),
}
base=Path(os.environ["R"])


def fetch(key):
    repo,sha,prefix=pins[key]
    manifest={}
    with subprocess.Popen(["curl","-fsSL","--max-time","420",f"https://codeload.github.com/{repo}/tar.gz/{sha}"],
                          stdout=subprocess.PIPE) as proc:
        with tarfile.open(fileobj=proc.stdout,mode="r|gz") as archive:
            for entry in archive:
                name=entry.name.partition("/")[2]
                if not entry.isfile() or not name.startswith(prefix) or not name.endswith(".md"):
                    continue
                rel=name[len(prefix):]
                if ".." in Path(rel).parts or rel.startswith("/") or entry.size>4000000:
                    raise ValueError(rel)
                body=archive.extractfile(entry).read()
                dest=base/key/rel
                dest.parent.mkdir(parents=True,exist_ok=True)
                dest.write_bytes(body)
                manifest[rel]=hashlib.sha256(body).hexdigest()
        proc.stdout.read()
        if proc.wait() or not manifest:
            raise RuntimeError(key)
    (base/(key+".json")).write_text(json.dumps(manifest,sort_keys=True))
    print(key,len(manifest),flush=True)


if __name__=="__main__":
    for key in sys.argv[1:] or pins:
        fetch(key)
