"""Evaluate operator-defined cases against a local, fixed, read-only MCP fixture."""
import json
import sys
import tempfile
import threading
from pathlib import Path
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup

suite = json.loads(Path(sys.argv[1]).read_text())
with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    for i, case in enumerate(suite["scenarios"]):
        with tempfile.TemporaryDirectory() as folder:
            profile = setup(folder, server)
            policy = json.loads(profile.read_text())
            source = policy["sources"][0]
            rule = source["allow"][0]
            grant = case.get("policy", "documented")
            if grant not in ("documented", "candidate", "denied"):
                raise ValueError("Invalid fixture policy")
            rule.update(name=suite["tool"], lineage=suite["lineage"],
                        support="candidate" if grant == "candidate" else "documented")
            if grant == "denied":
                source["deny"].append(rule["name"])
            source.update(id=suite["connection"], domain=suite["domain"], allow=[rule])
            policy.update(calls=suite["calls"], seconds=suite["seconds"])
            profile.write_text(json.dumps(policy))
            server.names = [rule["name"]]
            server.rows = {rule["name"]: case["rows"]}
            # Neither the answers nor the scoring assertions enter the OpenAF process.
            status, lookup = invoke(profile, ["start"], ["query", {"question": case["goal"]}])
            calls = sum(m == "tools/call" for m, _ in server.trace)
            assert status["ok"] and lookup["ok"] and not status["failures"]
            assert status["calls"] == calls == int(grant != "denied")
            if grant != "documented":
                assert not status["verified"] and not status.get("publication")
            if grant == "denied":
                assert not lookup["claims"] and not lookup["evidence"] and status["reason"] == "no_safe_tools"
            if case["expected"] == "unknown":
                assert lookup["answer"] == "unknown"
            else:
                claim, = lookup["claims"]
                assert claim["object"] == case["expected"] and claim["state"] == "documented"
                assert any(o["lineage"] == case["citation"] and o["id"] in lookup["answer"]
                           for o in lookup["evidence"])
            print(i + 1, "PASS", lookup["answer"])
    server.shutdown()
