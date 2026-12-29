"""No dead URLs or unlisted packages on t8. Restricted configuration stays sealed."""
from nativeSkills import PAGE, Path, os, json, server, skill_text, tempfile, tool

with tempfile.TemporaryDirectory() as folder:
    os.environ.pop("OAF_EMBED_MODEL", None)
    work = Path(folder).resolve()
    (work / "wiki").mkdir()
    (work / "wiki/private.md").write_text(PAGE)
    for safe in (False, True):
        opts = ["modern=true", "skillsmcpdirect=true"]
        if safe:
            opts += ['skillsmcppublish=["wiki:private.md"]', "skillsmcpdomains=true",
                     'skillsmcpdomainlist=[{"wiki":"primary"}]', "skillsmcpguide=private.md"]
        desc = "mcp-skills-safe" if safe else "mcp-skills"
        with server(work, desc, extra=opts, timeout=120) as rpc:
            for name in (["search"] if safe else ["search", "recommend"]):
                result = tool(rpc, name, **({"query": "quartz"} if name == "search" else {"task": "quartz"}))
                assert result and "skill://" not in json.dumps(result)
            entries = rpc("skills/list")["skills"]
            assert len(entries) == 1 and "private-marker" not in skill_text(rpc, entries[0], "SKILL.md")
            assert len(rpc("resources/list")["resources"]) == 1
            for method in ("skills/get", "resources/read"):
                rpc(method, {"uri": "skill://inspect-device/SKILL.md"}, failure=True)
            rpc("resources/directory/read", {"uri": "skill://inspect-device/"}, failure=True)
    print("Direct fallback and sealed restricted catalog passed")
