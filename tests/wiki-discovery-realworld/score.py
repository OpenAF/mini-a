"""Replay both transport recordings against the independent catalog export."""
import json
import os
from pathlib import Path

base=Path(os.environ["R"])


def score(output, reference):
    hits=len(output & reference)
    return dict(correct=hits,returned=len(output),expected=len(reference),
                precision=hits/len(output) if output else None,recall=hits/len(reference) if reference else None)


def database(db,mode,filename=None):
    truth={tuple(line.split("|")) for line in (base/(db+".truth")).read_text().splitlines()}
    trace=json.loads((base/(filename or f"{db}-{mode}.json")).read_text())
    actual=set()
    visible=set()
    for call in trace:
        reply=call["reply"]
        if reply.get("isError"):
            raise ValueError(call["name"])
        if mode=="sql":
            rows=json.loads(reply["content"][0]["text"])["results"]
            actual.update(tuple(row[k] for k in "ksab") for row in rows)
            continue
        s=call["schema"]
        kind={"db-tables":"table","db-columns":"column","db-foreign-keys":"fk"}[call["name"]]
        for row in reply["structuredContent"]["rows"]:
            actual.add((kind,s,row["subject"],(s+"." if kind=="fk" else "")+row["object"]))
        visible.update(t for t in truth if t[0]=="fk" and t[1]==s and t[2] in call["tables"]
                       and t[3] in [s+"."+name for name in call["tables"]])
    result={k:score({t for t in actual if t[0]==k},{t for t in truth if t[0]==k})
            for k in ["table","column","fk","constraint"]}
    if mode=="metadata":
        result["visibleFk"]=score({t for t in actual if t[0]=="fk"},visible)
        result["constraint"]=None
    return dict(metrics=result,toolCalls=len(trace),unexpected=sorted(actual-truth))


if __name__=="__main__":
    print(json.dumps({db:{m:database(db,m) for m in ["metadata","sql"]}
                      for db in ["adventure","pagila","chinook"]},indent=2))
