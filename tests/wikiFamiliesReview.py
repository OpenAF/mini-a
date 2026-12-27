"""Score exact page revisions and quotes against the frozen coverage review, offline only."""
from collections import Counter
import json
import os
from pathlib import Path

reference = Path(__file__).parent / "wiki-discovery-realworld" / "coverage"
current = Path(os.environ["R"])


def candidates(root):
    data = json.loads((root / "results.json").read_text())
    return data["declarations"]["tier1495"]["candidates"]


def identity(row):
    return tuple(row[key] for key in ("page", "subject", "predicate", "object"))


prior = candidates(reference)
rows = candidates(current)
labels = {tuple(item["fact"]): item["judgment"] for item in json.loads((reference / "review.json").read_text())}
assert set(labels) == {identity(row) for row in prior}
# A changed quote, line or revision requires another review even if labels match.
scores = {identity(row): labels[identity(row)] for row in rows if row in prior}
unknown = {identity(row) for row in rows if row not in prior}
for fact in unknown:
    scores[fact] = "unreviewed"
counts = Counter(scores.values())
print(json.dumps(dict(judgments=counts, total=len(scores), missingFromReference=len(unknown),
                      omitted=Counter(labels[key] for key in labels.keys() - scores.keys()),
                      supportedFraction=counts["supported"] / len(scores) if scores else None), indent=2))
