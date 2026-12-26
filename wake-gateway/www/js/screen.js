// Wake on a wall screen (a Raspberry Pi with a touchscreen, opened as https://<hub>/?screen=1).
// - screen mode: no Settings or + menu, and lighter graphics for a small computer
// - setting a screen up by QR code instead of typing a password on it
// - "Can't reach the hub" while the connection is down, then carry on by itself

import { h, clear, icon, spinner, wakeLogo, sheet, toast } from "./ui.js?v=4.6.1";
import { theme, setTheme } from "./appearance.js?v=4.6.1";
import { brightnessId, appearanceId, setScreenBrightness, setScreenAppearance } from "./screens.js?v=4.6.1";
import { backdrop } from "./art.js?v=4.6.1";
import qrcode from "./vendor/qrcode.js?v=4.6.1";

const FLAG = "wakeScreen";
const ROOM = "wakeScreenRoom";
const NAME = "wakeScreenName";
const TAG = "wakeScreenTag";   // which screen this is in Home Assistant (see screens.js)
const LOCAL = "wakeScreenLocal";   // the Pi's own start page (helper.py), when Wake was opened from it
const LOCAL_PAGE = "http://127.0.0.1:8765/";

function store(key, value) {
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
  const card = h("div", { class: "onboard-card pair-card" },
    h("div", { class: "pair-logo" }, wakeLogo(64)),
    notice ? h("div", { class: "banner subtle", style: { textAlign: "left", marginBottom: "14px" } }, icon("info", 18), h("span", {}, notice)) : null,
    h("h1", {}, "Set up this screen"),
    h("p", { class: "lead" }, "Scan this code with the Wake app (Settings › Screens › Add a Screen) or your phone's camera, then choose the room."),
    qrBox, status,
    h("p", { class: "hint center" }, passwordBtn));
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

// Covers the page while the live connection is down for more than a few seconds,
// and goes away by itself when the hub is back (then the page is reloaded with fresh states).
// - No network at all: says so ("No Wi-Fi") instead of blaming the hub.
// - On a wall screen opened from the Pi's own start page: after 20 seconds it hands over to
//   that page, which keeps working without the hub and can change the Wi-Fi.
// - The hub no longer accepts this sign-in (the screen was removed): onSignedOut.
export function offlineWatch(hub, { onBack, onSignedOut }) {
  let timer = null;
  let handover = null;
  let cover = null;
  let downSince = 0;
  const words = () => navigator.onLine === false
    ? ["No Wi-Fi", "This device isn't connected to a network. Wake carries on by itself when it's back."]
    : ["Can't reach the hub", "Check that the hub is plugged in and your Wi-Fi is working. Wake carries on by itself as soon as the hub is back."];
  const title = h("h2", {});
  const text = h("p", { class: "muted" });
  const draw = () => { const [t, p] = words(); title.textContent = t; text.textContent = p; if (cover) cover.setAttribute("aria-label", t); };
  const show = () => {
    cover = h("div", { class: "offline-cover", role: "alertdialog", "aria-live": "assertive" },
      h("div", { class: "offline-card" }, wakeLogo(58), title, text, spinner("Trying again…")));
    draw();
    document.body.append(cover);
    if (isScreen() && hasLocalPage()) handover = setTimeout(() => { location.href = LOCAL_PAGE; }, 20000);
  };
  window.addEventListener("offline", draw);
  window.addEventListener("online", draw);
  const hide = () => {
    clearTimeout(timer); timer = null;
    clearTimeout(handover); handover = null;
    if (cover) { cover.remove(); cover = null; }
  };
  hub.onStatus((kind) => {
    if (kind === "signedout") { hide(); downSince = 0; return onSignedOut(); }
    if (kind === "down") {
      if (!downSince) downSince = Date.now();
      if (!timer && !cover) timer = setTimeout(show, 4000);
    } else {
      const was = !!cover || (downSince && Date.now() - downSince > 1500);
      downSince = 0;
      hide();
      if (was) onBack();
    }
  });
}

// ---------- the screen's own menu: appearance, brightness, full screen ----------

const HELPER = "http://127.0.0.1:8765";
const DIM = "wakeDim";
const FULL = "wakeFullscreen";

// Ask the Wake Screen helper on the Pi (helper.py) about the screen's real brightness.
async function helper(method, value) {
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

// Set the screen's brightness: its real backlight through the helper when it can, otherwise
// Wake dims the picture.
let brightKind = null;
async function applyBrightness(v) {
  if (brightKind === null) brightKind = (await helper("GET")).kind || "none";
  if (brightKind === "none") { store(DIM, v >= 100 ? null : String(v)); applyDim(); }
  else { store(DIM, null); applyDim(); helper("POST", v); }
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
  };
  try {
    const [states, reg] = await Promise.all([hub.ws("get_states"), hub.ws("config/entity_registry/list")]);
    apply(states.find((s) => s.entity_id === brightnessId(tag)));
    apply(states.find((s) => s.entity_id === appearanceId(tag)));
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
const kiosk = () => !document.fullscreenElement && innerHeight >= screen.height - 2 && innerWidth >= screen.width - 2;
export function setupFullscreen() {
  if (!document.fullscreenEnabled) return;
  const again = () => { if (store(FULL) === "1" && !document.fullscreenElement && !kiosk()) document.documentElement.requestFullscreen().catch(() => {}); };
  document.addEventListener("pointerdown", again, { once: true, capture: true });
}

export function screenMenu({ hub, admin, onSignOut }) {
  const s = sheet(screenName() || "This screen");
  const tag = screenTag();
  // Appearance
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Appearance" },
    [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(([v, label]) => {
      const r = h("input", { type: "radio", name: "wake-theme", value: v, checked: theme() === v });
      r.addEventListener("change", () => { setTheme(v); if (tag) setScreenAppearance(hub, tag, v[0].toUpperCase() + v.slice(1)).catch(() => {}); });
      return h("label", {}, r, h("span", {}, label));
    }));
  // Brightness
  const range = h("input", { type: "range", min: "5", max: "100", step: "1", value: store(DIM) || "100", "aria-label": "Brightness", disabled: true });
  const note = h("small", { class: "muted" }, "Checking this screen…");
  let kind = "none";
  helper("GET").then((r) => {
    kind = r.kind || "none";
    range.disabled = false;
    if (kind !== "none" && r.value != null) range.value = String(r.value);
    note.textContent = kind === "backlight" ? "Sets the screen's own backlight."
      : kind === "ddc" ? "Sets the monitor's own brightness. It can take a second to follow."
        : "This screen's own brightness can't be set from Wake, so Wake dims the picture instead.";
  });
  let pending = null;
  range.addEventListener("input", () => {
    const v = Number(range.value);
    if (kind === "none") { store(DIM, v >= 100 ? null : String(v)); applyDim(); }
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (kind !== "none") helper("POST", v);
      if (tag) setScreenBrightness(hub, tag, v).catch(() => {});   // so the Wake app shows it too
    }, 150);
  });
  // Full screen
  const canFull = document.fullscreenEnabled && !kiosk();
  const full = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Full screen", checked: !!document.fullscreenElement || store(FULL) === "1" });
  full.addEventListener("change", async () => {
    store(FULL, full.checked ? "1" : null);
    try {
      if (full.checked && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!full.checked && document.fullscreenElement) await document.exitFullscreen();
    } catch (_) { toast("Couldn't change full screen here", "error"); }
  });

  s.body.append(
    h("section", { class: "group glass" },
      h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Appearance"), seg),
      h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Brightness"), range, note),
      canFull ? h("div", { class: "gr" }, h("span", { class: "ri" }, icon("grid", 16)), h("span", { class: "lbl" }, "Full screen", h("small", {}, "Hide the Pi's desktop and title bar")), full) : null),
    h("section", { class: "group glass" },
      admin ? h("a", { class: "gr", href: "#/settings", onclick: () => s.close() }, h("span", { class: "ri" }, icon("settings", 16)), h("span", { class: "lbl" }, "Wake Settings"), icon("chevron", 18)) : null,
      !admin ? h("div", { class: "gr" }, h("span", { class: "ri" }, icon("settings", 16)), h("span", { class: "lbl" }, "Wake Settings", h("small", {}, "Change this screen from the Wake app, or sign out here and sign in as an owner."))) : null,
      h("button", { class: "gr danger", type: "button", onclick: () => { s.close(); onSignOut(); } }, "Sign out of this screen")));
}
