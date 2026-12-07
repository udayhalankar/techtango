// server/services/appbackend/tables.js
// The tables of uploaded applications. They follow the rule for all custom
// applications: each list is a table cust_<database name>_<list> (or cust_<database name>,
// if the application has one list when it is built) with the same columns
// as the tables of the AI App Builder, and it is in the registry
// (aiappbuilder_applications and aiappbuilder_application_tables).
const { DEFAULT_TENANT } = require('../../security/tenantTables');
const { suggestName } = require('../databaseName');

const MAX_NAME = 63; // PostgreSQL limit
const word = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const builtTables = (side) => (side?.design?.tables || []).filter((t) => t.include);

/** cust_<database name>_<list>, or without a list cust_<database name>; no > 1 gives the next name to try. */
function tableName(dbName, listName, no = 1) {
  const suffix = no > 1 ? `_${no}` : '';
  const start = `cust_${suggestName(dbName)}`;
  if (!listName) return start + suffix;
  const list = word(listName).slice(0, Math.min(30, MAX_NAME - start.length - 1 - suffix.length)).replace(/_+$/, '') || 'data';
  return `${start}_${list}${suffix}`;
}

async function freeName(db, app, listName) {
  for (let no = 1; no < 1000; no += 1) {
    const name = tableName(app.db_name, listName, no);
    // The registry row of this application can hold the name already: see registerMain().
    const { rows: [r] } = await db.query(
      `SELECT to_regclass(format('public.%I', $1::text)) IS NOT NULL
           OR EXISTS (SELECT 1 FROM aiappbuilder_applications WHERE table_name = $1 AND id IS DISTINCT FROM $2)
           OR EXISTS (SELECT 1 FROM aiappbuilder_application_tables WHERE table_name = $1) AS taken`, [name, app.listing_id]);
    if (!r.taken) return name;
  }
  throw new Error(`No free table name for ${app.db_name} / ${listName}`);
}

function tableRef(app, name) {
  const physical = app.tables?.[name];
  if (!physical) throw new Error(`Table "${name}" of application ${app.id} is not registered`);
  return `public."${physical}"`;
}

/** The row of the application in aiappbuilder_applications. Whether the application runs, and for whom, is decided by app_backend.apps. */
async function ensureListing(db, app, userId) {
  const schema = JSON.stringify({ appMode: 'uploaded', description: app.description, databaseName: app.db_name, ui: { builder: 'uploaded' } });
  if (app.listing_id) {
    const r = await db.query('UPDATE aiappbuilder_applications SET app_name = $2, requirement = $3, schema_json = $4, date_modified = now() WHERE id = $1 AND tenant_id = $5',
      [app.listing_id, app.name, app.description, schema, app.tenant_id]);
    if (r.rowCount) return;
  }
  // The table name is replaced by registerMain() as soon as there is a table.
  const { rows } = await db.query(`INSERT INTO aiappbuilder_applications (app_name, app_slug, table_name, requirement, schema_json, status, created_by, tenant_id)
    VALUES ($1, $2, $3, $4, $5, 'unpublished', $6, $7) RETURNING id`, [app.name, app.slug, tableName(app.db_name), app.description, schema, userId, app.tenant_id]);
  app.listing_id = rows[0].id;
  await db.query('UPDATE app_backend.apps SET listing_id = $2 WHERE id = $1', [app.id, app.listing_id]);
}

/** The registry has room for one table per application: the first one, or a reserved name if there is none. */
async function registerMain(db, app, tables) {
  await db.query('UPDATE aiappbuilder_applications SET table_name = $2 WHERE id = $1', [app.listing_id, tables.length ? app.tables[tables[0].name] : tableName(app.db_name)]);
}

/** Creates and registers the table, unless it exists. only: it is the only table of the application. */
async function createTable(db, app, t, only = false) {
  app.tables = app.tables || {};
  if (app.tables[t.name]) {
    await db.query('UPDATE aiappbuilder_application_tables SET label = $3, date_modified = now() WHERE app_id = $1 AND logical_name = $2 AND label <> $3', [app.listing_id, t.name, t.label]);
    return;
  }
  const name = await freeName(db, app, only ? '' : t.name);
  const tenant = Number(app.tenant_id) || DEFAULT_TENANT;
  await db.query(`
    CREATE TABLE public."${name}" (
      id BIGSERIAL PRIMARY KEY,
      transaction_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      tenant_id BIGINT NOT NULL DEFAULT ${tenant} CHECK (tenant_id = ${tenant}),
      created_by BIGINT,
      date_created TIMESTAMPTZ NOT NULL DEFAULT now(),
      modified_by BIGINT,
      date_modified TIMESTAMPTZ NOT NULL DEFAULT now(),
      is_active BOOLEAN NOT NULL DEFAULT true,
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      deleted_by BIGINT,
      deleted_at TIMESTAMPTZ,
      version_no INTEGER NOT NULL DEFAULT 1,
      record_key TEXT NOT NULL,
      position DOUBLE PRECISION NOT NULL
    )`);
  await db.query(`CREATE UNIQUE INDEX ON public."${name}" (record_key) WHERE NOT is_deleted`);
  await db.query('INSERT INTO aiappbuilder_application_tables (app_id, tenant_id, logical_name, label, table_name) VALUES ($1, $2, $3, $4, $5)',
    [app.listing_id, tenant, t.name, t.label || t.name, name]);
  app.tables[t.name] = name;
}

async function dropTable(db, app, name) {
  const ref = tableRef(app, name);
  await db.query(`DROP TABLE IF EXISTS ${ref}`);
  await db.query('DELETE FROM aiappbuilder_application_tables WHERE app_id = $1 AND logical_name = $2', [app.listing_id, name]);
  delete app.tables[name];
}

const oldRef = (app, name) => `app_backend."r_${Number(app.id)}_${name}"`;

/**
 * The first version kept records in app_backend.r_<id>_<list>. Copies them to registered
 * tables, once per list and in the caller's transaction. The old tables stay as a backup.
 */
async function copyOldTables(db, app) {
  const copied = [];
  for (const t of builtTables(app.live)) {
    if (app.tables?.[t.name]) continue;
    const { rows: [{ old }] } = await db.query('SELECT to_regclass($1) IS NOT NULL AS old', [oldRef(app, t.name)]);
    if (!old) throw new Error(`Application ${app.id} has no table for "${t.name}"`);
    await ensureListing(db, app, app.created_by);
    await createTable(db, app, t);
    const ref = tableRef(app, t.name);
    await db.query(`
      INSERT INTO ${ref} (id, transaction_data, tenant_id, created_by, date_created, modified_by, date_modified, is_active, is_deleted, deleted_by, deleted_at, version_no, record_key, position)
      SELECT id, data, tenant_id, created_by, created_at, updated_by, updated_at, NOT is_deleted, is_deleted,
             CASE WHEN is_deleted THEN updated_by END, CASE WHEN is_deleted THEN updated_at END, version, record_key, position
        FROM ${oldRef(app, t.name)}`);
    await db.query(`SELECT setval(pg_get_serial_sequence($1, 'id'), GREATEST((SELECT max(id) FROM ${ref}), 1), EXISTS (SELECT 1 FROM ${ref}))`, [ref]);
    const { rows: [n] } = await db.query(`
      SELECT (SELECT count(*)::int FROM ${oldRef(app, t.name)}) AS before,
             (SELECT count(*)::int FROM ${oldRef(app, t.name)} o JOIN ${ref} c ON c.id = o.id AND c.record_key = o.record_key
               AND c.transaction_data = o.data AND c.version_no = o.version AND c.position = o.position AND c.is_deleted = o.is_deleted) AS same`);
    if (n.before !== n.same) throw new Error(`Copy of "${t.name}" of application ${app.id} is not complete (${n.same} of ${n.before})`);
    copied.push(`${app.tables[t.name]} (${n.same})`);
  }
  if (copied.length) {
    await registerMain(db, app, builtTables(app.live));
    console.log(`[appbackend] application ${app.id}: copied ${copied.join(', ')}`);
  }
}

const dropOldTable = (db, app, name) => db.query(`DROP TABLE IF EXISTS ${oldRef(app, name)}`);

module.exports = { builtTables, tableName, tableRef, ensureListing, registerMain, createTable, dropTable, copyOldTables, dropOldTable };
