import json
import os
import subprocess
from wiki import prepare,measure,base,here

mounts=[]
for name,key in [("kubernetes","k33"),("prometheus","prom"),("opentelemetry","otel"),("grafana","grafana")]:
    root,files=prepare(key,"mount-"+name,100)
    result=measure(root,[],True)
    result["pages"]=len(files)
    (base/(root.name+".json")).write_text(json.dumps(result))
    print(name,len(files),result["graph"],flush=True)
    mounts.append(dict(name=name,root=str(root)))

env=dict(os.environ,MOUNTS=json.dumps(mounts))
for key in ["OAF_MODEL","OAF_LC_MODEL","OAF_EMBED_MODEL","OAF_MINI_A_WIKI_LEXICAL"]:
    env.pop(key,None)
out=subprocess.check_output(["oaf","-f",str(here/"federation.js")],env=env,text=True,timeout=240)
records=next(json.loads(l[7:]) for l in out.splitlines() if l.startswith("RESULT "))
(base/"federation.json").write_text(json.dumps(records,indent=2))
for record in records:
    for row in record["queries"]:
        for path in row["paths"]:
            assert path.partition("/")[0] in ["@"+s for s in record["sources"]],path
assert records[-1].get("removedReadable") is False,records[-1]
