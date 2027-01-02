"""Cross documentation availability with actual placement. Loopback only."""
from contextlib import ExitStack
import json
import time
from wikiDiscoveryWorkers import Lab, invoke


def compare(lab):
    modes = ["sequential", "local_parallel", "remote", "mixed"]
    # Hold tool inventories, budgets, names and the technical type constant.
    # An empty manual cannot establish an application-to-table mapping.
    for i, variant in enumerate(("documented", "partial", "zero")):
        lab.gateways[0].rows["fetchalpha"] = [dict(subject="invoice", object="z17")] if i == 0 else []
        lab.gateways[1].rows["fetchbeta"] = [dict(subject="z17", object="table")] if i != 2 else []
        for j in range(3):
            order = modes[j:] + modes[:j]
            for mode in order:
                lab.configure(mode)
                run = dict(runId=variant+mode+str(j))
                begin = time.monotonic()
                status, result = invoke(lab.path, ["start", run], ["query", dict(run, subject="invoice")])
                ms = round(1000*(time.monotonic()-begin))
                assert status["execution"]["mode"] == mode and status["execution"]["peak"] == lab.peak, status
                assert lab.calls() == [1, 1] and not status["failures"] and status["calls"] == 2, status
                assert status["verified"] == 2-i and ms < 30000
                if i == 0:
                    assert "technical/catalog/z17" in result["answer"] and len(result["evidence"]) == 2
                    assert all(o["id"] in result["answer"] for o in result["evidence"])
                else:
                    assert result["answer"] == "unknown" and not result["claims"]
                lab.clean()
                print(json.dumps(dict(context=variant, mode=mode, repeat=j, ms=ms, peak=lab.peak,
                                      verified=status["verified"], calls=status["calls"],
                                      workerBytes=sum(sum(map(len, p.wire)) for p in lab.proxies),
                                      sourceBytes=status["budget"]["received"])), flush=True)


if __name__ == "__main__":
    with ExitStack() as stack:
        compare(Lab(stack))
