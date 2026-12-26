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
    check(wait_for(pg, lambda: "Can't reach the hub" in pg.inner_text("#t"), 15), "hub gone: 'Can't reach the hub'")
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
    pg.evaluate("window.__wakeDemoDrop(60000)")
    check(wait_for(pg, lambda: pg.locator(".offline-cover").count() == 1, 7), "hub gone: cover after a few seconds")
    # The start page sends Wake back as ?screen=1&local=1 (no demo=1), so ending up there means it went through it.
    check(wait_for(pg, lambda: any(u.startswith("http://127.0.0.1:8765/") for u in navs) or ("local=1" in here(pg) and "demo=1" not in here(pg)), 30),
          f"after 20 s: hands over to the screen's own start page ({here(pg)[:45]})")
    check(not errs, f"no errors {errs[:2]}")
    ctx.close()
    b.close()
print("FAILED: %s" % fails if fails else "ALL PASSED")
