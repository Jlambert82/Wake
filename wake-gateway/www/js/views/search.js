// Settings search: finds pages, the settings inside them ("time zone", "backup key"), and your own
// things (devices, rooms, integrations, people, routines, scenes).

import { h, icon } from "../ui.js?v=4.6.4";
import { loadAll } from "../data.js?v=4.6.4";
import { deviceName, integrationNames } from "../store.js?v=4.6.4";
import { deviceIconFor, brandIcon } from "../icons.js?v=4.6.4";

// [page id, what it's called, other words people use]
const SETTINGS = [
  ["general", "Home name", "rename house title"], ["general", "Location", "address map latitude longitude where"],
  ["general", "Time zone", "clock timezone"], ["general", "Units", "fahrenheit celsius metric imperial miles kilometers temperature"],
  ["general", "Currency", "money dollars euro"], ["general", "Language and country", "locale region"], ["general", "Elevation", "altitude"],
  ["people", "Add a person", "user account family member invite"], ["people", "Change a password", "reset password login"],
  ["people", "Admins", "administrator owner permissions"], ["people", "Who can sign in", "access users guests"],
  ["areas", "Add a room", "area new room"], ["areas", "Floors", "upstairs downstairs level"],
  ["security", "Two-step sign-in", "2fa mfa authenticator totp two factor code"], ["security", "Signed-in devices", "sessions tokens sign out logout everywhere"],
  ["security", "Access keys", "long-lived token api key"], ["security", "Security checklist", "https safe secure"],
  ["add", "Pair a Zigbee device", "zigbee zha join"], ["add", "Pair a Z-Wave device", "zwave z-wave include pin dsk"],
  ["add", "Matter and Thread", "matter thread homekit"], ["add", "Found nearby", "discovered discovery new devices"],
  ["devices", "Rename a device", "name device"], ["devices", "Move a device to a room", "area room assign"], ["devices", "Device firmware", "firmware version"],
  ["integrations", "Debug logging", "debug logs troubleshoot verbose"], ["integrations", "Download diagnostics", "diagnostics support help"],
  ["integrations", "Ignored devices", "ignore stop ignoring"], ["integrations", "Integration options", "configure options reconfigure set up again"],
  ["integrations", "Turn off an integration", "disable integration"], ["integrations", "Connect a service", "spotify account cloud"],
  ["hidden", "Show hidden things", "unhide hidden visible"],
  ["automations", "New routine", "automation create schedule when then"], ["automations", "Sunrise and sunset", "sun dusk dawn"],
  ["scenes", "New scene", "create scene mood"],
  ["updates", "Check for updates", "update upgrade version"], ["updates", "Update history", "updated log history"],
  ["updates", "Skip a version", "skip update"], ["updates", "What's new", "release notes changelog"],
  ["backups", "Automatic backups", "schedule daily backup"], ["backups", "Backup key", "encryption key password emergency"],
  ["backups", "Restore a backup", "restore recover"], ["backups", "Download a backup", "download export"], ["backups", "Upload a backup", "upload import"],
  ["addons", "Add-on store", "install app apps"], ["addons", "Samba file sharing", "samba share network drive files"],
  ["addons", "Music Assistant", "music assistant spotify"], ["addons", "Wake Gateway", "gateway https wake"],
  ["system", "Restart Home Assistant", "restart reboot"], ["system", "Reload YAML settings", "yaml reload configuration"],
  ["system", "Wake version", "about version"], ["system", "Advanced mode", "advanced home assistant links developer"],
  ["system", "Analytics", "privacy analytics usage statistics"], ["system", "Storage and hardware", "disk memory cpu storage"],
  ["logs", "Error log", "errors warnings log problems"], ["logs", "Full log", "full log journal"],
  ["repairs", "Repairs", "issues fix broken problems"],
  ["voice", "Expose devices to voice", "assist alexa google siri voice expose"], ["dashboards", "Dashboards", "lovelace"],
  ["helpers", "Toggles, timers and counters", "input boolean number timer counter helper"],
  ["zones", "Home zone", "work school geofence radius"], ["tags", "NFC tags", "nfc qr tag"],
];

let cache = null;
async function index(hub) {
  if (cache && cache.at > Date.now() - 60000 && cache.hub === hub) return cache.items;
  const [data, nameOf] = await Promise.all([loadAll(hub).catch(() => null), integrationNames(hub).catch(() => (d) => d)]);
  const items = [];
  if (data) {
    for (const d of data.home.devices) {
      items.push({ kind: "Device", title: deviceName(d), sub: [data.areaName(d.area_id), [d.manufacturer, d.model].filter(Boolean).join(" ")].filter(Boolean).join(" · "),
        words: `${d.manufacturer || ""} ${d.model || ""}`, href: `#/settings/device/${d.id}`, ic: () => h("span", { class: "s-ic tint" }, icon(deviceIconFor(d, data.reg, data.stateOf), 17)) });
    }
    for (const a of data.home.areas) items.push({ kind: "Room", title: a.name, sub: "Room", words: "area", href: `#/room/${a.area_id}`, ic: () => h("span", { class: "s-ic", style: { background: "#FF9F0A" } }, icon("door", 16)) });
    const domains = [...new Set(data.home.entries.filter((e) => e.source !== "ignore").map((e) => e.domain))];
    for (const dm of domains) {
      const titles = data.home.entries.filter((e) => e.domain === dm).map((e) => e.title).join(" ");
      items.push({ kind: "Integration", title: nameOf(dm), sub: "Integration", words: `${dm.replace(/_/g, " ")} ${titles}`,
        href: `#/settings/integration/${dm}`, ic: () => brandIcon(dm, { size: 30 }) });
    }
    for (const st of data.states) {
      const [d] = st.entity_id.split(".");
      const name = st.attributes?.friendly_name || st.entity_id;
      if (d === "person") items.push({ kind: "Person", title: name, sub: "Person", words: "", href: "#/settings/people", ic: () => h("span", { class: "s-ic", style: { background: "#0A84FF" } }, icon("users", 16)) });
      if (d === "automation") items.push({ kind: "Automation", title: name, sub: "Automation", words: "routine", href: st.attributes?.id ? `#/settings/routine/automation/${encodeURIComponent(st.attributes.id)}` : "#/settings/automations", ic: () => h("span", { class: "s-ic", style: { background: "#FF9F0A" } }, icon("bolt", 16)) });
      if (d === "scene") items.push({ kind: "Scene", title: name, sub: "Scene", words: "", href: "#/settings/scenes", ic: () => h("span", { class: "s-ic", style: { background: "#FF6FA8" } }, icon("sparkles", 16)) });
    }
  }
  cache = { at: Date.now(), hub, items };
  return items;
}

// How well `text` matches the words typed: every word must appear; earlier and whole-word hits rank higher.
function score(q, title, words = "") {
  const t = title.toLowerCase();
  const all = `${t} ${words.toLowerCase()}`;
  const parts = q.split(/\s+/).filter(Boolean);
  if (!parts.every((p) => all.includes(p))) return 0;
  let sc = 1;
  if (t.startsWith(q)) sc += 6;
  else if (t.includes(q)) sc += 4;
  for (const p of parts) if (new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t)) sc += 2;
  return sc;
}

// Results for `query` as elements. `sections` is the Settings page list.
export async function searchResults(hub, sections, query, { onPick } = {}) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const page = new Map(sections.map((s) => [s[0], s]));
  const sectionIcon = (s) => h("span", { class: "s-ic", style: { background: s[6] } }, icon(s[3], 16));
  const hits = [];
  for (const s of sections) { const sc = score(q, s[1], s[2]); if (sc) hits.push({ sc: sc + 3, group: "Settings", title: s[1], sub: s[2], href: `#/settings/${s[0]}`, ic: () => sectionIcon(s) }); }
  for (const [id, title, words] of SETTINGS) {
    const s = page.get(id); if (!s) continue;
    const sc = score(q, title, words);
    if (sc && !(title === s[1])) hits.push({ sc: sc + 2, group: "Settings", title, sub: `In ${s[1]}`, href: `#/settings/${id}`, ic: () => sectionIcon(s) });
  }
  for (const it of await index(hub)) {
    const sc = score(q, it.title, `${it.words} ${it.sub}`);
    if (sc) hits.push({ sc, group: it.kind === "Device" ? "Devices" : it.kind === "Integration" ? "Integrations" : "Your home", title: it.title, sub: it.sub || it.kind, href: it.href, ic: it.ic });
  }
  if (!hits.length) return h("div", { class: "set-group" }, h("p", { class: "muted pad" }, `Nothing matches “${query.trim()}”.`));
  const order = ["Settings", "Devices", "Integrations", "Your home"];
  return order.map((g) => {
    const list = hits.filter((x) => x.group === g).sort((a, b) => b.sc - a.sc).slice(0, g === "Settings" ? 8 : 6);
    if (!list.length) return null;
    return [h("span", { class: "caps section-label" }, g), h("div", { class: "set-group" }, list.map((x) =>
      h("a", { class: "set-row", href: x.href, onclick: () => onPick && onPick() }, x.ic(),
        h("span", { class: "set-text" }, h("span", { class: "t" }, x.title), x.sub ? h("span", { class: "d" }, x.sub) : null),
        icon("chevron", 16))))];
  });
}
