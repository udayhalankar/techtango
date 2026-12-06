// Unit tests for the generic-table safety rules (no database needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const g = require('../security/tableGuard');

test('secret columns are detected by whole word', () => {
  for (const c of ['password', 'password_hash', 'otp', 'attempted_otp', 'reset_token', 'api_key', 'client_secret', 'salt']) {
    assert.equal(g.isSecretColumn(c), true, c);
  }
  for (const c of ['footprint', 'firstname', 'email', 'checksum', 'hashtag_count', 'tokenizer_name']) {
    assert.equal(g.isSecretColumn(c), false, c);
  }
});

test('privilege and secret columns are not writable; ordinary columns are', () => {
  for (const c of ['role', 'roles', 'is_admin', 'password_hash', 'otp']) assert.equal(g.isWritableColumn(c), false, c);
  for (const c of ['firstname', 'email', 'tenant_id', 'status', 'title']) assert.equal(g.isWritableColumn(c), true, c);
});

test('security tables are write-blocked and log tables are admin-read', () => {
  for (const t of ['users', 'USERS', 'tenants', 'subscriptions', 'audit_log']) assert.equal(g.isWriteBlockedTable(t), true, t);
  assert.equal(g.isWriteBlockedTable('custwf_leave_request'), false);
  assert.equal(g.isAdminReadTable('auth_log'), true);
  assert.equal(g.isAdminReadTable('rm_request'), false);
});

test('stripSecrets removes secret fields and keeps the rest', () => {
  const rows = g.stripSecretsAll([{ id: 1, email: 'a@b.c', password_hash: 'x', otp: '1234' }]);
  assert.deepEqual(rows, [{ id: 1, email: 'a@b.c' }]);
  assert.equal(g.stripSecrets(null), null);
});
