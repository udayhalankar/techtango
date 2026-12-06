import axios from "axios";

// jsdom (Jest 27) has no fetch/Headers; provide minimal stand-ins.
class TestHeaders {
  constructor(init = {}) {
    this.map = {};
    Object.entries(init instanceof TestHeaders ? init.map : init).forEach(([k, v]) => this.set(k, v));
  }
  set(k, v) { this.map[k.toLowerCase()] = String(v); }
  get(k) { return this.map[k.toLowerCase()]; }
  has(k) { return k.toLowerCase() in this.map; }
}

let fetchMock;
let isOwnApiUrl;

beforeAll(() => {
  global.Headers = TestHeaders;
  fetchMock = jest.fn(() => Promise.resolve({ ok: true }));
  window.fetch = fetchMock;
  // Import after the fetch mock exists so the wrapper wraps the mock.
  const mod = require("./attachAuthToken");
  isOwnApiUrl = mod.isOwnApiUrl;
  mod.installAuthTokenAttachment();
});

beforeEach(() => {
  fetchMock.mockClear();
  localStorage.setItem("token", "tok123");
});

test("recognises this app's API URLs only", () => {
  expect(isOwnApiUrl("/api/tables")).toBe(true);
  expect(isOwnApiUrl(`${window.location.origin}/api/x`)).toBe(true);
  expect(isOwnApiUrl("/apix/tables")).toBe(false);
  expect(isOwnApiUrl("/static/app.js")).toBe(false);
  expect(isOwnApiUrl("https://evil.example.com/api/tables")).toBe(false);
  expect(isOwnApiUrl("")).toBe(false);
});

test("fetch to the API gets the token", async () => {
  await window.fetch("/api/tables");
  const [, init] = fetchMock.mock.calls[0];
  expect(init.headers.get("Authorization")).toBe("Bearer tok123");
});

test("fetch keeps an existing Authorization header", async () => {
  await window.fetch("/api/tables", { headers: { Authorization: "Bearer other" } });
  const [, init] = fetchMock.mock.calls[0];
  expect(init.headers.Authorization).toBe("Bearer other");
});

test("fetch to another site never gets the token", async () => {
  await window.fetch("https://evil.example.com/api/tables");
  const [, init] = fetchMock.mock.calls[0];
  expect(init.headers).toBeUndefined();
});

test("no token stored means no header", async () => {
  localStorage.removeItem("token");
  await window.fetch("/api/tables");
  const [, init] = fetchMock.mock.calls[0];
  expect(init.headers).toBeUndefined();
});

test("axios requests to the API get the token; others do not", async () => {
  const seen = [];
  const adapter = (config) => {
    seen.push(config);
    return Promise.resolve({ data: {}, status: 200, statusText: "OK", headers: {}, config });
  };
  await axios.get("/api/users", { adapter });
  await axios.get("https://evil.example.com/api/users", { adapter });
  const auth = (c) => (c.headers.get ? c.headers.get("Authorization") : c.headers.Authorization);
  expect(auth(seen[0])).toBe("Bearer tok123");
  expect(auth(seen[1])).toBeFalsy();
});
