// Devices: boxes by type (like the app), each opening its tiles. Plus not-in-a-room, sensors,
// hidden things and every piece of hardware Home Assistant knows.

import { h, clear, icon, toast, empty, select, busy } from "../ui.js?v=4.7.0";
import { loadAll, GROUPS, groupById, isOn, setVisible } from "../data.js?v=4.7.0";
import { deviceName } from "../store.js?v=4.7.0";
import { deviceIconName, deviceIconFor, brandIcon } from "../icons.js?v=4.7.0";
import { tile, countBox, circle, displayState, entityHref } from "../tiles.js?v=4.7.0";

export async function devices(ctx) {
  const data = await loadAll(ctx.hub);
  const groups = GROUPS.map((g) => ({ g, items: data.controls.filter((i) => i.group === g.id) })).filter((x) => x.items.length);
  const noRoom = data.controls.filter((i) => !i.area).length;
  const link = (href, label, n) => h("a", { class: "glass-link glass", href }, h("span", { class: "caps" }, label),
    h("span", { class: "n" }, n != null ? String(n) : icon("chevron", 16)));
  return [
    h("div", { class: "photo-title" }, h("h1", {}, "Devices")),
    groups.length ? h("div", { class: "grid" }, groups.map(({ g, items }) => countBox({ href: `#/devices/${g.id}`, iconName: g.icon, title: g.title, count: items.length })))
      : empty("bulb", "No devices yet", "Add your first switch, light or speaker.", h("a", { class: "btn primary", href: "#/settings/add" }, "Add device")),
    noRoom ? link("#/devices/noroom", "Not in a room", noRoom) : null,
    data.sensors.length ? link("#/devices/sensors", "Sensors", data.sensors.length) : null,
    data.hidden.length ? link("#/devices/hidden", "Hidden", data.hidden.length) : null,
    link("#/settings/devices", "All hardware", data.home.devices.length),
  ];
}

// One kind (Lights, Switches…): all its tiles. Lights, fans and switches can all go off at once.
export async function devicesGroup(ctx, groupId) {
  const { hub } = ctx;
  const data = await loadAll(hub);
  if (groupId === "noroom") return noRoomPage(ctx, data);
  if (groupId === "sensors") return sensorsPage(ctx, data);
  if (groupId === "hidden") return hiddenPage(ctx, data);
  const g = groupById(groupId);
  if (!g) return empty("bulb", "Nothing here", "That kind of device doesn't exist.");
  const items = data.controls.filter((i) => i.group === g.id);
  const on = items.filter((i) => isOn(i.st));
  const all = ["lights", "fans", "switches"].includes(g.id) && items.length > 1
    ? h("button", { class: "btn glassy small", onclick: async (e) => {
      const turnOn = !on.length;
      busy(e.currentTarget, true);
      try {
        await Promise.all(items.filter((i) => isOn(i.st) !== turnOn).map((i) => hub.callService(i.domain, turnOn ? "turn_on" : "turn_off", { entity_id: i.id })));
        setTimeout(ctx.refresh, 600);
      } catch (err) { toast(err.message, "error"); }
    } }, on.length ? "All off" : "All on") : null;
  // grouped by room, like the app's kind screen
  const byRoom = new Map();
  for (const i of items) {
    const k = i.area || "";
    if (!byRoom.has(k)) byRoom.set(k, []);
    byRoom.get(k).push(i);
  }
  const keys = [...byRoom.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : (data.areaName(a) || "").localeCompare(data.areaName(b) || "")));
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, g.title)), all),
    keys.map((k) => [
      h("span", { class: "caps section-label" }, k ? data.areaName(k) || k : "Not in a room"),
      h("div", { class: "grid" }, byRoom.get(k).map((i) => tile(hub, i))),
    ]),
    !items.length ? empty(g.icon, `No ${g.title.toLowerCase()}`, "Nothing of this kind yet.") : null,
  ];
}

function rowFor(hub, data, i, extra) {
  return h("div", { class: "row" },
    circle(i, 40),
    h("a", { class: "row-main", href: entityHref(i.id), style: { textDecoration: "none" } },
      h("span", { class: "row-title" }, i.name),
      h("span", { class: "row-sub" }, [displayState(i), i.device ? deviceName(i.device) : null].filter(Boolean).join(" · "))),
    extra);
}

// Sort into rooms: a room picker on every device without one.
function noRoomPage(ctx, data) {
  const { hub } = ctx;
  const items = data.controls.filter((i) => !i.area);
  const roomSel = (i) => {
    const s = select([["", "Choose a room"], ...data.home.areas.map((a) => [a.area_id, a.name])], null);
    s.setAttribute("aria-label", `Room for ${i.name}`);
    s.addEventListener("change", async () => {
      try {
        // Put the whole device in the room when there is one, so its other parts follow.
        if (i.device) await hub.ws("config/device_registry/update", { device_id: i.device.id, area_id: s.value || null });
        else await hub.ws("config/entity_registry/update", { entity_id: i.id, area_id: s.value || null });
        toast(`${i.name} moved`);
      } catch (e) { toast(e.message, "error"); }
    });
    return s;
  };
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "Not in a room"), h("p", { class: "muted" }, "Rooms decide where things show up in the Wake app."))),
    items.length ? h("div", { class: "card" }, h("div", { class: "list" }, items.map((i) => rowFor(hub, data, i, roomSel(i)))))
      : empty("door", "Everything has a room", "Nice. Everything will show up in the right place."),
  ];
}

function sensorsPage(ctx, data) {
  const byRoom = new Map();
  for (const i of data.sensors) {
    const k = i.area || "";
    if (!byRoom.has(k)) byRoom.set(k, []);
    byRoom.get(k).push(i);
  }
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "Sensors"))),
    [...byRoom.entries()].sort(([a], [b]) => (!a ? 1 : !b ? -1 : (data.areaName(a) || "").localeCompare(data.areaName(b) || ""))).map(([k, list]) => [
      h("span", { class: "caps section-label" }, k ? data.areaName(k) : "Not in a room"),
      h("div", { class: "card" }, h("div", { class: "list" }, list.map((i) => rowFor(ctx.hub, data, i, h("span", { class: "icon-btn" }, icon("chevron", 18)))))),
    ]),
  ];
}

// Hidden things (Home Assistant's "Visible" switch off): show them again from here.
function hiddenPage(ctx, data) {
  const { hub } = ctx;
  const show = (i) => h("button", { class: "btn small", onclick: async () => {
    try { await setVisible(hub, i.id, true); toast(`${i.name} is visible again`); ctx.refresh(); }
    catch (e) { toast(e.message, "error"); }
  } }, "Show");
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "Hidden"),
      h("p", { class: "muted" }, "Hidden from the Wake app and Home Assistant's dashboards. They still work in scenes and routines."))),
    data.hidden.length ? h("div", { class: "card" }, h("div", { class: "list" }, data.hidden.map((i) => rowFor(hub, data, i, show(i)))))
      : empty("eye", "Nothing hidden", "Hide hubs, bridges and duplicates so they don't clutter the app."),
  ];
}

// Every device Home Assistant knows (the hardware), with how many parts each has.
export async function hardware(ctx) {
  const data = await loadAll(ctx.hub);
  const search = h("input", { type: "search", placeholder: "Search hardware", "aria-label": "Search hardware" });
  const box = h("div", {});
  const parts = (id) => data.reg.filter((e) => e.device_id === id).length;
  const hiddenParts = (id) => data.reg.filter((e) => e.device_id === id && e.hidden_by).length;
  const draw = () => {
    const t = search.value.trim().toLowerCase();
    const list = data.home.devices
      .filter((d) => !t || `${deviceName(d)} ${d.manufacturer || ""} ${d.model || ""} ${data.areaName(d.area_id) || ""}`.toLowerCase().includes(t))
      .sort((a, b) => deviceName(a).localeCompare(deviceName(b)));
    clear(box, list.length ? h("div", { class: "card" }, h("div", { class: "list" }, list.map((d) => h("a", { class: "row", href: `#/settings/device/${d.id}` },
      h("span", { class: "kind-ic" }, icon(deviceIconFor(d, data.reg, data.stateOf), 18)),
      h("span", { class: "row-main" },
        h("span", { class: "row-title" }, deviceName(d)),
        h("span", { class: "row-sub" }, [data.areaName(d.area_id) || "No room", [d.manufacturer, d.model].filter(Boolean).join(" "),
          `${parts(d.id)} ${parts(d.id) === 1 ? "part" : "parts"}${hiddenParts(d.id) ? ` · ${hiddenParts(d.id)} hidden` : ""}`].filter(Boolean).join(" · "))),
      icon("chevron", 18))))) : empty("device", "No matches", `Nothing matches “${search.value}”.`));
  };
  search.addEventListener("input", draw);
  draw();
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "All hardware"),
      h("p", { class: "muted" }, "Every device Home Assistant knows. Open one to control, hide or rename each of its parts."))),
    h("div", { class: "search glass", style: { marginBottom: "14px" } }, icon("search", 18), search),
    box,
  ];
}
