"""Authenticated native lookup and fallback. Use --require-direct on resolver builds."""
import concurrent.futures
from functools import partial
import re
import sys
import subprocess
import shlex
import time
import urllib.error
from unittest.mock import patch

from nativeSkills import PAGE, Path, os, json, server, skill_text, tempfile, tool
from nativeSkillsOAuth import issuer, bearer
from wikiMcpSkills import REPO

OPTS = ["modern=true", "skillsmcpdirect=true"]


def denied(rpc, uri):
    for method in ("skills/get", "resources/read"):
        error = rpc(method, {"uri": uri}, failure=True)
        assert error["code"] == -32602 and "private" not in json.dumps(error), error


def sealed(work, safe, grant=None, **settings):
    desc = "mcp-skills-safe" if safe else "mcp-skills"
    with server(work, desc, timeout=90, **settings) as rpc:
        for name in (["search"] if safe else ["search", "recommend"]):
            result = tool(rpc, name, **({"query": "quartz"} if name == "search" else {"task": "quartz"}))
            assert result and "skill://" not in json.dumps(result)
        entries = rpc("skills/list")["skills"]
        assert len(entries) == 1 and "private-marker" not in skill_text(rpc, entries[0], "SKILL.md")
        assert len(rpc("resources/list")["resources"]) == 1
        denied(rpc, "skill://inspect-device/SKILL.md")
        if grant:
            denied(rpc, grant)
        rpc("resources/directory/read", {"uri": "skill://inspect-device/"}, failure=True)


def stdio(work):
    root = work / "wiki"
    other = work / "two"
    other.mkdir()
    (other / "private.md").write_text(PAGE.replace("private-marker", "mounted-marker"))
    mounts = [{"name": "ops", "root": str(other)}]
    opts = OPTS + ["wikimounts=" + json.dumps(mounts, separators=(",", ":"))]
    with server(work, "mcp-skills", extra=["modern=true", "skillsmcpdirect=false", opts[-1]], timeout=90) as rpc:
        tools = rpc("tools/list")
        assert "skillUri" not in tool(rpc, "search", query="quartz")[0]
    with server(work, "mcp-skills", extra=opts + ["audit=true"], timeout=90) as rpc:
        assert rpc("tools/list") == tools, "Direct mode changed the tool schema"
        entries = rpc("skills/list")
        assert len(entries["skills"]) == 1
        assert "skillUri" not in tool(rpc, "search", modern=False, query="quartz")[0]
        hits = tool(rpc, "search", query="quartz")
        if "skillUri" not in hits[0]:
            assert "--require-direct" not in sys.argv, hits
            print("SKIP authenticated lookup on runtime without tool context")
            return False
        assert "--fallback" not in sys.argv
        assert len(hits) == 2, hits
        uris = {h["wiki"]: h["skillUri"] for h in hits}
        assert len(set(uris.values())) == 2
        uri = uris["primary"]
        assert tool(rpc, "search", query="inspect-device", match="exact", limit=1)["error"] == "ambiguous-skill"
        for wiki in ("primary", "ops"):
            exact = tool(rpc, "search", query="inspect-device", match="exact", wiki=wiki)
            assert len(exact) == 1 and exact[0]["skillUri"] == uris[wiki]
        assert re.fullmatch(r"skill://virtual-[0-9a-f]{40}/SKILL.md", uri)
        assert tool(rpc, "recommend", task="quartz", wiki="primary")[0]["skillUri"] == uri
        assert "mounted-marker" in skill_text(rpc, {"uri": uris["ops"]}, "SKILL.md")
        assert "private-marker" in skill_text(rpc, {"uri": uri}, "SKILL.md")
        assert rpc("skills/list") == entries and len(rpc("resources/list")["resources"]) == 1
        assert rpc("resources/templates/list")["resourceTemplates"] == []
        assert not tool(rpc, "recommend", task="unrelatedorchids")
        for suffix in ["../private.md", "%2e%2e/private.md", "@ops/private.md", "%53KILL.md", "secret.md"]:
            denied(rpc, uri.removesuffix("SKILL.md") + suffix)
        denied(partial(rpc, modern=False), uri)
        (root / "private.md").write_text(PAGE + "edited")
        denied(rpc, uri)
        changed = tool(rpc, "search", query="quartz", wiki="primary")[0]["skillUri"]
        assert changed != uri and "edited" in skill_text(rpc, {"uri": changed}, "SKILL.md")
        (other / "private.md").unlink()
        denied(rpc, uris["ops"])
        events = [json.loads(line.split(" direct ", 1)[1]) for line in rpc.diagnostics().decode().splitlines()
                  if "[audit] mcp-skills direct " in line]
        assert {event["allowed"] for event in events} == {True, False}
        assert all(set(event) <= {"allowed", "uriHash", "principalHash", "transport", "method"} for event in events)
    with server(work, "mcp-skills", extra=OPTS + ["skillsmcpdirectttl=1"], timeout=90) as rpc:
        denied(rpc, changed)
        hit = tool(rpc, "search", query="quartz")[0]
        time.sleep(max(0, hit["skillUriExpiresAt"] / 1000 - time.time()) + .1)
        denied(rpc, hit["skillUri"])
        assert tool(rpc, "search", query="quartz")[0]["skillUri"] != hit["skillUri"]
    print("PASS STDIO identity, mount separation, non-enumeration, stale grants and expiry")
    return uri


def defaults(work):
    # No prefix, modern enabled by the host. A client cannot override the master switch.
    for enabled in (True, False):
        flags = ["skillsmcpdirect=true"]
        if not enabled:
            flags.append("skillsmcpskills=false")
        with server(work, "mcp-skills", extra=flags, modern_env=True, tool_prefix=None, timeout=90) as rpc:
            result = rpc("tools/call", {"name": "search", "arguments": {"query": "quartz", "skillsmcpskills": True}})
            hit = json.loads(result["content"][0]["text"])[0]
            assert ("skillUri" in hit) == enabled
            assert hit["ref"] == "wiki:private.md"
            if enabled:
                assert "private-marker" in skill_text(rpc, {"uri": hit["skillUri"]}, "SKILL.md")
    print("PASS unprefixed environment configuration and master switch")


def published(work):
    root = work / "published"
    root.mkdir()
    source = root / "probe.md"
    source.write_text(PAGE + "Inspect the quartz device.\n")
    launcher = shlex.split(os.environ.get("WIKI_MCP_OJOB", "ojob"))
    subprocess.run(launcher + [str(REPO / "utils/wikiOps.yaml"), "wikiroot=" + str(root),
                   "operation=wiki.reindex", "wikiaccess=rw", "wikiretrievalv2=true", "confirm=true"],
                   cwd=work, capture_output=True, check=True, timeout=90)
    assert (root / ".mini-a-wiki-serving/current.json").exists()
    with server(work, "mcp-skills", root=root, extra=OPTS + ["wikiretrievalv2=true"], timeout=90) as rpc:
        uri = tool(rpc, "search", query="quartz")[0]["skillUri"]
        assert "private-marker" in skill_text(rpc, {"uri": uri}, "SKILL.md")
        source.write_text(PAGE + "unpublished")
        denied(rpc, uri)
        stale = rpc("tools/call", {"name": "kb-search", "arguments": {"query": "quartz"}})
        assert stale["isError"] and "stale-or-pending-evidence" in stale["content"][0]["text"], stale
        assert "skillUri" not in json.dumps(stale)
    print("PASS published V2 and unpublished drift")


def references(work):
    root = work / "wiki"
    source = root / "ops/skill.md"
    ref = root / "ops/references/check.md"
    ref.parent.mkdir(parents=True)
    ref.write_text("---\ntype: skill-resource\nskill_file: references/check.md\n---\nCheck device\n")
    source.write_text(PAGE.replace("risk: low", """risk: low
skill_files:
  - name: references/check.md
    path: ops/references/check.md""").replace("quartz", "zircon"))
    (root / "disabled.md").write_text(PAGE.replace("quartz", "sapphire").replace(
        "risk: low", "risk: low\ndisable-model-invocation: true"))
    (root / "invalid.md").write_text(PAGE.replace("quartz", "invalidity").replace("risk: low", "risk: unknown"))
    (root / "missing.md").write_text(source.read_text().replace("zircon", "unavailable"))
    for i in range(8):
        (root / f"copy{i}.md").write_text(PAGE.replace("quartz", "hundred"))
    opts = OPTS + ['skillsmcppublish=["wiki:private.md"]', "skillsmcpdomains=true",
                   'skillsmcpdomainlist=[{"wiki":"primary","terms":["operations"]}]']
    with server(work, "mcp-skills", extra=opts, timeout=90) as rpc:
        assert len(rpc("skills/list")["skills"]) == 3
        assert sum("skillUri" in h for h in tool(rpc, "search", query="hundred")) == 5
        for query in ["sapphire", "invalidity", "unavailable"]:
            assert "skillUri" not in tool(rpc, "search", query=query)[0]
        uri = tool(rpc, "recommend", task="zircon")[0]["skillUri"]
        asset = uri.removesuffix("SKILL.md") + "references/check.md"
        assert "Check device" in skill_text(rpc, {"uri": uri}, "references/check.md")
        ref.write_text(ref.read_text().replace("device", "quartz"))
        rpc("resources/read", {"uri": asset}, failure=True)
        denied(rpc, uri)
        current = tool(rpc, "search", query="zircon")[0]["skillUri"]
        assert current != uri
        ref.unlink()
        ref.symlink_to(work / "wiki/private.md")
        denied(rpc, current)
    print("PASS hybrid, bounded grants, malformed packages, attachment edits and symlinks")


def http(work):
    with issuer() as identities, server(work, "mcp-skills", "http", OPTS, timeout=90, headers=bearer()) as rpc:
        client = lambda key: partial(rpc, request_headers=bearer(key))
        assert len(rpc("skills/list")["skills"]) == 1
        first = tool(rpc, "search", query="quartz", wiki="primary")[0]["skillUri"]
        second = tool(client("second"), "recommend", task="quartz")[0]["skillUri"]
        assert first != second
        assert tool(rpc, "search", query="inspect-device", match="exact")[0]["skillUri"] == first
        for key in ["second", "tenant", "bob", "limited", "anonymous"]:
            denied(client(key), first)
        for key in ["limited", "anonymous"]:
            hits = tool(client(key), "search", query="quartz", _mcpauth=identities["first"], session="one")
            assert hits and all("skillUri" not in hit for hit in hits)

        def probe(key):
            own, foreign = (first, second) if key == "first" else (second, first)
            calls = client(key)
            assert tool(calls, "recommend", task="quartz")[0]["skillUri"] == own
            denied(calls, foreign)
            assert "private-marker" in skill_text(calls, {"uri": own}, "SKILL.md")

        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            list(pool.map(probe, ["first", "second"] * 4))
        identities["first"]["scope"] = "search"
        denied(rpc, first)
        identities["first"]["active"] = False
        for method in ("skills/get", "resources/read"):
            try:
                rpc(method, {"uri": first})
                raise AssertionError("Revoked access")
            except urllib.error.HTTPError as error:
                assert error.code == 401 and b"private-marker" not in error.read()
        print("PASS OAuth sessions, tenants, filtered tools, concurrent access and revocation")


if __name__ == "__main__":
    os.environ.pop("OAF_EMBED_MODEL", None)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder).resolve()
        (work / "wiki").mkdir()
        (work / "wiki/private.md").write_text(PAGE)
        supported = stdio(work)
        sealed(work, True, grant=supported, extra=OPTS + ['skillsmcppublish=["wiki:private.md"]', "skillsmcpdomains=true",
                                        'skillsmcpdomainlist=[{"wiki":"primary"}]', "skillsmcpguide=private.md"])
        sealed(work, False, transport="http", extra=OPTS)
        if supported:
            http(work)
            defaults(work)
            with patch.dict(os.environ, {"OJOB_MCP_TOOLS_EXCLUDE": '["read"]'}):
                sealed(work, False, extra=OPTS)
            sealed(work, True, grant=supported, extra=OPTS + ["wikirestrictprofile=off"])
            sealed(work, False, extra=OPTS + ["skillsmcpdirectttl=0"])
            references(work)
            published(work)
        print("PASS restricted and unauthenticated fallback")
