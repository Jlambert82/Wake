// Integrations: every brand, bridge and account linked to the hub, and everything each one brought in.

import { h, clear, icon, toast, busy, confirmSheet, kindIcon, caps, empty } from "../ui.js?v=4.4.3";
import { loadHome, deviceName, integrationNames, SERVICES } from "../store.js?v=4.4.3";
import { loadEntities, kindKey, isOn, domainOfId } from "../states.js?v=4.4.3";
import { entityRow } from "../rows.js?v=4.4.3";
import { openFlow } from "../flow.js?v=4.4.3";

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
  const [entries, home, nameOf] = await Promise.all([hub.ws("config_entries/get", {}), loadHome(hub), integrationNames(hub)]);
  const { reg } = await loadEntities(hub);
  const byDomain = new Map();
  for (const e of entries) {
    if (!byDomain.has(e.domain)) byDomain.set(e.domain, []);
    byDomain.get(e.domain).push(e);
  }
  const allDevices = await hub.ws("config/device_registry/list");
  const summary = [...byDomain.entries()].map(([domain, list]) => {
    const ids = new Set(list.map((e) => e.entry_id));
    const devices = allDevices.filter((d) => d.entry_type !== "service" && d.config_entries.some((x) => ids.has(x))).length;
    const entities = reg.filter((e) => ids.has(e.config_entry_id)).length;
    const worst = list.map(entryState).sort((a, b) => RANK[b[1]] - RANK[a[1]])[0];
    return { domain, name: nameOf(domain), list, devices, entities, worst };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const has = (d) => byDomain.has(d);
  const row = (it) => h("a", { class: "row", href: `#/settings/integration/${it.domain}` },
    h("span", { class: "kind-ic", style: { width: "36px", height: "36px" } }, icon("puzzle", 18)),
    h("div", { class: "row-main" },
      h("span", { class: "row-title" }, it.name),
      h("span", { class: "row-sub" }, [
        it.list.length > 1 ? `${it.list.length} accounts or hubs` : it.list[0].title !== it.name ? it.list[0].title : null,
        it.devices ? `${it.devices} ${it.devices === 1 ? "device" : "devices"}` : null,
        `${it.entities} ${it.entities === 1 ? "entity" : "entities"}`,
      ].filter(Boolean).join(" · "))),
    it.worst[1] && it.worst[1] !== "ok" ? h("span", { class: `badge ${it.worst[1]}` }, it.worst[0]) : null,
    icon("chevron", 18));

  const brands = summary.filter((s) => !BUILT_IN.has(s.domain));
  const builtIn = summary.filter((s) => BUILT_IN.has(s.domain));

  return [
    h("header", { class: "page-head" },
      h("div", {}, h("h1", {}, "Integrations"), h("p", { class: "muted" }, "Every brand, bridge and account linked to your hub. Open one to see and control everything it brought in.")),
      h("a", { class: "btn primary", href: "#/settings/add" }, icon("plus", 18), "Add")),
    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Brands and accounts"), caps(String(brands.length))),
      brands.length ? h("div", { class: "list" }, brands.map(row)) : h("p", { class: "muted pad" }, "Nothing connected yet.")),
    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Connect a service")),
      h("div", { class: "brand-grid" }, SERVICES.map((sv) => h("button", { class: "brand", onclick: () => openFlow(hub, { handler: sv.domain, name: sv.name, onDone: ctx.refresh }) },
        h("span", { class: "brand-name" }, sv.name), h("span", { class: "brand-note" }, sv.note),
        has(sv.domain) ? h("span", { class: "badge" }, "Connected") : null))),
      h("div", { class: "banner subtle" }, icon("music", 18), h("span", {},
        "Easiest way to get Spotify in every room: play from the Spotify app to your speakers with Spotify Connect. Wake then controls the speaker through Sonos or Google Cast, with no Spotify developer app needed."))),
    builtIn.length ? h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Built into Home Assistant"), caps(String(builtIn.length))),
      h("div", { class: "list" }, builtIn.map(row))) : null,
  ];
}

export async function integrationPage(ctx, domain) {
  const { hub } = ctx;
  const [entries, home, nameOf, allDevices, ents] = await Promise.all([
    hub.ws("config_entries/get", {}), loadHome(hub), integrationNames(hub), hub.ws("config/device_registry/list"), loadEntities(hub),
  ]);
  const name = nameOf(domain);
  const list = entries.filter((e) => e.domain === domain);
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

  // Each account / hub / bridge for this integration
  const entryRow = (e) => {
    const [label, tone] = entryState(e);
    const actions = h("div", { class: "head-actions" });
    if (e.supports_options) actions.append(h("button", { class: "btn small ghost", onclick: () => openFlow(hub, { kind: "options", entryId: e.entry_id, handler: domain, name, onDone: ctx.refresh }) }, "Options"));
    if (e.supports_reconfigure) actions.append(h("button", { class: "btn small ghost", onclick: () => openFlow(hub, { kind: "reconfigure", entryId: e.entry_id, handler: domain, name, onDone: ctx.refresh }) }, "Set up again"));
    const reload = h("button", { class: "btn small ghost" }, tone === "warn" || tone === "bad" ? "Try again" : "Reload");
    reload.addEventListener("click", async () => {
      busy(reload, true, "…");
      try { await hub.reloadEntry(e.entry_id); toast(`${e.title} reloaded`); ctx.refresh(); }
      catch (err) { busy(reload, false); toast(err.message, "error"); }
    });
    if (!e.disabled_by) actions.append(reload);
    actions.append(h("button", { class: "icon-btn", "aria-label": `Remove ${e.title}`, onclick: async () => {
      const ok = await confirmSheet(`Remove ${e.title}?`, `Wake will disconnect it and remove its devices from your home. You can add ${name} again later.`, "Remove");
      if (!ok) return;
      try { await hub.removeEntry(e.entry_id); toast(`${e.title} removed`); ctx.refresh(); }
      catch (err) { toast(err.message, "error"); }
    } }, icon("trash", 18)));
    return h("div", { class: "row" },
      h("div", { class: "row-main" },
        h("span", { class: "row-title" }, e.title || name),
        h("span", { class: "row-sub" }, h("span", { class: `state ${tone}` }, label), e.reason ? ` · ${e.reason}` : "")),
      actions);
  };

  // Devices from this integration
  const deviceRow = (d) => {
    const main = ents.reg.find((e) => e.device_id === d.id && !e.entity_category && !e.disabled_by && ["light", "switch", "fan", "lock", "cover", "climate", "media_player", "camera"].includes(domainOfId(e.entity_id)));
    const st = main ? ents.stateOf.get(main.entity_id) : null;
    const count = ents.reg.filter((e) => e.device_id === d.id).length;
    return h("a", { class: "row", href: `#/settings/device/${d.id}` },
      kindIcon(main ? kindKey(main.entity_id, st, main) : "device", { on: isOn(st) }),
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

  return [
    back,
    h("header", { class: "detail-head" },
      h("span", { class: "kind-ic", style: { width: "56px", height: "56px" } }, icon("puzzle", 28)),
      h("div", { class: "grow" },
        caps(`${realDevices.length} ${realDevices.length === 1 ? "device" : "devices"} · ${entityCount} ${entityCount === 1 ? "entity" : "entities"}`),
        h("h1", {}, name)),
      h("div", { class: "detail-actions" },
        h("button", { class: "btn ghost", onclick: addAnother }, icon("plus", 16), "Add another"),
        h("a", { class: "btn ghost", href: `https://www.home-assistant.io/integrations/${domain}/`, target: "_blank", rel: "noopener" }, "Help", icon("external", 14)))),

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
  ];
}
