// Settings › Screens: the wall screens around the home (Raspberry Pis showing Wake).
// Same controls as the Wake app's Screens: name, room, brightness, Light / Dark,
// Landscape / Portrait, update time, restart, check for updates, and what each screen reports
// about itself (versions, device, network, last seen), remove.

import { h, clear, icon, toast, select, sheet, field, busy, confirmSheet, empty } from "../ui.js?v=4.8.0";
import { head } from "./admin.js?v=4.8.0";
import { loadHome } from "../store.js?v=4.8.0";
import { listScreens, renameScreen, moveScreen, setScreenBrightness, setScreenAppearance, setScreenOrientation, setScreenUpdateTime, pressScreen, ensureExtras, removeScreen, APPEARANCES } from "../screens.js?v=4.8.0";

export async function wallScreens(ctx) {
  const { hub } = ctx;
  let [screens, home] = await Promise.all([listScreens(hub), loadHome(hub)]);
  // Screens set up with an older Wake get their newer settings now.
  await Promise.all(screens.map((s) => ensureExtras(hub, s).catch(() => {})));
  // A screen reset on the screen itself asked to be tidied away.
  const reset = screens.filter((s) => s.info.r);
  for (const s of reset) { await removeScreen(hub, s).catch(() => {}); toast(`${s.name} was reset on the screen, so it's removed here`); }
  if (reset.length) screens = screens.filter((s) => !s.info.r);
  const how = h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", {}, "Add a screen")),
    h("ol", { class: "steps" },
      h("li", {}, "Set up the Raspberry Pi with Wake Screen (see wake-screen in the Wake add-ons on GitHub)."),
      h("li", {}, "It shows a code. Scan it with the Wake app (Settings › Screens › Add a Screen) or your phone's camera."),
      h("li", {}, "Choose the room. The screen signs itself in.")));
  if (!screens.length) {
    return [head("Screens", "Wall screens around the home."), empty("grid", "No screens yet", "A screen is a Raspberry Pi with a touchscreen showing Wake."), how];
  }
  return [head("Screens", "Wall screens around the home. They change as soon as you do."), ...screens.map((s) => screenCard(ctx, s, home)), how];
}

function screenCard(ctx, s, home) {
  const { hub } = ctx;
  const room = select([["", "No room"], ...home.areas.map((a) => [a.area_id, a.name])], s.area || "");
  room.setAttribute("aria-label", `${s.name} room`);
  room.addEventListener("change", async () => {
    try { await moveScreen(hub, s, room.value || null); s.area = room.value || null; toast("Moved"); } catch (e) { toast(e.message, "error"); }
  });

  const bright = h("input", { type: "range", min: "5", max: "100", step: "1", value: String(s.brightness ?? 100), "aria-label": `${s.name} brightness` });
  const pct = h("span", { class: "muted", style: { minWidth: "44px", textAlign: "right" } }, `${s.brightness ?? 100}%`);
  let timer = null;
  bright.addEventListener("input", () => {
    pct.textContent = `${bright.value}%`;
    clearTimeout(timer);
    timer = setTimeout(() => setScreenBrightness(hub, s.tag, +bright.value).catch((e) => toast(e.message, "error")), 200);
  });

  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": `${s.name} appearance` }, APPEARANCES.map((look) => {
    const r = h("input", { type: "radio", name: `look-${s.tag}`, value: look, checked: s.appearance === look });
    r.addEventListener("change", () => setScreenAppearance(hub, s.tag, look).catch((e) => toast(e.message, "error")));
    return h("label", {}, r, h("span", {}, look));
  }));

  // Landscape / Portrait, and upside down for a screen mounted the other way up.
  const [base0, flipped0] = [s.orientation.replace(" flipped", ""), s.orientation.endsWith("flipped")];
  const flip = h("input", { type: "checkbox", class: "switch", role: "switch", "aria-label": `${s.name} upside down`, checked: flipped0 });
  const turn = h("div", { class: "seg", role: "radiogroup", "aria-label": `${s.name} orientation` }, ["Landscape", "Portrait"].map((way) => {
    const r = h("input", { type: "radio", name: `turn-${s.tag}`, value: way, checked: base0 === way });
    r.addEventListener("change", () => turnTo());
    return h("label", {}, r, h("span", {}, way));
  }));
  const turnTo = () => {
    const base = turn.querySelector("input:checked")?.value || "Landscape";
    const way = flip.checked ? `${base} flipped` : base;
    if (way === s.orientation) return;
    s.orientation = way;
    setScreenOrientation(hub, s.tag, way).then(() => toast(`${s.name} turns to ${base.toLowerCase()}${flip.checked ? ", upside down" : ""}`)).catch((e) => toast(e.message, "error"));
  };
  flip.addEventListener("change", turnTo);

  // What the screen says about itself, and when it last did (every 30 minutes while it's on).
  const i = s.info || {};
  const seen = i.t ? Math.floor(Date.now() / 1000) - i.t : null;
  const online = seen != null && seen < 40 * 60;
  const seenText = seen == null ? "Hasn't reported yet (update its Wake)" : online ? "Online" : `Last seen ${lastSeen(seen)}`;
  const facts = [
    ["Wake Screen software", i.v || "—"], ["Wake", i.w || "—"], ["Device", i.m || "—"], ["System", i.o || "—"],
    ["Display", i.d || "—"], ["Wi-Fi", i.s || "—"], ["IP address", i.ip || "—"],
  ];
  const when = h("input", { type: "time", value: s.updateTime, class: "ts-time", "aria-label": `${s.name} update time` });
  when.addEventListener("change", () => { if (/^\d\d:\d\d$/.test(when.value)) setScreenUpdateTime(hub, s.tag, when.value).then(() => toast("Update time saved")).catch((e) => toast(e.message, "error")); });
  const ask = (what, done) => () => pressScreen(hub, s.tag, what).then(() => toast(done)).catch((e) => toast(e.message, "error"));
  const status = h("span", { class: `ts-pill ${online ? "ok" : "off"}` }, h("i"), seenText);

  const title = h("h2", {}, s.name);
  const rename = h("button", { class: "btn ghost small", type: "button", onclick: () => {
    const sh = sheet("Rename screen");
    const input = h("input", { type: "text", value: s.name, maxlength: 40 });
    const save = h("button", { class: "btn primary", type: "submit" }, "Save");
    const form = h("form", { novalidate: true }, field("Name", input), h("div", { class: "actions" }, save));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      busy(save, true, "Saving…");
      try { await renameScreen(hub, s, name); s.name = name; clear(title, name); sh.close(); toast("Renamed"); }
      catch (err) { busy(save, false); toast(err.message, "error"); }
    });
    sh.body.append(form);
    input.focus();
  } }, "Rename");
  const remove = h("button", { class: "btn danger small", type: "button", onclick: async () => {
    if (!(await confirmSheet(`Remove ${s.name}?`, "The screen signs out and goes back to showing its setup code.", "Remove"))) return;
    try { await removeScreen(hub, s); toast(`${s.name} removed`); ctx.refresh(); } catch (e) { toast(e.message, "error"); }
  } }, "Remove");

  return h("section", { class: "card screen-card" },
    h("div", { class: "card-head" }, h("span", { class: "ri" }, icon("device", 16)), title, status, h("span", { class: "grow" }), rename),
    h("div", { class: "gr" }, h("span", { class: "lbl" }, "Room"), room),
    h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Brightness"), h("div", { class: "row-inline" }, bright, pct)),
    h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Appearance"), seg),
    h("div", { class: "gr stack" }, h("span", { class: "caps" }, "Orientation"), turn),
    h("div", { class: "gr" }, h("span", { class: "lbl" }, "Upside down", h("small", {}, "For a screen mounted the other way up")), flip),
    h("div", { class: "gr" }, h("span", { class: "lbl" }, "Install updates at", h("small", {}, "Every day, on the screen")), when),
    h("details", { class: "ts-details" }, h("summary", {}, "About this screen"),
      h("dl", { class: "ts-dl" }, facts.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))),
    h("div", { class: "actions" },
      h("button", { class: "btn ghost small", type: "button", onclick: ask("update", `${s.name} is checking for updates`) }, "Check for updates"),
      h("button", { class: "btn ghost small", type: "button", onclick: ask("restart", `${s.name} is restarting`) }, "Restart"),
      remove));
}

function lastSeen(secs) {
  if (secs < 3600) return `${Math.round(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)} h ago`;
  return `${Math.round(secs / 86400)} days ago`;
}
