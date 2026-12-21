"""Disposable Studio and browser check. Requires Playwright and local Chrome."""
import hashlib
import io
import json
import os
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from pathlib import Path
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup

live = os.getenv("DISCOVERY_LIVE_TEST")
imports = os.getenv("DISCOVERY_IMPORT_TEST")
base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(dir="/private/tmp") as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = Path(folder)/"wikis"
    root.mkdir()
    profile = setup(root, server)
    if imports:
        policy = json.loads(profile.read_text())
        policy["sources"].append(dict(id="manual", domain="billing", inventory=True, publicRelease=True,
                                      studioImport=dict(home=folder+"/studio", wikiId="fixture", sourceId="guide")))
        profile.write_text(json.dumps(policy))
    if os.getenv("DISCOVERY_APPROVAL_TEST"):
        profile.write_text(json.dumps(dict(json.loads(profile.read_text()), requireApproval=True)))
    if live:
        server.call_delay = 2.4
    else:
        server.names = ["lookup"]
    if os.getenv("DISCOVERY_GAP_TEST"):
        server.rows["lookup"] = []
    ontology = os.getenv("DISCOVERY_ONTOLOGY_TEST")
    if ontology:
        import wikiStudioOntology
        manual = wikiStudioOntology.seed(profile, server)
    token = os.urandom(24).hex()
    env = dict(os.environ, STUDIO_TOKEN=token, MINIA_DISCOVERY_PROFILE=str(profile))
    managed = os.getenv("DISCOVERY_MANAGED_TEST")
    launch = []
    if managed:
        from wikiDiscoveryAutonomous import connections
        launch = ["mcp=" + json.dumps(connections(Path(folder), server)[:1]), "wikiontology=true"]
        env["MINIA_DISCOVERY_WIKI_MODEL"] = json.dumps(dict(model="fixture",
            url=f"http://127.0.0.1:{server.server_port}/v1/chat/completions",
            zeroCost=True, enforcedLimits=True, terms=[], inputTokens=8192, outputTokens=256))
        del env["MINIA_DISCOVERY_PROFILE"]
        env["MINIA_DISCOVERY_DIR"] = folder + "/operator"
        wiki = root / "wiki"
        (wiki / "Guide.md").write_text("# Guide\n\nInvoice requires Record\n")
        subprocess.run(["ojob", "utils/wikiOps.yaml", "operation=wiki.reindex", "wikiaccess=rw",
                        "wikiroot=" + str(wiki), "confirm=true"], stdout=subprocess.DEVNULL, check=True)
    integrated = os.getenv("WIKI_INTEGRATED_TEST")
    if integrated:
        from wikiIntegratedCases import fixture, DOMAINS
        wiki = root/"wiki"
        (wiki/"Billing.md").write_text(fixture(DOMAINS[0])[0])
        if os.getenv("WIKI_IDENTITY_TEST"):
            (wiki/"Portal.md").write_text("Portal requires INV12\n")
        env["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(root=str(wiki), wikiontology=True,
            wikiunifiedretrieval=True, wikidiscoverygaps="review", runs=[]))
        subprocess.run(["oaf", "-c", 'load("js/wiki/mini-a-wiki.js");var w=new MiniAWikiManager('
                        '{root:JSON.parse(getEnv("MINIA_WIKI_INTEGRATION")).root,backend:"fs",access:"rw",skipBootstrap:true});'
                        'if(!w.reindex().ok || !w.ontology("reconcile").ok)throw "seed failed";w.close()'], env=env, check=True)
    for k in list(env):
        if k.startswith("OAF_") and "MODEL" in k:
            del env[k]
    if integrated:
        from wikiOntologyAdvisor import Provider
        advisor = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
        advisor.requests = []
        threading.Thread(target=advisor.serve_forever, daemon=True).start()
        launch.append("wikiontologyadvisor=true")
        env["OAF_MODEL"] = json.dumps(dict(type="openai", model="studio-advisor", key="fake-studio-secret",
            url=f"http://127.0.0.1:{advisor.server_port}"))
    if managed:
        env["OAF_MODEL"] = json.dumps(dict(type="openai", model="studio-main", key="fake-studio-secret",
            url="https://models.invalid/v1", pricing=dict(input_per_million=2, output_per_million=4)))
        env["OAF_LC_MODEL"] = json.dumps(dict(type="ollama", model="studio-lc", url="http://127.0.0.1:11434"))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"
    env["STUDIO_URL"] = url
    proc = subprocess.Popen(["ojob", str(base/"mini-a-wiki-studio.yaml"), f"onport={port}",
                             f"studiohome={folder}/studio", "studioallowroots="+json.dumps([str(profile.parent)]),
                             "openbrowser=false", *launch], cwd=folder, env=env, start_new_session=True,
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
        if imports:
            def api(path, body=None, headers=None):
                data = body if isinstance(body, bytes) else json.dumps(body).encode() if body else None
                req = urllib.request.Request(url+"api/v1/"+path, data, headers or {"Content-Type": "application/json"})
                req.add_header("Authorization", "Bearer "+token)
                return json.load(urllib.request.urlopen(req, timeout=15))

            settings = api("wikis/fixture/discovery/policy", {"params": {}})
            assert settings["ok"] and settings["control"], settings
            assert api("wikis/fixture")["discoveryImports"] == [{"id": "manual", "sourceId": "guide"}]
            upload = str(uuid.uuid4())
            guide = (b"# Order processing\n\nInvoice maps to Orders.\n\nReview precedes Payment.\n\n"
                     b"Payment may require verification.\n\n```\nFake maps to Example.\n```\n")
            api("uploads", guide, {"X-Upload-ID": upload, "X-Upload-Path": "guide.md"})
            api("wikis/fixture/sources", dict(id="guide", name="Order processing", type="upload", uploadId=upload))

            def ingest(revision):
                job = api("wikis/fixture/ingestions", dict(sourceId="guide", revision=revision, preview=False,
                                                          options=dict(mode="raw")),
                          {"Content-Type": "application/json", "Idempotency-Key": uuid.uuid4().hex})
                for attempt in range(160):
                    completed = api("jobs/"+job["id"])
                    if completed["status"] in ["completed", "failed", "partial", "recovery-required"]:
                        break
                    time.sleep(.25)
                assert completed["status"] == "completed", completed["status"]
                return completed

            completed = ingest(upload)
            imported = root/"wiki"/completed["result"]["written"][0]
            original = imported.read_bytes()
            review = "wikis/fixture/discovery/import"
            base_params = dict(sourceId="guide", revision=upload, id="manual")
            pages = api(review, dict(params=base_params))["pages"]
            assert len(pages) == 1 and pages[0]["hash"] == hashlib.sha256(original).hexdigest()
            params = dict(base_params, **pages[0])
            doc = api(review, dict(params=params))
            assert doc["firstLine"] > 1 and len(doc["choices"]) == 2
            lines = original.decode().splitlines()
            assert lines[doc["choices"][0]["line"]-1] == "Invoice maps to Orders."
            scoped = dict(runId="light", sources=["manual"])
            preview = api("wikis/fixture/discovery/preview", dict(params=scoped))
            assert not preview["eligible"] and dict(source="manual", reason="import_review_required") in preview["skipped"]
            invalid = dict(runId="light", reviewer="tester", lines=[lines.index("Fake maps to Example.")+1])
            for attempt, status in [(dict(params=dict(params, page="other.md")), 409),
                                    (dict(params=dict(params, selection=invalid)), 400),
                                    (dict(params=dict(params, id="unknown")), 403)]:
                try:
                    api(review, attempt)
                    raise AssertionError("Expected review to be refused")
                except urllib.error.HTTPError as error:
                    assert error.code == status, error.code
            rejected = api(review, dict(params=dict(params, selection=invalid), confirm=True))
            assert rejected.get("error") == "invalid_review" and not list((root/"state").glob("*.import")), rejected
        if managed:
            subprocess.run(["node", str(base/"tests/wikiDiscoveryManagedStudio.js")], check=True, env=env, timeout=70)
            assert not server.trace
        elif integrated:
            subprocess.run(["node", str(base/"tests/wikiIntegratedStudio.js")], check=True, env=env, timeout=70)
            assert len(advisor.requests) == (0 if os.getenv("WIKI_IDENTITY_TEST") else 4) and not server.trace
        elif ontology:
            wikiStudioOntology.browser(base, env, server, manual)
        else:
            subprocess.run(["node", str(base/"tests/wikiDiscoveryStudio.js")], check=True, env=env, timeout=70)
        if imports:
            assert original == imported.read_bytes() and not server.trace
            receipt = dict(runId="light", reviewer="tester", lines=[doc["choices"][0]["line"]],
                           note=dict(line=lines.index("Payment may require verification.")+1, subject="Payment",
                                     predicate="requires", object="Verification"))
            assert api(review, dict(params=dict(params, selection=receipt), confirm=True))["count"] == 2
            receipt["reviewer"] = "other"
            conflict = api(review, dict(params=dict(params, selection=receipt), confirm=True))
            assert conflict.get("error") == "revision_conflict", conflict
            for file in (root/"state").iterdir():
                assert b"Payment may require" not in file.read_bytes() and b"Fake maps" not in file.read_bytes()
            published = (root/"wiki"/("discovery-"+hashlib.sha256(b"light").hexdigest()[:20]+".md")).read_text()
            assert "[Reviewed import]("+pages[0]["page"]+")" in published and "Invoice mapsTo Orders" in published
            assert "Payment" not in published and "reviewed by tester" in published
            imported.write_bytes(original+b"\nChanged\n")
            stale = api("wikis/fixture/discovery/query", dict(params=dict(runId="light")))
            assert stale.get("error") == "document_changed", stale
            imported.write_bytes(original)
            # A new library revision invalidates old approvals even with unchanged wiki bytes.
            archive = io.BytesIO()
            with zipfile.ZipFile(archive, "w") as bundle:
                bundle.writestr("guide.md", guide)
                bundle.writestr("shipping.md", "Delivery requires Tracking.\n")
            revision = str(uuid.uuid4())
            api("uploads", archive.getvalue(), {"X-Upload-ID": revision, "X-Upload-Path": "manuals.zip"})
            api("wikis/fixture/sources", dict(id="guide", name="Shipping", type="upload", uploadId=revision))
            stale = api("wikis/fixture/discovery/history", dict(params=dict(runId="light")))
            assert stale.get("error") == "import_changed", stale
            current = dict(base_params, revision=revision)
            assert not api(review, dict(params=current))["pages"]
            ingest(revision)
            page, = [entry for entry in api(review, dict(params=current))["pages"] if entry["page"].endswith("/shipping.md")]
            current.update(page)
            choice, = api(review, dict(params=current))["choices"]
            assert choice["claim"] == dict(subject="Delivery", predicate="requires", object="Tracking")
            current["selection"] = dict(runId="zip", reviewer="tester", lines=[choice["line"]])
            assert api(review, dict(params=current, confirm=True))["count"] == 1
            result = api("wikis/fixture/discovery/start", dict(params=dict(scoped, runId="zip"), confirm=True))
            assert result["verified"] == 1 and not server.trace, result
            (Path(folder)/"studio/sources/records/fixture/guide.json").unlink()
            revoked = api("wikis/fixture/discovery/export", dict(params=dict(runId="zip", format="json")))
            assert not revoked["ok"] and "data" not in revoked
            print("Protected import, changed page, ZIP replacement and removed source checks passed")
        if live:
            assert sum(m == "tools/call" for m, _ in server.trace) == 2, "duplicate call or unexpected preview dispatch"
    finally:
        if integrated:
            advisor.shutdown()
            advisor.server_close()
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=10)
        server.shutdown()
