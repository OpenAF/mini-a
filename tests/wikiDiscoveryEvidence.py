"""Paired source alignment, inherited corrections and workflow traversal."""
import json
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def alignment(path, server):
    data = json.loads(path.read_text())
    source = data["sources"][0]
    rule = source["allow"][0]
    source["allow"] = [dict(rule, targetSource="db")]
    target = dict(source, id="db", domain="technical", allow=[dict(rule, name="schema", predicate="type", lineage="ddl")])
    data["sources"].append(target)
    path.write_text(json.dumps(data))
    server.names = ["lookup", "schema"]
    server.rows["schema"] = [{"subject": "x19", "object": "table"}]
    pair = ["query", {"subject": "invoice"}]
    start, link, graph = invoke(path, ["start"], pair, ["export", {"format": "graph"}])
    assert start["calls"] == 2 and "technical/db/x19" in link["answer"], (start, link)
    assert len(link["evidence"]) == 2 and len(link["claims"][0]["dependencies"]) == 1
    assert {o["lineage"] for o in link["evidence"]} == {"manual", "ddl"}
    edge = next(e for e in graph["data"]["edges"] if e["predicate"].endswith("mapsTo"))
    assert edge["from"].endswith("billing:docs:invoice") and edge["to"].endswith("technical:db:x19")
    page = path.parent/"wiki"/start["publication"]["path"]
    raw = page.read_bytes()
    assert all(o["id"].encode() in raw for o in link["evidence"])
    anchor = link["claims"][0]["dependencies"][0]
    correction = {"claim": anchor, "reviewer": "owner", "value": "view"}
    _, quarantined, export = invoke(path, ["correct", correction], pair, ["export", {"format": "graph"}])
    assert quarantined["answer"] == "unknown" and not export["data"]["edges"]
    _, restored = invoke(path, ["review", dict(correction, decision="dismissed")], pair)
    assert restored["answer"] == link["answer"]
    server.rows["schema"] = [{"subject": "x20", "object": "table"}]
    _, missing = invoke(path, ["refresh"], pair)
    assert missing["answer"] == "unknown" and page.read_bytes() == raw
    server.rows["schema"] = [{"subject": "x19", "object": "table"}]
    target["allow"][0]["lineage"] = "manual"
    path.write_text(json.dumps(data))
    _, copied = invoke(path, ["start", {"runId": "copied"}], ["query", {"runId": "copied", "subject": "invoice"}])
    assert copied["answer"] == "unknown" and copied["claims"][0]["reason"] == "independent_target_required"
    print("Explicit mapping, independent type, corrections, drift and copied lineage PASS")


def sequence(path, server):
    data = json.loads(path.read_text())
    data["calls"] = 7
    source = data["sources"][0]
    rule = source["allow"][0]
    fields = {"nextStep": ("submit", "review"), "requires": ("submit", "invoice"),
              "onFailure": ("submit", "checkStatus"), "outcome": ("review", "decision"),
              "condition": ("review", "complete"), "argument": ("submit", "invoiceId"),
              "tool": ("review", "approve")}
    server.names = list(fields)
    server.rows = {k: [{"subject": s, "object": o}] for k, (s, o) in fields.items()}
    source["allow"] = [dict(rule, name=k, predicate=k) for k in fields]
    path.write_text(json.dumps(data))
    query = ["query", {"workflow": "submit"}]
    _, flow, first = invoke(path, ["start"], query, ["query", {"workflow": "submit", "limit": 1}])
    assert [s["subject"] for s in flow["steps"]] == ["submit", "review"] and flow["advisory"]
    assert len(flow["evidence"]) == 7 and first["continuation"] == "review"
    assert all(p["name"] != "approve" for m, p in server.trace if m == "tools/call")
    server.rows["nextStep"].append({"subject": "review", "object": "submit"})
    _, cyclic = invoke(path, ["refresh"], query)
    assert cyclic["answer"] == "unknown"
    server.rows["nextStep"][1] = {"subject": "submit", "object": "pay"}
    _, disputed = invoke(path, ["refresh"], query)
    assert disputed["answer"] == "unknown"
    print("Conditional workflow, pagination, failure guidance, cycles and disputes PASS")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for case in (alignment, sequence):
            with tempfile.TemporaryDirectory() as folder:
                case(setup(folder, server), server)
        server.shutdown()
