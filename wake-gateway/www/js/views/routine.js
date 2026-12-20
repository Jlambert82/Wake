// Wake setup — the routine builder (automations and scripts).
// Covers the everyday steps in plain words: When… / Only if… / Then….
// Anything Wake doesn't have a screen for is kept exactly as it was and shown as
// an "Advanced step", so editing here never breaks a routine made somewhere else.

import { h, clear, icon, toast, busy, field, sheet, confirmSheet, select, spinner } from "../ui.js?v=4.4.3";
import { domainOf } from "../data.js?v=4.4.3";
import { head } from "./admin.js?v=4.4.3";

const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const ON_OFF = { on: "turns on", off: "turns off" };
const STATE_WORDS = {
  light: ON_OFF, switch: ON_OFF, fan: ON_OFF, input_boolean: ON_OFF, automation: ON_OFF, siren: ON_OFF,
  binary_sensor: { on: "detects something / opens", off: "clears / closes" },
  lock: { locked: "locks", unlocked: "unlocks", jammed: "jams" },
  cover: { open: "opens", closed: "closes", opening: "starts opening", closing: "starts closing" },
  person: { home: "arrives home", not_home: "leaves home" },
  device_tracker: { home: "arrives home", not_home: "leaves home" },
  media_player: { playing: "starts playing", paused: "pauses", idle: "stops", off: "turns off" },
  alarm_control_panel: { armed_away: "arms (away)", armed_home: "arms (home)", disarmed: "disarms", triggered: "goes off" },
  vacuum: { cleaning: "starts cleaning", docked: "docks" },
};
const ACTIONS_BY_DOMAIN = {
  light: [["turn_on", "Turn on"], ["turn_off", "Turn off"], ["toggle", "Switch"]],
  switch: [["turn_on", "Turn on"], ["turn_off", "Turn off"], ["toggle", "Switch"]],
  fan: [["turn_on", "Turn on"], ["turn_off", "Turn off"], ["toggle", "Switch"]],
  input_boolean: [["turn_on", "Turn on"], ["turn_off", "Turn off"], ["toggle", "Switch"]],
  lock: [["lock", "Lock"], ["unlock", "Unlock"]],
  cover: [["open_cover", "Open"], ["close_cover", "Close"], ["stop_cover", "Stop"]],
  media_player: [["media_play", "Play"], ["media_pause", "Pause"], ["turn_off", "Turn off"], ["volume_set", "Set volume"]],
  climate: [["set_temperature", "Set temperature"], ["turn_off", "Turn off"], ["turn_on", "Turn on"]],
  scene: [["turn_on", "Set the scene"]],
  script: [["turn_on", "Run"]],
  automation: [["trigger", "Run"], ["turn_on", "Turn on"], ["turn_off", "Pause"]],
  vacuum: [["start", "Start cleaning"], ["return_to_base", "Send home"]],
  button: [["press", "Press"]],
  siren: [["turn_on", "Sound"], ["turn_off", "Silence"]],
  valve: [["open_valve", "Open"], ["close_valve", "Close"]],
};
const ACTIONABLE = Object.keys(ACTIONS_BY_DOMAIN);

// ---------- reading Home Assistant's routine format (old and new key names) ----------

const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const kindOfTrigger = (t) => t.trigger || t.platform;
const serviceOf = (a) => a.action || a.service;
const entitiesOf = (x) => list(x.target?.entity_id ?? x.entity_id ?? x.data?.entity_id);
const hhmm = (t) => String(t || "").slice(0, 5);
const toTime = (v) => (v && v.length === 5 ? `${v}:00` : v);

function durationToMinutes(d) {
  if (d == null) return 0;
  if (typeof d === "number") return d / 60;
  if (typeof d === "string") { const [hh = 0, mm = 0, ss = 0] = d.split(":").map(Number); return hh * 60 + mm + ss / 60; }
  return (d.hours || 0) * 60 + (d.minutes || 0) + (d.seconds || 0) / 60;
}
function minutesToDuration(min) {
  const total = Math.round(min * 60);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}
function niceTime(t) {
  const [hh, mm] = hhmm(t).split(":").map(Number);
  if (Number.isNaN(hh)) return t;
  const d = new Date(2000, 0, 1, hh, mm);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
const niceMinutes = (m) => (m >= 60 && m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${Math.round(m)} minute${Math.round(m) === 1 ? "" : "s"}`);

// ---------- the page ----------

export async function routineEditor(ctx, param) {
  const { hub } = ctx;
  const [domain, rawId] = String(param || "").split("/");
  if (!["automation", "script"].includes(domain)) { ctx.go("#/settings/automations"); return []; }
  const isNew = !rawId || rawId === "new";
  const id = isNew ? null : decodeURIComponent(rawId);
  const isScript = domain === "script";

  const [states, services, cfg] = await Promise.all([
    hub.ws("get_states"),
    hub.ws("get_services").catch(() => ({})),
    isNew ? Promise.resolve(null) : hub.rest("GET", `/api/config/${domain}/config/${encodeURIComponent(id)}`).catch(() => null),
  ]);
  if (!isNew && !cfg) {
    return [head("Routine not found", "It may have been made in YAML, which Wake can't edit."),
      h("div", { class: "actions start" }, h("a", { class: "btn ghost", href: `#/settings/${domain}s` }, "Back"))];
  }

  const byId = new Map(states.map((s) => [s.entity_id, s]));
  const nameOf = (eid) => byId.get(eid)?.attributes?.friendly_name || eid;
  const notifyServices = Object.keys(services.notify || {}).filter((s) => !["send_message", "persistent_notification"].includes(s));

  // The routine being edited. Unknown keys (mode, variables, etc.) are kept as they are.
  const model = cfg ? JSON.parse(JSON.stringify(cfg)) : { alias: "", description: "", mode: "single" };
  let triggers = isScript ? [] : list(model.triggers ?? model.trigger);
  let conditions = isScript ? [] : list(model.conditions ?? model.condition);
  let actions = list(isScript ? model.sequence : (model.actions ?? model.action));
  if (model.use_blueprint) {
    return [head(model.alias || "Routine", "This routine comes from a blueprint."),
      h("div", { class: "banner subtle" }, icon("info", 18), h("span", {}, "Routines made from blueprints keep their blueprint's settings. Wake can run, pause and delete them; editing their settings in Wake is coming.")),
      h("div", { class: "actions start" }, h("a", { class: "btn ghost", href: `#/settings/${domain}s` }, "Back"))];
  }

  // ---------- plain-language summaries ----------
  const who = (eids) => eids.map(nameOf).join(", ") || "something";
  function sayTrigger(t) {
    const k = kindOfTrigger(t);
    if (k === "time") return `At ${list(t.at).map(niceTime).join(", ")}`;
    if (k === "sun") {
      const off = durationToMinutes(String(t.offset || "0").replace(/^-/, ""));
      const before = String(t.offset || "").startsWith("-");
      return off ? `${niceMinutes(off)} ${before ? "before" : "after"} ${t.event}` : `At ${t.event}`;
    }
    if (k === "state") {
      const eids = list(t.entity_id);
      const words = STATE_WORDS[domainOf(eids[0] || "")]?.[t.to];
      const what = t.to == null ? "changes" : words || `becomes ${t.to}`;
      const forMin = t.for ? ` for ${niceMinutes(durationToMinutes(t.for))}` : "";
      return `When ${who(eids)} ${what}${forMin}`;
    }
    if (k === "zone") return `When ${who(list(t.entity_id))} ${t.event === "leave" ? "leaves" : "arrives at"} ${t.zone === "zone.home" ? "home" : nameOf(t.zone)}`;
    if (k === "numeric_state") return `When ${who(list(t.entity_id))} goes ${t.above != null ? `above ${t.above}` : ""}${t.above != null && t.below != null ? " and " : ""}${t.below != null ? `below ${t.below}` : ""}`;
    if (k === "homeassistant") return t.event === "start" ? "When the hub starts" : "When the hub shuts down";
    return null;
  }
  function sayCondition(c) {
    if (c.condition === "time") {
      const parts = [];
      if (c.after || c.before) parts.push(`between ${c.after ? niceTime(c.after) : "midnight"} and ${c.before ? niceTime(c.before) : "midnight"}`);
      if (c.weekday) parts.push(`on ${list(c.weekday).map((d) => DAYS.find((x) => x[0] === d)?.[1] || d).join(", ")}`);
      return parts.length ? `Only ${parts.join(", ")}` : null;
    }
    if (c.condition === "state") return `Only if ${who(list(c.entity_id))} is ${STATE_WORDS[domainOf(list(c.entity_id)[0] || "")]?.[c.state] ? stateNoun(c.state) : c.state}`;
    if (c.condition === "numeric_state" && c.entity_id === "zone.home") {
      if (c.above === 0 && c.below == null) return "Only if someone is home";
      if (c.below === 1 && c.above == null) return "Only if nobody is home";
    }
    if (c.condition === "numeric_state") return `Only if ${who(list(c.entity_id))} is ${c.above != null ? `above ${c.above}` : ""}${c.above != null && c.below != null ? " and " : ""}${c.below != null ? `below ${c.below}` : ""}`;
    if (c.condition === "sun") return c.after === "sunset" || c.before === "sunrise" ? "Only when it's dark" : "Only when it's light";
    return null;
  }
  function sayAction(a) {
    if (a.delay != null) return `Wait ${niceMinutes(durationToMinutes(a.delay))}`;
    const svc = serviceOf(a);
    if (!svc) return null;
    const [dom, act] = svc.split(".");
    if (dom === "notify") return `Send a notification: “${a.data?.message || ""}”`;
    const eids = entitiesOf(a);
    if (!eids.length) return null;
    const label = (ACTIONS_BY_DOMAIN[domainOf(eids[0])] || []).find((x) => x[0] === act)?.[1]
      || (act === "turn_on" ? "Turn on" : act === "turn_off" ? "Turn off" : act === "toggle" ? "Switch" : null);
    if (!label) return null;
    let extra = "";
    if (a.data?.brightness_pct != null) extra = ` at ${a.data.brightness_pct}%`;
    if (a.data?.temperature != null) extra = ` to ${a.data.temperature}°`;
    if (a.data?.volume_level != null) extra = ` to ${Math.round(a.data.volume_level * 100)}%`;
    return `${label} ${who(eids)}${extra}`;
  }
  const stateNoun = (st) => ({ on: "on", off: "off", home: "home", not_home: "away", locked: "locked", unlocked: "unlocked", open: "open", closed: "closed", playing: "playing" }[st] || st);

  // ---------- fields reused by the step editors ----------
  const entityOptions = (domains) => states
    .filter((s) => !domains || domains.includes(domainOf(s.entity_id)))
    .map((s) => [s.entity_id, s.attributes?.friendly_name || s.entity_id])
    .sort((a, b) => a[1].localeCompare(b[1]));
  function entitySelect(domains, value, placeholder = "Choose…") {
    const s = select([["", placeholder], ...entityOptions(domains)], value || "");
    s.classList.add("grow");
    return s;
  }
  const timeInput = (v) => h("input", { type: "time", value: hhmm(v) || "07:00", required: true });
  const numInput = (v, attrs = {}) => h("input", { type: "number", value: v ?? "", inputmode: "decimal", ...attrs });
  function dayChips(selected) {
    const on = new Set(list(selected));
    const wrap = h("div", { class: "chips" }, DAYS.map(([k, label]) => {
      const b = h("button", { type: "button", class: `chip ${on.has(k) ? "on" : ""}`, "aria-pressed": on.has(k) ? "true" : "false" }, label);
      b.addEventListener("click", () => { on.has(k) ? on.delete(k) : on.add(k); b.classList.toggle("on"); b.setAttribute("aria-pressed", on.has(k)); });
      return b;
    }));
    wrap.value = () => DAYS.map((d) => d[0]).filter((d) => on.has(d));
    return wrap;
  }

  // A sheet with a kind picker on top and that kind's fields below. `kinds`: [id, label, build(existing) → { el, read() }]
  function editStep(title, kinds, existing, currentKind, onSave) {
    const s = sheet(title, { wide: true });
    const kindSel = select(kinds.map(([k, l]) => [k, l]), currentKind || kinds[0][0]);
    const body = h("div", {});
    const err = h("p", { class: "field-error", role: "alert" });
    let current = null;
    const draw = () => {
      const k = kinds.find((x) => x[0] === kindSel.value);
      current = k[2](kindSel.value === currentKind ? existing : null);
      clear(body, current.el);
      err.textContent = "";
    };
    kindSel.addEventListener("change", draw);
    const save = h("button", { class: "btn primary", type: "submit" }, existing ? "Save" : "Add");
    const form = h("form", { novalidate: true },
      kinds.length > 1 ? field("Type", kindSel) : null, body, err,
      h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => s.close() }, "Cancel"), save));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const out = current.read();
      if (typeof out === "string") { err.textContent = out; return; }
      onSave(out);
      s.close();
    });
    clear(s.body, form);
    draw();
  }

  // ---------- When… ----------
  const TRIGGER_KINDS = [
    ["time", "At a time of day", (t) => {
      const at = timeInput(list(t?.at)[0]);
      return { el: field("Time", at), read: () => (at.value ? { trigger: "time", at: toTime(at.value) } : "Choose a time") };
    }],
    ["sun", "Sunrise or sunset", (t) => {
      const ev = select([["sunset", "Sunset"], ["sunrise", "Sunrise"]], t?.event || "sunset");
      const off = String(t?.offset || "0");
      const mins = numInput(Math.round(durationToMinutes(off.replace(/^-/, ""))) || 0, { min: 0, max: 240, step: 5 });
      const when = select([["before", "Before"], ["after", "After"]], off.startsWith("-") ? "before" : "after");
      return { el: h("div", {}, field("When", ev), h("div", { class: "row-fields" }, field("Minutes", mins, "0 for exactly at sunrise or sunset."), field("Before or after", when))),
        read: () => {
          const m = Number(mins.value || 0);
          if (m < 0 || m > 240) return "Choose 0 to 240 minutes";
          const out = { trigger: "sun", event: ev.value };
          if (m) out.offset = `${when.value === "before" ? "-" : ""}${minutesToDuration(m)}`;
          return out;
        } };
    }],
    ["state", "A device changes", (t) => {
      const ent = entitySelect(null, list(t?.entity_id)[0]);
      const to = h("select", {});
      const forMin = numInput(t?.for ? Math.round(durationToMinutes(t.for)) : "", { min: 0, max: 1440, placeholder: "0" });
      const fillTo = () => {
        const words = STATE_WORDS[domainOf(ent.value || "")] || {};
        const opts = [["", "Changes in any way"], ...Object.entries(words).map(([k, v]) => [k, `It ${v}`])];
        if (t?.to && !words[t.to] && ent.value === list(t.entity_id)[0]) opts.push([t.to, `Becomes “${t.to}”`]);
        clear(to, opts.map(([v, l]) => h("option", { value: v, selected: v === (t?.to ?? "") }, l)));
      };
      ent.addEventListener("change", fillTo);
      fillTo();
      return { el: h("div", {}, field("Device", ent), field("What happens", to), field("For at least (minutes)", forMin, "Optional. For example, a door left open for 10 minutes.")),
        read: () => {
          if (!ent.value) return "Choose a device";
          const out = { trigger: "state", entity_id: ent.value };
          if (to.value) out.to = to.value;
          if (Number(forMin.value) > 0) out.for = minutesToDuration(Number(forMin.value));
          return out;
        } };
    }],
    ["zone", "Someone arrives or leaves", (t) => {
      const person = entitySelect(["person", "device_tracker"], list(t?.entity_id)[0], "Choose a person…");
      const ev = select([["enter", "Arrives"], ["leave", "Leaves"]], t?.event || "enter");
      const zone = select(entityOptions(["zone"]).map(([v, l]) => [v, v === "zone.home" ? "Home" : l]), t?.zone || "zone.home");
      return { el: h("div", {}, field("Person", person), h("div", { class: "row-fields" }, field("Arrives or leaves", ev), field("Place", zone))),
        read: () => (person.value ? { trigger: "zone", entity_id: person.value, zone: zone.value || "zone.home", event: ev.value } : "Choose a person") };
    }],
    ["numeric_state", "A reading goes above or below", (t) => {
      const ent = entitySelect(["sensor", "number", "input_number"], list(t?.entity_id)[0]);
      const above = numInput(t?.above);
      const below = numInput(t?.below);
      return { el: h("div", {}, field("Sensor", ent), h("div", { class: "row-fields" }, field("Goes above", above), field("Goes below", below)), h("p", { class: "hint" }, "Fill in one or both.")),
        read: () => {
          if (!ent.value) return "Choose a sensor";
          if (above.value === "" && below.value === "") return "Enter a number to go above or below";
          const out = { trigger: "numeric_state", entity_id: ent.value };
          if (above.value !== "") out.above = Number(above.value);
          if (below.value !== "") out.below = Number(below.value);
          return out;
        } };
    }],
  ];

  // ---------- Only if… ----------
  const presenceKind = (c) => (c?.condition === "numeric_state" && c.entity_id === "zone.home" ? "presence" : null);
  const CONDITION_KINDS = [
    ["time", "Time and days", (c) => {
      const after = h("input", { type: "time", value: hhmm(c?.after) });
      const before = h("input", { type: "time", value: hhmm(c?.before) });
      const days = dayChips(c?.weekday);
      return { el: h("div", {}, h("div", { class: "row-fields" }, field("From", after), field("Until", before)), h("p", { class: "hint" }, "Leave both empty to allow any time. “Until” can be after midnight."), field("Days", days)),
        read: () => {
          const out = { condition: "time" };
          if (after.value) out.after = toTime(after.value);
          if (before.value) out.before = toTime(before.value);
          const d = days.value();
          if (d.length && d.length < 7) out.weekday = d;
          return out.after || out.before || out.weekday ? out : "Choose times or days";
        } };
    }],
    ["presence", "Someone or nobody is home", (c) => {
      const v = select([["someone", "Someone is home"], ["nobody", "Nobody is home"]], c?.below === 1 ? "nobody" : "someone");
      return { el: field("Only if", v),
        read: () => (v.value === "nobody" ? { condition: "numeric_state", entity_id: "zone.home", below: 1 } : { condition: "numeric_state", entity_id: "zone.home", above: 0 }) };
    }],
    ["state", "A device is in a state", (c) => {
      const ent = entitySelect(null, list(c?.entity_id)[0]);
      const st = h("select", {});
      const fill = () => {
        const words = STATE_WORDS[domainOf(ent.value || "")] || {};
        const opts = Object.keys(words).map((k) => [k, stateNoun(k)]);
        const cur = byId.get(ent.value)?.state;
        if (!opts.length && cur) opts.push([cur, cur]);
        if (c?.state && !opts.find((o) => o[0] === c.state)) opts.push([c.state, c.state]);
        clear(st, opts.map(([v, l]) => h("option", { value: v, selected: v === c?.state }, l)));
      };
      ent.addEventListener("change", fill);
      fill();
      return { el: h("div", {}, field("Device", ent), field("Is", st)),
        read: () => (ent.value && st.value ? { condition: "state", entity_id: ent.value, state: st.value } : "Choose a device and state") };
    }],
    ["sun", "It's dark or light", (c) => {
      const v = select([["dark", "It's dark (after sunset)"], ["light", "It's light (after sunrise)"]], c?.after === "sunrise" ? "light" : "dark");
      return { el: field("Only if", v),
        read: () => (v.value === "dark" ? { condition: "sun", after: "sunset", before: "sunrise" } : { condition: "sun", after: "sunrise", before: "sunset" }) };
    }],
  ];

  // ---------- Then… ----------
  const ACTION_KINDS = [
    ["device", "Control a device", (a) => {
      const eids = a ? entitiesOf(a) : [];
      const ent = entitySelect(ACTIONABLE.filter((d) => !["scene", "script", "automation"].includes(d)), eids[0]);
      const what = h("select", {});
      const extras = h("div", {});
      let extraRead = () => ({});
      const act = a ? serviceOf(a)?.split(".")[1] : null;
      const fill = () => {
        const dom = domainOf(ent.value || "");
        const opts = ACTIONS_BY_DOMAIN[dom] || [["turn_on", "Turn on"], ["turn_off", "Turn off"]];
        clear(what, opts.map(([v, l]) => h("option", { value: v, selected: v === act }, l)));
        drawExtras();
      };
      const drawExtras = () => {
        const dom = domainOf(ent.value || "");
        extraRead = () => ({});
        if (dom === "light" && what.value === "turn_on") {
          const b = numInput(a?.data?.brightness_pct ?? "", { min: 1, max: 100, placeholder: "Leave as is" });
          extraRead = () => (b.value !== "" ? (Number(b.value) >= 1 && Number(b.value) <= 100 ? { brightness_pct: Number(b.value) } : "Brightness is 1 to 100") : {});
          return clear(extras, field("Brightness (%)", b, "Optional."));
        }
        if (dom === "climate" && what.value === "set_temperature") {
          const tmp = numInput(a?.data?.temperature ?? byId.get(ent.value)?.attributes?.temperature ?? 70, { step: 0.5 });
          extraRead = () => (tmp.value !== "" ? { temperature: Number(tmp.value) } : "Enter a temperature");
          return clear(extras, field("Temperature", tmp));
        }
        if (dom === "media_player" && what.value === "volume_set") {
          const v = numInput(a?.data?.volume_level != null ? Math.round(a.data.volume_level * 100) : 30, { min: 0, max: 100 });
          extraRead = () => (Number(v.value) >= 0 && Number(v.value) <= 100 ? { volume_level: Number(v.value) / 100 } : "Volume is 0 to 100");
          return clear(extras, field("Volume (%)", v));
        }
        clear(extras);
      };
      ent.addEventListener("change", fill);
      what.addEventListener("change", drawExtras);
      fill();
      return { el: h("div", {}, field("Device", ent), field("Do", what), extras),
        read: () => {
          if (!ent.value) return "Choose a device";
          const data = extraRead();
          if (typeof data === "string") return data;
          const out = { action: `${domainOf(ent.value)}.${what.value}`, target: { entity_id: ent.value } };
          if (Object.keys(data).length) out.data = data;
          return out;
        } };
    }],
    ["scene", "Set a scene or run a routine", (a) => {
      const ent = entitySelect(["scene", "script", "automation"], entitiesOf(a || {})[0]);
      return { el: field("Scene or routine", ent),
        read: () => {
          if (!ent.value) return "Choose one";
          const dom = domainOf(ent.value);
          return { action: dom === "automation" ? "automation.trigger" : `${dom}.turn_on`, target: { entity_id: ent.value } };
        } };
    }],
    ["delay", "Wait", (a) => {
      const m = numInput(a ? Math.round(durationToMinutes(a.delay) * 10) / 10 : 5, { min: 0, max: 1440, step: "any" });
      return { el: field("Minutes", m),
        read: () => (Number(m.value) > 0 ? { delay: minutesToDuration(Number(m.value)) } : "Enter how many minutes") };
    }],
    ...(notifyServices.length ? [["notify", "Send a notification", (a) => {
      const to = select(notifyServices.map((s) => [s, s === "notify" ? "Everyone" : s.replace(/^mobile_app_/, "").replace(/_/g, " ")]), serviceOf(a || {})?.split(".")[1] || notifyServices[0]);
      const msg = h("input", { type: "text", maxlength: 240, value: a?.data?.message || "" });
      return { el: h("div", {}, field("Send to", to), field("Message", msg)),
        read: () => (msg.value.trim() ? { action: `notify.${to.value}`, data: { message: msg.value.trim() } } : "Write a message") };
    }]] : []),
  ];
  const actionKind = (a) => (a.delay != null ? "delay" : serviceOf(a)?.startsWith("notify.") ? "notify"
    : ["scene", "script", "automation"].includes(domainOf(entitiesOf(a)[0] || "")) ? "scene" : "device");
  const conditionKind = (c) => presenceKind(c) || c.condition;

  // ---------- the three lists ----------
  function section(title, hint, items, say, kinds, kindOf, ordered) {
    const box = h("div", { class: "list" });
    const draw = () => {
      clear(box, items.length ? items.map((it, i) => {
        const text = say(it);
        const known = text && kinds.find((k) => k[0] === kindOf(it));
        const up = ordered && i > 0 ? h("button", { class: "icon-btn", type: "button", "aria-label": "Move up", onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); } }, icon("chevron", 16)) : null;
        if (up) up.firstChild.style.transform = "rotate(-90deg)";
        return h("div", { class: "row" },
          h("span", { class: "kind-ic" }, icon(known ? "check" : "code", 16)),
          h("span", { class: "row-main" },
            h("span", { class: "row-title" }, known ? text : "Advanced step"),
            known ? null : h("span", { class: "row-sub" }, "Made outside Wake. It's kept exactly as it is.")),
          h("div", { class: "row-actions" }, up,
            known ? h("button", { class: "icon-btn", type: "button", "aria-label": "Change", onclick: () => editStep(title, kinds, it, kindOf(it), (v) => { items[i] = keepExtras(it, v); draw(); }) }, icon("edit", 16)) : null,
            h("button", { class: "icon-btn", type: "button", "aria-label": "Remove", onclick: () => { items.splice(i, 1); draw(); } }, icon("trash", 16))));
      }) : h("p", { class: "muted", style: { margin: "4px 0 8px" } }, hint));
    };
    draw();
    return h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, title),
        h("button", { class: "btn small", type: "button", onclick: () => editStep(title, kinds, null, null, (v) => { items.push(v); draw(); }) }, icon("plus", 14), "Add")),
      box);
  }
  // Keep ids, aliases and other settings Wake doesn't show when a step is changed.
  const keepExtras = (old, neu) => {
    const out = { ...neu };
    for (const k of ["id", "alias", "enabled", "continue_on_error"]) if (old[k] !== undefined) out[k] = old[k];
    return out;
  };

  // ---------- name, save, run ----------
  const name = h("input", { type: "text", value: model.alias || "", maxlength: 120, placeholder: isScript ? "Movie night" : "Porch light at sunset" });
  const desc = h("input", { type: "text", value: model.description || "", maxlength: 300 });
  const fName = field("Name", name);
  const save = h("button", { class: "btn primary big", type: "button" }, isNew ? "Create" : "Save");
  const status = h("p", { class: "field-error", role: "alert" });

  save.addEventListener("click", async () => {
    status.textContent = "";
    if (!name.value.trim()) { name.focus(); fName.querySelector(".field-error").textContent = "Give it a name"; return; }
    if (!isScript && !triggers.length) { status.textContent = "Add at least one “When”."; return; }
    if (!actions.length) { status.textContent = "Add at least one “Then”."; return; }
    const out = { ...model, alias: name.value.trim(), description: desc.value.trim() };
    for (const k of ["trigger", "condition", "action", "triggers", "conditions", "actions", "sequence"]) delete out[k];
    let saveId = id;
    if (isScript) {
      out.sequence = actions;
      if (!saveId) {
        const base = name.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "routine";
        saveId = base;
        for (let n = 2; byId.has(`script.${saveId}`); n++) saveId = `${base}_${n}`;
      }
    } else {
      out.triggers = triggers;
      out.conditions = conditions;
      out.actions = actions;
      saveId = saveId || String(Date.now());
      out.id = saveId;
    }
    busy(save, true, "Saving…");
    try {
      await hub.rest("POST", `/api/config/${domain}/config/${encodeURIComponent(saveId)}`, out);
      toast(isNew ? "Created" : "Saved");
      ctx.go(`#/settings/${domain}s`);
    } catch (e) {
      busy(save, false);
      status.textContent = e.message || "Couldn't save";
    }
  });

  const runIt = !isNew ? h("button", { class: "btn ghost", type: "button", onclick: async () => {
    const st = states.find((s) => domainOf(s.entity_id) === domain && (isScript ? s.entity_id === `script.${id}` : s.attributes?.id === id));
    if (!st) return toast("Save it first", "error");
    try { await hub.callService(domain, isScript ? "turn_on" : "trigger", { entity_id: st.entity_id }); toast("Ran it"); } catch (e) { toast(e.message, "error"); }
  } }, icon("play", 16), "Run now") : null;

  return [
    head(isNew ? (isScript ? "New script" : "New automation") : (model.alias || "Routine"),
      isScript ? "Steps you start yourself, from a scene, or from another routine." : "Runs on its own when something happens."),
    h("section", { class: "card" }, fName, field("Description", desc, "Optional. A note for yourself.")),
    isScript ? null : section("When", "Add what starts it, like a time or a door opening.", triggers, sayTrigger, TRIGGER_KINDS, kindOfTrigger, false),
    isScript ? null : section("Only if", "Optional. Add limits, like only at night or only when someone's home.", conditions, sayCondition, CONDITION_KINDS, conditionKind, false),
    section("Then", "Add what it does, in order.", actions, sayAction, ACTION_KINDS, actionKind, true),
    status,
    h("div", { class: "actions start" }, save, runIt,
      h("a", { class: "btn ghost", href: `#/settings/${domain}s` }, "Cancel"),
      !isNew ? h("button", { class: "btn ghost danger", type: "button", onclick: async () => {
        if (!(await confirmSheet(`Delete ${model.alias || "this routine"}?`, "This can't be undone.", "Delete"))) return;
        try { await hub.rest("DELETE", `/api/config/${domain}/config/${encodeURIComponent(id)}`); toast("Deleted"); ctx.go(`#/settings/${domain}s`); }
        catch (e) { toast(e.message, "error"); }
      } }, icon("trash", 16), "Delete") : null),
  ];
}

export { spinner };
