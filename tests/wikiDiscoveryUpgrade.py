"""Cross-version reader during an interrupted discovery publication."""
import json
import subprocess
import tempfile
from pathlib import Path
from wikiDiscovery import invoke
from wikiDiscoveryAcquisition import manual
from wikiDiscoveryPhase0 import clean_env, snapshot


def legacy(work, root, visible):
    env = clean_env(work)
    env.update(ROOT=str(root), VISIBLE=str(visible))
    script = """
load(String(new java.io.File("js/mini-a-paths.js").getCanonicalPath()))
if (__miniAPackageRoot !== String(new java.io.File(".").getCanonicalPath())) throw "wrong package"
loadLib(__miniAPath("js/wiki/mini-a-wikiops.js"))
var ops = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "ro" })
var listing = ops.execute(ops.spec("wiki.list", {}))
if (typeof MiniADiscovery !== "undefined") throw "unexpected discovery"
print("PAGES " + JSON.stringify(listing))
"""
    result = subprocess.check_output(["oaf", "-c", script], cwd=work, env=env, text=True, timeout=30)
    body, = [line for line in result.splitlines() if line.startswith("PAGES ")]
    assert "Guide.md" in body and ("discovery-" in body) == visible and ".json" not in body, body


with tempfile.TemporaryDirectory() as folder, tempfile.TemporaryDirectory() as archive:
    work = Path(archive).resolve()
    snapshot(work, True)
    path, guide = manual(folder, {"text": "invoice maps to xyz\n"})
    original = guide.read_bytes()
    marker = guide.parent / "unmanaged.bin"
    marker.write_bytes(b"untouched")
    legacy(work, guide.parent, False)
    first, = invoke(path, ["start"])
    page = guide.parent / first["publication"]["path"]
    expected = page.read_bytes()
    checkpoint, = (path.parent / "state").glob("*.json")
    state = json.loads(checkpoint.read_text())
    state.update(extension={"preserve": 17})
    state["publication"]["pending"] = True
    page.rename(path.parent / "interrupted")
    checkpoint.write_text(json.dumps(state))
    before = checkpoint.read_bytes()
    legacy(work, guide.parent, False)
    assert checkpoint.read_bytes() == before
    again, = invoke(path, ["start"])
    assert again == first and page.read_bytes() == expected
    assert json.loads(checkpoint.read_text())["extension"] == state["extension"]
    before = checkpoint.read_bytes()
    legacy(work, guide.parent, True)
    assert checkpoint.read_bytes() == before and page.read_bytes() == expected
    assert invoke(path, ["start"]) == [again]
    future = dict(json.loads(checkpoint.read_text()), version=999)
    checkpoint.write_text(json.dumps(future))
    for reply in invoke(path, ["start"], ["refresh"], ["cancel"], ["query"]):
        assert reply["error"] == "unsupported_version", reply
    assert json.loads(checkpoint.read_text()) == future
    assert page.read_bytes() == expected and guide.read_bytes() == original and marker.read_bytes() == b"untouched"
    print("Pinned reader before, during and after recovery, re-upgrade and future state refusal PASS")
