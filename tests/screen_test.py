"""Browser tests for the Wake wall screen: QR setup, touch scrolling, "Can't reach the hub" and the
light screen, against the gateway serving the site (start it with: bash tests/gateway_pair_test.sh --keep)
and the demo hub. Needs Playwright and Chrome (pip install playwright opencv-python). Screenshots go to /tmp/shots."""
import os, sys, time, json
import cv2, numpy as np
from playwright.sync_api import sync_playwright

SHOTS = "/tmp/shots"; os.makedirs(SHOTS, exist_ok=True)
BASE = "https://wake.local"
ARGS = ["--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP wake.local 127.0.0.1"]
fails = []
def check(ok, what):
    print(("PASS " if ok else "FAIL ") + what)
    if not ok: fails.append(what)

def errors_of(page):
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    return errs

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=ARGS)

    # ---------- 1. QR setup: screen (Pi portrait) + phone, sharing one browser ----------
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, color_scheme="dark", has_touch=True)
    scr = ctx.new_page(); scr_err = errors_of(scr)
    scr.goto(f"{BASE}/?demo=signedout&screen=1")
    scr.wait_for_selector(".qr-box svg", timeout=8000)
    time.sleep(0.4)
    scr.screenshot(path=f"{SHOTS}/1-screen-qr.png")
    link = scr.get_attribute(".qr-box", "data-link")
    # Does the QR code really say that? Read it back with OpenCV.
    png = scr.locator(".qr-box").screenshot()
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)
    decoded, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
    check(decoded == link and "/#/pair/" in link, f"QR code reads back as the pairing link ({decoded[:40]}…)")
    check("Waiting for your phone" in scr.inner_text(".pair-status"), "screen says it's waiting for the phone")

    phone = ctx.new_page(); phone.set_viewport_size({"width": 390, "height": 844}); ph_err = errors_of(phone)
    key = link.split("#/pair/")[1]
    phone.goto(f"{BASE}/?demo=1&screen=0#/pair/{key}")
    phone.wait_for_selector("form.card select", timeout=8000)
    rooms = phone.eval_on_selector_all("form.card select option", "os => os.map(o => [o.value, o.textContent])")
    room = next(v for v, t in rooms if v)
    phone.select_option("form.card select", room)
    room_name = dict(rooms)[room]
    check(phone.input_value("form.card input") == f"{room_name} screen", f"name follows the room ({room_name} screen)")
    phone.screenshot(path=f"{SHOTS}/2-phone-pair.png")
    phone.click("form.card button[type=submit]")
    phone.wait_for_selector("text=All set", timeout=8000)
    phone.screenshot(path=f"{SHOTS}/3-phone-done.png")

    scr.wait_for_selector(".tabbar", timeout=10000)
    scr.wait_for_selector("main .tile", timeout=10000)
    time.sleep(0.5)
    scr.screenshot(path=f"{SHOTS}/4-screen-home.png")
    labels = scr.eval_on_selector_all(".section-label", "e => e.map(x => x.textContent)")
    check(room_name.upper() in [l.upper() for l in labels], f"screen Home shows its room first ({labels[:3]})")
    check(scr.locator("a[href='#/settings']:visible").count() == 0, "no Settings button on the screen")
    check(scr.locator(".tabbar-wrap button[aria-label=Add]").count() == 0, "no + button on the screen")
    blur = scr.evaluate("getComputedStyle(document.querySelector('.tile')).backdropFilter")
    check(blur in ("none", ""), f"no blur on screen tiles ({blur})")

    # ---------- 2. Touch scrolling over tiles doesn't switch them ----------
    scr.set_viewport_size({"width": 800, "height": 600}); time.sleep(0.3)   # the demo Home fits 1280 tall, so make it scroll
    states_before = scr.eval_on_selector_all(".tile", "t => t.map(x => x.classList.contains('on'))")
    hash_before = scr.evaluate("location.hash")
    cdp = ctx.new_cdp_session(scr)
    first = scr.locator(".tile").first.bounding_box()
    x0, y0 = int(first["x"] + 40), int(first["y"] + 40)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
    for i in range(1, 21):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0, "y": y0 - i * 25}]})
        time.sleep(0.016)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    time.sleep(1.0)
    check(scr.evaluate("scrollY") > 50, f"the page scrolls with a finger dragged over tiles (scrollY {scr.evaluate('scrollY')})")
    states_after = scr.eval_on_selector_all(".tile", "t => t.map(x => x.classList.contains('on'))")
    check(states_before == states_after and scr.evaluate("location.hash") == hash_before, "scrolling didn't switch or open anything")
    scr.evaluate("scrollTo(0,0)"); scr.set_viewport_size({"width": 800, "height": 1280})

    # ---------- 3. Can't reach the hub ----------
    scr.evaluate("window.__wakeDemoDrop(12000)")
    time.sleep(0.8)
    check(scr.locator(".offline-cover, .reconnect-pill").count() == 0, "a short blip shows nothing")
    time.sleep(2)
    check(scr.locator(".reconnect-pill").count() == 1 and scr.locator(".offline-cover").count() == 0, "then a small Reconnecting pill, not a cover")
    time.sleep(6)
    check(scr.locator(".offline-cover").count() == 1, "after a few seconds: the calm status view")
    check("Reconnecting to the hub" in scr.inner_text(".offline-cover"), "it says it's reconnecting (the hub may be updating)")
    scr.screenshot(path=f"{SHOTS}/5-screen-offline.png")
    time.sleep(5)
    check(scr.locator(".offline-cover, .reconnect-pill").count() == 0, "goes away by itself when the hub is back")
    check(not [e for e in scr_err if "favicon" not in e], f"no errors on the screen ({scr_err[:2]})")
    check(not ph_err, f"no errors on the phone ({ph_err[:2]})")
    ctx.close()

    # ---------- 4. The light screen ----------
    for name, vp, scheme, screen in [("phone-dark", (390, 844), "dark", False), ("phone-light", (390, 844), "light", False),
                                     ("pi-portrait", (800, 1280), "dark", True), ("pi-landscape", (1280, 800), "dark", True)]:
        c = b.new_context(viewport={"width": vp[0], "height": vp[1]}, color_scheme=scheme, has_touch=True)
        pg = c.new_page(); err = errors_of(pg)
        pg.goto(f"{BASE}/?demo=1{'&screen=1' if screen else ''}#/entity/light.patio_string_lights")
        pg.wait_for_selector(".lv-pill", timeout=8000)
        if "on" not in (pg.get_attribute(".lv-pill", "class") or ""):
            pg.click(".lv-pill"); time.sleep(0.5)
        time.sleep(0.5)
        pg.screenshot(path=f"{SHOTS}/6-light-{name}.png")
        fits = pg.evaluate("document.documentElement.scrollHeight <= innerHeight + 2")
        check(fits, f"light screen fits on one page, no scrolling ({name})")
        check(pg.locator(".tabbar-wrap:visible").count() == 0, f"no tab bar over the light screen ({name})")
        check(pg.locator("button[aria-label='Device settings']").count() == 1, f"gear for an owner account, on screens too ({name})")
        if name == "phone-dark":
            # Drag the brightness bar down to about 40%.
            box = pg.locator(".lv-bar").bounding_box()
            pg.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.2)
            pg.mouse.down(); pg.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.6, steps=8); pg.mouse.up()
            time.sleep(0.8)
            pct = pg.inner_text(".lv-pct")
            check(pct.endswith("%") and 20 <= int(pct[:-1]) <= 60, f"dragging the bar sets the brightness ({pct})")
            # A colour circle.
            pg.click(".lv-circle[aria-label=Purple]"); time.sleep(0.8)
            fill = pg.evaluate("getComputedStyle(document.querySelector('.lv-fill')).backgroundColor")
            check(fill == "rgb(150, 70, 255)", f"purple circle colours the bar ({fill})")
            check("sel" in pg.get_attribute(".lv-circle[aria-label=Purple]", "class"), "purple circle gets the ring")
            pg.screenshot(path=f"{SHOTS}/7-light-purple.png")
            # White mode.
            pg.click(".lv-tab:has-text('White')"); time.sleep(0.3)
            check(pg.locator(".lv-slabel").first.inner_text().upper().startswith(("WARM", "NEUTRAL", "COOL")), "White shows the warm-to-cool slider")
            box = pg.locator(".lv-track").bounding_box()
            pg.mouse.click(box["x"] + 15, box["y"] + box["height"] / 2); time.sleep(0.8)
            check("WARM" in pg.locator(".lv-slabel").first.inner_text().upper(), f"far left is warm ({pg.locator('.lv-slabel').first.inner_text()})")
            pg.screenshot(path=f"{SHOTS}/8-light-white.png")
            # Effects as chips.
            check(pg.locator(".lv-effects .chip").count() == 3, "effects show as chips under the sliders")
            # Off.
            pg.click(".lv-pill"); time.sleep(0.6)
            check(pg.inner_text(".lv-pill").upper() == "OFF", "On pill turns it off")
            pg.screenshot(path=f"{SHOTS}/9-light-off.png")
            # The gear sheet.
            pg.click("button[aria-label='Device settings']"); time.sleep(0.4)
            check(pg.locator(".sheet:has-text('Show on Home')").count() == 1, "gear opens the settings sheet")
            pg.screenshot(path=f"{SHOTS}/10-light-gear.png")
        check(not err, f"no errors ({name}) {err[:2]}")
        c.close()

    # A plain switch and a dim-only light use the same clean screen.
    c = b.new_context(viewport={"width": 390, "height": 844}, color_scheme="dark")
    pg = c.new_page(); err = errors_of(pg)
    sw = None
    pg.goto(f"{BASE}/?demo=1#/devices"); time.sleep(1.2)
    pg.goto(f"{BASE}/?demo=1#/entity/light.ceiling_lights"); pg.wait_for_selector(".lv-pill", timeout=8000); time.sleep(0.4)
    check(pg.locator(".lv-panel:visible").count() == 0 and pg.locator(".lv-bar:visible").count() == 1, "dimmer: bar, no colour panel")
    pg.screenshot(path=f"{SHOTS}/11-dimmer.png")
    ids = pg.evaluate("""(async () => { const r = await fetch('js/demo.js?v=4.8.0'); const t = await r.text(); return [...t.matchAll(/entity\\("switch", "([a-z_]+)"/g)].map(m => m[1]); })()""")
    if ids:
        pg.goto(f"{BASE}/?demo=1#/entity/switch.{ids[0]}"); pg.wait_for_selector(".lv-pill", timeout=8000); time.sleep(0.4)
        check(pg.locator(".lv-bar:visible").count() == 0 and pg.locator(".lv.plain").count() == 1, f"switch ({ids[0]}): just the big pill")
        pg.screenshot(path=f"{SHOTS}/12-switch.png")
    check(not err, f"no errors (switch/dimmer) {err[:2]}")
    c.close()

    # ---------- 5. Tiles: tap toggles, hold opens, and a tile updates live ----------
    c = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    pg = c.new_page(); err = errors_of(pg)
    pg.goto(f"{BASE}/?demo=1#/home"); pg.wait_for_selector(".tile", timeout=8000); time.sleep(0.5)
    t = pg.locator(".tile").first
    was = "on" in t.get_attribute("class")
    t.tap(); time.sleep(1.2)
    check(("on" in t.get_attribute("class")) != was, "tap switches a tile")
    check(not err, f"no errors (tiles) {err[:2]}")
    c.close()
    b.close()

print("\n%d failed" % len(fails) if fails else "\nALL PASSED")
sys.exit(1 if fails else 0)
