"""Optional transport matrix against an actual pre-Skills oJob-common checkout."""
import shutil

from nativeSkills import EXT, PAGE, Path, os, server, tempfile, tool

os.environ.pop("OAF_EMBED_MODEL", None)
if not os.environ.get("WIKI_MCP_INCLUDES"):
    raise SystemExit("Set WIKI_MCP_INCLUDES to an oJob-common checkout before Skills support")
common = Path(os.environ["WIKI_MCP_INCLUDES"]).resolve()
assert "Prepare MCP Skills" not in (common / "oJobMCP.yaml").read_text()
with tempfile.TemporaryDirectory() as folder:
    work = Path(folder).resolve()
    for name in ("oJobMCP.yaml", "oJobHTTPd.yaml"):
        shutil.copyfile(common / name, work / name)
    (work / "wiki").mkdir()
    (work / "wiki/device.md").write_text(PAGE)
    for transport in ("stdio", "http"):
        for safe in (False, True):
            descriptor = "mcp-skills-safe" if safe else "mcp-skills"
            opts = ["modern=true", "skillsmcpskills=true", "skillsmcpdirect=true", 'skillsmcppublish=["wiki:device.md"]']
            with server(work, descriptor, transport, opts, timeout=100) as rpc:
                assert EXT not in rpc("server/discover")["capabilities"].get("extensions", {})
                assert len(rpc("tools/list")["tools"]) == (4 if safe else 7)
                results = tool(rpc, "search", query="quartz")
                assert "skill://" not in str(results)
                if safe:
                    assert results["results"][0]["reference"]
                else:
                    assert results[0]["ref"] == "wiki:device.md"
                print("PASS pre-Skills oJob-common", transport, descriptor, flush=True)
