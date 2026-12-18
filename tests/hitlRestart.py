"""Provider-free CLI pause and cross-process approval regressions."""
import json
import os
from pathlib import Path
import subprocess
import tempfile


def run(*command, code=0):
    env = dict(os.environ, OAF_MODEL="(type: ollama, model: fixture, url: 'http://127.0.0.1:1')")
    result = subprocess.run(command, env=env, stdin=subprocess.DEVNULL, capture_output=True,
                            text=True, timeout=60, cwd=Path(__file__).resolve().parents[1])
    assert result.returncode == code, (result.returncode, result.stdout[-800:], result.stderr[-800:])
    return result.stdout + result.stderr


with tempfile.TemporaryDirectory() as root:
    cli = ["ojob", "mini-a.yaml", "hitl=strict", "hitlcheckpoints=clarification",
           "shellbatch=true", f"runroot={root}", "goal=Check report"]
    run(*cli, "runid=fixture", code=2)
    status = run("ojob", "mini-a.yaml", "runstatus=fixture", f"runroot={root}", "__format=json")
    assert "waiting_for_human" in status, status[-600:]
    record = Path(root, "fixture", "review.json")
    assert record.stat().st_mode & 0o077 == 0
    request = json.loads(record.read_text())["pending"]
    run("oaf", "-c", 'load("mini-a.js");new MiniA().submitHitl("fixture",' +
        json.dumps(request["id"]) + ',"reject",{runroot:' + json.dumps(root) + '})')
    run(*cli, "resumerun=fixture", code=1)
    assert json.loads(Path(root, "fixture", "state.json").read_text())["status"] == "rejected"

    # Replace the provider loop with one repeatable operation across separate JVMs.
    setup = ('load("mini-a.js");var a=new MiniA(),args={hitl:"strict",shellbatch:true,'
             'goal:"publish",runroot:' + json.dumps(root) + '};'
             'a._startInternal=function(){return this._review({type:"tool",name:"publish"},'
             '{path:"report.txt"},false)?"sent":"blocked"};')
    run("oaf", "-c", setup + 'args.runid="action";if(a.start(args).status!=="waiting_for_human")exit(1)')
    run("oaf", "-c", setup + 'a.submitHitl("action",a.getRunStatus("action",args).state.hitl.pending.id,"approve",args)')
    run("oaf", "-c", setup + 'args.resumerun="action";if(a.start(args)!=="sent")exit(1)')
    assert json.loads(Path(root, "action", "state.json").read_text())["status"] == "complete"
    print("PASS cross-process pause, reject, approve and resume")
