// This screen: everything about a wall screen, on the screen itself (the gear at the top).
// Like the Wake app's settings: who it's connected to, every version, the device it runs on,
// Wi-Fi, the display, updates (now, and the time they install by themselves), restart, reset.

import { h, clear, icon, toast, sheet, field, busy, confirmSheet } from "../ui.js?v=4.8.0";
import { VERSION } from "../store.js?v=4.8.0";
import { theme, setTheme } from "../appearance.js?v=4.8.0";
import {
  screenName, screenTag, screenRoom, store, DIM, FULL, kiosk, applyDim, brightnessHelper, display, helperGet, helperPost,
  touchCheck, updateScreenNow, reportInfo, markReset, screenUpdateTime, UPDATE_TIME,
} from "../screen.js?v=4.8.0";
import { setScreenBrightness, setScreenAppearance, setScreenOrientation, setScreenUpdateTime } from "../screens.js?v=4.8.0";

const group = (title, ...rows) => [title ? h("span", { class: "caps ts-cap" }, title) : null, h("section", { class: "group glass" }, ...rows)];
const row = (label, value, ic) => h("div", { class: "gr ts-row" },
  ic ? h("span", { class: "ri" }, icon(ic, 16)) : null, h("span", { class: "lbl" }, label), h("span", { class: "ts-val" }, value ?? "—"));
const ago = (secs) => {
  if (!secs && secs !== 0) return "—";
  const d = Math.floor(secs / 86400), hr = Math.floor((secs % 86400) / 3600), m = Math.floor((secs % 3600) / 60);
  return d ? `${d} day${d > 1 ? "s" : ""}, ${hr} h` : hr ? `${hr} h ${m} min` : `${m} min`;
};
const bars = (signal) => (signal == null ? "" : signal > 75 ? "Excellent" : signal > 50 ? "Good" : signal > 30 ? "Fair" : "Weak");

export async function thisScreen(ctx) {
  const { hub } = ctx;
  const tag = screenTag();
  const t0 = performance.now();
  const [cfg, me, helperInfo, gw, disp] = await Promise.all([
    hub.ws("get_config").catch(() => ({})),
    hub.ws("auth/current_user").catch(() => ({})),
    helperGet("/info"),
    fetch("wake-version", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    display(),
  ]);
  const ping = Math.round(performance.now() - t0);
  const onPi = !!helperInfo;
  const info = helperInfo || {};
  const admin = !!(me?.is_admin || me?.is_owner);

  // ---------- the top: name, room, connected ----------
  const room = screenRoom() && (await hub.ws("config/area_registry/list").catch(() => [])).find((a) => a.area_id === screenRoom())?.name;
  const top = h("section", { class: "ts-hero glass" },
    h("div", { class: "ts-hero-ic" }, icon("device", 28)),
    h("div", { class: "grow" },
      h("h1", {}, screenName() || (admin ? "This screen" : "Wall screen")),
      h("p", { class: "muted" }, [room, admin && !tag ? `Signed in as ${me?.name || "an owner"}` : null].filter(Boolean).join(" · ") || "Wake wall screen")),
    h("span", { class: "ts-pill ok" }, h("i"), `Connected · ${ping} ms`));

  // ---------- display ----------
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Appearance" },
    [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(([v, label]) => {
      const r = h("input", { type: "radio", name: "ts-theme", value: v, checked: theme() === v });
      r.addEventListener("change", () => { setTheme(v); if (tag) setScreenAppearance(hub, tag, label).catch(() => {}); });
      return h("label", {}, r, h("span", {}, label));
    }));
  const range = h("input", { type: "range", min: "5", max: "100", step: "1", value: store(DIM) || "100", "aria-label": "Brightness", disabled: true });
  const note = h("small", { class: "muted" }, "Checking this screen…");
  let kind = "none";
  brightnessHelper("GET").then((r) => {
    kind = r.kind || "none";
    range.disabled = false;
    if (kind !== "none" && r.value != null) range.value = String(r.value);
    note.textContent = kind === "backlight" ? "Sets the screen's own backlight."
      : kind === "ddc" ? "Sets the monitor's own brightness. It can take a second to follow."
        : "This screen's own brightness can't be set from Wake, so Wake dims the picture instead.";
  });
  let pending = null;
  range.addEventListener("input", () => {
    const v = Number(range.value);
    if (kind === "none") { store(DIM, v >= 100 ? null : String(v)); applyDim(); }
    clearTimeout(pending);
    pending = setTimeout(() => { if (kind !== "none") brightnessHelper("POST", v); if (tag) setScreenBrightness(hub, tag, v).catch(() => {}); }, 150);
  });

  let way = disp.can ? disp.orientation : "Landscape";
  const flip = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Upside down", checked: way.endsWith("flipped") });
  const turnSeg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Orientation" },
    ["Landscape", "Portrait"].map((v) => {
      const r = h("input", { type: "radio", name: "ts-turn", value: v, checked: way.replace(" flipped", "") === v });
      r.addEventListener("change", () => turn());
      return h("label", {}, r, h("span", {}, v));
    }));
  const turn = async () => {
    const base = turnSeg.querySelector("input:checked")?.value || "Landscape";
    const next = flip.checked ? `${base} flipped` : base;
    if (next === way) return;
    way = next;
    if (tag) setScreenOrientation(hub, tag, next).catch(() => {});
    const r = await display(next);
    if (!r.can) return toast("Couldn't turn this screen", "error");
    if (r.touchChecked === false) touchCheck();
  };
  flip.addEventListener("change", turn);

  const canFull = document.fullscreenEnabled && !kiosk();
  const full = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": "Full screen", checked: !!document.fullscreenElement || store(FULL) === "1" });
  full.addEventListener("change", async () => {
    store(FULL, full.checked ? "1" : null);
    try {
      if (full.checked && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!full.checked && document.fullscreenElement) await document.exitFullscreen();
    } catch (_) { toast("Couldn't change full screen here", "error"); }
  });

  const displayGroup = group("Display",
    h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Appearance"), seg),
    h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Brightness"), range, note),
    disp.can ? h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Orientation"), turnSeg) : null,
    disp.can ? h("div", { class: "gr" }, h("span", { class: "ri" }, icon("reset", 16)), h("span", { class: "lbl" }, "Upside down", h("small", {}, "For a screen mounted the other way up")), flip) : null,
    disp.can ? h("button", { class: "gr", type: "button", onclick: () => touchCheck({ force: true }) },
      h("span", { class: "ri" }, icon("sparkles", 16)), h("span", { class: "lbl" }, "Line up touch", h("small", {}, "If taps land in the wrong place")), icon("chevron", 18)) : null,
    canFull ? h("div", { class: "gr" }, h("span", { class: "ri" }, icon("grid", 16)), h("span", { class: "lbl" }, "Full screen", h("small", {}, "Hide the Pi's desktop and title bar")), full) : null);

  // ---------- Wi-Fi ----------
  const wifi = info.wifi;
  const wifiGroup = onPi ? group("Wi-Fi",
    h("button", { class: "gr", type: "button", onclick: () => wifiSheet(info) },
      h("span", { class: "ri" }, icon("wifi", 16)),
      h("span", { class: "lbl" }, wifi ? wifi.ssid : info.network ? "Wired network" : "Not connected",
        h("small", {}, wifi ? `${bars(wifi.signal)} signal · ${wifi.signal}%` : info.network ? "Connected by cable" : "Tap to choose a network")),
      h("span", { class: "ts-val" }, "Change"), icon("chevron", 18)),
    row("IP address", info.ip || "—"),
    row("Name on the network", info.hostname || "—")) : null;

  // ---------- updates ----------
  const checkBtn = h("button", { class: "btn primary", type: "button" }, "Check for updates");
  const checkNote = h("small", { class: "muted" }, info.last_update ? `Last checked ${new Date(info.last_update * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : "");
  checkBtn.addEventListener("click", async () => {
    busy(checkBtn, true, "Checking…");
    const r = await updateScreenNow();
    busy(checkBtn, false);
    checkNote.textContent = r.message || "";
    toast(r.message || "Checked", r.ok ? "ok" : "error");
    if (r.updated) { reportInfo(hub); setTimeout(() => location.reload(), 4000); }
  });
  const when = h("input", { type: "time", value: screenUpdateTime(), "aria-label": "Update time", class: "ts-time" });
  when.addEventListener("change", () => {
    if (!/^\d\d:\d\d$/.test(when.value)) return;
    store(UPDATE_TIME, when.value);
    if (tag) setScreenUpdateTime(hub, tag, when.value).catch(() => {});
    toast(`Updates install at ${fmtTime(when.value)}`);
  });
  const updatesGroup = group("Updates",
    row("Wake Screen software", onPi ? info.version : "Not installed", "download"),
    row("Wake", `${VERSION} · updates with the hub`, "sparkles"),
    h("div", { class: "gr" }, h("span", { class: "ri" }, icon("clock", 16)),
      h("span", { class: "lbl" }, "Install updates at", h("small", {}, "Every day. Wake restarts quietly afterwards.")), when),
    onPi ? h("div", { class: "gr stack" }, h("div", { class: "row-inline" }, checkBtn), checkNote) : null);

  // ---------- about ----------
  const mem = info.memory, disk = info.storage;
  const about = group("About",
    row("Hub", cfg.location_name || "—", "home"),
    row("Hub address", location.host),
    row("Home Assistant", cfg.version || "—"),
    row("Wake Gateway", gw.gateway || "—"),
    row("Wake", VERSION),
    row("Wake Screen software", onPi ? info.version : "—"),
    row("Device", info.model || platformGuess()),
    row("System", info.os ? `${info.os}` : navigator.platform || "—"),
    info.kernel ? row("Kernel", info.kernel) : null,
    row("Browser", info.chromium ? `Chromium ${info.chromium}` : browserGuess()),
    row("Display", info.display ? `${info.display.size} · ${info.display.output}` : `${window.screen.width}×${window.screen.height}`),
    row("Brightness control", info.brightness === "backlight" ? "Backlight" : info.brightness === "ddc" ? "Monitor (DDC/CI)" : "Dimming"),
    info.temperature != null ? row("Temperature", `${info.temperature} °C`) : null,
    mem ? row("Memory", `${(mem.free_mb / 1024).toFixed(1)} GB free of ${(mem.total_mb / 1024).toFixed(1)} GB`) : null,
    disk ? row("Storage", `${disk.free_gb} GB free of ${disk.total_gb} GB`) : null,
    info.uptime != null ? row("On for", ago(info.uptime)) : null,
    row("Signed in as", tag ? "This screen" : me?.name || "—"),
    tag ? row("Screen ID", tag) : null);

  // ---------- restart, reset ----------
  const actions = group(null,
    h("button", { class: "gr", type: "button", onclick: () => location.reload() },
      h("span", { class: "ri" }, icon("reset", 16)), h("span", { class: "lbl" }, "Restart Wake", h("small", {}, "Opens Wake afresh"))),
    onPi ? h("button", { class: "gr", type: "button", onclick: async () => {
      if (!(await confirmSheet("Restart this screen?", "The Pi restarts and Wake opens again in about a minute.", "Restart", { danger: false }))) return;
      const r = await helperPost("/restart", { what: "screen" });
      if (r?.ok) toast("Restarting…"); else toast("This Pi didn't allow a restart from Wake. Unplug it for a moment instead.", "error");
    } }, h("span", { class: "ri" }, icon("power", 16)), h("span", { class: "lbl" }, "Restart screen", h("small", {}, "Restarts the Raspberry Pi"))) : null,
    admin ? h("a", { class: "gr", href: "#/settings" }, h("span", { class: "ri" }, icon("settings", 16)), h("span", { class: "lbl" }, "Wake Settings"), icon("chevron", 18)) : null);
  const reset = group(null,
    h("button", { class: "gr danger", type: "button", onclick: () => ctx.signOut() }, "Sign out of this screen"),
    h("button", { class: "gr danger", type: "button", onclick: async () => {
      if (!(await confirmSheet("Reset this screen?", "It signs out, forgets its settings and shows the setup code again, ready to be set up in any room. Wi-Fi and how the screen is turned stay as they are.", "Reset"))) return;
      markReset();
      if (tag) await reportInfo(hub).catch(() => {});   // so Settings › Screens tidies it away
      for (const k of Object.keys(localStorage)) if (k.startsWith("wake") && k !== "wakeScreen" && k !== "wakeScreenLocal" && k !== "wakeTurnSynced") localStorage.removeItem(k);
      await ctx.signOut();
    } }, "Reset this screen"));

  return [h("div", { class: "ts-page" }, top, displayGroup, wifiGroup, updatesGroup, about, actions, reset,
    h("p", { class: "muted ts-foot" }, `Wake ${VERSION}${onPi ? ` · Wake Screen ${info.version}` : ""}${gw.gateway ? ` · Gateway ${gw.gateway}` : ""}`))];
}

function fmtTime(hhmm) {
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, hh, mm).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function platformGuess() {
  const ua = navigator.userAgent;
  return /iPad|iPhone/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux computer" : "—";
}
function browserGuess() {
  const m = navigator.userAgent.match(/(Chrome|Chromium|Firefox|Version)\/([\d.]+)/);
  return m ? `${m[1] === "Version" ? "Safari" : m[1]} ${m[2].split(".")[0]}` : "—";
}

// Choose a Wi-Fi network: the Pi's helper looks and joins (NetworkManager).
export function wifiSheet(info) {
  const s = sheet("Wi-Fi");
  const status = h("p", { class: "muted" }, "Looking for networks…");
  const list = h("div", { class: "list" });
  s.body.append(status, list);
  helperGet("/wifi", 30000).then((d) => {
    const nets = d?.networks || [];
    status.textContent = nets.length ? "Tap a network to join it." : "No networks found. Move the screen closer to the router and try again.";
    clear(list, nets.map((n) => h("button", { class: "row", type: "button", onclick: () => join(n) },
      h("span", { class: "kind-ic" }, icon(n.secure ? "lock" : "wifi", 16)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, n.ssid), h("span", { class: "row-sub" }, `${n.current ? "Connected · " : ""}${bars(n.signal)}`)),
      n.current ? icon("check", 16) : icon("chevron", 16))));
  });
  const join = (n) => {
    clear(s.body);
    const pw = h("input", { type: "password", autocomplete: "off", autocapitalize: "none", spellcheck: "false" });
    const go = h("button", { class: "btn primary", type: "submit" }, "Join");
    const err = h("p", { class: "field-error", role: "alert" });
    const form = h("form", { novalidate: true }, h("p", { class: "lead" }, n.ssid),
      n.secure ? field(`Password for ${n.ssid}`, pw) : h("p", { class: "muted" }, "This network is open."), err,
      h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => { s.close(); wifiSheet(info); } }, "Back"), go));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      busy(go, true, "Joining…");
      const r = await helperPost("/wifi", { ssid: n.ssid, password: n.secure ? pw.value : "" });
      busy(go, false);
      if (r?.ok) { s.close(); toast(`Joined ${n.ssid}`); return; }
      err.textContent = r?.message || "Couldn't join that network.";
    });
    s.body.append(form);
    if (n.secure) pw.focus();
  };
}
