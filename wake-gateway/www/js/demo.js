// Wake setup — pretend hub for trying the site without Home Assistant.
// Same interface as Hub in ha.js. Nothing here talks to a network.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function hsToRgb([hue, sat]) {
  const s = sat / 100, f = (n) => { const k = (n + hue / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
function rgbToHs([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hue = 0;
  if (d) hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round((hue * 60 + 360) % 360), mx ? Math.round((d / mx) * 100) : 0];
}
let nextId = 100;
const uid = (p) => `${p}_${nextId++}`;

export class DemoHub {
  constructor({ fresh = false, signedOut = false } = {}) {
    this.demo = true;
    this.base = "demo";
    this.fresh = fresh;
    this._signedOutStart = signedOut;
    // Like a real hub, a sign-in made in this tab survives a reload.
    this._loggedIn = !fresh && (!signedOut || !!sessionStorage.getItem("wakeDemoSignedIn")) && !sessionStorage.getItem("wakeDemoSignedOut");
    this._screenUser = sessionStorage.getItem("wakeDemoScreenUser") === "1";
    window.__wakeDemoHub = this;   // for tests: lets a test play "the Wake app changed something"
    this._eventSubs = [];
    this._flows = new Map();
    this._appCreds = [];
    this.state = seed(fresh);
    if (!fresh) enrich(this.state);
    this._states = new Map();
    this._exposed = {};
    this._zones = [{ id: "work", name: "Work", latitude: 41.89, longitude: -87.62, radius: 150, passive: false, icon: "mdi:briefcase" }];
    this._tags = [{ id: "f2e1", name: "Front door tag", last_scanned: new Date(Date.now() - 864e5).toISOString() }];
    this._addons = [
      { name: "File editor", slug: "core_configurator", state: "started", version: "5.8.0", update_available: false },
      { name: "Samba share", slug: "core_samba", state: "started", version: "12.3.2", version_latest: "12.4.0", update_available: true },
      { name: "Zigbee2MQTT", slug: "zigbee2mqtt", state: "stopped", version: "2.1.1", update_available: false },
    ];
    this._mfa = false;
    this._tokens = [
      { id: "t1", type: "normal", client_id: "https://wake.local/", client_name: null, is_current: true, created_at: new Date(Date.now() - 2 * 864e5).toISOString(), last_used_at: new Date().toISOString(), last_used_ip: "192.168.1.24" },
      { id: "t2", type: "normal", client_id: "https://home-assistant.io/iOS", client_name: "Jason's iPhone", is_current: false, created_at: new Date(Date.now() - 40 * 864e5).toISOString(), last_used_at: new Date(Date.now() - 3600e3).toISOString(), last_used_ip: "192.168.1.31" },
      { id: "t3", type: "normal", client_id: "https://wake.local/", client_name: "Old laptop", is_current: false, created_at: new Date(Date.now() - 120 * 864e5).toISOString(), last_used_at: new Date(Date.now() - 64 * 864e5).toISOString(), last_used_ip: "192.168.1.40" },
      { id: "t4", type: "long_lived_access_token", client_id: null, client_name: "Kitchen wall panel", is_current: false, created_at: new Date(Date.now() - 20 * 864e5).toISOString(), last_used_at: new Date(Date.now() - 60e3).toISOString() },
    ];
    this._backups = [{ backup_id: "b1", name: "Automatic backup 2026.11.3", date: new Date(Date.now() - 864e5).toISOString(), size: 398.2 }];
    this._logs = [
      { name: "homeassistant.components.ecobee", message: ["Timed out connecting to ecobee servers"], level: "WARNING", source: ["components/ecobee/__init__.py", 88], timestamp: Date.now() / 1000 - 600, count: 4, exception: "" },
      { name: "homeassistant.components.zha", message: ["Device 00:15:8d did not respond"], level: "ERROR", source: ["components/zha/core/device.py", 412], timestamp: Date.now() / 1000 - 3600, count: 1, exception: "" },
    ];
    this._issues = [{ domain: "ecobee", issue_id: "deprecated_yaml", severity: "warning", translation_key: "deprecated_yaml", ignored: false, is_fixable: false, learn_more_url: "https://www.home-assistant.io/integrations/ecobee/", breaks_in_ha_version: "2027.3" },
      { domain: "homeassistant", issue_id: "integration_not_found", severity: "warning", translation_key: "integration_not_found", translation_placeholders: { domain: "old_weather" }, ignored: false, is_fixable: true }];
    this._analytics = { base: true, usage: false, statistics: false, diagnostics: false };
    for (const e of this.state.entities) if (["light", "switch", "lock", "climate", "cover", "fan"].includes(e.entity_id.split(".")[0])) this._exposed[e.entity_id] = { conversation: true };
    for (const f of this.state.discovered) this._flows.set(f.flow_id, f);
  }

  get loggedIn() { return this._loggedIn; }
  async accessToken() { return "demo"; }
  async logout() { this._loggedIn = false; sessionStorage.removeItem("wakeDemoSignedIn"); if (this._signedOutStart) sessionStorage.setItem("wakeDemoSignedOut", "1"); }

  async startLogin() {
    return { type: "form", flow_id: "login", step_id: "init", data_schema: [{ name: "username" }, { name: "password" }] };
  }
  async loginStep({ username, password }) {
    await wait(300);
    if (!username || !password) return { type: "form", step_id: "init", errors: { base: "invalid_auth" } };
    this._loggedIn = true;
    this._screenUser = username.startsWith("screen_");
    sessionStorage.removeItem("wakeDemoSignedOut");
    sessionStorage.setItem("wakeDemoSignedIn", "1");
    sessionStorage.setItem("wakeDemoScreenUser", this._screenUser ? "1" : "0");   // a wall screen's own account isn't an admin
    return { type: "create_entry", result: "demo-code" };
  }
  login(u, p) { return this.loginStep({ username: u, password: p }); }

  async onboardingStatus() {
    const done = !this.fresh;
    return ["user", "core_config", "analytics", "integration"].map((step) => ({
      step,
      done: step === "user" ? done || this.state.users.some((u) => u.is_owner) : done,
    }));
  }
  async onboardOwner({ name, username }) {
    await wait(400);
    this.state.users.unshift({
      id: uid("user"), name, username, is_owner: true, is_active: true, local_only: false,
      system_generated: false, group_ids: ["system-admin"], credentials: [{ type: "homeassistant" }],
    });
    this._loggedIn = true;
  }
  async onboardHome(core) { await wait(300); Object.assign(this.state.config, core || {}); }
  async onboardFinish() { await wait(200); this.fresh = false; }

  async callService(domain, service, data) { return this.ws("call_service", { domain, service, service_data: data }); }

  // Connection status, like Hub.onStatus. window.__wakeDemoDrop(ms) pretends the hub went away.
  onStatus(cb) {
    this._statusCbs = [...(this._statusCbs || []), cb];
    // For tests: the hub stops accepting this sign-in (like a screen removed in Settings).
    window.__wakeDemoSignOut = () => { this._loggedIn = false; sessionStorage.setItem("wakeDemoSignedOut", "1"); sessionStorage.removeItem("wakeDemoSignedIn"); for (const f of this._statusCbs) f("signedout"); };
    window.__wakeDemoDrop = (ms = 6000) => {
      this._down = true;
      for (const f of this._statusCbs) f("down");
      setTimeout(() => { this._down = false; for (const f of this._statusCbs) f("up"); }, ms);
    };
  }
  // Screen setup: a pretend gateway store, shared between tabs of this browser.
  async pairPut(id, blob) {
    await wait(200);
    const all = JSON.parse(localStorage.getItem("wakeDemoPairs") || "{}");
    all[id] = blob;
    localStorage.setItem("wakeDemoPairs", JSON.stringify(all));
  }
  async pairGet(id) {
    const all = JSON.parse(localStorage.getItem("wakeDemoPairs") || "{}");
    const v = all[id] ?? null;
    if (v) { delete all[id]; localStorage.setItem("wakeDemoPairs", JSON.stringify(all)); }
    return v;
  }

  // ---------- WebSocket commands ----------
  async ws(type, d = {}) {
    await wait(120);
    const s = this.state;
    switch (type) {
      case "get_config": return { ...s.config };
      case "auth/current_user": {
        const u = s.users.find((x) => x.is_owner) || s.users[0];
        if (this._screenUser) return { id: "screen", name: "Wall screen", is_owner: false, is_admin: false, mfa_modules: [] };
        return { id: u.id, name: u.name, is_owner: u.is_owner, is_admin: true,
          mfa_modules: [{ id: "totp", name: "Authenticator app", enabled: !!this._mfa }] };
      }
      case "auth/refresh_tokens": return this._tokens.map((t) => ({ ...t }));
      case "auth/delete_refresh_token": this._tokens = this._tokens.filter((t) => t.id !== d.refresh_token_id); return null;
      case "auth/delete_all_refresh_tokens": this._tokens = this._tokens.filter((t) => t.is_current || t.type !== (d.token_type || t.type)); return null;
      case "auth/depose_mfa": this._mfa = false; return null;
      case "auth/setup_mfa": {
        if (!d.flow_id) return { type: "form", flow_id: "mfa1", step_id: "init", data_schema: [{ name: "code", type: "string" }],
          description_placeholders: { code: "JBSW Y3DP EHPK 3PXP", url: "otpauth://totp/Wake:demo?secret=JBSWY3DPEHPK3PXP",
            qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM9 2h2v2H9zM9 9h3v3H9zM15 10h2v2h-2zM10 15h2v4h-2zM16 16h3v3h-3z" fill="#000"/><path d="M2 2h3v3H2zM16 2h3v3h-3zM2 16h3v3H2z" fill="#fff"/></svg>' } };
        if (d.user_input?.code === "000000") return { type: "form", flow_id: "mfa1", step_id: "init", errors: { base: "invalid_code" } };
        this._mfa = true;
        return { type: "create_entry" };
      }
      case "config/core/update": Object.assign(s.config, d); return null;
      case "config/area_registry/list": return s.areas.map((a) => ({ ...a }));
      case "config/area_registry/create": {
        if (s.areas.some((a) => a.name.toLowerCase() === d.name.toLowerCase())) throw err("The name is already in use");
        const a = { area_id: slug(d.name), name: d.name, floor_id: d.floor_id || null, icon: null, labels: [] };
        s.areas.push(a); return a;
      }
      case "config/area_registry/update": {
        const a = s.areas.find((x) => x.area_id === d.area_id); Object.assign(a, strip(d, "area_id")); return a;
      }
      case "config/area_registry/delete":
        s.areas = s.areas.filter((x) => x.area_id !== d.area_id);
        s.devices.forEach((dev) => { if (dev.area_id === d.area_id) dev.area_id = null; });
        return null;
      case "config/floor_registry/list": return s.floors.map((f) => ({ ...f }));
      case "config/floor_registry/create": {
        const f = { floor_id: slug(d.name), name: d.name, level: d.level ?? null, icon: null, aliases: [] };
        s.floors.push(f); return f;
      }
      case "config/floor_registry/delete":
        s.floors = s.floors.filter((x) => x.floor_id !== d.floor_id);
        s.areas.forEach((a) => { if (a.floor_id === d.floor_id) a.floor_id = null; });
        return null;
      case "config/label_registry/list": return s.labels.map((l) => ({ ...l }));
      case "config/label_registry/update": {
        const l = s.labels.find((x) => x.label_id === d.label_id); Object.assign(l, strip(d, "label_id")); return l;
      }
      case "config/label_registry/delete": s.labels = s.labels.filter((x) => x.label_id !== d.label_id); return null;
      case "config/label_registry/create": {
        const l = { label_id: slug(d.name), name: d.name, icon: d.icon, color: d.color };
        s.labels.push(l); return l;
      }
      case "config/entity_registry/list": return s.entities.map((e) => ({ ...e }));
      case "get_states": return [
        ...s.entities.filter((e) => !e.disabled_by).map((e) => ({ ...this._stateOf(e), attributes: { ...this._stateOf(e).attributes, friendly_name: this._friendly(e) } })),
        ...s.legacy,
      ];
      case "config/entity_registry/remove": {
        s.entities = s.entities.filter((x) => x.entity_id !== d.entity_id);
        this._states.delete(d.entity_id);
        return null;
      }
      case "homeassistant/expose_entity/list": return { exposed_entities: this._exposed };
      case "homeassistant/expose_entity":
        for (const id of d.entity_ids) this._exposed[id] = { ...(this._exposed[id] || {}), conversation: d.should_expose };
        return null;
      case "config/entity_registry/update": {
        const e = s.entities.find((x) => x.entity_id === d.entity_id);
        if (!e) throw err("Entity not found");
        if (d.new_entity_id && d.new_entity_id !== d.entity_id) {
          if (s.entities.some((x) => x.entity_id === d.new_entity_id)) throw err("Entity ID is already in use");
          const st = this._stateOf(e);
          this._states.delete(e.entity_id);
          e.entity_id = d.new_entity_id;
          this._states.set(e.entity_id, { ...st, entity_id: e.entity_id });
          if (this._exposed[d.entity_id]) { this._exposed[d.new_entity_id] = this._exposed[d.entity_id]; delete this._exposed[d.entity_id]; }
        }
        const rest = { ...d };
        delete rest.new_entity_id;
        delete rest.entity_id;
        Object.assign(e, rest);
        return { entity_entry: e };
      }
      case "config/device_registry/list": return s.devices.map((x) => ({ ...x, labels: [...x.labels] }));
      case "config/device_registry/update": {
        const dev = s.devices.find((x) => x.id === d.device_id); Object.assign(dev, strip(d, "device_id")); return dev;
      }
      case "config_entries/get": return s.entries.map((e) => ({ supports_options: true, supports_reconfigure: false, pref_disable_new_entities: false, pref_disable_polling: false, num_subentries: 0, supported_subentry_types: {}, ...e }));
      case "config_entries/update": {
        const e = s.entries.find((x) => x.entry_id === d.entry_id);
        for (const k of ["title", "pref_disable_new_entities", "pref_disable_polling"]) if (k in d) e[k] = d[k];
        return { config_entry: { ...e }, require_restart: false };
      }
      case "config_entries/disable": {
        const e = s.entries.find((x) => x.entry_id === d.entry_id);
        e.disabled_by = d.disabled_by; e.state = d.disabled_by ? "not_loaded" : "loaded";
        return { require_restart: false };
      }
      case "config_entries/subentries/list":
        if (d.entry_id !== "entry_openai") return [];
        return (this._subs ||= [
          { subentry_id: "sub1", subentry_type: "conversation", title: "Kitchen assistant", unique_id: null },
          { subentry_id: "sub2", subentry_type: "ai_task_data", title: "Photo descriptions", unique_id: null },
        ]).map((x) => ({ ...x }));
      case "config_entries/subentries/delete": {
        this._subs = (this._subs || []).filter((x) => x.subentry_id !== d.subentry_id);
        const e = s.entries.find((x) => x.entry_id === d.entry_id); e.num_subentries = this._subs.length; return null;
      }
      case "manifest/get": return DEMO_MANIFESTS[d.integration] || { domain: d.integration, name: d.integration, iot_class: "local_polling", is_built_in: true, documentation: `https://www.home-assistant.io/integrations/${d.integration}` };
      case "diagnostics/list": return ["zha", "shelly", "sonos", "ecobee", "lutron_caseta"].map((dm) => ({ domain: dm, handlers: { config_entry: true, device: true } }));
      case "logger/log_info": return Object.entries(this._log || {}).map(([domain, level]) => ({ domain, level }));
      case "logger/integration_log_level": (this._log ||= {})[d.integration] = d.level === "DEBUG" ? 10 : 0; return null;
      case "config_entries/flow/progress":
        return [...this._flows.values()].filter((f) => f.context?.source !== "user").map((f) => ({
          flow_id: f.flow_id, handler: f.handler, context: f.context, step_id: f.step_id,
        }));
      case "config/auth/list": return s.users.map((u) => ({ ...u }));
      case "config/auth/create": {
        const u = {
          id: uid("user"), name: d.name, username: null, is_owner: false, is_active: true,
          local_only: !!d.local_only, system_generated: false, group_ids: d.group_ids || ["system-users"], credentials: [],
        };
        s.users.push(u); return { user: u };
      }
      case "config/auth_provider/homeassistant/create": {
        if (s.users.some((u) => u.username === d.username)) throw err("Username already exists");
        const u = s.users.find((x) => x.id === d.user_id); u.username = d.username; u.credentials = [{ type: "homeassistant" }];
        return null;
      }
      case "config/auth/update": {
        const u = s.users.find((x) => x.id === d.user_id); Object.assign(u, strip(d, "user_id")); return { user: u };
      }
      case "config/auth/delete": s.users = s.users.filter((u) => u.id !== d.user_id); return null;
      case "config/auth_provider/homeassistant/admin_change_password": return null;
      case "person/create": return { id: uid("person"), ...d };
      case "application_credentials/list": return this._appCreds;
      case "application_credentials/create": {
        const c = { id: uid("cred"), ...d }; this._appCreds.push(c); return c;
      }
      case "call_service": this._service(d.domain, d.service, d.service_data || {}); return { context: {} };
      case "update/release_notes": return DEMO_UPDATES[d.entity_id]?.notes || null;
      case "history/history_during_period": {
        const out = {};
        const day = 86400;
        const t = Date.now() / 1000;
        const hist = { "update.wake_gateway_update": [["1.1.2", 9 * day], ["1.1.3", 2 * day]], "update.island_pendants_firmware": [["1.4.0", 25 * day], ["1.4.2", 12 * day]] };
        for (const id of d.entity_ids || []) if (hist[id]) out[id] = hist[id].map(([v, ago]) => ({ s: "off", a: { installed_version: v }, lu: t - ago }));
        return out;
      }
      case "integration/descriptions": return { core: { integration: DESCRIPTIONS }, custom: { integration: {} } };
      case "frontend/get_translations": return { resources: STRINGS };
      case "unsubscribe_events": return null;
      case "config/entity_registry/get": {
        const e = s.entities.find((x) => x.entity_id === d.entity_id);
        if (!e) throw err("Entity not found");
        return { ...e, unique_id: e.unique_id || e.entity_id.split(".")[1] };
      }
      case "zone/list": return this._zones;
      case "zone/create": { const z = { id: uid("zone"), ...d }; this._zones.push(z); return z; }
      case "zone/update": { const z = this._zones.find((x) => x.id === d.zone_id); Object.assign(z, strip(d, "zone_id")); return z; }
      case "zone/delete": this._zones = this._zones.filter((x) => x.id !== d.zone_id); return null;
      case "tag/list": return this._tags;
      case "tag/delete": this._tags = this._tags.filter((x) => x.id !== d.tag_id); return null;
      case "blueprint/list":
        return d.domain === "automation" ? {
          "homeassistant/motion_light.yaml": { metadata: { name: "Motion-activated light", description: "Turn on a light when motion is detected." } },
          "homeassistant/notify_leaving_zone.yaml": { metadata: { name: "Zone notification", description: "Send a notification when someone leaves a zone." } },
        } : { "homeassistant/confirmable_notification.yaml": { metadata: { name: "Confirmable notification", description: "Ask a question and act on the answer." } } };
      case "lovelace/dashboards/list": return [{ id: "energy", url_path: "dashboard-energy", title: "Energy", require_admin: false }, { id: "map", url_path: "map", title: "Map", require_admin: false }];
      case "supervisor/api": {
        if (d.endpoint === "/addons") return { addons: this._addons };
        if (d.endpoint === "/store") return {
          repositories: [{ slug: "core", name: "Official add-ons" }, { slug: "a0d7b954", name: "Community add-ons" }],
          addons: [
            { slug: "core_samba", name: "Samba share", description: "Open the hub's files from your computer.", repository: "core", installed: this._addons.some((x) => x.slug === "core_samba"), available: true },
            { slug: "core_mosquitto", name: "Mosquitto broker", description: "An MQTT broker for devices that talk MQTT.", repository: "core", installed: this._addons.some((x) => x.slug === "core_mosquitto"), available: true },
            { slug: "core_letsencrypt", name: "Let's Encrypt", description: "Get a free HTTPS certificate for your hub's address.", repository: "core", installed: false, available: true },
            { slug: "a0d7b954_zigbee2mqtt", name: "Zigbee2MQTT", description: "Zigbee devices through MQTT.", repository: "a0d7b954", installed: false, available: true },
          ] };
        const st = d.endpoint.match(/^\/store\/addons\/([^/]+)\/(install|update)$/);
        if (d.endpoint === "/store/reload") return {};
        if (st && st[2] === "update") { const a = this._addons.find((x) => x.slug === st[1]); if (a) Object.assign(a, { version: a.version_latest || a.version, update_available: false }); return {}; }
        if (st) { if (st[2] === "install") this._addons.push({ slug: st[1], name: st[1].replace(/^core_|^a0d7b954_/, "").replace(/_/g, " "), state: "stopped", version: "1.0.0", description: "" }); return {}; }
        const un = d.endpoint.match(/^\/addons\/([^/]+)\/(uninstall|restart)$/);
        if (un) { if (un[2] === "uninstall") this._addons = this._addons.filter((x) => x.slug !== un[1]); return {}; }
        const m = d.endpoint.match(/^\/addons\/([^/]+)\/(start|stop)$/);
        if (m) { const a = this._addons.find((x) => x.slug === m[1]); a.state = m[2] === "start" ? "started" : "stopped"; return {}; }
        throw err("Unknown add-on call");
      }
      case "backup/info": return { backups: this._backups, backing_up: false };
      case "backup/config/info": return { config: JSON.parse(JSON.stringify(this._backupCfg ||= { create_backup: { agent_ids: [], password: null }, schedule: { recurrence: "never" }, retention: { copies: null }, automatic_backups_configured: false })) };
      case "backup/agents/info": return { agents: [{ agent_id: "hassio.local" }] };
      case "backup/config/update": { const c = this._backupCfg ||= {}; for (const k of ["create_backup", "schedule", "retention", "automatic_backups_configured"]) if (k in d) c[k] = d[k]; return null; }
      case "zwave_js/stop_inclusion": return true;
      case "zwave_js/grant_security_classes":
        setTimeout(() => this._zwave?.cb({ event: "validation dsk entry", dsk: "-34521-40211-..." }), 600);
        return null;
      case "zwave_js/validate_dsk_and_enter_pin": {
        if (d.pin !== "12345") { setTimeout(() => this._zwave?.cb({ event: "inclusion failed" }), 500); return null; }
        setTimeout(() => {
          const dev = newDevice("Yale", "Assure Lock 2", "Front door lock", "zwave_js");
          this.state.devices.push(dev);
          this.state.entities.push(entity("lock", "front_door_lock", dev.id, "zwave_js", null));
          this._emit("device_registry_updated", { action: "create", device_id: dev.id });
          this._zwave?.cb({ event: "interview completed" });
        }, 1200);
        return null;
      }
      case "backup/delete": this._backups = this._backups.filter((b) => b.backup_id !== d.backup_id); return null;
      case "backup/restore": return null;
      case "get_services": return { notify: { notify: {}, mobile_app_jasons_iphone: {}, persistent_notification: {} }, light: { turn_on: {}, turn_off: {} } };
      case "backup/generate_with_automatic_settings":
        this._backups.unshift({ backup_id: uid("bk"), name: `Automatic backup ${new Date().toLocaleDateString()}`, date: new Date().toISOString(), size: 412.6 });
        return {};
      case "system_log/list": return this._logs;
      case "repairs/list_issues": return { issues: this._issues };
      case "repairs/ignore_issue": { const i = this._issues.find((x) => x.issue_id === d.issue_id); i.ignored = d.ignore; return null; }
      case "analytics": return { preferences: this._analytics, onboarded: true };
      case "analytics/preferences": Object.assign(this._analytics, d.preferences); return { preferences: this._analytics };
      case "assist_pipeline/pipeline/list": return { pipelines: [{ id: "p1", name: "Home Assistant", language: "en" }], preferred_pipeline: "p1" };
      default: {
        const m = type.match(/^(input_boolean|input_button|input_number|input_text|input_select|input_datetime|counter|timer)\/(create|delete)$/);
        if (m && m[2] === "create") {
          const obj = slug(d.name);
          const e = { ...entity(m[1], obj, null, m[1], null, d.name), config_entry_id: null, unique_id: obj };
          s.entities.push(e);
          // Numbers and lists start with a value, like Home Assistant's.
          if (m[1] === "input_number") this._states.set(`input_number.${obj}`, { entity_id: `input_number.${obj}`, state: String(d.initial ?? d.min ?? 0), attributes: { min: d.min, max: d.max, step: d.step, mode: d.mode, unit_of_measurement: d.unit_of_measurement, friendly_name: d.name }, last_changed: new Date().toISOString() });
          const mk = (state) => this._states.set(`${m[1]}.${obj}`, { entity_id: `${m[1]}.${obj}`, state, attributes: { friendly_name: d.name, ...(d.max ? { max: d.max } : {}) }, last_changed: new Date().toISOString() });
          if (m[1] === "input_text") mk(d.initial ?? "");
          if (m[1] === "input_datetime") mk(d.initial ?? "00:00:00");
          if (m[1] === "input_button") mk("unknown");
          if (m[1] === "input_select") this._states.set(`input_select.${obj}`, { entity_id: `input_select.${obj}`, state: d.initial ?? d.options[0], attributes: { options: d.options, friendly_name: d.name }, last_changed: new Date().toISOString() });
          return { id: obj, ...d };
        }
        if (m && m[2] === "delete") {
          const id = d[`${m[1]}_id`];
          s.entities = s.entities.filter((x) => !(x.entity_id === `${m[1]}.${id}`));
          return null;
        }
        throw err(`Demo hub doesn't know ${type}`);
      }
    }
  }

  async subscribe(type, data, cb) {
    const sub = { type, data, cb };
    this._eventSubs.push(sub);
    if (type === "zha/devices/permit") {
      // Pretend someone pressed the pairing button on a switch.
      setTimeout(() => {
        if (!this._eventSubs.includes(sub)) return;
        const dev = newDevice("Aqara", "Wall Switch H1", "Aqara wall switch", "zha");
        this.state.devices.push(dev);
        this.state.entities.push(entity("switch", "aqara_wall_switch", dev.id, "zha", null));
        this._emit("device_registry_updated", { action: "create", device_id: dev.id });
      }, 3500);
    }
    if (type === "zwave_js/add_node") {
      // Pretend a secure Z-Wave lock was put in pairing mode.
      this._zwave = sub;
      setTimeout(() => cb({ event: "inclusion started" }), 300);
      setTimeout(() => this._eventSubs.includes(sub) && cb({ event: "node found" }), 2500);
      setTimeout(() => this._eventSubs.includes(sub) && cb({ event: "grant security classes", requested_grant: { securityClasses: [0, 7], clientSideAuth: false } }), 3200);
    }
    return async () => { this._eventSubs = this._eventSubs.filter((x) => x !== sub); };
  }
  subscribeEvents(eventType, cb) { return this.subscribe("subscribe_events", { event_type: eventType }, cb); }
  _emit(eventType, data) {
    for (const s of this._eventSubs) {
      if (s.type === "subscribe_events" && s.data.event_type === eventType) s.cb({ event_type: eventType, data });
    }
  }

  // ---------- Config flows ----------
  async flowHandlers() { return Object.keys(DESCRIPTIONS); }
  async removeEntry(id) {
    await wait(200);
    const conv = this.state.entities.find((e) => e.config_entry_id === id && e.platform === "switch_as_x");
    if (conv) {
      this.state.entities = this.state.entities.filter((e) => e !== conv);
      const src = this.state.entities.find((e) => e.entity_id === conv.source);
      if (src) src.hidden_by = null;
    }
    this.state.entries = this.state.entries.filter((e) => e.entry_id !== id);
    this.state.devices = this.state.devices.filter((d) => !d.config_entries.includes(id));
    return { require_restart: false };
  }
  async rest(method, path, body) {
    await wait(200);
    this._routines = this._routines || {};
    const cfg = path.match(/^\/api\/config\/(automation|script)\/config\/(.+)$/);
    if (cfg && method === "GET") {
      const [, domain, rawId] = cfg;
      const id = decodeURIComponent(rawId);
      if (this._routines[`${domain}/${id}`]) return JSON.parse(JSON.stringify(this._routines[`${domain}/${id}`]));
      const e = this.state.entities.find((x) => x.entity_id.startsWith(`${domain}.`) && (this._stateOf(x).attributes?.id === id || x.entity_id === `${domain}.${id}`));
      if (!e) throw err("Not found");
      const name = this._friendly(e) || e.entity_id;
      return domain === "script"
        ? { alias: name, sequence: [{ action: "light.turn_off", target: { entity_id: "light.ceiling_lights" } }, { delay: "00:05:00" }, { action: "scene.turn_on", target: { entity_id: "scene.movie_night" } }], mode: "single" }
        : { id, alias: name, description: "", mode: "single",
          triggers: [{ trigger: "sun", event: "sunset", offset: "-00:30:00" }, { trigger: "state", entity_id: "binary_sensor.front_door_door", to: "on", for: "00:10:00" }],
          conditions: [{ condition: "time", weekday: ["mon", "tue", "wed", "thu", "fri"] }, { condition: "template", value_template: "{{ true }}" }],
          actions: [{ action: "light.turn_on", target: { entity_id: "light.porch_dimmer" }, data: { brightness_pct: 60 } }, { delay: "00:30:00" }, { action: "notify.mobile_app_jasons_iphone", data: { message: "Porch light is on" } }, { choose: [] }] };
    }
    if (cfg && method === "POST") {
      const [, domain, rawId] = cfg;
      const id = decodeURIComponent(rawId);
      this._routines[`${domain}/${id}`] = body;
      if (!this.state.entities.some((x) => x.entity_id.startsWith(`${domain}.`) && (this._stateOf(x).attributes?.id === id || x.entity_id === `${domain}.${id}`))) {
        const obj = domain === "script" ? id : slug(body.alias || id);
        const e = { ...entity(domain, obj, null, domain, null, body.alias), config_entry_id: null, unique_id: id };
        this.state.entities.push(e);
        const st = this._stateOf(e);
        if (st?.attributes) { st.attributes.friendly_name = body.alias; if (domain === "automation") st.attributes.id = id; }
      }
      return { result: "ok" };
    }
    if (path.startsWith("/api/logbook/")) {
      const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
      return [
        { when: ago(400), name: "Front Door", message: "was locked", entity_id: "lock.front_door" },
        { when: ago(180), name: "Jason", message: "arrived home", entity_id: "person.jason" },
        { when: ago(95), name: "Good Morning", message: "was activated", entity_id: "scene.good_morning" },
        { when: ago(42), name: "Floor Lamp", message: "turned on", entity_id: "light.floor_lamp" },
        { when: ago(12), name: "Porch light at sunset", message: "triggered", entity_id: "automation.porch_light_at_sunset" },
      ];
    }
    if (path === "/api/repairs/issues/fix") return { type: "form", flow_id: "fix1", step_id: "confirm", data_schema: [], description_placeholders: {} };
    if (path === "/api/repairs/issues/fix/fix1") { this._issues = this._issues.filter((i) => !i.is_fixable); return { type: "create_entry" }; }
    const m = path.match(/^\/api\/config\/(automation|scene|script)\/config\/(.+)$/);
    if (method === "DELETE" && m) {
      const [, domain, id] = m;
      this.state.entities = this.state.entities.filter((e) => !(e.entity_id.startsWith(`${domain}.`) && (this._stateOf(e).attributes?.id === id || e.entity_id === `${domain}.${id}`)));
      return { result: "ok" };
    }
    throw err(`Demo hub doesn't know ${method} ${path}`);
  }

  async reloadEntry(id) {
    await wait(900);
    const e = this.state.entries.find((x) => x.entry_id === id);
    if (e) e.state = "loaded";
    return { require_restart: false };
  }
  async flowAbort(id) { this._flows.delete(id); }

  async flowStart(handler, { kind = "config", entryId } = {}) {
    await wait(350);
    if (kind === "options") {
      const entry = this.state.entries.find((e) => e.entry_id === entryId);
      const flow = {
        flow_id: uid("opt"), handler: entry?.domain || handler, kind: "options", type: "form", step_id: "init",
        data_schema: [
          { name: "scan_interval", required: true, default: 30, selector: { number: { min: 5, max: 300, unit_of_measurement: "s" } } },
          { name: "include_scenes", required: false, default: true, selector: { boolean: {} } },
        ],
        context: { source: "options" },
      };
      this._flows.set(flow.flow_id, flow);
      return view(flow);
    }
    if (entryId) {
      const flow = { flow_id: uid("flow"), handler, context: { source: "reconfigure" }, type: "form", step_id: "reconfigure",
        data_schema: [{ name: "host", required: true, type: "string", default: "192.168.1.30" }] };
      this._flows.set(flow.flow_id, flow);
      return view(flow);
    }
    const flow = { flow_id: uid("flow"), handler, context: { source: "user" } };
    if (handler === "decora_wifi") {
      Object.assign(flow, {
        type: "form", step_id: "user",
        data_schema: [{ name: "username", required: true, type: "string" }, { name: "password", required: true, type: "string" }],
      });
      this._flows.set(flow.flow_id, flow);
      return view(flow);
    }
    if (handler === "switch_as_x") {
      Object.assign(flow, {
        type: "form", step_id: "user",
        data_schema: [
          { name: "entity_id", required: true, selector: { entity: { domain: "switch" } } },
          { name: "target_domain", required: true, selector: { select: { options: ["cover", "fan", "light", "lock", "siren", "valve"] } } },
          { name: "invert", required: false, selector: { boolean: {} } },
        ],
      });
      this._flows.set(flow.flow_id, flow);
      return view(flow);
    }
    if (handler === "spotify" && !this._appCreds.some((c) => c.domain === "spotify")) {
      return { type: "abort", flow_id: flow.flow_id, handler, reason: "missing_credentials", description_placeholders: {} };
    }
    if (handler === "spotify") {
      Object.assign(flow, { type: "external", step_id: "auth", url: "https://accounts.spotify.com/authorize?demo=1", startedAt: Date.now() });
    } else if (handler === "hue") {
      Object.assign(flow, {
        type: "form", step_id: "init",
        data_schema: [{ name: "host", required: true, type: "select", options: [["192.168.1.20", "Hue Bridge (192.168.1.20)"], ["manual", "Enter address myself"]] }],
      });
    } else if (handler === "sonos") {
      Object.assign(flow, { type: "form", step_id: "confirm", data_schema: [] });
    } else {
      Object.assign(flow, {
        type: "form", step_id: "user",
        data_schema: [
          { name: "host", required: true, type: "string" },
          { name: "username", required: false, type: "string" },
          { name: "password", required: false, selector: { text: { type: "password" } } },
        ],
      });
    }
    this._flows.set(flow.flow_id, flow);
    return view(flow);
  }

  async flowGet(id) {
    await wait(150);
    const f = this._flows.get(id);
    if (!f) throw err("Setup expired. Start again.");
    if (f.type === "external" && Date.now() - f.startedAt > 4000) {
      return this._finish(f, "Spotify (you@example.com)", "Spotify", "Spotify account");
    }
    return view(f);
  }

  async flowSubmit(id, data = {}) {
    await wait(450);
    const f = this._flows.get(id);
    if (!f) throw err("Setup expired. Start again.");
    if (f.kind === "options") {
      this._flows.delete(id);
      return { type: "create_entry", flow_id: id, handler: f.handler, title: "", result: true, description_placeholders: {} };
    }
    if (f.context?.source === "reconfigure") {
      this._flows.delete(id);
      return { type: "abort", flow_id: id, handler: f.handler, reason: "reconfigure_successful", description_placeholders: {} };
    }
    if (f.handler === "decora_wifi") {
      this._flows.delete(f.flow_id);
      const entry = { entry_id: uid("entry"), domain: "decora_wifi", title: data.username, state: "loaded", source: "user" };
      this.state.entries.push(entry);
      const add = [["D26HD", "Dining dimmer", "light"], ["D215S", "Stair switch", "switch"], ["D215S", "Bath fan switch", "switch"], ["D2MSD", "Laundry motion dimmer", "light"]];
      for (const [model, name, dom] of add) {
        const dv = { ...newDevice("Leviton", model, name, "decora_wifi", entry.entry_id), sw_version: "2.1.4", serial_number: `LV${Math.floor(Math.random() * 1e8)}` };
        this.state.devices.push(dv);
        this.state.entities.push({ ...entity(dom, slug(name), dv.id, "decora_wifi", null), config_entry_id: entry.entry_id });
      }
      return { type: "create_entry", flow_id: f.flow_id, handler: f.handler, title: data.username, result: entry, description_placeholders: {} };
    }
    if (f.handler === "switch_as_x") {
      this._flows.delete(f.flow_id);
      const src = this.state.entities.find((e) => e.entity_id === data.entity_id);
      if (!src) return { type: "abort", flow_id: f.flow_id, handler: f.handler, reason: "unknown" };
      const entry = { entry_id: uid("entry"), domain: "switch_as_x", title: src.original_name, state: "loaded", source: "user" };
      this.state.entries.push(entry);
      src.hidden_by = "integration";
      const objId = src.entity_id.split(".")[1];
      this.state.entities.push({ ...entity(data.target_domain, objId, src.device_id, "switch_as_x", null), original_name: src.original_name,
        name: src.name, config_entry_id: entry.entry_id, source: src.entity_id });
      return { type: "create_entry", flow_id: f.flow_id, handler: f.handler, title: entry.title, result: entry, description_placeholders: {} };
    }
    if (f.handler === "hue" && f.step_id === "init") {
      Object.assign(f, { step_id: "link", data_schema: [] });
      return view(f);
    }
    if (f.step_id === "user" && !data.host) {
      return view({ ...f, errors: { base: "cannot_connect" } });
    }
    if (f.step_id === "user" && data.host === "0.0.0.0") {
      return view({ ...f, errors: { host: "invalid_host" } });
    }
    const names = {
      shelly: ["Shelly", "Plus 1", "Shelly Plus 1"],
      tplink: ["TP-Link", "KS205", "Kasa smart switch"],
      hue: ["Signify", "Hue Bridge", "Hue Bridge"],
      sonos: ["Sonos", "Era 100", "Sonos Era 100"],
    }[f.handler] || [DESCRIPTIONS[f.handler]?.name || f.handler, "Device", `${DESCRIPTIONS[f.handler]?.name || f.handler} device`];
    return this._finish(f, names[2], names[0], names[1]);
  }

  _friendly(e) {
    const dev = e.device_id ? this.state.devices.find((d) => d.id === e.device_id) : null;
    const own = e.name || e.original_name;
    const dn = dev ? dev.name_by_user || dev.name : null;
    return own ? (dn && !e.name ? `${dn} ${own}` : own) : dn || e.entity_id;
  }

  // A believable live state for each kind of thing.
  _stateOf(e) {
    if (this._states.has(e.entity_id)) return this._states.get(e.entity_id);
    const d = e.entity_id.split(".")[0];
    const cls = e.device_class || e.original_device_class;
    const now = new Date(Date.now() - Math.random() * 3600e3).toISOString();
    let st = "off";
    let attributes = {};
    const pick = (n) => Math.abs([...e.entity_id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % n;
    switch (d) {
      case "light": {
        st = pick(2) ? "on" : "off";
        const color = /floor|bedside|patio|string/.test(e.entity_id);
        attributes = color
          ? { supported_color_modes: ["color_temp", "hs"], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500, effect_list: /string/.test(e.entity_id) ? ["Candle", "Rainbow", "Breathe"] : undefined, effect: null }
          : { supported_color_modes: ["brightness"] };
        if (st === "on") Object.assign(attributes, color ? { brightness: 180, color_mode: "hs", rgb_color: [255, 150, 60], hs_color: [27, 76], color_temp_kelvin: null } : { brightness: 60 + pick(190), color_mode: "brightness" });
        break;
      }
      case "switch": st = pick(2) ? "on" : "off"; break;
      case "fan": st = "off"; attributes = { percentage: 0, percentage_step: 25 }; break;
      case "lock": st = "locked"; break;
      case "climate": st = "heat"; attributes = { temperature: 70, current_temperature: 68.5, hvac_modes: ["off", "heat", "cool", "auto"] }; break;
      case "media_player": st = "playing"; attributes = { media_title: "Harvest Moon", media_artist: "Neil Young", volume_level: 0.3, device_class: cls || "speaker" }; break;
      case "cover": st = "closed"; attributes = { current_position: 0, device_class: cls }; break;
      case "binary_sensor": st = "off"; attributes = { device_class: cls }; break;
      case "sensor": {
        const v = { power: [12.4, "W"], energy: [3.21, "kWh"], temperature: [71.2, "°F"], battery: [87, "%"], signal_strength: [-61, "dBm"], humidity: [41, "%"], illuminance: [320, "lx"] }[cls] || [1, ""];
        st = String(v[0]); attributes = { device_class: cls, unit_of_measurement: v[1], state_class: "measurement" }; break;
      }
      case "number": st = "80"; attributes = { min: 0, max: 100, step: 1, unit_of_measurement: "%" }; break;
      case "select": st = "Fast"; attributes = { options: ["Fast", "Medium", "Slow"] }; break;
      case "update": {
        const u = DEMO_UPDATES[e.entity_id] || { from: "1.4.2", to: "1.4.2", features: 1 };
        st = u.from !== u.to && !u.skipped ? "on" : "off";
        attributes = { installed_version: u.from, latest_version: u.to, skipped_version: u.skipped ? u.to : null, title: u.title || null,
          release_summary: u.summary || null, release_url: u.url || null, supported_features: u.features, in_progress: false, update_percentage: null };
        break;
      }
      case "button": st = "unknown"; break;
      case "scene": st = "unknown"; break;
      case "script": st = "off"; attributes = { last_triggered: now, mode: "single" }; break;
      case "automation": st = pick(5) ? "on" : "off"; attributes = { last_triggered: now, mode: "single", id: e.entity_id }; break;
      default: st = "on";
    }
    const v = { entity_id: e.entity_id, state: st, attributes, last_changed: now, last_updated: now };
    this._states.set(e.entity_id, v);
    return v;
  }

  _service(domain, service, data) {
    const ids = [].concat(data.entity_id || []);
    for (const id of ids) {
      const legacy = this.state.legacy.find((x) => x.entity_id === id);
      if (legacy) { if (["turn_on", "turn_off"].includes(service)) legacy.state = service === "turn_on" ? "on" : "off"; continue; }
      const e = this.state.entities.find((x) => x.entity_id === id);
      if (!e) continue;
      const cur = this._stateOf(e);
      const set = (state, attrs = {}) => {
        const next = { ...cur, state, attributes: { ...cur.attributes, ...attrs }, last_changed: new Date().toISOString() };
        this._states.set(id, next);
        // Like Home Assistant: everyone watching hears about the change a moment later.
        setTimeout(() => this._emit("state_changed", { entity_id: id, old_state: cur, new_state: { ...next, attributes: { ...next.attributes, friendly_name: this._friendly(e) } } }), 150);
      };
      if (service === "turn_on" && domain === "light") {
        const a = { brightness: cur.attributes.brightness || 204 };
        if (data.brightness_pct != null) a.brightness = Math.round(data.brightness_pct * 2.55);
        if (data.rgb_color) Object.assign(a, { rgb_color: data.rgb_color, hs_color: rgbToHs(data.rgb_color), color_mode: "hs", color_temp_kelvin: null });
        if (data.hs_color) Object.assign(a, { hs_color: data.hs_color, rgb_color: hsToRgb(data.hs_color), color_mode: "hs", color_temp_kelvin: null });
        if (data.color_temp_kelvin) Object.assign(a, { color_temp_kelvin: data.color_temp_kelvin, rgb_color: [255, 214, 170], color_mode: "color_temp" });
        if (data.effect) a.effect = data.effect;
        set("on", a);
      } else if (service === "turn_on" && domain === "media_player") set("idle");
      else if (service === "turn_on") set(domain === "script" ? "off" : "on");
      else if (service === "turn_off") set("off");
      else if (service === "lock") set("locked");
      else if (service === "unlock") set("unlocked");
      else if (service === "open_cover") set("open", { current_position: 100 });
      else if (service === "close_cover") set("closed", { current_position: 0 });
      else if (service === "media_pause") set("paused");
      else if (service === "media_play") set("playing");
      else if (service === "install" && domain === "update") {
        const feats = cur.attributes.supported_features || 0;
        if (!(feats & 4)) { set("off", { installed_version: cur.attributes.latest_version }); continue; }
        let pct = 0;
        set("on", { in_progress: true, update_percentage: 0 });
        const tick = () => {
          const now = this._states.get(id);
          pct += 34;
          if (pct >= 100) this._states.set(id, { ...now, state: "off", attributes: { ...now.attributes, in_progress: false, update_percentage: null, installed_version: now.attributes.latest_version } });
          else { this._states.set(id, { ...now, attributes: { ...now.attributes, update_percentage: pct } }); setTimeout(tick, 1200); }
        };
        setTimeout(tick, 1200);
      }
      else if (service === "skip") set("off", { skipped_version: cur.attributes.latest_version });
      else if (service === "clear_skipped") set(cur.attributes.installed_version !== cur.attributes.latest_version ? "on" : "off", { skipped_version: null });
      else if (service === "toggle") set(cur.state === "on" ? "off" : "on");
      else if (service === "set_temperature") set(cur.state, { temperature: data.temperature });
      else if (service === "set_hvac_mode") set(data.hvac_mode);
      else if (service === "set_value" && domain === "input_number") set(String(data.value));
      else if (service === "set_datetime") set(data.time.length === 5 ? `${data.time}:00` : data.time);
      else if (service === "press") set(new Date().toISOString());
      else if (service === "select_option") set(data.option);
      else if (service === "set_cover_position") set(data.position > 0 ? "open" : "closed", { current_position: data.position });
      else if (service === "stop_cover") set(cur.state);
      else if (service === "set_percentage") set(data.percentage > 0 ? "on" : "off", { percentage: data.percentage });
      else if (service === "volume_set") set(cur.state, { volume_level: data.volume_level });
      else if (service === "select_option") set(data.option);
      else if (service === "set_value") set(String(data.value));
    }
  }

  _finish(f, title, manufacturer, model) {
    this._flows.delete(f.flow_id);
    const entry = { entry_id: uid("entry"), domain: f.handler, title, state: "loaded", source: f.context.source };
    this.state.entries.push(entry);
    if (f.handler !== "spotify") {
      const dev = newDevice(manufacturer, model, title, f.handler, entry.entry_id);
      this.state.devices.push(dev);
      const dom = { shelly: "switch", tplink: "switch", sonos: "media_player" }[f.handler];
      if (dom) this.state.entities.push(entity(dom, slug(title), dev.id, f.handler, null, title));
    }
    return { type: "create_entry", flow_id: f.flow_id, handler: f.handler, title, result: entry, description_placeholders: {} };
  }
}

// Fill in the details a real hub reports: firmware, serials, network, sensors, scenes, updates.
function enrich(state) {
  const meta = {
    d1: { sw_version: "08.25.17f", hw_version: "rev C", serial_number: "LC-30918822", model_id: "PD-6WCL", via_device_id: "bridge1" },
    d2: { sw_version: "0x23095101", connections: [["zigbee", "00:0b:57:ff:fe:2a:91:3c"]], model_id: "LED2003G10" },
    d3: { sw_version: "1.0.8", connections: [["mac", "c4:5b:be:61:20:aa"]], configuration_url: "http://192.168.1.51" },
    d4: { sw_version: "2.18.5", serial_number: "L1GFN00B3F" },
    d5: { sw_version: "4.8.7.132", serial_number: "421877339120", model_id: "EB-STATE6-01" },
    d6: { sw_version: "16.1 (build 81070160)", hw_version: "1.20.1.6-2.1", serial_number: "34-7E-5C-0A-11-9B:4", connections: [["mac", "34:7e:5c:0a:11:9b"]], configuration_url: "http://192.168.1.63:1400/support/review" },
    d7: { sw_version: "1.4.4", connections: [["mac", "e8:68:e7:0f:42:10"]], configuration_url: "http://192.168.1.42" },
    d8: { sw_version: "0x23095101", connections: [["zigbee", "00:0b:57:ff:fe:41:07:d2"]] },
    d9: { sw_version: "7.4.4.0", serial_number: "ZBT2-00412", connections: [["zigbee", "00:12:4b:00:2a:aa:bb:cc"]] },
    d10: { sw_version: "0x00000019", connections: [["zigbee", "00:15:8d:00:08:17:aa:11"]], via_device_id: "d9" },
    d11: { sw_version: "1.4.4", connections: [["mac", "e8:68:e7:0f:42:99"]], configuration_url: "http://192.168.1.44" },
  };
  for (const d of state.devices) Object.assign(d, { created_at: 1733000000 - Math.floor(Math.random() * 3e7), model_id: null, hw_version: null, serial_number: null, connections: [], identifiers: [], configuration_url: null, via_device_id: null }, meta[d.id] || {});
  for (const d of [2, 8, 10]) {
    const dv = state.devices.find((x) => x.id === `d${d}`);
    if (dv && !dv.via_device_id) dv.via_device_id = "d9";
  }
  state.devices.push({ id: "bridge1", name: "Smart Bridge Pro", name_by_user: null, manufacturer: "Lutron", model: "L-BDGPRO2-WH", area_id: null, labels: [],
    config_entries: ["entry_lutron_caseta"], disabled_by: null, entry_type: null, sw_version: "08.25.17f", serial_number: "LB-1192034", connections: [["mac", "50:8c:b1:00:12:34"]], configuration_url: null, created_at: 1700000000 });

  // Leviton Decora Wi-Fi: one account with several switches and dimmers
  state.entries.push({ entry_id: "entry_decora_wifi", domain: "decora_wifi", title: "alex@example.com", state: "loaded", source: "user", supports_options: false, supports_reconfigure: true });
  const lev = [["lv1", "Kitchen dimmer", "D26HD", "light", "kitchen"], ["lv2", "Hall switch", "D215S", "switch", "entry"], ["lv3", "Primary bath fan", "D215S", "switch", "bedroom"], ["lv4", "Porch dimmer", "DW6HD", "light", null], ["lv5", "Closet light", "D215S", "switch", "bedroom"]];
  for (const [id, name, model, dom, area] of lev) {
    state.devices.push({ id, name, name_by_user: null, manufacturer: "Leviton", model, area_id: area, labels: [], config_entries: ["entry_decora_wifi"], disabled_by: null, entry_type: null,
      sw_version: "2.1.4", serial_number: `LV${id.slice(2)}0042198`, connections: [["mac", `00:1e:5e:0b:7a:0${id.slice(2)}`]], configuration_url: null, created_at: 1730000000, via_device_id: null });
    state.entities.push({ entity_id: `${dom}.${slug(name)}`, name: null, original_name: null, device_id: id, platform: "decora_wifi", device_class: null, original_device_class: null,
      hidden_by: null, disabled_by: null, entity_category: null, labels: [], area_id: null, config_entry_id: "entry_decora_wifi" });
  }
  state.entities.filter((e) => e.platform === "decora_wifi").forEach((e) => { e.config_entry_id = "entry_decora_wifi"; });

  // Extra parts real devices have: power and energy, signal, firmware updates, settings
  const extra = (dom, obj, device, platform, cls, name, cat = null) => ({
    entity_id: `${dom}.${obj}`, name: null, original_name: name, device_id: device, platform, device_class: null, original_device_class: cls,
    hidden_by: null, disabled_by: null, entity_category: cat, labels: [], area_id: null, config_entry_id: `entry_${platform}`,
  });
  state.entities.push(
    extra("sensor", "island_pendants_power", "d3", "shelly", "power", "Power"),
    extra("sensor", "island_pendants_energy", "d3", "shelly", "energy", "Energy"),
    extra("sensor", "island_pendants_signal", "d3", "shelly", "signal_strength", "Signal strength", "diagnostic"),
    extra("update", "island_pendants_firmware", "d3", "shelly", null, "Firmware", "config"),
    extra("sensor", "porch_light_power", "d7", "shelly", "power", "Power"),
    extra("update", "porch_light_firmware", "d7", "shelly", null, "Firmware", "config"),
    extra("number", "ceiling_lights_led_brightness", "d1", "lutron_caseta", null, "Status light brightness", "config"),
    extra("update", "ceiling_lights_firmware", "d1", "lutron_caseta", null, "Firmware", "config"),
    { ...extra("update", "wake_gateway_update", null, "hassio", null, null), name: "Wake Gateway Update", unique_id: "wake_gateway_version_latest" },
    { ...extra("update", "home_assistant_core_update", null, "hassio", null, null), name: "Home Assistant Core Update", unique_id: "home_assistant_core_version_latest" },
    { ...extra("update", "samba_share_update", null, "hassio", null, null), name: "Samba share Update", unique_id: "core_samba_version_latest" },
    extra("sensor", "thermostat_humidity", "d5", "ecobee", "humidity", "Humidity"),
    extra("sensor", "thermostat_temperature", "d5", "ecobee", "temperature", "Temperature"),
    extra("sensor", "front_door_battery", "d4", "august", "battery", "Battery"),
    extra("binary_sensor", "front_door_door", "d4", "august", "door", "Door"),
    extra("sensor", "floor_lamp_signal", "d2", "zha", "signal_strength", "Signal strength", "diagnostic"),
    extra("button", "floor_lamp_identify", "d2", "zha", null, "Identify", "diagnostic"),
    extra("select", "living_room_speaker_crossfade", "d6", "sonos", null, "Crossfade", "config"),
  );
  for (const e of state.entities) if (e.entity_id.includes("_firmware")) e.entity_category = null;

  // Scenes, scripts and automations (no device)
  const plain = (id, name, platform) => ({ entity_id: id, name: null, original_name: name, device_id: null, platform, device_class: null, original_device_class: null,
    hidden_by: null, disabled_by: null, entity_category: null, labels: [], area_id: null, config_entry_id: null });
  state.entities.push(
    plain("scene.good_morning", "Good morning", "homeassistant"), plain("scene.movie_night", "Movie night", "homeassistant"), plain("scene.dinner", "Dinner", "homeassistant"),
    plain("input_boolean.guest_mode", "Guest mode", "input_boolean"),
    plain("script.goodnight", "Goodnight", "script"), plain("script.leaving_home", "Leaving home", "script"),
    plain("automation.porch_light_at_sunset", "Porch light at sunset", "automation"), plain("automation.lock_door_at_night", "Lock the door at 11 pm", "automation"),
    plain("automation.hall_motion_lights", "Hall lights on motion", "automation"),
  );
  for (const e of state.entries) {
    e.supports_options = e.supports_options ?? ["zha", "sonos", "shelly", "ecobee"].includes(e.domain);
    e.supports_reconfigure = e.supports_reconfigure ?? ["shelly", "lutron_caseta"].includes(e.domain);
    e.disabled_by = null;
    if (e.state === "setup_retry") e.reason = "Timed out connecting to ecobee";
  }
  state.entries.push({ entry_id: "entry_sun", domain: "sun", title: "Sun", state: "loaded", source: "system", supports_options: false, supports_reconfigure: false, disabled_by: null },
    { entry_id: "entry_met", domain: "met", title: "Home weather", state: "loaded", source: "onboarding", supports_options: true, supports_reconfigure: false, disabled_by: null },
    { entry_id: "entry_zwave_js", domain: "zwave_js", title: "Z-Wave", state: "loaded", source: "user", supports_options: true, supports_reconfigure: false, disabled_by: null });
}

function view(f) {
  const { startedAt, ...rest } = f;
  return { errors: {}, description_placeholders: {}, last_step: null, ...rest };
}
function err(message) { const e = new Error(message); e.code = "demo"; return e; }
function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""); }
function strip(o, k) { const c = { ...o }; delete c[k]; return c; }

function entity(domain, objectId, deviceId, platform, deviceClass, originalName) {
  return {
    entity_id: `${domain}.${objectId}`, name: null, original_name: originalName ?? null, device_id: deviceId, platform,
    device_class: null, original_device_class: deviceClass, hidden_by: null, disabled_by: null, entity_category: null, labels: [], area_id: null,
    config_entry_id: `entry_${platform}`,
  };
}

function newDevice(manufacturer, model, name, domain, entryId) {
  return {
    id: uid("dev"), name, name_by_user: null, manufacturer, model, area_id: null, labels: [],
    config_entries: [entryId || `entry_${domain}`], disabled_by: null, entry_type: null,
  };
}

function seed(fresh) {
  const dev = (id, name, manufacturer, model, area_id, domain, labels = []) => ({
    id, name, name_by_user: null, manufacturer, model, area_id, labels,
    config_entries: [`entry_${domain}`], disabled_by: null, entry_type: null,
  });
  const base = {
    config: {
      location_name: fresh ? "Home" : "The Rivera home", latitude: 41.88, longitude: -87.63,
      unit_system: { temperature: "°F", length: "mi" }, time_zone: "America/Chicago",
      country: "US", currency: "USD", language: "en", version: "2026.11.3",
    },
    labels: [],
    discovered: [],
  };
  if (fresh) {
    return { ...base, areas: [], floors: [], devices: [], entries: [], users: [], entities: [], legacy: [] };
  }
  return {
    ...base,
    floors: [
      { floor_id: "ground", name: "Ground floor", level: 0, icon: null, aliases: [] },
      { floor_id: "upstairs", name: "Upstairs", level: 1, icon: null, aliases: [] },
    ],
    areas: [
      { area_id: "living_room", name: "Living room", floor_id: "ground", icon: null, labels: [] },
      { area_id: "kitchen", name: "Kitchen", floor_id: "ground", icon: null, labels: [] },
      { area_id: "entry", name: "Entry", floor_id: "ground", icon: null, labels: [] },
      { area_id: "bedroom", name: "Bedroom", floor_id: "upstairs", icon: null, labels: [] },
    ],
    labels: [
      // Labels the Wake iPhone app made, plus one left over from an older setup site (moved on start).
      { label_id: "wake_pinned", name: "Wake: Pinned", icon: "mdi:pin", color: "indigo" },
      { label_id: "wake_switches", name: "Wake: Switches", icon: "mdi:toggle-switch", color: "indigo" },
      { label_id: "wake_favorite", name: "Wake favorite", icon: "mdi:star", color: "amber" },
      { label_id: "wake_hidden", name: "Wake hidden", icon: "mdi:eye-off", color: "grey" },
    ],
    devices: [
      dev("d1", "Ceiling lights", "Lutron", "Caséta dimmer", "living_room", "lutron_caseta"),
      dev("d2", "Floor lamp", "IKEA", "TRÅDFRI bulb", "living_room", "zha"),
      dev("d3", "Island pendants", "Shelly", "Dimmer 2", "kitchen", "shelly"),
      dev("d4", "Front door", "August", "Wi-Fi Smart Lock", "entry", "august"),
      dev("d5", "Thermostat", "ecobee", "Premium", "entry", "ecobee", ["wake_favorite"]),
      dev("d6", "Living room speaker", "Sonos", "Arc", "living_room", "sonos"),
      dev("d7", "Porch light", "Shelly", "Plus 1", null, "shelly"),
      dev("d8", "Bedside lamp", "IKEA", "TRÅDFRI bulb", "bedroom", "zha"),
      dev("d9", "Zigbee coordinator", "Nabu Casa", "ZBT-2", null, "zha", ["wake_hidden"]),
      dev("d10", "Back door sensor", "Aqara", "Door and Window Sensor", "entry", "zha"),
      dev("d11", "Garage opener", "Shelly", "Plus 1", null, "shelly"),
      dev("d13", "Living room Apple TV", "Apple", "Apple TV 4K", "living_room", "apple_tv"),
      dev("d14", "Bedroom HomePod", "Apple", "HomePod mini", "bedroom", "apple_tv"),
      dev("d15", "Kitchen speaker", "Sonos", "Era 100", "kitchen", "sonos"),
      { ...dev("d12", "My Leviton account", "Leviton", "Cloud account", null, "decora_wifi"), entry_type: "service" },
    ],
    entities: [
      { ...entity("light", "ceiling_lights", "d1", "lutron_caseta", null), labels: ["wake_pinned"] },
      { ...entity("light", "floor_lamp", "d2", "zha", null), labels: ["wake_switches"] },
      entity("light", "island_pendants", "d3", "shelly", null),
      { ...entity("lock", "front_door", "d4", "august", null), labels: ["wake_pinned"] },
      entity("climate", "thermostat", "d5", "ecobee", null),
      entity("media_player", "living_room_speaker", "d6", "sonos", null),
      entity("media_player", "living_room_speaker_2", "d6", "music_assistant", null),
      entity("media_player", "living_room_apple_tv", "d13", "apple_tv", "tv"),
      entity("media_player", "bedroom_homepod", "d14", "apple_tv", "speaker"),
      entity("media_player", "kitchen_speaker", "d15", "sonos", "speaker"),
      entity("media_player", "kitchen_speaker_2", "d15", "music_assistant", null),
      entity("media_player", "bedroom_homepod_2", "d14", "music_assistant", null),
      entity("switch", "porch_light", "d7", "shelly", null),
      entity("light", "bedside_lamp", "d8", "zha", null),
      { ...entity("sensor", "zigbee_coordinator_temp", "d9", "zha", "temperature"), entity_category: "diagnostic" },
      entity("binary_sensor", "back_door_sensor_opening", "d10", "zha", "opening", "Opening"),
      { ...entity("sensor", "back_door_sensor_battery", "d10", "zha", "battery", "Battery"), entity_category: "diagnostic" },
      entity("switch", "garage_opener", "d11", "shelly", null),
      entity("light", "office_lights", "d12", "decora_wifi", null, "Office lights"),
      { ...entity("light", "old_lamp", "d2", "zha", null, "Old lamp"), disabled_by: "user" },
      { ...entity("light", "patio_string_lights", null, "template", null, "Patio string lights"), area_id: null },
      { ...entity("light", "hall_nightlight", null, "template", null, "Hall nightlight"), area_id: "entry", hidden_by: "user" },
      { ...entity("switch", "old_bridge_power", "d9", "zha", null, "Bridge power"), labels: ["wake_hidden"] },
      { ...entity("light", "downstairs_lights", null, "group", null, "Downstairs lights"), area_id: "living_room" },
    ],
    legacy: [{ entity_id: "light.garage_bulbs", state: "on", attributes: { friendly_name: "Garage bulbs" } }],
    entries: [
      { entry_id: "entry_zha", domain: "zha", title: "Zigbee", state: "loaded", source: "user" },
      { entry_id: "entry_lutron_caseta", domain: "lutron_caseta", title: "Lutron Caséta bridge", state: "loaded", source: "zeroconf" },
      { entry_id: "entry_shelly", domain: "shelly", title: "Shelly devices", state: "loaded", source: "zeroconf" },
      { entry_id: "entry_august", domain: "august", title: "August (alex@example.com)", state: "loaded", source: "user" },
      { entry_id: "entry_ecobee", domain: "ecobee", title: "ecobee", state: "setup_retry", source: "user" },
      { entry_id: "entry_sonos", domain: "sonos", title: "Sonos", state: "loaded", source: "zeroconf" },
      { entry_id: "entry_apple_tv", domain: "apple_tv", title: "Living room Apple TV", state: "loaded", source: "zeroconf" },
      { entry_id: "entry_music_assistant", domain: "music_assistant", title: "Music Assistant", state: "loaded", source: "hassio", supports_options: false,
        num_subentries: 0 },
      { entry_id: "entry_openai", domain: "openai_conversation", title: "OpenAI", state: "loaded", source: "user", supports_options: false, supports_reconfigure: false,
        num_subentries: 2, supported_subentry_types: { conversation: { supports_reconfigure: true }, ai_task_data: { supports_reconfigure: true } } },
      { entry_id: "entry_ignored_hue", domain: "hue", title: "Hue bridge (upstairs)", state: "not_loaded", source: "ignore", disabled_by: null },
      { entry_id: "entry_ring", domain: "ring", title: "Ring (alex@example.com)", state: "not_loaded", source: "user", disabled_by: "user" },
    ],
    users: [
      { id: "u1", name: "Alex Rivera", username: "alex", is_owner: true, is_active: true, local_only: false, system_generated: false, group_ids: ["system-admin"], credentials: [{ type: "homeassistant" }] },
      { id: "u2", name: "Sam Rivera", username: "sam", is_owner: false, is_active: true, local_only: false, system_generated: false, group_ids: ["system-users"], credentials: [{ type: "homeassistant" }] },
      { id: "u3", name: "Supervisor", username: null, is_owner: false, is_active: true, local_only: false, system_generated: true, group_ids: ["system-admin"], credentials: [] },
    ],
    discovered: [
      {
        flow_id: "disc_shelly", handler: "shelly", type: "form", step_id: "confirm_discovery", data_schema: [],
        context: { source: "zeroconf", title_placeholders: { name: "Shelly Plus 1 (garage)" } },
        description_placeholders: { model: "Shelly Plus 1", host: "192.168.1.42" },
      },
      {
        flow_id: "disc_sonos", handler: "sonos", type: "form", step_id: "confirm", data_schema: [],
        context: { source: "zeroconf", title_placeholders: { name: "Sonos Era 100 (Kitchen)" } },
      },
    ],
  };
}

const DESCRIPTIONS = Object.fromEntries([
  ["shelly", "Shelly", "device"], ["tplink", "TP-Link Smart Home", "device"], ["hue", "Philips Hue", "hub"],
  ["lutron_caseta", "Lutron Caséta", "hub"], ["sonos", "Sonos", "hub"], ["ecobee", "ecobee", "hub"],
  ["ring", "Ring", "hub"], ["cast", "Google Cast", "hub"], ["spotify", "Spotify", "service"],
  ["august", "August", "hub"], ["nest", "Google Nest", "hub"], ["google_assistant_sdk", "Google Assistant SDK", "service"],
  ["zha", "Zigbee Home Automation", "hub"], ["mqtt", "MQTT", "service"], ["matter", "Matter", "hub"],
  ["zwave_js", "Z-Wave", "hub"], ["homekit_controller", "HomeKit Device", "hub"], ["roku", "Roku", "device"],
  ["wemo", "Belkin WeMo", "hub"], ["govee_light_local", "Govee lights local", "device"], ["myuplink", "myUplink", "hub"],
  ["template", "Template", "helper"], ["sun", "Sun", "service"], ["met", "Meteorologisk institutt (Met.no)", "service"], ["decora_wifi", "Leviton Decora Wi-Fi", "hub"],
].map(([d, name, t]) => [d, { name, config_flow: true, integration_type: t }]));
DESCRIPTIONS.leviton = {
  name: "Leviton", iot_standards: ["matter", "zwave", "homekit"],
  integrations: { decora_wifi: { name: "Leviton Decora Wi-Fi", config_flow: true, integration_type: "hub" } },
};

const STRINGS = {
  "component.shelly.config.step.confirm_discovery.description": "Set up the {model} at {host}?",
  "component.shelly.config.step.user.description": "Enter the address of your Shelly device.",
  "component.shelly.config.step.user.data.host": "Device address",
  "component.tplink.config.step.user.title": "Add a TP-Link device",
  "component.tplink.config.step.user.data.host": "Device address",
  "component.tplink.config.error.cannot_connect": "Couldn't connect. Check the address and try again.",
  "component.hue.config.step.init.title": "Pick your Hue Bridge",
  "component.hue.config.step.init.data.host": "Bridge",
  "component.hue.config.step.link.title": "Press the button on the bridge",
  "component.hue.config.step.link.description": "Press the round **link button** on top of your Hue Bridge, then select Continue.",
  "component.sonos.config.step.confirm.description": "Add your Sonos speakers?",
  "component.spotify.config.step.auth.title": "Sign in to Spotify",
  "component.decora_wifi.config.step.user.title": "Sign in to My Leviton",
  "component.decora_wifi.config.step.user.description": "Use the email and password from the My Leviton app.",
  "component.decora_wifi.config.step.user.data.username": "Email",
  "component.decora_wifi.config.step.user.data.password": "Password",
};

// Updates the demo hub offers (Settings › Updates).
const DEMO_UPDATES = {
  "update.wake_gateway_update": { from: "1.1.3", to: "1.1.4", features: 29, summary: "A clearer Updates page: what's new before you install, progress, and update history.",
    notes: "## 1.1.4\n- Wake website 4.4.3: a clearer Updates page.\n  - **What's new** before you install.\n  - Progress while it installs, and **Show log** if it fails.\n  - Skip a version, back up first, and see your update history.\n\n## 1.1.3\n- Only Music Assistant speakers under Music.\n\n## 1.1.2\n- Tidier bottom bar." },
  "update.home_assistant_core_update": { from: "2026.12.1", to: "2026.12.3", features: 29, summary: "Bug fixes for Matter, Z-Wave and the energy dashboard.",
    url: "https://www.home-assistant.io/blog/", notes: "## 2026.12.3\n- Fix Matter devices showing as unavailable after a restart.\n- Fix Z-Wave locks not reporting their state.\n\n## 2026.12.2\n- Fix the energy dashboard for solar with batteries." },
  "update.samba_share_update": { from: "12.3.2", to: "12.4.0", features: 25, notes: "## 12.4.0\n- Faster file listing on large folders.\n- Updates the base image." },
  "update.ceiling_lights_firmware": { from: "1.4.2", to: "1.5.0", features: 5, title: "Lutron firmware", summary: "Smoother dimming at low brightness." },
  "update.porch_light_firmware": { from: "1.4.2", to: "1.5.0", features: 1, skipped: true },
  "update.island_pendants_firmware": { from: "1.4.2", to: "1.4.2", features: 1 },
};

const DEMO_MANIFESTS = {
  shelly: { domain: "shelly", iot_class: "local_push", is_built_in: true, documentation: "https://www.home-assistant.io/integrations/shelly", issue_tracker: "https://github.com/home-assistant/core/issues" },
  ecobee: { domain: "ecobee", iot_class: "cloud_polling", is_built_in: true, documentation: "https://www.home-assistant.io/integrations/ecobee", issue_tracker: "https://github.com/home-assistant/core/issues" },
  sonos: { domain: "sonos", iot_class: "local_push", is_built_in: true, documentation: "https://www.home-assistant.io/integrations/sonos" },
  music_assistant: { domain: "music_assistant", iot_class: "local_push", is_built_in: true },
  decora_wifi: { domain: "decora_wifi", iot_class: "cloud_polling", is_built_in: false, documentation: "https://github.com/example/decora_wifi", issue_tracker: "https://github.com/example/decora_wifi/issues" },
};
