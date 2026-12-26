// A light or switch on one page, like the iPhone app's light screen (LightControls.swift):
// the name and room at the top, a wide ON pill, a tall bar that fills with the light's own
// colour, and a panel along the bottom with Color / White, colour circles and thin sliders.

import { h, clear, icon, toast, select, sheet } from "../ui.js?v=4.6.4";
import { loadAll, itemFor, GROUPS, automaticGroup, groupById, setPinned, setType, isOn } from "../data.js?v=4.6.4";
import { watch, remember, recall } from "../tiles.js?v=4.6.4";

// The app's eight quick colours. Purple is the app's own (150, 70, 255).
const QUICK = [
  ["Amber", [255, 176, 32]], ["Orange", [255, 120, 30]], ["Red", [255, 45, 45]], ["Pink", [255, 90, 170]],
  ["Purple", [150, 70, 255]], ["Blue", [40, 110, 255]], ["Teal", [0, 200, 190]], ["Green", [50, 215, 75]],
];
const COLOR_MODES = ["hs", "rgb", "rgbw", "rgbww", "xy"];

export function usesLightScreen(item) {
  return ["light", "switch", "input_boolean"].includes(item.domain);
}

export async function lightPage(ctx, entityId) {
  const { hub } = ctx;
  const data = await loadAll(hub);
  const item = itemFor(data, entityId);
  const roomName = data.areaName(item.area);
  ctx.fullscreen();

  let dragging = false;
  let mode = null;            // "color" | "white"
  let level = 0;              // 0–1 while dragging, otherwise from the light
  const a = () => item.st?.attributes || {};
  const modes = () => a().supported_color_modes || [];
  const isLight = item.domain === "light";
  const dimmable = () => isLight && (modes().some((m) => m !== "onoff") || a().brightness != null);
  const hasColor = () => isLight && modes().some((m) => COLOR_MODES.includes(m));
  const hasWhite = () => isLight && modes().includes("color_temp");
  const effects = () => (isLight ? a().effect_list || [] : []);
  const on = () => isOn(item.st);
  const offline = () => !item.st || item.st.state === "unavailable";
  const pct = () => (a().brightness != null ? Math.max(1, Math.round(a().brightness / 2.55)) : on() ? 100 : 0);

  const call = async (service, extra = {}) => {
    const domain = item.domain === "input_boolean" ? "input_boolean" : item.domain;
    try { await hub.callService(domain, service, { entity_id: item.id, ...extra }); }
    catch (e) { toast(e.message, "error"); }
  };
  // Show the change straight away; Home Assistant's own answer replaces it a moment later.
  const guess = (state, attrs = {}) => {
    item.st = { ...item.st, state, attributes: { ...a(), ...attrs } };
    draw();
  };

  // ---------- the pieces ----------
  const title = h("div", { class: "lv-title" });
  const pill = h("button", { class: "lv-pill", type: "button" });
  pill.addEventListener("click", () => {
    if (offline()) return;
    const next = !on();
    if (next && isLight) guess("on", recall(item.id));
    else guess(next ? "on" : "off");
    call(next ? "turn_on" : "turn_off");
    if (navigator.vibrate) navigator.vibrate(8);
  });

  const fill = h("div", { class: "lv-fill" }, h("i", { class: "lv-handle" }));
  const readout = h("span", { class: "lv-pct" });
  const bar = h("div", { class: "lv-bar", role: "slider", tabindex: "0", "aria-label": "Brightness", "aria-valuemin": "1", "aria-valuemax": "100" }, fill, readout);
  let startY = 0, startLevel = 0, barMoved = false;
  bar.addEventListener("pointerdown", (e) => {
    if (offline()) return;
    dragging = true;
    bar.setPointerCapture(e.pointerId);
    startY = e.clientY;
    startLevel = on() ? pct() / 100 : 0;
    level = startLevel;
    barMoved = false;
    bar.classList.add("drag");
  });
  bar.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    if (Math.abs(e.clientY - startY) > 3) barMoved = true;
    if (!barMoved) return;
    level = Math.min(1, Math.max(0.01, startLevel - (e.clientY - startY) / bar.clientHeight));
    drawBar(true);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    bar.classList.remove("drag");
    if (!barMoved) return drawBar();   // a tap, not a drag: nothing to change
    const p = Math.max(1, Math.round(level * 100));
    guess("on", { brightness: Math.round(p * 2.55) });
    call("turn_on", { brightness_pct: p });
  };
  bar.addEventListener("pointerup", endDrag);
  bar.addEventListener("pointercancel", endDrag);
  bar.addEventListener("keydown", (e) => {
    const step = { ArrowUp: 10, ArrowRight: 10, ArrowDown: -10, ArrowLeft: -10 }[e.key];
    if (!step) return;
    e.preventDefault();
    const p = Math.min(100, Math.max(1, (on() ? pct() : 0) + step));
    guess("on", { brightness: Math.round(p * 2.55) });
    call("turn_on", { brightness_pct: p });
  });

  const panel = h("section", { class: "lv-panel" });
  const center = h("div", { class: "lv-center" }, pill, bar);
  const body = h("div", { class: "lv-body" }, center, panel);

  // ---------- drawing ----------
  function tint() {
    const at = a();
    if (on() && Array.isArray(at.rgb_color) && at.color_mode && !["color_temp", "brightness", "onoff", "white"].includes(at.color_mode)) return `rgb(${at.rgb_color.join(",")})`;
    if (on() && at.color_mode === "color_temp" && at.color_temp_kelvin) return kelvinColor(at.color_temp_kelvin);
    return "var(--lv-white)";
  }
  function drawTitle() {
    clear(title, h("span", { class: "lv-name" }, item.name),
      offline() ? h("span", { class: "lv-room bad" }, "Not responding")
        : roomName ? h("span", { class: "lv-room" }, roomName) : null);
  }
  function drawPill() {
    pill.classList.toggle("on", on());
    pill.disabled = offline();
    pill.textContent = on() ? "On" : "Off";
    pill.setAttribute("aria-label", on() ? "Turn off" : "Turn on");
    pill.setAttribute("aria-pressed", on() ? "true" : "false");
  }
  function drawBar(live = false) {
    bar.hidden = !dimmable();
    const shown = live ? level : on() ? pct() / 100 : 0;
    fill.style.height = `${shown * 100}%`;
    fill.style.background = live && !on() ? "var(--lv-white)" : tint();
    fill.classList.toggle("lit", shown > 0.1);
    const p = Math.max(1, Math.round(shown * 100));
    readout.textContent = shown > 0 ? `${p}%` : "";
    readout.classList.toggle("low", shown < 0.12);
    bar.setAttribute("aria-valuenow", String(on() || live ? p : 0));
    bar.setAttribute("aria-valuetext", on() || live ? `${p} percent` : "Off");
  }
  function drawPanel() {
    const color = hasColor(), white = hasWhite(), fx = effects();
    if (!color && !white && !fx.length) { panel.hidden = true; body.classList.add("solo"); return; }
    panel.hidden = false;
    body.classList.remove("solo");
    if (!mode) mode = a().color_mode === "color_temp" || !color ? "white" : "color";
    if (mode === "color" && !color) mode = "white";
    if (mode === "white" && !white) mode = "color";
    const tab = (id, label, dotClass) => h("button", { class: `lv-tab ${mode === id ? "sel" : ""}`, type: "button", "aria-pressed": mode === id ? "true" : "false",
      onclick: () => { mode = id; drawPanel(); } }, h("i", { class: `lv-dot ${dotClass}` }), label);
    clear(panel,
      color || white ? h("div", { class: "lv-tabs" },
        color ? tab("color", "Color", "hue") : h("span"),
        white ? tab("white", "White", "temp") : h("span")) : null,
      mode === "color" && color ? colorControls() : null,
      mode === "white" && white ? whiteControls() : null,
      fx.length ? effectsRow(fx) : null);
  }
  function draw() {
    drawTitle(); drawPill(); if (!dragging) drawBar(); drawPanel();
    if (on()) remember(item.st);
  }

  // ---------- Effects: one row you can swipe through; a long list also gets a searchable sheet ----------
  function effectsRow(fx) {
    const current = a().effect;
    const choose = (name) => { guess("on", { effect: name }); call("turn_on", { effect: name }); };
    const chip = (name) => h("button", { class: `chip ${current === name ? "on" : ""}`, type: "button", onclick: () => choose(name) }, name);
    const many = fx.length > 8;
    // The one that's on comes first, so it's always in sight.
    const order = current && fx.includes(current) ? [current, ...fx.filter((n) => n !== current)] : fx;
    const row = h("div", { class: `lv-effects${many ? " scroll" : ""}`, role: "group", "aria-label": "Effects" },
      many ? h("button", { class: "chip all", type: "button", "aria-label": `All ${fx.length} effects`, onclick: () => effectsSheet(fx, choose) }, icon("search", 15), `All ${fx.length}`) : null,
      order.map(chip));
    return h("div", { class: "lv-fx" }, h("span", { class: "caps lv-slabel" }, "Effects"), row);
  }
  function effectsSheet(fx, choose) {
    const s = sheet("Effects");
    const search = h("input", { type: "search", placeholder: "Search effects", "aria-label": "Search effects" });
    const list = h("div", { class: "lv-fx-list" });
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const hits = fx.filter((n) => n.toLowerCase().includes(q));
      clear(list, hits.length ? hits.map((name) => h("button", { class: `chip ${a().effect === name ? "on" : ""}`, type: "button", onclick: () => { choose(name); s.close(); } }, name))
        : h("p", { class: "muted" }, "No effects match."));
    };
    search.addEventListener("input", draw);
    draw();
    s.body.append(h("div", { class: "search", style: { marginBottom: "14px" } }, icon("search", 18), search), list);
  }

  // ---------- Color: quick circles, then Hue and Saturation ----------
  function colorControls() {
    const [hue, sat] = currentHs();
    const rgbNow = on() ? a().rgb_color : null;
    const circles = h("div", { class: "lv-circles" }, QUICK.map(([name, rgb]) => {
      const sel = rgbNow && a().color_mode !== "color_temp" && near(rgbNow, rgb);
      return h("button", { class: `lv-circle ${sel ? "sel" : ""}`, type: "button", "aria-label": name, style: { "--c": `rgb(${rgb.join(",")})` },
        onclick: () => { guess("on", { rgb_color: rgb, hs_color: rgbToHs(rgb), color_mode: "hs" }); call("turn_on", { rgb_color: rgb }); } });
    }));
    let h2 = hue, s2 = sat;
    const send = throttle(() => call("turn_on", { hs_color: [Math.round(h2), Math.round(s2)] }), 300);
    const hueS = slider("Hue", hue / 360, "linear-gradient(90deg, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00)",
      () => `hsl(${h2} 100% 50%)`, (v, done) => { h2 = v * 360; satS.setTrack(satTrack(h2)); satS.setKnob(hsl(h2, s2)); send(done); if (done) guess("on", { hs_color: [h2, s2], rgb_color: hsToRgb([h2, s2]), color_mode: "hs" }); });
    const satTrack = (x) => `linear-gradient(90deg, #fff, hsl(${x} 100% 50%))`;
    const satS = slider("Saturation", sat / 100, satTrack(hue), () => hsl(h2, s2),
      (v, done) => { s2 = v * 100; send(done); if (done) guess("on", { hs_color: [h2, s2], rgb_color: hsToRgb([h2, s2]), color_mode: "hs" }); });
    return [circles, hueS.el, satS.el];
  }

  // ---------- White: warm to cool ----------
  function whiteControls() {
    const min = a().min_color_temp_kelvin || 2000, max = a().max_color_temp_kelvin || 6500;
    let k = a().color_mode === "color_temp" && a().color_temp_kelvin ? a().color_temp_kelvin : Math.round((min + max) / 2);
    const label = () => `${k < 3300 ? "Warm" : k < 5000 ? "Neutral" : "Cool"} · ${Math.round(k / 100) * 100}K`;
    const send = throttle(() => call("turn_on", { color_temp_kelvin: Math.round(k) }), 300);
    const s = slider(label(), (k - min) / (max - min), "linear-gradient(90deg, #FFB56B, #fff 50%, #CFE6FF)", () => "#8E8E93",
      (v, done) => { k = min + v * (max - min); s.setLabel(label()); send(done); if (done) guess("on", { color_temp_kelvin: Math.round(k), color_mode: "color_temp" }); });
    return s.el;
  }

  // A thin-line slider with a centred caps label, like LightSlider in the app.
  function slider(label, value, track, knobColor, onChange) {
    const lab = h("span", { class: "caps lv-slabel" }, label);
    const knob = h("i", { class: "lv-knob" });
    const line = h("div", { class: "lv-track" }, h("i", { class: "lv-line" }), knob);
    const el = h("div", { class: "lv-slider", role: "slider", tabindex: "0", "aria-label": label }, lab, line);
    const lineEl = line.firstChild;
    lineEl.style.background = track;
    let v = Math.min(1, Math.max(0, value));
    const place = () => { knob.style.left = `calc(${v * 100}% - ${v * 26}px)`; knob.style.background = knobColor(); el.setAttribute("aria-valuenow", String(Math.round(v * 100))); };
    place();
    let active = false;
    const at = (e) => { const r = line.getBoundingClientRect(); v = Math.min(1, Math.max(0, (e.clientX - r.left - 13) / Math.max(1, r.width - 26))); };
    line.addEventListener("pointerdown", (e) => { active = true; dragging = true; line.setPointerCapture(e.pointerId); at(e); place(); onChange(v, false); place(); });
    line.addEventListener("pointermove", (e) => { if (!active) return; at(e); onChange(v, false); place(); });
    const end = () => { if (!active) return; active = false; dragging = false; onChange(v, true); };
    line.addEventListener("pointerup", end);
    line.addEventListener("pointercancel", end);
    el.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key];
      if (!step) return;
      e.preventDefault();
      v = Math.min(1, Math.max(0, v + step)); onChange(v, true); place();
    });
    return { el, setTrack: (t) => { lineEl.style.background = t; }, setKnob: (c) => { knob.style.background = c; }, setLabel: (t) => { lab.textContent = t; el.setAttribute("aria-label", t); } };
  }

  function currentHs() {
    if (Array.isArray(a().hs_color)) return a().hs_color;
    if (Array.isArray(a().rgb_color)) return rgbToHs(a().rgb_color);
    return [30, 70];
  }

  // ---------- the frame: back, name, settings ----------
  const back = h("button", { class: "lv-icon", type: "button", "aria-label": "Back", onclick: () => ctx.back() }, icon("left", 22));
  const gear = !ctx.locked && item.reg ? h("button", { class: "lv-icon", type: "button", "aria-label": "Device settings", onclick: () => settingsSheet(ctx, data, item) }, icon("settings", 21)) : h("span", { class: "lv-icon" });
  const head = h("header", { class: "lv-head" }, back, title, gear);

  watch(item.id, (st) => { item.st = st; if (!dragging) draw(); });
  draw();
  return h("div", { class: `lv ${isLight ? "" : "plain"}` }, head, body);
}

// The gear: the same few settings as the app's sheet.
function settingsSheet(ctx, data, item) {
  const { hub } = ctx;
  const s = sheet(item.name);
  const pin = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Show on Home", checked: item.pinned });
  pin.addEventListener("change", async () => {
    try {
      await setPinned(hub, data, item, pin.checked);
      item.pinned = pin.checked;
      item.reg.labels = (await hub.ws("config/entity_registry/list")).find((e) => e.entity_id === item.id)?.labels || item.reg.labels;
      toast(pin.checked ? "Shows on Home" : "Taken off Home");
    } catch (e) { pin.checked = !pin.checked; toast(e.message, "error"); }
  });
  const auto = automaticGroup({ ...item, reg: { ...item.reg, labels: [] } });
  const type = select([["", `Automatic${auto ? ` (${groupById(auto).title})` : ""}`], ...GROUPS.map((g) => [g.id, g.title])], item.chosenType);
  type.setAttribute("aria-label", "Shows in Wake as");
  type.addEventListener("change", async () => {
    try {
      await setType(hub, data, item, type.value || null);
      item.reg.labels = (await hub.ws("config/entity_registry/list")).find((e) => e.entity_id === item.id)?.labels || item.reg.labels;
      toast(type.value ? `Shows with ${groupById(type.value).title}` : "Back to automatic");
    } catch (e) { toast(e.message, "error"); }
  });
  s.body.append(h("section", { class: "group glass" },
    h("div", { class: "gr" }, h("span", { class: "ri" }, icon("star", 16)), h("span", { class: "lbl" }, "Show on Home"), pin),
    h("div", { class: "gr" }, h("span", { class: "ri" }, icon("layers", 16)), h("span", { class: "lbl" }, "Shows in Wake as"), type),
    h("a", { class: "gr", href: `#/settings/entity/${encodeURIComponent(item.id)}`, onclick: () => s.close() }, h("span", { class: "ri" }, icon("settings", 16)),
      h("span", { class: "lbl" }, "Name, room, icon and more"), icon("chevron", 18)),
    h("a", { class: "gr", href: "#/activity", onclick: () => s.close() }, h("span", { class: "ri" }, icon("clock", 16)),
      h("span", { class: "lbl" }, "History"), icon("chevron", 18))));
}

// ---------- colour helpers ----------
function near(a, b) { return Array.isArray(a) && a.every((v, i) => Math.abs(v - b[i]) < 24); }
const hsl = (hue, sat) => `hsl(${hue} ${sat}% ${100 - sat / 2}%)`;
export function hsToRgb([hue, sat]) {
  const s = sat / 100, f = (n) => { const k = (n + hue / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
export function rgbToHs([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hue = 0;
  if (d) hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round((hue * 60 + 360) % 360), mx ? Math.round((d / mx) * 100) : 0];
}
// Roughly how a white light looks at this colour temperature (for the bar's fill).
function kelvinColor(k) {
  const t = Math.min(1, Math.max(0, (k - 2000) / 4500));
  const mix = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${mix(255, 225)},${mix(196, 236)},${mix(128, 255)})`;
}
// Send at most every `ms` while dragging, and always once when you let go.
function throttle(fn, ms) {
  let last = 0, timer = null;
  return (done) => {
    clearTimeout(timer);
    const now = Date.now();
    if (done || now - last > ms) { last = now; fn(); }
    else timer = setTimeout(() => { last = Date.now(); fn(); }, ms - (now - last));
  };
}
