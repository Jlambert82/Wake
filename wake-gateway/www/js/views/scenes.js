// Scenes: picture cards to activate, then scripts and automations to run or switch.

import { h, clear, icon, toast, empty, busy } from "../ui.js?v=4.6.3";
import { loadEntities, domainOfId } from "../states.js?v=4.6.3";
import { pictureSVG, suggested } from "../art.js?v=4.6.3";
import { entityRow } from "../rows.js?v=4.6.3";

// A scene card with the app's drawn picture; tap to activate.
export function sceneCard(hub, st) {
  const name = st.attributes?.friendly_name || st.entity_id;
  const art = h("span", { class: "art", html: pictureSVG(suggested(name)) });
  const el = h("button", { class: "scene-card", "aria-label": `Activate ${name}` }, art, h("span", { class: "t" }, name));
  el.addEventListener("click", async () => {
    try {
      await hub.callService("scene", "turn_on", { entity_id: st.entity_id });
      el.classList.add("ran");
      toast(`${name} on`);
      setTimeout(() => el.classList.remove("ran"), 1200);
    } catch (e) { toast(e.message, "error"); }
  });
  return el;
}

export async function scenes(ctx) {
  const { hub } = ctx;
  const ents = await loadEntities(hub);
  const search = h("input", { type: "search", placeholder: "Search scenes and automations", "aria-label": "Search scenes and automations" });
  const box = h("div", {});
  const named = (s) => s.attributes?.friendly_name || s.entity_id;

  function draw() {
    const term = search.value.trim().toLowerCase();
    const match = (s) => !term || `${named(s)} ${s.entity_id}`.toLowerCase().includes(term);
    const of = (d) => ents.states.filter((s) => domainOfId(s.entity_id) === d && match(s)).sort((a, b) => named(a).localeCompare(named(b)));
    const sc = of("scene"), scr = of("script"), aut = of("automation");
    const rows = (list) => h("div", { class: "card" }, h("div", { class: "list" }, list.map((st) => entityRow(hub, { reg: ents.regOf.get(st.entity_id), st, onChange: () => {} }))));
    clear(box,
      sc.length ? [h("span", { class: "caps section-label" }, "Scenes"), h("div", { class: "grid" }, sc.map((s) => sceneCard(hub, s)))] : null,
      scr.length ? [h("span", { class: "caps section-label" }, "Scripts"), rows(scr)] : null,
      aut.length ? [h("span", { class: "caps section-label" }, "Automations"), rows(aut)] : null,
      !sc.length && !scr.length && !aut.length ? empty("sparkles", term ? "No matches" : "No scenes yet",
        term ? `Nothing matches “${search.value}”.` : "Scenes and routines you make in the Wake app show up here.") : null);
  }
  search.addEventListener("input", draw);
  draw();

  return [
    h("div", { class: "photo-title" }, h("h1", {}, "Scenes"), h("p", {}, "Tap a scene to set it. Build new ones in the Wake app.")),
    h("div", { class: "search", style: { marginBottom: "6px" } }, icon("search", 18), search),
    box,
    h("div", { class: "actions start" }, h("a", { class: "btn glassy", href: "#/settings/automations" }, icon("bolt", 16), "Routines")),
  ];
}
