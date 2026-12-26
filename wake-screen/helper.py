#!/usr/bin/env python3
"""Wake Screen helper: the screen's own software, running on the Pi.

Only reachable from the Pi itself (127.0.0.1:8765). Started by run.sh.

The start page (what the screen shows first, and whenever the hub or the network is gone):
  GET  /                       the page (start.html), which opens Wake when the hub answers
  GET  /status                 {"network", "wifi", "hub": "up" | "starting" | "unreachable", "address"}
  GET  /wifi                   nearby Wi-Fi networks
  POST /wifi {"ssid", "password"}   join one (only from the start page itself)

For the Wake page from your hub:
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
import ssl
import subprocess
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

PORT = int(os.environ.get("WAKE_HELPER_PORT", "8765"))
HUB = os.environ.get("WAKE_HUB", "https://wake.local").rstrip("/")
HUB_ORIGIN = "{0.scheme}://{0.netloc}".format(urlsplit(HUB))
BACKLIGHT_GLOB = os.environ.get("WAKE_BACKLIGHT_GLOB", "/sys/class/backlight/*")
HERE = os.path.dirname(os.path.abspath(__file__))
SELF_ORIGINS = {f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}


# ---------- network and hub ----------

def run(cmd, timeout=10):
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return out.returncode, out.stdout.strip(), out.stderr.strip()
    except (OSError, subprocess.SubprocessError) as e:
        return 1, "", str(e)


def network():
    """Is this Pi on a network, and which Wi-Fi?"""
    wifi = None
    if shutil.which("nmcli"):
        code, out, _ = run(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL", "dev", "wifi"], 6)
        for line in out.splitlines():
            parts = line.split(":")
            if len(parts) >= 3 and parts[0] == "yes":
                wifi = {"ssid": parts[1], "signal": int(parts[2] or 0)}
    code, out, _ = run(["ip", "route", "show", "default"], 4)
    return bool(out), wifi


def hub_state():
    """up (Home Assistant answers), starting (the gateway answers, Home Assistant not yet), or unreachable."""
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE   # the Wake Gateway uses its own private certificate
    # The hub is always on the home network: never through a proxy.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ctx))
    try:
        with opener.open(f"{HUB}/wake-ping", timeout=4) as r:
            return "up" if r.status in (200, 401, 404) else "starting"
    except urllib.error.HTTPError as e:
        return "up" if e.code in (401, 404) else "starting"
    except (OSError, ValueError):
        return "unreachable"


def wifi_list():
    if not shutil.which("nmcli"):
        return []
    code, out, _ = run(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list", "--rescan", "auto"], 20)
    seen = {}
    for line in out.splitlines():
        parts = line.replace("\\:", "\0").split(":")
        if len(parts) < 4 or not parts[1]:
            continue
        ssid = parts[1].replace("\0", ":")
        net = {"ssid": ssid, "signal": int(parts[2] or 0), "secure": parts[3] not in ("", "--"), "current": parts[0] == "*"}
        if ssid not in seen or net["signal"] > seen[ssid]["signal"]:
            seen[ssid] = net
    return sorted(seen.values(), key=lambda n: (not n["current"], -n["signal"]))[:20]


def wifi_join(ssid, password):
    if not shutil.which("nmcli"):
        return False, "This Pi doesn't use NetworkManager, so Wake can't change its Wi-Fi."
    cmd = ["nmcli", "dev", "wifi", "connect", ssid] + (["password", password] if password else [])
    code, out, err = run(cmd, 45)
    if code == 0:
        return True, f"Joined {ssid}."
    if "Secrets were required" in err or "802-11-wireless-security" in err or "password" in err.lower():
        return False, "That password didn't work."
    return False, err.replace("Error: ", "") or "Couldn't join that network."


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

    def _from_start_page(self):
        # A POST from the start page carries this helper's own origin; any other site's doesn't.
        return self.headers.get("Origin") in SELF_ORIGINS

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

    def _page(self):
        try:
            with open(os.path.join(HERE, "start.html"), "rb") as f:
                body = f.read().replace(b"%%HUB%%", HUB.encode())
        except OSError:
            return self._json(500, {"error": "start.html is missing; run install.sh again"})
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/":
            return self._page()
        if path == "/status":
            net, wifi = network()
            return self._json(200, {"network": net, "wifi": wifi, "hub": hub_state() if net else "unreachable", "address": HUB})
        if path == "/wifi":
            return self._json(200, {"networks": wifi_list()})
        if path != "/brightness":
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
        if self.path == "/wifi":
            if not self._from_start_page():
                return self._json(403, {"error": "only from this screen"})
            try:
                length = min(int(self.headers.get("Content-Length") or 0), 600)
                data = json.loads(self.rfile.read(length) or b"{}")
                ssid, password = str(data.get("ssid") or ""), str(data.get("password") or "")
            except (ValueError, TypeError, AttributeError):
                return self._json(400, {"error": "bad request"})
            if not ssid or len(ssid) > 64 or len(password) > 128:
                return self._json(400, {"error": "Choose a network"})
            ok, message = wifi_join(ssid, password)
            return self._json(200 if ok else 400, {"ok": ok, "message": message})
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
