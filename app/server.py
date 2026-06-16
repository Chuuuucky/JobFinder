"""
JobFinder backend -- pure Python standard library (no pip installs needed).

Serves the dashboard (web/) and a small JSON API:

  GET  /api/profile   -> candidate profile
  GET  /api/config    -> non-secret config + source status
  POST /api/search    -> fetch + rank top jobs (with pros/cons/chance)

It only *finds and ranks* jobs. It does not apply, store credentials, or
generate cover letters.
"""

import json
import os
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

import matcher
import sources

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(BASE, "web")
DATA_DIR = os.path.join(BASE, "data")

_lock = threading.Lock()


def load_profile():
    with open(os.path.join(DATA_DIR, "profile.json"), "r", encoding="utf-8") as f:
        return json.load(f)


def load_config():
    defaults = {
        "use_live": True,
        "top_n": 20,
        "keywords": [
            "information security", "security engineer", "soc analyst",
            "network engineer", "data analyst", "cloud engineer", "it support",
        ],
        "adzuna_app_id": "",
        "adzuna_app_key": "",
    }
    path = os.path.join(BASE, "config.json")
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                defaults.update(json.load(f))
        except Exception:
            pass
    defaults["adzuna_app_id"] = os.environ.get("ADZUNA_APP_ID", defaults["adzuna_app_id"])
    defaults["adzuna_app_key"] = os.environ.get("ADZUNA_APP_KEY", defaults["adzuna_app_key"])
    return defaults


CONTENT_TYPES = {
    ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".json": "application/json", ".svg": "image/svg+xml", ".ico": "image/x-icon",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "JobFinder/1.0"

    def log_message(self, fmt, *args):  # quieter logs
        pass

    def _send_json(self, obj, code=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", 0) or 0)
        if not length:
            return {}
        try:
            return json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            return {}

    def _serve_static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        fp = os.path.normpath(os.path.join(WEB_DIR, path.lstrip("/")))
        if not fp.startswith(WEB_DIR) or not os.path.isfile(fp):
            self.send_error(404, "Not found")
            return
        ext = os.path.splitext(fp)[1]
        with open(fp, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", CONTENT_TYPES.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path

        if path == "/api/profile":
            return self._send_json(load_profile())

        if path == "/api/config":
            cfg = load_config()
            return self._send_json({
                "use_live": cfg["use_live"],
                "keywords": cfg["keywords"],
                "adzuna_configured": bool(cfg["adzuna_app_id"] and cfg["adzuna_app_key"]),
                "top_n": cfg["top_n"],
            })

        return self._serve_static(path)

    def do_POST(self):
        path = urlparse(self.path).path
        payload = self._read_json()

        if path == "/api/search":
            with _lock:
                profile = load_profile()
                cfg = load_config()
                if payload.get("keywords"):
                    cfg["keywords"] = payload["keywords"]
                if "use_live" in payload:
                    cfg["use_live"] = bool(payload["use_live"])
                jobs, meta = sources.gather_jobs(profile, cfg)
                ranked = matcher.rank_jobs(profile, jobs, top_n=cfg.get("top_n", 20))
                return self._send_json({"jobs": ranked, "meta": meta})

        return self._send_json({"error": "unknown route"}, 404)


def serve(host="127.0.0.1", port=8000, open_browser=True):
    httpd = ThreadingHTTPServer((host, port), Handler)
    url = f"http://{host}:{port}/"
    print(f"\n  JobFinder dashboard running at:  {url}")
    print("  Press Ctrl+C to stop.\n")
    if open_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
        httpd.server_close()
