"""Curated packages are exact, scoped, refreshable and integrity checked."""
from nativeSkills import PAGE, Path, os, json, server, skill_text, tempfile, tool


def curated(work, transport):
    wiki = work / "wiki"
    other = work / "second"
    source = wiki / "ops/skill.md"
    reference = wiki / "ops/references/check.md"
    reference.parent.mkdir(parents=True, exist_ok=True)
    reference.write_text("---\ntype: skill-resource\nskill_file: references/check.md\n---\nReference text\n")
    source.write_text(PAGE.replace("risk: low", """risk: low
skill_files:
  - name: references/check.md
    path: ops/references/check.md""") + "[[ops/references/check.md|@references/check.md]]")
    (other / "duplicate.md").write_text(PAGE)
    (wiki / "invalid.md").write_text(PAGE.replace("name: inspect-device", "name: []"))
    (wiki / "missing.md").write_text(source.read_text())
    if not (wiki / "alias.md").is_symlink():
        (wiki / "alias.md").symlink_to(source)
        (wiki / "external.md").symlink_to(other / "duplicate.md")
    refs = ["wiki:ops/skill.md", "wiki:@two/duplicate.md", "wiki:ops/skill.md", "wiki:invalid.md",
            "wiki:missing.md", "wiki:alias.md", "wiki:external.md", "wiki:../second/duplicate.md", "wiki:@unknown/duplicate.md", "wiki:*"]
    opts = ("modern=true", "skillsmcppublish=" + json.dumps(refs, separators=(",", ":")),
            'wikimounts=[{"name":"two","root":"' + str(other) + '"}]')
    with server(work, "mcp-skills", transport, opts, timeout=120) as rpc:
        entries = rpc("skills/list")["skills"]
        assert len(entries) == 3, entries
        by_ref = {e["frontmatter"]["metadata"]["ref"]: e for e in entries if "metadata" in e["frontmatter"]}
        primary, mounted = (by_ref[key] for key in refs[:2])
        assert primary["uri"] != mounted["uri"]
        assert "private-marker" in skill_text(rpc, mounted, "SKILL.md")
        assert "Reference text" in skill_text(rpc, primary, "references/check.md")
        assert "@references/check.md" in skill_text(rpc, primary, "SKILL.md")
        assert json.loads(primary["frontmatter"]["metadata"]["compatibility"])["codex"]
        reference.write_text(reference.read_text() + "changed")
        rpc("resources/read", {"uri": primary["uri"]}, failure=True)
        (other / "duplicate.md").unlink()
        rpc("resources/read", {"uri": mounted["uri"]}, failure=True)
        assert tool(rpc, "search", query="quartz")
    with server(work, "mcp-skills", transport, opts, timeout=120) as rpc:
        entries = rpc("skills/list")["skills"]
        assert len(entries) == 2, entries
        assert "changed" in skill_text(rpc, primary, "references/check.md")
    print(transport, "curated publication passed", flush=True)


if __name__ == "__main__":
    os.environ.pop("OAF_EMBED_MODEL", None)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder).resolve()
        (work / "second").mkdir()
        for transport in os.environ.get("WIKI_TRANSPORTS", "stdio,http").split(","):
            curated(work, transport)
