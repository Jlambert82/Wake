// Wake setup — the Settings area. Everything Home Assistant's own Settings has, in plain words.
// The Wake app part (Home, Rooms, Devices, Scenes) stays for using the home; this part is for setting it up.

import { h, clear, icon, toast, busy, select, field, sheet, confirmSheet, empty, spinner, caps, md, wakeLogo } from "../ui.js?v=4.8.0";
import { searchResults } from "./search.js?v=4.8.0";
import { loadAll, domainOf, setVisible } from "../data.js?v=4.8.0";
import { VERSION, deviceName, integrationNames, humanize, flowStrings } from "../store.js?v=4.8.0";
import { circle, displayState } from "../tiles.js?v=4.8.0";
import { formatState } from "../states.js?v=4.8.0";

import { haLink, haUrl, isAdvanced, setAdvanced } from "../advanced.js?v=4.8.0";
// ---------- small building blocks ----------

export function head(title, desc, ...actions) {
  return h("header", { class: "admin-head" },
    h("div", { class: "grow" }, h("h1", {}, title), desc ? h("p", { class: "muted" }, desc) : null),
    actions.length ? h("div", { class: "head-actions" }, actions) : null);
}
const card = (title, ...body) => h("section", { class: "card" }, title ? h("div", { class: "card-head" }, h("h2", {}, title)) : null, ...body);
const note = (text) => h("div", { class: "banner subtle" }, icon("info", 18), h("span", {}, text));
const when = (t) => (t ? new Date(typeof t === "number" ? t * 1000 : t).toLocaleString() : "—");
const searchBox = (placeholder, onInput) => {
  const i = h("input", { type: "search", placeholder, "aria-label": placeholder });
  i.addEventListener("input", () => onInput(i.value.trim().toLowerCase()));
  return h("div", { class: "search", style: { marginBottom: "12px" } }, icon("search", 18), i);
};

// ---------- General: everything about the home ----------

async function general(ctx) {
  const { hub } = ctx;
  const cfg = await hub.ws("get_config");
  const imperial = cfg.unit_system?.temperature === "°F";
  const inp = (value, attrs = {}) => h("input", { type: "text", value: value ?? "", ...attrs });
  const name = inp(cfg.location_name);
  const tz = h("select", {});
  const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : [cfg.time_zone];
  if (!zones.includes(cfg.time_zone)) zones.unshift(cfg.time_zone);
  for (const z of zones) tz.append(h("option", { value: z, selected: z === cfg.time_zone }, z.replace(/_/g, " ")));
  const units = h("div", { class: "seg", role: "radiogroup", "aria-label": "Units" },
    ...[["us_customary", "°F, miles"], ["metric", "°C, kilometres"]].map(([v, l]) =>
      h("label", {}, h("input", { type: "radio", name: "units", value: v, checked: (v === "metric") !== imperial }), h("span", {}, l))));
  const lat = inp(cfg.latitude, { type: "number", step: "any" });
  const lon = inp(cfg.longitude, { type: "number", step: "any" });
  const elev = inp(cfg.elevation, { type: "number" });
  const radius = inp(cfg.radius, { type: "number" });
  const country = inp(cfg.country, { maxlength: "2", autocapitalize: "characters" });
  const currency = inp(cfg.currency, { maxlength: "3", autocapitalize: "characters" });
  const language = inp(cfg.language, { placeholder: "en" });
  const internal = inp(cfg.internal_url, { type: "url", placeholder: "http://homeassistant.local:8123" });
  const external = inp(cfg.external_url, { type: "url", placeholder: "https://example.duckdns.org" });
  const save = h("button", { class: "btn primary", type: "submit" }, "Save changes");
  const locate = h("button", { class: "btn ghost", type: "button", onclick: () => {
    if (!navigator.geolocation) return toast("This browser can't share location", "error");
    busy(locate, true, "Finding you…");
    navigator.geolocation.getCurrentPosition((p) => { lat.value = p.coords.latitude.toFixed(4); lon.value = p.coords.longitude.toFixed(4); busy(locate, false); },
      () => { busy(locate, false); toast("Couldn't get your location", "error"); });
  } }, "Use my location");
  const form = h("form", { novalidate: true },
    card("Home", field("Name", name), h("div", { class: "field" }, h("span", { class: "label" }, "Units"), units),
      h("div", { class: "two" }, field("Time zone", tz), field("Language", language, "Two letters, like en or es."))),
    card("Location", h("div", { class: "two" }, field("Latitude", lat), field("Longitude", lon)),
      h("div", { class: "actions start", style: { margin: "0 0 14px" } }, locate),
      h("div", { class: "two" }, field("Elevation", elev, "Used for sunrise and sunset."), field("Home zone size", radius, "How close counts as home, in metres."))),
    card("Region", h("div", { class: "two" }, field("Country", country, "Two letters, like US."), field("Currency", currency, "Three letters, like USD."))),
    card("Addresses", field("On your home network", internal, "How devices at home reach the hub."), field("From anywhere", external, "Leave empty if you don't use remote access.")),
    h("div", { class: "actions" }, save));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    busy(save, true, "Saving…");
    const num = (i) => (i.value === "" ? undefined : Number(i.value));
    const data = {
      location_name: name.value.trim() || cfg.location_name,
      unit_system: form.querySelector("input[name=units]:checked").value,
      time_zone: tz.value,
      latitude: num(lat), longitude: num(lon), elevation: num(elev), radius: num(radius),
      country: country.value.trim().toUpperCase() || undefined,
      currency: currency.value.trim().toUpperCase() || undefined,
      language: language.value.trim() || undefined,
      internal_url: internal.value.trim() || null,
      external_url: external.value.trim() || null,
    };
    for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
    try { await hub.ws("config/core/update", data); toast("Saved"); } catch (err) { toast(err.message, "error"); }
    busy(save, false);
  });
  return [head("General", "Your home's name, where it is, units and time zone."), form];
}

// ---------- Entities: every entity, with bulk changes ----------

async function entities(ctx) {
  const { hub } = ctx;
  const data = await loadAll(hub);
  const nameOf = await integrationNames(hub);
  const all = data.reg.map((e) => ({ e, st: data.stateOf.get(e.entity_id) }))
    .concat(data.states.filter((s) => !data.regOf.has(s.entity_id)).map((st) => ({ e: null, st })));
  const label = (x) => x.e?.name || x.st?.attributes?.friendly_name || x.e?.original_name || x.e?.entity_id || x.st.entity_id;
  const idOf = (x) => x.e?.entity_id || x.st.entity_id;
  let term = "";
  let filter = "all";
  let shown = 150;
  const picked = new Set();
  const box = h("div", {});
  const bar = h("div", { class: "bulk", hidden: true });
  const chips = h("div", { class: "chips", style: { marginBottom: "12px" } });
  const FILTERS = [["all", "All"], ["hidden", "Hidden"], ["disabled", "Turned off"], ["noarea", "No area"], ["yaml", "Can't be edited"]];
  const drawChips = () => clear(chips, FILTERS.map(([k, l]) => h("button", { class: `chip ${filter === k ? "on" : ""}`, onclick: () => { filter = k; drawChips(); draw(); } }, l)));

  const area = (x) => x.e?.area_id || (x.e?.device_id && data.deviceOf.get(x.e.device_id)?.area_id) || null;
  function list() {
    return all.filter((x) => {
      if (filter === "hidden" && !x.e?.hidden_by) return false;
      if (filter === "disabled" && !x.e?.disabled_by) return false;
      if (filter === "noarea" && (area(x) || !x.e)) return false;
      if (filter === "yaml" && x.e) return false;
      if (!term) return true;
      return `${label(x)} ${idOf(x)} ${x.e ? nameOf(x.e.platform) : ""} ${data.areaName(area(x)) || ""}`.toLowerCase().includes(term);
    }).sort((a, b) => label(a).localeCompare(label(b)));
  }
  function draw() {
    const l = list();
    clear(box, h("p", { class: "muted small" }, `${l.length} ${l.length === 1 ? "entity" : "entities"}`),
      h("div", { class: "card" }, h("div", { class: "list" }, l.slice(0, shown).map((x) => {
        const id = idOf(x);
        const cb = h("input", { type: "checkbox", "aria-label": `Select ${label(x)}`, checked: picked.has(id), disabled: !x.e });
        cb.addEventListener("change", () => { cb.checked ? picked.add(id) : picked.delete(id); drawBar(); });
        const item = { id, domain: domainOf(id), st: x.st, reg: x.e, name: label(x) };
        return h("div", { class: "row" }, cb, circle(item, 36),
          h("a", { class: "row-main", href: `#/settings/entity/${encodeURIComponent(id)}`, style: { textDecoration: "none" } },
            h("span", { class: "row-title" }, label(x)),
            h("span", { class: "row-sub" }, [id, x.e ? nameOf(x.e.platform) : "YAML", data.areaName(area(x))].filter(Boolean).join(" · "))),
          x.e?.disabled_by ? h("span", { class: "badge" }, "Off") : null,
          x.e?.hidden_by ? h("span", { class: "badge" }, "Hidden") : null,
          h("span", { class: "muted small", style: { minWidth: "90px", textAlign: "right" } }, x.st ? formatState(x.st) : "—"));
      }))),
      l.length > shown ? h("div", { class: "actions center" }, h("button", { class: "btn ghost", onclick: () => { shown += 300; draw(); } }, `Show more (${l.length - shown} left)`)) : null);
  }
  async function bulk(change, msg) {
    try {
      for (const id of picked) await hub.ws("config/entity_registry/update", { entity_id: id, ...change(data.regOf.get(id)) });
      toast(msg); picked.clear(); ctx.refresh();
    } catch (e) { toast(e.message, "error"); }
  }
  function drawBar() {
    bar.hidden = !picked.size;
    const areaSel = select([["", "Set area…"], ["__none", "No area"], ...data.home.areas.map((a) => [a.area_id, a.name])], "");
    areaSel.addEventListener("change", () => areaSel.value && bulk(() => ({ area_id: areaSel.value === "__none" ? null : areaSel.value }), "Area set"));
    const labelSel = select([["", "Add label…"], ...[...data.labelName.entries()].map(([id, n]) => [id, n])], "");
    labelSel.addEventListener("change", () => labelSel.value && bulk((e) => ({ labels: [...new Set([...(e.labels || []), labelSel.value])] }), "Label added"));
    clear(bar, h("strong", {}, `${picked.size} selected`),
      h("button", { class: "btn small", onclick: () => bulk(() => ({ hidden_by: "user" }), "Hidden") }, "Hide"),
      h("button", { class: "btn small", onclick: () => bulk(() => ({ hidden_by: null }), "Visible") }, "Show"),
      h("button", { class: "btn small", onclick: () => bulk(() => ({ disabled_by: "user" }), "Turned off") }, "Turn off"),
      h("button", { class: "btn small", onclick: () => bulk(() => ({ disabled_by: null }), "Turned on") }, "Turn on"),
      areaSel, labelSel,
      h("button", { class: "btn small ghost", onclick: () => { picked.clear(); draw(); drawBar(); } }, "Clear"));
  }
  drawChips(); draw(); drawBar();
  return [head("Entities", "Every light, switch, sensor and setting Home Assistant has. Select several to change them together."),
    searchBox("Search by name, ID, integration or area", (t) => { term = t; draw(); }), chips, bar, box];
}

// ---------- Helpers: toggles, numbers, timers… made in Home Assistant ----------

const HELPERS = [
  ["input_boolean", "Toggle", "An on/off switch you can use in routines, like “Guest mode”."],
  ["input_button", "Button", "Something to press that starts a routine."],
  ["input_number", "Number", "A number or slider, like a target temperature."],
  ["input_text", "Text", "A short piece of text."],
  ["input_select", "Dropdown", "A list of choices, like “Home, Away, Vacation”."],
  ["input_datetime", "Date and time", "A date, a time, or both."],
  ["counter", "Counter", "Counts up or down."],
  ["timer", "Timer", "Counts down from a set time."],
];

async function helpers(ctx) {
  const { hub } = ctx;
  const data = await loadAll(hub);
  const domains = new Set([...HELPERS.map((x) => x[0]), "schedule"]);
  const items = data.states.filter((s) => domains.has(domainOf(s.entity_id)))
    .sort((a, b) => (a.attributes?.friendly_name || a.entity_id).localeCompare(b.attributes?.friendly_name || b.entity_id));
  const typeName = (d) => HELPERS.find((x) => x[0] === d)?.[1] || humanize(d);
  const del = async (st) => {
    const d = domainOf(st.entity_id);
    if (!(await confirmSheet(`Delete ${st.attributes?.friendly_name || st.entity_id}?`, "Routines that use it will stop working.", "Delete"))) return;
    try {
      const reg = await hub.ws("config/entity_registry/get", { entity_id: st.entity_id });
      await hub.ws(`${d}/delete`, { [`${d}_id`]: reg.unique_id });
      toast("Deleted"); ctx.refresh();
    } catch (e) { toast(/not found|unknown/i.test(e.message) ? "This one was made in YAML, so it can only be removed there." : e.message, "error"); }
  };
  return [
    head("Helpers", "Small building blocks for routines: switches, numbers, lists and timers that live in Home Assistant.",
      h("button", { class: "btn primary", onclick: () => newHelper(ctx) }, icon("plus", 16), "New helper")),
    items.length ? card(null, h("div", { class: "list" }, items.map((st) => h("div", { class: "row" },
      circle({ id: st.entity_id, domain: domainOf(st.entity_id), st, name: "" }, 36),
      h("a", { class: "row-main", href: `#/settings/entity/${encodeURIComponent(st.entity_id)}`, style: { textDecoration: "none" } },
        h("span", { class: "row-title" }, st.attributes?.friendly_name || st.entity_id),
        h("span", { class: "row-sub" }, `${typeName(domainOf(st.entity_id))} · ${formatState(st)}`)),
      h("button", { class: "icon-btn", "aria-label": "Delete", onclick: () => del(st) }, icon("trash", 18))))))
      : empty("toggle", "No helpers yet", "Make a toggle like “Guest mode” to use in routines.", h("button", { class: "btn primary", onclick: () => newHelper(ctx) }, "New helper")),
  ];
}

function newHelper(ctx) {
  const s = sheet("New helper");
  const pickType = () => clear(s.body, h("div", { class: "menu-list" }, HELPERS.map(([d, n, desc]) =>
    h("button", { class: "row-btn", onclick: () => form(d, n) }, h("span", { class: "row-main" }, h("span", { class: "row-title" }, n), h("span", { class: "row-sub" }, desc)), icon("chevron", 18)))));
  const form = (domain, title) => {
    s.setTitle(`New ${title.toLowerCase()}`);
    const name = h("input", { type: "text" });
    const extra = {};
    const num = (k, v) => (extra[k] = h("input", { type: "number", value: v }));
    const fields = [field("Name", name)];
    if (domain === "input_number") fields.push(h("div", { class: "two" }, field("Lowest", num("min", 0)), field("Highest", num("max", 100))), field("Step", num("step", 1)));
    if (domain === "input_text") fields.push(h("div", { class: "two" }, field("Shortest", num("min", 0)), field("Longest", num("max", 100))));
    if (domain === "input_select") { extra.options = h("input", { type: "text", placeholder: "Home, Away, Vacation" }); fields.push(field("Choices", extra.options, "Separate them with commas.")); }
    if (domain === "input_datetime") { extra.mode = select([["both", "Date and time"], ["date", "Date only"], ["time", "Time only"]], "both"); fields.push(field("Holds", extra.mode)); }
    if (domain === "counter") fields.push(h("div", { class: "two" }, field("Starts at", num("initial", 0)), field("Step", num("step", 1))));
    if (domain === "timer") { extra.duration = h("input", { type: "text", value: "00:05:00" }); fields.push(field("Length", extra.duration, "Hours:minutes:seconds.")); }
    const save = h("button", { class: "btn primary", type: "submit" }, "Create");
    const f = h("form", { novalidate: true }, fields, h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: pickType }, "Back"), save));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!name.value.trim()) { f.querySelector(".field-error").textContent = "Give it a name"; return name.focus(); }
      const body = { name: name.value.trim() };
      for (const k of ["min", "max", "step", "initial"]) if (extra[k]) body[k] = Number(extra[k].value);
      if (domain === "input_select") body.options = extra.options.value.split(",").map((x) => x.trim()).filter(Boolean);
      if (domain === "input_select" && body.options.length < 1) return toast("Add at least one choice", "error");
      if (domain === "input_datetime") Object.assign(body, { has_date: extra.mode.value !== "time", has_time: extra.mode.value !== "date" });
      if (domain === "timer") body.duration = extra.duration.value.trim();
      if (domain === "input_number") body.mode = "slider";
      busy(save, true, "Creating…");
      try { await ctx.hub.ws(`${domain}/create`, body); s.close(); toast(`${body.name} created`); ctx.refresh(); }
      catch (err) { busy(save, false); toast(err.message, "error"); }
    });
    clear(s.body, f);
    name.focus();
  };
  pickType();
}

// ---------- Automations, scenes, scripts ----------

const ROUTINES = {
  automations: { domain: "automation", title: "Automations", desc: "Things that happen on their own, like lights at sunset. Turn one off to pause it.", api: "automation", edit: "automation" },
  scenes: { domain: "scene", title: "Scenes", desc: "Saved looks for several devices at once.", api: "scene", edit: "scene" },
  scripts: { domain: "script", title: "Scripts", desc: "Step-by-step actions you start yourself or from a routine.", api: "script", edit: "script" },
};

function routinesPage(kind) {
  return async (ctx) => {
    const { hub } = ctx;
    const R = ROUTINES[kind];
    const states = (await hub.ws("get_states")).filter((s) => domainOf(s.entity_id) === R.domain)
      .sort((a, b) => (a.attributes?.friendly_name || "").localeCompare(b.attributes?.friendly_name || ""));
    const idFor = (st) => (R.domain === "script" ? st.entity_id.split(".")[1] : st.attributes?.id);
    const box = h("div", {});
    const draw = (t = "") => clear(box, states.length ? card(null, h("div", { class: "list" }, states
      .filter((st) => !t || `${st.attributes?.friendly_name} ${st.entity_id}`.toLowerCase().includes(t))
      .map((st) => {
        const name = st.attributes?.friendly_name || st.entity_id;
        const id = idFor(st);
        const actions = h("div", { class: "row-actions" });
        if (R.domain === "automation") {
          const sw = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": `${name} on or off`, checked: st.state === "on" });
          sw.addEventListener("change", async () => { try { await hub.callService("automation", sw.checked ? "turn_on" : "turn_off", { entity_id: st.entity_id }); toast(sw.checked ? "Turned on" : "Paused"); } catch (e) { toast(e.message, "error"); } });
          actions.append(sw);
        }
        actions.append(h("button", { class: "btn small", onclick: async () => {
          try { await hub.callService(R.domain, R.domain === "automation" ? "trigger" : "turn_on", { entity_id: st.entity_id }); toast(`${name} ran`); } catch (e) { toast(e.message, "error"); }
        } }, R.domain === "scene" ? "Activate" : "Run"));
        if (id && R.domain !== "scene") actions.append(h("a", { class: "icon-btn", href: `#/settings/routine/${R.domain}/${encodeURIComponent(id)}`, "aria-label": `Edit ${name}` }, icon("edit", 18)));
        else if (id) { const l = haLink(hub, `/config/${R.edit}/edit/${id}`, "", "icon-btn"); if (l) actions.append(l); }
        if (id) actions.append(h("button", { class: "icon-btn", "aria-label": `Delete ${name}`, onclick: async () => {
          if (!(await confirmSheet(`Delete ${name}?`, "This can't be undone.", "Delete"))) return;
          try { await hub.rest("DELETE", `/api/config/${R.api}/config/${id}`); toast("Deleted"); ctx.refresh(); }
          catch (e) { toast(e.message, "error"); }
        } }, icon("trash", 18)));
        return h("div", { class: "row" },
          circle({ id: st.entity_id, domain: R.domain, st, name }, 36),
          h("a", { class: "row-main", href: `#/settings/entity/${encodeURIComponent(st.entity_id)}`, style: { textDecoration: "none" } },
            h("span", { class: "row-title" }, name),
            h("span", { class: "row-sub" }, st.attributes?.last_triggered ? `Last ran ${when(st.attributes.last_triggered)}` : R.domain === "automation" ? "Hasn't run yet" : formatState(st))),
          actions);
      }))) : empty("bolt", `No ${R.title.toLowerCase()} yet`, R.domain === "scene" ? "Make scenes in the Wake app." : "Select New to make one."));
    draw();
    return [
      head(R.title, R.desc, R.domain === "scene" ? haLink(hub, "/config/scene/edit/new", "New in Home Assistant")
        : h("a", { class: "btn primary", href: `#/settings/routine/${R.domain}/new` }, icon("plus", 16), "New")),
      searchBox(`Search ${R.title.toLowerCase()}`, draw),
      box,
    ];
  };
}

async function blueprints(ctx) {
  const { hub } = ctx;
  const lists = await Promise.all(["automation", "script"].map((d) => hub.ws("blueprint/list", { domain: d }).then((r) => Object.entries(r || {}).map(([path, b]) => ({ path, d, b }))).catch(() => [])));
  const all = lists.flat();
  return [
    head("Blueprints", "Ready-made routines you fill in, like “motion turns on a light”.", haLink(hub, "/config/blueprint/dashboard", "Manage in Home Assistant")),
    all.length ? card(null, h("div", { class: "list" }, all.map(({ path, d, b }) => h("div", { class: "row" },
      h("span", { class: "kind-ic" }, icon(d === "automation" ? "bolt" : "code", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, b.metadata?.name || path),
        h("span", { class: "row-sub" }, b.metadata?.description ? b.metadata.description.split("\n")[0].slice(0, 140) : `${humanize(d)} · ${path}`))))))
      : empty("bolt", "No blueprints", "Import blueprints in Home Assistant to use them here."),
  ];
}

// ---------- Areas, labels, zones, tags ----------

async function labels(ctx) {
  const { hub } = ctx;
  const [list, reg, devs] = await Promise.all([hub.ws("config/label_registry/list"), hub.ws("config/entity_registry/list"), hub.ws("config/device_registry/list")]);
  const uses = (id) => reg.filter((e) => (e.labels || []).includes(id)).length + devs.filter((d) => (d.labels || []).includes(id)).length;
  const edit = (l) => {
    const s = sheet(l ? "Edit label" : "New label");
    const name = h("input", { type: "text", value: l?.name || "" });
    const desc = h("input", { type: "text", value: l?.description || "" });
    const color = select([["", "No colour"], ...["red", "pink", "purple", "deep-purple", "indigo", "blue", "light-blue", "cyan", "teal", "green", "light-green", "lime", "yellow", "amber", "orange", "deep-orange", "brown", "grey", "blue-grey"].map((c) => [c, humanize(c)])], l?.color || "");
    const save = h("button", { class: "btn primary", type: "submit" }, l ? "Save" : "Create");
    const f = h("form", { novalidate: true }, field("Name", name), field("Description", desc), field("Colour", color),
      l?.name?.startsWith("Wake: ") ? note("The Wake app uses this label. Renaming it breaks that link.") : null,
      h("div", { class: "actions" }, save));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return name.focus();
      busy(save, true);
      const body = { name: name.value.trim(), description: desc.value.trim() || null, color: color.value || null };
      try {
        if (l) await hub.ws("config/label_registry/update", { label_id: l.label_id, ...body });
        else await hub.ws("config/label_registry/create", body);
        s.close(); toast("Saved"); ctx.refresh();
      } catch (err) { busy(save, false); toast(err.message, "error"); }
    });
    s.body.append(f);
    name.focus();
  };
  return [
    head("Labels", "Tags you can put on anything to group it. The Wake app uses labels that start with “Wake:”.",
      h("button", { class: "btn primary", onclick: () => edit(null) }, icon("plus", 16), "New label")),
    list.length ? card(null, h("div", { class: "list" }, list.sort((a, b) => a.name.localeCompare(b.name)).map((l) => h("div", { class: "row" },
      h("span", { class: "kind-ic" }, icon("tag", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, l.name), h("span", { class: "row-sub" }, [l.description, `Used ${uses(l.label_id)} times`].filter(Boolean).join(" · "))),
      h("button", { class: "icon-btn", "aria-label": `Edit ${l.name}`, onclick: () => edit(l) }, icon("edit", 18)),
      h("button", { class: "icon-btn", "aria-label": `Delete ${l.name}`, onclick: async () => {
        if (!(await confirmSheet(`Delete “${l.name}”?`, `It comes off the ${uses(l.label_id)} things that have it.`, "Delete"))) return;
        try { await hub.ws("config/label_registry/delete", { label_id: l.label_id }); toast("Deleted"); ctx.refresh(); } catch (e) { toast(e.message, "error"); }
      } }, icon("trash", 18)))))) : empty("tag", "No labels yet", "Make one to group things your own way."),
  ];
}

async function zones(ctx) {
  const { hub } = ctx;
  const [list, cfg] = await Promise.all([hub.ws("zone/list").catch(() => []), hub.ws("get_config")]);
  const edit = (z) => {
    const s = sheet(z ? `Edit ${z.name}` : "New zone");
    const name = h("input", { type: "text", value: z?.name || "" });
    const lat = h("input", { type: "number", step: "any", value: z?.latitude ?? cfg.latitude });
    const lon = h("input", { type: "number", step: "any", value: z?.longitude ?? cfg.longitude });
    const rad = h("input", { type: "number", value: z?.radius ?? 100 });
    const passive = h("input", { type: "checkbox", role: "switch", checked: !!z?.passive });
    const save = h("button", { class: "btn primary", type: "submit" }, z ? "Save" : "Create");
    const f = h("form", { novalidate: true }, field("Name", name, "Like Work, School or Gym."),
      h("div", { class: "two" }, field("Latitude", lat), field("Longitude", lon)), field("Size", rad, "Radius in metres."),
      h("label", { class: "check" }, passive, h("span", {}, "Only for routines"), h("small", { class: "hint" }, "People won't show as being here.")),
      h("div", { class: "actions" }, save));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return name.focus();
      busy(save, true);
      const body = { name: name.value.trim(), latitude: Number(lat.value), longitude: Number(lon.value), radius: Number(rad.value), passive: passive.checked, icon: z?.icon || "mdi:map-marker" };
      try {
        if (z) await hub.ws("zone/update", { zone_id: z.id, ...body });
        else await hub.ws("zone/create", body);
        s.close(); toast("Saved"); ctx.refresh();
      } catch (err) { busy(save, false); toast(err.message, "error"); }
    });
    s.body.append(f);
    name.focus();
  };
  return [
    head("Zones", "Places that matter, like work or school, for routines such as “when I leave work”.", h("button", { class: "btn primary", onclick: () => edit(null) }, icon("plus", 16), "New zone")),
    card(null, h("div", { class: "list" },
      h("a", { class: "row", href: "#/settings/general" }, h("span", { class: "kind-ic" }, icon("home", 18)),
        h("span", { class: "row-main" }, h("span", { class: "row-title" }, `Home · ${cfg.location_name}`), h("span", { class: "row-sub" }, `${cfg.latitude}, ${cfg.longitude} · change in General`)), icon("chevron", 18)),
      list.map((z) => h("div", { class: "row" }, h("span", { class: "kind-ic" }, icon("radar", 18)),
        h("span", { class: "row-main" }, h("span", { class: "row-title" }, z.name), h("span", { class: "row-sub" }, `${z.radius} m${z.passive ? " · routines only" : ""}`)),
        h("button", { class: "icon-btn", "aria-label": `Edit ${z.name}`, onclick: () => edit(z) }, icon("edit", 18)),
        h("button", { class: "icon-btn", "aria-label": `Delete ${z.name}`, onclick: async () => {
          if (!(await confirmSheet(`Delete ${z.name}?`, "Routines that use it will stop working.", "Delete"))) return;
          try { await hub.ws("zone/delete", { zone_id: z.id }); toast("Deleted"); ctx.refresh(); } catch (e) { toast(e.message, "error"); }
        } }, icon("trash", 18)))))),
  ];
}

async function tags(ctx) {
  const { hub } = ctx;
  const list = await hub.ws("tag/list").catch(() => null);
  if (!list) return [head("Tags", "NFC tags and QR codes that start routines."), note("Tags aren't turned on in this Home Assistant.")];
  return [
    head("Tags", "NFC tags and QR codes that start routines when you scan them with the Home Assistant app.", haLink(hub, "/config/tags", "Write a tag in Home Assistant")),
    list.length ? card(null, h("div", { class: "list" }, list.map((t) => h("div", { class: "row" }, h("span", { class: "kind-ic" }, icon("tag", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, t.name || t.id), h("span", { class: "row-sub" }, t.last_scanned ? `Last scanned ${when(t.last_scanned)}` : "Never scanned")),
      h("button", { class: "icon-btn", "aria-label": "Delete", onclick: async () => {
        if (!(await confirmSheet(`Delete ${t.name || t.id}?`, "Scanning it won't do anything anymore.", "Delete"))) return;
        try { await hub.ws("tag/delete", { tag_id: t.id }); toast("Deleted"); ctx.refresh(); } catch (e) { toast(e.message, "error"); }
      } }, icon("trash", 18)))))) : empty("tag", "No tags yet", "Scan a tag with the Home Assistant phone app to add it."),
  ];
}

// ---------- Voice assistants ----------

async function voice(ctx) {
  const { hub } = ctx;
  const [data, exposed, pipes] = await Promise.all([
    loadAll(hub),
    hub.ws("homeassistant/expose_entity/list").then((r) => r.exposed_entities || {}).catch(() => null),
    hub.ws("assist_pipeline/pipeline/list").catch(() => null),
  ]);
  if (!exposed) return [head("Voice assistants", "What voice assistants can control."), note("This Home Assistant doesn't share voice settings.")];
  const items = [...data.controls, ...data.sensors];
  const box = h("div", {});
  const set = async (ids, on) => {
    await hub.ws("homeassistant/expose_entity", { assistants: ["conversation"], entity_ids: ids, should_expose: on });
    for (const id of ids) exposed[id] = { ...(exposed[id] || {}), conversation: on };
  };
  const draw = (t = "") => clear(box, card(null, h("div", { class: "list" }, items.filter((i) => !t || i.name.toLowerCase().includes(t)).map((i) => {
    const sw = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": `${i.name} with voice`, checked: !!exposed[i.id]?.conversation });
    sw.addEventListener("change", async () => { try { await set([i.id], sw.checked); } catch (e) { sw.checked = !sw.checked; toast(e.message, "error"); } });
    return h("div", { class: "row" }, circle(i, 36), h("span", { class: "row-main" }, h("span", { class: "row-title" }, i.name), h("span", { class: "row-sub" }, data.areaName(i.area) || "No room")), sw);
  }))));
  draw();
  const all = (on) => h("button", { class: "btn ghost", onclick: async () => { try { await set(items.map((i) => i.id), on); toast(on ? "All can be used by voice" : "None can be used by voice"); draw(); } catch (e) { toast(e.message, "error"); } } }, on ? "Allow all" : "Allow none");
  return [
    head("Voice assistants", "Choose what Home Assistant's Assist can control when you talk to it.", all(true), all(false)),
    pipes?.pipelines?.length ? card("Assistants", h("div", { class: "list" }, pipes.pipelines.map((p) => h("div", { class: "row" },
      h("span", { class: "kind-ic" }, icon("mic", 18)), h("span", { class: "row-main" }, h("span", { class: "row-title" }, p.name),
        h("span", { class: "row-sub" }, [p.language, p.id === pipes.preferred_pipeline ? "Default" : null].filter(Boolean).join(" · ")))))),
      haLink(hub, "/config/voice-assistants/assistants", "Change in Home Assistant")) : null,
    h("span", { class: "caps section-label" }, "What voice can control"),
    searchBox("Search devices", draw),
    box,
  ];
}

// ---------- Dashboards and add-ons ----------

async function dashboards(ctx) {
  const { hub } = ctx;
  const list = await hub.ws("lovelace/dashboards/list").catch(() => []);
  const all = [{ url_path: "lovelace", title: "Overview", icon: "mdi:view-dashboard" }, ...list];
  return [
    head("Dashboards", "Home Assistant's own screens. The Wake app and wall panels don't use these.", haLink(hub, "/config/lovelace/dashboards", "Manage in Home Assistant")),
    card(null, h("div", { class: "list" }, all.map((d) => h(hub.demo || !isAdvanced() ? "div" : "a", { class: "row", href: hub.demo || !isAdvanced() ? undefined : haUrl(hub, `/${d.url_path}`), target: "_blank", rel: "noopener noreferrer" },
      h("span", { class: "kind-ic" }, icon("layers", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, d.title), h("span", { class: "row-sub" }, `/${d.url_path}${d.require_admin ? " · admins only" : ""}`)),
      hub.demo ? null : icon("external", 16))))),
  ];
}

async function addons(ctx) {
  const { hub } = ctx;
  const sup = supervisor(hub);
  const res = await sup("/addons").catch(() => null);
  if (!res) return [head("Add-ons", "Extra apps that run on the hub."), note("Add-ons need Home Assistant OS. This hub runs Home Assistant without them.")];
  const list = (res.addons || []).sort((a, b) => (b.update_available - a.update_available) || a.name.localeCompare(b.name));
  const waiting = list.filter((a) => a.update_available);
  const store = h("button", { class: "btn primary" }, icon("plus", 16), "Add-on store");
  store.addEventListener("click", () => addonStore(ctx, sup));
  const check = h("button", { class: "btn" }, icon("reset", 16), "Check for updates");
  check.addEventListener("click", async () => {
    busy(check, true, "Checking…");
    try { await sup("/store/reload", "post"); toast("Checked for updates"); ctx.refresh(); } catch (e) { busy(check, false); toast(e.message, "error"); }
  });
  const updateBtn = (a, label = "Update") => {
    const u = h("button", { class: "btn primary small" }, label);
    u.addEventListener("click", () => updateAddon(ctx, sup, a, u));
    return u;
  };
  let updateAll = null;
  if (waiting.length > 1) {
    updateAll = h("button", { class: "btn primary small" }, "Update all");
    updateAll.addEventListener("click", async () => {
      busy(updateAll, true, "Updating…");
      // Wake Gateway last: updating it restarts the connection this page uses.
      for (const a of [...waiting].sort((x, y) => isGateway(x) - isGateway(y))) {
        if (isGateway(a)) return updateAddon(ctx, sup, a, updateAll);
        try { await sup(`/store/addons/${a.slug}/update`, "post"); } catch (e) { busy(updateAll, false); toast(`${a.name}: ${e.message}`, "error"); return; }
      }
      toast("Everything is up to date"); ctx.refresh();
    });
  }
  return [
    head("Add-ons", "Extra apps that run on the hub, like file sharing or Zigbee2MQTT.", h("div", { class: "actions start" }, check, store)),
    waiting.length ? card(null, h("div", { class: "list" }, h("div", { class: "row" },
      h("span", { class: "kind-ic", style: { color: "var(--accent)" } }, icon("download", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, `${waiting.length} ${waiting.length === 1 ? "update" : "updates"} ready`),
        h("span", { class: "row-sub" }, waiting.map((a) => `${a.name} ${a.version_latest || ""}`.trim()).join(" · "))),
      updateAll || updateBtn(waiting[0])))) : null,
    card(null, h("div", { class: "list" }, list.map((a) => {
      const running = a.state === "started";
      const b = a.update_available ? updateBtn(a) : h("button", { class: "btn small" }, running ? "Stop" : "Start");
      if (!a.update_available) b.addEventListener("click", async () => {
        if (running && !(await confirmSheet(`Stop ${a.name}?`, "Anything that depends on it stops working until you start it again.", "Stop"))) return;
        busy(b, true);
        try { await sup(`/addons/${a.slug}/${running ? "stop" : "start"}`, "post"); toast(running ? "Stopped" : "Started"); ctx.refresh(); }
        catch (e) { busy(b, false); toast(e.message, "error"); }
      });
      const more = h("button", { class: "icon-btn", "aria-label": `More for ${a.name}` }, icon("more", 18));
      more.addEventListener("click", () => {
        const s = sheet(a.name);
        const act = (label, endpoint, done, danger) => h("button", { class: `btn ${danger ? "danger" : "ghost"}`, onclick: async (e) => {
          const btn = e.currentTarget;
          if (danger && !(await confirmSheet(`Uninstall ${a.name}?`, "Its settings and data are removed from the hub.", "Uninstall"))) return;
          busy(btn, true);
          try { await sup(endpoint, "post"); toast(done); s.close(); ctx.refresh(); } catch (err) { busy(btn, false); toast(err.message, "error"); }
        } }, label);
        const upd = h("button", { class: "btn primary" }, `Update to ${a.version_latest}`);
        upd.addEventListener("click", () => { s.close(); updateAddon(ctx, sup, a, null); });
        s.body.append(h("p", { class: "muted" }, a.description || ""),
          h("div", { class: "actions start" },
            a.update_available ? upd : null,
            a.update_available ? act(running ? "Stop" : "Start", `/addons/${a.slug}/${running ? "stop" : "start"}`, running ? "Stopped" : "Started") : null,
            act("Restart", `/addons/${a.slug}/restart`, "Restarted"),
            act("Uninstall", `/addons/${a.slug}/uninstall`, "Uninstalled", true),
            haLink(hub, `/hassio/addon/${a.slug}/config`, "Its settings")));
      });
      return h("div", { class: "row" }, h("span", { class: "kind-ic" }, icon("puzzle", 18)),
        h("span", { class: "row-main" }, h("span", { class: "row-title" }, a.name),
          h("span", { class: "row-sub" }, [running ? "Running" : "Stopped", a.update_available ? `${a.version} → ${a.version_latest}` : a.version].filter(Boolean).join(" · "))),
        h("div", { class: "row-actions" }, b, more));
    }))),
  ];
}

// Supervisor calls through Home Assistant. Home Assistant gives up on these after 10 seconds
// unless told otherwise, and installs and updates take longer, so changes wait as long as needed.
export function supervisor(hub) {
  return (endpoint, method = "get") => hub.ws("supervisor/api", method === "get" ? { endpoint, method } : { endpoint, method, timeout: null });
}

const isGateway = (a) => /(^|_)wake_gateway$/.test(a.slug || "");

// Update one add-on. Wake Gateway is the add-on serving this page, so updating it drops the
// connection on purpose: Wake waits for it to come back on the new version and reloads.
async function updateAddon(ctx, sup, a, btn) {
  if (btn) busy(btn, true, "Updating…");
  if (!isGateway(a)) {
    try { await sup(`/store/addons/${a.slug}/update`, "post"); toast(`${a.name} updated to ${a.version_latest}`); ctx.refresh(); }
    catch (e) { if (btn) busy(btn, false); toast(e.message, "error"); }
    return;
  }
  const s = sheet("Updating Wake");
  s.body.append(spinner(`Installing Wake Gateway ${a.version_latest || ""}. Wake restarts and this page reloads by itself, usually within a minute.`.replace("  ", " ")));
  try { await sup(`/store/addons/${a.slug}/update`, "post"); } catch (_) { /* the restart cuts the connection: expected */ }
  await waitForWake();
  location.reload();
}

export async function waitForWake() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(4000);
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${location.pathname}?up=${Date.now()}`, { cache: "no-store" }); if (r.ok) return; } catch (_) { /* still restarting */ }
    await wait(3000);
  }
}

// Automatic backups and their encryption key. A backup can't be restored without the key,
// so Wake makes one when backups are turned on and asks the owner to save it.
function newBackupKey() {
  // 28 random characters from A–Z and 0–9, every character equally likely (bytes 252+ are skipped).
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const chars = [];
  while (chars.length < 28) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 252 && chars.length < 28) chars.push(abc[b % 36]);
  }
  return Array.from({ length: 7 }, (_, g) => chars.slice(g * 4, g * 4 + 4).join("")).join("-");
}

function showBackupKey(key, fresh) {
  const s = sheet(fresh ? "Save your backup key" : "Backup encryption key");
  const copy = h("button", { class: "btn", type: "button" }, icon("copy", 16), "Copy");
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(key); toast("Copied"); } catch (_) { toast("Select the key and copy it instead.", "error"); }
  });
  const done = h("button", { class: "btn primary", type: "button", disabled: fresh }, "Done");
  done.addEventListener("click", () => s.close());
  const saved = h("input", { type: "checkbox" });
  saved.addEventListener("change", () => { done.disabled = !saved.checked; });
  clear(s.body,
    h("p", { class: "muted" }, "Your backups are locked with this key. To restore one, on this hub or a new one, you'll need it. Keep it somewhere safe outside the hub, like Apple Passwords."),
    h("p", { class: "center", style: { margin: "18px 0" } }, h("code", { style: { userSelect: "all", fontSize: "17px", letterSpacing: ".06em", padding: "10px 14px", display: "inline-block", borderRadius: "12px", background: "var(--fill)" } }, key)),
    fresh ? h("label", { class: "check" }, saved, h("span", {}, "I've saved the key somewhere safe")) : null,
    h("div", { class: "actions" }, copy, done));
}

async function automaticBackups(ctx) {
  const { hub } = ctx;
  const res = await hub.ws("backup/config/info").catch(() => null);
  if (!res) return null;
  const cfg = res.config || {};
  const key = cfg.create_backup?.password;
  const recurrence = cfg.schedule?.recurrence || "never";
  const copies = cfg.retention?.copies;
  const on = recurrence !== "never";
  const when = { daily: "Every day", mon: "Weekly", custom_days: "On chosen days" }[recurrence] || (on ? "On a schedule" : "Off");
  const turnOn = h("button", { class: "btn primary small" }, on ? "Add a key" : "Turn on");
  turnOn.addEventListener("click", async () => {
    busy(turnOn, true);
    try {
      const create = { ...(cfg.create_backup || {}) };
      if (!create.agent_ids?.length) {
        const agents = await hub.ws("backup/agents/info").catch(() => ({ agents: [] }));
        const local = (agents.agents || []).map((a) => a.agent_id).filter((id) => id.endsWith(".local"));
        create.agent_ids = local.length ? local : ["hassio.local"];
      }
      const newKey = create.password || newBackupKey();
      Object.assign(create, { password: newKey, include_all_addons: true, include_database: true });
      const update = { create_backup: create, automatic_backups_configured: true };
      if (!on) Object.assign(update, { schedule: { recurrence: "daily" }, retention: { copies: 7, days: null } });
      await hub.ws("backup/config/update", update);
      ctx.refresh();
      if (newKey !== key) showBackupKey(newKey, true);
    } catch (e) { busy(turnOn, false); toast(e.message, "error"); }
  });
  const showKey = h("button", { class: "btn small" }, "Show key");
  showKey.addEventListener("click", () => showBackupKey(key, false));
  const ready = on && key;
  return card("Automatic backups", h("div", { class: "list" },
    h("div", { class: "row" },
      h("span", { class: "kind-ic", style: { color: ready ? "var(--ok)" : "var(--warn)" } }, icon(ready ? "check" : "alert", 18)),
      h("span", { class: "row-main" },
        h("span", { class: "row-title" }, ready ? `${when}${copies ? `, keeping the last ${copies}` : ""}` : on ? "Backups aren't encrypted" : "Automatic backups are off"),
        h("span", { class: "row-sub" }, ready ? "Encrypted. Save the key outside the hub." : on ? "Add a key so they can be restored on a new hub." : "Turn them on so you can get your home back if the hub fails.")),
      ready ? showKey : turnOn)));
}

// The add-on store: everything the hub's add-on sources offer.
async function addonStore(ctx, sup) {
  const s = sheet("Add-on store", { wide: true });
  s.body.append(spinner("Loading the store…"));
  let res;
  try { res = await sup("/store"); } catch (e) { clear(s.body, note(e.message)); return; }
  const repos = new Map((res.repositories || []).map((r) => [r.slug, r.name]));
  const all = (res.addons || []).filter((a) => a.available !== false).sort((a, b) => a.name.localeCompare(b.name));
  const box = h("div", { class: "list" });
  const draw = (t = "") => clear(box, all.filter((a) => !t || `${a.name} ${a.description}`.toLowerCase().includes(t)).slice(0, 80).map((a) => {
    const btn = h("button", { class: "btn small", disabled: !!a.installed }, a.installed ? "Installed" : "Install");
    btn.addEventListener("click", async () => {
      if (!(await confirmSheet(`Install ${a.name}?`, `From ${repos.get(a.repository) || a.repository}. Add-ons run on your hub with access to your network, so only install ones you trust.`, "Install", { danger: false }))) return;
      busy(btn, true, "Installing…");
      try { await sup(`/store/addons/${a.slug}/install`, "post"); a.installed = true; toast(`${a.name} installed`); busy(btn, false); btn.textContent = "Installed"; btn.disabled = true; ctx.refresh(); }
      catch (e) { busy(btn, false); toast(e.message, "error"); }
    });
    return h("div", { class: "row" }, h("span", { class: "kind-ic" }, icon("puzzle", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, a.name),
        h("span", { class: "row-sub" }, [repos.get(a.repository), (a.description || "").slice(0, 120)].filter(Boolean).join(" · "))), btn);
  }));
  const search = searchBox("Search add-ons", draw);
  draw();
  clear(s.body, search, box);
}

// ---------- System: backups, logs, repairs, analytics, restart ----------

async function backups(ctx) {
  const { hub } = ctx;
  const info = await hub.ws("backup/info").catch(() => null);
  if (!info) return [head("Backups", "Copies of your whole setup."), note("This Home Assistant doesn't offer backups here."), haLink(hub, "/config/backup")];
  const list = (info.backups || []).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const autoCard = await automaticBackups(ctx);
  const size = (b) => b.size ?? Object.values(b.agents || {}).map((x) => x.size).find((x) => x != null);
  const make = h("button", { class: "btn primary" }, icon("plus", 16), "Back up now");
  make.addEventListener("click", async () => {
    busy(make, true, "Backing up…");
    try {
      await hub.ws("backup/generate_with_automatic_settings").catch(() => hub.ws("backup/generate", {}));
      toast("Backup started. It can take a few minutes.");
      setTimeout(ctx.refresh, 1500);
    } catch (e) { busy(make, false); toast(e.message, "error"); }
  });
  const mb = (b) => { const n = size(b); return n == null ? null : `${(n > 1e6 ? n / 1048576 : n).toFixed(1)} MB`; };
  const agentOf = (b) => Object.keys(b.agents || {})[0] || b.agent_ids?.[0] || "hassio.local";
  const isProtected = (b) => !!(b.protected || Object.values(b.agents || {}).some((a) => a.protected));
  const download = async (b, btn) => {
    busy(btn, true);
    try {
      const res = await fetch(`${hub.base}/api/backup/download/${encodeURIComponent(b.backup_id)}?agent_id=${encodeURIComponent(agentOf(b))}`,
        { headers: { Authorization: `Bearer ${await hub.accessToken()}` } });
      if (!res.ok) throw new Error(res.status === 429 ? "Too many tries. Wait a minute." : "Couldn't download it");
      const url = URL.createObjectURL(await res.blob());
      const a = h("a", { href: url, download: `${(b.name || "wake-backup").replace(/[^\w.-]+/g, "_")}.tar` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { toast(e.message, "error"); }
    busy(btn, false);
  };
  const restore = (b) => {
    const s = sheet(`Restore ${b.name || "backup"}?`);
    const pw = h("input", { type: "password", autocomplete: "off" });
    const confirmIn = h("input", { type: "text", autocapitalize: "characters", spellcheck: "false" });
    const go = h("button", { class: "btn danger", type: "submit" }, "Restore");
    const f = h("form", { novalidate: true },
      h("p", { class: "muted" }, `Your whole setup goes back to how it was on ${when(b.date)}. Anything changed since then is lost. The hub restarts and is offline for a few minutes.`),
      isProtected(b) ? field("Backup encryption key", pw, "The key you saved when backups were set up.") : null,
      field("Type RESTORE to confirm", confirmIn),
      h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => s.close() }, "Cancel"), go));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (confirmIn.value.trim().toUpperCase() !== "RESTORE") return confirmIn.focus();
      if (isProtected(b) && !pw.value) return pw.focus();
      busy(go, true, "Starting…");
      try {
        await hub.ws("backup/restore", { backup_id: b.backup_id, agent_id: agentOf(b), password: pw.value || undefined,
          restore_homeassistant: true, restore_database: true, restore_addons: b.addons?.map((a) => a.slug), restore_folders: b.folders });
        s.close();
        toast("Restoring. Wake will reconnect when the hub is back.");
      } catch (err) { busy(go, false); toast(err.message, "error"); }
    });
    clear(s.body, f);
    confirmIn.focus();
  };
  const upload = h("label", { class: "btn ghost" }, icon("plus", 16), "Upload a backup",
    h("input", { type: "file", accept: ".tar", hidden: true, onchange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const fd = new FormData();
      fd.append("file", file);
      toast("Uploading…");
      try {
        const res = await fetch(`${hub.base}/api/backup/upload?agent_id=${encodeURIComponent(list[0] ? agentOf(list[0]) : "hassio.local")}`,
          { method: "POST", body: fd, headers: { Authorization: `Bearer ${await hub.accessToken()}` } });
        if (!res.ok) throw new Error("Couldn't upload that file");
        toast("Uploaded"); ctx.refresh();
      } catch (err) { toast(err.message, "error"); }
    } }));
  return [
    head("Backups", "Copies of your whole setup, so you can restore it if something goes wrong.", make, hub.demo ? null : upload),
    info.backing_up ? note("A backup is being made right now.") : null,
    autoCard,
    list.length ? card(null, h("div", { class: "list" }, list.map((b) => {
      const dl = h("button", { class: "icon-btn", "aria-label": `Download ${b.name || "backup"}` }, icon("download", 18));
      dl.addEventListener("click", () => download(b, dl));
      return h("div", { class: "row" }, h("span", { class: "kind-ic" }, icon("download", 18)),
        h("span", { class: "row-main" }, h("span", { class: "row-title" }, b.name || when(b.date)),
          h("span", { class: "row-sub" }, [when(b.date), mb(b), isProtected(b) ? "Encrypted" : null].filter(Boolean).join(" · "))),
        h("div", { class: "row-actions" },
          h("button", { class: "btn small ghost", onclick: () => restore(b) }, "Restore"),
          hub.demo ? null : dl,
          h("button", { class: "icon-btn", "aria-label": `Delete ${b.name || "backup"}`, onclick: async () => {
            if (!(await confirmSheet("Delete this backup?", "You won't be able to restore to this point.", "Delete"))) return;
            try { await hub.ws("backup/delete", { backup_id: b.backup_id }); toast("Deleted"); ctx.refresh(); } catch (e) { toast(e.message, "error"); }
          } }, icon("trash", 18))));
    }))) : empty("download", "No backups yet", "Make one now so you can get back to this point."),
  ];
}

async function logs(ctx) {
  const { hub } = ctx;
  const list = await hub.ws("system_log/list").catch(() => []);
  let level = "all";
  const box = h("div", {});
  const chips = h("div", { class: "chips", style: { marginBottom: "12px" } });
  const tone = { ERROR: "bad", CRITICAL: "bad", WARNING: "warn" };
  const draw = () => {
    clear(chips, [["all", "All"], ["ERROR", "Errors"], ["WARNING", "Warnings"]].map(([k, l]) => h("button", { class: `chip ${level === k ? "on" : ""}`, onclick: () => { level = k; draw(); } }, l)));
    const l = list.filter((x) => level === "all" || x.level === level || (level === "ERROR" && x.level === "CRITICAL"));
    clear(box, l.length ? card(null, h("div", { class: "list" }, l.map((x) => h("details", { class: "row log" },
      h("summary", {}, h("span", { class: `badge ${tone[x.level] || ""}` }, x.level), " ",
        h("span", { class: "row-title", style: { display: "inline" } }, (Array.isArray(x.message) ? x.message[0] : x.message).slice(0, 160)),
        h("div", { class: "row-sub" }, [x.name, when(x.timestamp), x.count > 1 ? `${x.count} times` : null].filter(Boolean).join(" · "))),
      h("pre", { class: "report" }, [...(Array.isArray(x.message) ? x.message : [x.message]), x.source ? `\n${x.source.join(":")}` : "", x.exception || ""].join("\n"))))))
      : empty("check", "Nothing to show", "No problems logged since Home Assistant started."));
  };
  draw();
  return [
    head("Logs", "Problems Home Assistant noticed since it started. Useful when something isn't working.",
      h("button", { class: "btn ghost", onclick: async () => { try { await hub.callService("system_log", "clear"); toast("Cleared"); ctx.refresh(); } catch (e) { toast(e.message, "error"); } } }, "Clear"),
      h("button", { class: "btn ghost", onclick: () => fullLog(hub) }, "Full log")),
    chips, box,
  ];
}

// The hub's complete log (Home Assistant OS only), newest at the bottom.
function fullLog(hub) {
  return logSheet(hub, "Full log", ["/api/hassio/core/logs/latest?lines=500", "/api/hassio/core/logs"]);
}

// A log from the Supervisor in a sheet you can search and copy. Tries each path in turn.
export async function logSheet(hub, title, paths) {
  const s = sheet(title, { wide: true });
  s.body.append(spinner("Loading…"));
  let text = "";
  try {
    if (hub.demo) throw new Error("demo");
    const auth = { Authorization: `Bearer ${await hub.accessToken()}`, Accept: "text/plain" };
    let res = null;
    for (const p of paths) { res = await fetch(`${hub.base}${p}`, { headers: auth }); if (res.ok) break; }
    if (!res || !res.ok) throw new Error();
    text = (await res.text()).replace(/\x1b\[[0-9;]*m/g, "");
  } catch (_) {
    clear(s.body, note(hub.demo ? "The demo hub has no logs." : "This hub doesn't offer this log here."));
    return;
  }
  const pre = h("pre", { class: "report", style: { maxHeight: "60vh", overflow: "auto" } });
  const draw = (t = "") => { pre.textContent = t ? text.split("\n").filter((l) => l.toLowerCase().includes(t)).join("\n") : text; };
  draw();
  clear(s.body, searchBox("Search the log", draw), pre,
    h("div", { class: "actions" }, h("button", { class: "btn ghost", onclick: async () => {
      try { await navigator.clipboard.writeText(pre.textContent); toast("Copied"); } catch (_) { toast("Select the text and copy it instead.", "error"); }
    } }, icon("copy", 16), "Copy")));
  pre.scrollTop = pre.scrollHeight;
}

// Run a repair's "fix" steps. Most are one confirm screen; anything with questions goes to Advanced.
async function fixIssue(ctx, issue, title) {
  const { hub } = ctx;
  const s = sheet(title);
  s.body.append(spinner("Checking…"));
  const strings = await flowStrings(hub, issue.domain, "issues");
  const t = (k) => strings[`component.${issue.domain}.issues.${issue.translation_key || issue.issue_id}.fix_flow.${k}`];
  const fill = (txt, ph) => (txt || "").replace(/\{(\w+)\}/g, (m, k) => ph?.[k] ?? m);
  const render = (st) => {
    if (st.type === "create_entry") { clear(s.body, h("p", {}, "Fixed."), h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => { s.close(); ctx.refresh(); } }, "Done"))); return; }
    if (st.type === "abort") { clear(s.body, note(fill(t(`abort.${st.reason}`), st.description_placeholders) || humanize(st.reason)), h("div", { class: "actions" }, h("button", { class: "btn ghost", onclick: () => s.close() }, "Close"))); return; }
    if (st.type === "form" && !(st.data_schema || []).length) {
      const go = h("button", { class: "btn primary" }, "Fix it");
      go.addEventListener("click", async () => {
        busy(go, true);
        try { render(await hub.rest("POST", `/api/repairs/issues/fix/${st.flow_id}`, {})); } catch (e) { busy(go, false); toast(e.message, "error"); }
      });
      clear(s.body, md(fill(t(`step.${st.step_id}.description`), st.description_placeholders) || "Wake can fix this for you."),
        h("div", { class: "actions" }, h("button", { class: "btn ghost", onclick: () => s.close() }, "Cancel"), go));
      return;
    }
    clear(s.body, note("This one needs a few answers Wake can't ask yet."), haLink(hub, "/config/repairs", "Fix in Home Assistant"),
      h("div", { class: "actions" }, h("button", { class: "btn ghost", onclick: () => s.close() }, "Close")));
  };
  try {
    render(await hub.rest("POST", "/api/repairs/issues/fix", { handler: issue.domain, issue_id: issue.issue_id }));
  } catch (e) {
    clear(s.body, note(e.message));
  }
}

async function repairs(ctx) {
  const { hub } = ctx;
  const [res, nameOf] = await Promise.all([hub.ws("repairs/list_issues").catch(() => null), integrationNames(hub)]);
  const domains = [...new Set((res?.issues || []).map((i) => i.domain))];
  const strings = Object.assign({}, ...(await Promise.all(domains.map((d) => flowStrings(hub, d, "issues")))));
  const titleOf = (i) => (strings[`component.${i.domain}.issues.${i.translation_key || i.issue_id}.title`] || "")
    .replace(/\{(\w+)\}/g, (m, k) => i.translation_placeholders?.[k] ?? m) || humanize(i.translation_key || i.issue_id);
  const issues = (res?.issues || []).filter((i) => !i.dismissed_version);
  const open = issues.filter((i) => !i.ignored);
  const ignored = issues.filter((i) => i.ignored);
  const row = (i) => h("div", { class: "row" },
    h("span", { class: "kind-ic" }, icon("alert", 18)),
    h("span", { class: "row-main" }, h("span", { class: "row-title" }, `${nameOf(i.domain)}: ${titleOf(i)}`),
      h("span", { class: "row-sub" }, [i.severity ? humanize(i.severity) : null, i.breaks_in_ha_version ? `Breaks in ${i.breaks_in_ha_version}` : null].filter(Boolean).join(" · "))),
    i.is_fixable && !i.ignored ? h("button", { class: "btn small", onclick: () => fixIssue(ctx, i, titleOf(i)) }, "Fix") : null,
    i.learn_more_url ? h("a", { class: "btn small ghost", href: i.learn_more_url, target: "_blank", rel: "noopener noreferrer" }, "Learn more") : null,
    h("button", { class: "btn small ghost", onclick: async () => {
      try { await hub.ws("repairs/ignore_issue", { domain: i.domain, issue_id: i.issue_id, ignore: !i.ignored }); toast(i.ignored ? "Showing again" : "Ignored"); ctx.refresh(); } catch (e) { toast(e.message, "error"); }
    } }, i.ignored ? "Unignore" : "Ignore"));
  return [
    head("Repairs", "Things the hub needs you to look at, like an integration that changed.", haLink(hub, "/config/repairs", "Open in Home Assistant")),
    open.length ? card(null, h("div", { class: "list" }, open.map(row))) : empty("check", "Nothing to repair", "Everything looks good."),
    ignored.length ? [h("span", { class: "caps section-label" }, "Ignored"), card(null, h("div", { class: "list" }, ignored.map(row)))] : null,
  ];
}

async function system(ctx) {
  const { hub } = ctx;
  const [cfg, analytics] = await Promise.all([hub.ws("get_config"), hub.ws("analytics").catch(() => null)]);
  const restart = h("button", { class: "btn ghost danger" }, "Restart Home Assistant");
  restart.addEventListener("click", async () => {
    if (!(await confirmSheet("Restart Home Assistant?", "Everything stops for a minute or two, then comes back. Devices keep their settings.", "Restart"))) return;
    try { await hub.callService("homeassistant", "restart"); toast("Restarting. This page will reconnect."); } catch (e) { toast(e.message, "error"); }
  });
  const reload = h("button", { class: "btn ghost" }, "Reload YAML settings");
  reload.addEventListener("click", async () => {
    busy(reload, true);
    try { await hub.callService("homeassistant", "reload_all"); toast("Reloaded"); } catch (e) { toast(e.message, "error"); }
    busy(reload, false);
  });
  const prefs = analytics?.preferences || {};
  const pref = (key, label, hint) => {
    const sw = h("input", { type: "checkbox", role: "switch", checked: !!prefs[key] });
    sw.addEventListener("change", async () => {
      try { await hub.ws("analytics/preferences", { preferences: { ...prefs, [key]: sw.checked } }); prefs[key] = sw.checked; toast("Saved"); }
      catch (e) { sw.checked = !sw.checked; toast(e.message, "error"); }
    });
    return h("label", { class: "check" }, sw, h("span", {}, label), h("small", { class: "hint" }, hint));
  };
  const adv = h("input", { type: "checkbox", role: "switch", checked: isAdvanced() });
  adv.addEventListener("change", () => { setAdvanced(adv.checked); toast(adv.checked ? "Advanced mode on" : "Advanced mode off"); });
  return [
    head("System", "Restart, share anonymous stats, and see versions."),
    card("Restart", h("p", { class: "muted" }, "Restart if something stops responding, or after changing YAML files."), h("div", { class: "actions start" }, reload, restart)),
    analytics ? card("Help improve Home Assistant",
      pref("base", "Share basic info", "Version and install type. Never anything about you."),
      pref("usage", "Share which integrations you use", "Helps the developers focus on popular ones."),
      pref("statistics", "Share counts", "How many devices and automations, not what they are.")) : null,
    card("Advanced",
      h("label", { class: "check" }, adv, h("span", {}, "Show links to Home Assistant's own screens"),
        h("small", { class: "hint" }, "For whoever installs or supports this hub. They open on port 8123 and only work on the home network."))),
    card("About",
      h("div", { class: "kv" },
        h("span", {}, "Home Assistant"), h("span", {}, cfg.version || "—"),
        h("span", {}, "Wake setup"), h("span", {}, VERSION),
        h("span", {}, "Hub address"), h("span", {}, hub.demo ? "Demo hub (nothing is saved)" : hub.base),
        h("span", {}, "Config folder"), h("span", {}, cfg.config_dir || "—"),
        h("span", {}, "Wake account"), h("span", { class: "muted" }, "Coming later. Everything here runs on your hub.")),
      h("div", { class: "actions start" }, h("a", { class: "btn ghost", href: "#/settings/check" }, "Something missing? Check lights"),
        h("button", { class: "btn ghost danger", onclick: ctx.signOut }, icon("logout", 16), "Sign out"))),
  ];
}

// ---------- the Settings menu ----------

// [id, title, description, icon, page(ctx, param), group]
// Every Settings page: [id, title, description, icon, page, group, colour]. Order is the order shown.
// The first four groups are what most people need; "More" holds the rest.
export function sections(views) {
  return [
    ["general", "General", "Name, location, units, time zone", "home", general, "Home", "#8E8E93"],
    ["people", "People", "Who can sign in", "users", views.people, "Home", "#0A84FF"],
    ["areas", "Rooms and floors", "Where things are", "door", views.areas, "Home", "#FF9F0A"],
    ["security", "Security", "Two-step sign-in and signed-in devices", "shield", views.security, "Home", "#30D158"],
    ["screens", "Screens", "Wall screens around the home", "grid", views.screens, "Home", "#64D2FF"],
    ["add", "Add a device", "Find and set up new devices", "plus", views.add, "Devices", "#0A84FF"],
    ["devices", "Devices", "Every piece of hardware", "device", views.hardware, "Devices", "#5E5CE6"],
    ["integrations", "Integrations", "Brands, bridges and accounts", "puzzle", views.integrations, "Devices", "#BF5AF2"],
    ["hidden", "Hidden", "Things kept out of the Wake app", "eyeoff", views.hidden, "Devices", "#8E8E93"],
    ["automations", "Automations", "Things that happen on their own", "bolt", routinesPage("automations"), "Automations", "#FF9F0A"],
    ["scenes", "Scenes", "Saved looks for several devices", "sparkles", routinesPage("scenes"), "Automations", "#FF6FA8"],
    ["updates", "Updates", "Wake, Home Assistant and device firmware", "download", views.updates, "Hub", "#30D158"],
    ["backups", "Backups", "Copies of your setup", "cloud", backups, "Hub", "#64D2FF"],
    ["addons", "Add-ons", "Extra apps on the hub", "puzzle", addons, "Hub", "#BF5AF2"],
    ["system", "System", "Restart, stats, about", "settings", system, "Hub", "#8E8E93"],
    ["repairs", "Repairs", "Things that need a look", "alert", repairs, "More", "#FF9F0A"],
    ["logs", "Logs", "Problems Home Assistant noticed", "doc", logs, "More", "#8E8E93"],
    ["zones", "Zones", "Places like work or school", "radar", zones, "More", "#30D158"],
    ["labels", "Labels", "Group things your own way", "tag", labels, "More", "#FFD60A"],
    ["entities", "Entities", "Every light, sensor and setting", "layers", entities, "More", "#5E5CE6"],
    ["helpers", "Helpers", "Toggles, numbers and timers for routines", "toggle", helpers, "More", "#64D2FF"],
    ["scripts", "Scripts", "Step-by-step actions", "code", routinesPage("scripts"), "More", "#8E8E93"],
    ["blueprints", "Blueprints", "Ready-made routines", "bolt", blueprints, "More", "#0A84FF"],
    ["tags", "Tags", "NFC tags and QR codes", "tag", tags, "More", "#FF9F0A"],
    ["voice", "Voice assistants", "What Assist can control", "mic", voice, "More", "#FF375F"],
    ["dashboards", "Dashboards", "Home Assistant's own screens", "grid", dashboards, "More", "#5E5CE6"],
  ];
}

// Settings home: the hub at the top, a search box, then short grouped lists like iPhone Settings.
// The first groups hold what most people need; everything else is under "More".
export async function landing(ctx, list) {
  const { hub } = ctx;
  const [data, issues] = await Promise.all([loadAll(hub), hub.ws("repairs/list_issues").then((r) => (r.issues || []).filter((i) => !i.ignored).length).catch(() => 0)]);
  const updates = data.states.filter((s) => domainOf(s.entity_id) === "update" && s.state === "on").length;
  const badge = { updates, repairs: issues };
  const count = {
    integrations: new Set(data.home.entries.filter((e) => e.source !== "ignore").map((e) => e.domain)).size, devices: data.home.devices.length,
    areas: data.home.areas.length, people: data.states.filter((s) => s.entity_id.startsWith("person.")).length, hidden: data.hidden.length,
    automations: data.states.filter((s) => s.entity_id.startsWith("automation.")).length, scenes: data.states.filter((s) => s.entity_id.startsWith("scene.")).length,
  };
  const cfg = data.home.config || {};

  const tile = (s) => h("span", { class: "s-ic", style: { background: s[6] } }, icon(s[3], 16));
  const row = (s) => h("a", { class: "set-row", href: `#/settings/${s[0]}` }, tile(s),
    h("span", { class: "set-text" }, h("span", { class: "t" }, s[1])),
    badge[s[0]] ? h("span", { class: "set-badge" }, String(badge[s[0]])) : count[s[0]] ? h("span", { class: "set-val" }, String(count[s[0]])) : null,
    icon("chevron", 16));
  const groups = [...new Set(list.map((s) => s[5]))];

  const attention = [
    updates ? h("a", { class: "set-row", href: "#/settings/updates" }, h("span", { class: "s-ic", style: { background: "#0A84FF" } }, icon("download", 16)),
      h("span", { class: "set-text" }, h("span", { class: "t" }, `${updates} ${updates === 1 ? "update" : "updates"} available`)), h("span", { class: "set-badge" }, String(updates)), icon("chevron", 16)) : null,
    issues ? h("a", { class: "set-row", href: "#/settings/repairs" }, h("span", { class: "s-ic", style: { background: "#FF9F0A" } }, icon("alert", 16)),
      h("span", { class: "set-text" }, h("span", { class: "t" }, `${issues} ${issues === 1 ? "thing needs" : "things need"} a look`)), h("span", { class: "set-badge" }, String(issues)), icon("chevron", 16)) : null,
  ].filter(Boolean);

  const lists = h("div", {},
    attention.length ? h("div", { class: "set-group" }, attention) : null,
    groups.map((g) => {
      const items = list.filter((s) => s[5] === g);
      if (g === "More") {
        return h("details", { class: "set-more" },
          h("summary", { class: "set-row" }, h("span", { class: "s-ic", style: { background: "#8E8E93" } }, icon("more", 16)),
            h("span", { class: "set-text" }, h("span", { class: "t" }, "More"), h("span", { class: "d" }, "Repairs, logs, zones, labels, entities, helpers, scripts and more")),
            icon("chevron", 16)),
          h("div", { class: "set-group" }, items.map(row)));
      }
      return h("div", { class: "set-group" }, items.map(row));
    }));

  const results = h("div", {});
  const input = h("input", { type: "search", placeholder: "Search settings, devices and rooms", "aria-label": "Search settings", autocomplete: "off" });
  let seq = 0;
  input.addEventListener("input", async () => {
    const my = ++seq;
    const out = await searchResults(hub, list, input.value);
    if (my !== seq) return;
    clear(results, out);
    lists.hidden = !!out;
  });

  return h("div", { class: "set-home" },
    h("h1", { class: "set-title" }, "Settings"),
    h("a", { class: "set-hub", href: "#/settings/general" },
      wakeLogo(46, { shadow: false }),
      h("span", { class: "set-text" }, h("span", { class: "t" }, cfg.location_name || "Home"),
        h("span", { class: "d" }, [`Wake ${VERSION}`, cfg.version ? `Home Assistant ${cfg.version}` : null, hub.demo ? "Demo hub" : null].filter(Boolean).join(" · "))),
      icon("chevron", 16)),
    h("div", { class: "search set-search" }, icon("search", 18), input),
    results,
    lists);
}

export { spinner, caps, deviceName, displayState, setVisible };
