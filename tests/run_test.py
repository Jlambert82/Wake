# Runs Wake Setup against a pretend hub: pip install aiohttp, then python3 tests/run_test.py (from a scratch folder).
import asyncio, json, os, re, sys, importlib.util
sys.path.insert(0, os.path.dirname(__file__)); os.makedirs("cfg", exist_ok=True); os.makedirs("data", exist_ok=True)
CFG = "default_config:\n"
open("cfg/configuration.yaml", "w").write(CFG)
import fake_hub
from aiohttp import web

os.makedirs("media", exist_ok=True)
os.environ.update(WAKE_MEDIA_DIR="media", WAKE_CHIME=os.path.join(os.path.dirname(__file__), "..", "wake-hub-setup", "chime.mp3"))
os.environ.update(WAKE_SUPERVISOR_URL="http://127.0.0.1:8199", SUPERVISOR_TOKEN="test", WAKE_CORE_URL="http://127.0.0.1",
                  WAKE_OPTIONS="/nonexistent", WAKE_CONFIG_DIR="cfg", WAKE_WAIT_SCALE="0.01", WAKE_REPORT="data/report.json")
spec = importlib.util.spec_from_file_location("ws", os.path.join(os.path.dirname(__file__), "..", "wake-hub-setup", "wake_setup.py"))
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
KEY = re.compile(r"^[A-Z0-9]{4}(-[A-Z0-9]{4}){6}$")

async def main():
    runner = web.AppRunner(fake_hub.app()); await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", 8199).start()
    s = fake_hub.state
    # The trust probe goes to http://127.0.0.1:<core port>/api/ : point both at the fake hub's /ha/ path.
    mod.CORE_URL = "http://127.0.0.1"
    orig = mod.check_gateway_trust
    async def probe(session, report, port):
        mod.CORE_URL = "http://127.0.0.1"
        return await orig(session, report, "8199/ha")
    mod.check_gateway_trust = probe

    # --- run 1: fresh hub on 8123, gateway not trusted yet
    r1 = await mod.run(dict(mod.DEFAULTS))
    assert s["hostname"] == "wake", s["hostname"]
    assert all(a["installed"] for a in s["addons"]), s["addons"]
    assert {"abc123_wake_gateway", "abc123_wake_status", "d5369777_music_assistant"} <= s["running"]
    assert s["options"]["abc123_wake_gateway"] == {"boot": "auto", "watchdog": True}
    assert s["network"]["abc123_wake_gateway"]["80/tcp"] == 80, "redirect port should be on when HA isn't on 80"
    assert "input_boolean.wake_attention" in s["entities"]
    b = s["backup"]
    assert b["schedule"]["recurrence"] == "daily" and b["create_backup"]["agent_ids"] == ["hassio.local"]
    key = b["create_backup"]["password"]
    assert KEY.match(key), key
    assert b["automatic_backups_configured"] is True
    assert s["ma_entries"], "music assistant not finished"
    assert not s.get("restarted"), "must not restart Home Assistant"
    assert open("cfg/configuration.yaml").read() == CFG, "must not edit configuration.yaml"
    assert key in s["notification"]["message"], "key should be in the notification"
    assert key not in open("data/report.json").read(), "key must not be saved in the report"
    assert any("Trust X-Forwarded-For" in t for t in r1.todo)
    assert s["network"]["d5369777_music_assistant"]["8095/tcp"] == 8095, "Music Assistant's page should be opened"
    assert s["network"]["d5369777_music_assistant"]["8097/tcp"] == 8097, "its other ports must be kept"
    assert os.path.exists("media/wake/chime.mp3"), "chime should be in the media folder"
    print("\n--- run 1 OK (fresh hub, port 8123, not trusted) ---")

    # --- run 2: nothing should change
    s["calls"].clear()
    r2 = await mod.run(dict(mod.DEFAULTS))
    assert not r2.done, r2.done
    assert "Wake chime for testing speakers" in r2.skipped
    assert any("Music Assistant's page is on your network" in x for x in r2.skipped)
    assert s["backup"]["create_backup"]["password"] == key, "existing key must be kept"
    assert not s.get("restarted")
    print("\n--- run 2 OK (nothing changed, key kept) ---")

    # --- run 3: newer hub on port 80, trusted, with an old http: block left in the file
    s["core_port"], s["trust"] = 80, True
    open("cfg/configuration.yaml", "w").write("default_config:\nhttp:\n  use_x_forwarded_for: true\n")
    before = open("cfg/configuration.yaml").read()
    r3 = await mod.run(dict(mod.DEFAULTS))
    assert s["network"]["abc123_wake_gateway"]["80/tcp"] is None, "port 80 belongs to Home Assistant here"
    assert "abc123_wake_gateway" in s.get("addon_restarts", []), "gateway restarted to apply ports"
    assert "Home Assistant trusts Wake Gateway" in r3.skipped
    assert any("Remove the http: section" in t for t in r3.todo)
    assert open("cfg/configuration.yaml").read() == before, "still never edited"
    assert not s.get("restarted")
    print("\n--- run 3 OK (port 80 hub, trusted, old http: section flagged not edited) ---")
    await runner.cleanup()

asyncio.run(main())
