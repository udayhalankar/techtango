// client/src/shell/layoutMode.js
// Which chrome wraps the signed-in pages:
//   "classic" - the original Navbar + Footer (components/Layout.js), unchanged
//   "shell"   - the AppShell (brand bar, module tabs, status strip, module nav)
//
// The choice is per browser (localStorage). The default comes from
// REACT_APP_DEFAULT_LAYOUT ("classic" or "shell"), else "shell".
// A link can force a mode with ?layout=classic or ?layout=shell; that choice
// is then remembered.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export const LAYOUT_STORAGE_KEY = "augmis.layoutMode";
export const LAYOUT_MODES = ["classic", "shell"];
export const LAYOUT_CHANGE_EVENT = "augmis:layout-mode";

const valid = (m) => (LAYOUT_MODES.includes(m) ? m : null);

export function defaultLayoutMode() {
  return valid(String(process.env.REACT_APP_DEFAULT_LAYOUT || "").toLowerCase()) || "shell";
}

export function readLayoutMode() {
  try {
    const fromUrl = valid(new URLSearchParams(window.location.search).get("layout"));
    if (fromUrl) {
      localStorage.setItem(LAYOUT_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    return valid(localStorage.getItem(LAYOUT_STORAGE_KEY)) || defaultLayoutMode();
  } catch (_) {
    return defaultLayoutMode();
  }
}

export function writeLayoutMode(mode) {
  const m = valid(mode);
  if (!m) return;
  try { localStorage.setItem(LAYOUT_STORAGE_KEY, m); } catch (_) { /* private mode */ }
  window.dispatchEvent(new CustomEvent(LAYOUT_CHANGE_EVENT, { detail: m }));
}

const LayoutModeContext = createContext(null);

export function LayoutModeProvider({ children }) {
  const [mode, setModeState] = useState(readLayoutMode);

  useEffect(() => {
    const onChange = (e) => setModeState(valid(e.detail) || readLayoutMode());
    const onStorage = (e) => { if (e.key === LAYOUT_STORAGE_KEY) setModeState(readLayoutMode()); };
    window.addEventListener(LAYOUT_CHANGE_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(LAYOUT_CHANGE_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setMode = useCallback((m) => writeLayoutMode(m), []);
  const value = useMemo(
    () => ({ mode, isShell: mode === "shell", setMode, toggle: () => writeLayoutMode(mode === "shell" ? "classic" : "shell") }),
    [mode, setMode]
  );
  return <LayoutModeContext.Provider value={value}>{children}</LayoutModeContext.Provider>;
}

// Works without a provider too (tests, isolated renders): falls back to storage.
export function useLayoutMode() {
  const ctx = useContext(LayoutModeContext);
  if (ctx) return ctx;
  const mode = readLayoutMode();
  return { mode, isShell: mode === "shell", setMode: writeLayoutMode, toggle: () => writeLayoutMode(mode === "shell" ? "classic" : "shell") };
}

// Heights of the shell chrome. Pages that pin content with position: fixed
// read these through CSS variables (see AppShell), with their classic numbers
// as fallbacks, so the classic layout is untouched.
export const SHELL_BRAND_H = 64;
export const SHELL_NAV_H = 48;
export const SHELL_STRIP_H = 34;
export const SHELL_TOP = SHELL_BRAND_H + SHELL_NAV_H + SHELL_STRIP_H; // 146
export const SHELL_SUBNAV_H = 44; // module menu row (RMS), when the module has one
