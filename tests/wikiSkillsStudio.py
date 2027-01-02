"""Exercise the actual Studio, wiki files and Chrome against disposable data."""
import json
import zipfile
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import tempfile
import time
import urllib.parse
import urllib.request
import uuid
from playwright.sync_api import expect, sync_playwright

base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="skill-studio-", dir="/private/tmp") as tmp:
    home = Path(tmp)
    root = home / "wikis" / "demo"
    root.mkdir(parents=True)
    inputs = home / "inputs"
    template = inputs / "collection/nightly-review/SKILL.md"
    template.parent.mkdir(parents=True)
    template.write_text("---\nname: nightly-review\ndescription: Check changes\n---\n# Procedure\nFirst version\n")
    lesson = inputs / "lesson.md"
    lesson.write_text("# Lesson\n\nFirst draft\n")
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith("OAF_")}
    env["STUDIO_TOKEN"] = token
    repo = "https://git.example.test/team/skills.git"
    env["STUDIO_GIT_REPOSITORIES"] = "[]"
    if os.getenv("SKILLS_LIVE"):
        env["OAF_MODEL"] = os.environ["OAF_MODEL"]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"
    log = home / "log"
    proc = subprocess.Popen(["ojob", str(base / "mini-a-wiki-studio.yaml"), "openbrowser=false",
                             "onport=" + url.split(":")[-1], "studiohome=" + str(home / "state"),
                             "studiosourcedirs=" + json.dumps([dict(id="inputs", path=str(inputs))]),
                             "studiogitrepositories=" + json.dumps([repo]),
                             "wikilocalskillroots=" + json.dumps([str(base / "skills")]),
                             "studioallowroots=" + json.dumps([str(root.parent)])],
                            env=env, cwd=home, stdout=log.open("w"), stderr=subprocess.STDOUT, start_new_session=True)

    def api(path, body=None, method=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url + "/api/v1/" + path, data=data, method=method,
                                     headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(req, timeout=50))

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
        if os.getenv("SKILLS_LIVE"):
            # Only synthetic content. Verify process reuse and the stop-before-mode-change guard.
            (root / "demo.md").write_text("---\ntype: skill\nname: demo\n---\n# Procedure\nHello")
            route = "wikis/demo/test"
            request = dict(advanced=False, mode="auto")
            try:
                first = api(route, request)
                assert first["mode"] == "both" and first == api(route, request)
                assert api(route)["items"][0]["mode"] == "both"
                try:
                    api(route, dict(advanced=False, mode="skills"))
                    raise AssertionError("Reused server with wrong tools")
                except urllib.error.HTTPError as error:
                    assert error.code == 409
            finally:
                api(route, dict(advanced=False), "DELETE")
            assert not api(route)["items"]
            with socket.socket() as probe:
                probe.settimeout(2)
                assert probe.connect_ex(("127.0.0.1", urllib.parse.urlsplit(first["url"]).port)) != 0, "Web child still listening"
            print("PASS Studio model-backed test server lifecycle")
            raise SystemExit(0)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page()
            page.set_default_timeout(30000)
            errors = []
            page.on("pageerror", lambda error: (print(error), errors.append(str(error))))
            page.on("response", lambda r: print(r.status, r.url.split("?")[0]) if r.status >= 400 else None)
            page.goto(url + "/#token=" + token)

            def click(label):
                page.get_by_role("button", name=label, exact=True).click()

            click("Demo · Editable")
            click("Skills")
            click("Create first skill")
            page.get_by_label("Skill name", exact=True).fill("review")
            page.get_by_label("Description", exact=True).fill("Check a patch")
            page.get_by_label("Instructions (Markdown)").fill("# Procedure\nReview {{args}}")
            click("Preview changes")
            click("Save skill")
            click("review")
            click("Edit")
            page.get_by_label("Description", exact=True).fill("Check a change")
            click("Preview changes")
            click("Save skill")
            page.get_by_text("Check a change", exact=True).wait_for()
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                if os.getenv("SKILLS_CAPTURE"):
                    page.screenshot(path=os.environ["SKILLS_CAPTURE"] + "/" + theme + ".png")
            assert api("wikis/demo/skills/summary")["count"] == 1
            click("Domain guides")
            page.get_by_label("Domain identifier").fill("changes")
            page.get_by_label("Skill paths").fill("skills/review/skill.md")
            click("Generate preview")
            page.get_by_label("Reviewed terms").fill("changes,review")
            page.get_by_label("Reviewer", exact=True).fill("Test reviewer")
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                if os.getenv("SKILLS_CAPTURE"):
                    page.evaluate("window.scrollTo(0,0)")
                    page.wait_for_timeout(4500)
                    page.screenshot(path=os.environ["SKILLS_CAPTURE"] + "/guide-" + theme + ".png", full_page=True)
            click("Approve guide")
            click("Confirm")
            page.get_by_role("button", name="changes · approved", exact=True).wait_for()
            click("Back to skills")
            click("Import skills")
            expect(page.get_by_label("Skill layout")).to_have_value("Preserve source hierarchy")
            page.get_by_role("combobox", name="Source", exact=True).select_option(label="Installed skills")
            page.get_by_label("mini-a-files · directory 1").check()
            click("Preview import")
            click("Automate this import")
            installed_command = page.get_by_label("Import command", exact=True).input_value()
            preview_env = env.copy()
            preview_env.pop("STUDIO_TOKEN")
            preview_run = subprocess.run(["/bin/sh", "-c", installed_command], cwd=home, env=preview_env,
                                         capture_output=True, text=True, timeout=60)
            assert preview_run.returncode == 0 and "mini-a-files new" in preview_run.stdout, preview_run.stderr
            click("Import selected")
            click("Confirm")
            page.get_by_role("button", name="mini-a-files", exact=True).wait_for()
            click("Select all matching")
            page.get_by_text("2 selected", exact=True).wait_for()
            with page.expect_download() as downloaded:
                click("Export selected")
            with zipfile.ZipFile(downloaded.value.path()) as archive:
                assert "review/SKILL.md" in archive.namelist()
                assert "mini-a-files/references/names.md" in archive.namelist()
            # Keep the selection through cancellation, then move both skills with their resources.
            selection = dict(repository=repo, ref="refs/heads/main", folder="engineering")
            api("wikis/demo/git/selections", dict(name="Engineering", selection=selection))
            click("Move selected")
            destination = page.get_by_label("Destination folder", exact=True)
            destination.fill("teams/dev")
            click("Update saved Git destinations")
            page.get_by_label("Engineering · skills", exact=True).check()
            click("Preview move")
            click("Apply move")
            click("Cancel")
            assert (root / "skills/review/skill.md").is_file() and not (root / "teams").exists()
            assert "destination" not in api("wikis/demo/git/selections")["items"][0]
            destination.fill("teams/engineering")
            expect(page.get_by_role("button", name="Apply move")).to_have_count(0)
            click("Preview move")
            page.get_by_role("button", name="Apply move").wait_for()
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                if os.getenv("SKILLS_CAPTURE"):
                    page.screenshot(path=os.environ["SKILLS_CAPTURE"] + "/move-" + theme + ".png", full_page=True)
            click("Apply move")
            click("Confirm")
            expect(page.get_by_role("combobox", name="Skill folder", exact=True)).to_have_value("teams/engineering", timeout=30000)
            assert api("wikis/demo/git/selections")["items"][0]["destination"] == "teams/engineering"
            assert not (root / "skills/review").exists()
            assert not (root / "skills/mini-a-files").exists()
            assert (root / "teams/engineering/review/skill.md").is_file()
            assert (root / "teams/engineering/mini-a-files/references/names.md").is_file()
            # Reopen the download as a browser upload. Both skills should be skipped.
            click("Import skills")
            expect(page.get_by_label("Skill layout")).to_have_value("Preserve source hierarchy")
            page.get_by_label("Browser upload").set_input_files({
                "name": "review.zip", "mimeType": "application/zip", "buffer": downloaded.value.path().read_bytes()
            })
            click("Preview import")
            page.get_by_text("review · identical", exact=True).wait_for()
            page.get_by_text("mini-a-files · identical", exact=True).wait_for()
            expect(page.get_by_role("button", name="Import selected")).to_have_count(0)
            click("Back to skills")
            click("Try a task")
            page.get_by_label("Task or keywords").fill("Check a change")
            click("Find skills")
            click("1. review")
            page.get_by_label("Sample arguments").fill("example")
            click("Render preview")
            page.get_by_text("Review example", exact=False).wait_for()
            click("Overview")
            click("Test this wiki")
            page.get_by_text("Wiki + Skills", exact=False).filter(visible=True).first.wait_for()
            click("Build web command")
            preview = page.get_by_label("Command preview")
            expect(preview).to_have_value(re.compile(".*useskillswiki=true.*"), timeout=30000)
            assert "utilsallow=wiki,skillwiki" in preview.input_value()
            page.get_by_role("dialog").get_by_role("combobox", name="Test mode").select_option(label="Skills only")
            assert "skillwikiroot=" in preview.input_value() and "usewiki=false" in preview.input_value()
            click("Close")
            # Explorer uses the Pages worker for both direct renames and marked moves.
            page.set_viewport_size({"width": 1280, "height": 850})
            click("Pages")

            def open_folder(path):
                page.locator(f'[role="treeitem"][data-path="{path}"] > .tree-label > span').last.click()

            open_folder("teams")
            open_folder("teams/engineering")
            open_folder("teams/engineering/mini-a-files")
            click("Move/rename folder")
            page.get_by_role("dialog").get_by_role("textbox").fill("teams/tools/files")
            click("Continue")
            dialog = page.get_by_role("dialog", name="Move skill folders")
            dialog.get_by_text("Empty folders to remove", exact=True).wait_for()
            click("Update saved Git destinations")
            dialog.get_by_label("Engineering · teams/engineering", exact=True).check()
            click("Preview move")
            dialog.get_by_text("Engineering · teams/engineering → teams/tools", exact=True).wait_for()
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert dialog.evaluate("box => box.scrollWidth <= box.clientWidth")
                if os.getenv("SKILLS_CAPTURE"):
                    page.screenshot(path=os.environ["SKILLS_CAPTURE"] + "/pages-move-" + theme + ".png")
            page.set_viewport_size({"width": 1280, "height": 850})
            click("Apply move")
            page.get_by_label("Select teams/tools/files", exact=True).wait_for(timeout=90000)
            assert not (root / "teams/engineering/mini-a-files").exists()
            assert "teams/tools/files/references/names.md" in (root / "teams/tools/files/skill.md").read_text()
            assert api("wikis/demo/git/selections")["items"][0]["destination"] == "teams/tools"

            page.get_by_label("Select teams/tools/files", exact=True).check()
            page.get_by_label("Select teams/engineering/review", exact=True).check()
            click("Move to…")
            page.get_by_role("dialog").get_by_role("button", name="teams", exact=True).click()
            click("Move here")
            dialog.get_by_text("2 skills · 1 supporting file", exact=True).wait_for()
            click("Apply move")
            page.get_by_label("Select teams/files", exact=True).wait_for(timeout=90000)
            assert (root / "teams/review/skill.md").exists()
            assert not (root / "teams/tools/files").exists()
            assert "teams/files/references/names.md" in (root / "teams/files/skill.md").read_text()
            assert api("wikis/demo/git/selections")["items"][0]["destination"] == "teams/tools"
            open_folder("teams/files")
            click("Delete folder")
            warning = page.get_by_role("dialog")
            expect(warning).to_contain_text("This deletes 1 skill and 1 supporting file")
            warning.get_by_role("button", name="Cancel").click()
            assert (root / "teams/files/references/names.md").is_file()

            # The Pages worker must redirect only checked descendants of a renamed collection.
            for name, destination in [("Keep", "teams"), ("Similar", "teams-old")]:
                api("wikis/demo/git/selections", dict(name=name, selection=dict(selection, destination=destination)))
            open_folder("teams")
            click("Move/rename folder")
            page.get_by_role("dialog").get_by_role("textbox").fill("staff")
            click("Continue")
            dialog.get_by_text("Skills in this move", exact=True).wait_for()
            click("Update saved Git destinations")
            dialog.get_by_label("Engineering · teams/tools", exact=True).check()
            expect(dialog.get_by_label("Keep · teams", exact=True)).not_to_be_checked()
            expect(dialog.get_by_label("Similar · teams-old", exact=True)).to_have_count(0)
            expect(dialog.get_by_role("button", name="Apply move")).to_be_disabled()
            click("Preview move")
            change = dialog.get_by_text("Engineering · teams/tools → staff/tools", exact=True)
            change.wait_for()
            assert api("wikis/demo/git/selections")["items"][0]["destination"] == "teams/tools"
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                change.scroll_into_view_if_needed()
                assert dialog.evaluate("box => box.scrollWidth <= box.clientWidth")
                if os.getenv("SKILLS_CAPTURE"):
                    page.screenshot(path=os.environ["SKILLS_CAPTURE"] + "/parent-" + theme + ".png")
            page.set_viewport_size({"width": 1280, "height": 850})
            click("Apply move")
            page.get_by_label("Select staff", exact=True).wait_for(timeout=90000)
            assert not (root / "teams").exists()
            assert "staff/files/references/names.md" in (root / "staff/files/skill.md").read_text()
            names = api("wikis/demo/git/selections")["items"]
            assert {item["name"]: item["destination"] for item in names} == {
                "Engineering": "staff/tools", "Keep": "teams", "Similar": "teams-old"
            }
            print("PASS Studio parent rename and selective Git updates")

            # Run the actual copied commands using disposable sources and the registered wiki.
            offline = dict(env, HOME=str(home))
            offline.pop("STUDIO_TOKEN")

            def copied(expect_success=True, value=None):
                value = value or page.get_by_label("Import command", exact=True).input_value()
                assert "/utils/wikiOps.yaml" in value and "studiohome=" in value and "studio=" not in value
                assert url not in value and "STUDIO_TOKEN" not in value
                assert token not in value and "\n" not in value and "%" not in value
                line = value.removeprefix("0 3 * * * ")
                result = subprocess.run(["/bin/sh", "-c", line], cwd=home, env=offline, text=True,
                                        capture_output=True, timeout=120)
                assert (result.returncode == 0) == expect_success, (result.returncode, result.stdout, result.stderr)
                return result.stdout + result.stderr

            def automation():
                toggle = page.get_by_role("button", name="Automate this import")
                expect(toggle).to_have_attribute("aria-expanded", "false")
                toggle.click()
                return page.locator(".import-automation select").first

            click("Skills")
            click("Import skills")
            page.get_by_role("combobox", name="Source", exact=True).select_option(label="Local directory / checkout")
            page.get_by_label("Skill subfolder").fill("collection")
            page.get_by_label("Wiki destination folder").fill("nightly")
            click("Preview import")
            kind = automation()
            target = root / "nightly/nightly-review/skill.md"
            assert "nightly-review new" in copied() and not target.exists()
            page.get_by_label("Use a separate JSON settings file").check()
            with page.expect_download() as downloaded:
                click("Download settings")
            downloaded.value.save_as(home / downloaded.value.suggested_filename)
            assert token not in (home / downloaded.value.suggested_filename).read_text()
            kind.select_option(index=2)
            assert page.get_by_label("Import command", exact=True).input_value().startswith("0 3 * * * ")
            assert "Written 1" in copied() and "First version" in target.read_text()
            page.get_by_label("Use a separate JSON settings file").uncheck()
            assert "identical" in copied()
            template.write_text(template.read_text().replace("First version", "Second version"))
            assert "replace=true" in copied(False) and "First version" in target.read_text()
            page.get_by_label("Allow replacing changed skills").check()
            skill_update = page.get_by_label("Import command", exact=True).input_value()
            assert "Written 1" in copied() and "Second version" in target.read_text()
            page.get_by_label("Action for nightly-review").select_option(label="Skip")
            expect(page.get_by_label("Import command", exact=True)).to_be_hidden()
            click("Import")
            click("Add source")
            page.get_by_label("Source method").select_option(label="Local directory / checkout")
            page.get_by_label("Source name", exact=True).fill("Manual")
            click("Prepare source")
            folder = page.get_by_label("Import into folder")
            folder.fill("Team's notes")
            click("Advanced options")
            page.get_by_label("Remove source-owned pages missing from this revision").check()
            click("Preview changes")
            kind = automation()
            consent = page.get_by_label("Allow pruning missing source-owned pages")
            expect(consent).to_be_visible(timeout=60000)
            expect(page.get_by_label("Import command", exact=True)).to_be_hidden()
            consent.check()
            expect(page.get_by_label("Import command", exact=True)).to_be_visible(timeout=60000)
            page.context.grant_permissions(["clipboard-read", "clipboard-write"])
            click("Copy command")
            expect(page.locator(".import-automation [role=status]")).to_have_text("Copied.")
            assert page.evaluate("navigator.clipboard.readText()") == page.get_by_label("Import command", exact=True).input_value()
            # All remaining commands run after the server and its workers are gone.
            os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(timeout=30)
            with socket.socket() as probe:
                assert probe.connect_ex(("127.0.0.1", urllib.parse.urlsplit(url).port)) != 0
            template.write_text(template.read_text().replace("Second version", "Offline revision"))
            assert "Written 1" in copied(value=skill_update) and "Offline revision" in target.read_text()
            target = root / "Team's notes/lesson.md"
            lesson.write_text("# Lesson\n\nFresh from server\n")
            assert "Planned writes" in copied() and not target.exists()
            kind.select_option(index=1)
            assert "Written" in copied() and "Fresh from server" in target.read_text()
            lesson.write_text("# Lesson\n\nNext revision\n")
            kind.select_option(index=2)
            assert "Written" in copied() and "Next revision" in target.read_text()
            lesson.unlink()
            assert "removed 1" in copied() and not target.exists()
            for theme, width in [("light", 1280), ("dark", 390)]:
                page.emulate_media(color_scheme=theme)
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                if os.getenv("SKILLS_CAPTURE"):
                    page.locator(".import-automation").screenshot(path=os.environ["SKILLS_CAPTURE"] + "/automation-" + theme + ".png")
            folder.fill("Different")
            expect(page.get_by_label("Import command", exact=True)).to_be_hidden()
            assert not errors, errors
            browser.close()
            print("PASS Studio skills browser checks")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=30)
