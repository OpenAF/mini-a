"""Offline evaluation of source-bound qualifiers and LC yield on the same posting inventory."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

from round6 import HERE, canonical, checkpoint, evaluate, model, paired_timings, scan, score


def adjuncts(folder):
    """Charge incorrect qualifiers as false positives as well as missing the correct fact."""
    labels = json.loads((HERE / "adjuncts.json").read_text())
    truth, negative, actual = set(), set(), set()
    for page, cases in labels.items():
        name = page + ".md"
        assert (folder / "wiki" / name).read_bytes() == (HERE / "adjuncts" / name).read_bytes()
        for row in cases["positive"]:
            truth.add((*canonical(page, *row[:3]), row[3] if len(row) == 4 else ""))
        negative.update(canonical(page, *row) for row in cases["negative"])
    assert not negative & {row[:4] for row in truth}
    for row in checkpoint(folder)["observations"]:
        if row["predicate"] in ("mentions", "covers", "describes"):
            continue
        page = Path(row["page"]).stem
        raw = (folder / "wiki" / row["page"]).read_bytes().decode().encode("utf-16-le")
        for span in (row["passage"], row.get("statementSpan", row["passage"])):
            text = raw[2 * span["charStart"]:2 * span["charEnd"]].decode("utf-16-le")
            assert hashlib.sha1(text.encode()).hexdigest() == span["textHash"]
        triple = canonical(page, row.get("subjectLabel", row["subject"]), row["predicate"],
                           row.get("objectLabel", row["object"]))
        actual.add((*triple, span.get("qualifier", "")))
    return dict(allFacts=score(actual, truth), controls=len(negative),
                negativeHits=len(negative & {r[:4] for r in actual}),
                missing=sorted(truth - actual), unexpected=sorted(actual - truth))


def inventory(folder):
    """Fresh runs may reorder evidence. Match bytes, not ranks or anonymous numeric IDs."""
    return Counter((s["page"], s["passage"]["charStart"], s["passage"]["charEnd"], s["passage"]["textHash"])
                   for s in checkpoint(folder)["exploration"]["samples"])


def measure(root, models=False, audit=None, timing=None):
    """Use the frozen scorers, including the complete per-request coverage audit."""
    results = evaluate(root, False, audit)
    if timing:
        results["pairedTiming"] = paired_timings(root, timing, results)
    for version in ("before", "after"):
        results[version + "-adjuncts"] = adjuncts(root / "adjuncts" / (version + "-blind"))
    if not models:
        return results

    recipients = set()
    runs = ["before-lc", "selected-lc", "direct-before-lc", "adaptive-lc"]
    if (root / "trial-lc").exists():
        runs.append("trial-lc")
    for name in runs:
        folder = root / name
        log = (folder / "log").read_text()
        roles = re.findall(r"^ROLE (.+)$", log, re.M)
        assert roles and all(r.startswith("OAF_LC_MODEL ") for r in roles)
        recipients.update(roles)
        if name in ("before-lc", "selected-lc"):
            row = results[name] = model(folder, audit)
            assert row["requests"] == len(row["promptHashes"]) == 3
            assert row["promptHashes"] == results["before-lc"]["promptHashes"]
        else:
            reference = "before-snapshot" if name == "direct-before-lc" else "after-snapshot"
            row = results[name] = scan(root, name, "adaptive", reference, audit)
            assert inventory(folder) == inventory(root / "direct-before-lc")
            # Missing provider usage is never assumed to be free. Keep
            # the reported subtotal and count reservations separately.
            usage = row["models"]
            unmetered = usage["errors"].get("model_usage_required", 0)
            row["unmeteredReservations"] = unmetered
            if unmetered:
                row["missingUsageReservedTokens"] = unmetered * (16384 + 2048)
                if row.get("distinctNew"):
                    tokens = usage["inputTokens"] + usage["outputTokens"] + row["missingUsageReservedTokens"]
                    row["withReservationsPerNew"] = round(tokens / row["distinctNew"], 1)
        times = re.findall(r"^\s*[\d.]+ real +([\d.]+) user +([\d.]+) sys$", log, re.M)
        row["cpuSeconds"] = round(sum(float(u) + float(s) for u, s in times), 2) if times else None
    assert len(recipients) == 1
    if audit:
        before, after = ({tuple(row[2:5]) for row in audit[name] if row[0] == "new"}
                         for name in ("direct-before-lc", "adaptive-lc"))
        results["modelOverlap"] = dict(shared=len(before & after), gained=sorted(after - before),
                                       lost=sorted(before - after))
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("--models", action="store_true")
    parser.add_argument("--review", action="store_true")
    parser.add_argument("--timing", type=Path, help="directory with alternating deterministic runs")
    args = parser.parse_args()
    audit = json.loads((HERE / "round7-review.json").read_text()) if args.review else None
    print(json.dumps(measure(args.inputs, args.models, audit, args.timing), indent=2))
