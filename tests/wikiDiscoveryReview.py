"""Review a saved run through real writers and the WikiMan prompt adapter."""
import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path
from unittest.mock import patch

from wikiDiscovery import Gateway, ThreadingHTTPServer, setup
from wikiIntegrated import op


def exercise(folder, server):
    profile = setup(folder, server)
    root = folder / "wiki"
    (root / "Guide.md").write_text("Ship requires Packing.\n")
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=1)
    rule = policy["sources"][0]["allow"][0]
    policy["sources"][0]["allow"] = [dict(rule, support="candidate")]
    profile.write_text(json.dumps(policy))
    server.names = ["lookup"]
    server.rows["lookup"] = [dict(subject="invoice", object="archive"), dict(subject="invoice", object="ledger"),
                             dict(subject="order", object="receipt")]
    run = dict(runId="one")
    guided = ["discovery.guided", run]
    integration = dict(root=str(root), wikiontology=True, wikidiscoverygaps="review", runs=["one"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(integration), MINIA_DISCOVERY_PROFILE=str(profile),
                      REVIEW_ROOT=str(root))
    indexed, reconciled, started, first = op(root, ["wiki.reindex"], ["ontology.reconcile"],
                                            ["discovery.start", run], guided)
    assert indexed["ok"] and reconciled["ok"] and started["status"] == "completed", (indexed, reconciled, started)
    assert first["counts"]["Disputes"] == 2 and first["counts"]["Tentative relationships"] == 1, first
    assert first["counts"]["Suggestions"] and first["counts"]["Investigations"], first
    assert first["item"]["category"] in ("Suggestions", "Disputes"), first
    server.trace.clear()
    overall, scoped, unrelated = op(root, ["ontology.gaps"], ["ontology.gaps", run],
                                   ["ontology.gaps", dict(runId="other")])
    assert scoped["items"] and not unrelated["items"]
    assert overall["revision"] == scoped["revision"] == unrelated["revision"]

    # Each category uses the same generation. Skips are local and every write rechecks its snapshot.
    dispute, proposal, gap, invalid = op(root, *[["discovery.guided", dict(run, category=c)]
        for c in ["Disputes", "Suggestions", "Investigations", "invalid"]])
    assert not invalid["ok"] and dispute["item"]["evidence"][1]["counter"], (invalid, dispute)
    row = dispute["item"]
    params = dict(row["actions"][0]["params"], reviewer="test", note="Check the billing guide")
    defer = next(a for a in gap["item"]["actions"] if a["params"]["decision"] == "deferred")
    other, saved, stale, reviewed, state, deferred, repeated = op(root,
        ["discovery.guided", dict(run, category="Disputes", skip=[row["id"]])],
        ["discovery.feedback", params], ["discovery.feedback", params],
        ["discovery.guided", dict(run, category="Reviewed")], ["discovery.query", run],
        [defer["operation"], defer["params"]], [defer["operation"], defer["params"]])
    assert other["item"]["claim"] != row["claim"]
    assert saved["ok"] and stale["error"] == "revision_conflict" and params["note"] in reviewed["item"]["detail"]
    assert all(c["state"] != "documented" for c in state["claims"]) and state["answer"] == "unknown"
    assert deferred["error"] == repeated["error"] == "revision_conflict", (deferred, repeated)
    gap, proposal = op(root, ["discovery.guided", dict(run, category="Investigations")],
                       ["discovery.guided", dict(run, category="Suggestions")])
    defer = next(a for a in gap["item"]["actions"] if a["params"]["decision"] == "deferred")
    deferred, repeated = op(root, *[[defer["operation"], defer["params"]]] * 2)
    assert deferred["ok"] and not repeated["ok"]
    assert not server.trace, server.trace

    # Adopt only an eligible suggestion, independently of opinions on the run.
    skip = []
    while proposal["item"]["actions"][0]["label"] != "Adopt as manual assertion":
        skip.append(proposal["item"]["id"])
        proposal, = op(root, ["discovery.guided", dict(run, category="Suggestions", skip=skip)])
    choice = proposal["item"]["actions"][0]
    edit = [choice["operation"], dict(choice["params"], author="reviewer", note="Checked")]
    adoption, replay, detail, original = op(root, edit, edit,
        ["ontology.query", dict(browse="detail", id=proposal["item"]["claim"])], ["discovery.query", run])
    assert adoption["ok"] and not replay["ok"] and detail["claim"]["state"] == "manual", (adoption, detail)
    assert any(c["state"] == "candidate" for c in original["claims"])
    terminal = subprocess.run(["oaf", "-f", "tests/wikiDiscoveryReview.js"], text=True, capture_output=True, timeout=60)
    assert "WikiMan review passed" in terminal.stdout, (terminal.stdout, terminal.stderr)
    assert not server.trace, server.trace

    # Corrections stay pending until reviewed and do not become cited replacements.
    page, = op(root, ["discovery.guided", dict(run, category="Disputes")])
    change = page["item"]["actions"][-1]
    correction, pending = op(root, [change["operation"], dict(change["params"], reviewer="tester", value="bank")], guided)
    assert correction["ok"] and pending["item"]["category"] == "Corrections", pending
    sustain = pending["item"]["actions"][0]
    result, final = op(root, [sustain["operation"], dict(sustain["params"], reviewer="reviewer")], ["discovery.history", run])
    assert result["ok"] and final["corrections"][0]["status"] == "sustained" and len(final["feedback"]) == 2, final
    assert not server.trace, server.trace
    refreshed, fresh, old, historical, prior = op(root, ["discovery.refresh", run], guided, ["discovery.feedback", params],
        ["discovery.history", dict(run, asOf=final["intervals"][0]["recorded"] + 1)],
        ["discovery.history", dict(run, asOf=final["corrections"][0]["reviewed"])])
    assert refreshed["ok"] and fresh["impact"]["carried"] == 2 and old["error"] == "revision_conflict", fresh
    assert fresh["impact"]["curated"]["manual"] == 1, fresh
    assert not historical["feedback"] and prior["feedback"] == final["feedback"]
    print("Guided ordering, scope, opinions, manual adoption, investigations, WikiMan and stale writes passed")


def follow_up(folder, server):
    """The selected claim must beat a different approved item under a one-call maintenance budget."""
    profile = setup(folder, server)
    root = folder / "wiki"
    (folder / "state").chmod(0o700)
    (root / "Guide.md").write_text("Welcome to the guide.\n")
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=2, seconds=30, maintenance=dict(runId="watch", historySeconds=3600,
        online=dict(modes=["onlineDream"], calls=1, dailyCalls=1, intervalSeconds=60, seconds=20)))
    server.names = ["first", "lookup"]
    server.rows["first"] = [dict(subject="first", object="target")]
    server.rows["lookup"] = [dict(subject="lookup", object="receipt")]
    server.revisions = dict(first="r1", lookup="r1")
    rule = policy["sources"][0]["allow"][0]
    policy["sources"][0].update(recheckSeconds=3600,
        allow=[dict(rule, name=name, support="candidate") for name in server.names])
    profile.write_text(json.dumps(policy))
    config = dict(root=str(root), wikiontology=True, wikidiscoverygaps="review", runs=["watch"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile))
    run = dict(runId="watch")
    gaps = ["ontology.gaps", run]
    guided = ["discovery.guided", dict(run, category="Investigations")]
    _, _, started, queue, history = op(root, ["wiki.reindex"], ["ontology.reconcile"],
        ["discovery.start", run], gaps, ["discovery.history", run])
    assert started.get("calls") == 2 and len(queue["items"]) == 2, (started, queue)
    name = [p["name"] for m, p in server.trace if m == "tools/call"][-1]
    server.trace.clear()
    item = next(i for i in queue["items"] if i["topic"].startswith(name + " "))
    other = next(i for i in queue["items"] if i != item)
    feedback = dict(run, claim=item["claim"], revision=history["revision"], reviewer="test", note="private context")
    detail = ["ontology.query", dict(browse="detail", id=item["claim"])]
    approved, challenged, disputed, proposal = op(root,
        ["ontology.review", dict(revision=queue["revision"], id=other["id"], decision="approved")],
        ["discovery.feedback", dict(feedback, decision="disagree")], detail,
        ["discovery.guided", dict(run, category="Suggestions")])
    assert approved["ok"] and disputed["claim"]["reason"] == "human_feedback", disputed
    assert proposal["item"]["actions"][0]["label"] == "Suppress relationship", proposal
    answer = dict(feedback, revision=challenged["revision"], decision="needs_evidence")
    saved, projected, queue, suggestions = op(root, ["discovery.feedback", answer], detail, gaps,
        ["discovery.guided", dict(run, category="Suggestions")])
    assert saved["ok"] and projected["claim"]["state"] == "candidate", projected
    assert suggestions["total"] == 1 and suggestions["item"]["claim"] == other["claim"], suggestions
    assert queue["items"][0]["id"] == item["id"] and "private context" not in str([projected, queue])
    target = dict(run, id=item["id"], revision=queue["revision"])
    investigate = "ontology.investigate"
    denied, missing, wrong, stale, approved, page = op(root, [investigate, target],
        [investigate, dict(target, id="0"*64)], [investigate, dict(target, runId="other")],
        [investigate, dict(target, revision="0"*64)],
        ["ontology.review", dict(id=item["id"], revision=queue["revision"], decision="approved")], guided)
    assert [r["error"] for r in [denied, missing, wrong, stale]] == [
        "approval_required", "gap_missing", "gap_missing", "revision_conflict"], (denied, missing, wrong, stale)
    assert approved["ok"] and not server.trace and page["item"]["claim"] == item["claim"], page
    action = page["item"]["actions"][0]
    assert action["operation"] == investigate, action
    request = [investigate, action["params"]]
    result, replay, current = op(root, request, request, guided)
    assert result.get("calls") == 1 and result["followUp"]["id"] == item["id"], result
    assert [p["name"] for m, p in server.trace if m == "tools/call"] == [name], server.trace
    assert "private context" not in str(server.trace) and not replay["ok"], replay
    assert result["followUp"]["status"] == "candidate" and current["impact"]["unresolved"], (result, current)
    assert current["impact"]["carried"] == 1 and current["impact"]["unresolved"] == 2, current
    server.trace.clear()
    server.revisions[name] = "r2"
    refreshed, after, available = op(root, ["discovery.refresh", run], guided, gaps)
    assert refreshed["ok"] and after["impact"]["reopened"] == 1 and not after["impact"]["carried"], after
    # Reapproving an item cannot bypass the interval or daily limit.
    remaining = next(i for i in available["items"] if i["claim"] == other["claim"])
    assert remaining["state"] == "approved", available
    server.trace.clear()
    refused, restored = op(root, [investigate, dict(run, revision=available["revision"], id=remaining["id"])], gaps)
    assert refused["followUp"]["status"] == "not_run" and refused["reason"] in ("not_due", "daily_budget"), refused
    assert not server.trace and next(i for i in restored["items"] if i["id"] == remaining["id"])["state"] == "approved"
    server.rows[name] = []
    _, missing = op(root, ["discovery.refresh", run], guided)
    assert missing["impact"]["missing"] == 1 and not missing["impact"]["documented"], missing
    print("Live reconciliation, scoped dispatch, one-call targeting, revision changes and missing evidence passed")


def reassessment(folder, server):
    """Treat new proof separately from an agreement and follow the correct origin in linked runs."""
    profile = setup(folder, server)
    root = folder / "wiki"
    (root / "Notes.md").write_text("Welcome to the guide.\n")
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=2)
    rule = policy["sources"][0]["allow"][0]
    policy["sources"][0]["recheckSeconds"] = 3600
    policy["sources"][0]["allow"] = [dict(rule, name="first", lineage="spec"),
                                      dict(rule, support="candidate", lineage="notes")]
    profile.write_text(json.dumps(policy))
    server.names = ["first", "lookup"]
    server.rows["first"] = [dict(subject="other", object="example")]
    server.revisions = dict(first="r1", lookup="r1")
    config = dict(root=str(root), wikiontology=True, wikidiscoverygaps="review", runs=["one", "two"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile))
    run = dict(runId="two")
    guided = ["discovery.guided", run]
    _, _, _, _, initial, queue = op(root, ["wiki.reindex"], ["ontology.reconcile"],
        ["discovery.start", dict(runId="one")], ["discovery.start", run], guided, ["ontology.gaps", run])
    assert len(queue["items"]) == 1 and initial["counts"]["Suggestions"] == 1, (queue, initial)
    params = dict(run, claim=queue["items"][0]["claim"], decision="agree", reviewer="test")
    history, = op(root, ["discovery.history", run])
    agree, proposal, original = op(root, ["discovery.feedback", dict(params, revision=history["revision"])],
        ["discovery.guided", dict(run, category="Suggestions")], ["discovery.query", run])
    assert "agree" in proposal["item"]["detail"] and any(c["state"] == "candidate" for c in original["claims"])
    need, = op(root, ["discovery.feedback", dict(params, revision=agree["revision"], decision="needs_evidence")])
    assert need["ok"]
    server.trace.clear()
    _, carried = op(root, ["discovery.refresh", dict(run, incremental=True)], guided)
    assert [p["name"] for m, p in server.trace if m == "tools/call"] == ["lookup"], server.trace
    assert carried["impact"]["carried"] == 1, carried
    server.rows["first"] = server.rows["lookup"]
    server.revisions["first"] = "r2"
    _, documented = op(root, ["discovery.refresh", run], guided)
    assert documented["impact"]["documented"] == 1 and not documented["impact"]["reviewed"], documented
    print("Explicit origins, agreement, incremental recheck and independent documentation passed")


def separate_maintenance(folder, server, revoke=False):
    """Use a separate maintenance run. Spend spare calls only on eligible corroboration."""
    profile = setup(folder, server)
    root = folder / "wiki"
    (folder / "state").chmod(0o700)
    (root / "Notes.md").write_text("Welcome to the guide.\n")
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=3, seconds=30, maintenance=dict(runId="watch", historySeconds=3600,
        online=dict(modes=["onlineDream"], calls=3, dailyCalls=3, intervalSeconds=60, seconds=20)))
    server.names = ["unrelated", "lookup", "spec"]
    server.rows.update(unrelated=[dict(subject="order", object="delivery")], spec=[])
    rule = policy["sources"][0]["allow"][0]
    policy["sources"][0]["allow"] = [dict(rule, name="unrelated", predicate="requires"),
        dict(rule, support="candidate"), dict(rule, name="spec", lineage="spec")]
    policy["sources"].append(dict(id="local", domain="wiki", inventory=True,
                                  wiki=dict(scope="all", modelAssistance="off")))
    profile.write_text(json.dumps(policy))
    config = dict(root=str(root), wikiontology=True, wikidiscoverygaps="auto", runs=["one", "watch"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile))
    run = dict(runId="one")
    guided = ["discovery.guided", dict(run, category="Investigations")]
    _, _, started, page = op(root, ["wiki.reindex"], ["ontology.reconcile"], ["discovery.start", run], guided)
    assert started.get("counts") == {"documented": 1, "candidate": 1}, started
    action = page["item"]["actions"][0]
    assert action["operation"] == "ontology.investigate" and action["params"]["runId"] == "one", action
    server.trace.clear()
    server.rows["spec"] = server.rows["lookup"]
    if revoke:
        server.names.remove("lookup")
    outcome, original = op(root, [action["operation"], action["params"]], ["discovery.query", run])
    assert any(c["state"] == "candidate" for c in original["claims"]), original
    calls = [p["name"] for m, p in server.trace if m == "tools/call"]
    if revoke:
        assert not calls and outcome["reason"] == "target_unavailable", (calls, outcome)
        assert outcome["followUp"]["status"] == "not_run"
    else:
        assert calls == ["lookup", "spec"] and outcome["explored"] == 2, (calls, outcome)
        assert outcome["followUp"]["runId"] == "watch" and outcome["followUp"]["status"] == "documented", outcome
    print("Separate maintenance run, automatic eligibility and " + ("revocation" if revoke else "corroboration") + " passed")


def identities(folder, server):
    """Match native page-scoped origins and exclude unrelated and unselected runs."""
    profile = setup(folder, server)
    root = folder / "wiki"
    (root / "Guide.md").write_text("Invoice requires Record\n")
    (root / "Portal.md").write_text("Invoice requires Customer\n")
    policy = json.loads(profile.read_text())
    local = dict(id="local", domain="wiki", inventory=True, wiki=dict(scope="all", modelAssistance="off"))
    policy.update(publish=False, sources=[local])
    profile.write_text(json.dumps(policy))
    integration = dict(root=str(root), wikiontology=True, runs=["native"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(integration), MINIA_DISCOVERY_PROFILE=str(profile))
    run = dict(runId="native")
    other = dict(runId="other")
    guided = ["discovery.guided", run]
    _, _, started, _, page, separate = op(root, ["wiki.reindex"], ["ontology.reconcile"],
        ["discovery.start", run], ["discovery.start", other], guided, ["discovery.guided", other])
    assert started["counts"] == {"documented": 2} and separate["total"] == 0, (started, separate)
    assert page["counts"] == {"Entity identities": 1}, page
    assert all(name in page["item"]["detail"] for name in ("Guide.md", "Portal.md"))
    choice = page["item"]["actions"][1]
    result, empty = op(root, [choice["operation"], dict(choice["params"], author="reviewer", note="Different contexts")], guided)
    assert result["ok"] and not empty["total"], (result, empty)
    print("Native page identities, run isolation and empty queue passed")


if __name__ == "__main__":
    with patch.dict(os.environ), tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as fixture:
        threading.Thread(target=fixture.serve_forever, daemon=True).start()
        try:
            exercise(Path(work).resolve(), fixture)
            with tempfile.TemporaryDirectory() as online:
                follow_up(Path(online).resolve(), fixture)
            with tempfile.TemporaryDirectory() as linked:
                reassessment(Path(linked).resolve(), fixture)
            for revoke in [False, True]:
                with tempfile.TemporaryDirectory() as secondary:
                    separate_maintenance(Path(secondary).resolve(), fixture, revoke)
            with tempfile.TemporaryDirectory() as native:
                identities(Path(native).resolve(), fixture)
        finally:
            fixture.shutdown()
