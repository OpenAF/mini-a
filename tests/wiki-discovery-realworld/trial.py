import json
import os
from pathlib import Path
import subprocess
import sys
import time

base = Path(os.environ["R"]).resolve()
here = Path(__file__).resolve().parent
models = {"main":"ergo:cloud","lc":"gemma4:31b-cloud","local":"gemma4:e4b"}
rates = {"ollama/"+models[k]:dict(input_per_million=i,output_per_million=o)
         for k,i,o in [("main",1.1,3.3),("lc",.14,.4),("local",0,0)]}


def connection(name, url, tools):
    return dict(id=name, type="remote", url=url, timeout=16000, discovery=dict(
        readOnly=True, publicRelease=True, enforcedLimits=True, zeroCost=True, reads=tools))


def trials(label, connections, goal, roles, wiki=None):
    for role in roles:
        for mode in ["blank","directed"]:
            path = base/f"{label}-{role}-{mode}"
            path.mkdir()
            root = wiki or path/"wiki"
            root.mkdir(exist_ok=True)
            env = dict(os.environ, ROOT=str(root), ROLE="main" if role=="local" else role,
                       MINIA_DISCOVERY_DIR=str(path/"operator"), CONNECTIONS=json.dumps(connections),
                       GOAL=goal if mode=="directed" else "", EXPECTED=models[role], RATES=json.dumps(rates))
            for key in ["MINIA_DISCOVERY_PROFILE","MINIA_DISCOVERY_WIKI_MODEL","OAF_EMBED_MODEL"]:
                env.pop(key,None)
            if role=="local":
                env["OAF_MODEL"]=json.dumps(dict(type="ollama",model=models[role],url="http://127.0.0.1:11434"))
            start=time.monotonic()
            try:
                result=subprocess.run(["oaf","-c",(here/"trial.js").read_text()],env=env,
                                      capture_output=True,text=True,timeout=140)
                events=[json.loads(line[6:]) for line in result.stdout.splitlines() if line.startswith("TRACE ")]
                if not events:
                    events=[dict(failure="no trace",exit=result.returncode)]
            except subprocess.TimeoutExpired:
                events=[dict(failure="timeout")]
            record=dict(seconds=round(time.monotonic()-start,3),events=events)
            (path/"trace.json").write_text(json.dumps(record))
            print(path.name,record["seconds"],[e.get("failure") or e.get("granted") or
                  e.get("run",{}).get("budget") or list(e) for e in events],flush=True)


if __name__=="__main__":
    from database import options, server, init, job
    tools=["db-tables","db-columns","db-foreign-keys","db-column-links"]
    flags=["metadataonly=true","metadataschema=humanresources",
           "metadatatables=department,employee,employeedepartmenthistory,employeepayhistory"]
    with server(job,"mcp-db","http",options("adventure")+flags) as rpc:
        rpc("initialize",init,modern=False)
        trials("db",[connection("catalog",f"http://127.0.0.1:{rpc.port}/mcp",["kb-"+t for t in tools])],
               "Identify tables, columns and foreign key relationships with evidence.",sys.argv[1:] or models)
