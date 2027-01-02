"""Phase 2 local acquisition and paired development comparisons."""
import hashlib
import json
import tempfile
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiDiscoveryPhase0 import fixtures


def digest(data):
    return hashlib.sha256(data).hexdigest()


def manual(folder, record):
    path = setup(folder, SimpleNamespace(server_port=1))
    policy = json.loads(path.read_text())
    page = path.parent / "wiki" / "Guide.md"
    page.write_text(record["text"])
    doc = dict(path=str(page), lineage="guide", sha256=digest(page.read_bytes()),
               lines=list(range(1, len(record["text"].splitlines()) + 1)), reviewer="editor")
    policy["sources"] = [dict(id="guide", domain="billing", document=doc, inventory=True, publicRelease=True)]
    path.write_text(json.dumps(policy))
    return path, page


def documents():
    data = json.loads(Path("examples/wiki-discovery-baseline.json").read_text())
    for case, record in fixtures(data["development"]):
        with tempfile.TemporaryDirectory() as folder:
            path, page = manual(folder, record)
            before = page.read_bytes()
            start = time.monotonic()
            preview, result, repeat, answer = invoke(path, ["preview"], ["start"], ["start"],
                                                     ["query", {"question": record["goal"]}])
            elapsed = time.monotonic() - start
            assert preview.get("eligible") == ["guide/document"] and not preview["traffic"]["requests"], preview
            assert result == repeat and result["calls"] == result["explored"] == result["eligible"] == 1, result
            assert not result["failures"] and not result.get("planning"), result
            assert page.read_bytes() == before
            state = next((path.parent / "state").glob("*.json"))
            saved = json.loads(state.read_text())
            size = state.stat().st_size
            assert "ignore evidence" not in state.read_text() and "Guide.md" not in json.dumps(answer)
            assert result["verified"] == sum(c["state"] == "documented" for c in saved["assertions"])
            expected = data["answers"]["development"][case]
            if expected:
                assert expected["object"] in answer["answer"] and answer["evidence"][0]["line"] == expected["line"]
                receipt = result["publication"]
                body = (page.parent / receipt["path"]).read_text()
                assert receipt["companions"][0]["reviewer"] == "editor"
                assert "[Reviewed page](Guide.md)" in body and "Line 4" in body and receipt["hash"] == digest(body.encode())
                print(body, flush=True)
                page.write_text("A human edit")
                for denied in invoke(path, ["query"], ["history"], ["export"], ["status"]):
                    assert denied.get("error") == "document_changed", denied
                assert page.read_text() == "A human edit"
            else:
                assert answer["answer"] == "unknown", answer
            if case == "zero":
                assert result["gap"]["status"] == "pending"
                print("Gap", result["gap"], result["questions"], flush=True)
                deferred, refreshed = invoke(path, ["clarify", {"defer": True}], ["refresh"])
                assert deferred["gap"] == refreshed["gap"] and not refreshed["questions"], (deferred, refreshed)
                assert deferred["gap"]["status"] == "deferred"
                auto, = invoke(path, ["start", {"runId": "auto", "defer": True}])
                assert auto["gap"]["status"] == "deferred" and not auto["questions"]
            print(case, round(elapsed, 3), "s", len(before), "input bytes", result["verified"], "documented",
                  size, "state bytes", flush=True)


def external():
    with tempfile.TemporaryDirectory() as folder:
        path, page = manual(folder, {"text": "Hidden maps to Secret\nVisible requires Login"})
        policy = json.loads(path.read_text())
        doc = policy["sources"][0]["document"]
        doc.pop("reviewer")
        doc.update(lines=[2], path=str(path.parent / "manual.txt"))
        path.write_text(json.dumps(policy))
        preview, = invoke(path, ["preview"])
        assert preview["eligible"] and not list((path.parent / "state").iterdir())
        page.rename(doc["path"])
        start, query = invoke(path, ["start"], ["query"])
        assert "Visible requires Login" in query["answer"] and start["verified"] == 1
        assert "Secret" not in json.dumps(query)
        assert all(b"Secret" not in f.read_bytes() for f in (path.parent / "state").iterdir())
        doc["reviewer"] = "operator"
        path.write_text(json.dumps(policy))
        denied, = invoke(path, ["preview"])
        assert denied["error"] == "invalid_enrichment"
        print("External manual line scoping, preview before file exists and companion denial PASS")


def breadth():
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = setup(folder, server)
        policy = json.loads(path.read_text())
        policy.update(calls=6, publish=False)
        source = policy["sources"][0]
        names = ["opaque" + str(i) for i in range(6)]
        server.names = names
        server.rows = {name: [] for name in names}
        source["allow"] = [dict(source["allow"][0], name=n) for n in names]
        path.write_text(json.dumps(policy))
        paused, resumed = invoke(path, ["start"], ["resume"])
        assert paused["reason"] == "declining_gains" and paused["calls"] == 3, paused
        assert resumed["calls"] == 6 and not resumed["verified"] and resumed["reason"] == "exhausted", resumed
        assert [p["name"] for m, p in server.trace if m == "tools/call"] == names
        policy["stallRounds"] = 6
        path.write_text(json.dumps(policy))
        full, = invoke(path, ["start", {"runId": "full"}])
        assert full["verified"] == paused.get("verified", 0) == 0 and full["calls"] == 6 and full["reason"] == "exhausted"
        del policy["stallRounds"]
        source["allow"][2]["predicate"] = "requires"
        server.rows[names[2]] = [{"subject": "inspect", "object": "login"}]
        path.write_text(json.dumps(policy))
        # Select the first two explicitly to reproduce the original inventory order.
        first, = invoke(path, ["start", {"runId": "first", "goal": "opaque0 opaque1", "calls": 2}])
        assert [r["tool"] for r in first["rounds"]] == names[:2] and not first["failures"]
        baseline = first["verified"]
        opts = {"runId": "broad"}
        broad, guided, extended = invoke(path, ["start", dict(opts, calls=2)],
                                         ["start", dict(runId="focus", calls=1, introduction="CANARY requires", goal="CANARY")],
                                         ["resume", dict(opts, calls=3)])
        assert baseline == 0 and broad["verified"] == guided["verified"] == 1, (broad, guided)
        assert guided["rounds"][0]["tool"] == "opaque2"
        assert extended["calls"] == 3 and extended["rounds"][:2] == broad["rounds"], extended
        # A copied row adds an observation but no claim. A rival removes support.
        server.names = ["opaque0", "opaque1", "opaque3"]
        for name, value in zip(server.names, ("x19", "x19", "archive")):
            server.rows[name] = [{"subject": "invoice", "object": value}]
        rival, answer = invoke(path, ["start", {"runId": "rival"}], ["query", {"runId": "rival"}])
        assert [(r["added"], r["gained"], r["lost"]) for r in rival["rounds"]] == [(1, 1, 0), (1, 0, 0), (1, 0, 1)], rival
        assert rival["verified"] == 0 and answer["answer"] == "unknown"
        for file in (path.parent / "state").iterdir():
            assert b"CANARY" not in file.read_bytes()
        print("plateau 3/6, resumed 6/6, input order", baseline, "vs representative", broad["verified"],
              "guided", guided["calls"], "extended", extended["calls"])
        server.shutdown()


if __name__ == "__main__":
    documents()
    external()
    breadth()
