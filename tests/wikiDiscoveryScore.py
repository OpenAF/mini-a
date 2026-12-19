"""External scorer. The subprocess sees only the questions and source text."""
import json
import subprocess
import tempfile
from pathlib import Path


def baseline(label="invoice", target="x19"):
    cases = [{"goal": "What does " + label + " map to?",
              "text": label + " archive label matches " + label + ". " + extra}
             for extra in [label + " maps to " + target, "Order described", ""]]
    with tempfile.TemporaryDirectory() as root:
        Path(root, "cases.json").write_text(json.dumps(cases))
        import os
        output = subprocess.check_output(["oaf", "-f", "tests/wikiDiscoveryBaseline.js"],
                                         env=dict(os.environ, DISCOVERY_FIXTURE=root), text=True)
    scores = [json.loads(line[6:]) for line in output.splitlines() if line.startswith("SCORE ")]
    assert [s["direct"] for s in scores] == [target, "unknown", "unknown"], output
    print(scores)
    return [(s["direct"], s["nodes"], s["hits"]) for s in scores]


if __name__ == "__main__":
    assert baseline() == baseline()
