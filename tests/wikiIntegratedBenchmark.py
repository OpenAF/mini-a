"""Score original citation anchors outside MiniAEval. Timing repetitions aren't independent tasks."""
import json
import math
import os
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile
from wikiIntegratedCases import DOMAINS, fixture


TUTORIALS = "--tutorials" in sys.argv
INTENT = any(flag in sys.argv for flag in ("--intent", "--monitoring", "--processing", "--conditions"))
VOCABULARY = INTENT or TUTORIALS or any(flag in sys.argv for flag in ("--vocabulary", "--packages", "--guides"))
PARAPHRASES = VOCABULARY or any(flag in sys.argv for flag in ("--paraphrases", "--unseen", "--historical"))
GENERALIZATION = PARAPHRASES or "--generalization" in sys.argv or "--fresh" in sys.argv


def run(root, questions, rounds, matrix=False, follow=False, singles=()):
    methods = ["lexical", "graph", "integrated"]
    if matrix:
        methods[2:2] = ["previous", "fields", "native", "combined32"]
    diagnose = matrix and "--diagnose" in sys.argv
    if diagnose:
        methods = ["previous", "integrated"]
    if follow:
        methods = ["prior16", "body", "definition", "clause", "integrated"]
        if "--pairs" in sys.argv:
            methods = ["prior16", "integrated"]
        if GENERALIZATION:
            methods = ["transfer", "compact", "integrated"]
        if PARAPHRASES:
            methods = ["reader", "examples", "coverage", "integrated"]
            if "--pairs" in sys.argv:
                methods = ["reader", "integrated"]
        if VOCABULARY:
            methods = ["prior", "expand", "select", "both", "subject", "integrated"]
            if "--pairs" in sys.argv or "--compare" in sys.argv:
                methods = ["prior", "integrated"]
        if INTENT:
            methods = ["current", "cue-candidates", "cue-selection", "integrated"]
            if "--pairs" in sys.argv or "--compare" in sys.argv:
                methods = ["current", "integrated"]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_DISCOVERY", "MINIA_WIKI_"))}
    env["INTEGRATION_BENCH"] = json.dumps(dict(root=str(root), questions=questions, rounds=rounds,
                                              methods=methods, diagnose=diagnose))
    out = subprocess.check_output(["oaf", "-f", "tests/wikiIntegratedBenchmark.js"], env=env, text=True, timeout=600)
    rows = [json.loads(line[4:]) for line in out.splitlines() if line.startswith("ROW ")]
    assert len(rows) == rounds*len(methods)*len(questions), out[-500:]
    seen = {}
    sources = {}
    for rnd, i, method, result in rows:
        current = (result["status"], result["citations"])
        assert seen.setdefault((method, i), current) == current, (rnd, i, method, "unstable citations")
        if follow or matrix and method == "integrated":
            assert result["bytes"] <= 16000
            for citation in result["citations"]:
                p = citation["passage"]
                path = root/citation["page"]
                if path not in sources:
                    sources[path] = path.read_bytes().decode("utf-8").encode("utf-16-le")
                excerpt = sources[path][2*p["charStart"]:2*p["charEnd"]].decode("utf-16-le")
                assert excerpt == citation["excerpt"] and p["page"] == citation["page"]
                assert p["revision"] == citation["revision"] and p["startLine"] == citation["line"]
    print(next(line for line in out.splitlines() if line.startswith("STAGES ")))
    print("derived bytes", (root/".mini-a-wiki-state/ontology.json.saved").stat().st_size)
    assert "EDIT " in out, out[-600:]
    print(next(line for line in out.splitlines() if line.startswith("EDIT ")))
    for method in methods:
        trials = [r for rnd, _, m, r in rows if method == m and rnd > 0]
        times = sorted(r["ms"] for r in trials)
        if singles and PARAPHRASES:
            individual = sorted(r["ms"] for rnd, i, m, r in rows if method == m and rnd > 0 and i in singles)
            print(method, len(individual), "single warm p50/p95 ms", round(statistics.median(individual), 2),
                  round(individual[math.ceil(.95*len(individual))-1], 2))
        if follow:
            print(method, "mean work", {key: round(statistics.mean(r["work"][key] for r in trials), 2)
                                        for key in ("queries", "candidates", "materialized")})
        if diagnose:
            samples = [r["trace"]["selection"] for r in trials if "selection" in r["trace"]]
            print(method, "selection median ms", round(statistics.median(samples), 2) if samples else None,
                  "available", len(samples), "graph admissions", sum(r["trace"]["graph"] for r in trials))
        print(method, "initial ms", round(next(r["ms"] for rnd, _, m, r in rows if method == m), 2),
              len(times), "warm p50/p95 ms", round(statistics.median(times), 2),
              round(times[math.ceil(.95*len(times))-1], 2), "mean bytes", round(statistics.mean(r["bytes"] for r in trials)))
    return sorted(((i, m, r) for rnd, i, m, r in rows if rnd == 0), key=lambda row: row[0])


def synthetic(root, domain):
    text, cases = fixture(domain)
    (root/"guide.md").write_text(text)
    scores = dict(lexical=0, graph=0, integrated=0)
    for i, method, result in run(root, [c[0] for c in cases], 4):
        question, expected, lines = cases[i]
        citations = result["citations"]
        if method == "integrated":
            assert result["status"] == expected, (question, result)
            if lines:
                assert sorted(c["line"] for c in citations) == sorted(lines), (question, result)
        if lines and all(any(c["page"] == "guide.md" and c["line"] <= n <= c.get("endLine", c["line"])
                             for c in citations) for n in lines):
            scores[method] += 1
    print(domain[0], "complete support /5", scores, "integrated statuses 7/7")


def fresh(root, rev):
    # A different corpus. Keep original paths, including same-name skill pages.
    paths = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", rev], text=True).splitlines()
    pages = [p for p in paths if p.endswith(".md") and ("/" not in p or p.startswith(("skills/", "mcps/")))]
    for path in pages:
        (root/path).parent.mkdir(parents=True, exist_ok=True)
        (root/path).write_bytes(subprocess.check_output(["git", "show", rev+":"+path]))
    data = json.loads(Path("tests/fixtures/wiki-retrieval-v2/answer-generalization.json").read_text())
    assert data["revision"] == rev
    questions = data["questions"]
    for q in questions:
        for s in q["support"]:
            assert s["path"] in pages and s["anchor"] in (root/s["path"]).read_text(), q["id"]
    print("fresh corpus", len(pages), "pages")
    score(root, questions, True)


def unseen(root, earlier):
    """Reject reused paths, Git blobs, ineligible sources or unreachable keys before querying."""
    directory = Path("tests/fixtures/wiki-retrieval-v2")
    opacks = ["git", "-C", os.environ.get("OPACKS_CHECKOUT", "../openaf-opacks")]
    docs = ["git", "-C", os.environ.get("OPENAF_DOCS_CHECKOUT", "../openaf-docs")]
    monitoring = ["git", "-C", os.environ.get("NATTRMON_DOCS_CHECKOUT", "../nattrmon-docs")]
    processing = ["git", "-C", os.environ.get("OAFP_DOCS_CHECKOUT", "../oafp-docs")]
    conditions = ["git", "-C", os.environ.get("NATTRMON_CHECKOUT", "../nattrmon")]
    # Earlier manifests are consulted only for identity checks, never for questions.
    corpora = [("--unseen", "paraphrases", ["git"]), ("--historical", "archive", ["git"]),
               ("--packages", "packages", opacks), ("--guides", "guides", docs),
               ("--tutorials", "tutorials", docs), ("--monitoring", "monitoring", monitoring),
               ("--processing", "processing", processing), ("--conditions", "conditions", conditions)]
    prior = []
    for option, name, git in corpora:
        data = json.loads((directory / f"answer-{name}.json").read_text())
        if option in sys.argv:
            break
        prior.append((data, git))
    pages, questions = data["pages"], data["questions"]
    assert len(set(pages)) == len(pages) and len({q["id"] for q in questions}) == len(questions)
    paths, blobs = set(), set()
    for row in subprocess.check_output(["git", "ls-tree", "-r", earlier], text=True).splitlines():
        meta, path = row.split("\t", 1)
        if path.endswith(".md") and ("/" not in path or path.startswith(("skills/", "mcps/")) or
                                     path.startswith("docs/") and path.count("/") == 1):
            paths.update([path, path.removeprefix("docs/")])
            blobs.add(meta.split()[2])
    for corpus, source in prior:
        for path in corpus["pages"]:
            paths.add(path)
            spec = corpus.get("revisions", {}).get(path, corpus["revision"]) + ":" + path
            blobs.add(subprocess.check_output(source + ["rev-parse", spec], text=True).strip())
    for path in pages:
        assert path.endswith(".md") and path not in paths and not Path(path).is_absolute()
        assert all(not part.startswith(".") for part in Path(path).parts)
        spec = data.get("revisions", {}).get(path, data["revision"]) + ":" + path
        blob = subprocess.check_output(git + ["rev-parse", spec], text=True).strip()
        assert blob not in blobs, path
        blobs.add(blob)
        (root/path).parent.mkdir(parents=True, exist_ok=True)
        (root/path).write_bytes(subprocess.check_output(git + ["show", spec]))

    env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_DISCOVERY", "MINIA_WIKI_"))}
    env["INTEGRATION_BENCH"] = json.dumps(dict(root=str(root), preflight=pages))
    out = subprocess.check_output(["oaf", "-f", "tests/wikiIntegratedBenchmark.js"], env=env, text=True, timeout=180)
    ranges = json.loads(next(line[9:] for line in out.splitlines() if line.startswith("ELIGIBLE ")))
    assert set(ranges) == set(pages)
    checked = 0
    for q in questions:
        if not q["support"]:
            assert all(q["absent"] not in (root/path).read_text().lower() for path in pages), q["id"]
        for s in q["support"]:
            key, path = s["anchor"], s["path"]
            assert path in ranges
            text = (root/path).read_bytes().decode("utf-8")
            assert key and text.count(key) == 1, (q["id"], path, key)
            start = len(text[:text.index(key)].encode("utf-16-le")) // 2
            end = start + len(key.encode("utf-16-le")) // 2
            assert any(a <= start and end <= b for a, b in ranges[path]), (q["id"], path, key)
            checked += 1
    print("Preflight passed", len(ranges), "pages", sum(map(len, ranges.values())), "passages", checked, "anchors")
    if "--check-eligible" not in sys.argv:
        score(root, questions, True)


def documentation(root):
    data = json.loads(Path("tests/fixtures/wiki-retrieval-v2/documentation-questions.json").read_text())
    rev = data["revision"]
    if TUTORIALS or any(flag in sys.argv for flag in ("--unseen", "--historical", "--packages", "--guides",
                                                     "--monitoring", "--processing", "--conditions")):
        return unseen(root, rev)
    if "--fresh" in sys.argv:
        return fresh(root, rev)
    paths = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", rev, "docs"], text=True).splitlines()
    for path in paths:
        if path.count("/") == 1 and path.endswith(".md"):
            (root/Path(path).name).write_bytes(subprocess.check_output(["git", "show", rev+":"+path]))
    questions = [x for x in data["questions"] if "--dev" not in sys.argv or x["split"] == "tuning"]
    follow = GENERALIZATION or "--follow-up" in sys.argv or "--pairs" in sys.argv
    fixtures = []
    if follow or "--transfer" in sys.argv and "--dev" not in sys.argv:
        fixtures.append("integrated-transfer")
    if follow:
        assert "--dev" not in sys.argv
        fixtures.extend(["answer-follow-up", "answer-confirmation", "answer-holdout"])
    for name in fixtures:
        extra = json.loads(Path("tests/fixtures/wiki-retrieval-v2", name + ".json").read_text())
        assert extra["revision"] == rev
        questions.extend(extra["questions"])
    if "--pairs" in sys.argv:
        # All eligible pairings, including misses on the individual questions.
        left = [q for q in questions if q["split"] == "follow-up" and q["category"] == "paraphrase"]
        right = [q for q in questions if q["split"] == "confirmation" and q["category"] == "paraphrase"]
        questions = []
        for a in left:
            for b in right:
                if a["support"][0]["path"] == b["support"][0]["path"]:
                    continue
                support = a["support"] + b["support"]
                for split, join in [("sentences", "? "), ("conjunction", ", and ")]:
                    query = a["query"].rstrip("?") + join + b["query"]
                    questions.append(dict(id=a["id"]+"-"+b["id"], query=query, support=support, split=split))
    score(root, questions, follow)


def score(root, questions, follow):
    totals, anchors = {}, {}
    matrix = "--matrix" in sys.argv or "--diagnose" in sys.argv
    rounds = 6 if follow and "--pairs" not in sys.argv else 4
    singles = {i for i, q in enumerate(questions) if len({s["path"] for s in q["support"]}) == 1}
    for i, method, result in run(root, [q["query"] for q in questions], rounds, matrix, follow, singles):
        q = questions[i]
        if not q.get("support"):
            if follow or method == "integrated":
                assert result["status"] in ("unknown", "excerpts") and not result.get("claims"), result
            if method == "integrated":
                print("no asserted answer", q["id"], result["status"])
            continue
        hits = [any(c["page"] == s["path"] and s["anchor"] in c.get("excerpt", "")
                    for c in result["citations"]) for s in q["support"]]
        ok = all(hits)
        if GENERALIZATION:
            anchors.setdefault((q["split"], method), []).extend(hits)
            print("CASE", q["id"], q["split"], method, "".join(str(int(v)) for v in hits))
        totals.setdefault((q["split"], method), []).append(int(ok))
        if PARAPHRASES:
            totals.setdefault(("individual" if i in singles else "multiple", method), []).append(int(ok))
        if follow and "category" in q and q["split"] != "tuning":
            totals.setdefault((q["split"] + "/" + q["category"], method), []).append(int(ok))
        if "trace" in result:
            for s in q["support"]:
                raw = (root/s["path"]).read_text()
                line = raw[:raw.index(s["anchor"])].count("\n")+1
                ranks = [k+1 for k, (path, start, end) in enumerate(result["trace"]["pool"])
                         if path == s["path"] and start <= line <= end]
                cited = any(c["page"] == s["path"] and s["anchor"] in c["excerpt"] for c in result["citations"])
                print(q["id"], method, s["path"], line, "pool ranks", ranks, "cited", cited)
    for k, v in anchors.items():
        print(k, "individual anchors", sum(v), "/", len(v))
    for k, v in totals.items():
        print(k, "all exact anchors", sum(v), "/", len(v), "".join(map(str, v)))
    for split in sorted(set(k[0] for k in totals)):
        baseline = "current" if INTENT else "prior" if VOCABULARY else "reader" if PARAPHRASES else "transfer" if GENERALIZATION else "prior16" if follow else "previous" if matrix else "graph"
        base = totals[split, baseline]
        candidate = totals[split, "integrated"]
        wins = sum(a > b for a, b in zip(candidate, base))
        losses = sum(a < b for a, b in zip(candidate, base))
        n = wins + losses
        p = min(1, 2 * sum(math.comb(n, k) for k in range(min(wins, losses)+1)) / 2**n)
        print(split, "wins", wins, "losses", losses, "paired p", p)


if __name__ == "__main__":
    for domain in [] if PARAPHRASES else DOMAINS[:1] if "--dev" in sys.argv else DOMAINS:
        with tempfile.TemporaryDirectory() as work:
            synthetic(Path(work).resolve(), domain)
    if GENERALIZATION or "--docs" in sys.argv or "--follow-up" in sys.argv or "--pairs" in sys.argv:
        with tempfile.TemporaryDirectory() as work:
            documentation(Path(work).resolve())
