// Wake setup — links to Home Assistant's own screens.
// Customers never need them, so they only show in Advanced mode (Settings → System),
// for whoever installs or supports the hub. The Wake Gateway doesn't serve those
// screens, so the links go straight to Home Assistant on port 8123 (home network only).

import { h, icon } from "./ui.js?v=4.7.0";

const KEY = "wakeAdvanced";

export function isAdvanced() {
  try { return localStorage.getItem(KEY) === "1"; } catch (_) { return false; }
}

export function setAdvanced(on) {
  try { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch (_) { /* ignore */ }
}

export function haUrl(hub, path) {
  try {
    const u = new URL(hub.base);
    if (u.port !== "8123") { u.protocol = "http:"; u.port = "8123"; }
    return `${u.origin}${path}`;
  } catch (_) {
    return `${hub.base}${path}`;
  }
}

// A link into Home Assistant, or nothing when not in Advanced mode.
export function haLink(hub, path, label = "Open in Home Assistant", cls = "btn ghost") {
  if (hub.demo || !isAdvanced()) return null;
  return h("a", { class: cls, href: haUrl(hub, path), target: "_blank", rel: "noopener noreferrer" }, label, icon("external", 14));
}
