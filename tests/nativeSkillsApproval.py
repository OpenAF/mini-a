"""CLI review pins the exact terms consumed by a separate STDIO server."""
import re
import subprocess

from nativeSkills import PAGE, Path, os, json, server, skill_text, tempfile
from wikiMcpSkills import REPO

os.environ.pop("OAF_EMBED_MODEL", None)
with tempfile.TemporaryDirectory() as folder:
    work = Path(folder).resolve()
    root = work / "wiki"
    root.mkdir()
    (root / "device.md").write_text(PAGE)
    seed = {"id": "devices", "paths": ["device.md"]}

    def command(action, params, key, confirmed=False, denied=False):
        args = ["ojob", str(REPO / "utils/wikiOps.yaml"), "wikiroot=" + str(root),
                "operation=skills." + action, "wikiaccess=rw", "wikiretrievalv2=false",
                "params=" + json.dumps(params, separators=(",", ":"))]
        if confirmed:
            args.append("confirm=true")
        result = subprocess.run(args, cwd=work, text=True, capture_output=True, timeout=100)
        assert bool(result.returncode) == denied, (action, result.stdout)
        if not denied:
            match = re.search(key + r"[^\n]*?([0-9a-f]{64})", result.stdout)
            assert match, result.stdout
            return match.group(1)

    preview = command("guidePreview", seed, "snapshot")
    approval = dict(seed, author="Fixture", snapshot=preview, terms=["probe"], status="approved")
    command("guideReview", approval, "revision", denied=True)
    revision = command("guideReview", approval, "revision", confirmed=True)
    domains = [{"wiki": "primary", "review": seed["id"], "revision": revision}]
    opts = ["modern=true", "skillsmcpdomains=true", "skillsmcpdomainlist=" + json.dumps(domains, separators=(",", ":"))]
    with server(work, "mcp-skills", extra=opts, timeout=120) as rpc:
        entries = rpc("skills/list")["skills"]
        assert len(entries) == 2, entries
        item = next(e for e in entries if e["frontmatter"]["name"].startswith("domain-"))
        assert "probe" in skill_text(rpc, item, "SKILL.md")
        reject = dict(approval, snapshot=command("guidePreview", seed, "snapshot"), status="rejected")
        command("guideReview", reject, "revision", confirmed=True)
        rpc("resources/read", {"uri": item["uri"]}, failure=True)
    print("PASS CLI confirmation, pinned publication and live rejection")
