"""The screen's own start page (helper.py) and what Wake does when a screen is removed or the
hub goes away. Needs the gateway (bash tests/gateway_pair_test.sh --keep), "127.0.0.1 wake.local"
in /etc/hosts, and the helper: (cd wake-screen && WAKE_HUB=https://wake.local python3 helper.py &)"""
import subprocess, time
from playwright.sync_api import sync_playwright
ARGS = ["--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP wake.local 127.0.0.1",
        "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults"]
fails = []
def check(ok, what): print(("PASS " if ok else "FAIL ") + what); ok or fails.append(what)
def here(pg):
    try: return pg.evaluate("location.href")
    except Exception: return ""
def wait_for(pg, fn, secs):
    t = time.time()
    while time.time() - t < secs:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.3)
    return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, color_scheme="dark")
    pg = ctx.new_page()
    # 1. Hub up: the start page opens Wake.
    pg.goto("http://127.0.0.1:8765/")
    check(wait_for(pg, lambda: here(pg).startswith("https://wake.local/?screen=1&local=1"), 10), f"start page opens Wake when the hub answers ({here(pg)[:50]})")
    # 2. Hub's Home Assistant down: "starting up".
    subprocess.run("pkill -f fake_ha.py", shell=True); time.sleep(0.5)
    pg.goto("http://127.0.0.1:8765/")
    check(wait_for(pg, lambda: "starting up" in pg.inner_text("#t"), 10), "Home Assistant down: 'The hub is starting up'")
    # 3. Gateway gone: "Can't reach the hub", with a Wi-Fi button.
    subprocess.run("nginx -s stop", shell=True); time.sleep(0.5)
    check(wait_for(pg, lambda: "Reconnecting to the hub" in pg.inner_text("#t"), 15), "hub gone: 'Reconnecting to the hub…' first (it may be updating)")
    pg.evaluate("away = Date.now() - 100000")
    check(wait_for(pg, lambda: "Can't reach the hub" in pg.inner_text("#t"), 15), "after 90 s: 'Can't reach the hub'")
    check(pg.is_visible("#wifiBtn"), "with a Wi-Fi button")
    pg.screenshot(path="/tmp/shots/start-cant-reach.png")
    pg.click("#wifiBtn")
    check(wait_for(pg, lambda: "network" in pg.inner_text("#wifiNote").lower(), 25), f"Wi-Fi picker opens ({pg.inner_text('#wifiNote')})")
    pg.screenshot(path="/tmp/shots/start-wifi.png")
    pg.click("#wifiDone")
    # 4. Hub back: Wake opens by itself.
    subprocess.run("python3 /tmp/wake-gw-test/fake_ha.py >/dev/null 2>&1 &", shell=True); subprocess.run("nginx", shell=True)
    check(wait_for(pg, lambda: here(pg).startswith("https://wake.local/"), 15), "hub back: Wake opens by itself")
    ctx.close()

    # 5. In Wake (demo hub): a removed screen goes back to its code, with a note.
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, color_scheme="dark")
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("https://wake.local/?demo=1&screen=1&local=1#/home"); pg.wait_for_selector("main .tile")
    pg.evaluate("window.__wakeDemoSignOut()")
    check(wait_for(pg, lambda: pg.locator(".qr-box svg").count() == 1, 8), "removed screen goes back to its setup code")
    check("was removed" in pg.inner_text(".pair-card"), "and says it was removed")
    check(pg.locator(".offline-cover").count() == 0, "not 'Can't reach the hub'")
    pg.screenshot(path="/tmp/shots/screen-removed.png")
    # 6. Hub gone for a while: hands over to the Pi's start page.
    pg.evaluate("sessionStorage.removeItem('wakeDemoSignedOut')")
    pg.goto("https://wake.local/?demo=1&screen=1#/home"); pg.wait_for_selector("main .tile")
    navs = []
    pg.on("framenavigated", lambda fr: navs.append(fr.url))
    pg.evaluate("sessionStorage.setItem('wakeHandOverMs', '15000')")
    pg.evaluate("window.__wakeDemoDrop(60000)")
    check(wait_for(pg, lambda: pg.locator(".offline-cover").count() == 1, 12), "hub gone: calm cover after a few seconds")
    # The start page sends Wake back as ?screen=1&local=1 (no demo=1), so ending up there means it went through it.
    check(wait_for(pg, lambda: any(u.startswith("http://127.0.0.1:8765/") for u in navs) or ("local=1" in here(pg) and "demo=1" not in here(pg)), 30),
          f"after a while: hands over to the screen's own start page ({here(pg)[:45]})")
    check(not errs, f"no errors {errs[:2]}")
    ctx.close()
    b.close()
print("FAILED: %s" % fails if fails else "ALL PASSED")

# ---------- removal on a real hub client, and the password page's way back ----------
TOKEN_KEY = "wakeTokens"
fails2 = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, color_scheme="dark")
    pg = ctx.new_page()
    # A screen whose sign-in the hub no longer accepts (the pretend Home Assistant says 401 to it).
    pg.goto("https://wake.local/img/wake.svg")
    pg.evaluate("""localStorage.setItem('wakeScreen', '1');
      localStorage.setItem(TOKEN_KEY_NAME, JSON.stringify({ [location.origin]: { access_token: 'removed', refresh_token: 'removed', expires: Date.now() + 3600e3, persist: true } }));""".replace("TOKEN_KEY_NAME", repr(TOKEN_KEY)))
    seen = []
    pg.goto("https://wake.local/?screen=1#/home")
    t0 = time.time()
    while time.time() - t0 < 12:
        try:
            if pg.locator(".offline-cover").count(): seen.append("cover")
            if pg.locator(".qr-box svg").count(): break
        except Exception: pass
        time.sleep(0.2)
    check(pg.locator(".qr-box svg").count() == 1, "a removed screen ends up at its setup code")
    check("cover" not in seen, "without showing 'Can't reach the hub' first")
    # The password page and back.
    pg.click("text=Sign in with a password instead")
    check(pg.locator("input[type=password]").count() == 1, "password page opens")
    pg.click("text=Set up with a code instead")
    check(pg.locator(".qr-box svg").count() == 1, "and 'Set up with a code instead' goes back to the code")
    b.close()
print("FAILED: %s" % fails if fails else "ALL PASSED")
