// Connects the "localStorage" of an uploaded application with its database tables.
//
// An application usually saves everything as one long text. Here that text is cut
// into cells (one per record, one per remaining part), and only the cells that
// really changed are sent. Two people who work on different records, or on
// different fields of one record, therefore do not overwrite each other.

export const isPlain = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

export function isEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => isEqual(v, b[i]));
  if (!isPlain(a) || !isPlain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && isEqual(a[k], b[k]));
}

/** Combines two changes of the same value. clash: both changed the same thing; "mine" is returned for it. */
export function merge3(base, mine, theirs) {
  if (isEqual(mine, theirs) || isEqual(theirs, base)) return { value: mine, clash: false };
  if (isEqual(mine, base)) return { value: theirs, clash: false };
  if (!isPlain(mine) || !isPlain(theirs) || (base !== undefined && !isPlain(base))) return { value: mine, clash: true };
  const value = {};
  let clash = false;
  new Set([...Object.keys(theirs), ...Object.keys(mine)]).forEach((k) => {
    const r = merge3(base?.[k], mine[k], theirs[k]);
    if (r.clash) clash = true;
    if (r.value !== undefined) value[k] = r.value;
  });
  return { value, clash };
}

const mergeNames = (base = [], mine = [], theirs = []) =>
  [...theirs.filter((n) => mine.includes(n) || !base.includes(n)), ...mine.filter((n) => !theirs.includes(n) && !base.includes(n))];

// Records without an identifier (log lines) are recognised by their content.
function hash(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${text.length.toString(36)}`;
}

// Same content, same text, whatever the order of the properties is.
const canonical = (v) => JSON.stringify(v, (_k, x) => (isPlain(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

export function localIds(list, keyField) {
  const seen = new Set();
  return list.map((item) => {
    const v = isPlain(item) ? item[keyField] : undefined;
    const ok = (typeof v === "string" && v && v.length <= 200) || typeof v === "number";
    const id = ok ? `k:${v}` : `h:${hash(canonical(item))}`;
    let unique = id;
    for (let n = 2; seen.has(unique); n += 1) unique = `${id}#${n}`;
    seen.add(unique);
    return unique;
  });
}

/** Keeps the positions of records that stay in order and finds room for the others. */
export function placeAll(ids, known) {
  const out = new Map();
  let last = -Infinity;
  for (let i = 0; i < ids.length; i += 1) {
    let p = known.get(ids[i]);
    if (p === undefined || p <= last) {
      let next;
      for (let j = i + 1; j < ids.length && next === undefined; j += 1) {
        const q = known.get(ids[j]);
        if (q !== undefined && q > last) next = q;
      }
      if (next === undefined) p = last === -Infinity ? 1 : last + 1;
      else p = last === -Infinity ? next - 1 : (last + next) / 2;
      if (p <= last || p === next) return new Map(ids.map((id, n) => [id, n + 1])); // no room left: number again
    }
    out.set(ids[i], p);
    last = p;
  }
  return out;
}

const MAX_BATCH = 6 * 1024 * 1024;
const MAX_CELL = 9 * 1024 * 1024;

/**
 * design:  { storage, tables } of the running application
 * data:    { revision, state, records } from the server
 * send:    (ops) => Promise<{ results, revision, changed }>
 * onStatus({ state: 'saved'|'saving'|'error', message }), onConflict(text), onStale()
 */
export function createSync({ design, data, send, onStatus = () => {}, onConflict = () => {}, onStale = () => {}, delay = 400, retryDelay = 10000 }) {
  const id = (...p) => JSON.stringify(p);
  const known = new Map();   // cell -> { value, version, position, key } on the server
  const mine = new Map();    // cell -> { value, position } as the application has it now
  const synced = new Map();  // cell -> value the application had when it was last in step
  const byKey = new Map();   // storage key -> set of its cells
  const texts = new Map();   // storage key -> text, exactly as the application saved it
  const dirty = new Set();
  let revision = data.revision;
  let timer = null;
  let running = null;

  const ruleOf = (key) => design.storage.find((s) => !s.prefix && s.key === key) || design.storage.find((s) => s.prefix && key.startsWith(s.key));
  const tableOf = (key, path) => design.tables.find((t) => t.source.type === "storage" && t.source.key === key && t.source.path === path);

  // Text of one storage key -> its cells
  function split(key, text) {
    const cells = new Map();
    if (text === null) return cells;
    const rule = ruleOf(key);
    const table = rule?.scope === "shared" && rule.shape === "array" ? tableOf(key, null) : null;
    const records = (t, list) => {
      const ids = localIds(list, t.keyField);
      const at = new Map();
      ids.forEach((x) => {
        const cell = id("record", t.name, x);
        const p = mine.get(cell)?.position ?? known.get(cell)?.position;
        if (p !== undefined) at.set(x, p);
      });
      const places = placeAll(ids, at);
      ids.forEach((x, i) => cells.set(id("record", t.name, x), { value: list[i], position: places.get(x) }));
    };
    if (!table && !(rule?.scope === "shared" && rule.shape === "object")) {
      cells.set(id("state", key, ""), { value: text });
      return cells;
    }
    const value = JSON.parse(text);
    if (table) {
      if (!Array.isArray(value)) throw new Error("unexpected format");
      cells.set(id("state", key, ""), { value: "1" }); // the list exists, even when it is empty
      records(table, value);
      return cells;
    }
    if (!isPlain(value)) throw new Error("unexpected format");
    cells.set(id("state", key, "$"), { value: Object.keys(value) });
    Object.keys(value).forEach((name) => {
      const t = tableOf(key, name);
      if (t && Array.isArray(value[name])) records(t, value[name]);
      else if (!t) cells.set(id("state", key, `p:${name}`), { value: value[name] });
    });
    // A list that is missing (not empty) was not deleted on purpose: keep its records.
    design.tables.filter((t) => t.source.type === "storage" && t.source.key === key && !Array.isArray(value[t.source.path])).forEach((t) => {
      (byKey.get(key) || []).forEach((cell) => {
        const [kind, name] = JSON.parse(cell);
        if (kind === "record" && name === t.name) cells.set(cell, mine.get(cell));
      });
    });
    return cells;
  }

  // ---------- what the application sees when it starts ----------
  const stateOf = (key, part) => data.state.find((s) => s.key === key && s.part === part);
  const listOf = (t) => (data.records[t.name] || []).map((r) => r.data);
  function compose(rule) {
    const { key } = rule;
    if (rule.scope !== "shared" || rule.shape === "value") return stateOf(key, "")?.value ?? null;
    if (rule.shape === "array") {
      const t = tableOf(key, null);
      if (!t) return stateOf(key, "")?.value ?? null;
      const list = listOf(t);
      return list.length || stateOf(key, "") ? JSON.stringify(list) : null;
    }
    const tables = design.tables.filter((t) => t.source.type === "storage" && t.source.key === key);
    const names = stateOf(key, "$")?.value;
    if (!names && !tables.some((t) => listOf(t).length)) return null;
    const out = {};
    const defaults = rule.defaults || {};
    new Set([...(names || Object.keys(defaults)), ...tables.filter((t) => listOf(t).length).map((t) => t.source.path)]).forEach((name) => {
      const t = tables.find((x) => x.source.path === name);
      const s = stateOf(key, `p:${name}`);
      if (t) out[name] = listOf(t);
      else if (s) out[name] = s.value;
      else if (defaults[name] !== undefined) out[name] = defaults[name];
    });
    return JSON.stringify(out);
  }

  data.state.forEach((s) => known.set(id("state", s.key, s.part), { value: s.value, version: s.version }));
  design.tables.filter((t) => t.source.type === "storage").forEach((t) => {
    const rows = data.records[t.name] || [];
    localIds(rows.map((r) => r.data), t.keyField).forEach((x, i) => known.set(id("record", t.name, x),
      { value: rows[i].data, version: rows[i].version, position: rows[i].position, key: rows[i].key }));
  });
  const keys = new Set([...design.storage.filter((s) => !s.prefix).map((s) => s.key), ...data.state.filter((s) => s.part === "").map((s) => s.key)]);
  keys.forEach((key) => {
    const text = compose(ruleOf(key)?.prefix || !ruleOf(key) ? { key, scope: "personal" } : ruleOf(key));
    if (text === null) return;
    texts.set(key, text);
    const cells = split(key, text);
    byKey.set(key, new Set(cells.keys()));
    cells.forEach((c, cell) => { mine.set(cell, c); synced.set(cell, c.value); });
  });

  // ---------- changes ----------
  function set(key, text) {
    if (text === null) texts.delete(key);
    else texts.set(key, text);
    let cells;
    try { cells = split(key, text); } catch {
      onStatus({ state: "error", message: "The application saved data in a format that does not fit its tables." });
      return;
    }
    const before = byKey.get(key) || new Set();
    before.forEach((cell) => {
      if (!cells.has(cell)) { mine.delete(cell); dirty.add(cell); }
    });
    cells.forEach((c, cell) => {
      const old = mine.get(cell);
      if (!old || old.position !== c.position || !isEqual(old.value, c.value)) dirty.add(cell);
      mine.set(cell, c);
    });
    byKey.set(key, new Set(cells.keys()));
    if (!dirty.size) return;
    onStatus({ state: "saving" });
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }

  const describe = (cell) => {
    const [, name] = JSON.parse(cell);
    return design.tables.find((t) => t.name === name)?.label || name;
  };

  // One cell -> the change to send; null when there is nothing to do.
  function change(cell) {
    const [kind, name, part] = JSON.parse(cell);
    const server = known.get(cell);
    const now = mine.get(cell);
    const base = synced.get(cell);
    const op = kind === "record" ? { t: "record", table: name, key: server?.key || part } : { t: "state", key: name, part };
    op.base = server?.version || 0;
    if (!now) {
      if (!server) return null;
      if (kind === "record" && base !== undefined && !isEqual(base, server.value)) return { clash: "was changed by someone else, so it was not deleted" };
      return { op: { ...op, remove: true } };
    }
    if (kind === "record") {
      if (!server && base !== undefined) return { clash: "was deleted by someone else, so your change was not saved" };
      const m = server ? merge3(base, now.value, server.value) : { value: now.value };
      if (m.clash) return { clash: base === undefined ? "already exists: someone else just used the same number" : "was changed by someone else at the same time, so your change was not saved" };
      if (server && server.position === now.position && isEqual(m.value, server.value)) return null;
      return { op: { ...op, value: m.value, position: now.position } };
    }
    const value = !server ? now.value : part === "$" ? mergeNames(base, now.value, server.value) : merge3(base, now.value, server.value).value;
    return server && isEqual(value, server.value) ? null : { op: { ...op, value } };
  }

  const settle = (cell, value) => { // the server now has what the application had at that moment
    if (value === undefined) synced.delete(cell);
    else synced.set(cell, value);
    const now = mine.get(cell);
    if (now ? isEqual(now.value, value) : value === undefined) dirty.delete(cell);
  };

  async function run() {
    for (let round = 0; dirty.size && round < 50; round += 1) {
      const batch = [];
      let size = 0;
      for (const cell of dirty) {
        const c = change(cell);
        const sent = mine.get(cell);
        if (!c) { settle(cell, sent?.value); continue; }
        if (c.clash) {
          dirty.delete(cell);
          onConflict(`A record in "${describe(cell)}" ${c.clash}.`);
          onStale();
          continue;
        }
        const length = c.op.remove ? 200 : JSON.stringify(c.op.value ?? null).length * 1.05;
        if (length > MAX_CELL) {
          const e = new Error(`An entry in "${describe(cell)}" is too large to save. Use smaller attachments.`);
          e.final = true;
          throw e;
        }
        if (batch.length && (size + length > MAX_BATCH || batch.length >= 500)) break;
        size += length;
        batch.push({ cell, op: c.op, sent });
      }
      if (!batch.length) continue;
      const res = await send(batch.map((b) => b.op));
      batch.forEach(({ cell, op, sent }, i) => {
        const r = res.results[i];
        if (r.ok) {
          if (op.remove) known.delete(cell);
          else known.set(cell, { value: op.value, version: r.version, position: op.position, key: op.key });
          settle(cell, sent?.value);
          const now = mine.get(cell);
          if (now && now.position !== sent?.position) dirty.add(cell);
        } else if (r.current) known.set(cell, { ...r.current, key: op.key }); // combined in the next round
        else known.delete(cell);
      });
      if (res.revision - (res.changed ? 1 : 0) !== revision) onStale();
      revision = res.revision;
    }
  }

  function flush() {
    clearTimeout(timer);
    if (running) return running;
    if (!dirty.size) return Promise.resolve(true);
    onStatus({ state: "saving" });
    running = run().then(() => {
      running = null;
      if (dirty.size) return flush();
      onStatus({ state: "saved" });
      return true;
    }, (e) => {
      running = null;
      const status = e?.response?.status;
      onStatus({ state: "error", message: e?.response?.data?.error || (e?.final ? e.message : "The server could not be reached. Your changes are kept and will be sent again.") });
      if (!e?.final && (!status || status >= 500 || status === 429)) timer = setTimeout(flush, retryDelay);
      return false;
    });
    return running;
  }

  return {
    storage: () => Object.fromEntries(texts),
    set,
    flush,
    pending: () => dirty.size > 0 || Boolean(running),
    seen: (r) => { if (!running && r !== revision) onStale(); },
    stop: () => clearTimeout(timer),
  };
}
