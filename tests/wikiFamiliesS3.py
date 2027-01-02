"""Live local S3 test. No host mounts or published non-loopback ports."""
import os
import secrets
import subprocess
import sys
import time
import tempfile
from pathlib import Path
import urllib.request

env = dict(os.environ, MINIO_ROOT_USER="fixture", MINIO_ROOT_PASSWORD=secrets.token_hex(24))
container = subprocess.check_output(["docker", "run", "--pull=never", "--rm", "-d",
    "-p", "127.0.0.1::9000", "-e", "MINIO_ROOT_USER", "-e", "MINIO_ROOT_PASSWORD",
    "minio/minio:latest", "server", "/data"], text=True, env=env).strip()
try:
    endpoint = "http://" + subprocess.check_output(["docker", "port", container, "9000/tcp"], text=True).strip()
    for _ in range(60):
        try:
            urllib.request.urlopen(endpoint + "/minio/health/live", timeout=1).close()
            break
        except OSError:
            time.sleep(.25)
    env.update(FAMILY_URL=endpoint, FAMILY_USER=env["MINIO_ROOT_USER"], FAMILY_PASS=env["MINIO_ROOT_PASSWORD"])
    with tempfile.TemporaryDirectory() as work:
        env.update(MINIA_FAMILY_GRANTS=str(Path(work).resolve() / "grants.json"),
                   MINIA_FAMILY_S3_FIXTURE_ACCESS=env["FAMILY_USER"], MINIA_FAMILY_S3_FIXTURE_SECRET=env["FAMILY_PASS"])
        subprocess.run(["oaf", "-f", "tests/wikiFamiliesS3.js"], env=env, check=True, timeout=90)
        subprocess.run([sys.executable, "tests/wikiFamiliesConcurrent.py", "--s3"], env=env, check=True)
finally:
    subprocess.run(["docker", "stop", container], check=True, stdout=subprocess.DEVNULL)
