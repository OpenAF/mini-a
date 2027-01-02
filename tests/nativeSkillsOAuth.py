"""Loopback OAuth introspection for authenticated grant and benchmark probes."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import threading
import time
from unittest.mock import patch
from urllib.parse import parse_qs


def bearer(key="first"):
    return {"Authorization": "Bearer " + key}


@contextmanager
def issuer():
    resource = "http://127.0.0.1/mcp"
    exp = int(time.time()) + 3600
    base = dict(active=True, sub="alice", tenant="blue", sid="one", exp=exp, aud=resource, scope="view")
    identities = {
        "first": base.copy(),
        "second": dict(base, sid="two"),
        "tenant": dict(base, tenant="red"),
        "bob": dict(base, sub="bob"),
        "limited": dict(base, scope="search"),
        "anonymous": {k: v for k, v in base.items() if k != "sid"},
    }

    class Introspection(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            form = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
            record = identities.get(form["token"][0], {"active": False})
            data = json.dumps(record).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    with ThreadingHTTPServer(("127.0.0.1", 0), Introspection) as httpd:
        url = f"http://127.0.0.1:{httpd.server_port}"
        cfg = dict(ISSUER=url, RESOURCE=resource, VALIDATION="introspection", DISCOVERY="false",
                   INTROSPECTION_URL=url + "/introspect", ALLOW_LOOPBACK_HTTP="true",
                   CLAIM_ALLOWLIST="tenant,sid", TOOL_SCOPES='{"read":["view"]}',
                   CLIENT_ID="fixture", CLIENT_SECRET_ENV="TEST_SKILLS_SECRET")
        env = {"OJOB_MCP_OAUTH_" + k: v for k, v in cfg.items()}
        worker = threading.Thread(target=httpd.serve_forever, daemon=True)
        worker.start()
        try:
            with patch.dict(os.environ, dict(env, TEST_SKILLS_SECRET="fixture-only")):
                yield identities
        finally:
            httpd.shutdown()
            worker.join()
