// One entity, full screen: all its controls, then the same settings Home Assistant has
// (name, icon, entity ID, area, labels, voice assistants, enabled, visible, delete), plus Wake's own.

import { h, clear, icon, toast, busy, select, confirmSheet, empty, caps } from "../ui.js?v=4.5.0";
import { loadAll, itemFor, GROUPS, automaticGroup, groupById, setPinned, setType, isOn, PINNED, typeLabel, isSpeakerDuplicate } from "../data.js?v=4.5.0";
import { deviceName, integrationNames } from "../store.js?v=4.5.0";
import { circle, displayState, itemColor, refreshItem, entityHref } from "../tiles.js?v=4.5.0";
import { formatState } from "../states.js?v=4.5.0";
import { lightPage } from "./light.js?v=4.5.0";
import { isScreen } from "../screen.js?v=4.5.0";

const SHOW_AS = {
  binary_sensor: [["", "Default"], ["door", "Door"], ["window", "Window"], ["garage_door", "Garage door"], ["opening", "Opening"], ["motion", "Motion"],
    ["occupancy", "Occupancy"], ["presence", "Presence"], ["moisture", "Moisture"], ["smoke", "Smoke"], ["gas", "Gas"], ["vibration", "Vibration"],
    ["plug", "Plug"], ["lock", "Lock"], ["light", "Light"], ["power", "Power"], ["problem", "Problem"], ["safety", "Safety"], ["tamper", "Tamper"]],
  cover: [["", "Default"], ["blind", "Blind"], ["shade", "Shade"], ["curtain", "Curtain"], ["shutter", "Shutter"], ["awning", "Awning"],
    ["garage", "Garage door"], ["gate", "Gate"], ["door", "Door"], ["window", "Window"], ["damper", "Damper"]],
  switch: [["", "Default"], ["switch", "Switch"], ["outlet", "Outlet"]],
};

// mode "app": controls and Wake's own options. mode "settings": all of Home Assistant's settings for it.
export async function entityPage(ctx, entityId, mode = "app") {
  const { hub } = ctx;
  // Lights and switches get the app's own one-page screen.
  if (mode === "app" && ["light", "switch", "input_boolean"].includes(entityId.split(".")[0])) return lightPage(ctx, entityId);
  const [data, nameOf, exposed] = await Promise.all([
    loadAll(hub), integrationNames(hub),
    hub.ws("homeassistant/expose_entity/list").then((r) => r?.exposed_entities || {}).catch(() => null),
  ]);
  if (!data.stateOf.has(entityId) && !data.regOf.has(entityId)) {
    return empty("device", "Not found", "This may have been removed or renamed in Home Assistant.");
  }
  const item = itemFor(data, entityId);
  const reg = item.reg;
  const dev = item.device;
  const roomName = data.areaName(item.area);

  // ---------- controls ----------
  const hero = h("section", { class: "hero glass" });
  const drawHero = () => clear(hero,
    controlFor(hub, item, async () => { await refreshItem(hub, item); drawHero(); }));
  drawHero();

  const head = h("header", { class: "detail-head" },
    h("div", { class: "grow" },
      caps([roomName || "No room", dev ? deviceName(dev) : null].filter(Boolean).join(" · "), "muted"),
      h("h1", {}, item.name)));

  const appMode = mode === "app";
  const settingsLink = h("a", { class: "btn glassy", href: `#/settings/entity/${encodeURIComponent(entityId)}` }, icon("settings", 16), "All settings");
  if (!reg) {
    return [head, hero,
      h("div", { class: "banner subtle" }, icon("info", 18), h("span", {},
        "This was set up in Home Assistant's YAML without a unique ID, so Home Assistant won't let its name, room or labels change. Add a unique_id to it in YAML to manage it here.")),
      attributes(item)];
  }

  // ---------- In Wake (saved right away, like the app) ----------
  const listed = !!automaticGroup(item) || !!item.chosenType;
  const pin = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Pin to Home", checked: item.pinned });
  pin.addEventListener("change", async () => {
    try { await setPinned(hub, data, item, pin.checked); reg.labels = (await hub.ws("config/entity_registry/list")).find((e) => e.entity_id === entityId)?.labels || reg.labels; labels = [...reg.labels]; toast(pin.checked ? "Pinned to Home" : "Unpinned"); drawLabels(); }
    catch (e) { pin.checked = !pin.checked; toast(e.message, "error"); }
  });
  const auto = automaticGroup({ ...item, reg: { ...reg, labels: [] } });
  const autoText = auto ? groupById(auto).title : isSpeakerDuplicate(item) ? "Not shown: Music Assistant has this speaker" : null;
  const type = select([["", `Automatic${autoText ? ` (${autoText})` : ""}`], ...GROUPS.map((g) => [g.id, g.title])], item.chosenType);
  type.setAttribute("aria-label", "Shows in Wake as");
  type.addEventListener("change", async () => {
    try {
      await setType(hub, data, item, type.value || null);
      reg.labels = (await hub.ws("config/entity_registry/list")).find((e) => e.entity_id === entityId)?.labels || reg.labels;
      labels = [...reg.labels];
      toast(type.value ? `Shows in Wake with ${groupById(type.value).title}` : "Back to automatic");
      drawLabels();
    } catch (e) { toast(e.message, "error"); }
  });
  const wake = h("section", { class: "group glass" },
    h("div", { class: "gr" }, h("span", { class: "ri" }, icon("star", 16)), h("span", { class: "lbl" }, "Pin to Home", h("small", {}, `Shows first on the Wake app's Home (${PINNED})`)), pin),
    listed || ["switch", "light", "media_player"].includes(item.domain) ? h("div", { class: "gr" }, h("span", { class: "ri" }, icon("layers", 16)),
      h("span", { class: "lbl" }, "Shows in Wake as", h("small", {}, "Which group it appears in, like a switch that runs a light")), type) : null);

  // ---------- Settings (like Home Assistant's) ----------
  const name = h("input", { type: "text", value: reg.name || "", placeholder: reg.original_name || item.name });
  const iconIn = h("input", { type: "text", value: reg.icon || "", placeholder: reg.original_icon || "Default icon, or e.g. mdi:lightbulb", spellcheck: "false", autocapitalize: "none" });
  const [domain, objectId] = entityId.split(/\.(.+)/);
  const idIn = h("input", { type: "text", value: objectId, spellcheck: "false", autocapitalize: "none", "aria-label": "Entity ID" });
  const copyBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Copy entity ID", onclick: async () => {
    try { await navigator.clipboard.writeText(`${domain}.${idIn.value.trim()}`); toast("Copied"); } catch (_) { toast("Couldn't copy", "error"); }
  } }, icon("copy", 18));
  const areaSel = select([["", dev ? `Same as the device${data.areaName(dev.area_id) ? ` (${data.areaName(dev.area_id)})` : ""}` : "No area"],
    ...data.home.areas.map((a) => [a.area_id, a.name])], reg.area_id);
  areaSel.setAttribute("aria-label", "Area");

  let labels = [...(reg.labels || [])];
  const labelBox = h("div", { class: "chips" });
  const addSel = h("select", { "aria-label": "Add label", style: { width: "auto" } });
  const newLabel = h("input", { type: "text", placeholder: "New label name", hidden: true, style: { width: "220px" } });
  function drawLabels() {
    labels = labels.filter((id) => data.labelName.has(id));
    clear(labelBox, labels.map((id) => h("span", { class: "chip label-chip" }, data.labelName.get(id),
      h("button", { class: "x", type: "button", "aria-label": `Remove label ${data.labelName.get(id)}`, onclick: () => { labels = labels.filter((x) => x !== id); drawLabels(); } }, icon("x", 12)))));
    clear(addSel, h("option", { value: "" }, "Add label…"),
      [...data.labelName.entries()].filter(([id]) => !labels.includes(id)).sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => h("option", { value: id }, n)),
      h("option", { value: "__new" }, "New label…"));
    labelBox.append(addSel, newLabel);
  }
  addSel.addEventListener("change", () => {
    if (addSel.value === "__new") { newLabel.hidden = false; newLabel.focus(); addSel.value = ""; return; }
    if (addSel.value) { labels.push(addSel.value); drawLabels(); }
  });
  newLabel.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const n = newLabel.value.trim();
    if (!n) return;
    try {
      const l = await hub.ws("config/label_registry/create", { name: n });
      data.labelName.set(l.label_id, l.name);
      labels.push(l.label_id);
      newLabel.value = ""; newLabel.hidden = true;
      drawLabels();
    } catch (err) { toast(err.message, "error"); }
  });
  drawLabels();

  const showAsOpts = SHOW_AS[item.domain];
  const showAs = showAsOpts ? select(showAsOpts, reg.device_class || "") : null;
  if (showAs) showAs.setAttribute("aria-label", "Show as");

  const assist = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Use with voice assistants", checked: !!exposed?.[entityId]?.conversation });
  const aliases = h("input", { type: "text", value: (reg.aliases || []).join(", "), placeholder: "Other names, separated by commas" });
  const enabled = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Enabled", checked: !reg.disabled_by });
  const visible = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Visible", checked: !reg.hidden_by });
  const update = h("button", { class: "btn primary wide", type: "button" }, "Update");

  update.addEventListener("click", async () => {
    const newObj = idIn.value.trim().toLowerCase();
    if (!/^[a-z0-9_]+$/.test(newObj)) { toast("Entity ID can only use a–z, 0–9 and _", "error"); return idIn.focus(); }
    busy(update, true, "Saving…");
    const change = {
      entity_id: entityId,
      name: name.value.trim() || null,
      icon: iconIn.value.trim() || null,
      area_id: areaSel.value || null,
      labels,
      aliases: aliases.value.split(",").map((x) => x.trim()).filter(Boolean),
      disabled_by: enabled.checked ? null : "user",
      hidden_by: visible.checked ? null : "user",
    };
    if (showAs) change.device_class = showAs.value || null;
    const newId = `${domain}.${newObj}`;
    if (newId !== entityId) change.new_entity_id = newId;
    try {
      await hub.ws("config/entity_registry/update", change);
      if (exposed && assist.checked !== !!exposed?.[entityId]?.conversation) {
        await hub.ws("homeassistant/expose_entity", { assistants: ["conversation"], entity_ids: [newId], should_expose: assist.checked });
      }
      toast(!enabled.checked && !reg.disabled_by ? "Saved. Home Assistant stops it in a few seconds." : "Saved");
      if (newId !== entityId) location.hash = entityHref(newId);
      else ctx.refresh();
    } catch (e) { busy(update, false); toast(e.message, "error"); }
  });

  const del = h("button", { class: "btn ghost danger", type: "button" }, icon("trash", 16), "Delete");
  del.addEventListener("click", async () => {
    const ok = await confirmSheet(`Delete ${item.name}?`,
      "This removes it from Home Assistant's list. Most integrations only allow this once the device is gone; if it's still there, it may come back. To keep it out of Wake, turn off Visible instead.", "Delete");
    if (!ok) return;
    try { await hub.ws("config/entity_registry/remove", { entity_id: entityId }); toast("Deleted"); history.length > 1 ? history.back() : (location.hash = "#/devices"); }
    catch (e) { toast(e.message.includes("not") ? "Home Assistant won't delete this while its integration still provides it. Turn off Visible to hide it instead." : e.message, "error"); }
  });

  const stack = (label, control, hint) => h("div", { class: "gr stack" }, h("span", { class: "caps" }, label), control, hint ? h("small", { class: "muted" }, hint) : null);
  const settings = h("section", { class: "group glass" },
    stack("Name", name),
    stack("Icon", iconIn, "Home Assistant's mdi icon names. The Wake app keeps its own icons on each phone."),
    stack("Entity ID", h("div", { class: "idfield" }, h("span", { class: "pre" }, `${domain}.`), idIn, copyBtn)),
    stack("Area", areaSel),
    stack("Labels", labelBox),
    showAs ? stack("Show as", showAs) : null,
    h("div", { class: "gr" }, h("span", { class: "ri" }, icon("mic", 16)),
      h("span", { class: "lbl" }, "Voice assistants", h("small", {}, exposed ? "Let Home Assistant's Assist control it" : "This hub doesn't share voice settings")), exposed ? assist : null),
    stack("Voice names", aliases, "Other names voice assistants understand, like “lamp”."),
    h("div", { class: "gr" }, h("span", { class: "lbl" }, "Enabled", h("small", {}, "Disabled entities are not added to Home Assistant.")), enabled),
    h("div", { class: "gr" }, h("span", { class: "lbl" }, "Visible", h("small", {}, "Hidden ones aren't shown in the Wake app or Home Assistant's dashboards. They still work in scenes and routines.")), visible));

  if (appMode && isScreen()) return [head, hero];
  if (appMode) {
    return [
      head,
      hero,
      h("span", { class: "caps section-label" }, "In Wake"),
      wake,
      h("div", { class: "actions start" }, settingsLink),
    ];
  }
  return [
    head,
    h("div", { class: "card", style: { display: "flex", alignItems: "center", gap: "14px" } }, circle(item, 44),
      h("div", { class: "grow", style: { flex: "1" } }, h("div", { class: "ent-name" }, displayState(item)), h("code", { class: "id" }, entityId)),
      h("a", { class: "btn ghost small", href: `#/entity/${encodeURIComponent(entityId)}` }, "Open controls")),
    h("span", { class: "caps section-label" }, "In Wake"),
    wake,
    h("span", { class: "caps section-label" }, "Home Assistant settings"),
    settings,
    h("div", { class: "actions split" }, h("div", {}, del), h("div", { style: { flex: "1", maxWidth: "320px" } }, update)),
    h("span", { class: "caps section-label" }, "Part of"),
    h("section", { class: "group glass" },
      dev ? h("a", { class: "gr", href: `#/settings/device/${dev.id}` }, h("span", { class: "ri" }, icon("device", 16)),
        h("span", { class: "lbl" }, deviceName(dev), h("small", {}, [dev.manufacturer, dev.model].filter(Boolean).join(" · ") || "Device")), icon("chevron", 18)) : null,
      h("a", { class: "gr", href: `#/settings/integration/${reg.platform}` }, h("span", { class: "ri" }, icon("puzzle", 16)),
        h("span", { class: "lbl" }, nameOf(reg.platform), h("small", {}, "Integration")), icon("chevron", 18))),
    attributes(item),
  ];
}

function attributes(item) {
  const attrs = Object.entries(item.st?.attributes || {}).filter(([k]) => !["friendly_name", "entity_picture", "supported_features"].includes(k));
  if (!attrs.length) return null;
  const fmt = (v) => (v === null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return [
    h("span", { class: "caps section-label" }, "Everything Home Assistant reports"),
    h("section", { class: "card" }, h("div", { class: "attrs" },
      h("span", {}, "State"), h("span", {}, item.st?.state ?? "—"),
      h("span", {}, "Last changed"), h("span", {}, item.st?.last_changed ? new Date(item.st.last_changed).toLocaleString() : "—"),
      attrs.flatMap(([k, v]) => [h("span", {}, k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())), h("span", {}, fmt(v))]))),
  ];
}

// ---------- the big controls, per kind ----------

function controlFor(hub, item, redraw) {
  const st = item.st;
  const a = st?.attributes || {};
  const d = item.domain;
  const id = item.id;
  const call = async (domain, service, extra = {}) => {
    try { await hub.callService(domain, service, { entity_id: id, ...extra }); }
    catch (e) { toast(e.message, "error"); }
    setTimeout(redraw, 600);
  };
  const stateLine = h("div", { class: "big-state" }, displayState(item));
  const offline = !st || st.state === "unavailable";
  if (offline) return [circle(item, 84), stateLine, h("p", { class: "muted" }, "Not responding. Check it has power and a connection.")];

  const powerBtn = () => {
    const on = isOn(st);
    const b = h("button", { class: `power ${on ? "on" : ""}`, style: { "--k": itemColor(item) }, "aria-pressed": on ? "true" : "false", "aria-label": on ? "Turn off" : "Turn on" }, icon("power", 34));
    b.addEventListener("click", () => call(d === "input_boolean" ? "input_boolean" : d, on ? "turn_off" : "turn_on"));
    return b;
  };
  const slider = (label, value, min, max, step, onCommit, suffix = "%") => {
    const out = h("span", { class: "muted" }, `${Math.round(value)}${suffix}`);
    const r = h("input", { type: "range", min, max, step, value, "aria-label": label });
    r.addEventListener("input", () => { out.textContent = `${Math.round(r.value)}${suffix}`; });
    r.addEventListener("change", () => onCommit(Number(r.value)));
    return h("div", { class: "ctl" }, h("div", { class: "row2" }, caps(label, "muted"), out), r);
  };

  switch (d) {
    case "light": {
      const modes = a.supported_color_modes || [];
      const dims = modes.some((m) => m !== "onoff") || a.brightness != null;
      const parts = [powerBtn(), stateLine];
      if (dims) parts.push(slider("Brightness", a.brightness != null ? Math.round(a.brightness / 2.55) : 0, 1, 100, 1, (v) => call("light", "turn_on", { brightness_pct: v })));
      if (modes.includes("color_temp")) {
        const min = a.min_color_temp_kelvin || 2000, max = a.max_color_temp_kelvin || 6500;
        parts.push(slider("Warm to cool", a.color_temp_kelvin || Math.round((min + max) / 2), min, max, 50, (v) => call("light", "turn_on", { color_temp_kelvin: v }), "K"));
      }
      if (modes.some((m) => ["hs", "rgb", "rgbw", "rgbww", "xy"].includes(m))) {
        const hex = Array.isArray(a.rgb_color) ? `#${a.rgb_color.map((c) => c.toString(16).padStart(2, "0")).join("")}` : "#ffd60a";
        const pick = h("input", { type: "color", value: hex, "aria-label": "Colour", style: { width: "100%", height: "44px", border: "0", background: "none" } });
        pick.addEventListener("change", () => {
          const v = pick.value.slice(1);
          call("light", "turn_on", { rgb_color: [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) });
        });
        parts.push(h("div", { class: "ctl" }, caps("Colour", "muted"), pick));
      }
      return parts;
    }
    case "switch": case "input_boolean": case "siren": return [powerBtn(), stateLine];
    case "fan": {
      const parts = [powerBtn(), stateLine];
      if (a.percentage != null) parts.push(slider("Speed", a.percentage, 0, 100, a.percentage_step || 1, (v) => call("fan", "set_percentage", { percentage: v })));
      return parts;
    }
    case "lock": {
      const locked = st.state === "locked";
      return [circle(item, 84), stateLine, h("button", { class: "btn primary big", onclick: () => call("lock", locked ? "unlock" : "lock") }, locked ? "Unlock" : "Lock")];
    }
    case "cover": {
      const parts = [circle(item, 84), stateLine,
        h("div", { class: "actions center" },
          h("button", { class: "btn", onclick: () => call("cover", "open_cover") }, "Open"),
          h("button", { class: "btn", onclick: () => call("cover", "stop_cover") }, "Stop"),
          h("button", { class: "btn", onclick: () => call("cover", "close_cover") }, "Close"))];
      if (a.current_position != null) parts.push(slider("Position", a.current_position, 0, 100, 1, (v) => call("cover", "set_cover_position", { position: v })));
      return parts;
    }
    case "climate": {
      const step = a.target_temp_step || (a.temperature % 1 ? 0.5 : 1);
      let target = a.temperature ?? 70;
      const num = h("span", { class: "num" }, `${target}°`);
      let t = null;
      const bump = (dir) => {
        target = Math.round((target + dir * step) * 10) / 10;
        num.textContent = `${target}°`;
        clearTimeout(t);
        t = setTimeout(() => call("climate", "set_temperature", { temperature: target }), 700);
      };
      const modes = (a.hvac_modes || []).map((m) => {
        const r = h("input", { type: "radio", name: `hvac-${id}`, value: m, checked: st.state === m });
        r.addEventListener("change", () => call("climate", "set_hvac_mode", { hvac_mode: m }));
        return h("label", {}, r, h("span", {}, m.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())));
      });
      return [stateLine,
        h("div", { class: "stepper" },
          h("button", { class: "gcircle", "aria-label": "Cooler", onclick: () => bump(-1) }, icon("minus", 20)),
          num,
          h("button", { class: "gcircle", "aria-label": "Warmer", onclick: () => bump(1) }, icon("plus", 20))),
        a.current_temperature != null ? h("div", { class: "muted" }, `${a.current_temperature}° now`) : null,
        modes.length ? h("div", { class: "seg", role: "radiogroup", "aria-label": "Mode" }, modes) : null];
    }
    case "media_player": {
      const playing = st.state === "playing";
      const parts = [circle(item, 84), h("div", { class: "ent-name" }, a.media_title || displayState(item)), a.media_artist ? h("div", { class: "muted" }, a.media_artist) : null,
        h("div", { class: "media-btns" },
          h("button", { class: "gcircle", "aria-label": "Previous", onclick: () => call("media_player", "media_previous_track") }, icon("prev", 18)),
          h("button", { class: "power on", style: { "--k": itemColor(item), width: "64px", height: "64px" }, "aria-label": playing ? "Pause" : "Play", onclick: () => call("media_player", playing ? "media_pause" : "media_play") }, icon(playing ? "pause" : "play", 24)),
          h("button", { class: "gcircle", "aria-label": "Next", onclick: () => call("media_player", "media_next_track") }, icon("next", 18)))];
      if (a.volume_level != null) parts.push(slider("Volume", Math.round(a.volume_level * 100), 0, 100, 1, (v) => call("media_player", "volume_set", { volume_level: v / 100 })));
      if (st.state !== "off") parts.push(h("button", { class: "btn ghost small", onclick: () => call("media_player", "turn_off") }, "Turn off"));
      else parts.push(h("button", { class: "btn small", onclick: () => call("media_player", "turn_on") }, "Turn on"));
      return parts;
    }
    case "camera":
      return [a.entity_picture && !hub.demo ? h("img", { src: `${hub.base}${a.entity_picture}`, alt: `${item.name} snapshot`, style: { width: "100%", borderRadius: "16px" } }) : circle(item, 84), stateLine];
    case "scene": return [circle(item, 84), h("button", { class: "btn primary big", onclick: () => call("scene", "turn_on") }, "Activate")];
    case "script": return [circle(item, 84), stateLine, h("button", { class: "btn primary big", onclick: () => call("script", "turn_on") }, "Run")];
    case "automation": return [powerBtn(), stateLine, h("button", { class: "btn small", onclick: () => call("automation", "trigger") }, "Run now")];
    case "button": case "input_button": return [circle(item, 84), h("button", { class: "btn primary big", onclick: () => call(d, "press") }, "Press")];
    case "update": return [circle(item, 84), h("div", { class: "big-state" }, formatState(st)),
      st.state === "on" ? h("button", { class: "btn primary big", onclick: () => call("update", "install") }, "Install update") : null];
    case "number": case "input_number": {
      const v = Number(st.state);
      return [stateLine, Number.isFinite(v) ? slider("Value", v, a.min ?? 0, a.max ?? 100, a.step ?? 1, (n) => call(d, "set_value", { value: n }), a.unit_of_measurement ? ` ${a.unit_of_measurement}` : "") : null];
    }
    case "select": case "input_select": {
      const s = select((a.options || []).map((o) => [o, o]), st.state);
      s.setAttribute("aria-label", "Choice");
      s.addEventListener("change", () => call(d, "select_option", { option: s.value }));
      return [stateLine, h("div", { class: "ctl" }, s)];
    }
    default:
      return [circle(item, 84), h("div", { class: "big-state", style: { fontSize: "28px", fontWeight: "600", color: "var(--ink)" } }, formatState(st))];
  }
}
