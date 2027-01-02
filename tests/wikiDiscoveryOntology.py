"""Phase 3 deterministic proofs, graph identity, protected bytes and private scope."""
import json
import os
import re
import subprocess
import tempfile
import threading
from unittest.mock import patch
from wikiMcpSkills import server as stdio
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiDiscoveryAcquisition import manual


def index(page, measure=False):
    # Use the normal index and structural graph, never a second graph writer.
    script = """
load("js/wiki/mini-a-wiki.js")
load("js/wiki/mini-a-wikiops.js")
var wm = new MiniAWikiManager({ root: getEnv("FIXTURE_ROOT"), backend: "fs", access: "rw", usegraph: true })
try {
  var built = wm.graph("build", { extraction: "structural" })
  if (built.ok === false) throw "Graph build failed"
  var refreshed = wm.reindex()
  if (refreshed.ok === false) throw "Indexing failed"
  var nodes = Object.keys(wm._graph._state.nodes)
  var edges = wm._graph._state.edges.map(e => [e.from, e.type, e.to].join("/"))
  var queries = ["Bill", "invoice", "Record", "Missing"]
  var start = now()
  var hits = queries.map(q => wm.search(q).map(hit => hit.path))
  var bodies = hits.map(paths => paths.map(path => io.readFileString(getEnv("FIXTURE_ROOT") + "/" + path)))
  var searched = now()
  var answers = []
  if (getEnv("MEASURE") === "yes") {
    var ops = new MiniAWikiOps({ wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: "ro" })
    queries.forEach(function(q) {
      var params = { source: "guide", domain: "billing", subject: q, instanceOf: q === "Record" ? "Artifact" : "Record" }
      answers.push(ops.execute(ops.spec("discovery.query", params)).answer)
    })
  }
  print("RESULT " + JSON.stringify({ nodes: nodes, edges: edges, hits: hits, bodies: bodies,
    ms: searched - start, answers: answers, typedMs: now() - searched }))
} finally {
  wm.close()
}
"""
    output = subprocess.check_output(["oaf", "-c", script], timeout=60, text=True,
                                     env=dict(os.environ, FIXTURE_ROOT=str(page.parent), MEASURE="yes" if measure else "no",
                                              MINIA_DISCOVERY_PROFILE=str(page.parent.parent / "profile.json")))
    return json.loads(next(line[7:] for line in output.splitlines() if line.startswith("RESULT ")))


def score(indexed):
    # External reader for fixed-corpus indexed recall. Require a full directed
    # proof in a returned body, independent of discovery responses.
    required = [["Bill is an alias of invoice", "invoice is a Artifact", "Artifact is a subtype of Record"],
                ["invoice is a Artifact", "Artifact is a subtype of Record"],
                ["Record is a Artifact"], ["Missing is a Record"]]
    found = [any(set(need) <= set(body.splitlines()) for body in bodies)
             for need, bodies in zip(required, indexed["bodies"])]
    supported = [bool(re.search(r"is a Record \[[a-f0-9, ]+\]", answer)) for answer in indexed["answers"]]
    assert found == supported == [True, True, False, False], indexed["answers"]
    assert indexed["answers"][2:] == ["unknown", "unknown"]
    print("Fixed corpus search+reader 4/4, typed 4/4. Search and read ms", indexed["ms"],
          "typed ms", indexed["typedMs"], "body bytes", sum(len(b.encode()) for bodies in indexed["bodies"] for b in bodies))


def reviewed(folder):
    lines = ["Bill is an alias of invoice", "invoice is a Artifact", "Artifact is a subtype of Record",
             "invoice requires account", "invoice requires code", "requires has maximum cardinality 1",
             "mapsTo has maximum cardinality 1", "Artifact is a Product", "A is a subtype of B",
             "B is a subtype of A", "foo is an alias of bar", "foo is an alias of baz",
             "invoice precedes review", "review on failure inspect", "review when valid"]
    path, page = manual(folder, {"text": "\n".join(lines)})
    original = page.read_bytes()
    prior = page.parent / "Overview.md"
    prior.write_text("# Overview\n\n[Guide](Guide.md)\n")
    before = index(page)
    assert "doc:Guide.md" in before["nodes"], before
    def member(subject, target):
        return ["query", dict(subject=subject, instanceOf=target, source="guide", domain="billing")]

    proof = member("Bill", "Record")
    view = ["query", {"view": "ontology", "limit": 50}]
    start, graph, alias, parent, reverse, missing, ambiguous, cycle, flow = invoke(
        path, ["start"], view, proof, member("invoice", "Record"), member("Record", "Artifact"),
        member("Missing", "Record"), member("foo", "Record"), member("A", "B"), ["query", {"workflow": "invoice"}])
    assert start["verified"] == 10 and not start["failures"], start
    assert [o["line"] for o in alias["evidence"]] == [1, 2, 3], alias
    assert [o["line"] for o in parent["evidence"]] == [2, 3]
    assert all(r["answer"] == "unknown" for r in (reverse, missing, ambiguous, cycle))
    assert [s["subject"] for s in flow["steps"]] == ["invoice", "review"]
    assert {o["line"] for o in flow["evidence"]} == {4, 5, 13, 14, 15}
    typed = {n["id"] for e in graph["edges"] for n in (e["subject"], e["object"]) if n["value"] == "Artifact"}
    assert len(typed) == 2, typed
    constraints = [e for e in graph["edges"] if e["predicate"] == "maxCardinality"]
    assert [e["state"] for e in constraints] == ["disputed", "documented"]
    assert all(e["object"]["value"] == 1 for e in constraints)
    assert sum(c.get("reason") == "hierarchy_cycle" for c in graph["claims"]) == 2
    published = page.parent / start["publication"]["path"]
    assert "requires has" not in published.read_text() and "requires maxCardinality" not in published.read_text()
    assert "foo aliasOf" not in published.read_text() and "A subClassOf" not in published.read_text()
    after = index(page, True)
    assert before["edges"] and prior.read_text() == "# Overview\n\n[Guide](Guide.md)\n"
    score(after)
    assert set(before["nodes"]) <= set(after["nodes"]) and set(before["edges"]) <= set(after["edges"])
    linked = {link["document"] for link in graph["links"]}
    assert linked == {"doc:Guide.md", "doc:" + published.name} <= set(after["nodes"]), linked
    assert page.read_bytes() == original
    exports = invoke(path, *[["export", {"view": "ontology", "format": fmt}]
                             for fmt in ("graph", "jsonld", "rdf", "turtle")])
    exported = exports[0]["data"]["edges"]
    assert len(exported) == 10 and sum(edge["to"] == 1 for edge in exported) == 1
    assert typed <= {edge[k] for edge in exported for k in ("from", "to")}
    if os.getenv("DISCOVERY_RDF_TEST"):
        import rdflib
        parsed = [set(rdflib.Graph().parse(data=json.dumps(r["data"]) if i == 0 else r["data"], format=f))
                  for i, (r, f) in enumerate(zip(exports[1:], ["json-ld", "nt", "turtle"]))]
        assert parsed[0] == parsed[1] == parsed[2]
        assert any(str(pred).endswith(":maxCardinality") and obj == rdflib.Literal(1) for _, pred, obj in parsed[0])
        print("Typed export equivalent triples", len(parsed[0]))
    print("Graph", len(before["nodes"]), "prior IDs retained,", len(after["nodes"]), "after indexing")
    assert all(o["id"] in alias["answer"] for o in alias["evidence"])
    with patch.dict(os.environ, MINIA_DISCOVERY_PROFILE=str(path)):
        with stdio(path.parent, "mcp-wiki-discovery") as rpc:
            tool, = rpc("tools/list")["tools"]
            assert "instanceOf" in tool["inputSchema"]["properties"]
            reply = rpc("tools/call", {"name": tool["name"], "arguments": proof[1]})
            assert "Bill is a Record" in json.dumps(reply), reply
        out = subprocess.check_output(["ojob", "utils/wikiOps.yaml", "operation=discovery.query",
                                       "wikiroot=" + str(page.parent), "params=" + json.dumps(proof[1])],
                                      text=True, timeout=30)
        assert "Bill is a Record" in out, out
    print("STDIO MCP and oJob proof lookup PASS")
    anchor = alias["claims"][2]
    correction = {"claim": anchor["id"], "value": "Different", "reviewer": "operator"}
    published.write_bytes(b"Human edit\r\n")
    edited, _, blocked, hist, _, restored = invoke(path, view, ["correct", correction], proof, ["history"],
                                                   ["review", dict(correction, decision="dismissed")], proof)
    assert not edited["links"] and blocked["answer"] == "unknown" and restored == alias
    assert any(e["reason"] == "human_correction" for e in hist["changes"])
    assert published.read_bytes() == b"Human edit\r\n"
    print("Alias, typed proof, ambiguity, constraints, cycles, workflow, corrections and edit PASS")


def shared(folder, server):
    path = setup(folder, server)
    policy = json.loads(path.read_text())
    source = policy["sources"][0]
    rule = source["allow"][0]
    source["allow"] = [dict(rule, targetSource="db")]
    target = dict(source, id="db", domain="technical", publicRelease=False, ownerRelease=True,
                  allow=[dict(rule, name="schema", predicate="type", lineage="ddl")])
    policy.update(audience="shared", publish=False, sources=[source, target])
    path.write_text(json.dumps(policy))
    path.chmod(0o600)
    (path.parent / "state").chmod(0o700)
    wiki = path.parent / "wiki"
    wiki.chmod(0o755)
    server.names = ["lookup", "schema"]
    server.rows["schema"] = [{"subject": "x19", "object": "privateType"}]
    view = ["query", {"view": "ontology"}]
    denied = {"ok": False, "error": "scope_denied"}
    start, graph, export = invoke(path, ["start"], view, ["export"], owner=True)
    assert start["verified"] == 2 and not start.get("publication") and export == denied, start
    assert "privateType" in str(graph) and not graph["links"]
    assert not any(b"privateType" in f.read_bytes() for f in wiki.rglob("*") if f.is_file())
    reads = [view, ["status"], ["history"], ["export"], ["preview"], ["query", {"evidence": graph["evidence"][0]["id"]}]]
    n = len(server.trace)
    assert invoke(path, *reads) == [denied] * len(reads)
    target["ownerRelease"] = False
    path.write_text(json.dumps(policy))
    assert invoke(path, *reads, owner=True) == [denied] * len(reads)
    assert len(server.trace) == n
    print("Mixed audiences inherit private scope on shared wiki, revocation PASS")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        reviewed(work)
    with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as gateway:
        threading.Thread(target=gateway.serve_forever, daemon=True).start()
        shared(work, gateway)
        gateway.shutdown()
