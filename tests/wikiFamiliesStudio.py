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
import urllib.error
import urllib.request
import uuid

base = Path(__file__).resolve().parents[1]
# Studio excludes macOS per-user cache trees from its allowed roots.
with tempfile.TemporaryDirectory(dir="/tmp") as work:
    home = Path(work).resolve()
    root = home / "wikis" / "b"
    root.mkdir(parents=True)
    (root / "guide.md").write_text("# Widgets\n")
    (root / "accounts.md").write_text("# Accounts\n\n| Client | Country |\n| --- | --- |\n| Acme Holdings | Portugal |\n| Borealis Group | Norway |\n")
    catalog = home / "catalog"
    catalog.mkdir()
    raw = json.dumps(dict(format=1, name="core", version=1, imports=[],
                          scope=hashlib.sha256(b"test").hexdigest(), entries={"definition:core/Table": "Rows"}))
    pin = hashlib.sha256(raw.encode()).hexdigest()
    (catalog / (pin + ".json")).write_text(raw)
    grant = home / "grants.json"
    grant.write_text(json.dumps([dict(root=str(root), directory=str(catalog), scope="test",
                                      pins=[pin], select=True, publish=True, capture=True, contract="test-v1")]))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith("OAF_")}
    env.pop("MINIA_FAMILY_GRANTS", None)
    env.update(STUDIO_TOKEN=token)

    # Build the ontology first. Family suggestions refuse an incomplete one.
    for operation in ["wiki.reindex", "ontology.reconcile"]:
        subprocess.run(["ojob", str(base / "utils/wikiOps.yaml"), "wikiroot=" + str(root), "wikiaccess=rw", "confirm=true",
                        "wikiretrievalv2=true", "wikiontology=true", "operation=" + operation],
                       cwd=home, env=env, check=True, timeout=90, stdout=subprocess.DEVNULL)

    def request(path, data=None, headers=None):
        req = urllib.request.Request(origin + "/api/v1/" + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", **(headers or {})})
        return json.load(urllib.request.urlopen(req, timeout=15))

    server = subprocess.Popen(["ojob", str(base / "mini-a-wiki-studio.yaml"), f"onport={port}",
        f"studiohome={home / 'state'}", "studioallowroots=" + json.dumps([str(root.parent)]),
        "wikifamilies=grants.json", "wikiontology=true", "wikiretrievalv2=true", "openbrowser=false"], cwd=home, env=env, start_new_session=True, stdout=subprocess.DEVNULL)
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
        assert "grants.json" not in (home / "state" / "config.json").read_text()
        assert request(path + "status", {})["available"] == [pin]
        alternate = home / "other.json"
        alternate.write_text("[]")
        try:
            request(path + "status", dict(params=dict(wikifamilies=str(alternate))))
            raise AssertionError("Studio accepted a request-level grants path")
        except urllib.error.HTTPError as error:
            assert error.code == 400
        # A browser cannot make the server read one of its own files. Valid params fail only because of contentfile.
        layer = dict(name="assets", version=1, content='{"classes":[{"id":"urn:x:a","label":"Asset"}],"instances":[],"relations":[]}')
        reply = request(path + "proposeOntology", dict(params=layer))
        assert "invalid" not in json.dumps(reply), reply
        try:
            request(path + "proposeOntology", dict(params=dict(name="assets", version=1, contentfile=str(alternate))))
            raise AssertionError("Studio accepted a server file")
        except urllib.error.HTTPError as error:
            assert error.code == 400
        status = request(path + "status", {})
        assert status["available"] == [pin] and "grants.json" not in json.dumps(status)

        # A structural build captures no model output, but only a granted worker reports a draft count.
        job = request("wikis/b/graph/rebuild", dict(semantic=False), {"Idempotency-Key": uuid.uuid4().hex})
        for _ in range(180):
            job = request("jobs/" + job["id"])
            if job["status"] in {"completed", "failed", "recovery-required", "partial"}:
                break
            time.sleep(.5)
        assert job["status"] == "completed" and job["result"]["familyDraft"] == {"count": 0}, job
        assert "grants.json" not in json.dumps(job)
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

        # Publish two versions of an ontology, attach the first and upgrade in the browser.

        def publish_layer(version, names, name="assets", **extra):
            content = dict(classes=[dict(id="urn:" + name + ":" + n.lower(), label=n) for n in names], instances=[], relations=[],
                           axioms=[dict(kind="maxCardinality", property="hasOwner", value=str(version + 1), status="documented")])
            params = dict(name=name, version=version, content=json.dumps(content), **extra)
            draft = request(path + "proposeOntology", dict(params=params))
            assert draft["ok"] and not draft["proposal"]["unresolved"], draft
            done = request(path + "publishOntology", dict(params=dict(params, digest=draft["digest"]), confirm=True))
            assert done["ok"], done
            grants = json.loads(grant.read_text())
            grants[0]["pins"].append(done["pin"])
            grant.write_text(json.dumps(grants))
            return done["pin"]

        first = publish_layer(1, ["Client"])
        second = publish_layer(2, ["Customer", "Asset"], renames={"Client": "Customer"})
        for theme, width in [("light", 1280), ("dark", 390)]:
            revision = request(path + "status", {})["revision"]
            plan = request(path + "preview", dict(params=dict(pins=[first])))
            assert plan["ontologyEffect"]["available"], plan
            change = dict(pins=[first], revision=revision)
            assert "Preview this selection first" in request(path + "attach", dict(params=change, confirm=True))["error"]
            reply = request(path + "attach", dict(params=dict(change, digest=plan["digest"]), confirm=True))
            assert reply["ok"], reply
            # The next version changes the limit that this exception refers to.
            found = request(path + "statements", dict(params=dict(query="maxCardinality")))["statements"]
            kept = dict(target=found[0]["id"], decision="replace", value="5", reason="Shared accounts", author="Ana", revision=reply["revision"])
            assert not request(path + "except", dict(params=kept))["ok"]
            reply = request(path + "except", dict(params=kept, confirm=True))
            assert reply["ok"], reply
            subprocess.run(["oaf", "-f", "tests/run.js", "--", "wikiOntologyUpgradeBrowser", origin,
                            token, theme, str(width), str(home), second], cwd=base, check=True, timeout=90)
            assert request(path + "status", {})["selected"]["pins"] == [second]
            held = [e for e in request(path + "status", {})["exceptions"] if e["state"] == "applied"]
            assert len(held) == 1 and held[0]["was"].endswith("3"), held
            left = request(path + "status", {})
            reply = request(path + "except", dict(params=dict(target=held[0]["id"], decision="remove", revision=left["revision"]), confirm=True))
            assert reply["ok"] and not reply["exceptions"], reply

        # Two ontologies use one class name. Decide it and record an exception with the forms.
        pair = [publish_layer(1, ["Client"], name="crm"), publish_layer(1, ["Client"], name="sales")]
        revision = request(path + "status", {})["revision"]
        plan = request(path + "preview", dict(params=dict(pins=pair)))
        reply = request(path + "attach", dict(params=dict(pins=pair, revision=revision, digest=plan["digest"]), confirm=True))
        assert reply["ok"] and len(reply["sharedNames"]) == 1, reply
        for theme, width in [("light", 1280), ("dark", 390), ("light", 390)]:
            subprocess.run(["oaf", "-f", "tests/run.js", "--", "wikiOntologyManageBrowser", origin,
                            token, theme, str(width), str(home)], cwd=base, check=True, timeout=90)
            left = request(path + "status", {})
            assert [m["state"] for m in left["meanings"]] == ["applied"] and not left["exceptions"], left
            reply = request(path + "mean", dict(params=dict(decision="remove", name=left["meanings"][0]["id"], revision=left["revision"]), confirm=True))
            assert reply["ok"] and not reply["meanings"], reply
        grant.write_text("[]")
        assert pin not in str(request(path + "status", {}))
    finally:
        if server.poll() is None:
            os.killpg(server.pid, signal.SIGTERM)
            server.wait(timeout=15)
