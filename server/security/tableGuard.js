// server/security/tableGuard.js
// Rules for the generic table routes (/api/tables, /api/table): which columns
// are never returned, which columns and tables can never be written through a
// generic grid/form, and which tables only an admin may read.

// Secrets: never sent to the browser and never written through generic routes.
// Matched per underscore-separated word, so "attempted_otp" and "password_hash"
// match but "footprint" does not.
const SECRET_WORDS = new Set([
  'password', 'passwd', 'pwd', 'hash', 'salt', 'secret', 'token', 'otp',
  'apikey', 'credential', 'credentials',
]);
const SECRET_PAIRS = ['api_key', 'private_key', 'access_key'];

// Privilege columns: readable, but changed only by dedicated, permission-checked
// endpoints (for example PATCH /api/rmsadmin/users/:id/role).
const PRIVILEGED_WRITE_COLUMNS = new Set(['role', 'roles', 'is_admin', 'is_superuser']);

// Tables that generic routes must never write to.
const WRITE_BLOCKED_TABLES = new Set([
  'users', 'user_tenants', 'tenants', 'subtenants', 'subscriptions', 'modules',
  'auth_log', 'audit_log', 'cust_audits', 'rm_audit_log', 'workflow_audit',
  'rm_assignment_otp_audit', 'aiappbuilder_applications', 'aiappbuilder_application_tables',
]);

// Tables that only admins may read through generic routes.
const ADMIN_READ_TABLES = new Set([
  'auth_log', 'audit_log', 'cust_audits', 'rm_assignment_otp_audit',
]);

function isSecretColumn(col) {
  const c = String(col || '').toLowerCase();
  if (SECRET_PAIRS.some((p) => c.includes(p))) return true;
  return c.split(/[_\W]+/).some((w) => SECRET_WORDS.has(w));
}

function isWritableColumn(col) {
  const c = String(col || '').toLowerCase();
  return !isSecretColumn(c) && !PRIVILEGED_WRITE_COLUMNS.has(c);
}

const isWriteBlockedTable = (table) => WRITE_BLOCKED_TABLES.has(String(table || '').toLowerCase());
const isAdminReadTable = (table) => ADMIN_READ_TABLES.has(String(table || '').toLowerCase());

function stripSecrets(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (!isSecretColumn(k)) out[k] = v;
  }
  return out;
}

const stripSecretsAll = (rows) => (Array.isArray(rows) ? rows.map(stripSecrets) : rows);

module.exports = {
  isSecretColumn,
  isWritableColumn,
  isWriteBlockedTable,
  isAdminReadTable,
  stripSecrets,
  stripSecretsAll,
};
