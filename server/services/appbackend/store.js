// server/services/appbackend/store.js
// Database side of the App Backend Builder.
//
// The schema app_backend holds the uploaded files, the designs and the saved settings.
// The records are in registered cust_ tables (see tables.js). Each application belongs
// to one tenant, and every record table accepts rows of that tenant only.
const crypto = require('crypto');
const pool = require('../../db');
const { MIME, TEXT_TYPES, decode, extOf } = require('./package');
const { DesignError, toValue, isPlain, sameSource } = require('./design');
const { ensureRegistry } = require('../../security/tenantTables');
const { chooseName, suggestName } = require('../databaseName');
const { builtTables, tableRef, ensureListing, registerMain, createTable, dropTable, copyOldTables, dropOldTable } = require('./tables');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

const LOCK = 74210001; // advisory lock namespace: one writer per application
// PostgreSQL cannot store the character U+0000 in JSON.
// eslint-disable-next-line no-control-regex
const toJson = (v) => JSON.stringify(v === undefined ? null : v, (_k, x) => (typeof x === 'string' && x.includes('\u0000') ? x.replace(/\u0000/g, '') : x));

let ready = null;
function ensureSchema() {
  if (!ready) {
    ready = ensureRegistry().then(() => pool.query(`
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
      ALTER TABLE app_backend.apps ADD COLUMN IF NOT EXISTS db_name TEXT;
      ALTER TABLE app_backend.apps ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;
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
      -- The conversation of the creator with the AI (enhanceStore.js). proposal and history hold versions like live.
      CREATE TABLE IF NOT EXISTS app_backend.enhancements (
        app_id INTEGER PRIMARY KEY REFERENCES app_backend.apps(id) ON DELETE CASCADE,
        messages JSONB NOT NULL DEFAULT '[]',
        consent JSONB NOT NULL DEFAULT '{}',
        proposal JSONB,
        history JSONB NOT NULL DEFAULT '[]'
      );
    `)).then(nameOldApps).then(moveOldRecords).catch((e) => { ready = null; throw e; });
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
/** Deletes the files of versions that nobody needs any more. keep: package numbers */
const prune = (db, appId, keep) => db.query(`DELETE FROM app_backend.files f WHERE f.app_id = $1 AND f.package_no <> ALL($2::int[]) AND NOT EXISTS (
  SELECT 1 FROM app_backend.enhancements e, jsonb_array_elements(e.history || jsonb_build_array(e.proposal)) v
   WHERE e.app_id = $1 AND f.package_no::text IN (v->>'package', v->>'original'))`, [appId, keep.filter(Boolean)]);
async function savePackage(db, app, pkg) {
  const no = app.package_no + 1;
  for (const f of pkg.files) {
    await db.query('INSERT INTO app_backend.files (app_id, package_no, path, content) VALUES ($1, $2, $3, $4)', [app.id, no, f.path, f.content]);
  }
  await db.query('UPDATE app_backend.apps SET package_no = $2 WHERE id = $1', [app.id, no]);
  return no;
}
const lockApp = (db, appId) => db.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK, appId]);

// Before there was a choice, the tables were named after the application.
async function nameOldApps() {
  const { rows } = await pool.query('SELECT id, name, listing_id FROM app_backend.apps WHERE db_name IS NULL');
  for (const a of rows) {
    const name = suggestName(a.name);
    await pool.query('UPDATE app_backend.apps SET db_name = $2 WHERE id = $1', [a.id, name]);
    if (a.listing_id) await pool.query("UPDATE aiappbuilder_applications SET schema_json = schema_json || jsonb_build_object('databaseName', $2::text) WHERE id = $1", [a.listing_id, name]);
  }
}

// Applications of the first version: see copyOldTables().
async function moveOldRecords() {
  const { rows } = await pool.query('SELECT id FROM app_backend.apps WHERE live IS NOT NULL ORDER BY id');
  for (const { id } of rows) {
    await transaction(async (db) => {
      await lockApp(db, id);
      const { rows: [app] } = await db.query(`SELECT ${APP_COLUMNS} FROM app_backend.apps WHERE id = $1`, [id]);
      if (app) await copyOldTables(db, app);
    });
  }
}

// ---------- applications ----------
const APP_COLUMNS = `id, tenant_id, name, description, db_name, slug, status, hidden, listing_id, package_no, draft, live, revision, created_by, created_at, updated_at,
  (SELECT jsonb_object_agg(t.logical_name, t.table_name) FROM aiappbuilder_application_tables t WHERE t.app_id = listing_id) AS tables`;

async function getApp(actor, where, value, db = pool) {
  const column = where === 'id' ? 'id' : 'slug';
  if (column === 'id' && !/^\d{1,9}$/.test(String(value))) throw new HttpError(404, 'Application not found.');
  const { rows } = await db.query(`SELECT ${APP_COLUMNS} FROM app_backend.apps WHERE ${column} = $1 AND tenant_id = $2`, [value, actor.tenantId]);
  if (!rows.length) throw new HttpError(404, 'Application not found.');
  return rows[0];
}

/** The running application: published for all users of the tenant, "ready" for administrators only, hidden for nobody. */
async function getRunning(actor, slug) {
  const app = await getApp(actor, 'slug', slug);
  if (!app.live || app.hidden || (app.status !== 'published' && !actor.isAdmin)) throw new HttpError(404, 'Application not found.');
  return app;
}

/** connected: { original, samples } when AI connected the screens; original is the package as it was uploaded. */
async function saveUpload(actor, { appId, name, description, databaseName, pkg, report, summary, design, connected }) {
  return transaction(async (db) => {
    let app;
    if (appId) {
      await lockApp(db, Number(appId) || 0);
      app = await getApp(actor, 'id', appId, db);
    } else {
      await lockApp(db, 0); // one new name at a time
      const { rows } = await db.query(
        `INSERT INTO app_backend.apps (tenant_id, name, description, created_by, updated_by, db_name) VALUES ($1, $2, $3, $4, $4, $5) RETURNING ${APP_COLUMNS}`,
        [actor.tenantId, name, description, actor.userId, await chooseName(db, databaseName, name)],
      );
      [app] = rows;
    }
    const no = await savePackage(db, app, pkg);
    await prune(db, app.id, [no, app.live?.package, app.live?.original, connected?.original]);
    const draft = { package: no, entry: pkg.entry, report, summary, design, ...(connected ? { connected: true, ...connected } : {}) };
    await db.query('UPDATE app_backend.apps SET draft = $2, updated_by = $3, updated_at = now() WHERE id = $1', [app.id, toJson(draft), actor.userId]);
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
// Creates the tables of the draft and makes the draft the running version.
// version: async (db, app) => another version to build instead of the draft (enhanceStore.js)
async function build(actor, appId, version) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (version) app.draft = await version(db, app);
    else { // what AI proposed for the version before does not fit any more
      await db.query("UPDATE app_backend.enhancements SET proposal = NULL, history = CASE WHEN $2 THEN history ELSE '[]' END WHERE app_id = $1", [app.id, app.draft?.package === app.live?.package]);
    }
    if (!app.draft) throw new HttpError(400, 'There is nothing new to build.');
    if (!app.draft.report?.passed) throw new HttpError(400, 'The security scan found problems. Upload a corrected version first.');
    const { design } = app.draft;

    for (const old of builtTables(app.live)) {
      const now = design.tables.find((t) => t.name === old.name && t.include);
      if (now && sameSource(now.source, old.source)) {
        now.keyField = old.keyField; // records are already stored with this identifier
        continue;
      }
      if (now?.source.type === 'storage' && now.source.key === `records.${now.name}` && old.source.type !== 'storage') {
        // Its screens are connected now: the records stay and get their identifier as a value.
        await db.query(`UPDATE ${tableRef(app, old.name)} SET transaction_data = transaction_data || jsonb_build_object($1::text, substr(record_key, 3)) WHERE jsonb_typeof(transaction_data) = 'object' AND record_key LIKE 'k:%'`, [now.keyField]);
        continue;
      }
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${tableRef(app, old.name)} WHERE NOT is_deleted`);
      if (rows[0].n) throw new HttpError(409, `The table "${old.label}" contains ${rows[0].n} record(s), so it cannot be removed or turned off.`);
      await dropTable(db, app, old.name);
    }
    // Who can see a value must not change once there is data.
    design.storage.forEach((s) => {
      const old = app.live?.design?.storage?.find((x) => x.key === s.key);
      if (!old) return;
      s.scope = old.scope;
      s.personalParts = [...new Set([...old.personalParts, ...s.personalParts.filter((p) => !old.parts.includes(p))])];
    });

    app.slug = app.slug || `${(app.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)) || 'app'}_u${app.id}`;
    await ensureListing(db, app, actor.userId);
    for (const t of builtTables(app.draft)) {
      await createTable(db, app, t, builtTables(app.draft).length === 1);
      if (t.source.type !== 'storage' || builtTables(app.live).some((o) => o.name === t.name)) continue;
      // This list was saved as one value until now: move it into the new table.
      const part = t.source.path === null ? '' : `p:${t.source.path}`;
      const { rows } = await db.query('DELETE FROM app_backend.state WHERE app_id = $1 AND user_id = 0 AND storage_key = $2 AND part = $3 RETURNING value', [app.id, t.source.key, part]);
      let list = rows[0]?.value;
      if (t.source.path === null && typeof list === 'string') { try { list = JSON.parse(list); } catch { list = []; } }
      if (!Array.isArray(list)) list = [];
      for (let i = 0; i < list.length; i += 1) await insertRecord(db, app, t, { data: list[i], position: i + 1, userId: actor.userId });
    }
    // The sample records of the design, once, into tables that are still empty.
    for (const t of builtTables(app.draft)) {
      const samples = app.draft.samples?.[t.name];
      if (!samples || t.source.type !== 'storage' || builtTables(app.live).some((o) => o.name === t.name && o.source.type === 'storage')) continue;
      const { rows } = await db.query(`SELECT 1 FROM ${tableRef(app, t.name)} LIMIT 1`);
      if (!rows.length) for (let i = 0; i < samples.length; i += 1) await insertRecord(db, app, t, { data: samples[i], position: i + 1, userId: actor.userId });
    }
    await registerMain(db, app, builtTables(app.draft));
    const status = app.status === 'published' ? 'published' : 'ready';
    await db.query('UPDATE app_backend.apps SET live = $2, draft = NULL, slug = $3, status = $4, revision = revision + 1, updated_by = $5, updated_at = now() WHERE id = $1',
      [app.id, toJson(app.draft), app.slug, status, actor.userId]);
    await prune(db, app.id, [app.draft.package, app.draft.original]);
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
  const sql = `INSERT INTO ${tableRef(app, t.name)} (record_key, transaction_data, position, created_by, modified_by) VALUES ($1, $2, $3, $4, $4)
    ON CONFLICT (record_key) WHERE NOT is_deleted DO NOTHING RETURNING id, record_key, version_no AS version`;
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
      const { rows } = await db.query(`SELECT record_key AS key, transaction_data AS data, position, version_no AS version FROM ${tableRef(app, t.name)} WHERE NOT is_deleted AND tenant_id = $1 ORDER BY position, id`, [actor.tenantId]);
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
        const ref = tableRef(app, t.name);
        let r;
        if (op.remove) {
          r = await db.query(`UPDATE ${ref} SET is_deleted = true, is_active = false, deleted_by = $3, deleted_at = now(), version_no = version_no + 1, modified_by = $3, date_modified = now() WHERE record_key = $1 AND version_no = $2 AND NOT is_deleted RETURNING 0 AS version`, [key, base, actor.userId]);
        } else {
          const position = Number.isFinite(op.position) ? op.position : 0;
          if (base) {
            r = await db.query(`UPDATE ${ref} SET transaction_data = $3, position = $4, version_no = version_no + 1, modified_by = $5, date_modified = now() WHERE record_key = $1 AND version_no = $2 AND NOT is_deleted RETURNING version_no AS version`, [key, base, toJson(op.value), position, actor.userId]);
          } else {
            const row = await insertRecord(db, app, t, { key, data: op.value, position, userId: actor.userId });
            r = { rows: row ? [row] : [] };
          }
        }
        if (r.rows.length) {
          results.push({ ok: true, version: r.rows[0].version });
          shared = true;
        } else {
          const cur = await db.query(`SELECT transaction_data AS value, version_no AS version, position FROM ${ref} WHERE record_key = $1 AND NOT is_deleted`, [key]);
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
    const { rows: [{ last }] } = await db.query(`SELECT COALESCE(max(position), 0)::float8 AS last FROM ${tableRef(app, t.name)} WHERE NOT is_deleted`);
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
    where += ' AND EXISTS (SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(r.transaction_data) = \'object\' THEN r.transaction_data ELSE \'{}\'::jsonb END) v WHERE v.value ILIKE $2)';
  }
  const ref = tableRef(app, t.name);
  const { rows: [{ n }] } = await pool.query(`SELECT count(*)::int AS n FROM ${ref} r WHERE ${where}`, params);
  const { rows } = await pool.query(`SELECT r.id::int, r.transaction_data AS data, r.version_no AS version, r.date_modified AS updated_at, COALESCE(NULLIF(concat_ws(' ', u.firstname, u.lastname), ''), u.username) AS updated_by FROM ${ref} r LEFT JOIN users u ON u.id = r.modified_by
    WHERE ${where} ORDER BY r.id DESC LIMIT ${limit} OFFSET ${offset}`, params);
  return { total: n, rows };
}

async function changeRecord(actor, app, t, id, { values, version, remove }) {
  if (!/^\d{1,15}$/.test(String(id))) throw new HttpError(404, 'Record not found.');
  return transaction(async (db) => {
    await lockApp(db, app.id);
    const ref = tableRef(app, t.name);
    const { rows } = await db.query(`SELECT transaction_data AS data, version_no AS version FROM ${ref} WHERE id = $1 AND NOT is_deleted AND tenant_id = $2`, [id, actor.tenantId]);
    if (!rows.length) throw new HttpError(404, 'This record was deleted by someone else.');
    if (Number(version) !== rows[0].version) throw new HttpError(409, 'Someone else changed this record. Open it again to see the latest values.');
    if (remove) await db.query(`UPDATE ${ref} SET is_deleted = true, is_active = false, deleted_by = $2, deleted_at = now(), version_no = version_no + 1, modified_by = $2, date_modified = now() WHERE id = $1`, [id, actor.userId]);
    else {
      let data;
      try { data = recordFrom(t, isPlain(values) ? values : {}, rows[0].data); } catch (e) {
        throw e instanceof DesignError ? new HttpError(400, e.message) : e;
      }
      await db.query(`UPDATE ${ref} SET transaction_data = $2, version_no = version_no + 1, modified_by = $3, date_modified = now() WHERE id = $1`, [id, toJson(data), actor.userId]);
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
    if (app.hidden) throw new HttpError(409, 'This application is hidden. Show it again first.');
    // The entry under Custom Applications.
    await ensureListing(db, app, actor.userId);
    await db.query('UPDATE aiappbuilder_applications SET status = $2 WHERE id = $1', [app.listing_id, on ? 'published' : 'unpublished']);
    await db.query('UPDATE app_backend.apps SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1', [app.id, on ? 'published' : 'ready', actor.userId]);
  });
}

/** Hidden: out of the lists and closed for everybody, with all data kept. The status stays, so a published application is published again when it is shown. */
async function setHidden(actor, appId, on) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    await db.query('UPDATE app_backend.apps SET hidden = $2, updated_by = $3, updated_at = now() WHERE id = $1', [app.id, on, actor.userId]);
    if (app.listing_id) await db.query('UPDATE aiappbuilder_applications SET status = $2 WHERE id = $1', [app.listing_id, !on && app.status === 'published' ? 'published' : 'unpublished']);
  });
}

async function clearData(actor, appId) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (app.status === 'published') throw new HttpError(409, 'Unpublish the application before you clear its data.');
    for (const t of builtTables(app.live)) await db.query(`DELETE FROM ${tableRef(app, t.name)}`);
    await db.query('DELETE FROM app_backend.state WHERE app_id = $1', [app.id]);
    await touch(db, app);
  });
}

/** A published application is deleted only with its name as confirmation. */
async function removeApp(actor, appId, confirm) {
  return transaction(async (db) => {
    await lockApp(db, Number(appId) || 0);
    const app = await getApp(actor, 'id', appId, db);
    if (app.status === 'published' && confirm !== app.name.trim()) throw new HttpError(409, 'Unpublish the application before you delete it, or confirm with its name.');
    for (const t of builtTables(app.live)) {
      await dropTable(db, app, t.name);
      await dropOldTable(db, app, t.name); // copy from the first version
    }
    if (app.listing_id) {
      await db.query('DELETE FROM aiappbuilder_favorites WHERE app_id = $1', [app.listing_id]);
      await db.query('DELETE FROM aiappbuilder_applications WHERE id = $1 AND tenant_id = $2', [app.listing_id, app.tenant_id]);
    }
    await db.query('DELETE FROM app_backend.apps WHERE id = $1', [app.id]);
  });
}

async function listApps(actor) {
  const { rows } = await pool.query(
    `SELECT a.id, a.name, a.description, a.slug, a.status, a.hidden, a.db_name AS "databaseName", a.draft IS NOT NULL AS has_draft, a.updated_at, COALESCE(NULLIF(concat_ws(' ', u.firstname, u.lastname), ''), u.username) AS created_by,
            jsonb_path_query_array(COALESCE(a.draft, a.live), '$.design.tables[*] ? (@.include == true).label') AS tables
       FROM app_backend.apps a LEFT JOIN users u ON u.id = a.created_by WHERE a.tenant_id = $1 ORDER BY a.updated_at DESC`, [actor.tenantId]);
  return rows;
}

async function countRecords(app) {
  const out = {};
  for (const t of builtTables(app.live)) {
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${tableRef(app, t.name)} WHERE NOT is_deleted`);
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
      [app.id, next.name ?? app.name, next.description ?? app.description, toJson({ ...draft, ...next.draft, design: next.design }), actor.userId]);
  });
}

async function publishedApps(actor) {
  const { rows } = await pool.query(`SELECT ${APP_COLUMNS} FROM app_backend.apps WHERE tenant_id = $1 AND live IS NOT NULL AND NOT hidden AND (status = 'published' OR $2) ORDER BY name`, [actor.tenantId, actor.isAdmin]);
  return rows;
}

module.exports = {
  HttpError, transaction, lockApp, toJson, prune, savePackage, ensureSchema, getApp, getRunning, saveUpload, loadPackage, build, builtTables, runTable, readState, sync, addRecords,
  listRecords, changeRecord, setPublished, setHidden, clearData, removeApp, listApps, countRecords, updateDraft, publishedApps,
};
