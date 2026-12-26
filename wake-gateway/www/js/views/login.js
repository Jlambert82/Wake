// Wake's own sign-in screen (uses Home Assistant's login flow underneath).

import { backdrop } from "../art.js?v=4.6.4";
import { h, clear, field, busy, setError, icon } from "../ui.js?v=4.6.4";
import { logo } from "../brand.js?v=4.6.4";

export function login(root, hub, { onDone, onChangeHub, onCode }) {
  const user = h("input", { type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false" });
  const pass = h("input", { type: "password", autocomplete: "current-password" });
  const fUser = field("Username", user);
  const fPass = field("Password", pass);
  const banner = h("div", { class: "banner error", role: "alert", hidden: true });
  const go = h("button", { class: "btn primary big", type: "submit" }, "Sign in");
  // Signing in only to set up a wall screen (from its code): don't stay signed in on this phone.
  const forScreen = location.hash.startsWith("#/pair/");
  const keep = h("input", { type: "checkbox", checked: hub.persist !== false && !forScreen });
  const keepRow = h("label", { class: "check" }, keep, h("span", {}, "Keep me signed in on this device"),
    h("small", { class: "hint" }, "Turn this off on a shared or public computer."));
  const form = h("form", { novalidate: true }, banner, fUser, fPass, keepRow, h("div", { class: "actions" }, go));

  // Slow down repeated wrong passwords on this screen too. The hub and the Wake Gateway
  // enforce the real limits; this just makes the wait clear instead of failing silently.
  let failures = 0;
  let waitUntil = 0;
  let countdown = null;
  const lockFor = (seconds, message) => {
    waitUntil = Date.now() + seconds * 1000;
    clearInterval(countdown);
    go.disabled = true;
    const tick = () => {
      const left = Math.ceil((waitUntil - Date.now()) / 1000);
      if (left <= 0) { clearInterval(countdown); go.disabled = false; go.textContent = "Sign in"; showError(""); return; }
      go.textContent = `Try again in ${left}s`;
      showError(message);
    };
    tick();
    countdown = setInterval(tick, 1000);
  };

  const showError = (msg) => {
    banner.hidden = !msg;
    clear(banner, icon("alert", 18), h("span", {}, msg || ""));
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    setError(fUser, user.value.trim() ? "" : "Enter your username");
    setError(fPass, pass.value ? "" : "Enter your password");
    if (!user.value.trim()) return user.focus();
    if (!pass.value) return pass.focus();
    if (Date.now() < waitUntil) return;
    showError("");
    hub.persist = keep.checked;
    if (forScreen) { try { sessionStorage.setItem("wakeSignedInForScreen", "1"); } catch (_) { /* storage off */ } }
    busy(go, true, "Signing in…");
    try {
      const step = await hub.login(user.value.trim(), pass.value);
      if (step.type === "create_entry") { pass.value = ""; return onDone(); }
      if (step.type === "form" && step.step_id !== "init") return mfa(step);
      busy(go, false);
      failures += 1;
      pass.value = "";
      const msg = step.errors?.base === "invalid_auth" ? "That username or password didn't work." : "Couldn't sign in. Try again.";
      if (failures >= 3) lockFor(Math.min(60, 5 * 2 ** (failures - 3)), `${msg} Too many tries, so wait a moment.`);
      else showError(msg);
      pass.focus();
    } catch (err) {
      busy(go, false);
      if (err.status === 429) return lockFor(60, err.message);
      if (err.status === 403) { go.disabled = true; return showError(err.message); }
      showError(err.status ? err.message : "Can't reach your hub. Check it's on and connected.");
    }
  });

  function mfa(step) {
    const code = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code" });
    const f = field("Verification code", code, "Open your authenticator app and enter the 6-digit code.");
    const ok = h("button", { class: "btn primary big", type: "submit" }, "Verify");
    const form2 = h("form", { novalidate: true }, f, h("div", { class: "actions" }, ok));
    form2.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!code.value.trim()) return setError(f, "Enter the code");
      busy(ok, true, "Checking…");
      try {
        const r = await hub.loginStep({ code: code.value.trim() });
        if (r.type === "create_entry") return onDone();
        busy(ok, false);
        code.value = "";
        if (r.type === "abort") return showExpired();
        setError(f, "That code didn't work. Try the newest one.");
      } catch (err) {
        busy(ok, false);
        if (err.status === 404) return showExpired();
        setError(f, err.message);
      }
    });
    clear(card, logo(), h("h1", {}, "Two-step check"), form2);
    code.focus();
  }

  // Too many wrong codes, or too slow: Home Assistant ends the sign-in and it starts again.
  function showExpired() {
    clear(card, logo(), h("h1", {}, "Sign in again"),
      h("p", { class: "lead" }, "That sign-in ended, either after too many wrong codes or because it took too long."),
      h("div", { class: "actions" }, h("button", { class: "btn primary big", onclick: () => login(root, hub, { onDone, onChangeHub, onCode }) }, "Start again")));
  }

  const card = h("div", { class: "onboard-card narrow" },
    h("div", { class: "onboard-top" }, logo()),
    h("h1", {}, "Sign in"),
    h("p", { class: "lead" }, hub.demo ? "Demo hub: any username and password works." : "Sign in to manage your Wake home."),
    form,
    // A wall screen: back to setting it up by scanning a code.
    onCode ? h("p", { class: "hint center" }, h("button", { class: "linkish", type: "button", onclick: onCode }, "Set up with a code instead")) : null,
    !hub.demo && onChangeHub && !onCode ? h("p", { class: "hint center" }, `Hub: ${hub.base} · `,
      h("button", { class: "linkish", type: "button", onclick: onChangeHub }, "Change")) : null);
  clear(root, h("div", { class: "onboard" }, backdrop(), card));
  user.focus();
}
