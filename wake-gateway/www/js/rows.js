// Wake setup — one entity as a row: icon, name, live state, its control, and show/hide.

import { h, clear, icon, toast, busy, confirmSheet } from "./ui.js?v=4.6.4";
import { formatState, quickControl, entityName } from "./states.js?v=4.6.4";
import { automaticGroup, domainOf, setVisible, isOn } from "./data.js?v=4.6.4";
import { circle, displayState, entityHref } from "./tiles.js?v=4.6.4";

export function entityRow(hub, { reg, st, deviceName, onChange, label, showVisible = false }) {
  const id = reg?.entity_id || st?.entity_id;
  const name = label || entityName(reg, st, deviceName);
  const item = { id, domain: domainOf(id), st, reg, name, device: null };
  item.group = automaticGroup(item);
  const icHolder = h("span", {}, circle(item, 40));
  const stateEl = h("span", { class: "ent-state" }, stateText());
  const ctrl = h("div", { class: "ent-ctrl" });
  const row = h("div", { class: `ent ${reg?.hidden_by ? "is-hidden" : ""}` });

  function stateText() {
    const base = ["light", "switch", "fan", "media_player", "climate", "camera"].includes(item.domain) ? displayState(item) : formatState(item.st);
    return reg?.disabled_by ? `${base} · turned off in Home Assistant` : reg?.hidden_by ? `${base} · hidden` : base;
  }
  async function refresh() {
    try {
      const states = await hub.ws("get_states");
      item.st = states.find((x) => x.entity_id === id) || item.st;
      stateEl.textContent = stateText();
      clear(icHolder, circle(item, 40));
      drawCtrl();
      if (onChange) onChange(item.st);
    } catch (_) { /* keep last */ }
  }
  const run = async ([domain, service, data]) => {
    try { await hub.callService(domain, service, data); } catch (e) { toast(e.message, "error"); }
    setTimeout(refresh, 700);
  };

  function drawCtrl() {
    const parts = [];
    const qc = reg?.disabled_by ? null : quickControl(item.st);
    if (qc?.type === "toggle") {
      const sw = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": `${name} on or off` });
      sw.checked = qc.on;
      sw.addEventListener("change", () => run(qc.call(sw.checked)));
      parts.push(sw);
    } else if (qc) {
      const b = h("button", { class: "btn small" }, qc.label);
      b.addEventListener("click", async () => {
        if (qc.confirm && !(await confirmSheet(`${qc.label} ${name}?`, qc.label === "Install" ? "The device may restart while it updates." : "Make sure that's what you want.", qc.label, { danger: false }))) return;
        busy(b, true);
        await run(qc.call());
      });
      parts.push(b);
    }
    if (showVisible && reg) {
      const hidden = !!reg.hidden_by;
      parts.push(h("button", { class: `icon-btn ${hidden ? "" : ""}`, "aria-label": hidden ? `Show ${name} in Wake` : `Hide ${name} from Wake`, title: hidden ? "Hidden. Tap to show" : "Visible. Tap to hide",
        onclick: async () => {
          try {
            await setVisible(hub, id, hidden);
            reg.hidden_by = hidden ? null : "user";
            row.classList.toggle("is-hidden", !!reg.hidden_by);
            stateEl.textContent = stateText();
            drawCtrl();
            toast(hidden ? `${name} is visible` : `${name} is hidden`);
          } catch (e) { toast(e.message, "error"); }
        } }, icon(hidden ? "eyeoff" : "eye", 18)));
    }
    parts.push(h("a", { class: "icon-btn", href: entityHref(id), "aria-label": `Settings for ${name}` }, icon("chevron", 18)));
    clear(ctrl, parts);
  }
  drawCtrl();

  return clear(row,
    icHolder,
    h("a", { class: "ent-main", href: entityHref(id), style: { textDecoration: "none" } },
      h("span", { class: "ent-name" }, name), stateEl),
    ctrl);
}

export { isOn };
