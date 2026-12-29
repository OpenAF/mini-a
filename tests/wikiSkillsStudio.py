"""Exercise the actual Studio, wiki files and Chrome against disposable data."""
import json
import zipfile
import os
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
import uuid
from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="skill-studio-", dir="/private/tmp") as tmp:
    home = Path(tmp)
    root = home / "wikis" / "demo"
    root.mkdir(parents=True)
    token = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith("OAF_")}
    env["STUDIO_TOKEN"] = token
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"
    log = home / "log"
    proc = subprocess.Popen(["ojob", str(base / "mini-a-wiki-studio.yaml"), "openbrowser=false",
                             "onport=" + url.split(":")[-1], "studiohome=" + str(home / "state"),
                             "wikilocalskillroots=" + json.dumps([str(base / "skills")]),
                             "studioallowroots=" + json.dumps([str(root.parent)])],
                            env=env, cwd=home, stdout=log.open("w"), stderr=subprocess.STDOUT, start_new_session=True)

    def api(path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url + "/api/v1/" + path, data=data,
                                     headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(req, timeout=30))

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
            assert not errors, errors
            browser.close()
            print("PASS Studio skills browser checks")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=30)
