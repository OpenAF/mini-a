"""Alternate process order and check every answer against its own checkout's reference."""
import json
import os
from pathlib import Path
import statistics
from answerFlow import ask, base

checkout = Path.cwd()
timings = {label: {"linked": [], "both": []} for label in ("before", "after")}
failures = {label: [] for label in timings}
sequences = (("before", "after"), ("after", "before"), ("before", "after"))
for batch, sequence in enumerate(sequences):
    for label in sequence:
        os.chdir(base / "control" if label == "before" else checkout)
        reference = base / "old" if label == "before" else base
        for stage in (("linked", "both") if batch != 1 else ("both", "linked")):
            expected = json.loads((reference / (stage + "Answers.json")).read_text())
            ask("timed", runs=["combined"] if stage == "linked" else [])
            rows = json.loads((base / "timed.json").read_text())
            assert len(rows) == len(expected)
            for i, (previous, row) in enumerate(zip(expected, rows)):
                assert row["question"] == previous["question"]
                if not row["result"].get("ok") or row["result"] != previous["result"]:
                    failures[label].append(dict(batch=batch, stage=stage, question=i, ms=row["ms"],
                                                gaps=row["result"].get("gaps"), status=row["result"].get("status")))
            timings[label][stage].append([row["ms"] for row in rows])

results = {}
for label, stages in timings.items():
    result = results[label] = dict(differences=failures[label])
    for stage, samples in stages.items():
        warm = sorted(ms for batch in samples for ms in batch[1:])
        result[stage] = dict(samples=samples, coldMedian=statistics.median(s[0] for s in samples),
                             warmMedian=statistics.median(warm), warmP95=warm[int(len(warm)*.95)],
                             allMedian=statistics.median(ms for batch in samples for ms in batch))
    # Compare identical wiki questions, excluding the cold request and the two mapping prompts.
    result["pairedWikiOverheadMedian"] = statistics.median(
        linked[i] - both[i] for linked, both in zip(stages["linked"], stages["both"]) for i in range(1, 8))
(base / "timing.json").write_text(json.dumps(results, indent=2) + "\n")
assert not any(failures.values()), failures
