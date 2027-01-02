"""Offline five-corpus scoring. Only the scorer reads labels. Run after inference."""
import argparse
import csv
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

HERE = Path(__file__).parent
HELDOUT = json.loads((HERE / "heldout.json").read_text())
LABELS = json.loads((HERE / "labels.json").read_text())
ALIASES = {"isA": "type", "instanceOf": "type", "subclassOf": "subClassOf",
           "createdBy": "creates", "managedBy": "manages", "usedBy": "uses"}


def canonical(page, subject, predicate, obj):
    """Only explicit equivalences and inverses. No fuzzy overlap or missing endpoints."""
    if predicate in ("createdBy", "managedBy", "usedBy"):
        subject, obj = obj, subject
    if page.startswith(("countries", "regions")):
        subject = subject.split(".md ")[-1]
    return (page, subject, ALIASES.get(predicate, predicate), obj)


def structured(root, corpus):
    """Compute complete field-level oracles independently from the upstream CSV/JSON."""
    expected = set()
    if corpus == "air":
        for name in ("countries", "regions"):
            with (root / "air" / (name + ".csv")).open(encoding="utf-8-sig", newline="") as fp:
                for i, record in enumerate(csv.DictReader(fp)):
                    for field, p in (("name", "hasName"), ("code", "hasCode"), ("iso_country", "hasIsoCountry")):
                        if record.get(field):
                            page = name if i < 2000 else name + "-2"
                            expected.add((page, "id=" + record["id"], p, record[field]))
    if corpus == "pet":
        api = json.loads((root / "pet/petstore.json").read_text())
        for path, methods in api["paths"].items():
            for method, operation in methods.items():
                if not isinstance(operation, dict) or "operationId" not in operation:
                    continue
                op = method.upper() + " " + path
                expected.add(("petstore", operation["operationId"], "implementsOperation", op))
                expected.add(("petstore", op, "hasPath", path))
                for status in operation["responses"]:
                    expected.add(("petstore", op, "hasResponse", status))
                for status, body in [("", operation.get("requestBody", {})), *operation["responses"].items()]:
                    for media in body.get("content", {}).values():
                        schema = media["schema"]
                        target = schema.get("items", schema).get("$ref")
                        if target:
                            expected.add(("petstore", op + (" " + status if status else ""),
                                          "responseSchema" if status else "requestSchema", target.split("/")[-1]))
        for source, schema in api["components"]["schemas"].items():
            for field in schema.get("properties", {}).values():
                ref = field.get("items", field).get("$ref")
                if ref:
                    expected.add(("petstore", source, "referencesSchema", ref.split("/")[-1]))
    return expected


def score(actual, expected):
    tp = len(actual & expected)
    return dict(tp=tp, fp=len(actual - expected), fn=len(expected - actual),
                precision=tp / len(actual) if actual else None, recall=tp / len(expected))


def check(folder, corpus, inputs, review=False):
    state = json.loads(next((folder / "state").glob("*.store/*.json")).read_text())
    rows = state["observations"]
    if corpus == "blind":
        expected = {canonical(page, *row) for page, cases in HELDOUT.items() for row in cases["positive"]}
        negative = {canonical(page, *row) for page, cases in HELDOUT.items() for row in cases["negative"]}
    else:
        expected = {canonical(*row) for row in LABELS[corpus]}
        negative = {(page, obj, p, left) for page, left, p, obj in expected}
    assert not expected & negative
    actual = set()
    docs = {}
    endpoints = set()
    triples = set()
    for r in rows:
        page = r["page"]
        triple = (r["subject"], r["predicate"], r["object"])
        endpoints.update(triple[::2])
        triples.add(triple)
        actual.add(canonical(Path(page).stem, r.get("subjectLabel", triple[0]), triple[1], r.get("objectLabel", triple[2])))
        if page not in docs:
            docs[page] = (folder / "wiki" / page).read_bytes().decode().encode("utf-16-le")
        for span in (r["passage"], r.get("witness", {}).get("passage"), r.get("rule"), r.get("statementSpan"), r.get("rule", {}).get("warning")):
            if span:
                raw = docs[page][2 * span["charStart"]:2 * span["charEnd"]].decode("utf-16-le")
                assert hashlib.sha1(raw.encode()).hexdigest() == span["textHash"], (page, span)
    log = (folder / "log").read_text()
    receipts = {r["receipt"]["generation"]: r for line in log.splitlines() if line.startswith("RESULT ")
                for r in [json.loads(line[7:])]}
    last = list(receipts.values())[-1]["receipt"]
    out = dict(entities=len(endpoints), relationships=len(triples), observations=len(rows),
               candidates=last["counts"].get("candidate", 0), coverage=last.get("passageCoverage"),
               probe=score(actual & (expected | negative), expected), controls=len(negative),
               missing=sorted(expected - actual), status=last["reason"], failures=last["failures"])
    if corpus == "blind":
        # Score every predicted semantic fact in these exhaustively labelled documents.
        facts = {t for t in actual if t[2] not in ("mentions", "covers", "describes")}
        out["allFacts"] = score(facts, expected)
        out["domains"] = {p: score({t for t in facts if t[0] == p}, {t for t in expected if t[0] == p})
                          for p in HELDOUT}
    oracle = structured(inputs, corpus)
    if oracle:
        predicates = {x[2] for x in oracle}
        out["registry"] = score({x for x in actual if x[2] in predicates}, oracle)
    out["peakMiB"] = round(max(map(int, re.findall(r"(\d+) +maximum resident set size", log)), default=0) / 2**20, 1) or None
    out["wallSeconds"] = round(sum(map(float, re.findall(r"([0-9.]+) real ", log))), 2) or None
    if state.get("exploration"):
        # A reopened status may repeat a generation. Never charge the same receipt twice.
        turns = [r["receipt"] for r in receipts.values()]
        claims = [t["exploration"].get("claims", {}) for t in turns]
        out["promptHashes"] = re.findall(r"^HASH ([0-9a-f]{64})$", log, re.M)[:3]
        out["models"] = dict(calls=sum(t["modelCalls"] for t in turns),
                             rejected=dict(sum((Counter(c.get("reasons", {})) for c in claims), Counter())),
                             errors=dict(Counter(r["error"] for t in turns for r in t["rounds"] if not r["ok"])),
                             **{k: sum(t["budget"].get(k, 0) for t in turns) for k in ("inputTokens", "outputTokens")},
                             **{k: sum(c.get(k, 0) for c in claims) for k in ("proposed", "accepted", "confirmations", "additionalEvidence", "novel") if any(k in c for c in claims)})
    if review:
        # Apply the recorded post-run audit only to its exact observed tuples and source spans.
        audit = json.loads((HERE / "review.json").read_text())
        recorded = Counter(tuple(entry[1:]) for entry in audit)
        verified = Counter()
        for row in rows:
            if row["method"] != "exploration":
                continue
            span = row.get("statementSpan", row["passage"])
            verified[(row["page"], row["subjectLabel"], row["predicate"], row["objectLabel"],
                      span["charStart"], span["charEnd"], span["textHash"])] += 1
        if verified != recorded:
            raise ValueError("Different predictions require a fresh review")
        out["audit"] = dict(Counter(entry[0] for entry in audit))
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("corpus", choices=[*LABELS, "blind"])
    parser.add_argument("folder", type=Path)
    parser.add_argument("--review", action="store_true", help="Verify the archived LC audit against its checkpoint")
    args = parser.parse_args()
    print(json.dumps(check(args.folder, args.corpus, args.inputs, args.review), indent=2))
