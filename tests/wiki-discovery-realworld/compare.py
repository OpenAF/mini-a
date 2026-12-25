"""Compare two to four captured runs on the same trials and query targets."""
import gzip
import json
from pathlib import Path
import sys

here = Path(__file__).resolve().parent


def summarize(directory, normalize=False):
    data = json.loads((directory / "results.json").read_text())
    entries = json.loads(gzip.decompress((directory / "captures.json.gz").read_bytes()))
    trials = {name: row for name, row in data["trials"].items()
              if name.startswith(("db-", "trio-", "kube-"))}
    if len(trials) != 14 or not all(t.get("ok") for t in trials.values()):
        raise ValueError("Incomplete trial cohort")
    totals = {key: round(sum(t[key] for t in trials.values()), 8)
              for key in ["turns", "input", "output", "usd", "seconds", "writes", "verified"]}
    totals["toolCalls"] = sum(len(t["tools"]) for t in trials.values())

    # Restrict the catalog oracle to the four-table role in trial.py.
    grant = {"department", "employee", "employeedepartmenthistory", "employeepayhistory"}
    truth = [line.split("|") for line in entries["adventure.truth"].splitlines()]
    expected = {"table": set(), "column": set(), "fk": set()}
    for kind, schema, subject, obj in truth:
        if schema != "humanresources":
            continue
        if kind == "table" and subject in grant or kind == "column" and obj in grant:
            expected[kind].add((subject, obj))
        if kind == "fk" and subject in grant and obj in {schema + "." + t for t in grant}:
            expected[kind].add((subject, obj.split(".", 1)[1]))
    from score import score
    catalog = {}
    predicates = {"type": "table", "isType": "table", "columnOf": "column", "references": "fk"}
    # The first capture used isTable. Keep the archived two-run report reproducible.
    if normalize:
        predicates["isTable"]="table"
    for name in sorted(trials):
        if not name.startswith("db-"):
            continue
        claims = json.loads(entries[name + "/trace.json"])["events"][-1]["view"]["claims"]
        row = {}
        for kind, reference in expected.items():
            items = {(c["subjectLabel"], c["objectLabel"]) for c in claims
                     if predicates.get(c["predicate"]) == kind}
            row[kind] = score(items, reference)
        row["other"] = sum(c["predicate"] not in predicates for c in claims)
        catalog[name] = row

    tiers = {}
    for label, row in data["tiers"].items():
        tiers[label] = dict(row["hits5"], rawGraph=row.get("rawGraphHits5", row["hits5"]["graph"]),
                            unified=row["unifiedHits"], citations=row["citationExact"],
                            pending=row["ontology"][0].get("pending"),
                            browseOk=sum(isinstance(r, dict) and r.get("ok") is True
                                         for r in row["ontology"][1:]))
    return dict(trials=sorted(trials), usage=totals, catalogCandidates=catalog, tiers=tiers,
                earthdata=data["earthdata"], joins=data["joins"],
                mountBrowseOk=sum(v is True for m in data["mounts"].values() for v in m["browse"]))


def with_prose(directory, first, previous):
    current = summarize(directory, True)
    for old in [first, previous]:
        if old["trials"] != current["trials"] or old["tiers"].keys() != current["tiers"].keys():
            raise ValueError("Unpaired runs")
    data = json.loads((directory / "results.json").read_text())
    reference = {tuple(row) for row in json.loads((here / "probes.json").read_text())}
    prose = {}
    for name, result in data["declarations"].items():
        rows = result["candidates"]
        facts = {(r["page"], r["subject"], r["predicate"], r["object"]) for r in rows}
        prose[name] = dict(candidates=len(facts), pages=len({r[0] for r in facts}),
                           eligible=result["eligible"], documented=result["rows"])
        if name == "tier1495":
            review_file=directory/"review.json"
            if review_file.exists():
                judgments={tuple(v["fact"]):v["judgment"] for v in json.loads(review_file.read_text())}
                if facts!=set(judgments):
                    raise ValueError("Review does not match this capture")
                supported=sum(v=="supported" for v in judgments.values())
                prose[name]["supported"]=supported
                prose[name]["reviewPrecision"]=supported/len(facts) if facts else None
            prose[name]["probeHits"] = len(facts & reference)
            prose[name]["probeCount"] = len(reference)
            prose[name]["missed"] = sorted(reference - facts)
    current["prose"] = prose
    return current


def model_outcomes(directory):
    """Distinguish successful reads from a successful model interpretation."""
    entries = json.loads(gzip.decompress((directory / "captures.json.gz").read_bytes()))
    outcomes = {}
    for key, raw in sorted(entries.items()):
        if key.count("/") != 1 or not key.endswith("/trace.json"):
            continue
        events = json.loads(raw)["events"]
        run = next((e["run"] for e in events if "run" in e), {})
        outcomes[key.split("/")[0]] = dict(status=run.get("status"), reason=run.get("incompleteReason"),
                                          tools=[call["name"] for call in run.get("exploration", {}).get("calls", [])])
    return outcomes


if __name__ == "__main__":
    import os
    os.environ.setdefault("R", str(here))
    first = summarize(here, len(sys.argv)>1)
    previous = summarize(here / "rerun", len(sys.argv)>1)
    if len(sys.argv) == 1:
        print(json.dumps({"initial": first, "rerun": previous}, indent=2))
        sys.exit(0)
    if len(sys.argv) > 3 or len(sys.argv) == 3 and sys.argv[2] != "--four":
        raise SystemExit("usage: compare.py [directory [--four]]")
    cohorts = {"initial": first, "rerun": previous}
    if len(sys.argv) == 3:
        cohorts["proseAndRelations"] = with_prose(here / "prose-relations", first, previous)
        cohorts["coverage"] = with_prose(Path(sys.argv[1]), first, previous)
    else:
        cohorts["proseAndRelations"] = with_prose(Path(sys.argv[1]), first, previous)
    # No model-outcome fields in the historical comparisons.
    if len(cohorts) == 4:
        directories = [here, here / "rerun", here / "prose-relations", Path(sys.argv[1])]
        for cohort, directory in zip(cohorts.values(), directories):
            cohort["modelOutcomes"] = model_outcomes(directory)
    for cohort in cohorts.values():
        scores = list(cohort["catalogCandidates"].values())
        cohort["pairedDatabaseTotals"] = {
            k: {field: sum(row[k][field] for row in scores)
                for field in ("correct", "returned", "expected")}
            for k in ("table", "column", "fk")}
        if len(cohorts) == 4:
            local = [row["fk"] for name, row in cohort["catalogCandidates"].items() if name.startswith("db-local-")]
            cohort["ollamaFK"] = {field: sum(row[field] for row in local)
                                  for field in ("correct", "returned", "expected")}
    print(json.dumps(cohorts, indent=2))
