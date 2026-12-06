// src/auth/attachAuthToken.js
// Adds the logged-in user's token to every request for this app's API that
// does not already carry an Authorization header. It covers plain axios and
// fetch calls that predate services/api.js, so server routes can require login.
import axios from "axios";
import { getAuthToken } from "./sessionManager";

function apiOrigins() {
  const out = new Set();
  if (typeof window !== "undefined") out.add(window.location.origin);
  const base = process.env.REACT_APP_API_URL;
  if (base) {
    try {
      out.add(new URL(base, window.location.origin).origin);
    } catch (_) {
      /* ignore malformed env value */
    }
  }
  return out;
}

// True for same-origin (or REACT_APP_API_URL-origin) URLs under /api.
export function isOwnApiUrl(url, origins = apiOrigins()) {
  if (!url) return false;
  let u;
  try {
    u = new URL(String(url), window.location.origin);
  } catch (_) {
    return false;
  }
  return origins.has(u.origin) && (u.pathname === "/api" || u.pathname.startsWith("/api/"));
}

function hasAuthHeader(headers) {
  if (!headers) return false;
  if (typeof Headers !== "undefined" && headers instanceof Headers) return headers.has("Authorization");
  return Object.keys(headers).some((k) => k.toLowerCase() === "authorization");
}

let installed = false;

export function installAuthTokenAttachment() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  axios.interceptors.request.use((config) => {
    const url = config.baseURL && !/^https?:/i.test(config.url || "")
      ? `${config.baseURL.replace(/\/$/, "")}/${String(config.url || "").replace(/^\//, "")}`
      : config.url;
    const token = getAuthToken();
    if (token && isOwnApiUrl(url) && !hasAuthHeader(config.headers)) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input?.url;
    const token = getAuthToken();
    if (!token || !isOwnApiUrl(url)) return nativeFetch(input, init);

    const existing = init.headers || (input instanceof Request ? input.headers : undefined);
    if (hasAuthHeader(existing)) return nativeFetch(input, init);

    const headers = new Headers(existing || {});
    headers.set("Authorization", `Bearer ${token}`);
    return nativeFetch(input, { ...init, headers });
  };
}
