// client/src/shell/useShellData.js
// Data the AppShell chrome needs: who is signed in (GET /api/auth/me) and
// whether the API and database are up (GET /api/health, /api/health/ready).
import { useEffect, useState } from "react";
import api from "../services/api";
import { apiUrl } from "../services/urls";

const ME_CACHE_KEY = "augmis.shell.me";

function localName() {
  return [localStorage.getItem("firstname"), localStorage.getItem("lastname")].filter(Boolean).join(" ");
}

// The cache is tied to the token so a different sign-in never shows the
// previous user's details.
const tokenTag = () => String(localStorage.getItem("token") || "").slice(-24);

function cachedMe() {
  try {
    const c = JSON.parse(sessionStorage.getItem(ME_CACHE_KEY) || "null");
    return c && c.tag === tokenTag() ? c.data : null;
  } catch (_) {
    return null;
  }
}

export function useShellSession() {
  const [me, setMe] = useState(cachedMe);

  useEffect(() => {
    let alive = true;
    api
      .get("/auth/me")
      .then(({ data }) => {
        if (!alive || !data) return;
        setMe(data);
        try { sessionStorage.setItem(ME_CACHE_KEY, JSON.stringify({ tag: tokenTag(), data })); } catch (_) { /* ignore */ }
      })
      .catch(() => { /* the chrome falls back to the locally stored name */ });
    return () => { alive = false; };
  }, []);

  let subscriptions = [];
  try {
    subscriptions = JSON.parse(localStorage.getItem("subscriptions") || "[]");
  } catch (_) { /* ignore */ }

  const name = me?.user_name && me.user_name !== "User" ? me.user_name : localName() || me?.email || "User";
  return {
    name,
    email: me?.email || null,
    role: me?.role || null,
    isAdmin: Boolean(me?.is_admin),
    tenantName: me?.tenant_name || null,
    tenantId: me?.tenant_id ?? null,
    picture: localStorage.getItem("picture") || null,
    subscriptions: Array.isArray(subscriptions) ? subscriptions : [],
  };
}

// status: "checking" | "ok" | "down"
export function useHealth(intervalMs = 60000) {
  const [state, setState] = useState({ api: "checking", db: "checking", env: null, checkedAt: null });

  useEffect(() => {
    let alive = true;
    const check = async () => {
      let apiState = "down";
      let dbState = "down";
      let env = null;
      try {
        const r = await fetch(apiUrl("/health"), { cache: "no-store" });
        if (r.ok) {
          apiState = "ok";
          env = (await r.json().catch(() => ({})))?.env || null;
        }
      } catch (_) { /* down */ }
      if (apiState === "ok") {
        try {
          const r = await fetch(apiUrl("/health/ready"), { cache: "no-store" });
          dbState = r.ok ? "ok" : "down";
        } catch (_) { /* down */ }
      }
      if (alive) setState({ api: apiState, db: dbState, env, checkedAt: new Date() });
    };
    check();
    const t = setInterval(check, intervalMs);
    return () => { alive = false; clearInterval(t); };
  }, [intervalMs]);

  return state;
}
