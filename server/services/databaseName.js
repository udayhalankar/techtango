// server/services/databaseName.js
// The database name of a custom application, chosen by the person who creates it.
// "sampledb1234" gives the table cust_sampledb1234. An uploaded application with several
// lists gets cust_sampledb1234_<list> (services/appbackend/tables.js).
// A name is refused if its table exists already: a new application must never take
// over, change or (when it is deleted) drop the table of something else.
const { TableAccessError } = require('../security/tenantTables');
const { isWriteBlockedTable } = require('../security/tableGuard');

const MAX_LENGTH = 40;

/** A name from free text, for example from the name of the application. */
const suggestName = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+/, '').slice(0, MAX_LENGTH).replace(/_+$/, '') || 'app';

/** The name as it is stored, without cust_. */
function cleanName(value) {
  const name = String(value ?? '').trim().toLowerCase().replace(/^cust_/, '');
  if (!/^[a-z0-9]+(_[a-z0-9]+)*$/.test(name)) throw new TableAccessError(400, 'Use only letters a-z, numbers and single underscores for the database name.');
  if (name.length > MAX_LENGTH) throw new TableAccessError(400, `The database name can have at most ${MAX_LENGTH} characters.`);
  return name;
}

// Needs the registry and the schema app_backend: call ensureSchema() of appbackend/store.js first.
async function isTaken(db, name) {
  const table = `cust_${name}`;
  if (isWriteBlockedTable(table)) return true;
  const { rows: [r] } = await db.query(
    `SELECT to_regclass(format('public.%I', $1::text)) IS NOT NULL
         OR EXISTS (SELECT 1 FROM aiappbuilder_applications WHERE table_name = $1)
         OR EXISTS (SELECT 1 FROM aiappbuilder_application_tables WHERE table_name = $1)
         OR EXISTS (SELECT 1 FROM app_backend.apps WHERE db_name = $2) AS taken`, [table, name]);
  return r.taken;
}

async function freeName(db, text) {
  const base = suggestName(text);
  for (let no = 1; no < 1000; no += 1) {
    const end = no > 1 ? `_${no}` : '';
    const name = base.slice(0, MAX_LENGTH - end.length).replace(/_+$/, '') + end;
    if (!(await isTaken(db, name))) return name;
  }
  throw new TableAccessError(409, 'Enter another database name.');
}

/** The name for a new application: the chosen one, or a free one made from the application name. */
async function chooseName(db, chosen, appName) {
  if (!String(chosen ?? '').trim()) return freeName(db, appName);
  const name = cleanName(chosen);
  if (await isTaken(db, name)) throw new TableAccessError(409, `The database name "${name}" is already in use. ${await freeName(db, name)} is free.`);
  return name;
}

module.exports = { MAX_LENGTH, suggestName, cleanName, chooseName };
