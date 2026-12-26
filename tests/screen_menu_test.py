"""The wall screen's menu: brightness through the Pi helper (with a pretend backlight), Light/Dark,
full screen, and Settings for an owner but not for a screen's own account. Start the gateway first
(bash tests/gateway_pair_test.sh --keep), then the helper:
  mkdir -p /tmp/fakebl/panel && echo 255 > /tmp/fakebl/panel/max_brightness && echo 200 > /tmp/fakebl/panel/brightness
  WAKE_BACKLIGHT_GLOB='/tmp/fakebl/*' python3 wake-screen/helper.py &
"""
import time
from playwright.sync_api import sync_playwright
ARGS = ["--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP wake.local 127.0.0.1",
        "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults"]
fails = []
def check(ok, what): print(("PASS " if ok else "FAIL ") + what); ok or fails.append(what)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, screen={"width": 800, "height": 1330}, color_scheme="dark")
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto("https://wake.local/?demo=1&screen=1&local=1#/home"); pg.wait_for_selector(".tile"); time.sleep(0.5)
    # Owner account on the screen: Settings works.
    check(pg.locator(".tabbar-wrap button[aria-label=Add]").count() == 1, "owner on a screen: + button is there")
    pg.click("[aria-label='Screen settings']"); pg.wait_for_selector('.ts-page'); time.sleep(1.5)
    check(pg.locator(".ts-page a:has-text('Wake Settings')").count() == 1, "This screen has Wake Settings for an owner")
    note = pg.locator(".ts-page .gr.stack small").first.inner_text()
    check("backlight" in note, f"brightness uses the screen's backlight via the helper ({note})")
    pg.screenshot(path="/tmp/shots/menu-dark.png")
    rng = pg.locator(".ts-page input[type=range]")
    rng.evaluate("r => { r.value = 40; r.dispatchEvent(new Event('input')); }"); time.sleep(0.8)
    v = int(open("/tmp/fakebl/panel/brightness").read())
    check(abs(v - round(40 * 255 / 100)) <= 1, f"slider sets the backlight (file now {v})")
    # Light mode
    bg_dark = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    pg.click(".ts-page .seg label:has-text('Light')"); time.sleep(0.4)
    bg_light = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    check(bg_dark == "rgb(0, 0, 0)" and bg_light == "rgb(242, 242, 247)", f"Light switches the look ({bg_dark} -> {bg_light})")
    pg.screenshot(path="/tmp/shots/menu-light.png")
    pg.reload(); pg.wait_for_selector(".ts-page"); time.sleep(0.5)
    check(pg.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(242, 242, 247)", "Light is remembered after a restart")
    pg.wait_for_selector('.ts-page'); time.sleep(0.4)
    pg.click(".ts-page .seg label:has-text('Auto')"); time.sleep(0.3)
    check(pg.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(0, 0, 0)", "Auto follows the device again (dark)")
    check(pg.locator(".ts-page input[aria-label='Full screen']").count() == 1, "full screen switch is in the menu")
    pg.click(".ts-page input[aria-label='Full screen']"); time.sleep(0.6)
    check(pg.evaluate("!!document.fullscreenElement"), "full screen switch goes full screen")
    pg.click(".ts-page input[aria-label='Full screen']"); time.sleep(0.6)
    check(not pg.evaluate("!!document.fullscreenElement"), "and back to a window")
    pg.goto("https://wake.local/?demo=1&screen=1#/settings"); time.sleep(1)
    check(pg.evaluate("location.hash") == "#/settings", "owner on a screen can open Settings")
    check(not errs, f"no errors {errs[:2]}")
    ctx.close()
    # A screen's own account (from QR setup): no Settings; brightness falls back to dimming without the helper.
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, color_scheme="dark")
    pg = ctx.new_page()
    pg.goto("https://wake.local/?demo=signedout&screen=1"); pg.wait_for_selector(".qr-box svg")
    pg.evaluate("localStorage.setItem('wakeDemoPairs', '{}')")
    link = pg.get_attribute(".qr-box", "data-link")
    ph = ctx.new_page(); ph.goto("https://wake.local/?demo=1&screen=0#/pair/" + link.split("#/pair/")[1]); ph.wait_for_selector("form.card button"); ph.click("form.card button[type=submit]"); ph.wait_for_selector("text=All set")
    pg.wait_for_selector(".tabbar", timeout=10000); time.sleep(0.6)
    pg.click("[aria-label='Screen settings']"); pg.wait_for_selector('.ts-page'); time.sleep(0.6)
    check(pg.locator(".ts-page a:has-text('Wake Settings')").count() == 0, "screen account: no Wake Settings link")
    check(pg.locator(".tabbar-wrap button[aria-label=Add]").count() == 0, "screen account: no + button")
    ctx.close()
    b.close()
print("FAILED: %s" % fails if fails else "ALL PASSED")
