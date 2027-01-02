"""Run deterministic races using independent OpenAF writers and real wiki storage."""
from contextlib import contextmanager
import hashlib
import json
import os
import secrets
import signal
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request
import uuid

REPO = Path(__file__).resolve().parents[1]
INITIAL = "# Seed\n\nOriginal text.\n"
WINNER = "# Winner\n\nIndependent writer.\n"


def digest(raw):
    return hashlib.sha1(raw.encode()).hexdigest()


def wait_for(path, process):
    deadline = time.monotonic() + 90
    while not path.exists() and process.poll() is None and time.monotonic() < deadline:
        time.sleep(0.02)
    assert path.exists(), (path, process.poll())


@contextmanager
def worker(work, config, **request):
    path = work / (uuid.uuid4().hex + ".json")
    path.write_text(json.dumps(dict(config=config, **request)))
    log = path.with_suffix(".log")
    with log.open("w") as stream:
        env = dict(os.environ, MINIA_MUTATION_REQUEST=str(path))
        proc = subprocess.Popen(["oaf", "-f", "tests/wikiMutationWorker.js"], cwd=REPO, env=env,
                                stdout=stream, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            yield path, proc, log
        finally:
            if proc.poll() is None:
                stop_worker(proc)



def stop_worker(proc):
    # The OpenAF launcher starts a JVM child. Stop the group so the JVM really
    # drops its writer lock at the deterministic interruption point.
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    proc.wait(timeout=10)

def result(handle):
    path, proc, log = handle
    assert proc.wait(timeout=90) == 0, log.read_text()
    out = Path(str(path) + ".out")
    assert out.exists(), log.read_text()
    return json.loads(out.read_text())


def run(work, config, **request):
    with worker(work, config, **request) as handle:
        return result(handle)


@contextmanager
def paused(work, config, gate_path, **request):
    with worker(work, config, pause=gate_path, **request) as handle:
        file, proc, log = handle
        ready = Path(str(file) + ".ready")
        try:
            wait_for(ready, proc)
        except AssertionError as error:
            output = Path(str(file) + ".out")
            raise AssertionError((str(error), log.read_text(), output.read_text() if output.exists() else "")) from error
        release = Path(str(file) + ".release")
        yield handle, release.touch


def roots(work, backend, connection, name):
    scoped = work / name
    scoped.mkdir()
    target = dict(backend=backend, access="rw", skipBootstrap=True, maintenanceSourceOnly=True,
                  wikiretrievalv2=False, root=str(scoped / "wiki"), **connection)
    if backend in ("s3", "s3fs"):
        target["prefix"] = f"{scoped.parent.name}/{name}/"
    if backend == "es":
        target["esindex"] = f"mutation-{uuid.uuid4().hex}"
    return (dict(target, indexdir=str(scoped / "a")), dict(target, indexdir=str(scoped / "b")))


def seed(work, config, pages):
    seeded = run(work, config, operation="seed", pages=pages)
    assert seeded["response"]["ok"], seeded
    if config["backend"] == "es":
        url = f'{config["esurl"]}/{config["esindex"]}/_refresh'
        urllib.request.urlopen(urllib.request.Request(url, method="POST"), timeout=45).close()


def read(work, cfg, path):
    return run(work, cfg, operation="read", path=path)["response"].get("raw")


def mcp_args(action, raw=INITIAL, content=WINNER):
    if action == "create":
        return {"content": content}
    args = {"revision": digest(raw)}
    if action == "edit":
        args["append"] = content
    if action == "replace":
        args["content"] = content
    return args


def races(work, backend, connection=None, deletes=True):
    connection = connection or {}
    remote = backend in ("s3", "es")
    pairs = [("create", "create", False), ("edit", "edit", False), ("replace", "replace", False)]
    if deletes:
        pairs += [("edit", "delete", False), ("delete", "replace", False), ("delete", "delete", True)]
    for left, right, recreate in pairs:
        name = "delete-recreate" if recreate else left + "-" + right
        left_cfg, right_cfg = roots(work, backend, connection, name)
        path = "nested/Race.md"
        if left != "create":
            seed(work, left_cfg, {path: INITIAL})
        a_args = mcp_args(left, content="# Writer A\n\nA unique body.\n")
        b_args = mcp_args(right)
        b = dict(operation="mcp", action=right, path=path, args=b_args)
        with paused(work, left_cfg, path, operation="mcp", action=left, path=path, args=a_args) as (actor, release):
            winner = run(work, right_cfg, **b)
            if remote:
                assert winner["response"]["ok"], winner
                if recreate:
                    winner = run(work, right_cfg, operation="mcp", action="create", path=path, args={"content": WINNER})
                    assert winner["response"]["ok"], winner
            else:
                assert not winner["response"]["ok"] and "wiki-writer-busy" in winner["response"]["error"], winner
            release()
            first = result(actor)
        if remote:
            expected = "page-exists" if left == "create" else "stale-revision"
            assert first["response"]["error"] == expected and not first["published"], first
            raw = read(work, right_cfg, path)
            if right == "delete" and not recreate:
                assert raw is None, raw
            else:
                assert "Independent writer" in raw and "A unique body" not in raw, raw
        else:
            assert first["response"]["ok"], first
            loser = run(work, right_cfg, **b)
            expected = "page-exists" if left == "create" else "page-not-found" if left == "delete" else "stale-revision"
            assert loser["response"]["error"] == expected and not loser["published"], loser
            if left == "delete":
                winner = run(work, right_cfg, operation="mcp", action="create", path=path, args={"content": WINNER})
            else:
                winner = first
            raw = read(work, right_cfg, path)
            assert ("Independent writer" if left == "delete" else "A unique body") in raw, raw
        if raw is not None:
            assert winner["response"]["revision"] == digest(raw), (winner, raw)
        log = read(work, right_cfg, "log.md")
        assert log.count(" — " + path) == (2 if recreate or not remote and left == "delete" else 1), log
        print(f"{backend} {name} barrier passed", flush=True)



def legacy_section(work):
    a, b = roots(work, "fs", {}, "legacy-section")
    path = "Guide.md"
    original = "# Guide\n\n## Settings\n\nOriginal section.\n"
    seed(work, a, {path: original})
    with paused(work, a, path, operation="legacy-section", path=path, section="Settings",
                content="Revised settings.") as (actor, release):
        newer = original + "\n## Another heading\n\nIndependent winner.\n"
        saved = run(work, b, operation="mcp", action="replace", path=path, args=mcp_args("replace", original, newer))
        assert saved["response"]["ok"], saved
        release()
        assert result(actor)["response"]["ok"]
    final = read(work, b, path)
    assert "Revised settings." in final and "Independent winner." in final, final
    print("fs revision-less legacy section preserves the concurrent MCP write", flush=True)


def unsupported_delete(work, connection):
    a, _ = roots(work, "s3", connection, "unsupported-delete")
    seed(work, a, {"From.md": INITIAL})
    deleted = run(work, a, operation="mcp", action="delete", path="From.md", args=mcp_args("delete"))
    assert deleted["response"]["error"] == "conditional-mutation-unsupported" and not deleted["published"], deleted
    moved = run(work, a, operation="mcp", action="move", path="From.md",
                args={"revision": digest(INITIAL), "to": "To.md"})
    assert moved["response"]["error"] == "conditional-mutation-unsupported" and not moved["response"]["recovery_pending"], moved
    assert not moved["published"] and read(work, a, "From.md") == INITIAL and read(work, a, "To.md") is None
    assert read(work, a, "log.md") is None
    print("MinIO guarded delete and non-redirect move refused before changing pages", flush=True)


def moves(work, backend, connection=None, deletes=True):
    connection = connection or {}
    remote = backend in ("s3", "es")
    source, target, link = "From.md", "To.md", "Links.md"
    for competing in (source, target, link, None):
        name = "move-" + (competing or "interrupted").split(".")[0].lower()
        a, b = roots(work, backend, connection, name)
        seed(work, a, {source: INITIAL, link: "# Links\n\n[From](From.md).\n"})
        gate = target if competing in (source, target) else link
        redirect = competing is not None or not deletes
        args = {"revision": digest(INITIAL), "to": target, "leaveRedirect": redirect}
        before = None
        if competing != target and competing is not None:
            before = read(work, b, competing)
        with paused(work, a, gate, operation="mcp", action="move", path=source, args=args) as (actor, release):
            if competing is None:
                # The destination has committed. Kill before writing the backlink.
                stop_worker(actor[1])
            else:
                action = "create" if before is None else "replace"
                out = run(work, b, operation="mcp", action=action, path=competing, args=mcp_args(action, raw=before))
                if remote:
                    assert out["response"]["ok"], out
                else:
                    assert "wiki-writer-busy" in out["response"]["error"], out
                release()
                moved = result(actor)
        if competing is None:
            resumed = run(work, a, operation="recover")
            assert resumed["response"]["ok"], resumed
            from_page = read(work, b, source)
            if redirect:
                assert "superseded_by: To.md" in from_page
            else:
                assert from_page is None
            assert "(To.md)" in read(work, b, link)
        elif not remote:
            assert moved["response"]["ok"], moved
            assert "superseded_by: To.md" in read(work, b, source)
            assert "(To.md)" in read(work, b, link)
        else:
            response = moved["response"]
            assert not response["ok"] and not moved["published"], moved
            assert not (Path(a["indexdir"]) / ".mini-a-wiki-state" / "manifest.json").exists(), moved
            assert "Independent writer" in read(work, b, competing)
            assert "move |" not in read(work, b, "log.md")
            journal = Path(a["indexdir"]) / ".mini-a-wiki-move" / "journal.json"
            if competing == target:
                assert response["error"] == "page-exists" and not journal.exists(), moved
                assert read(work, b, source) == INITIAL
            else:
                assert response["partial_conflict"] and response["recovery_pending"] and journal.exists(), moved
                resumed = run(work, a, operation="recover")
                assert not resumed["response"]["ok"] and resumed["response"]["recovery_pending"], resumed
        print(f"{backend} {name} barrier passed", flush=True)


def s3fs_initialization(work, connection):
    a, b = roots(work, "s3fs", connection, "s3fs-import")
    seed(work, dict(a, backend="s3"), {"Imported.md": INITIAL})
    alias = Path(b["root"]).parent / "canonical-alias"
    Path(b["root"]).mkdir()
    alias.symlink_to(b["root"], target_is_directory=True)
    b["root"] = str(alias)
    with paused(work, a, "Imported.md", operation="configure") as (actor, release):
        refused = run(work, b, operation="configure")
        assert "wiki-writer-busy" in refused["response"]["error"], refused
        release()
        assert result(actor)["response"]["ok"]
    assert (Path(a["root"]) / "Imported.md").read_text() == INITIAL
    seed(work, a, {"Local.md": INITIAL})
    with paused(work, a, "Local.md", operation="mcp", action="edit", path="Local.md",
                args=mcp_args("edit", content="Local winner")) as (actor, release):
        refused = run(work, b, operation="mcp", action="replace", path="Local.md", args=mcp_args("replace"))
        assert "wiki-writer-busy" in refused["response"]["error"], refused
        release()
        saved = result(actor)
    raw = read(work, b, "Local.md")
    assert "Local winner" in raw and saved["response"]["revision"] == digest(raw), saved
    assert read(work, dict(a, backend="s3"), "Local.md") is None


    a, b = roots(work, "s3fs", connection, "s3fs-bootstrap")
    for cfg in (a, b):
        cfg.update(skipBootstrap=False, maintenanceSourceOnly=False)
    with paused(work, a, "AGENTS.md", operation="configure") as (actor, release):
        refused = run(work, b, operation="configure")
        assert "wiki-writer-busy" in refused["response"]["error"], refused
        release()
        assert result(actor)["response"]["ok"]
    files = ("AGENTS.md", "index.md", "log.md")
    raw = [(Path(a["root"]) / page).read_bytes() for page in files]
    assert run(work, b, operation="configure")["response"]["ok"]
    assert [(Path(b["root"]) / page).read_bytes() for page in files] == raw
    print("s3fs canonical-root import and empty bootstrap barriers passed", flush=True)


def elasticsearch(work):
    """Use a disposable Elasticsearch container available on the local Docker host."""
    container = subprocess.check_output([
        "docker", "run", "--pull=never", "--rm", "-d", "-p", "127.0.0.1::9200",
        "-e", "discovery.type=single-node", "-e", "xpack.security.enabled=false",
        "-e", "ES_JAVA_OPTS=-Xms512m -Xmx512m",
        "docker.elastic.co/elasticsearch/elasticsearch:8.19.0",
    ], text=True).strip()
    try:
        port = subprocess.check_output(["docker", "port", container, "9200/tcp"], text=True).strip()
        endpoint = "http://" + port
        for _ in range(240):
            try:
                urllib.request.urlopen(endpoint + "/_cluster/health", timeout=1).close()
                break
            except OSError:
                time.sleep(0.5)
        else:
            raise RuntimeError("Elasticsearch fixture did not start")
        connection = {"esurl": endpoint}
        races(work, "es", connection)
        moves(work, "es", connection)
    finally:
        subprocess.run(["docker", "stop", container], check=True, stdout=subprocess.DEVNULL)


def seaweedfs(work):
    """Run the full S3 mutation matrix on a store with native conditional delete."""
    env = dict(os.environ, AWS_ACCESS_KEY_ID="fixture", AWS_SECRET_ACCESS_KEY=secrets.token_hex(24),
               S3_BUCKET="wiki-tests")
    container = subprocess.check_output([
        "docker", "run", "--pull=never", "--rm", "-d", "-p", "127.0.0.1::8333",
        "-e", "AWS_ACCESS_KEY_ID", "-e", "AWS_SECRET_ACCESS_KEY", "-e", "S3_BUCKET",
        "chrislusf/seaweedfs:latest",
    ], env=env, text=True).strip()
    try:
        port = subprocess.check_output(["docker", "port", container, "8333/tcp"], text=True).strip()
        endpoint = "http://" + port
        for _ in range(240):
            try:
                urllib.request.urlopen(endpoint, timeout=1).close()
                break
            except urllib.error.HTTPError as error:
                if error.code == 403:
                    break
            except OSError:
                time.sleep(0.5)
        else:
            raise RuntimeError("SeaweedFS fixture did not start")
        connection = dict(url=endpoint, accessKey=env["AWS_ACCESS_KEY_ID"], secret=env["AWS_SECRET_ACCESS_KEY"],
                          bucket=env["S3_BUCKET"], region="us-east-1")
        races(work, "s3", connection)
        moves(work, "s3", connection)
    finally:
        subprocess.run(["docker", "stop", container], check=True, stdout=subprocess.DEVNULL)
