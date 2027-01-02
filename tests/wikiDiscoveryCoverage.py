"""Private, bounded staged coverage with an HTTP RFC-style document and an EOF claim."""
import json
from pathlib import Path
import subprocess
import tempfile


def discover(base, advance=False, windows=1):
    cmd = ["ojob", "utils/wikiDiscovery.yaml", f"wikiroot={base}/wiki",
           f"source={base}/input", f"state={base}/private"]
    if advance:
        cmd.extend(["continuecoverage=true", f"coveragewindows={windows}"])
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


# Exercise a cursor beyond the former eight-window limit, split examples, and EOF evidence.
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    (root / "wiki").mkdir()
    src = root / "input"
    src.mkdir()
    content = "# Transport\n~~~\n" + "HTTP caching\n" * 28000 + "Fake requires Example\n~~~\nHTTP3 requires QUIC\n"
    (src / "large.txt").write_text(content)
    first = discover(root)
    assert first["coverage"]["truncated"] == ["large.txt"]
    second = discover(root, True, 12)
    start = first["rounds"][0]["nextOffset"]
    cursor = second["rounds"][0]["nextOffset"]
    assert start == second["rounds"][0]["startOffset"] and 204800 < cursor <= start + 12 * 25600
    assert not second["coverage"]["complete"]
    third = discover(root, True, 12)
    row = third["rounds"][0]
    assert row["startOffset"] == cursor and row["nextOffset"] == row["extractedLength"] == len(content)
    assert third["coverage"]["complete"] and "QUIC" in json.dumps(third["findings"])
    assert "Fake" not in json.dumps(third["findings"])
    print("Large staged coverage passed")
