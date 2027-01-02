"""Capture public evidence or rescore the checked-in packets without model calls."""
import gzip
import json
import os
from pathlib import Path
import re
import statistics
import sys

here = Path(__file__).resolve().parent
gold = json.loads((here / "questions.json").read_text())


def capture(root):
    names = ["graph", "discover", "combined", "view", "repository", "transport", "priorAgent",
             "numberedAgent", "generation", "wikiAnswers", "graphAnswers", "ontologyAnswers",
             "bothAnswers", "linkedAnswers"]
    for optional in ["loadedAgent", "currentAgent", "numbered", "beforeDiscovery"]:
        if (root / (optional + ".json")).exists():
            names.append(optional)
    data = {n: json.loads((root / (n + ".json")).read_text()) for n in names}
    for name in ("ingest", "repeat"):
        raw = json.loads((root / (name + ".json")).read_text())
        data[name] = {k:raw.get(k) for k in ("ok", "status", "discovered", "skipped_unchanged", "ontology")}
    # Verify original passages against the ingested pages while the wiki is present.
    data["exact"] = {}
    for name, rows in list(data.items()):
        if not name.endswith(("Answers", "Agent")):
            continue
        count = 0
        for row in rows:
            packet = row.get("packet", row.get("result", {}))
            for citation in packet.get("citations", []):
                if not citation.get("page"):
                    continue
                page = (root / "wiki" / citation["page"]).resolve()
                assert page.is_relative_to((root / "wiki").resolve())
                lines = page.read_text().splitlines(keepends=True)
                assert citation["excerpt"] in "".join(lines[citation["line"]-1:citation["endLine"]])
                count += 1
        data["exact"][name] = count
    raw = json.dumps(data, sort_keys=True).encode()
    assert not any(key in raw for key in [b"/Users/", b"/private/tmp/", b"127.0.0.1:", b"Bearer ", b"ghp_", b"github_pat_"])
    (root / "answers.json.gz").write_bytes(gzip.compress(raw, mtime=0))
    return data


def matches(pattern, value):
    return bool(re.search(pattern, " ".join(value.split()), re.I))


def score(data):
    result = dict(exact=data["exact"], stages={}, models={})
    result["discovery"] = {name:{k:data[name][k] for k in ("failures", "observations", "verified", "counts")}
                           for name in ("beforeDiscovery", "discover", "combined") if name in data}
    assert data["ingest"]["ok"] and data["repeat"]["status"] == "noop"
    assert data["discover"]["failures"] == 0 and data["discover"]["verified"] == 0
    assert data["combined"]["calls"] == 1 and data["combined"]["verified"] == 1
    assert data["transport"]["rows"]["lookup"] == [dict(subject=data["repository"]["name"], object=data["repository"]["language"])]
    result["graphEvidenceSample"] = sum(e["method"] == "graph" for e in data["view"]["evidence"])
    assert result["graphEvidenceSample"] > 0
    for name, rows in data.items():
        if not name.endswith(("Answers","Agent")):
            continue
        assert len(rows) == len(gold)
        packets = [row.get("packet", row.get("result", {})) for row in rows]
        if name == "numberedAgent":
            assert all(c["number"] == i for packet in packets
                       for i,c in enumerate(packet.get("citations", []), 1))
        result["stages"][name] = dict(
            packets=sum(bool(p.get("citations")) for p in packets),
            excerpts=[i for i, (_, _, pattern) in enumerate(gold[:8]) if matches(pattern, packets[i].get("answer",""))],
            pages=[i for i, (_, path, _) in enumerate(gold[:8]) if any(c.get("page","").endswith("/"+path) for c in packets[i].get("citations",[]))],
            external=packets[8].get("status"), negative=packets[9].get("status"),
            medianMs=statistics.median(r["ms"] for r in rows))
    for label, rows in {**data["generation"], **data.get("numbered",{})}.items():
        result["models"][label] = score_replies(rows, data[label+"Agent"])
    return result


def score_replies(rows, packets):
    assert len(rows) == len(gold)
    hits, cited, invalid = [], [], []
    for i, row in enumerate(rows[:9]):
        packet = packets[i].get("packet", {})
        citations = packet.get("citations", [])
        answer = row.get("answer","")
        refs = re.findall(r"\[([^\]]+)\]", answer)
        ids = [int(x) for ref in refs for x in re.findall(r"\d+",ref)]
        valid = bool(ids) and all(1 <= n <= len(citations) for n in ids) and all(
            re.fullmatch(r"\d+(?:,\s*\d+)*", ref) for ref in refs)
        if refs and not valid:
            invalid.append(i)
        if row.get("reason") != "stop" or not matches(gold[i][2],answer):
            continue
        hits.append(i)
        if valid and any(matches(gold[i][2],citations[n-1].get("excerpt","") if i < 8 else packet["answer"]) for n in ids):
            cited.append(i)
    return dict(matches=hits, cited=cited, malformedReferences=invalid,
        negative=rows[9].get("answer"), errors=[i for i,r in enumerate(rows) if "error" in r],
        **{k:round(sum(r.get(k,0) for r in rows),3) for k in ("input","output","seconds")})


if __name__ == "__main__":
    data = capture(Path(os.environ["R"])) if "--capture" in sys.argv else json.loads(
        gzip.decompress((here / "answers/answers.json.gz").read_bytes()))
    print(json.dumps(score(data), indent=2, sort_keys=True))
