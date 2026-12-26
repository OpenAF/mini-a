"""Re-score the public runs after inference. This program never calls a model."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from round2 import (HERE, LABELS, additions, canonical, challenge, check,
                    checkpoint, reviewed, rfc, score)


def transfer(folder):
    """Check all semantic predictions, including unexpected ones, on new inputs."""
    labels = json.loads((HERE / "transfer.json").read_text())
    for name in labels:
        page = name + ".md"
        assert (folder / "wiki" / page).read_bytes() == (HERE / "transfer" / page).read_bytes()
    truth, controls = ({canonical(p, *t) for p in labels for t in labels[p][kind]}
                       for kind in ("positive", "negative"))
    assert not truth & controls
    actual = {canonical(Path(r["page"]).stem, r.get("subjectLabel", r["subject"]),
                        r["predicate"], r.get("objectLabel", r["object"]))
              for r in checkpoint(folder)["observations"]
              if r["predicate"] not in ("mentions", "covers", "describes")}
    return dict(allFacts=score(actual, truth), controls=len(controls), negativeHits=len(controls & actual),
                missing=sorted(truth - actual), unexpected=sorted(actual - truth))


def receipts(folder):
    """Count a reopened generation once, including all failed reservations."""
    return {r["generation"]: r for line in (folder / "log").read_text().splitlines()
            if line.startswith("RESULT ") for r in [json.loads(line[7:])["receipt"]]}


def deterministic(folder):
    """Match the deterministic layer in each full run, ignoring internal IDs."""
    return Counter((r["page"], r.get("subjectLabel"), r["predicate"], r.get("objectLabel"),
                    r["passage"]["textHash"], r.get("statementSpan", {}).get("textHash"))
                   for r in checkpoint(folder)["observations"] if r["method"] != "exploration")


def model(folder, audit):
    result = check(folder, "rfc", folder.parent)
    full = folder.name.startswith(("full-", "adaptive-"))
    history = receipts(folder)
    generations = result["generations"] = []
    examined = 0
    for receipt in history.values():
        count = receipt["passageCoverage"]["modelExamined"]
        calls = receipt["modelCalls"]
        reserved = receipt["budget"]["childTokens"]
        requests = receipt["traffic"]["requests"]
        assert requests <= calls <= (54 if full else 3)
        assert reserved == calls * (16384 + 2048) <= 1048576
        assert examined <= count
        generations.append(dict(calls=calls, requests=requests, reserved=reserved, reviewed=count - examined,
                                stop=receipt.get("incompleteReason", receipt["reason"])))
        examined = count
    state = checkpoint(folder)
    assert receipt["generation"] == state["started"]
    result["requests"] = sum(r["requests"] for r in generations)
    if full:
        assert deterministic(folder) == deterministic(folder.parent / "after-snapshot")
        scan = state["exploration"]
        seen = {scan["samples"][i]["passage"]["passageId"] for i in scan["seen"]}
        assert len(seen) == len(scan["seen"]) == result["coverage"]["modelExamined"]
        result["pending"] = receipt["exploration"]["sampleCoverage"]["remaining"]
        assert result["pending"] + len(seen) == result["coverage"]["total"]
        if result["coverage"]["modelComplete"]:
            assert not result["pending"] and state["status"] == "completed"
        result["frozen"] = rfc(folder, next(iter(history.values())))
    if audit:
        result["reviewed"] = reviewed(folder, audit[folder.name])
    return result


def measure(root, models, audit):
    for name, digest in json.loads((HERE / "sha256.json").read_text()).items():
        assert hashlib.sha256((root / name).read_bytes()).hexdigest() == digest, name
    results = {}
    corpora = ["snapshot" if c == "rfc" else c for c in LABELS] + ["blind"]
    if audit:
        observed = sum((additions(root, c) for c in corpora), Counter())
        if observed != Counter(tuple(entry) for entry in audit["statementAdditions"]):
            raise ValueError("New statement citations require fresh adjudication")
        results["reviewedAdditions"] = dict(Counter(entry[0] for entry in observed.elements()))
    for prefix in ("before", "after"):
        for c in corpora:
            name = prefix + "-" + c
            folder = root / name
            result = results[name] = check(folder, "rfc" if c == "snapshot" else c, root)
            if c == "snapshot":
                result["frozen"] = rfc(folder)
            if c == "air":
                result["fields"] = next(iter(receipts(folder).values()))["fieldCoverage"]
        results[prefix + "-challenge"] = challenge(root / "additional" / (prefix + "-blind"))
        results[prefix + "-transfer"] = transfer(root / "transfer" / (prefix + "-blind"))
    if models:
        for mode in ("before", "pilot", "check", "selected", "full"):
            if mode in ("pilot", "check") and not (root / (mode + "-main")).exists():
                continue
            for role in ("main", "lc"):
                name = mode + "-" + role
                results[name] = model(root / name, audit)
            if mode != "full":
                roles = [results[mode + "-" + role] for role in ("main", "lc")]
                assert all(r["models"]["calls"] == len(r["promptHashes"]) == 3 for r in roles)
                assert roles[0]["promptHashes"] == roles[1]["promptHashes"]
        assert results["before-main"]["promptHashes"] == results["selected-main"]["promptHashes"]
        assert results["full-main"]["promptHashes"][0] == results["full-lc"]["promptHashes"][0]
        if (root / "adaptive-main").exists():
            results["adaptive-main"] = model(root / "adaptive-main", audit)
            assert results["adaptive-main"]["promptHashes"][0] == results["full-main"]["promptHashes"][0]
        if audit:
            results["distinctFullNew"] = len({tuple(row[1:5]) for role in ("main", "lc")
                                               for row in audit["full-" + role] if row[0] == "new"})
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("--models", action="store_true")
    parser.add_argument("--review", action="store_true")
    args = parser.parse_args()
    audit = json.loads((HERE / "round3-review.json").read_text()) if args.review else None
    print(json.dumps(measure(args.inputs, args.models, audit), indent=2))
