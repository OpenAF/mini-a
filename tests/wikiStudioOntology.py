"""Seed disposable, approved documents and synthetic MCP responses, then exercise Studio."""
import hashlib
import json
import subprocess
from pathlib import Path
from wikiDiscovery import invoke


def seed(profile, server):
    policy = json.loads(profile.read_text())
    gateway = policy["sources"][0]
    rule = gateway["allow"][0]
    text = """# Order processing
Invoice is a subtype of Document
Invoice is a subtype of Receivable
Document is a subtype of BusinessRecord
Receivable is a subtype of BusinessRecord
CreditNote is a subtype of Document
PurchaseOrder is a subtype of Document
InvoiceLine is a subtype of LineItem
INV-1042 is a Invoice
INV-1043 is a Invoice
Bill is an alias of INV-1042
INV-1042 requires Customer
INV-1042 requires PaymentTerms
requires has maximum cardinality 1
INV-1042 precedes Settlement
INV-1042 maps to InvoiceHeader
INV-1042 does not map to InvoiceHeader
Draft is a subtype of Invalid
Invalid is a subtype of Draft
Customer is a Account
PaymentTerms is a Policy
INV-1043 does not map to Archive
"""
    manual = profile.parent/"wiki"/"Billing.md"
    manual.write_text(text)
    doc = dict(id="handbook", domain="billing", publicRelease=True, inventory=True,
               document=dict(path=str(manual), sha256=hashlib.sha256(manual.read_bytes()).hexdigest(),
                             lines=list(range(2, len(text.splitlines())+1)), lineage="operations", reviewer="editor"))
    app = dict(gateway, id="orders", allow=[
        dict(rule, name="catalog", predicate="type", lineage="registry"),
        dict(rule, name="fields", predicate="fieldOf", lineage="forms"),
        dict(rule, name="suggestions", predicate="fieldOf", lineage="sample", support="candidate"),
        dict(rule, name="mapping", predicate="mapsTo", lineage="contract", targetSource="ledger"),
        dict(rule, name="hint", predicate="references", lineage="sample", support="candidate"),
        dict(rule, name="legacy", predicate="uses", lineage="registry")])
    db = dict(gateway, id="ledger", domain="storage", allow=[dict(rule, name="tables", predicate="type", lineage="schema")])
    policy.update(sources=[doc, app, db], calls=8, seconds=60)
    profile.write_text(json.dumps(policy))
    server.rows = {
        "catalog": [dict(subject="Invoice", object="Screen"), dict(subject="Customer", object="Screen")],
        # A non-database hierarchy including ambiguity, a cycle and a long field name.
        "fields": [dict(subject="Customer-notification_preferences_delivery_window", object="Customer"),
                   dict(subject="Customer-shared", object="Customer"), dict(subject="Customer-shared", object="Profile"),
                   dict(subject="LoopA", object="LoopB"), dict(subject="LoopB", object="LoopA")],
        "suggestions": [dict(subject="Customer-tentative", object="Customer")],
        "tables": [dict(subject="Invoice", object="Table"), dict(subject="Customers", object="Table")],
        "mapping": [dict(subject="Invoice", object="Invoice")],
        "hint": [dict(subject="Invoice", object="Payment")],
        "legacy": [dict(subject="Invoice", object="OldReader")]}
    server.names = list(server.rows)
    args = dict(runId="orders")
    first, = invoke(profile, ["start", args])
    assert first.get("verified", 0) > 5 and not first["failures"], first
    server.rows["legacy"] = []
    query = dict(args, view="ontology", browse="index")
    refreshed, result, partial, denied = invoke(profile, ["refresh", args], ["query", query],
        ["query", dict(query, limit=2)], ["query", dict(args, browse="index")])
    assert refreshed["status"] == "completed" and not refreshed["failures"], refreshed
    assert result["ok"] and not result["more"] and partial["more"] and partial["edges"] == result["edges"][:2], result
    assert not denied["ok"]
    assert {e["state"] for e in result["edges"]} >= {"withdrawn", "candidate", "documented", "disputed", "rejected"}
    def find(predicate):
        return next(e for e in result["edges"] if e["predicate"] == predicate)
    requests = [["query", dict(query, browse="detail", id=find(p)["claim"])] for p in ["uses", "maxCardinality", "notMapsTo"]]
    old, cap, clash = invoke(profile, *requests)
    assert old["evidence"] and old["changes"][-1]["state"] == "withdrawn", old
    assert len(cap["claim"]["counterclaims"]) == 2 and len(clash["evidence"]) == 2
    alignment = next(e for e in result["edges"] if e["predicate"] == "mapsTo" and e["subject"]["source"] == "orders")
    assert alignment["subject"]["value"] == alignment["object"]["value"]
    assert alignment["subject"]["id"] != alignment["object"]["id"]
    assert all(r["snapshot"] == result["snapshot"] for r in (old, cap, clash, partial))
    invalid, missing, legacy = invoke(profile, ["query", dict(query, limit=501)],
        ["query", dict(query, browse="detail", id="a"*64)], ["query", dict(args, view="ontology")])
    assert not invalid["ok"] and not missing["ok"]
    assert legacy["ok"] and "claims" in legacy and "snapshot" not in legacy
    print("Typed index, pagination, constraints, disputed and withdrawn evidence passed")
    server.trace.clear()
    return manual


def browser(base, env, server, manual):
    before = {p: p.read_bytes() for p in manual.parent.rglob("*.md")}
    proc = subprocess.Popen(["node", str(base/"tests/wikiStudioOntology.js")], env=env,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        for line in proc.stdout:
            print(line.rstrip(), flush=True)
            if line.strip() == "REVOKE":
                assert before == {p: p.read_bytes() for p in manual.parent.rglob("*.md")}
                manual.write_text("New revision")
                proc.stdin.write("ok\n")
                proc.stdin.flush()
        assert proc.wait(timeout=10) == 0
    finally:
        if proc.poll() is None:
            proc.kill()
    assert not server.trace, "Ontology reads contacted the gateway"
    print("Protected pages unchanged and zero MCP requests during exploration")
