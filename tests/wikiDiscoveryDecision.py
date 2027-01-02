"""Optional prioritisation ablation, local scripted System One only.

The replay always chooses the first option. Counterbalance input order.
Only synthetic labels cross this test boundary. No production planner flag.
"""
import json
import os
import subprocess
import tempfile
import threading
from decisionMcp import Provider
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup


def choices(port):
    script = """
load("js/core/mini-a-decision.js")
var client = new MiniADecision({ modeldec: JSON.parse(getEnv("FIXTURE_MODEL")) })
if (!client.isConfigured() || !client.getCapabilities().capabilities) throw "Decision unavailable"
var options = [{ similar: "Catalog", mapsTo: "Mapping" }, { mapsTo: "Mapping", similar: "Catalog" }]
options.forEach(function(criteria) {
  var result = client.decide({ focus: "mapsTo" }, {
    route: { type: "choice", instructions: "Prioritize evidence matching the focus", criteria: criteria }
  })
  print("RESULT " + JSON.stringify([result.response.answers.route.value, result.stats.tokens.total]))
})
"""
    config = dict(type="ollama", model="fixture", url=f"http://127.0.0.1:{port}", timeout=3000)
    out = subprocess.check_output(["oaf", "-c", script], timeout=20, text=True,
                                  env=dict(os.environ, FIXTURE_MODEL=json.dumps(config)))
    ranked = [json.loads(line[7:]) for line in out.splitlines() if line.startswith("RESULT ")]
    assert len(ranked) == len(Provider.calls) == 2 and all(r[1] == 12 for r in ranked), out
    return ranked


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as provider:
        for host in (provider, server):
            threading.Thread(target=host.serve_forever, daemon=True).start()
        scores = [0, 0]
        for index, (choice, tokens) in enumerate(choices(provider.server_port)):
            with tempfile.TemporaryDirectory() as folder:
                profile = setup(folder, server)
                policy = json.loads(profile.read_text())
                policy.update(calls=1, publish=False)
                source = policy["sources"][0]
                rule = source["allow"][0]
                source["allow"] = [dict(rule, name="catalog", predicate="similar", support="candidate"), rule]
                server.names = ["catalog", "lookup"][::1 if index == 0 else -1]
                server.rows["catalog"] = [{"subject": "invoice", "object": "archive"}]
                profile.write_text(json.dumps(policy))
                for arm, goal in enumerate(("mapsTo", choice)):
                    params = dict(runId="arm" + str(arm))
                    status, answer = invoke(profile, ["start", dict(params, goal=goal)],
                                            ["query", dict(params, predicate="mapsTo")])
                    assert status["calls"] == 1 and not status["failures"]
                    scores[arm] += int("x19" in answer["answer"])
                assert sum(m == "tools/call" for m, _ in server.trace) == 2
        print("Correct out of two, deterministic and scripted Decision", scores, "24 scripted tokens")
        assert scores == [2, 1]
        for host in (provider, server):
            host.shutdown()
