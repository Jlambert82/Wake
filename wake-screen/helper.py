#!/usr/bin/env python3
"""Wake Screen helper: lets the Wake page change this screen's real brightness.

Runs on the Pi, only reachable from the Pi itself (127.0.0.1:8765), and only answers the
Wake page from your hub. Started by run.sh.

  GET  /brightness            -> {"kind": "backlight" | "ddc" | "none", "value": 0-100}
  POST /brightness {"value"}  -> sets it

- "backlight": screens with a backlight the Pi controls (the official Raspberry Pi touch
  displays, many DSI screens): /sys/class/backlight
- "ddc": HDMI monitors that accept brightness commands over the cable (DDC/CI), via ddcutil
- "none": neither works; the Wake page dims the picture instead
"""
import glob
import json
import os
import shutil
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

PORT = int(os.environ.get("WAKE_HELPER_PORT", "8765"))
HUB = os.environ.get("WAKE_HUB", "https://wake.local").rstrip("/")
HUB_ORIGIN = "{0.scheme}://{0.netloc}".format(urlsplit(HUB))
BACKLIGHT_GLOB = os.environ.get("WAKE_BACKLIGHT_GLOB", "/sys/class/backlight/*")


class Backlight:
    kind = "backlight"

    def __init__(self, path):
        self.path = path
        with open(os.path.join(path, "max_brightness")) as f:
            self.max = max(1, int(f.read().strip()))
        if not os.access(os.path.join(path, "brightness"), os.W_OK):
            raise PermissionError(path)

    def get(self):
        with open(os.path.join(self.path, "brightness")) as f:
            return round(int(f.read().strip()) * 100 / self.max)

    def set(self, value):
        with open(os.path.join(self.path, "brightness"), "w") as f:
            f.write(str(max(1, round(value * self.max / 100))))


class Ddc:
    """ddcutil is slow (about a second a call), so changes are sent one at a time, newest wins."""
    kind = "ddc"

    def __init__(self):
        if not shutil.which("ddcutil"):
            raise FileNotFoundError("ddcutil")
        self.value = self._read()
        self.wanted = None
        self.lock = threading.Condition()
        threading.Thread(target=self._send_loop, daemon=True).start()

    def _read(self):
        out = subprocess.run(["ddcutil", "getvcp", "10", "--brief"], capture_output=True, text=True, timeout=8)
        parts = out.stdout.split()   # "VCP 10 C 50 100"
        if out.returncode != 0 or len(parts) < 5 or parts[0] != "VCP":
            raise OSError("no DDC/CI brightness on this monitor")
        return round(int(parts[3]) * 100 / max(1, int(parts[4])))

    def get(self):
        return self.value

    def set(self, value):
        with self.lock:
            self.value = self.wanted = value
            self.lock.notify()

    def _send_loop(self):
        while True:
            with self.lock:
                while self.wanted is None:
                    self.lock.wait()
                value, self.wanted = self.wanted, None
            subprocess.run(["ddcutil", "setvcp", "10", str(value), "--noverify"], capture_output=True, timeout=8)


def find_backend():
    for path in sorted(glob.glob(BACKLIGHT_GLOB)):
        try:
            return Backlight(path)
        except (OSError, ValueError):
            continue
    try:
        return Ddc()
    except (OSError, subprocess.SubprocessError):
        return None


BACKEND = find_backend()


class Handler(BaseHTTPRequestHandler):
    def _allowed(self):
        return self.headers.get("Origin") == HUB_ORIGIN

    def _headers(self, code, body=b""):
        self.send_response(code)
        if self._allowed():
            self.send_header("Access-Control-Allow-Origin", HUB_ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "GET, POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin")
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code, obj):
        self._headers(code, json.dumps(obj).encode())

    def do_OPTIONS(self):
        self._headers(204 if self._allowed() else 403)

    def do_GET(self):
        if self.path != "/brightness":
            return self._json(404, {"error": "not found"})
        if not self._allowed():
            return self._json(403, {"error": "only the Wake page from your hub"})
        if not BACKEND:
            return self._json(200, {"kind": "none"})
        try:
            return self._json(200, {"kind": BACKEND.kind, "value": BACKEND.get()})
        except OSError:
            return self._json(200, {"kind": "none"})

    def do_POST(self):
        if self.path != "/brightness":
            return self._json(404, {"error": "not found"})
        if not self._allowed():
            return self._json(403, {"error": "only the Wake page from your hub"})
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 200)
            value = int(json.loads(self.rfile.read(length) or b"{}").get("value"))
        except (ValueError, TypeError, AttributeError):
            return self._json(400, {"error": "send {\"value\": 0-100}"})
        if not BACKEND:
            return self._json(200, {"kind": "none"})
        try:
            BACKEND.set(max(1, min(100, value)))
            return self._json(200, {"kind": BACKEND.kind, "value": max(1, min(100, value))})
        except OSError as e:
            return self._json(500, {"error": str(e)})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"Wake Screen helper on 127.0.0.1:{PORT} for {HUB_ORIGIN}: brightness by {BACKEND.kind if BACKEND else 'none (Wake dims instead)'}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
