// Home: greeting on the photo, quick chips, scenes, pinned devices first, then anything that needs a look.

import { h, icon, toast, busy, empty } from "../ui.js?v=4.3";
import { loadAll, isOn } from "../data.js?v=4.3";
import { discovered } from "../store.js?v=4.3";
import { tile } from "../tiles.js?v=4.3";
import { sceneCard } from "./scenes.js?v=4.3";

export async function home(ctx) {
  const { hub } = ctx;
  const [data, found] = await Promise.all([loadAll(hub), discovered(hub)]);
  const { home: hm } = data;

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const lightsOn = data.controls.filter((i) => i.domain === "light" && isOn(i.st));
  const unlocked = data.controls.filter((i) => i.domain === "lock" && i.st?.state === "unlocked");
  const line = [
    lightsOn.length ? `${lightsOn.length} ${lightsOn.length === 1 ? "light" : "lights"} on` : "All lights off",
    unlocked.length ? `${unlocked.length} unlocked` : null,
  ].filter(Boolean).join(" · ");

  const allOff = h("button", { class: "chip" }, icon("power", 16), "All lights off");
  allOff.addEventListener("click", async () => {
    busy(allOff, true);
    try { await hub.callService("light", "turn_off", { entity_id: lightsOn.map((i) => i.id) }); toast("Lights off"); setTimeout(ctx.refresh, 600); }
    catch (e) { busy(allOff, false); toast(e.message, "error"); }
  });
  const broken = hm.entries.filter((e) => ["setup_error", "setup_retry", "migration_error"].includes(e.state));
  const updates = data.states.filter((st) => st.entity_id.startsWith("update.") && st.state === "on");
  const noRoom = data.controls.filter((i) => !i.area);
  const chips = h("div", { class: "chips", style: { marginBottom: "22px" } },
    lightsOn.length ? allOff : null,
    found.length ? h("a", { class: "chip", href: "#/settings/add" }, icon("radar", 16), `Found nearby · ${found.length}`) : null,
    noRoom.length ? h("a", { class: "chip", href: "#/devices/noroom" }, icon("door", 16), `Not in a room · ${noRoom.length}`) : null,
    broken.length ? h("a", { class: "chip", href: "#/settings/integrations" }, icon("alert", 16), `Needs a look · ${broken.length}`) : null,
    updates.length ? h("a", { class: "chip", href: "#/settings/updates" }, icon("download", 16), `${updates.length === 1 ? "Update" : "Updates"} ready · ${updates.length}`) : null,
    h("a", { class: "chip", href: "#/settings/add" }, icon("plus", 16), "Add device"));

  const scenes = data.states.filter((s) => s.entity_id.startsWith("scene.")).slice(0, 6);
  const pinned = data.controls.filter((i) => i.pinned);

  return [
    h("div", { class: "photo-title" },
      h("span", { class: "caps" }, hm.config.location_name || "Home"),
      h("h1", {}, greet),
      h("p", {}, line)),
    chips,
    scenes.length ? [
      h("span", { class: "caps section-label" }, "Scenes"),
      h("div", { class: "grid" }, scenes.map((s) => sceneCard(hub, s))),
    ] : null,
    h("span", { class: "caps section-label" }, "Pinned"),
    pinned.length
      ? h("div", { class: "grid" }, pinned.map((i) => tile(hub, i, { room: data.areaName(i.area) })))
      : h("div", { class: "card center-card" },
        h("p", { class: "muted" }, "Pin the devices you use most and they show here, and first on the Wake app's Home."),
        h("a", { class: "btn primary", href: "#/devices" }, "Choose devices")),
    !data.controls.length ? empty("bulb", "No devices yet", "Add your first switch, light or speaker.", h("a", { class: "btn primary", href: "#/settings/add" }, "Add device")) : null,
  ];
}
