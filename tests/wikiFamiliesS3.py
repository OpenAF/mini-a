"""Live local S3 test. No host mounts or published non-loopback ports."""
import os
import secrets
import subprocess
import sys
import time
import tempfile
from pathlib import Path
import urllib.request

from wikiMutationProcesses import moves, races, s3fs_initialization, unsupported_delete

env = dict(os.environ, MINIO_ROOT_USER="fixture", MINIO_ROOT_PASSWORD=secrets.token_hex(24))
container = subprocess.check_output(["docker", "run", "--pull=never", "--rm", "-d",
    "-p", "127.0.0.1::9000", "-e", "MINIO_ROOT_USER", "-e", "MINIO_ROOT_PASSWORD",
    "minio/minio:latest", "server", "/data"], text=True, env=env).strip()
try:
    endpoint = "http://" + subprocess.check_output(["docker", "port", container, "9000/tcp"], text=True).strip()
    for _ in range(240):
        try:
            urllib.request.urlopen(endpoint + "/minio/health/ready", timeout=1).close()
            break
        except OSError:
            time.sleep(.25)
    else:
        raise RuntimeError("MinIO fixture did not become ready")
    env.update(FAMILY_URL=endpoint, FAMILY_USER=env["MINIO_ROOT_USER"], FAMILY_PASS=env["MINIO_ROOT_PASSWORD"])
    with tempfile.TemporaryDirectory() as work:
        env.update(MINIA_FAMILY_GRANTS=str(Path(work).resolve() / "grants.json"),
                   MINIA_FAMILY_S3_FIXTURE_ACCESS=env["FAMILY_USER"], MINIA_FAMILY_S3_FIXTURE_SECRET=env["FAMILY_PASS"])
        subprocess.run(["oaf", "-f", "tests/wikiFamiliesS3.js"], env=env, check=True, timeout=90)
        subprocess.run([sys.executable, "tests/wikiFamiliesConcurrent.py", "--s3"], env=env, check=True)
        connection = dict(url=endpoint, accessKey=env["FAMILY_USER"], secret=env["FAMILY_PASS"],
                          bucket="family-tests", region="us-east-1")
        races(Path(work), "s3", connection, deletes=False)
        unsupported_delete(Path(work), connection)
        moves(Path(work), "s3", connection, deletes=False)
        s3fs_initialization(Path(work), connection)
finally:
    subprocess.run(["docker", "stop", container], check=True, stdout=subprocess.DEVNULL)
