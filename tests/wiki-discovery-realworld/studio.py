"""Disposable, read-only Studio registration, using the existing Studio test protocol."""
import json
import os
import secrets
import signal
import shutil
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.request
from trial import base,here

with tempfile.TemporaryDirectory(dir="/private/tmp") as work, socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    port=sock.getsockname()[1]
    sock.close()
    url=f"http://127.0.0.1:{port}/"
    root=Path(work).resolve()/"roots"/"kube"
    shutil.copytree(base/"tier100",root,ignore=shutil.ignore_patterns(".mini-a-*"))
    env=dict(os.environ,STUDIO_URL=url,STUDIO_TOKEN=secrets.token_hex(24))
    for k in ["OAF_MODEL","OAF_LC_MODEL","OAF_EMBED_MODEL"]:
        env.pop(k,None)
    proc=subprocess.Popen(["ojob",str(here.parents[1]/"mini-a-wiki-studio.yaml"),f"onport={port}",
        f"studiohome={work}/studio","studioallowroots="+json.dumps([str(root.parent)]),"openbrowser=false"],
        cwd=work,env=env,start_new_session=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    try:
        for i in range(120):
            if proc.poll() is not None:
                raise RuntimeError(proc.stdout.read().decode().replace(env["STUDIO_TOKEN"],"redacted")[-700:])
            try:
                urllib.request.urlopen(url,timeout=2).close()
                break
            except OSError:
                time.sleep(.25)
        payload=dict(id="kube",name="Kubernetes",root=str(root),access="ro")
        req=urllib.request.Request(url+"api/v1/wikis",json.dumps(payload).encode(),
            {"Authorization":"Bearer "+env["STUDIO_TOKEN"],"Content-Type":"application/json"})
        urllib.request.urlopen(req,timeout=30).close()
        subprocess.run(["node",str(here/"browse.js")],env=env,check=True,timeout=150)
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid,signal.SIGTERM)
        proc.wait(timeout=15)
