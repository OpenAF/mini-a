"""Overrides, hard publication ceiling, disabled profiles and related quotas."""
from nativeSkills import PAGE, Path, json, os, server, skill_text, tempfile, tool

os.environ.pop("OAF_EMBED_MODEL", None)
with tempfile.TemporaryDirectory() as folder:
    work = Path(folder).resolve()
    root = work / "wiki"
    root.mkdir()
    (root / "private.md").write_text(PAGE)
    (root / "custom.md").write_text("---\nname: operator-guide\ndescription: Use special search\n---\nUse quartz.")
    for override, limit, name in (("custom.md", 0, "operator-guide"), ("../bad.md", 51, "mini-a-virtual-skills")):
        opts = ["modern=true", "skillsmcpguide=" + override, "skillsmcpmaxpublished=" + str(limit),
                'skillsmcppublish=["wiki:private.md"]']
        with server(work, "mcp-skills", extra=opts, timeout=120) as rpc:
            entries = rpc("skills/list")["skills"]
            assert len(entries) == 1 and entries[0]["frontmatter"]["name"] == name, entries
            assert "private-marker" not in skill_text(rpc, entries[0], "SKILL.md")
            assert len(rpc("resources/list")["resources"]) == 1

    for profile in ("off", "tight"):
        opts = ["modern=true", "wikirestrictprofile=" + profile, "wikirestrictmaxsearches=2",
                "skillsmcpguide=custom.md", 'skillsmcppublish=["wiki:private.md"]']
        with server(work, "mcp-skills-safe", extra=opts, timeout=120) as rpc:
            entries = rpc("skills/list")["skills"]
            assert len(entries) == 1 and entries[0]["frontmatter"]["name"] == "mini-a-virtual-skills-safe"
            guide = skill_text(rpc, entries[0], "SKILL.md")
            assert ("one-shot" in guide) == (profile == "tight")
            result = tool(rpc, "search", query="quartz")
            if profile == "tight":
                assert "backlinks" in tool(rpc, "related", ref=result["results"][0]["reference"])
                assert tool(rpc, "search", query="quartz")["error"] == "restricted-budget-exhausted"
            else:
                assert result[0]["ref"] == "wiki:private.md"
    # Same names, different exact refs. Check every page of the native catalog.
    refs = []
    for index in range(50):
        name = f"copy{index}.md"
        (root / name).write_text(PAGE)
        refs.append("wiki:" + name)
    opts = ["modern=true", "skillsmcppublish=" + json.dumps(refs, separators=(",", ":"))]
    with server(work, "mcp-skills", extra=opts, timeout=120) as rpc:
        page = rpc("skills/list")
        items = page["skills"]
        while page.get("nextCursor"):
            page = rpc("skills/list", {"cursor": page["nextCursor"]})
            items.extend(page["skills"])
        assert len(items) == len({item["uri"] for item in items}) == 51
        assert {item["frontmatter"]["metadata"]["ref"] for item in items if "metadata" in item["frontmatter"]} == set(refs)
        assert len(rpc("tools/list")["tools"]) == 7
    print("PASS single-file overrides, limits, off profile, related budget and 50-package pagination")
