"""A wall screen's own settings page (This screen), touch the dot, updates, restart and reset.
Start the gateway first (bash tests/gateway_pair_test.sh --keep). This test starts its own
helper from a copy of wake-screen, with a pretend wlr-randr, systemctl and backlight, and a
pretend update server."""
import json, os, shutil, subprocess, time
from playwright.sync_api import sync_playwright
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP wake.local 127.0.0.1",
        "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults"]
B = "https://wake.local"
W, FAKE, UPD = "/tmp/wsd", "/tmp/fakebin", "/tmp/wsupd"
fails = []
def check(ok, what): print(("PASS " if ok else "FAIL ") + what); ok or fails.append(what)
def wait_for(fn, secs):
    end = time.time() + secs
    while time.time() < end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.25)
    return False

# ---- pretend Pi ----
subprocess.run("pkill -f 'helper.py' ; pkill -f 'http.server 18999'", shell=True); time.sleep(0.4)
shutil.rmtree(W, ignore_errors=True); os.makedirs(W); os.makedirs(FAKE, exist_ok=True)
open(f"{FAKE}/wlr-randr", "w").write("""#!/bin/bash
S=/tmp/wsd/transform; [ -f $S ] || echo normal > $S
if [ "$1" = "--output" ]; then echo "$4" > $S; exit 0; fi
printf 'HDMI-A-1 "Fake Touch 15"\\n  Enabled: yes\\n  Modes:\\n    1920x1080 px, 60.000000 Hz (preferred, current)\\n  Transform: %s\\n' "$(cat $S)"
""")
open(f"{FAKE}/systemctl", "w").write("#!/bin/bash\necho \"$@\" >> /tmp/wsd/systemctl.log\n")
for f in ("wlr-randr", "systemctl"): os.chmod(f"{FAKE}/{f}", 0o755)
os.makedirs("/tmp/fakebl/panel", exist_ok=True)
open("/tmp/fakebl/panel/max_brightness", "w").write("255"); open("/tmp/fakebl/panel/brightness", "w").write("200")
HD = f"{W}/screen"; shutil.copytree(f"{REPO}/wake-screen", HD)
shutil.rmtree(UPD, ignore_errors=True); shutil.copytree(f"{REPO}/wake-screen", UPD)
src = open(f"{UPD}/helper.py").read().replace('VERSION = "1.5.0"', 'VERSION = "1.5.9"')
open(f"{UPD}/helper.py", "w").write(src)
subprocess.Popen(["python3", "-m", "http.server", "18999", "--bind", "127.0.0.1", "--directory", UPD], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
env = dict(os.environ, PATH=f"{FAKE}:{os.environ['PATH']}", WAKE_SCREEN_DIR=W, WAKE_LABWC_RC=f"{W}/rc.xml", WAKE_BACKLIGHT_GLOB="/tmp/fakebl/*",
           WAKE_HUB=B, WAKE_SCREEN_BASE="http://127.0.0.1:18999", no_proxy="*", NO_PROXY="*")
# kept running like run.sh does: started again when it stops (after an update)
subprocess.Popen(["bash", "-c", f"while true; do python3 {HD}/helper.py; sleep 0.5; done"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)

def touch(pg, x, y):
    cdp = pg.context.new_cdp_session(pg)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ctx = b.new_context(viewport={"width": 1280, "height": 760}, screen={"width": 1280, "height": 800}, color_scheme="dark", has_touch=True)
    scr = ctx.new_page(); errs = []
    scr.on("pageerror", lambda e: errs.append(str(e))); scr.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    # Set up as a screen (QR + phone), opened from the Pi's start page (local=1).
    scr.goto(f"{B}/?demo=signedout&screen=1&local=1"); scr.wait_for_selector(".qr-box svg")
    check(wait_for(lambda: scr.locator(".pair-card button:has-text('Wi-Fi')").is_visible(), 6), "setup code page has a Wi-Fi button on a Pi")
    key = scr.get_attribute(".qr-box", "data-link").split("#/pair/")[1]
    ph = ctx.new_page(); ph.goto(f"{B}/?demo=1&screen=0#/pair/{key}"); ph.wait_for_selector("form.card select")
    ph.click("form.card button[type=submit]"); ph.wait_for_selector("text=All set"); ph.close()
    scr.wait_for_selector("main .tile", timeout=12000); time.sleep(1)
    tag = scr.evaluate("localStorage.getItem('wakeScreenTag')")
    # This screen's helpers live in the screen page's own demo hub.
    scr.evaluate(f"""(async () => {{ const hub = window.__wakeDemoHub;
        await hub.ws('input_text/create', {{ name: 'wake screen {tag} info', max: 255 }});
        await hub.ws('input_datetime/create', {{ name: 'wake screen {tag} update time', has_time: true, initial: '03:00:00' }});
        await hub.ws('input_button/create', {{ name: 'wake screen {tag} restart' }});
        await hub.ws('input_button/create', {{ name: 'wake screen {tag} update' }});
        await hub.ws('input_select/create', {{ name: 'wake screen {tag} orientation', options: ['Landscape','Portrait','Landscape flipped','Portrait flipped'], initial: 'Landscape' }}); }})()""")
    # (the demo hub lives in the page, so no reload: report and read the update time now)
    scr.evaluate("import('/js/screen.js?v=4.8.0').then(m => m.reportInfo(window.__wakeDemoHub))"); time.sleep(1.5)

    # 1. No link addresses: links became tappable elements, and they still work.
    check(scr.evaluate("document.querySelectorAll('a[href^=\"#/\"]').length") == 0, "no links with addresses on a screen (nothing shows at the bottom)")
    scr.click(".tabbar a[data-id=rooms]"); time.sleep(0.8)
    check(scr.evaluate("location.hash") == "#/rooms", "a tab still opens its page")
    info = scr.evaluate(f"window.__wakeDemoHub.ws('get_states').then(s => s.find(x => x.entity_id === 'input_text.wake_screen_{tag}_info')?.state)")
    try: info = json.loads(info or "{}")
    except ValueError: info = {}
    check(info.get("v") == "1.5.0" and info.get("w") == "4.8.0" and info.get("d") == "1920x1080", f"the screen reports itself to Home Assistant ({info})")

    # 2. This screen page
    scr.click("[aria-label='Screen settings']"); scr.wait_for_selector(".ts-page"); time.sleep(1.5)
    body = scr.inner_text(".ts-page")
    for want in ["Connected", "Home Assistant", "2026.11.3", "Wake Gateway", "test", "4.8.0", "1.5.0", "1920x1080", "HDMI-A-1", "Backlight", "Check for updates", "Install updates at", "Restart screen", "Reset this screen", "Line up touch"]:
        check(want in body, f"This screen shows {want!r}")
    scr.screenshot(path="/tmp/shots/this-screen.png", full_page=True)

    # 3. Update time: saved on the screen and in Home Assistant.
    scr.fill(".ts-page input[type=time]", "04:30"); scr.dispatch_event(".ts-page input[type=time]", "change"); time.sleep(0.8)
    st = scr.evaluate(f"window.__wakeDemoHub.ws('get_states').then(s => s.find(x => x.entity_id === 'input_datetime.wake_screen_{tag}_update_time')?.state)")
    check(scr.evaluate("localStorage.getItem('wakeUpdateTime')") == "04:30" and st == "04:30:00", f"update time saved ({st})")

    # 4. Portrait, then touch is off by a quarter turn (this desktop turns touches itself).
    scr.click(".ts-page .seg label:has-text('Portrait')")
    check(wait_for(lambda: scr.locator(".touch-check").count() == 1, 6), "after turning, the screen asks to touch the dot")
    check(open(f"{W}/transform").read().strip() == "90", "the picture turned")
    vw, vh = scr.evaluate("[innerWidth, innerHeight]")
    tu, tv = 0.2, 0.25
    touch(scr, (1 - tv) * vw, tu * vh)          # where a quarter-turned touch lands
    check(wait_for(lambda: json.load(open(f"{W}/touch.json")).get("current") == "1 0 0 0 1 0", 5), "the helper corrected touch (no extra turning needed here)")
    st = json.load(open(f"{W}/touch.json"))
    check(st.get("mode") == "compositor", f"and learned this desktop turns touches itself ({st.get('mode')})")
    time.sleep(1.5)
    touch(scr, 0.75 * vw, 0.7 * vh)             # second dot, now landing right
    check(wait_for(lambda: scr.locator(".touch-check").count() == 0, 4), "a tap on the second dot finishes it")
    check(scr.evaluate("fetch('http://127.0.0.1:8765/display').then(r => r.json()).then(d => d.touchChecked)") is True, "and it's remembered for portrait")

    # 6. Restart pressed in the app: the screen restarts the Pi.
    scr.evaluate(f"window.__wakeDemoHub.callService('input_button', 'press', {{ entity_id: 'input_button.wake_screen_{tag}_restart' }})")
    check(wait_for(lambda: "reboot" in open(f"{W}/systemctl.log").read(), 6), "Restart from the app restarts the screen")

    # 5. Check for updates: newer screen software is installed and the helper restarts.
    scr.click(".ts-page button:has-text('Check for updates')")
    check(wait_for(lambda: "1.5.9" in scr.inner_text(".ts-page") or 'VERSION = "1.5.9"' in open(f"{HD}/helper.py").read(), 12), "Check for updates installs newer screen software")
    check(wait_for(lambda: scr.evaluate("fetch('http://127.0.0.1:8765/info', {cache:'no-store'}).then(r => r.json()).then(d => d.version).catch(() => '')") == "1.5.9", 15), "the helper restarted on the new version")
    scr.wait_for_selector(".tile, .ts-page", timeout=15000); time.sleep(1.5)

    # 7. Reset: back to the setup code, and it tells Home Assistant it was reset.
    scr.evaluate("location.hash = '#/screen'"); scr.wait_for_selector(".ts-page"); time.sleep(1)
    scr.click(".ts-page button:has-text('Reset this screen')"); scr.click(".sheet button:has-text('Reset')"); time.sleep(3)
    check(wait_for(lambda: scr.locator(".qr-box svg").count() == 1, 8), "Reset goes back to the setup code")
    check(scr.evaluate("localStorage.getItem('wakeScreenTag')") is None, "and forgets which screen it was")
    errs = [e for e in errs if "ERR_CONNECTION_REFUSED" not in e and "Failed to load resource" not in e]
    check(not errs, f"no errors {errs[:2]}")
    b.close()

    # 8. Settings › Screens on a phone: online, details, update time, buttons; reset screens tidy away.
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ph = b.new_page(viewport={"width": 1100, "height": 1300})
    ph.goto(f"{B}/?demo=1&screen=0#/home"); ph.wait_for_selector(".tile")
    ph.evaluate("""(async () => { const hub = window.__wakeDemoHub; const now = Math.floor(Date.now()/1000);
      for (const [t, info] of [['hall_ab12', {v:'1.5.0', w:'4.8.0', m:'Pi 4 Model B', o:'Debian 12', ip:'192.168.0.233', s:'Home', d:'1920x1080', t: now}], ['old_zz99', {r:1, t: now}]]) {
        await hub.ws('input_number/create', { name: `wake screen ${t} brightness`, min: 5, max: 100, step: 1, initial: 80 });
        await hub.ws('input_select/create', { name: `wake screen ${t} appearance`, options: ['Auto','Light','Dark'], initial: 'Auto' });
        await hub.ws('input_text/create', { name: `wake screen ${t} info`, max: 255 });
        await hub.callService('input_text', 'set_value', { entity_id: `input_text.wake_screen_${t}_info`, value: JSON.stringify(info) });
      } })()""")
    ph.evaluate("location.hash = '#/settings/screens'"); ph.wait_for_selector(".screen-card", timeout=8000); time.sleep(1)
    check(ph.locator(".screen-card").count() == 1, f"a screen reset on the screen is removed by itself ({ph.locator('.screen-card').count()} left)")
    card = ph.inner_text(".screen-card")
    check("Online" in card, "Settings › Screens shows it's online")
    ph.click(".screen-card summary"); time.sleep(0.3)
    card = ph.inner_text(".screen-card")
    for want in ["1.5.0", "Pi 4 Model B", "192.168.0.233", "Install updates at", "Check for updates", "Restart"]:
        check(want in card, f"Settings › Screens shows {want!r}")
    st = ph.evaluate("window.__wakeDemoHub.ws('get_states').then(s => s.filter(x => x.entity_id.includes('hall_ab12')).map(x => x.entity_id))")
    check(any("update_time" in x for x in st) and any("_restart" in x for x in st), f"older screens get the new helpers ({len(st)})")
    ph.click(".screen-card button:has-text('Restart')"); time.sleep(0.6)
    pressed = ph.evaluate("window.__wakeDemoHub.ws('get_states').then(s => s.find(x => x.entity_id === 'input_button.wake_screen_hall_ab12_restart')?.state)")
    check(pressed not in (None, "unknown"), f"Restart presses the screen's restart button ({pressed})")
    ph.screenshot(path="/tmp/shots/settings-screens2.png", full_page=True)
    b.close()
subprocess.run("pkill -f 'while true; do python3 /tmp/wsd'; pkill -f '/tmp/wsd/screen/helper.py'; pkill -f 'http.server 18999'", shell=True)
print("FAILED: %s" % fails if fails else "ALL PASSED")
