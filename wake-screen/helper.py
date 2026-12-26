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

  GET  /display                -> {"can": true|false, "orientation": "Landscape"|..., "output"}
  POST /display {"orientation"} -> turns the picture: Landscape, Portrait, Landscape flipped,
                                   Portrait flipped. Saved, and put back when the Pi starts.
  The touch layer is turned with it (a libinput calibration matrix in labwc's rc.xml).
  POST /touch {"turn": 0-3}     after the screen's "touch the dot" check: how far touches
                                were turned from where the finger was. The helper corrects the
                                matrix, remembers it for that way up, and learns whether this
                                desktop turns touches by itself.

The screen's own settings page (all only for the Wake page from your hub):
  GET  /info                   this screen: software version, Pi model, system, Chromium,
                               network, Wi-Fi, display, temperature, memory, storage, uptime
  POST /update                 get the newest screen software now (then the helper restarts)
  POST /restart {"what": "screen"}   restart the Pi
"""
VERSION = "1.5.0"
import glob
import json
import re
import xml.etree.ElementTree as ET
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


# ---------- which way up the picture is ----------

ORIENTATIONS = ["Landscape", "Portrait", "Landscape flipped", "Portrait flipped"]
SAVED = os.path.join(os.environ.get("WAKE_SCREEN_DIR", HERE), "orientation")
RC_XML = os.path.expanduser(os.environ.get("WAKE_LABWC_RC", "~/.config/labwc/rc.xml"))
# How libinput turns touches to match the picture (by wlr-randr transform).
TOUCH = {"normal": "1 0 0 0 1 0", "90": "0 -1 1 1 0 0", "180": "-1 0 1 0 -1 1", "270": "0 1 0 -1 0 1"}
_display_lock = threading.Lock()


def outputs():
    """The connected screens from wlr-randr: [{"name", "w", "h", "transform"}]."""
    if not shutil.which("wlr-randr"):
        return []
    code, out, _ = run(["wlr-randr"], timeout=5)
    if code != 0:
        return []
    found, cur = [], None
    for line in out.splitlines():
        if line and not line[0].isspace():
            cur = {"name": line.split()[0], "w": 0, "h": 0, "transform": "normal", "enabled": True}
            found.append(cur)
        elif cur is not None:
            t = line.strip()
            m = re.match(r"(\d+)x(\d+) px.*current", t)
            if m:
                cur["w"], cur["h"] = int(m.group(1)), int(m.group(2))
            elif t.startswith("Transform:"):
                cur["transform"] = t.split(":", 1)[1].strip()
            elif t.startswith("Enabled:"):
                cur["enabled"] = t.split(":", 1)[1].strip() == "yes"
    return [o for o in found if o["enabled"] and o["w"]]


def transform_for(choice, out):
    """The wlr-randr transform that shows `choice` on this screen (its own shape decides)."""
    wide = out["w"] >= out["h"]          # the screen's own mode, before turning
    table = {"Landscape": "normal", "Portrait": "90", "Landscape flipped": "180", "Portrait flipped": "270"} if wide \
        else {"Portrait": "normal", "Landscape": "90", "Portrait flipped": "180", "Landscape flipped": "270"}
    return table[choice]


def orientation_of(out):
    for choice in ORIENTATIONS:
        if transform_for(choice, out) == out["transform"]:
            return choice
    return "Landscape" if out["w"] >= out["h"] else "Portrait"


IDENTITY = "1 0 0 0 1 0"
TOUCH_FILE = os.path.join(os.environ.get("WAKE_SCREEN_DIR", HERE), "touch.json")


def touch_state():
    try:
        with open(TOUCH_FILE) as f:
            st = json.load(f)
            return st if isinstance(st, dict) else {}
    except (OSError, ValueError):
        return {}


def save_touch_state(st):
    try:
        tmp = TOUCH_FILE + ".new"
        with open(tmp, "w") as f:
            json.dump(st, f)
        os.replace(tmp, TOUCH_FILE)
    except OSError:
        pass


def touch_matrix_for(transform):
    """What we believe is right for this way up: what the check found, else what we've learned."""
    st = touch_state()
    if transform in st.get("fixed", {}):
        return st["fixed"][transform]
    if st.get("mode") == "compositor":       # this desktop turns touches with the picture itself
        return IDENTITY
    return TOUCH[transform]


def _mat(text):
    a, b, c, d, e, f = (float(x) for x in text.split())
    return [[a, b, c], [d, e, f], [0.0, 0.0, 1.0]]


def _text(m):
    vals = [m[0][0], m[0][1], m[0][2], m[1][0], m[1][1], m[1][2]]
    return " ".join(str(int(round(v))) for v in vals)


def _mul(x, y):
    return [[sum(x[i][k] * y[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def correct_touch(turn):
    """Touches landed `turn` quarter turns (u,v → 1-v,u each) away from the finger: undo that."""
    outs = outputs()
    transform = outs[0]["transform"] if outs else "normal"
    st = touch_state()
    current = st.get("current") or touch_matrix_for(transform)
    fixed = current
    if turn % 4:
        undo = _mat(TOUCH[{1: "270", 2: "180", 3: "90"}[turn % 4]])
        fixed = _text(_mul(undo, _mat(current)))
    st.setdefault("fixed", {})[transform] = fixed
    st.setdefault("checked", [])
    if transform not in st["checked"]:
        st["checked"].append(transform)
    if transform != "normal":
        if fixed == IDENTITY:
            st["mode"] = "compositor"
        elif fixed == TOUCH[transform]:
            st["mode"] = "matrix"
    save_touch_state(st)
    if fixed != current:
        set_touch_matrix(fixed)
    return {"ok": True, "matrix": fixed, "changed": fixed != current}


def touch_checked(transform):
    return transform == "normal" or transform in touch_state().get("checked", [])


def set_touch(transform):
    return set_touch_matrix(touch_matrix_for(transform))


def set_touch_matrix(matrix):
    """Turn touches, in labwc's own settings, then ask labwc to reload them."""
    st = touch_state()
    st["current"] = matrix
    save_touch_state(st)
    try:
        os.makedirs(os.path.dirname(RC_XML), exist_ok=True)
        try:
            tree = ET.parse(RC_XML)
            root = tree.getroot()
        except (OSError, ET.ParseError):
            if os.path.exists(RC_XML):
                return False                   # someone's own rc.xml we can't read: leave it alone
            root = ET.Element("labwc_config")
            tree = ET.ElementTree(root)
        ns = ""
        m = re.match(r"\{(.*)\}", root.tag)
        if m:
            ns = "{%s}" % m.group(1)
        lib = root.find(f"{ns}libinput")
        if lib is None:
            lib = ET.SubElement(root, f"{ns}libinput")
        dev = next((d for d in lib.findall(f"{ns}device") if d.get("category") == "touch"), None)
        if dev is None:
            dev = ET.SubElement(lib, f"{ns}device", {"category": "touch"})
        cal = dev.find(f"{ns}calibrationMatrix")
        if cal is None:
            cal = ET.SubElement(dev, f"{ns}calibrationMatrix")
        cal.text = matrix
        tmp = RC_XML + ".wake"
        tree.write(tmp, encoding="unicode", xml_declaration=False)
        os.replace(tmp, RC_XML)
        if shutil.which("labwc"):
            run(["labwc", "--reconfigure"], timeout=5)
        return True
    except OSError:
        return False


def display_get():
    outs = outputs()
    if not outs:
        return {"can": False}
    o = outs[0]
    return {"can": True, "orientation": orientation_of(o), "output": o["name"], "touchChecked": touch_checked(o["transform"]),
            "size": f'{o["w"]}x{o["h"]}'}


def display_set(choice, save=True):
    if choice not in ORIENTATIONS:
        return {"can": False, "error": "unknown orientation"}
    with _display_lock:
        outs = outputs()
        if not outs:
            return {"can": False}
        for o in outs:
            want = transform_for(choice, o)
            if o["transform"] != want:
                run(["wlr-randr", "--output", o["name"], "--transform", want], timeout=8)
        set_touch(transform_for(choice, outs[0]))
        if save:
            try:
                with open(SAVED, "w") as f:
                    f.write(choice)
            except OSError:
                pass
        t = transform_for(choice, outs[0])
        return {"can": True, "orientation": choice, "output": outs[0]["name"], "touchChecked": touch_checked(t)}


# ---------- about this screen ----------

def _read(path, default=""):
    try:
        with open(path) as f:
            return f.read().strip().strip("\x00")
    except OSError:
        return default


_chromium = None


def chromium_version():
    global _chromium
    if _chromium is None:
        _chromium = ""
        for name in ("chromium", "chromium-browser"):
            if shutil.which(name):
                code, out, _ = run([name, "--version"], 15)
                if code == 0 and out:
                    _chromium = out.replace("Chromium ", "").split()[0]
                    break
    return _chromium


def os_name():
    for line in _read("/etc/os-release").splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip('"')
    return ""


def ip_address():
    code, out, _ = run(["hostname", "-I"], 3)
    return out.split()[0] if code == 0 and out else ""


def uptime_s():
    try:
        return int(float(_read("/proc/uptime", "0").split()[0]))
    except (ValueError, IndexError):
        return 0


def temperature():
    t = _read("/sys/class/thermal/thermal_zone0/temp")
    return round(int(t) / 1000, 1) if t.isdigit() else None


def memory():
    info = {}
    for line in _read("/proc/meminfo").splitlines():
        k, _, v = line.partition(":")
        if v.strip().split()[0:1]:
            info[k] = int(v.strip().split()[0])
    if "MemTotal" not in info:
        return None
    return {"total_mb": info["MemTotal"] // 1024, "free_mb": info.get("MemAvailable", 0) // 1024}


def storage():
    try:
        st = os.statvfs(os.path.expanduser("~"))
        return {"total_gb": round(st.f_blocks * st.f_frsize / 1e9, 1), "free_gb": round(st.f_bavail * st.f_frsize / 1e9, 1)}
    except OSError:
        return None


def info():
    net, wifi = network()
    outs = outputs()
    return {
        "version": VERSION, "hub": HUB, "model": _read("/proc/device-tree/model") or "",
        "os": os_name(), "kernel": os.uname().release, "hostname": os.uname().nodename,
        "chromium": chromium_version(), "network": net, "wifi": wifi, "ip": ip_address(),
        "display": ({"output": outs[0]["name"], "size": f'{outs[0]["w"]}x{outs[0]["h"]}', "orientation": orientation_of(outs[0])} if outs else None),
        "brightness": BACKEND.kind if BACKEND else "none", "temperature": temperature(), "memory": memory(),
        "storage": storage(), "uptime": uptime_s(), "last_update": UPDATES.get("last"),
    }


# ---------- keeping the screen software up to date ----------

BASE = os.environ.get("WAKE_SCREEN_BASE", "https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen").rstrip("/")
UPDATES = {"last": None}
_update_lock = threading.Lock()


def _fetch(url):
    with urllib.request.urlopen(url, timeout=30) as r:      # TLS checked: GitHub, not the hub
        return r.read()


def update_now():
    """Download the newest helper.py and start.html; use them only if they're complete and run."""
    import time
    with _update_lock:
        UPDATES["last"] = int(time.time())
        try:
            new_helper, new_page = _fetch(f"{BASE}/helper.py"), _fetch(f"{BASE}/start.html")
        except (OSError, ValueError) as e:
            return {"ok": False, "message": "Couldn't reach the update server. Check the internet connection.", "detail": str(e)[:120]}
        if b"Wake Screen helper" not in new_helper or b"Looking for your hub" not in new_page:
            return {"ok": False, "message": "The download looked incomplete. Try again later."}
        try:
            compile(new_helper, "helper.py", "exec")
        except SyntaxError:
            return {"ok": False, "message": "The download looked broken. Try again later."}
        m = re.search(rb'^VERSION = "([^"]+)"', new_helper, re.M)
        newest = m.group(1).decode() if m else "?"
        with open(os.path.join(HERE, "helper.py"), "rb") as f:
            same = f.read() == new_helper
        with open(os.path.join(HERE, "start.html"), "rb") as f:
            same = same and f.read() == new_page
        if same:
            return {"ok": True, "updated": False, "version": VERSION, "message": f"Up to date ({VERSION})."}
        for name, data in (("start.html", new_page), ("helper.py", new_helper)):
            tmp = os.path.join(HERE, name + ".new")
            with open(tmp, "wb") as f:
                f.write(data)
            os.replace(tmp, os.path.join(HERE, name))
        # Restart with the new copy a moment after answering (run.sh starts it again).
        threading.Timer(1.0, lambda: os._exit(0)).start()
        return {"ok": True, "updated": True, "version": newest, "message": f"Updated to {newest}."}


def restart_pi():
    for cmd in (["systemctl", "reboot"], ["sudo", "-n", "reboot"]):
        if shutil.which(cmd[0]):
            code, _, _ = run(cmd, 10)
            if code == 0:
                return True
    return False


def restore_orientation():
    """When the Pi starts: put the saved way up back (the desktop forgets it)."""
    try:
        with open(SAVED) as f:
            choice = f.read().strip()
    except OSError:
        return
    if choice in ORIENTATIONS:
        display_set(choice, save=False)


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
        if path == "/info":
            if not self._allowed():
                return self._json(403, {"error": "only the Wake page from your hub"})
            return self._json(200, info())
        if path == "/display":
            if not (self._allowed() or self._from_start_page()):
                return self._json(403, {"error": "only the Wake page from your hub"})
            return self._json(200, display_get())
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
        if self.path in ("/update", "/restart", "/touch"):
            if not self._allowed():
                return self._json(403, {"error": "only the Wake page from your hub"})
            try:
                length = min(int(self.headers.get("Content-Length") or 0), 200)
                data = json.loads(self.rfile.read(length) or b"{}")
                if not isinstance(data, dict):
                    raise ValueError
            except (ValueError, TypeError):
                return self._json(400, {"error": "bad request"})
            if self.path == "/update":
                return self._json(200, update_now())
            if self.path == "/restart":
                if data.get("what") != "screen":
                    return self._json(400, {"error": "what is \"screen\""})
                return self._json(200, {"ok": restart_pi()})
            try:
                turn = int(data.get("turn"))
            except (TypeError, ValueError):
                return self._json(400, {"error": "turn is 0-3"})
            if not 0 <= turn <= 3:
                return self._json(400, {"error": "turn is 0-3"})
            return self._json(200, correct_touch(turn))
        if self.path == "/wifi":
            if not (self._from_start_page() or self._allowed()):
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
        if self.path == "/display":
            if not self._allowed():
                return self._json(403, {"error": "only the Wake page from your hub"})
            try:
                length = min(int(self.headers.get("Content-Length") or 0), 200)
                choice = str(json.loads(self.rfile.read(length) or b"{}").get("orientation") or "")
            except (ValueError, TypeError, AttributeError):
                return self._json(400, {"error": "bad request"})
            if choice not in ORIENTATIONS:
                return self._json(400, {"error": "orientation is one of " + ", ".join(ORIENTATIONS)})
            return self._json(200, display_set(choice))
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
    threading.Thread(target=restore_orientation, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
