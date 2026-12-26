// Settings › Updates: everything on the hub that can update, in plain words.
// Built on Home Assistant's update entities (Home Assistant itself, add-ons like Wake,
// and device firmware), so it covers whatever Home Assistant knows how to update.

import { h, icon, busy, toast, sheet, confirmSheet, spinner, wakeLogo, clear } from "../ui.js?v=4.6.0";
import { loadEntities } from "../states.js?v=4.6.0";
import { supervisor, waitForWake, logSheet } from "./admin.js?v=4.6.0";
import { deviceIconName, deviceIconFor, brandIcon } from "../icons.js?v=4.6.0";

// update entity supported_features
const F = { INSTALL: 1, PROGRESS: 4, BACKUP: 8, NOTES: 16 };
const CHECKED_KEY = "wake-updates-checked";
const ORDER = { wake: 0, system: 1, addon: 2, device: 3, other: 4 };
// Why the last try failed, per update, until it works or the page is reloaded.
const ERRORS = {};

// What one update entity is, in Wake's words.
function describe(st, reg) {
  const a = st.attributes || {};
  const slug = reg?.platform === "hassio" ? String(reg.unique_id || "").replace(/_version_latest$/, "") : null;
  let kind = "other";
  if (slug && /(^|_)wake_(gateway|setup)$/.test(slug)) kind = "wake";
  else if (slug && slug.startsWith("home_assistant_")) kind = "system";
  else if (slug) kind = "addon";
  else if (reg?.device_id) kind = "device";
  const raw = a.friendly_name || st.entity_id;
  const name = raw.replace(/\s+update$/i, "") || raw;
  const skipped = !!a.skipped_version && a.skipped_version === a.latest_version;
  const features = a.supported_features || 0;
  return {
    id: st.entity_id, st, reg, slug, kind, name,
    from: a.installed_version || null, to: a.latest_version || null,
    available: st.state === "on", skipped,
    working: !!a.in_progress, percent: typeof a.update_percentage === "number" ? a.update_percentage : (typeof a.in_progress === "number" ? a.in_progress : null),
    summary: a.release_summary || "", url: a.release_url || null,
    canInstall: !!(features & F.INSTALL), canBackup: !!(features & F.BACKUP), hasNotes: !!(features & F.NOTES),
    title: a.title || null,
  };
}

const KIND_ICON = { system: "home", addon: "puzzle", device: "chip", other: "download" };
function kindBadge(u) {
  if (u.kind === "wake") return h("span", { class: "upd-ic wake" }, wakeLogo(28, { shadow: false }));
  if (u.kind === "system") return brandIcon("homeassistant", { size: 42, fallback: "home" });
  if ((u.kind === "device" || u.kind === "other") && u.reg?.platform) return brandIcon(u.reg.platform, { size: 42, fallback: KIND_ICON[u.kind] });
  return h("span", { class: "upd-ic" }, icon(KIND_ICON[u.kind] || "download", 20));
}
const kindWord = (u) => ({ wake: "Wake", system: "Home Assistant", addon: "Add-on", device: "Device firmware", other: "Integration" }[u.kind]);
const versions = (u) => (u.from && u.to && u.from !== u.to ? `${u.from} → ${u.to}` : u.to || u.from || "");

function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60); if (hrs < 24) return `${hrs} ${hrs === 1 ? "hour" : "hours"} ago`;
  return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
}
const lastChecked = () => { try { return Number(localStorage.getItem(CHECKED_KEY)) || 0; } catch (_) { return 0; } };

export async function updatesPage(ctx) {
  const { hub } = ctx;
  const ents = await loadEntities(hub);
  const all = ents.states.filter((st) => st.entity_id.startsWith("update.") && st.state !== "unavailable")
    .map((st) => describe(st, ents.regOf.get(st.entity_id)))
    .sort((a, b) => (ORDER[a.kind] - ORDER[b.kind]) || a.name.localeCompare(b.name));
  const ready = all.filter((u) => u.available || u.working);
  const skipped = all.filter((u) => u.skipped && !u.available);
  const current = all.filter((u) => !u.available && !u.working && !u.skipped);
  const failed = ERRORS;

  // ---------- header ----------
  const check = h("button", { class: "btn" }, icon("reset", 16), "Check for updates");
  check.addEventListener("click", async () => {
    busy(check, true, "Checking…");
    await supervisor(hub)("/store/reload", "post").catch(() => null);
    await supervisor(hub)("/supervisor/reload", "post").catch(() => null);
    const ids = all.map((u) => u.id);
    if (ids.length) await hub.ws("call_service", { domain: "homeassistant", service: "update_entity", service_data: { entity_id: ids } }).catch(() => null);
    try { localStorage.setItem(CHECKED_KEY, String(Date.now())); } catch (_) { /* private mode */ }
    ctx.refresh();
  });
  const installable = ready.filter((u) => u.available && !u.working && u.canInstall);
  const allBtn = installable.length > 1 ? h("button", { class: "btn primary" }, icon("download", 16), `Update all (${installable.length})`) : null;
  allBtn?.addEventListener("click", () => updateAll(ctx, installable));

  const checked = lastChecked();
  const status = ready.length
    ? h("div", { class: "upd-status attention" }, h("span", { class: "dot" }),
      h("div", {}, h("strong", {}, `${ready.length} ${ready.length === 1 ? "update" : "updates"} available`),
        h("span", {}, summaryLine(ready))))
    : h("div", { class: "upd-status ok" }, icon("check", 18),
      h("div", {}, h("strong", {}, "Everything is up to date"),
        h("span", {}, checked ? `Checked ${ago(checked)}` : "Wake, Home Assistant, add-ons and devices")));

  const out = [
    h("div", { class: "detail-head" }, h("div", { class: "grow" }, h("h1", {}, "Updates"),
      h("p", { class: "muted" }, "Keep Wake, Home Assistant and your devices current. Each update shows what changes before you install it.")),
      h("div", { class: "actions start" }, check, allBtn)),
    status,
  ];

  if (ready.length) {
    out.push(h("span", { class: "caps section-label" }, "Available"),
      h("div", { class: "upd-list" }, ready.map((u) => updateCard(ctx, u, failed[u.id]))));
  }
  if (skipped.length) {
    out.push(h("span", { class: "caps section-label" }, "Skipped"),
      h("section", { class: "card" }, h("div", { class: "list" }, skipped.map((u) => {
        const undo = h("button", { class: "btn small" }, "Undo skip");
        undo.addEventListener("click", () => service(ctx, undo, "clear_skipped", u, "It's back in Available"));
        return h("div", { class: "row" }, kindBadge(u),
          h("span", { class: "row-main" }, h("span", { class: "row-title" }, u.name),
            h("span", { class: "row-sub" }, `You skipped ${u.to}. You'll hear about the next version.`)), undo);
      }))));
  }
  if (current.length) {
    out.push(h("details", { class: "upd-current" },
      h("summary", {}, h("span", { class: "caps section-label" }, `Up to date · ${current.length}`), icon("chevron", 14)),
      h("section", { class: "card" }, h("div", { class: "list" }, current.map((u) =>
        h("div", { class: "row" }, kindBadge(u),
          h("span", { class: "row-main" }, h("span", { class: "row-title" }, u.name),
            h("span", { class: "row-sub" }, [kindWord(u), u.from].filter(Boolean).join(" · "))),
          h("span", { class: "upd-pill ok" }, "Up to date")))))));
  }
  if (!all.length) out.push(h("section", { class: "card" }, h("p", { class: "muted" }, "Nothing on this hub reports updates yet.")));

  // ---------- update history ----------
  const historyBox = h("div", {}, spinner("Loading update history…"));
  out.push(h("span", { class: "caps section-label" }, "Update history"), historyBox);
  history(hub, all).then((rows) => clear(historyBox, rows.length
    ? h("section", { class: "card" }, h("div", { class: "list" }, rows.map((r) => h("div", { class: "row" }, kindBadge(r.u),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, `${r.u.name} updated to ${r.to}`),
        h("span", { class: "row-sub" }, `${r.when.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} · ${r.when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${r.from ? ` · was ${r.from}` : ""}`)),
      r.u.kind === "addon" || r.u.kind === "wake" ? notesLink(ctx, r.u, "What's new") : null))))
    : h("section", { class: "card" }, h("p", { class: "muted" }, "No updates installed in the last 30 days."))));

  // keep progress live while something is installing
  if (all.some((u) => u.working)) {
    const t = setTimeout(() => { if (document.body.contains(status)) ctx.refresh(); }, 2500);
    ctx.onLeave(() => clearTimeout(t));
  }
  return out;
}

function summaryLine(list) {
  const counts = {};
  for (const u of list) counts[u.kind] = (counts[u.kind] || 0) + 1;
  const parts = [];
  if (counts.wake) parts.push("Wake");
  if (counts.system) parts.push("Home Assistant");
  if (counts.addon) parts.push(`${counts.addon} ${counts.addon === 1 ? "add-on" : "add-ons"}`);
  if (counts.device) parts.push(`${counts.device} ${counts.device === 1 ? "device" : "devices"}`);
  if (counts.other) parts.push(`${counts.other} other`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] || "";
}

function updateCard(ctx, u, error) {
  const go = h("button", { class: "btn primary" }, "Update");
  go.disabled = u.working || !u.canInstall;
  let backup = null;
  if (u.canBackup) {
    backup = h("input", { type: "checkbox", checked: u.kind === "system" || u.kind === "wake" });
  }
  go.addEventListener("click", () => install(ctx, u, go, backup?.checked));

  const skip = h("button", { class: "linkish" }, "Skip this version");
  skip.addEventListener("click", async () => {
    if (await confirmSheet(`Skip ${u.name} ${u.to}?`, "It moves to Skipped and stops showing as available. You can undo this, and you'll still hear about the next version.", "Skip", { danger: false })) service(ctx, skip, "skip", u, "Skipped");
  });

  const state = u.working
    ? h("span", { class: "upd-pill busy" }, u.percent != null ? `Updating · ${Math.round(u.percent)}%` : "Updating…")
    : h("span", { class: "upd-pill new" }, "Update available");
  return h("section", { class: `card upd-card${u.kind === "wake" ? " is-wake" : ""}` },
    h("div", { class: "upd-top" }, kindBadge(u),
      h("div", { class: "grow" },
        h("div", { class: "upd-name" }, u.name),
        h("div", { class: "upd-ver" }, state, h("span", {}, versions(u)))),
      u.working ? null : go),
    u.working ? h("div", { class: "upd-bar" }, h("i", { style: { width: `${u.percent != null ? Math.max(4, u.percent) : 30}%` }, class: u.percent == null ? "indet" : "" })) : null,
    u.working && u.kind === "system" ? h("p", { class: "muted small" }, "Home Assistant restarts to finish. Wake reconnects by itself.") : null,
    u.summary ? h("p", { class: "upd-summary" }, u.summary) : null,
    error ? h("div", { class: "upd-error" }, icon("alert", 16), h("span", {}, `Last try didn't work: ${error}`), logLink(ctx, u)) : null,
    u.working ? null : h("div", { class: "upd-links" },
      notesLink(ctx, u, "What's new"),
      backup ? h("label", { class: "check" }, backup, h("span", {}, "Back up first")) : null,
      u.kind === "addon" || u.kind === "wake" || u.kind === "system" ? logLink(ctx, u) : null,
      h("span", { class: "grow" }), skip));
}

function notesLink(ctx, u, label) {
  const b = h("button", { class: "linkish" }, icon("doc", 14), label);
  b.addEventListener("click", () => releaseNotes(ctx, u));
  return b;
}
function logLink(ctx, u) {
  const b = h("button", { class: "linkish" }, icon("info", 14), "Show log");
  b.addEventListener("click", () => {
    if (u.kind === "addon" || u.kind === "wake") return logSheet(ctx.hub, `${u.name} log`, [`/api/hassio/addons/${u.slug}/logs/latest?lines=400`, `/api/hassio/addons/${u.slug}/logs`]);
    if (u.slug === "home_assistant_os") return logSheet(ctx.hub, "System log", ["/api/hassio/host/logs/latest?lines=400", "/api/hassio/host/logs"]);
    if (u.slug === "home_assistant_supervisor") return logSheet(ctx.hub, "Supervisor log", ["/api/hassio/supervisor/logs/latest?lines=400", "/api/hassio/supervisor/logs"]);
    return logSheet(ctx.hub, "Home Assistant log", ["/api/hassio/core/logs/latest?lines=400", "/api/hassio/core/logs"]);
  });
  return b;
}

// "What's new": the release notes Home Assistant has for this update, or the add-on's changelog.
async function releaseNotes(ctx, u) {
  const s = sheet(`What's new in ${u.name}`, { wide: true });
  s.body.append(spinner("Loading…"));
  let text = null;
  if (u.hasNotes) text = await ctx.hub.ws("update/release_notes", { entity_id: u.id }).catch(() => null);
  if (!text && u.slug && !ctx.hub.demo) {
    try {
      const res = await fetch(`${ctx.hub.base}/api/hassio/addons/${u.slug}/changelog`, { headers: { Authorization: `Bearer ${await ctx.hub.accessToken()}`, Accept: "text/plain" } });
      if (res.ok) text = await res.text();
    } catch (_) { /* no changelog */ }
  }
  const body = [h("p", { class: "muted" }, [kindWord(u), versions(u)].filter(Boolean).join(" · "))];
  if (u.summary && !text) body.push(h("p", {}, u.summary));
  if (text) body.push(notesView(u.available && u.from ? trimToNew(text, u.from) : text));
  if (!text && !u.summary) body.push(h("p", { class: "muted" }, "There are no notes for this version."));
  if (u.url) body.push(h("p", {}, h("a", { href: u.url, target: "_blank", rel: "noopener noreferrer" }, "Full release notes ↗")));
  clear(s.body, ...body);
}

// A changelog lists every version; show only the ones newer than what's installed.
function trimToNew(text, installed) {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^#{1,4}\s/.test(l) && l.replace(/^#+\s*v?/, "").trim().startsWith(installed));
  return at > 0 ? lines.slice(0, at).join("\n").trim() : text;
}

// Markdown release notes as plain elements (nothing in them can run): headings, bullets, bold, links.
function notesView(text) {
  const box = h("div", { class: "notes" });
  let list = null;
  for (const raw of String(text).replace(/\r/g, "").split("\n").slice(0, 400)) {
    const line = raw.trimEnd();
    if (!line.trim()) { list = null; continue; }
    const head = line.match(/^#{1,6}\s+(.*)/);
    const item = line.match(/^(\s*)[-*+]\s+(.*)/);
    if (head) { list = null; box.append(h("h3", {}, ...inline(head[1]))); }
    else if (item) {
      if (!list) { list = h("ul", {}); box.append(list); }
      list.append(h("li", { class: item[1].length >= 2 ? "sub" : "" }, ...inline(item[2])));
    } else { list = null; box.append(h("p", {}, ...inline(line))); }
  }
  return box;
}
function inline(text) {
  const out = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|`([^`]+)`/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(h("strong", {}, m[1]));
    else if (m[2]) out.push(h("a", { href: m[3], target: "_blank", rel: "noopener noreferrer" }, m[2]));
    else out.push(h("code", {}, m[4]));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

async function service(ctx, btn, name, u, done) {
  busy(btn, true);
  try { await ctx.hub.ws("call_service", { domain: "update", service: name, service_data: { entity_id: u.id } }); toast(done); ctx.refresh(); }
  catch (e) { busy(btn, false); toast(e.message, "error"); }
}

// Install one update. Wake Gateway serves this page, so updating it drops the connection on
// purpose: Wake waits for it to come back and reloads. Home Assistant restarts to finish its own.
async function install(ctx, u, btn, backup) {
  const errors = ERRORS;
  delete errors[u.id];
  if (u.kind === "wake") return installWake(ctx, u, backup);
  busy(btn, true, "Starting…");
  const data = { entity_id: u.id };
  if (backup) data.backup = true;
  const call = ctx.hub.ws("call_service", { domain: "update", service: "install", service_data: data });
  setTimeout(() => ctx.refresh(), 1500); // show progress while it installs
  try {
    await call;
    toast(`${u.name} is up to date`);
  } catch (e) {
    const msg = String(e?.message || e);
    if (u.kind === "system" && /connect|closed|lost/i.test(msg)) toast("Home Assistant is restarting to finish the update");
    else { errors[u.id] = msg; toast(`${u.name} didn't update`, "error"); }
  }
  ctx.refresh();
}

async function installWake(ctx, u, backup) {
  const s = sheet("Updating Wake");
  s.body.append(spinner(`Installing ${u.name} ${u.to || ""}. Wake restarts and this page reloads by itself, usually within a minute.`));
  const data = { entity_id: u.id };
  if (backup) data.backup = true;
  try { await ctx.hub.ws("call_service", { domain: "update", service: "install", service_data: data }); } catch (_) { /* the restart cuts the connection: expected */ }
  if (ctx.hub.demo) { s.close(); toast(`${u.name} is up to date`); ctx.refresh(); return; }
  await waitForWake();
  location.reload();
}

// Update everything, one at a time: devices and add-ons first, then Home Assistant, then Wake.
async function updateAll(ctx, list) {
  const order = [...list].sort((a, b) => ({ device: 0, other: 0, addon: 1, system: 2, wake: 3 }[a.kind] - { device: 0, other: 0, addon: 1, system: 2, wake: 3 }[b.kind]));
  const ok = await confirmSheet(`Install ${order.length} updates?`,
    `${order.map((u) => `${u.name} ${u.to || ""}`.trim()).join(", ")}. Devices may restart, and Home Assistant restarts to finish its own update. Home Assistant and Wake are backed up first where possible.`,
    "Update all", { danger: false });
  if (!ok) return;
  const s = sheet("Updating");
  const line = h("p", {});
  s.body.append(spinner(""), line);
  const errors = ERRORS;
  for (const [i, u] of order.entries()) {
    line.textContent = `${i + 1} of ${order.length}: ${u.name}`;
    if (u.kind === "wake") { s.close(); return installWake(ctx, u, u.canBackup); }
    const data = { entity_id: u.id };
    if (u.canBackup && u.kind === "system") data.backup = true;
    try { await ctx.hub.ws("call_service", { domain: "update", service: "install", service_data: data }); delete errors[u.id]; }
    catch (e) {
      const msg = String(e?.message || e);
      if (u.kind === "system" && /connect|closed|lost/i.test(msg)) continue;
      errors[u.id] = msg;
    }
  }
  s.close();
  const bad = order.filter((u) => errors[u.id]).length;
  toast(bad ? `${bad} didn't update. See below.` : "Everything is up to date", bad ? "error" : "ok");
  ctx.refresh();
}

// What was updated in the last 30 days, from Home Assistant's history of installed versions.
async function history(hub, all) {
  if (!all.length) return [];
  const byId = new Map(all.map((u) => [u.id, u]));
  const start = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  const res = await hub.ws("history/history_during_period", {
    start_time: start, entity_ids: [...byId.keys()], include_start_time_state: true,
    significant_changes_only: false, minimal_response: false, no_attributes: false,
  }).catch(() => null);
  if (!res) return [];
  const rows = [];
  for (const [id, list] of Object.entries(res)) {
    let prev = null;
    for (const s of list || []) {
      const v = s.a?.installed_version ?? s.attributes?.installed_version;
      const t = s.lu ?? s.lc ?? (s.last_updated ? Date.parse(s.last_updated) / 1000 : null);
      if (v && prev && v !== prev && t) rows.push({ u: byId.get(id), from: prev, to: v, when: new Date(t * 1000) });
      if (v) prev = v;
    }
  }
  return rows.filter((r) => r.u).sort((a, b) => b.when - a.when).slice(0, 25);
}
