// client/src/shell/menuSettings.js
// Tenant display settings: which top-menu items are hidden
// (Administration → Settings → Display settings, /api/display-settings).
// Used by the AppShell module tabs and the classic Navbar.
//
// The list is loaded once per page load and shared by every caller. A save
// broadcasts the new list, so open menus update without a reload. While it
// loads, or if it cannot be loaded, every item is shown.
import { useEffect, useState } from "react";
import api from "../services/api";

export const MENU_SETTINGS_EVENT = "augmis:menu-settings";
// Menu items an administrator may hide. Administration is never hidden.
export const HIDEABLE_MENU_KEYS = ["home", "assignments", "forms", "ba", "rms"];

let cache = null;      // string[] once loaded
let cacheToken = null; // the sign-in the cache belongs to
let pending = null;    // in-flight request

const currentToken = () => { try { return localStorage.getItem("token"); } catch (_) { return null; } };

function load() {
  const token = currentToken();
  if (cache && cacheToken === token) return Promise.resolve(cache);
  if (cacheToken !== token) { cache = null; cacheToken = token; }
  if (!pending) {
    pending = api
      .get("/display-settings")
      .then((res) => {
        cache = Array.isArray(res.data?.hiddenMenuItems) ? res.data.hiddenMenuItems : [];
        return cache;
      })
      .catch(() => [])
      .finally(() => { pending = null; });
  }
  return pending;
}

export function useHiddenMenuItems() {
  const [hidden, setHidden] = useState(cache && cacheToken === currentToken() ? cache : []);
  useEffect(() => {
    let alive = true;
    if (currentToken()) load().then((list) => { if (alive) setHidden(list); });
    const onChange = (e) => setHidden(Array.isArray(e.detail) ? e.detail : []);
    window.addEventListener(MENU_SETTINGS_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(MENU_SETTINGS_EVENT, onChange);
    };
  }, []);
  return hidden;
}

export async function saveHiddenMenuItems(list) {
  const res = await api.put("/display-settings", { hiddenMenuItems: list });
  cache = Array.isArray(res.data?.hiddenMenuItems) ? res.data.hiddenMenuItems : [];
  cacheToken = currentToken();
  window.dispatchEvent(new CustomEvent(MENU_SETTINGS_EVENT, { detail: cache }));
  return cache;
}

