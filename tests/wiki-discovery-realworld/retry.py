"""Retry only failed fixtures serially, retaining every original exit code."""
import json
import os
from pathlib import Path
import subprocess
import sys

base = Path(os.environ["R"]).resolve()
script = Path(__file__).with_name("regression.py").resolve()
output = base / "serial.json"
if output.exists():
    raise FileExistsError(output)
results = {}
for label in ("before", "after"):
    results[label] = {}
    for line in (base / (label + ".txt")).read_text().splitlines():
        name, code = line.split()
        if code == "0" or name == "wiki":
            continue
        if not name.isidentifier():
            raise ValueError(name)
        with (base / f"serial-{label}-{name}.log").open("x") as log:
            completed = subprocess.run([sys.executable, str(script), name], cwd=base / label,
                                       stdout=log, stderr=subprocess.STDOUT)
        results[label][name] = completed.returncode
        print(label, name, completed.returncode, flush=True)
        output.write_text(json.dumps(results, indent=2))
sys.exit(int(any(code for group in results.values() for code in group.values())))
