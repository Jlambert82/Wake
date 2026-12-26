// Icons for things in the home: a specific shape for the device (Apple TV, HomePod, a Sonos
// soundbar…), and brand logos for integrations. Device shapes are Wake's own line drawings.
// Brand logos come from Home Assistant's brand image server, the same images Home Assistant's
// own screens use; when it can't be reached, Wake shows its own shape instead.

import { h, icon } from "./ui.js?v=4.8.0";

const has = (text, re) => re.test(text);

// The most specific shape Wake has for this thing, or null to use its kind's icon.
// Takes anything with domain, device (manufacturer, model, name), reg and st.
export function deviceIconName({ domain, device, reg, st, name } = {}) {
  const cls = reg?.device_class || reg?.original_device_class || st?.attributes?.device_class || "";
  const text = [device?.manufacturer, device?.model, device?.name, device?.name_by_user, name, st?.attributes?.friendly_name].filter(Boolean).join(" ").toLowerCase();
  const maker = (device?.manufacturer || "").toLowerCase();

  if (domain === "media_player" || (!domain && has(text, /sonos|apple tv|homepod|chromecast|speaker|soundbar/))) {
    if (has(text, /apple ?tv/) || (maker.includes("apple") && has(text, /\btv\b|appletv/))) return "appletv";
    if (has(text, /homepod/)) return "homepod";
    if (has(text, /\b(arc|beam|ray|playbar|playbase)\b|soundbar|sound bar/)) return "soundbar";
    if (has(text, /\bsub\b|subwoofer/)) return "subwoofer";
    if (has(text, /\b(move|roam)\b/) && has(text, /sonos/)) return "portable";
    if (has(text, /chromecast|google tv|shield|roku|fire ?tv|fire ?stick|streamer/)) return "streambox";
    if (has(text, /nest (audio|mini|hub)|google home|echo|alexa/)) return "smartspeaker";
    if (cls === "receiver" || has(text, /receiver|denon|marantz|onkyo|yamaha rx|avr/)) return "receiver";
    if (cls === "tv" || has(text, /\btv\b|television|bravia|webos|vizio|samsung.*(qn|un)\d/)) return "tv";
    return "speaker";
  }
  switch (domain) {
    case "light":
      if (has(text, /strip|lightstrip|led tape|gradient/)) return "lightstrip";
      if (has(text, /\blamp\b|hue go|\bbloom\b|\biris\b/)) return "lamp";
      if (has(text, /pendant|chandelier/)) return "pendant";
      return null;
    case "switch":
      if (cls === "outlet" || has(text, /plug|outlet|socket/)) return "plug";
      return null;
    case "binary_sensor":
      if (["motion", "occupancy", "presence"].includes(cls)) return "motion";
      if (["door", "window", "opening", "garage_door"].includes(cls)) return "door";
      if (cls === "moisture") return "drop";
      if (["smoke", "gas", "carbon_monoxide"].includes(cls)) return "smoke";
      if (cls === "battery") return "battery";
      return null;
    case "sensor":
      if (cls === "temperature") return "thermo";
      if (cls === "humidity" || cls === "moisture") return "drop";
      if (["power", "energy", "current", "voltage"].includes(cls)) return "bolt";
      if (cls === "battery") return "battery";
      if (cls === "illuminance") return "sun";
      return null;
    case "camera":
      return has(text, /doorbell/) ? "doorbell" : null;
    case "vacuum": return "vacuum";
    case "device_tracker": return "phone";
    case "weather": return "cloud";
    case "remote": return "remote";
    case "button": return has(text, /doorbell/) ? "doorbell" : null;
  }
  // A device with no main control: name the hardware itself.
  if (!domain && device) {
    if (has(text, /doorbell/)) return "doorbell";
    if (has(text, /bridge|hub|gateway|coordinator|sky ?connect|zbt|conbee|sonoff zb|smart bridge|caseta bridge/)) return "hub";
    if (has(text, /router|access point|eero|unifi|orbi|deco/)) return "router";
    if (has(text, /iphone|android|pixel|galaxy|phone/)) return "phone";
    if (has(text, /watch/)) return "watch";
    if (has(text, /mac|pc|computer|laptop|desktop/)) return "computer";
    if (has(text, /printer/)) return "printer";
    if (has(text, /washer|dryer|washing/)) return "washer";
    if (has(text, /fridge|refrigerator|freezer/)) return "fridge";
    if (has(text, /solar|inverter|enphase|powerwall/)) return "solar";
    if (has(text, /charger|wallbox|ev\b/)) return "charger";
    if (has(text, /remote|pico|button|dial/)) return "remote";
  }
  return null;
}

// A device's icon when we only have the device and its entities (Settings lists).
export function deviceIconFor(device, regEntries = [], stateOf = null) {
  const hw = deviceIconName({ device });
  if (hw === "hub" || hw === "router") return hw;
  const order = ["media_player", "light", "camera", "lock", "climate", "cover", "fan", "vacuum", "switch", "binary_sensor", "sensor"];
  for (const d of order) {
    const e = regEntries.find((x) => x.device_id === device.id && x.entity_id.startsWith(`${d}.`) && !x.disabled_by && !x.entity_category);
    if (e) return deviceIconName({ domain: d, device, reg: e, st: stateOf?.get?.(e.entity_id) }) || ({ media_player: "speaker", light: "bulb", camera: "camera", lock: "lock", climate: "thermo", cover: "shade", fan: "fan", vacuum: "vacuum", switch: "toggle", binary_sensor: "sensor", sensor: "sensor" })[d];
  }
  return deviceIconName({ device }) || "device";
}

// A brand logo for an integration on a white tile, like an app icon. Falls back to `fallback`.
export function brandIcon(domain, { size = 36, fallback = "puzzle" } = {}) {
  const box = h("span", { class: "brand-ic", "aria-hidden": "true", style: { width: `${size}px`, height: `${size}px` } });
  if (!domain || !/^[a-z0-9_]+$/.test(domain)) { box.classList.add("plain"); box.append(icon(fallback, Math.round(size * 0.5))); return box; }
  const img = h("img", { src: `https://brands.home-assistant.io/${domain}/icon.png`, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
  img.addEventListener("error", () => { box.classList.add("plain"); img.replaceWith(icon(fallback, Math.round(size * 0.5))); }, { once: true });
  box.append(img);
  return box;
}
