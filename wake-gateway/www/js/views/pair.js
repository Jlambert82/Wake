// Set up a wall screen: what a phone opens after scanning the code on the screen.
// Makes the screen (its sign-in and its brightness and appearance controls, see screens.js),
// then hands the sign-in to the screen through the hub, locked with the key from the code.

import { h, clear, icon, busy, toast, select, empty, field } from "../ui.js?v=4.6.4";
import { loadHome } from "../store.js?v=4.6.4";
import { validKey, pairId, seal } from "../screen.js?v=4.6.4";
import { createScreen, removeScreen } from "../screens.js?v=4.6.4";

const ADMIN_GROUP = "system-admin";

export async function pairPage(ctx, key) {
  const { hub } = ctx;
  if (!validKey(key)) {
    return empty("alert", "This code isn't complete", "Scan the code on the screen again, holding your phone steady until it opens.");
  }
  if (!window.crypto?.subtle) {
    return empty("alert", "Open this page with https", "Screen setup only works over a secure connection. Scan the code again; the address should start with https://.");
  }
  const [me, home] = await Promise.all([hub.ws("auth/current_user").catch(() => null), loadHome(hub)]);
  const isAdmin = me ? me.is_admin || (me.group_ids || []).includes(ADMIN_GROUP) || me.is_owner : true;
  const title = h("div", { class: "photo-title" }, h("h1", {}, "Set up a screen"),
    h("p", {}, "The screen signs itself in. It can switch lights and run scenes, but it can't change settings or be used away from home. You can change its brightness and look from the Wake app."));
  if (!isAdmin) {
    return [title, h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, "Only the home's owner or an admin can set up a screen. Ask them to scan the code."))];
  }

  const rooms = home.areas;
  const roomSel = select([["", "No room"], ...rooms.map((a) => [a.area_id, a.name])], "");
  roomSel.setAttribute("aria-label", "Room");
  const nameIn = h("input", { type: "text", value: "Wall screen", maxlength: 40, autocapitalize: "words" });
  let typed = false;
  nameIn.addEventListener("input", () => { typed = true; });
  roomSel.addEventListener("change", () => {
    if (typed) return;
    const room = rooms.find((a) => a.area_id === roomSel.value)?.name;
    nameIn.value = room ? `${room} screen` : "Wall screen";
  });
  const go = h("button", { class: "btn primary wide", type: "submit" }, "Set up screen");
  const fRoom = field("Which room is it in?", roomSel, "Its devices show first on the screen.");
  const fName = field("Name", nameIn, "How it's listed under Screens in Settings.");
  const form = h("form", { class: "card", novalidate: true }, fRoom, fName, go);
  const box = h("div", {}, form);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = nameIn.value.trim() || "Wall screen";
    busy(go, true, "Setting up…");
    let made = null;
    try {
      const id = await pairId(key);
      made = await createScreen(hub, { name, room: roomSel.value || null });
      await hub.pairPut(id, await seal(key, made));
      // Signed in on this phone only to set up the screen: sign out again.
      let signedOut = false;
      try {
        if (sessionStorage.getItem("wakeSignedInForScreen")) { sessionStorage.removeItem("wakeSignedInForScreen"); await hub.logout(); signedOut = true; }
      } catch (_) { /* keep going */ }
      clear(box, h("div", { class: "card center-card" },
        h("div", { class: "done-badge", style: { margin: "0 auto 10px" } }, icon("check", 28)),
        h("h2", { style: { justifyContent: "center" } }, "All set"),
        h("p", { class: "muted" }, `${name} signs in by itself in a few seconds.`),
        h("p", { class: "hint" }, "If it's still showing the code after a minute, scan the new code it shows. Change or remove it any time in Settings › Screens."),
        signedOut ? h("p", { class: "hint" }, "You're signed out of Wake on this phone again.") : null,
        signedOut ? null : h("div", { class: "actions center" }, h("a", { class: "btn", href: "#/home" }, "Done"))));
    } catch (err) {
      if (made) await removeScreen(hub, made).catch(() => {});
      busy(go, false);
      toast(err.message || "Couldn't set up the screen", "error");
    }
  });
  return [title, box];
}
