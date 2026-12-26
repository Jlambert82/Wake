// Wake on a wall screen (a Raspberry Pi with a touchscreen, opened as https://<hub>/?screen=1).
// - screen mode: no Settings or + menu, and lighter graphics for a small computer
// - setting a screen up by QR code instead of typing a password on it
// - "Can't reach the hub" while the connection is down, then carry on by itself

import { h, clear, icon, spinner, wakeLogo, toast, statusView } from "./ui.js?v=4.8.0";
import { theme, setTheme } from "./appearance.js?v=4.8.0";
import { brightnessId, appearanceId, orientationId, ORIENTATIONS, setScreenBrightness, setScreenAppearance, setScreenOrientation } from "./screens.js?v=4.8.0";
import { backdrop } from "./art.js?v=4.8.0";
import qrcode from "./vendor/qrcode.js?v=4.8.0";

const FLAG = "wakeScreen";
const ROOM = "wakeScreenRoom";
const NAME = "wakeScreenName";
const TAG = "wakeScreenTag";   // which screen this is in Home Assistant (see screens.js)
const LOCAL = "wakeScreenLocal";   // the Pi's own start page (helper.py), when Wake was opened from it
const LOCAL_PAGE = "http://127.0.0.1:8765/";

export function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch (_) { /* storage off */ }
  return null;
}

// Opened once with ?screen=1, a device stays a screen (the Pi always opens it that way anyway).
// ?screen=0 turns it back into a normal browser.
let screen = null;
export function isScreen() {
  if (screen !== null) return screen;
  const p = new URLSearchParams(location.search).get("screen");
  if (p === "1") store(FLAG, "1");
  if (p === "0") store(FLAG, null);
  screen = store(FLAG) === "1";
  // Opened from the Pi's own start page: it can take over when the network is gone.
  if (new URLSearchParams(location.search).get("local") === "1") store(LOCAL, "1");
  return screen;
}
const hasLocalPage = () => store(LOCAL) === "1";
export const screenRoom = () => store(ROOM);
export const screenName = () => store(NAME);
export const screenTag = () => store(TAG);

// ---------- QR codes ----------

// The QR code as a crisp SVG (black on white, with the standard quiet edge).
export function qrSvg(text) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const pad = 4;
  let d = "";
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) if (q.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${n + pad * 2} ${n + pad * 2}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR code");
  svg.innerHTML = `<rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/>`;
  return svg;
}

// ---------- the pairing key ----------
// The QR code holds a random key, after the # so it never reaches any server. The screen
// and the phone both work out the same short code from it (a hash), and the phone leaves the
// screen's sign-in with the hub under that code, locked with the key. The hub only ever
// holds a locked box it can't open, for 10 minutes at most.

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const validKey = (k) => /^[A-Za-z0-9_-]{43}$/.test(k || "");

export function newKey() { return b64(crypto.getRandomValues(new Uint8Array(32))); }
export async function pairId(key) { return b64(await crypto.subtle.digest("SHA-256", unb64(key))).slice(0, 22); }

async function aes(key, use) {
  return crypto.subtle.importKey("raw", unb64(key), "AES-GCM", false, [use]);
}
export async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(key, "encrypt"), new TextEncoder().encode(JSON.stringify(obj)));
  return b64([...iv, ...new Uint8Array(ct)]);
}
export async function unseal(key, blob) {
  const raw = unb64(blob);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, await aes(key, "decrypt"), raw.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
export const pairLink = (key) => `${location.origin}${location.pathname}#/pair/${key}`;

// ---------- the screen asks to be set up ----------

const CODE_MINUTES = 10;

export function pairScreen(root, hub, { onDone, onPassword, notice }) {
  let alive = true;
  let key, id, made;
  const qrBox = h("div", { class: "qr-box" });
  const status = h("p", { class: "pair-status", role: "status" });
  const passwordBtn = h("button", { class: "linkish", type: "button", onclick: () => { alive = false; onPassword(); } }, "Sign in with a password instead");
  // On a Pi, the Wi-Fi can be changed right here (before it's set up, or after a reset).
  const wifiBtn = h("button", { class: "linkish", type: "button", hidden: true, style: { marginLeft: "18px" },
    onclick: () => import("./views/thisscreen.js?v=4.8.0").then((m) => m.wifiSheet()) }, "Wi-Fi");
  helperGet("/info", 3000).then((i) => { if (i) { wifiBtn.hidden = false; wifiBtn.textContent = i.wifi ? `Wi-Fi: ${i.wifi.ssid}` : "Wi-Fi"; } });
  const card = h("div", { class: "onboard-card pair-card" },
    h("div", { class: "pair-logo" }, wakeLogo(64)),
    notice ? h("div", { class: "banner subtle", style: { textAlign: "left", marginBottom: "14px" } }, icon("info", 18), h("span", {}, notice)) : null,
    h("h1", {}, "Set up this screen"),
    h("p", { class: "lead" }, "Scan this code with the Wake app (Settings › Screens › Add a Screen) or your phone's camera, then choose the room."),
    qrBox, status,
    h("p", { class: "hint center" }, passwordBtn, wifiBtn));
  clear(root, h("div", { class: "onboard" }, backdrop(), card));

  const fresh = async () => {
    key = newKey();
    id = await pairId(key);
    made = Date.now();
    clear(qrBox, qrSvg(pairLink(key)));
    qrBox.dataset.link = pairLink(key);   // what the code says, for tests and screen readers
    setStatus("Waiting for your phone…");
  };
  const setStatus = (text, kind = "") => { status.className = `pair-status ${kind}`; clear(status, kind === "busy" ? h("span", { class: "spin small" }) : null, text); };

  const poll = async () => {
    if (!alive) return;
    if (Date.now() - made > CODE_MINUTES * 60e3) await fresh();
    try {
      const blob = await hub.pairGet(id);
      if (blob) {
        setStatus("Signing in…", "busy");
        const creds = await unseal(key, blob);
        hub.persist = true;
        const step = await hub.login(creds.u, creds.p);
        if (step.type !== "create_entry") throw new Error("The hub didn't accept the screen's sign-in. Scan the code again.");
        store(ROOM, creds.room || null);
        store(NAME, creds.name || null);
        store(TAG, creds.tag || null);
        alive = false;
        return onDone();
      }
      if (status.classList.contains("bad")) setStatus("Waiting for your phone…");
    } catch (e) {
      if (e?.name === "OperationError") { await fresh(); setStatus("That code didn't match. Scan the new one.", "bad"); }
      else setStatus(e?.status ? e.message : "Can't reach the hub. Trying again…", "bad");
    }
    setTimeout(poll, 2000);
  };
  if (!window.crypto?.subtle) {
    clear(qrBox);
    setStatus("This browser can't do QR setup. Sign in with a password instead.", "bad");
    return;
  }
  fresh().then(poll);
}

// ---------- "Can't reach the hub" ----------

// When the live connection drops:
// - after a moment, a small "Reconnecting…" pill (a short blip never covers the screen);
// - after 8 seconds, the calm status view. For the first minute it says it's reconnecting
//   (most often the hub is restarting or updating), then "Can't reach the hub". With no
//   network at all it says "No Wi-Fi".
// - A wall screen opened from the Pi's own start page hands over to it when there's no
//   network for 20 seconds (it can change the Wi-Fi), or the hub has been away for a minute.
// - Back again: everything fades away and the page refreshes quietly.
// - The hub no longer accepts this sign-in (the screen was removed): onSignedOut.
export function offlineWatch(hub, { onBack, onSignedOut }) {
  let pill = null, cover = null, timers = [], downSince = 0;
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const words = () => {
    const away = Date.now() - downSince;
    if (navigator.onLine === false) return { title: "No Wi-Fi", text: "This device isn't connected to a network. Wake carries on by itself when it's back." };
    if (away < 60000) return { title: "Reconnecting to the hub…", text: "If the hub is restarting or updating, this takes a minute or two." };
    return { title: "Can't reach the hub", text: "Check that the hub is plugged in and on the same Wi-Fi. Wake carries on by itself as soon as it's back." };
  };
  const refresh = () => { if (cover) cover.set(words()); };
  const showPill = () => {
    if (pill || cover) return;
    pill = h("div", { class: "reconnect-pill", role: "status" }, h("div", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), "Reconnecting…");
    document.body.append(pill);
  };
  const showCover = () => {
    if (cover) return;
    pill?.remove(); pill = null;
    cover = statusView(words());
    cover.classList.add("offline-cover");
    document.body.append(cover);
    const tick = setInterval(() => { if (!cover) return clearInterval(tick); refresh(); maybeHandOver(); }, 2000);
  };
  const maybeHandOver = () => {
    if (!isScreen() || !hasLocalPage()) return;
    const away = Date.now() - downSince;
    const after = Number(sessionStorage.getItem("wakeHandOverMs")) || 60000;   // tests make it shorter
    if ((navigator.onLine === false && away > 20000) || away > after) location.href = `${LOCAL_PAGE}?since=${downSince}`;
  };
  const clearAll = () => {
    timers.forEach(clearTimeout); timers = [];
    pill?.remove(); pill = null;
    if (cover) { const c = cover; cover = null; c.style.transition = "opacity .3s"; c.style.opacity = "0"; setTimeout(() => c.remove(), 320); }
  };
  window.addEventListener("offline", refresh);
  window.addEventListener("online", refresh);
  hub.onStatus((kind) => {
    if (kind === "signedout") { clearAll(); downSince = 0; return onSignedOut(); }
    if (kind === "down") {
      if (downSince) return;
      downSince = Date.now();
      later(1500, showPill);
      later(8000, showCover);
    } else {
      const was = downSince && Date.now() - downSince > 1500;
      downSince = 0;
      clearAll();
      if (was) onBack();
    }
  });
}

// ---------- the screen's own menu: appearance, brightness, full screen ----------

const HELPER = "http://127.0.0.1:8765";
export const DIM = "wakeDim";
export const FULL = "wakeFullscreen";
const TURNED = "wakeTurnSynced";

// Ask the Wake Screen helper on the Pi (helper.py) about the screen's real brightness.
// The helper only exists on a Pi set up with Wake Screen, which always opens Wake from its own
// start page (local=1). Elsewhere Wake doesn't knock on a door that isn't there.
export async function brightnessHelper(method, value) {
  if (!hasLocalPage()) return { kind: "none" };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(`${HELPER}/brightness`, {
      method, signal: ctl.signal, cache: "no-store",
      ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value }) } : {}),
    });
    return res.ok ? res.json() : { kind: "none" };
  } catch (_) { return { kind: "none" }; } finally { clearTimeout(t); }
}

// Anything else the helper knows (GET), with a short wait.
export async function helperGet(path, ms = 6000) {
  if (!hasLocalPage()) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(`${HELPER}${path}`, { signal: ctl.signal, cache: "no-store" });
    return res.ok ? res.json() : null;
  } catch (_) { return null; } finally { clearTimeout(t); }
}

// Which way up the picture is. Only the Pi's helper can turn it (and the touch with it); on
// other screens, the device itself decides.
export async function display(orientation) {
  if (!hasLocalPage()) return { can: false };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await fetch(`${HELPER}/display`, {
      method: orientation ? "POST" : "GET", signal: ctl.signal, cache: "no-store",
      ...(orientation ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orientation }) } : {}),
    });
    return res.ok ? res.json() : { can: false };
  } catch (_) { return { can: false }; } finally { clearTimeout(t); }
}
let turning = null;
async function applyOrientation(way) {
  if (!ORIENTATIONS.includes(way)) return;
  const now = await display();
  if (!now.can || now.orientation === way) return;
  if (turning === way) return;
  turning = way;
  try {
    const r = await display(way);
    if (r.can && r.touchChecked === false) touchCheck();
  } finally { turning = null; }
}

// Set the screen's brightness: its real backlight through the helper when it can, otherwise
// Wake dims the picture.
let brightKind = null;
async function applyBrightness(v) {
  if (brightKind === null) brightKind = (await brightnessHelper("GET")).kind || "none";
  if (brightKind === "none") { store(DIM, v >= 100 ? null : String(v)); applyDim(); }
  else { store(DIM, null); applyDim(); brightnessHelper("POST", v); }
}

// The screen follows its controls in Home Assistant (changed from the Wake app, this menu or a
// routine): brightness, Light / Dark, and which room it's in.
export async function followScreenControls(hub) {
  const tag = screenTag();
  if (!tag) return;
  const apply = (st) => {
    if (!st) return;
    if (st.entity_id === brightnessId(tag) && !isNaN(+st.state)) applyBrightness(+st.state);
    if (st.entity_id === appearanceId(tag) && ["Auto", "Light", "Dark"].includes(st.state)) {
      const want = st.state.toLowerCase();
      if (theme() !== want) setTheme(want);
    }
    if (st.entity_id === orientationId(tag) && synced) applyOrientation(st.state);
  };
  // The first time, the screen keeps the way up it already is (it may have been turned in the
  // Pi's own settings) and tells Home Assistant; from then on it follows the setting.
  let synced = store(TURNED) === tag;
  try {
    const [states, reg] = await Promise.all([hub.ws("get_states"), hub.ws("config/entity_registry/list")]);
    apply(states.find((s) => s.entity_id === brightnessId(tag)));
    apply(states.find((s) => s.entity_id === appearanceId(tag)));
    const turnState = states.find((s) => s.entity_id === orientationId(tag));
    if (!synced && turnState) {
      const now = await display();
      if (now.can && now.orientation !== turnState.state) await setScreenOrientation(hub, tag, now.orientation).catch(() => {});
      if (now.can) { store(TURNED, tag); synced = true; }
    }
    if (synced) apply(turnState);
    const e = reg.find((x) => x.entity_id === brightnessId(tag));
    if (e) { store(ROOM, e.area_id || null); store(NAME, (e.name || "").replace(/\s*brightness$/i, "") || screenName()); }
  } catch (_) { /* keep the last settings */ }
  hub.subscribeEvents("state_changed", (ev) => apply(ev?.data?.new_state)).catch(() => {});
}

// When the screen's real brightness can't be set, Wake dims the picture instead.
export function applyDim() {
  const v = Number(store(DIM) || 100);
  let veil = document.getElementById("wake-dim");
  if (v >= 100) { veil?.remove(); return; }
  if (!veil) { veil = h("div", { id: "wake-dim", "aria-hidden": "true" }); document.body.append(veil); }
  veil.style.opacity = String(((100 - v) / 100) * 0.85);
}

// Full screen is the person's choice. A browser only allows it after a tap, so when it's
// on, the first touch after Wake opens puts it back.
export const kiosk = () => !document.fullscreenElement && innerHeight >= window.screen.height - 2 && innerWidth >= window.screen.width - 2;
// ---------- links without the address bubble ----------
// Chromium shows a link's address at the bottom of the window while it's touched. A wall
// screen has no use for that, so its links become plain tappable elements.
export function hideLinkAddresses() {
  const swap = (a) => {
    const href = a.getAttribute("href");
    if (!href || !href.startsWith("#") || href === "#main") return;
    a.removeAttribute("href");
    a.dataset.href = href;
    if (!a.hasAttribute("role")) a.setAttribute("role", "link");
    if (!a.hasAttribute("tabindex")) a.tabIndex = 0;
  };
  const sweep = (node) => {
    if (node.nodeType !== 1) return;
    if (node.matches("a[href]")) swap(node);
    node.querySelectorAll?.("a[href]").forEach(swap);
  };
  sweep(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "attributes") swap(m.target);
      else m.addedNodes.forEach(sweep);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
  const follow = (el, e) => {
    if (e.defaultPrevented) return;
    const to = el.dataset.href;
    if (location.hash === to) window.dispatchEvent(new HashChangeEvent("hashchange"));
    else location.hash = to;
  };
  document.addEventListener("click", (e) => { const el = e.target.closest?.("a[data-href]"); if (el) setTimeout(() => follow(el, e)); });
  document.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const el = e.target.closest?.("a[data-href]"); if (el) follow(el, e); });
}

// ---------- touch the dot: lining touch up with the picture ----------
// After the picture turns, touches can land somewhere else (the desktop may or may not turn
// them itself). One tap on a dot shows how far off they are; the Pi's helper corrects it and
// remembers it. Any tap anywhere counts, so it works however wrong touch is.
export async function helperPost(path, body) {
  if (!hasLocalPage()) return null;
  try {
    const res = await fetch(`${HELPER}${path}`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    return res.ok ? res.json() : null;
  } catch (_) { return null; }
}
const SPOTS = [[0.2, 0.25], [0.75, 0.7], [0.25, 0.75], [0.8, 0.3]];
// Where a touch at (u, v) lands when it's off by k quarter turns (as the helper counts them).
const TURNS = [(u, v) => [u, v], (u, v) => [1 - v, u], (u, v) => [1 - u, 1 - v], (u, v) => [v, 1 - u]];
let checking = null;
export function touchCheck({ force = false } = {}) {
  if (checking) return checking;
  checking = new Promise((resolve) => {
    const dot = h("div", { class: "tc-dot", "aria-hidden": "true" }, h("i"));
    const title = h("h1", { class: "status-title" }, "Touch the dot");
    const text = h("p", { class: "status-text" }, "So taps land right where your finger is.");
    const skip = h("button", { class: "btn ghost small tc-skip", type: "button" }, "Skip");
    const layer = h("div", { class: "touch-check", role: "dialog", "aria-label": "Line up touch" },
      h("div", { class: "status-glow", "aria-hidden": "true" }),
      h("div", { class: "tc-words" }, title, text), dot, skip);
    document.body.append(layer);
    let round = 0, busyNow = false;
    const place = () => {
      const [u, v] = SPOTS[round % SPOTS.length];
      dot.style.left = `${u * 100}%`; dot.style.top = `${v * 100}%`;
      dot.classList.remove("hit"); void dot.offsetWidth; dot.classList.add("show");
    };
    const finish = (ok) => {
      layer.classList.add("leaving");
      setTimeout(() => layer.remove(), 300);
      checking = null;
      if (ok) toast("Touch is lined up");
      resolve(ok);
    };
    const giveUp = setTimeout(() => finish(false), 180000);   // nobody there: carry on as it is
    skip.addEventListener("click", (e) => { if (e.pointerType === "mouse" || e.detail === 0) { clearTimeout(giveUp); finish(false); } });
    layer.addEventListener("pointerdown", async (e) => {
      if (e.pointerType === "mouse" || busyNow) return;     // a mouse isn't affected by any of this
      e.preventDefault(); e.stopPropagation();
      busyNow = true;
      const [tu, tv] = SPOTS[round % SPOTS.length];
      const ou = e.clientX / innerWidth, ov = e.clientY / innerHeight;
      let best = 0, bestD = Infinity;
      TURNS.forEach((f, k) => { const [x, y] = f(tu, tv); const d = (x - ou) ** 2 + (y - ov) ** 2; if (d < bestD) { bestD = d; best = k; } });
      dot.classList.add("hit");
      await helperPost("/touch", { turn: best });
      round += 1;
      // A tap that lands on the dot means touch is right; otherwise it was just corrected: once more.
      if (best === 0) { clearTimeout(giveUp); busyNow = false; return finish(true); }
      if (round >= 5) { clearTimeout(giveUp); busyNow = false; return finish(false); }
      title.textContent = "Thanks. Now this one";
      text.textContent = "Touch was turned to match the picture. Touch this dot to check.";
      setTimeout(() => { busyNow = false; place(); }, 1200);   // labwc takes a moment to reload
    }, true);
    // nothing underneath gets the taps
    ["pointerup", "click", "touchstart", "touchend"].forEach((t) => layer.addEventListener(t, (e) => { if (!e.target.closest(".tc-skip") || e.pointerType !== "mouse") e.stopPropagation(); }, true));
    place();
  });
  return checking;
}

// After the picture turns (or when Wake opens on a screen that hasn't been checked that way up).
export async function checkTouchIfNeeded() {
  const r = await display();
  if (r.can && r.touchChecked === false) return touchCheck();
  return true;
}

export function setupFullscreen() {
  if (!document.fullscreenEnabled) return;
  const again = () => { if (store(FULL) === "1" && !document.fullscreenElement && !kiosk()) document.documentElement.requestFullscreen().catch(() => {}); };
  document.addEventListener("pointerdown", again, { once: true, capture: true });
}

// ---------- what the screen tells Home Assistant, and what it's asked to do ----------
// The screen reports itself in its info helper (so the Wake app can show versions, network
// and when it was last seen), listens for Restart / Check for updates pressed in the app, and
// installs updates at its chosen time every day.

export const WEB_VERSION = () => document.querySelector('script[src*="app.js"]')?.src.match(/v=([\d.]+)/)?.[1] || "";
const short = (t, n) => (t || "").slice(0, n);
let resetFlag = false;
export async function reportInfo(hub, extra = {}) {
  const tag = screenTag();
  if (!tag) return;
  const i = (await helperGet("/info")) || {};
  const info = {
    v: i.version || "", w: WEB_VERSION(), m: short((i.model || "").replace(/^Raspberry Pi /, "Pi "), 28), o: short((i.os || navigator.platform || "").replace(/ GNU\/Linux/, ""), 34),
    ip: i.ip || "", s: short(i.wifi?.ssid || "", 32), d: i.display?.size || `${window.screen.width}x${window.screen.height}`, t: Math.floor(Date.now() / 1000),
    ...(resetFlag ? { r: 1 } : {}), ...extra,
  };
  const { setScreenInfo } = await import("./screens.js?v=4.8.0");
  await setScreenInfo(hub, tag, info).catch(() => {});
}
export function markReset() { resetFlag = true; }

export async function updateScreenNow() {
  const r = await helperPost("/update");
  if (!r) return { ok: false, message: "This screen's software can't be updated from here (no Wake Screen helper)." };
  return r;
}

export const UPDATE_TIME = "wakeUpdateTime";
const LAST_AUTO = "wakeLastAutoUpdate";
export function screenUpdateTime() { return store(UPDATE_TIME) || "03:00"; }

export function screenDuties(hub) {
  const tag = screenTag();
  if (!tag) return;
  import("./screens.js?v=4.8.0").then(({ restartId, updateId, updateTimeId }) => {
    const ready = Date.now();
    hub.subscribeEvents("state_changed", async (ev) => {
      const id = ev?.data?.entity_id, st = ev?.data?.new_state, old = ev?.data?.old_state;
      if (!st || Date.now() - ready < 3000) return;
      if (id === updateTimeId(tag) && /^\d\d:\d\d/.test(st.state)) store(UPDATE_TIME, st.state.slice(0, 5));
      if (!old || old.state === st.state) return;
      if (id === restartId(tag)) { toast("Restarting this screen…"); setTimeout(() => helperPost("/restart", { what: "screen" }).then((r) => { if (!r?.ok) location.reload(); }), 800); }
      if (id === updateId(tag)) { const r = await updateScreenNow(); toast(r.message || "Checked for updates"); await reportInfo(hub); setTimeout(() => location.reload(), r.updated ? 4000 : 1500); }
    }).catch(() => {});
    hub.ws("get_states").then((all) => {
      const st = all.find((x) => x.entity_id === updateTimeId(tag));
      if (st && /^\d\d:\d\d/.test(st.state)) store(UPDATE_TIME, st.state.slice(0, 5));
    }).catch(() => {});
  });
  reportInfo(hub);
  setInterval(() => reportInfo(hub), 30 * 60 * 1000);
  // Every day at the chosen time: the newest screen software, then a fresh start of Wake (which
  // also picks up a newer Wake from the hub).
  setInterval(async () => {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const today = now.toDateString();
    if (hhmm !== screenUpdateTime() || store(LAST_AUTO) === today) return;
    store(LAST_AUTO, today);
    const r = await updateScreenNow();
    await reportInfo(hub);
    setTimeout(() => location.reload(), r.updated ? 5000 : 1000);
  }, 20000);
}
