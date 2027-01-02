"""Combine wiki pages with completed Discovery runs, then validate the RDF export. Requires RDFLib."""
import json
import os
from pathlib import Path
import tempfile
import threading
from rdflib import Graph, Literal, Namespace, OWL, RDF, RDFS, URIRef
from rdflib.namespace import DCTERMS, PROV, SKOS
from wikiIntegrated import op
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup
from wikiStudioOntology import seed

PAGES = {
    "Accounts.md": "# Accounts\n\n## Accounts\n\n- **Customer**: A person or company that buys.\n- **Supplier**: A company that sells.\n",
    "Statements.md": "# Statements\nReceipt is a Document\nInvoice is a subtype of Document\nINV-1042 is a Invoice\n",
}


def exercise(folder, server):
    profile = setup(folder, server)
    seed(profile, server)
    root = folder/"wiki"
    for name, text in PAGES.items():
        (root/name).write_text(text)
    os.environ.update(MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root), wikiontology=True, runs=[])),
                      MINIA_DISCOVERY_PROFILE=str(profile))
    server.trace.clear()
    view = lambda name, **p: ["ontology.model", dict(p, view=name, limit=500)]
    # Billing.md disputes its own INV-1042 mapping. Matching types cannot silently override that split.
    _, refreshed, groups, initial = op(root, ["wiki.reindex"], ["ontology.reconcile"],
                                        ["ontology.query", dict(browse="identities")], view("instances"))
    group = next(g for g in groups["items"] if g["name"] == "INV-1042")
    assert not group["merged"] and not group["automatic"], group
    separate = [i for i in initial["items"] if i["label"] == "INV-1042"]
    assert sorted(i["sources"] for i in separate) == [["Billing.md"], ["Statements.md"], ["billing/handbook"]], separate

    # Reviewers can join the two pages. Only a compatible Discovery declaration may join them.
    decision = dict(id=group["id"], snapshot=groups["snapshot"], decision="merge", author="Tester", note="Same invoice")
    saved, summary, classes, instances, relations, taxonomy, axioms, issues, export, model = op(
        root, ["ontology.curate", decision], ["ontology.model"], view("classes"), view("instances"), view("relations"),
        view("taxonomy"), view("axioms"), view("issues"), ["ontology.export"], ["ontology.export", dict(format="json")])
    assert saved["ok"], saved
    assert refreshed["ok"] and summary["ok"] and export["ok"], (refreshed, summary, export)

    # Every completed run joins the pages without a saved selection and without contacting a source.
    assert summary["runs"] == ["orders"] and not server.trace, (summary, server.trace)
    assert summary["quality"]["crossOrigin"] >= 3, summary["quality"]
    labels = {c["label"].lower(): c for c in classes["items"]}
    assert set(labels["invoice"]["origins"]) == {"wiki", "discovery"}, labels["invoice"]
    assert {"billing/handbook", "Statements.md"} <= set(labels["invoice"]["sources"]), labels["invoice"]
    edges = {(t["subject"]["label"].lower(), t["object"]["label"].lower()) for t in taxonomy["items"]}
    assert {("invoice", "document"), ("invoice", "receivable"), ("receivable", "businessrecord")} <= edges, edges
    assert ("draft", "invalid") not in edges or ("invalid", "draft") not in edges, edges

    # Equal names join only when their classes agree. A screen is not an account.
    named = [i for i in instances["items"] if i["label"] == "INV-1042"]
    assert len(named) == 1 and set(named[0]["origins"]) == {"wiki", "discovery"}, named
    customers = [i for i in instances["items"] if i["label"] == "Customer"]
    kinds = [{c["label"].lower() for c in i["classes"]} for i in customers]
    assert {"account"} in kinds and {"screen"} in kinds, customers
    assert not any({"account", "screen"} <= k for k in kinds), customers
    assert any(r["predicate"] == "requires" and r["subject"]["label"] == "INV-1042" for r in relations["items"])
    assert any(a["kind"] == "notMapsTo" for a in axioms["items"]) and issues["items"], (axioms, issues)

    # The export is valid RDF. Observed regularities and proposed parents stay out of OWL.
    graph = Graph().parse(data=export["data"], format="turtle")
    assert (None, RDF.type, OWL.Ontology) in graph
    assert len(set(graph.subjects(RDF.type, OWL.Class))) == len(classes["items"])
    assert len(set(graph.subjects(RDF.type, OWL.NamedIndividual))) == len(instances["items"])
    declared = {(URIRef(t["subject"]["id"]), URIRef(t["object"]["id"])) for t in taxonomy["items"] if t["status"] not in ("derived", "candidate")}
    assert set(graph.subject_objects(RDFS.subClassOf)) == declared
    assert (None, SKOS.definition, None) in graph
    assert "CANARY" not in export["data"]

    # Each link carries its own evidence. A shared endpoint can have unrelated sources.
    mam = Namespace("urn:mini-a:wiki:vocabulary:")
    statements = set(graph.subjects(RDF.type, RDF.Statement))
    assert len(statements) == len(relations["items"]) + len(taxonomy["items"])
    assert model["snapshot"] == export["snapshot"]
    assert any(r["predicate"] == "requires" and r["object"]["label"] == "PaymentTerms" for r in model["data"]["relations"])
    for link in model["data"]["relations"] + model["data"]["taxonomy"]:
        statement = URIRef("urn:mini-a:wiki:statement:" + link["id"])
        subject, obj = URIRef(link["subject"]["id"]), URIRef(link["object"]["id"])
        if link["predicate"] == "subClassOf":
            predicate = SKOS.broader if link["status"] in ("derived", "candidate") else RDFS.subClassOf
        else:
            predicate = SKOS.closeMatch if link["predicate"] == "correspondsTo" else mam[link["predicate"]]
        assert statement in statements and graph.value(statement, RDF.subject) == subject
        assert graph.value(statement, RDF.predicate) == predicate and graph.value(statement, RDF.object) == obj
        assert graph.value(statement, mam.status) == Literal(link["status"])
        assert ((subject, predicate, obj) in graph) == (link["status"] != "candidate" or predicate == SKOS.broader)
        claims = {Literal(ref["claim"]) for ref in link["refs"] if "claim" in ref}
        assert set(graph.objects(statement, mam.claim)) == claims
        pages = {graph.value(predicate=DCTERMS.identifier, object=Literal(ref["page"])) for ref in link["refs"] if "page" in ref}
        runs = {URIRef("urn:mini-a:discovery:run:" + run) for ref in link["refs"]
                for run in ref.get("runs", [ref["run"]] if "run" in ref else [])}
        assert set(graph.objects(statement, PROV.wasDerivedFrom)) == pages | runs, link
        if link["predicate"] == "requires" and link["object"]["label"] == "PaymentTerms":
            assert {graph.value(page, DCTERMS.identifier) for page in pages} == {Literal("Billing.md")}
            assert runs == {URIRef("urn:mini-a:discovery:run:orders")} and claims, link

    # Another RDF library writes the same graph in its own order and style. It imports into an empty wiki unchanged.
    other = folder/"other"
    other.mkdir()
    (other/"Empty.md").write_text("# Empty\nNothing here.\n")
    text = dict(scope="model", content=graph.serialize(format="turtle"))
    settings = os.environ["MINIA_WIKI_INTEGRATION"]
    os.environ["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(root=str(other), wikiontology=True, runs=[]))
    os.environ.pop("MINIA_DISCOVERY_PROFILE")
    _, _, preview = op(other, ["wiki.reindex"], ["ontology.reconcile"], ["ontology.importPreview", text])
    assert preview["ok"] and not preview["issues"] and not preview["effect"]["joinedTotal"], preview
    saved, copied = op(other, ["ontology.importApply", dict(text, token=preview["token"], author="Tester", note="Copy")],
                       ["ontology.export", dict(format="json")])
    assert saved["ok"], saved
    assert {i["id"] for i in copied["data"]["instances"]} == {i["id"] for i in model["data"]["instances"]}
    links = lambda data: {(r["subject"]["id"], r["predicate"], r["object"]["id"], r["status"] == "candidate") for r in data["relations"]
                          if "document" not in (r["subject"]["kind"], r["object"]["kind"]) and r["status"] != "derived"}
    ends = {i["id"] for i in model["data"]["instances"]}
    assert {r for r in links(copied["data"]) if {r[0], r[2]} <= ends} == {r for r in links(model["data"]) if {r[0], r[2]} <= ends}
    os.environ["MINIA_WIKI_INTEGRATION"] = settings
    os.environ["MINIA_DISCOVERY_PROFILE"] = str(profile)

    # Revoking the profile removes the Discovery statements and keeps the pages.
    os.environ.pop("MINIA_DISCOVERY_PROFILE")
    alone, = op(root, ["ontology.model"])
    assert alone["ok"] and not alone["runs"] and not alone["quality"]["crossOrigin"], alone
    print("Runs, pages, compatible identities, revocation and RDF export passed ·", len(graph), "triples")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            exercise(Path(work).resolve(), server)
        finally:
            server.shutdown()
