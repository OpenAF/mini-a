"""Reopen an interrupted graph before scoring queries. Preserve the original timing and ranks."""
import json
import sys
from wiki import base, measure, score_tier, targets

for label in sys.argv[1:]:
    root=base/label
    path=base/(label+".json")
    state=json.loads((root/".mini-a-wiki-graph/graph.json").read_text())
    report=state["reconciliation"]["report"]
    data=json.loads(path.read_text())
    if not report["complete"]:
        if not report["resumable"]:
            raise RuntimeError(report["status"])
        data["firstBuild"]=dict(pending=report["pending"],hits5=data["hits5"],graph=data["graph"],
                                graphMs=data["graphMs"],reason=report["status"])
        data.update(measure(root,targets,True,resume=True))
        data["graphMs"]+=data["firstBuild"]["graphMs"]
        score_tier(root,data)
    else:
        data["reconciled"]=len(state["reconciliation"]["completed"])
        path.write_text(json.dumps(data,indent=2))
