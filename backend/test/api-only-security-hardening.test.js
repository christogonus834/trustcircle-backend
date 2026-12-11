const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const migration = fs.readFileSync(path.join(root, 'database/migrations/009_api_only_privileges.sql'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const auth = fs.readFileSync(path.join(__dirname, '../src/routes/auth.js'), 'utf8');

test('migration 009 revokes direct browser access to all application data tables', () => {
  for (const table of ['profiles','stages','app_settings','payment_assignments','payment_proofs','payment_events','disputes','member_stages','merge_records','notifications','support_requests','audit_logs','email_outbox','email_delivery_events']) {
    assert.match(migration, new RegExp(`'${table}'`));
  }
  assert.match(migration, /from public, anon, authenticated/i);
  assert.match(migration, /grant all privileges on table public\.%I to service_role/i);
});

test('privileged lifecycle and worker RPCs remain service-role-only', () => {
  assert.match(migration, /revoke all on function public\.tc_recipient_approve_payment/);
  assert.match(migration, /grant execute on function public\.tc_recipient_approve_payment\(uuid,uuid\) to service_role/);
  assert.match(migration, /revoke all on function public\.tc_set_admin_status/);
  assert.match(migration, /revoke all on function public\.tc_claim_email_outbox/);
});

test('Brevo webhook has an independent request rate limit', () => {
  assert.match(server, /const webhookLimiter = rateLimit\(\{ windowMs: 15 \* 60 \* 1000, limit: 120/);
  assert.match(server, /app\.use\('\/api\/webhooks', webhookLimiter/);
});

test('refresh-token endpoint has a rate limit', () => {
  assert.match(auth, /router\.post\('\/refresh', refreshLimiter/);
});

test('logout requires authentication and revokes only the current Supabase session', () => {
  assert.match(auth, /router\.post\('\/logout', authenticate/);
  assert.match(auth, /admin\.signOut\(req\.accessToken, 'local'\)/);
});


test('untrusted browser origins receive an explicit forbidden status', () => {
  assert.match(server, /error\.status = 403/);
  assert.match(server, /err\.status === 403/);
});

test('reverse proxy trust is opt-in and bounded to a numeric hop count', () => {
  assert.match(server, /Number\(process\.env\.TRUST_PROXY \|\| 0\)/);
  assert.doesNotMatch(server, /set\('trust proxy',\s*true\)/);
  const env = fs.readFileSync(path.join(__dirname, '../src/config/env.js'), 'utf8');
  assert.match(env, /TRUST_PROXY must be a non-negative integer hop count/);
  assert.match(env, /FRONTEND_ORIGINS must contain at least one trusted origin in production/);
});

test('malformed and oversized JSON requests receive client errors', () => {
  assert.match(server, /entity\.too\.large/);
  assert.match(server, /entity\.parse\.failed/);
});
