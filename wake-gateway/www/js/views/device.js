// One piece of hardware: every part of it (lights, switches, sensors…) with its control and
// show/hide, plus everything Home Assistant knows about the device.

import { haLink } from "../advanced.js?v=4.8.0";
import { h, icon, toast, select, caps, empty, busy, field, confirmSheet } from "../ui.js?v=4.8.0";
import { loadAll, domainOf, setVisible } from "../data.js?v=4.8.0";
import { deviceName, updateDevice, integrationNames } from "../store.js?v=4.8.0";
import { entityRow } from "../rows.js?v=4.8.0";
import { deviceIconName, deviceIconFor, brandIcon } from "../icons.js?v=4.8.0";

const SENSOR = new Set(["sensor", "binary_sensor", "event", "image", "weather", "device_tracker"]);
const ORDER = ["light", "switch", "fan", "lock", "cover", "climate", "media_player", "camera", "valve", "siren", "vacuum"];
const idx = (e) => { const i = ORDER.indexOf(domainOf(e.entity_id)); return i < 0 ? 99 : i; };

export async function devicePage(ctx, id) {
  const { hub } = ctx;
  const [data, nameOf] = await Promise.all([loadAll(hub), integrationNames(hub)]);
  const device = data.deviceOf.get(id);
  if (!device) return empty("device", "Device not found", "It may have been removed from Home Assistant.");
  const name = deviceName(device);
  const mine = data.reg.filter((e) => e.device_id === id);
  const on = mine.filter((e) => !e.disabled_by);
  const isUpdate = (e) => domainOf(e.entity_id) === "update";
  const sections = [
    ["Controls", on.filter((e) => !e.entity_category && !isUpdate(e) && !SENSOR.has(domainOf(e.entity_id))).sort((a, b) => idx(a) - idx(b))],
    ["Sensors", on.filter((e) => !e.entity_category && SENSOR.has(domainOf(e.entity_id)))],
    ["Firmware", on.filter(isUpdate)],
    ["Settings on the device", on.filter((e) => e.entity_category === "config" && !isUpdate(e))],
    ["Diagnostics", on.filter((e) => e.entity_category === "diagnostic" && !isUpdate(e))],
    ["Turned off in Home Assistant", mine.filter((e) => e.disabled_by)],
  ];
  const rows = (list) => h("div", { class: "list" }, list.map((reg) => entityRow(hub, { reg, st: data.stateOf.get(reg.entity_id), deviceName: name, showVisible: true })));

  // Hide or show every part at once
  const visibleParts = mine.filter((e) => !e.disabled_by && !e.hidden_by);
  const hideAll = h("button", { class: "btn glassy small" }, icon(visibleParts.length ? "eyeoff" : "eye", 16), visibleParts.length ? "Hide all" : "Show all");
  hideAll.addEventListener("click", async () => {
    const hiding = visibleParts.length > 0;
    if (hiding && !(await confirmSheet(`Hide all of ${name}?`, "Every part of it leaves the Wake app and Home Assistant's dashboards. It keeps working in scenes and routines, and you can show it again here.", "Hide all", { danger: false }))) return;
    busy(hideAll, true);
    try {
      for (const e of mine.filter((x) => !x.disabled_by && !x.hidden_by === hiding)) await setVisible(hub, e.entity_id, !hiding);
      toast(hiding ? `${name} is hidden` : `${name} is visible`);
      ctx.refresh();
    } catch (err) { busy(hideAll, false); toast(err.message, "error"); }
  });

  // Name and room
  const nm = h("input", { type: "text", value: name });
  const room = select([["", "No room"], ...data.home.areas.map((a) => [a.area_id, a.name])], device.area_id);
  const save = h("button", { class: "btn primary", type: "submit" }, "Save");
  const form = h("form", { class: "card", novalidate: true },
    h("div", { class: "two" }, field("Name", nm, device.name_by_user && device.name ? `Original name: ${device.name}` : null), field("Room", room, "Its parts follow, unless one has its own area.")),
    h("div", { class: "actions", style: { marginTop: "0" } }, save));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    busy(save, true, "Saving…");
    try {
      const v = nm.value.trim();
      await updateDevice(hub, device, { name_by_user: !v || v === device.name ? null : v, area_id: room.value || null });
      toast("Saved"); ctx.refresh();
    } catch (err) { busy(save, false); toast(err.message, "error"); }
  });

  // About
  const entries = data.home.entries;
  const integrations = [...new Set(device.config_entries.map((eid) => entries.find((x) => x.entry_id === eid)?.domain).filter(Boolean))];
  const via = device.via_device_id ? data.deviceOf.get(device.via_device_id) : null;
  const children = data.allDevices.filter((d) => d.via_device_id === id);
  const conn = (device.connections || []).map(([t, v]) => `${({ mac: "MAC", zigbee: "Zigbee", bluetooth: "Bluetooth", upnp: "UPnP" })[t] || t} ${v}`);
  const link = device.configuration_url && /^https?:\/\//.test(device.configuration_url) ? device.configuration_url : null;
  const info = (label, v) => h("div", { class: "info" }, caps(label), h("div", { class: "v" }, v ?? "—"));

  return [
    h("header", { class: "detail-head" },
      h("span", { class: "kind-ic", style: { width: "56px", height: "56px" } }, icon(deviceIconFor(device, data.reg, data.stateOf), 28)),
      h("div", { class: "grow" }, caps([data.areaName(device.area_id) || "No room", device.manufacturer].filter(Boolean).join(" · "), "muted"), h("h1", {}, name)),
      h("div", { class: "detail-actions" }, hideAll)),
    form,
    ...sections.filter(([, l]) => l.length).map(([title, list]) => [
      h("span", { class: "caps section-label" }, `${title} · ${list.length}`),
      h("section", { class: "card" }, rows(list)),
    ]),
    !mine.length ? h("section", { class: "card" }, h("p", { class: "muted pad" }, "This device doesn't have any controls or sensors.")) : null,
    h("span", { class: "caps section-label" }, "About this device"),
    h("section", { class: "card" }, h("div", { class: "info-grid" },
      info("Maker", device.manufacturer || "Unknown"),
      info("Model", [device.model, device.model_id && device.model_id !== device.model ? `(${device.model_id})` : null].filter(Boolean).join(" ") || "Unknown"),
      device.sw_version ? info("Firmware", device.sw_version) : null,
      device.hw_version ? info("Hardware", device.hw_version) : null,
      device.serial_number ? info("Serial number", device.serial_number) : null,
      conn.length ? info("Network", conn.join(", ")) : null,
      info("Integration", integrations.length ? integrations.map((d, i) => [i ? ", " : "", h("a", { href: `#/settings/integration/${d}` }, nameOf(d))]) : "—"),
      via ? info("Connected through", h("a", { href: `#/settings/device/${via.id}` }, deviceName(via))) : null,
      device.created_at ? info("Added", new Date(device.created_at * 1000).toLocaleDateString()) : null,
      link ? info("Device's own page", h("a", { href: link, target: "_blank", rel: "noopener" }, "Open ", icon("external", 14))) : null,
      info("Device ID", h("code", { class: "id" }, device.id)))),
    children.length ? [
      h("span", { class: "caps section-label" }, `Connected to this device · ${children.length}`),
      h("section", { class: "card" }, h("div", { class: "list" }, children.map((c) => h("a", { class: "row", href: `#/settings/device/${c.id}` },
        h("span", { class: "kind-ic" }, icon(deviceIconFor(c, data.reg, data.stateOf), 18)),
        h("span", { class: "row-main" }, h("span", { class: "row-title" }, deviceName(c)), h("span", { class: "row-sub" }, [c.manufacturer, c.model].filter(Boolean).join(" · "))),
        icon("chevron", 18))))),
    ] : null,
    haLink(hub, `/config/devices/device/${id}`, "Open in Home Assistant", "btn glassy") ? h("div", { class: "actions start" }, haLink(hub, `/config/devices/device/${id}`, "Open in Home Assistant", "btn glassy")) : null,
  ];
}
