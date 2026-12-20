// First-time setup for a brand-new hub: owner account, home details, rooms.

import { backdrop } from "../art.js?v=4.4.2";
import { h, clear, icon, field, busy, toast, setError } from "../ui.js?v=4.4.2";
import { logo } from "../brand.js?v=4.4.2";

const ROOM_IDEAS = ["Living room", "Kitchen", "Dining room", "Primary bedroom", "Bedroom 2", "Office", "Entry", "Garage", "Laundry", "Basement", "Backyard"];

export function welcome(root, hub, { startAt = "intro", onDone }) {
  const state = { home: null };
  const steps = ["intro", "owner", "home", "rooms", "finish"];

  function frame(stepName, ...content) {
    const idx = steps.indexOf(stepName);
    return clear(root, h("div", { class: "onboard" }, backdrop(),
      h("div", { class: "onboard-card" },
        h("div", { class: "onboard-top" }, logo(),
          idx > 0 && idx < steps.length - 1
            ? h("ol", { class: "dots", "aria-label": `Step ${idx} of ${steps.length - 2}` },
              steps.slice(1, -1).map((_, i) => h("li", { class: i < idx ? "on" : "" })))
            : null),
        ...content)));
  }

  function intro() {
    frame("intro",
      h("h1", {}, "Welcome to Wake"),
      h("p", { class: "lead" }, "Let's set up your home. It takes about five minutes: create your account, name your home, add your rooms, then find your devices."),
      h("div", { class: "actions" }, h("button", { class: "btn primary big", onclick: owner }, "Get started", icon("chevron", 18))));
  }

  function owner() {
    const name = h("input", { type: "text", autocomplete: "name" });
    const user = h("input", { type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false" });
    const pass = h("input", { type: "password", autocomplete: "new-password" });
    const pass2 = h("input", { type: "password", autocomplete: "new-password" });
    let userTouched = false;
    user.addEventListener("input", () => (userTouched = true));
    name.addEventListener("input", () => {
      if (!userTouched) user.value = name.value.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9._-]/g, "");
    });
    const fName = field("Your name", name);
    const fUser = field("Username", user, "You'll use this to sign in.");
    const fPass = field("Password", pass, "At least 8 characters.");
    const fPass2 = field("Confirm password", pass2);
    const go = h("button", { class: "btn primary big", type: "submit" }, "Create account");
    const form = h("form", { novalidate: true }, fName, fUser, fPass, fPass2, h("div", { class: "actions" }, go));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const checks = [
        [fName, !name.value.trim() && "Enter your name"],
        [fUser, !user.value.trim() && "Choose a username"],
        [fPass, pass.value.length < 8 && "Use at least 8 characters"],
        [fPass2, pass2.value !== pass.value && "Passwords don't match"],
      ];
      checks.forEach(([f, msg]) => setError(f, msg || ""));
      const bad = checks.find(([, m]) => m);
      if (bad) return bad[0].querySelector("input").focus();
      busy(go, true, "Creating…");
      try {
        await hub.onboardOwner({ name: name.value.trim(), username: user.value.trim(), password: pass.value });
        home();
      } catch (err) {
        busy(go, false);
        toast(err.message || "Couldn't create the account", "error");
      }
    });
    frame("owner", h("h1", {}, "Create your account"),
      h("p", { class: "lead" }, "This is the owner account. You can add family members later."), form);
    name.focus();
  }

  async function home() {
    let cfg = {};
    try { cfg = await hub.ws("get_config"); } catch (_) { /* use defaults */ }
    const region = (navigator.language.split("-")[1] || cfg.country || "US").toUpperCase();
    const name = h("input", { type: "text", placeholder: "e.g. The Rivera home" });
    name.value = cfg.location_name && cfg.location_name !== "Home" ? cfg.location_name : "";
    const tz = h("select", {});
    const zones = (Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : [cfg.time_zone || "UTC"]);
    const myZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const z of zones) tz.append(h("option", { value: z, selected: z === myZone }, z.replace(/_/g, " ")));
    const imperial = region === "US" || region === "LR" || region === "MM";
    const units = h("div", { class: "seg", role: "radiogroup", "aria-label": "Units" },
      ...[["us_customary", "°F, miles"], ["metric", "°C, kilometres"]].map(([v, l]) => {
        const r = h("input", { type: "radio", name: "units", value: v, checked: (v === "metric") !== imperial });
        return h("label", {}, r, h("span", {}, l));
      }));
    let coords = { latitude: cfg.latitude, longitude: cfg.longitude };
    const locNote = h("p", { class: "hint" }, "Used for sunrise and sunset automations and weather.");
    const locBtn = h("button", { class: "btn ghost", type: "button", onclick: () => {
      if (!navigator.geolocation) return toast("This browser can't share location", "error");
      busy(locBtn, true, "Finding you…");
      navigator.geolocation.getCurrentPosition((p) => {
        coords = { latitude: +p.coords.latitude.toFixed(4), longitude: +p.coords.longitude.toFixed(4) };
        busy(locBtn, false);
        locBtn.replaceChildren(icon("check", 18), "Location set");
      }, () => { busy(locBtn, false); toast("Couldn't get your location. You can set it later.", "error"); });
    } }, "Use my location");
    const fName = field("Home name", name);
    const go = h("button", { class: "btn primary big", type: "submit" }, "Continue");
    const form = h("form", { novalidate: true },
      fName,
      h("div", { class: "field" }, h("span", { class: "label" }, "Units"), units),
      field("Time zone", tz),
      h("div", { class: "field" }, h("span", { class: "label" }, "Location"), locBtn, locNote),
      h("div", { class: "actions" }, go));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!name.value.trim()) { setError(fName, "Give your home a name"); return name.focus(); }
      setError(fName, "");
      busy(go, true, "Saving…");
      const core = {
        location_name: name.value.trim(),
        unit_system: form.querySelector("input[name=units]:checked").value,
        time_zone: tz.value,
        country: region.length === 2 ? region : undefined,
        ...(coords.latitude != null ? coords : {}),
      };
      try {
        await hub.onboardHome(core);
        rooms();
      } catch (err) {
        busy(go, false);
        toast(err.message || "Couldn't save", "error");
      }
    });
    frame("home", h("h1", {}, "About your home"), form);
    name.focus();
  }

  async function rooms() {
    let existing = [];
    try { existing = await hub.ws("config/area_registry/list"); } catch (_) { /* none */ }
    const have = new Set(existing.map((a) => a.name.toLowerCase()));
    const picked = new Set(["Living room", "Kitchen", "Primary bedroom"].filter((r) => !have.has(r.toLowerCase())));
    const ideas = [...ROOM_IDEAS];
    const chipBox = h("div", { class: "chips" });
    const drawChips = () => clear(chipBox, ideas.filter((r) => !have.has(r.toLowerCase())).map((r) =>
      h("button", { type: "button", class: `chip ${picked.has(r) ? "on" : ""}`, "aria-pressed": picked.has(r) ? "true" : "false",
        onclick: () => { picked.has(r) ? picked.delete(r) : picked.add(r); drawChips(); } },
        picked.has(r) ? icon("check", 16) : icon("plus", 16), r)));
    drawChips();
    const custom = h("input", { type: "text", placeholder: "Another room" });
    const addCustom = () => {
      const v = custom.value.trim();
      if (!v) return;
      if (!ideas.includes(v)) ideas.push(v);
      picked.add(v);
      custom.value = "";
      drawChips();
    };
    custom.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } });
    const go = h("button", { class: "btn primary big", type: "button" }, "Continue");
    go.addEventListener("click", async () => {
      busy(go, true, "Adding rooms…");
      for (const r of picked) {
        try { await hub.ws("config/area_registry/create", { name: r }); } catch (_) { /* already exists */ }
      }
      finish();
    });
    frame("rooms",
      h("h1", {}, "Add your rooms"),
      h("p", { class: "lead" }, "Pick the rooms in your home. You can rename or add more any time."),
      existing.length ? h("p", { class: "hint" }, `Already added: ${existing.map((a) => a.name).join(", ")}`) : null,
      chipBox,
      h("div", { class: "inline-add" }, custom, h("button", { type: "button", class: "btn ghost", onclick: addCustom }, "Add")),
      h("div", { class: "actions" }, go));
  }

  async function finish() {
    frame("finish", h("div", { class: "done" }, h("div", { class: "spin", "aria-hidden": "true" })), h("p", { class: "center muted" }, "Finishing up…"));
    try { await hub.onboardFinish(); } catch (_) { /* not fatal */ }
    frame("finish",
      h("div", { class: "done" }, h("div", { class: "done-badge" }, icon("check", 28)), h("h1", {}, "Your home is ready")),
      h("p", { class: "lead center" }, "Next, let's find the devices in your home."),
      h("div", { class: "actions center" },
        h("button", { class: "btn ghost big", onclick: () => onDone("#/home") }, "Skip for now"),
        h("button", { class: "btn primary big", onclick: () => onDone("#/settings/add") }, "Find devices")));
  }

  ({ intro, owner, home, rooms, finish })[startAt]();
}
