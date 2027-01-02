"""Optional real CLI expansion checks. A local model stub records synthetic prompts and rejects inference."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
from threading import Thread

REPO = Path(__file__).resolve().parents[1]
REQUEST = 'use ops/review "São Paulo" --check !`printf literal > executed.txt`'
prompts = []


class Stub(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.headers.get("Content-Encoding") == "zstd":
            raw = subprocess.check_output(["zstd", "-dc"], input=raw)
        try:
            prompts.append(json.dumps(json.loads(raw), ensure_ascii=False))
        except ValueError:
            pass
        self.send_response(400)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"error":{"message":"end of local expansion test","type":"invalid_request_error"}}')


def run(client, url):
    binary = shutil.which(client)
    if not binary:
        print("SKIP", client)
        return
    if client == "opencode" and not os.getenv("OPENCODE_TEST_MODULES"):
        print("SKIP opencode, set OPENCODE_TEST_MODULES to its cached node_modules for offline testing")
        return
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        home = root / "home"
        home.mkdir()
        (home / ".codex").mkdir()
        env = dict(PATH=os.environ["PATH"], HOME=str(home), CODEX_HOME=str(home / ".codex"),
                   XDG_CONFIG_HOME=str(home / ".config"), XDG_DATA_HOME=str(home / ".local/share"),
                   XDG_STATE_HOME=str(home / ".local/state"), XDG_CACHE_HOME=str(home / ".cache"),
                   CLAUDE_CONFIG_DIR=str(home / ".claude"), ANTHROPIC_BASE_URL=url,
                   ANTHROPIC_API_KEY="fixture", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
                   OPENCODE_DISABLE_MODELS_FETCH="true", OPENCODE_DISABLE_AUTOUPDATE="true", OPENCODE_DISABLE_DEFAULT_PLUGINS="true",
                   OPENAI_API_KEY="fixture", NO_PROXY="localhost,127.0.0.1")
        subprocess.run(["git", "init", "-q"], cwd=root, env=env, check=True)
        subprocess.run(["ojob", str(REPO / "utils/vskills.yaml"), "operation=install", "client=" + client,
                        "root=" + str(root), "server=library", "prefix=kb-"], cwd=root, check=True)
        if client == "codex":
            (home / ".codex/config.toml").write_text(
                f'model_provider="fixture"\nmodel="gpt-5.4"\n[projects."{root}"]\ntrust_level="trusted"\n'
                f'[model_providers.fixture]\nname="fixture"\nbase_url="{url}/v1"\nwire_api="responses"\n')
            args = ["exec", "--ephemeral", "-s", "read-only", "$vskills " + REQUEST]
        elif client == "claude":
            args = ["-p", "/vskills " + REQUEST, "--no-session-persistence", "--strict-mcp-config",
                    "--setting-sources", "project"]
        else:
            config = dict(enabled_providers=["fixture"], provider={"fixture": dict(
                npm="@ai-sdk/openai-compatible", name="fixture", options=dict(baseURL=url + "/v1", apiKey="fixture"),
                models={"local": {"name": "local"}})})
            (root / "opencode.json").write_text(json.dumps(config))
            if os.getenv("OPENCODE_TEST_MODULES"):
                for folder in (root / ".opencode", home / ".config/opencode"):
                    folder.mkdir(parents=True, exist_ok=True)
                    shutil.copytree(os.environ["OPENCODE_TEST_MODULES"], folder / "node_modules", symlinks=True)
                    version = json.loads((folder / "node_modules/@opencode-ai/plugin/package.json").read_text())["version"]
                    (folder / "package.json").write_text(json.dumps({"dependencies": {"@opencode-ai/plugin": version}}))
                env["npm_config_offline"] = "true"
            # OpenCode reconstructs quoting for each positional argument containing spaces.
            args = ["run", "--print-logs", "--model", "fixture/local", "--command", "vskills", "--", *shlex.split(REQUEST)]
        # Exercise native plugin validation or local marketplace installation in a separate tree.
        if client != "opencode":
            market = home / "market"
            package = market / "plugins/vskills"
            subprocess.run(["ojob", str(REPO / "utils/vskills.yaml"), "operation=install", "scope=plugin",
                            "client=" + client, "root=" + str(package)], cwd=root, check=True)
            if client == "claude":
                subprocess.run([binary, "plugin", "validate", str(package)], cwd=root, env=env, check=True, timeout=30)
            else:
                manifest = market / ".agents/plugins/marketplace.json"
                manifest.parent.mkdir(parents=True)
                entry = dict(name="vskills", source=dict(source="local", path="./plugins/vskills"),
                             policy=dict(installation="AVAILABLE", authentication="ON_INSTALL"), category="Productivity")
                manifest.write_text(json.dumps(dict(name="fixture", plugins=[entry])))
                for command in (["marketplace", "add", str(market)], ["add", "vskills@fixture"], ["remove", "vskills@fixture"]):
                    subprocess.run([binary, "plugin", *command], cwd=root, env=env, check=True, timeout=30)
        prompts.clear()
        try:
            result = subprocess.run([binary, *args], cwd=root, env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=20)
        except subprocess.TimeoutExpired as error:
            print((error.stderr or b"")[-1100:])
            print(error.stdout)
            raise
        assert not (root / "executed.txt").exists(), "unexpected shell expansion: " + client
        for prompt in prompts:
            if "Use only MCP registration library" in prompt and json.dumps(REQUEST, ensure_ascii=False)[1:-1] in prompt:
                print("PASS", client, REQUEST, "expanded gateway and arguments", flush=True)
                return
        raise AssertionError((client, len(prompts), result.stderr[-1500:], result.stdout[-300:]))


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Stub) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        for name in os.getenv("CLIENTS", "codex,claude,opencode").split(","):
            run(name, "http://127.0.0.1:" + str(server.server_port))
