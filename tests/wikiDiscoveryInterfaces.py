"""Cross-interface checks on an isolated public fixture. No external credentials."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import pty
import select
import subprocess
import tempfile
import threading
import time
from unittest.mock import patch
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiMcpSkills import server as stdio


def terminal():
    """Exercise an actual terminal approval, then leave no waiting requests."""
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp("ojob", ["ojob", "utils/wikiDiscover.yaml", "discoveryinteractive=true", "runid=terminal"])
    data = b""
    answered = False
    try:
        while select.select([fd], [], [], 20)[0]:
            try:
                line = os.read(fd, 8192)
            except OSError:
                break
            if not line:
                break
            data += line
            if not answered and b"Approve this queue?" in data:
                os.write(fd, b"yes\n")
                answered = True
        assert answered and b'"status":"completed"' in data and b'CANARY' not in data, data[-400:]
        print("PTY terminal requested docs/lookup, yes, completed")
    finally:
        os.close(fd)
        os.waitpid(pid, 0)


def exercise(path, server):
    config = json.loads(path.read_text())
    config["sources"].append(dict(config["sources"][0], id="second", domain="other"))
    config["publish"] = False
    path.write_text(json.dumps(config))
    server.names = ["lookup"]
    subset = dict(sources=["docs"])
    preview, denied, start, history = invoke(path, ["preview", subset], ["start", dict(sources=["x"])],
                                             ["start", subset], ["history"])
    assert preview["eligible"] == ["docs/lookup"] and denied["error"] == "invalid_sources"
    assert not start.get("gap") and preview["skipped"] == [{"source": "second", "reason": "outside_selection"}]
    assert start["counts"] == {"documented": 1} and start["callsPerFact"] == 1
    assert sum(m == "initialize" for m, _ in server.trace) == 2
    claim = history["claims"][0]["id"]
    correction = dict(claim=claim, reviewer="operator", value="other", revision=history["revision"])
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda i: invoke(path, ["correct", correction])[0], range(2)))
    assert sum(r["ok"] for r in results) == 1, results
    assert next(r["error"] for r in results if not r["ok"]) in ("revision_conflict", "source_busy")
    stale, disputed, changed, current = invoke(path, ["review", dict(correction, decision="dismissed")],
        ["query", dict(view="ontology", layer="uncertainty")], ["refresh", dict(sources=["second"], introduction="other")],
        ["query", dict(view="ontology", layer="technical")])
    assert stale["error"] == "revision_conflict" and disputed["claims"][0]["id"] == claim
    assert changed["sources"] == ["second"] and current["claims"][0]["domain"] == "other"
    stale_control, denied_layer, empty, trace = invoke(path, ["cancel", dict(generation=start["generation"])],
        ["query", dict(layer="unknown", view="ontology")], ["query", dict(layer="functional", view="ontology")],
        ["query", dict(layer="evidence", view="ontology", asOf=int(time.time()*1000))])
    assert stale_control["error"] == "revision_conflict" and denied_layer["error"] == "invalid_layer"
    assert not empty["edges"] and not empty["evidence"] and not empty["links"]
    assert trace["edges"][0]["object"]["value"] == "x19" and trace["evidence"][0]["source"] == "second"
    print("Selected inventory, simultaneous corrections, stale revision, refresh and filtered edges PASS")
    with stdio(path.parent, "mcp-wiki-discovery-control", extra=["runid=default", "wikiaccess=rw"]) as rpc:
        tool, = rpc("tools/list")["tools"]

        actions = tool["inputSchema"]["properties"]["action"]["enum"]
        catalog = subprocess.check_output(["oaf", "-c",
            'load("js/wiki/mini-a-wikiops.js");print(JSON.stringify(MiniAWikiOps.catalog.filter(o=>o.id.startsWith("discovery.")).map(o=>o.id.slice(10))))'],
            text=True, timeout=30)
        # Run management, guided review and the local assessment are outside the bound STDIO contract.
        local = {"runs", "delete", "guided", "feedback", "assess"}
        assert not local.intersection(actions) and len(actions) == 15
        assert set(actions) | local == set(json.loads(catalog.strip().splitlines()[-1]))

        def call(action, **args):
            result = rpc("tools/call", {"name": tool["name"], "arguments": dict(action=action, **args)})
            return json.dumps(result)

        assert "scope_denied" in call("cancel", confirm=True)
        assert "invalid_parameters" in call("status", parameters={"runId": "terminal"})
        assert "completed" in call("status")
        assert "x19" in call("query", parameters={"view": "ontology", "layer": "technical"})
        assert "completed" not in call("refresh")
        assert "completed" in call("refresh", confirm=True, parameters=subset)
        print("Bound operator STDIO grants, confirmation, reads and writes PASS")
    # Restoring a source must not silently clear an earlier human dispute.
    pending, = invoke(path, ["history"])
    assert pending["claims"][0]["state"] == "disputed"
    review = dict(correction, revision=pending["revision"], decision="dismissed")
    with patch.dict(os.environ, MINIA_DISCOVERY_REVIEWER="secondOperator"):
        spoof, restored, history = invoke(path, ["review", review], ["review", dict(review, reviewer="secondOperator")],
                                          ["history"])
        assert spoof["error"] == "reviewer_mismatch"
        record, = history["corrections"]
        assert not record["authorBound"] and record["reviewerBound"] and record["reviewer"] == "secondOperator"
        print("Dispute retained on source return, bound reviewer mismatch denied PASS")
    assert restored["counts"] == {"documented": 1}
    for cmd in [
        ["ojob", "utils/wikiDiscover.yaml", "discoveryoperation=query", 'discoveryparams=(subject: invoice)'],
        ["oaf", "-c", 'load("js/session/mini-a-session.js"); MiniAInteractiveSession({wikidiscover:true,discoveryoperation:"query",discoveryparams:{subject:"invoice"}})']]:
        out = subprocess.check_output(cmd, timeout=30, text=True)
        assert "x19" in out and "CANARY" not in out, out[-400:]
    # Exercise the actual WikiMan prompts with an adapter, including Back.
    script = """global.__mini_a_wikiman_lib_mode = true
load("js/session/mini-a-wikiman.js")
var answers = ["", "What does invoice map to?", "/back"]
var manager = new MiniAWikiMan({ wikiroot: getEnv("WIKI_TEST_ROOT"), wikiaccess: "ro" }, {
  ask: function() { return answers.shift() },
  print: function() {}
})
manager.runOperation("discovery.query", false)
print(manager.history[0].result.answer)
try {
  manager.runOperation("discovery.start", false)
} catch (e) {
  if (String(e).includes("cancelled") && manager.history.length === 1) print("BACK")
}"""
    out = subprocess.check_output(["oaf", "-c", script], text=True, timeout=30,
                                  env=dict(os.environ, WIKI_TEST_ROOT=str(path.parent/"wiki")))
    assert "x19" in out and "BACK" in out, out[-400:]
    print("WikiMan guided query and Back PASS")
    # Run the guide against fresh state with a reduced budget.
    for action, parameters, expected in [
        ("preview", '{"sources":["docs"]}', "docs/lookup"),
        ("start", '{"runId":"trial","sources":["docs"],"calls":1}', "completed"),
        ("query", "(runId: trial, subject: invoice)", "x19"),
        ("history", '{"runId":"trial"}', "generations")]:
        args = ["ojob", "utils/wikiDiscover.yaml", "discoveryoperation="+action, "discoveryparams="+parameters]
        if action == "start":
            denied = subprocess.run(args, text=True, capture_output=True, timeout=30)
            assert "completed" not in denied.stdout and "confirm" in denied.stdout
            args.append("confirm=true")
        out = subprocess.check_output(args, timeout=30, text=True)
        assert expected in out and "CANARY" not in out, out[-400:]
    count = len(server.trace)
    subprocess.check_call(["ojob", "utils/wikiDiscover.yaml", "discoveryoperation=refresh", "dryrun=true",
                           "confirm=true"], stdout=subprocess.DEVNULL, timeout=30)
    assert not any(m == "tools/call" for m, _ in server.trace[count:])
    print("Dedicated job and CLI queries, dry run precedence PASS")
    config.update(requireApproval=True, sources=config["sources"][:1])
    path.write_text(json.dumps(config))
    terminal()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = setup(folder, server)
        with patch.dict(os.environ, MINIA_DISCOVERY_PROFILE=str(path),
                        MINIA_DISCOVERY_OPERATIONS="query,status,refresh"):
            exercise(path, server)
        server.shutdown()
