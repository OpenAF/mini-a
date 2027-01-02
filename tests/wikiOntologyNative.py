"""Verify native Discovery and page claims agree across reloads, edits and imports."""
import json
import os
import tempfile
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch
from wikiIntegrated import op


@contextmanager
def wiki(files, approval=False):
    """Use a real V2 index and a single offline current-wiki source."""
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work).resolve()
        root = folder / "wiki"
        root.mkdir()
        store = folder / "store"
        store.mkdir(0o700)
        for name, body in files.items():
            (root / name).write_text(body)
        profile = folder / "profile.json"
        local = dict(id="local", domain="wiki", inventory=True, wiki=dict(scope="all", modelAssistance="off"))
        profile.write_text(json.dumps(dict(version=1, root=str(root), store=str(store), audience="public",
                                           control=True, requireApproval=approval, publish=False,
                                           defaultAccess="rw", sources=[local])))
        settings = dict(root=str(root), wikiontology=True, wikiunifiedretrieval=True, runs=[])
        with patch.dict(os.environ, MINIA_WIKI_INTEGRATION=json.dumps(settings), MINIA_DISCOVERY_PROFILE=str(profile)):
            indexed, refreshed = op(root, ["wiki.reindex"], ["ontology.reconcile"])
            assert indexed["ok"] and refreshed["ok"], (indexed, refreshed)
            yield root


def select(sources, pages=True, runs=("native",)):
    return ["ontology.saveSources", dict(pages=pages, runs=list(runs), revision=sources["revision"])]


def edit(view, claim, decision):
    return ["ontology.curate", dict(snapshot=view["snapshot"], decision=decision, id=claim,
                                    author="Reviewer", note="Verify prerequisite")]


guide = {"Guide.md": "# Guide\n\nInvoice requires Record\n"}
query = ["ontology.query", dict(browse="index")]
sources = ["ontology.sources"]
start = ["discovery.start", dict(runId="native")]
invoice = ["wiki.answer", dict(question="What does Invoice require?")]
plan = dict(runId="native", all=True)

# The very same passage can be acquired directly, linked twice and imported.
with wiki(guide) as root:
    pages, before, run, again, choices, automatic, ordinary = op(root, query, invoice, start,
        ["discovery.start", dict(runId="again")], sources, ["ontology.model"], invoice)
    assert before["status"] == "supported" and run["counts"] == again["counts"] == {"documented": 1}
    original = pages["edges"][0]["claim"]
    assert set(automatic["ontologySources"]["runs"]) == {"native", "again"}, automatic
    assert ordinary["ontologySources"] == dict(pages=True, runs=[], unavailableRuns=[], mergedRuns=[]), ordinary
    linked, both, answer, detail, candidates, export = op(root, select(choices, runs=("native", "again")), query, invoice,
        ["ontology.query", dict(browse="detail", id=original)], ["ontology.mergeCandidates", dict(runId="native")],
        ["ontology.export"])
    assert linked["ok"] and len(both["edges"]) == 1 and both["edges"][0]["claim"] == original, both
    assert answer["status"] == "supported" and len(answer["citations"]) == 1, answer
    for result in (both, answer, export):
        assert result["ontologySources"] == dict(pages=True, runs=["native", "again"], unavailableRuns=[], mergedRuns=[]), result
    assert {row.get("runId") for row in detail["claim"]["discovery"]} == {"native", "again"}, detail
    assert [row["passage"] for row in detail["evidence"]] == [before["citations"][0]["passage"]], detail
    assert f'mam:claim "{original}"' in export["data"], export
    for run_id in ("native", "again"):
        assert f"<urn:mini-a:discovery:run:{run_id}>" in export["data"], export
    assert candidates["edges"][0]["claim"] != original, candidates
    rejected, protected, choices = op(root, edit(both, original, "reject"), ["ontology.mergePreview", plan], sources)
    assert rejected["ok"] and not protected["ready"] and protected["rows"][0]["result"] == "protected", protected
    saved, isolated, denied = op(root, select(choices, pages=False), query, invoice)
    assert saved["ok"] and isolated["edges"][0]["state"] == "suppressed" and denied["status"] == "unknown", denied
    assert denied["ontologySources"] == dict(pages=False, runs=["native"], unavailableRuns=[], mergedRuns=[]), denied
    restored, proof, preview = op(root, edit(isolated, original, "restore"), invoice, ["ontology.mergePreview", plan])
    assert restored["ok"] and proof["status"] == "supported" and proof["citations"][0]["runId"] == "native", proof
    assert preview["ready"] and preview["relationships"] == preview["evidence"] == 1, preview
    applied, choices = op(root, ["ontology.mergeApply", dict(plan, token=preview["token"])], sources)
    assert applied["ok"], applied
    _, merged, answer, choices = op(root, select(choices, runs=()), query, invoice, sources)
    assert len(merged["edges"]) == 1 and merged["edges"][0]["merges"], merged
    assert answer["status"] == "supported" and len(answer["citations"]) == 1, answer
    assert answer["ontologySources"] == dict(pages=True, runs=[], unavailableRuns=[], mergedRuns=["native"]), answer
    selected, = op(root, select(choices, runs=("native",)))
    assert selected["ok"], selected
    with patch.dict(os.environ, MINIA_DISCOVERY_PROFILE=""):
        unreachable, = op(root, invoice)
        assert unreachable["partial"] and unreachable["ontologySources"]["unavailableRuns"] == ["native"], unreachable

# Reopen a rejection written when native runs used source-scoped IDs. Its history
# remains reversible without rewriting either the run or the original audit log.
with wiki(guide) as root:
    _, choices = op(root, start, sources)
    _, index, raw = op(root, select(choices, pages=False), query, ["ontology.mergeCandidates", dict(runId="native")])
    current = index["edges"][0]["claim"]
    legacy = raw["edges"][0]["claim"]
    assert legacy != current
    rejected, = op(root, edit(index, current, "reject"))
    assert rejected["ok"], rejected
    path = root / ".mini-a-wiki-state" / "ontology-edits.json"
    log = json.loads(path.read_text())
    log["events"][0]["id"] = legacy
    path.write_text(json.dumps(log))
    view, versions, denied, diff = op(root, query, ["ontology.query", dict(browse="versions")], invoice,
        ["ontology.query", dict(browse="diff", version=0)])
    assert view["edges"][0]["state"] == "suppressed" and denied["status"] == "unknown", (view, denied)
    assert versions["items"][0]["decision"] == "reject" and diff["changes"][0]["id"] == current, (versions, diff)
    restored, proof, preview = op(root, edit(view, current, "restore"), invoice, ["ontology.mergePreview", plan])
    assert restored["ok"] and proof["status"] == "supported" and preview["ready"], (restored, proof, preview)
    assert json.loads(path.read_text())["events"][0]["id"] == legacy

# Equal statements on two different pages remain independently reviewable.
with wiki({"North.md": "# North\n\nTwin requires Code\n", "South.md": "# South\n\nTwin requires Code\n"}) as root:
    pages, _, choices = op(root, query, start, sources)
    _, view = op(root, select(choices, pages=False), query)
    expected = {e["claim"] for e in pages["edges"]}
    assert len(expected) == 2 and expected == {e["claim"] for e in view["edges"]}, (pages, view)
    rejected, edited = op(root, edit(view, view["edges"][0]["claim"], "reject"), query)
    assert rejected["ok"] and sorted(e["state"] for e in edited["edges"]) == ["documented", "suppressed"], edited

# Independent page subjects must remain distinct when read from the same run.
with wiki({"Fruit.md": "# Fruit\n\nApple is a Fruit\nApple requires Water\n",
           "Companies.md": "# Companies\n\nApple is a Company\nApple requires Capital\n"}) as root:
    apple = ["wiki.answer", dict(question="What does Apple require?")]
    before, run, choices = op(root, apple, start, sources)
    assert before["status"] == "ambiguous" and run["status"] == "completed", (before, run)
    _, view, answer, groups = op(root, select(choices, pages=False), query, apple,
        ["ontology.query", dict(browse="identities")])
    assert answer["status"] == "ambiguous" and not answer["claims"], answer
    assert len({edge["subject"]["id"] for edge in view["edges"]}) == 2, view
    assert sorted(groups["items"][0]["pages"]) == ["Companies.md", "Fruit.md"], groups

# Implicit model sources must exclude pending and cancelled checkpoints.
with wiki(guide, approval=True) as root:
    model = ["ontology.model"]
    paused, during, cancelled, after = op(root, start, model, ["discovery.cancel", dict(runId="native")], model)
    assert paused["status"] == "paused" and cancelled["status"] == "cancelled", (paused, cancelled)
    assert during["runs"] == after["runs"] == [], (during, after)
    assert during["ontologySources"]["runs"] == after["ontologySources"]["runs"] == [], (during, after)

print("Native page identity, deduplication, curation, merge and run eligibility passed")
