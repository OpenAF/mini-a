"""Evaluate candidates on known renames of captured AdventureWorks and Chinook catalogs."""
import gzip
import json
from pathlib import Path
import subprocess
import tempfile

data = json.loads(gzip.decompress(Path("tests/wiki-discovery-realworld/captures.json.gz").read_bytes()))


def schema(label):
    records = [row.split("|") for row in data[label + ".truth"].splitlines()]
    tables = {"structure:" + ns + "." + name: dict(kind="table", fields=[])
              for kind, ns, name, _ in records if kind == "table"}
    for kind, ns, name, target in records:
        if kind == "table":
            continue
        key = "structure:" + ns + "." + (target if kind == "column" else name)
        tables[key]["fields"].append(dict(name=name if kind == "column" else target, type=kind))
        if kind == "fk" and "structure:" + target in tables:
            tables["structure:" + target]["fields"].append(dict(name=name, type="incoming"))
    return tables


def match(base, local):
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / "case.json"
        source.write_text(json.dumps([base, local]))
        command = f'''load("js/wiki/mini-a-families.js")
var pair = io.readFileJSON({json.dumps(str(source))})
print(JSON.stringify(MiniAFamilies.plan({{entries: pair[0], conflicts: {{}}}}, pair[1])))'''
        rows = json.loads(subprocess.check_output(["oaf", "-c", command], text=True))
        return [r for r in rows if r["key"] in local]


for label, other in [("adventure", "chinook"), ("chinook", "adventure")]:
    base = schema(label)
    mapping = {"structure:t" + str(i): k for i, k in enumerate(base)}
    renamed = {k: dict(kind="table", fields=[dict(f, name="f" + str(i)) for i, f in enumerate(base[v]["fields"])])
               for k, v in mapping.items()}
    rows = match(base, renamed)
    unique = [r for r in rows if len(r["candidates"]) == 1 and not r["ambiguous"]]
    hits = sum(mapping[r["key"]] in r["candidates"] for r in rows)
    assert len(rows) == len(base) and all(mapping[r["key"]] in r["candidates"] for r in unique)
    assert all(not m["verified"] for r in rows for m in r.get("mappings", []))
    wrong = match(schema(other), renamed)
    print(label, "tables", len(rows), "unique", len(unique), "top8", hits,
          "unrelated candidates", sum(bool(r["candidates"]) for r in wrong))
