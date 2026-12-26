// Rooms: room cubes on the photo. A room opens its kinds (Lights, Music…), and a kind opens its tiles.

import { h, icon, sheet, field, busy, toast, confirmSheet, select, empty } from "../ui.js?v=4.6.0";
import { loadAll, GROUPS, groupById, groupStatus, isOn, canToggle } from "../data.js?v=4.6.0";
import { cube, tile, circle, displayState, entityHref } from "../tiles.js?v=4.6.0";

export async function rooms(ctx) {
  const { hub } = ctx;
  const data = await loadAll(hub);
  const { areas, floors } = data.home;
  const roomCube = (a) => {
    const on = data.controls.filter((i) => i.area === a.area_id && canToggle(i) && isOn(i.st)).length;
    return cube({ href: `#/room/${a.area_id}`, iconName: "door", title: a.name, status: on ? `${on} on` : "All off" });
  };
  const loose = areas.filter((a) => !a.floor_id || !floors.some((f) => f.floor_id === a.floor_id));
  return [
    h("div", { class: "photo-title" }, h("h1", {}, "Rooms")),
    !areas.length ? empty("door", "No rooms yet", "Add your rooms so devices show up in the right place.", h("button", { class: "btn primary", onclick: () => roomSheet(ctx, data, null) }, "Add a room")) : null,
    floors.map((f) => {
      const list = areas.filter((a) => a.floor_id === f.floor_id);
      return list.length ? [h("span", { class: "caps section-label" }, f.name), h("div", { class: "grid cubes" }, list.map(roomCube))] : null;
    }),
    loose.length ? [floors.length ? h("span", { class: "caps section-label" }, "Other rooms") : null, h("div", { class: "grid cubes" }, loose.map(roomCube))] : null,
    h("div", { class: "actions start", style: { marginTop: "18px" } },
      h("button", { class: "btn glassy", onclick: () => roomSheet(ctx, data, null) }, icon("plus", 16), "Add room"),
      h("button", { class: "btn glassy", onclick: () => floorSheet(ctx, data) }, icon("layers", 16), "Add floor"),
      floors.length ? h("button", { class: "btn glassy", onclick: () => floorsSheet(ctx, data) }, "Floors") : null),
  ];
}

// One room: a cube per kind, sensors below, room settings in the ⋯ menu.
export async function room(ctx, param) {
  const { hub } = ctx;
  const [areaId, groupId] = (param || "").split("/");
  const data = await loadAll(hub);
  const area = data.home.areas.find((a) => a.area_id === areaId);
  if (!area) return empty("door", "Room not found", "It may have been deleted.");
  const items = data.controls.filter((i) => i.area === areaId);
  const floor = data.home.floors.find((f) => f.floor_id === area.floor_id);

  if (groupId) {
    const g = groupById(groupId);
    const list = items.filter((i) => i.group === groupId);
    return [
      h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("span", { class: "caps muted" }, area.name), h("h1", {}, g?.title || groupId))),
      h("div", { class: "grid" }, list.map((i) => tile(hub, i))),
    ];
  }

  const kinds = GROUPS.map((g) => ({ g, list: items.filter((i) => i.group === g.id) })).filter((x) => x.list.length);
  const sensors = data.sensors.filter((i) => i.area === areaId);
  return [
    h("div", { class: "detail-head" },
      h("div", { class: "grow" }, floor ? h("span", { class: "caps muted" }, floor.name) : null, h("h1", {}, area.name)),
      h("button", { class: "gcircle sm", "aria-label": "Room options", onclick: () => roomSheet(ctx, data, area) }, icon("more", 20))),
    kinds.length ? h("div", { class: "grid cubes" }, kinds.map(({ g, list }) => {
      const [status, active] = groupStatus(g.id, list);
      return cube({ href: `#/room/${areaId}/${g.id}`, iconName: g.icon, title: g.title, status, active, color: g.color });
    })) : empty("door", "Nothing in this room yet", "Choose a room for devices on the Devices page.", h("a", { class: "btn primary", href: "#/devices/noroom" }, "Sort devices")),
    sensors.length ? [
      h("span", { class: "caps section-label" }, "Sensors"),
      h("div", { class: "card" }, h("div", { class: "list" }, sensors.map((i) => h("a", { class: "row", href: entityHref(i.id) },
        circle(i, 40), h("span", { class: "row-main" }, h("span", { class: "row-title" }, i.name), h("span", { class: "row-sub" }, displayState(i))), icon("chevron", 18))))),
    ] : null,
  ];
}

function roomSheet(ctx, data, area) {
  const { hub } = ctx;
  const s = sheet(area ? area.name : "Add a room");
  const name = h("input", { type: "text", value: area?.name || "", placeholder: "e.g. Office" });
  const floor = select([["", "No floor"], ...data.home.floors.map((f) => [f.floor_id, f.name])], area?.floor_id);
  const fName = field("Room name", name);
  const save = h("button", { class: "btn primary", type: "submit" }, area ? "Save" : "Add room");
  const count = area ? data.controls.filter((i) => i.area === area.area_id).length : 0;
  const form = h("form", { novalidate: true }, fName,
    data.home.floors.length ? field("Floor", floor) : null,
    h("div", { class: "actions" },
      area ? h("button", { class: "btn danger ghost", type: "button", onclick: async () => {
        const ok = await confirmSheet(`Delete ${area.name}?`,
          count ? `${count} ${count === 1 ? "device" : "devices"} in this room will move to “Not in a room”. They stay connected.` : "This room has no devices.", "Delete room");
        if (!ok) return;
        try { await hub.ws("config/area_registry/delete", { area_id: area.area_id }); s.close(); toast("Room deleted"); if (location.hash.startsWith("#/room/")) location.hash = "#/rooms"; else ctx.refresh(); }
        catch (e) { toast(e.message, "error"); }
      } }, icon("trash", 18), "Delete") : null,
      save));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = name.value.trim();
    if (!v) { fName.querySelector(".field-error").textContent = "Enter a room name"; return name.focus(); }
    busy(save, true, "Saving…");
    try {
      const d = { name: v, floor_id: floor.value || null };
      if (area) await hub.ws("config/area_registry/update", { area_id: area.area_id, ...d });
      else await hub.ws("config/area_registry/create", d);
      s.close(); toast(area ? "Room saved" : `${v} added`); ctx.refresh();
    } catch (err) {
      busy(save, false);
      fName.querySelector(".field-error").textContent = /in use|exists/i.test(err.message) ? "You already have a room with that name" : err.message;
    }
  });
  s.body.append(form);
  name.focus();
}

function floorSheet(ctx, data) {
  const s = sheet("Add a floor");
  const name = h("input", { type: "text", placeholder: "e.g. Upstairs" });
  const level = h("input", { type: "number", inputmode: "numeric", value: String(data.home.floors.length) });
  const fName = field("Floor name", name);
  const save = h("button", { class: "btn primary", type: "submit" }, "Add floor");
  const form = h("form", { novalidate: true }, fName, field("Level", level, "0 is the ground floor, 1 is one up, -1 is the basement."), h("div", { class: "actions" }, save));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { fName.querySelector(".field-error").textContent = "Enter a floor name"; return name.focus(); }
    busy(save, true, "Saving…");
    try {
      await ctx.hub.ws("config/floor_registry/create", { name: name.value.trim(), level: level.value === "" ? null : Number(level.value) });
      s.close(); toast("Floor added"); ctx.refresh();
    } catch (err) { busy(save, false); toast(err.message, "error"); }
  });
  s.body.append(form);
  name.focus();
}

function floorsSheet(ctx, data) {
  const s = sheet("Floors");
  s.body.append(h("div", { class: "list" }, data.home.floors.map((f) => h("div", { class: "row" },
    h("span", { class: "row-main" }, h("span", { class: "row-title" }, f.name), h("span", { class: "row-sub" }, `Level ${f.level ?? "—"}`)),
    h("button", { class: "icon-btn", "aria-label": `Delete ${f.name}`, onclick: async () => {
      if (!(await confirmSheet(`Delete ${f.name}?`, "Its rooms stay; they just won't be grouped under a floor.", "Delete floor"))) return;
      try { await ctx.hub.ws("config/floor_registry/delete", { floor_id: f.floor_id }); s.close(); toast("Floor deleted"); ctx.refresh(); }
      catch (e) { toast(e.message, "error"); }
    } }, icon("trash", 18))))));
}

// Settings → Rooms and floors: a plain list to rename, move between floors and delete.
export async function areasAdmin(ctx) {
  const data = await loadAll(ctx.hub);
  const { areas, floors } = data.home;
  const count = (id) => data.items.filter((i) => i.area === id).length;
  const floorName = (id) => floors.find((f) => f.floor_id === id)?.name;
  return [
    h("header", { class: "admin-head" },
      h("div", { class: "grow" }, h("h1", {}, "Rooms and floors"), h("p", { class: "muted" }, "Rooms decide where devices show up in the Wake app. Floors group rooms.")),
      h("div", { class: "head-actions" },
        h("button", { class: "btn ghost", onclick: () => floorSheet(ctx, data) }, icon("layers", 16), "Add floor"),
        floors.length ? h("button", { class: "btn ghost", onclick: () => floorsSheet(ctx, data) }, "Edit floors") : null,
        h("button", { class: "btn primary", onclick: () => roomSheet(ctx, data, null) }, icon("plus", 16), "Add room"))),
    areas.length ? h("section", { class: "card" }, h("div", { class: "list" }, areas.map((a) => h("div", { class: "row" },
      h("span", { class: "kind-ic" }, icon("door", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, a.name),
        h("span", { class: "row-sub" }, [floorName(a.floor_id) || "No floor", `${count(a.area_id)} ${count(a.area_id) === 1 ? "device" : "devices"}`].join(" · "))),
      h("a", { class: "btn small ghost", href: `#/room/${a.area_id}` }, "Open"),
      h("button", { class: "icon-btn", "aria-label": `Edit ${a.name}`, onclick: () => roomSheet(ctx, data, a) }, icon("edit", 18)))))) :
      empty("door", "No rooms yet", "Add your rooms so devices show up in the right place."),
  ];
}
