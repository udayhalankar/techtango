// Unit tests for the tenant rules of cust_ tables (no database needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildScope, isCustomTable } = require('../security/tenantTables');
const { tableName } = require('../services/appbackend/tables');
const { cleanName, chooseName } = require('../services/databaseName');

const info = { exists: true, hasTenant: true, owner: null, uploaded: false };
const status = (code) => (e) => e.status === code;

test('custom tables are recognised', () => {
  for (const t of ['cust_a', 'custwf_leave', 'CUST_A']) assert.equal(isCustomTable(t), true, t);
  for (const t of ['customers', 'users', 'my_cust_a']) assert.equal(isCustomTable(t), false, t);
});

test('reads and changes are limited to the tenant; rows without a tenant belong to tenant 1', () => {
  const s = buildScope('cust_a', 3, info);
  assert.equal(s.from, '(SELECT * FROM "cust_a" WHERE COALESCE(tenant_id, 1) = 3) AS "cust_a"');
  assert.equal(s.and, ' AND COALESCE(tenant_id, 1) = 3');
});

test('the tenant of a row comes from the server', () => {
  const s = buildScope('cust_a', 3, info, { write: true });
  assert.deepEqual(s.stamp({ a: 1, tenant_id: 1, TENANT_ID: 2 }), { a: 1, tenant_id: 3 });
  assert.deepEqual(s.strip({ a: 1, tenant_id: 1 }), { a: 1 });
});

test('a table of another tenant does not exist; unknown tables and users without a tenant are refused', () => {
  assert.throws(() => buildScope('cust_a', 3, { ...info, owner: '1' }), status(404));
  assert.doesNotThrow(() => buildScope('cust_a', 1, { ...info, owner: '1' }));
  assert.throws(() => buildScope('cust_a', 3, { ...info, hasTenant: false }), status(404));
  assert.throws(() => buildScope('cust_a', 1, { ...info, exists: false }), status(404));
  assert.throws(() => buildScope('cust_a', null, info), status(403));
});

test('tables of uploaded applications are read-only here, without deleted records', () => {
  const up = { ...info, owner: 1, uploaded: true };
  assert.match(buildScope('cust_a', 1, up).from, /AND NOT is_deleted\)/);
  assert.throws(() => buildScope('cust_a', 1, up, { write: true }), status(403));
});

test('other tables are unchanged, protected ones cannot be written, names are checked', () => {
  assert.equal(buildScope('approvals', null, null).from, '"approvals"');
  assert.throws(() => buildScope('users', null, null, { write: true }), status(403));
  assert.throws(() => buildScope('a"; drop', null, null), status(400));
});

test('secrets of platform tables are never read, written or returned', () => {
  const s = buildScope('people', null, { columns: ['id', 'email', 'password_hash'] });
  assert.equal(s.from, '(SELECT "id", "email" FROM "people") AS "people"');
  for (const f of [s.stamp, s.strip, s.clean]) assert.deepEqual(f({ id: 1, password_hash: 'x' }), { id: 1 });
});

test('the users table shows the users of the same tenant only', () => {
  const info2 = { columns: ['id', 'password_hash'] };
  assert.equal(buildScope('users', 3, info2).from, '(SELECT "id" FROM "users" WHERE tenant_id = 3) AS "users"');
  assert.match(buildScope('users', null, info2).from, /tenant_id = 0/);
});

test('table names of uploaded applications', () => {
  assert.equal(tableName('EPD Dashboard', 'inspections'), 'cust_epd_dashboard_inspections');
  assert.equal(tableName('EPD Dashboard', 'inspections', 2), 'cust_epd_dashboard_inspections_2');
  assert.equal(tableName('تطبيق', 'x'), 'cust_app_x');
  assert.equal(tableName('sampledb1234'), 'cust_sampledb1234');
  assert.ok(tableName('a'.repeat(40), 'b'.repeat(100), 12).startsWith(`cust_${'a'.repeat(40)}_b`));
  const long = tableName('a'.repeat(100), 'b'.repeat(100), 12);
  assert.ok(long.length <= 63 && long.endsWith('_12'));
});

test('database names are checked, and names in use are refused', async () => {
  assert.equal(cleanName(' SampleDB1234 '), 'sampledb1234');
  assert.equal(cleanName('cust_sampledb1234'), 'sampledb1234');
  for (const bad of ['', 'a b', 'a"; drop table users; --', '_a', 'a_', 'a__b', 'x'.repeat(41)]) assert.throws(() => cleanName(bad), { status: 400 }, bad);
  const used = new Set(['invoices', 'my_app']);
  const db = { query: async (_sql, [, name]) => ({ rows: [{ taken: used.has(name) }] }) };
  assert.equal(await chooseName(db, 'sampledb1234', 'My app'), 'sampledb1234');
  assert.equal(await chooseName(db, '', 'My app'), 'my_app_2');
  await assert.rejects(chooseName(db, 'Invoices', 'x'), { status: 409, message: /invoices_2 is free/ });
  await assert.rejects(chooseName(db, 'audits', 'x'), { status: 409 }); // cust_audits is a log table
});
