"""Generate the paired report offline after running the public corpus harness."""
import argparse
import json
import random
from pathlib import Path

from check import LABELS, check

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("inputs", type=Path)
parser.add_argument("--models", action="store_true", help="Include baseline, matched and full-mode receipts")
parser.add_argument("--review", action="store_true", help="Verify the archived LC evidence set")
args = parser.parse_args()
root = args.inputs
results = {}
for corpus in [*LABELS, "blind"]:
    suffix = "snapshot" if corpus == "rfc" else corpus
    for prefix in ("before", "published"):
        name = f"{prefix}-{suffix}"
        results[name] = check(root / name, corpus, root)
    if args.models and corpus == "rfc":
        for name in ("verified-main", "verified-lc", "orig-lc", "orig-main", "matched-lc", "matched-main"):
            results[name] = check(root / name, corpus, root, args.review and name == "verified-lc")
        main, lc = results["matched-main"], results["matched-lc"]
        if (len(main["promptHashes"]) != 3 or main["promptHashes"] != lc["promptHashes"] or
                main["models"]["calls"] != 3 or lc["models"]["calls"] != 3):
            raise ValueError("Matched comparison requires exactly three identical message pairs")

# Post-hoc precision audit. Never extend the old adjudication to different sampled facts.
def rules(prefix):
    file = next((root / (prefix + "-snapshot") / "state").glob("*.store/*.json"))
    rows = json.loads(file.read_text())["observations"]
    return {(r["page"], r["subjectLabel"], r["predicate"], r["objectLabel"], r["rule"]["textHash"])
            for r in rows if r.get("rule")}


baseline = rules("before")
current = rules("published")
audit = json.loads(Path(__file__).with_name("rule-audit.json").read_text())
results["rules"] = dict(baseline=len(baseline), added=len(current - baseline), removed=len(baseline - current))
for group, population in [("baseline", baseline), ("added", current - baseline)]:
    sample = sorted(random.Random(411).sample(sorted(population), min(20, len(population))))
    matched = sample == [tuple(row) for row in audit[group]]
    results["rules"][group + "Reviewed"] = len(sample) if matched else None
print(json.dumps(results, indent=2))
