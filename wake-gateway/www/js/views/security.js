// Wake setup — Settings → Security.
// Two-step sign-in, signed-in devices, and a short checklist of how safe the hub is.
// Everything here uses Home Assistant's own sign-in system underneath.

import { h, clear, icon, toast, busy, field, sheet, confirmSheet, empty } from "../ui.js?v=4.7.0";
import { head } from "./admin.js?v=4.7.0";

const when = (t) => (t ? new Date(t).toLocaleString() : "Never");
const DAY = 86_400_000;

function card(title, ...body) {
  return h("section", { class: "card" }, title ? h("div", { class: "card-head" }, h("h2", {}, title)) : null, ...body);
}

// Is this page coming through the Wake Gateway? (It adds a Content-Security-Policy.)
async function throughGateway(hub) {
  if (hub.demo) return true;
  try {
    const res = await fetch(`${location.pathname.replace(/[^/]*$/, "")}index.html`, { method: "HEAD", cache: "no-store" });
    return res.headers.has("content-security-policy");
  } catch (_) {
    return false;
  }
}

export async function security(ctx) {
  const { hub } = ctx;
  const [me, tokens, users, states, gateway] = await Promise.all([
    hub.ws("auth/current_user"),
    hub.ws("auth/refresh_tokens").catch(() => []),
    hub.ws("config/auth/list").catch(() => null),
    hub.ws("get_states").catch(() => []),
    throughGateway(hub),
  ]);
  const totp = (me.mfa_modules || []).find((m) => m.id === "totp");
  const mfaOn = !!totp?.enabled;
  const people = (users || []).filter((u) => !u.system_generated && !(u.name || "").startsWith("Wake screen "));
  const admins = people.filter((u) => u.is_owner || (u.group_ids || []).includes("system-admin"));
  const coreUpdate = states.find((s) => s.entity_id === "update.home_assistant_core_update");
  const https = hub.demo || location.protocol === "https:" || hub.base.startsWith("https:");
  const sessions = tokens.filter((t) => t.type === "normal");
  const keys = tokens.filter((t) => t.type === "long_lived_access_token");
  const stale = sessions.filter((t) => !t.is_current && t.last_used_at && Date.now() - new Date(t.last_used_at) > 30 * DAY);

  // ---- checklist ----
  const item = (ok, title, text, action) => h("div", { class: "row" },
    h("span", { class: `kind-ic ${ok ? "" : "warn"}`, style: { color: ok ? "var(--ok)" : "var(--warn)" } }, icon(ok ? "check" : "alert", 18)),
    h("span", { class: "row-main" }, h("span", { class: "row-title" }, title), h("span", { class: "row-sub" }, text)),
    action || null);
  const checks = [
    item(https, https ? "Private connection" : "Connection isn't private",
      https ? "Everything between this device and the hub is encrypted (HTTPS)." : "You're using http://. Install the Wake Gateway and open Wake with https://."),
    item(gateway, gateway ? "Protected by the Wake Gateway" : "Wake Gateway not in use",
      gateway ? "Sign-in tries are limited, and Home Assistant's own screens are closed to the network." : "Open Wake through the gateway's https:// address for sign-in limits and safer settings."),
    item(mfaOn, mfaOn ? "Two-step sign-in is on" : "Two-step sign-in is off",
      mfaOn ? "Signing in needs your password and a code from your phone." : "Add a code from your phone, so a stolen password isn't enough.",
      mfaOn ? null : h("button", { class: "btn small primary", onclick: () => setupMfa(ctx) }, "Turn on")),
    users ? item(admins.length <= 2, `${admins.length} ${admins.length === 1 ? "person can" : "people can"} change settings`,
      admins.length <= 2 ? "Keep admin rights to the people who set the home up." : "Fewer admins is safer. Make the others Members in People.",
      h("a", { class: "btn small ghost", href: "#/settings/people" }, "People")) : null,
    coreUpdate ? item(coreUpdate.state !== "on", coreUpdate.state === "on" ? "An update is waiting" : "Up to date",
      coreUpdate.state === "on" ? "Updates often fix security problems. Install it soon." : "The hub is on the latest version.",
      coreUpdate.state === "on" ? h("a", { class: "btn small ghost", href: "#/settings/updates" }, "Updates") : null) : null,
    item(!stale.length, stale.length ? `${stale.length} old sign-in${stale.length === 1 ? "" : "s"}` : "No forgotten sign-ins",
      stale.length ? "Devices that haven't been used for a month. Sign them out below if you don't recognise them." : "Every signed-in device has been used recently."),
  ];

  // ---- two-step sign-in ----
  const mfaCard = card("Two-step sign-in",
    h("p", { class: "muted" }, "After your password, Wake asks for a 6-digit code from an authenticator app on your phone (like Apple Passwords, Google Authenticator or 1Password)."),
    h("div", { class: "row" },
      h("span", { class: "kind-ic" }, icon("key", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, "Authenticator app"),
        h("span", { class: "row-sub" }, mfaOn ? "On for your account" : "Off")),
      mfaOn
        ? h("button", { class: "btn small ghost danger", onclick: async () => {
          if (!(await confirmSheet("Turn off two-step sign-in?", "Your account will only need your password.", "Turn off"))) return;
          try { await hub.ws("auth/depose_mfa", { mfa_module_id: "totp" }); toast("Two-step sign-in is off"); ctx.refresh(); }
          catch (e) { toast(e.message, "error"); }
        } }, "Turn off")
        : h("button", { class: "btn small primary", onclick: () => setupMfa(ctx) }, "Turn on")),
    totp ? null : h("p", { class: "hint" }, "This hub doesn't offer authenticator codes yet. Add `totp` under `auth_mfa_modules` in configuration.yaml."));

  // ---- signed-in devices ----
  const sessionRow = (t) => h("div", { class: "row" },
    h("span", { class: "kind-ic" }, icon("device", 18)),
    h("span", { class: "row-main" },
      h("span", { class: "row-title" }, t.client_name || friendlyClient(t.client_id), t.is_current ? h("span", { class: "badge ok", style: { marginLeft: "8px" } }, "This device") : null),
      h("span", { class: "row-sub" }, [`Last used ${when(t.last_used_at)}`, t.last_used_ip ? `from ${t.last_used_ip}` : null, `signed in ${when(t.created_at)}`].filter(Boolean).join(" · "))),
    t.is_current ? null : h("button", { class: "btn small ghost", onclick: async () => {
      if (!(await confirmSheet("Sign this device out?", "It will need your password to get back in.", "Sign out"))) return;
      try { await hub.ws("auth/delete_refresh_token", { refresh_token_id: t.id }); toast("Signed out"); ctx.refresh(); }
      catch (e) { toast(e.message, "error"); }
    } }, "Sign out"));
  const everywhere = h("button", { class: "btn ghost danger" }, icon("logout", 16), "Sign out everywhere else");
  everywhere.addEventListener("click", async () => {
    if (!(await confirmSheet("Sign out every other device?", "Phones, tablets and browsers signed in to your account will need your password again. This device stays signed in.", "Sign out others"))) return;
    busy(everywhere, true);
    try {
      await hub.ws("auth/delete_all_refresh_tokens", { token_type: "normal", delete_current_token: false })
        .catch(async () => { for (const t of sessions) if (!t.is_current) await hub.ws("auth/delete_refresh_token", { refresh_token_id: t.id }); });
      toast("Other devices signed out");
      ctx.refresh();
    } catch (e) { busy(everywhere, false); toast(e.message, "error"); }
  });
  const sessionsCard = card("Signed-in devices",
    h("p", { class: "muted" }, "Everywhere your account is signed in. If you don't recognise one, sign it out and change your password."),
    sessions.length ? h("div", { class: "list" }, sessions.sort((a, b) => (b.is_current - a.is_current) || String(b.last_used_at).localeCompare(String(a.last_used_at))).map(sessionRow))
      : empty("device", "No devices", "Only this one."),
    sessions.length > 1 ? h("div", { class: "actions start" }, everywhere) : null);

  // ---- access keys (long-lived tokens) ----
  const keysCard = keys.length ? card("Access keys",
    h("p", { class: "muted" }, "Keys that let other apps and devices (like the wall panel or a script) use your account without a password. Delete any you don't use."),
    h("div", { class: "list" }, keys.map((t) => h("div", { class: "row" },
      h("span", { class: "kind-ic" }, icon("key", 18)),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, t.client_name || "Access key"),
        h("span", { class: "row-sub" }, [`Made ${when(t.created_at)}`, `last used ${when(t.last_used_at)}`].join(" · "))),
      h("button", { class: "btn small ghost danger", onclick: async () => {
        if (!(await confirmSheet(`Delete “${t.client_name || "this key"}”?`, "Anything using this key stops working until you give it a new one.", "Delete"))) return;
        try { await hub.ws("auth/delete_refresh_token", { refresh_token_id: t.id }); toast("Deleted"); ctx.refresh(); }
        catch (e) { toast(e.message, "error"); }
      } }, "Delete"))))) : null;

  return [
    head("Security", "How Wake keeps your home private, and who's signed in."),
    card("Checklist", h("div", { class: "list" }, checks)),
    mfaCard,
    sessionsCard,
    keysCard,
    h("div", { class: "banner subtle" }, icon("info", 18),
      h("span", {}, "Wake never uses a password or code you didn't type into this screen. If something asks for your Wake password outside the Wake app or this page, don't enter it.")),
  ];
}

function friendlyClient(id) {
  if (!id) return "Unknown device";
  if (/companion|home-assistant\.io\/(iOS|android)/i.test(id)) return "Phone app";
  try { return new URL(id).host; } catch (_) { return id; }
}

// Turn on two-step sign-in: show the QR code, then check one code from the app.
async function setupMfa(ctx) {
  const { hub } = ctx;
  const s = sheet("Turn on two-step sign-in");
  s.body.append(h("div", { class: "loading" }, h("span", { class: "spin" }), h("span", {}, "Getting your code…")));
  let step;
  try {
    step = await hub.ws("auth/setup_mfa", { mfa_module_id: "totp" });
  } catch (e) {
    clear(s.body, h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, e.message)));
    return;
  }
  const flowId = step.flow_id;
  const ph = step.description_placeholders || {};
  // The QR code comes from the hub as an SVG. Shown as an image, so nothing in it can run.
  const qr = ph.qr_code ? h("img", { class: "qr", alt: "QR code for your authenticator app", width: 200, height: 200,
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ph.qr_code)}`, style: { background: "#fff", borderRadius: "16px", padding: "12px", display: "block", margin: "8px auto 12px" } }) : null;
  const codeIn = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, pattern: "[0-9]*" });
  const f = field("Code from the app", codeIn, "Enter the 6-digit code the app shows now.");
  const save = h("button", { class: "btn primary", type: "submit" }, "Turn on");
  const form = h("form", { novalidate: true },
    h("ol", { class: "steps" },
      h("li", {}, "Open your authenticator app and add a new code."),
      h("li", {}, "Scan this QR code. If you can't scan, type the key below instead."),
      h("li", {}, "Enter the 6-digit code the app shows.")),
    qr,
    ph.code ? h("p", { class: "center" }, h("code", { style: { userSelect: "all", fontSize: "15px", letterSpacing: ".08em" } }, ph.code)) : null,
    f,
    h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => s.close() }, "Cancel"), save));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = codeIn.value.trim();
    if (!/^\d{6}$/.test(code)) { codeIn.focus(); return f.querySelector(".field-error").textContent = "Enter the 6 digits"; }
    busy(save, true, "Checking…");
    try {
      const r = await hub.ws("auth/setup_mfa", { flow_id: flowId, user_input: { code } });
      if (r.type === "create_entry") {
        s.close();
        toast("Two-step sign-in is on");
        ctx.refresh();
        return;
      }
      busy(save, false);
      codeIn.value = "";
      f.querySelector(".field-error").textContent = "That code didn't work. Wait for a new one and try again.";
    } catch (err) {
      busy(save, false);
      f.querySelector(".field-error").textContent = err.message;
    }
  });
  clear(s.body, form);
  codeIn.focus();
}
