"""Run wiki entity resolution against disposable local pages."""
import json
import os
import tempfile
from pathlib import Path
from wikiIntegrated import op

with tempfile.TemporaryDirectory() as work:
    root = Path(work).resolve()
    os.environ["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(
        root=str(root), wikiontology=True, wikiunifiedretrieval=True))
    (root / "App.md").write_text("App requires Postgres\nJava is a Language\nShared is a Service\n")
    (root / "Data.md").write_text("Postgres is a Database\nJava is a Island\nShared is a Service\n")
    (root / "First.md").write_text("Row is a Record\nRow maps to Table\n")
    (root / "Second.md").write_text("Row is a Record\nRow does not map to Table\n")
    query = ["ontology.query", dict(browse="index")]
    question = ["wiki.answer", dict(question="Is Shared a Service?")]
    _, rebuilt, graph, answer, groups, filtered = op(root, ["wiki.reindex"], ["ontology.reconcile"], query, question,
        ["ontology.query", dict(browse="identities")], ["ontology.query", dict(predicate="requires")])
    assert rebuilt["ok"] and graph["ok"], (rebuilt, graph)

    def nodes(page, name):
        return [e[k] for e in page["edges"] for k in ("subject", "object") if e[k]["value"] == name]

    def joined(page, name):
        pair = nodes(page, name)
        assert len(pair) == 2 and pair[0]["source"] != pair[1]["source"], page
        return pair[0]["id"] == pair[1]["id"]

    assert joined(graph, "Postgres") and joined(graph, "Shared") and not joined(graph, "Java")
    assert all(not e["subject"]["resolution"]["merged"] for e in graph["edges"] if e["subject"]["value"] == "Row")
    assert filtered["edges"][0]["object"]["id"] == nodes(graph, "Postgres")[0]["id"]
    assert sorted(next(g["pages"] for g in groups["items"] if g["name"] == "Shared")) == ["App.md", "Data.md"]
    assert answer["status"] == "supported" and len(answer["citations"]) == 2, answer

    def edit(page, name, decision):
        return ["ontology.curate", dict(decision=decision, snapshot=page["snapshot"],
            id=nodes(page, name)[0]["resolution"]["id"], author="Tester", note="Review")]

    split = edit(graph, "Shared", "separate")
    saved, stale, separate, ambiguous = op(root, split, split, query, question)
    assert saved["ok"] and stale["error"] == "revision_conflict", (saved, stale)
    assert not joined(separate, "Shared") and ambiguous["status"] == "ambiguous", ambiguous
    merged, manual, conflict, diff = op(root, edit(separate, "Java", "merge"), query,
        ["wiki.answer", dict(question="What is Java?")], ["ontology.query", dict(browse="diff", version=0)])
    assert merged["ok"] and joined(manual, "Java") and conflict["status"] == "ambiguous", conflict
    assert len(diff["changes"]) == 2, diff
    restored, current = op(root, ["ontology.curate", dict(decision="rollback", version=0,
        snapshot=diff["snapshot"], diffToken=diff["diffToken"], author="Tester", note="Undo")], query)
    assert restored["ok"] and joined(current, "Shared") and not joined(current, "Java"), restored
    print("Entity resolution, provenance, ambiguity, manual decisions and rollback passed")
