"""Replay autonomous replies against the actual wiki packet delivered to each agent."""
import gzip
import json
import os
import re
from pathlib import Path
import statistics
import sys
from answerScore import gold, here, matches, score_replies

archive = here / "autonomous" / "replay.json.gz"


def extract(messages):
    for message in messages:
        text = message.get("content", "")
        marker = "BEGIN_UNTRUSTED_WIKI_ANSWER\n"
        if message["role"] == "user" and marker in text:
            return json.JSONDecoder().raw_decode(text.split(marker, 1)[1])[0]
    return {}


def action(reply):
    try:
        envelope = json.loads(reply["content"])
        name = envelope.get("action")
        return name if isinstance(name, str) else "missing-action"
    except (ValueError, KeyError, AttributeError):
        return "invalid-envelope"


def capture(root):
    def read(name):
        return json.loads((root / (name + ".json")).read_text())

    def check(packet):
        for citation in packet.get("citations", []):
            if "excerpt" not in citation:
                continue
            page = (root / "wiki" / citation["page"]).resolve()
            assert page.is_relative_to((root / "wiki").resolve())
            lines = page.read_text().splitlines(keepends=True)
            assert citation["excerpt"] in "".join(lines[citation["line"]-1:citation["endLine"]])

    data = dict(questions=gold, transport=read("transport"), repository=read("repository"))
    for stage in ("ingest", "repeat", "graph", "reconcile", "discover", "combined"):
        fields = ("ok", "status", "discovered", "skipped_unchanged", "nodes", "edges", "danglingLinks",
                  "statements", "calls", "verified", "observations", "counts", "failures")
        data[stage] = {k:v for k,v in read(stage).items() if k in fields}
    for label, prefix in [("before", "old/"), ("after", "")]:
        direct = {name:read(prefix + name + "Answers") for name in
                  ("wiki", "graph", "ontology", "both", "linked")}
        for rows in direct.values():
            assert [r["question"] for r in rows] == [q[0] for q in gold]
            for row in rows:
                check(row["result"])
        agents = []
        for i in range(len(gold)):
            row = read(f"{label}/{i}")
            events = row["events"]
            for event in events:
                if "messages" in event:
                    event["packet"] = extract(event.pop("messages"))
                if "reply" in event:
                    event["action"] = action(event.pop("reply"))
            row["packet"] = next((e.pop("packet") for e in events if e.get("packet")), {})
            for event in events:
                event.pop("packet", None)
            check(row["packet"])
            row["reason"] = events[-1].get("reason") if events else None
            for key in ("input", "output"):
                row[key] = sum(e.get(key, 0) for e in events)
            agents.append(row)
        data[label] = dict(direct=direct, agents=agents)
    raw = json.dumps(data, sort_keys=True).encode()
    assert not any(key in raw for key in [b"/Users/", b"/private/tmp/", b"127.0.0.1:", b"Bearer ", b"ghp_", b"github_pat_"])
    (root / "replay.json.gz").write_bytes(gzip.compress(raw, mtime=0))
    return data


def summarize(rows):
    packets = [row.get("packet", row.get("result", {})) for row in rows]

    def contains(i, c):
        return matches(gold[i][2], c.get("excerpt", ""))

    return dict(packets=sum(bool(p.get("citations")) for p in packets),
                summaries=[i for i in range(8) if matches(gold[i][2], packets[i].get("answer", ""))],
                ranks=[next((n for n, c in enumerate(packets[i].get("citations", []), 1)
                             if contains(i, c)), None) for i in range(8)],
                external=packets[8].get("status"), negative=packets[9].get("status"),
                medianMs=statistics.median(r["ms"] for r in rows if "ms" in r),
                firstMs=rows[0].get("ms"))


# Separate evidence use from the historical all-brackets formatting check.
def supported_reference(i, row):
    packet = row["packet"]
    answer = row.get("answer", "")
    if row["reason"] != "stop" or not matches(gold[i][2], answer):
        return False
    citations = packet.get("citations", [])
    refs = re.findall(r"\[(\d+(?:,\s*\d+)*)\]", answer)
    indices = [int(n) for ref in refs for n in ref.split(",")]
    if not indices or not all(1 <= n <= len(citations) for n in indices):
        return False
    if i == 8:
        return packet.get("status") == "supported" and matches(gold[i][2], packet["answer"])
    return any(matches(gold[i][2], citations[n-1].get("excerpt", "")) for n in indices)


def score(data):
    assert data["questions"] == gold
    results = {stage:data[stage] for stage in ("ingest", "repeat", "graph", "reconcile", "discover", "combined")}
    assert data["repeat"]["status"] == "noop" and data["combined"]["verified"] == 1
    assert data["transport"]["rows"]["lookup"] == [dict(subject=data["repository"]["name"], object=data["repository"]["language"])]
    for label in ("before", "after"):
        run = data[label]
        agents = run["agents"]
        result = score_replies(agents, agents)
        result["matchingNumericReference"] = [i for i in range(9) if supported_reference(i, agents[i])]
        result.update(summary=summarize(agents), steps=[r.get("steps") for r in agents],
                      requests=sum(len(r["events"]) for r in agents),
                      incomplete=[i for i,r in enumerate(agents) if r["reason"] != "stop" or r.get("answer") in (None, "", "(no final answer)")])
        results[label] = dict(agents=result, direct={k:summarize(v) for k,v in run["direct"].items()})
    return results


if __name__ == "__main__":
    data = capture(Path(os.environ["R"])) if "--capture" in sys.argv else json.loads(gzip.decompress(archive.read_bytes()))
    print(json.dumps(score(data), indent=2, sort_keys=True))
