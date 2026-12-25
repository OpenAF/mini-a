"""Exercise both native OpenAF model roles with real HTTP clients and synthetic public evidence."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.calls.append((self.path, body, self.headers.get("Authorization")))
        assert "SECRET_PAGE" not in json.dumps(body)
        assert not any(key in body for key in ["tools", "tool_choice", "functions", "previous_response_id"])
        prompt = json.loads(body["messages"][-1]["content"])
        assert "Lagoon" in str(prompt["evidence"])
        goal = prompt.get("goal")
        answer = {"finish": True, "claims": [[0, "Coral", "inhabits", 0, "Lagoon", 0.8]]}
        if goal == "another turn":
            answer = {"offset": 0}
        message = {"role": "assistant", "content": json.dumps(answer)}
        if self.path == "/api/chat":
            result = dict(model="local", message=message, done=True, done_reason="stop",
                          prompt_eval_count=120, eval_count=25)
        else:
            assert self.path == "/v1/chat/completions", self.path
            result = dict(model="remote", choices=[dict(index=0, finish_reason="stop", message=message)])
            if goal != "missing":
                count = 500 if goal == "over" else 25
                result["usage"] = dict(prompt_tokens=120, completion_tokens=count, total_tokens=120 + count)
        data = json.dumps(result).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


SCRIPT = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw" })
var cfg = runner.targetConfig()
function report(key, value) {
  print("RESULT " + key + " " + JSON.stringify(value))
}
function run(action, params) {
  return runner.execute(runner.spec("discovery." + action, params), { confirm: true })
}
function save() {
  active = MiniADiscoveryProfile.manage(cfg, { action: "save", profile: p, revision: active.revision, confirm: true })
}
function denied() {
  try {
    MiniADiscoveryProfile.manage(cfg, { action: "validate", profile: p })
  } catch (e) {
    return e.discoveryCode
  }
  return "allowed"
}
try {
  var catalog = MiniADiscoveryProfile.manage(cfg, { action: "catalog" })
  report("catalog", catalog)
  var main = catalog.models.find(m => m.role === "main")
  var lc = catalog.models.find(m => m.role === "lc")
  var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  // Use the local console picker to grant the main role with both models present.
  global.__mini_a_wikiman_lib_mode = true
  loadLib(__miniAPath("js/session/mini-a-wikiman.js"), true)
  var choices = [1, 0, 1, 1, 1, 0, 1]
  var ui = {
    choose: function() { return choices.length ? choices.shift() : -1 },
    print: function() {}
  }
  new MiniAWikiMan(runner.args, ui).manageDiscovery(cfg, active)
  active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  report("picker", active.profile.exploration.recipient === main.recipient && !choices.length)
  var p = active.profile
  p.sources[0].wiki.exclude = ["Hidden"]
  p.sources[0].wiki.semantic = true
  p.exploration = { tokens: 20000, inputTokens: 4096, outputTokens: 256 }
  report("noConsent", denied())
  p.exploration.recipient = main.recipient
  runner.args.model = { type: "openai", model: "remote", url: "https://other.invalid", key: "changed" }
  report("changed", denied())
  delete runner.args.model
  runner.args.policy = { network: { allowDomains: ["approved.invalid"] } }
  report("network", denied())
  delete runner.args.policy
  p.exploration.maxCostUsd = 0.01
  save()
  report("index", runner.execute(runner.spec("wiki.reindex"), { confirm: true }))
  report("preview", run("preview", { runId: "main" }))
  report("main", run("start", { runId: "main", goal: "another turn" }))
  report("missing", run("start", { runId: "missing", goal: "missing" }))
  // Respect the coordinator’s shared failure backoff across run IDs.
  sleep(1100)
  report("over", run("start", { runId: "over", goal: "over" }))
  p.exploration.maxCostUsd = 0
  save()
  report("cost", run("start", { runId: "cost" }))
  p.exploration.recipient = lc.recipient
  report("noPricing", denied())
  delete p.exploration.maxCostUsd
  p.exploration.tokens = 4351
  save()
  report("tokens", run("start", { runId: "tokens" }))
  p.exploration.tokens = 4352
  save()
  sleep(2100)
  report("lc", run("start", { runId: "lc" }))
  report("query", run("query", { runId: "lc", view: "ontology" }))
} catch (e) {
  printErr("Fixture failed " + e.discoveryCode + " " + e.stack)
}
"""


def exercise():
    offline = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
    bounds = subprocess.check_output(["oaf", "-f", "tests/wikiDiscoveryBounds.js"], env=offline, text=True, timeout=30)
    assert "Discovery bounds PASS" in bounds, bounds

    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        server.calls = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = Path(folder).resolve()
        root = base / "wiki"
        (root / "Hidden").mkdir(parents=True)
        (root / "Hidden" / "Private.md").write_text("# SECRET_PAGE\n")
        (root / "Habitat.md").write_text("# Coral in the Lagoon\n")
        endpoint = f"http://127.0.0.1:{server.server_port}"
        main = dict(type="openai", url=endpoint, model="remote", key="fake-secret",
                    params=dict(tools=[dict(type="web_search")], previous_response_id="no-history"),
                    pricing=dict(input_per_million=2, output_per_million=4))
        env = dict(os.environ, ROOT=str(root), MINIA_DISCOVERY_DIR=str(base / "operator"),
                   OAF_MODEL=json.dumps(main),
                   OAF_LC_MODEL=f'(type: ollama, model: local, url: "{endpoint}", params: (num_predict: 128))')
        for key in ["MINIA_DISCOVERY_PROFILE", "MINIA_DISCOVERY_WIKI_MODEL", "OAF_MINI_A_WIKI_LEXICAL"]:
            env.pop(key, None)
        # Exercise terminal routing before a managed profile exists.
        cli = ["ojob", "utils/wikiDiscover.yaml", f"wikiroot={root}", "wikiaccess=rw"]
        bedrock = dict(type="bedrock", options=dict(model="anthropic.claude-v2", region="eu-west-1"))
        cli_env = dict(env, OAF_MODEL=json.dumps(bedrock))
        for operation, flag, expected in [
            ("catalog", "dryrun=false", "models"),
            ("profile", "discoverypolicy=false", "profile"),
            ("catalog", "dryrun=wrong", "invalid_dryrun"),
            ("profile", "discoverypolicy=wrong", "invalid_policy_flag"),
        ]:
            cmd = cli + [f"discoveryoperation={operation}", 'discoveryparams={"action":"get"}', flag]
            check = subprocess.run(cmd, text=True, capture_output=True, env=cli_env, timeout=30)
            result = json.loads(check.stdout)
            if expected.startswith("invalid_"):
                assert check.returncode and result.get("error") == expected, result
            else:
                assert check.returncode == 0 and expected in result, result
                if operation == "catalog":
                    assert any(m["model"] == bedrock["options"]["model"] for m in result["models"]), result

        out = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=100)
        results = {k: json.loads(v) for line in out.splitlines() if line.startswith("RESULT ")
                   for _, k, v in [line.split(" ", 2)]}
        assert "fake-secret" not in out
        for file in (base / "operator").rglob("*.json"):
            assert "fake-secret" not in file.read_text()
        assert results["picker"]
        assert [m["role"] for m in results["catalog"]["models"]] == ["lc", "main"]
        assert all(results[k] == "wiki_model_consent_required" for k in ["noConsent", "changed", "network"])
        assert results["preview"]["maxModelCalls"] == 1 and results["preview"]["maxCostUsd"] == 0.009216
        run = results["main"]
        assert run["calls"] == 1 and run["failures"] == 0, run
        assert run["budget"]["childCost"] == 0.009216 and run["budget"]["estimatedCostUsd"] == 0.00034
        assert results["missing"]["rounds"][-1]["error"] == "model_usage_required"
        assert results["over"]["rounds"][-1].get("error") == "model_usage_exceeded", results["over"]
        assert results["cost"]["calls"] == results["tokens"]["calls"] == 0
        assert results["noPricing"] == "model_pricing_required"
        assert results["lc"]["budget"]["childCost"] is None
        assert results["lc"]["budget"]["inputTokens"] == 120
        assert any(c["predicate"] == "inhabits" for c in results["query"]["claims"])
        assert len(server.calls) == 4, len(server.calls)
        for path, body, auth in server.calls[:3]:
            assert path == "/v1/chat/completions" and body["max_tokens"] == 256
            assert auth == "Bearer fake-secret"
        assert server.calls[-1][1]["options"]["num_predict"] == 128
        server.shutdown()
        print("Native main and LC models, consent, network, isolation, credentials, usage and budgets PASS")


if __name__ == "__main__":
    exercise()
