"""Exercise the editing wiki MCP through its real server: revisions, exact edits and read-only wikis."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile
from wikiMcpSkills import server
from wikiMutationProcesses import REPO, elasticsearch, legacy_section, moves, paused, races, result, seaweedfs

WRITE = {"create", "edit", "replace", "move", "delete", "create_section", "reindex"}


def client(rpc):
    rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={}, clientInfo=dict(name="fixture", version="1")), modern=False)
    tools = {t["name"].removeprefix("kb-"): t for t in rpc("tools/list", modern=False)["tools"]}

    def call(tool, **args):
        result = rpc("tools/call", dict(name="kb-" + tool, arguments=args), modern=False)
        text = result["content"][0]["text"]
        try:
            return json.loads(text)
        except ValueError:
            return text
    return tools, call


def editing(work, transport, v2):
    root = work / (transport + str(v2))
    root.mkdir()
    (root / "Setup.md").write_text("---\ntitle: Setup\n---\n# Setup\n\n## Settings\n\nKeep me.\n\n## Set\n\n```\n## Set\n```\nOld text.\n\n### Detail\n\nGone.\n\n## End\n\nLast last\n")
    (root / "Links.md").write_text("# Links\n\nSee [setup](Setup.md).\n")
    with server(work, "mcp-wiki-edit", transport, ["wikiretrievalv2=" + v2], root=root) as rpc:
        tools, call = client(rpc)
        assert WRITE <= set(tools) and not any(t.startswith("ontology") for t in tools), sorted(tools)
        assert tools["delete"]["annotations"]["destructiveHint"] and tools["read"]["annotations"]["readOnlyHint"]
        assert "Team Handbook" in tools["edit"]["description"] and "{{" not in json.dumps(tools), tools["edit"]

        # A section needs its exact heading. "Set" is not "Settings", and a code block has no headings.
        page = call("read", path="Setup.md")
        first = page["revision"]
        done = call("edit", path="Setup.md", revision=first, section="Set", content="New text.")
        text = (root / "Setup.md").read_text()
        assert done["ok"] and "Keep me." in text and "New text." in text and "Gone." not in text and "## End" in text, text
        # The returned revision continues, and the old one is refused.
        assert call("read", path="Setup.md")["revision"] == done["revision"]
        stale = call("edit", path="Setup.md", revision=first, append="Lost")
        assert "stale-revision" in str(stale), stale
        unclear = call("edit", path="Setup.md", revision=done["revision"], oldText="ast", newText="x")
        assert "text-not-unique" in str(unclear), unclear
        both = call("edit", path="Setup.md", revision=done["revision"], oldText="New", newText="x", append="y")
        assert "invalid-edit" in str(both) and "text-not-found" in str(call("edit", path="Setup.md", revision=done["revision"], oldText="absent", newText="x"))
        done = call("edit", path="Setup.md", revision=done["revision"], oldText="New text.", newText="Costs $1 & $& more.")
        done = call("edit", path="Setup.md", revision=done["revision"], append="Tail line")
        text = (root / "Setup.md").read_text()
        assert "Costs $1 & $& more." in text and text.rstrip().endswith("Tail line") and "Lost" not in text, text

        # Someone edits the file directly between the read and the edit.
        (root / "Setup.md").write_text(text + "\nHuman note\n")
        assert "stale-revision" in str(call("replace", path="Setup.md", revision=done["revision"], content="# Empty"))
        assert "Human note" in (root / "Setup.md").read_text()

        # A new page is found at once, and is never overwritten by create.
        assert call("create", path="guides/Zebra.md", content="---\ntitle: Zebra\ndescription: Striped animal\n---\n# Zebra\n\nQuagga relative.\n")["ok"]
        assert "guides/Zebra.md" in json.dumps(call("search", query="Quagga"))
        assert "page-exists" in str(call("create", path="guides/Zebra.md", content="# Other"))
        for bad in ("../out.md", "@team/a.md", ".mini-a-wiki-state/x.md", ".git/x.md"):
            assert '"ok": true' not in json.dumps(call("create", path=bad, content="# X")), bad
        assert not (work / "out.md").exists()

        # Moving repairs links. Deleting names the links that break.
        setup = call("read", path="Setup.md")
        assert call("move", path="Setup.md", to="guides/Setup.md", revision=setup["revision"])["ok"]
        assert "guides/Setup.md" in (root / "Links.md").read_text()
        assert "revision" in str(call("delete", path="guides/Setup.md", revision="")) and (root / "guides/Setup.md").exists()
        gone = call("delete", path="guides/Setup.md", revision=call("read", path="guides/Setup.md")["revision"])
        assert gone["ok"] and "Links.md" in gone["brokenLinks"] and not (root / "guides/Setup.md").exists(), gone
        assert call("create_section", path="notes/")["ok"] and (root / "notes/index.md").exists()
        assert any(i["type"] == "broken_link" for i in call("lint")["issues"])
    print("Edit tools passed over", transport, "with V2", v2, flush=True)


def readonly(work):
    archive = work / "wiki.zip"
    with zipfile.ZipFile(archive, "w") as out:
        out.writestr("Home.md", "# Home\n\nHello\n")
    with server(work, "mcp-wiki-edit", root=archive) as rpc:
        tools, call = client(rpc)
        assert not WRITE & set(tools) and "Hello" in str(call("read", path="Home.md")), sorted(tools)
    print("Archive offers only reading", flush=True)


def ontology(work):
    root = work / "facts"
    root.mkdir()
    (root / "Systems.md").write_text("# Systems\n\n| Service | Description |\n|---|---|\n| Billing | Sends invoices. |\n")
    with server(work, "mcp-wiki-edit", extra=["wikiretrievalv2=true", "wikiontology=true"], root=root) as rpc:
        tools, call = client(rpc)
        assert {"ontology", "ontology_query", "ontology_curate", "ontology_refresh"} <= set(tools), sorted(tools)
        assert call("reindex").get("ok") is not False
        assert call("create", path="More.md", content="# More\n\n| Service | Description |\n|---|---|\n| Mailer | Sends mail. |\n")["ok"]
        refreshed = call("ontology_refresh")
        assert refreshed["ok"], refreshed
        assert call("ontology", operation="describe", name="Mailer")["entry"]["page"] == "More.md"
        edit = dict(decision="add", snapshot=call("ontology_query", params=dict(limit=1))["snapshot"], subject="Mailer", predicate="requires",
                    object="Billing", subjectPage="More.md", objectPage="Systems.md", author="Tester", note="Reviewed")
        assert "confirmation_required" in str(call("ontology_curate", params=edit, confirm=False))
        assert call("ontology_curate", params=edit, confirm=True)["ok"]
        links = call("ontology", operation="neighbors", name="Mailer")
        assert any(l["node"]["label"] == "Billing" for l in links["links"]), links
    print("Ontology tools passed", flush=True)


def maintenance(work):
    root = work / "ops"
    root.mkdir()
    (root / "Setup.md").write_text("# Setup\n\n## Settings\n\nKeep me.\n\n## Set\n\nOld text.\n")
    (root / "Other.md").write_text("# Other\n")
    with server(work, "mcp-wiki-ops", root=root) as rpc:
        tools, call = client(rpc)
        assert all(tools[t]["annotations"]["destructiveHint"] and "mcp-wiki-edit" in tools[t]["description"] for t in ("edit", "maintain")), tools
        revision = lambda name: hashlib.sha1((root / name).read_bytes()).hexdigest()

        # A partial heading is refused, and the exact one changes only its own section.
        assert "section-not-found" in str(call("edit", path="Setup.md", section="Sett", content="x"))
        first = revision("Setup.md")
        assert call("edit", path="Setup.md", section="Set", content="New text.")["ok"]
        text = (root / "Setup.md").read_text()
        assert "Keep me." in text and "New text." in text and "Old text." not in text, text

        # A revision is optional, but a wrong one stops every kind of change.
        for tool, args in (("edit", dict(append=True, content="Lost")), ("edit", dict(content="# Lost", raw=True)),
                           ("maintain", dict(op="delete")), ("maintain", dict(op="move", to="Moved.md"))):
            assert "stale-revision" in str(call(tool, path="Setup.md", revision=first, **args)), (tool, args)
        assert (root / "Setup.md").read_text() == text and not (root / "Moved.md").exists()
        assert call("edit", path="Setup.md", revision=revision("Setup.md"), append=True, content="Tail")["ok"]
        assert call("edit", path="Setup.md", lineInsert=1, content="")["ok"]
        assert call("maintain", op="move", path="Setup.md", to="Moved.md", revision=revision("Setup.md"))["ok"]
        assert call("maintain", op="delete", path="Moved.md", revision=revision("Moved.md"))["ok"]
        assert call("maintain", op="delete", path="Other.md")["ok"]
    print("Maintenance server checks revisions and headings", flush=True)



def cross_process(work):
    # Two real MCP servers share a page, including a revision-less legacy section editor.
    root = work / "shared"
    root.mkdir()
    original = "# Shared\n\n## Edit here\n\nOriginal.\n"
    (root / "Shared.md").write_text(original)
    with server(work, "mcp-wiki-edit", root=root, timeout=90) as modern:
        _, edit = client(modern)
        revision = edit("read", path="Shared.md")["revision"]
        with server(work, "mcp-wiki-ops", root=root, timeout=90) as legacy:
            _, ops = client(legacy)
            assert ops("edit", path="Shared.md", section="Edit here", content="Legacy winner")["ok"]
        refused = edit("replace", path="Shared.md", revision=revision, content="Lost")
        assert "stale-revision" in str(refused), refused
        assert "Legacy winner" in (root / "Shared.md").read_text()
        # The CLI uses the same writer as WikiMan. Ingestion owns a separate page.
        def cli(operation, **params):
            command = ["ojob", str(REPO / "utils/wikiOps.yaml"), "operation=" + operation, "wikiroot=" + str(root),
                       "wikiaccess=rw", "wikiretrievalv2=false", "confirm=true", "params=" + json.dumps(params)]
            return subprocess.run(command, cwd=work, text=True, capture_output=True, timeout=50)

        cli_page = work / "cli.md"
        cli_page.write_text("# CLI winner\n")
        revision = edit("read", path="Shared.md")["revision"]
        cfg = {"root": str(root), "access": "rw", "skipBootstrap": True, "maintenanceSourceOnly": True}
        with paused(work, cfg, "Shared.md", operation="mcp", action="edit", path="Shared.md",
                    args={"revision": revision, "append": "MCP winner"}) as (actor, release):
            refused = cli("wiki.write", path="Shared.md", contentfile=str(cli_page))
            assert "wiki-writer-busy" in refused.stdout + refused.stderr, refused
            release()
            assert result(actor)["response"]["ok"]
        revision = edit("read", path="Shared.md")["revision"]
        outcome = cli("wiki.write", path="Shared.md", contentfile=str(cli_page))
        assert "CLI winner" in (root / "Shared.md").read_text(), outcome
        assert edit("replace", path="Shared.md", revision=revision, content="Lost")["error"] == "stale-revision"

        # Verify that a real model-free ingestion update invalidates an earlier MCP revision.
        sources = work / "source"
        sources.mkdir()
        (sources / "receipt.md").write_text("# Receipt\n\nOriginal source.\n")
        ingest = dict(source=str(sources), section="docs", mode="raw", dryrun=False)
        outcome = cli("ingest.run", **ingest)
        managed = root / "docs" / "receipt.md"
        assert managed.is_file(), outcome
        revision = edit("read", path="docs/receipt.md")["revision"]
        (sources / "receipt.md").write_text("# Receipt\n\nCurrent source.\n")
        active = dict(cfg, maintenanceSourceOnly=False, wikiretrievalv2=False)
        with paused(work, active, "docs/receipt.md", operation="ingest", source=str(sources)) as (actor, release):
            refused = edit("replace", path="docs/receipt.md", revision=revision, content="Lost while busy")
            assert "wiki-writer-busy" in refused["error"], refused
            release()
            outcome = result(actor)
            assert outcome["response"]["ok"], outcome
        assert "Current source." in managed.read_text(), outcome
        refused = edit("replace", path="docs/receipt.md", revision=revision, content="Lost")
        assert refused["error"] == "stale-revision" and "Current source." in managed.read_text(), refused
        print("fs MCP/legacy MCP, MCP/CLI and MCP/ingestion passed", flush=True)
    legacy_section(work)
    races(work, "fs")
    moves(work, "fs")


CASES = dict(maintenance=maintenance, stdio=lambda w: editing(w, "stdio", "false"),
             http=lambda w: editing(w, "http", "true"), readonly=readonly, ontology=ontology,
             concurrency=cross_process)
with tempfile.TemporaryDirectory() as folder:
    work = Path(folder).resolve()
    for case in sys.argv[1:] or CASES:
        if case == "--es":
            elasticsearch(work)
        elif case == "--seaweedfs":
            seaweedfs(work)
        else:
            CASES[case](work)
