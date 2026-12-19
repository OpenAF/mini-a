"""Verify workflow access on the real executor with deterministic local data."""
import json
import subprocess
import tempfile
import threading
import time
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiDiscoveryMaintenance import environment


def exercise(path, server, variant):
    profile = json.loads(path.read_text())
    source = profile["sources"][0]
    rule = source["allow"][0]
    fields = dict(nextStep="review", requires="invoice", tool="lookupInvoice", argument="invoiceId",
                  outcome="decision", onFailure="checkStatus")
    server.names = list(fields)
    server.rows = {k: [dict(subject="review" if k == "outcome" else "submit", object=v)] for k, v in fields.items()}
    source.update(allow=[dict(rule, name=k, predicate=k) for k in fields])
    profile.update(calls=6, publish=False, freshSeconds=1 if variant == "stale" else 3600,
                   assist=dict(runId="default", source="docs", model="fixture", url="http://127.0.0.1:1"))
    if variant == "disputed":
        server.rows["nextStep"].append(dict(subject="submit", object="refund"))
    if variant == "tentative":
        source["allow"][0]["support"] = "candidate"
    path.write_text(json.dumps(profile))
    start, = invoke(path, ["start"])
    assert start["calls"] == 6 and not start["failures"], start
    if variant == "stale":
        time.sleep(1.05)
    before = len(server.trace)
    env = dict(environment(path), MINIA_DISCOVERY_ASSIST="true", NEGATIVE="no" if variant == "ok" else "yes")
    proc = subprocess.run(["oaf", "-f", "tests/wikiDiscoveryActions.js"], text=True, timeout=30, env=env, capture_output=True)
    assert "PASS " in proc.stdout and len(server.trace) == before, (proc.stdout[-800:], proc.stderr[-800:])
    print(variant, proc.stdout.strip()[-100:], flush=True)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for case in ("ok", "stale", "disputed", "tentative"):
            with tempfile.TemporaryDirectory() as folder:
                exercise(setup(folder, server), server, case)
        server.shutdown()
