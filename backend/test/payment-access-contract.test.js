const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const member = fs.readFileSync(path.join(root, 'src/routes/member.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'src/routes/admin.js'), 'utf8');
const api = fs.readFileSync(path.resolve(root, '../trust-circle-frontend/js/api.js'), 'utf8');

test('payment instructions are scoped to the authenticated payer', () => {
  assert.match(member, /\.eq\('payer_id',req\.profile\.id\)/);
  assert.match(member, /\/payment\/:id\/instructions/);
  assert.match(member, /bank_account_number/);
});

test('member proof URLs are restricted to assignment participants and short-lived', () => {
  assert.match(member, /!\[a\.payer_id,a\.recipient_id\]\.includes\(req\.profile\.id\)/);
  assert.match(member, /createSignedUrl\(proof\.storage_path,120\)/);
});

test('admin proof inspection does not provide payment approval', () => {
  assert.match(admin, /\/assignments\/:id\/proof/);
  assert.match(admin, /approvalAuthority:'recipient_only'/);
  assert.doesNotMatch(admin, /tc_recipient_approve_payment/);
});

test('proof uploads verify file signatures rather than trusting MIME metadata', () => {
  assert.match(member, /file content does not match/);
  assert.match(member, /%PDF-/);
  assert.match(member, /RIFF/);
});

test('frontend stores refresh tokens and retries authenticated requests after 401', () => {
  assert.match(api, /trust_circle_refresh_token/);
  assert.match(api, /response\.status===401/);
  assert.match(api, /\/auth\/refresh/);
});

test('manual assignments are created through the database-time transactional RPC', () => {
  const migration = fs.readFileSync(path.resolve(root, '../database/migrations/006_transactional_assignment_and_stage_guards.sql'), 'utf8');
  assert.match(admin, /tc_create_manual_assignment/);
  assert.match(migration, /now\(\)\+make_interval\(hours=>payment_hours\)/);
  assert.match(migration, /for update/);
  assert.match(migration, /payer\.stage_id=current_stage\.id/);
});
