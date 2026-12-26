"""Offline-only checks for the same full-scan protocol with two packing strategies."""
import argparse
import json
from pathlib import Path

from round4 import HERE, canonical, checkpoint, evaluate, message_batches, model, receipts, scan, score


def variants(folder):
    """Include every unexpected non-topic prediction, independent of the runtime grammar."""
    labels = json.loads((HERE / "variants.json").read_text())
    for name in labels:
        page = name + ".md"
        assert (folder / "wiki" / page).read_bytes() == (HERE / "variants" / page).read_bytes()
    truth, controls = ({canonical(p, *t) for p in labels for t in labels[p][kind]}
                       for kind in ("positive", "negative"))
    assert not truth & controls
    actual = {canonical(Path(r["page"]).stem, r.get("subjectLabel", r["subject"]),
                        r["predicate"], r.get("objectLabel", r["object"]))
              for r in checkpoint(folder)["observations"]
              if r["predicate"] not in ("mentions", "covers", "describes")}
    return dict(allFacts=score(actual, truth), controls=len(controls), negativeHits=len(controls & actual),
                missing=sorted(truth - actual), unexpected=sorted(actual - truth))


def inventory(root, name, audit):
    """Reuse the frozen quotation checks and keep experimental arms separate."""
    row = scan(root / name, audit)
    assert row["requestCheck"]["distinctSeen"] == row["coverage"]["modelExamined"]
    novel = set()
    if audit:
        novel = {tuple(r[2:5]) for r in audit[name] if r[0] == "new"}
        assert all(r[0] in ("new", "confirmation", "refinement", "excluded") for r in audit[name])
        assert row["verified"] + row["reviewed"].get("excluded", 0) == row["models"]["accepted"]
        usage = row["models"]
        assert usage["proposed"] == usage["accepted"] + sum(usage["rejected"].values())
        tokens = usage["inputTokens"] + usage["outputTokens"]
        row["distinctNew"] = len(novel)
        row["reportedTokensPerNew"] = round(tokens / len(novel), 1) if novel else None
    return row, novel


def paired_requests(root, audit):
    """Compare only identical messages, including failures on the first attempt."""
    runs = {}
    for role in ("main", "lc"):
        name = "direct-individual-" + role
        folder = root / name
        state = checkpoint(folder)
        history = receipts(folder)
        hashes = [line.split()[1] for line in (folder / "log").read_text().splitlines()
                  if line.startswith("HASH ")]
        rounds = [r for t in history.values() for r in t["rounds"] if r["source"] == "@model"]
        # A reservation without a dispatch cannot be compared to another role.
        if len(hashes) != len(rounds) or len(hashes) != sum(t["traffic"]["requests"] for t in history.values()):
            return None
        attempts = runs[role] = {}
        for key, turn in zip(hashes, rounds):
            attempts.setdefault(key, turn)

    common = runs["main"].keys() & runs["lc"].keys()
    prompt = json.loads((HERE / "round4-prompts.json").read_text())["direct"]
    samples = state["exploration"]["samples"]
    spans = message_batches(samples, state["goal"], prompt, common)
    result = {}
    for group in ("single", "multiple"):
        keys = [k for k, (start, end) in spans.items() if (end == start + 1) == (group == "single")]
        summary = result[group] = dict(paired=len(keys))
        for role, attempts in runs.items():
            turns = [attempts[k] for k in keys]
            row = summary[role] = dict(failed=sum(not t["ok"] for t in turns),
                                       accepted=sum(t.get("claims", {}).get("accepted", 0) for t in turns))
            if audit:
                # Attribute novelty by source location, never by the order of returned rows.
                cited = [samples[i] for k in keys if attempts[k]["ok"] for i in range(*spans[k])]
                row["new"] = len({tuple(r[2:5]) for r in audit["direct-individual-" + role]
                                  if r[0] == "new" and any(s["page"] == r[1] and
                                  s["passage"]["charStart"] <= r[5] < r[6] <= s["passage"]["charEnd"]
                                  for s in cited)})
                assert row["new"] <= row["accepted"]
    return result


def measure(root, models, audit):
    results = evaluate(root, False, audit)
    for version in ("before", "after"):
        results[version + "-variants"] = variants(root / "variants" / (version + "-blind"))
    if models:
        for mode in ("before", "selected"):
            for role in ("main", "lc"):
                name = mode + "-" + role
                r = results[name] = model(root / name, audit)
                assert r["requests"] == len(r["promptHashes"]) == 3
                assert r["promptHashes"] == results["before-main"]["promptHashes"]
        novel = set()
        for name in ("direct-individual-main", "direct-individual-lc", "direct-mixed-main", "direct-repeat-lc"):
            if not name.startswith("direct-individual") and not (root / name).exists():
                continue
            row, new = inventory(root, name, audit)
            results[name] = row
            main = results["direct-individual-main"]
            assert row["evidenceOrder"] == main["evidenceOrder"]
            if name != "direct-mixed-main" and row["promptHashes"] and main["promptHashes"]:
                assert row["promptHashes"][0] == main["promptHashes"][0]
            if name.startswith("direct-individual"):
                novel.update(new)
        results["pairedFirstAttempts"] = paired_requests(root, audit)
        if audit:
            results["distinctNew"] = len(novel)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("--models", action="store_true")
    parser.add_argument("--review", action="store_true")
    args = parser.parse_args()
    audit = json.loads((HERE / "round5-review.json").read_text()) if args.review else None
    print(json.dumps(measure(args.inputs, args.models, audit), indent=2))
