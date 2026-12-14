// Wake setup — reading Home Assistant states in plain words, and the quick controls for each kind.


const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/_/g, " ") : "");
const num = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 100) / 100);
};

const BINARY = {
  door: ["Open", "Closed"], window: ["Open", "Closed"], garage_door: ["Open", "Closed"], opening: ["Open", "Closed"],
  motion: ["Motion", "Clear"], occupancy: ["Occupied", "Clear"], presence: ["Home", "Away"], moisture: ["Wet", "Dry"],
  smoke: ["Smoke", "Clear"], gas: ["Gas", "Clear"], carbon_monoxide: ["CO detected", "Clear"], battery: ["Low", "Normal"],
  connectivity: ["Connected", "Disconnected"], plug: ["Plugged in", "Unplugged"], lock: ["Unlocked", "Locked"],
  problem: ["Problem", "OK"], vibration: ["Vibration", "Still"], light: ["Light", "Dark"], power: ["Power", "No power"],
  running: ["Running", "Stopped"], tamper: ["Tampered", "OK"], update: ["Update available", "Up to date"],
};

export const domainOfId = (id) => id.split(".")[0];

// Which icon and colour a thing gets (light, outlet, garage, tv, ...).
export function kindKey(entityId, st, reg) {
  const d = domainOfId(entityId);
  const cls = reg?.device_class || reg?.original_device_class || st?.attributes?.device_class;
  if (d === "switch" && cls === "outlet") return "outlet";
  if (d === "cover" && ["garage", "gate"].includes(cls)) return "garage";
  if (d === "media_player" && ["tv", "receiver"].includes(cls)) return "tv";
  if (d === "input_boolean") return "switch";
  return d;
}

export function isOn(st) {
  if (!st) return false;
  return ["on", "open", "opening", "unlocked", "playing", "heat", "cool", "heat_cool", "auto", "home"].includes(st.state);
}

export function formatState(st) {
  if (!st) return "Not running";
  const s = st.state;
  const a = st.attributes || {};
  const d = domainOfId(st.entity_id);
  if (s === "unavailable") return "Offline";
  if (d === "scene") return "Scene";
  if (d === "button" || d === "input_button") return "Button";
  if (s === "unknown") return "No reading yet";
  switch (d) {
    case "light":
      return s === "on" ? (a.brightness != null ? `On · ${Math.round(a.brightness / 2.55)}%` : "On") : "Off";
    case "switch": case "fan": case "input_boolean": case "siren": case "automation":
      return s === "on" ? (d === "automation" ? "Enabled" : "On") : (d === "automation" ? "Disabled" : "Off");
    case "lock": return cap(s);
    case "cover":
      return s === "open" && a.current_position != null ? `Open · ${a.current_position}%` : cap(s);
    case "climate": {
      const parts = [s === "off" ? "Off" : cap(s)];
      if (a.temperature != null && s !== "off") parts.push(`set to ${a.temperature}°`);
      if (a.current_temperature != null) parts.push(`${a.current_temperature}° now`);
      return parts.join(" · ");
    }
    case "media_player":
      return s === "playing" && a.media_title ? `Playing · ${a.media_title}${a.media_artist ? ` – ${a.media_artist}` : ""}` : cap(s);
    case "binary_sensor": {
      const pair = BINARY[a.device_class];
      return pair ? pair[s === "on" ? 0 : 1] : s === "on" ? "On" : "Off";
    }
    case "sensor":
      if (a.device_class === "timestamp") {
        const t = new Date(s);
        return Number.isNaN(t.getTime()) ? s : t.toLocaleString();
      }
      return `${num(s)}${a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ""}`;
    case "scene": return "Scene";
    case "script": return s === "on" ? "Running" : "Ready";
    case "button": return "Button";
    case "update":
      return s === "on" ? `Update to ${a.latest_version}` : `Up to date${a.installed_version ? ` · ${a.installed_version}` : ""}`;
    case "number": case "input_number": return `${num(s)}${a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ""}`;
    default:
      return `${cap(s)}${a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ""}`;
  }
}

// Quick control for a row: a switch, or one or two buttons. Returns null when the full control lives in Home Assistant.
export function quickControl(st) {
  if (!st || st.state === "unavailable") return null;
  const d = domainOfId(st.entity_id);
  const id = st.entity_id;
  if (["light", "switch", "fan", "input_boolean", "siren", "automation"].includes(d)) {
    return { type: "toggle", on: st.state === "on", call: (on) => [d, on ? "turn_on" : "turn_off", { entity_id: id }] };
  }
  if (d === "lock") {
    const locked = st.state === "locked";
    return { type: "button", label: locked ? "Unlock" : "Lock", call: () => ["lock", locked ? "unlock" : "lock", { entity_id: id }], confirm: locked };
  }
  if (d === "cover") {
    const open = ["open", "opening"].includes(st.state);
    return { type: "button", label: open ? "Close" : "Open", call: () => ["cover", open ? "close_cover" : "open_cover", { entity_id: id }] };
  }
  if (d === "scene") return { type: "button", label: "Activate", call: () => ["scene", "turn_on", { entity_id: id }] };
  if (d === "script") return { type: "button", label: "Run", call: () => ["script", "turn_on", { entity_id: id }] };
  if (d === "button" || d === "input_button") return { type: "button", label: "Press", call: () => [d, "press", { entity_id: id }] };
  if (d === "update" && st.state === "on") return { type: "button", label: "Install", call: () => ["update", "install", { entity_id: id }], confirm: true };
  if (d === "media_player" && st.state !== "off") {
    const playing = st.state === "playing";
    return { type: "button", label: playing ? "Pause" : "Play", call: () => ["media_player", playing ? "media_pause" : "media_play", { entity_id: id }] };
  }
  return null;
}

export async function loadEntities(hub) {
  const [reg, states] = await Promise.all([
    hub.ws("config/entity_registry/list").catch(() => []),
    hub.ws("get_states").catch(() => []),
  ]);
  return { reg, states, stateOf: new Map(states.map((s) => [s.entity_id, s])), regOf: new Map(reg.map((e) => [e.entity_id, e])) };
}

export function entityName(reg, st, deviceName) {
  const raw = reg?.name || reg?.original_name;
  if (raw) return raw;
  const f = st?.attributes?.friendly_name;
  if (f && deviceName && f.startsWith(`${deviceName} `)) return cap(f.slice(deviceName.length + 1));
  return f || reg?.entity_id || st?.entity_id;
}
