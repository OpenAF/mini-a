"""Offline Discovery merge, conflict and rollback regression using a disposable wiki."""
import json
import os
from pathlib import Path
import tempfile
import threading
from wikiIntegrated import op
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup


def exercise(folder, server):
    profile = setup(folder, server)
    server.names = ["lookup"]
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=1, seconds=30)
    profile.write_text(json.dumps(policy))
    root = folder/"wiki"
    (root/"Notes.md").write_text("# Orders\nInvoice requires Order\n")
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root), wikiontology=True,
        wikiunifiedretrieval=True, runs=[])), MINIA_DISCOVERY_PROFILE=str(profile))
    query = ["ontology.query", dict(browse="index")]
    history = ["ontology.mergeHistory"]
    first = dict(runId="first")
    _, _, started, candidates = op(root, ["wiki.reindex"], ["ontology.reconcile"],
        ["discovery.start", first], ["ontology.mergeCandidates", first])
    assert candidates["ok"] and candidates["edges"], (started, candidates)
    edge = candidates["edges"][0]
    params = dict(first, selected=[edge["claim"]], snapshot=candidates["snapshot"])
    preview, = op(root, ["ontology.mergePreview", params])
    assert preview.get("ready"), preview
    apply = ["ontology.mergeApply", dict(params, token=preview["token"])]
    dream = ["dream.ontology", {}]
    waiting, = op(root, dream)
    assert waiting["ok"] and waiting["review"]["mergeRuns"][0]["runId"] == "first", waiting
    saved, replay, view, duplicate = op(root, apply, apply, query, ["ontology.mergePreview", params])
    assert saved["ok"] and not replay["ok"] and duplicate["count"] == 0, (saved, replay, duplicate)
    assert any(e.get("merges") for e in view["edges"]), view
    # The report counts what is left, and the refresh itself never merges anything.
    left, = op(root, dream)
    assert left["review"]["mergeCandidates"] == waiting["review"]["mergeCandidates"] - 1, (waiting, left)
    server.rows["lookup"] = [dict(subject="invoice", object="other")]
    second = dict(runId="second")
    plan = dict(second, all=True)
    _, conflict = op(root, ["discovery.start", second], ["ontology.mergePreview", plan])
    assert not conflict["ready"] and conflict["rows"][0]["rival"], conflict
    plan["disputed"] = [conflict["rows"][0]["edge"]["claim"]]
    accepted, = op(root, ["ontology.mergePreview", plan])
    assert accepted["ready"], accepted
    saved, view, versions = op(root, ["ontology.mergeApply", dict(plan, token=accepted["token"])], query, history)
    assert saved["ok"] and len([e for e in view["edges"] if e["state"] == "disputed"]) == 2, (saved, view)
    undo = ["ontology.mergeUndo", dict(id=saved["id"], revision=versions["revision"])]
    done, again, view = op(root, undo, undo, query)
    assert done["ok"] and not again["ok"] and any(e.get("merges") and e["state"] == "documented" for e in view["edges"])
    catalog, = op(root, ["discovery.runs"])
    item = next(row for row in catalog["runs"] if row["runId"] == "first")
    deleted, = op(root, ["discovery.delete", dict(first, revision=item["revision"])])
    assert deleted["ok"], deleted
    view, = op(root, query)
    assert any(e.get("merges") and e["state"] == "stale" for e in view["edges"]), view
    print("Merge, replay, conflict, undo and loss of evidence passed")


def primary(folder, server):
    """A merge that contradicts the primary import waits for a person. Without one the merge is ready."""
    profile = setup(folder, server)
    server.names = ["lookup"]
    server.rows = {"lookup": [dict(subject="invoice", object="order")]}
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=1, seconds=30)
    profile.write_text(json.dumps(policy))
    root = folder/"wiki"
    (root/"Notes.md").write_text("# Orders\nReceipt requires Order\n")
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root), wikiontology=True, runs=[])), MINIA_DISCOVERY_PROFILE=str(profile))
    run = dict(runId="first")
    plan = dict(run, all=True)
    _, _, _, free = op(root, ["wiki.reindex"], ["ontology.reconcile"], ["discovery.start", run], ["ontology.mergePreview", plan])
    assert free["ready"] and not any("contradicts" in r for r in free["rows"]), free
    edge = free["rows"][0]["edge"]
    assert edge["predicate"] == "mapsTo", edge
    content = json.dumps(dict(classes=[dict(id="x:Record", label="Record", status="manual")], instances=[], relations=[],
        axioms=[dict(kind="notMapsTo", subject=edge["subject"]["value"], value=edge["object"]["value"], status="manual")]))
    file = dict(scope="model", content=content, authority="primary")
    shown, = op(root, ["ontology.importPreview", file])
    saved, stale, blocked = op(root, ["ontology.importApply", dict(file, token=shown["token"], author="Ana", note="Register")],
        ["ontology.mergeApply", dict(plan, token=free["token"])], ["ontology.mergePreview", plan])
    assert saved["ok"] and stale["error"] == "revision_conflict", (saved, stale)
    row = blocked["rows"][0]
    assert not blocked["ready"] and "does not map to" in row["contradicts"] and not row["accepted"], blocked
    plan["disputed"] = [row["edge"]["claim"]]
    accepted, = op(root, ["ontology.mergePreview", plan])
    assert accepted["ready"] and accepted["rows"][0]["accepted"], accepted
    done, model = op(root, ["ontology.mergeApply", dict(plan, token=accepted["token"])], ["ontology.export", dict(format="json")])
    assert done["ok"], done
    issues = [i for i in json.loads(json.dumps(model["data"]))["issues"] if i["kind"] == "differs_from_import"]
    assert len(issues) == 1 and "rules this out" in issues[0]["detail"], issues
    print("Primary import blocks a contradicting merge until it is accepted")


def dependencies(folder, server):
    from wikiStudioOntology import seed
    profile = setup(folder, server)
    seed(profile, server)
    root = folder/"wiki"
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root), wikiontology=True, runs=[])),
                      MINIA_DISCOVERY_PROFILE=str(profile))
    params = dict(runId="orders")
    _, _, candidates = op(root, ["wiki.reindex"], ["ontology.reconcile"], ["ontology.mergeCandidates", params])
    edge = next(e for e in candidates["edges"] if e["predicate"] == "mapsTo" and e["subject"]["source"] == "orders")
    tentative = next(e for e in candidates["edges"] if e["state"] == "candidate")
    params.update(selected=[edge["claim"], tentative["claim"]])
    plan, = op(root, ["ontology.mergePreview", params])
    assert plan["ready"] and plan["count"] == 2 and any(r["required"] for r in plan["rows"]), plan
    params.update(tentative=True)
    plan, = op(root, ["ontology.mergePreview", params])
    assert plan["ready"] and plan["count"] == 3, plan
    saved, view = op(root, ["ontology.mergeApply", dict(params, token=plan["token"])], ["ontology.query"])
    merged = [e for e in view["edges"] if e.get("merges")]
    assert saved["ok"] and len(merged) == 3 and any(e["state"] == "candidate" for e in merged), (saved, merged)
    run, = op(root, ["discovery.query", dict(runId="orders", view="ontology", browse="index")])
    old = dict(runId="orders", asOf=run["generations"][0]["completed"])
    historical, = op(root, ["ontology.mergeCandidates", old])
    assert historical["generation"] == run["generations"][0]["started"], historical
    node = next(e["subject"] for e in historical["edges"] if e["subject"]["value"] == "Customer"
                and e["subject"]["source"] == "orders")
    target = next(n for n in historical["targets"] if n["source"].startswith("page:"))
    mapping = dict(old, entities=[node["id"]], mappings=[{"from": node["id"], "to": target["id"]}])
    plan, = op(root, ["ontology.mergePreview", mapping])
    assert plan["ready"] and plan["count"] == 2, plan
    saved, view = op(root, ["ontology.mergeApply", dict(mapping, token=plan["token"])], ["ontology.query"])
    manual = [e for e in view["edges"] if e.get("merges") and e["state"] == "manual"]
    assert saved["ok"] and {e["predicate"] for e in manual} == {"declaredAs", "mapsTo"}, (saved, manual)
    print("Dependencies, tentative opt-in, historical selection, declaration and manual mapping passed")


def linked_copy(folder, server):
    """Merge a large run that Ontology sources already links. Shared statements count once."""
    profile = setup(folder, server)
    root = folder/"wiki"
    server.names = ["large%d" % n for n in range(22)]
    server.rows = {name: [dict(subject="%s-item%d" % (name, i), object="target%d" % i) for i in range(100)] for name in server.names}
    policy = json.loads(profile.read_text())
    rule = policy["sources"][0]["allow"][0]
    policy["sources"][0].update(allow=[dict(rule, name=name) for name in server.names], deny=[])
    policy.update(publish=False, calls=22, seconds=60)
    profile.write_text(json.dumps(policy))
    (root/"Notes.md").write_text("# Orders\nInvoice requires Order\n")
    config = dict(root=str(root), wikiontology=True, runs=["large"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile))
    plan = dict(runId="large", all=True)
    _, _, started, preview = op(root, ["wiki.reindex"], ["ontology.reconcile"],
        ["discovery.start", dict(runId="large")], ["ontology.mergePreview", plan])
    assert started["observations"] == 2200, started
    assert preview["ready"] and preview["count"] == 2200 and preview["relationships"] < 2210, {k: v for k, v in preview.items() if k != "rows"}
    saved, status, view = op(root, ["ontology.mergeApply", dict(plan, token=preview["token"])],
        ["ontology.previewSources", dict(pages=True, runs=["large"])], ["ontology.query", dict(browse="index", limit=500)])
    assert saved["ok"] and saved["count"] == 2200, saved
    assert status["ok"] and status["runs"][0]["available"] and status["claims"] == preview["relationships"], status
    assert view["ok"] and any(e.get("merges") for e in view["edges"]), view

    # A second run with different statements really exceeds the limit. The preview says so and saves nothing.
    server.rows = {name: [dict(row, subject="new-" + row["subject"]) for row in rows] for name, rows in server.rows.items()}
    plan = dict(runId="other", all=True)
    before = (root/".mini-a-wiki-state/ontology-merges.json").read_bytes()
    _, full = op(root, ["discovery.start", dict(runId="other")], ["ontology.mergePreview", plan])
    assert full["full"] and not full["ready"] and full["relationships"] > full["maximum"] == 4096, full
    refused, = op(root, ["ontology.mergeApply", dict(plan, token=full["token"])])
    assert refused.get("error") == "merge_limit" and before == (root/".mini-a-wiki-state/ontology-merges.json").read_bytes(), refused
    print("Linked run merge, shared counting and the real limit passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            exercise(Path(work).resolve(), server)
            with tempfile.TemporaryDirectory() as other:
                dependencies(Path(other).resolve(), server)
            with tempfile.TemporaryDirectory() as basis:
                primary(Path(basis).resolve(), server)
            with tempfile.TemporaryDirectory() as large:
                linked_copy(Path(large).resolve(), server)
        finally:
            server.shutdown()
