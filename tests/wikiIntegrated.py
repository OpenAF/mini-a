"""Offline integration runner. Only disposable data and loopback fixtures, no provider configuration."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from wikiIntegratedCases import DOMAINS, fixture
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup
from wikiMcpSkills import server


def op(root, *pairs):
    script = """load("js/wiki/mini-a-wikiops.js")
var runner = new MiniAWikiOps({ wikiroot: getEnv("INTEGRATION_ROOT"), wikiaccess: "rw" })
JSON.parse(getEnv("INTEGRATION_OPS")).forEach(function(pair) {
  var r = runner.execute(runner.spec(pair[0], pair[1] || {}), {confirm:true})
  print("RESULT " + JSON.stringify(r))
})"""
    env = dict(os.environ, INTEGRATION_ROOT=str(root), INTEGRATION_OPS=json.dumps(pairs))
    out = subprocess.check_output(["oaf", "-c", script], text=True, env=env, timeout=60)
    values = [json.loads(line[7:]) for line in out.splitlines() if line.startswith("RESULT ")]
    assert len(values) == len(pairs) and "CANARY" not in out, out
    return values


def mcp(folder, root):
    for name, enabled in [("mcp-wiki", False), ("mcp-wiki", True), ("mcp-wiki-safe", True)]:
        flags = ["wikiretrievalv2=true", "wikiontology=true", "wikiunifiedretrieval=" + str(enabled).lower()]
        with server(folder, name, extra=flags, root=root) as rpc:
            rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={},
                                   clientInfo=dict(name="fixture", version="1")), modern=False)
            tools = [t["name"] for t in rpc("tools/list", modern=False)["tools"]]
            answer = [t for t in tools if t.endswith("answer")]
            explore = [t for t in tools if t.endswith("ontology")]
            assert bool(explore) == (name == "mcp-wiki"), tools
            if explore:
                result = rpc("tools/call", {"name": explore[0], "arguments": {"operation": "describe", "name": "INV12"}}, modern=False)
                packet = json.loads(result["content"][0]["text"])
                assert packet["ok"] and (packet.get("entry") or packet.get("matches")), packet
            assert bool(answer) == (enabled and name == "mcp-wiki"), tools
            if answer:
                result = rpc("tools/call", {"name": answer[0], "arguments": {"question": "Is Bill a Document?"}}, modern=False)
                assert "supported" in str(result) and "citations" in str(result), result
                result = rpc("tools/call", {"name": answer[0], "arguments": {
                    "question": "What does Bill require?", "reasoning": "documented"}}, modern=False)
                assert "documented-alias" in str(result) and "Deposit" in str(result), result
                result = rpc("tools/call", {"name": answer[0], "arguments": {
                    "question": "Where is the alias documented?", "ontologyLookup": {
                        "name": "Bill", "property": "alias", "page": "wiki-src/billing.md"}}}, modern=False)
                packet = json.loads(result["content"][0]["text"])
                assert packet["ontologyLookup"]["status"] == "excerpts", packet
                assert "Bill is an alias of INV12" in packet["ontologyLookup"]["citations"][0]["excerpt"], packet
    print("Trusted, disabled and restricted STDIO passed", flush=True)
    for access in ["ro", "rw"]:
        flags = ["wikiretrievalv2=true", "wikiontology=true", "wikiaccess=" + access]
        with server(folder, "mcp-wiki-ops", extra=flags, root=root) as rpc:
            rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={},
                                   clientInfo=dict(name="fixture", version="1")), modern=False)
            tools = [t["name"] for t in rpc("tools/list", modern=False)["tools"]]
            assert ("kb-ontology_curate" in tools) == (access == "rw"), tools

            def call(tool, **args):
                result = rpc("tools/call", dict(name="kb-ontology_" + tool, arguments=args), modern=False)
                return json.loads(result["content"][0]["text"])

            view = call("query", params=dict(browse="index"))
            assert view["ok"] and "supplies" in view["predicates"] and "rangeClass" in view["constraints"], view
            review = call("query", params=dict(browse="suggestions", limit=1))
            assert review["ok"] and review["items"] and review["items"][0]["statements"], review
            if access == "rw":
                dismiss = dict(snapshot=review["snapshot"], id=review["items"][0]["id"], decision="dismiss",
                               author="Tester", note="Keep original")
                assert not call("curate", params=dismiss, confirm=False)["ok"]
                assert call("curate", params=dismiss, confirm=True)["ok"]
                view = call("query", params=dict(browse="dismissed"))
                assert view["items"][0]["id"] == dismiss["id"]
                edit = dict(snapshot=view["snapshot"], decision="add", subject="Voucher", predicate="aliasOf",
                            object="INV12", author="Tester", note="Reviewed")
                assert not call("curate", params=edit, confirm=False)["ok"]
                result = call("curate", params=edit, confirm=True)
                assert result["ok"], result
                detail = call("query", params=dict(browse="detail", id=result["id"]))
                assert detail["claim"]["state"] == "manual" and not detail["evidence"], detail
                rule = dict(edit, snapshot=detail["snapshot"], subject="requires", predicate="maxCardinality", object="2")
                saved = call("curate", params=rule, confirm=True)
                assert saved["ok"], saved
                constraints = call("query", params=dict(predicate="maxCardinality"))
                assert any(e["claim"] == saved["id"] and e["object"]["value"] == 2 for e in constraints["edges"])
                versions = call("query", params=dict(browse="versions"))
                diff = call("query", params=dict(browse="diff", version=versions["items"][1]["version"]))
                assert diff["ok"] and len(diff["changes"]) == 1, diff
                rollback = dict(decision="rollback", version=diff["version"], snapshot=diff["snapshot"],
                                diffToken=diff["diffToken"], author="Tester", note="Remove test constraint")
                assert not call("curate", params=rollback, confirm=False)["ok"]
                assert call("curate", params=rollback, confirm=True)["ok"]
                assert not call("curate", params=rollback, confirm=True)["ok"]
    print("Read-only and writable ontology operations passed", flush=True)


def investigations(folder, gateway, mode):
    profile = setup(folder, gateway)
    root = folder/"wiki"
    (folder/"state").chmod(0o700)
    gateway.names = ["lookup"]
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=1, seconds=30, maintenance=dict(runId="test", historySeconds=3600,
        dream=True, online=dict(modes=["onlineDream"], calls=1, dailyCalls=1, intervalSeconds=60, seconds=20)))
    profile.write_text(json.dumps(policy))
    (root/"Notes.md").write_text(fixture(DOMAINS[0])[0])
    config = dict(root=str(root), wikiontology=True, wikiunifiedretrieval=True, wikidiscoverygaps=mode, runs=["test"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile))
    gaps = ["ontology.gaps"]
    tick = ["ontology.investigate"]
    req = ["wiki.answer", dict(question="What does invoice map to?")]
    _, rebuilt, pending = op(root, ["wiki.reindex"], ["ontology.reconcile"], gaps)
    assert rebuilt["ok"] and not gateway.trace, pending
    assert len(pending["items"]) == 1
    approval = dict(revision=pending["revision"], id=pending["items"][0]["id"], decision="approved")
    if mode == "review":
        skipped, approved, result, after, again = op(root, tick, ["ontology.review", approval], tick, req, tick)
        assert skipped.get("reason") == "no_work" and approved["ok"], (skipped, approved)
    else:
        result, after, again = op(root, tick, req, tick)
    assert result.get("calls") == 1, result
    assert after["status"] == "supported" and "x19" in after["answer"], after
    assert again.get("calls") == 0 and sum(m == "tools/call" for m, _ in gateway.trace) == 1, again
    if mode == "review":
        gateway.rows["lookup"] = [{"subject": "invoice", "object": "rival"}]
        second, isolated = op(root, ["discovery.start", dict(runId="other", calls=1, defer=True)], req)
        assert second["ok"] and "rival" not in str(isolated) and isolated["status"] == "supported", second
        os.environ["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(config, runs=["test", "other"]))
        conflict, = op(root, req)
        assert conflict["status"] == "disputed" and len(conflict["citations"]) == 2, conflict
        # A saved choice replaces the launch default and is visible in a separate MCP process.
        original = (root/".mini-a-wiki-state/ontology.json").read_bytes()
        sources, = op(root, ["ontology.sources"])
        only = dict(pages=False, runs=["test"])
        preview, unavailable, saved, stale, answer = op(root,
            ["ontology.previewSources", only],
            ["ontology.saveSources", dict(only, runs=["absent"], revision=sources["revision"])],
            ["ontology.saveSources", dict(only, revision=sources["revision"])],
            ["ontology.saveSources", dict(only, revision=sources["revision"])],
            req)
        assert preview["ok"] and preview["pageClaims"] == 0 and preview["runs"][0]["available"], preview
        assert unavailable.get("error") == "ontology_run_unavailable", unavailable
        assert saved["ok"] and stale.get("error") == "revision_conflict", (saved, stale)
        assert answer["status"] == "supported" and "x19" in answer["answer"], answer
        assert original == (root/".mini-a-wiki-state/ontology.json").read_bytes()
        flags = ["wikiretrievalv2=true", "wikiontology=true", "wikiunifiedretrieval=true"]
        with server(folder, extra=flags, root=root) as rpc:
            rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={},
                                   clientInfo=dict(name="fixture", version="1")), modern=False)
            result = rpc("tools/call", {"name": "kb-answer", "arguments": req[1]}, modern=False)
            assert "x19" in str(result) and "rival" not in str(result) and "runId" in str(result), result
        selected, = op(root, ["ontology.sources"])
        merged, answer = op(root, ["ontology.saveSources", dict(pages=True, runs=["test", "other"],
            revision=selected["revision"])], req)
        assert merged["ok"] and answer["status"] == "disputed", (merged, answer)
        print("Unlinked run excluded, conflicting linked runs disputed", flush=True)
    policy["sources"][0]["inventory"] = False
    profile.write_text(json.dumps(policy))
    revoked, = op(root, req)
    assert "x19" not in str(revoked) and "x19" not in (root/".mini-a-wiki-state/ontology.json").read_text()
    print(mode, "single dispatch, live link, revocation and no copied results passed", flush=True)


def reservations(folder, gateway):
    """A refusal keeps the decision. An operator can release an unresolved investigation."""
    profile = setup(folder, gateway)
    root = folder/"wiki"
    (folder/"state").chmod(0o700)
    gateway.names = ["lookup"]
    policy = json.loads(profile.read_text())
    policy.update(publish=False, calls=1, seconds=30, maintenance=dict(runId="test", historySeconds=3600,
        dream=True, online=dict(modes=["onlineDream"], calls=1, dailyCalls=1, intervalSeconds=60, seconds=20)))
    profile.write_text(json.dumps(policy))
    (root/"Notes.md").write_text(fixture(DOMAINS[0])[0])
    config = dict(root=str(root), wikiontology=True, wikiunifiedretrieval=True, wikidiscoverygaps="review", runs=["test"])
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(config), MINIA_DISCOVERY_PROFILE=str(profile))
    gaps = ["ontology.gaps"]
    tick = ["ontology.investigate"]
    started, _, _, pending = op(root, ["discovery.start", dict(runId="test", calls=1, defer=True)],
        ["wiki.reindex"], ["ontology.reconcile"], gaps)
    assert started["ok"] and pending["items"], (started, pending)

    # The bound run is busy, so maintenance refuses before contacting a source.
    checkpoint = next(p for p in (folder/"state").glob("*.json") if json.loads(p.read_text()).get("status") == "completed")
    original = checkpoint.read_text()
    checkpoint.write_text(json.dumps(dict(json.loads(original), publishPending=True)))
    pending, = op(root, gaps)
    item = pending["items"][0]["id"]
    contacted = len(gateway.trace)
    approved, refused, queue = op(root, ["ontology.review", dict(revision=pending["revision"], id=item, decision="approved")], tick, gaps)
    assert approved["ok"] and refused["error"] == "maintenance_busy" and refused["dispatched"] is False, (approved, refused)
    states = {row["id"]: row["state"] for row in queue["items"]}
    assert states[item] == "approved" and "reserved" not in states.values(), queue
    assert len(gateway.trace) == contacted

    # Unconfirmed work stays quarantined, even when its evidence has changed.
    file = root/".mini-a-wiki-state/ontology.json"
    for name in (item, "0" * 64):
        state = json.loads(file.read_text())
        state["decisions"][name] = "reserved"
        file.write_text(json.dumps(state))
        queue, status = op(root, gaps, ["ontology.status"])
        assert any(row["id"] == name and row["state"] == "reserved" for row in queue["items"]), queue
        repeat, blocked, released = op(root,
            ["ontology.review", dict(revision=queue["revision"], id=name, decision="approved")],
            ["ontology.restart", dict(revision=status["local"]["revision"])],
            ["ontology.review", dict(revision=queue["revision"], id=name, decision="deferred")])
        assert repeat["error"] == blocked["error"] == "investigation_reserved", (repeat, blocked)
        assert released["ok"] and released["state"] == "deferred", released
    status, = op(root, ["ontology.status"])
    restarted, = op(root, ["ontology.restart", dict(revision=status["local"]["revision"])])
    assert restarted["ok"], restarted
    print("Refused maintenance restored and unresolved reservations released", flush=True)


if __name__ == "__main__":
    for key in list(os.environ):
        if key.startswith(("OAF_", "MINIA_DISCOVERY", "MINIA_WIKI_INTEGRATION")):
            del os.environ[key]
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work).resolve()
        root = folder/"wiki"
        root.mkdir()
        src = folder/"wiki-src"
        src.mkdir()
        (src/"Billing.md").write_text(fixture(DOMAINS[0])[0])
        out = subprocess.check_output(["oaf", "-f", "tests/wikiIntegrated.js"],
            env=dict(os.environ, INTEGRATION_ROOT=str(root)), text=True)
        assert "INTEGRATION " in out, out
        print(out, flush=True)
        goals = json.dumps([dict(text="Is Bill a Document?", integrated=True)])
        out = subprocess.check_output(["oaf", "-f", "tests/wikiDiscoveryTasks.js"], text=True,
            env=dict(os.environ, FIXTURE_ROOT=str(root), FIXTURE_GOALS=goals), timeout=60)
        replay = next(json.loads(line[7:]) for line in out.splitlines() if line.startswith("RESULT "))
        assert replay["guided"] == replay["calls"] == 1 and "Document [4]" in replay["answer"], replay
        print("Scripted agent", replay, flush=True)
        mcp(folder, root)
    with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as gateway:
        threading.Thread(target=gateway.serve_forever, daemon=True).start()
        try:
            for mode in ("review", "auto"):
                folder = Path(work).resolve()/mode
                folder.mkdir()
                gateway.trace = []
                investigations(folder, gateway, mode)
            folder = Path(work).resolve()/"reserved"
            folder.mkdir()
            gateway.trace = []
            reservations(folder, gateway)
        finally:
            gateway.shutdown()
