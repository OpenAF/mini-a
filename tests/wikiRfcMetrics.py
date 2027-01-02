"""Offline evaluation of RFC 9110–9114 checkpoints. Never send this reference set to inference.

Run with a local public-corpus wiki directory and its corresponding raw checkpoint JSON.
The registry is closed only for the specified relations. These scores are not an
estimate of all possible facts in standards prose. Duplicate citations count once.
"""
import argparse
from collections import Counter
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


# A second sample, annotated from the source before inspecting predictions.
# One entry per explicit normative clause, including coordinated duties.
# A clipped subject and an unfinished list are not standalone rules.
# The opening words identify the full sentence, including its conditions.
RULES = {
    365: [("An origin server", "origin server", "ShouldNot", "generate"),
          ("An origin server", "origin server", "Should", "limit")],
    334: [("The origin server", "origin server", "MustNot", "wait")],
    371: [("Authentication parameters", "parameter name", "Must", "occur")],
    316: [("A client SHOULD NOT", "client", "ShouldNot", "generate"),
          ("An origin server", "origin server", "ShouldNot", "rely")],
    1097: [("They are advisory", "caches", "May", "implement")],
    193: [("Unless the connection", "origin server", "Must", "reject"),
          ("In particular, a request", "request", "Must", "be")],
    1070: [("A cache MUST", "cache", "Must", "interpret")],
    1858: [("An intermediary that receives", "intermediary", "Must", "remove"),
           ("Where multiple tenants", "server", "Must", "ensure")],
    1117: [("A shared cache MUST NOT", "shared cache", "MustNot", "reuse"),
           ("A sender MUST NOT", "sender", "MustNot", "generate"),
           ("A cache MUST ignore", "cache", "Must", "ignore")],
    1036: [("Caches in this situation", "Caches", "May", "omit"),
           ("Caches in this situation", "Caches", "Should", "limit"),
           ("Implementations MAY", "Implementations", "May", "omit")],
    1500: [("Implementations MUST", "Implementations", "Must", "ignore")],
    2184: [],
}


# A separate stratified sample selected after freezing the extractor. Include
# bullet items, pronouns and passive clauses. Exclude metasyntax and a list
# whose members are outside the passage.
STRATIFIED = {
    456: [("When an origin server receives", "origin server", "Must", "evaluate")],
    616: [("If the client has", "client", "May", "repeat"),
          ("The server SHOULD generate", "server", "Should", "generate")],
    153: [("A sender MUST NOT", "sender", "MustNot", "generate"),
          ("Recipients of a timestamp", "Recipients", "Must", "interpret")],
    1053: [("Although all date formats", "cache recipient", "Should", "match"),
           ("If a cache recipient's", "recipient", "Must", "represent"),
           ("A cache recipient MUST", "cache recipient", "MustNot", "allow"),
           ("A cache recipient SHOULD", "cache recipient", "Should", "consider")],
    1046: [("When more than one suitable", "cache", "Must", "use"),
           ("A cache without a clock", "cache", "Must", "revalidate"),
           ("When a cache receives", "cache", "MustNot", "use")],
    1082: [("If a request contains an If-Modified-Since", "cache", "Should", "use")],
    1235: [("When an origin server receives", "origin server", "Must", "ignore"),
           ("A server MUST accept", "server", "Must", "accept")],
    1249: [("Although the status-line", "recipients", "May", "parse")],
    1202: [],
    1715: [("If a PING frame", "recipient", "Must", "respond"),
           ("Receipt of a PING frame", "Receipt", "Must", "be")],
    1944: [],
    1667: [("A server MUST NOT explicitly", "server", "MustNot", "set"),
           ("A server MAY choose", "server", "May", "choose"),
           ("A server MAY choose", "value", "Must", "be"),
           ("A client MUST treat", "client", "Must", "treat")],
    2041: [("Endpoints MUST NOT", "Endpoints", "MustNot", "initiate"),
           ("Clients MAY establish", "Clients", "May", "establish")],
    2004: [("A client MUST send", "client", "Must", "send"),
           ("On a given stream", "receipt", "Must", "be")],
    2173: [("An implementation MUST ensure", "implementation", "Must", "ensure"),
           ("The anti-replay mitigations", "mitigations", "Must", "be")],
}


def audit_rules(state, documents, evidence):
    """Score only the normative vocabulary. Check citation scope for every rule."""
    population = [i for i, (_, text) in enumerate(evidence.values()) if re.search(r"\b(MUST|SHOULD|MAY)\b", text)]
    assert random.Random(3301).sample(population, 12) == list(RULES)
    rng = random.Random(74121)
    pages = [page for page, _ in evidence.values()]
    assert [i for page in sorted(documents) for i in rng.sample(
        [j for j in population if j not in RULES and pages[j] == page], 3)] == list(STRATIFIED)
    positions = {key: i for i, key in enumerate(evidence)}
    predictions = set()
    counts = dict(total=0, conditional=0, exception=0)
    for row in state["observations"]:
        if not row["predicate"].startswith("scoped"):
            continue
        rule, passage = row["rule"], row["passage"]
        key = passage["passageId"]
        page, excerpt = evidence[key]
        start, end = rule["charStart"], rule["charEnd"]
        marker = "modal" if "modal" in rule else "verb"
        assert passage["charStart"] <= start <= rule[marker + "Start"] < end <= passage["charEnd"]
        scope = documents[page][start:end]
        assert scope in excerpt and digest(scope) == rule["textHash"]
        assert row["subjectLabel"] in scope and row["objectLabel"] in scope
        assert documents[page][rule[marker + "Start"]:end].startswith(rule[marker])
        assert rule.get("negative", False) == ("Not" in row["predicate"])
        assert row["support"] == "candidate"
        counts["total"] += 1
        for flag in ("conditional", "exception"):
            counts[flag] += int(rule[flag])
        if rule.get("modal") in ("MUST", "SHOULD", "MAY"):
            predictions.add((positions[key], *names(row), " ".join(scope.split())))
    print("Rule citations", counts)
    passages = list(evidence.values())
    for name, targets in (("Normative sample", RULES), ("Stratified sample", STRATIFIED)):
        expected = set()
        for i, labels in targets.items():
            text = " ".join(passages[i][1].split())
            for opening, actor, strength, action in labels:
                assert text.count(opening) == 1, (i, opening)
                sentence = re.split(r"\.(?= |$)", text[text.index(opening):], maxsplit=1)[0] + "."
                expected.add((i, actor, "scoped" + strength, action, sentence))
        actual = {item for item in predictions if item[0] in targets}
        hits = len(expected & actual)
        print(name, dict(tp=hits, fp=len(actual - expected), fn=len(expected - actual),
                         recall=hits / len(expected), precision=hits / len(actual) if actual else None))
        for label, rows in (("miss", expected - actual), ("extra", actual - expected)):
            print(label, sorted(item[:4] for item in rows))


def trace_check(claim, visible):
    """Diagnose the named-field benchmark only. Host validation remains authoritative."""
    a, b = claim["from"], claim["to"]
    if a not in visible or b not in visible:
        return "unknown ID"
    labels = claim["subject"], claim["object"]
    if any(not s or s.strip() != s or len(s) > 96 or re.search(r"[<>\x00-\x1f]", s) for s in labels):
        return "invalid label"
    p = claim["predicate"]
    if (len(p) > 64 or p.lower() in ("constructor", "prototype") or
            not re.fullmatch(r"[a-z][a-z0-9]*(?: [a-z][a-z0-9]*)+|[A-Za-z0-9][A-Za-z0-9_-]*", p)):
        return "invalid predicate"
    if not 0 <= claim["confidence"] <= 1:
        return "invalid confidence"
    missing = [field for field, key in (("subject", a), ("object", b))
               if not re.search(r"(?<![\w-])" + re.escape(claim[field]) + r"(?![\w-])", visible[key], re.ASCII)]
    if missing:
        return "missing " + " and ".join(missing)
    if a == b and labels[0] == labels[1]:
        return "self-link"
    return "cross-excerpt" if a != b else "literal pair requiring statement validation"


def audit_trace(trace, state, gold):
    """Audit optional local OpenAI chat traces without trusting receipt counters."""
    run = state["exploration"]
    seen = []
    raw = set()
    checks = Counter()
    for line in trace.read_text().splitlines():
        request, response = json.loads(line)
        user = json.loads(request["messages"][-1]["content"])
        visible = {}
        for item in user["evidence"]:
            assert set(item) == {"id", "excerpt"}, "unexpected hint or candidate in prompt"
            i = item["id"]
            assert item["excerpt"] == run["samples"][i]["excerpt"]
            visible[i] = item["excerpt"]
            seen.append(i)
        choice = response["choices"][0]
        assert choice["finish_reason"] == "stop"
        for c in json.loads(choice["message"]["content"])["claims"]:
            checks[trace_check(c, visible)] += 1
            if c["predicate"] in ("hasName", "references"):
                raw.add((c["subject"], c["predicate"], c["object"]))
    assert sorted(set(seen)) == sorted(run["seen"]) == list(range(len(run["samples"])))
    print("Passages sent to model", len(seen), "unique", len(set(seen)))
    print("Proposal diagnostics", dict(checks))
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
    audit_rules(state, documents, evidence)
    audit_questions(state, documents, evidence)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wiki", type=Path)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--trace", type=Path)
    parser.add_argument("--scan-receipt", type=Path)
    args = parser.parse_args()
    audit(args.wiki, json.loads(args.checkpoint.read_text()), args.trace, args.scan_receipt)
