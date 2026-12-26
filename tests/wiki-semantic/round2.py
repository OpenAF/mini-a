"""Offline measurements for d114045 and its successor. No model or network access."""
import argparse
import ast
from collections import Counter
import contextlib
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import tempfile

from check import HERE, LABELS, canonical, check, score

sys.path.insert(0, str(HERE.parent))
import wikiRfcMetrics


def checkpoint(folder):
    return json.loads(next((folder / "state").glob("*.store/*.json")).read_text())


def challenge(folder):
    """Score the entire non-topic output, including unexpected tuples."""
    cases = json.loads((HERE / "challenge.json").read_text())
    for name in cases:
        page = name + ".md"
        assert (folder / "wiki" / page).read_bytes() == (HERE / "challenge" / page).read_bytes()
    predictions = {canonical(Path(r["page"]).stem, r.get("subjectLabel", r["subject"]),
                             r["predicate"], r.get("objectLabel", r["object"]))
                   for r in checkpoint(folder)["observations"]
                   if r["predicate"] not in ("mentions", "covers", "describes")}
    truth, controls = ({canonical(p, *t) for p in cases for t in cases[p][kind]}
                       for kind in ("positive", "negative"))
    assert not truth & controls
    return dict(allFacts=score(predictions, truth), controls=len(controls),
                negativeHits=len(controls & predictions), missing=sorted(truth - predictions),
                unexpected=sorted(predictions - truth))


def rfc(folder, receipt=None):
    """Run the original scorer, including its traversal and hash assertions."""
    output = io.StringIO()
    with contextlib.redirect_stdout(output), tempfile.TemporaryDirectory() as temp:
        original = None
        if receipt:
            original = Path(temp) / "first-generation.json"
            original.write_text(json.dumps(receipt))
        wikiRfcMetrics.audit(folder / "wiki", checkpoint(folder), scan_receipt=original)
    result = {}
    for line in output.getvalue().splitlines():
        for key in ("combined", "Normative sample", "Stratified sample", "Rule citations"):
            if line.startswith(key + " "):
                result[key] = ast.literal_eval(line[len(key):])
    found, total = map(int, re.search(r"Passage-specific recall (\d+) / (\d+)", output.getvalue()).groups())
    result["freeForm"] = dict(found=found, total=total)
    return result


def additions(root, suffix):
    """Match new statement citations exactly, independently of IDs and confidence."""
    def rows(prefix):
        folder = root / (prefix + "-" + suffix)
        return Counter((suffix, row["page"], row["subjectLabel"], row["predicate"], row["objectLabel"],
                        span["charStart"], span["charEnd"], span["textHash"])
                       for row in checkpoint(folder)["observations"] if (span := row.get("statementSpan")))

    before, after = rows("before"), rows("after")
    if before - after:
        raise ValueError(f"Lost statement citations for {suffix}")
    return after - before


def reviewed(folder, audit):
    """Only reuse adjudications if both endpoints and the exact evidence match."""
    facts = []
    for row in checkpoint(folder)["observations"]:
        if row["method"] == "exploration":
            span = row.get("statementSpan", row["passage"])
            facts.append((row["page"], row["subjectLabel"], row["predicate"], row["objectLabel"],
                          span["charStart"], span["charEnd"], span["textHash"]))
    if Counter(facts) != Counter(tuple(entry[1:]) for entry in audit):
        raise ValueError(f"Fresh adjudication required for {folder.name}")
    return dict(Counter(entry[0] for entry in audit))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("--models", action="store_true")
    parser.add_argument("--review", action="store_true")
    args = parser.parse_args()
    root = args.inputs
    for name, digest in json.loads((HERE / "sha256.json").read_text()).items():
        assert hashlib.sha256((root / name).read_bytes()).hexdigest() == digest, name
    results = {}
    if args.review:
        audit = json.loads((HERE / "round2-review.json").read_text())
        observed = sum((additions(root, c) for c in ("snapshot", "kube", "python", "pet", "air", "blind")), Counter())
        if observed != Counter(tuple(entry) for entry in audit["statementAdditions"]):
            raise ValueError("New statement citations require fresh adjudication")
        results["reviewedAdditions"] = dict(Counter(entry[0] for entry in audit["statementAdditions"]))
    for prefix in ("before", "after"):
        for corpus in [*LABELS, "blind"]:
            name = prefix + "-" + ("snapshot" if corpus == "rfc" else corpus)
            folder = root / name
            result = results[name] = check(folder, corpus, root)
            if corpus == "rfc":
                result["frozen"] = rfc(folder)
            if corpus == "air" and prefix == "after":
                receipt = next(json.loads(line[7:])["receipt"] for line in (folder / "log").read_text().splitlines()
                               if line.startswith("RESULT "))
                result["fields"] = receipt["fieldCoverage"]
        results[prefix + "-challenge"] = challenge(root / "additional" / (prefix + "-blind"))
    if args.models:
        for name in ("old-main", "old-lc", "prior-main", "prior-lc", "check-main", "check-lc", "full-main", "full-lc"):
            result = results[name] = check(root / name, "rfc", root)
            if name.startswith("full-"):
                # Reopened status can repeat a generation. Validate actual reservations
                # independently of reported provider usage, which can be absent on timeout.
                receipts = {r["generation"]: r for line in (root / name / "log").read_text().splitlines()
                            if line.startswith("RESULT ") for r in [json.loads(line[7:])["receipt"]]}
                generations = result["generations"] = []
                examined = 0
                for receipt in receipts.values():
                    count = receipt["passageCoverage"]["modelExamined"]
                    reserved = receipt["budget"]["childTokens"]
                    calls = receipt["modelCalls"]
                    assert calls <= 54 and reserved == calls * (16384 + 2048) <= 1048576
                    assert examined <= count
                    requests = receipt["traffic"]["requests"]
                    assert requests <= calls
                    generations.append(dict(calls=calls, requests=requests, reserved=reserved, reviewed=count - examined,
                                            stop=receipt.get("incompleteReason", receipt["reason"])))
                    examined = count
                result["requests"] = sum(r["requests"] for r in generations)
                state = checkpoint(root / name)
                if state["status"] != "completed" or receipt["generation"] != state["started"]:
                    raise ValueError("Incomplete checkpoint or stale receipt")
                result["pending"] = receipt["exploration"]["sampleCoverage"]["remaining"]
                scan = state["exploration"]
                seen = {scan["samples"][i]["passage"]["passageId"] for i in scan["seen"]}
                assert len(seen) == len(scan["seen"]) == result["coverage"]["modelExamined"]
                assert result["pending"] + len(seen) == result["coverage"]["total"]
                result["frozen"] = rfc(root / name, next(iter(receipts.values())))
            if args.review and name.startswith(("check-", "full-")):
                result["reviewed"] = reviewed(root / name, audit[name])
        for prefix in ("prior", "check"):
            roles = [results[prefix + "-" + role] for role in ("main", "lc")]
            if (any(r["models"]["calls"] != 3 or len(r["promptHashes"]) != 3 for r in roles) or
                    roles[0]["promptHashes"] != roles[1]["promptHashes"]):
                raise ValueError("Unmatched requests")
        if args.review:
            # One directed relationship can be discovered by multiple roles or modes.
            facts = {tuple(entry[1:5]) for group, rows in audit.items() if group != "statementAdditions"
                     for entry in rows if entry[0] == "new"}
            results["distinctReviewedNew"] = len(facts)
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
