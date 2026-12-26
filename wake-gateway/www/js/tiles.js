// Wake setup — GlassTile, Cube and CountBox from the app, plus the app's state wording.

import { h, icon, toast, KIND_STYLE } from "./ui.js?v=4.6.2";
import { groupById, isOn, canToggle, domainOf } from "./data.js?v=4.6.2";
import { formatState } from "./states.js?v=4.6.2";
import { deviceIconName, deviceIconFor, brandIcon } from "./icons.js?v=4.6.2";

// Link to an entity: its controls in the app, or its settings when you're in Settings.
export const entityHref = (id) => `${location.hash.startsWith("#/settings") ? "#/settings/entity/" : "#/entity/"}${encodeURIComponent(id)}`;

// The icon circle's colour when on: a light's own colour, or one colour per kind (glassColor).
export function itemColor(item) {
  const a = item.st?.attributes || {};
  if (item.domain === "light" && isOn(item.st) && Array.isArray(a.rgb_color) && a.color_mode && !["color_temp", "brightness", "onoff", "white"].includes(a.color_mode)) {
    return `rgb(${a.rgb_color.join(",")})`;
  }
  return groupById(item.group)?.color || KIND_STYLE[item.domain]?.[1] || "#30D158";
}
export function itemIcon(item) {
  return deviceIconName(item) || groupById(item.group)?.icon || KIND_STYLE[item.domain]?.[0] || "device";
}

// The app's displayState.
export function displayState(item) {
  const st = item.st;
  if (!st) return "Not responding";
  if (st.state === "unavailable") return "Not responding";
  if (st.state === "unknown" && !["scene", "script", "sensor", "binary_sensor", "button", "camera"].includes(item.domain)) return "Not responding";
  if (item.domain === "camera") return st.state === "recording" ? "Recording" : "Live";
  if (item.domain === "climate" && st.attributes?.current_temperature != null) {
    return `${Math.round(st.attributes.current_temperature)}° · ${cap(st.state)}`;
  }
  if (item.domain === "media_player") {
    const a = st.attributes || {};
    if (st.state === "off") return "Off";
    const app = a.app_name || a.media_title;
    if (st.state === "playing") return app ? `Playing · ${app}` : "Playing";
    if (st.state === "paused") return app ? `Paused · ${app}` : "Paused";
    return "Not playing";
  }
  return formatState(st);
}
const cap = (s) => String(s || "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function circle(item, size = 42) {
  const on = isOn(item.st);
  return h("span", { class: `kind-ic ${on ? "on" : ""}`, "aria-hidden": "true", style: { "--k": itemColor(item), width: `${size}px`, height: `${size}px` } },
    icon(itemIcon(item), Math.round(size * 0.43)));
}

// Switch something on or off, then read its new state back.
export async function power(hub, item, on) {
  const d = item.domain;
  const domain = d === "input_boolean" ? "input_boolean" : d;
  await hub.callService(domain, on ? "turn_on" : "turn_off", { entity_id: item.id });
}

export async function refreshItem(hub, item) {
  const states = await hub.ws("get_states");
  const fresh = states.find((s) => s.entity_id === item.id);
  if (fresh) item.st = fresh;
  return item;
}

// ---------- light memory ----------
// Each light's last colour and brightness, kept on this device, so turning it on shows
// that colour straight away instead of waiting for Home Assistant (like the app).
const MEMORY_KEY = "wakeLightMemory";
let memory = null;
const mem = () => { if (!memory) { try { memory = JSON.parse(localStorage.getItem(MEMORY_KEY) || "{}"); } catch (_) { memory = {}; } } return memory; };
export function remember(st) {
  const a = st?.attributes;
  if (!st?.entity_id?.startsWith("light.") || st.state !== "on" || !a) return;
  const keep = {};
  for (const k of ["brightness", "rgb_color", "hs_color", "color_mode", "color_temp_kelvin"]) if (a[k] != null) keep[k] = a[k];
  const m = mem();
  if (JSON.stringify(m[st.entity_id]) === JSON.stringify(keep)) return;
  m[st.entity_id] = keep;
  try { localStorage.setItem(MEMORY_KEY, JSON.stringify(m)); } catch (_) { /* storage full or off */ }
}
export const recall = (id) => mem()[id] || {};

// ---------- live updates ----------
// Everything on screen that shows a device registers here, and redraws when Home Assistant
// says it changed (from a phone, a switch on the wall, a routine). Cleared on every page change.
const watchers = new Map();
export function watch(id, fn) {
  if (!watchers.has(id)) watchers.set(id, new Set());
  watchers.get(id).add(fn);
}
export function clearWatchers() { watchers.clear(); }
export function startLive(hub) {
  return hub.subscribeEvents("state_changed", (ev) => {
    const d = ev?.data;
    const fns = d && watchers.get(d.entity_id);
    if (!fns || !d.new_state) return;
    for (const fn of fns) { try { fn(d.new_state); } catch (_) { /* keep going */ } }
  });
}

// One device on glass. Tap switches it (or opens it if it doesn't switch);
// press and hold, or the ⋯ button, opens all its controls.
export function tile(hub, item, { room, open } = {}) {
  const el = h("div", { class: "tile", role: "button", tabindex: "0", "data-id": item.id });
  const openIt = open || (() => { location.hash = `#/entity/${encodeURIComponent(item.id)}`; });
  const draw = () => {
    const on = isOn(item.st);
    if (on) remember(item.st);
    el.classList.toggle("on", on);
    el.classList.toggle("offline", item.st?.state === "unavailable");
    el.style.setProperty("--k", itemColor(item));
    el.setAttribute("aria-label", `${item.name}, ${displayState(item)}`);
    el.replaceChildren(
      circle(item),
      h("div", { class: "lines" },
        room ? h("span", { class: "rm" }, room) : null,
        h("span", { class: "nm" }, item.name),
        h("span", { class: "stt" }, displayState(item))),
      h("button", { class: "more", "aria-label": `All controls for ${item.name}`, onclick: (e) => { e.stopPropagation(); openIt(); } }, icon("more", 18)));
  };
  draw();
  watch(item.id, (st) => { item.st = st; draw(); });

  const toggle = async () => {
    if (!canToggle(item)) return openIt();
    const next = !isOn(item.st);
    // A light comes on in its last colour straight away, like the app.
    item.st = { ...item.st, state: next ? "on" : "off", attributes: { ...(item.st?.attributes || {}), ...(next && item.domain === "light" ? recall(item.id) : {}) } };
    draw();
    try { await power(hub, item, next); } catch (e) { toast(e.message, "error"); }
    setTimeout(async () => { try { await refreshItem(hub, item); draw(); } catch (_) { /* keep */ } }, 700);
  };

  // tap vs press-and-hold (0.35s, like the app). A finger that moves is scrolling the page,
  // not pressing the tile, so moving more than a few pixels cancels both.
  let timer = null;
  let held = false;
  let start = null;
  let moved = false;
  el.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".more")) return;
    held = false;
    moved = false;
    start = [e.clientX, e.clientY];
    clearTimeout(timer);
    timer = setTimeout(() => { if (moved) return; held = true; if (navigator.vibrate) navigator.vibrate(10); openIt(); }, 350);
  });
  el.addEventListener("pointermove", (e) => {
    if (!start || moved) return;
    if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 8) { moved = true; clearTimeout(timer); }
  });
  const cancel = () => { clearTimeout(timer); start = null; };
  el.addEventListener("pointerup", cancel);
  el.addEventListener("pointerleave", cancel);
  el.addEventListener("pointercancel", () => { moved = true; cancel(); });
  el.addEventListener("click", (e) => {
    if (e.target.closest(".more")) return;
    if (held) { held = false; return; }
    if (moved) { moved = false; return; }
    toggle();
  });
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); clearTimeout(timer); openIt(); });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
  });
  return el;
}

// A glass square: icon circle, caps title, short status (rooms and device kinds).
export function cube({ href, iconName, title, status, active, color, onclick }) {
  return h(href ? "a" : "button", { class: `cube ${active ? "on" : ""}`, href, onclick, style: { "--k": color || "transparent" } },
    h("span", { class: `kind-ic ${active ? "on" : ""}`, style: { "--k": color || "var(--off)" } }, icon(iconName, 20)),
    h("span", { class: "grow" }),
    h("span", { class: "t" }, title),
    status ? h("span", { class: "s" }, status) : null);
}

// A glass square with a line icon, a name and how many (Devices tab).
export function countBox({ href, iconName, title, count }) {
  return h("a", { class: "countbox", href, "aria-label": `${title}, ${count}` },
    h("span", { class: "top" }, icon(iconName, 28), h("span", { class: "n" }, String(count))),
    h("span", { class: "grow" }),
    h("span", { class: "t" }, title));
}

export const domainOfItem = (item) => domainOf(item.id);
