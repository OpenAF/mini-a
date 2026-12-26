"""Paired advisor evaluation on synthetic pages. No ambient model credentials."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from wikiCurationBenchmark import FIXTURES, grade, paired

SOURCE = FIXTURES / "advisor.json"


def collect(case, model=None):
    lines = case["lines"]
    page = "\n".join(lines)+"\n"
    with tempfile.TemporaryDirectory() as work:
        root = Path(work).resolve()
        job = dict(root=str(root), page=page, questions=[q for q, _ in case["questions"]],
                   retired=case["retired"], review=case["review"])
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
        if model:
            env["OAF_MODEL"] = json.dumps(model)
        else:
            rows = list(zip(case["review"]+[case["foil"]], lines[4:]))
            job["script"] = rows+[rows[0], ("Ghost requires Mist", "Ghost needs Mist.")]
        source = root/"job.json"
        source.write_text(json.dumps(job))
        env["ADVISOR_WORKLOAD"] = str(source)
        output = subprocess.check_output(["oaf", "-f", "tests/wikiAdvisorBenchmark.js"],
                                         text=True, env=env, timeout=150)
        results = [json.loads(s[7:]) for s in output.splitlines() if s.startswith("RESULT ")]
        assert len(results) == 1, output[-1000:]
        for arm in ("automatic", "manual"):
            assert (root/arm/"Guide.md").read_bytes() == page.encode()
        return results[0], page


def run(model=None):
    results = {}
    for split, case in json.loads(SOURCE.read_text()).items():
        rows, page = collect(case, model)
        results[split] = score(case, rows, page)
    label = "local" if model else "scripted"
    target = Path("tests/results/wiki-ontology") / f"advisor-{label}.json"
    report = dict(mode=label, fixture_sha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(), splits=results)
    target.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n")
    print(target)


def quality(items, target, case):
    unique = set(items)
    hits = len(unique & target)
    false = unique & {case["foil"]}
    other = unique - set(case["facts"]) - false - {case["retired"]}
    return dict(triples=sorted(unique), hits=hits, precision=round(hits/len(unique), 4) if unique else None,
                recall=round(hits/len(target), 4), f1=round(2*hits/(len(unique)+len(target)), 4),
                contradicted=len(false), contradicted_rate=len(false)/len(unique) if unique else None,
                ungraded=sorted(other), retired=case["retired"] in unique)


def verify_quotes(proposals, page):
    for item in proposals:
        assert item["state"] == "candidate" and item["evidence"]
        for evidence in item["evidence"]:
            p, quote = evidence["passage"], evidence["quote"]
            assert p["page"] == "Guide.md" and p["passageId"] and p["pageId"]
            assert p["revision"] == hashlib.sha1(page.encode()).hexdigest()
            raw = page.encode("utf-16-le")
            start, end = p["charStart"]*2, p["charEnd"]*2
            assert 0 <= start < end <= len(raw) and raw[start:end].decode("utf-16-le") == quote
            assert p["textHash"] == hashlib.sha1(quote.encode()).hexdigest()
            assert p["startLine"] == 1+raw[:start].decode("utf-16-le").count("\n")
            assert p["endLine"] == p["startLine"]+quote.removesuffix("\n").count("\n")


def score(case, rows, page):
    facts = set(case["facts"])
    results = {}
    bits = {}
    for name, row in rows.items():
        d = row["draft"]
        assert d["modelCalls"] == 1 and d["dryRun"]
        assert row["baseline"] == row["pending"], "Pending draft changed state or answers"
        verify_quotes(d["proposals"], page)
        proposals = ["{subject} {predicate} {object}".format(**p["value"]) for p in d["proposals"]]
        base = set(row["baseline"]["edges"])
        accepted = set(row["accepted"])
        assert accepted <= set(proposals) & set(case["review"])
        assert set(row["reviewed"]["edges"]) == base | accepted
        assert (case["retired"] in base) == (name == "automatic")
        reasons = Counter(r["reason"] for r in d["rejected"])
        live = d["model"] != "scripted"
        if live:
            assert d["inputTokens"] > 0 and d["outputTokens"] > 0
        else:
            assert reasons["invalid_quote"] == 1 and case["foil"] in proposals
            assert accepted == set(case["review"]) and case["foil"] not in accepted
        missing = facts - base
        result = dict(model=d["model"], calls=d["modelCalls"] if live else 0,
                      input_tokens=d["inputTokens"] if live else None, output_tokens=d["outputTokens"] if live else None,
                      cost_usd_micros=d.get("costMicros"), advisor_ms=round(row["ms"], 2) if live else None,
                      raw_count=len(row["raw"]), malformed_triples=row["raw"].count(None),
                      raw=quality(filter(None, row["raw"]), missing, case), rejected=dict(reasons),
                      candidates=quality(proposals, missing, case), accepted=sorted(accepted))
        for stage in ("baseline", "pending", "reviewed"):
            arm = row[stage]
            passed = []
            citations = 0
            assert len(arm["answers"]) == len(case["questions"])
            for (query, lines), answer in zip(case["questions"], arm["answers"]):
                expected = "supported" if lines else "unknown"
                passed.append(grade(dict(split="synthetic", path="Guide.md", lines=lines, expected=expected),
                                    answer, {"Guide.md": page}))
                citations += len(answer["citations"])
                if not lines and case["retired"].split()[-1] not in query:
                    assert answer["status"] == "unknown", "Unproved answer"
            bits[name, stage] = passed
            result[stage] = dict(graph=quality(arm["edges"], facts, case), edit_bytes=arm["bytes"],
                                 correct=sum(passed), by_question=passed, citations_verified=citations,
                                 vs_automatic=paired(bits["automatic", "baseline"], passed),
                                 vs_own_baseline=paired(bits[name, "baseline"], passed))
        results[name] = result
        print(name, result["raw"]["triples"], result["rejected"], result["accepted"],
              [result[s]["correct"] for s in ("baseline", "pending", "reviewed")])
    return results


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--local", action="store_true", help="Run the installed Gemma model in isolated Ollama")
    if parser.parse_args().local:
        from wikiDiscoveryOllama import MODEL, isolated
        with isolated(MODEL, 8192) as (port, _, _):
            run(dict(type="ollama", model=MODEL, url=f"http://127.0.0.1:{port}",
                     params=dict(temperature=0, seed=42, think=False)))
    else:
        run()
