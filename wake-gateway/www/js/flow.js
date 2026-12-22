// Wake setup — one wizard that can run any Home Assistant setup flow.
// Every brand's setup is a series of steps (forms, menus, sign-in links),
// so this one screen covers them all.

import { h, clear, icon, sheet, field, busy, spinner, md, select, toast } from "./ui.js?v=4.4.5";
import { flowStrings, humanize, loadIntegrations, updateDevice, deviceName } from "./store.js?v=4.4.5";
import { loadAll, itemFor, GROUPS, groupById, automaticGroup, setType } from "./data.js?v=4.4.5";

const ABORT_TEXT = {
  already_configured: "This is already set up in Wake.",
  already_in_progress: "Setup for this is already running. Finish it from Found nearby.",
  no_devices_found: "Wake didn't find any of these on your network. Check it's powered on and on the same Wi-Fi.",
  cannot_connect: "Couldn't connect. Check it's powered on and try again.",
  single_instance_allowed: "Only one of these can be set up, and it already is.",
  not_supported: "This device isn't supported.",
  reauth_successful: "Signed in again.",
  reconfigure_successful: "Saved. It's set up with the new details.",
  unknown: "Something went wrong. Try again.",
};

const ERROR_TEXT = {
  cannot_connect: "Couldn't connect. Check the address and that the device is on.",
  invalid_auth: "That username or password didn't work.",
  invalid_host: "That doesn't look like a valid address.",
  unknown: "Something went wrong. Try again.",
};

const MAIN = new Set(["light", "switch", "fan", "lock", "cover", "climate", "media_player", "camera", "valve", "siren", "vacuum", "binary_sensor"]);

const OAUTH_HELP = {
  spotify: {
    site: "https://developer.spotify.com/dashboard",
    steps: [
      "Open the Spotify developer dashboard and create an app (any name, e.g. “Wake at home”).",
      "Under Redirect URIs, add: https://my.home-assistant.io/redirect/oauth",
      "Tick “Web API”, save, then copy the Client ID and Client secret here.",
    ],
    note: "Spotify only lets each developer app have 5 users, and the app owner needs Premium. Everyone in the home who wants their own Spotify here must be added to the app's user list.",
  },
};

// kind: "config" (add), "options" (change an integration's options), "reconfigure" (redo its setup),
// or "subentry" (add or change one item inside a connection; title says what).
export async function openFlow(hub, { handler, flowId, name, onDone, kind = "config", entryId, subType, subentryId, title } = {}) {
  const api = kind === "options" ? "options" : kind === "subentry" ? "subentry" : "config";
  const startFlow = () => hub.flowStart(handler, { kind: api, entryId, subType, subentryId });
  const integrations = await loadIntegrations(hub).catch(() => []);
  let domain = handler;
  let label = name || integrations.find((i) => i.domain === handler)?.name || humanize(handler);
  let currentFlow = flowId || null;
  let finished = false;
  let pollTimer = null;
  const startedByUs = !flowId;

  const s = sheet(title ? title : kind === "options" ? `${label} options` : kind === "reconfigure" ? `Set up ${label} again` : label ? `Add ${label}` : "Set up", {
    onClose: () => {
      clearTimeout(pollTimer);
      if (!finished && currentFlow && startedByUs) hub.flowAbort(currentFlow, api);
      if (finished && onDone) onDone();
    },
  });

  const show = (...nodes) => clear(s.body, ...nodes);
  show(spinner("Starting setup…"));

  async function run(promise) {
    try {
      const step = await promise;
      await render(step);
    } catch (e) {
      show(
        h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, e.message || "Couldn't reach the hub")),
        h("div", { class: "actions" }, h("button", { class: "btn ghost", onclick: () => s.close() }, "Close")),
      );
    }
  }

  async function render(step) {
    if (step.flow_id) currentFlow = step.flow_id;
    if (step.handler && typeof step.handler === "string") domain = step.handler;
    if (!name) {
      label = integrations.find((i) => i.domain === domain)?.name || label || humanize(domain);
    }
    const cat = api === "options" ? "options" : "config";
    const strings = await flowStrings(hub, domain, cat);
    const t = (key) => strings[`component.${domain}.${cat}.${key}`];
    const fill = (text) => (text || "").replace(/\{(\w+)\}/g, (m, k) => step.description_placeholders?.[k] ?? m);

    switch (step.type) {
      case "form": return renderForm(step, t, fill);
      case "menu": return renderMenu(step, t, fill);
      case "external": return renderExternal(step, t, fill);
      case "progress": return renderProgress(step, t, fill);
      case "external_done":
      case "progress_done":
        return run(hub.flowSubmit(currentFlow, {}, api));
      case "create_entry": return renderDone(step);
      case "abort": return renderAbort(step, t, fill);
      default:
        show(h("p", {}, `Wake doesn't know how to show the “${step.type}” step yet.`));
    }
  }

  function header(step, t, fill, fallbackTitle) {
    const title = fill(t(`step.${step.step_id}.title`)) || fallbackTitle;
    if (title) s.setTitle(title);
    const desc = fill(t(`step.${step.step_id}.description`));
    return desc ? md(desc) : null;
  }

  function renderForm(step, t, fill) {
    const schema = step.data_schema || [];
    const fields = schema.map((item) => buildField(item, step, t, step.errors || {}));
    const baseErr = step.errors?.base;
    const submit = h("button", { class: "btn primary", type: "submit" }, step.last_step === false ? "Next" : "Continue");
    const form = h("form", { class: "flow-form", novalidate: true },
      header(step, t, fill, `Add ${label}`),
      baseErr ? h("div", { class: "banner error", role: "alert" }, icon("alert", 18),
        h("span", {}, fill(t(`error.${baseErr}`)) || ERROR_TEXT[baseErr] || humanize(baseErr))) : null,
      !schema.length && !t(`step.${step.step_id}.description`)
        ? h("p", { class: "muted" }, `Ready to add ${label}. Select Continue.`) : null,
      fields.map((f) => f.el),
      h("div", { class: "actions" },
        h("button", { class: "btn ghost", type: "button", onclick: () => s.close() }, "Cancel"),
        submit),
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = {};
      let ok = true;
      for (const f of fields) {
        const r = f.get();
        if (r.error) ok = false;
        if (r.value !== undefined) data[f.name] = r.value;
      }
      if (!ok) {
        form.querySelector("[aria-invalid=true]")?.focus();
        return;
      }
      busy(submit, true, "Working…");
      try {
        await render(await hub.flowSubmit(currentFlow, data, api));
      } catch (err) {
        busy(submit, false);
        toast(err.message || "Couldn't save", "error");
      }
    });
    show(form);
    form.querySelector("input, select")?.focus();
  }

  function renderMenu(step, t, fill) {
    const opts = Array.isArray(step.menu_options)
      ? step.menu_options.map((o) => [o, t(`step.${step.step_id}.menu_options.${o}`) || humanize(o)])
      : Object.entries(step.menu_options || {});
    show(
      header(step, t, fill, `Add ${label}`),
      h("div", { class: "menu-list" }, opts.map(([id, text]) =>
        h("button", { class: "row-btn", onclick: (e) => { busy(e.currentTarget, true); run(hub.flowSubmit(currentFlow, { next_step_id: id }, api)); } },
          h("span", {}, fill(text)), icon("chevron", 18)))),
    );
  }

  function renderExternal(step, t, fill) {
    const status = h("p", { class: "muted waiting" }, h("span", { class: "spin small", "aria-hidden": "true" }),
      " Waiting for you to finish signing in…");
    show(
      header(step, t, fill, `Sign in to ${label}`) || h("p", {}, `Sign in to ${label} in the new window. Wake will continue on its own when you're done.`),
      h("div", { class: "actions start" },
        h("a", { class: "btn primary", href: step.url, target: "_blank", rel: "noopener" }, icon("external", 18), `Open ${label} sign-in`)),
      status,
    );
    poll();
  }

  function renderProgress(step, t, fill) {
    const text = fill(t(`progress.${step.progress_action}`)) || "Working on it. This can take a minute.";
    show(header(step, t, fill, `Setting up ${label}`), spinner(text));
    poll();
  }

  function poll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      try {
        const step = await hub.flowGet(currentFlow, api);
        if (step.type === "external" || step.type === "progress") return poll();
        await render(step);
      } catch (e) {
        show(h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, e.message)));
      }
    }, 2000);
  }

  async function renderDone(step) {
    finished = true;
    if (api === "options") {
      s.setTitle("Saved");
      return show(h("div", { class: "done" }, h("div", { class: "done-badge" }, icon("check", 28)), h("h3", {}, `${label} options saved`)),
        h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => s.close() }, "Done")));
    }
    s.setTitle("All set");
    const entryId = step.result?.entry_id;
    const wrap = h("div", { class: "done" },
      h("div", { class: "done-badge" }, icon("check", 28)),
      h("h3", {}, `${label} is connected`),
      step.title && step.title !== label ? h("p", { class: "muted" }, step.title) : null,
    );
    show(wrap, spinner("Finding everything it added…"));

    // An integration can take a moment to bring in its devices, so look twice.
    let found = await whatItAdded(entryId);
    if (!found.devices.length && !found.loose.length) {
      await new Promise((r) => setTimeout(r, 2500));
      found = await whatItAdded(entryId);
    }
    const { devices, loose, areas, entities } = found;
    const data = await loadAll(hub).catch(() => null);
    const rows = [
      ...devices.map((d) => roomPicker(hub, d, areas, entities, data)),
      ...loose.map((e) => entityPicker(hub, e, areas, data)),
    ];
    const total = rows.length;
    show(
      wrap,
      total ? h("p", { class: "muted center" }, total === 1
        ? "Which room is it in, and how should it show in Wake?"
        : `${label} added ${total} things. Put each one in a room:`) : h("p", { class: "muted center" }, "Its devices will show up on the Devices page as soon as they're ready."),
      total ? h("div", { class: "list" }, rows) : null,
      h("div", { class: "actions" },
        h("a", { class: "btn ghost", href: `#/settings/integration/${domain}`, onclick: () => s.close() }, `See everything from ${label}`),
        h("button", { class: "btn primary", onclick: () => s.close() }, "Done")),
    );
  }

  async function whatItAdded(entryId) {
    try {
      const [devs, areas, entities] = await Promise.all([hub.ws("config/device_registry/list"), hub.ws("config/area_registry/list"),
        hub.ws("config/entity_registry/list").catch(() => [])]);
      const devices = devs.filter((d) => entryId && d.config_entries.includes(entryId) && d.entry_type !== "service" && !d.disabled_by);
      const shown = new Set(devices.map((d) => d.id));
      const loose = entities.filter((e) => e.config_entry_id === entryId && !e.disabled_by && !e.entity_category
        && (!e.device_id || !shown.has(e.device_id)) && MAIN.has(e.entity_id.split(".")[0]));
      return { devices, loose, areas, entities };
    } catch (_) {
      return { devices: [], loose: [], areas: [], entities: [] };
    }
  }

  function renderAbort(step, t, fill) {
    if (["missing_credentials", "missing_configuration"].includes(step.reason)) {
      return renderCredentials();
    }
    const msg = fill(t(`abort.${step.reason}`)) || ABORT_TEXT[step.reason] || humanize(step.reason);
    finished = ["reauth_successful", "reconfigure_successful"].includes(step.reason);
    show(
      h("div", { class: "banner" }, icon("alert", 18), h("span", {}, msg)),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => s.close() }, "OK")),
    );
  }

  function renderCredentials() {
    const help = OAUTH_HELP[domain];
    s.setTitle(`Connect ${label}`);
    const id = h("input", { type: "text", autocomplete: "off", spellcheck: "false" });
    const secret = h("input", { type: "password", autocomplete: "off" });
    const fId = field("Client ID", id);
    const fSecret = field("Client secret", secret);
    const save = h("button", { class: "btn primary", type: "submit" }, "Save and continue");
    const form = h("form", { class: "flow-form", novalidate: true },
      h("p", {}, `${label} needs a free developer app before Wake can connect to it. It takes about two minutes.`),
      help ? h("ol", { class: "steps" }, help.steps.map((x) => h("li", {}, x))) : null,
      help ? h("a", { href: help.site, target: "_blank", rel: "noopener", class: "inline-link" }, icon("external", 16), `Open ${label} developer site`) : null,
      fId, fSecret,
      help?.note ? h("div", { class: "banner" }, icon("alert", 18), h("span", {}, help.note)) : null,
      h("div", { class: "actions" },
        h("button", { class: "btn ghost", type: "button", onclick: () => s.close() }, "Cancel"),
        save),
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      let ok = true;
      for (const [input, f] of [[id, fId], [secret, fSecret]]) {
        const empty = !input.value.trim();
        f.querySelector(".field-error").textContent = empty ? "Paste this from the developer site" : "";
        if (empty) { input.setAttribute("aria-invalid", "true"); ok = false; } else input.removeAttribute("aria-invalid");
      }
      if (!ok) return form.querySelector("[aria-invalid=true]").focus();
      busy(save, true, "Saving…");
      try {
        await hub.ws("application_credentials/create", {
          domain, client_id: id.value.trim(), client_secret: secret.value.trim(), name: `Wake ${label}`,
        });
        show(spinner("Starting sign-in…"));
        await run(hub.flowStart(domain));
      } catch (err) {
        busy(save, false);
        toast(err.message || "Couldn't save those credentials", "error");
      }
    });
    show(form);
  }

  await run(flowId ? hub.flowGet(flowId, api) : startFlow());
}

// "Shows in Wake as" for one light/switch: automatic, or one of the app's groups (a "Wake: …" label).
function typePicker(hub, data, entityId) {
  if (!data) return null;
  const item = itemFor(data, entityId);
  const auto = automaticGroup({ ...item, reg: item.reg ? { ...item.reg, labels: [] } : null });
  if (!auto) return null;
  const sel = select([["", groupById(auto).title], ...GROUPS.filter((g) => g.id !== auto).map((g) => [g.id, g.title])], item.chosenType || "");
  sel.setAttribute("aria-label", `How ${item.name} shows in Wake`);
  sel.addEventListener("change", async () => {
    try {
      item.reg = (await hub.ws("config/entity_registry/list")).find((e) => e.entity_id === entityId) || item.reg;
      await setType(hub, data, item, sel.value || null);
      toast(`Shows in Wake with ${groupById(sel.value || auto).title}`);
    } catch (e) { toast(e.message, "error"); }
  });
  return sel;
}

export function roomPicker(hub, device, areas, entities = [], data = null) {
  const sel = select([["", "No room"], ...areas.map((a) => [a.area_id, a.name])], device.area_id);
  sel.setAttribute("aria-label", `Room for ${deviceName(device)}`);
  sel.addEventListener("change", async () => {
    try {
      await updateDevice(hub, device, { area_id: sel.value || null });
      device.area_id = sel.value || null;
      toast(`${deviceName(device)} moved`);
    } catch (e) {
      toast(e.message, "error");
    }
  });
  const MAIN_D = ["light", "switch", "fan", "lock", "cover", "climate", "media_player", "camera", "input_boolean"];
  const mains = entities.filter((e) => e.device_id === device.id && !e.entity_category && !e.disabled_by && !e.hidden_by && MAIN_D.includes(e.entity_id.split(".")[0]));
  const kind = mains.length === 1 ? typePicker(hub, data, mains[0].entity_id) : null;
  return h("div", { class: "row picker" },
    h("div", { class: "row-main" }, h("div", { class: "row-title" }, deviceName(device)),
      h("div", { class: "row-sub" }, [device.manufacturer, device.model].filter(Boolean).join(" · "))),
    h("div", { class: "picker-fields" },
      kind ? h("label", { class: "mini" }, h("span", {}, "Shows as"), kind) : null,
      h("label", { class: "mini" }, h("span", {}, "Room"), sel)));
}

// Room and "shows as" for something that isn't part of a device.
function entityPicker(hub, e, areas, data) {
  const name = e.name || e.original_name || e.entity_id;
  const sel = select([["", "No room"], ...areas.map((a) => [a.area_id, a.name])], e.area_id);
  sel.setAttribute("aria-label", `Room for ${name}`);
  sel.addEventListener("change", async () => {
    try {
      await hub.ws("config/entity_registry/update", { entity_id: e.entity_id, area_id: sel.value || null });
      e.area_id = sel.value || null;
      toast(`${name} moved`);
    } catch (err) { toast(err.message, "error"); }
  });
  const kind = typePicker(hub, data, e.entity_id);
  return h("div", { class: "row picker" },
    h("div", { class: "row-main" }, h("div", { class: "row-title" }, name), h("div", { class: "row-sub" }, e.entity_id)),
    h("div", { class: "picker-fields" },
      kind ? h("label", { class: "mini" }, h("span", {}, "Shows as"), kind) : null,
      h("label", { class: "mini" }, h("span", {}, "Room"), sel)));
}

// ---------- form fields ----------

function buildField(item, step, t, errors, prefix = "") {
  const name = item.name;
  const key = prefix ? `sections.${prefix}.data.${name}` : `data.${name}`;
  const labelText = t(`step.${step.step_id}.${key}`) || humanize(name);
  const hintText = t(`step.${step.step_id}.${prefix ? `sections.${prefix}.data_description.${name}` : `data_description.${name}`}`);
  const errCode = errors[name];
  const errText = errCode ? (t(`error.${errCode}`) || ERROR_TEXT[errCode] || humanize(errCode)) : "";
  const required = !!item.required;
  const def = item.default ?? item.description?.suggested_value;

  // Collapsible section with its own fields
  if (item.type === "expandable") {
    const subs = (item.schema || []).map((x) => buildField(x, step, t, errors[name] || {}, name));
    const title = t(`step.${step.step_id}.sections.${name}.name`) || humanize(name);
    const el = h("details", { class: "section", open: !item.options?.collapsed },
      h("summary", {}, title), subs.map((x) => x.el));
    return {
      name, el,
      get() {
        const value = {};
        let error = false;
        for (const x of subs) { const r = x.get(); if (r.error) error = true; if (r.value !== undefined) value[x.name] = r.value; }
        return { value, error };
      },
    };
  }

  const sel = item.selector ? Object.entries(item.selector)[0] : null;
  const kind = sel ? sel[0] : item.type;
  const cfg = sel ? sel[1] || {} : {};

  // Fixed value shown as text
  if (kind === "constant") {
    const el = h("div", { class: "field" }, h("label", {}, labelText), h("p", {}, String(cfg.label ?? cfg.value ?? item.value ?? "")));
    return { name, el, get: () => ({ value: cfg.value ?? item.value }) };
  }

  // Yes/no switch
  if (kind === "boolean") {
    const input = h("input", { type: "checkbox", role: "switch" });
    input.checked = !!def;
    const el = h("label", { class: "check" }, input, h("span", {}, labelText), hintText ? h("small", { class: "hint" }, hintText) : null);
    return { name, el, get: () => ({ value: input.checked }) };
  }

  // Pick from a list
  let options = null;
  if (kind === "select" || kind === "multi_select") {
    const raw = cfg.options || item.options || [];
    options = Array.isArray(raw)
      ? raw.map((o) => Array.isArray(o) ? o : typeof o === "object" ? [o.value, o.label] : [o, t(`selector.${cfg.translation_key}.options.${o}`) || o])
      : Object.entries(raw);
  }
  if (options && (kind === "multi_select" || cfg.multiple)) {
    const boxes = options.map(([v, l]) => {
      const b = h("input", { type: "checkbox", value: v });
      b.checked = Array.isArray(def) && def.includes(v);
      return [b, h("label", { class: "check" }, b, h("span", {}, l))];
    });
    const el = h("fieldset", { class: "field" }, h("legend", {}, labelText), boxes.map((x) => x[1]),
      h("p", { class: "field-error", role: "alert" }, errText));
    return { name, el, get: () => ({ value: boxes.filter(([b]) => b.checked).map(([b]) => b.value) }) };
  }

  let input;
  if (options) {
    input = select([...(required ? [] : [["", "—"]]), ...options], def);
  } else if (kind === "number" || kind === "integer" || kind === "float") {
    input = h("input", { type: "number", inputmode: "decimal", min: cfg.min ?? item.valueMin, max: cfg.max ?? item.valueMax, step: cfg.step ?? (kind === "integer" ? 1 : "any") });
    if (def !== undefined) input.value = def;
  } else {
    const textType = cfg.type || (/(password|secret|token|api_key)/i.test(name) ? "password" : /email/i.test(name) ? "email" : "text");
    input = cfg.multiline ? h("textarea", { rows: 3 }) : h("input", { type: textType, autocomplete: textType === "password" ? "new-password" : "off", spellcheck: "false" });
    if (def !== undefined && def !== null) input.value = def;
  }
  if (required) input.setAttribute("required", "");
  const el = field(required ? labelText : `${labelText} (optional)`, input, hintText, errText);
  return {
    name, el,
    get() {
      const err = el.querySelector(".field-error");
      const raw = input.value;
      if (required && (raw === "" || raw === null)) {
        err.textContent = `Enter ${labelText.toLowerCase()}`;
        input.setAttribute("aria-invalid", "true");
        return { error: true };
      }
      err.textContent = "";
      input.removeAttribute("aria-invalid");
      if (raw === "") return { value: undefined };
      if (input.type === "number") {
        const n = Number(raw);
        if (Number.isNaN(n)) { err.textContent = "Enter a number"; input.setAttribute("aria-invalid", "true"); return { error: true }; }
        return { value: n };
      }
      return { value: raw };
    },
  };
}
