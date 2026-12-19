"""Disposable Studio and browser check. Requires Playwright and local Chrome."""
import json
import os
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request
from pathlib import Path
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup

live = os.getenv("DISCOVERY_LIVE_TEST")
base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(dir="/private/tmp") as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = Path(folder)/"wikis"
    root.mkdir()
    profile = setup(root, server)
    if os.getenv("DISCOVERY_APPROVAL_TEST"):
        profile.write_text(json.dumps(dict(json.loads(profile.read_text()), requireApproval=True)))
    if live:
        server.call_delay = 2.4
    else:
        server.names = ["lookup"]
    if os.getenv("DISCOVERY_GAP_TEST"):
        server.rows["lookup"] = []
    token = os.urandom(24).hex()
    env = dict(os.environ, STUDIO_TOKEN=token, MINIA_DISCOVERY_PROFILE=str(profile))
    for k in list(env):
        if k.startswith("OAF_") and "MODEL" in k:
            del env[k]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"
    env["STUDIO_URL"] = url
    proc = subprocess.Popen(["ojob", str(base/"mini-a-wiki-studio.yaml"), f"onport={port}",
                             f"studiohome={folder}/studio", "studioallowroots="+json.dumps([str(profile.parent)]),
                             "openbrowser=false"], cwd=folder, env=env, start_new_session=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for attempt in range(100):
            if proc.poll() is not None:
                raise RuntimeError(proc.stdout.read().decode().replace(token, "[redacted]")[-700:])
            try:
                urllib.request.urlopen(url).close()
                break
            except OSError:
                time.sleep(.2)
        request = urllib.request.Request(url+"api/v1/wikis", json.dumps(dict(
            id="fixture", name="Fixture", root=str(profile.parent/"wiki"), access="rw")).encode(),
            {"Authorization": "Bearer "+token, "Content-Type": "application/json"})
        urllib.request.urlopen(request).close()
        subprocess.run(["node", str(base/"tests/wikiDiscoveryStudio.js")], check=True, env=env, timeout=70)
        if live:
            assert sum(m == "tools/call" for m, _ in server.trace) == 2, "duplicate call or unexpected preview dispatch"
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=10)
        server.shutdown()
