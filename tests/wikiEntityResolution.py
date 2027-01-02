"""Run wiki entity resolution against disposable local pages."""
import json
import os
import subprocess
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

    # A predicate match cannot disambiguate a name that means two different things.
    (root / "Space.md").write_text(
        "Mercury is a Planet\nMercury requires Light\nOrbiter requires Mercury\n"
        "Merc is an alias of Mercury\nRelay is a Service\nRelay requires Tone\nTone is a Color\n"
        "Client is a Service\nClient requires Store\nStore is a Database\n")
    (root / "Lab.md").write_text(
        "Mercury is a Metal\nRelay is a Service\nRelay requires Tone\nTone is a Frequency\n"
        "Client is a Service\nClient requires Store\nStore is a Database\n"
        "Draft maps to Inventory\nDraft does not map to Inventory\n")

    # Exercise the same public request used by the console and Studio.
    def ask(text, **options):
        return ["wiki.answer", dict(question=text, **options)]

    checks = [
        ask("What does Row map to?"),
        ask("What does Mercury require?"),
        ask("What does Orbiter require?"),
        ask("What requires Light?"),
        ask("What are the steps for Orbiter?"),
        ask("What requires Mercury?"),
        ask("What is the relationship between Mercury and Light?"),
        ask("What are the steps for Mercury?"),
        ask("What does Relay require?"),
        ask("What does Merc require?", reasoning="documented"),
    ]
    client = ask("What does Client require?")
    _, refreshed, index, disputed, direct, matched, *withheld = op(
        root, ["wiki.reindex"], ["ontology.reconcile"], query,
        ask("What does Draft map to?"), ask("What does App require?"), client, *checks)
    assert refreshed["ok"] and not index["partial"], (refreshed, index)
    assert disputed["status"] == "disputed" and len(disputed["citations"]) == 2, disputed
    assert direct["status"] == "supported" and direct["answer"] == "App requires Postgres [1]", direct
    assert matched["status"] == "supported" and len(matched["citations"]) == 2, matched
    for request, result in zip(checks, withheld):
        assert result["status"] == "ambiguous" and not result["claims"] and not result["citations"], (request, result)

    # A manual merge cannot supply missing documentary identity. Separation vetoes corroboration.
    saved, merged, conflict = op(root, edit(index, "Tone", "merge"), query, ask("What does Relay require?"))
    assert saved["ok"] and conflict["status"] == "ambiguous", (saved, conflict)
    saved, split = op(root, edit(merged, "Store", "separate"), client)
    assert saved["ok"] and split["status"] == "ambiguous" and not split["claims"], (saved, split)
    print("Opposing mappings, ambiguous subjects and independently scoped objects passed")

    # Force the byte limit without timing assumptions. A healthy mount must still contribute.
    script = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

// Each synthetic reader supplies one local passage through the normal answer route.
function target(name, text) {
  var manager = {
    _config: {},
    retrieve: function() {
      return { evidence: [{ path: "Guide.md", lineStart: 1, lineEnd: 1, passage: {}, content: text }] }
    }
  }
  return { manager: manager, settings: { root: getEnv("LIMIT_ROOT"), runs: [] }, name: name, mounted: true }
}
var oversized = target("large", "Storage " + '"'.repeat(9000))
var healthy = target("small", "Storage uses a local disk.")
var timed = target("timed", "")
timed.manager.retrieve = function() { throw { ontologyCode: "time_limit" } }
var params = { question: "How is storage configured?" }
var bounded = MiniAWikiOntology.federate([oversized], "answer", params)
var combined = MiniAWikiOntology.federate([oversized, healthy], "answer", params)
var timedCombined = MiniAWikiOntology.federate([timed, healthy], "answer", params)
print("RESULT " + JSON.stringify([bounded, combined, timedCombined]))
"""
    out = subprocess.check_output(["oaf", "-c", script], env=dict(os.environ, LIMIT_ROOT=str(root)),
                                  text=True, timeout=60)
    bounded, combined, timed_combined = json.loads(out.split("RESULT ")[-1])
    assert bounded["ok"] and bounded["gaps"] == ["limit"] and bounded["routes"] == [], bounded
    assert combined["ok"] and combined["partial"] and combined["routes"] == ["search"], combined
    assert [c["page"] for c in combined["citations"]] == ["@small/Guide.md"], combined
    assert timed_combined["ok"] and timed_combined["partial"] and timed_combined["routes"] == ["search"], timed_combined
    assert [s["status"] for s in timed_combined["sources"]] == ["unknown", "excerpts"], timed_combined
    print("Federated answer preserves healthy evidence after a response limit")
