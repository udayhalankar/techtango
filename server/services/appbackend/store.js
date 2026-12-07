// server/services/appbackend/store.js
// Database side of the App Backend Builder.
//
// Everything lives in its own schema, app_backend. The generic table routes
// (/api/table, /api/tables, /api/db, /api/upload, ...) only work on "public", so
// they cannot reach it. Each application belongs to one tenant, and every record
// table accepts rows of that tenant only (CHECK constraint).
const crypto = require('crypto');
const pool = require('../../db');
const { MIME, TEXT_TYPES, decode, extOf } = require('./package');
const { DesignError, toValue, isPlain, sameSource } = require('./design');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

const LOCK = 74210001; // advisory lock namespace: one writer per application
const tableRef = (appId, name) => `app_backend."r_${Number(appId)}_${name}"`;
// PostgreSQL cannot store the character U+0000 in JSON.
// eslint-disable-next-line no-control-regex
const toJson = (v) => JSON.stringify(v === undefined ? null : v, (_k, x) => (typeof x === 'string' && x.includes('\u0000') ? x.replace(/\u0000/g, '') : x));

let ready = null;
function ensureSchema() {
  if (!ready) {
    ready = pool.query(`
      CREATE SCHEMA IF NOT EXISTS app_backend;
      CREATE TABLE IF NOT EXISTS app_backend.apps (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        slug TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'published')),
        listing_id BIGINT,
        package_no INTEGER NOT NULL DEFAULT 0,
        draft JSONB,
        live JSONB,
        revision BIGINT NOT NULL DEFAULT 0,
        created_by INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_by INTEGER NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS apps_tenant_idx ON app_backend.apps (tenant_id);
      CREATE TABLE IF NOT EXISTS app_backend.files (
        app_id INTEGER NOT NULL REFERENCES app_backend.apps(id) ON DELETE CASCADE,
        package_no INTEGER NOT NULL,
        path TEXT NOT NULL,
        content BYTEA NOT NULL,
        PRIMARY KEY (app_id, package_no, path)
      );
      CREATE TABLE IF NOT EXISTS app_backend.state (
        app_id INTEGER NOT NULL REFERENCES app_backend.apps(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL,
        storage_key TEXT NOT NULL,
        part TEXT NOT NULL,
        value JSONB NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        updated_by INTEGER NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (app_id, user_id, storage_key, part)
      );
    `).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function transaction(work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const out = await work(db);
    await db.query('COMMIT');
    return out;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}
const lockApp = (db, appId) => db.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK, appId]);

// ---------- applications ----------
const APP_COLUMNS = 'id, tenant_id, name, description, slug, status, listing_id, package_no, draft, live, revision, created_by, created_at, updated_at';

async function getApp(actor, where, value, db = pool) {
  const column = where === 'id' ? 'id' : 'slug';
  if (column === 'id' && !/^\d{1,9}$/.test(String(value))) throw new HttpError(404, 'Application not found.');
  const { rows } = await db.query(`SELECT ${APP_COLUMNS} FROM app_backend.apps WHERE ${column} = $1 AND tenant_id = $2`, [value, actor.tenantId]);
  if (!rows.length) throw new HttpError(404, 'Application not found.');
  return rows[0];
}

/** The running application: published for all users of the tenant, "ready" for administrators only. */
async function getRunning(actor, slug) {
  const app = await getApp(actor, 'slug', slug);
  if (!app.live || (app.status !== 'published' && !actor.isAdmin)) throw new HttpError(404, 'Application not found.');
  return app;
}

async function saveUpload(actor, { appId, name, description, pkg, report, summary, design }) {
  return transaction(async (db) => {
    let app;
    if (appId) {
      await lockApp(db, Number(appId) || 0);
      app = await getApp(actor, 'id', appId, db);
    } else {
      const { rows } = await db.query(
        `INSERT INTO app_backend.apps (tenant_id, name, description, created_by, updated_by) VALUES ($1, $2, $3, $4, $4) RETURNING ${APP_COLUMNS}`,
        [actor.tenantId, name, description, actor.userId],
      );
      [app] = rows;
    }
    const no = app.package_no + 1;
    for (const f of pkg.files) {
      await db.query('INSERT INTO app_backend.files (app_id, package_no, path, content) VALUES ($1, $2, $3, $4)', [app.id, no, f.path, f.content]);
    }
    // Keep only the package in use and the new one.
    await db.query('DELETE FROM app_backend.files WHERE app_id = $1 AND package_no <> ALL($2::int[])', [app.id, [no, app.live?.package || 0]]);
    const draft = { package: no, entry: pkg.entry, report, summary, design };
    await db.query('UPDATE app_backend.apps SET package_no = $2, draft = $3, updated_by = $4, updated_at = now() WHERE id = $1', [app.id, no, toJson(draft), actor.userId]);
    return app.id;
  });
}

async function loadPackage(appId, side) {
  const { rows } = await pool.query('SELECT path, content FROM app_backend.files WHERE app_id = $1 AND package_no = $2 ORDER BY path', [appId, side.package]);
  return {
    entry: side.entry,
    skipped: [],
    findings: [],
    files: rows.map((r) => {
      const ext = extOf(r.path);
      return { path: r.path, ext, mime: MIME[ext], content: r.content, ...(TEXT_TYPES.has(ext) ? { text: decode(r.content) } : {}) };
    }),
  };
}

// ---------- build ----------
const builtTables = (side) => (side?.design?.tables || []).filter((t) => t.include);

async function createTable(db, app, t) {
  const ref = tableRef(app.id, t.name);
  await db.query(`
    CREATE TABLE IF NOT EXISTS ${ref} (
      id BIGSERIAL PRIMARY KEY,
      tenant_id INTEGER NOT NULL DEFAULT ${Number(app.tenant_id)} CHECK (tenant_id = ${Number(app.tenant_id)}),
      record_key TEXT NOT NULL,
      data JSONB NOT NULL,
      position DOUBLE PRECISION NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_by INTEGER NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "r_${Number(app.id)}_${t.name}_key" ON ${ref} (record_key) WHERE NOT is_deleted`);
}

// Creates the tables of the draft and makes the draft the running version.
async function build(actor, appId) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (!app.draft) throw new HttpError(400, 'There is nothing new to build.');
    if (!app.draft.report?.passed) throw new HttpError(400, 'The security scan found problems. Upload a corrected version first.');
    const { design } = app.draft;

    for (const old of builtTables(app.live)) {
      const now = design.tables.find((t) => t.name === old.name && t.include);
      if (now && sameSource(now.source, old.source)) {
        now.keyField = old.keyField; // records are already stored with this identifier
        continue;
      }
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${tableRef(app.id, old.name)} WHERE NOT is_deleted`);
      if (rows[0].n) throw new HttpError(409, `The table "${old.label}" contains ${rows[0].n} record(s), so it cannot be removed or turned off.`);
      await db.query(`DROP TABLE ${tableRef(app.id, old.name)}`);
    }
    // Who can see a value must not change once there is data.
    design.storage.forEach((s) => {
      const old = app.live?.design?.storage?.find((x) => x.key === s.key);
      if (!old) return;
      s.scope = old.scope;
      s.personalParts = [...new Set([...old.personalParts, ...s.personalParts.filter((p) => !old.parts.includes(p))])];
    });

    for (const t of builtTables(app.draft)) {
      await createTable(db, app, t);
      if (t.source.type !== 'storage' || builtTables(app.live).some((o) => o.name === t.name)) continue;
      // This list was saved as one value until now: move it into the new table.
      const part = t.source.path === null ? '' : `p:${t.source.path}`;
      const { rows } = await db.query('DELETE FROM app_backend.state WHERE app_id = $1 AND user_id = 0 AND storage_key = $2 AND part = $3 RETURNING value', [app.id, t.source.key, part]);
      let list = rows[0]?.value;
      if (t.source.path === null && typeof list === 'string') { try { list = JSON.parse(list); } catch { list = []; } }
      if (!Array.isArray(list)) list = [];
      for (let i = 0; i < list.length; i += 1) await insertRecord(db, app, t, { data: list[i], position: i + 1, userId: actor.userId });
    }
    const status = app.status === 'published' ? 'published' : 'ready';
    await db.query('UPDATE app_backend.apps SET live = $2, draft = NULL, slug = COALESCE(slug, $3), status = $4, revision = revision + 1, updated_by = $5, updated_at = now() WHERE id = $1',
      [app.id, toJson(app.draft), `${(app.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)) || 'app'}_u${app.id}`, status, actor.userId]);
    await db.query('DELETE FROM app_backend.files WHERE app_id = $1 AND package_no <> $2', [app.id, app.draft.package]);
    if (app.listing_id) await db.query('UPDATE aiappbuilder_applications SET app_name = $2, date_modified = now() WHERE id = $1 AND tenant_id = $3', [app.listing_id, app.name, app.tenant_id]);
  });
}

// ---------- records ----------
const hash = (data) => `h:${crypto.createHash('sha256').update(toJson(data)).digest('hex').slice(0, 32)}`;

function recordKey(t, data) {
  const v = t.keyField && isPlain(data) ? data[t.keyField] : undefined;
  return (typeof v === 'string' && v && v.length <= 200) || typeof v === 'number' ? `k:${v}` : null;
}

async function insertRecord(db, app, t, { data, position, userId, key }) {
  const k = key || recordKey(t, data) || (t.source.type === 'storage' ? hash(data) : `k:${crypto.randomUUID()}`);
  const sql = `INSERT INTO ${tableRef(app.id, t.name)} (record_key, data, position, created_by, updated_by) VALUES ($1, $2, $3, $4, $4)
    ON CONFLICT (record_key) WHERE NOT is_deleted DO NOTHING RETURNING id, record_key, version`;
  let { rows } = await db.query(sql, [k, toJson(data), position, userId]);
  if (!rows.length && !key) ({ rows } = await db.query(sql, [`${k}:${crypto.randomUUID().slice(0, 8)}`, toJson(data), position, userId]));
  return rows[0] || null;
}

const runTable = (app, name, filter = () => true) => {
  const t = builtTables(app.live).find((x) => x.name === name && filter(x));
  if (!t) throw new HttpError(404, 'Table not found.');
  return t;
};

async function readState(actor, app) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); // values and records of the same moment
    const { rows: [{ revision }] } = await db.query('SELECT revision::int FROM app_backend.apps WHERE id = $1', [app.id]);
    const { rows: state } = await db.query(
      'SELECT storage_key AS key, part, value, version FROM app_backend.state WHERE app_id = $1 AND user_id = ANY($2::int[])', [app.id, [0, actor.userId]]);
    const records = {};
    for (const t of builtTables(app.live).filter((x) => x.source.type === 'storage')) {
      const { rows } = await db.query(`SELECT record_key AS key, data, position, version FROM ${tableRef(app.id, t.name)} WHERE NOT is_deleted AND tenant_id = $1 ORDER BY position, id`, [actor.tenantId]);
      records[t.name] = rows;
    }
    await db.query('COMMIT');
    return { revision, state, records };
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}

// Where a value belongs is decided here from the design, never by the browser.
function ownerOf(app, actor, key, part) {
  const s = app.live.design.storage.find((x) => !x.prefix && x.key === key)
    || app.live.design.storage.find((x) => x.prefix && key.startsWith(x.key));
  if (!s || s.scope !== 'shared') return part === '' ? actor.userId : null;
  if (s.shape !== 'object') return part === '' ? 0 : null;
  if (part === '$') return 0;
  if (!part.startsWith('p:')) return null;
  const name = part.slice(2);
  if (builtTables(app.live).some((t) => t.source.type === 'storage' && t.source.key === key && t.source.path === name)) return null;
  return s.personalParts.includes(name) ? actor.userId : 0;
}

/**
 * Saves changes of the running application. Every change names the version it is
 * based on; if someone else was faster, it is not applied and the current value
 * is returned, so the browser can combine both.
 */
async function sync(actor, app, ops) {
  if (!Array.isArray(ops) || ops.length > 2000) throw new HttpError(400, 'Too many changes at once.');
  return transaction(async (db) => {
    await lockApp(db, app.id);
    const results = [];
    let shared = false;
    for (const op of ops) {
      const base = Number.isInteger(op?.base) && op.base > 0 ? op.base : 0;
      if (op?.t === 'state') {
        const key = String(op.key ?? '');
        const part = String(op.part ?? '');
        const owner = key && key.length <= 300 && part.length <= 210 ? ownerOf(app, actor, key, part) : null;
        if (owner === null) throw new HttpError(400, 'The change does not fit the application.');
        const id = [app.id, owner, key, part];
        const where = 'app_id = $1 AND user_id = $2 AND storage_key = $3 AND part = $4';
        let r;
        if (op.remove) r = base ? await db.query(`DELETE FROM app_backend.state WHERE ${where} AND version = $5 RETURNING 0 AS version`, [...id, base]) : { rows: [] };
        else if (base) r = await db.query(`UPDATE app_backend.state SET value = $6, version = version + 1, updated_by = $7, updated_at = now() WHERE ${where} AND version = $5 RETURNING version`, [...id, base, toJson(op.value), actor.userId]);
        else r = await db.query('INSERT INTO app_backend.state (app_id, user_id, storage_key, part, value, updated_by) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING version', [...id, toJson(op.value), actor.userId]);
        if (r.rows.length) {
          results.push({ ok: true, version: r.rows[0].version });
          if (owner === 0) shared = true;
        } else {
          const cur = await db.query(`SELECT value, version FROM app_backend.state WHERE ${where}`, id);
          results.push(op.remove && !cur.rows.length ? { ok: true, version: 0 } : { ok: false, current: cur.rows[0] || null });
        }
      } else if (op?.t === 'record') {
        const t = runTable(app, op.table, (x) => x.source.type === 'storage');
        const key = String(op.key ?? '');
        if (!key || key.length > 260) throw new HttpError(400, 'The change does not fit the application.');
        const ref = tableRef(app.id, t.name);
        let r;
        if (op.remove) {
          r = await db.query(`UPDATE ${ref} SET is_deleted = true, version = version + 1, updated_by = $3, updated_at = now() WHERE record_key = $1 AND version = $2 AND NOT is_deleted RETURNING 0 AS version`, [key, base, actor.userId]);
        } else {
          const position = Number.isFinite(op.position) ? op.position : 0;
          if (base) {
            r = await db.query(`UPDATE ${ref} SET data = $3, position = $4, version = version + 1, updated_by = $5, updated_at = now() WHERE record_key = $1 AND version = $2 AND NOT is_deleted RETURNING version`, [key, base, toJson(op.value), position, actor.userId]);
          } else {
            const row = await insertRecord(db, app, t, { key, data: op.value, position, userId: actor.userId });
            r = { rows: row ? [row] : [] };
          }
        }
        if (r.rows.length) {
          results.push({ ok: true, version: r.rows[0].version });
          shared = true;
        } else {
          const cur = await db.query(`SELECT data AS value, version, position FROM ${ref} WHERE record_key = $1 AND NOT is_deleted`, [key]);
          results.push(op.remove && !cur.rows.length ? { ok: true, version: 0 } : { ok: false, current: cur.rows[0] || null });
        }
      } else throw new HttpError(400, 'Unknown change.');
    }
    return { results, changed: shared, revision: await touch(db, app, shared) };
  });
}

async function touch(db, app, changed = true) {
  const { rows } = await db.query(changed
    ? 'UPDATE app_backend.apps SET revision = revision + 1 WHERE id = $1 RETURNING revision::int'
    : 'SELECT revision::int FROM app_backend.apps WHERE id = $1', [app.id]);
  return rows[0].revision;
}

// ---------- records through input forms and Excel ----------
function recordFrom(t, values, old) {
  const data = isPlain(old) ? { ...old } : {};
  t.fields.forEach((f) => {
    if (old && !Object.prototype.hasOwnProperty.call(values, f.name)) return;
    if (t.source.type === 'storage' && f.name === t.keyField) {
      if (!old && values[f.name] !== undefined && values[f.name] !== null && values[f.name] !== '') data[f.name] = toValue(f, values[f.name]);
      return;
    }
    data[f.name] = toValue(f, values[f.name]);
  });
  return data;
}

/** Adds all records or none. rows: [{ row, values }]. */
async function addRecords(actor, app, t, rows) {
  const errors = [];
  const list = [];
  rows.forEach(({ row, values }) => {
    try { list.push({ row, data: recordFrom(t, isPlain(values) ? values : {}) }); } catch (e) {
      if (!(e instanceof DesignError)) throw e;
      errors.push({ row, message: e.message });
    }
  });
  if (errors.length) throw new HttpError(400, errors.length === 1 && rows.length === 1 ? errors[0].message : 'Some rows have mistakes. Nothing was saved.', { errors: errors.slice(0, 50) });
  return transaction(async (db) => {
    await lockApp(db, app.id);
    const { rows: [{ last }] } = await db.query(`SELECT COALESCE(max(position), 0)::float8 AS last FROM ${tableRef(app.id, t.name)} WHERE NOT is_deleted`);
    const numeric = t.fields.find((f) => f.name === t.keyField)?.type === 'number';
    const now = Date.now();
    for (let i = 0; i < list.length; i += 1) {
      const { data, row } = list[i];
      if (t.source.type === 'storage' && data[t.keyField] === undefined) data[t.keyField] = numeric ? now + i : crypto.randomUUID();
      const saved = await insertRecord(db, app, t, { key: recordKey(t, data), data, position: last + i + 1, userId: actor.userId });
      if (!saved) throw new HttpError(409, `${rows.length > 1 ? `Row ${row}: a` : 'A'} record with the ${t.keyField} "${data[t.keyField]}" already exists. Nothing was saved.`);
    }
    await touch(db, app);
    return list.length;
  });
}

async function listRecords(actor, app, t, { search = '', page = 0, size = 25 } = {}) {
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(size)) || 25));
  const offset = Math.max(0, Math.trunc(Number(page)) || 0) * limit;
  const params = [actor.tenantId];
  let where = 'NOT r.is_deleted AND r.tenant_id = $1';
  if (String(search).trim()) {
    params.push(`%${String(search).trim().slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`);
    where += ' AND EXISTS (SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(r.data) = \'object\' THEN r.data ELSE \'{}\'::jsonb END) v WHERE v.value ILIKE $2)';
  }
  const ref = tableRef(app.id, t.name);
  const { rows: [{ n }] } = await pool.query(`SELECT count(*)::int AS n FROM ${ref} r WHERE ${where}`, params);
  const { rows } = await pool.query(`SELECT r.id::int, r.data, r.version, r.updated_at, COALESCE(NULLIF(concat_ws(' ', u.firstname, u.lastname), ''), u.username) AS updated_by FROM ${ref} r LEFT JOIN users u ON u.id = r.updated_by
    WHERE ${where} ORDER BY r.id DESC LIMIT ${limit} OFFSET ${offset}`, params);
  return { total: n, rows };
}

async function changeRecord(actor, app, t, id, { values, version, remove }) {
  if (!/^\d{1,15}$/.test(String(id))) throw new HttpError(404, 'Record not found.');
  return transaction(async (db) => {
    await lockApp(db, app.id);
    const ref = tableRef(app.id, t.name);
    const { rows } = await db.query(`SELECT data, version FROM ${ref} WHERE id = $1 AND NOT is_deleted AND tenant_id = $2`, [id, actor.tenantId]);
    if (!rows.length) throw new HttpError(404, 'This record was deleted by someone else.');
    if (Number(version) !== rows[0].version) throw new HttpError(409, 'Someone else changed this record. Open it again to see the latest values.');
    if (remove) await db.query(`UPDATE ${ref} SET is_deleted = true, version = version + 1, updated_by = $2, updated_at = now() WHERE id = $1`, [id, actor.userId]);
    else {
      let data;
      try { data = recordFrom(t, isPlain(values) ? values : {}, rows[0].data); } catch (e) {
        throw e instanceof DesignError ? new HttpError(400, e.message) : e;
      }
      await db.query(`UPDATE ${ref} SET data = $2, version = version + 1, updated_by = $3, updated_at = now() WHERE id = $1`, [id, toJson(data), actor.userId]);
    }
    await touch(db, app);
  });
}

// ---------- publishing ----------
async function setPublished(actor, appId, on) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (!app.live) throw new HttpError(400, 'Build the application first.');
    // The entry under Custom Applications. It only lists the application: whether
    // it runs, and for whom, is decided by app_backend.apps.
    const schema = toJson({ appMode: 'uploaded', description: app.description, ui: { builder: 'uploaded' } });
    let listing = app.listing_id;
    if (listing) {
      const r = await db.query('UPDATE aiappbuilder_applications SET app_name = $2, schema_json = $3, status = $4, date_modified = now() WHERE id = $1 AND tenant_id = $5 RETURNING id',
        [listing, app.name, schema, on ? 'published' : 'unpublished', app.tenant_id]);
      if (!r.rows.length) listing = null;
    }
    if (!listing && on) {
      const r = await db.query(`INSERT INTO aiappbuilder_applications (app_name, app_slug, table_name, requirement, schema_json, status, created_by, tenant_id)
        VALUES ($1, $2, $3, $4, $5, 'published', $6, $7) RETURNING id`,
      [app.name, app.slug, `app_backend_${app.id}`, app.description, schema, actor.userId, app.tenant_id]);
      listing = r.rows[0].id;
    }
    await db.query('UPDATE app_backend.apps SET status = $2, listing_id = $3, updated_by = $4, updated_at = now() WHERE id = $1', [app.id, on ? 'published' : 'ready', listing, actor.userId]);
  });
}

async function clearData(actor, appId) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (app.status === 'published') throw new HttpError(409, 'Unpublish the application before you clear its data.');
    for (const t of builtTables(app.live)) await db.query(`DELETE FROM ${tableRef(app.id, t.name)}`);
    await db.query('DELETE FROM app_backend.state WHERE app_id = $1', [app.id]);
    await touch(db, app);
  });
}

async function removeApp(actor, appId) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (app.status === 'published') throw new HttpError(409, 'Unpublish the application before you delete it.');
    for (const t of builtTables(app.live)) await db.query(`DROP TABLE IF EXISTS ${tableRef(app.id, t.name)}`);
    if (app.listing_id) {
      await db.query('DELETE FROM aiappbuilder_favorites WHERE app_id = $1', [app.listing_id]);
      await db.query('DELETE FROM aiappbuilder_applications WHERE id = $1 AND tenant_id = $2', [app.listing_id, app.tenant_id]);
    }
    await db.query('DELETE FROM app_backend.apps WHERE id = $1', [app.id]);
  });
}

async function listApps(actor) {
  const { rows } = await pool.query(
    `SELECT a.id, a.name, a.description, a.slug, a.status, a.draft IS NOT NULL AS has_draft, a.updated_at, COALESCE(NULLIF(concat_ws(' ', u.firstname, u.lastname), ''), u.username) AS created_by,
            jsonb_path_query_array(COALESCE(a.draft, a.live), '$.design.tables[*] ? (@.include == true).label') AS tables
       FROM app_backend.apps a LEFT JOIN users u ON u.id = a.created_by WHERE a.tenant_id = $1 ORDER BY a.updated_at DESC`, [actor.tenantId]);
  return rows;
}

async function countRecords(app) {
  const out = {};
  for (const t of builtTables(app.live)) {
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${tableRef(app.id, t.name)} WHERE NOT is_deleted`);
    out[t.name] = rows[0].n;
  }
  return out;
}

async function updateDraft(actor, appId, change) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    // Changing a built application starts a new draft of the same package.
    const draft = app.draft || { ...app.live };
    const next = change(app, draft);
    await db.query('UPDATE app_backend.apps SET name = $2, description = $3, draft = $4, updated_by = $5, updated_at = now() WHERE id = $1',
      [app.id, next.name ?? app.name, next.description ?? app.description, toJson({ ...draft, design: next.design }), actor.userId]);
  });
}

async function publishedApps(actor) {
  const { rows } = await pool.query(`SELECT ${APP_COLUMNS} FROM app_backend.apps WHERE tenant_id = $1 AND live IS NOT NULL AND (status = 'published' OR $2) ORDER BY name`, [actor.tenantId, actor.isAdmin]);
  return rows;
}

module.exports = {
  HttpError, ensureSchema, getApp, getRunning, saveUpload, loadPackage, build, builtTables, runTable, readState, sync, addRecords,
  listRecords, changeRecord, setPublished, clearData, removeApp, listApps, countRecords, updateDraft, publishedApps,
};
