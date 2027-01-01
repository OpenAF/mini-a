"""Plan, assess and run a focused Discovery in a real browser. Requires Playwright (NODE_PATH) and local Chrome."""
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer
from wikiDiscoveryFocus import HOME, Provider

SEED = """
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var runner = new MiniAWikiOps({ wikiroot: getEnv("ROOT"), wikiaccess: "rw" })
var cfg = runner.targetConfig()
var catalog = MiniADiscoveryProfile.manage(cfg, { action: "catalog" })
var active = MiniADiscoveryProfile.manage(cfg, { action: "get" })
var p = active.profile
p.calls = 12
p.sources[0].wiki.semantic = true
p.exploration = { inputTokens: 8192, outputTokens: 2048, recipient: catalog.models.find(m => m.role === "main").recipient }
MiniADiscoveryProfile.manage(cfg, { action: "save", profile: p, revision: active.revision, confirm: true })
runner.execute(runner.spec("wiki.reindex"), { confirm: true })
print("SEEDED")
"""

BROWSER = r"""
var chromium = require("playwright").chromium
var shots = process.env.DISCOVERY_SHOTS

async function capture(page, name) {
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(name + " overflow")
  if (shots) await page.screenshot({ path: shots + "/" + name + ".png", fullPage: true })
}

async function exercise(browser, scheme, width) {
  var context = await browser.newContext({ colorScheme: scheme, viewport: { width: width, height: 900 } })
  var page = await context.newPage()
  try {
    await steps(page, scheme, width)
  } catch (error) {
    if (shots) await page.screenshot({ path: shots + "/failed.png", fullPage: true })
    throw error
  }
  await context.close()
}

async function steps(page, scheme, width) {
  var errors = []
  page.setDefaultTimeout(10000)
  page.on("pageerror", error => errors.push(error.message))
  await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
  var button = name => page.getByRole("button", { name: name, exact: true })
  await page.getByRole("button", { name: /Fixture ·/ }).click()
  await button("Discovery").click()
  await button("New run").click()
  var toggle = page.locator(".discovery-focus .disclosure-toggle")
  await toggle.waitFor()
  await toggle.click()
  await button("Plan now").click()
  await page.getByText("Enter a goal first.").waitFor()
  await page.getByLabel(/^Goal \(/).fill("Which squad runs each service")
  await button("Plan now").click()
  await page.getByText(/Review the relations before starting/).waitFor()
  var relations = page.getByLabel("Relations (one per line)")
  if (await relations.inputValue() !== "service ownedBy team") throw new Error(await relations.inputValue())
  await relations.fill("broken")
  await button("Assess starting point").click()
  await page.getByText(/Write each relation as/).waitFor()
  await relations.fill("person reportsTo person")
  await button("Assess starting point").click()
  await page.getByText(/^Need \d+\/100$/).waitFor()
  await page.getByText(/^Goal relations already stated · 1 of 1$/).waitFor()
  await capture(page, scheme + "-" + width + "-assess")
  await button("Preview sources").click()
  await page.getByText("Looks for person reportsTo person").waitFor()
  if (scheme === "light") {
    await button("Start discovery").click()
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
    await page.getByText("Search plan and starting point").waitFor({ timeout: 40000 })
    await page.getByText("Search plan and starting point").click()
    await page.getByText(/person reportsTo person · \d+ links/).waitFor()
    await page.getByText("Paths explored and findings checked").click()
    await page.getByText(/^\d+ paths? explored · \d+ findings? checked · \d+ findings? set aside or corrected$/).waitFor()
    await capture(page, scheme + "-" + width + "-run")
    for (var look of [["dark", 390], ["light", 1280]]) {
      await page.emulateMedia({ colorScheme: look[0] })
      await page.setViewportSize({ width: look[1], height: 900 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(look[0] + " overflow")
      await capture(page, look.join("-") + "-paths")
    }
    await button("Ontology").click()
    if (await button("Show page topics").count() === 0) await button("Show page topics").waitFor({ timeout: 15000 })
    await capture(page, scheme + "-" + width + "-ontology")
    if (await page.getByRole("treeitem", { name: "Bruno Costa" }).count() > 1) throw new Error("One person is listed twice")
    await button("Show page topics").click()
    await button("Hide page topics").waitFor()
  }
  if (errors.length) throw new Error(errors.join("; "))
}

(async function() {
  var browser = await chromium.launch({ channel: "chrome" })
  try {
    await exercise(browser, "light", 1280)
    await exercise(browser, "dark", 390)
    console.log("BROWSER PASS")
  } finally {
    await browser.close()
  }
})().catch(function(error) {
  console.error(error)
  process.exit(1)
})
"""


def exercise():
    repo = HOME.parent
    with tempfile.TemporaryDirectory(dir="/private/tmp") as folder, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        server.calls = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = Path(folder).resolve()
        data = base / "data"
        root = data / "wiki"
        shutil.copytree(HOME / "wiki-discovery-org", root, ignore=shutil.ignore_patterns("*.json"))
        model = dict(type="openai", url=f"http://127.0.0.1:{server.server_port}", model="m", key="fake")
        env = {k: v for k, v in os.environ.items() if not k.endswith("_MODEL")}
        env.pop("MINIA_DISCOVERY_PROFILE", None)
        env.pop("OAF_MINI_A_WIKI_LEXICAL", None)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}/"
        env.update(ROOT=str(root), MINIA_DISCOVERY_DIR=str(base / "operator"), OAF_MODEL=json.dumps(model),
                   STUDIO_TOKEN=os.urandom(24).hex(), STUDIO_URL=url)
        assert "SEEDED" in subprocess.check_output(["oaf", "-c", SEED], text=True, env=env, cwd=repo, timeout=60)
        log = open(base / "studio.log", "w+")
        proc = subprocess.Popen(["ojob", str(repo / "mini-a-wiki-studio.yaml"), f"onport={port}", f"studiohome={base}/studio",
                                 "studioallowroots=" + json.dumps([str(data)]), "openbrowser=false"],
                                cwd=base, env=env, start_new_session=True, stdout=log, stderr=log)
        try:
            for _ in range(150):
                assert proc.poll() is None, Path(log.name).read_text()[-700:]
                try:
                    urllib.request.urlopen(url).close()
                    break
                except OSError:
                    time.sleep(.2)
            request = urllib.request.Request(url + "api/v1/wikis", json.dumps(dict(id="fixture", name="Fixture", root=str(root), access="rw")).encode(),
                                             {"Authorization": "Bearer " + env["STUDIO_TOKEN"], "Content-Type": "application/json"})
            urllib.request.urlopen(request).close()
            check = subprocess.run(["node", "-e", BROWSER], env=env, timeout=110, text=True, capture_output=True)
            assert "BROWSER PASS" in check.stdout, check.stderr[-900:]
            # Planning shares only the goal. The assessment shares nothing.
            assert all(set(prompt) == {"goal"} for system, prompt in server.calls if system.startswith("Plan what"))
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(timeout=10)
            server.shutdown()
    print("Search plan, assessment, focused run and page topics in light, dark and narrow layouts PASS")


if __name__ == "__main__":
    exercise()
