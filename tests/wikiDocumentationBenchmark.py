"""Summarize paired Wiki documentation runs using reviewed answer judgments."""

import argparse
import collections
import hashlib
import json
import math
import random
import re
import statistics
from pathlib import Path


def load_run(path):
    events = collections.defaultdict(list)
    for line in path.read_text().splitlines():
        if line.startswith("WIKI_BENCH "):
            _, event, payload = line.split(" ", 2)
            events[event].append(json.loads(payload))
    if not events["config"] or not events["sample"]:
        raise ValueError(f"{path}: missing config or sample events")
    return events


def percentile(values, fraction):
    if values:
        return round(sorted(values)[math.ceil(len(values) * fraction) - 1], 2)


def mean(values):
    return round(statistics.mean(values), 3) if values else None


def judgment_key(row):
    answer = row.get("answer") or {}
    text = answer.get("text") or ""
    return row["contextHash"] + ":" + hashlib.sha256(text.encode()).hexdigest()


def paired_interval(differences):
    """Conservative 95% delta interval from simultaneous Wilson bounds."""
    positive = sum(value > 0 for value in differences)
    negative = sum(value < 0 for value in differences)
    n = len(differences)
    z = statistics.NormalDist().inv_cdf(0.9875)

    def wilson(count):
        estimate = count / n
        center = estimate + z*z / (2*n)
        radius = z * math.sqrt(estimate*(1-estimate)/n + z*z/(4*n*n))
        scale = 1 + z*z / n
        return (center - radius) / scale, (center + radius) / scale

    p_low, p_high = wilson(positive)
    n_low, n_high = wilson(negative)
    discordant = positive + negative
    p_value = min(1, 2 * sum(math.comb(discordant, i) for i in range(min(positive, negative) + 1)) / 2**discordant)
    return {
        "gain": positive, "loss": negative, "n": n,
        "delta": round((positive - negative) / n, 3),
        "approximate95": [round(p_low - n_high, 3), round(p_high - n_low, 3)],
        "mcnemarExactP": round(p_value, 4),
    }


def token_interval(candidate, control):
    """Paired bootstrap for estimated delivered context, not billed cost."""
    rng = random.Random(26)
    ratios = []
    for _ in range(5000):
        pair = rng.choices(range(len(control)), k=len(control))
        denominator = sum(control[i] for i in pair)
        if denominator:
            ratios.append(1 - sum(candidate[i] for i in pair) / denominator)
    if not ratios:
        return None
    return [percentile(ratios, 0.025), percentile(ratios, 0.975)]


def paired_usage_interval(candidate, control, judgments, iterations=5000):
    """Bootstrap answer-token savings per grounded answer on complete matched reports."""
    indexed = {row["id"]: row for row in control}
    pairs = []
    for row in candidate:
        other = indexed.get(row["id"])
        if not other:
            raise ValueError("unpaired token rows")
        measurements = []
        for sample in (row, other):
            answer = sample.get("answer") or {}
            tokens = (answer.get("tokens") or {}).get("total")
            verdict = judgments.get(judgment_key(sample))
            if answer.get("error") or tokens is None or verdict is None:
                return None
            measurements.extend([tokens, int(verdict["grounded"])])
        pairs.append(measurements)
    rng = random.Random(26)
    savings = []
    for _ in range(iterations):
        a, correct_a, b, correct_b = map(sum, zip(*rng.choices(pairs, k=len(pairs))))
        if correct_a and correct_b and b:
            savings.append(1 - (a / correct_a) / (b / correct_b))
    return [percentile(savings, 0.025), percentile(savings, 0.975)] if savings else None


def summarize(rows, judgments):
    usable = [row for row in rows if row["expected"]]
    supported = [row for row in rows if row.get("answer") and not row["answer"]["error"]]
    complete = [judgments[judgment_key(row)] for row in supported if judgment_key(row) in judgments]
    answerable = [judgments[judgment_key(row)] for row in usable if judgment_key(row) in judgments]
    cited = [judgment["citationsCorrect"] for judgment in complete if judgment["citationsCorrect"] is not None]
    unanswerable = [judgments[judgment_key(row)] for row in rows if not row["expected"] and judgment_key(row) in judgments]
    reported = [row["answer"]["tokens"] for row in supported if row["answer"]["tokens"]]
    ranges = [item["intact"] for row in rows for item in row["evidence"]]
    retrieval = [row["retrievalMillis"] + row["embeddingMillis"] for row in rows]
    end_to_end = [row["retrievalMillis"] + row["embeddingMillis"] + row["answer"]["millis"] for row in supported]
    return {
        "n": len(rows),
        "judged": len(complete),
        "grounded": sum(judgment["grounded"] for judgment in complete) if complete else None,
        "answerableWithCompleteCitations": [sum(judgment["grounded"] for judgment in answerable), len(answerable)] if answerable else None,
        "answersWithCorrectCitations": [sum(cited), len(cited)],
        "explicitAbstentions": sum(judgment["grounded"] for judgment in unanswerable) if unanswerable else None,
        "evidenceRecall": mean([row["recalled"] / row["expected"] for row in usable]),
        "sourceRanges": [sum(ranges), len(ranges)],
        "unmatchedExcerptsMean": mean([row["unmatched"] for row in rows]),
        "contextTokensEstimatedMean": mean([row["contextSize"] for row in rows]),
        "retrievalMs": [percentile(retrieval, 0.50), percentile(retrieval, 0.95)],
        "endToEndMs": [percentile(end_to_end, 0.50), percentile(end_to_end, 0.95)],
        "reportedAnswerTokens": {"reports": len(reported), **{
            field: sum(tokens.get(field, 0) for tokens in reported) for field in ("prompt", "completion")
        }},
        "generationReuses": sum(row["reused"] for row in supported),
        "unavailable": sum("source-unavailable" in row.get("stopReasons", []) for row in rows),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--judgments", type=Path)
    parser.add_argument("--review", action="store_true", help="print answers grouped by identical prompts")
    args = parser.parse_args()
    events = load_run(args.run)
    rows = events["sample"]
    if args.review:
        groups = collections.defaultdict(list)
        for row in rows:
            groups[judgment_key(row)].append(row)
        for digest, group in groups.items():
            first = group[0]
            print(first["id"], digest, ", ".join(sorted(row["arm"] for row in group)))
            if first.get("answer"):
                print(first["answer"]["text"])
                cited = set(re.findall(r"\bS\d+\b", first["answer"]["text"] or ""))
                print("Cited:", [(e["id"], e["path"], e["start"], e["end"]) for e in first["evidence"] if e["id"] in cited])
            print()
        return
    judgments = json.loads(args.judgments.read_text()) if args.judgments else {}
    ids = {row["id"] for row in rows}
    by_arm = collections.defaultdict(dict)
    for row in rows:
        if row["id"] in by_arm[row["arm"]]:
            raise ValueError(f'duplicate paired row {row["id"]}/{row["arm"]}')
        by_arm[row["arm"]][row["id"]] = row
    if any(ids != set(samples) for samples in by_arm.values()):
        raise ValueError("unpaired rows")
    categories = sorted({row["category"] for row in rows})
    results, comparisons = {}, {}
    for arm, samples in by_arm.items():
        values = list(samples.values())
        results[arm] = {"overall": summarize(values, judgments), **{
            category: summarize([row for row in values if row["category"] == category], judgments)
            for category in categories
        }}
        if arm == "graph":
            continue
        controls = ["graph", "fixed", "no-concepts", "no-communities"] if arm == "full" else ["graph"]
        comparisons[arm] = {}
        for control in controls:
            category_pairs = {}
            for category in ["overall", "paraphrase"]:
                pairs = [(row, by_arm[control][row["id"]]) for row in values
                         if category == "overall" or row["category"] == category]
                keys = [(judgment_key(a), judgment_key(b)) for a, b in pairs]
                differences = [int(judgments[a]["grounded"]) - int(judgments[b]["grounded"])
                               for a, b in keys if a in judgments and b in judgments]
                category_pairs[category] = {
                    "grounded": paired_interval(differences) if differences else None,
                    "answerTokenSavingsPerGrounded95": paired_usage_interval(
                        [a for a, _ in pairs], [b for _, b in pairs], judgments
                    ) if pairs else None,
                    "contextReductionBootstrap95": token_interval(
                        [a["contextSize"] for a, _ in pairs], [b["contextSize"] for _, b in pairs]
                    ) if pairs else None,
                }
            comparisons[arm][control] = category_pairs
    print(json.dumps({"config": events["config"][0], "results": results, "paired": comparisons}, indent=2))


if __name__ == "__main__":
    main()
