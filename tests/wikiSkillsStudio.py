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
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith("OAF_")}
    env["STUDIO_TOKEN"] = token
    if os.getenv("SKILLS_LIVE"):
        env["OAF_MODEL"] = os.environ["OAF_MODEL"]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"
    log = home / "log"
    proc = subprocess.Popen(["ojob", str(base / "mini-a-wiki-studio.yaml"), "openbrowser=false",
                             "onport=" + url.split(":")[-1], "studiohome=" + str(home / "state"),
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
            page.get_by_role("combobox", name="Source", exact=True).select_option(label="Installed skills")
            page.get_by_label("mini-a-files · directory 1").check()
            click("Preview import")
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
            # Reopen the download as a browser upload. Both skills should be skipped.
            click("Import skills")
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
            assert not errors, errors
            browser.close()
            print("PASS Studio skills browser checks")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=30)
