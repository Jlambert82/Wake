"""Screens in Settings and the screen following its controls (demo hub). Start the gateway first:
bash tests/gateway_pair_test.sh --keep"""
import time
from playwright.sync_api import sync_playwright
ARGS = ["--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP wake.local 127.0.0.1"]
B = "https://wake.local"
fails = []
def check(ok, what): print(("PASS " if ok else "FAIL ") + what); ok or fails.append(what)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, color_scheme="dark")
    scr = ctx.new_page(); errs = []
    for pg in (scr,):
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    scr.goto(f"{B}/?demo=signedout&screen=1"); scr.wait_for_selector(".qr-box svg")
    check("Wake app" in scr.inner_text(".pair-card .lead"), "setup code says to scan it with the Wake app")
    key = scr.get_attribute(".qr-box", "data-link").split("#/pair/")[1]
    ph = ctx.new_page(); ph.set_viewport_size({"width": 390, "height": 844})
    ph.on("pageerror", lambda e: errs.append(str(e)))
    ph.goto(f"{B}/?demo=1&screen=0#/pair/{key}"); ph.wait_for_selector("form.card select")
    body = ph.inner_text("main")
    check("account" not in body.lower(), "no 'account' on the setup page")
    opts = ph.eval_on_selector_all("form.card select option", "os => os.map(o => [o.value, o.textContent])")
    room, rname = next((v, t) for v, t in opts if v)
    ph.select_option("form.card select", room); ph.click("form.card button[type=submit]"); ph.wait_for_selector("text=All set")
    # Phone: the screen's controls exist, hidden from device lists, and it's not in People.
    ents = ph.evaluate("window.__wakeDemoHub.ws('config/entity_registry/list')")
    mine = [e for e in ents if e["entity_id"].startswith(("input_number.wake_screen_", "input_select.wake_screen_"))]
    check(len(mine) == 3 and all(e.get("hidden_by") == "user" and e.get("area_id") == room for e in mine), f"setup made brightness + appearance + orientation, in {rname}, hidden from device lists")
    check(mine and mine[0]["name"].startswith(f"{rname} screen"), f"named after the screen ({mine[0]['name'] if mine else '-'})")
    ph.goto(f"{B}/?demo=1&screen=0#/settings/people"); time.sleep(1.2)
    check("Wake screen" not in ph.inner_text("main"), "screens aren't listed in People")
    ph.goto(f"{B}/?demo=1&screen=0#/settings"); time.sleep(1)
    check(ph.locator("a[href='#/settings/screens']").count() >= 1, "Settings has Screens")
    ph.goto(f"{B}/?demo=1&screen=0#/settings/screens"); ph.wait_for_selector(".screen-card", timeout=8000); time.sleep(0.4)
    check(ph.locator(".screen-card").count() == 1 and f"{rname} screen".lower() in ph.inner_text(".screen-card h2").lower(), f"Screens lists it by name ({ph.locator('.screen-card h2').all_inner_texts()})")
    ph.locator(".screen-card input[type=range]").evaluate("r => { r.value = 30; r.dispatchEvent(new Event('input')); }"); time.sleep(0.8)
    ph.click(".screen-card .seg label:has-text('Light')"); time.sleep(0.5)
    ph.click(".screen-card .seg label:has-text('Portrait')"); time.sleep(0.5)
    ph.locator(".screen-card input[role=switch]").check(); time.sleep(0.5)
    sts = ph.evaluate("window.__wakeDemoHub.ws('get_states')")
    val = {s["entity_id"].rsplit("_", 1)[1]: s["state"] for s in sts if "wake_screen_" in s["entity_id"]}
    check(val.get("brightness") == "30" and val.get("appearance") == "Light", f"Screens page changes brightness and appearance ({val})")
    check(val.get("orientation") == "Portrait flipped", f"and orientation: Portrait + Upside down ({val.get('orientation')})")
    ph.screenshot(path="/tmp/shots/settings-screens.png")
    ph.goto(f"{B}/?demo=1&screen=0#/home"); time.sleep(1)
    check("brightness" not in ph.inner_text("main").lower(), "the screen's controls don't show up as devices")
    # Screen: signed in, knows which screen it is, follows changes.
    scr.wait_for_selector("main .tile", timeout=10000); time.sleep(0.5)
    tag = scr.evaluate("localStorage.getItem('wakeScreenTag')")
    check(bool(tag), f"screen knows which screen it is ({tag})")
    scr.evaluate(f"""(async () => {{ const hub = window.__wakeDemoHub;
        await hub.ws('input_number/create', {{ name: 'wake screen {tag} brightness', min: 5, max: 100, step: 1, initial: 100 }});
        await hub.ws('input_select/create', {{ name: 'wake screen {tag} appearance', options: ['Auto','Light','Dark'], initial: 'Auto' }}); }})()""")
    scr.evaluate(f"window.__wakeDemoHub.callService('input_select', 'select_option', {{ entity_id: 'input_select.wake_screen_{tag}_appearance', option: 'Light' }})"); time.sleep(0.8)
    check(scr.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(242, 242, 247)", "the screen turns Light when the app says so")
    scr.evaluate(f"window.__wakeDemoHub.callService('input_number', 'set_value', {{ entity_id: 'input_number.wake_screen_{tag}_brightness', value: 40 }})"); time.sleep(3.2)
    op = scr.evaluate("document.getElementById('wake-dim') && getComputedStyle(document.getElementById('wake-dim')).opacity")
    check(op and abs(float(op) - 0.51) < 0.02, f"the screen dims when the app lowers brightness (no helper here) ({op})")
    scr.screenshot(path="/tmp/shots/screen-light.png")
    errs = [e for e in errs if "ERR_CONNECTION_REFUSED" not in e]   # the brightness helper only exists on a Pi
    check(not errs, f"no errors {errs[:2]}")
    b.close()
print("FAILED: %s" % fails if fails else "ALL PASSED")

# ---------- signing in on a phone just to set up a screen doesn't leave it signed in ----------
f2 = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ctx = b.new_context(viewport={"width": 800, "height": 1280})
    scr = ctx.new_page(); scr.goto(f"{B}/?demo=signedout&screen=1"); scr.wait_for_selector(".qr-box svg")
    key = scr.get_attribute(".qr-box", "data-link").split("#/pair/")[1]
    ph_ctx = b.new_context(viewport={"width": 390, "height": 844})   # the phone: its own browser
    ph = ph_ctx.new_page()
    ph.goto(f"{B}/?demo=signedout&screen=0#/pair/{key}"); ph.wait_for_selector("input[type=password]")
    keep = ph.locator("input[type=checkbox]").first
    check(not keep.is_checked(), "signing in from a screen's code: 'Keep me signed in' starts off")
    ph.fill("input[autocomplete=username], input[type=text]", "owner"); ph.fill("input[type=password]", "pw"); ph.click("button[type=submit]")
    ph.wait_for_selector("form.card select", timeout=8000); ph.click("form.card button[type=submit]"); ph.wait_for_selector("text=All set", timeout=8000)
    check("signed out of Wake on this phone" in ph.inner_text("main"), "after setup the phone is signed out again")
    time.sleep(5)
    check(ph.locator(".offline-cover").count() == 0, "and doesn't show 'Can't reach the hub'")
    b.close()
print("FAILED: %s" % fails if fails else "ALL PASSED")
