"""Offline evaluation only. The inference runner receives no labels or scores."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from round3 import (HERE, canonical, check, checkpoint, deterministic, measure,
                    model, receipts, reviewed, rfc, score)


def contrast(folder):
    """Count all non-topic predictions in a second transfer set, including unexpected ones."""
    labels = json.loads((HERE / "contrast.json").read_text())
    for name in labels:
        page = name + ".md"
        assert (folder / "wiki" / page).read_bytes() == (HERE / "contrast" / page).read_bytes()
    truth, controls = ({canonical(p, *t) for p in labels for t in labels[p][kind]}
                       for kind in ("positive", "negative"))
    assert not truth & controls
    actual = {canonical(Path(r["page"]).stem, r.get("subjectLabel", r["subject"]),
                        r["predicate"], r.get("objectLabel", r["object"]))
              for r in checkpoint(folder)["observations"]
              if r["predicate"] not in ("mentions", "covers", "describes")}
    return dict(allFacts=score(actual, truth), controls=len(controls), negativeHits=len(controls & actual),
                missing=sorted(truth - actual), unexpected=sorted(actual - truth))


def message_batches(samples, goal, prompt, wanted):
    """Recover the exact ID ranges that produced the recorded request hashes."""
    def encode(data):
        return json.dumps(data, ensure_ascii=False, separators=(",", ":"))

    def escaped(text):
        return encode(text)[1:-1].encode()

    initial = encode([dict(role="system", content=prompt), dict(role="user", content="")])[:-3].encode()
    initial += escaped(encode(dict(goal=goal, evidence=[]))[:-2])
    entries = [escaped(encode(dict(id=i, excerpt=s["excerpt"]))) for i, s in enumerate(samples)]
    matches = {}
    for start in range(len(entries)):
        digest = hashlib.sha256(initial)
        for end in range(start, min(start + 32, len(entries))):
            if end > start:
                digest.update(b",")
            digest.update(entries[end])
            message = digest.copy()
            message.update(b']}"}]')
            key = message.hexdigest()
            if key in wanted:
                matches[key] = (start, end + 1)
    assert matches.keys() == wanted, len(wanted - matches.keys())
    return matches


def verify_requests(folder, state, history):
    """Credit only whole, successful batches, never retries or unsubmitted reservations."""
    prompt = json.loads((HERE / "round4-prompts.json").read_text())[folder.name.split("-")[0]]
    hashes = []
    batches = {}
    for line in (folder / "log").read_text().splitlines():
        if line.startswith("HASH "):
            hashes.append(line.split()[1])
        elif line.startswith("RESULT "):
            generation = json.loads(line[7:])["receipt"]["generation"]
            if hashes or generation not in batches:
                batches[generation] = hashes
            hashes = []
    assert not hashes and batches.keys() == history.keys()
    recorded = {key for group in batches.values() for key in group}
    scan = state["exploration"]
    spans = message_batches(scan["samples"], state["goal"], prompt, recorded)
    successful = []
    dispatches = []
    for generation, turn in history.items():
        keys = batches[generation]
        rounds = [r for r in turn["rounds"] if r["source"] == "@model"]
        assert turn["traffic"]["requests"] <= len(keys) <= len(rounds)
        assert not any(r["ok"] for r in rounds[len(keys):])
        for r, key in zip(rounds, keys):
            start, end = spans[key]
            dispatches.append([start, end, r["ok"]])
            if r["ok"]:
                successful.extend(range(start, end))
        assert len(set(successful)) == turn["passageCoverage"]["modelExamined"]
    assert set(successful) == set(scan["seen"])
    return dict(matched=len(dispatches), distinct=len(recorded), successful=sum(b[2] for b in dispatches),
                distinctSeen=len(set(successful)), digest=hashlib.sha256(json.dumps(dispatches).encode()).hexdigest())


def scan(folder, audit):
    """Check all saved posting identities and bytes, even on a partial run."""
    root = folder.parent
    result = check(folder, "rfc", root)
    history = receipts(folder)
    seen = 0
    generations = result["generations"] = []
    for turn in history.values():
        reviewed_count = turn["passageCoverage"]["modelExamined"]
        calls, requests = turn["modelCalls"], turn["traffic"]["requests"]
        reserved = turn["budget"]["childTokens"]
        assert seen <= reviewed_count and requests <= calls <= 54
        assert reserved == calls * (16384 + 2048) <= 1048576
        generations.append(dict(calls=calls, requests=requests, reserved=reserved,
                                reviewed=reviewed_count - seen, stop=turn.get("incompleteReason", turn["reason"])))
        seen = reviewed_count
    result["requests"] = sum(row["requests"] for row in generations)
    state = checkpoint(folder)
    assert state["started"] == turn["generation"]
    assert deterministic(folder) == deterministic(root / "after-snapshot")
    result["requestCheck"] = verify_requests(folder, state, history)
    x = state["exploration"]
    ids = []
    order = []
    for sample in x["samples"]:
        p = sample["passage"]
        assert hashlib.sha1(sample["excerpt"].encode()).hexdigest() == p["textHash"]
        ids.append((p["passageId"], p["textHash"]))
        # IDs include the wiki identity. Compare locations and digests across independent wikis.
        order.append((sample["page"], p["charStart"], p["charEnd"], p["textHash"]))
    _, evidence = rfc_index(folder)
    expected = [(key, hashlib.sha1(text.encode()).hexdigest()) for key, (_, text) in evidence.items()]
    assert Counter(expected) == Counter(ids)
    assert len(set(ids)) == result["coverage"]["total"]
    result["evidenceOrder"] = hashlib.sha256(json.dumps(order).encode()).hexdigest()
    assert all(0 <= i < len(ids) for i in x["seen"])
    assert len(set(x["seen"])) == len(x["seen"]) == seen
    result["pending"] = turn["exploration"]["sampleCoverage"]["remaining"]
    assert result["pending"] == len(ids) - seen
    if result["coverage"]["modelComplete"]:
        assert not result["pending"] and state["status"] == "completed"
    result["frozen"] = rfc(folder, next(iter(history.values())))
    if audit:
        rows = audit[folder.name]
        result["reviewed"] = reviewed(folder, rows)
        # Bind final-verifier replay to both the stored spans and the adjudicated decisions.
        replay, = [json.loads(line[6:]) for line in (folder / "recheck").read_text().splitlines()
                   if line.startswith("CHECK ")]
        assert Counter(replay["accepted"]) == Counter(r[-1] for r in rows if r[0] != "excluded")
        assert Counter(map(tuple, replay["rejected"])) == Counter(
            tuple(r[1:5] + [r[-1]]) for r in rows if r[0] == "excluded")
        result["verified"] = len(replay["accepted"])
    return result


def rfc_index(folder):
    """Use the frozen independent index reader and its original offsets."""
    from wikiRfcMetrics import read_index
    return read_index(folder / "wiki")


def evaluate(root, models, audit):
    results = measure(root, False, audit)
    for version in ("before", "after"):
        results[version + "-contrast"] = contrast(root / "contrast" / (version + "-blind"))
    if not models:
        return results
    for mode in ("before", "selected", "full", "direct"):
        if mode == "full" and not (root / "full-main").exists():
            continue
        paired = mode in ("before", "selected")
        for role in ("main", "lc"):
            name = mode + "-" + role
            results[name] = (model if paired else scan)(root / name, audit)
        left, right = (results[mode + "-" + role] for role in ("main", "lc"))
        if paired:
            assert all(t["requests"] == len(t["promptHashes"]) == 3 for t in (left, right))
            assert left["promptHashes"] == right["promptHashes"]
        else:
            assert left["evidenceOrder"] == right["evidenceOrder"]
            assert left["promptHashes"][0] == right["promptHashes"][0]
            if audit:
                additions = {tuple(row[2:5]) for role in ("main", "lc")
                             for row in audit[mode + "-" + role] if row[0] == "new"}
                results[mode + "-distinctNew"] = len(additions)
    assert results["before-main"]["promptHashes"] == results["selected-main"]["promptHashes"]
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("--models", action="store_true")
    parser.add_argument("--review", action="store_true")
    args = parser.parse_args()
    audit = json.loads((HERE / "round4-review.json").read_text()) if args.review else None
    print(json.dumps(evaluate(args.inputs, args.models, audit), indent=2))
