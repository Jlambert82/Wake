// Wake setup — shared data helpers built on Home Assistant's registries.

export const VERSION = "4.4.4";

export async function loadHome(hub) {
  const [labels, areas, floors, devices, entries, config] = await Promise.all([
    hub.ws("config/label_registry/list").catch(() => []),
    hub.ws("config/area_registry/list"),
    hub.ws("config/floor_registry/list").catch(() => []),
    hub.ws("config/device_registry/list"),
    hub.ws("config_entries/get", {}).catch(() => []),
    hub.ws("get_config"),
  ]);
  return {
    areas: areas.sort(byName),
    floors: floors.sort((a, b) => (a.level ?? 0) - (b.level ?? 0)),
    labels,
    devices: devices.filter((d) => !d.disabled_by && d.entry_type !== "service"),
    entries,
    config,
  };
}

export function deviceName(d) {
  return d.name_by_user || d.name || d.model || "Unnamed device";
}

export function updateDevice(hub, device, changes) {
  return hub.ws("config/device_registry/update", { device_id: device.id, ...changes });
}

export function byName(a, b) {
  return (a.name || "").localeCompare(b.name || "");
}

// Integrations a person can add (not helpers).
let integrationCache = null;
export async function loadIntegrations(hub) {
  if (integrationCache) return integrationCache;
  let list = [];
  try {
    const d = await hub.ws("integration/descriptions");
    const add = (map) => {
      for (const [domain, info] of Object.entries(map || {})) {
        const standards = (info.iot_standards || []).filter((x) => ["matter", "zwave", "zigbee", "homekit"].includes(x));
        if (info.integrations) {
          // A brand with several integrations (e.g. Leviton: Decora Wi-Fi, plus Matter and Z-Wave devices)
          for (const [sub, subInfo] of Object.entries(info.integrations)) {
            if (subInfo.config_flow) {
              const n = subInfo.name || sub;
              list.push({ domain: sub, name: n, brand: info.name, type: subInfo.integration_type, keywords: `${info.name} ${domain}` });
            }
          }
          if (standards.length) list.push({ domain: `brand:${domain}`, name: `${info.name || domain}: other devices (${standards.map((x) => ({ matter: "Matter", zwave: "Z-Wave", zigbee: "Zigbee", homekit: "HomeKit" })[x]).join(", ")})`, brand: info.name || domain, standards, keywords: domain });
        } else if (standards.length && !info.config_flow) {
          list.push({ domain: `brand:${domain}`, name: info.name || domain, brand: info.name || domain, standards, keywords: domain });
        } else if (info.config_flow && !["helper", "entity", "system"].includes(info.integration_type)) {
          list.push({ domain, name: info.name || domain, type: info.integration_type });
        }
      }
    };
    add(d?.core?.integration);
    add(d?.custom?.integration);
  } catch (_) {
    const domains = await hub.flowHandlers();
    let names = {};
    try {
      const manifests = await hub.ws("manifest/list", { integrations: domains });
      for (const m of manifests) names[m.domain] = m.name;
    } catch (_) { /* fall back to domain names */ }
    list = domains.map((domain) => ({ domain, name: names[domain] || humanize(domain) }));
  }
  const seen = new Set();
  integrationCache = list
    .filter((i) => (seen.has(i.domain) ? false : seen.add(i.domain)))
    .sort(byName);
  return integrationCache;
}

const translationCache = new Map();
export async function flowStrings(hub, domain, category = "config") {
  const cacheKey = `${category}:${domain}`;
  if (translationCache.has(cacheKey)) return translationCache.get(cacheKey);
  let res = {};
  try {
    const r = await hub.ws("frontend/get_translations", {
      language: navigator.language?.split("-")[0] || "en",
      category,
      integration: [domain],
      config_flow: true,
    });
    res = r.resources || {};
  } catch (_) { /* labels fall back to field names */ }
  translationCache.set(cacheKey, res);
  return res;
}

export function humanize(key) {
  if (!key) return "";
  const s = String(key).replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Pending setups the hub found on its own (network, Bluetooth, USB).
export async function discovered(hub) {
  const flows = await hub.ws("config_entries/flow/progress").catch(() => []);
  return flows.filter((f) => f.context && !["user", "reauth", "reconfigure"].includes(f.context.source));
}

export const POPULAR = [
  { domain: "decora_wifi", name: "Leviton Decora Wi-Fi", note: "Decora Smart switches and dimmers" },
  { domain: "shelly", name: "Shelly", note: "Wi-Fi switches and relays" },
  { domain: "tplink", name: "TP-Link Kasa / Tapo", note: "Wi-Fi plugs and switches" },
  { domain: "hue", name: "Philips Hue", note: "Lights through the Hue Bridge" },
  { domain: "lutron_caseta", name: "Lutron Caséta", note: "Switches and dimmers" },
  { domain: "sonos", name: "Sonos", note: "Speakers" },
  { domain: "ecobee", name: "ecobee", note: "Thermostats" },
  { domain: "ring", name: "Ring", note: "Doorbells and cameras" },
  { domain: "cast", name: "Google Cast", note: "Chromecast and Nest speakers" },
];

export const SERVICES = [
  { domain: "spotify", name: "Spotify", note: "Music control and now playing" },
  { domain: "sonos", name: "Sonos", note: "Speakers and groups" },
  { domain: "ring", name: "Ring", note: "Doorbells and cameras" },
  { domain: "google_assistant_sdk", name: "Google Assistant", note: "Voice commands" },
  { domain: "nest", name: "Google Nest", note: "Thermostats and cameras" },
  { domain: "august", name: "August / Yale", note: "Smart locks" },
];

// Integration display names, from the hub's list plus anything installed.
export async function integrationNames(hub) {
  const list = await loadIntegrations(hub).catch(() => []);
  const map = new Map(list.map((i) => [i.domain, i.name]));
  return (domain) => map.get(domain) || humanize(domain);
}
