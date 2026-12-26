// Home: greeting on the photo, quick chips, scenes, pinned devices first, then anything that needs a look.

import { h, icon, toast, busy, empty, wakeLogo, spinner } from "../ui.js?v=4.6.2";
import { loadAll, isOn } from "../data.js?v=4.6.2";
import { discovered } from "../store.js?v=4.6.2";
import { tile } from "../tiles.js?v=4.6.2";
import { sceneCard } from "./scenes.js?v=4.6.2";
import { isScreen, screenRoom } from "../screen.js?v=4.6.2";

export async function home(ctx) {
  const { hub } = ctx;
  const screen = isScreen();
  const locked = !!ctx.locked;   // a wall screen's own account: everyday controls only
  const [data, found] = await Promise.all([loadAll(hub), locked ? [] : discovered(hub)]);
  const { home: hm } = data;

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const lightsOn = data.controls.filter((i) => i.domain === "light" && isOn(i.st));
  const unlocked = data.controls.filter((i) => i.domain === "lock" && i.st?.state === "unlocked");
  // The app's plain greeting line: "Good evening. 3 lights are on."
  const line = [
    `${greet}.`,
    lightsOn.length ? `${lightsOn.length} ${lightsOn.length === 1 ? "light is" : "lights are"} on.` : "All lights are off.",
    unlocked.length ? `${unlocked.length} ${unlocked.length === 1 ? "lock is" : "locks are"} unlocked.` : null,
  ].filter(Boolean).join(" ");

  const allOff = h("button", { class: "chip" }, icon("power", 16), "All lights off");
  allOff.addEventListener("click", async () => {
    busy(allOff, true);
    try { await hub.callService("light", "turn_off", { entity_id: lightsOn.map((i) => i.id) }); toast("Lights off"); setTimeout(ctx.refresh, 600); }
    catch (e) { busy(allOff, false); toast(e.message, "error"); }
  });
  const broken = hm.entries.filter((e) => ["setup_error", "setup_retry", "migration_error"].includes(e.state));
  const updates = data.states.filter((st) => st.entity_id.startsWith("update.") && st.state === "on");
  const noRoom = data.controls.filter((i) => !i.area);
  // A wall screen only gets the everyday chip; setting things up happens on a phone.
  const chips = locked ? h("div", { class: "chips", style: { marginBottom: "22px" } }, lightsOn.length ? allOff : null) : h("div", { class: "chips", style: { marginBottom: "22px" } },
    lightsOn.length ? allOff : null,
    found.length ? h("a", { class: "chip", href: "#/settings/add" }, icon("radar", 16), `Found nearby · ${found.length}`) : null,
    noRoom.length ? h("a", { class: "chip", href: "#/devices/noroom" }, icon("door", 16), `Not in a room · ${noRoom.length}`) : null,
    broken.length ? h("a", { class: "chip", href: "#/settings/integrations" }, icon("alert", 16), `Needs a look · ${broken.length}`) : null,
    updates.length ? h("a", { class: "chip", href: "#/settings/updates" }, icon("download", 16), updates.length === 1 ? "1 update available" : `${updates.length} updates available`) : null,
    h("a", { class: "chip", href: "#/settings/add" }, icon("plus", 16), "Add device"));

  const scenes = data.states.filter((s) => s.entity_id.startsWith("scene.")).slice(0, 6);
  const pinned = data.controls.filter((i) => i.pinned);
  // The screen's own room, first (chosen when it was set up).
  const roomId = screen ? screenRoom() : null;
  const roomName = roomId ? data.areaName(roomId) : null;
  const here = roomName ? data.controls.filter((i) => i.area === roomId) : [];

  // Title row like the app: home name and greeting on the left, Wake on the right (tap: Settings).
  return [
    h("div", { class: "photo-title home-title" },
      h("div", { class: "grow" }, h("h1", {}, hm.config.location_name || "Home"), h("p", {}, line)),
      locked ? h("span", { class: "wake-spot" }, wakeLogo(66)) : h("a", { class: "wake-spot", href: "#/settings", "aria-label": "Settings" }, wakeLogo(66))),
    chips,
    here.length ? [
      h("span", { class: "caps section-label" }, roomName),
      h("div", { class: "grid tiles" }, here.map((i) => tile(hub, i))),
    ] : null,
    scenes.length ? [
      h("span", { class: "caps section-label" }, "Scenes"),
      h("div", { class: "scene-row" }, scenes.map((s) => sceneCard(hub, s))),
    ] : null,
    h("span", { class: "caps section-label" }, "Pinned"),
    pinned.length
      ? h("div", { class: "grid tiles" }, pinned.map((i) => tile(hub, i)))
      : locked ? h("div", { class: "card center-card" }, h("p", { class: "muted", style: { margin: 0 } }, "Pin devices from the Wake app on your phone and they show here."))
      : h("div", { class: "card center-card" },
        h("p", { class: "muted" }, "Pin the devices you use most and they show here, and first on the Wake app's Home."),
        h("a", { class: "btn primary", href: "#/devices" }, "Choose devices")),
    !data.controls.length && !locked ? empty("bulb", "No devices yet", "Add your first switch, light or speaker.", h("a", { class: "btn primary", href: "#/settings/add" }, "Add device")) : null,
  ];
}

// Activity: what happened in the home in the last day, newest first (the app's clock button).
export async function activity(ctx) {
  const { hub } = ctx;
  const start = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  let entries = [];
  try { entries = await hub.rest("GET", `/api/logbook/${encodeURIComponent(start)}`); } catch (_) { entries = []; }
  entries = (Array.isArray(entries) ? entries : []).filter((e) => e.name && e.message).reverse().slice(0, 150);
  const day = (t) => {
    const d = new Date(t); const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    return d.toDateString() === today.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  };
  const groups = [];
  for (const e of entries) {
    const label = day(e.when);
    if (!groups.length || groups[groups.length - 1][0] !== label) groups.push([label, []]);
    groups[groups.length - 1][1].push(e);
  }
  const domainIcon = { light: "bulb", switch: "toggle", lock: "lock", cover: "shade", media_player: "speaker", climate: "thermo", fan: "fan", person: "users", binary_sensor: "sensor", automation: "bolt", script: "bolt", scene: "sparkles", camera: "camera" };
  return [
    h("div", { class: "photo-title" }, h("h1", {}, "Activity"), h("p", {}, "What happened at home in the last day.")),
    groups.length ? groups.map(([label, list]) => [
      h("span", { class: "caps section-label" }, label),
      h("section", { class: "card" }, h("div", { class: "list" }, list.map((e) => h("div", { class: "row" },
        h("span", { class: "kind-ic" }, icon(domainIcon[(e.entity_id || "").split(".")[0]] || "device", 18)),
        h("span", { class: "row-main" }, h("span", { class: "row-title" }, `${e.name} ${e.message}`),
          h("span", { class: "row-sub" }, new Date(e.when).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })))))))
    ]) : empty("clock", "Nothing yet today", "When lights, locks and other devices change, it shows here."),
  ];
}
