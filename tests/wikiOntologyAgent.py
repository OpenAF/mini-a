"""Verify uncertainty and a scoped wiki follow-up through the ordinary agent executor."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
from wikiIntegrated import op


with tempfile.TemporaryDirectory() as work:
    root = Path(work).resolve() / "wiki"
    root.mkdir()
    (root / "Guide.md").write_text(
        "# Guide\n\nAtlas is a Service\nAtlas requires Approval\nLedger requires Token\n\n"
        "| Command | Description |\n|---|---|\n| `ledger sync` | Only when the ledger is unlocked. |\n"
    )
    (root / "Other.md").write_text("# Other\n\nAtlas is a Planet\nAtlas requires Light\n")
    (root / "Empty.md").write_text("# Empty\n")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
    os.environ["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(root=str(root), wikiontology=True))
    assert all(r["ok"] for r in op(root, ["wiki.reindex"], ["ontology.reconcile"]))
    model, = op(root, ["ontology.model"])
    assert model["proofSample"] == dict(eligible=3, examined=3, cited=1, ambiguous=2, disputed=0), model
    assert model["quality"]["identities"] == dict(unresolved=1, conflicting=1), model
    assert model["quality"]["noncontributingDocuments"] == 1, model
    scenarios = [
        dict(text="What does Atlas require?", integrated=True, recordEvidence=True),
        dict(text="What does Atlas require?", integrated=True, recordEvidence=True, followup=True),
        dict(text="What does Atlas require?", integrated=True, recordEvidence=True, wikiDenied=True),
        dict(text="What does Atlas require?", integrated=False, recordEvidence=True, subject="Atlas"),
    ]
    reply = subprocess.check_output(["oaf", "-f", "tests/wikiDiscoveryTasks.js"], text=True, timeout=90,
                                    env=dict(env, FIXTURE_ROOT=str(root), FIXTURE_GOALS=json.dumps(scenarios)))
    first, followup, denied, disabled = [json.loads(line[7:]) for line in reply.splitlines() if line.startswith("RESULT ")]
    assert first["calls"] == 1 and not first["followupOffered"], first
    assert first["packet"] == dict(status="ambiguous", answer="unknown", partial=False, claims=[], citations=[]), first
    assert followup["packet"] == first["packet"] and followup["followupOffered"], followup
    assert followup["calls"] == 2 and followup["readVerifiedPassage"], followup
    assert denied["packet"] == first["packet"] and not denied["followupOffered"] and denied["calls"] == 1, denied
    assert disabled["guided"] == 0 and "packet" not in disabled, disabled
    print("Agent preserves uncertainty, respects tool selection and retrieves a scoped excerpt")
