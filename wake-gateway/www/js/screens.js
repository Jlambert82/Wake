// Wall screens, kept in Home Assistant so the Wake app, this site and routines can all see and
// change them.
//
// Each screen has a short tag (like "kitchen_k3f9") and two helpers named after it, in the
// screen's room:
//   input_number.wake_screen_<tag>_brightness   5–100 %
//   input_select.wake_screen_<tag>_appearance   Auto / Light / Dark
//   input_select.wake_screen_<tag>_orientation  Landscape / Portrait / … flipped
//   input_text.wake_screen_<tag>_info           what the screen reports about itself (JSON, short)
//   input_datetime.wake_screen_<tag>_update_time when it installs updates (time of day)
//   input_button.wake_screen_<tag>_restart / _update   pressed from the app; the screen does it
//     (older screens get the newer ones the first time an owner opens Settings › Screens,
//     because a screen's own sign-in can't make helpers)
// The screen follows them as they change, and its own menu changes them too.
// The screen signs in with its own Home Assistant user, "Wake screen <tag>". Wake never shows
// that user as a person: to people it's simply the screen.

export const SCREEN_USER = "Wake screen ";
export const isScreenUser = (u) => (u?.name || "").startsWith(SCREEN_USER);
export const APPEARANCES = ["Auto", "Light", "Dark"];
export const ORIENTATIONS = ["Landscape", "Portrait", "Landscape flipped", "Portrait flipped"];
const NUM = /^input_number\.wake_screen_([a-z0-9_]+)_brightness$/;

export const brightnessId = (tag) => `input_number.wake_screen_${tag}_brightness`;
export const appearanceId = (tag) => `input_select.wake_screen_${tag}_appearance`;
export const orientationId = (tag) => `input_select.wake_screen_${tag}_orientation`;
export const infoId = (tag) => `input_text.wake_screen_${tag}_info`;
export const updateTimeId = (tag) => `input_datetime.wake_screen_${tag}_update_time`;
export const restartId = (tag) => `input_button.wake_screen_${tag}_restart`;
export const updateId = (tag) => `input_button.wake_screen_${tag}_update`;
export const DEFAULT_UPDATE_TIME = "03:00";
// Each extra helper: [entity id for a tag, how to make it, its name after the screen's]
const EXTRAS = [
  [orientationId, (hub, tag, s) => hub.ws("input_select/create", { name: `wake screen ${tag} orientation`, options: ORIENTATIONS, icon: "mdi:screen-rotation", initial: s?.orientation || "Landscape" }), "orientation"],
  [infoId, (hub, tag) => hub.ws("input_text/create", { name: `wake screen ${tag} info`, max: 255, mode: "text", icon: "mdi:information-outline" }), "details"],
  [updateTimeId, (hub, tag) => hub.ws("input_datetime/create", { name: `wake screen ${tag} update time`, has_date: false, has_time: true, icon: "mdi:update", initial: `${DEFAULT_UPDATE_TIME}:00` }), "update time"],
  [restartId, (hub, tag) => hub.ws("input_button/create", { name: `wake screen ${tag} restart`, icon: "mdi:restart" }), "restart"],
  [updateId, (hub, tag) => hub.ws("input_button/create", { name: `wake screen ${tag} update`, icon: "mdi:update" }), "check for updates"],
];
const domainOf = (id) => id.split(".")[0];
const objOf = (id) => id.split(".")[1];


const randomText = (n, abc = "abcdefghijkmnopqrstuvwxyz23456789") =>
  Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => abc[x % abc.length]).join("");
export const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 20) || "screen";

// Make a screen: its sign-in and its two helpers. Needs an owner or admin.
// Returns what the screen needs to sign in (handed over locked, see screen.js).
export async function createScreen(hub, { name, room, orientation = "Landscape" }) {
  const tag = `${slug(name.replace(/\bscreen\b/i, "")) || "screen"}_${randomText(4)}`;
  const username = `screen_${tag}`;
  const password = randomText(32, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789");
  const made = [];
  try {
    const user = (await hub.ws("config/auth/create", { name: `${SCREEN_USER}${tag}`, group_ids: ["system-users"], local_only: true })).user;
    made.push(() => hub.ws("config/auth/delete", { user_id: user.id }));
    await hub.ws("config/auth_provider/homeassistant/create", { user_id: user.id, username, password });
    await hub.ws("input_number/create", { name: `wake screen ${tag} brightness`, min: 5, max: 100, step: 1, mode: "slider", unit_of_measurement: "%", icon: "mdi:brightness-6", initial: 100 });
    made.push(() => hub.ws("input_number/delete", { input_number_id: `wake_screen_${tag}_brightness` }));
    await hub.ws("input_select/create", { name: `wake screen ${tag} appearance`, options: APPEARANCES, icon: "mdi:theme-light-dark", initial: "Auto" });
    made.push(() => hub.ws("input_select/delete", { input_select_id: `wake_screen_${tag}_appearance` }));
    for (const [idOf, make] of EXTRAS) {
      await make(hub, tag, { orientation: ORIENTATIONS.includes(orientation) ? orientation : "Landscape" });
      const id = idOf(tag);
      made.push(() => hub.ws(`${domainOf(id)}/delete`, { [`${domainOf(id)}_id`]: objOf(id) }));
    }
    await nameAndPlace(hub, tag, name, room);
    return { tag, u: username, p: password, name, room: room || null };
  } catch (e) {
    for (const undo of made.reverse()) await undo().catch(() => {});
    throw e;
  }
}

// Names them after the screen and puts them in its room. They're hidden from device lists
// (Wake shows them under Settings › Screens instead), but routines can still use them.
async function nameAndPlace(hub, tag, name, room) {
  await hub.ws("config/entity_registry/update", { entity_id: brightnessId(tag), name: `${name} brightness`, area_id: room || null, hidden_by: "user" });
  await hub.ws("config/entity_registry/update", { entity_id: appearanceId(tag), name: `${name} appearance`, area_id: room || null, hidden_by: "user" });
  for (const [idOf, , label] of EXTRAS) {
    await hub.ws("config/entity_registry/update", { entity_id: idOf(tag), name: `${name} ${label}`, area_id: room || null, hidden_by: "user" }).catch(() => {});
  }
}

// Screens set up with an older Wake are missing some helpers: an owner's Wake adds them.
export async function ensureExtras(hub, s) {
  for (const [idOf, make, label] of EXTRAS) {
    if (s.has[idOf(s.tag)]) continue;
    await make(hub, s.tag, s);
    await hub.ws("config/entity_registry/update", { entity_id: idOf(s.tag), name: `${s.name} ${label}`, area_id: s.area || null, hidden_by: "user" }).catch(() => {});
    s.has[idOf(s.tag)] = true;
  }
}

// What a screen says about itself (see reportInfo in screen.js).
export function parseInfo(state) {
  try { const v = JSON.parse(state || "{}"); return v && typeof v === "object" ? v : {}; } catch (_) { return {}; }
}

// Every screen, from Home Assistant's entity list and states.
export async function listScreens(hub) {
  const [reg, states] = await Promise.all([hub.ws("config/entity_registry/list"), hub.ws("get_states")]);
  const stateOf = (id) => states.find((s) => s.entity_id === id);
  return reg.filter((e) => NUM.test(e.entity_id)).map((e) => {
    const tag = e.entity_id.match(NUM)[1];
    const bright = stateOf(e.entity_id);
    const look = stateOf(appearanceId(tag));
    const turn = stateOf(orientationId(tag));
    const when = stateOf(updateTimeId(tag));
    const has = Object.fromEntries(EXTRAS.map(([idOf]) => [idOf(tag), !!stateOf(idOf(tag))]));
    const label = e.name || bright?.attributes?.friendly_name || "Wall screen";
    return {
      tag,
      name: label.replace(/\s*brightness$/i, "") || "Wall screen",
      area: e.area_id || null,
      brightness: bright && !isNaN(+bright.state) ? +bright.state : null,
      appearance: look?.state && APPEARANCES.includes(look.state) ? look.state : "Auto",
      orientation: turn?.state && ORIENTATIONS.includes(turn.state) ? turn.state : "Landscape",
      has,
      info: parseInfo(stateOf(infoId(tag))?.state),
      updateTime: when?.state && /^\d\d:\d\d/.test(when.state) ? when.state.slice(0, 5) : DEFAULT_UPDATE_TIME,
      online: bright?.state !== "unavailable",
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export const renameScreen = (hub, s, name) => nameAndPlace(hub, s.tag, name, s.area);
export const moveScreen = (hub, s, room) => nameAndPlace(hub, s.tag, s.name, room);
export const setScreenBrightness = (hub, tag, value) => hub.callService("input_number", "set_value", { entity_id: brightnessId(tag), value: Math.round(value) });
export const setScreenAppearance = (hub, tag, look) => hub.callService("input_select", "select_option", { entity_id: appearanceId(tag), option: look });
export const setScreenOrientation = (hub, tag, way) => hub.callService("input_select", "select_option", { entity_id: orientationId(tag), option: way });
export const setScreenUpdateTime = (hub, tag, hhmm) => hub.callService("input_datetime", "set_datetime", { entity_id: updateTimeId(tag), time: `${hhmm}:00` });
export const setScreenInfo = (hub, tag, info) => hub.callService("input_text", "set_value", { entity_id: infoId(tag), value: JSON.stringify(info).slice(0, 255) });
export const pressScreen = (hub, tag, what) => hub.callService("input_button", "press", { entity_id: what === "restart" ? restartId(tag) : updateId(tag) });

// Remove a screen: its sign-in (so it's signed out) and its helpers.
export async function removeScreen(hub, s) {
  const users = await hub.ws("config/auth/list").catch(() => []);
  const user = users.find((u) => u.name === `${SCREEN_USER}${s.tag}`);
  if (user) await hub.ws("config/auth/delete", { user_id: user.id });
  await hub.ws("input_number/delete", { input_number_id: `wake_screen_${s.tag}_brightness` }).catch(() => {});
  await hub.ws("input_select/delete", { input_select_id: `wake_screen_${s.tag}_appearance` }).catch(() => {});
  for (const [idOf] of EXTRAS) {
    const id = idOf(s.tag);
    await hub.ws(`${domainOf(id)}/delete`, { [`${domainOf(id)}_id`]: objOf(id) }).catch(() => {});
  }
}
