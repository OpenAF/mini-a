"""Score frozen synthetic answers against the independently reviewed source sets."""
import json
import re
from pathlib import Path
from wikiDocumentationBenchmark import load_run, paired_interval, paired_usage_interval, summarize, judgment_key

base = Path(__file__).parent
root = base / "results/wiki-ontology"
fixture = json.loads((base / "fixtures/wiki-retrieval-v2/ontology-screen.json").read_text())
answers = ["Lynx", "P81", "M49", "Cedar", "Larch", "violet", "linen", "amber",
           "Brisa", "Dara", "Ria", "Ines", "Tomas", "Ines", "after sunset|21:15", "fortnight", "G17"]
runs = {}


def judge(row):
    """Require the result and the exact set of intact source pages in citations."""
    index = int(row["id"].removeprefix("held-out"))
    expected = {key + ".md" for key in fixture["held-out"][index][2:]}
    answer = row["answer"]
    assert answer["tokens"] and not answer["error"]
    text = answer["text"]
    abstained = text.strip().lower().rstrip(".") == "insufficient evidence"
    cited = set(re.findall(r"\bS\d+\b", text))
    paths = {e["id"]: e["path"] for e in row["evidence"] if e["intact"]}
    correct = bool(cited) and {paths.get(key) for key in cited} == expected
    grounded = abstained if not expected else correct and bool(re.search(answers[index], text, re.I))
    return {"grounded": grounded, "citationsCorrect": None if abstained else correct and grounded}


events = load_run(root / "v2-held-out.jsonl")
experiment = events["experiment"][0]
for row in events["sample"]:
    runs.setdefault(row["arm"], []).append(row)
for policy in ("graph", "preserve", "manage"):
    runs["dream-" + policy] = load_run(root / f"v2-{policy}.jsonl")["sample"]

pair = load_run(root / "reduced-pair.jsonl")
for row in pair["sample"]:
    runs.setdefault("reduced-" + row["arm"], []).append(row)

scores = {}
for arm, rows in runs.items():
    judgments = {judgment_key(r): judge(r) for r in rows}
    assert [r["id"] for r in rows] == [f"held-out{i}" for i in range(len(fixture["held-out"]))]
    metrics = summarize(rows, judgments)
    control = runs[("dream-" if arm.startswith("dream-") else "reduced-" if arm.startswith("reduced-") else "") + "graph"]
    metrics["paired"] = paired_interval([int(judge(r)["grounded"]) - int(judge(c)["grounded"])
                                         for r, c in zip(rows, control)])
    metrics["answerTokenSavingsPerGrounded95"] = paired_usage_interval(
        rows, control, {judgment_key(r): judge(r) for r in rows + control})
    uses_vectors = arm in {"combined", "vectors", "reduced-pair", "reduced-vectors"} or arm.startswith("without-") and arm != "without-vectors"
    usage = (pair["experiment"][0] if arm.startswith("reduced-") else experiment)["usage"]
    embedding = sum(u["prompt"] for u in usage) if uses_vectors else 0
    tokens = sum(r["answer"]["tokens"]["total"] for r in rows)
    metrics["embeddingTokens"] = embedding
    metrics["tokensPerGrounded"] = round((tokens + embedding) / metrics["grounded"], 1)
    # Report usage separately so provider-specific pricing can be applied externally.
    source = sum(u["prompt"] for u in usage[:-len(rows)]) if uses_vectors else 0
    monthly = (embedding - source) * 1000 / len(rows) + source / 12 + source * 10 / len(fixture["pages"] | fixture["records"])
    correct = metrics["grounded"] * 1000 / len(rows)
    metrics["amortizedEmbeddingTokensPerGrounded"] = round(monthly / correct, 2)
    metrics["answerTokensPerGrounded"] = round(tokens / metrics["grounded"], 2)
    scores[arm] = metrics
    print(arm, metrics["grounded"], metrics["answersWithCorrectCitations"], metrics["tokensPerGrounded"],
          metrics["paired"]["mcnemarExactP"], metrics["retrievalMs"])

(root / "scores.json").write_text(json.dumps(scores, indent=2) + "\n")

# These labels cover the named prose instances, hierarchy and directed links.
# They exclude attributes, record columns and ungrounded world knowledge.
labels = json.loads((base / "fixtures/wiki-retrieval-v2/ontology-labels.json").read_text())
facts = experiment["facts"]
quality = {}


def measure(kind, predicted, expected):
    hits = len(predicted & expected)
    quality[kind] = {"hits": hits, "predicted": len(predicted), "expected": len(expected),
                     "precision": hits / len(predicted) if predicted else None, "recall": hits / len(expected)}


for kind in ("instance", "subtype"):
    measure(kind, {(page, obj) for page, _, predicate, obj in facts if predicate == kind},
            set(labels[kind].items()))
measure("relations", {(subject, predicate, obj) for _, subject, predicate, obj in facts
                      if predicate not in ("instance", "subtype")}, set(map(tuple, labels["relations"])))
measure("aliases", {(predicate, other) for predicate, group in experiment["aliases"].items()
                    for other in group if other != predicate}, set(map(tuple, labels["aliases"])))
(root / "extraction.json").write_text(json.dumps(quality, indent=2) + "\n")
