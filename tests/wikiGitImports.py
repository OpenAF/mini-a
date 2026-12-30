"""Exercise Studio, WikiMan and Git against disposable data.

Run with Playwright and Chrome. Use --batch for multi-selection review and
--manager-only to run either scenario without a browser.
"""
import json
import os
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from pathlib import Path

base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="skill-studio-", dir="/private/tmp") as tmp:
    home = Path(tmp)
    root = home / "wikis" / "demo"
    root.mkdir(parents=True)
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith("OAF_")}
    env["STUDIO_TOKEN"] = token
    # Map one HTTPS fixture URL to a disposable real Git repository without using the network.
    checkout = home / "checkout"
    skills = checkout / "collection" / "sample"
    skills.mkdir(parents=True)
    (checkout / "docs").mkdir()
    (checkout / "docs" / "intro.md").write_text("# Tagged document")
    (skills / "SKILL.md").write_text("---\nname: tagged-sample\n---\nRead @example.py")
    (skills / "example.py").write_text("print('tagged example')")
    (skills / "link").symlink_to(checkout / "docs")
    repo = "https://git.example.test/team/sample.git"
    mirror = "https://git.example.test/team/mirror.git"
    git = shutil.which("git")

    def commit(*args):
        return subprocess.check_output([git, "-C", str(checkout), "-c", "user.name=Fixture",
                                        "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false",
                                        *args], text=True).strip()

    (checkout / "README.md").write_text("# A repository, with a skill collection")
    (checkout / "package.json").write_text('{"name":"example"}')
    commit("init", "-q", "-b", "main")
    commit("add", ".")
    commit("commit", "-qm", "Tagged tree")
    commit("tag", "release")
    tagged = commit("rev-parse", "HEAD")
    (skills / "SKILL.md").write_text("---\nname: branch-sample\n---\nRead @example.py")
    (checkout / "docs" / "intro.md").write_text("# Current document")
    commit("commit", "-qam", "Branch tree")
    (skills / "link").unlink()
    (skills / "SKILL.md").write_text("---\nname: working-sample\n---\nRead @example.py")
    bindir = home / "bin"
    bindir.mkdir()
    wrapper = bindir / "git"
    rewrite = "url." + checkout.as_uri() + ".insteadOf=" + repo
    mirror_rewrite = "url." + checkout.as_uri() + ".insteadOf=" + mirror
    wrapper.write_text("#!/bin/sh\nexport GIT_ALLOW_PROTOCOL=file\nexec " + shlex.quote(git) +
                       " -c " + shlex.quote(rewrite) + " -c " + shlex.quote(mirror_rewrite) + ' "$@"\n')
    wrapper.chmod(0o755)
    env.update(PATH=str(bindir) + os.pathsep + env["PATH"], STUDIO_GIT_REPOSITORIES="[]",
               GIT_IMPORT_REPOSITORIES=json.dumps([repo, mirror]))
    env.update(GIT_IMPORT_WIKI=str(root.parent / "manager"), GIT_IMPORT_CHECKOUT=str(checkout))

    def batch_fixture(version):
        for name in ("alpha", "beta"):
            folder = checkout / name
            # A real skill collection can use "prototype" as a directory name.
            (folder / "prototype").mkdir(parents=True, exist_ok=True)
            (folder / "notes").mkdir(exist_ok=True)
            (folder / "intro.md").write_text("# " + version + " " + name)
            (folder / "notes/unrelated.md").write_text("Notes")
            (folder / "prototype/SKILL.md").write_text("---\nname: " + name + "\n---\n" + version + " @example.py")
            (folder / "prototype/example.py").write_text("print('" + version + "')")
            if version == "Updated":
                extra = folder / "group/second"
                extra.mkdir(parents=True)
                (extra / "SKILL.md").write_text("---\nname: " + name + "-new\n---\nUpdated")
        commit("add", "alpha", "beta")
        commit("commit", "-qm", version)

    def manager_batch(mode):
        result = subprocess.run(["oaf", "-f", "tests/wikiGitManager.js"], cwd=base,
                                env=dict(env, GIT_BATCH=mode, GIT_IMPORT_WIKI=str(home / "batch")),
                                check=True, capture_output=True, text=True, timeout=120)
        assert "PASS WikiMan Git batch " + mode in result.stdout, result.stdout + result.stderr
        print(result.stdout.strip())

    if "--batch" in sys.argv:
        batch_fixture("Initial")
        manager_batch("seed")
        if "--manager-only" in sys.argv:
            batch_fixture("Updated")
            manager_batch("update")
            raise SystemExit(0)

    manager = subprocess.run(["oaf", "-f", "tests/wikiGitManager.js"], cwd=base, env=env, check=True,
                             capture_output=True, text=True, timeout=120)
    assert "PASS WikiMan edited" in manager.stdout, manager.stdout + manager.stderr
    print(manager.stdout.strip())
    if "--manager-only" in sys.argv:
        raise SystemExit(0)

    from playwright.sync_api import sync_playwright
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"
    log = home / "log"
    proc = subprocess.Popen(["ojob", str(base / "mini-a-wiki-studio.yaml"), "openbrowser=false",
                             "onport=" + url.split(":")[-1], "studiohome=" + str(home / "state"),
                             "studiogitrepositories=" + env["GIT_IMPORT_REPOSITORIES"],
                             "studiosourcedirs=" + json.dumps([{"id": "sample", "path": str(checkout)}]),
                             "studioallowroots=" + json.dumps([str(root.parent)])],
                            env=env, cwd=home, stdout=log.open("w"), stderr=subprocess.STDOUT, start_new_session=True)

    def api(path, body=None, method=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url + "/api/v1/" + path, data=data, method=method,
                                     headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "Idempotency-Key": uuid.uuid4().hex})
        # Browser overview refreshes can briefly hold the wiki while a fixture request starts.
        for attempt in range(10):
            try:
                return json.load(urllib.request.urlopen(req, timeout=50))
            except urllib.error.HTTPError as error:
                if error.code != 423 or attempt == 9:
                    raise
                time.sleep(.25)

    try:
        for i in range(180):
            try:
                api("health")
                break
            except OSError:
                if proc.poll() is not None or i == 179:
                    raise RuntimeError(log.read_text().replace(token, "[redacted]"))
                time.sleep(.5)
        api("wikis", dict(id="demo", name="Demo", root=str(root), access="rw"))
        api("wikis", dict(id="manager", name="Manager", root=str(root.parent / "manager"), access="rw"))
        assert [x["name"] for x in api("wikis/manager/git/selections")["items"]] == ["Team skills"]
        assert api("wikis/demo/git/selections")["items"] == []
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page()
            page.set_default_timeout(30000)
            errors = []
            page.on("pageerror", lambda error: (print(error), errors.append(str(error))))
            page.on("response", lambda r: print(r.status, r.url.split("?")[0]) if r.status >= 400 else None)
            def click(label):
                try:
                    page.get_by_role("button", name=label, exact=True).click()
                except Exception:
                    print(page.locator("body").inner_text()[:2500])
                    raise

            if "--batch" in sys.argv:
                folders = api("wikis/demo/git/folders", dict(repository=repo, ref="main", ignoreNonSkills=True))["folders"]
                assert "alpha/prototype" in folders and "alpha" in folders and "alpha/notes" not in folders and "docs" not in folders
                for name in ("alpha", "beta"):
                    git_source = dict(repository=repo, ref="refs/heads/main", folder=name)
                    skill_source = dict(git_source, destination="team/" + name, preserveHierarchy=name == "alpha")
                    api("wikis/demo/git/selections", dict(name=name, selection=skill_source))
                    plan = api("wikis/demo/skills/importPreview", dict(git=skill_source, ignoreNonSkills=True))
                    assert not plan["unsupported"] and [item["name"] for item in plan["items"]] == [name]
                    api("wikis/demo/skills/importApply", dict(git=skill_source, ignoreNonSkills=True, revision=plan["revision"], choices=["add"]))
                    staged = api("wikis/demo/sources", dict(id=name, name=name, type="repository", **git_source))
                    job = api("wikis/demo/ingestions", dict(sourceId=name, revision=staged["revision"], preview=False, options={"mode": "normalize"}))
                    for _ in range(120):
                        state = api("jobs/" + job["id"])
                        if state["status"] in ("completed", "failed", "cancelled", "partial", "interrupted", "recovery-required"):
                            break
                        time.sleep(.5)
                    assert state["status"] == "completed", state
                api("wikis/demo/git/selections", dict(name="No skills", selection=dict(git_source, folder="docs")))
                batch_fixture("Updated")
                # Don't overwrite a library source replaced since the check.
                try:
                    api("wikis/demo/sources", dict(id=name, name=name, type="repository",
                                                  expectedRevision="stale", **git_source))
                    raise AssertionError("Replaced a stale revision")
                except urllib.error.HTTPError as error:
                    assert error.code == 409, error.read()
                manager_batch("update")
                page.goto(url + "/#token=" + token)
                click("Demo · Editable")
                for kind in ("skills", "content"):
                    if kind == "skills":
                        click("Skills")
                        page.get_by_role("combobox", name="Skill folder", exact=True).select_option("team/alpha")
                        page.get_by_role("button", name="beta", exact=True).wait_for(state="detached")
                        page.get_by_role("button", name="alpha", exact=True).wait_for()
                        page.get_by_role("combobox", name="Skill folder", exact=True).select_option("team")
                        page.get_by_role("button", name="beta", exact=True).wait_for()
                        click("Select all matching")
                        page.get_by_text("2 selected", exact=True).wait_for()
                        click("Move selected")
                        page.get_by_label("Destination folder", exact=True).fill("curated")
                        click("Update saved Git destinations")
                        page.get_by_label("alpha · team/alpha", exact=True).check()
                        click("Preview move")
                        page.get_by_text("alpha · team/alpha → curated", exact=True).wait_for()
                        page.get_by_label("alpha · team/alpha", exact=True).uncheck()
                        assert not page.get_by_role("button", name="Apply move", exact=True).count()
                        page.get_by_label("alpha · team/alpha", exact=True).check()
                        click("Preview move")
                        # Content ingestion can generate section indexes beside the skill.
                        sources = [root / "team" / name / name for name in ("alpha", "beta")]
                        retained = {folder: set(folder.iterdir()) - {folder / "skill.md", folder / "example.py.md"} for folder in sources}
                        for folder, files in retained.items():
                            if not files:
                                page.get_by_text(folder.relative_to(root).as_posix(), exact=True).wait_for()
                        click("Apply move")
                        click("Confirm")
                        # The preview already contains the new paths. Wait for the refreshed library.
                        library = page.get_by_role("combobox", name="Skill folder", exact=True)
                        library.wait_for(timeout=90000)
                        assert library.input_value() == "curated"
                        for folder, files in retained.items():
                            assert set(folder.iterdir()) == files if files else not folder.exists()
                        assert (root / "team/alpha").is_dir()
                        click("Import skills")
                        page.get_by_role("combobox", name="Source", exact=True).select_option(label="Git repository")
                        assert page.get_by_label("Skill layout").input_value() == "Preserve source hierarchy"
                        page.get_by_label("Saved selections").select_option("beta")
                        assert page.get_by_label("Skill layout").input_value() == "Flatten hierarchy"
                        page.get_by_label("Saved selections").select_option("alpha")
                        assert page.get_by_label("Wiki destination folder").input_value() == "curated"
                        assert page.get_by_label("Skill layout").input_value() == "Preserve source hierarchy"
                        page.get_by_label("Ignore non-skill folders").check()
                    else:
                        click("Import")
                        click("Source library")
                    click("Check all for updates")
                    page.get_by_text("3 checked · 2 changed · 0 failed" + (" · 1 ignored" if kind == "skills" else ""), exact=True).wait_for()
                    click("Select all changed")
                    for name in ("alpha", "beta"):
                        assert page.get_by_label("Select " + name, exact=True).is_checked()
                    click("Review selected changes")
                    if kind == "content":
                        click("Confirm")
                    page.get_by_text("2 of 2 selections available for review", exact=True).wait_for(timeout=90000)
                    for name in ("alpha", "beta"):
                        if kind == "skills":
                            page.get_by_role("combobox", name="Action for " + name, exact=True).select_option(label="Replace")
                        target = root / (f"curated/{name}/skill.md" if kind == "skills" else name + "/intro.md")
                        assert "Initial" in target.read_text()
                    for theme, width in [("light", 1280), ("dark", 390)]:
                        page.emulate_media(color_scheme=theme)
                        page.set_viewport_size({"width": width, "height": 850})
                        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                    click("Re-import reviewed selections")
                    click("Cancel")
                    assert "Initial" in target.read_text()
                    click("Re-import reviewed selections")
                    click("Confirm")
                    page.get_by_text("2 of 2 imports completed", exact=True).wait_for(timeout=90000)
                    for name in ("alpha", "beta"):
                        target = root / (f"curated/{name}/skill.md" if kind == "skills" else name + "/intro.md")
                        assert "Updated" in target.read_text()
                        if kind == "skills":
                            assert "Updated" in (target.parent / "example.py.md").read_text()
                            group = "curated/group" if name == "alpha" else "team/beta"
                            assert (root / group / (name + "-new") / "skill.md").is_file()
                    print("PASS Studio Git batch " + kind)
                assert not errors, errors
                browser.close()
                raise SystemExit(0)

            page.goto(url + "/#token=" + token)
            click("Demo · Editable")
            # A local checkout reads working files, while the Git picker imports the tagged tree.
            click("Skills")
            click("Import skills")
            page.get_by_role("combobox", name="Source", exact=True).select_option(label="Folder")
            upload = home / "upload"
            shutil.copytree(skills, upload / "sample")
            (upload / "notes").mkdir()
            (upload / "notes" / "large.txt").write_bytes(b"x" * 21000000)
            page.get_by_label("Browser upload").set_input_files(upload)
            page.get_by_label("Ignore non-skill folders").check()
            click("Preview import")
            page.get_by_text("working-sample · new", exact=True).wait_for()
            click("Back to skills")
            for method, expected in [("Local directory / checkout", "working-sample"), ("Git repository", "tagged-sample")]:
                click("Import skills")
                page.get_by_role("combobox", name="Source", exact=True).select_option(label=method)
                if method.startswith("Local"):
                    page.get_by_label("Configured server directory").select_option("sample")
                    page.get_by_label("Ignore non-skill folders").check()
                    page.get_by_label("Wiki destination folder").fill("local")
                    assert page.get_by_label("Skill layout").input_value() == "Preserve source hierarchy"
                else:
                    click("Browse branches and tags")
                    page.get_by_label("Available branches and tags").select_option("refs/tags/release")
                    click("Browse folders")
                    page.get_by_label("Available folders").select_option("collection/sample")
                    page.get_by_label("Wiki destination folder").fill("team/engineering")
                    assert page.get_by_label("Skill layout").input_value() == "Preserve source hierarchy"
                    page.get_by_text("Save named selection", exact=True).click()
                    page.get_by_label("Selection name").fill("Skill draft")
                    click("Save selection")
                    page.get_by_text("Selection saved", exact=True).wait_for()
                    click("Manage saved selection")
                    click("Rename selection")
                    page.get_by_role("dialog").get_by_role("textbox").fill("Tagged skills")
                    click("Continue")
                    page.get_by_text("Selection renamed", exact=True).wait_for()
                    assert page.get_by_label("Saved selections").input_value() == "Tagged skills"
                    click("Check for updates")
                    page.get_by_text("added · tagged-sample", exact=True).wait_for()
                    for theme, width in [("light", 1280), ("dark", 390)]:
                        page.emulate_media(color_scheme=theme)
                        page.set_viewport_size({"width": width, "height": 850})
                        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                click("Preview import")
                page.get_by_text(expected + " · new", exact=True).wait_for()
                if method == "Git repository":
                    click("Automate this import")
                    page.get_by_text("Saved Git selection “Tagged skills”", exact=False).wait_for()
                    page.locator(".import-automation select").first.select_option(index=1)
                    page.get_by_label("Allow replacing changed skills").check()
                    skill_command = page.get_by_label("Import command", exact=True).input_value()
                click("Import selected")
                click("Confirm")
                page.get_by_role("button", name=expected, exact=True).wait_for()
                destination = "local/collection" if method.startswith("Local") else "team/engineering"
                assert "tagged example" in (root / destination / expected / "example.py.md").read_text()

            def rejects(path, body, status, method=None):
                try:
                    api("wikis/demo/" + path, body, method)
                    raise AssertionError("Unexpected success " + path)
                except urllib.error.HTTPError as error:
                    assert error.code == status, error.read()

            selection = {"repository": repo, "ref": "refs/tags/release", "folder": "collection/sample"}
            tagged_saved = dict(name="Tagged skills", destination="team/engineering", preserveHierarchy=True, **selection)
            assert api("wikis/demo/git/selections")["items"] == [tagged_saved]
            rejects("git/selections", dict(name="Bad path", selection=dict(selection, destination="../escape")), 400)
            rejects("git/selections", dict(expected=dict(tagged_saved, destination="old"), name="Stale", selection=selection), 409, "PUT")
            rejects("git/selections", {"name": "Tagged skills", "selection": dict(selection, folder="docs")}, 409)
            assert api("wikis/demo/skills/gitUpdates", {"git": selection}) == {
                "previous": tagged, "commit": tagged, "files": [], "skills": []}

            rejects("git/refs", {"repository": repo + "/other"}, 403)
            rejects("skills/importPreview", {"directoryId": "missing"}, 403)
            rejects("skills/importPreview", {"directoryId": "sample", "folder": "../wikis"}, 400)
            rejects("skills/importPreview", {"source": str(checkout)}, 422)
            rejects("sources", dict(id="wrong", name="Wrong", type="repository", repository=repo,
                                    ref="main", commit=tagged, folder="docs"), 409)
            collection = api("wikis/demo/skills/importPreview", {"git": {"repository": repo, "ref": "release"}})
            assert [item["name"] for item in collection["items"]] == ["tagged-sample"]
            assert set(collection["unsupported"]) == {"README.md", "docs/intro.md", "package.json"}
            preview = api("wikis/demo/skills/importPreview", {"git": {"repository": repo, "ref": "main", "folder": "collection/sample"}})
            commit("commit", "--allow-empty", "-qm", "Move branch after preview")
            rejects("skills/importApply", dict(git={"repository": repo, "ref": "main", "folder": "collection/sample"},
                                               revision=preview["revision"], choices=["add"]), 409)

            click("Import")
            click("Add source")
            page.get_by_label("Source method").select_option("Git repository")
            page.get_by_label("Source name", exact=True).fill("Tagged content")
            click("Browse branches and tags")
            page.get_by_label("Available branches and tags").select_option("refs/tags/release")
            click("Browse folders")
            page.get_by_label("Available folders").select_option("docs")
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            # Manage a second selection from the content form, while keeping the first one's history.
            page.get_by_text("Save named selection", exact=True).click()
            page.get_by_label("Selection name").fill("Draft / docs")
            click("Save selection")
            page.get_by_text("Selection saved", exact=True).wait_for()
            click("Manage saved selection")
            page.get_by_role("combobox", name="Repository", exact=True).select_option(mirror)
            page.get_by_label("Branch, tag or commit").fill("refs/heads/main")
            page.get_by_label("Repository folder (blank for root)").fill("collection/sample")
            click("Save selection changes")
            page.get_by_text("Selection updated", exact=True).wait_for()
            staged = dict(selection, name="Draft / docs", repository=mirror, ref="refs/heads/main")
            assert staged in api("wikis/demo/git/selections")["items"]
            stale = dict(staged, folder="docs", ref="refs/tags/release")
            rejects("git/selections", dict(expected=stale, name="Obsolete", selection=staged), 409, "PUT")
            rejects("git/selections", dict(expected=stale, confirmation=stale["name"]), 409, "DELETE")
            rejects("git/selections", dict(expected=staged, name="Tagged skills", selection=staged), 409, "PUT")
            rejects("git/selections", dict(expected=staged, confirmation="different"), 400, "DELETE")
            rejects("git/selections", dict(expected=staged, name=staged["name"], selection=dict(staged, repository=repo + "/other")), 403, "PUT")
            click("Delete selection")
            click("Cancel")
            assert staged in api("wikis/demo/git/selections")["items"]
            click("Delete selection")
            click("Confirm")
            page.get_by_text("Selection deleted", exact=True).wait_for()
            assert api("wikis/demo/git/selections")["items"] == [tagged_saved]
            assert (root / "team/engineering/tagged-sample/example.py.md").exists()
            # Continue the import with the original content folder.
            page.get_by_role("combobox", name="Repository", exact=True).select_option(repo)
            page.get_by_label("Branch, tag or commit").fill("refs/tags/release")
            page.get_by_label("Repository folder (blank for root)").fill("docs")
            click("Prepare revision")
            page.get_by_text("intro.md", exact=False).first.wait_for()
            sources = api("wikis/demo/sources")["items"]
            saved = next(s for s in sources if s["id"] == "tagged-content")
            assert set(saved["files"]) == {"intro.md"} and saved["git"]["folder"] == "docs" and saved["git"]["commit"] == tagged
            docs = {"repository": repo, "ref": "refs/tags/release", "folder": "docs"}
            assert api("wikis/demo/git/updates", dict(docs, sourceId="tagged-content"))["previous"] is None
            # A pre-tracking staged revision retains hashes but has no Git-tree sidecar.
            (home / "state" / "sources" / "uploads" / saved["revision"] / "git-tree.json").unlink()
            click("Preview changes")
            click("4. Import into wiki")
            page.get_by_role("button", name="Open tagged-content/intro.md").wait_for(timeout=90000)
            click("Automate this import")
            page.locator(".import-automation select").first.select_option(index=1)
            content_command = page.get_by_label("Import command", exact=True).input_value()
            assert "Tagged document" in (root / "tagged-content" / "intro.md").read_text()
            assert api("wikis/demo/git/updates", docs)["previous"] == tagged
            assert not api("wikis/demo/git/updates", docs)["files"]
            receipt = next(p for p in (root / ".mini-a-wiki-git/imports").glob("*.json")
                           if any(f["path"] == "intro.md" for f in json.loads(p.read_bytes())["files"]))
            original = receipt.read_bytes()
            receipt.unlink()
            assert api("wikis/demo/git/updates", dict(docs, sourceId="tagged-content")) == {
                "previous": tagged, "commit": tagged, "skills": [], "files": []}
            receipt.write_bytes(original)

            api("wikis/demo/git/selections", dict(name="Docs", selection=docs))
            api("wikis/demo/git/selections", dict(name="Bad ref", selection=dict(docs, ref="missing-ref")))
            # Check all with a mix of existing, new and unavailable refs.
            click("Source library")
            click("Check all for updates")
            page.get_by_text("3 checked · 0 changed · 1 failed", exact=True).wait_for()
            page.get_by_text("Docs · Up to date · 0 files", exact=True).wait_for()
            # Move the tag, including one changed skill resource, and verify both interfaces' receipts.
            (skills / "SKILL.md").write_text("---\nname: tagged-sample\n---\nRead @example.py")
            (skills / "example.py").write_text("print('new example')")
            (checkout / "docs" / "new.md").write_text("# Added")
            commit("add", ".")
            commit("commit", "-qm", "Update documents and supporting example")
            commit("tag", "-f", "release")
            assert api("wikis/demo/git/updates", docs)["files"] == [
                {"path": "intro.md", "status": "modified"}, {"path": "new.md", "status": "added"}]
            subprocess.run(["oaf", "-f", "tests/wikiGitManager.js"], cwd=base,
                           env=dict(env, GIT_IMPORT_WIKI=str(root), GIT_IMPORT_REVIEW="true"), check=True, timeout=60)
            click("Source library")
            click("Check all for updates")
            page.get_by_text("3 checked · 1 changed · 1 failed", exact=True).wait_for()
            page.get_by_text("Tagged skills · First import", exact=False).first.wait_for()
            click("Docs · Changed · 2 files")
            click("Review Docs")
            page.get_by_text("modified · intro.md", exact=True).wait_for()
            page.get_by_text("added · new.md", exact=True).wait_for()
            # Checking from the library preserves the original source ID and destination.
            click("Prepare revision")
            click("Preview changes")
            click("4. Import into wiki")
            page.get_by_role("button", name="Open tagged-content/new.md").wait_for(timeout=90000)
            assert "Current document" in (root / "tagged-content/intro.md").read_text()
            assert not api("wikis/demo/git/updates", docs)["files"]
            manager_report = api("wikis/manager/skills/gitUpdates", {"git": dict(selection, ref="refs/heads/main")})
            assert {s["name"]: s["status"] for s in manager_report["skills"]} == {"branch-sample": "removed", "tagged-sample": "added"}

            click("Skills")
            click("Import skills")
            page.get_by_role("combobox", name="Source", exact=True).select_option(label="Git repository")
            click("Check all for updates")
            page.get_by_text("3 checked · 1 changed · 1 failed", exact=True).wait_for()
            click("Tagged skills · Changed · 1 file · 1 skill")
            page.get_by_text("modified · tagged-sample", exact=True).wait_for()
            page.get_by_text("modified · example.py", exact=True).wait_for()
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            click("Review Tagged skills")
            assert page.get_by_label("Saved selections").input_value() == "Tagged skills"
            assert page.get_by_label("Wiki destination folder").input_value() == "team/engineering"
            click("Preview import")
            page.get_by_label("Action for tagged-sample").select_option(label="Replace")
            click("Import selected")
            click("Confirm")
            page.get_by_role("button", name="tagged-sample", exact=True).wait_for()
            assert "new example" in (root / "team/engineering/tagged-sample/example.py.md").read_text()
            assert api("wikis/demo/skills/gitUpdates", {"git": selection})["files"] == []

            alias = dict(selection, ref="release")
            assert api("wikis/demo/skills/gitUpdates", {"git": alias})["previous"] is None
            matching = api("wikis/demo/skills/importPreview", {"git": alias})
            assert matching["items"][0]["status"] == "identical"
            applied = api("wikis/demo/skills/importApply", dict(git=alias, revision=matching["revision"], choices=["skip"]))
            assert applied["ok"] and not applied["written"]
            assert not api("wikis/demo/skills/gitUpdates", {"git": alias})["files"]

            # Skipped skills stay pending when a different skill from the batch is applied.
            batch = dict(selection, folder="collection")
            for name in ["one", "two"]:
                child = checkout / "collection" / name
                child.mkdir()
                (child / "SKILL.md").write_text("---\nname: " + name + "\n---\nDo work")
            commit("add", "collection")
            commit("commit", "-qm", "Add two skills")
            commit("tag", "-f", "release")
            plan = api("wikis/demo/skills/importPreview", {"git": batch})
            choices = ["add" if item["name"] == "one" else "skip" for item in plan["items"]]
            api("wikis/demo/skills/importApply", dict(git=batch, revision=plan["revision"], choices=choices))
            report = api("wikis/demo/skills/gitUpdates", {"git": batch})
            assert report["skills"] == [{"name": "two", "status": "added"}]
            assert report["files"] == [{"path": "two/SKILL.md", "status": "added"}]

            # Commands copied against the original tag must follow it without reusing an old revision.
            (skills / "example.py").write_text("print('scheduled example')")
            (checkout / "docs" / "intro.md").write_text("# Scheduled document")
            commit("commit", "-qam", "Scheduled refresh")
            commit("tag", "-f", "release")
            for command in [skill_command, content_command]:
                assert token not in command and "settings=" in command and "/utils/wikiOps.yaml" in command
                local_env = env.copy()
                local_env.pop("STUDIO_TOKEN")
                local_env.pop("STUDIO_GIT_REPOSITORIES")
                result = subprocess.run(shlex.split(command), cwd=home, env=local_env, text=True, capture_output=True, timeout=120)
                assert result.returncode == 0, result.stdout + result.stderr
            assert "scheduled example" in (root / "team/engineering/tagged-sample/example.py.md").read_text()
            assert "Scheduled document" in (root / "tagged-content/intro.md").read_text()
            assert not api("wikis/demo/git/updates", docs)["files"]
            assert not api("wikis/demo/skills/gitUpdates", {"git": selection})["files"]

            # A removed folder is an upstream removal, never an instruction to delete wiki pages.
            commit("rm", "-rq", "collection", "docs")
            commit("commit", "-qm", "Remove folders")
            commit("tag", "-f", "release")
            removed = api("wikis/demo/skills/gitUpdates", {"git": selection})
            assert removed["skills"] == [{"name": "tagged-sample", "status": "removed"}]
            assert {f["path"] for f in removed["files"]} == {"example.py", "SKILL.md"}
            assert api("wikis/demo/git/updates", docs)["files"] == [{"path": "intro.md", "status": "removed"}, {"path": "new.md", "status": "removed"}]
            assert (root / "team/engineering/tagged-sample/skill.md").is_file()
            assert not errors, errors
            browser.close()
            print("PASS Git and checkout imports, shared selections, update reviews, re-imports, skipped skills and legacy baselines")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=30)
