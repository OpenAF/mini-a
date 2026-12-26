"""Paired curation evaluation. Only the supervisor sees expected answers and source anchors."""
import hashlib
import json
import math
import os
from pathlib import Path
import statistics
import subprocess
import tempfile

FIXTURES = Path("tests/fixtures/wiki-retrieval-v2")
SPEC = json.loads((FIXTURES / "curation.json").read_text())
NAMES = SPEC["factors"]
MASKS = range(1 << len(NAMES))
ROUNDS = 3


def instruction(edit):
    action, subject, predicate, obj, *extra = edit
    triple = dict(subject=subject, predicate=predicate, object=obj)
    if action == "add":
        return dict(params=dict(decision="add", **triple))
    if action == "anchor":
        return dict(match=triple, params=dict(decision="add", subject=predicate,
                                              predicate="maxCardinality", object=extra[0]))
    params = dict(decision=action)
    if action == "correct":
        params.update(triple, object=extra[0])
    if action == "approve":
        triple["action"] = "reject"
    return dict(params=params, match=triple)


def workload():
    pages = {name: "\n".join(lines)+"\n" for name, lines in SPEC["pages"].items()}
    cases = [dict(split=s, kind=k, query=q, expected=e, path=p, lines=lines)
             for s, k, q, e, p, lines in SPEC["questions"]]
    docs = json.loads((FIXTURES / "answer-generalization.json").read_text())
    for item in docs["questions"]:
        if item["id"] not in SPEC["documentation"]:
            continue
        for anchor in item["support"]:
            path = anchor["path"]
            pages[path] = subprocess.check_output(["git", "show", docs["revision"]+":"+path]).decode()
            assert anchor["anchor"] in pages[path]
        cases.append(dict(split="docs", kind=item["category"], query=item["query"], anchors=item["support"]))
    assert len(cases) == len(SPEC["questions"]) + len(SPEC["documentation"])
    factors = [[instruction(edit) for edit in SPEC["reviews"][factor]] for factor in NAMES]
    return pages, cases, factors


def collect(pages, cases, factors):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_DISCOVERY", "MINIA_WIKI_"))}
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work).resolve()
        source = folder / "input.json"
        source.write_text(json.dumps(dict(root=str(folder/"wiki"), pages=pages, factors=factors, repeats=ROUNDS,
                                          questions=[c["query"] for c in cases])))
        env["CURATION_WORKLOAD"] = str(source)
        out = subprocess.check_output(["oaf", "-f", "tests/wikiCurationBenchmark.js"],
                                      env=env, text=True, timeout=600)
        assert "COMPLETE" in out.splitlines(), out[-1600:]
        for path, text in pages.items():
            assert (folder/"wiki"/path).read_bytes() == text.encode()
    rows = [json.loads(line[4:]) for line in out.splitlines() if line.startswith("ROW ")]
    setup = [json.loads(line[6:]) for line in out.splitlines() if line.startswith("SETUP ")]
    expected = {(m, i, r) for m in MASKS for i in range(len(cases)) for r in range(ROUNDS+1)}
    assert len(rows) == len(expected) and {(r["mask"], r["i"], r["round"]) for r in rows} == expected
    assert {r["mask"] for r in setup} == set(MASKS)-{0}
    runtime = next(json.loads(line[8:]) for line in out.splitlines() if line.startswith("RUNTIME "))
    return rows, setup, runtime


def verify(response, pages):
    """Check all returned citations, including fallback excerpts for unknown answers."""
    assert response["ok"] and len(response["citations"]) <= 5
    lines = []
    for c in response["citations"]:
        raw = pages[c["page"]]
        p = c["passage"]
        assert p["page"] == c["page"] and p["passageId"]
        assert hashlib.sha1(raw.encode()).hexdigest() == p["revision"] == c["revision"]
        encoded = raw.encode("utf-16-le")
        start, end = 2*p["charStart"], 2*p["charEnd"]
        assert 0 <= start < end <= len(encoded)
        assert encoded[:start].decode("utf-16-le").count("\n")+1 == c["line"]
        text = encoded[start:end].decode("utf-16-le")
        if "excerpt" in c:
            assert len(text.splitlines()) == c["endLine"] - c["line"] + 1
            assert text == c["excerpt"] and p["startLine"] == c["line"] and p["endLine"] == c["endLine"]
        else:
            assert text == raw.splitlines()[c["line"]-1] and hashlib.sha1(text.encode()).hexdigest() == p["textHash"]
            lines.append((c["page"], c["line"]))
    if response["status"] == "supported":
        # Reconstruct the answer and check every typed claim against its own numbered line.
        verbs = {"type": "is a", "aliasOf": "is an alias of", "subClassOf": "is a subtype of",
                 "mapsTo": "maps to", "requires": "requires", "nextStep": "precedes"}
        expected = []
        assert len(lines) == len(response["claims"]) > 0
        for n, (claim, (path, line)) in enumerate(zip(response["claims"], lines), 1):
            subject, pred, obj = claim["subject"]["value"], claim["predicate"], claim["object"]["value"]
            assert claim["state"] == "documented"
            assert claim["subject"]["source"] == response["citations"][n-1]["source"]
            assert pages[path].splitlines()[line-1] == f"{subject} {verbs[pred]} {obj}"
            expected.append(f"{subject} {pred} {obj} [{n}]")
        assert response["answer"] == "\n".join(expected)
    if response["status"] == "unknown":
        assert response["answer"] == "unknown" and not response["claims"]
    return sorted(lines)


def grade(case, response, pages):
    lines = verify(response, pages)
    if case["split"] == "docs":
        return all(any(c["page"] == a["path"] and a["anchor"] in c.get("excerpt", "")
                       for c in response["citations"]) for a in case["anchors"])
    expected = [(case["path"], n) for n in case["lines"]] if case["expected"] != "unknown" else []
    return response["status"] == case["expected"] and lines == expected and not response["partial"]


def label(mask):
    return "+".join(name for i, name in enumerate(NAMES) if mask & (1 << i)) or "baseline"


def paired(before, after):
    wins = sum(not a and b for a, b in zip(before, after))
    losses = sum(a and not b for a, b in zip(before, after))
    n = wins + losses
    p = min(1., 2*sum(math.comb(n, k) for k in range(min(wins, losses)+1))/2**n)
    return dict(wins=wins, losses=losses, exact_p=p)


def report(pages, cases, rows, setup, runtime):
    first = {}
    timings = {}
    for row in rows:
        key = row["mask"], row["i"]
        if not row["round"]:
            assert key not in first
            first[key] = row
            timings[key] = []
        else:
            assert row["digest"] == first[key]["digest"], ("unstable response", key)
            timings[key].append(row["ms"])
    assert all(len(times) == ROUNDS for times in timings.values())
    # Detect superseded text in the whole returned context, independently of the typed answer status.
    obsolete = {c["path"]: [] for c in cases if "path" in c}
    retired_by = {}
    for c in cases:
        if c["kind"] in ("retired", "corrected"):
            line = pages[c["path"]].splitlines()[c["lines"][0]-1]
            obsolete[c["path"]].append(line)
            factor, = [name for name, edits in SPEC["reviews"].items()
                       for action, subject, _, obj, *extra in edits
                       if action in ("reject", "correct", "approve")
                       and line.startswith(subject + " ") and line.endswith(" " + obj)]
            retired_by[c["path"], line] = 1 << NAMES.index(factor)
    judgments = {}
    metrics = {}
    for mask in MASKS:
        results = []
        for i, case in enumerate(cases):
            row = first[mask, i]
            response = row["response"]
            assert row["bytes"] <= 16000
            hit = grade(case, response, pages)
            citations = response["citations"]
            exposure = any(line in ref.get("excerpt", "") for ref in citations for line in obsolete.get(ref["page"], []))
            for ref in citations:
                for line in obsolete.get(ref["page"], []):
                    if mask & retired_by[ref["page"], line]:
                        assert line not in ref.get("excerpt", ""), (mask, case, line)
            if case["kind"] == "mixed" and mask & (1 << NAMES.index("assisted")):
                assert hit, (mask, case)
            # A disputed or fallback citation isn't a positive proof. Count valid target lines separately.
            wanted = set(case["lines"]) if case.get("expected") == "supported" else set()
            proof = [c for c in citations if response["status"] == "supported"]
            relevant = sum(c["page"] == case.get("path") and c["line"] in wanted for c in proof)
            results.append(dict(hit=hit, status=response["status"], partial=response["partial"],
                                proof_lines=len(proof), relevant=relevant, required=len(wanted),
                                excerpts_contain_obsolete=exposure, citations=len(citations), tokens=row["tokens"],
                                response_bytes=row["bytes"], warm_ms=round(statistics.median(timings[mask, i]), 3)))
        judgments[mask] = results
        metrics[label(mask)] = {}
        for split in ("dev", "holdout", "docs"):
            ids = [i for i, case in enumerate(cases) if case["split"] == split]
            times = sorted(t for i in ids for t in timings[mask, i])
            selected = [results[i] for i in ids]
            successes = [r["hit"] for r in selected]
            metrics[label(mask)][split] = dict(
                correct=sum(successes), total=len(ids), bits="".join(str(int(x)) for x in successes),
                paired=paired([judgments[0][i]["hit"] for i in ids], successes),
                supported=sum(r["status"] == "supported" for r in selected),
                exact_supported=sum(r["status"] == "supported" and r["hit"] for r in selected),
                obsolete_excerpts=sum(r["excerpts_contain_obsolete"] for r in selected),
                clean_packets=sum(r["hit"] and not r["excerpts_contain_obsolete"] for r in selected),
                proof_lines=sum(r["proof_lines"] for r in selected),
                relevant_lines=sum(r["relevant"] for r in selected),
                required_lines=sum(r["required"] for r in selected),
                valid_citations=sum(r["citations"] for r in selected), partial=sum(r["partial"] for r in selected),
                mean_estimated_tokens=round(statistics.mean(r["tokens"] for r in selected), 1),
                mean_bytes=round(statistics.mean(r["response_bytes"] for r in selected), 1),
                p50_ms=round(statistics.median(times), 3), p95_ms=round(times[math.ceil(.95*len(times))-1], 3))
    full = MASKS[-1]
    details = []
    for i, case in enumerate(cases):
        control, curated = judgments[0][i], judgments[full][i]
        if case["kind"] in ("manual", "absent"):
            affected = 0
            for ref in first[0, i]["response"]["citations"]:
                for line in obsolete.get(ref["page"], []):
                    if line in ref.get("excerpt", ""):
                        affected |= retired_by[ref["page"], line]
            for m in MASKS:
                assert judgments[m][i]["hit"], (m, case)
                if not (m & affected):
                    assert first[m, i]["digest"] == first[0, i]["digest"], (m, case)
        if case["kind"] in ("clean", "chain", "conflict") or case["split"] == "docs":
            assert all(first[m, i]["digest"] == first[0, i]["digest"] for m in MASKS), case
        details.append(dict(query=case["query"], split=case["split"], kind=case["kind"],
                            baseline=control, curated=curated))
    sources = ["js/wiki/mini-a-" + name + ".js" for name in
               ["wiki-ontology", "discovery-ontology", "discovery", "wiki-retrieval", "wiki"]]
    sources.extend(["tests/wikiCurationBenchmark.js", "tests/wikiCurationBenchmark.py"])
    return dict(runtime=runtime, sources={p: hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in sources},
                inputs_sha256=hashlib.sha256(json.dumps([SPEC, pages, cases], sort_keys=True).encode()).hexdigest(),
                calls=len(rows), warm_repeats=ROUNDS, provider_calls=0,
                setup={label(r["mask"]): dict(ms=round(r["ms"], 2), bytes=r["bytes"]) for r in setup},
                metrics=metrics, pairs=details)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run with Python assertions enabled")
    pages, cases, factors = workload()
    data = report(pages, cases, *collect(pages, cases, factors))
    print(json.dumps(data, indent=2))
