#!/usr/bin/env python3
"""Model-free HTTP/worker E2E using isolated disposable wiki/state directories."""
import argparse
import base64
import hashlib
import json
import io
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid
import zipfile

from wikiMutationProcesses import paused, result
from wikiMcpSkills import server, tool

parser = argparse.ArgumentParser()
parser.add_argument("--base", default=str(Path(__file__).resolve().parents[1]))
parser.add_argument("--page-race-only", action="store_true")
args = parser.parse_args()
base = Path(args.base).resolve()
fixtures = Path(__file__).resolve().parent / "fixtures" / "documents"
temp = Path(tempfile.mkdtemp(prefix="wiki-studio-http-", dir="/private/tmp"))
token = "disposable-integration-token-" + uuid.uuid4().hex
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
url = f"http://127.0.0.1:{port}/api/v1/"
checks = 0


def request(path, method="GET", body=None, status=200, auth=True, headers=None, raw=None):
    global checks
    h = {"Authorization": "Bearer " + token} if auth else {}
    h.update(headers or {})
    if body is not None:
        h["Content-Type"] = "application/json"
    data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url + path, method=method, headers=h, data=data)
    try:
        response = urllib.request.urlopen(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    content = response.read()
    assert response.status == status, (path, response.status, content[:800])
    checks += 1
    if "application/json" in response.headers.get("Content-Type", ""):
        return json.loads(content)
    return content.decode()


def job(path, body, expected="completed"):
    key = uuid.uuid4().hex
    submitted = request(path, "POST", body, headers={"Idempotency-Key": key})
    duplicate = request(path, "POST", body, headers={"Idempotency-Key": key})
    assert submitted["id"] == duplicate["id"]
    return wait_job(submitted["id"], expected)


def wait_job(job_id, expected="completed"):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        result = request("jobs/" + job_id)
        if result["status"] in {"completed", "failed", "partial", "recovery-required", "interrupted", "cancelled"}:
            assert result["status"] == expected, result
            events = request("jobs/" + result["id"] + "/events")
            assert "event: progress" in events
            last_seq = max(int(line[4:]) for line in events.splitlines() if line.startswith("id: "))
            replay = request("jobs/" + result["id"] + "/events", headers={"Last-Event-ID": str(last_seq)})
            assert "data: " not in replay
            request("jobs/" + result["id"] + "/events", auth=False, status=401)
            return result
        time.sleep(0.3)
    raise AssertionError("Worker timeout: " + job_id)



def page_race(page):
    """Verify that the HTTP editor and an independently running MCP share a writer."""
    with server(temp, "mcp-wiki-edit", root=root / "a") as mcp:
        mcp("initialize", dict(protocolVersion="2025-03-26", capabilities={}, clientInfo=dict(name="studio-race", version="1")), modern=False)
        mcp_page = tool(mcp, "read", modern=False, path="first.md")
        saved = tool(mcp, "edit", modern=False, path="first.md", revision=mcp_page["revision"], append="MCP winner")
        assert saved["ok"], saved
        request("wikis/a/page?path=first.md", "PUT",
                {"content": "# Lost update", "expectedRevision": page["revision"]}, status=409)
        page = request("wikis/a/page?path=first.md")
        assert "MCP winner" in page["content"] and saved["revision"] == hashlib.sha1(page["content"].encode()).hexdigest()
        cfg = {"root": str(root / "a"), "access": "rw", "skipBootstrap": True, "maintenanceSourceOnly": True}
        with paused(temp, cfg, "first.md", operation="mcp", action="edit", path="first.md",
                    args={"revision": saved["revision"], "append": "MCP in progress"}) as (actor, release):
            request("wikis/a/page?path=first.md", "PUT",
                    {"content": "# Lost while busy", "expectedRevision": page["revision"]}, status=423)
            release()
            assert result(actor)["response"]["ok"]
        page = request("wikis/a/page?path=first.md")
        assert "MCP in progress" in page["content"]
        saved = request("wikis/a/page?path=first.md", "PUT",
                        {"content": page["content"] + "\nStudio winner", "expectedRevision": page["revision"]})
        assert saved["revision"] == hashlib.sha256(saved["content"].encode()).hexdigest()
        refused = tool(mcp, "replace", modern=False, path="first.md",
                       revision=hashlib.sha1(page["content"].encode()).hexdigest(), content="Lost")
        assert refused["error"] == "stale-revision", refused

root = temp / "wikis"
root.mkdir()
for name in ["a", "b"]:
    (root / name).mkdir()
(root / "b" / "separate.md").write_text("# Separate wiki\n")
env = os.environ.copy()
env["STUDIO_TOKEN"] = token
for variable in ("OAF_MODEL", "OAF_LC_MODEL", "OAF_DECIDE_MODEL", "OAF_VISUAL_MODEL", "OAF_EMBED_MODEL"):
    env.pop(variable, None)
log = open(temp / "server.log", "w")
proc = subprocess.Popen([shutil.which("ojob") or "ojob", str(base / "mini-a-wiki-studio.yaml"), f"onport={port}", f"studiohome={temp / 'state'}", "studioallowroots=" + json.dumps([str(root)]), "openbrowser=false"], cwd=temp, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
try:
    deadline = time.monotonic() + 40
    while True:
        try:
            request("health")
            break
        except (OSError, TimeoutError):
            if time.monotonic() > deadline:
                raise AssertionError((temp / "server.log").read_text())
            time.sleep(0.3)
    if args.page_race_only:
        request("wikis", "POST", {"id": "a", "name": "A", "root": str(root / "a"), "access": "rw"})
        page = request("wikis/a/pages", "POST", {"path": "first.md", "content": "---\r\ntitle: 'First' # keep\r\n---\r\n# First\r\n[[next]]\r\n", "expectedRevision": None})
        assert "# keep\r\n" in page["content"]
        request("wikis/a/page?path=first.md", "PUT", {"content": "# Conflict", "expectedRevision": "old"}, status=409)
        page = request("wikis/a/page?path=first.md", "PUT", {"content": page["content"] + "Extra\r\n", "expectedRevision": page["revision"]})
        page_race(page)
        print(f"PASS: {checks} HTTP assertions for the Studio/MCP writer race")
        raise SystemExit(0)
    # Static assets must come from the selected package even from an unrelated cwd.
    for route, relative in [("/", "index.html"), ("/studio.js", "studio.js"), ("/studio-mcp.js", "studio-mcp.js"), ("/studio-ontology.js", "studio-ontology.js"), ("/studio-theme.js", "studio-theme.js"), ("/studio.css", "studio.css")]:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}" + route, timeout=30) as response:
            assert response.status == 200
            assert response.read() == (base / "public/studio" / relative).read_bytes()
            checks += 1
    assert request("session")["browseUri"] == "/browse"
    for route, relative in [("/browse?wiki=a", "browse.html"), ("/studio-browse.js", "studio-browse.js")]:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}" + route, timeout=30) as response:
            assert response.read() == (base / "public/studio" / relative).read_bytes()
            checks += 1
    request("wikis/a/children", auth=False, status=401)
    request("wikis/a/page?path=index.md", auth=False, status=401)
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/js/chart.js", timeout=30) as response:
        assert response.status == 200 and b"Chart" in response.read()
        checks += 1
    for path in ["health", "session", "wikis", "jobs", "audit", "wikis/a/graph/html"]:
        request(path, auth=False, status=401)
    request("session", headers={"Origin": "https://evil.invalid"}, status=403)
    for name in ["a", "b"]:
        request("wikis", "POST", {"id": name, "name": name.upper(), "root": str(root / name), "access": "rw"})
    # Export an oversized read-only graph through the real scheduler and download route.
    large = root / "large"
    graph_dir = large / ".mini-a-wiki-graph"
    graph_dir.mkdir(parents=True)
    (large / "one.md").write_text("# One")
    graph = {"nodes": {f"node-{n}": {"props": {"title": "x" * 900}} for n in range(5001)}, "edges": []}
    snapshot = graph_dir / "graph.json"
    snapshot.write_text(json.dumps(graph))
    request("wikis", "POST", {"id": "large", "name": "Large", "root": str(large), "access": "ro"})
    export = "wikis/large/graph/export"
    assert request("wikis/large/graph/html", status=413)["error"]["code"] == "graph_limit"
    assert request(export)["ready"] is False
    first = request(export, "POST", {}, headers={"Idempotency-Key": uuid.uuid4().hex})
    duplicate = request(export, "POST", {}, headers={"Idempotency-Key": uuid.uuid4().hex})
    assert duplicate.get("ready") or duplicate["id"] == first["id"]
    progress = request(export)
    assert progress.get("ready") or progress["id"] == first["id"]
    request("wikis/large/children")
    wait_job(first["id"])
    assert request(export)["ready"] and request(export, "POST", {})["ready"]
    request(export + "?file=true", auth=False, status=401)
    artifact = request(export + "?file=true")
    assert len(artifact) > 8388608 and "node-5000" in artifact
    graph["nodes"]["extra"] = {}
    snapshot.write_text(json.dumps(graph))
    assert request(export)["ready"] is False
    request(export + "?file=true", status=404)
    # Resolve recursive inputs and run the model-free collection actions in real workers.
    collections = root / "a" / "collections"
    for folder in ["before", "after"]:
        (collections / folder).mkdir(parents=True)
    (collections / "before" / "old.md").write_text("# Identical\n")
    (collections / "after" / "new.md").write_text("# Identical\n")
    (collections / "before" / "changed.md").write_text("before\n")
    (collections / "after" / "changed.md").write_text("after\n")
    for action in ["compare", "index", "duplicates"]:
        options = {"action": action, "items": ["collections/before", "collections/after"], "destination": "collections/report.md"}
        preview = request("wikis/a/collections/preview", "POST", options)
        assert len(preview["paths"]) == 4
        options["revision"] = preview["revision"]
        draft = job("wikis/a/collections/draft", options)["result"]
        assert draft["covered"] == 4
        if action == "compare":
            assert "Moved" in draft["content"] and "- before" in draft["content"] and "+ after" in draft["content"], draft
        elif action == "duplicates":
            assert len(draft["duplicates"]) == 1 and len(draft["duplicates"][0]) == 2, draft
        else:
            assert "old.md" in draft["content"]
    shutil.rmtree(collections)
    # Studio preview issues a revision-bound per-index approval and preserves the old bytes.
    index_dir = root / "a" / "imported-index"
    index_dir.mkdir()
    index_path = index_dir / "index.md"
    index_path.write_text("# Old index\n")
    index_upload = str(uuid.uuid4())
    request("uploads", "POST", headers={"X-Upload-ID": index_upload, "X-Upload-Path": "index.md"},
            raw=b"# Source index\n\nKeep this navigation.\n")
    request("wikis/a/sources", "POST", {"id": "index-fixture", "name": "Index fixture", "type": "upload", "uploadId": index_upload})
    index_run = {"sourceId": "index-fixture", "revision": index_upload, "preview": True,
                 "options": {"section": "imported-index"}}
    candidate = job("wikis/a/ingestions", index_run)["result"]["index_replacements"][0]
    assert candidate["page"] == "imported-index/index.md"
    assert index_path.read_text() == "# Old index\n"
    index_path.write_text("# Edited after preview\n")
    blocked = job("wikis/a/ingestions",
                  dict(index_run, preview=False, indexReplacements=[candidate["replacement_id"]]),
                  expected="failed")
    assert blocked["result"]["reason"] == "stale-index-preview", blocked
    assert index_path.read_text() == "# Edited after preview\n"
    candidate = job("wikis/a/ingestions", index_run)["result"]["index_replacements"][0]
    accepted = job("wikis/a/ingestions",
                   dict(index_run, preview=False, indexReplacements=[candidate["replacement_id"]]))["result"]
    assert accepted["index_backups"][0]["page"] == "imported-index/index.md"
    assert "Keep this navigation." in index_path.read_text()
    # The default Office quota reaches Preview and Apply without model credentials.
    settings_path = "wikis/a/settings/ingestion"
    settings = request(settings_path)
    assert settings["effective"]["maxfilesize"] == 8388608
    assert settings["maxfilesizeInherited"]
    assert settings["limits"] == {"maxfilesize": 134217728, "ordinaryBytes": 8388608, "officeBytes": 134217728}
    large_workbook = io.BytesIO()
    sample = fixtures / "sample.xlsx"
    with zipfile.ZipFile(sample) as original, zipfile.ZipFile(large_workbook, "w") as enlarged:
        for name in original.namelist():
            content = original.read(name)
            if name == "[Content_Types].xml":
                content = content.replace(b"</Types>", b'<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
            if name == "xl/_rels/workbook.xml.rels":
                content = content.replace(b"</Relationships>", b'<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
            if name == "xl/worksheets/sheet1.xml":
                rows = [f'<row r="{i}"><c r="A{i}" t="s"><v>{i - 1}</v></c></row>' for i in range(1, 257)]
                rows.append('<row r="257"><c r="A257" t="inlineStr"><is><t>Glacierledger</t></is></c></row>')
                content = ('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
                           ''.join(rows) + '</sheetData></worksheet>').encode()
            enlarged.writestr(name, content)
        with enlarged.open("xl/sharedStrings.xml", "w") as strings:
            strings.write(b'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">')
            for index in range(65536):
                strings.write(f"<si><t>Row {index} ".encode() + b"x" * 1024 + b"</t></si>")
            strings.write(b"</sst>")
    payload = large_workbook.getvalue()
    large_workbook.close()
    large_size = len(payload)
    assert 65 * 1024 * 1024 < large_size < 67 * 1024 * 1024
    request(settings_path, "PUT", {"maxfilesize": 134217729}, status=400)
    settings = request(settings_path, "PUT", {"concurrency": 2})
    assert settings["maxfilesizeInherited"]
    large_id = str(uuid.uuid4())
    uploaded = request("uploads", "POST", headers={"X-Upload-ID": large_id, "X-Upload-Path": "large.xlsx"}, raw=payload)
    assert uploaded["checksum"] == hashlib.sha256(payload).hexdigest()
    del payload
    request("uploads", "POST", headers={"X-Upload-ID": large_id, "X-Upload-Path": "oversized.md"},
            raw=b" " * (8388608 + 1), status=413)
    request("wikis/a/sources", "POST", {"id": "large", "name": "Large", "type": "upload", "uploadId": large_id})
    large_run = {"sourceId": "large", "revision": large_id, "preview": True, "options": {"maxfiles": 1}}
    preview = job("wikis/a/ingestions", large_run)["result"]
    assert preview["office_documents"][0]["source"] == "large.xlsx"
    assert preview["office_documents"][0]["parts"] > 1
    large_apply = job("wikis/a/ingestions", dict(large_run, preview=False))
    assert large_apply["result"]["written"] == preview["planned_writes"]
    assert "Reusing staged Office parts" in request("jobs/" + large_apply["id"] + "/events")
    large_hits = request("wikis/a/search?q=Glacierledger")["results"]
    assert any(hit.get("sourceFile") == "large.xlsx" and "257" in hit.get("sourceLocation", "") for hit in large_hits)
    assert job("wikis/a/ingestions", dict(large_run, preview=False))["result"]["skipped_unchanged"] == 1
    settings = request(settings_path, "PUT", {"maxfilesize": 8388608})
    assert not settings["maxfilesizeInherited"]
    assert job("wikis/a/ingestions", large_run)["result"]["skipped_oversized"]
    override = dict(large_run, options={"tuning": {"maxfilesize": None}})
    assert job("wikis/a/ingestions", override)["result"]["office_documents"]
    run_limit = dict(large_run, options={"maxfilesize": large_size - 1})
    assert job("wikis/a/ingestions", run_limit)["result"]["skipped_oversized"]
    assert request(settings_path, "PUT", {"maxfilesize": None})["maxfilesizeInherited"]
    disabled = dict(large_run, options={"officeparts": "off"})
    assert "Set Office extraction to auto" in job("wikis/a/ingestions", disabled)["result"]["skipped_oversized"][0]
    request(settings_path, "PUT", {})
    # Structured imports preserve original source names and reuse the preview's parts.
    office_id = str(uuid.uuid4())
    for suffix in ("docx", "xlsx"):
        filename = "sample." + suffix
        fixture = fixtures / filename
        request("uploads", "POST", headers={"X-Upload-ID": office_id, "X-Upload-Path": filename}, raw=fixture.read_bytes())
    request("wikis/a/sources", "POST", {"id": "office", "name": "Office", "type": "upload", "uploadId": office_id})
    office_run = {"sourceId": "office", "revision": office_id, "preview": True, "options": {"mode": "normalize", "officeparts": "always"}}
    office_preview = job("wikis/a/ingestions", office_run)["result"]
    assert {item["source"] for item in office_preview["office_documents"]} == {"sample.xlsx", "sample.docx"}
    assert not (root / "a" / "office").exists()
    office_apply = job("wikis/a/ingestions", dict(office_run, preview=False))
    assert office_apply["result"]["written"] == office_preview["planned_writes"]
    office_events = request("jobs/" + office_apply["id"] + "/events")
    assert "Reusing staged Office parts" in office_events
    for document in office_preview["office_documents"]:
        index = root / "a" / document["index"]
        assert index.is_file() and "-parts/" in index.read_text()
        prefix = str(index.with_name(index.stem + "-parts").relative_to(root / "a")) + "/"
        parts = [root / "a" / name for name in office_preview["planned_writes"] if name.startswith(prefix)]
        assert len(parts) == document["parts"]
        assert all("source_locator:" in part.read_text() for part in parts)
    office_hits = request("wikis/a/search?q=OpenAF%20DOCX")
    assert any("-parts/" in hit["path"] and hit.get("sourceFile") == "sample.docx" and hit.get("sourceLocation") for hit in office_hits["results"])
    office_again = job("wikis/a/ingestions", dict(office_run, preview=False))["result"]
    assert office_again["skipped_unchanged"] == 2
    workbook = next(doc for doc in office_preview["office_documents"] if doc["source"].endswith(".xlsx"))
    sheet = workbook["dividers"][0]
    choice = {"digest": workbook["digest"], "groups": [{"name": sheet["label"], "ids": [sheet["id"]]}]}
    selected = dict(office_run, options={"officeparts": "always", "officeSelections": {"sample.xlsx": choice}})
    proposal = job("wikis/a/ingestions", selected)["result"]
    assert any(p.endswith("/contents.md") for p in proposal["planned_writes"]), proposal
    assert proposal["planned_removals"]
    selected["options"]["officeReceipts"] = {doc["source"]: doc["receipt"] for doc in proposal["office_documents"]}
    applied = job("wikis/a/ingestions", dict(selected, preview=False))["result"]
    assert applied["ok"] and set(applied["written"]) == set(proposal["planned_writes"]), applied
    repeat = job("wikis/a/ingestions", dict(office_run, preview=False))["result"]
    assert repeat["skipped_unchanged"] == 2, repeat
    # Folder moves and deletions must survive re-import, including restoration through the picker.
    group_path = next(p.rsplit("/", 1)[0] for p in applied["written"] if p.endswith("/contents.md"))
    moved_path = "office/relocated-sheet"
    move = {"source": group_path, "destination": moved_path}
    move["expectedRevision"] = request("wikis/a/folders/preview", "POST", move)["revision"]
    job("wikis/a/folders/move", move)
    after_move = job("wikis/a/ingestions", dict(office_run, preview=False))["result"]
    assert (root / "a" / moved_path / "contents.md").exists() and not (root / "a" / group_path).exists(), after_move
    removal = {"source": moved_path}
    removal["expectedRevision"] = request("wikis/a/folders/preview", "POST", removal)["revision"]
    removal["confirmation"] = moved_path
    job("wikis/a/folders/delete", removal)
    after_delete = job("wikis/a/ingestions", dict(office_run, preview=False))["result"]
    assert not (root / "a" / moved_path).exists() and not (root / "a" / group_path).exists(), after_delete
    restore = job("wikis/a/ingestions", selected)["result"]
    selected["options"]["officeReceipts"] = {doc["source"]: doc["receipt"] for doc in restore["office_documents"]}
    job("wikis/a/ingestions", dict(selected, preview=False))
    assert (root / "a" / group_path / "contents.md").exists()
    # A small document still falls back if ordinary extraction truncates its text.
    long_document = io.BytesIO()
    with zipfile.ZipFile(fixtures / "sample.docx") as original, zipfile.ZipFile(long_document, "w") as expanded:
        for name in original.namelist():
            content = original.read(name)
            if name == "word/document.xml":
                paragraph = b"<w:p><w:r><w:t>" + b"Readable paragraph text. " * 40 + b"</w:t></w:r></w:p>"
                content = (b'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
                           paragraph * 1050 + b"</w:body></w:document>")
            expanded.writestr(name, content)
    assert long_document.tell() < 8388608
    long_id = str(uuid.uuid4())
    request("uploads", "POST", headers={"X-Upload-ID": long_id, "X-Upload-Path": "long.docx"}, raw=long_document.getvalue())
    request("wikis/a/sources", "POST", {"id": "long", "name": "Long document", "type": "upload", "uploadId": long_id})
    long_result = job("wikis/a/ingestions", {"sourceId": "long", "revision": long_id})["result"]
    assert long_result["office_documents"][0]["parts"] > 1
    page = request("wikis/a/pages", "POST", {"path": "first.md", "content": "---\r\ntitle: 'First' # keep\r\n---\r\n# First\r\n[[next]]\r\n", "expectedRevision": None})
    assert "# keep\r\n" in page["content"]
    request("wikis/a/page?path=first.md", "PUT", {"content": "# Conflict", "expectedRevision": "old"}, status=409)
    page = request("wikis/a/page?path=first.md", "PUT", {"content": page["content"] + "Extra\r\n", "expectedRevision": page["revision"]})
    page_race(page)
    request("wikis/a/page?path=..%2Foutside.md", status=400)
    request("wikis/a/page?path=AGENTS.md", status=400)
    request("wikis/a/search?q=First")
    aggregate = request("search?q=wiki")
    assert sorted(item["wikiId"] for item in aggregate["coverage"]) == ["a", "b", "large"]
    request("wikis/a/backlinks?path=first.md")
    children = request("wikis/a/children?limit=1")
    assert children["items"] and children["total"] >= 1
    request("wikis/a/children?path=..%2Foutside", status=400)
    graph_status = request("wikis/a/graph/stats")
    assert graph_status["source"] in {"markdown-links-fallback", "knowledge-graph-snapshot"}
    request("wikis/a", "PATCH", {"graph": {"enabled": False}})
    assert request("wikis/a/graph/stats")["source"] == "markdown-links-fallback"
    request("wikis/a", "PATCH", {"graph": {"enabled": True}})

    for attack in ["slip", "symlink", "duplicate", "bomb", "encrypted"]:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
            if attack == "slip":
                z.writestr("../escape.md", "escape")
            elif attack == "symlink":
                info = zipfile.ZipInfo("link.md")
                info.create_system = 3
                info.external_attr = 0xA1FF << 16
                z.writestr(info, "target.md")
            elif attack == "duplicate":
                z.writestr("A.md", "one")
                z.writestr("a.md", "two")
            elif attack == "bomb":
                z.writestr("large.md", "a" * 1048576)
            else:
                z.writestr("private.md", "encrypted flag")
        data = bytearray(buf.getvalue())
        if attack == "encrypted":
            data[data.index(b"PK\x01\x02") + 8] |= 1
            data[6] |= 1
        upload_id = str(uuid.uuid4())
        request("uploads", "POST", headers={"X-Upload-ID": upload_id, "X-Upload-Path": "attack.zip"}, raw=bytes(data))
        request("wikis/a/sources", "POST", {"id": attack, "name": attack, "type": "upload", "uploadId": upload_id}, status=400)
    assert not (temp / "escape.md").exists()
    assert (root / "b" / "separate.md").read_text() == "# Separate wiki\n"
    html = request("wikis/b/graph/html")
    assert "Markdown page links" in html and "mini-a-wiki-graph-node" in html
    job("wikis/a/graph/rebuild", {"semantic": False})
    preview = request("wikis/a/graph/preview", "POST", {"reconcile": "lexical"})
    assert preview["preview"] and preview["modelCalls"] == 0
    job("wikis/a/graph/upgrade", {"confirmExpensive": True, "reconcile": "lexical"})
    diagnostics = request("wikis/a/graph/stats?detailed=true")
    assert "connectivity" in diagnostics["stats"]
    job("wikis/a/graph/reconcile", {"reconcile": "lexical"})
    settings = request("wikis/a/dreams/settings", "PUT", {"dreamwikipolicy": "preserve"})
    assert settings["policy"] == "preserve"
    assert request("wikis/a")["dreamwikipolicy"] == "preserve"
    assert request("wikis/b")["dreamwikipolicy"] == "manage"
    before = {p.relative_to(root / "a"): p.read_bytes() for p in (root / "a").rglob("*") if p.is_file()}
    job("wikis/a/dreams", {"mode": "plan", "options": {"semantic": False}})
    after = {p.relative_to(root / "a"): p.read_bytes() for p in (root / "a").rglob("*") if p.is_file()}
    assert before == after, "Plan changed the wiki"
    request("wikis/a/dreams/settings", "PUT", {"dreamwikipolicy": "manage"})
    request("wikis/a/dreams", "POST", {"mode": "reorg", "options": {}}, status=400, headers={"Idempotency-Key": uuid.uuid4().hex})
    upload_id = str(uuid.uuid4())
    request("uploads", "POST", headers={"X-Upload-ID": upload_id, "X-Upload-Path": "nested%2Fsource.md"}, raw=b"# Imported\n\nA deterministic source.\n")
    request("wikis/a/sources", "POST", {"id": "docs", "name": "Docs", "type": "upload", "uploadId": upload_id})
    job("wikis/a/ingestions", {"sourceId": "docs", "revision": upload_id, "preview": True, "options": {"mode": "raw"}})
    applied = job("wikis/a/ingestions", {"sourceId": "docs", "revision": upload_id, "preview": False, "options": {"mode": "raw"}})
    assert applied["backupId"]
    job("wikis/a/dreams", {"mode": "indexes", "options": {"semantic": False}})
    # Recursive operations use real workers, verified snapshots and deduplicated requests.
    folder = root / "b" / "old folder"
    (folder / "nested" / "empty").mkdir(parents=True)
    (folder / "index.md").write_text("# Folder\n[Page](nested/café.md)\n")
    (folder / "nested" / "café.md").write_text("# FolderNeedle\n![Asset](../asset.bin)\n")
    (folder / "asset.bin").write_bytes(b"\x00\xffasset")
    (root / "b" / "incoming.md").write_text("# Incoming\n[Folder](old folder/index.md)\n[unfinished](" + "x" * 4096 + "\n")
    preview = request("wikis/b/folders/preview", "POST", {"source": "old folder", "destination": "renamed folder"})
    assert (preview["pages"], preview["files"], preview["folders"]) == (2, 3, 3)
    assert preview["incomingLinks"][0]["path"] == "incoming.md"
    moved = job("wikis/b/folders/move", {"source": "old folder", "destination": "renamed folder", "expectedRevision": preview["revision"]})
    assert moved["backupId"] and moved["result"]["recovery_pending"] is False
    assert (root / "b" / "renamed folder" / "nested" / "empty").is_dir()
    assert (root / "b" / "renamed folder" / "asset.bin").read_bytes() == b"\x00\xffasset"
    preview = request("wikis/b/folders/preview", "POST", {"source": "renamed folder"})
    request("wikis/b/folders/delete", "POST", {"source": "renamed folder", "expectedRevision": preview["revision"], "confirmation": "wrong"}, status=400)
    incoming = (root / "b" / "incoming.md").read_bytes()
    deleted = job("wikis/b/folders/delete", {"source": "renamed folder", "expectedRevision": preview["revision"], "confirmation": "renamed folder"})
    assert not (root / "b" / "renamed folder").exists()
    assert (root / "b" / "incoming.md").read_bytes() == incoming
    fingerprint = request("wikis/b/overview")["studio"]["fingerprint"]
    restore_id = deleted["backupId"]
    job("wikis/b/backups/" + restore_id + "/restore", {"expectedFingerprint": fingerprint, "confirmation": restore_id + ":" + fingerprint, "externalProcessesStopped": True})
    assert (root / "b" / "renamed folder" / "nested" / "empty").is_dir()
    assert (root / "b" / "renamed folder" / "asset.bin").read_bytes() == b"\x00\xffasset"
    backup_job = job("wikis/a/backups", {})
    backup_id = backup_job["result"]["backupId"]
    fingerprint = request("wikis/a/overview")["studio"]["fingerprint"]
    job("wikis/a/backups/" + backup_id + "/restore", {"expectedFingerprint": fingerprint, "confirmation": backup_id + ":" + fingerprint, "externalProcessesStopped": True})
    history = request("jobs?wikiId=a")["items"]
    assert all(j["deletion"]["allowed"] for j in history)
    request("jobs/" + backup_job["id"], "DELETE", {"wikiId": "a", "confirmation": "delete-history"}, auth=False, status=401)
    request("jobs/" + backup_job["id"], "DELETE", {"wikiId": "b", "confirmation": "delete-history"}, status=404)
    request("jobs/" + backup_job["id"], "DELETE", {"wikiId": "a", "confirmation": "delete-history"})
    request("jobs/" + backup_job["id"], status=404)
    backups = request("wikis/a/backups")["items"]
    assert next(b for b in backups if b["id"] == backup_id)["origin"] == "manual"
    request("wikis/a/backups/" + backup_id, "DELETE", {"confirmation": "wrong"}, status=400)
    request("wikis/a/backups/" + backup_id, "DELETE", {"confirmation": backup_id, "acknowledgeLast": True})
    assert backup_id not in {b["id"] for b in request("wikis/a/backups")["items"]}
    retained = request("jobs?wikiId=a")["items"]
    request("jobs", "DELETE", {"wikiId": "a", "ids": [j["id"] for j in retained], "confirmation": "delete-history"})
    assert request("jobs?wikiId=a")["total"] == 0
    request("wikis/b", "PATCH", {"access": "ro"})
    request("wikis/b/pages", "POST", {"path": "denied.md", "content": "# Denied", "expectedRevision": None}, status=403)
    request("wikis/b/dreams", "POST", {"mode": "apply"}, status=403, headers={"Idempotency-Key": uuid.uuid4().hex})
    request("wikis/b", "DELETE")
    assert (root / "b" / "separate.md").is_file()
    # A deleted root can still be removed from the initial registry list.
    (root / "gone").mkdir()
    request("wikis", "POST", {"id": "gone", "name": "Gone wiki", "root": str(root / "gone"), "access": "rw"})
    shutil.rmtree(root / "gone")
    assert next(w for w in request("wikis")["items"] if w["id"] == "gone")["rootState"] == "missing"
    request("wikis/gone", "DELETE")
    assert "gone" not in {w["id"] for w in request("wikis")["items"]}
    assert not (root / "gone").exists()
    # Check the parser diagnostic before the restart lowers the Office staging quota to 32 bytes.
    with io.BytesIO() as workbook:
        with zipfile.ZipFile(sample) as original, zipfile.ZipFile(workbook, "w") as broken:
            for name in original.namelist():
                data = original.read(name)
                if name == "xl/worksheets/sheet1.xml":
                    data = data.replace(b'<row r="1"', b'<row r="private-password-marker"', 1)
                broken.writestr(name, data)
        broken_id = str(uuid.uuid4())
        broken_file = "Broken workbook.xlsx"
        request("uploads", "POST", headers={"X-Upload-ID": broken_id, "X-Upload-Path": broken_file}, raw=workbook.getvalue())
    request("wikis/a/sources", "POST", {"id": "broken-office", "name": "Broken Office", "type": "upload", "uploadId": broken_id})
    broken_run = {"sourceId": "broken-office", "revision": broken_id, "options": {"officeparts": "always"}}
    broken_result = job("wikis/a/ingestions", broken_run, expected="recovery-required")["result"]
    # Both supported parser generations redact the cell value; the older one includes an exit status.
    assert broken_result["failed"] in [
        [{"source": broken_file, "error": "Cannot extract Office document (java.lang.NumberFormatException)"}],
        [{"source": broken_file, "error": "Cannot extract Office document (java.lang.NumberFormatException, parser exit 1)"}],
    ], broken_result["failed"]
    assert not broken_result["planned_writes"]

    # Simulate an abrupt crash; no active engine is being interrupted here.
    os.killpg(proc.pid, signal.SIGKILL)
    proc.wait(timeout=10)
    before_restart = {p.relative_to(root / "a"): p.read_bytes() for p in (root / "a").rglob("*") if p.is_file()}
    seeded = []
    for state in ["queued", "running"]:
        job_id = str(uuid.uuid4())
        directory = temp / "state/jobs" / job_id
        directory.mkdir()
        (directory / "job.json").write_text(json.dumps({"version": 1, "id": job_id, "wikiId": "a", "operation": "dream.reorg", "params": {}, "status": state, "createdAt": "2026-01-01T00:00:00Z", "phase": state}))
        seeded.append(job_id)
    # Restart with a SLON array and verify that both roots reach the active configuration.
    second_root = temp / "team wikis"
    second_root.mkdir()
    slon_roots = f'["{root}" | "{second_root}"]'
    proc = subprocess.Popen([shutil.which("ojob") or "ojob", str(base / "mini-a-wiki-studio.yaml"), f"onport={port}", f"studiohome={temp / 'state'}", "studioallowroots=" + slon_roots, "studiomaxstagebytes=32", "studiobrowseuri=/wiki/read/", "openbrowser=false"], cwd=temp, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    deadline = time.monotonic() + 40
    while True:
        try:
            request("health")
            break
        except OSError:
            if time.monotonic() > deadline:
                raise AssertionError((temp / "server.log").read_text())
            time.sleep(0.3)
    assert json.loads((temp / "state/config.json").read_text())["roots"] == [str(root), str(second_root)]
    for job_id in seeded:
        assert request("jobs/" + job_id)["status"] == "interrupted"
    request("jobs", "DELETE", {"wikiId": "a", "ids": seeded, "confirmation": "delete-history"}, status=409)
    assert before_restart == {p.relative_to(root / "a"): p.read_bytes() for p in (root / "a").rglob("*") if p.is_file()}, "Restart replayed a mutating job"
    session = request("session")
    assert session["browseUri"] == "/wiki/read"
    for route in ["/wiki/read", "/wiki/read/"]:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}" + route, timeout=30) as response:
            assert response.read() == (base / "public/studio/browse.html").read_bytes()
            checks += 1
    assert not session["canTestWiki"] and not any(session["models"]["actions"].values())
    assert all(role["status"] == "missing" for role in session["models"]["roles"].values())
    png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=")
    mixed_id = str(uuid.uuid4())
    for filename, data in (("notes.md", b"# Notes\n\nModel-free notes.\n"), ("figure.png", png)):
        request("uploads", "POST", headers={"X-Upload-ID": mixed_id, "X-Upload-Path": filename}, raw=data)
    request("wikis/a/sources", "POST", {"id": "mixed", "name": "Mixed", "type": "upload", "uploadId": mixed_id, "adhoc": True})
    mixed = {"sourceId": "mixed", "revision": mixed_id}
    preview = job("wikis/a/ingestions", mixed)
    assert preview["result"]["eligible_sources"] == ["notes.md"], preview
    assert [item["path"] for item in preview["result"]["skipped_model"]] == ["figure.png"], preview
    imported = job("wikis/a/ingestions", dict(mixed, preview=False, expectedModelSkips=["figure.png"]), expected="partial")
    assert imported["result"]["llm_calls"] == 0 and imported["result"]["written"] == ["mixed/notes.md"], imported
    assert any(item["id"] == "mixed" for item in request("wikis/a/sources")["items"])
    request("wikis/a/ingestions", "POST", dict(mixed, options={"mode": "distill"}), status=422, headers={"Idempotency-Key": uuid.uuid4().hex})
    only_image = job("wikis/a/ingestions", dict(mixed, options={"include": "figure.png"}))
    assert only_image["result"]["eligible_sources"] == [] and len(only_image["result"]["skipped_model"]) == 1

    # An Office staging failure during reimport preserves the last applied pages.
    prior_pages = {name: (root / "a" / name).read_bytes() for name in large_apply["result"]["written"]}
    stage_failure = job("wikis/a/ingestions", dict(large_run, preview=False), expected="recovery-required")["result"]
    assert any(item["source"] == "large.xlsx" and "staging" in item["error"] for item in stage_failure["failed"]), stage_failure
    assert prior_pages == {name: (root / "a" / name).read_bytes() for name in prior_pages}

    print(f"PASS: {checks} HTTP assertions; real isolated worker, raw ingest, plan, graph, indexes, backup and restore; no model/network")
finally:
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
        proc.wait()
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    log.close()
    if os.environ.get("STUDIO_KEEP_TESTS"):
        print("Retained test state:", temp)
    else:
        shutil.rmtree(temp)
