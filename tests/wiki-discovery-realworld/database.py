"""Two independent JDBC paths. Reference sets come from psql inside the disposable container."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wikiMcpSkills
from wikiMcpSkills import server
import shutil
import tempfile
from mcpDbDiscovery import request

root = Path(os.environ["R"])
# The job descriptor uses a relative PID file with killPrevious. Isolate each launcher.
job = Path(tempfile.mkdtemp(dir=root))
(job/"mcps").mkdir()
shutil.copy(wikiMcpSkills.REPO/"mcps/mcp-db.yaml",job/"mcps")
wikiMcpSkills.REPO = job
cid = (root/"cid").read_text().strip()
port = subprocess.check_output(["docker", "port", cid, "5432/tcp"], text=True).strip().split(":")[-1]
jar = Path(os.getenv("PGJAR", "~/.m2/repository/org/postgresql/postgresql/42.7.15/postgresql-42.7.15.jar")).expanduser()
assert jar.is_file()
(root/"driver.js").write_text("af.externalAddClasspath(" + json.dumps(jar.as_uri()) + ")\n")
scope = "n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and t.relkind in ('r','p')"
tables = " from pg_class t join pg_namespace n on n.oid=t.relnamespace "
catalog = f"""
select 'table', n.nspname,t.relname,'Table' {tables} where {scope}
union all select 'column', n.nspname,t.relname||'-'||a.attname,t.relname {tables}
join pg_attribute a on a.attrelid=t.oid where {scope} and attnum>0 and not attisdropped
union all select 'constraint',n.nspname,t.relname,c.conname {tables}
join pg_constraint c on c.conrelid=t.oid where {scope}
union all select 'fk',n.nspname,t.relname,m.nspname||'.'||u.relname {tables}
join pg_constraint c on c.conrelid=t.oid join pg_class u on u.oid=c.confrelid
join pg_namespace m on m.oid=u.relnamespace where {scope} and c.contype='f' order by 1,2,3,4
"""
# JDBC discovery uses ordinary SELECTs with a separate relation traversal.
sql = """
select 'table' k, table_schema s, table_name a, 'Table' b from information_schema.tables
where table_type='BASE TABLE' and table_schema not in ('pg_catalog','information_schema')
union all select 'column',c.table_schema,c.table_name||'-'||column_name,c.table_name
from information_schema.columns c join information_schema.tables using(table_schema,table_name)
where table_type='BASE TABLE' and c.table_schema not in ('pg_catalog','information_schema')
union all select 'constraint',r.schemaname,r.tablename,p.conname from pg_tables r
join pg_constraint p on p.conrelid=format('%I.%I',r.schemaname,r.tablename)::regclass
where r.schemaname not in ('pg_catalog','information_schema')
union all select 'fk',r.schemaname,r.tablename,v.schemaname||'.'||v.tablename from pg_tables r
join pg_constraint p on p.conrelid=format('%I.%I',r.schemaname,r.tablename)::regclass
join pg_tables v on p.confrelid=format('%I.%I',v.schemaname,v.tablename)::regclass where p.contype='f'
"""
init = dict(protocolVersion="2025-03-26", capabilities={}, clientInfo=dict(name="acceptance", version="1"))


def options(db):
    return [f"jdbc=jdbc:postgresql://127.0.0.1:{port}/{db}", "user=reader",
            "pass=" + (root/"reader").read_text().strip(), "libs=" + str(root/"driver.js")]


def run(db):
    truth = subprocess.check_output(["docker", "exec", cid, "psql", "-U", "postgres", "-At", db, "-c", catalog], text=True)
    (root/(db+".truth")).write_text(truth)
    groups = {}
    for line in truth.splitlines():
        k, s, a, b = line.split("|")
        if k == "table":
            groups.setdefault(s, []).append(a)
    for mode in ["metadata", "sql"]:
        if mode == "metadata" and os.getenv("ONLY_SQL"):
            continue
        start = time.monotonic()
        trace = []
        batches = [(s, names[i:i+4]) for s, names in groups.items() for i in range(0,len(names),4)]
        for s, names in batches if mode == "metadata" else [(None, [])]:
            flags = ["metadataonly=true", "metadataschema="+s, "metadatatables="+",".join(names)] if s else []
            with server(job, "mcp-db", "stdio", options(db)+flags) as rpc:
                rpc("initialize", init, modern=False)
                if not s:
                    print([t["name"] for t in rpc("tools/list",modern=False)["tools"]],flush=True)
                for name in (["db-tables","db-columns","db-foreign-keys"] if s else ["kb-do-sql-query"]):
                    reply = request(rpc, name, {} if s else {"sql": sql})
                    trace.append(dict(schema=s, tables=names, name=name, reply=reply))
                    (root/f"{db}-{mode}.json").write_text(json.dumps(trace))
                    print(db, s, name, str(reply)[:110], flush=True)
        print(db, mode, time.monotonic()-start, flush=True)


if __name__ == "__main__":
    for db in sys.argv[1:] or ["adventure","pagila","chinook"]:
        run(db)
