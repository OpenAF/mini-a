"""Loopback-only authentication, expiry, isolated ledgers and concurrent consumption."""
import concurrent.futures
import secrets
import time
import urllib.error
import urllib.request

from nativeSkills import PAGE, Path, os, json, server, tempfile, tool

os.environ.pop("OAF_EMBED_MODEL", None)
os.environ["OJOB_MCP_AUTH_TOKEN"] = secrets.token_hex()
headers = {"Authorization": "Bearer " + os.environ["OJOB_MCP_AUTH_TOKEN"]}
opts = ["modern=true", "skillsmcpdirect=true", 'skillsmcppublish=["wiki:private.md"]',
        "wikirestrictpagecooldown=0", "wikirestrictrefttl=30"]


def denied(rpc, method, params):
    payload = json.dumps(dict(jsonrpc="2.0", method=method, id=1, params=params)).encode()
    req = urllib.request.Request(f"http://127.0.0.1:{rpc.port}/mcp", data=payload,
                                 headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream"})
    try:
        urllib.request.urlopen(req, timeout=10)
        raise AssertionError(method)
    except urllib.error.HTTPError as error:
        assert error.code in (401, 403) and b"private-marker" not in error.read(), error.code


def launch(path, settings):
    root = path / "wiki"
    root.mkdir(parents=True)
    (root / "private.md").write_text(PAGE)
    return server(path, "mcp-skills-safe", "http", settings, timeout=120, headers=headers)


with tempfile.TemporaryDirectory() as folder:
    base = Path(folder).resolve()
    with launch(base / "one", opts) as first, launch(base / "two", opts + ["wikirestrictrefttl=1"]) as second:
        for rpc in (first, second):
            guide = rpc("skills/list")["skills"][0]
            for method in ["skills/list", "skills/get", "resources/list", "resources/read", "tools/call"]:
                denied(rpc, method, {"uri": guide["uri"]})
        expired = tool(second, "search", query="quartz")["results"][0]["reference"]
        time.sleep(1.05)
        assert tool(second, "open", ref=expired)["error"] == "invalid-or-expired-reference"
        ref = tool(first, "search", query="quartz")["results"][0]["reference"]
        assert tool(second, "open", ref=ref)["error"] == "invalid-or-expired-reference"
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            reads = list(pool.map(lambda _: tool(first, "read", ref=ref, section="Procedure"), range(2)))
        assert sum("private-marker" in r.get("content", "") for r in reads) == 1, reads
        assert sum(r.get("error") == "invalid-or-expired-reference" for r in reads) == 1, reads
    print("PASS 10 unauthenticated denials, expired, cross-server and racing references")
