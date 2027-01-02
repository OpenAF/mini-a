"""Audit query-time concept connections separately from semantic identity."""
from collections import defaultdict
import json
import os
import subprocess
from trial import here,base

env=dict(os.environ)
for k in ["OAF_MODEL","OAF_LC_MODEL","OAF_EMBED_MODEL","OAF_MINI_A_WIKI_LEXICAL"]:
    env.pop(k,None)
log=subprocess.check_output(["oaf","-f",str(here/"cross.js")],env=env,text=True,timeout=240)
records=next(json.loads(l[7:]) for l in log.splitlines() if l.startswith("RESULT "))
labels=defaultdict(list)
for name in records[2]["sources"]+["kubernetes"]:
    graph=json.loads((base/("mount-"+name)/".mini-a-wiki-graph/graph.json").read_text())
    for node in graph["nodes"].values():
        if node["type"]=="concept":
            labels[node["props"]["name"].casefold()].append(name)
shared={k:v for k,v in labels.items() if len(set(v))>1}
(base/"cross.json").write_text(json.dumps(dict(records=records,shared=shared),indent=2))
for r in records:
    print(r["sources"],len(r["entries"]))
    for e in r["entries"]:
        assert e["target"].partition("/")[0].removeprefix("@") in r["sources"],e
print("Shared labels",len(shared))
