// Wake on a wall screen (a Raspberry Pi with a touchscreen, opened as https://<hub>/?screen=1).
// - screen mode: no Settings or + menu, and lighter graphics for a small computer
// - setting a screen up by QR code instead of typing a password on it
// - "Can't reach the hub" while the connection is down, then carry on by itself

import { h, clear, icon, spinner, wakeLogo } from "./ui.js?v=4.5.0";
import { backdrop } from "./art.js?v=4.5.0";
import qrcode from "./vendor/qrcode.js?v=4.5.0";

const FLAG = "wakeScreen";
const ROOM = "wakeScreenRoom";
const NAME = "wakeScreenName";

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
  return screen;
}
export const screenRoom = () => store(ROOM);
export const screenName = () => store(NAME);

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

export function pairScreen(root, hub, { onDone, onPassword }) {
  let alive = true;
  let key, id, made;
  const qrBox = h("div", { class: "qr-box" });
  const status = h("p", { class: "pair-status", role: "status" });
  const passwordBtn = h("button", { class: "linkish", type: "button", onclick: () => { alive = false; onPassword(); } }, "Sign in with a password instead");
  const card = h("div", { class: "onboard-card pair-card" },
    h("div", { class: "pair-logo" }, wakeLogo(64)),
    h("h1", {}, "Set up this screen"),
    h("p", { class: "lead" }, "Point your phone's camera at this code, then choose the room. You'll need to be signed in to Wake as the home's owner."),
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
export function offlineWatch(hub, onBack) {
  let timer = null;
  let cover = null;
  let downSince = 0;
  const show = () => {
    cover = h("div", { class: "offline-cover", role: "alertdialog", "aria-live": "assertive", "aria-label": "Can't reach the hub" },
      h("div", { class: "offline-card" },
        wakeLogo(58),
        h("h2", {}, "Can't reach the hub"),
        h("p", { class: "muted" }, "Check that the hub is plugged in and your Wi-Fi is working. Wake carries on by itself as soon as the hub is back."),
        spinner("Trying again…")));
    document.body.append(cover);
  };
  hub.onStatus((kind) => {
    if (kind === "down") {
      if (!downSince) downSince = Date.now();
      if (!timer && !cover) timer = setTimeout(show, 4000);
    } else {
      clearTimeout(timer); timer = null;
      const was = !!cover || (downSince && Date.now() - downSince > 1500);
      downSince = 0;
      if (cover) { cover.remove(); cover = null; }
      if (was) onBack();
    }
  });
}
