"""Run a disposable PostgreSQL metadata pilot with an existing local JDBC driver and image."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
from mcpDbDiscovery import discovery, SCOPE
from wikiIntegrated import op
from wikiMcpSkills import server


def docker(*args, **kw):
    return subprocess.check_output(["docker", *args], text=True, **kw).strip()


def test(work, jar):
    password = secrets.token_hex(18)
    image = "postgres:16-alpine"
    container = docker("run", "--rm", "--pull=never", "-d", "-p", "127.0.0.1::5432",
                       "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD", image,
                       env=dict(os.environ, POSTGRES_PASSWORD=secrets.token_hex(24)))
    try:
        for _ in range(60):
            if "accepting" in docker("exec", container, "sh", "-c", "pg_isready -h 127.0.0.1 -U postgres || true"):
                break
            time.sleep(.5)
        port = docker("port", container, "5432/tcp").rsplit(":", 1)[1]
        sql = f"""
            CREATE SCHEMA "SHOP";
            CREATE TABLE "SHOP"."ORDERS" ("ID" integer PRIMARY KEY, "OWNER" integer);
            CREATE TABLE "SHOP"."ORDER_LINES" ("ID" integer PRIMARY KEY,
                "ORDER_ID" integer REFERENCES "SHOP"."ORDERS", "EXTERNAL_ID" integer);
            INSERT INTO "SHOP"."ORDERS" VALUES (1,987654321);
            INSERT INTO "SHOP"."ORDER_LINES" VALUES (101,1,1),(102,1,2);
            CREATE ROLE observer LOGIN PASSWORD '{password}';
            GRANT USAGE ON SCHEMA "SHOP" TO observer;
            ALTER ROLE observer SET default_transaction_read_only = on;
        """
        docker("exec", "-i", container, "psql", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres", input=sql)
        lib = work/"driver.js"
        lib.write_text("af.externalAddClasspath(" + json.dumps(jar.as_uri()) + ")\n"
                       'Packages.openaf.core.DB.drivers.put("jdbc:postgresql:", "org.postgresql.Driver")\n')
        options = [f"jdbc=jdbc:postgresql://127.0.0.1:{port}/postgres", "user=observer",
                   "libs=" + str(lib), "pass=" + password] + SCOPE
        with server(work, "mcp-db", "http", options) as rpc:
            rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={},
                                   clientInfo=dict(name="fixture", version="1")), modern=False)
            discovery(work, rpc.port, "kb-")
        # No server exists during retrieval. Public evidence is bound to an explicitly linked run.
        root = work/"wiki"
        os.environ.update(MINIA_DISCOVERY_PROFILE=str(work/"profile.json"),
                          MINIA_WIKI_INTEGRATION=json.dumps(dict(root=str(root), wikiontology=True,
                            wikiunifiedretrieval=True, runs=["default"])))
        (root/"guide.md").write_text("# Guide\n\nInvoice requires Payment.\n")
        _, status, edges, forward, reverse = op(root, ["wiki.reindex"], ["ontology.reconcile"],
            ["ontology.query"], ["wiki.answer", dict(question="What does ORDER_LINES reference?")],
            ["wiki.answer", dict(question="What does ORDERS reference?")])
        assert status["ok"] and len(edges["edges"]) == 10, (status, edges.get("error"), len(edges.get("edges", [])))
        assert forward["status"] == "supported" and forward["citations"][0]["runId"] == "default", forward
        assert reverse["status"] == "unknown" and "987654321" not in repr(edges)
        print("10 linked facts, directed FK citation and reverse abstention passed with MCP offline")
    finally:
        docker("rm", "-f", container)


if __name__ == "__main__":
    for key in list(os.environ):
        if key.startswith(("OAF_", "MINIA_DISCOVERY", "MINIA_WIKI_INTEGRATION")):
            del os.environ[key]
    with tempfile.TemporaryDirectory() as work:
        test(Path(work).resolve(), Path(os.environ["POSTGRES_JDBC_JAR"]).resolve(strict=True))
