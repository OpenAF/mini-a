"""Generated reads continue until listed items are covered. Scripted local model and MCP, no provider."""
import json
import os
import re
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from wikiDiscoveryAutonomous import rpc

ITEMS = [f"box_{i:02d}" for i in range(12)]


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        response = self.tool(request) if self.path == "/mcp" else self.model(request)
        data = json.dumps(response).encode() if response else b""
        self.send_response(200 if response else 202)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def tool(self, request):
        if request["method"] == "tools/list":
            schema = dict(type="object", properties=dict(q=dict(type="string")), required=["q"])
            result = dict(tools=[
                dict(name="ask", description="Run a query", inputSchema=schema, annotations=dict(readOnlyHint=True, idempotentHint=True)),
                dict(name="change", description="Run a change", inputSchema=schema, annotations=dict(readOnlyHint=False))])
        elif request["method"] == "tools/call":
            assert request["params"]["name"] == "ask"
            query = request["params"]["arguments"]["q"]
            self.server.queries.append(query)
            names = re.findall(r"box_\d+", query)
            rows = [dict(box_name=n, part=f"{n}_{p}") for n in names for p in ("lid", "base")] if names else \
                [dict(box_name=n) for n in ITEMS]
            result = dict(content=[dict(type="text", text=json.dumps(dict(results=rows)))])
        else:
            return rpc(request)
        return dict(jsonrpc="2.0", id=request["id"], result=result)

    def model(self, request):
        prompt = json.loads(request["messages"][-1]["content"])
        self.server.prompts.append((request["messages"][0]["content"], prompt))
        decision = dict(finish=True, gap="Nothing else to read.")
        if prompt.get("phase") != "consolidation" and prompt["tools"]:
            tool, = prompt["tools"]
            assert tool["generatedRead"] and tool["name"] == "ask"
            unread = prompt.get("unreadItems")
            if not prompt["recent"]:
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(q="list"), list="box_name"))
            elif unread and not self.server.lazy and prompt.get("gap"):
                # Stop early once, then follow the request to continue.
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(q="parts of " + " ".join(unread["next"][:5]))), gap="more")
        return dict(model="fixture", choices=[dict(finish_reason="stop", message=dict(role="assistant", content=json.dumps(decision)))],
                    usage=dict(prompt_tokens=310, completion_tokens=120, total_tokens=430))


SCRIPT = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
try {
  var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw", mcp: JSON.parse(getEnv("CONNECTIONS")) })
  // Studio supplies saved permissions in this form. Launch definitions alone stay read-only.
  runner.discoveryMcp = () => JSON.parse(getEnv("CONNECTIONS")).map(c => ({ config: c, label: c.id, settings: { revision: "1" } }))
  var cfg = runner.targetConfig()
  runner.execute(runner.spec("wiki.reindex"), { confirm: true })
  var initial = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  var profile = initial.profile
  var catalog = MiniADiscoveryExploration.catalog(cfg)
  profile.calls = Number(getEnv("CALLS"))
  profile.exploration = { recipient: catalog.recipient }
  if (getEnv("TOKENS")) profile.exploration.tokens = Number(getEnv("TOKENS"))
  profile.sources = [{ id: "store", domain: "external", inventory: true, mcp: MiniADiscoveryExploration.catalog(cfg, "store").items
    .filter(t => t.approved).map(t => ({ name: t.name, digest: t.digest, write: true })) }]
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: profile, revision: initial.revision, confirm: true })
  var run = (action, params) => runner.execute(runner.spec("discovery." + action, params), { confirm: true })
  print("RESULT " + JSON.stringify(run("start", { runId: "test", goal: "Read-only. List all boxes and their parts" })))
  var status = run("status", { runId: "test" })
  print("RESULT " + JSON.stringify(run("refresh", { runId: "test", reprocess: true, revision: status.revision })))
} catch (e) {
  print("FAILURE " + e + " " + e.discoveryCode + " " + e.stack)
}
"""


def exercise(calls, tokens="", lazy=False):
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        server.queries, server.prompts, server.lazy = [], [], lazy
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = Path(folder).resolve()
        (base / "wiki").mkdir()
        (base / "wiki" / "Page.md").write_text("# Page\n\nText.\n")
        url = f"http://127.0.0.1:{server.server_port}"
        grant = dict(readOnly=False, publicRelease=True, enforcedLimits=True, zeroCost=True, reads=[], writes=["ask", "change"])
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OAF_", "MINIA_"))}
        env.update(MINIA_DISCOVERY_DIR=str(base / "operator"), ROOT=str(base / "wiki"), CALLS=str(calls), TOKENS=str(tokens),
                   CONNECTIONS=json.dumps([dict(id="store", type="remote", url=url + "/mcp", discovery=grant)]),
                   MINIA_DISCOVERY_WIKI_MODEL=json.dumps(dict(model="fixture", url=url + "/v1/chat/completions", zeroCost=True,
                                                              enforcedLimits=True, terms=[], inputTokens=8192, outputTokens=256)))
        out = subprocess.check_output(["oaf", "-c", SCRIPT], text=True, env=env, timeout=120)
        server.shutdown()
        results = [json.loads(line[7:]) for line in out.splitlines() if line.startswith("RESULT ")]
        assert len(results) == 2 and all(r["ok"] for r in results), out[-4000:]
        return results, server.queries, server.prompts


if __name__ == "__main__":
    # A model that wants to stop early is asked to continue, and every listed item is read in batches.
    (run, again), queries, prompts = exercise(24)
    coverage, = run["exploration"]["listCoverage"]
    assert coverage["read"] == coverage["total"] == 12 and not coverage["unread"], run
    assert len(queries) == 4 and run["reason"] == "exhausted" and not run.get("incompleteReason"), (queries, run["reason"])
    assert any(p.get("phase") == "consolidation" for _, p in prompts)
    assert again["exploration"]["listCoverage"] == run["exploration"]["listCoverage"]

    # A model that never continues cannot loop, and the run says what is missing.
    (run, again), queries, prompts = exercise(24, lazy=True)
    coverage, = run["exploration"]["listCoverage"]
    assert coverage["read"] == 0 and len(coverage["unread"]) == 5 and len(queries) == 1, run
    assert run["reason"] == "incomplete" and run["incompleteReason"] == "unread_items" and run["calls"] < 10, run
    # Reprocessing reads no source, so it cannot complete the list.
    assert again["incompleteReason"] == "unread_items", again

    # A small token limit still leaves one model call to review what was read.
    (run, _), queries, prompts = exercise(24, tokens=8448 * 3)
    assert run["modelCalls"] == 3 and run["incompleteReason"] == "unread_items", run
    assert any(p.get("phase") == "consolidation" for _, p in prompts[:3]), run
    print("ALL PASS")
