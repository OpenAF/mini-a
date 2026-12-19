"""Independent, offline round trip for all six formats. Requires test-only RDFLib."""
import json
import re
import subprocess
import tempfile
from pathlib import Path
from rdflib import Graph, Literal, URIRef
from wikiDiscovery import invoke
from wikiDiscoveryAcquisition import manual
from wikiDiscoveryMaintenance import environment

NS = "urn:mini-a:discovery:"
FORMATS = ["json", "graph", "markdown", "jsonld", "rdf", "turtle"]
REQUESTS = [["export", dict(format=f, view="ontology")] for f in FORMATS]


def verify(exports):
    assert [r["format"] for r in exports] == FORMATS
    data, graph, markdown, ld, rdf, turtle = [r["data"] for r in exports]
    assert ld["@context"] == {} and "CANARY" not in json.dumps(exports)
    assert graph["evidence"] == data["evidence"]
    parsed = [set(Graph().parse(data=body, format=fmt)) for body, fmt in
              [(json.dumps(ld), "json-ld"), (rdf, "nt"), (turtle, "turtle")]]
    assert parsed[0] == parsed[1] == parsed[2]
    expected = set()

    def add(subject, predicate, obj):
        expected.add((URIRef(subject), URIRef(NS+predicate), Literal(obj) if isinstance(obj, int) else URIRef(obj)))

    claims = {NS+"claim:"+c["id"]: c for c in data["claims"]}
    assert len(claims) == len(graph["edges"]) == len(re.findall(r"^- billing / ", markdown, re.M))
    for edge in graph["edges"]:
        key = edge["id"]
        c = claims[key]
        scope = "billing:guide:"
        subject = NS+("predicate:" if c["predicate"] == "maxCardinality" else "")+scope+c["subject"]
        target = int(c["object"]) if c["predicate"] == "maxCardinality" else NS+scope+c["object"]
        assert edge["from"] == subject and edge["to"] == target
        assert edge["evidence"] == c["evidence"] and c["state"] == "documented"
        assert edge["predicate"] == NS+"predicate:"+c["predicate"]
        assert f'{c["subject"]} {c["predicate"]} {c["object"]} [{", ".join(c["evidence"])}]' in markdown
        add(subject, "predicate:"+c["predicate"], target)
        for k, v in (("subject", subject), ("predicate", edge["predicate"]), ("object", target), ("observed", c["observed"])):
            add(key, k, v)
        for citation in c["evidence"]:
            add(key, "evidence", NS+"observation:"+citation)
    for o in data["evidence"]:
        key = NS+"observation:"+o["id"]
        add(key, "source", NS+"source:billing:guide")
        add(key, "tool", NS+"tool:billing:guide:document")
        add(key, "lineage", NS+"lineage:guide")
        add(key, "observed", o["observed"])
        add(key, "line", o["line"])
        add(key, "revision", NS+"revision:"+o["revision"])
        assert f'{o["id"]} billing/guide/document guide {o["observed"]} line {o["line"]} revision {o["revision"]}' in markdown
    assert parsed[0] == expected, parsed[0] ^ expected
    return len(claims), len(expected)


def exercise(folder):
    record = dict(text='item maps to key\nmapsTo has maximum cardinality 1\nwrong maps to <CANARY>\n'
                       'unsafe maps to "CANARY"\nitem precedes review\nbad maps to x\nbad maps to y')
    profile, page = manual(folder, record)
    before = page.read_bytes()
    start, *exports = invoke(profile, ["start"], *REQUESTS)
    assert start["verified"] == 3 and verify(exports) == (3, 36)
    assert invoke(profile, *REQUESTS) == exports
    # The dedicated job emits a JSON envelope. Generic WikiOps prints a tree.
    cli = subprocess.check_output(["ojob", "utils/wikiDiscover.yaml", "discoveryoperation=export",
                                   'discoveryparams={"format":"jsonld","view":"ontology"}'],
                                  text=True, timeout=30, env=environment(profile))
    assert json.loads(cli) == exports[3]
    slon = subprocess.check_output(["ojob", "utils/wikiDiscover.yaml", "discoveryoperation=export",
                                    "discoveryparams=(format: turtle, view: ontology)"],
                                   text=True, timeout=30, env=environment(profile))
    assert json.loads(slon) == exports[5]
    tree = subprocess.check_output(["ojob", "utils/wikiOps.yaml", "wikiroot="+str(page.parent),
                                    "operation=discovery.export", 'params={"format":"turtle","view":"ontology"}'],
                                   text=True, timeout=30, env=environment(profile))
    assert NS+"predicate:mapsTo" in tree and "CANARY" not in tree
    assert all("bad mapsTo" not in str(r) for r in exports)
    claim = next(c for c in exports[0]["data"]["claims"] if c["predicate"] == "mapsTo")
    correction = dict(claim=claim["id"], reviewer="editor", value="replacement")
    denied, _, *corrected = invoke(profile, ["export", dict(source="unknown")], ["correct", correction], *REQUESTS)
    assert denied["error"] == "invalid_parameters" and verify(corrected) == (2, 24)
    assert all(claim["id"] not in str(r) and "replacement" not in str(r) for r in corrected)
    assert page.read_bytes() == before
    # Invalid archived identifiers must never reach an IRI, Markdown or JSON.
    checkpoint, = (Path(folder)/"state").glob("*.json")
    state = json.loads(checkpoint.read_text())
    for observation in state["observations"]:
        observation["tool"] = 'injected> <urn:invalid> "bad"'
    checkpoint.write_text(json.dumps(state))
    assert invoke(profile, *REQUESTS) == [dict(ok=False, error="invalid_export")]*6
    print("Six exports, 36 exact triples, 24 after correction, repeatability and hostile input PASS")


def measure():
    """Warm JSON export cost, including reauthorization. No serializer toggles."""
    with tempfile.TemporaryDirectory() as folder:
        path, _ = manual(folder, dict(text="\n".join(f"a{i} maps to b{i}" for i in range(100))))
        script = """
load("js/wiki/mini-a-wikiops.js")
var runner = new MiniAWikiOps({ wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: "rw" })
var start = runner.execute(runner.spec("discovery.start", {}), { confirm: true })
if (start.verified !== 100) throw new Error("Missing facts")
var spec = runner.spec("discovery.export", { view: "ontology", format: "json" })
var elapsed = []
for (var i = 0; i < 13; i++) {
  var before = now()
  var result = runner.execute(spec)
  if (result.data.claims.length !== 100 || result.data.evidence.length !== 100) throw new Error("Incomplete export")
  if (i > 0) elapsed.push(now() - before)
}
print("Export ms " + JSON.stringify(elapsed))
"""
        print(subprocess.check_output(["oaf", "-c", script], env=environment(path), text=True, timeout=60).strip())


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        exercise(folder)
    measure()
