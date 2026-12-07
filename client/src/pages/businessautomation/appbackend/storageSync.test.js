import { createSync, merge3, placeAll } from "./storageSync";

const KEY = "shop";
const design = {
  storage: [
    { key: KEY, prefix: false, shape: "object", scope: "shared", personalParts: ["user"], parts: [], defaults: { user: { name: "new" }, orders: [], log: [], settings: {} } },
    { key: "theme", prefix: false, shape: "value", scope: "personal", personalParts: [], parts: [], defaults: {} },
    { key: "tasks", prefix: false, shape: "array", scope: "shared", personalParts: [], parts: [], defaults: {} },
  ],
  tables: [
    { name: "orders", label: "Orders", keyField: "id", source: { type: "storage", key: KEY, path: "orders" } },
    { name: "log", label: "Log", keyField: "id", source: { type: "storage", key: KEY, path: "log" } },
    { name: "tasks", label: "Tasks", keyField: "id", source: { type: "storage", key: "tasks", path: null } },
  ],
};

// A small server with the same rules as store.js: versions, conflicts, personal parts.
function fakeServer() {
  const cells = new Map();
  let revision = 0;
  const cellId = (user, op) => JSON.stringify(op.t === "record" ? ["r", op.table, op.key] : [op.key === "theme" || op.part === "p:user" ? user : 0, op.key, op.part]);
  return {
    cells,
    load: (user) => {
      const state = [];
      const records = { orders: [], log: [], tasks: [] };
      cells.forEach((c, k) => {
        const [a, b, d] = JSON.parse(k);
        if (a === "r") records[b].push({ key: d, data: c.value, version: c.version, position: c.position });
        else if (a === 0 || a === user) state.push({ key: b, part: d, value: c.value, version: c.version });
      });
      Object.values(records).forEach((l) => l.sort((x, y) => x.position - y.position));
      return JSON.parse(JSON.stringify({ revision, state, records }));
    },
    send: (user) => async (ops) => {
      const results = JSON.parse(JSON.stringify(ops)).map((op) => {
        const k = cellId(user, op);
        const cur = cells.get(k);
        if ((cur?.version || 0) !== op.base) return cur || !op.remove ? { ok: false, current: cur ? { ...cur } : null } : { ok: true, version: 0 };
        if (op.remove) { cells.delete(k); return { ok: true, version: 0 }; }
        cells.set(k, { value: op.value, version: op.base + 1, position: op.position });
        return { ok: true, version: op.base + 1 };
      });
      revision += 1;
      return { results, revision, changed: true };
    },
  };
}
const open = (server, user, extra) => {
  const s = createSync({ design, data: server.load(user), send: server.send(user), delay: 0, ...extra });
  s.read = (key = KEY) => (s.storage()[key] === undefined ? null : JSON.parse(s.storage()[key]));
  s.save = (value, key = KEY) => { s.set(key, JSON.stringify(value)); return s.flush(); };
  return s;
};
const start = { user: { name: "A" }, orders: [], log: [], settings: { vat: 5, seq: {} } };

test("the application gets back exactly what it saved", async () => {
  const server = fakeServer();
  const a = open(server, 1);
  expect(a.read()).toBeNull();
  const value = { ...start, orders: [{ id: "2", n: 1 }, { id: "1", n: 2 }], log: [{ at: "x" }, { at: "x" }, { at: "y" }] };
  await a.save(value);
  expect(open(server, 1).read()).toEqual(value);
  await a.save([], "tasks");
  expect(open(server, 1).read("tasks")).toEqual([]);
});

test("personal parts stay with the user, records are shared", async () => {
  const server = fakeServer();
  const a = open(server, 1);
  await a.save({ ...start, orders: [{ id: "1" }] });
  a.set("theme", "dark");
  await a.flush();
  const b = open(server, 2);
  expect(b.read().orders).toHaveLength(1);
  expect(b.read().user).toEqual({ name: "new" });
  expect(b.storage().theme).toBeUndefined();
});

test("only changed records are sent", async () => {
  const server = fakeServer();
  const ops = [];
  const a = open(server, 1, { send: (list) => { ops.push(...list); return server.send(1)(list); } });
  await a.save({ ...start, orders: [{ id: "1", n: 1 }, { id: "2", n: 1 }] });
  ops.length = 0;
  await a.save({ ...start, orders: [{ id: "3", n: 1 }, { id: "1", n: 1 }, { id: "2", n: 5 }] });
  expect(ops.map((o) => o.key)).toEqual(["k:3", "k:2"]);
  expect(open(server, 1).read().orders.map((o) => o.id)).toEqual(["3", "1", "2"]);
});

test("two users at the same time: both changes are kept", async () => {
  const server = fakeServer();
  await open(server, 1).save({ ...start, orders: [{ id: "1", n: 1, note: "" }] });
  const stale = jest.fn();
  const conflict = jest.fn();
  const a = open(server, 1);
  const b = open(server, 2, { onStale: stale, onConflict: conflict });
  const av = a.read();
  const bv = b.read();
  await a.save({ ...av, orders: [{ id: "1", n: 2, note: "" }, { id: "a" }], settings: { vat: 5, seq: { A: 1 } } });
  await b.save({ ...bv, orders: [{ id: "1", n: 1, note: "hello" }, { id: "b" }], settings: { vat: 7, seq: {} } });
  const end = open(server, 3).read();
  expect(end.orders).toEqual(expect.arrayContaining([{ id: "1", n: 2, note: "hello" }, { id: "a" }, { id: "b" }]));
  expect(end.settings).toEqual({ vat: 7, seq: { A: 1 } });
  expect(conflict).not.toHaveBeenCalled();
  expect(stale).toHaveBeenCalled();
});

test("two users change the same field: the first one stays and the second one is told", async () => {
  const server = fakeServer();
  await open(server, 1).save({ ...start, orders: [{ id: "1", n: 1 }] });
  const conflict = jest.fn();
  const a = open(server, 1);
  const b = open(server, 2, { onConflict: conflict });
  await a.save({ ...a.read(), orders: [{ id: "1", n: 2 }] });
  await b.save({ ...b.read(), orders: [{ id: "1", n: 3 }] });
  expect(open(server, 3).read().orders).toEqual([{ id: "1", n: 2 }]);
  expect(conflict).toHaveBeenCalledTimes(1);
  // Deleting something that someone else just changed is refused too.
  const c = open(server, 1);
  const d = open(server, 2, { onConflict: conflict });
  await c.save({ ...c.read(), orders: [{ id: "1", n: 9 }] });
  await d.save({ ...d.read(), orders: [] });
  expect(open(server, 3).read().orders).toEqual([{ id: "1", n: 9 }]);
  expect(conflict).toHaveBeenCalledTimes(2);
});

test("after a failure the changes are kept and sent again", async () => {
  const server = fakeServer();
  let down = true;
  const states = [];
  const a = open(server, 1, { retryDelay: 5, onStatus: (s) => states.push(s.state), send: (ops) => (down ? Promise.reject(new Error("offline")) : server.send(1)(ops)) });
  await a.save(start);
  expect(a.pending()).toBe(true);
  down = false;
  await new Promise((r) => setTimeout(r, 40));
  expect(a.pending()).toBe(false);
  expect(states).toEqual(expect.arrayContaining(["error", "saved"]));
  expect(open(server, 1).read()).toEqual(start);
});

test("imported records appear before the application was ever opened", () => {
  const s = createSync({ design, send: jest.fn(), data: { revision: 1, state: [], records: { orders: [{ key: "k:1", data: { id: "1" }, position: 1, version: 1 }], log: [], tasks: [] } } });
  expect(JSON.parse(s.storage()[KEY])).toEqual({ user: { name: "new" }, orders: [{ id: "1" }], log: [], settings: {} });
});

test("a missing list does not delete its records, an empty one does", async () => {
  const server = fakeServer();
  const a = open(server, 1);
  await a.save({ ...start, orders: [{ id: "1" }] });
  await a.save({ ...start, orders: undefined });
  expect(open(server, 1).read().orders).toHaveLength(1);
  await a.save(start);
  expect(open(server, 1).read().orders).toHaveLength(0);
});

test("helpers", () => {
  expect(merge3({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1 })).toEqual({ value: { a: 2 }, clash: false });
  expect(merge3(1, 2, 3)).toEqual({ value: 2, clash: true });
  const p = placeAll(["n", "a", "m", "b", "z"], new Map([["a", 1], ["b", 2]]));
  expect([...p.values()]).toEqual([0, 1, 1.5, 2, 3]);
});
