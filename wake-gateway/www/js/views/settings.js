// Settings pages kept from earlier: updates and the lights check.

import { h, icon, field, busy, toast, setError, clear } from "../ui.js?v=4.3";
import { VERSION } from "../store.js?v=4.3";
import { loadAll, domainOf } from "../data.js?v=4.3";
import { loadEntities, domainOfId } from "../states.js?v=4.3";
import { entityRow } from "../rows.js?v=4.3";

export async function updatesPage(ctx) {
  const ents = await loadEntities(ctx.hub);
  const updates = ents.states.filter((st) => domainOfId(st.entity_id) === "update").sort((a, b) => (b.state === "on") - (a.state === "on"));
  const avail = updates.filter((u) => u.state === "on");
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "Updates"),
      h("p", { class: "muted" }, avail.length ? `${avail.length} available. Devices may restart while they update.` : "Everything is up to date."))),
    updates.length ? h("section", { class: "card" }, h("div", { class: "list" }, updates.map((st) =>
      entityRow(ctx.hub, { reg: ents.regOf.get(st.entity_id), st, label: st.attributes?.friendly_name })))) : null,
  ];
}

// Every light and switch Home Assistant has, and where it shows in Wake (or why not).
export async function checkPage(ctx) {
  const data = await loadAll(ctx.hub);
  const out = h("pre", { class: "report", tabindex: "0", "aria-label": "Light check results" });
  const lines = [];
  const ids = new Set([...data.states.map((s) => s.entity_id), ...data.reg.map((e) => e.entity_id)]);
  for (const id of [...ids].sort()) {
    if (!["light", "switch"].includes(domainOf(id))) continue;
    const e = data.regOf.get(id);
    const shown = data.controls.find((i) => i.id === id);
    let status;
    if (shown) status = `shown in ${shown.group}${shown.area ? ` · ${data.areaName(shown.area)}` : " · no room"}`;
    else if (e?.disabled_by) status = `NOT SHOWN: disabled in Home Assistant (${e.disabled_by})`;
    else if (e?.hidden_by) status = "NOT SHOWN: Visible is off (hidden)";
    else if (e?.entity_category) status = `NOT SHOWN: marked as ${e.entity_category} in Home Assistant`;
    else if (!data.stateOf.has(id)) status = "NOT SHOWN: not running in Home Assistant";
    else status = "NOT SHOWN: unknown reason";
    lines.push(`${id} — ${status}`);
  }
  out.textContent = [`Wake setup ${VERSION} · Home Assistant ${data.home.config.version || "?"}`,
    `Lights and switches: ${lines.length} found, ${lines.filter((l) => !l.includes("NOT SHOWN")).length} shown in Wake`, "", ...lines].join("\n");
  const copy = h("button", { class: "btn glassy", onclick: async () => {
    try { await navigator.clipboard.writeText(out.textContent); toast("Copied"); } catch (_) { toast("Select the text and copy it instead.", "error"); }
  } }, "Copy results");
  return [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "Something missing?"),
      h("p", { class: "muted" }, "Every light and switch Home Assistant has, and where it shows in Wake, or why it doesn't."))),
    h("div", { class: "actions start" }, copy),
    h("section", { class: "card", style: { marginTop: "12px" } }, out),
  ];
}
