"""Loopback HTTP. Use separate fresh fixture directories and the corresponding source for each run."""
import concurrent.futures
from contextlib import nullcontext
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import wikiMcpSkills as mcp
from nativeSkillsBenchmark import fixture
from nativeSkillsOAuth import bearer, issuer


def size(value):
    return len(json.dumps(value, separators=(",", ":")).encode())


def measure(work, n, mode):
    root, index = fixture(work, n)
    safe = mode == "restricted"
    native = mode == "native"
    mounts = []
    for name in ("ops", "dev"):
        mount = work / name
        mount.mkdir(exist_ok=True)
        (mount / "duplicate.md").write_text("---\ntype: skill\nname: duplicate\ndescription: Check duplicate\n---\n# Procedure\nCheck duplicate.\n")
        mounts.append(dict(name=name, backend="fs", root=str(mount)))
    desc = "mcp-skills-safe" if safe else "mcp-skills"
    opts = ["modern=true", "wikimounts=" + json.dumps(mounts), "wikirestrictmaxreads=60", "wikirestrictsearchlimit=1",
            "skillsmcpdirect=" + str(native).lower(), "skillsmcpskills=" + str(native).lower()]
    if native and not os.getenv("SKILLS_BASELINE"):
        opts.append("skillsmcpvskills=true")
    with tempfile.TemporaryDirectory() as tmp, (issuer() if native else nullcontext()):
        start = time.monotonic()
        with mcp.server(Path(tmp), desc, "http", opts, root=root, timeout=180, headers=bearer() if native else None) as rpc:
            caps = rpc("server/discover")
            startup = round(1000 * (time.monotonic() - start))
            tools = rpc("tools/list")["tools"]
            catalog = rpc("skills/list")["skills"] if native else []
            assert len(tools) == (4 if safe else 7) and len(catalog) == int(native)
            schema = next(t for t in tools if t["name"] == "kb-search")["inputSchema"]["properties"]
            exact = "match" in schema
            assert exact == (not safe and not os.getenv("SKILLS_BASELINE"))
            if native and exact:
                assert catalog[0]["frontmatter"]["name"] == "vskills"
            pid = (Path(tmp) / ("." + desc + ".pid")).read_text().strip()

            def rss():
                return int(subprocess.check_output(["ps", "-o", "rss=", "-p", pid]))

            memory = [rss()]

            def task(i):
                key = f"quartz{i:06}"
                sizes = []

                def counted(method, params, **kwargs):
                    result = rpc(method, params, **kwargs)
                    sizes.append(size([method, params, result]))
                    return result

                begin = time.monotonic()
                hits = mcp.tool(counted, "search", query=key, limit=1, **({"match": "exact"} if exact else {}))
                lookup = time.monotonic()
                if safe:
                    hits = hits["results"]
                assert len(hits) == 1, hits
                hit = hits[0]
                ref = hit["reference" if safe else "ref"]
                opened = mcp.tool(counted, "open", ref=ref, **({"revision": hit["revision"]} if exact else {}))
                assert opened["name"] == key, opened
                if native:
                    uri = hit["skillUri"]
                    entry = counted("skills/get", {"uri": uri})["skill"]
                    assert entry["frontmatter"]["metadata"]["ref"] == ref
                    body = counted("resources/read", {"uri": uri})["contents"][0]["text"]
                    item = next(r for r in entry["resources"] if r["uri"] == uri)
                    assert item["digest"] == "sha256:" + hashlib.sha256(body.encode()).hexdigest()
                else:
                    read = mcp.tool(counted, "read", ref=opened.get("reference", ref), section="Procedure",
                                    **({"revision": hit["revision"]} if exact else {}))
                    body = read["content" if safe else "body"]
                end = time.monotonic()
                assert f"Check device {i}." in body, body
                return [round(1000 * (t - begin), 1) for t in (lookup, end)] + [len(sizes), sum(sizes)]

            cold = task(0)
            ids = [round(i * (n - 1) / 20) for i in range(1, 21)]
            warm = [task(i) for i in ids[:10]]
            memory.append(rss())
            with concurrent.futures.ThreadPoolExecutor(4) as pool:
                parallel = list(pool.map(task, ids[10:]))
            memory.append(rss())
            auto = None
            if not safe:
                keys = [f"quartz{i:06}" for i in ids[:10]]
                auto = sum(mcp.tool(rpc, "recommend", task=key, limit=1)[0]["name"] == key for key in keys)
                assert not mcp.tool(rpc, "recommend", task="unrelatedorchids")
                if exact:
                    assert not mcp.tool(rpc, "search", query="quartz000000x", match="exact")
                    assert mcp.tool(rpc, "search", query="duplicate", match="exact", limit=1)["error"] == "ambiguous-skill"
                    assert mcp.tool(rpc, "search", query="duplicate", match="exact", wiki="ops")[0]["wiki"] == "ops"

            def percentiles(rows):
                return [[sorted(col)[math.ceil(p * len(rows)) - 1] for p in (.5, .95)] for col in list(zip(*rows))[:2]]

            print(json.dumps(dict(n=n, mode=mode, index=index, startup=startup, rssKB=memory, exact=exact,
                                  tools=len(tools), entries=len(catalog), discovery=size([caps, tools, catalog]),
                                  cold=cold[:2], serial=percentiles(warm), parallel=percentiles(parallel),
                                  trips=cold[2], meanBytes=round(sum(r[3] for r in warm + parallel) / 20),
                                  correct=21, auto=auto)), flush=True)


if __name__ == "__main__":
    os.environ.pop("OAF_EMBED_MODEL", None)
    os.environ.pop("OAF_MINI_A_WIKI_LEXICAL", None)
    os.environ["SKILL_BULK"] = "true"
    if os.getenv("SKILLS_BASELINE"):
        mcp.REPO = Path(os.environ["SKILLS_BASELINE"]).resolve()
        import nativeSkillsBenchmark
        nativeSkillsBenchmark.REPO = mcp.REPO
    work = Path(sys.argv[1]).resolve()
    work.mkdir(exist_ok=True)
    for count in map(int, os.getenv("SIZES", "100,1000,10000").split(",")):
        for mode in sys.argv[2:] or ("standard", "restricted", "native"):
            measure(work, count, mode)
