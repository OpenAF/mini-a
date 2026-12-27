"""Race independent JVMs on alternating identical and conflicting publications."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

program = """
load("js/wiki/mini-a-families.js")
var dir = getEnv("FIXTURE_CATALOG")
var id = getEnv("FIXTURE_ID")
var target = dir + "/catalog"
load("js/wiki/mini-a-wikiops.js")
if (getEnv("FIXTURE_REMOTE") === "yes") {
  target = MiniAWikiManager.prototype._makeS3Backend.call({ _auditRetrieval: function() {} }, {
    url: getEnv("FAMILY_URL"), accessKey: getEnv("FAMILY_USER"), secret: getEnv("FAMILY_PASS"),
    bucket: "family-tests", prefix: "race/", region: "us-east-1" })
}
var permitted = true
var catalog = new MiniAFamilies(target, "test", function() { return permitted })
var key = "definition:test/example"

// Every worker independently reads the winning version, including workers that lost the race.
function waitForFile(file) {
  var deadline = now() + 60000
  while (!io.fileExists(file) && now() < deadline) sleep(5)
  if (!io.fileExists(file)) throw new Error("Barrier timeout")
}
for (var round = 1; round <= Number(getEnv("FIXTURE_ROUNDS")); round++) {
  var prefix = dir + "/" + round
  var value = round % 2 ? id : "common"
  io.writeFileString(prefix + "-ready-" + id, "ready")
  waitForFile(prefix + "-go")
  var pin = "conflict"
  try {
    pin = catalog.publish("test", round, { "definition:test/example": value })
  } catch (error) {
    if (round % 2 === 0) throw error
  }
  io.writeFileString(prefix + "-result-" + id, pin)
  waitForFile(prefix + "-winner")
  var winner = io.readFileJSON(prefix + "-winner")
  if (catalog.resolve([winner.pin]).entries[key] !== winner.value) throw new Error("Inconsistent winner")
  permitted = false
  var denied = false
  try {
    catalog.resolve([winner.pin])
  } catch (error) {
    denied = true
  }
  if (!denied) throw new Error("Revoked access")
  permitted = true
  if (getEnv("FIXTURE_REMOTE") !== "yes") {
    var runner = new MiniAWikiOps({ wikiroot: dir + "/wiki", wikiaccess: "rw" })
    var spec = runner.spec("family.attach", { pins: [winner.pin], revision: round - 1 })
    var result = runner.execute(spec, { confirm: true })
    io.writeFileString(prefix + "-attach-" + id, result.ok ? "ok" : "denied")
    waitForFile(prefix + "-selected")
    var status = runner.execute(runner.spec("family.status", {}))
    if (status.revision !== round || status.selected.pins[0] !== winner.pin) throw new Error("Inconsistent selection")
  }
}
if (getEnv("FIXTURE_REMOTE") === "yes") target.close()
print("race passed")
"""


def race(remote=False, rounds=32, workers=4):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work).resolve()
        env = {k: v for k, v in os.environ.items() if not k.startswith(("MINIA_", "OAF_"))}
        catalog = root / "catalog"
        catalog.mkdir()
        (root / "wiki").mkdir()
        grants = root / "grants.json"
        pins = []
        env["MINIA_FAMILY_GRANTS"] = str(grants)
        env.update(FIXTURE_CATALOG=str(root), FIXTURE_ROUNDS=str(rounds), FIXTURE_REMOTE="yes" if remote else "no")
        processes = [subprocess.Popen(["oaf", "-c", program], text=True, stdout=subprocess.PIPE,
                     env=dict(env, FIXTURE_ID=str(i))) for i in range(workers)]

        def barrier(label):
            deadline = time.monotonic() + 65
            paths = [root / f"{n}-{label}-{i}" for i in range(workers)]
            while not all(p.exists() and p.stat().st_size for p in paths):
                assert time.monotonic() < deadline and all(p.poll() is None for p in processes), (n, label)
                time.sleep(.005)
            return [p.read_text() for p in paths]

        try:
            for n in range(1, rounds + 1):
                barrier("ready")
                (root / f"{n}-go").touch()
                results = barrier("result")
                winners = [v for v in results if v != "conflict"]
                assert len(winners) == (1 if n % 2 else workers) and len(set(winners)) == 1, results
                pin = winners[0]
                value = str(results.index(pin)) if n % 2 else "common"
                if not remote:
                    raw = (catalog / (pin + ".json")).read_bytes()
                    assert hashlib.sha256(raw).hexdigest() == pin and json.loads(raw)["version"] == n
                    assert sum(file.read_text() == pin for file in catalog.glob("*.json")) == 1
                    pins.append(pin)
                    grants.write_text(json.dumps([dict(root=str(root / "wiki"), directory=str(catalog),
                                                       scope="test", pins=pins, select=True, contract="test-v1")]))
                tmp = root / "pending"
                tmp.write_text(json.dumps(dict(pin=pin, value=value)))
                tmp.rename(root / f"{n}-winner")
                if not remote:
                    writers = barrier("attach")
                    assert writers.count("ok") == 1, (n, writers)
                    (root / f"{n}-selected").touch()
            for p in processes:
                assert "race passed" in p.communicate(timeout=65)[0] and p.returncode == 0
            assert not list(catalog.glob(".base-*.tmp"))
            print("S3" if remote else "filesystem", workers, "workers", rounds, "rounds passed")
        finally:
            for p in processes:
                if p.poll() is None:
                    p.terminate()
                    p.wait()


if __name__ == "__main__":
    if sys.argv[1:] == ["--s3"]:
        race(remote=True, rounds=16)
    else:
        race()
