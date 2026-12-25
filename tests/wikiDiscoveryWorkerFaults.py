"""Policy, transport, reservation and recovery gates for discovery children."""
import json
import os
import signal
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from wikiDiscoveryWorkers import Lab, invoke


def routing(lab):
    lab.configure("remote", concurrency=1)
    preview, = invoke(lab.path, ["preview", {}])
    assert len(preview["eligible"]) == 2 and lab.calls() == [0, 0]
    assert all([q["operation"] for q in p.trace] == ["inventory"] for p in lab.proxies)
    assert not list((lab.path.parent / "state").iterdir())
    result, = invoke(lab.path, ["start", {"runId": "follow"}])
    assert result["execution"]["peak"] == 1 and result["verified"] == 2, result
    assert result["rounds"][0]["checks"] == ["catalog/fetchbeta"], result
    assert lab.calls() == [1, 1]
    lab.clean()
    print("Read-free preview and serial cross-worker verification PASS", flush=True)


def faults(lab):
    proxy = lab.proxies[0]
    lab.delay = .05
    for mode in ("old", "missing", "tamper", "zone", "schema", "lost", "partition"):
        proxy.mode = mode
        # The partition lease must span a second cold coordinator launch.
        policy = lab.configure("remote", seconds=30)
        if mode == "zone":
            policy["sources"][0]["worker"]["zone"] = "elsewhere"
        if mode == "schema":
            policy["sources"][0]["allow"][0]["args"]["size"] = 2
        lab.path.write_text(json.dumps(policy))
        params = dict(runId=mode)
        result, again, query = invoke(lab.path, ["start", params], ["start", params],
                                      ["query", dict(params, subject="invoice")])
        assert result == again and result["status"] == "completed", result
        operations = [r["operation"] for r in proxy.trace]
        if mode == "lost":
            assert lab.calls() == [1, 1] and "technical/catalog/z17" in query["answer"], result
            assert operations.count("verify") == operations.count("receipt") == 1
            assert result["traffic"]["recoveries"] == 1 and not result["uncertain"]
            assert proxy.trace[1]["question"]["lease"] == proxy.trace[2]["question"]["lease"]
        else:
            assert lab.calls() == [0, 1] and query["answer"] == "unknown", (mode, result)
            assert result["verified"] == 1 and result["publication"]["assertions"], result
            if mode == "partition":
                assert result["uncertain"] and result["calls"] == 2 and result["failures"] == 1, result
                assert operations == ["inventory", "verify", "receipt"], operations
            else:
                assert operations == ["inventory"] and result["calls"] == 1 and result["skipped"], result
        assert [r["operation"] for r in lab.proxies[1].trace].count("verify") == 1
        lab.clean()
        print(mode, "PASS", operations, lab.calls(), flush=True)
    proxy.mode = "ok"
    lab.configure("remote")
    window = next((lab.path.parent / "state").glob("*.window"))
    until = max(json.loads(window.read_text())["pending"].values())
    assert until == result["deadline"], (until, result["deadline"])
    blocked, = invoke(lab.path, ["start", {"runId": "held"}])
    assert time.time() * 1000 < until, "lease expired during the cold coordinator launch"
    assert lab.calls() == [0, 1] and blocked["skipped"], blocked
    time.sleep(max(0, until / 1000 - time.time()) + .1)
    print("Uncertain lease held, unaffected source continued PASS", flush=True)


def revoke(lab):
    lab.delay = .7
    lab.configure("mixed")
    original = lab.profiles[1].read_bytes()
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(invoke, lab.path, ["start", {"runId": "revoke"}])
        try:
            assert lab.gateways[1].waiting.wait(18)
            config = json.loads(original)
            config["sources"][0]["allow"] = []
            lab.profiles[1].write_text(json.dumps(config))
            result, = future.result()
        finally:
            lab.profiles[1].write_bytes(original)
    assert lab.calls() == [1, 1] and not result.get("publication") and not result["verified"], result
    assert result["observations"] == 1 and result["failures"] == 1
    assert not any(b"table" in raw for raw in lab.proxies[1].wire)
    print("Worker revocation during read PASS", flush=True)


def budgets(lab):
    lab.delay = .02
    for field, cap in [("calls", 1), ("workload", 1), ("responseBytes", 65536)]:
        lab.configure("local_parallel", **{field: cap})
        result, = invoke(lab.path, ["start", {"runId": field}])
        assert result["calls"] == 1 and result["reason"] == "budget" and not result["verified"], result
        assert lab.calls() == [1, 0] and result["execution"]["peak"] == 1
    print("Global calls, row workload and response caps PASS", flush=True)

    # Exercise simultaneous reservations with one shared writer and one quota.
    lab.delay = .8
    lab.configure("local_parallel")
    script = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var results = parallel4Array(["raceA", "raceB"], function(id) {
  var ops = new MiniAWikiOps({ wikiroot: getEnv("FIXTURE_ROOT"), wikiaccess: "rw" })
  return ops.execute(ops.spec("discovery.start", { runId: id }), { confirm: true })
}, 2)
print("RESULT " + JSON.stringify(results))
"""
    env = dict(os.environ, MINIA_DISCOVERY_PROFILE=str(lab.path), FIXTURE_ROOT=str(lab.path.parent / "wiki"))
    # The oaf launcher may fork a JVM. A timeout must also stop the test JVM.
    with subprocess.Popen(["oaf", "-c", script], env=env, text=True, stdout=subprocess.PIPE,
                          start_new_session=True) as proc:
        try:
            out, _ = proc.communicate(timeout=30)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.communicate()
            raise
        if proc.returncode:
            raise subprocess.CalledProcessError(proc.returncode, proc.args, out)
    results = json.loads(next(line[7:] for line in out.splitlines() if line.startswith("RESULT ")))
    assert lab.calls() == [1, 1] and len(results) == 2 and sum(bool(r.get("publication")) for r in results) == 1, results
    assert any(r.get("error") == "source_busy" for r in results), results
    print("Concurrent reservations PASS, one admitted batch", flush=True)


def rates(lab):
    # A separate source identity isolates this window from earlier experiments.
    policy = lab.configure("sequential")
    source = policy["sources"][1]
    source.update(id="rates", perMinute=8)
    policy.update(sources=[source], publish=False)
    lab.path.write_text(json.dumps(policy))
    server = lab.gateways[1]
    rows = server.rows["fetchbeta"]
    server.rows["fetchbeta"] = [{"subject": "invalid value", "object": "blocked"}]
    lab.delay = .01
    failed, blocked = invoke(lab.path, ["start", {"runId": "bad"}], ["start", {"runId": "backoff"}])
    assert failed["calls"] == 1 and failed["failures"] and not blocked["calls"] and blocked["skipped"]
    import hashlib
    window = next((lab.path.parent / "state").glob("*.window"))
    def usage():
        return json.loads(window.read_text())["sources"][hashlib.sha256(b"rates").hexdigest()]
    assert usage()["rate"] == 4
    time.sleep(1.05)
    server.rows["fetchbeta"] = rows
    good, = invoke(lab.path, ["start", {"runId": "recover"}])
    assert good["verified"] == 1 and usage()["rate"] == 5
    server.rows["fetchbeta"] = [{"subject": "invalid value", "object": "blocked"}]
    for i in range(3):
        time.sleep(i * 1.05)
        bad, = invoke(lab.path, ["start", {"runId": f"fail{i}"}])
        assert bad["failures"] == 1 and bad["calls"] == 1, bad
    assert usage()["retryAfter"] > time.time() * 1000 + 50000
    blocked, = invoke(lab.path, ["start", {"runId": "breaker"}])
    assert not blocked["calls"] and blocked["skipped"], blocked
    server.rows["fetchbeta"] = rows
    print("Adaptive source limit 8 -> 4 -> 5, backoff and breaker PASS", flush=True)


if __name__ == "__main__":
    with ExitStack() as stack:
        lab = Lab(stack)
        routing(lab)
        faults(lab)
        revoke(lab)
        rates(lab)
        budgets(lab)
