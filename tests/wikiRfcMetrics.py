"""Offline evaluation of RFC 9110–9114 checkpoints. Never send this reference set to inference.

Run with a local public-corpus wiki directory and its corresponding raw checkpoint JSON.
The registry is closed only for the specified relations. These scores are not an
estimate of all possible facts in standards prose. Duplicate citations count once.
"""
import argparse
import hashlib
import json
from pathlib import Path
import random
import re


def digest(s, algorithm="sha1"):
    return hashlib.new(algorithm, s.encode()).hexdigest()


def read_index(root):
    """Read the actual pinned passage order, checking each full UTF-8 slice."""
    base = root / ".mini-a-wiki-serving"
    active = json.loads((base / "current.json").read_text())
    base = base / active["generation"]

    def records(kind):
        result = {}
        for file in (base / "catalogue" / kind).glob("*.json"):
            result.update(json.loads(file.read_text())["upsert"])
        return result

    passages = records("passages")
    documents = {}
    evidence = {}
    for name, page in sorted(records("pages").items()):
        if not re.fullmatch(r"rfc911[0-4]\.md", name):
            continue
        text = (base / "blocks" / (page["revision"] + ".md")).read_bytes().decode()
        documents[name] = text
        for key in page["passageIds"]:
            p = passages[key]
            excerpt = text[p["charStart"]:p["charEnd"]]
            assert digest(excerpt) == p["textHash"] and key not in evidence
            evidence[key] = (name, excerpt)
    assert len(documents) == 5 and len(evidence) == 2324
    return documents, evidence


def registry(documents):
    """Independent source oracle. Read ABNF imports and code names, not discovery rows."""
    gold = set()
    for doc in documents.values():
        for line in doc.splitlines():
            left, sep, right = line.partition("= <")
            if sep and ", see [" in right and "], Section " in right:
                gold.add((left.strip(), "references", right.split(", see [")[1].split("]")[0]))
    text = " ".join(documents["rfc9110.md"].split())
    for code, name in re.findall(r"The (\d{3}) \(([^)]+)\) status code", text):
        gold.add((code, "hasName", name))
    assert len(gold) == 67, "Check the corpus version before comparing scores"
    return gold


def names(row):
    return row.get("subjectLabel", row["subject"]), row["predicate"], row.get("objectLabel", row["object"])


def registry_prediction(triple):
    """Give previous indexes full credit for a code and name stored in one class label."""
    subject, predicate, obj = triple
    if predicate == "statusClass" and re.fullmatch(r"\d{3} .+", subject):
        code, name = subject.split(" ", 1)
        return code, "hasName", name
    if predicate in ("references", "hasName"):
        return triple


# One independently read fact per passage, sampled before inspecting run results.
# Each fact requires the original passage as evidence. Read the English prompts
# to check semantic equivalents when introducing another predicate vocabulary.
QUESTIONS = [
    ("HEAD", "shouldMirrorHeadersOf", "GET"),
    ("301", "hasName", "Moved Permanently"),
    ("Standards-defined names", "haveStatus", "permanent"),
    ("412", "hasName", "Precondition Failed"),
    ("2147483648", "represents", "infinity"),
    ("stored response validation", "mustSendIfProvided", "entity tags"),
    ("unqualified private response directive", "forbidsStorageBy", "shared cache"),
    ("HTTP caching", "hasSecurityConsiderationsIn", "HTTP Semantics"),
    ("whitespace before first header", "requiresRejectionOrRemovalOf", "whitespace-preceded lines"),
    ("CONNECT", "requiresRequestTarget", "host and port"),
    ("connection management", "includes", "maintaining the state of current connections"),
    ("multiple outstanding requests", "requiresOrderingBy", "order sent"),
    ("Field section compression", "produces", "field block"),
    ("GOAWAY sender", "canDiscardFramesAbove", "last stream"),
    ("WINDOW_UPDATE", "hasIncrementWidth", "31-bit"),
    ("HTTP/2", "forbids", "Generic stream compression"),
    ("cacheable pushed responses", "mayBeStoredBy", "client with an HTTP cache"),
    ("push stream", "shouldReadBeforeAborting", "push stream header"),
    ("extension negotiation", "mayUse", "setting"),
    ("REFUSED_STREAM", "mapsTo", "H3_REQUEST_REJECTED"),
]


def audit_questions(state, documents, evidence):
    """Measure citation-specific recall on a small, exploratory sample."""
    rng = random.Random(9114)
    selected = []
    for name in sorted(documents):
        population = [k for k, (page, excerpt) in evidence.items() if page == name and len(excerpt) >= 450]
        selected.extend(sorted(rng.sample(population, 4), key=population.index))
    hits = 0
    for key, target in zip(selected, QUESTIONS):
        rows = [names(r) for r in state["observations"] if r.get("passage", {}).get("passageId") == key
                and r["predicate"] != "mentions"]
        found = target in rows or any(registry_prediction(row) == target for row in rows)
        hits += int(found)
        print(evidence[key][0], digest(evidence[key][1]), target, found, rows)
    print("Passage-specific recall", hits, "/", len(QUESTIONS))


def audit_trace(trace, state, gold):
    """Audit optional local OpenAI chat traces without trusting receipt counters."""
    run = state["exploration"]
    seen = []
    raw = set()
    for line in trace.read_text().splitlines():
        request, response = json.loads(line)
        user = json.loads(request["messages"][-1]["content"])
        for item in user["evidence"]:
            assert set(item) == {"id", "excerpt"}, "unexpected hint or candidate in prompt"
            i = item["id"]
            assert item["excerpt"] == run["samples"][i]["excerpt"]
            seen.append(i)
        choice = response["choices"][0]
        assert choice["finish_reason"] == "stop"
        for c in json.loads(choice["message"]["content"])["claims"]:
            if c["predicate"] in ("hasName", "references"):
                raw.add((c["subject"], c["predicate"], c["object"]))
    assert sorted(set(seen)) == sorted(run["seen"]) == list(range(len(run["samples"])))
    print("Passages sent to model", len(seen), "unique", len(set(seen)))
    print("Raw registry matches", len(raw & gold), "of", len(raw), "distinct registry proposals")


def audit(wiki, state, trace=None, scan_receipt=None):
    documents, evidence = read_index(wiki)
    gold = registry(documents)
    if trace:
        audit_trace(trace, state, gold)
    if state.get("passageScan"):
        visited = set()
        rounds = state["rounds"]
        if scan_receipt:
            receipt = json.loads(scan_receipt.read_text())
            assert receipt["runId"] == state["runId"] and receipt["passageCoverage"]["complete"]
            rounds = receipt["rounds"]
        for row in rounds:
            window = row.get("passageWindow")
            if not window:
                continue
            assert row["ok"] and not window["excluded"]
            page = next(n for n in documents if row["tool"] == "page-" + digest(n, "sha256")[:24])
            ids = [key for key, (name, _) in evidence.items() if name == page][window["start"]:window["end"]]
            assert digest(json.dumps(ids, separators=(",", ":")), "sha256") == window["digest"]
            assert not visited.intersection(ids)
            visited.update(ids)
        assert visited == set(evidence)
    for layer in ("structure", "exploration", "combined"):
        rows = [r for r in state["observations"] if layer == "combined" or r["method"] == layer]
        predictions = {registry_prediction(names(r)) for r in rows} - {None}
        hits = len(predictions & gold)
        print(layer, dict(tp=hits, fp=len(predictions - gold), fn=len(gold - predictions),
                          recall=hits / len(gold), precision=hits / len(predictions) if predictions else None))
    audit_questions(state, documents, evidence)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wiki", type=Path)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--trace", type=Path)
    parser.add_argument("--scan-receipt", type=Path)
    args = parser.parse_args()
    audit(args.wiki, json.loads(args.checkpoint.read_text()), args.trace, args.scan_receipt)
