"""Disposable Studio and browser check. Requires Playwright and local Chrome."""
from contextlib import ExitStack
import hashlib
import io
import json
import os
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from pathlib import Path
from wikiDiscovery import Gateway, ThreadingHTTPServer, setup


# Supply a deterministic decision to the isolated H2 test. No external model receives requests.
class StudioGateway(Gateway):
    def do_POST(self):
        if self.path == "/mcp" and hasattr(self.server, "lookup_sizes"):
            self.server.lookup_requests += 1
            from wikiDiscoveryAutonomous import rpc
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            if request["method"] == "tools/list":
                schema = dict(type="object", properties=dict(size=dict(type="integer")), required=["size"])
                result = dict(tools=[dict(name="lookup", description="List archived documents", inputSchema=schema,
                                          annotations=dict(readOnlyHint=not getattr(self.server, "mutating", False)))])
            elif request["method"] == "tools/call":
                size = request["params"]["arguments"]["size"]
                self.server.lookup_sizes.append(size)
                result = dict(content=[dict(type="text", text="invoice" if size == 1 else "archive")])
                if size == 3:
                    result = dict(isError=True, content=[dict(type="text", text="private failure detail")])
                if size == 100:
                    result = dict(content=[dict(type="text", text="OVERSIZE_CANARY" + "x" * 300000)])
                if size == 293:
                    rows = [dict(name=f"record-{i}", category="archive", description="x"*48) for i in range(size)]
                    result = dict(structuredContent=dict(items=rows), content=[])
            else:
                reply = rpc(request)
                if reply:
                    return self.send_json(reply)
                self.send_response(202)
                self.end_headers()
                return
            return self.send_json(dict(id=request["id"], jsonrpc="2.0", result=result))
        if self.path not in ("/v1/chat/completions", "/api/chat"):
            return super().do_POST()
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        context = json.loads(body["messages"][-1]["content"])
        if "sources" in context:
            assert set(context) == {"sources"} and "tools" not in body
            assert not any(key in str(context) for key in ["Guide.md", "secret", "http:", "Invoice", "digest"])
            self.server.suggestions.append(context["sources"])
            goal = "Compare " + " and ".join(s["id"] for s in context["sources"]) + " using cited evidence."
            message = dict(role="assistant", content=json.dumps(dict(goal=goal)))
            if self.path == "/api/chat":
                assert body["options"]["num_predict"] == 2048
                response = dict(model="studio-lc", message=message, done=True, prompt_eval_count=120, eval_count=25)
            else:
                # The first main-model request spends its allowance before returning a goal.
                assert body["max_tokens"] == 2048
                limited = len(self.server.suggestions) == 2
                if limited:
                    message["content"] = "{}"
                count = 2048 if limited else 429
                response = dict(model="studio-main", choices=[dict(index=0, finish_reason="length" if limited else "stop", message=message)],
                                usage=dict(prompt_tokens=120, completion_tokens=count, total_tokens=120 + count))
            return self.send_json(response)
        assert os.getenv("DISCOVERY_DB_TEST")
        self.server.prompts.append(context)
        decision = dict(finish=True)
        if context.get("phase") == "consolidation":
            assert context["evidence"] and not context["tools"]
            if context["goal"] == "Read-only pages":
                decision["claims"] = [[0, "invoice", "mapsTo", 1, "archive", 0.8]]
            elif context["goal"] == "Browse saved records":
                first = context["evidence"][0]
                if first["id"] == 0:
                    decision["claims"] = [[0, "record-0", "type", 0, "archive", 0.9],
                                          [0, "fabricated", "type", 0, "archive", 1],
                                          [0, "record-0", "type", 999, "archive", 1]]
                else:
                    decision["gap"] = "No additional supported relationships."
            elif context["goal"] == "Empty answer":
                if self.server.explain:
                    decision["gap"] = "A single label does not establish a relationship."
            else:
                decision["gap"] = "The response contains no supported relationship."
        elif context["goal"] == "Empty answer":
            if not context["recent"]:
                decision = dict(call=dict(toolId=0, args=dict(size=1)))
        elif context["goal"] == "Browse saved records":
            tool, = context["tools"]
            if not context["recent"]:
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(size=293)))
            else:
                saved = context["savedResult"]
                assert saved["last"] >= 32 and not saved["truncated"]
                assert len(context["recent"]) == 1
                first = context["evidence"][0]
                if first["id"] == 0:
                    # A duplicate read must advance to unseen evidence without another tool call.
                    self.server.page = saved["nextOffset"]
                    decision = dict(call=dict(toolId=tool["toolId"], args=dict(size=293)))
                elif first["id"] == self.server.page:
                    decision = dict(readresult=dict(op="grep", pattern="record-292"))
                elif "record-292" in first["excerpt"]:
                    decision["claims"] = [[first["id"], "record-292", "type", first["id"], "archive", 0.8]]
                else:
                    raise AssertionError(first)
        elif context["goal"] in ("Read-only pages", "Change collection"):
            tool, = context["tools"]
            assert tool["maxResponseBytes"] == 65536 and "OVERSIZE_CANARY" not in str(context)
            if context["goal"] == "Change collection":
                assert tool["write"] and not context["recent"]
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(size=100)))
            elif len(context["recent"]) < 3:
                if len(context["recent"]) == 2:
                    previous = context["recent"][-1]
                    assert context["lastError"] == "response_limit" and previous["receivedBytes"] > 300000
                    assert previous["maxResponseBytes"] == 65536 and context["sampleCount"] == 1
                size = [1, 100, 2][len(context["recent"])]
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(size=size)))
            # Finish with no proposals. Only the separate consolidation turn can find this edge.
        elif context["goal"] == "Rejected lookup":
            tool, = context["tools"]
            assert "private failure detail" not in str(context) and not context["evidence"]
            if not context["recent"] or context.get("lastError") == "mcp_tool_error":
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(size=3)))
            else:
                assert context["lastError"] == "duplicate_call"
        elif context["goal"] == "Read-only lookup":
            tool, = context["tools"]
            assert tool["generatedRead"] and tool["name"] == "lookup"
            if not context["recent"] and not context.get("lastError"):
                decision = dict(call=dict(toolId=999, args={}))
            elif len(context["recent"]) < 2:
                if not context["recent"]:
                    assert context["lastError"] == "unapproved"
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(size=len(context["recent"]) + 1)))
            else:
                decision["claims"] = [[0, "invoice", "mapsTo", 1, "archive", 0.8]]
        elif context["goal"] == "Read-only exploration":
            tool, = context["tools"]
            assert tool.get("generatedRead") and not tool.get("write"), tool
            queries = ["SELECT ID FROM SHOP.MISSING", "SELECT ID FROM SHOP.ORDERS WHERE ID=987654321",
                       "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = 'SHOP' ORDER BY TABLE_NAME"]
            if len(context["recent"]) == 1:
                assert context["lastError"] == "mcp_tool_error" and not context["evidence"]
            if len(context["recent"]) < len(queries):
                decision = dict(call=dict(toolId=tool["toolId"], args=dict(sql=queries[len(context["recent"])])))
            else:
                assert "987654321" in str(context["evidence"]), context
                decision["claims"] = [[0, "987654321", "type", 1, "ORDERS", 0.8]]
        elif context["goal"] == "Unavailable":
            decision = dict(call=dict(toolId=999, args={}))
        elif context["tools"]:
            tool, = context["tools"]
            assert tool["write"] and tool["name"] == "kb-do-dml-statement"
            decision = dict(call=dict(toolId=tool["toolId"], args=dict(sql="INSERT INTO SHOP.ORDERS(ID) VALUES(42)")))
        self.send_json(dict(model="fixture", choices=[dict(finish_reason="stop",
            message=dict(role="assistant", content=json.dumps(decision)))],
            usage=dict(prompt_tokens=310, completion_tokens=120, total_tokens=430)))

    def send_json(self, response):
        data = json.dumps(response).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


# Use the Studio API for the complete grant, pin, preview and automated call sequence.
def exercise_writes(settings, db, server):
    catalog = settings(dict(action="catalog"))
    item = catalog["items"][3]
    name = "kb-do-dml-statement"
    defaults = dict(readOnly=False, reads=[], writes=[name], publicRelease=True, enforcedLimits=True, zeroCost=True)
    save = dict(action="saveDefaults", connection=item["id"], revision=item["settings"]["revision"],
                defaults=defaults, confirm=True)
    try:
        settings(save)
        raise AssertionError("Missing write confirmation accepted")
    except urllib.error.HTTPError as error:
        assert error.code == 400
    saved = settings(dict(save, confirmWrites=True))
    tools = settings(dict(action="catalog", connection=item["id"]))["items"]
    selected, = [t for t in tools if t["approved"]]
    assert selected["name"] == name and selected["write"]
    initial = settings(dict(action="get"))
    profile = initial["profile"]
    gateway = next(m for m in catalog["models"] if m["role"] == "gateway")
    profile["exploration"] = dict(recipient=gateway["recipient"])
    pin = dict(name=name, digest=selected["digest"], write=True)
    # Match a wiki with only administrative pages in scope.
    wiki = dict(id="current-wiki", domain="wiki", inventory=True,
                wiki=dict(scope="pages", include=["index.md"], semantic=True, modelAssistance="off"))
    profile["sources"] = [wiki, dict(id=item["id"], domain="external", inventory=True, mcp=[pin])]
    profile["calls"] = 5
    # The profile cannot silently relabel a write as a read.
    del pin["write"]
    try:
        settings(dict(action="validate", profile=profile))
        raise AssertionError("Missing write pin accepted")
    except urllib.error.HTTPError as error:
        assert error.code == 400
    pin["write"] = True
    settings(dict(action="save", profile=profile, revision=initial["revision"], confirm=True))

    def count():
        result = db("tools/call", dict(name="kb-do-sql-query",
                    arguments=dict(sql="SELECT COUNT(*) AS N FROM SHOP.ORDERS WHERE ID=42")), modern=False)
        rows = json.loads(result["content"][0]["text"])
        assert "results" in rows, rows
        return int(rows["results"][0]["N"])

    server.prompts = []
    preview = settings(dict(params=dict(runId="probe")), "preview")
    assert preview["goalRequired"] and preview["eligible"] == [] and preview["maxCalls"] == 0, preview
    assert preview["inventory"][1]["writes"] == [name] and preview["inventory"][1]["eligible"] == 0
    assert preview["inventory"][1]["omitted"]["goal_required"] == 1
    broad = settings(dict(params=dict(runId="directed", goal="  "), confirm=True), "start")
    assert not broad["ok"] and broad["error"] == "goal_required", broad
    subprocess.run(["node", str(base/"tests/wikiDiscoveryManagedStudio.js")], check=True,
                   env=dict(env, DISCOVERY_GOAL_TEST="1"), timeout=50)
    assert count() == 0 and not server.prompts
    capped = settings(dict(params=dict(runId="directed", createOnly=True, goal="Insert order 42", calls=1), confirm=True), "start")
    assert capped["status"] == "completed" and capped["reason"] == "budget" and count() == 0, capped
    entry = settings(dict(params={}), "runs")["runs"][0]
    assert entry["resumable"] and entry["extend"]["minimum"] == 2 and entry["extend"]["maximum"] == 5, entry
    run = settings(dict(params=dict(runId="directed", calls=5), confirm=True), "resume")
    assert run["ok"] and not run["failures"] and count() == 1, run
    assert len(run["exploration"]["calls"]) == 1 and run["exploration"]["calls"][0]["write"]
    # Exercise multiple distinct reads and a JSON-quoted MCP error without replaying DML.
    defaults["writes"].append("kb-do-sql-query")
    saved = settings(dict(save, revision=saved["revision"], defaults=defaults, confirmWrites=True))
    tools = settings(dict(action="catalog", connection=item["id"]))["items"]
    profile["sources"][1]["mcp"] = [dict(name=t["name"], digest=t["digest"], write=True) for t in tools if t["write"]]
    profile["calls"] = 12
    settings(dict(action="save", profile=profile, revision=settings(dict(action="get"))["revision"], confirm=True))
    request = dict(runId="reads", goal="Read-only exploration")
    preview = settings(dict(params=request), "preview")
    assert preview["inventory"][1]["omitted"]["read_only_goal"] == 1, preview
    reads = settings(dict(params=request, confirm=True), "start")
    assert reads["failures"] == 1 and reads["observations"] == 1 and not reads.get("incompleteReason"), reads
    assert reads["exploration"]["samples"] == 2 and not reads["exploration"]["calls"][0]["ok"]
    assert count() == 1
    bad = settings(dict(params=dict(runId="bad", goal="Unavailable"), confirm=True), "start")
    assert bad["reason"] == "incomplete" and bad["calls"] == 3 and bad["incompleteReason"] == "unapproved", bad
    subprocess.run(["node", str(base/"tests/wikiDiscoveryManagedStudio.js")], check=True,
                   env=dict(env, DISCOVERY_INCOMPLETE_TEST="1"), timeout=40)
    settings(dict(save, revision=saved["revision"], defaults=item["settings"]["defaults"]))
    assert not settings(dict(params=dict(runId="revoked")), "preview")["ok"]
    print("Explicit automatic DML, distinct reads, error recovery and revocation passed")

    # The same correction and repeat handling must work on unrelated MCP schemas.
    lookup = catalog["items"][1]
    server.lookup_sizes = []
    server.lookup_requests = 0
    defaults["writes"] = ["lookup"]
    settings(dict(save, connection=lookup["id"], revision=lookup["settings"]["revision"],
                  defaults=defaults, confirmWrites=True))
    tool, = settings(dict(action="catalog", connection=lookup["id"]))["items"]
    profile["sources"][1] = dict(id=lookup["id"], domain="external", inventory=True,
                                 mcp=[dict(name="lookup", digest=tool["digest"], write=True)])
    settings(dict(action="save", profile=profile, revision=settings(dict(action="get"))["revision"], confirm=True))
    run = settings(dict(params=dict(runId="lookup", goal="Read-only lookup"), confirm=True), "start")
    assert server.lookup_sizes == [1, 2] and run["failures"] == 1 and run["observations"] == 1, run
    assert not run.get("incompleteReason")
    failed = settings(dict(params=dict(runId="rejected", goal="Rejected lookup"), confirm=True), "start")
    assert server.lookup_sizes == [1, 2, 3] and failed["incompleteReason"] == "duplicate_call", failed
    assert failed["exploration"]["samples"] == 0 and failed["failures"] == 2, failed
    print("Non-database MCP recovery, duplicate suppression and distinct reads passed")
    pages = settings(dict(params=dict(runId="pages", goal="Read-only pages"), confirm=True), "start")
    assert server.lookup_sizes[-3:] == [1, 100, 2] and pages["observations"] == 1, pages
    assert not pages["uncertain"] and not pages.get("incompleteReason") and pages["failures"] == 1
    assert pages["rounds"][-1]["tool"] == "consolidate" and pages["rounds"][-1]["added"] == 1
    assert pages["exploration"]["samples"] == 2 and pages["budget"]["responseBytes"] > 7 * 65536
    partial = settings(dict(params=dict(runId="browse", goal="Browse saved records", calls=3), confirm=True), "start")
    assert partial["reason"] == "budget" and partial["failures"] == 0, partial
    browse = settings(dict(params=dict(runId="browse", calls=12), confirm=True), "resume")
    assert server.lookup_sizes.count(293) == 1 and browse["observations"] == 2 and not browse["failures"], browse
    phase = browse["exploration"]["consolidation"]
    assert phase["batches"] > 1 and phase["cursor"] == phase["total"] and not browse["exploration"]["truncated"], browse
    claims = browse["exploration"]["claims"]
    assert claims == dict(proposed=4, accepted=2, rejected=2, reasons=dict(label_not_found=1, evidence_not_visible=1)), claims
    print("Checkpoint paging, resume and literal search across 293 records passed")
    before = server.lookup_requests
    replay = dict(runId="browse", reprocess=True, revision=browse["revision"], calls=1)
    assert settings(dict(params=dict(replay, revision="stale"), confirm=True), "refresh")["error"] == "revision_conflict"
    assert settings(dict(params=dict(replay, sources=[lookup["id"]]), confirm=True), "refresh")["error"] == "invalid_parameters"
    paused = settings(dict(params=replay, confirm=True), "refresh")
    assert paused["reason"] == "budget" and paused["observations"] == 2, paused
    resumed = settings(dict(params=dict(runId="browse", calls=12), confirm=True), "resume")
    assert resumed["exploration"]["claims"]["reasons"]["duplicate"] == 1, resumed
    assert resumed["observations"] == 2 and resumed["calls"] == resumed["modelCalls"] and server.lookup_requests == before
    history = settings(dict(params=dict(runId="browse")), "history")
    assert history["intervals"][0]["claimDiagnostics"] == claims
    assert history["intervals"][1]["claimDiagnostics"]["reasons"]["duplicate"] == 1
    server.explain = False
    empty = settings(dict(params=dict(runId="empty", goal="Empty answer"), confirm=True), "start")
    assert empty["incompleteReason"] == "missing_explanation", empty
    before = server.lookup_requests
    server.explain = True
    subprocess.run(["node", str(base/"tests/wikiDiscoveryManagedStudio.js")], check=True,
                   env=dict(env, DISCOVERY_REPROCESS_TEST="1"), timeout=40)
    assert server.lookup_requests == before
    print("Reprocessing, explanation checks and claim diagnostics passed without MCP requests")
    # A changed annotation needs a fresh pin. Oversized write receipts remain uncertain.
    server.mutating = True
    tool, = settings(dict(action="catalog", connection=lookup["id"]))["items"]
    profile["sources"][1]["mcp"][0]["digest"] = tool["digest"]
    settings(dict(action="save", profile=profile, revision=settings(dict(action="get"))["revision"], confirm=True))
    changed = settings(dict(params=dict(runId="changed", goal="Change collection"), confirm=True), "start")
    assert changed["uncertain"] and changed["calls"] == 2 and changed["incompleteReason"] == "response_limit", changed
    subprocess.run(["node", str(base/"tests/wikiDiscoveryManagedStudio.js")], check=True,
                   env=dict(env, DISCOVERY_INCOMPLETE_TEST="size"), timeout=40)
    print("Oversized read recovery and uncertain write protection passed")


live = os.getenv("DISCOVERY_LIVE_TEST")
imports = os.getenv("DISCOVERY_IMPORT_TEST")
base = Path(__file__).resolve().parents[1]
with ExitStack() as stack, tempfile.TemporaryDirectory(dir="/private/tmp") as folder, ThreadingHTTPServer(("127.0.0.1", 0), StudioGateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = Path(folder)/"wikis"
    root.mkdir()
    profile = setup(root, server)
    if imports:
        policy = json.loads(profile.read_text())
        policy["sources"].append(dict(id="manual", domain="billing", inventory=True, publicRelease=True,
                                      studioImport=dict(home=folder+"/studio", wikiId="fixture", sourceId="guide")))
        profile.write_text(json.dumps(policy))
    if os.getenv("DISCOVERY_APPROVAL_TEST"):
        profile.write_text(json.dumps(dict(json.loads(profile.read_text()), requireApproval=True)))
    if live:
        server.call_delay = 2.4
    else:
        server.names = ["lookup"]
    if os.getenv("DISCOVERY_GAP_TEST"):
        server.rows["lookup"] = []
    ontology = os.getenv("DISCOVERY_ONTOLOGY_TEST")
    if ontology:
        import wikiStudioOntology
        manual = wikiStudioOntology.seed(profile, server)
    token = os.urandom(24).hex()
    env = dict(os.environ, STUDIO_TOKEN=token, MINIA_DISCOVERY_PROFILE=str(profile))
    staged = os.getenv("DISCOVERY_STAGED_TEST")
    managed = staged or os.getenv("DISCOVERY_MANAGED_TEST")
    launch = []
    if managed:
        from wikiDiscoveryAutonomous import connections
        reef = connections(Path(folder), server)[0]
        unnamed = dict(type="remote", url=f"http://127.0.0.1:{server.server_port}/mcp")
        # Exercise both an unreachable URL and the actual DB MCP with a disposable database.
        with socket.socket() as unused:
            unused.bind(("127.0.0.1", 0))
            offline = dict(type="remote", url=f"http://localhost:{unused.getsockname()[1]}/mcp")
        entries = [reef, unnamed, offline]
        if os.getenv("DISCOVERY_DB_TEST"):
            from mcpDbDiscovery import BASE, seed, server as db_server
            seed(Path(folder))
            db = stack.enter_context(db_server(Path(folder), "mcp-db", "http",
                ["jdbc=jdbc:h2:./catalog;IFEXISTS=TRUE", *BASE[1:], "rw=true"]))
            db("tools/list", modern=False)
            entries.append(dict(type="remote", url=f"http://localhost:{db.port}/mcp"))
        launch = ["mcp=" + json.dumps(entries), "wikiontology=true", "wikidiscoverygaps=review"]
        env["MINIA_DISCOVERY_WIKI_MODEL"] = json.dumps(dict(model="fixture",
            url=f"http://127.0.0.1:{server.server_port}/v1/chat/completions",
            zeroCost=True, enforcedLimits=True, terms=[], inputTokens=8192, outputTokens=256))
        del env["MINIA_DISCOVERY_PROFILE"]
        env.pop("MINIA_DISCOVERY_CONNECTIONS", None)
        if os.getenv("DISCOVERY_TEMPLATE_TEST"):
            template = json.loads(profile.read_text())["sources"][0]
            catalog = Path(folder) / "templates.json"
            catalog.write_text(json.dumps([dict(id=template.pop("id"), type="remote",
                                                url=template.pop("url"), discovery=template)]))
            env["MINIA_DISCOVERY_CONNECTIONS"] = str(catalog)
        env["MINIA_DISCOVERY_DIR"] = folder + "/operator"
        wiki = root / "wiki"
        (wiki / "Guide.md").write_text("# Guide\n\nInvoice requires Record\n")
        subprocess.run(["ojob", "utils/wikiOps.yaml", "operation=wiki.reindex", "wikiaccess=rw",
                        "wikiroot=" + str(wiki), "confirm=true"], stdout=subprocess.DEVNULL, check=True)
    integrated = os.getenv("WIKI_INTEGRATED_TEST")
    maintenance = integrated and os.getenv("WIKI_INVESTIGATION_TEST")
    if integrated:
        from wikiIntegratedCases import fixture, DOMAINS
        wiki = root/"wiki"
        (wiki/"Billing.md").write_text(fixture(DOMAINS[0])[0])
        if os.getenv("WIKI_MERGE_TEST"):
            from wikiDiscovery import invoke
            profile.write_text(json.dumps(dict(json.loads(profile.read_text()), publish=False, calls=1)))
            seeded, = invoke(profile, ["start", dict(runId="orders")])
            assert seeded["verified"], seeded
            server.trace.clear()
        if os.getenv("WIKI_IDENTITY_TEST"):
            (wiki/"Portal.md").write_text("Portal requires INV12\n")
        if maintenance:
            (root/"state").chmod(0o700)
            policy = json.loads(profile.read_text())
            policy.update(publish=False, maintenance=dict(runId="watch", historySeconds=3600,
                online=dict(modes=["onlineDream"], calls=1, dailyCalls=1, seconds=20, intervalSeconds=60)))
            if os.getenv("WIKI_FEEDBACK_TEST"):
                policy["sources"][0]["allow"][0]["support"] = "candidate"
            profile.write_text(json.dumps(policy))
            if os.getenv("WIKI_FEEDBACK_TEST"):
                from wikiDiscovery import invoke
                seeded, = invoke(profile, ["start", dict(runId="watch")])
                assert seeded.get("counts") == {"candidate": 1}, seeded
                server.trace.clear()
        env["MINIA_WIKI_INTEGRATION"] = json.dumps(dict(root=str(wiki), wikiontology=True,
            wikiunifiedretrieval=True, wikidiscoverygaps="review", runs=["watch"] if maintenance else []))
        subprocess.run(["oaf", "-c", 'load("js/wiki/mini-a-wiki.js");var w=new MiniAWikiManager('
                        '{root:JSON.parse(getEnv("MINIA_WIKI_INTEGRATION")).root,backend:"fs",access:"rw",skipBootstrap:true});'
                        'if(!w.reindex().ok || !w.ontology("reconcile").ok)throw "seed failed";w.close()'], env=env, check=True)
    for k in list(env):
        if k.startswith("OAF_") and "MODEL" in k:
            del env[k]
    if integrated:
        from wikiOntologyAdvisor import Provider
        advisor = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
        advisor.requests = []
        threading.Thread(target=advisor.serve_forever, daemon=True).start()
        launch.append("wikiontologyadvisor=true")
        env["OAF_MODEL"] = json.dumps(dict(type="openai", model="studio-advisor", key="fake-studio-secret",
            url=f"http://127.0.0.1:{advisor.server_port}"))
    if managed:
        server.suggestions = []
        env["OAF_MODEL"] = json.dumps(dict(type="openai", model="studio-main", key="fake-studio-secret",
            url=f"http://127.0.0.1:{server.server_port}/v1", pricing=dict(input_per_million=2, output_per_million=4)))
        env["OAF_LC_MODEL"] = json.dumps(dict(type="ollama", model="studio-lc", url=f"http://127.0.0.1:{server.server_port}"))
        if staged or os.getenv("DISCOVERY_NO_MODEL_TEST"):
            for key in ("OAF_MODEL", "OAF_LC_MODEL", "MINIA_DISCOVERY_WIKI_MODEL"):
                del env[key]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"
    env["STUDIO_URL"] = url
    proc = subprocess.Popen(["ojob", str(base/"mini-a-wiki-studio.yaml"), f"onport={port}",
                             f"studiohome={folder}/studio", "studioallowroots="+json.dumps([str(profile.parent)]),
                             "openbrowser=false", *launch], cwd=folder, env=env, start_new_session=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for attempt in range(100):
            if proc.poll() is not None:
                raise RuntimeError(proc.stdout.read().decode().replace(token, "[redacted]")[-700:])
            try:
                urllib.request.urlopen(url).close()
                break
            except OSError:
                time.sleep(.2)
        request = urllib.request.Request(url+"api/v1/wikis", json.dumps(dict(
            id="fixture", name="Fixture", root=str(profile.parent/"wiki"), access="rw")).encode(),
            {"Authorization": "Bearer "+token, "Content-Type": "application/json"})
        urllib.request.urlopen(request).close()
        if imports or staged:
            def api(path, body=None, headers=None):
                data = body if isinstance(body, bytes) else json.dumps(body).encode() if body else None
                req = urllib.request.Request(url+"api/v1/"+path, data, headers or {"Content-Type": "application/json"})
                req.add_header("Authorization", "Bearer "+token)
                return json.load(urllib.request.urlopen(req, timeout=15))

            if imports:
                settings = api("wikis/fixture/discovery/policy", {"params": {}})
                assert settings["ok"] and settings["control"], settings
                assert api("wikis/fixture")["discoveryImports"] == [{"id": "manual", "sourceId": "guide"}]
            upload = str(uuid.uuid4())
            guide = (b"# Order processing\n\nInvoice maps to Orders.\n\nReview precedes Payment.\n\n"
                     b"Payment may require verification.\n\n```\nFake maps to Example.\n```\n")
            if staged:
                api("uploads", (base/"tests/fixtures/documents/sample.xlsx").read_bytes(),
                    {"X-Upload-ID": upload, "X-Upload-Path": "sample.xlsx"})
            api("uploads", guide, {"X-Upload-ID": upload, "X-Upload-Path": "guide.md"})
            api("wikis/fixture/sources", dict(id="guide", name="Order processing", type="upload", uploadId=upload))

            def ingest(revision):
                job = api("wikis/fixture/ingestions", dict(sourceId="guide", revision=revision, preview=False,
                                                          options=dict(mode="raw")),
                          {"Content-Type": "application/json", "Idempotency-Key": uuid.uuid4().hex})
                for attempt in range(160):
                    completed = api("jobs/"+job["id"])
                    if completed["status"] in ["completed", "failed", "partial", "recovery-required"]:
                        break
                    time.sleep(.25)
                assert completed["status"] == "completed", completed["status"]
                return completed

            if staged:
                before = {f: f.read_bytes() for f in (root/"wiki").rglob("*.md")}
                subprocess.run(["node", str(base/"tests/wikiDiscoveryStagedStudio.js")], check=True, env=env, timeout=70)
                assert before == {f: f.read_bytes() for f in (root/"wiki").rglob("*.md")}
            completed = ingest(upload)
            written = completed["result"]["written"]
            imported = root/"wiki"/(next(p for p in written if p.endswith("/guide.md")) if staged else written[0])
            original = imported.read_bytes()
        if imports:
            review = "wikis/fixture/discovery/import"
            base_params = dict(sourceId="guide", revision=upload, id="manual")
            pages = api(review, dict(params=base_params))["pages"]
            assert len(pages) == 1 and pages[0]["hash"] == hashlib.sha256(original).hexdigest()
            params = dict(base_params, **pages[0])
            doc = api(review, dict(params=params))
            assert doc["firstLine"] > 1 and len(doc["choices"]) == 2
            lines = original.decode().splitlines()
            assert lines[doc["choices"][0]["line"]-1] == "Invoice maps to Orders."
            scoped = dict(runId="light", sources=["manual"])
            preview = api("wikis/fixture/discovery/preview", dict(params=scoped))
            assert not preview["eligible"] and dict(source="manual", reason="import_review_required") in preview["skipped"]
            invalid = dict(runId="light", reviewer="tester", lines=[lines.index("Fake maps to Example.")+1])
            for attempt, status in [(dict(params=dict(params, page="other.md")), 409),
                                    (dict(params=dict(params, selection=invalid)), 400),
                                    (dict(params=dict(params, id="unknown")), 403)]:
                try:
                    api(review, attempt)
                    raise AssertionError("Expected review to be refused")
                except urllib.error.HTTPError as error:
                    assert error.code == status, error.code
            rejected = api(review, dict(params=dict(params, selection=invalid), confirm=True))
            assert rejected.get("error") == "invalid_review" and not list((root/"state").glob("*.import")), rejected
        if staged:
            runs = api("wikis/fixture/discovery/runs", dict(params={}))
            params = dict(runId=runs["runs"][0]["runId"], view="ontology")
            query = "wikis/fixture/discovery/query"
            result = api(query, dict(params=params))
            page = "doc:" + imported.relative_to(root/"wiki").as_posix()
            linked = {x["evidence"] for x in result["links"]
                      if x.get("job") == completed["id"] and x["document"] == page}
            assert linked and not server.trace, result.keys()
            assert any(o.get("staged", {}).get("parts", [{}])[0].get("ordinal") == 1 for o in result["evidence"])
            imported.write_bytes(original + b"\nEdited after import\n")
            edited = api(query, dict(params=params))
            assert not any(x.get("document") == page for x in edited["links"])
            assert linked <= {o["id"] for o in edited["evidence"] if o.get("staged")}
            print("Staged citation, import and edited page checks passed")
        elif managed:
            subprocess.run(["node", str(base/"tests/wikiDiscoveryManagedStudio.js")], check=True, env=env, timeout=70)
            if not os.getenv("DISCOVERY_NO_MODEL_TEST"):
                assert [[s["id"] for s in items] for items in server.suggestions] == [["reef"], ["current-wiki", "reef"], ["current-wiki", "reef"]]
                assert server.suggestions[0][0]["tools"] == ["collections"]
            # Reject profile attempts to override a host grant, widen scope or replay an old edit.
            path = url + "api/v1/wikis/fixture/discovery/profile"
            def settings(body, action="profile"):
                req = urllib.request.Request(path.rsplit("/", 1)[0] + "/" + action, json.dumps(body).encode(),
                    {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
                return json.load(urllib.request.urlopen(req, timeout=10))

            host, auto = settings(dict(action="catalog"))["items"][:2]
            assert "settings" not in host and auto["generated"]
            saved = auto["settings"]
            assert not saved["defaults"]["reads"] and not saved["defaults"]["readOnly"]
            change = dict(action="saveDefaults", connection=auto["id"], defaults=saved["defaults"],
                          revision=saved["revision"], confirm=True)
            for patch, status in [(dict(connection=host["id"]), 400), (dict(revision="old"), 409),
                                  (dict(defaults=dict(saved["defaults"], roots=["/"])), 400),
                                  (dict(confirm=False), 400)]:
                try:
                    settings(dict(change, **patch))
                    raise AssertionError("Unexpected settings change")
                except urllib.error.HTTPError as error:
                    assert error.code == status, error.code
            if os.getenv("DISCOVERY_DB_TEST") and not os.getenv("DISCOVERY_NO_MODEL_TEST"):
                exercise_writes(settings, db, server)
            assert any(m == "tools/list" for m, _ in server.trace)
            assert all(m != "tools/call" for m, _ in server.trace)
        elif integrated:
            subprocess.run(["node", str(base/"tests/wikiIntegratedStudio.js")], check=True, env=env, timeout=70)
            quiet = maintenance or any(os.getenv(key) for key in ("WIKI_IDENTITY_TEST", "WIKI_MERGE_TEST", "WIKI_PHASE4_TEST"))
            assert len(advisor.requests) == (0 if quiet else 5)
            if maintenance:
                assert sum(method == "tools/call" for method, _ in server.trace) == 1, server.trace
            else:
                assert not server.trace
        elif ontology:
            wikiStudioOntology.browser(base, env, server, manual)
        else:
            subprocess.run(["node", str(base/"tests/wikiDiscoveryStudio.js")], check=True, env=env, timeout=70)
        if imports:
            assert original == imported.read_bytes() and not server.trace
            receipt = dict(runId="light", reviewer="tester", lines=[doc["choices"][0]["line"]],
                           note=dict(line=lines.index("Payment may require verification.")+1, subject="Payment",
                                     predicate="requires", object="Verification"))
            assert api(review, dict(params=dict(params, selection=receipt), confirm=True))["count"] == 2
            receipt["reviewer"] = "other"
            conflict = api(review, dict(params=dict(params, selection=receipt), confirm=True))
            assert conflict.get("error") == "revision_conflict", conflict
            for file in (root/"state").iterdir():
                assert b"Payment may require" not in file.read_bytes() and b"Fake maps" not in file.read_bytes()
            published = (root/"wiki"/("discovery-"+hashlib.sha256(b"light").hexdigest()[:20]+".md")).read_text()
            assert "[Reviewed import]("+pages[0]["page"]+")" in published and "Invoice mapsTo Orders" in published
            assert "Payment" not in published and "reviewed by tester" in published
            imported.write_bytes(original+b"\nChanged\n")
            stale = api("wikis/fixture/discovery/query", dict(params=dict(runId="light")))
            assert stale.get("error") == "document_changed", stale
            imported.write_bytes(original)
            # A new library revision invalidates old approvals even with unchanged wiki bytes.
            archive = io.BytesIO()
            with zipfile.ZipFile(archive, "w") as bundle:
                bundle.writestr("guide.md", guide)
                bundle.writestr("shipping.md", "Delivery requires Tracking.\n")
            revision = str(uuid.uuid4())
            api("uploads", archive.getvalue(), {"X-Upload-ID": revision, "X-Upload-Path": "manuals.zip"})
            api("wikis/fixture/sources", dict(id="guide", name="Shipping", type="upload", uploadId=revision))
            stale = api("wikis/fixture/discovery/history", dict(params=dict(runId="light")))
            assert stale.get("error") == "import_changed", stale
            current = dict(base_params, revision=revision)
            assert not api(review, dict(params=current))["pages"]
            ingest(revision)
            page, = [entry for entry in api(review, dict(params=current))["pages"] if entry["page"].endswith("/shipping.md")]
            current.update(page)
            choice, = api(review, dict(params=current))["choices"]
            assert choice["claim"] == dict(subject="Delivery", predicate="requires", object="Tracking")
            current["selection"] = dict(runId="zip", reviewer="tester", lines=[choice["line"]])
            assert api(review, dict(params=current, confirm=True))["count"] == 1
            result = api("wikis/fixture/discovery/start", dict(params=dict(scoped, runId="zip"), confirm=True))
            assert result["verified"] == 1 and not server.trace, result
            (Path(folder)/"studio/sources/records/fixture/guide.json").unlink()
            revoked = api("wikis/fixture/discovery/export", dict(params=dict(runId="zip", format="json")))
            assert not revoked["ok"] and "data" not in revoked
            print("Protected import, changed page, ZIP replacement and removed source checks passed")
        if live:
            assert sum(m == "tools/call" for m, _ in server.trace) == 2, "duplicate call or unexpected preview dispatch"
    finally:
        if integrated:
            advisor.shutdown()
            advisor.server_close()
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=10)
        server.shutdown()
