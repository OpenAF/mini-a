"""Opt-in model selection. Only send the synthetic standard-server fixture to OAF_MODEL."""
import subprocess
import sys

from nativeSkills import Path, os, json, server, skill_text, tempfile, tool
from nativeSkillsBenchmark import BENCHMARK, CONFIG, REPO

CASES = [
    ("Check a quartz unit for a faulty sensor", "quartz-check"),
    ("Write a haiku about quartz crystals", None),
    ("Verify the ledger before billing", "ledger-audit"),
    ("Translate the word billing into French", None),
]


def evaluate(work, mode):
    args = ["modern=true", *(BENCHMARK[mode] if mode != "baseline" else ["skillsmcpskills=false"])]
    with server(work, "mcp-skills", extra=args, timeout=120) as rpc:
        entries = [] if mode == "baseline" else rpc("skills/list")["skills"]
        guides = [skill_text(rpc, e, "SKILL.md") for e in entries if "metadata" not in e["frontmatter"]]
        catalog = [e["frontmatter"] for e in entries if "metadata" in e["frontmatter"]]
        tasks = [dict(task=q, candidates=tool(rpc, "recommend", task=q, limit=3)) for q, _ in CASES]
        # Keep process-bound URIs in this client, including in hybrid mode.
        public = [{**task, "candidates": [
            {k: v for k, v in hit.items() if k not in ("skillUri", "skillUriExpiresAt")}
            for hit in task["candidates"]]} for task in tasks]
        if mode == "direct":
            assert any("skillUri" in h for t in tasks for h in t["candidates"]), "Missing resolver support"
        packet = work / "packet.json"
        packet.write_text(json.dumps(dict(guidance=guides, catalog=catalog, tasks=public)))
        result = subprocess.run(["oaf", "-f", "tests/nativeSkillsModel.js"], cwd=REPO, capture_output=True,
                                text=True, timeout=180, env=dict(os.environ, SKILLS_PACKET=str(packet)))
        lines = [line for line in result.stdout.splitlines() if line.startswith("DECISIONS ")]
        if len(lines) != 1:
            raise RuntimeError(next((s for s in result.stdout.splitlines() if s.startswith("FAILED ")), "No model response"))
        stats = json.loads(lines[0].removeprefix("DECISIONS "))
        stats.update(mode=mode, correct=0, falseActivation=0, completed=0, calls=len(tasks), invalid=0)
        for task, index, (_, expected) in zip(tasks, stats["choices"], CASES, strict=True):
            if index is None:
                stats["completed"] += int(expected is None)
                continue
            if not 0 <= index < len(task["candidates"]):
                stats["invalid"] += 1
                continue
            hit = task["candidates"][index]
            opened = tool(rpc, "open", ref=hit["ref"])
            if mode == "direct":
                body = skill_text(rpc, {"uri": hit["skillUri"]}, "SKILL.md")
                stats["calls"] += 3
            else:
                body = tool(rpc, "read", ref=hit["ref"], section="Procedure")["body"]
                stats["calls"] += 2
            stats["correct"] += int(opened["name"] == expected)
            stats["falseActivation"] += int(expected is None)
            stats["completed"] += int(expected is not None and f"verified-{expected}" in body)
        print(json.dumps(stats), flush=True)


if __name__ == "__main__":
    if not os.environ.get("OAF_MODEL"):
        raise SystemExit("Set OAF_MODEL to opt into the model evaluation")
    os.environ.pop("OAF_EMBED_MODEL", None)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder).resolve()
        (work / "wiki").mkdir()
        for file, name, desc in [("quartz000000", "quartz-check", "Check a quartz equipment sensor"),
                                 ("ledger", "ledger-audit", "Verify a ledger before billing")]:
            (work / "wiki" / (file + ".md")).write_text(
                f"---\ntype: skill\nname: {name}\ndescription: {desc}\nrisk: low\n---\n# Procedure\nverified-{name}")
        for mode in (["baseline", "guide", "direct"] if "--direct" in sys.argv else CONFIG):
            evaluate(work, mode)
