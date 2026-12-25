// Set up a wall screen: what a phone opens after scanning the code on the screen.
// Makes the screen its own Wake account (not an admin, and only usable at home), then hands
// its sign-in to the screen through the hub, locked with the key from the code.

import { h, clear, icon, busy, toast, select, empty, field } from "../ui.js?v=4.5.0";
import { loadHome } from "../store.js?v=4.5.0";
import { validKey, pairId, seal } from "../screen.js?v=4.5.0";

const ADMIN_GROUP = "system-admin";
const USER_GROUP = "system-users";

const randomText = (n) => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => abc[x % abc.length]).join("");
};
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 20) || "screen";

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
    h("p", {}, "This screen gets its own sign-in. It can switch lights and run scenes, but it can't change settings or be used away from home."));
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
  const fName = field("Name", nameIn, "How it's listed in People and sign-ins.");
  const form = h("form", { class: "card", novalidate: true }, fRoom, fName, go);
  const box = h("div", {}, form);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = nameIn.value.trim() || "Wall screen";
    busy(go, true, "Setting up…");
    let user = null;
    try {
      const id = await pairId(key);
      const username = `screen_${slug(name)}_${randomText(4).toLowerCase()}`;
      const password = randomText(32);
      user = (await hub.ws("config/auth/create", { name, group_ids: [USER_GROUP], local_only: true })).user;
      await hub.ws("config/auth_provider/homeassistant/create", { user_id: user.id, username, password });
      await hub.pairPut(id, await seal(key, { u: username, p: password, room: roomSel.value || null, name }));
      clear(box, h("div", { class: "card center-card" },
        h("div", { class: "done-badge", style: { margin: "0 auto 10px" } }, icon("check", 28)),
        h("h2", { style: { justifyContent: "center" } }, "All set"),
        h("p", { class: "muted" }, `${name} signs in by itself in a few seconds.`),
        h("p", { class: "hint" }, "If it's still showing the code after a minute, scan the new code it shows. To remove the screen later, delete its account in Settings › People."),
        h("div", { class: "actions center" }, h("a", { class: "btn", href: "#/home" }, "Done"))));
    } catch (err) {
      if (user) await hub.ws("config/auth/delete", { user_id: user.id }).catch(() => {});
      busy(go, false);
      toast(err.message || "Couldn't set up the screen", "error");
    }
  });
  return [title, box];
}
