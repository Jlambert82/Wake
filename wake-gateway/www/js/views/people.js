// People: household logins (Home Assistant users plus a person for each).

import { h, icon, sheet, field, busy, toast, confirmSheet, setError } from "../ui.js?v=4.6.3";
import { isScreenUser } from "../screens.js?v=4.6.3";

const ADMIN = "system-admin";
const MEMBER = "system-users";

export async function people(ctx) {
  const { hub } = ctx;
  const [users, me] = await Promise.all([hub.ws("config/auth/list"), hub.ws("auth/current_user").catch(() => null)]);
  // Wall screens sign in as their own user, but they aren't people: they're under Settings › Screens.
  const list = users.filter((u) => !u.system_generated && !isScreenUser(u)).sort((a, b) => (b.is_owner - a.is_owner) || a.name.localeCompare(b.name));

  const role = (u) => (u.is_owner ? "Owner" : u.group_ids?.includes(ADMIN) ? "Admin" : "Member");

  function addSheet() {
    const s = sheet("Add a person");
    const name = h("input", { type: "text", autocomplete: "off" });
    const user = h("input", { type: "text", autocapitalize: "none", spellcheck: "false", autocomplete: "off" });
    const pass = h("input", { type: "password", autocomplete: "new-password" });
    const admin = h("input", { type: "checkbox", role: "switch" });
    const away = h("input", { type: "checkbox", role: "switch", checked: true });
    let touched = false;
    user.addEventListener("input", () => (touched = true));
    name.addEventListener("input", () => { if (!touched) user.value = name.value.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9._-]/g, ""); });
    const fName = field("Name", name);
    const fUser = field("Username", user, "They'll use this to sign in.");
    const fPass = field("Temporary password", pass, "At least 8 characters. Share it with them privately.");
    const save = h("button", { class: "btn primary", type: "submit" }, "Add person");
    const form = h("form", { novalidate: true }, fName, fUser, fPass,
      h("label", { class: "check" }, admin, h("span", {}, "Can manage the home"), h("small", { class: "hint" }, "Add devices, rooms and people.")),
      h("label", { class: "check" }, away, h("span", {}, "Can use Wake away from home"), h("small", { class: "hint" }, "Turn off to allow control only on your home network.")),
      h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => s.close() }, "Cancel"), save));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const checks = [
        [fName, !name.value.trim() && "Enter their name"],
        [fUser, !user.value.trim() && "Choose a username"],
        [fPass, pass.value.length < 8 && "Use at least 8 characters"],
      ];
      checks.forEach(([f, m]) => setError(f, m || ""));
      const bad = checks.find(([, m]) => m);
      if (bad) return bad[0].querySelector("input").focus();
      busy(save, true, "Adding…");
      let created = null;
      try {
        const r = await hub.ws("config/auth/create", {
          name: name.value.trim(), group_ids: [admin.checked ? ADMIN : MEMBER], local_only: !away.checked,
        });
        created = r.user;
        await hub.ws("config/auth_provider/homeassistant/create", { user_id: created.id, username: user.value.trim(), password: pass.value });
        await hub.ws("person/create", { name: name.value.trim(), user_id: created.id }).catch(() => {});
        s.close(); toast(`${name.value.trim()} can now sign in`); ctx.refresh();
      } catch (err) {
        if (created) await hub.ws("config/auth/delete", { user_id: created.id }).catch(() => {});
        busy(save, false);
        if (/exist|taken/i.test(err.message)) { setError(fUser, "That username is taken"); user.focus(); }
        else toast(err.message, "error");
      }
    });
    s.body.append(form);
    name.focus();
  }

  function editSheet(u) {
    const s = sheet(u.name);
    const name = h("input", { type: "text", value: u.name });
    const admin = h("input", { type: "checkbox", role: "switch", checked: u.group_ids?.includes(ADMIN), disabled: u.is_owner });
    const away = h("input", { type: "checkbox", role: "switch", checked: !u.local_only });
    const active = h("input", { type: "checkbox", role: "switch", checked: u.is_active, disabled: u.is_owner || u.id === me?.id });
    const fName = field("Name", name);
    const save = h("button", { class: "btn primary", type: "submit" }, "Save");
    const form = h("form", { novalidate: true }, fName,
      u.username ? h("p", { class: "hint" }, `Username: ${u.username}`) : null,
      h("label", { class: "check" }, admin, h("span", {}, "Can manage the home"), u.is_owner ? h("small", { class: "hint" }, "The owner always can.") : null),
      h("label", { class: "check" }, away, h("span", {}, "Can use Wake away from home")),
      h("label", { class: "check" }, active, h("span", {}, "Can sign in")),
      h("div", { class: "actions split" },
        h("div", {},
          u.username ? h("button", { class: "btn ghost", type: "button", onclick: () => { s.close(); passwordSheet(u); } }, icon("key", 18), "Reset password") : null,
          !u.is_owner && u.id !== me?.id ? h("button", { class: "btn ghost danger", type: "button", onclick: async () => {
            const ok = await confirmSheet(`Remove ${u.name}?`, "They won't be able to sign in to Wake anymore. Their devices and automations aren't affected.", "Remove");
            if (!ok) return;
            try { await hub.ws("config/auth/delete", { user_id: u.id }); s.close(); toast(`${u.name} removed`); ctx.refresh(); }
            catch (e) { toast(e.message, "error"); }
          } }, icon("trash", 18), "Remove") : null),
        save));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return setError(fName, "Enter a name");
      busy(save, true, "Saving…");
      try {
        const data = { user_id: u.id, name: name.value.trim(), local_only: !away.checked };
        if (!u.is_owner) data.group_ids = [admin.checked ? ADMIN : MEMBER];
        if (!u.is_owner && u.id !== me?.id) data.is_active = active.checked;
        await hub.ws("config/auth/update", data);
        s.close(); toast("Saved"); ctx.refresh();
      } catch (err) { busy(save, false); toast(err.message, "error"); }
    });
    s.body.append(form);
  }

  function passwordSheet(u) {
    const s = sheet(`New password for ${u.name}`);
    const pass = h("input", { type: "password", autocomplete: "new-password" });
    const f = field("New password", pass, "At least 8 characters.");
    const save = h("button", { class: "btn primary", type: "submit" }, "Set password");
    const form = h("form", { novalidate: true }, f, h("div", { class: "actions" }, save));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (pass.value.length < 8) { setError(f, "Use at least 8 characters"); return pass.focus(); }
      busy(save, true, "Saving…");
      try {
        await hub.ws("config/auth_provider/homeassistant/admin_change_password", { user_id: u.id, password: pass.value });
        s.close(); toast("Password changed");
      } catch (err) { busy(save, false); toast(err.message, "error"); }
    });
    s.body.append(form);
    pass.focus();
  }

  const initials = (n) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();

  return [
    h("header", { class: "page-head" },
      h("div", {}, h("h1", {}, "People"), h("p", { class: "muted" }, "Everyone who can sign in to Wake at this home.")),
      h("button", { class: "btn primary", onclick: addSheet }, icon("plus", 18), "Add person")),
    h("section", { class: "card" }, h("div", { class: "list" }, list.map((u) =>
      h("button", { class: `row-btn person ${u.is_active ? "" : "inactive"}`, onclick: () => editSheet(u) },
        h("span", { class: "avatar", "aria-hidden": "true" }, initials(u.name)),
        h("span", { class: "row-main" },
          h("span", { class: "row-title" }, u.name, u.id === me?.id ? h("span", { class: "muted" }, " (you)") : null),
          h("span", { class: "row-sub" }, [u.username && `@${u.username}`, u.local_only ? "Home network only" : null, u.is_active ? null : "Can't sign in"].filter(Boolean).join(" · "))),
        h("span", { class: `badge ${role(u).toLowerCase()}` }, role(u)),
        icon("chevron", 18))))),
  ];
}
