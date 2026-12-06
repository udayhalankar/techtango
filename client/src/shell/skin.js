// client/src/shell/skin.js
// The look of the AppShell layout. It does not change the layout itself.
//   "standard": the flat AUGMIS console look
//   "vibrant":  the same pages with soft gradients and coloured icons (the default)
//   "navy":     quiet EPD-dashboard look: one navy family, Segoe UI, plain tiles
//
// The choice is per browser (localStorage). The default comes from
// REACT_APP_DEFAULT_SKIN, else "vibrant". A link can force it with
// ?skin=vibrant, ?skin=navy or ?skin=standard; that choice is then remembered.
//
// The navy styles live in shell/navy.css and shell/navyTheme.js, and work the
// same way. The vibrant styles live in shell/vibrant.css and apply only while
// <html data-shell-skin="vibrant"> is set. AppShell sets that attribute while
// it is mounted, so the classic layout never sees them. Components only add
// class names and accent variables, which change nothing in "standard".
import { useEffect, useState } from "react";

export const SKIN_STORAGE_KEY = "augmis.shellSkin";
export const SKINS = ["standard", "vibrant", "navy"];
export const SKIN_CHANGE_EVENT = "augmis:shell-skin";

const valid = (s) => (SKINS.includes(s) ? s : null);

export function defaultSkin() {
  return valid(String(process.env.REACT_APP_DEFAULT_SKIN || "").toLowerCase()) || "vibrant";
}

export function readSkin() {
  try {
    const fromUrl = valid(new URLSearchParams(window.location.search).get("skin"));
    if (fromUrl) {
      localStorage.setItem(SKIN_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    return valid(localStorage.getItem(SKIN_STORAGE_KEY)) || defaultSkin();
  } catch (_) {
    return defaultSkin();
  }
}

export function writeSkin(skin) {
  const s = valid(skin);
  if (!s) return;
  try { localStorage.setItem(SKIN_STORAGE_KEY, s); } catch (_) { /* private mode */ }
  window.dispatchEvent(new CustomEvent(SKIN_CHANGE_EVENT, { detail: s }));
}

export function useShellSkin() {
  const [skin, setSkin] = useState(readSkin);
  useEffect(() => {
    const onChange = (e) => setSkin(valid(e.detail) || readSkin());
    const onStorage = (e) => { if (e.key === SKIN_STORAGE_KEY) setSkin(readSkin()); };
    window.addEventListener(SKIN_CHANGE_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SKIN_CHANGE_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return { skin, setSkin: writeSkin };
}

// Accent gradients for icons and card edges. Each entity keeps its colour
// (it follows the name, never the position in a list).
const ACCENTS = {
  blue: ["#2563eb", "#60a5fa"],
  violet: ["#7c3aed", "#a78bfa"],
  teal: ["#0d9488", "#2dd4bf"],
  amber: ["#d97706", "#fbbf24"],
  rose: ["#e11d48", "#fb7185"],
  indigo: ["#4338ca", "#818cf8"],
  green: ["#15803d", "#4ade80"],
  orange: ["#ea580c", "#fb923c"],
  cyan: ["#0369a1", "#38bdf8"],
  pink: ["#be185d", "#f472b6"],
};
const ORDER = Object.keys(ACCENTS);

// Known modules and pages get a fixed colour; anything else is hashed.
const NAMED = [
  [/rms|records/i, "blue"],
  [/business automation/i, "violet"],
  [/workflow/i, "indigo"],
  [/custom app|published|application builder/i, "teal"],
  [/assign|inbox|direct/i, "cyan"],
  [/outbox|sent/i, "green"],
  [/overdue|attention/i, "rose"],
  [/dms|document/i, "amber"],
  [/dashboard|chart|report/i, "orange"],
  [/case|cm$|enquir/i, "pink"],
  [/form/i, "teal"],
  [/data|entity|table|schema/i, "blue"],
  [/upload|import|bulk/i, "amber"],
];

export function accentFor(name = "") {
  const n = String(name);
  const hit = NAMED.find(([re]) => re.test(n));
  if (hit) return ACCENTS[hit[1]];
  let h = 0;
  for (let i = 0; i < n.length; i += 1) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return ACCENTS[ORDER[h % ORDER.length]];
}

// Inline style that hands the accent to vibrant.css. No effect in "standard".
export function accentVars(name) {
  const [a, b] = accentFor(name);
  return { "--accent-a": a, "--accent-b": b };
}
