"""Wake Setup: gets a fresh Home Assistant hub ready for Wake in one run.

Each step checks first and only changes what is missing, so running it again is safe.
Steps (each can be turned off in the add-on's options):
  1. http settings Wake Gateway needs (trusted proxies), checked before Home Assistant restarts
  2. installs and starts Wake Gateway, Wake Status Light and Music Assistant
  3. the "Wake attention" switch
  4. daily automatic backups, keeping 7
  5. renames the hub (wake.local)
  6. finishes Music Assistant's sign-up with Home Assistant
It ends with a notification in Home Assistant listing what it did and anything left to do.
"""

import asyncio
import json
import os
import re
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
WAIT = float(os.environ.get("WAKE_WAIT_SCALE", "1"))   # tests shrink the waits

MUSIC_ASSISTANT_REPO = "https://github.com/music-assistant/home-assistant-addon"
HTTP_BLOCK = """
# Added by Wake Setup: lets the Wake Gateway reach Home Assistant without being banned.
http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 172.30.32.0/23
  ip_ban_enabled: true
  login_attempts_threshold: 5
"""

DEFAULTS = {
    "hub_name": "wake",
    "trusted_proxies": True,
    "install_wake_gateway": True,
    "install_status_light": True,
    "install_music_assistant": True,
    "attention_switch": True,
    "daily_backups": True,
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

    def fix(self, text):
        self.todo.append(text)
        print(f"[to do] {text}", flush=True)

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


def add_trusted_proxies(report):
    """Adds the http block if there isn't one. Returns True if the file changed."""
    path = CONFIG_DIR / "configuration.yaml"
    text = path.read_text() if path.exists() else ""
    line = re.search(r"^http:(.*)$", text, re.M)
    if line and line.group(1).strip() and not line.group(1).strip().startswith("#"):
        report.fix("configuration.yaml loads its http: settings from another file. Add use_x_forwarded_for: true "
                   "and trusted_proxies: [172.30.32.0/23] there, or Home Assistant will block Wake Gateway.")
        return False
    http = re.search(r"^http:[ \t]*(?:#.*)?$((?:\n(?:[ \t].*|[ \t]*))*)", text, re.M)
    if http is None:
        (CONFIG_DIR / "configuration.yaml.wake-backup").write_text(text)
        path.write_text(text.rstrip("\n") + "\n" + HTTP_BLOCK)
        report.ok("Added the http settings Wake Gateway needs (old file kept as configuration.yaml.wake-backup)")
        return True
    block = http.group(1)
    if "172.30.32.0/23" in block and re.search(r"use_x_forwarded_for:\s*true", block):
        report.same("http settings for Wake Gateway")
    else:
        report.fix("configuration.yaml already has an http: section. Add use_x_forwarded_for: true and "
                   "trusted_proxies: [172.30.32.0/23] to it by hand, or Home Assistant will block Wake Gateway.")
    return False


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


async def daily_backups(ws, report):
    config = (await ws.send({"type": "backup/config/info"}) or {}).get("config", {})
    if (config.get("schedule") or {}).get("recurrence") == "daily" and (config.get("retention") or {}).get("copies"):
        report.same("Daily backups")
        return
    agents = await ws.send({"type": "backup/agents/info"}) or {}
    ids = [a["agent_id"] for a in agents.get("agents", []) if a.get("agent_id", "").endswith(".local")]
    await ws.send({
        "type": "backup/config/update",
        "create_backup": {"agent_ids": ids or ["hassio.local"], "include_all_addons": True, "include_database": True},
        "retention": {"copies": 7, "days": None},
        "schedule": {"recurrence": "daily"},
    })
    report.ok("Turned on daily backups, keeping the last 7")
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
                report.fix("Open Music Assistant and add your music: Spotify, plus the AirPlay and Sonos players.")
                return
        await asyncio.sleep(5 * WAIT)
    report.fix("Music Assistant is installed. In Settings › Devices & services, add the Music Assistant integration.")


async def restart_core(sup, report):
    check = await sup.call("POST", "/core/check", timeout=300)
    if isinstance(check, dict) and check.get("result") == "error":
        raise RuntimeError(check.get("message"))
    await sup.call("POST", "/core/restart", timeout=600)
    report.ok("Restarted Home Assistant to use the new settings")


async def run(options):
    report = Report()
    async with aiohttp.ClientSession() as session:
        sup = Supervisor(session)
        print("Waiting for Home Assistant…", flush=True)
        await wait_for_core(sup)

        changed_config = False
        if options["trusted_proxies"]:
            try:
                changed_config = add_trusted_proxies(report)
            except OSError as error:
                report.fix(f"Couldn't edit configuration.yaml: {error}")

        try:
            await sup.call("POST", "/store/reload", timeout=300)
        except RuntimeError:
            pass
        if options["install_wake_gateway"]:
            await install_addon(sup, report, "Wake Gateway", {"Wake Gateway"}, ("_wake_gateway",))
        if options["install_status_light"]:
            await install_addon(sup, report, "Wake Status Light", {"Wake Status Light"}, ("_wake_status",))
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

        if options.get("hub_name"):
            try:
                await rename_hub(sup, report, options["hub_name"])
            except RuntimeError as error:
                report.fix(f"Rename the hub in Settings › System › Network ({error})")

        if changed_config:
            try:
                await restart_core(sup, report)
            except RuntimeError as error:
                # Put the old file back so Home Assistant still starts.
                backup = CONFIG_DIR / "configuration.yaml.wake-backup"
                if backup.exists():
                    (CONFIG_DIR / "configuration.yaml").write_text(backup.read_text())
                report.fix(f"Home Assistant didn't accept the new settings, so they were taken back out: {error}")
                changed_config = False

        note = {"title": "Wake Setup finished", "message": report.markdown(), "notification_id": "wake_setup"}
        for _ in range(60):     # after a restart, wait until Home Assistant is back to post it
            try:
                await sup.core("POST", "/services/persistent_notification/create", note)
                break
            except Exception:
                await asyncio.sleep(5 * WAIT)
        Path(os.environ.get("WAKE_REPORT", "/data/report.json")).write_text(json.dumps(
            {"done": report.done, "already": report.skipped, "todo": report.todo}, indent=2))
    print("\n" + report.markdown(), flush=True)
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
