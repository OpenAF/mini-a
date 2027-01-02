"""Paired, model-free alias and curation retrieval checks on disposable wikis."""
import json
import os
from pathlib import Path
import statistics
import subprocess
import tempfile

from wikiCurationBenchmark import grade, paired
from wikiIntegratedCases import DOMAINS, fixture

MODES = ["off", "documented", "curated", "both"]


def workload():
    pages, edits, cases = {}, [], []
    for domain, kind, parent, top, item, alias, target, step in DOMAINS:
        path = domain+".md"
        split = "dev" if domain == "billing" else "holdout"
        page, _ = fixture((domain, kind, parent, top, item, alias, target, step))
        short, manual = "Short"+alias, "Local"+alias
        pages[path] = page+f"{short} is an alias of {alias}\n"
        edits.append(dict(subject=manual, predicate="aliasOf", object=item))
        for query, lines, lead in [
            (f"What does {alias} require?", [6, 7], None),
            (f"What does {short} map to?", [6, 8, 14], None),
            (f"Is {short} a {top}?", [3, 4, 5, 6, 14], None),
            (f"What does {item} require?", [7], None),
            (f"Is {alias} a {parent}?", [3, 5, 6], None),
            (f"What does {manual} require?", [], f"{item} requires {step}"),
            (f"What type is {manual}?", [], f"{item} is a {kind}"),
            (f"What does {manual} map to?", [], f"{item} maps to {target}"),
            (f"What does Missing{alias} require?", [], None),
            (f"What does {alias} reference?", [], None),
        ]:
            cases.append(dict(split=split, query=query, expected="supported" if lines else "unknown",
                              path=path, lines=lines, lead=lead))
    return pages, edits, cases


def collect(pages, edits, cases):
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work).resolve()
        source = folder/"job.json"
        source.write_text(json.dumps(dict(root=str(folder/"wiki"), pages=pages, modes=MODES, edits=edits,
                                          questions=[c["query"] for c in cases])))
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
        env["REASONING_WORKLOAD"] = str(source)
        output = subprocess.check_output(["oaf", "-f", "tests/wikiReasoningBenchmark.js"],
                                         env=env, text=True, timeout=180)
        assert "COMPLETE" in output.splitlines(), output[-800:]
        for path, text in pages.items():
            assert (folder/"wiki"/path).read_bytes() == text.encode()
    rows = [json.loads(s[4:]) for s in output.splitlines() if s.startswith("ROW ")]
    keyed = {(r["mode"], r["i"], r["round"]): r for r in rows}
    assert len(keyed) == len(rows) == len(MODES)*len(cases)*4
    return keyed


def evaluate(pages, cases, rows, split):
    indices = [i for i, c in enumerate(cases) if c["split"] == split]
    results = {}
    for mode in MODES:
        passed, leads, found, times, sizes, partial = [], [], [], [], [], []
        for i in indices:
            case = cases[i]
            first = rows[mode, i, 0]
            response = first["response"]
            assert first["bytes"] <= 16000
            sizes.append(first["bytes"])
            for r in range(1, 4):
                assert rows[mode, i, r]["hash"] == first["hash"]
                times.append(rows[mode, i, r]["ms"])
            hit = grade(case, response, pages)
            assert hit or response["status"] == "unknown", (case, response)
            if response["partial"]:
                partial.append(case["query"])
            passed.append(hit)
            guide = response.get("guidance")
            if guide:
                assert case["lead"] and response["status"] == "unknown" and not response["claims"]
                assert guide["steps"][0]["state"] == "manual"
                ref = response["citations"][guide["relatedPassage"]-1]
                assert ref["page"] == case["path"] and case["lead"] in ref["excerpt"]
            if case["lead"]:
                leads.append(bool(guide))
                found.append(any(c["page"] == case["path"] and case["lead"] in c.get("excerpt", "")
                                 for c in response["citations"]))
        results[mode] = dict(correct=sum(passed), partial=partial, by_question=passed, leads=leads, target_passages=found,
                             median_ms=round(statistics.median(times), 3), mean_bytes=round(statistics.mean(sizes)),
                             vs_off=paired(results["off"]["by_question"] if results else passed, passed))
        print(split, mode, results[mode])
    assert results["both"]["by_question"] == results["documented"]["by_question"]
    assert results["off"]["by_question"] == results["curated"]["by_question"]
    assert all(results["both"]["leads"]) and not any(results["off"]["leads"])
    assert results["both"]["vs_off"]["losses"] == 0
    assert results["both"]["vs_off"]["wins"] == 3*(len(indices)//10)
    assert all(results["both"]["target_passages"])
    return dict(questions=[cases[i]["query"] for i in indices], arms=results)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions required")
    pages, edits, cases = workload()
    rows = collect(pages, edits, cases)
    report = {split: evaluate(pages, cases, rows, split) for split in ("dev", "holdout")}
    Path("tests/results/wiki-ontology/reasoning.json").write_text(json.dumps(report, indent=2)+"\n")
