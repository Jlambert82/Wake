// Light, Dark or Auto (follow the device), like the iPhone app's Appearance setting.
// Kept on each device. Wake's stylesheet writes its dark look as
// "@media (prefers-color-scheme: dark)" rules; choosing Light or Dark switches those rules
// on or off for every page, so nothing else has to know about it.

const KEY = "wakeTheme";
const MODES = ["auto", "light", "dark"];

export function theme() {
  try { const v = localStorage.getItem(KEY); return MODES.includes(v) ? v : "auto"; } catch (_) { return "auto"; }
}

export function setTheme(mode) {
  try { mode === "auto" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, mode); } catch (_) { /* storage off */ }
  applyTheme();
}

// The colour scheme in use right now ("light" or "dark").
export function currentScheme() {
  const m = theme();
  if (m !== "auto") return m;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

const original = new WeakMap();   // each rule's own media text, so Auto can put it back

export function applyTheme() {
  const m = theme();
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch (_) { continue; }   // another site's sheet
    walk(rules, m);
  }
  document.documentElement.style.colorScheme = m === "auto" ? "" : m;
  document.documentElement.dataset.theme = m;
}

function walk(rules, m) {
  for (const rule of rules) {
    if (rule.type !== CSSRule.MEDIA_RULE) continue;
    if (!original.has(rule)) original.set(rule, rule.media.mediaText);
    const text = original.get(rule);
    const wantsDark = /prefers-color-scheme:\s*dark/.test(text);
    const wantsLight = /prefers-color-scheme:\s*light/.test(text);
    if (wantsDark || wantsLight) {
      let next = text;
      if (m !== "auto") {
        const match = (wantsDark && m === "dark") || (wantsLight && m === "light");
        // Keep any other condition in the rule (like a width): only the colour part changes.
        next = text.replace(/\(\s*prefers-color-scheme:\s*(dark|light)\s*\)/g, match ? "(min-width: 0px)" : "(max-width: -1px)");
      }
      if (rule.media.mediaText !== next) rule.media.mediaText = next;
    }
    if (rule.cssRules) walk(rule.cssRules, m);
  }
}

// Follow the device's own switch while on Auto.
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (theme() === "auto") applyTheme(); });
