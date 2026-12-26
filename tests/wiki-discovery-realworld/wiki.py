"""Direct Markdown import, retaining upstream hierarchy and source paths."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from trial import base,here

targets={
    "rolling updates deployments":"concepts/workloads/controllers/deployment.md",
    "stable network identity statefulset":"concepts/workloads/controllers/statefulset.md",
    "scheduled cronjob":"concepts/workloads/controllers/cron-jobs.md",
    "persistent volume claims":"concepts/storage/persistent-volumes.md",
    "ingress controllers":"concepts/services-networking/ingress-controllers.md",
    "network policies":"concepts/services-networking/network-policies.md",
    "configmap environment variables":"concepts/configuration/configmap.md",
    "startup readiness probes":"concepts/configuration/liveness-readiness-startup-probes.md"
}


def manifest(key):
    return json.loads((base/(key+".json")).read_text())


def mapped(name):
    p=Path(name)
    return p.with_name("index.md") if p.name=="_index.md" else p


def render(key,name,digest):
    raw=(base/key/name).read_bytes()
    assert hashlib.sha256(raw).hexdigest()==digest
    text=raw.decode("utf-8-sig")
    match=re.match(r"^---\s*\n(.*?)\n---\s*\n",text,re.S)
    title=Path(name).stem.replace("-"," ")
    if match:
        line=re.search(r"^title: *(.*)$",match[1],re.M)
        if line:
            title=line[1].strip().strip("\"'")
        text=text[match.end():]
    return "---\ntitle: "+json.dumps(title)+"\n---\n"+text


def prepare(key,label,n=None):
    files=manifest(key)
    priority=set(targets.values()) if key.startswith("k") else set()
    order=sorted(files,key=lambda p:(p not in priority,hashlib.sha256(p.encode()).digest()))[:n]
    root=base/label
    root.mkdir()
    assert len(set(map(mapped,order)))==len(order)
    for name in order:
        path=root/mapped(name)
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(render(key,name,files[name]))
    return root,order


def measure(root,queries,graph,resume=False):
    env=dict(os.environ,ROOT=str(root),RESUME_GRAPH="yes" if resume else "no",QUERIES=json.dumps(list(queries)),GRAPH="yes" if graph else "no")
    for k in ["OAF_MODEL","OAF_LC_MODEL","OAF_EMBED_MODEL","OAF_MINI_A_WIKI_LEXICAL"]:
        env.pop(k,None)
    result=subprocess.run(["oaf","-f",str(here/"measure.js")],env=env,capture_output=True,text=True,timeout=600)
    (base/(root.name+".log")).write_text(result.stdout+result.stderr)
    return next(json.loads(l[7:]) for l in result.stdout.splitlines() if l.startswith("RESULT "))


def tier(n):
    root,order=prepare("k33","tier"+str(n),n)
    data=measure(root,targets,True)
    data.update(pages=len(order),depth=max(len(Path(p).parts)-1 for p in order),
                sections=sorted({p.split("/")[0] for p in order}))
    score_tier(root,data)


def score_tier(root,data):
    for row in data["queries"]:
        paths={}
        for engine in ["lucene","graph"]:
            for rank,p in enumerate(row[engine]["paths"]):
                paths[p]=paths.get(p,0)+1/(61+rank)
        row["fusion"]={"paths":sorted(paths,key=paths.get,reverse=True)[:5]}
        for engine in ["lucene","graph","fusion"]:
            row[engine]["hit"]=targets[row["q"]] in row[engine]["paths"]
    data["hits5"]={k:sum(r[k]["hit"] for r in data["queries"]) for k in ["lucene","graph","fusion"]}
    (base/(root.name+".json")).write_text(json.dumps(data,indent=2))
    print(data["pages"],data["hits5"],data["graph"],flush=True)


if __name__=="__main__":
    for n in sys.argv[1:] or [100,500,1000,min(2000,len(manifest("k33")))]:
        tier(int(n))
