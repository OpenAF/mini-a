"""Diagnose catalog changes separately from the frozen Phase 0 exact comparison."""
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wikiDiscoveryPhase0 as phase


def exercise(root, wiki, version):
    """Run the unchanged compatibility driver against an isolated checkout."""
    work = root / version
    work.mkdir()
    if version == "checkout":
        phase.snapshot(work, False)
    else:
        archive = subprocess.check_output(["git", "archive", version, *phase.FILES], cwd=phase.ROOT)
        subprocess.run(["tar", "-xf", "-"], cwd=work, input=archive, check=True)
    shutil.copyfile(phase.ROOT / "tests/wikiDiscoveryCompatibility.js", work / "compat.js")
    env = phase.clean_env(work)
    env.update(PHASE_ZERO_WIKI=str(wiki), PHASE_ZERO_MOVE="no")
    response = subprocess.check_output(["oaf", "-f", "compat.js"], cwd=work, env=env, text=True, timeout=60)
    result, = [json.loads(line[9:]) for line in response.splitlines() if line.startswith("ORDINARY ")]
    return result


def contents(wiki):
    return {f.relative_to(wiki): f.read_bytes() for f in wiki.rglob("*") if f.is_file()}


with tempfile.TemporaryDirectory() as folder:
    root = Path(folder).resolve()
    wiki = root / "legacy"
    (wiki / "group").mkdir(parents=True)
    (wiki / "phase-zero.marker").write_text("preserve unknown data")
    (wiki / "flat.md").write_text("# Flat\n\nOriginal text\n")
    (wiki / "group/index.md").write_text("# Group\n\n[Item](item.md)\n")
    (wiki / "group/item.md").write_text("# Item\n\nNested page\n")
    before = contents(wiki)
    old, parent, current = [exercise(root, wiki, version) for version in (phase.SHA, "d114045", "checkout")]
    assert contents(wiki) == before
    assert parent == current
    assert {key for key in old if old[key] != parent[key]} == {"catalog"}
    assert [op for op in parent["catalog"] if op in old["catalog"]] == old["catalog"]
    print("Pre-existing additions", [op["id"] for op in parent["catalog"] if op not in old["catalog"]])
    print("PASS: exact d114045 catalog, reads and legacy operation order")
