"""Externally score the same task and published corpus with and without assistance."""
import json
import subprocess
import tempfile
import threading
from wikiDiscovery import Gateway, ThreadingHTTPServer, invoke, setup
from wikiDiscoveryMaintenance import environment


def fixture(path, server, domain, name, key, repair):
    profile = json.loads(path.read_text())
    source = profile["sources"][0]
    rule = source["allow"][0]
    facts = dict(requires=key, onFailure=repair, outcome="accepted")
    source.update(domain=domain, allow=[dict(rule, name=k, predicate=k) for k in facts])
    profile.update(assist=dict(runId="default", source="docs", model="fixture", url="http://127.0.0.1:1"))
    path.write_text(json.dumps(profile))
    server.names = list(facts)
    server.rows = {k: [dict(subject=name, object=v)] for k, v in facts.items()}
    goals = [dict(subject=name, relation=k, text=q) for k, q in zip(facts, (
        f"What does {name} require?", f"What should I do if {name} fails?", f"What is the outcome of {name}?"))]
    start, *answers = invoke(path, ["start"], *[["query", {"question": g["text"]}] for g in goals])
    assert start["verified"] == 3, start
    expected = []
    for (relation, value), result in zip(facts.items(), answers):
        obs, = result["evidence"]
        assert obs["object"] == value and obs["predicate"] == relation and obs["id"] in result["answer"]
        expected.append(f'{value} [{obs["id"]}]')
    return goals, expected, start


def run(path, goals, enabled):
    env = environment(path)
    env.update(FIXTURE_GOALS=json.dumps(goals))
    if enabled:
        env["MINIA_DISCOVERY_ASSIST"] = "true"
    proc = subprocess.run(["oaf", "-f", "tests/wikiDiscoveryTasks.js"], env=env, timeout=60, capture_output=True, text=True)
    lines = [json.loads(line[7:]) for line in proc.stdout.splitlines() if line.startswith("RESULT ")]
    assert proc.returncode == 0 and len(lines) == len(goals), (proc.stdout[-800:], proc.stderr[-800:])
    assert "CANARY" not in proc.stdout + proc.stderr
    return lines


def paired(server, domain, name, key, repair):
    with tempfile.TemporaryDirectory() as folder:
        path = setup(folder, server)
        goals, expected, start = fixture(path, server, domain, name, key, repair)
        before = len(server.trace)
        page = path.parent / "wiki" / start["publication"]["path"]
        content = page.read_bytes()
        for enabled in (False, True, True, False, False, True):
            rows = run(path, goals, enabled)
            print(domain, enabled, [(r["calls"], r["bytes"], r["ms"], r["guided"], r["answer"] == a)
                                    for r, a in zip(rows, expected)], flush=True)
            assert all(0 < r["calls"] <= 3 and r["guided"] == int(enabled) for r in rows), rows
            assert [r["answer"] for r in rows] == expected, rows
        assert page.read_bytes() == content and len(server.trace) == before


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        paired(server, "billing", "submit", "invoice", "checkStatus")
        paired(server, "library", "checkout", "card", "checkShelf")
        server.shutdown()
