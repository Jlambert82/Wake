// Wake setup — connection to Home Assistant.
// Talks to the same REST and WebSocket APIs that Home Assistant's own web UI uses.

const TOKEN_KEY = "wakeTokens";

// Plain-language messages for the hub's "slow down" and "blocked" answers.
export function friendlyStatus(status, fallback) {
  if (status === 429) return "Too many tries. Wait a minute, then try again.";
  if (status === 403) return "This device has been blocked after too many wrong passwords. Ask the hub's owner to unblock it.";
  return fallback;
}

export class HubError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export class Hub {
  constructor(baseUrl) {
    this.base = baseUrl.replace(/\/$/, "");
    this.clientId = `${location.origin}/`;
    this.redirectUri = `${location.origin}${location.pathname}`;
    this.tokens = loadTokens(this.base);
    // "Keep me signed in": remember the sign-in on this device, or only until the browser closes.
    this.persist = this.tokens ? this.tokens.persist !== false : true;
    this.demo = false;
    this._ws = null;
    this._wsReady = null;
    this._id = 1;
    this._pending = new Map();
    this._subs = new Map();
  }

  get loggedIn() {
    return !!(this.tokens && this.tokens.refresh_token);
  }

  // ---------- tokens ----------

  async _token(form) {
    const res = await fetch(`${this.base}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.clientId, ...form }),
    });
    if (res.status === 429 || res.status >= 500) {
      // The hub is busy or limiting requests: keep the sign-in and try again later.
      throw new HubError(friendlyStatus(res.status, "The hub is busy. Try again in a moment."), "busy", res.status);
    }
    if (!res.ok) throw new HubError(friendlyStatus(res.status, "Your session ended. Please sign in again."), "auth", res.status);
    return res.json();
  }

  async _exchangeCode(code) {
    const t = await this._token({ grant_type: "authorization_code", code });
    this._saveTokens(t);
  }

  _saveTokens(t) {
    this.tokens = {
      ...this.tokens,
      ...t,
      expires: Date.now() + (t.expires_in || 1800) * 1000,
      persist: this.persist,
    };
    saveTokens(this.base, this.tokens);
  }

  async accessToken() {
    if (!this.tokens) throw new HubError("Not signed in", "auth");
    if (Date.now() > this.tokens.expires - 60_000) {
      let t;
      try {
        t = await this._token({ grant_type: "refresh_token", refresh_token: this.tokens.refresh_token });
      } catch (e) {
        if (e.kind === "auth") this._signedOut();   // the sign-in was removed (like a screen taken out of Settings)
        throw e;
      }
      this._saveTokens(t);
    }
    return this.tokens.access_token;
  }

  async logout() {
    try {
      if (this.tokens?.refresh_token) {
        await fetch(`${this.base}/auth/token`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ action: "revoke", token: this.tokens.refresh_token }),
        });
      }
    } catch (_) { /* ignore */ }
    this.tokens = null;
    saveTokens(this.base, null);
    if (this._ws) this._ws.close();
  }

  // ---------- sign in (Wake's own login screen) ----------

  async startLogin() {
    const step = await this._json("POST", "/auth/login_flow", {
      client_id: this.clientId,
      handler: ["homeassistant", null],
      redirect_uri: this.redirectUri,
    }, false);
    this._loginFlow = step.flow_id;
    return step;
  }

  async loginStep(data) {
    const step = await this._json("POST", `/auth/login_flow/${this._loginFlow}`, {
      client_id: this.clientId,
      ...data,
    }, false);
    if (step.type === "create_entry") {
      await this._exchangeCode(step.result);
    }
    return step;
  }

  async login(username, password) {
    await this.startLogin();
    return this.loginStep({ username, password });
  }

  // ---------- first-time setup (onboarding) ----------

  async onboardingStatus() {
    try {
      const res = await fetch(`${this.base}/api/onboarding`);
      if (!res.ok) return null;
      return res.json();
    } catch (_) {
      return null;
    }
  }

  async onboardOwner({ name, username, password, language = "en" }) {
    const r = await this._json("POST", "/api/onboarding/users", {
      client_id: this.clientId,
      name, username, password, language,
    }, false);
    await this._exchangeCode(r.auth_code);
  }

  async onboardHome(core) {
    // Marks the core config step done, then saves the details.
    await this._json("POST", "/api/onboarding/core_config", {}).catch(ignoreDone);
    if (core) await this.ws("config/core/update", core);
  }

  async onboardFinish() {
    await this._json("POST", "/api/onboarding/analytics", {}).catch(ignoreDone);
    await this._json("POST", "/api/onboarding/integration", {
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
    }).catch(ignoreDone);
  }

  // ---------- REST ----------

  async _json(method, path, body, auth = true) {
    const headers = { "Content-Type": "application/json" };
    if (auth) headers.Authorization = `Bearer ${await this.accessToken()}`;
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok) {
      const msg = friendlyStatus(res.status, (data && typeof data === "object" && (data.message || data.error)) || `Hub returned ${res.status}`);
      throw new HubError(msg, res.status === 429 ? "busy" : "http", res.status);
    }
    return data;
  }

  rest(method, path, body) {
    return this._json(method, path, body, true);
  }

  // Config flows (the setup wizard every integration uses)
  // kind "config" = add or reconfigure an integration, kind "options" = change an integration's options.
  // kind "subentry" = add or change one item inside a connection (a sub-entry).
  _flowPath(kind) {
    if (kind === "options") return "/api/config/config_entries/options/flow";
    if (kind === "subentry") return "/api/config/config_entries/subentries/flow";
    return "/api/config/config_entries/flow";
  }
  flowStart(handler, { kind = "config", entryId, subType, subentryId } = {}) {
    const body = kind === "options"
      ? { handler: entryId }
      : kind === "subentry"
        ? { handler: [entryId, subType], show_advanced_options: false, ...(subentryId ? { subentry_id: subentryId } : {}) }
        : { handler, show_advanced_options: false, ...(entryId ? { entry_id: entryId } : {}) };
    return this.rest("POST", this._flowPath(kind), body);
  }
  flowGet(flowId, kind = "config") {
    return this.rest("GET", `${this._flowPath(kind)}/${flowId}`);
  }
  flowSubmit(flowId, data, kind = "config") {
    return this.rest("POST", `${this._flowPath(kind)}/${flowId}`, data || {});
  }
  flowAbort(flowId, kind = "config") {
    return this.rest("DELETE", `${this._flowPath(kind)}/${flowId}`).catch(() => {});
  }
  removeEntry(entryId) {
    return this.rest("DELETE", `/api/config/config_entries/entry/${entryId}`);
  }
  reloadEntry(entryId) {
    return this.rest("POST", `/api/config/config_entries/entry/${entryId}/reload`);
  }
  flowHandlers() {
    return this.rest("GET", "/api/config/config_entries/flow_handlers?type=integration");
  }

  // ---------- WebSocket ----------

  _connect() {
    if (this._wsReady) return this._wsReady;
    const url = this.base.replace(/^http/, "ws") + "/api/websocket";
    this._wsReady = new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this._ws = ws;
      ws.onmessage = async (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "auth_required") {
          try {
            ws.send(JSON.stringify({ type: "auth", access_token: await this.accessToken() }));
          } catch (e) { reject(e); }
        } else if (msg.type === "auth_ok") {
          resolve(ws);
          this._resubscribe();
          this._status("up");
        } else if (msg.type === "auth_invalid") {
          this._signedOut();
          reject(new HubError("Your session ended. Please sign in again.", "auth"));
        } else if (msg.type === "result") {
          const p = this._pending.get(msg.id);
          if (!p) return;
          this._pending.delete(msg.id);
          if (msg.success) p.resolve(msg.result);
          else p.reject(new HubError(msg.error?.message || "Request failed", msg.error?.code));
        } else if (msg.type === "event") {
          const sub = this._subs.get(msg.id);
          if (sub) sub.cb(msg.event);
        }
      };
      ws.onclose = () => {
        this._wsReady = null;
        if (this.loggedIn) this._status("down");   // after signing out, a closed connection is expected
        // Was this sign-in removed (like a screen taken out of Settings)? Ask straight away,
        // so that shows at once instead of "Can't reach the hub".
        if (this.loggedIn) this._checkSignIn();
        for (const p of this._pending.values()) p.reject(new HubError("Lost connection to the hub", "closed"));
        this._pending.clear();
        // Try to reconnect if anyone is still listening.
        if (this._subs.size && this.loggedIn) setTimeout(() => this._connect().catch(() => {}), 3000);
      };
      ws.onerror = () => reject(new HubError("Can't reach the hub", "network"));
    });
    return this._wsReady;
  }

  async _send(msg) {
    const ws = await this._connect();
    const id = this._id++;
    ws.send(JSON.stringify({ id, ...msg }));
    return id;
  }

  async ws(type, data = {}) {
    const ws = await this._connect();
    const id = this._id++;
    const p = new Promise((resolve, reject) => this._pending.set(id, { resolve, reject }));
    ws.send(JSON.stringify({ id, type, ...data }));
    return p;
  }

  async subscribe(type, data, cb) {
    const ws = await this._connect();
    const id = this._id++;
    const sub = { type, data, cb, id };
    this._subs.set(id, sub);
    const p = new Promise((resolve, reject) => this._pending.set(id, { resolve, reject }));
    ws.send(JSON.stringify({ id, type, ...data }));
    await p.catch((e) => { this._subs.delete(id); throw e; });
    return async () => {
      const cur = [...this._subs.entries()].find(([, s]) => s === sub);
      if (!cur) return;
      this._subs.delete(cur[0]);
      try {
        await this.ws("unsubscribe_events", { subscription: cur[0] });
      } catch (_) { /* some subscriptions end on their own */ }
    };
  }

  subscribeEvents(eventType, cb) {
    return this.subscribe("subscribe_events", { event_type: eventType }, cb);
  }

  _resubscribe() {
    const old = [...this._subs.values()];
    if (!old.length) return;
    this._subs.clear();
    for (const s of old) {
      const id = this._id++;
      s.id = id;
      this._subs.set(id, s);
      this._pending.set(id, { resolve() {}, reject() {} });
      this._ws.send(JSON.stringify({ id, type: s.type, ...s.data }));
    }
  }

  async _checkSignIn() {
    try {
      const res = await fetch(`${this.base}/api/`, { headers: { Authorization: `Bearer ${await this.accessToken()}` }, cache: "no-store" });
      if (res.status === 401) this._signedOut();
    } catch (_) { /* the hub isn't answering: that's "down", not signed out */ }
  }

  // The hub no longer accepts this sign-in: forget it and tell the app ("signedout").
  _signedOut() {
    if (!this.tokens) return;
    this.tokens = null;
    saveTokens(this.base, null);
    this._status("signedout");
  }

  // Tell the app when the live connection drops ("down"), comes back ("up") or the sign-in was removed ("signedout").
  onStatus(cb) { this._statusCbs = [...(this._statusCbs || []), cb]; }
  _status(kind) { for (const cb of this._statusCbs || []) { try { cb(kind); } catch (_) { /* ignore */ } } }

  // Screen setup (Wake Gateway): leave the sign-in for a screen, encrypted, under its code.
  async pairPut(id, blob) {
    const res = await fetch(`${this.base}/wake-pair/${id}`, {
      method: "POST", headers: { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "text/plain" }, body: blob,
    });
    if (!res.ok) throw new HubError(res.status === 404 ? "This hub's Wake Gateway is too old for screen setup. Update it in Settings › Add-ons." : friendlyStatus(res.status, `The hub said no (${res.status})`), "http", res.status);
  }
  // A screen waiting to be set up asks for its sign-in (null until someone approves it).
  async pairGet(id) {
    const res = await fetch(`${this.base}/wake-pair/${id}`, { cache: "no-store", credentials: "omit" });
    if (res.status === 404) return null;
    if (!res.ok) throw new HubError(`Hub returned ${res.status}`, "http", res.status);
    return res.text();
  }

  callService(domain, service, service_data = {}) {
    return this.ws("call_service", { domain, service, service_data });
  }
}

function ignoreDone(e) {
  // Onboarding steps return 403 once they are already done.
  if (e.status === 403) return null;
  throw e;
}

// Sign-ins kept "on this device" live in localStorage; others in sessionStorage,
// which the browser forgets when it closes.
function loadTokens(base) {
  for (const store of [sessionStore(), localStore()]) {
    try {
      const all = JSON.parse(store?.getItem(TOKEN_KEY) || "{}");
      if (all[base]) return all[base];
    } catch (_) { /* storage unavailable */ }
  }
  return null;
}

function saveTokens(base, tokens) {
  for (const store of [localStore(), sessionStore()]) {
    try {
      if (!store) continue;
      const all = JSON.parse(store.getItem(TOKEN_KEY) || "{}");
      const keepHere = tokens && ((tokens.persist !== false) === (store === localStore()));
      if (keepHere) all[base] = tokens;
      else delete all[base];
      store.setItem(TOKEN_KEY, JSON.stringify(all));
    } catch (_) { /* storage unavailable */ }
  }
}

function localStore() { try { return window.localStorage; } catch (_) { return null; } }
function sessionStore() { try { return window.sessionStorage; } catch (_) { return null; } }
