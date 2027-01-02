"""Loopback interoperability tests for the virtual skill descriptors."""
import json
import os
from pathlib import Path
import tempfile
from wikiMcpSkills import EXT, server, legacy, skill_text, tool

STANDARD = {"search", "recommend", "context", "open", "read", "related", "compose"}
SAFE = {"search", "open", "read", "related"}
PAGE = """---
type: skill
name: inspect-device
description: Inspect quartz equipment
risk: low
compatibility: {codex: true}
---
# Procedure
private-marker
"""


def check(work, transport):
    for safe in (False, True):
        desc = "mcp-skills" + ("-safe" if safe else "")
        with server(work, desc, transport, timeout=120) as rpc:
            legacy(rpc)
            assert tool(rpc, "search", modern=False, query="quartz")
        opts = ("skillsmcpskills=true", "skillsmcpguide=private.md", "wikirestrictmaxreads=1") if safe else ()
        with server(work, desc, transport, opts, modern_env=True, timeout=120) as rpc:
            assert {t["name"] for t in rpc("tools/list")["tools"]} == {"kb-" + n for n in (SAFE if safe else STANDARD)}
            caps = rpc("server/discover")["capabilities"]
            assert EXT in caps["extensions"] and "resources" in caps
            entries = rpc("skills/list")["skills"]
            assert len(entries) == 1, entries
            guide = skill_text(rpc, entries[0], "SKILL.md")
            assert "private-marker" not in guide and "read" in guide
            if safe:
                assert "one-shot" in guide and "compose" not in guide
                resources = rpc("resources/list")["resources"]
                assert [r["uri"] for r in resources] == [entries[0]["uri"]]
                assert not rpc("resources/templates/list")["resourceTemplates"]
                for method in ("skills/get", "resources/read"):
                    for uri in ("skill://inspect-device/SKILL.md", entries[0]["uri"] + "/../private.md"):
                        rpc(method, {"uri": uri}, failure=True)
                hit = tool(rpc, "search", query="quartz")["results"][0]
                assert "private" not in json.dumps(hit), hit
                opened = tool(rpc, "open", ref=hit["reference"])
                assert opened["reference"] != hit["reference"]
                assert tool(rpc, "read", ref=hit["reference"])["error"] == "invalid-or-expired-reference"
                assert tool(rpc, "read", ref=opened["reference"])["error"] == "restricted-budget-exhausted"
            else:
                assert "recommend" in guide and "compose" in guide
                unrelated = tool(rpc, "recommend", task="unrelatedorchids")
                assert not unrelated, unrelated
                hit = tool(rpc, "recommend", task="quartz")[0]
                assert "Procedure" in tool(rpc, "open", ref=hit["ref"])["headings"]
                assert "private-marker" in tool(rpc, "read", ref=hit["ref"], section="Procedure")["body"]
        print(transport, desc, "passed", flush=True)
    with server(work, "mcp-skills", transport, ("modern=true", "skillsmcpskills=false"), timeout=120) as rpc:
        assert EXT not in rpc("server/discover")["capabilities"].get("extensions", {})
        assert tool(rpc, "search", query="quartz")


if __name__ == "__main__":
    os.environ.pop("OAF_EMBED_MODEL", None)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder).resolve()
        (work / "wiki").mkdir()
        (work / "wiki/private.md").write_text(PAGE)
        for transport in os.environ.get("WIKI_TRANSPORTS", "stdio,http").split(","):
            check(work, transport)
