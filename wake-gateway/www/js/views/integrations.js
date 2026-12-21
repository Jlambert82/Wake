// Integrations: every brand, bridge and account linked to the hub, and everything each one brought in.

import { h, clear, icon, toast, busy, confirmSheet, kindIcon, caps, empty, sheet, spinner, field } from "../ui.js?v=4.4.5";
import { loadHome, deviceName, integrationNames, SERVICES } from "../store.js?v=4.4.5";
import { loadEntities, kindKey, isOn, domainOfId } from "../states.js?v=4.4.5";
import { entityRow } from "../rows.js?v=4.4.5";
import { openFlow } from "../flow.js?v=4.4.5";
import { deviceIconName, deviceIconFor, brandIcon } from "../icons.js?v=4.4.5";

const STATE = {
  loaded: ["Connected", "ok"],
  setup_retry: ["Can't connect · retrying", "warn"],
  setup_error: ["Setup failed", "bad"],
  migration_error: ["Needs attention", "bad"],
  not_loaded: ["Off", ""],
  setup_in_progress: ["Connecting", ""],
  failed_unload: ["Needs a restart", "warn"],
};
const RANK = { bad: 3, warn: 2, ok: 1, "": 0 };
// Parts of Home Assistant itself, listed separately so brands come first.
const BUILT_IN = new Set(["sun", "go2rtc", "backup", "radio_browser", "shopping_list", "met", "google_translate", "hassio",
  "homeassistant_sky_connect", "homeassistant_connect_zbt2", "homeassistant_yellow", "switch_as_x", "template", "group",
  "utility_meter", "derivative", "threshold", "min_max", "counter", "timer", "input_boolean", "local_calendar", "local_todo",
  "thread", "otbr", "bluetooth", "dhcp", "zeroconf", "cloud", "mobile_app", "analytics", "person", "zone", "tts", "stt"]);

const entryState = (e) => (e.disabled_by ? ["Turned off", ""] : STATE[e.state] || [e.state, ""]);

export async function integrations(ctx) {
  const { hub } = ctx;
  const [entries, , nameOf] = await Promise.all([hub.ws("config_entries/get", {}), loadHome(hub), integrationNames(hub)]);
  const { reg } = await loadEntities(hub);
  const ignored = entries.filter((e) => e.source === "ignore");
  const byDomain = new Map();
  for (const e of entries.filter((x) => x.source !== "ignore")) {
    if (!byDomain.has(e.domain)) byDomain.set(e.domain, []);
    byDomain.get(e.domain).push(e);
  }
  const allDevices = await hub.ws("config/device_registry/list");
  const summary = [...byDomain.entries()].map(([domain, list]) => {
    const ids = new Set(list.map((e) => e.entry_id));
    const devices = allDevices.filter((d) => d.entry_type !== "service" && d.config_entries.some((x) => ids.has(x))).length;
    const entities = reg.filter((e) => ids.has(e.config_entry_id)).length;
    const worst = list.map(entryState).sort((a, b) => RANK[b[1]] - RANK[a[1]])[0];
    const off = list.every((e) => e.disabled_by);
    return { domain, name: nameOf(domain), list, devices, entities, worst, off };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const has = (d) => byDomain.has(d);
  const row = (it) => h("a", { class: "row", href: `#/settings/integration/${it.domain}` },
    brandIcon(it.domain, { size: 36 }),
    h("div", { class: "row-main" },
      h("span", { class: "row-title" }, it.name),
      h("span", { class: "row-sub" }, [
        it.list.length > 1 ? `${it.list.length} connections` : it.list[0].title !== it.name ? it.list[0].title : null,
        it.devices ? `${it.devices} ${it.devices === 1 ? "device" : "devices"}` : null,
        `${it.entities} ${it.entities === 1 ? "entity" : "entities"}`,
      ].filter(Boolean).join(" · "))),
    it.off ? h("span", { class: "badge" }, "Turned off")
      : it.worst[1] && it.worst[1] !== "ok" ? h("span", { class: `badge ${it.worst[1]}` }, it.worst[0]) : null,
    icon("chevron", 18));

  const attention = summary.filter((s) => !s.off && (s.worst[1] === "bad" || s.worst[1] === "warn"));
  const brands = summary.filter((s) => !BUILT_IN.has(s.domain));
  const builtIn = summary.filter((s) => BUILT_IN.has(s.domain));

  const sections = [
    attention.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Needs a look"), caps(String(attention.length))),
      h("div", { class: "list" }, attention.map(row))) : null,
    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Brands and accounts"), caps(String(brands.length))),
      brands.length ? h("div", { class: "list" }, brands.map(row)) : h("p", { class: "muted pad" }, "Nothing connected yet.")),
    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Connect a service")),
      h("div", { class: "brand-grid" }, SERVICES.map((sv) => h("button", { class: "brand", onclick: () => openFlow(hub, { handler: sv.domain, name: sv.name, onDone: ctx.refresh }) },
        brandIcon(sv.domain, { size: 36 }),
        h("span", { class: "brand-name" }, sv.name), h("span", { class: "brand-note" }, sv.note),
        has(sv.domain) ? h("span", { class: "badge" }, "Connected") : null))),
      h("div", { class: "banner subtle" }, icon("music", 18), h("span", {},
        "Easiest way to get Spotify in every room: play from the Spotify app to your speakers with Spotify Connect. Wake then controls the speaker through Sonos or Google Cast, with no Spotify developer app needed."))),
    builtIn.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Built into Home Assistant"), caps(String(builtIn.length))),
      h("div", { class: "list" }, builtIn.map(row))) : null,
    ignored.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Ignored"), caps(String(ignored.length))),
      h("p", { class: "muted pad" }, "Things Home Assistant found that you chose not to set up. Stop ignoring one and it shows up under Add a device again."),
      h("div", { class: "list" }, ignored.map((e) => {
        const undo = h("button", { class: "btn small" }, "Stop ignoring");
        undo.addEventListener("click", async () => {
          busy(undo, true);
          try { await hub.removeEntry(e.entry_id); toast(`${e.title || nameOf(e.domain)} will show up again`); ctx.refresh(); }
          catch (err) { busy(undo, false); toast(err.message, "error"); }
        });
        return h("div", { class: "row" }, brandIcon(e.domain, { size: 36, fallback: "eyeoff" }),
          h("div", { class: "row-main" }, h("span", { class: "row-title" }, e.title || nameOf(e.domain)), h("span", { class: "row-sub" }, nameOf(e.domain))), undo);
      }))) : null,
  ].filter(Boolean);

  // Search across everything connected
  const search = h("input", { type: "search", placeholder: "Search integrations", "aria-label": "Search integrations" });
  const results = h("div", {});
  search.addEventListener("input", () => {
    const t = search.value.trim().toLowerCase();
    const hits = t ? summary.filter((x) => `${x.name} ${x.domain} ${x.list.map((e) => e.title).join(" ")}`.toLowerCase().includes(t)) : [];
    clear(results, t ? h("section", { class: "card" }, hits.length ? h("div", { class: "list" }, hits.map(row)) : h("p", { class: "muted pad" }, "No matches.")) : null);
    for (const el of sections) el.hidden = !!t;
  });

  return [
    h("header", { class: "page-head" },
      h("div", {}, h("h1", {}, "Integrations"), h("p", { class: "muted" }, "Every brand, bridge and account linked to your hub. Open one to see everything it brought in and change its settings.")),
      h("a", { class: "btn primary", href: "#/settings/add" }, icon("plus", 18), "Add")),
    summary.length > 6 ? h("div", { class: "search", style: { margin: "0 0 14px" } }, icon("search", 18), search) : null,
    results,
    ...sections,
  ];
}

// How an integration talks to your devices, from its manifest's iot_class.
const IOT = {
  local_push: ["Runs on your hub", "Devices report changes right away, without the internet.", "home"],
  local_polling: ["Runs on your hub", "Checks your devices on a schedule, without the internet.", "home"],
  cloud_push: ["Uses the internet", "Talks to the brand's cloud. Changes arrive right away.", "cloud"],
  cloud_polling: ["Uses the internet", "Talks to the brand's cloud and checks on a schedule.", "cloud"],
  assumed_state: ["Runs on your hub", "Can't read the device back, so Wake shows what it last sent.", "home"],
  calculated: ["Built from other data", "Works out its values from things already on your hub.", "puzzle"],
};

function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

// The hub's log, newest last (Home Assistant OS), or Home Assistant's own log.
async function hubLog(hub) {
  const auth = { Authorization: `Bearer ${await hub.accessToken()}`, Accept: "text/plain" };
  for (const p of ["/api/hassio/core/logs/latest?lines=5000", "/api/hassio/core/logs", "/api/error_log"]) {
    try { const r = await fetch(`${hub.base}${p}`, { headers: auth }); if (r.ok) return (await r.text()).replace(/\x1b\[[0-9;]*m/g, ""); } catch (_) { /* try the next */ }
  }
  return "";
}

const humanType = (t) => t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export async function integrationPage(ctx, domain) {
  const { hub } = ctx;
  const [entries, home, nameOf, allDevices, ents, manifest, diag, logInfo, problems, issues] = await Promise.all([
    hub.ws("config_entries/get", {}), loadHome(hub), integrationNames(hub), hub.ws("config/device_registry/list"), loadEntities(hub),
    hub.ws("manifest/get", { integration: domain }).catch(() => null),
    hub.ws("diagnostics/list").catch(() => []),
    hub.ws("logger/log_info").catch(() => []),
    hub.ws("system_log/list").catch(() => []),
    hub.ws("repairs/list_issues").then((r) => r.issues || []).catch(() => []),
  ]);
  const name = nameOf(domain);
  const list = entries.filter((e) => e.domain === domain && e.source !== "ignore");
  const ids = new Set(list.map((e) => e.entry_id));
  const back = null;
  const addAnother = () => openFlow(hub, { handler: domain, name, onDone: ctx.refresh });

  if (!list.length) {
    return [back, h("h1", {}, name), empty("puzzle", "Not connected", `${name} isn't set up on this hub yet.`,
      h("button", { class: "btn primary", onclick: addAnother }, `Add ${name}`))];
  }

  const devices = allDevices.filter((d) => d.config_entries.some((x) => ids.has(x)) && !d.disabled_by);
  const realDevices = devices.filter((d) => d.entry_type !== "service");
  const shownIds = new Set(realDevices.map((d) => d.id));
  const loose = ents.reg.filter((e) => ids.has(e.config_entry_id) && !e.disabled_by && (!e.device_id || !shownIds.has(e.device_id)));
  const entityCount = ents.reg.filter((e) => ids.has(e.config_entry_id)).length;
  const areaName = (id) => home.areas.find((a) => a.area_id === id)?.name;
  const canDiagnose = !!diag.find((d) => d.domain === domain)?.handlers?.config_entry;
  const debugOn = (logInfo || []).some((l) => l.domain === domain && l.level <= 10 && l.level > 0);

  // ---------- one connection (config entry) ----------
  const entryRow = (e) => {
    const [label, tone] = entryState(e);
    const actions = h("div", { class: "head-actions" });
    if (e.disabled_by) {
      const on = h("button", { class: "btn small primary" }, "Turn on");
      on.addEventListener("click", () => setDisabled(ctx, e, false, on));
      actions.append(on);
    } else if (tone === "warn" || tone === "bad") {
      const retry = h("button", { class: "btn small primary" }, "Try again");
      retry.addEventListener("click", async () => {
        busy(retry, true, "…");
        try { await hub.reloadEntry(e.entry_id); toast(`${e.title} reloaded`); ctx.refresh(); }
        catch (err) { busy(retry, false); toast(err.message, "error"); }
      });
      actions.append(retry);
    } else if (e.supports_options) {
      actions.append(h("button", { class: "btn small", onclick: () => openFlow(hub, { kind: "options", entryId: e.entry_id, handler: domain, name, onDone: ctx.refresh }) }, "Configure"));
    }
    actions.append(h("button", { class: "icon-btn", "aria-label": `More for ${e.title || name}`, onclick: () => connectionSheet(ctx, e, { name, domain, canDiagnose }) }, icon("more", 18)));
    const subs = e.num_subentries ? h("div", { class: "subentries" }) : null;
    if (subs) loadSubentries(ctx, e, subs, name);
    return h("div", { class: "entry" },
      h("div", { class: "row" },
        h("div", { class: "row-main" },
          h("span", { class: "row-title" }, e.title || name),
          h("span", { class: "row-sub" }, h("span", { class: `state ${tone}` }, label), e.reason ? ` · ${e.reason}` : "",
            e.pref_disable_new_entities ? " · New entities start off" : "", e.pref_disable_polling ? " · Not checking for changes" : "")),
        actions),
      subs);
  };

  // Devices from this integration
  const deviceRow = (d) => {
    const main = ents.reg.find((e) => e.device_id === d.id && !e.entity_category && !e.disabled_by && ["light", "switch", "fan", "lock", "cover", "climate", "media_player", "camera"].includes(domainOfId(e.entity_id)));
    const st = main ? ents.stateOf.get(main.entity_id) : null;
    const count = ents.reg.filter((e) => e.device_id === d.id).length;
    return h("a", { class: "row", href: `#/settings/device/${d.id}` },
      kindIcon(main ? kindKey(main.entity_id, st, main) : "device", { on: isOn(st), iconName: deviceIconFor(d, ents.reg, ents.stateOf) }),
      h("div", { class: "row-main" },
        h("span", { class: "row-title" }, deviceName(d)),
        h("span", { class: "row-sub" }, [areaName(d.area_id) || "No room", d.model, `${count} ${count === 1 ? "entity" : "entities"}`].filter(Boolean).join(" · "))),
      icon("chevron", 18));
  };

  const search = h("input", { type: "search", placeholder: `Search ${name} devices`, "aria-label": `Search ${name} devices` });
  const devList = h("div", { class: "list" });
  const drawDevices = () => {
    const term = search.value.trim().toLowerCase();
    const shown = realDevices
      .filter((d) => !term || `${deviceName(d)} ${d.model || ""} ${areaName(d.area_id) || ""}`.toLowerCase().includes(term))
      .sort((a, b) => deviceName(a).localeCompare(deviceName(b)));
    clear(devList, shown.length ? shown.map(deviceRow) : h("p", { class: "muted pad" }, "No matches."));
  };
  search.addEventListener("input", drawDevices);
  drawDevices();

  const looseSorted = loose.filter((e) => !e.entity_category).sort((a, b) => domainOfId(a.entity_id).localeCompare(domainOfId(b.entity_id)));
  const looseOther = loose.filter((e) => e.entity_category);


  // ---------- about this integration ----------
  const iot = IOT[manifest?.iot_class];
  const mine = (problems || []).filter((p) => p.name?.includes(`.${domain}`) || (p.source || [])[0]?.includes(`/${domain}/`));
  const myIssues = issues.filter((i) => i.domain === domain && !i.dismissed_version && !i.ignored);
  const debug = h("input", { type: "checkbox", class: "switch", role: "switch", checked: debugOn, "aria-label": "Debug logging" });
  debug.addEventListener("change", () => setDebug(ctx, domain, name, debug));

  return [
    back,
    h("header", { class: "detail-head" },
      brandIcon(domain, { size: 56 }),
      h("div", { class: "grow" },
        caps(`${realDevices.length} ${realDevices.length === 1 ? "device" : "devices"} · ${entityCount} ${entityCount === 1 ? "entity" : "entities"}`),
        h("h1", {}, name)),
      h("div", { class: "detail-actions" },
        h("button", { class: "btn ghost", onclick: addAnother }, icon("plus", 16), "Add another"),
        h("a", { class: "btn ghost", href: manifest?.documentation || `https://www.home-assistant.io/integrations/${domain}/`, target: "_blank", rel: "noopener noreferrer" }, "Help", icon("external", 14)))),

    h("div", { class: "int-facts" },
      iot ? h("span", { class: "int-fact", title: iot[1] }, icon(iot[2], 15), iot[0]) : null,
      manifest && manifest.is_built_in === false ? h("span", { class: "int-fact warn", title: "Made by someone outside Home Assistant. It isn't checked by the Home Assistant team." }, icon("alert", 15), "Custom integration") : null,
      debugOn ? h("span", { class: "int-fact warn" }, icon("info", 15), "Debug logging on") : null),
    iot ? h("p", { class: "muted int-note" }, iot[1]) : null,

    myIssues.length || mine.length ? h("section", { class: "card warn-card" },
      h("div", { class: "card-head" }, h("h2", {}, "Problems"), caps(String(myIssues.length + mine.length))),
      h("div", { class: "list" },
        myIssues.map((i) => h("a", { class: "row", href: "#/settings/repairs" }, h("span", { class: "kind-ic" }, icon("alert", 18)),
          h("div", { class: "row-main" }, h("span", { class: "row-title" }, humanType(i.translation_key || i.issue_id)), h("span", { class: "row-sub" }, "Open Repairs to fix it")), icon("chevron", 18))),
        mine.slice(0, 5).map((p) => h("div", { class: "row" }, h("span", { class: "kind-ic" }, icon(p.level === "ERROR" || p.level === "CRITICAL" ? "alert" : "info", 18)),
          h("div", { class: "row-main" }, h("span", { class: "row-title clamp2" }, [].concat(p.message || [])[0] || "Something went wrong"),
            h("span", { class: "row-sub" }, [p.level === "WARNING" ? "Warning" : "Error", p.count > 1 ? `${p.count} times` : null, p.timestamp ? new Date(p.timestamp * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null].filter(Boolean).join(" · ")))))),
      mine.length > 5 ? h("p", { class: "muted pad" }, h("a", { href: "#/settings/logs" }, `See all ${mine.length} in Logs`)) : null) : null,

    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, list.length === 1 ? "Connection" : "Connections"), caps(String(list.length))),
      h("div", { class: "list" }, list.map(entryRow))),

    realDevices.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Devices"), caps(String(realDevices.length))),
      realDevices.length > 8 ? h("div", { class: "search", style: { marginBottom: "8px" } }, icon("search", 18), search) : null,
      devList) : null,

    looseSorted.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, realDevices.length ? "Not part of a device" : "Everything it added"), caps(String(looseSorted.length))),
      h("div", { class: "list" }, looseSorted.map((reg) => entityRow(hub, { reg, st: ents.stateOf.get(reg.entity_id), showVisible: true })))) : null,

    looseOther.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Settings and diagnostics"), caps(String(looseOther.length))),
      h("div", { class: "list" }, looseOther.map((reg) => entityRow(hub, { reg, st: ents.stateOf.get(reg.entity_id), showVisible: true })))) : null,

    !realDevices.length && !looseSorted.length && !looseOther.length
      ? h("section", { class: "card" }, h("p", { class: "muted pad" }, `${name} hasn't added any devices yet. If it just connected, give it a minute, then reload this page.`)) : null,

    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Troubleshooting")),
      h("label", { class: "row toggle-row" },
        h("div", { class: "row-main" }, h("span", { class: "row-title" }, "Debug logging"),
          h("span", { class: "row-sub" }, debugOn ? "On. Make the problem happen again, then turn this off to download the log." : "Records extra detail about what this integration does, to find a problem.")),
        debug),
      manifest?.issue_tracker ? h("a", { class: "row", href: manifest.issue_tracker, target: "_blank", rel: "noopener noreferrer" },
        h("div", { class: "row-main" }, h("span", { class: "row-title" }, "Report a problem"), h("span", { class: "row-sub" }, "Opens the integration's issue tracker")), icon("external", 16)) : null),
  ];
}

// ---------- the ⋯ sheet: everything Home Assistant lets you change on a connection ----------
function connectionSheet(ctx, e, { name, domain, canDiagnose }) {
  const { hub } = ctx;
  const s = sheet(e.title || name);
  const close = (then) => () => { s.close(); then(); };
  const row = (ic, title, sub, onclick, cls = "") => h("button", { class: `row row-btn ${cls}`, onclick },
    h("span", { class: "kind-ic" }, icon(ic, 18)),
    h("div", { class: "row-main" }, h("span", { class: "row-title" }, title), sub ? h("span", { class: "row-sub" }, sub) : null));
  const toggle = (title, sub, on, set) => {
    const box = h("input", { type: "checkbox", class: "switch", role: "switch", checked: on, "aria-label": title });
    box.addEventListener("change", async () => {
      box.disabled = true;
      try {
        const r = await hub.ws("config_entries/update", { entry_id: e.entry_id, ...set(box.checked) });
        Object.assign(e, r.config_entry || {});
        toast(r.require_restart ? "Saved. Restart Home Assistant to finish." : "Saved");
      } catch (err) { box.checked = !box.checked; toast(err.message, "error"); }
      box.disabled = false;
    });
    return h("label", { class: "row toggle-row" }, h("div", { class: "row-main" }, h("span", { class: "row-title" }, title), h("span", { class: "row-sub" }, sub)), box);
  };

  const off = !!e.disabled_by;
  const actions = [];
  if (!off && e.supports_options) actions.push(row("settings", "Configure", `Change ${name}'s options`, close(() => openFlow(hub, { kind: "options", entryId: e.entry_id, handler: domain, name, onDone: ctx.refresh }))));
  if (!off && e.supports_reconfigure) actions.push(row("reset", "Set up again", "Change the address, account or other setup details", close(() => openFlow(hub, { kind: "reconfigure", entryId: e.entry_id, handler: domain, name, onDone: ctx.refresh }))));
  for (const [type, info] of Object.entries(e.supported_subentry_types || {})) {
    if (!off) actions.push(row("plus", `Add ${humanType(type).toLowerCase()}`, null, close(() => openFlow(hub, { kind: "subentry", entryId: e.entry_id, subType: type, handler: domain, name, title: `Add ${humanType(type).toLowerCase()}`, onDone: ctx.refresh }))));
    void info;
  }
  actions.push(row("edit", "Rename", e.title || name, close(() => rename(ctx, e, name))));
  if (!off) actions.push(row("reset", "Reload", "Reconnect without restarting Home Assistant", async (ev) => {
    busy(ev.currentTarget, true);
    try { await hub.reloadEntry(e.entry_id); toast(`${e.title || name} reloaded`); s.close(); ctx.refresh(); } catch (err) { busy(ev.currentTarget, false); toast(err.message, "error"); }
  }));
  if (canDiagnose && !off) actions.push(row("download", "Download diagnostics", "A file to share when asking for help. Passwords and keys are removed.", async (ev) => {
    busy(ev.currentTarget, true);
    try {
      const r = await fetch(`${hub.base}/api/diagnostics/config_entry/${e.entry_id}`, { headers: { Authorization: `Bearer ${await hub.accessToken()}` } });
      if (!r.ok) throw new Error(`The hub said ${r.status}`);
      download(`${domain}-${stamp()}.json`, await r.text());
    } catch (err) { toast(hub.demo ? "The demo hub has no diagnostics" : err.message, "error"); }
    busy(ev.currentTarget, false);
  }));

  s.body.append(
    h("div", { class: "list" }, actions),
    h("h3", { class: "sheet-sub" }, "Options"),
    h("div", { class: "list" },
      toggle("Turn on new entities", "When this connection finds something new, it shows up right away. Off: new things start turned off.", !e.pref_disable_new_entities, (v) => ({ pref_disable_new_entities: !v })),
      toggle("Check for changes", "Asks your devices for updates on a schedule. Turn off only if something else refreshes them.", !e.pref_disable_polling, (v) => ({ pref_disable_polling: !v }))),
    h("p", { class: "muted small sheet-meta" }, `Added ${SOURCE[e.source] || "by hand"}.`),
    h("div", { class: "list" },
      row("power", off ? "Turn on" : "Turn off", off ? "Connects again and brings back its devices" : "Disconnects it and turns off its devices, without removing anything",
        async (ev) => { s.close(); await setDisabled(ctx, e, !off, ev.currentTarget); }),
      row("trash", `Remove ${e.title || name}`, "Disconnects it and removes its devices from your home", async () => {
        s.close();
        const ok = await confirmSheet(`Remove ${e.title || name}?`, `Wake will disconnect it and remove its devices from your home. You can add ${name} again later.`, "Remove");
        if (!ok) return;
        try { await hub.removeEntry(e.entry_id); toast(`${e.title || name} removed`); ctx.refresh(); } catch (err) { toast(err.message, "error"); }
      }, "danger")),
  );
}

const SOURCE = { user: "by hand", zeroconf: "after it was found on your network", dhcp: "after it was found on your network", ssdp: "after it was found on your network",
  bluetooth: "after it was found over Bluetooth", usb: "when its USB stick was plugged in", homekit: "from HomeKit", mqtt: "from MQTT", hassio: "by an add-on",
  import: "from your YAML files", discovery: "after it was found on your network", integration_discovery: "by another integration", system: "by Home Assistant" };

async function setDisabled(ctx, e, disable, btn) {
  if (disable && !(await confirmSheet(`Turn off ${e.title}?`, "Its devices and entities stop working until you turn it back on. Nothing is removed.", "Turn off"))) return;
  if (btn) busy(btn, true);
  try {
    const r = await ctx.hub.ws("config_entries/disable", { entry_id: e.entry_id, disabled_by: disable ? "user" : null });
    toast(r?.require_restart ? "Done. Restart Home Assistant to finish." : disable ? `${e.title} turned off` : `${e.title} turned on`);
    ctx.refresh();
  } catch (err) { if (btn) busy(btn, false); toast(err.message, "error"); }
}

function rename(ctx, e, name) {
  const s = sheet("Rename");
  const input = h("input", { type: "text", value: e.title || name, maxlength: 100, "aria-label": "Name" });
  const save = h("button", { class: "btn primary", type: "submit" }, "Save");
  const form = h("form", {}, field("Name", input, "Shown in Wake and Home Assistant."), h("div", { class: "actions" }, save));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    busy(save, true);
    try { await ctx.hub.ws("config_entries/update", { entry_id: e.entry_id, title }); toast("Renamed"); s.close(); ctx.refresh(); }
    catch (err) { busy(save, false); toast(err.message, "error"); }
  });
  s.body.append(form);
  setTimeout(() => input.select(), 50);
}

// Items inside a connection (sub-entries), e.g. one per conversation agent or per location.
async function loadSubentries(ctx, e, box, name) {
  box.append(spinner(""));
  const subs = await ctx.hub.ws("config_entries/subentries/list", { entry_id: e.entry_id }).catch(() => []);
  clear(box, subs.map((sub) => {
    const canChange = e.supported_subentry_types?.[sub.subentry_type]?.supports_reconfigure;
    const edit = canChange ? h("button", { class: "btn small ghost", onclick: () => openFlow(ctx.hub, { kind: "subentry", entryId: e.entry_id, subType: sub.subentry_type, subentryId: sub.subentry_id, handler: e.domain, name, title: `Change ${sub.title}`, onDone: ctx.refresh }) }, "Change") : null;
    const del = h("button", { class: "icon-btn", "aria-label": `Remove ${sub.title}` }, icon("trash", 16));
    del.addEventListener("click", async () => {
      if (!(await confirmSheet(`Remove ${sub.title}?`, `It's removed from ${e.title || name}, along with anything it added.`, "Remove"))) return;
      try { await ctx.hub.ws("config_entries/subentries/delete", { entry_id: e.entry_id, subentry_id: sub.subentry_id }); toast(`${sub.title} removed`); ctx.refresh(); }
      catch (err) { toast(err.message, "error"); }
    });
    return h("div", { class: "row sub-row" }, h("div", { class: "row-main" }, h("span", { class: "row-title" }, sub.title), h("span", { class: "row-sub" }, humanType(sub.subentry_type))),
      h("div", { class: "head-actions" }, edit, del));
  }));
}

// Debug logging: on records extra detail; off downloads what it recorded, like Home Assistant does.
async function setDebug(ctx, domain, name, box) {
  const { hub } = ctx;
  const on = box.checked;
  box.disabled = true;
  try {
    await hub.ws("logger/integration_log_level", { integration: domain, level: on ? "DEBUG" : "NOTSET", persistence: "none" });
    if (on) toast("Debug logging on. Make the problem happen again, then turn it off.");
    else {
      const text = hub.demo ? "" : await hubLog(hub);
      const lines = text.split("\n").filter((l) => l.includes(`.${domain}`) || l.includes(`/${domain}/`) || l.includes(`[${domain}]`));
      if (lines.length) { download(`${domain}-debug-${stamp()}.log`, lines.join("\n"), "text/plain"); toast("Debug logging off. The log was downloaded."); }
      else toast("Debug logging off. Nothing was recorded.");
    }
  } catch (err) { box.checked = !on; toast(err.message, "error"); }
  box.disabled = false;
  ctx.refresh();
}
