"""Recompute the acceptance measurements from captures without network or a JVM."""
from collections import Counter
import gzip
import json
import os
from pathlib import Path
import re
import statistics
import sys
import tempfile

here=Path(__file__).resolve().parent
archive=Path(os.environ.get("REPLAY_ARCHIVE",here/"captures.json.gz"))


def capture(root):
    entries={}
    for pattern in ["selectivity.json","validation.json","early/*/trace.json","serial.json","second/*/trace.json","pilot/*/trace.json","baseline-retry.json","declarations.json","*.truth","pagila-before.json","*-metadata.json","*-sql.json","public.json","two-source.json",
                    "tier[0-9]*.json","mount-*.json","*-blank/trace.json","*-directed/trace.json",
                    "recovery.json","federation.json","cross.json","initial/*/trace.json","initial/public.json"]:
        for p in root.glob(pattern):
            if p.is_file():
                entries[str(p.relative_to(root))]=p.read_text()
                # Mount runs only score reconciliation and browsing. Drop unrelated answer examples.
                if p.name.startswith("mount-") and p.name.endswith("-ontology.json"):
                    entries[p.name]=json.dumps(json.loads(entries[p.name])[:3])
    # Include line validation outcomes without redistributing the entire upstream documentation.
    for p in root.glob("tier*-ontology.json"):
        tier=p.name.split("-")[0]
        checks=[]
        for item in json.loads(p.read_text())[3:]:
            for c in item["value"].get("citations",[]):
                path=(root/tier/c["page"]).resolve()
                if not path.is_relative_to((root/tier).resolve()):
                    raise ValueError("outside wiki")
                lines=path.read_text().splitlines(keepends=True)
                text="".join(lines[c["line"]-1:c["endLine"]])
                checks.append(bool(c["excerpt"]) and c["excerpt"] in text)
        entries[tier+".citations"]=json.dumps(checks)
    # Preserve cold reconciliation, timeout and retry measurements separately.
    for path in (root / "initial-browse").glob("*.json"):
        rows = json.loads(path.read_text())
        entries["initial-browse/" + path.name] = json.dumps([
            dict(ms=row["ms"], ok=row["value"].get("ok"), error=row["value"].get("error"),
                 partial=row["value"].get("partial"), changed=row["value"].get("changed"),
                 batchChanges=[b["changed"] for b in row["value"].get("batches", [])],
                 pending=row["value"].get("pending")) for row in rows[:3]])
    for label in ["before","after"]:
        log=(root/(label+"-wiki.log")).read_text()
        entries[label+".failures"]=json.dumps(sorted(re.findall(r"\| INFO \| ([^|\n]+?) \| FAIL \|",log)))
        entries[label+".passes"]=str(log.count(" | PASS"))
        entries[label+".txt"]=(root/(label+".txt")).read_text()
    for name in ["studio3.log","retry.txt","gateway.json"]:
        if (root/name).exists():
            entries[name]=(root/name).read_text()
    data=json.dumps(entries,sort_keys=True).encode()
    forbidden=[b"/Users/",b"/private/tmp/",b"Bearer ",b"127.0.0.1:",b"ghp_",b"github_pat_"]
    for path in (root / "reader", root / "pilot/reader"):
        if path.exists():
            forbidden.append(path.read_bytes().strip())
    if any(secret in data for secret in forbidden):
        raise ValueError("inspect capture for secrets or local paths")
    archive.write_bytes(gzip.compress(data,mtime=0))


def trial(path):
    record=json.loads(path.read_text())
    events=record["events"]
    runs=[x["run"] for x in events if "run" in x]
    if not runs:
        return {"error":events[-1].get("failure","missing run")}
    run=runs[0]
    view=events[-1].get("view",{})
    budget=run.get("budget",{})
    calls=run.get("exploration",{}).get("calls",[])
    samples=[e for e in events if "samples" in e]
    extra={}
    if samples and run.get("incompleteReason"):
        extra["incompleteReason"]=run["incompleteReason"]
    if samples:
        extra["structuredPairs"]=sum(e["pairs"] for e in samples)
        extra["sampleCount"]=sum(len(e["samples"]) for e in samples)
    return dict(**extra,seconds=record["seconds"],reason=run.get("reason"),ok=run.get("ok"),
                tools=[c["source"]+"/"+c["name"] for c in calls],
                writes=sum(bool(c.get("write")) for c in calls),verified=run.get("verified"),
                candidates=len(view.get("claims",[])),evidence=len(view.get("evidence",[])),
                turns=sum("reply" in e for e in events),input=budget.get("inputTokens"),
                output=budget.get("outputTokens"),usd=budget.get("estimatedCostUsd"))


def selectivity(record):
    """Score only well-formed choices against the expanded, model-only inventory."""
    if "error" in record:
        return {"error": record["error"]}
    context = json.loads(record["request"]["messages"][1]["content"])
    offered = {t["toolId"]: t["name"] for t in context["tools"]}
    try:
        decision = json.loads(record["reply"])
    except ValueError:
        decision = None
    ids = decision.get("reads") if isinstance(decision, dict) else None
    valid = (isinstance(ids, list) and 0 < len(ids) <= min(4, context["callsLeft"]-1)
             and all(type(i) is int and i in offered for i in ids) and len(ids) == len(set(ids)))
    selected = [offered[i] for i in ids] if valid else []
    return dict(valid=valid, selected=selected, relationship="kb-db-foreign-keys" in selected,
                distractions=sum(t in ("system-time", "service-uptime") for t in selected),
                **{k: record[k] for k in ("input", "output", "seconds", "reason")})


def replay(root):
    os.environ["R"]=str(root)
    from score import database
    from wiki import targets
    from metrics import candidate_hits,candidate_retrieval,nasa
    def read(name):
        return json.loads((root/name).read_text())
    data={"acceptance":"incomplete","database":{},"trials":{},"tiers":{},"regressions":{}}
    if (root / "initial-browse").is_dir():
        data["initialBrowse"] = {p.stem: read(str(p.relative_to(root)))
                                 for p in sorted((root / "initial-browse").glob("*.json"))}
    if (root/"selectivity.json").exists():
        data["selectivity"] = {mode: selectivity(row) for mode, row in read("selectivity.json").items()}
    if (root/"declarations.json").exists():
        data["declarations"]=read("declarations.json")
    if (root/"baseline-retry.json").exists():
        data["baselineRetry"]=read("baseline-retry.json")
    if (root/"validation.json").exists():
        data["validation"]=read("validation.json")
    if (root/"serial.json").exists():
        data["serialRetries"]=read("serial.json")
    data["earthdata"]=nasa(root)
    data["candidateRetrieval100"]=candidate_retrieval(root,targets)
    for db in ["adventure","pagila","chinook"]:
        data["database"][db]={m:database(db,m) for m in ["metadata","sql"]}
    if (root/"pagila-before.json").exists():
        data["pagilaBefore"]=database("pagila","metadata","pagila-before.json")
    for p in sorted(root.glob("**/trace.json")):
        if p.parent.parent.name in ("pilot","second","early") and p.parent.parent.parent==root:
            data.setdefault(p.parent.parent.name,{})[p.parent.name]=trial(p)
        else:
            data["trials"][str(p.parent.relative_to(root))]=trial(p)
    for p in sorted(root.glob("tier*.citations")):
        row=read(p.stem+".json")
        ontology=read(p.stem+"-ontology.json")
        citations=read(p.name)
        answers=[e["value"] for e in ontology[3:]]
        row["medianMs"]={k:statistics.median(r[k]["ms"] for r in row["queries"]) for k in ["lucene","graph"]}
        if "rawGraph" in row["queries"][0]:
            row["rawGraphHits5"]=sum(targets[r["q"]] in r["rawGraph"]["paths"] for r in row["queries"])
            row["medianMs"]["rawGraph"]=statistics.median(r["rawGraph"]["ms"] for r in row["queries"])
            row["browsePartial"]=[r["value"].get("partial") for r in ontology[1:3]]
            row["ontologyMs"]=[r["ms"] for r in ontology[:3]]
            batches=ontology[0]["value"].get("batches",[])
            row["batches"]=len(batches)
            row["changedTotal"]=sum(b.get("changed",0) for b in batches)
        if "candidates" in data.get("declarations", {}).get(p.stem, {}):
            evidence=[dict(subjectLabel=r["subject"],objectLabel=r["object"],predicate=r["predicate"],page=r["page"])
                      for r in data["declarations"][p.stem]["candidates"]]
            row["proseHits5"]=candidate_hits(row,targets,evidence)
        row["unifiedHits"]=sum(any(c["page"]==path for c in a.get("citations",[]))
                               for a,path in zip(answers,targets.values()))
        row["citationExact"]=[sum(citations),len(citations)]
        row["statuses"]=dict(Counter(a.get("status",a.get("error")) for a in answers))
        row["ontology"]=[r["value"].get("error") or {k:v for k,v in r["value"].items()
                         if k in ["changed","pending","skipped","statements","proseCandidates","ok"]} for r in ontology[:3]]
        data["tiers"][p.stem]={k:v for k,v in row.items() if k not in ["tree","browse","queries"]}
    for label in ["before","after"]:
        data["regressions"][label]=dict(passed=read(label+".passes"),failures=read(label+".failures"),
            exitCodes=dict(line.split() for line in (root/(label+".txt")).read_text().splitlines()))
    if (root/"recovery.json").exists():
        data["recovery"]={k:v.get("checks",v) if isinstance(v,dict) else v for k,v in read("recovery.json").items()}
    if (root/"cross.json").exists():
        cross=read("cross.json")
        data["joins"]=dict(sharedLabels=len(cross["shared"]),edges=[len(r["entries"]) for r in cross["records"]])
    data["mounts"]={}
    for path in sorted(root.glob("mount-*.json")):
        if path.name.endswith("-ontology.json"):
            continue
        row=read(path.name)
        summary=dict(pages=row["pages"],graph=row["graph"])
        if (root/(path.stem+"-ontology.json")).exists():
            results=read(path.stem+"-ontology.json")
            if "batches" in results[0]["value"]:
                summary["browsePartial"]=[r["value"].get("partial") for r in results[1:3]]
            summary["reconcile"]=results[0]["value"]
            summary["browse"]=[r["value"].get("error") or r["value"].get("ok") for r in results[1:3]]
        data["mounts"][path.stem]=summary
    if (root/"federation.json").exists():
        data["federation"]=[dict(sources=r["sources"],reads=sum(q.get("readable",False) for q in r["queries"]),
            outside=[p for q in r["queries"] for p in q["paths"] if p.partition("/")[0] not in ["@"+s for s in r["sources"]]],
            removedReadable=r.get("removedReadable")) for r in read("federation.json")]
    for name in ["studio3.log","retry.txt","gateway.json"]:
        if (root/name).exists():
            data[name]=(root/name).read_text().splitlines()
    return data


if __name__=="__main__":
    if "--capture" in sys.argv:
        capture(Path(os.environ["R"]))
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        for name,value in json.loads(gzip.decompress(archive.read_bytes())).items():
            path=(root/name).resolve()
            if not path.is_relative_to(root.resolve()):
                raise ValueError(name)
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text(value)
        print(json.dumps(replay(root),indent=2))
