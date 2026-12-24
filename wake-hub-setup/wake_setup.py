"""Wake Setup: gets a fresh Home Assistant hub ready for Wake in one run.

Each step checks first and only changes what is missing, so running it again is safe.
Steps (each can be turned off in the add-on's options):
  1. installs and starts Wake Gateway (with http:// sent to https:// when port 80 is free),
     Wake Status Light and Music Assistant
  2. the "Wake attention" switch
  3. daily automatic backups, keeping 7, with an encryption key so they can be restored
  4. renames the hub (wake.local)
  5. finishes Music Assistant's sign-up with Home Assistant
  6. opens Music Assistant's page on the home network (port 8095), so music services can be
     signed in from the Wake app
  7. puts the Wake chime in Home Assistant's media folder, for the speaker Test button in Wake
  8. checks Home Assistant trusts Wake Gateway (recommended, not required)
It never edits configuration.yaml or restarts Home Assistant: since 2026.8 Home Assistant keeps
its HTTP settings in Settings › System › Network, and the gateway works with them as they are.
It ends with a notification in Home Assistant listing what it did and anything left to do.
"""

import asyncio
import json
import os
import re
import secrets
import string
import sys
from pathlib import Path

import aiohttp

SUPERVISOR = os.environ.get("WAKE_SUPERVISOR_URL", "http://supervisor")
def _token():
    """The add-on's key for the Supervisor. s6 keeps it in a file when it isn't passed in."""
    token = os.environ.get("SUPERVISOR_TOKEN", "")
    for path in ("/run/s6/container_environment/SUPERVISOR_TOKEN", "/var/run/s6/container_environment/SUPERVISOR_TOKEN"):
        if not token and os.path.exists(path):
            token = Path(path).read_text().strip()
    return token


TOKEN = _token()
OPTIONS = Path(os.environ.get("WAKE_OPTIONS", "/data/options.json"))
CONFIG_DIR = Path(os.environ.get("WAKE_CONFIG_DIR", "/homeassistant"))
MEDIA_DIR = Path(os.environ.get("WAKE_MEDIA_DIR", "/media"))
CHIME = Path(os.environ.get("WAKE_CHIME", "/chime.mp3"))
WAIT = float(os.environ.get("WAKE_WAIT_SCALE", "1"))   # tests shrink the waits

MUSIC_ASSISTANT_REPO = "https://github.com/music-assistant/home-assistant-addon"
# Home Assistant itself, reached directly on the add-on network (to check what it trusts).
CORE_URL = os.environ.get("WAKE_CORE_URL", "http://homeassistant")
ADDON_NETWORK = "172.30.32.0/23"

DEFAULTS = {
    "hub_name": "wake",
    "trusted_proxies": True,
    "install_wake_gateway": True,
    "install_status_light": True,
    "install_music_assistant": True,
    "attention_switch": True,
    "daily_backups": True,
    "music_web_page": True,
    "test_sound": True,
}


class Report:
    """What happened, in plain words, for the log and the final notification."""

    def __init__(self):
        self.done, self.skipped, self.todo = [], [], []

    def ok(self, text):
        self.done.append(text)
        print(f"[done] {text}", flush=True)

    def same(self, text):
        self.skipped.append(text)
        print(f"[already] {text}", flush=True)

    def fix(self, text, log_text=None):
        """log_text: what to print instead, when text holds a secret (it only goes in the notification)."""
        self.todo.append(text)
        print(f"[to do] {log_text or text}", flush=True)

    def markdown(self):
        parts = []
        if self.done:
            parts.append("**Done**\n" + "\n".join(f"- {t}" for t in self.done))
        if self.skipped:
            parts.append("**Already set up**\n" + "\n".join(f"- {t}" for t in self.skipped))
        if self.todo:
            parts.append("**Still to do**\n" + "\n".join(f"- {t}" for t in self.todo))
        return "\n\n".join(parts) or "Nothing to do."


class Supervisor:
    def __init__(self, session):
        self.session = session
        self.headers = {"Authorization": f"Bearer {TOKEN}"}

    async def call(self, method, path, body=None, timeout=60):
        async with self.session.request(method, SUPERVISOR + path, json=body, headers=self.headers,
                                        timeout=aiohttp.ClientTimeout(total=timeout)) as r:
            text = await r.text()
            try:
                data = json.loads(text) if text else {}
            except ValueError:
                data = {"message": text}
            if r.status >= 400 or data.get("result") == "error":
                raise RuntimeError(data.get("message") or f"{method} {path} returned {r.status}")
            return data.get("data", data)

    async def core(self, method, path, body=None, timeout=60):
        """Home Assistant's own REST API, through the Supervisor."""
        async with self.session.request(method, f"{SUPERVISOR}/core/api{path}", json=body, headers=self.headers,
                                        timeout=aiohttp.ClientTimeout(total=timeout)) as r:
            text = await r.text()
            if r.status == 404:
                return None
            if r.status >= 400:
                raise RuntimeError(f"Home Assistant: {text[:200]}")
            return json.loads(text) if text else {}


class CoreSocket:
    """Home Assistant's WebSocket API, for things REST can't do (helpers, backup settings)."""

    def __init__(self, session):
        self.session, self.ws, self.next_id = session, None, 1

    async def __aenter__(self):
        url = SUPERVISOR.replace("http", "ws", 1) + "/core/websocket"
        self.ws = await self.session.ws_connect(url, timeout=aiohttp.ClientWSTimeout(ws_close=30))
        await self.ws.receive_json()                                   # auth_required
        await self.ws.send_json({"type": "auth", "access_token": TOKEN})
        reply = await self.ws.receive_json()
        if reply.get("type") != "auth_ok":
            raise RuntimeError("Home Assistant didn't accept the add-on's sign-in")
        return self

    async def __aexit__(self, *exc):
        await self.ws.close()

    async def send(self, message):
        message = dict(message, id=self.next_id)
        self.next_id += 1
        await self.ws.send_json(message)
        while True:
            reply = await asyncio.wait_for(self.ws.receive_json(), 60)
            if reply.get("id") == message["id"] and reply.get("type") == "result":
                if not reply.get("success"):
                    raise RuntimeError((reply.get("error") or {}).get("message", "failed"))
                return reply.get("result")


# MARK: - Steps

async def wait_for_core(sup):
    if not TOKEN:
        raise RuntimeError("The add-on has no Supervisor key. Check that hassio_api is true in its config.yaml.")
    problem = ""
    for attempt in range(120):
        try:
            info = await sup.call("GET", "/core/info")
            if info.get("version") and await sup.core("GET", "/") is not None:
                print(f"Home Assistant {info.get('version')} is ready.", flush=True)
                return
            problem = "Home Assistant is still starting"
        except Exception as error:
            problem = str(error)
            if "401" in problem or "unauthorized" in problem.lower():
                raise RuntimeError(f"The Supervisor refused the add-on's key ({problem}).")
        if attempt % 6 == 5:      # say why it's waiting every 30 seconds
            print(f"Still waiting: {problem}", flush=True)
        await asyncio.sleep(5 * WAIT)
    raise RuntimeError(f"Home Assistant didn't answer within 10 minutes ({problem})")


async def check_gateway_trust(session, report, port):
    """Wake Gateway works either way; this only says whether Home Assistant sees each device's address."""
    try:
        async with session.get(f"{CORE_URL}:{port}/api/", headers={"X-Forwarded-For": "203.0.113.9"},
                               timeout=aiohttp.ClientTimeout(total=10)) as r:
            trusted = r.status != 400
    except Exception:
        return
    if trusted:
        report.same("Home Assistant trusts Wake Gateway")
    else:
        report.fix("Recommended: in Settings › System › Network › HTTP server › Reverse proxy, turn on Trust "
                   f"X-Forwarded-For and add {ADDON_NETWORK}. Wake works without it, but then Home Assistant "
                   "sees every device as the gateway, so leave IP banning's login attempt limit off until you do.")


def old_http_block(report):
    """configuration.yaml's http: block is ignored since 2026.8 and refused from 2027.2. Never edited here."""
    path = CONFIG_DIR / "configuration.yaml"
    try:
        text = path.read_text() if path.exists() else ""
    except OSError:
        return
    if re.search(r"^http:", text, re.M):
        report.fix("Remove the http: section from configuration.yaml. Home Assistant now keeps these settings in "
                   "Settings › System › Network (it already copied them there) and stops starting with it in 2027.2.")


async def gateway_port_80(sup, report, slug, core_port):
    """Send http:// visitors to https://, but only when Home Assistant isn't using port 80 itself."""
    info = await sup.call("GET", f"/addons/{slug}/info")
    network = dict(info.get("network") or {})
    want = None if core_port == 80 else 80
    if network.get("80/tcp") == want:
        report.same("Wake Gateway's ports")
        return
    network["80/tcp"] = want
    await sup.call("POST", f"/addons/{slug}/options", {"network": network})
    if info.get("state") == "started":
        await sup.call("POST", f"/addons/{slug}/restart", timeout=300)
    if want:
        report.ok("Wake Gateway now sends http:// addresses to https://")
    else:
        report.same("Wake Gateway on https only (Home Assistant uses port 80)")


async def find_addon(sup, names, slug_ends):
    store = await sup.call("GET", "/store/addons")
    addons = store.get("addons", store if isinstance(store, list) else [])
    for addon in addons:
        if addon.get("name") in names or any(addon.get("slug", "").endswith(end) for end in slug_ends):
            return addon
    return None


async def install_addon(sup, report, label, names, slug_ends, *, start=True):
    addon = await find_addon(sup, names, slug_ends)
    if addon is None:
        report.fix(f"{label} isn't in the add-on store. Add its repository, then run Wake Setup again.")
        return None
    slug = addon["slug"]
    if addon.get("installed"):
        report.same(f"{label} installed")
    else:
        print(f"Installing {label}… (this can take a few minutes)", flush=True)
        try:
            await sup.call("POST", f"/store/addons/{slug}/install", timeout=1800)
        except RuntimeError:
            await sup.call("POST", f"/addons/{slug}/install", timeout=1800)    # older Supervisor
        report.ok(f"Installed {label}")
    await sup.call("POST", f"/addons/{slug}/options", {"boot": "auto", "watchdog": True})
    if start:
        info = await sup.call("GET", f"/addons/{slug}/info")
        if info.get("state") != "started":
            try:
                await sup.call("POST", f"/addons/{slug}/start", timeout=300)
                report.ok(f"Started {label}, set to start with the hub")
            except RuntimeError as error:
                report.fix(f"{label} is installed but didn't start: {error}")
        else:
            report.same(f"{label} running")
    return slug


async def add_repository(sup, report, url, label):
    repos = await sup.call("GET", "/store/repositories")
    repos = repos if isinstance(repos, list) else repos.get("repositories", [])
    if any(r.get("source", "").rstrip("/") == url.rstrip("/") for r in repos):
        return
    await sup.call("POST", "/store/repositories", {"repository": url}, timeout=300)
    report.ok(f"Added the {label} add-on repository")


async def attention_switch(ws, sup, report):
    if await sup.core("GET", "/states/input_boolean.wake_attention") is not None:
        report.same("Wake attention switch")
        return
    await ws.send({"type": "input_boolean/create", "name": "Wake attention", "icon": "mdi:alert-circle"})
    report.ok("Made the Wake attention switch (input_boolean.wake_attention)")


def new_backup_key():
    """A key in Home Assistant's own format: 7 groups of 4 letters and digits."""
    alphabet = string.ascii_uppercase + string.digits
    return "-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(7))


async def daily_backups(ws, report):
    config = (await ws.send({"type": "backup/config/info"}) or {}).get("config", {})
    create = dict(config.get("create_backup") or {})
    scheduled = (config.get("schedule") or {}).get("recurrence") == "daily" and (config.get("retention") or {}).get("copies")
    if scheduled and create.get("password"):
        report.same("Daily backups, encrypted")
        return
    if not create.get("agent_ids"):
        agents = await ws.send({"type": "backup/agents/info"}) or {}
        ids = [a["agent_id"] for a in agents.get("agents", []) if a.get("agent_id", "").endswith(".local")]
        create["agent_ids"] = ids or ["hassio.local"]
    key = create.get("password")
    made_key = not key
    if made_key:
        key = new_backup_key()
    create.update({"password": key, "include_all_addons": True, "include_database": True})
    update = {"type": "backup/config/update", "create_backup": create, "automatic_backups_configured": True}
    if not scheduled:
        update.update({"retention": {"copies": 7, "days": None}, "schedule": {"recurrence": "daily"}})
    await ws.send(update)
    report.ok("Turned on daily backups, keeping the last 7" if not scheduled else "Daily backups are now encrypted")
    if made_key:
        report.fix(f"Save your backup encryption key somewhere safe, like Apple Passwords: **{key}**. A backup "
                   "can't be restored without it. Wake shows it again in Settings › Backups.",
                   log_text="Save your backup encryption key (it's in the Wake Setup notification and Wake › Settings › Backups).")
    report.fix("Keep a copy of backups off the hub too (Home Assistant Cloud or a network drive).")


async def rename_hub(sup, report, name):
    name = re.sub(r"[^a-z0-9-]", "-", name.lower()).strip("-") or "wake"
    info = await sup.call("GET", "/host/info")
    if info.get("hostname") == name:
        report.same(f"Hub name ({name}.local)")
        return
    await sup.call("POST", "/host/options", {"hostname": name})
    report.ok(f"Renamed the hub: it's now {name}.local")


async def finish_music_assistant(sup, ws, report):
    """Music Assistant's add-on shows up as a discovery in Home Assistant; accept it."""
    for _ in range(24):
        entries = await ws.send({"type": "config_entries/get", "domain": "music_assistant"}) or []
        if entries:
            report.same("Music Assistant connected to Home Assistant")
            return
        flows = await ws.send({"type": "config_entries/flow/progress"}) or []
        flow = next((f for f in flows if f.get("handler") == "music_assistant"), None)
        if flow:
            step = await sup.core("POST", f"/config/config_entries/flow/{flow['flow_id']}", {})
            if step and step.get("type") == "create_entry":
                report.ok("Connected Music Assistant to Home Assistant")
                report.fix("Connect your music: in the Wake app, open Settings › Music. Also add the AirPlay "
                           "and Sonos players in Music Assistant's settings.")
                return
        await asyncio.sleep(5 * WAIT)
    report.fix("Music Assistant is installed. In Settings › Devices & services, add the Music Assistant integration.")


async def music_web_page(sup, report, slug):
    """Music Assistant signs in to Spotify, Apple Music and others on its own page (port 8095).
    As an add-on that port starts closed; open it on the home network so Wake can show the page."""
    info = await sup.call("GET", f"/addons/{slug}/info")
    if info.get("host_network"):
        report.same("Music Assistant's page is on your network")
        return
    network = dict(info.get("network") or {})
    if "8095/tcp" not in network:
        report.same("Music Assistant's page (nothing to open)")
        return
    if network.get("8095/tcp") == 8095:
        report.same("Music Assistant's page is on your network (port 8095)")
        return
    network["8095/tcp"] = 8095
    await sup.call("POST", f"/addons/{slug}/options", {"network": network})
    if info.get("state") == "started":
        await sup.call("POST", f"/addons/{slug}/restart", timeout=300)
    report.ok("Opened Music Assistant's page on your home network (port 8095), so you can connect "
              "music services from the Wake app (Settings › Music)")


def test_sound(report):
    """The chime Wake plays when you tap Test on a speaker (media-source://media_source/local/wake/chime.mp3)."""
    if not CHIME.exists():
        report.fix("The Wake chime is missing from the add-on. Reinstall Wake Setup.")
        return
    target = MEDIA_DIR / "wake" / "chime.mp3"
    data = CHIME.read_bytes()
    if target.exists() and target.read_bytes() == data:
        report.same("Wake chime for testing speakers")
        return
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    except OSError as error:
        report.fix(f"Couldn't save the Wake chime to the media folder ({error}). Speaker Test will use a voice if there is one.")
        return
    report.ok("Added the Wake chime to the media folder, for testing speakers in Wake")


async def run(options):
    report = Report()
    async with aiohttp.ClientSession() as session:
        sup = Supervisor(session)
        print("Waiting for Home Assistant…", flush=True)
        await wait_for_core(sup)

        core_port = int((await sup.call("GET", "/core/info")).get("port") or 8123)

        try:
            await sup.call("POST", "/store/reload", timeout=300)
        except RuntimeError:
            pass
        if options["install_wake_gateway"]:
            gateway = await install_addon(sup, report, "Wake Gateway", {"Wake Gateway"}, ("_wake_gateway",))
            if gateway:
                try:
                    await gateway_port_80(sup, report, gateway, core_port)
                except RuntimeError as error:
                    report.fix(f"Couldn't set Wake Gateway's ports: {error}")
        if options["install_status_light"]:
            await install_addon(sup, report, "Wake Status Light", {"Wake Status Light"}, ("_wake_status",))
        if options.get("test_sound", True):
            test_sound(report)
        music = None
        if options["install_music_assistant"]:
            try:
                await add_repository(sup, report, MUSIC_ASSISTANT_REPO, "Music Assistant")
                await sup.call("POST", "/store/reload", timeout=300)
            except RuntimeError as error:
                report.fix(f"Couldn't add the Music Assistant repository: {error}")
            music = await install_addon(sup, report, "Music Assistant", {"Music Assistant"}, ("_music_assistant",))

        try:
            async with CoreSocket(session) as ws:
                if options["attention_switch"]:
                    await attention_switch(ws, sup, report)
                if options["daily_backups"]:
                    try:
                        await daily_backups(ws, report)
                    except RuntimeError as error:
                        report.fix(f"Turn on daily backups in Settings › System › Backups ({error})")
                if music:
                    await finish_music_assistant(sup, ws, report)
        except Exception as error:   # the socket is a nice-to-have; keep going
            report.fix(f"Couldn't reach Home Assistant's live connection: {error}")

        if music and options.get("music_web_page", True):
            try:
                await music_web_page(sup, report, music)
            except RuntimeError as error:
                report.fix(f"Couldn't open Music Assistant's page on your network: {error}")

        if options.get("hub_name"):
            try:
                await rename_hub(sup, report, options["hub_name"])
            except RuntimeError as error:
                report.fix(f"Rename the hub in Settings › System › Network ({error})")

        if options["trusted_proxies"]:
            await check_gateway_trust(session, report, core_port)
            old_http_block(report)

        note = {"title": "Wake Setup finished", "message": report.markdown(), "notification_id": "wake_setup"}
        for _ in range(60):     # if Home Assistant is busy, keep trying for a few minutes
            try:
                await sup.core("POST", "/services/persistent_notification/create", note)
                break
            except Exception:
                await asyncio.sleep(5 * WAIT)
        # The saved report leaves out the backup key; it's only in the notification and in Home Assistant.
        Path(os.environ.get("WAKE_REPORT", "/data/report.json")).write_text(json.dumps(
            {"done": report.done, "already": report.skipped,
             "todo": [re.sub(r"\*\*[A-Z0-9-]{34}\*\*", "(see the notification)", t) for t in report.todo]}, indent=2))
    print("\n" + re.sub(r"\*\*[A-Z0-9-]{34}\*\*", "(see the notification)", report.markdown()), flush=True)
    return report


def main():
    options = dict(DEFAULTS)
    if OPTIONS.exists():
        options.update({k: v for k, v in json.loads(OPTIONS.read_text()).items() if v is not None})
    try:
        asyncio.run(run(options))
    except Exception as error:
        print(f"Wake Setup stopped: {error}", flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
