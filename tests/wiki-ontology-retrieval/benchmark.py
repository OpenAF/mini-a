"""Freeze, independently review, replay and score the Phase 5 retrieval comparison."""
import argparse
from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path
import re
import statistics
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "tests"))
from wikiDocumentationBenchmark import paired_interval


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def read(path):
    return json.loads(path.read_text())


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


def freeze(folder):
    """Materialize byte-identical tracked Markdown. No live wiki or dirty docs enter the run."""
    file = HERE / "questions.json"
    pack = read(file)
    pack["questionsHash"] = digest(file.read_bytes())
    pack["documents"] = {}
    for wiki, pages in pack["corpora"].items():
        root = folder / wiki
        root.mkdir()
        pack["documents"][wiki] = {}
        for page in pages:
            raw = subprocess.check_output(["git", "show", f"{pack['revision']}:docs/{page}"], cwd=REPO)
            (root / page).write_bytes(raw)
            pack["documents"][wiki][page] = digest(raw)
    return pack


def review_packet(pack, corpus):
    """Show every exact-term occurrence with local context. No author labels or lookup hints."""
    reviewed = []
    for q in pack["questions"]:
        key = re.compile(r"(?<![\w.-])" + re.escape(q["lookup"]["name"]) + r"(?![\w.-])", re.I)
        sources = []
        for path in pack["corpora"][q["wiki"]]:
            lines = (corpus / q["wiki"] / path).read_text().splitlines()
            selected = set()
            matches = [i for i, line in enumerate(lines) if key.search(line)]
            for i in matches:
                selected.update(range(max(0, i - 2), min(len(lines), i + 3)))
                # Give the reviewer column names as well as an isolated data row.
                for j in range(i - 1, max(-1, i - 64), -1):
                    if not lines[j].lstrip().startswith("|"):
                        break
                    if re.match(r"^\s*\|\s*[:-]+\s*\|", lines[j]):
                        selected.add(j - 1)
                        break
            if selected:
                sources.append(dict(path=path, lines=[[i + 1, lines[i]] for i in sorted(selected)]))
        reviewed.append(dict(id=q["id"], question=q["query"], sources=sources))
    return [reviewed[i:i + 5] for i in range(0, len(reviewed), 5)]


def events(file, prefix):
    return [json.loads(line[len(prefix):]) for line in file.read_text().splitlines() if line.startswith(prefix)]


def validate_review(pack, packet, review):
    """Fail closed if any label or citation does not belong to this exact frozen workload."""
    if review["questionsHash"] != pack["questionsHash"] or review["documents"] != pack["documents"]:
        raise ValueError("Review does not match the frozen questions and source bytes")
    if review["packetHash"] != digest(encode(packet)):
        raise ValueError("Review input differs")
    inputs = {q["id"]: q for batch in packet for q in batch}
    labels = {row["id"]: row for row in review["reviews"]}
    if set(labels) != set(inputs) or len(labels) != len(review["reviews"]):
        raise ValueError("Review must cover each question exactly once")
    for key, row in labels.items():
        state = row["status"]
        if row["valid"] is not True or state not in ("answerable", "unanswerable", "ambiguous"):
            raise ValueError(f"{key}: reviewer did not accept question: {row.get('reason')}")
        refs = row["refs"]
        if not isinstance(refs, list) or bool(refs) != (state == "answerable"):
            raise ValueError(f"{key}: invalid reference count")
        sources = {p["path"]: dict(p["lines"]) for p in inputs[key]["sources"]}
        for ref in refs:
            if not isinstance(ref["anchor"], str) or not ref["anchor"].strip() or ref["anchor"] not in sources.get(ref["path"], {}).get(ref["line"], ""):
                raise ValueError(f"{key}: reviewer anchor is absent from the source packet: {ref}")
    return labels


def do_review(pack, packet, log, packet_path):
    packet_path.write_bytes(encode(packet))
    env = dict(os.environ, PHASE5_REVIEW_PACKET=str(packet_path))
    with log.open("w") as stream:
        subprocess.run(["oaf", "-f", str(HERE / "review.js")], cwd=REPO, env=env, stdout=stream, stderr=subprocess.STDOUT,
                       timeout=480, check=True)
    config, = events(log, "REVIEW_CONFIG ")
    batches = events(log, "REVIEW_BATCH ")
    return dict(questionsHash=pack["questionsHash"], documents=pack["documents"], packetHash=digest(encode(packet)),
                reviewer=config, metering=[{k: batch[k] for k in ("tokens", "millis")} for batch in batches],
                reviews=[entry for batch in batches for entry in batch["reviews"]])


def utf16(text):
    return len(text.encode("utf-16-le")) // 2


def gold_ranges(pack, labels, corpus):
    """Bind reviewed anchors and table columns to exact UTF-16 source offsets."""
    ranges = {}
    for q in pack["questions"]:
        anchors, complete = set(), set()
        for ref in labels[q["id"]]["refs"]:
            path = ref["path"]
            raw = (corpus / q["wiki"] / path).read_bytes().decode("utf-8")
            lines = [text + "\n" for text in raw.split("\n")[:-1]] + [raw.rsplit("\n", 1)[-1]]
            i = ref["line"] - 1
            anchor = ref["anchor"]
            start = utf16("".join(lines[:i]))
            offset = utf16(lines[i][:lines[i].index(anchor)])
            span = (path, start + offset, start + offset + utf16(anchor))
            anchors.add(span)
            row = lines[i].rstrip("\r\n")
            if row.lstrip().startswith("|"):
                complete.add((path, start, start + utf16(row)))
                if q["lookup"].get("property") == "default":
                    for j in range(i - 1, -1, -1):
                        if not lines[j].lstrip().startswith("|"):
                            break
                        if re.match(r"^\s*\|\s*[:-]+\s*\|", lines[j]) and j > 0:
                            header = lines[j - 1].rstrip("\r\n")
                            if re.search(r"\bdefault\b", header, re.I):
                                at = utf16("".join(lines[:j - 1]))
                                complete.add((path, at, at + utf16(header)))
                            break
            else:
                complete.add(span)
        ranges[q["id"]] = dict(anchors=sorted(anchors), qualified=sorted(complete))
    return ranges


def contained(citations, span):
    path, start, end = span
    return any(c["path"] == path and c["start"] <= start < end <= c["end"] for c in citations)


def replay_citations(pack, corpus, rows):
    """Check delivered ranges independently of OpenAF, including when rescoring a saved run."""
    wikis = {q["id"]: q["wiki"] for q in pack["questions"]}
    source = {}
    for wiki, pages in pack["corpora"].items():
        for path in pages:
            data = (corpus / wiki / path).read_bytes()
            source[wiki, path] = (hashlib.sha1(data).hexdigest(), data.decode("utf-8").encode("utf-16-le"))
    verified = 0
    for row in rows:
        if wikis.get(row["id"]) != row["wiki"]:
            raise ValueError(f"{row['id']}: unexpected wiki")
        for citation in row["native"] + row["equal"]:
            revision, raw = source[row["wiki"], citation["path"]]
            start, end = citation["start"] * 2, citation["end"] * 2
            if not (0 <= start < end <= len(raw) and citation["revision"] == revision
                    and citation["text"].encode("utf-16-le") == raw[start:end]
                    and re.fullmatch(r"[a-f0-9]{40}", citation["posting"])
                    and citation["from"] == raw[:start].decode("utf-16-le").count("\n") + 1
                    and citation["to"] == raw[:end - 2].decode("utf-16-le", errors="surrogatepass").count("\n") + 1):
                raise ValueError(f"{row['id']}/{row['arm']}: invalid citation replay for {citation['path']}")
            verified += 1
    return verified


def scoring(pack, labels, gold, rows, rounds, arms):
    keys = {(r["id"], r["arm"], r["round"]): r for r in rows}
    expected = {(q["id"], arm, round) for q in pack["questions"] for arm in arms for round in range(rounds)}
    if set(keys) != expected or len(keys) != len(rows):
        raise ValueError("Missing or repeated paired measurements")
    cases = {arm: {} for arm in arms}
    supported = [q["id"] for q in pack["questions"] if labels[q["id"]]["status"] == "answerable"]
    minimum = rounds // 2 + 1
    for arm in arms:
        for q in pack["questions"]:
            key = q["id"]
            runs = [keys[key, arm, r] for r in range(rounds)]
            case = {}
            for mode in ("native", "equal"):
                for kind, spans in gold[key].items():
                    hits = [sum(contained(row[mode], span) for span in spans) for row in runs]
                    case[f"{mode}_{kind}"] = sum(hit == len(spans) for hit in hits) if spans else None
                    case[f"{mode}_{kind}_any"] = sum(hit > 0 for hit in hits) if spans else None
            case["lookupStatuses"] = dict(Counter(r.get("lookup", "off") for r in runs))
            case["unjustifiedProofs"] = sum(r["verifiedClaims"] > 0 and
                                           (not gold[key]["anchors"] or not all(contained(r["native"], span)
                                            for span in gold[key]["anchors"])) for r in runs)
            cases[arm][key] = case
    summary = {}
    for arm in arms:
        observed = [r for r in rows if r["arm"] == arm]
        timing = sorted(r["millis"] for r in observed)
        summary[arm] = {
            metric: sum(cases[arm][key][metric] >= minimum for key in supported)
            for metric in ("native_anchors", "native_anchors_any", "native_qualified",
                           "equal_anchors", "equal_anchors_any", "equal_qualified")
        }
        summary[arm].update(
            measurements=len(observed), medianMs=round(statistics.median(timing), 2),
            p95Ms=round(timing[math.ceil(0.95 * len(timing)) - 1], 2),
            meanPacketBytes=round(statistics.mean(r["packetBytes"] for r in observed)),
            meanNativeEvidenceBytes=round(statistics.mean(sum(len(c["text"].encode()) for c in r["native"]) for r in observed)),
            meanEqualEvidenceBytes=round(statistics.mean(sum(len(c["text"].encode()) for c in r["equal"]) for r in observed)),
            partial=sum(r["partial"] for r in observed),
            graphExpansions=sum(r.get("graphExpansions") or 0 for r in observed),
            graphExpansionMeasurements=sum("graphExpansions" in r for r in observed),
            stopReasons=dict(Counter(stop for r in observed for stop in r["stops"])),
            lookupStatuses=dict(Counter(r.get("lookup", "off") for r in observed)),
            unjustifiedProofs=sum(case["unjustifiedProofs"] for case in cases[arm].values()),
            inconsistent=sum(0 < cases[arm][key]["equal_qualified"] < rounds for key in supported),
        )
    paired = {}
    comparisons = [(candidate, control) for candidate in ("ontology", "scoped-ontology") if candidate in arms
                   for control in ("lexical", "graph", "unified", "graph-headroom") if control in arms]
    if "graph-headroom" in arms:
        comparisons.append(("graph-headroom", "lexical-headroom"))
    for candidate, control in comparisons:
        for metric in ("native_anchors", "native_qualified", "equal_anchors", "equal_qualified"):
            deltas = [int(cases[candidate][key][metric] >= minimum) - int(cases[control][key][metric] >= minimum)
                      for key in supported]
            paired[f"{candidate}:{control}:{metric}"] = dict(paired_interval(deltas),
                                                             gained=[key for key, d in zip(supported, deltas) if d > 0],
                                                             lost=[key for key, d in zip(supported, deltas) if d < 0])
    return dict(answerable=len(supported), reviewed=len(labels), rounds=rounds, majority=minimum,
                summary=summary, paired=paired, cases=cases, ranges=gold)


def measurement(pack, labels, corpus, output, rounds, diagnostics, score_log):
    """Run the four arms without passing any reviewer decisions to retrieval."""
    plan = corpus / "plan.json"
    log = score_log or output / "measurements.log"
    if not score_log:
        plan.write_bytes(encode(dict(pack, root=str(corpus), rounds=rounds, diagnostics=diagnostics)))
        env = {key: value for key, value in os.environ.items() if not key.startswith(("OAF_", "MINIA_"))}
        env["PHASE5_PLAN"] = str(plan)
        with log.open("w") as stream:
            subprocess.run(["oaf", "-f", str(HERE / "measure.js")], cwd=REPO, env=env, stdout=stream, stderr=subprocess.STDOUT,
                           timeout=480, check=True)
    config, = events(log, "PHASE5 config ")
    setup = events(log, "PHASE5 setup ")
    arms = ["lexical", "graph", "unified", "ontology"]
    if diagnostics:
        arms.extend(["scoped-ontology", "lexical-headroom", "graph-headroom"])
    if (config["revision"] != pack["revision"] or config["questionsHash"] != pack["questionsHash"]
            or config["documents"] != pack["documents"] or config["rounds"] != rounds or config["arms"] != arms):
        raise ValueError("Unexpected measurement configuration")
    rows = events(log, "PHASE5 sample ")
    verified = replay_citations(pack, corpus, rows)
    result = scoring(pack, labels, gold_ranges(pack, labels, corpus), rows, rounds, config["arms"])
    result.update(config=config, setup=setup, questionsHash=pack["questionsHash"], documents=pack["documents"])
    result["verifiedCitations"] = verified
    (output / "results.json").write_bytes(encode(result))
    print(json.dumps(result["summary"], indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--review", type=Path)
    parser.add_argument("--review-only", action="store_true")
    parser.add_argument("--diagnostics", action="store_true",
                        help="Also test lexical page scope and the matched graph-headroom controls")
    parser.add_argument("--score-log", type=Path, help="Rescore a saved measurement log instead of running retrieval")
    parser.add_argument("--rounds", default=3, type=int, choices=range(1, 6))
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mini-a-phase5-") as work:
        corpus = Path(work)
        pack = freeze(corpus)
        packet = review_packet(pack, corpus)
        if args.review:
            review = read(args.review)
        else:
            review = do_review(pack, packet, args.output / "review.log", args.output / "review-packet.json")
            (args.output / "review.json").write_bytes(encode(review))
        labels = validate_review(pack, packet, review)
        print(f"Independent {review['reviewer']['model']} review accepted {len(labels)} questions", flush=True)
        if args.review_only:
            return
        measurement(pack, labels, corpus, args.output, args.rounds, args.diagnostics, args.score_log)


if __name__ == "__main__":
    main()
