"""Score paired scheduling runs. Timings include planning. No relationship credit."""
import json
import os
from pathlib import Path
from statistics import median

base = Path(os.environ["R"])
data = json.loads((base / "headers.json").read_text())
rows = data["results"]
assert data["changes"] and len(rows) == 32
assert {row["reads"] for row in rows} == {1495}
assert len({row["reviews"] for row in rows}) == 1
modes = ["ordinary", "structure", "definition", "structure+definition"]
groups = {name: [] for name in modes}
for index in range(0, len(rows), 4):
    block = {"+".join(row["modules"]) or "ordinary": row for row in rows[index:index + 4]}
    assert set(block) == set(modes)
    for name in modes:
        groups[name].append(block[name])

report = {key: data[key] for key in ("pin", "creation", "goals", "changes")}
report.update(reads=rows[0]["reads"], declarationCandidates=rows[0]["reviews"], pairs=8,
              bytes=sum(path.stat().st_size for path in (base / "headers").glob("*.json")), arms={})
for mode, group in groups.items():
    record = {metric: round(median(row[metric] for row in group), 2) for metric in ("planning", "total", "cpu")}
    for target in ("structure", "semantic"):
        latency = [round(row[target][1], 3) for row in group]
        control = [row[target][1] for row in groups["ordinary"]]
        record[target] = dict(reads=median(row[target][0] for row in group),
                              latencyMs=latency, medianMs=round(median(latency), 2),
                              medianSpeedup=round(median(control) / median(latency), 2),
                              wins=sum(x < y for x, y in zip(latency, control)) if mode != "ordinary" else 0)
    report["arms"][mode] = record
print(json.dumps(report, indent=2))
