#!/usr/bin/env python3
"""
JobFinder — launcher.

Usage:
    python3 run.py                 # start dashboard on http://127.0.0.1:8000
    python3 run.py --port 8080     # custom port
    python3 run.py --no-browser    # don't auto-open the browser
    python3 run.py --offline       # skip live sources, use bundled sample jobs

No third-party packages required — Python 3.8+ only.
"""

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "app"))

import server  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description="JobFinder dashboard")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--offline", action="store_true",
                    help="Use bundled sample jobs instead of live sources")
    args = ap.parse_args()

    if args.offline:
        cfg_path = os.path.join(os.path.dirname(__file__), "config.json")
        try:
            cfg = {}
            if os.path.exists(cfg_path):
                with open(cfg_path) as f:
                    cfg = json.load(f)
            cfg["use_live"] = False
            with open(cfg_path, "w") as f:
                json.dump(cfg, f, indent=2)
        except Exception:
            pass

    server.serve(host=args.host, port=args.port, open_browser=not args.no_browser)


if __name__ == "__main__":
    main()
