#!/usr/bin/env python3
"""Local server for Tide Cycle Explorer (Python 3.8+, standard library only).

Serves the static app and relays CDEC requests (CDEC sends no CORS headers, so the
browser cannot read it directly). Equivalent to `node server.mjs`.

    python serve.py              # http://127.0.0.1:8080/
    python serve.py --port 9000
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.abspath(__file__))
CDEC = "https://cdec.water.ca.gov/dynamicapp/req/"
ALLOWED = {"CSVDataServlet", "JSONDataServlet"}
CACHE_SECONDS = 60
_cache = {}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".csv": "text/csv",
    }

    def _send(self, status, body, ctype="text/plain; charset=utf-8"):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        parts = urlsplit(self.path)
        if parts.path == "/api/health":
            return self._send(200, json.dumps({"ok": True, "cdecProxy": True}), "application/json")
        if parts.path.startswith("/api/cdec/"):
            name = parts.path[len("/api/cdec/"):]
            if name not in ALLOWED:
                return self._send(404, "Unknown CDEC endpoint")
            target = CDEC + name + ("?" + parts.query if parts.query else "")
            hit = _cache.get(target)
            if hit and time.time() - hit[0] < CACHE_SECONDS:
                return self._send(200, hit[1])
            try:
                req = urllib.request.Request(target, headers={"User-Agent": "tide-cycle-explorer/1.0 (local)"})
                with urllib.request.urlopen(req, timeout=90) as r:
                    body = r.read()
                _cache[target] = (time.time(), body)
                if len(_cache) > 300:
                    _cache.pop(next(iter(_cache)))
                return self._send(200, body)
            except urllib.error.HTTPError as e:
                return self._send(e.code, f"CDEC returned HTTP {e.code}")
            except Exception as e:  # network errors, timeouts
                return self._send(502, f"CDEC request failed: {e}")
        if any(p.startswith(".") for p in parts.path.split("/") if p):
            return self._send(404, "Not found")
        return super().do_GET()

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8080)))
    ap.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    args = ap.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), partial(Handler, directory=ROOT))
    shown = "localhost" if args.host == "0.0.0.0" else args.host
    print(f"Tide Cycle Explorer: http://{shown}:{args.port}/  (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
