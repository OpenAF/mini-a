"""Context limit warning in Studio. Pass model (default) or usage. Requires Playwright (NODE_PATH) and local Chrome."""
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer
from wikiDiscoveryFocus import HOME, Provider

MODE = sys.argv[1] if len(sys.argv) > 1 else "model"
EXPECTED = dict(model=("longer than the model's own context window", "larger context window"),
                usage=("9,000 input tokens for one request", "above 9,000"))[MODE]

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

async function check() {
  var browser = await chromium.launch({ channel: "chrome" })
  try {
    var page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    var errors = []
    page.setDefaultTimeout(15000)
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(process.env.STUDIO_URL + "#token=" + process.env.STUDIO_TOKEN)
    var button = name => page.getByRole("button", { name: name, exact: true })
    await page.getByRole("button", { name: /Fixture ·/ }).click()
    await button("Discovery").click()
    await button("New run").click()
    await button("Preview sources").click()
    await button("Start discovery").click()
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click()
    var box = page.locator(".discovery-warning")
    await box.getByText("Run stopped at the context limit").waitFor({ timeout: 40000 })
    await box.getByText(process.env.CONTEXT_MESSAGE).waitFor()
    await box.getByText(process.env.CONTEXT_STEP).waitFor()
    for (var scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width: scheme === "dark" ? 390 : 1280, height: 900 })
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(scheme + " overflow")
      if (process.env.DISCOVERY_SHOTS) await page.screenshot({ path: process.env.DISCOVERY_SHOTS + "/context-" + scheme + ".png", fullPage: true })
    }
    await button("Open Configure").click()
    await page.locator(".discovery-editor[data-open=true]").waitFor()
    await button("Activity").click()
    await page.getByText("Context limit reached. Open the run for the next steps.").first().waitFor()
    if (errors.length) throw new Error(errors.join("; "))
    console.log("BROWSER PASS")
  } finally {
    await browser.close()
  }
}
check().catch(function(error) {
  console.error(error)
  process.exit(1)
})
"""


class Limited(Provider):
    """Refuse the prompt like a small model, or report more input than allowed."""

    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        if MODE == "model":
            status = 400
            reply = dict(error=dict(code="context_length_exceeded", type="invalid_request_error",
                                    message="This model's maximum context length is 2048 tokens."))
        else:
            status = 200
            message = dict(role="assistant", content=json.dumps(dict(claims=[], gap="none")))
            reply = dict(model="m", choices=[dict(index=0, finish_reason="stop", message=message)],
                         usage=dict(prompt_tokens=9000, completion_tokens=50, total_tokens=9050))
        data = json.dumps(reply).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def exercise():
    repo = HOME.parent
    with tempfile.TemporaryDirectory(dir="/private/tmp") as folder, ThreadingHTTPServer(("127.0.0.1", 0), Limited) as server:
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
                   STUDIO_TOKEN=os.urandom(24).hex(), STUDIO_URL=url,
                   CONTEXT_MESSAGE=EXPECTED[0], CONTEXT_STEP=EXPECTED[1])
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
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(timeout=10)
            server.shutdown()
    print("Context limit warning and guide PASS: " + MODE)


if __name__ == "__main__":
    exercise()
