"""Exercise release deltas and inject real failures in the MCP acquisition path."""
from pathlib import Path
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
from wiki import base,manifest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from wikiDiscovery import Gateway,ThreadingHTTPServer,setup,invoke


class Fault(Gateway):
    def do_POST(self):
        if len(self.server.trace)==3 and self.server.fault:
            self.server.inflight.set()
            mode=self.server.fault
            if mode=="kill":
                self.server.release.wait(15)
            elif mode=="disconnect":
                self.close_connection=True
                return
            elif mode=="429":
                self.send_error(429)
                return
            else:
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"{")
                return
        try:
            super().do_POST()
        except (BrokenPipeError,ConnectionResetError):
            if self.server.fault!="kill":
                raise


def snapshot(key,paths):
    # Stable identities and revisions represent document metadata, never semantic claims.
    import hashlib
    files=manifest(key)
    return [dict(subject="doc"+hashlib.sha256(p.encode()).hexdigest()[:16],object="rev"+files[p][:16])
            for p in paths if p in files]


def score(result,query,again,clean,reference,manual,initial,mode,before,after):
    # The unfiltered API returns claims and an "unknown" natural-language answer.
    def facts(view):
        return {(r["subject"],r["predicate"],r["object"]) for r in view["claims"]}
    expected={(r["subject"],"mapsTo",r["object"]) for r in after}
    stale={(r["subject"],"mapsTo",r["object"]) for r in before}-expected
    observed=facts(query)
    return dict(idempotent=result==again,manual=manual,
                clean=observed==facts(reference) and clean.get("verified")==len(after),
                current=expected==observed,staleAbsent=not stale.intersection(observed),
                faultAccounted=initial.get("failures",0)>0 if mode else initial.get("verified")==len(before))


def trial(mode,paths):
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Fault) as server:
        server.inflight=threading.Event()
        server.release=threading.Event()
        server.fault=mode
        path=setup(tmp,server)
        server.names=["lookup"]
        server.rows["lookup"]=snapshot("k32",paths)
        server.revisions={"lookup":"k32"}
        policy=json.loads(path.read_text())
        source=policy["sources"][0]
        source.update(domain="documentation",allow=source["allow"][:1],recheckSeconds=60)
        policy.update(publish=False,seconds=4 if mode=="kill" else 15)
        path.write_text(json.dumps(policy))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        if mode=="kill":
            proc=subprocess.Popen(["ojob","utils/wikiDiscover.yaml"],start_new_session=True,
                env=dict(os.environ,MINIA_DISCOVERY_PROFILE=str(path)),stdout=subprocess.DEVNULL)
            try:
                assert server.inflight.wait(20)
            finally:
                if proc.poll() is None:
                    os.killpg(proc.pid,signal.SIGKILL)
                proc.wait(timeout=10)
                server.release.set()
            state=json.loads(next((path.parent/"state").glob("*.json")).read_text())
            assert state["reservation"]["task"]=="docs/lookup"
            time.sleep(max(0,state["deadline"]/1000-time.time()+.1))
            initial,=invoke(path,["resume"])
        else:
            initial,=invoke(path,["start"])
        server.fault=None
        after=snapshot("k33",paths)
        # Simulate one path-only move of unchanged content on top of the release.
        after[-1]["subject"]="renamed"+after[-1]["subject"]
        server.rows["lookup"]=after
        server.revisions={"lookup":"k33"}
        manual=path.parent/"wiki"/"manual.md"
        manual.write_bytes(b"Edited by operator\r\n")
        time.sleep(1.1)
        result,query,again,clean,reference=invoke(path,["refresh",dict(incremental=True)],["query"],
            ["start"],["start",dict(runId="clean")],["query",dict(runId="clean")])
        server.shutdown()
        before=snapshot("k32",paths)
        intact=manual.read_bytes()==b"Edited by operator\r\n"
        checks=score(result,query,again,clean,reference,intact,initial,mode,before,after)
        return dict(checks=checks,initial=initial,refresh=result,again=again,clean=clean,manual=intact,query=query,reference=reference,rows=[before,after])


def main():
    a,b=manifest("k32"),manifest("k33")
    removed=sorted(a.keys()-b.keys())
    added=sorted(b.keys()-a.keys())
    changed=sorted(p for p in a.keys() & b.keys() if a[p]!=b[p])
    stable=sorted(p for p in a.keys() & b.keys() if a[p]==b[p])
    paths=[removed[0],added[0],changed[0],stable[0]]
    data=dict(deleted=len(removed),added=len(added),modified=len(changed),unchanged=len(stable),
              exactRenamePairs=sum(a[p]==b[q] for p in removed for q in added),sample=paths)
    for mode in ["","kill","disconnect","429","malformed"]:
        try:
            result=trial(mode,paths)
            print(mode,result["checks"],flush=True)
            data[mode or "normal"]=result
        except Exception as e:
            import traceback
            traceback.print_exc()
            data[mode or "normal"]=dict(error=type(e).__name__)
        (base/"recovery.json").write_text(json.dumps(data,indent=2))


if __name__=="__main__":
    main()
