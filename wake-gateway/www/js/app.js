// Wake setup — app shell, routing and start-up.

import { Hub } from "./ha.js?v=4.8.0";
import { DemoHub } from "./demo.js?v=4.8.0";
import { h, clear, icon, spinner, field, setError, sheet, statusView } from "./ui.js?v=4.8.0";
import { logo } from "./brand.js?v=4.8.0";
import { welcome } from "./views/welcome.js?v=4.8.0";
import { login } from "./views/login.js?v=4.8.0";
import { home, activity } from "./views/home.js?v=4.8.0";
import { addDevice } from "./views/add.js?v=4.8.0";
import { devices, devicesGroup, hardware } from "./views/devices.js?v=4.8.0";
import { rooms, room, areasAdmin } from "./views/rooms.js?v=4.8.0";
import { people } from "./views/people.js?v=4.8.0";
import { integrations, integrationPage } from "./views/integrations.js?v=4.8.0";
import { devicePage } from "./views/device.js?v=4.8.0";
import { entityPage } from "./views/entity.js?v=4.8.0";
import { scenes } from "./views/scenes.js?v=4.8.0";
import { checkPage } from "./views/settings.js?v=4.8.0";
import { searchResults } from "./views/search.js?v=4.8.0";
import { updatesPage } from "./views/updates.js?v=4.8.0";
import { sections, landing } from "./views/admin.js?v=4.8.0";
import { security } from "./views/security.js?v=4.8.0";
import { routineEditor } from "./views/routine.js?v=4.8.0";
import { backdrop } from "./art.js?v=4.8.0";
import { isScreen, pairScreen, offlineWatch, applyDim, setupFullscreen, followScreenControls, hideLinkAddresses, checkTouchIfNeeded, screenDuties } from "./screen.js?v=4.8.0";
import { thisScreen } from "./views/thisscreen.js?v=4.8.0";
import { applyTheme } from "./appearance.js?v=4.8.0";
import { pairPage } from "./views/pair.js?v=4.8.0";
import { wallScreens } from "./views/wallscreens.js?v=4.8.0";
import { startLive, clearWatchers } from "./tiles.js?v=4.8.0";

const root = document.getElementById("app");
const params = new URLSearchParams(location.search);
const HUB_KEY = "wakeHubUrl";

// The Wake app: [route, label, icon, page]
const TABS = [
  ["home", "Home", "tabhome", home],
  ["rooms", "Rooms", "grid", rooms],
  ["devices", "Devices", "tabplug", devices],
  ["scenes", "Scenes", "tabscenes", scenes],
];
// App sub pages: route → [title, page(ctx, param), tab, where Back goes]
const APP_SUB = {
  room: ["Room", room, "rooms", () => "#/rooms"],
  devices: ["Devices", devicesGroup, "devices", () => "#/devices"],
  activity: ["Activity", activity, "home", () => "#/home"],
  entity: ["Controls", (c, p) => entityPage(c, p, "app"), "devices", () => "#/devices"],
  pair: ["Set up a screen", pairPage, "home", () => "#/home"],
  screen: ["This screen", thisScreen, "home", () => "#/home"],
};
const SCREEN = isScreen();
if (SCREEN) document.body.classList.add("screen");
applyTheme();
// The Settings area: every section, plus pages reached from inside them.
const SECTIONS = sections({
  people, areas: areasAdmin, add: addDevice, integrations, hardware, updates: updatesPage,
  hidden: (c) => devicesGroup(c, "hidden"), security, screens: wallScreens,
});
const SETTINGS_SUB = {
  entity: ["Entity", (c, p) => entityPage(c, p, "settings"), "entities"],
  device: ["Device", devicePage, "devices"],
  integration: ["Integration", integrationPage, "integrations"],
  check: ["Something missing?", checkPage, "system"],
  routine: ["Routine", routineEditor, "automations"],
};
// Older links → their place in Settings
const ALIASES = { integrations: "settings/integrations", integration: "settings/integration", hardware: "settings/devices",
  device: "settings/device", people: "settings/people", add: "settings/add", services: "settings/integrations" };

function storage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (_) { return null; }
  return null;
}

// Is this page being served by a hub (through the Wake Gateway, or from Home Assistant's
// www folder)? Then Wake only ever talks to this same address.
// Is this page being served by the hub (through the Wake Gateway, or from Home Assistant's
// www folder)? Then Wake only ever talks to this same address, and never asks for one.
// Also reports a problem on the hub (problem: "proxy" | "offline") so it can be explained.
let hubProblem = null;
async function servedByHub() {
  if (!/^https?:$/.test(location.protocol)) return false;
  const fromHa = location.pathname.includes("/local/");
  let fromGateway = false;
  try {
    const page = await fetch(location.pathname.replace(/[^/]*$/, "") + "index.html", { method: "HEAD", cache: "no-store" });
    fromGateway = page.headers.has("content-security-policy");
  } catch (_) { /* not reachable */ }
  let status = 0;
  try {
    status = (await fetch("/api/", { credentials: "omit", cache: "no-store" })).status;
  } catch (_) { /* hub not answering */ }
  const answers = status === 401 || status === 403 || status === 429 || (status >= 200 && status < 300);
  if (answers) return true;
  if (!fromHa && !fromGateway) return false;
  // On the hub, but Home Assistant didn't answer normally.
  hubProblem = status === 400 ? "proxy" : "offline";
  return true;
}

function hubProblemScreen(kind) {
  const retry = h("button", { class: "btn primary big", onclick: () => location.reload() }, "Try again");
  const body = kind === "proxy"
    ? [h("h1", {}, "The hub is turning Wake away"),
      h("p", { class: "lead" }, "Home Assistant isn't set to trust the Wake Gateway, so it refuses everything Wake asks for."),
      h("ol", { class: "steps" },
        h("li", {}, "Open Home Assistant at http://homeassistant.local:8123 (or the hub's IP with :8123)."),
        h("li", {}, "Go to Settings → System → Network, then HTTP server."),
        h("li", {}, "Under Reverse proxy, turn on Trust X-Forwarded-For and add 172.30.32.0/23 to Trusted proxies."),
        h("li", {}, "Save, wait for Home Assistant to restart, and confirm the new settings when it asks."),
        h("li", {}, "Come back here and select Try again."))]
    : null;
  if (body) {
    clear(root, h("div", { class: "onboard" }, h("div", { class: "onboard-card" },
      h("img", { src: "img/wake.svg", alt: "", width: 56, style: { display: "block", margin: "0 auto 12px" } }),
      ...body, h("div", { class: "actions" }, retry))));
    return;
  }
  // Home Assistant isn't answering (or the hub can't be reached at all): the calm status view,
  // and Wake opens by itself as soon as it answers.
  const offline = navigator.onLine === false;
  const view = statusView(offline
    ? { title: "No Wi-Fi", text: "This device isn't connected to a network. Wake opens by itself when it's back." }
    : { title: "The hub is starting up", text: "This can take a few minutes after a restart or an update. Wake opens by itself." });
  clear(root, view);
  const again = async () => {
    try {
      const res = await fetch("api/", { cache: "no-store" });
      if (res.status === 401 || res.ok) return location.reload();
    } catch (_) { /* still away */ }
    view.set(navigator.onLine === false ? { title: "No Wi-Fi", text: "This device isn't connected to a network. Wake opens by itself when it's back." }
      : { title: "The hub is starting up", text: "This can take a few minutes after a restart or an update. Wake opens by itself." });
    setTimeout(again, 4000);
  };
  setTimeout(again, 4000);
}

async function pickHub() {
  const demoMeta = document.querySelector('meta[name="wake-demo"]')?.content;
  const demo = params.get("demo") ?? (demoMeta || null);
  if (demo !== null) return new DemoHub({ fresh: demo === "fresh", signedOut: demo === "signedout" });
  if (await servedByHub()) return new Hub(location.origin);
  // A link with ?hub= never connects on its own: someone could send a link that points
  // Wake at their own server to collect passwords. It only fills in the box below.
  if (params.get("hub")) return null;
  const stored = storage(HUB_KEY);
  if (stored) return new Hub(stored);
  return null;
}

function connectScreen() {
  const fromLink = params.get("hub");
  const url = h("input", { type: "url", placeholder: "https://wake.local", autocapitalize: "none", spellcheck: "false", value: fromLink || "" });
  const f = field("Hub address", url, "The address of your Wake hub on this network.");
  const form = h("form", { novalidate: true }, f, h("div", { class: "actions" }, h("button", { class: "btn primary big", type: "submit" }, "Connect")));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = url.value.trim().replace(/\/$/, "");
    if (!/^https?:\/\/[^\s/?#]+(:\d+)?$/.test(v)) { setError(f, "Enter just the address, starting with https://"); return url.focus(); }
    storage(HUB_KEY, v);
    if (fromLink) { history.replaceState(null, "", location.pathname + location.hash); params.delete("hub"); }
    start();
  });
  clear(root, h("div", { class: "onboard" }, backdrop(), h("div", { class: "onboard-card narrow" },
    h("div", { class: "onboard-top" }, logo()),
    h("h1", {}, "Connect to your hub"),
    h("p", { class: "lead" }, "Wake normally opens straight from the hub. If you're running it somewhere else, enter the hub's address."),
    fromLink ? h("div", { class: "banner error", role: "alert" }, icon("alert", 18),
      h("span", {}, "A link filled in this address. Only continue if you know it's your own hub: your password will be sent to it.")) : null,
    form,
    h("p", { class: "hint" }, "Use https:// where you can. With http://, people on the same network could see what's sent."),
    h("p", { class: "hint center" }, "Just looking? ",
      h("a", { href: "?demo=1" }, "Try the demo"), " or ",
      h("a", { href: "?demo=fresh" }, "try first-time setup"), "."))));
  url.focus();
}

const REMOVED = "This screen was removed in Settings. Scan the code to set it up again.";
// A wall screen is set up by scanning a code with a phone, or by signing in with a password.
// Either way it starts afresh afterwards, so nothing from before is left running.
function screenSetup(hub, notice) {
  const fresh = () => { location.hash = "#/home"; location.reload(); };
  const code = () => pairScreen(root, hub, { onDone: fresh, onPassword: password, notice });
  const password = () => login(root, hub, { onDone: fresh, onCode: () => { notice = undefined; code(); } });
  code();
}

async function start(notice) {
  window.__wakeStarted = true;
  window.dispatchEvent(new Event("wake-started"));
  // The page already shows the breathing drop (index.html); keep it while Wake connects.
  if (!root.querySelector(".status-screen")) clear(root, statusView({}));
  const hub = await pickHub();
  if (!hub) return connectScreen();
  if (hubProblem) return hubProblemScreen(hubProblem);

  const status = await hub.onboardingStatus();
  const pending = status && status.some((s) => !s.done);
  const enterApp = (hash) => { if (hash) location.hash = hash; shell(hub); };
  // Only offer "Change" when Wake isn't being served by the hub it talks to.
  const changeHub = hub.base === location.origin ? null : () => { storage(HUB_KEY, null); location.search = ""; };

  if (pending) {
    const ownerDone = status.find((s) => s.step === "user")?.done;
    if (!ownerDone) return welcome(root, hub, { startAt: "intro", onDone: enterApp });
    if (!hub.loggedIn) return login(root, hub, { onDone: () => welcome(root, hub, { startAt: "home", onDone: enterApp }), onChangeHub: changeHub });
    return welcome(root, hub, { startAt: "home", onDone: enterApp });
  }
  if (!hub.loggedIn && SCREEN) return screenSetup(hub, notice);
  if (!hub.loggedIn) return login(root, hub, { onDone: () => shell(hub), onChangeHub: changeHub });
  shell(hub);
}

async function shell(hub) {
  // On a wall screen, Settings is only for an owner or admin account; a screen's own account
  // (set up by QR code) gets the everyday controls.
  const me = await hub.ws("auth/current_user").catch(() => null);
  // The hub turned this sign-in away while starting up (a removed screen, an ended session).
  if (!hub.loggedIn) return SCREEN ? screenSetup(hub, REMOVED) : start();
  const admin = !me || !!(me.is_admin || me.is_owner);
  const LOCKED = SCREEN && !admin;
  document.body.classList.toggle("screen-locked", LOCKED);
  if (SCREEN) {
    applyDim(); setupFullscreen(); hideLinkAddresses();
    await followScreenControls(hub);
    screenDuties(hub);
    setTimeout(() => checkTouchIfNeeded(), 1500);   // turned, but touch not lined up yet: ask now
  }
  const main = h("main", { id: "main", tabindex: "-1" });
  const frame = h("div", { class: "content" });
  const shellEl = h("div", { class: "shell" });

  // --- the Settings sidebar ---
  const setLinks = SECTIONS.map(([id, title, , ic, , , color]) => h("a", { href: `#/settings/${id}`, class: "side-link", "data-id": id },
    h("span", { class: "s-ic sm", style: { background: color } }, icon(ic, 13)), h("span", {}, title)));
  const setFilter = h("input", { type: "search", placeholder: "Search", "aria-label": "Search settings", autocomplete: "off" });
  const groups = [...new Set(SECTIONS.map((x) => x[5]))];
  const setNav = h("nav", { class: "side-nav" });
  const setResults = h("div", { class: "side-results" });
  // Typing shows the same results as the search on Settings home (pages, settings, devices, rooms…).
  let seq = 0;
  const drawSetNav = async () => {
    const my = ++seq;
    const out = setFilter.value.trim() ? await searchResults(hub, SECTIONS, setFilter.value, { onPick: () => { setFilter.value = ""; drawSetNav(); } }) : null;
    if (my !== seq) return;
    clear(setResults, out);
    setNav.hidden = !!out;
  };
  clear(setNav, groups.map((g) => [h("span", { class: "caps side-group" }, g), SECTIONS.map((x, i) => [x, setLinks[i]]).filter(([x]) => x[5] === g).map(([, l]) => l)]));
  setFilter.addEventListener("input", drawSetNav);
  const setSide = h("aside", { class: "sidebar settings-side", "aria-label": "Settings" },
    h("a", { class: "side-back", href: "#/home" }, icon("left", 18), "Back to Wake"),
    h("a", { class: "side-title", href: "#/settings" }, icon("settings", 20), "Settings"),
    h("div", { class: "search small" }, icon("search", 16), setFilter),
    setResults,
    setNav,
    hub.demo ? h("div", { class: "side-bottom" }, h("span", { class: "badge demo" }, "Demo hub")) : null);

  // --- the app's bottom bar, on every screen size: Music, the four tabs, and + ---
  const tabs = TABS.map(([id, label, ic]) => h("a", { href: `#/${id}`, class: "tab", "data-id": id, "aria-label": label }, icon(ic, 18), h("span", {}, label)));
  const addMenu = () => {
    const s = sheet("Add");
    const row = (ic, label, href) => h("a", { class: "row", href, onclick: () => s.close() },
      h("span", { class: "kind-ic" }, icon(ic, 18)), h("span", { class: "row-main" }, h("span", { class: "row-title" }, label)), icon("chevron", 16));
    s.body.append(h("div", { class: "list" },
      row("plus", "Add Device", "#/settings/add"),
      row("bolt", "New Routine", "#/settings/routine/automation/new"),
      row("door", "New Room", "#/settings/areas"),
      row("star", "Pin to Home", "#/devices")));
  };
  const bar = h("div", { class: "tabbar-wrap" },
    h("a", { class: "gcircle", href: "#/devices/music", "aria-label": "Music" }, icon("note", 19)),
    h("nav", { class: "tabbar", "aria-label": "Main" }, tabs),
    LOCKED ? null : h("button", { class: "gcircle", type: "button", "aria-label": "Add", onclick: addMenu }, icon("plus", 20)));
  clear(root, h("a", { class: "skip", href: "#main", onclick: (e) => { e.preventDefault(); main.focus(); } }, "Skip to content"), shellEl, bar);

  // Live updates: tiles and controls change as soon as anything changes at home.
  startLive(hub).catch((e) => console.warn("Live updates unavailable:", e));
  // If the hub goes away, say so, and carry on when it's back.
  offlineWatch(hub, {
    onBack: () => route(),
    // Signed out by the hub: a screen that was removed goes back to its setup code.
    onSignedOut: () => {
      // Straight to the setup code (no "Connecting…" page in between).
      if (SCREEN) return screenSetup(hub, REMOVED);
      location.hash = ""; start();
    },
  });

  let leave = [];
  let token = 0;
  let depth = 0;
  window.addEventListener("hashchange", () => { depth += 1; });

  async function route() {
    const my = ++token;
    for (const fn of leave) { try { fn(); } catch (_) { /* ignore */ } }
    leave = [];
    clearWatchers();
    let path = (location.hash.replace(/^#\/?/, "").split("?")[0]) || "home";
    let [id, ...rest] = path.split("/");
    if (ALIASES[id]) { location.replace(`#/${[ALIASES[id], ...rest].join("/")}`); return; }
    // A wall screen has no Settings: those are changed from a phone or computer.
    if ((LOCKED && id === "settings") || (SCREEN && id === "pair") || (!SCREEN && id === "screen")) { location.replace("#/home"); return; }
    const settingsMode = id === "settings";
    let page, title, current, backTo = null;

    if (settingsMode) {
      const [sec, ...more] = rest;
      const param = more.length ? decodeURIComponent(more.join("/")) : null;
      const found = SECTIONS.find((x) => x[0] === sec);
      if (!sec) { title = "Settings"; page = (c) => landing(c, SECTIONS); current = null; }
      else if (found) { title = found[1]; page = (c) => found[4](c, param); current = sec; backTo = "#/settings"; }
      else if (SETTINGS_SUB[sec]) { const [t, pg, parent] = SETTINGS_SUB[sec]; title = t; page = (c) => pg(c, param); current = parent; backTo = `#/settings/${parent}`; }
      else { location.replace("#/settings"); return; }
    } else {
      const param = rest.length ? decodeURIComponent(rest.join("/")) : null;
      const t = TABS.find((x) => x[0] === id);
      if (t && !param) { [, title, , page] = t; current = id; }
      else if (APP_SUB[id]) { const [ti, pg, tb, back] = APP_SUB[id]; title = ti; page = (c) => pg(c, param); current = tb; backTo = back(param); }
      else { [, title, , page] = TABS[0]; current = "home"; }
    }

    // which area we're in decides the sidebar and the look
    clear(shellEl, settingsMode ? setSide : null, frame);
    document.body.classList.toggle("mode-settings", settingsMode);
    if (settingsMode) setLinks.forEach((a) => (a.dataset.id === current ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    tabs.forEach((a) => (a.dataset.id === current && !settingsMode ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    document.title = `${title} · ${settingsMode ? "Wake Settings" : "Wake"}`;

    let full = false;
    const ctx = {
      hub,
      screen: SCREEN,
      locked: LOCKED,
      // A page drawn edge to edge with its own header (the light screen).
      fullscreen: () => { full = true; },
      back: () => (depth > 1 ? history.back() : (location.hash = backTo || "#/home")),
      go: (hash) => { location.hash = hash; },
      refresh: () => route(),
      onLeave: (fn) => leave.push(fn),
      signOut: async () => { await hub.logout(); location.hash = ""; start(); },
    };
    const isMain = !backTo && !settingsMode;
    // Main tabs: today's date, then Activity (clock) and Settings (gear), like the app.
    const today = new Date().toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
    const top = isMain
      ? h("div", { class: "topbar" }, h("span", { class: "top-date" }, today),
        h("div", { class: "right" },
          h("a", { class: "gcircle sm", href: "#/activity", "aria-label": "Activity" }, icon("clock", 19)),
          h("a", { class: "gcircle sm", href: SCREEN ? "#/screen" : "#/settings", "aria-label": SCREEN ? "Screen settings" : "Settings" }, icon("settings", 19))))
      : h("div", { class: "topbar" },
        backTo ? h("button", { class: "gcircle sm", "aria-label": "Back", onclick: () => (depth > 1 ? history.back() : (location.hash = backTo)) }, icon("left", 20))
          : h("a", { class: "gcircle sm", href: "#/home", "aria-label": "Back to Wake" }, icon("left", 20)),
        h("div", { class: "right" }));
    const sameView = main.dataset.view === path;
    const keepScroll = sameView ? window.scrollY : 0;
    if (!sameView) clear(main, top, spinner());
    main.dataset.view = path;
    clear(frame, isMain ? backdrop() : null, main);
    try {
      const nodes = await page(ctx);
      if (my !== token) return;
      main.classList.toggle("fill", full);
      document.body.classList.toggle("full", full);
      clear(main, full ? null : top, nodes);
      window.scrollTo(0, keepScroll);
    } catch (e) {
      if (my !== token) return;
      if (e.code === "auth") { await hub.logout(); return start(); }
      clear(main, top, h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, e.message || "Couldn't load this page")),
        h("div", { class: "actions start" }, h("button", { class: "btn ghost", onclick: route }, "Try again")));
      console.error(e);
    }
  }
  window.onhashchange = route;
  if (!location.hash) location.hash = "#/home";
  else route();
}

start();
