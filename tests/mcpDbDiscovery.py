"""Exercise the actual database MCP and Discovery with a disposable read-only H2 file."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

from wikiDiscovery import invoke
from wikiMcpSkills import REPO, server


DATABASE = "jdbc:h2:./catalog;ACCESS_MODE_DATA=r;IFEXISTS=TRUE"
BASE = ["jdbc=" + DATABASE, "user=sa", "pass=fixture"]
SCOPE = ["metadataonly=true", "metadataschema=SHOP", "metadatatables=ORDERS,ORDER_LINES"]
EXPECTED = {
    "db-tables": {("ORDERS", "Table"), ("ORDER_LINES", "Table")},
    "db-columns": {("ORDERS-ID", "ORDERS"), ("ORDERS-OWNER", "ORDERS"),
                   ("ORDER_LINES-ID", "ORDER_LINES"), ("ORDER_LINES-ORDER_ID", "ORDER_LINES"),
                   ("ORDER_LINES-EXTERNAL_ID", "ORDER_LINES")},
    "db-foreign-keys": {("ORDER_LINES", "ORDERS")},
    "db-column-links": {("ORDER_LINES-ORDER_ID", "ORDERS-ID")},
}


def seed(folder):
    # The second schema has the same target name. An underscore also matches X in JDBC patterns.
    statements = [
        "CREATE SCHEMA SHOP", "CREATE SCHEMA OTHER",
        "CREATE TABLE OTHER.ORDERS(ID INT PRIMARY KEY)",
        "CREATE TABLE SHOP.HIDDEN(ID INT PRIMARY KEY)",
        "CREATE TABLE SHOP.ORDERS(ID INT PRIMARY KEY, OWNER INT REFERENCES SHOP.HIDDEN(ID))",
        "CREATE TABLE SHOP.ORDERXLINES(SECRET INT)",
        "CREATE TABLE SHOP.ORDER_LINES(ID INT, ORDER_ID INT REFERENCES SHOP.ORDERS(ID), "
        "EXTERNAL_ID INT REFERENCES OTHER.ORDERS(ID))",
        "COMMENT ON TABLE SHOP.ORDERS IS 'PRIVATE_COMMENT'",
        "INSERT INTO SHOP.ORDERS VALUES(987654321, NULL)",
        "CREATE TABLE SHOP.WIDE(" + ",".join(f"C{i} INT" for i in range(101)) + ")",
    ]
    script = ('var db = new DB("jdbc:h2:./catalog", "sa", "fixture")\n'
              + 'var statements = ' + json.dumps(statements) + '\nstatements.forEach(function(sql) { db.u(sql) })\ndb.commit()\ndb.close()')
    subprocess.run(["oaf", "-c", script], cwd=folder, check=True, timeout=20)


def rejected(folder, options):
    run = subprocess.run(["ojob", str(REPO/"mcps/mcp-db.yaml"), *BASE, *options], cwd=folder,
                         capture_output=True, stdin=subprocess.DEVNULL, timeout=15)
    assert run.returncode != 0 and b"[mcp-db]" in run.stderr, options


def request(rpc, name, args=None):
    return rpc("tools/call", {"name": name, "arguments": args or {}}, modern=False)


def discovery(folder, port, prefix):
    # Run the published operator configuration, changing only the fixture binding.
    doc = (REPO/"docs/WIKI-DISCOVERY.md").read_text()
    block = doc.split("### JDBC metadata", 1)[1].split("```json", 1)[1].split("```", 1)[0]
    source = json.loads(block)
    source["url"] = f"http://127.0.0.1:{port}/mcp"
    for rule in source["allow"]:
        rule["name"] = prefix + rule["name"]
    wiki = folder/"wiki"
    wiki.mkdir()
    (folder/"state").mkdir()
    profile = folder/"profile.json"
    profile.write_text(json.dumps(dict(version=1, root=str(wiki), store=str(folder/"state"),
                                       audience="public", sources=[source], control=True,
                                       publish=True, defaultAccess="rw", calls=4)))
    preview, = invoke(profile, ["preview"])
    assert preview["inspected"] == 4 and len(preview["eligible"]) == 4, preview
    assert preview["investigativeCalls"] == 0 and not list(wiki.iterdir())
    run, forward, reverse = invoke(profile, ["start"],
                                   ["query", {"subject": "ORDER_LINES", "predicate": "references"}],
                                   ["query", {"subject": "ORDERS", "predicate": "references"}])
    assert run["calls"] == 4 and run["failures"] == 0 and run["verified"] == 9, run
    assert "ORDER_LINES references ORDERS" in forward["answer"] and reverse["answer"] == "unknown"
    page = (wiki/run["publication"]["path"]).read_text()
    assert "ORDER_LINES-ORDER_ID mapsTo ORDERS-ID" in page and page.count("[source]") == 9
    assert "HIDDEN" not in page and "987654321" not in page
    print("Native HTTP Discovery preview, acquisition, citations and reverse abstention passed")


def test(folder):
    seed(folder)
    for options in [SCOPE + ["rw=true"], SCOPE[:2], SCOPE[1:], SCOPE[:2] + ["metadatatables=%"],
                    SCOPE[:2] + ["metadatatables=ORDERS,ORDERS"], ["metadataonly=maybe"]]:
        rejected(folder, options)
    print("Invalid and conflicting grants rejected")
    for transport in ["stdio", "http"]:
        # The shared HTTP harness sets a tool prefix.
        prefix = "kb-" if transport == "http" else ""
        with server(folder, "mcp-db", transport, BASE + SCOPE) as rpc:
            init = rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={},
                                          clientInfo=dict(name="fixture", version="1")), modern=False)
            assert init["serverInfo"]["name"] == "mini-a-db-metadata"
            for name, pairs in EXPECTED.items():
                result = request(rpc, prefix + name)
                assert not result.get("isError"), result
                rows = result["structuredContent"]["rows"]
                assert json.loads(result["content"][0]["text"]) == {"rows": rows}
                assert len(rows) == len(pairs) and {(r["subject"], r["object"]) for r in rows} == pairs
                assert all(set(r) == {"subject", "object"} for r in rows)
                assert "PRIVATE_COMMENT" not in str(result) and "987654321" not in str(result)
            for args in [{"sql": "SELECT 1"}, {"metadatatables": "HIDDEN"}, {"schema": "OTHER"}]:
                assert request(rpc, prefix+"db-tables", args).get("isError")
            # Verify the final inventory, including after server startup and multiple calls.
            tools = rpc("tools/list", modern=False)["tools"]
            assert {t["name"] for t in tools} == {prefix + k for k in EXPECTED}, tools
            assert all(t["inputSchema"] == {"type": "object", "properties": {}, "additionalProperties": False}
                       for t in tools)
            assert request(rpc, prefix+"do-get-client-info").get("isError")
            assert request(rpc, prefix+"do-sql-query", {"sql": "SELECT 1"}).get("isError")
            print(transport, "restricted inventory, arguments, identifiers and directed keys passed")
            if transport == "http":
                discovery(folder, rpc.port, prefix)
    with server(folder, "mcp-db", extra=BASE + SCOPE[:2] + ["metadatatables=WIDE"]) as rpc:
        result = request(rpc, "db-columns")
        assert result.get("isError") and "structuredContent" not in result and "C100" not in str(result)
    with server(folder, "mcp-db", extra=BASE) as rpc:
        tools = rpc("tools/list", modern=False)["tools"]
        assert {t["name"] for t in tools} == {"kb-do-get-client-info", "kb-do-sql-query", "kb-do-dml-statement"}
        assert "42" in str(request(rpc, "kb-do-sql-query", {"sql": "SELECT 42"}))
    print("Oversized metadata withheld and default MCP unchanged")


if __name__ == "__main__":
    os.chdir(REPO)
    with tempfile.TemporaryDirectory() as work:
        test(Path(work).resolve())
