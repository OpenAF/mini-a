"""Private, bounded staged coverage with an HTTP RFC-style document and an EOF claim."""
import json
from pathlib import Path
import subprocess
import tempfile


def discover(base, advance=False):
    cmd = ["ojob", "utils/wikiDiscovery.yaml", f"wikiroot={base}/wiki",
           f"source={base}/input", f"state={base}/private"]
    if advance:
        cmd.append("continuecoverage=true")
    output = subprocess.check_output(cmd, text=True, timeout=120)
    return json.loads(output.strip().splitlines()[-1])["result"]


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    (root / "wiki").mkdir()
    src = root / "input"
    src.mkdir()
    (src / "short.md").write_text("# HTTP semantics\n")
    (src / "http.md").write_text("# HTTP transport\n~~~\n" + "HTTP caching\n" * 2100 +
                                 "Fake requires Example\n~~~\nHTTP3 requires QUIC\n")
    first = discover(root)
    assert first["status"] == "completed" and not first["coverage"]["complete"], first
    assert first["coverage"]["truncated"] == ["http.md"]
    assert discover(root)["reason"] == "unchanged"
    second = discover(root, True)
    assert second["coverage"]["complete"], second
    assert sorted(second["coverage"]["fullyExplored"]) == ["http.md", "short.md"]
    assert len(second["rounds"]) == 1 and second["rounds"][0]["startOffset"] > 0
    evidence = json.dumps(second["findings"])
    assert "QUIC" in evidence and "Fake" not in evidence, evidence
    assert discover(root, True)["reason"] == "unchanged"
    (src / "http.md").write_text("HTTP3 requires Transport\n")
    changed = discover(root, True)
    assert changed["rounds"][0]["startOffset"] == 0 and "QUIC" not in json.dumps(changed["findings"])
    print("Staged coverage passed")
