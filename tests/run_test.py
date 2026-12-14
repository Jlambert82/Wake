# Runs Wake Setup against a pretend hub: pip install aiohttp, then python3 tests/run_test.py (from a scratch folder).
import asyncio, json, os, sys, importlib.util
sys.path.insert(0, os.path.dirname(__file__)); os.makedirs("cfg", exist_ok=True); os.makedirs("data", exist_ok=True); open("cfg/configuration.yaml", "w").write("default_config:\n")
import fake_hub
from aiohttp import web

os.environ.update(WAKE_SUPERVISOR_URL="http://127.0.0.1:8199", SUPERVISOR_TOKEN="test",
                  WAKE_OPTIONS="/nonexistent", WAKE_CONFIG_DIR="cfg", WAKE_WAIT_SCALE="0.01", WAKE_REPORT="data/report.json")
spec = importlib.util.spec_from_file_location("ws", os.path.join(os.path.dirname(__file__), "..", "wake-hub-setup", "wake_setup.py"))
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)

async def main():
    runner = web.AppRunner(fake_hub.app()); await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", 8199).start()
    r1 = await mod.run(dict(mod.DEFAULTS))
    s = fake_hub.state
    assert s["hostname"] == "wake", s["hostname"]
    assert all(a["installed"] for a in s["addons"]), s["addons"]
    assert {"abc123_wake_gateway","abc123_wake_status","d5369777_music_assistant"} <= s["running"]
    assert s["options"]["abc123_wake_gateway"] == {"boot": "auto", "watchdog": True}
    assert "input_boolean.wake_attention" in s["entities"]
    assert s["backup"]["schedule"]["recurrence"] == "daily" and s["backup"]["agents"] == ["hassio.local"]
    assert s["ma_entries"], "music assistant not finished"
    assert s.get("restarted")
    cfg = open("cfg/configuration.yaml").read()
    assert "172.30.32.0/23" in cfg and cfg.count("http:") == 1
    assert s["notification"]["title"] == "Wake Setup finished"
    print("\n--- run 1 OK ---")
    # second run: nothing should change
    s["restarted"] = False; s["calls"].clear()
    r2 = await mod.run(dict(mod.DEFAULTS))
    assert not r2.done, r2.done
    assert not s["restarted"]
    assert open("cfg/configuration.yaml").read().count("http:") == 1
    print("\n--- run 2 OK (nothing changed) ---")
    # http loaded from another file → flagged, not duplicated
    open("cfg/configuration.yaml","w").write("http: !include http.yaml\n")
    r3 = await mod.run(dict(mod.DEFAULTS))
    assert open("cfg/configuration.yaml").read() == "http: !include http.yaml\n"
    assert any("another file" in t for t in r3.todo)
    print("\n--- run 3 OK (include flagged) ---")
    await runner.cleanup()

asyncio.run(main())
