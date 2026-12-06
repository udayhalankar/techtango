// API tests: boots the Express app in-process on a free port.
// Login-gate checks need no database. Checks that read data are skipped when
// Postgres is unreachable (e.g. in CI). No test writes to the database: write
// attempts target rows or tables that the server must reject first.
process.env.SERVER_NO_LISTEN = '1';
// Without server/.env (CI), fall back to a test secret. It must be set before the
// server loads because the auth middleware reads it once at startup.
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-secret';
if (!process.env.FILE_ENCRYPT_KEY) process.env.FILE_ENCRYPT_KEY = '0'.repeat(64);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { server } = require('../server');
const pool = require('../db');

let base;
let dbUp = false;
let user = null;  // a non-admin user
let admin = null; // an admin user, if any

const secret = () => process.env.JWT_SECRET;
const sign = (claims) => jwt.sign(claims, secret(), { expiresIn: '5m' });

async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (_) { /* non-JSON body */ }
  return { status: res.status, json };
}

test.before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    await pool.query('SELECT 1');
    dbUp = true;
    const u = await pool.query(
      `SELECT id, email FROM users WHERE role IS NULL OR lower(role) NOT IN ('admin','superadmin','super_admin','tenant_admin') ORDER BY id LIMIT 1`
    );
    const a = await pool.query(`SELECT id, email FROM users WHERE lower(role) = 'admin' ORDER BY id LIMIT 1`);
    user = u.rows[0] || null;
    admin = a.rows[0] || null;
  } catch (_) {
    dbUp = false;
  }
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end().catch(() => {});
});

test('health is public', async () => {
  const r = await call('/health');
  assert.equal(r.status, 200);
});

test('data, schema and admin routes require a login', async () => {
  const paths = [
    '/tables', '/tables/data/users', '/db/meta/tables', '/db/diag', '/catalog/users',
    '/chart-configs', '/seq/models', '/chowkidar', '/templates/list',
    '/rmsadmin/dashboard', '/admin/db-settings', '/workflows/tasks/1',
  ];
  for (const p of paths) {
    const r = await call(p);
    assert.equal(r.status, 401, `${p} should need a token, got ${r.status}`);
  }
});

test('unauthenticated writes are rejected', async () => {
  const r = await call('/tables/data/users/999999', { method: 'PUT', body: { changes: { role: 'admin' } } });
  assert.equal(r.status, 401);
  const r2 = await call('/email_pdf/send', { method: 'POST', body: {} });
  assert.equal(r2.status, 401);
});

test('debug echo routes are gone', async () => {
  const r = await call('/simple_workflowbuilder/__echo', { method: 'POST', token: sign({ id: 999999 }) });
  assert.notEqual(r.status, 200);
});

test('password-reset tokens cannot be used as a login session', async () => {
  const r = await call('/tables', { token: sign({ id: 1, purpose: 'password_reset' }) });
  assert.equal(r.status, 401);
});

test('logged-in users never receive password hashes', async (t) => {
  if (!dbUp || !user) return t.skip('database not available');
  const token = sign({ id: user.id, email: user.email });
  const r = await call('/tables/data/users', { token });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json) && r.json.length > 0);
  for (const row of r.json) assert.equal('password_hash' in row, false);

  const asked = await call('/tables/data/users?fields=id,password_hash', { token });
  assert.equal(asked.status, 403);
});

test('generic routes cannot write to the users table', async (t) => {
  if (!dbUp || !user) return t.skip('database not available');
  const token = sign({ id: user.id, email: user.email });
  const put = await call('/tables/data/users/999999', { token, method: 'PUT', body: { changes: { firstname: 'x' } } });
  assert.equal(put.status, 403);
  const post = await call('/table/rows/users', { token, method: 'POST', body: { firstname: 'x' } });
  assert.equal(post.status, 403);
  const bad = await call('/table/rows/bad%22name', { token, method: 'POST', body: { a: 1 } });
  assert.equal(bad.status, 400);
});

test('admin-only endpoints refuse regular users and allow admins', async (t) => {
  if (!dbUp || !user) return t.skip('database not available');
  const userToken = sign({ id: user.id, email: user.email });
  assert.equal((await call('/db/diag', { token: userToken })).status, 403);
  assert.equal((await call('/admin/db-settings', { token: userToken })).status, 403);
  assert.equal((await call('/tables/data/auth_log', { token: userToken })).status, 403);

  if (!admin) return;
  const adminToken = sign({ id: admin.id, email: admin.email });
  const diag = await call('/db/diag', { token: adminToken });
  assert.equal(diag.status, 200);
  assert.equal('password' in (diag.json?.cfg || {}), false);
  const settings = await call('/admin/db-settings', { token: adminToken });
  assert.equal(settings.status, 200);
  assert.equal('DB_PASSWORD' in (settings.json || {}), false);
});

test('db-settings never reuses the saved password for another host', async (t) => {
  if (!dbUp || !admin) return t.skip('database or admin user not available');
  const token = sign({ id: admin.id, email: admin.email });
  const r = await call('/admin/db-settings/test', {
    token, method: 'POST',
    body: { DB_HOST: 'unreachable.invalid', DB_PORT: 5432, DB_NAME: 'x', DB_USER: 'postgres' },
  });
  assert.equal(r.status, 400);
  assert.match(r.json?.message || '', /password/i);
});

test('/auth/me returns the role and tenant used by the app chrome', async (t) => {
  if (!dbUp || !user) return t.skip('database not available');
  const r = await call('/auth/me', { token: sign({ id: user.id, email: user.email }) });
  assert.equal(r.status, 200);
  assert.equal(r.json.user_id, user.id);
  assert.equal(r.json.is_admin, false);
  for (const k of ['user_name', 'tenant_id', 'roles', 'email', 'role', 'tenant_name']) assert.ok(k in r.json, `missing ${k}`);
  assert.equal('password_hash' in r.json, false);
  if (!admin) return;
  const a = await call('/auth/me', { token: sign({ id: admin.id, email: admin.email }) });
  assert.equal(a.json.is_admin, true);
});

test('CORS accepts the dev proxy origin with a trailing slash', async () => {
  const res = await fetch(base + '/health', { headers: { Origin: 'http://localhost:5000/' } });
  assert.equal(res.status, 200);
});

test('a new sign-in is not blocked by an earlier idle session of the same user', async () => {
  const { _sessionStore } = require('../middleware/authMiddleware');
  const uid = 999998; // no such user; /auth/me still answers for a valid token
  const old = jwt.sign({ id: uid, iat: Math.floor(Date.now() / 1000) - 7200 }, secret(), { expiresIn: '5h' });
  assert.equal((await call('/auth/me', { token: old })).status, 200);
  // Age that session past the 59-minute limit.
  for (const k of Object.keys(_sessionStore)) if (k.startsWith(`${uid}:`)) _sessionStore[k].lastActivity -= 2 * 60 * 60 * 1000;
  assert.equal((await call('/auth/me', { token: old })).status, 401, 'idle token must expire');
  const fresh = sign({ id: uid });
  assert.equal((await call('/auth/me', { token: fresh })).status, 200, 'fresh login must work');
});

test('display settings: login to read, admin to change, only known menu items', async (t) => {
  assert.equal((await call('/display-settings')).status, 401);
  assert.equal((await call('/display-settings', { method: 'PUT', body: { hiddenMenuItems: [] } })).status, 401);
  if (!dbUp || !user) return t.skip('database not available');
  const userToken = sign({ id: user.id, email: user.email });
  const put = await call('/display-settings', { token: userToken, method: 'PUT', body: { hiddenMenuItems: ['rms'] } });
  assert.equal(put.status, 403, 'regular users cannot change the menu');
  if (!admin) return;
  const adminToken = sign({ id: admin.id, email: admin.email });
  // Rejected before anything is saved.
  const bad = await call('/display-settings', { token: adminToken, method: 'PUT', body: { hiddenMenuItems: ['admin'] } });
  assert.equal(bad.status, 400, 'Administration can never be hidden');
  const notList = await call('/display-settings', { token: adminToken, method: 'PUT', body: { hiddenMenuItems: 'rms' } });
  assert.equal(notList.status, 400);
});

test('workflow task routes validate ids and existence', async (t) => {
  if (!dbUp || !user) return t.skip('database not available');
  const token = sign({ id: user.id, email: user.email });
  assert.equal((await call('/workflows/tasks/abc', { token })).status, 400);
  assert.equal((await call('/workflows/tasks/99999999', { token })).status, 404);
  const done = await call('/workflows/tasks/99999999/complete', { token, method: 'POST', body: {} });
  assert.equal(done.status, 404);
});

test('email_pdf rejects too many recipients before rendering', async () => {
  const token = sign({ id: 999999, email: 'tester@example.com' });
  const r = await call('/email_pdf/send', {
    token, method: 'POST', body: { html: '<p>x</p>', to: Array(11).fill('a@example.com') },
  });
  assert.equal(r.status, 400);
});
