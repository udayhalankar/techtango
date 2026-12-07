// server/security/tenantTables.js
// Tenant rules for the tables of custom applications (cust_*, custwf_*).
//
// The registry is aiappbuilder_applications: one row per application, with its
// (first) table. An uploaded application can have several tables; all of them are
// listed in aiappbuilder_application_tables, linked to its registry row.
//
// The generic table routes ask tableScope() before they touch a table:
// - a table that is registered for another tenant does not exist for the user
// - of all other cust_ tables, only the rows of the user's tenant are visible
// - tables of uploaded applications can be read, but are changed only through the
//   application itself, which checks versions and conflicts
// Of the table users, only the users of the same tenant are visible.
// In the platform's own tables, secrets such as users.password_hash are never read or
// written, and log tables are for administrators.
// Rows without a tenant belong to tenant 1, the default of these tables.
const pool = require('../db');
const { isAdminUser } = require('../middleware/requireAdmin');
const { isWriteBlockedTable, isAdminReadTable, isSecretColumn, stripSecrets } = require('./tableGuard');

const DEFAULT_TENANT = 1;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const isCustomTable = (name) => /^cust(wf)?_/i.test(String(name || ''));

class TableAccessError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let ready = null;
function ensureRegistry() {
  if (!ready) {
    // The first table is the same as in routes/aiappbuilder.js (ensureTables).
    ready = pool.query(`
      CREATE TABLE IF NOT EXISTS aiappbuilder_applications (
        id BIGSERIAL PRIMARY KEY,
        app_name TEXT NOT NULL,
        app_slug TEXT NOT NULL UNIQUE,
        table_name TEXT NOT NULL UNIQUE,
        requirement TEXT,
        schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        status TEXT NOT NULL DEFAULT 'Active',
        created_by BIGINT,
        tenant_id BIGINT,
        date_created TIMESTAMPTZ NOT NULL DEFAULT now(),
        date_modified TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS aiappbuilder_application_tables (
        id BIGSERIAL PRIMARY KEY,
        app_id BIGINT NOT NULL REFERENCES aiappbuilder_applications(id),
        tenant_id BIGINT NOT NULL,
        logical_name TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        table_name TEXT NOT NULL UNIQUE,
        date_created TIMESTAMPTZ NOT NULL DEFAULT now(),
        date_modified TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (app_id, logical_name)
      );
    `).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

/** The tenant of the signed-in user, from the database and not from the browser. */
async function tenantOf(req) {
  if (req.tableTenantId === undefined) {
    const userId = Number(req.user?.id ?? req.user?.userId);
    const { rows } = Number.isInteger(userId) ? await pool.query('SELECT tenant_id FROM users WHERE id = $1', [userId]) : { rows: [] };
    const tenantId = Number(rows[0]?.tenant_id);
    req.tableTenantId = Number.isInteger(tenantId) && tenantId > 0 ? tenantId : null;
  }
  return req.tableTenantId;
}

const without = (obj, key) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => k.toLowerCase() !== key));

/**
 * The SQL pieces for one table. info: { exists, hasTenant, owner, uploaded } for custom tables,
 * { columns } for other tables.
 * from:  use in SELECT ... FROM ${from}
 * and:   add after the WHERE condition of an UPDATE or DELETE
 * stamp: values of a new row, with the tenant set here
 * strip: values of a change; the tenant of a row cannot be changed
 * clean: a row from RETURNING *, as it may be sent to the browser
 */
function buildScope(name, tenantId, info, { write = false } = {}) {
  if (!IDENT.test(name)) throw new TableAccessError(400, 'Invalid table name');
  if (write && isWriteBlockedTable(name)) throw new TableAccessError(403, `Table "${name}" cannot be edited here`);
  if (!isCustomTable(name)) {
    const columns = info?.columns || [];
    const safe = columns.filter((c) => !isSecretColumn(c)).map((c) => `"${c.replace(/"/g, '""')}"`);
    const people = name.toLowerCase() === 'users' ? ` WHERE tenant_id = ${Number(tenantId) || 0}` : '';
    const plain = (v) => stripSecrets(v || {});
    return {
      name,
      custom: false,
      tenantId: null,
      from: safe.length === columns.length && !people ? `"${name}"` : `(SELECT ${safe.join(', ') || '*'} FROM "${name}"${people}) AS "${name}"`,
      and: '',
      stamp: plain,
      strip: plain,
      clean: stripSecrets,
    };
  }
  if (!tenantId) throw new TableAccessError(403, 'Your account does not belong to an organisation.');
  const owner = info.owner ?? (info.hasTenant ? null : DEFAULT_TENANT);
  if (!info.exists || (owner !== null && Number(owner) !== tenantId)) throw new TableAccessError(404, 'Table not found');
  if (write && info.uploaded) throw new TableAccessError(403, 'These records belong to an uploaded application. Change them in the application.');
  const mine = info.hasTenant ? `COALESCE(tenant_id, ${DEFAULT_TENANT}) = ${tenantId}` : 'true';
  return {
    name,
    custom: true,
    tenantId,
    from: `(SELECT * FROM "${name}" WHERE ${mine}${info.uploaded ? ' AND NOT is_deleted' : ''}) AS "${name}"`,
    and: ` AND ${mine}`,
    stamp: (v) => (info.hasTenant ? { ...without(v, 'tenant_id'), tenant_id: tenantId } : v),
    strip: (v) => without(v, 'tenant_id'),
    clean: (row) => row,
  };
}

async function tableScope(req, table, options) {
  const name = String(table || '');
  if (!IDENT.test(name)) return buildScope(name, null, null, options);
  if (isAdminReadTable(name) && !(await isAdminUser(req.user?.id ?? req.user?.userId))) throw new TableAccessError(403, 'Administrator access required');
  if (!isCustomTable(name)) {
    const { rows } = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position", [name]);
    return buildScope(name, name.toLowerCase() === 'users' ? await tenantOf(req) : null, { columns: rows.map((r) => r.column_name) }, options);
  }
  await ensureRegistry();
  const { rows: [info] } = await pool.query(
    `SELECT to_regclass(format('public.%I', $1::text)) IS NOT NULL AS exists,
            EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'tenant_id') AS "hasTenant",
            COALESCE((SELECT tenant_id FROM aiappbuilder_application_tables WHERE table_name = $1),
                     (SELECT tenant_id FROM aiappbuilder_applications WHERE table_name = $1)) AS owner,
            EXISTS (SELECT 1 FROM aiappbuilder_application_tables WHERE table_name = $1) AS uploaded`, [name]);
  return buildScope(name, await tenantOf(req), info, options);
}

/** tableScope() for routes: sends the refusal itself and returns null. */
async function openTable(req, res, table, options) {
  try {
    return await tableScope(req, table, options);
  } catch (e) {
    if (e instanceof TableAccessError) res.status(e.status).json({ error: e.message, message: e.message });
    else {
      console.error('[tenantTables]', e);
      res.status(500).json({ error: 'Could not open the table', message: 'Could not open the table' });
    }
    return null;
  }
}

/** Table names without those that are registered for another tenant. */
async function visibleTables(req, names) {
  await ensureRegistry();
  const { rows } = await pool.query(
    `SELECT table_name FROM aiappbuilder_application_tables WHERE tenant_id IS DISTINCT FROM $1
     UNION SELECT table_name FROM aiappbuilder_applications WHERE tenant_id IS NOT NULL AND tenant_id IS DISTINCT FROM $1`, [await tenantOf(req)]);
  const hidden = new Set(rows.map((r) => r.table_name));
  return names.filter((n) => !hidden.has(n));
}

/** True for the tables of uploaded applications. */
async function isUploadedTable(name) {
  await ensureRegistry();
  return (await pool.query('SELECT 1 FROM aiappbuilder_application_tables WHERE table_name = $1', [String(name)])).rows.length > 0;
}

module.exports = { DEFAULT_TENANT, TableAccessError, isCustomTable, ensureRegistry, tenantOf, buildScope, tableScope, openTable, visibleTables, isUploadedTable };
