"""Offline, loopback-only benchmark. Use a fresh private work directory."""
import concurrent.futures
from contextlib import nullcontext
import hashlib
import json
import math
import threading
import os
from pathlib import Path
import subprocess
import sys
import time
import tempfile

import wikiMcpSkills
from nativeSkillsOAuth import issuer, bearer
from wikiMcpSkills import server, tool, EXT, REPO


def fixture(work, n):
    root = work / str(n)
    if not root.exists():
        root.mkdir()
        for i in range(n):
            key = f"quartz{i:06}"
            (root / (key + ".md")).write_text(
                f"---\ntype: skill\nname: {key}\ndescription: Inspect {key} equipment\n"
                f"tags: [operations]\nrisk: low\n---\n# Procedure\nCheck device {i}.\n")
        output = subprocess.check_output(["oaf", "-f", "tests/nativeSkillsIndex.js"],
                                         cwd=REPO, env=dict(os.environ, SKILL_FIXTURE=str(root)), text=True)
        index = int(output.split("INDEX=")[-1].splitlines()[0])
        (work / f"{n}.ms").write_text(str(index))
    return root, int((work / f"{n}.ms").read_text())


CONFIG = {
    "baseline": [],
    "guide": ["skillsmcpskills=true"],
    "curated": ['skillsmcppublish=["wiki:quartz000000.md"]'],
    "domain": ["skillsmcpdomains=true", 'skillsmcpdomainlist=[{"wiki":"primary","terms":["operations"]}]'],
}
CONFIG["hybrid"] = CONFIG["curated"] + CONFIG["domain"] + ["skillsmcpdirect=true"]
BENCHMARK = dict(CONFIG, authenticated=["skillsmcpdirect=false"], direct=["skillsmcpdirect=true"])


def measure(work, n, mode):
    root, index = fixture(work, n)
    wikiMcpSkills.REPO = REPO
    if mode == "baseline":
        wikiMcpSkills.REPO = Path(os.environ["SKILLS_BASELINE"]).resolve()
        assert wikiMcpSkills.REPO != REPO
    stdio = mode == "hybrid-stdio"
    config = "hybrid" if stdio else mode
    args = ["modern=true", *BENCHMARK[config]]
    authenticated = mode in ("authenticated", "direct")
    direct = mode == "direct" or stdio
    start = time.monotonic()
    with (issuer() if authenticated else nullcontext()), tempfile.TemporaryDirectory() as tmp, server(
            Path(tmp), "mcp-skills", "stdio" if stdio else "http", args, root=root, timeout=420,
            headers=bearer() if authenticated else None) as rpc:
        memory = []
        stopped = threading.Event()

        def sample():
            while not stopped.wait(.25):
                pid = Path(tmp) / ".mcp-skills.pid"
                if not pid.exists():
                    continue
                result = subprocess.run(["ps", "-o", "rss=", "-p", pid.read_text().strip()], capture_output=True, text=True)
                memory.extend(map(int, result.stdout.split()))

        watcher = threading.Thread(target=sample, daemon=True)
        watcher.start()
        caps = rpc("server/discover")
        startup = round(1000 * (time.monotonic() - start))
        tools = rpc("tools/list")
        native = rpc("skills/list") if EXT in caps["capabilities"].get("extensions", {}) else {}
        entries = native.get("skills", [])
        assert len(entries) == dict(baseline=0, guide=1, curated=2, domain=2, hybrid=3, authenticated=1, direct=1)[config], entries
        assert len(tools["tools"]) == 7
        size = len(json.dumps([caps, tools, native], separators=(",", ":")).encode())
        samples = {}
        calls = []
        direct_sizes = []
        uri_for_replay = []
        resource_sizes = []
        # Keep the same ten identifiers when increasing the number of repetitions.
        rounds = int(os.environ.get("SKILLS_ROUNDS", "1"))
        assert 1 <= rounds <= 20
        ids = [round(i * (n - 1) / 9) for i in range(10)] * rounds

        def percentiles(values):
            ordered = sorted(values)
            return [ordered[math.ceil(q * len(ordered)) - 1] for q in (.5, .95)]

        def timed(name, fn):
            begin = time.monotonic()
            result = fn()
            samples.setdefault(name, []).append(round(1000 * (time.monotonic() - begin), 2))
            return result

        def task(i):
            key = f"quartz{i:06}"
            hits = timed("search", lambda: tool(rpc, "search", query=key, limit=1))
            ranks = timed("recommend", lambda: tool(rpc, "recommend", task=key, limit=1))
            correct = bool(hits and ranks and ranks[0]["name"] == hits[0]["name"] == key)
            if not correct:
                return False, False
            assert ("skillUri" in hits[0]) == ("skillUri" in ranks[0]) == direct
            ref = hits[0]["ref"]
            opened = timed("open", lambda: tool(rpc, "open", ref=ref))
            read = timed("read", lambda: tool(rpc, "read", ref=ref, section="Procedure"))
            calls.append(len(json.dumps([hits, ranks, opened, read])))
            if entries:
                if direct:
                    uri = hits[0]["skillUri"]
                    uri_for_replay.append(uri)
                    assert uri == ranks[0]["skillUri"] and uri not in {e["uri"] for e in entries}
                    manifest = timed("get", lambda: rpc("skills/get", {"uri": uri}))
                    entry = manifest["skill"]
                    assert entry["frontmatter"]["metadata"]["ref"] == ref
                    assert manifest["ttlMs"] == 0 and manifest["cacheScope"] == "private"
                else:
                    entry = next((e for e in entries if "metadata" in e["frontmatter"]), entries[0])
                    uri = entry["uri"]
                response = timed("native", lambda: rpc("resources/read", {"uri": uri}))
                data = response["contents"][0]["text"].encode()
                item = next(resource for resource in entry["resources"] if resource["uri"] == uri)
                assert item["size"] == len(data) and item["digest"] == "sha256:" + hashlib.sha256(data).hexdigest()
                if direct:
                    assert f"Check device {i}." in data.decode()
                    assert response["ttlMs"] == 0 and response["cacheScope"] == "private"
                    direct_sizes.append(len(json.dumps([hits, manifest, response], separators=(",", ":"))))
                resource_sizes.append(len(data))
            return True, opened["name"] == key and f"device {i}." in read["body"]

        cold = task(0)
        first = {k: v[0] for k, v in samples.items()}
        samples.clear()
        warm = [task(i) for i in ids]
        # A single STDIO pipe has one owner. Parallel probes use the HTTP transport.
        parallel = []
        if not stdio:
            with concurrent.futures.ThreadPoolExecutor(4) as pool:
                parallel = list(pool.map(task, ids))
        irrelevant = tool(rpc, "recommend", task="unrelatedorchids")
        if direct:
            assert rpc("skills/list") == native
            assert len(rpc("resources/list")["resources"]) == len(entries)
        if direct and authenticated:
            for method in ("skills/get", "resources/read"):
                error = rpc(method, {"uri": uri_for_replay[0]}, request_headers=bearer("second"), failure=True)
                assert error["code"] == -32602
        stopped.set()
        watcher.join()
        peak = max(memory)
        assert peak > 30000, peak
        scores = [cold] + warm + parallel
        result = dict(n=n, mode=mode, index=index, startup=startup, rssKB=peak,
                      entries=len(entries), discovery=size, cold=first,
                      directChars=round(sum(direct_sizes) / len(direct_sizes)) if direct_sizes else 0,
                      replayDenials=2 if direct and authenticated else 0,
                      nativeBytes=max(resource_sizes, default=0),
                      catalogBytes=len(json.dumps(native, separators=(",", ":")).encode()) if entries else 0,
                      serial={k: percentiles(v[:len(ids)]) for k, v in samples.items()},
                      parallel={k: percentiles(v[len(ids):]) for k, v in samples.items()} if parallel else {},
                      latency={k: percentiles(v) for k, v in samples.items()},
                      hits=sum(x[0] for x in scores), successes=sum(x[1] for x in scores),
                      falseActivation=bool(irrelevant), meanChars=round(sum(calls) / len(calls)) if calls else 0)
        print(json.dumps(result), flush=True)
        assert result["hits"] == result["successes"] == 1 + (10 if stdio else 20) * rounds and not irrelevant, result
        assert size < 9000, result
        return result


def compare(rows):
    """Report outliers even when the baseline runs last."""
    for mode, row in rows.items():
        reference = "authenticated" if mode == "direct" else "baseline"
        baseline = rows.get(reference)
        if not baseline or mode in ("baseline", "authenticated", "hybrid-stdio"):
            continue
        for metric, pair in baseline["latency"].items():
            if row["latency"][metric][1] > 2 * pair[1] + 100:
                print(row["n"], mode, metric, "p95 regression", file=sys.stderr)
        if row["startup"] > 2 * baseline["startup"] + 1000 or row["rssKB"] > 1.5 * baseline["rssKB"]:
            print(row["n"], mode, "startup or RSS regression", file=sys.stderr)


if __name__ == "__main__":
    work = Path(sys.argv[1]).resolve()
    work.mkdir(exist_ok=True)
    os.environ.pop("OAF_EMBED_MODEL", None)
    for n in map(int, os.environ.get("SIZES", "100,1000,10000,100000").split(",")):
        results = {}
        for mode in sys.argv[2:] or CONFIG:
            if mode == "index":
                print(n, fixture(work, n)[1], flush=True)
            else:
                results[mode] = measure(work, n, mode)
        compare(results)
