"""Run authenticated Discovery through Studio against a counting HTTP MCP and a scripted planner."""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import uuid

ROOT = Path(__file__).resolve().parents[1]
HEADER = "X-Gateway-Credential"
SECRETS = ("gateway-owner-first-76549832", "gateway-owner-second-54106987")
SERVICE = "Bearer static-service-439871"


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_json(self, body, status=200):
        encoded = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_POST(self):
        message = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/v1/chat/completions":
            context = json.loads(message["messages"][-1]["content"])
            self.server.prompts.append(context)
            tools = context.get("tools", [])
            decision = dict(finish=True)
            if tools and not context.get("recent"):
                decision = dict(call=dict(toolId=tools[0]["toolId"], args={}))
            elif context.get("evidence"):
                evidence = context["evidence"][0]["id"]
                decision["claims"] = [[evidence, "Porites", "subClassOf", evidence, "Coral", .9]]
            return self.send_json(dict(model="fixture", choices=[dict(finish_reason="stop",
                                                                       message=dict(role="assistant", content=json.dumps(decision)))],
                                       usage=dict(prompt_tokens=210, completion_tokens=40, total_tokens=250)))
        method = message["method"]
        identity = self.headers.get(HEADER)
        approval = self.headers.get("hitl-approval-id")
        self.server.requests.append((self.path, method, identity, approval, self.headers.get("Authorization"),
                                     self.headers.get("X-Static")))
        if self.path == "/redirect":
            self.send_response(307)
            self.send_header("Location", "/sink")
            self.end_headers()
            return
        if self.path != "/mcp" or identity not in SECRETS or identity == self.server.rejected or self.headers.get("Authorization"):
            return self.send_json({}, 401)
        if "id" not in message:
            self.send_response(202)
            self.end_headers()
            return
        if method == "server/discover":
            return self.send_json(dict(jsonrpc="2.0", id=message["id"], error=dict(code=-32601, message="Legacy")))
        if method == "initialize":
            result = dict(protocolVersion=message["params"]["protocolVersion"], capabilities={"tools": {}},
                          serverInfo=dict(name="fixture", version="1"))
        elif method == "tools/list":
            description = "Read fixture record" if not self.server.changed else "Changed contract"
            result = dict(tools=[dict(name="catalog", description=description,
                                     annotations=dict(readOnlyHint=True),
                                     inputSchema=dict(type="object", properties={}, additionalProperties=False)),
                                 dict(name="erase", inputSchema=dict(type="object"))])
        elif method == "tools/call":
            assert message["params"] == {"name": "catalog", "arguments": {}}, message
            release = identity if self.server.echo else "Porites is a Coral. " + (
                "Reef-A" if identity == SECRETS[0] else "Reef-B")
            result = dict(content=[dict(type="text", text=release)])
        else:
            result = {}
        self.send_json(dict(jsonrpc="2.0", id=message["id"], result=result))


DRIVER = '''
var base = getEnv("DISCOVERY_TEST_BASE")
loadLib(base + "/js/studio/wiki-studio-bootstrap.js")
wikiStudioBootstrap(base)
loadLib(base + "/js/studio/wiki-studio-config.js")
loadLib(base + "/js/studio/wiki-studio-mcp.js")
var options = JSON.parse(getEnv("DISCOVERY_TEST_STUDIO"))
if (isDef(getEnv("DISCOVERY_TEST_BATCH"))) {
  loadLib(__miniAPath("js/web/mini-a-web-mcp.js"))
  loadLib(__miniAPath("js/core/mini-a-subtask.js"))
  var storage = { directory: options.studiohome + "/.mcp-owners", reserved: ["authorization"] }
  var manager = MiniAWebMcpHeaders(options, storage)
  var original = options.mcp[0]
  var identities = JSON.parse(getEnv("DISCOVERY_TEST_BATCH"))
  var clients = identities.map(pair => manager.bind(pair[0], { "x-gateway-credential": pair[1] }))
  var factory = function(config, authorization) {
    return { config: config, original: original, authorization: authorization, schema: MiniAIngestAdapter.mcpSchema() }
  }
  var body = { tool: "catalog", arguments: {} }
  var rejected = false
  try {
    var changed = Object.assign({}, original, { url: original.url.replace(/mcp$/, "sink") })
    MiniAIngestAdapter.withMcpTool(factory(changed, clients[0]), body, value => value)
  } catch (e) {
    rejected = e.code === "mcp_auth_required"
  }
  if (!rejected) throw new Error("Modified destination used the original authorization")
  var batch = new SubtaskManager({}, { maxConcurrent: 2 })
  var results = batch.runDiscoveryBatch([0, 1], function(index) {
    try {
      return MiniAIngestAdapter.withMcpTool(factory(original, clients[index]), body, value => value.content[0].text)
    } catch (e) {
      return { error: e.code || e.message }
    }
  })
  if (!results.every((result, index) => isString(result) && result.includes(index === 0 ? "Reef-A" : "Reef-B"))) {
    throw new Error("Local batch changed identity: " + JSON.stringify(results))
  }
  print("Scoped local batch passed")
  exit(0)
}
var studio = new WikiStudioServer(wikiStudioConfig(options, base))
// This is a trusted host callback. The normal Discovery approval is still required separately.
studio.discoveryReview = function(pending) {
  return io.fileExists(getEnv("DISCOVERY_TEST_DENY")) ? "reject" : "approve"
}
studio.start()
java.lang.Thread.sleep(300000)
'''


def exercise(tmp):
    fixture = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
    fixture.requests, fixture.prompts = [], []
    fixture.changed = fixture.echo = False
    fixture.rejected = None
    threading.Thread(target=fixture.serve_forever, daemon=True).start()
    endpoint = f"http://127.0.0.1:{fixture.server_port}"
    driver = tmp / "studio.js"
    driver.write_text(DRIVER)
    allowed = tmp / "wikis"
    wiki = allowed / "test"
    wiki.mkdir(parents=True)
    state, profiles = tmp / "state", tmp / "profiles"
    deny = tmp / "deny"
    token = uuid.uuid4().hex
    sessions = tuple(str(uuid.uuid4()) for _ in SECRETS)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    launch = [
        dict(id="fixture", type="streamable-http", url=endpoint + "/mcp",
             options={"requestHeaders": {"authorization": SERVICE, HEADER.lower(): "stale", "X-Static": "retained",
                                         "hitl-approval-id": "configured-forgery"}}),
        dict(id="redirect", type="http", url=endpoint + "/redirect"),
    ]
    grant = dict(readOnly=True, publicRelease=True, enforcedLimits=True, zeroCost=True, reads=["catalog"])
    launch[0]["discovery"] = grant
    launch[1]["discovery"] = grant
    plugin = tmp / "plugin"
    plugin.mkdir()
    (plugin / "plugin.json").write_text(json.dumps({
        "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "fixture"}))
    (plugin / "mcp.json").write_text(json.dumps({
        "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
        "mcpServers": {"foreign": {"type": "streamable-http", "url": endpoint + "/mcp"}}}))
    options = dict(mcp=launch, mcpheaders=HEADER, studiohome=str(state), studioallowroots=[str(allowed)],
                   wikidiscoverydir=str(profiles), openbrowser=False, onport=port, hitl="policy",
                   policy={"tools": {"approval": ["catalog"]}},
                   plugins=str(plugin))
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_DISCOVERY", "OAF_"))}
    env.update(STUDIO_TOKEN=token, DISCOVERY_TEST_BASE=str(ROOT), DISCOVERY_TEST_STUDIO=json.dumps(options),
               DISCOVERY_TEST_DENY=str(deny), MINIA_DISCOVERY_WIKI_MODEL=json.dumps(
                   dict(model="fixture", url=endpoint + "/v1/chat/completions", inputTokens=8192, outputTokens=1024,
                        terms=[], enforcedLimits=True, zeroCost=True)))
    log = tmp / "studio.log"

    def start():
        with log.open("a") as out:
            process = subprocess.Popen(["oaf", "-f", str(driver)], env=env, cwd=tmp, stdout=out,
                                       stderr=out, start_new_session=True)
        for _ in range(150):
            try:
                api("health")
                return process
            except URLError:
                if process.poll() is not None:
                    raise AssertionError(log.read_text())
                time.sleep(.2)
        stop(process)
        raise AssertionError(log.read_text())

    def stop(process):
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=20)

    def api(path, body=None, tenant=0, status=200, session=None, credential=None, extra=None):
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        if tenant is not None:
            headers.update({"X-Mini-A-Session-Id": session or sessions[tenant],
                            HEADER: credential or SECRETS[tenant]})
        headers.update(extra or {})
        request = Request(f"http://127.0.0.1:{port}/api/v1/" + path,
                          data=json.dumps(body).encode() if body is not None else None, headers=headers)
        try:
            response = urlopen(request, timeout=60)
        except HTTPError as e:
            response = e
        with response:
            result = json.load(response)
            assert response.status == status, (path, response.status, result)
            return result

    def profile(action, tenant=0, status=200, **fields):
        return api("wikis/fixture/discovery/profile", dict(action=action, **fields), tenant, status)

    def run(action, tenant=0, **params):
        return api("wikis/fixture/discovery/" + action, dict(params=params, confirm=True), tenant)

    def configure(tenant):
        start = profile("get", tenant)
        catalog = profile("catalog", tenant)
        selected, = (t for t in profile("catalog", tenant, connection="fixture")["items"] if t["approved"])
        assert selected["name"] == "catalog"
        draft = start["profile"]
        draft.update(control=True, publish=False, requireApproval=True, calls=5, exploration=dict(
            recipient=next(m["recipient"] for m in catalog["models"] if m["role"] == "gateway")))
        draft["sources"] = [dict(id="fixture", domain="reef", inventory=True,
                                 mcp=[dict(name="catalog", digest=selected["digest"])])]
        profile("save", tenant, profile=draft, revision=start["revision"], confirm=True)
        return draft, selected["digest"]

    process = start()
    try:
        # A verifier created by PR #199 can acquire a scope and resume across a restart.
        old_record = json.dumps([sessions[0], [[HEADER.lower(), SECRETS[0]]]], separators=(",", ":"))
        (state / ".mcp-owners" / sessions[0]).write_text(hashlib.sha384(old_record.encode()).hexdigest())
        api("wikis", dict(id="fixture", name="Fixture", root=str(wiki), access="rw"))
        path = "wikis/fixture/discovery/profile"
        body = dict(action="catalog", connection="fixture")
        before = len(fixture.requests)
        api(path, body, tenant=None, status=403)
        input_error = api("wikis/fixture/discovery/start", dict(params=dict(runId="bad", goal=SECRETS[0])), status=400)
        assert input_error["error"]["code"] == "mcp_sensitive_input"
        assert len(fixture.requests) == before
        # Both tenants enumerate the same schema with their own transport identity.
        profiles_and_pins = [configure(tenant) for tenant in (0, 1)]
        assert profiles_and_pins[0][1] != profiles_and_pins[1][1]
        draft = profiles_and_pins[0][0]
        worker = dict(id="worker", zone="test", url=endpoint + "/discovery")
        candidate = dict(draft, sources=[dict(draft["sources"][0], worker=worker)])
        before = len(fixture.requests)
        assert profile("validate", profile=candidate, status=400)["error"]["code"] == "scope_denied"
        assert len(fixture.requests) == before
        api(path, body, tenant=0, credential=SECRETS[1], status=403)
        fixture.rejected = SECRETS[0]
        before = len(fixture.requests)
        assert profile("catalog", status=502, connection="fixture")["error"]["code"] == "mcp_unavailable"
        assert all(r[2] == SECRETS[0] and r[4] is None for r in fixture.requests[before:])
        fixture.rejected = None
        api(path, body, tenant=0, extra={"Hitl-Approval-Id": "client-forgery"})
        assert profile("catalog", status=502, connection="redirect")["error"]["code"] == "mcp_unavailable"
        assert not any(p == "/sink" for p, *_ in fixture.requests)
        plugin_id, = (e["id"] for e in profile("catalog")["items"] if e["id"] not in ("fixture", "redirect"))
        before = len(fixture.requests)
        profile("catalog", connection=plugin_id, status=400, review=True)
        assert len(fixture.requests) == before

        a = run("start", runId="shared-name", goal="Read reef evidence")
        b = run("start", 1, runId="shared-name", goal="Read reef evidence")
        assert a["status"] == b["status"] == "paused" and a["approval"] != b["approval"]
        assert not any(method == "tools/call" for _, method, *_ in fixture.requests)
        assert run("resume", 1, runId="shared-name", approval=a["approval"])["error"] == "approval_required"

        # Resume the same authorized scope after restarting the listener.
        stop(process)
        process = start()
        fixture.changed = True
        assert run("resume", runId="shared-name", approval=a["approval"])["error"] == "schema_changed"
        fixture.changed = False
        run("resume", runId="shared-name", approval=a["approval"])
        deny.touch()
        run("resume", 1, runId="shared-name", approval=b["approval"])
        deny.unlink()
        calls = [r for r in fixture.requests if r[1] == "tools/call"]
        assert len(calls) == 1 and calls[0][2] == SECRETS[0] and uuid.UUID(calls[0][3]), calls
        assert all(r[3] is None for r in fixture.requests if r[1] != "tools/call")
        assert all(r[4] is None for r in fixture.requests)
        assert all(r[5] == "retained" for r in fixture.requests if r[0] == "/mcp")
        assert {r[2] for r in fixture.requests if r[1] == "initialize"} == set(SECRETS)
        assert run("runs")["runs"][0]["runId"] == "shared-name"
        assert run("status", 1, runId="missing")["error"] == "run_missing"
        assert not run("query", 1, runId="shared-name", view="ontology")["evidence"]
        assert run("query", runId="shared-name", view="ontology")["evidence"]

        saved = [json.loads(p.read_text()) for p in profiles.glob("*.store/*.json")
                 if "shared-name" in p.read_text()]
        assert len(saved) == 2 and len({record["authorizationScope"] for record in saved}) == 2, saved
        accepted, = (r for r in saved if r["exploration"]["samples"])
        blocked, = (r for r in saved if not r["exploration"]["samples"])
        assert {s["authorizationScope"] for s in accepted["exploration"]["samples"]} == {accepted["authorizationScope"]}
        assert all(o["authorizationScope"] == accepted["authorizationScope"] for o in accepted["observations"])
        assert any(r.get("error") == "mcp_action_approval_required" for r in blocked["rounds"])

        # Even an upstream that echoes authorization cannot write it to evidence or a checkpoint.
        fixture.echo = True
        paused = run("start", runId="echo", goal="Read fixture")
        result = run("resume", runId="echo", approval=paused["approval"])
        assert result["rounds"][-1]["error"] == "mcp_sensitive_result", result
        later = [r for r in fixture.requests if r[1] == "tools/call"]
        assert len(later) == 2 and later[0][3] != later[1][3]
        for tree in (state, profiles):
            for file in tree.rglob("*"):
                if file.is_file():
                    contents = file.read_bytes()
                    assert not any(value.encode() in contents for value in (*SECRETS, SERVICE)), file
        assert not any(secret in json.dumps(fixture.prompts) for secret in SECRETS)
        fixture.echo = False
        before = len(fixture.requests)
        batch = subprocess.run(["oaf", "-f", str(driver)], cwd=tmp, timeout=30, capture_output=True, text=True,
                               env=dict(env, DISCOVERY_TEST_BATCH=json.dumps(list(zip(sessions, SECRETS)))))
        assert batch.returncode == 0 and "Scoped local batch passed" in batch.stdout.splitlines(), batch.stdout + batch.stderr
        requests = fixture.requests[before:]
        assert not any(r[0] == "/sink" for r in requests)
        assert sorted(r[2] for r in requests if r[1] == "tools/call") == sorted(SECRETS), (batch.stdout, batch.stderr, [
            (p, method, SECRETS.index(identity) if identity in SECRETS else None)
            for p, method, identity, *_ in requests])
        print("PASS: authenticated Discovery catalog, approval, resume, evidence and transport isolation")
    finally:
        stop(process)
        fixture.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="wiki-discovery-headers-", dir="/private/tmp") as tmp:
        exercise(Path(tmp))
