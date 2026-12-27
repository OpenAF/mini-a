"""Isolated Studio grants, revision races, revocation and Chrome preview."""
import hashlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
import uuid

base = Path(__file__).resolve().parents[1]
# Studio excludes macOS per-user cache trees from its allowed roots.
with tempfile.TemporaryDirectory(dir="/tmp") as work:
    home = Path(work).resolve()
    root = home / "wikis" / "b"
    root.mkdir(parents=True)
    catalog = home / "catalog"
    catalog.mkdir()
    raw = json.dumps(dict(format=1, name="core", version=1, imports=[],
                          scope=hashlib.sha256(b"test").hexdigest(), entries={"definition:core/Table": "Rows"}))
    pin = hashlib.sha256(raw.encode()).hexdigest()
    (catalog / (pin + ".json")).write_text(raw)
    grant = home / "grants.json"
    grant.write_text(json.dumps([dict(root=str(root), directory=str(catalog), scope="test",
                                      pins=[pin], select=True, publish=True, contract="test-v1")]))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith("OAF_")}
    env.update(STUDIO_TOKEN=token, MINIA_FAMILY_GRANTS=str(grant))

    def request(path, data=None):
        req = urllib.request.Request(origin + "/api/v1/" + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(req, timeout=15))

    server = subprocess.Popen(["ojob", str(base / "mini-a-wiki-studio.yaml"), f"onport={port}",
        f"studiohome={home / 'state'}", "studioallowroots=" + json.dumps([str(root.parent)]),
        "openbrowser=false"], cwd=home, env=env, start_new_session=True, stdout=subprocess.DEVNULL)
    try:
        for i in range(100):
            if server.poll() is not None:
                raise RuntimeError("Studio exited before becoming ready")
            try:
                request("health")
                break
            except OSError:
                time.sleep(.25)
        request("wikis", dict(id="b", name="B", root=str(root), access="rw"))
        path = "wikis/b/families/"
        assert request(path + "status", {})["available"] == [pin]
        for theme, width in [("light", 1280), ("dark", 390)]:
            subprocess.run(["oaf", "-f", "tests/run.js", "--", "wikiFamiliesBrowser", origin,
                            token, theme, str(width), str(home)], cwd=base, check=True, timeout=60)
        params = dict(name="manual", version=1, parents=[pin], manual={"definition:app/version": "two"})
        draft = request(path + "propose", dict(params=params))
        assert draft["proposal"]["parents"] == [pin]
        params["digest"] = draft["digest"]
        assert len(request(path + "publish", dict(params=params, confirm=True))["pin"]) == 64
        change = dict(params=dict(pins=[pin], revision=0), confirm=True)
        assert request(path + "attach", change)["revision"] == 1
        assert not request(path + "attach", change)["ok"]
        assert request(path + "detach", dict(params=dict(revision=1), confirm=True))["revision"] == 2
        assert request(path + "rollback", dict(params=dict(revision=2), confirm=True))["revision"] == 3
        edit = dict(revision=3, key="definition:core/Table", decision="local", value="Local rows")
        changed = request(path + "edit", dict(params=edit, confirm=True))
        assert changed["effective"][edit["key"]] == "Local rows", changed
        assert changed["inherited"][edit["key"]] == "Rows"
        edit.update(revision=4, decision="exclude")
        assert edit["key"] not in request(path + "edit", dict(params=edit, confirm=True))["effective"]
        grant.write_text("[]")
        assert pin not in str(request(path + "status", {}))
    finally:
        if server.poll() is None:
            os.killpg(server.pid, signal.SIGTERM)
            server.wait(timeout=15)
