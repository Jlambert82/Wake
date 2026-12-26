// Wake setup — the same rules the Wake iPhone app uses (HAClient.swift, TabScreens.swift):
// what's listed, which group a device is in, and the "Wake: …" labels shared through Home Assistant.

import { loadHome, deviceName } from "./store.js?v=4.7.0";

// ---------- device groups (DeviceGroup in the app) ----------

export const GROUPS = [
  { id: "lights", title: "Lights", icon: "bulb", color: "#FFD60A" },
  { id: "music", title: "Music", icon: "speaker", color: "#FF6FA8" },
  { id: "video", title: "Video", icon: "tv", color: "#BF5AF2" },
  { id: "fans", title: "Fans", icon: "fan", color: "#64D2FF" },
  { id: "climate", title: "Climate", icon: "thermo", color: "#FF9F0A" },
  { id: "shades", title: "Shades", icon: "shade", color: "#3E8BFF" },
  { id: "garage", title: "Garage", icon: "garage", color: "#A2845E" },
  { id: "locks", title: "Locks", icon: "lock", color: "#FF9F0A" },
  { id: "switches", title: "Switches", icon: "power", color: "#30D158" },
  { id: "cameras", title: "Cameras", icon: "camera", color: "#A9B1FF" },
];
export const groupById = (id) => GROUPS.find((g) => g.id === id);

export const PINNED = "Wake: Pinned";
export const typeLabel = (group) => `Wake: ${groupById(group).title}`;
const TYPE_NAMES = new Set(GROUPS.map((g) => typeLabel(g.id)));
const OLD_HIDDEN = ["Wake: Hidden", "Wake hidden"];

// Domains the app shows (HAEntity.supportedDomains), minus routines, remotes and people.
const LISTED = new Set(["light", "switch", "fan", "input_boolean", "lock", "cover", "climate", "sensor", "binary_sensor", "media_player", "camera"]);
export const domainOf = (id) => id.split(".")[0];

// ---------- loading everything once ----------

export async function loadAll(hub) {
  const home = await loadHome(hub);
  const [reg, states, allDevices] = await Promise.all([
    hub.ws("config/entity_registry/list").catch(() => []),
    hub.ws("get_states").catch(() => []),
    hub.ws("config/device_registry/list").catch(() => []),
  ]);
  const labelName = new Map(home.labels.map((l) => [l.label_id, l.name]));
  await migrate(hub, home, reg, allDevices, labelName);
  const labelId = new Map(home.labels.map((l) => [l.name, l.label_id]));

  const regOf = new Map(reg.map((e) => [e.entity_id, e]));
  const stateOf = new Map(states.map((s) => [s.entity_id, s]));
  const deviceOf = new Map(allDevices.map((d) => [d.id, d]));
  const areaOfDevice = new Map(allDevices.map((d) => [d.id, d.area_id]));

  const wakeNames = (e) => (e?.labels || []).map((id) => labelName.get(id)).filter((n) => n && n.startsWith("Wake: "));
  // Music Assistant makes its own player for each speaker, next to the one from the speaker's
  // brand (Sonos, Cast, AirPlay…), so every speaker showed up twice. When the home has
  // Music Assistant players, only those count as Music (see automaticGroup).
  musicAssistantHome = reg.some((e) => e.platform === MUSIC_ASSISTANT && e.entity_id.startsWith("media_player.") && !e.disabled_by);
  const all = [];
  for (const st of states) {
    const d = domainOf(st.entity_id);
    if (!LISTED.has(d)) continue;
    const e = regOf.get(st.entity_id);
    if (e?.disabled_by || e?.entity_category) continue;
    const dev = e?.device_id ? deviceOf.get(e.device_id) : null;
    const names = wakeNames(e);
    const item = {
      id: st.entity_id, domain: d, st, reg: e || null, device: dev,
      name: displayName(e, st, dev),
      area: e?.area_id || (e?.device_id ? areaOfDevice.get(e.device_id) : null) || null,
      hidden: !!e?.hidden_by,
      pinned: names.includes(PINNED),
      chosenType: GROUPS.find((g) => names.includes(typeLabel(g.id)))?.id || null,
    };
    item.group = item.chosenType || automaticGroup(item);
    all.push(item);
  }
  all.sort((a, b) => a.name.localeCompare(b.name));
  const shown = all.filter((i) => !i.hidden);
  return {
    home, reg, states, regOf, stateOf, deviceOf, allDevices, labelName, labelId,
    items: shown, hidden: all.filter((i) => i.hidden),
    controls: shown.filter((i) => i.group),                 // what the app shows as devices
    sensors: shown.filter((i) => !i.group && ["sensor", "binary_sensor"].includes(i.domain)),
    areaName: (id) => home.areas.find((a) => a.area_id === id)?.name || null,
  };
}

function displayName(e, st, dev) {
  if (e?.name) return e.name;
  const f = st?.attributes?.friendly_name;
  if (f) return f;
  if (e?.original_name && dev) return `${deviceName(dev)} ${e.original_name}`;
  return e?.original_name || st.entity_id;
}

function isVideo(item) {
  if (item.domain !== "media_player") return false;
  const cls = item.reg?.device_class || item.reg?.original_device_class || item.st?.attributes?.device_class;
  const text = [item.name, item.device?.model || "", item.device?.manufacturer || ""].join(" ").toLowerCase();
  if (text.includes("homepod") || cls === "speaker") return false;
  if (["tv", "receiver"].includes(cls) || item.reg?.platform === "apple_tv") return true;
  return ["tv", "roku", "chromecast", "fire stick", "shield", "projector"].some((w) => text.includes(w));
}

const MUSIC_ASSISTANT = "music_assistant";
let musicAssistantHome = false;
export const isMusicAssistant = (item) => item.reg?.platform === MUSIC_ASSISTANT;
// A speaker from its brand's integration that Music Assistant already shows (so it's left out).
export const isSpeakerDuplicate = (item) => musicAssistantHome && item.domain === "media_player" && !isMusicAssistant(item) && !isVideo(item);

// Wake's own guess (DeviceGroup.automatic).
export function automaticGroup(item) {
  const name = item.name.toLowerCase();
  const cls = item.reg?.device_class || item.reg?.original_device_class || item.st?.attributes?.device_class;
  switch (item.domain) {
    case "light": return "lights";
    case "fan": return "fans";
    case "climate": return "climate";
    case "lock": return "locks";
    case "camera": return "cameras";
    case "media_player":
      if (item.reg?.platform === "spotify") return null;
      if (isVideo(item)) return "video";
      return isSpeakerDuplicate(item) ? null : "music";
    case "cover": return ["garage", "gate"].includes(cls) || name.includes("garage") ? "garage" : "shades";
    case "switch": case "input_boolean": return name.includes("fan") ? "fans" : "switches";
    default: return null;
  }
}

// ---------- state in the app's words ----------

export function isOn(st) {
  if (!st) return false;
  return ["on", "open", "opening", "unlocked", "playing", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"].includes(st.state);
}
export const canToggle = (item) => ["light", "switch", "fan", "input_boolean"].includes(item.domain) && item.st?.state !== "unavailable";

// "3 of 4 on", "Playing", "71°", "2 open", "Locked" (DeviceGroup.status).
export function groupStatus(group, items) {
  const lit = items.filter((i) => isOn(i.st)).length;
  switch (group) {
    case "lights": case "fans": case "switches":
      return lit === 0 ? ["Off", false] : [items.length === 1 ? "On" : `${lit} of ${items.length} on`, true];
    case "music": case "video": {
      const playing = items.filter((i) => i.st?.state === "playing").length;
      return playing ? [playing === 1 ? "Playing" : `${playing} playing`, true] : ["Not playing", false];
    }
    case "climate": {
      const t = items.map((i) => i.st?.attributes?.current_temperature).find((v) => v != null);
      return [t != null ? `${Math.round(t)}°` : "Climate", items.some((i) => i.st && i.st.state !== "off")];
    }
    case "shades": case "garage": {
      const open = items.filter((i) => ["open", "opening"].includes(i.st?.state)).length;
      return open ? [`${open} open`, true] : ["Closed", false];
    }
    case "locks": {
      const unlocked = items.filter((i) => i.st?.state === "unlocked").length;
      return unlocked ? [`${unlocked} unlocked`, true] : ["Locked", false];
    }
    case "cameras": return [`${items.length} ${items.length === 1 ? "camera" : "cameras"}`, false];
    default: return ["", false];
  }
}

// ---------- shared labels ----------

async function labelFor(hub, data, name, create) {
  let id = data.labelId.get(name);
  if (!id && create) {
    const l = await hub.ws("config/label_registry/create", { name, color: "indigo" });
    id = l.label_id;
    data.labelId.set(name, id);
    data.labelName.set(id, name);
  }
  return id;
}

async function writeLabels(hub, entityId, labels) {
  await hub.ws("config/entity_registry/update", { entity_id: entityId, labels });
}

// Pin to the Wake home screen (the "Wake: Pinned" label on the entity, like the app).
export async function setPinned(hub, data, item, on) {
  const id = await labelFor(hub, data, PINNED, on);
  if (!id) return;
  const set = new Set(item.reg?.labels || []);
  on ? set.add(id) : set.delete(id);
  await writeLabels(hub, item.id, [...set]);
}

// Where it shows in Wake: one "Wake: Lights"/"Wake: Switches"… label, or none for automatic.
export async function setType(hub, data, item, group) {
  const keep = (item.reg?.labels || []).filter((id) => !TYPE_NAMES.has(data.labelName.get(id)));
  if (group) keep.push(await labelFor(hub, data, typeLabel(group), true));
  await writeLabels(hub, item.id, keep);
}

// Hide from Wake (and Home Assistant's dashboards): HA's own "Visible" switch, which the app reads.
export async function setVisible(hub, entityId, visible) {
  await hub.ws("config/entity_registry/update", { entity_id: entityId, hidden_by: visible ? null : "user" });
}

// ---------- moving older setup-site labels onto the app's rules (once) ----------

let migrated = false;
async function migrate(hub, home, reg, devices, labelName) {
  if (migrated) return;
  migrated = true;
  try {
    // Names from early versions of this site → the app's names.
    for (const [oldName, newName] of [["Wake favorite", PINNED], ["Wake show switch", "Wake: Switches"]]) {
      const old = home.labels.find((l) => l.name === oldName);
      if (!old) continue;
      let target = home.labels.find((l) => l.name === newName);
      if (!target) { target = await hub.ws("config/label_registry/create", { name: newName, color: "indigo" }); home.labels.push(target); }
      for (const [list, type, key] of [[reg, "config/entity_registry/update", "entity_id"], [devices, "config/device_registry/update", "device_id"]]) {
        for (const x of list) {
          if (!(x.labels || []).includes(old.label_id)) continue;
          x.labels = [...new Set(x.labels.map((id) => (id === old.label_id ? target.label_id : id)))];
          await hub.ws(type, { [key]: key === "entity_id" ? x.entity_id : x.id, labels: x.labels });
        }
      }
      await hub.ws("config/label_registry/delete", { label_id: old.label_id }).catch(() => {});
      home.labels.splice(home.labels.indexOf(old), 1);
      labelName.delete(old.label_id);
      labelName.set(target.label_id, target.name);
    }
    const hiddenIds = home.labels.filter((l) => OLD_HIDDEN.includes(l.name)).map((l) => l.label_id);
    const pinId = home.labels.find((l) => l.name === PINNED)?.label_id;
    const typeIds = home.labels.filter((l) => TYPE_NAMES.has(l.name)).map((l) => l.label_id);
    const mainOf = (devId) => reg.filter((e) => e.device_id === devId && !e.entity_category && !e.disabled_by
      && ["light", "switch", "fan", "lock", "cover", "climate", "media_player", "camera"].includes(domainOf(e.entity_id)));

    // A device that was pinned, typed or hidden: move it to the device's own lights/switches.
    for (const d of devices) {
      const moving = (d.labels || []).filter((id) => id === pinId || typeIds.includes(id) || hiddenIds.includes(id));
      if (!moving.length) continue;
      for (const e of mainOf(d.id)) {
        const set = new Set(e.labels || []);
        for (const id of moving) if (!hiddenIds.includes(id)) set.add(id);
        const change = { entity_id: e.entity_id, labels: [...set] };
        if (moving.some((id) => hiddenIds.includes(id))) change.hidden_by = "user";
        await hub.ws("config/entity_registry/update", change);
        e.labels = change.labels;
        if (change.hidden_by) e.hidden_by = "user";
      }
      await hub.ws("config/device_registry/update", { device_id: d.id, labels: (d.labels || []).filter((id) => !moving.includes(id)) });
      d.labels = (d.labels || []).filter((id) => !moving.includes(id));
    }
    // "Wake: Hidden" on an entity becomes Home Assistant's own hidden.
    for (const e of reg) {
      if (!(e.labels || []).some((id) => hiddenIds.includes(id))) continue;
      const labels = e.labels.filter((id) => !hiddenIds.includes(id));
      await hub.ws("config/entity_registry/update", { entity_id: e.entity_id, labels, hidden_by: "user" });
      e.labels = labels;
      e.hidden_by = "user";
    }
    for (const id of hiddenIds) {
      await hub.ws("config/label_registry/delete", { label_id: id }).catch(() => {});
      labelName.delete(id);
      const i = home.labels.findIndex((l) => l.label_id === id);
      if (i >= 0) home.labels.splice(i, 1);
    }
  } catch (e) {
    console.warn("Wake label clean-up stopped:", e);
  }
}

// Any entity as an item (sensors, diagnostics and hidden ones too), for device and entity pages.
export function itemFor(data, entityId) {
  const st = data.stateOf.get(entityId) || null;
  const reg = data.regOf.get(entityId) || null;
  const dev = reg?.device_id ? data.deviceOf.get(reg.device_id) : null;
  const names = (reg?.labels || []).map((id) => data.labelName.get(id)).filter(Boolean);
  const item = {
    id: entityId, domain: domainOf(entityId), st, reg, device: dev,
    name: displayName(reg, st || { entity_id: entityId, attributes: {} }, dev),
    area: reg?.area_id || dev?.area_id || null,
    hidden: !!reg?.hidden_by,
    pinned: names.includes(PINNED),
    chosenType: GROUPS.find((g) => names.includes(typeLabel(g.id)))?.id || null,
  };
  item.group = item.chosenType || automaticGroup(item);
  return item;
}
