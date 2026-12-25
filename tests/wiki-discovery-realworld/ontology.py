"""Run native ontology reconciliation and unified answers against indexed pages."""
import json
import os
import sys
import subprocess
from wiki import base,targets

script="""
load("js/wiki/mini-a-wikiops.js")
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw" })

// Keep the full result so citation and identity scores can be replayed.
JSON.parse(getEnv("OPS")).forEach(function(pair) {
  var start = now()
  var result = runner.execute(runner.spec(pair[0], pair[1]), { confirm: true })
  // Finish bounded reconciliation batches while progress continues.
  if (pair[0] === "ontology.reconcile") {
    var batches = [result]
    while (result.ok && result.pending > 0 && result.changed > 0 && batches.length < 20) {
      result = runner.execute(runner.spec(pair[0], {}), { confirm: true })
      batches.push(result)
    }
    result = Object.assign({}, result, { batches: batches })
  }
  print("RESULT " + JSON.stringify({ ms: now() - start, value: result }))
})
"""


def evaluate(label):
    root=base/label
    assert root.is_dir()
    ops=[["ontology.reconcile",{}],["ontology.query",dict(browse="index",limit=100)],
         ["ontology.query",dict(browse="identities",limit=100)]]
    ops.extend(["wiki.answer",dict(question=q)] for q in targets)
    env=dict(os.environ,ROOT=str(root),OPS=json.dumps(ops),MINIA_DISCOVERY_DIR=str(base/(label+"-operator")),
             MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root),wikiontology=True,wikiunifiedretrieval=True)))
    for k in ["OAF_MODEL","OAF_LC_MODEL","OAF_EMBED_MODEL","OAF_MINI_A_WIKI_LEXICAL"]:
        env.pop(k,None)
    run=subprocess.run(["oaf","-c",script],env=env,capture_output=True,text=True,timeout=420)
    data=[json.loads(line[7:]) for line in run.stdout.splitlines() if line.startswith("RESULT ")]
    (base/(label+"-ontology.json")).write_text(json.dumps(data))
    print(label,len(data),[d["value"].get("error") or d["value"].get("status") or d["value"].get("ok")
                           for d in data],flush=True)
    assert len(ops)==len(data)


if __name__=="__main__":
    for label in sys.argv[1:]:
        evaluate(label)
