const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const auth = fs.readFileSync(path.join(root, 'backend/src/routes/auth.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'database/migrations/004_auth_registration_referrals.sql'), 'utf8');

test('public registration accepts identity/referral fields but never accepts a role', () => {
  assert.match(auth, /router\.post\('\/register'/);
  assert.match(auth, /name: z\.string\(\)/);
  assert.match(auth, /referralCode: z\.string\(\)/);
  const registrationSchema = auth.slice(auth.indexOf('const schema = z.object({'), auth.indexOf('const parsed = schema.safeParse'));
  assert.doesNotMatch(registrationSchema, /role\s*:/);
});

test('database signup trigger hardcodes member role and active status', () => {
  assert.match(migration, /values \(new\.id, v_name, v_phone, 'member', 'active', v_first_stage_id, v_referrer_id\)/);
  assert.match(migration, /insert into public\.member_stages/);
});

test('referral attribution requires an active member code', () => {
  assert.match(migration, /referral_code = v_referral_code and status = 'active' and role = 'member'/);
  assert.match(migration, /The referral code is invalid or unavailable/);
});

test('password recovery and refresh routes exist', () => {
  assert.match(auth, /router\.post\('\/refresh'/);
  assert.match(auth, /router\.post\('\/password\/forgot'/);
  assert.match(auth, /router\.post\('\/password\/update'/);
});


test('registration uses an isolated Supabase Auth client and does not install a shared-IP signup limiter', () => {
  const server = fs.readFileSync(path.join(root, 'backend/src/server.js'), 'utf8');
  assert.match(auth, /createClient\(process\.env\.SUPABASE_URL, process\.env\.SUPABASE_ANON_KEY/);
  assert.match(auth, /request-scoped Auth client/);
  assert.doesNotMatch(server, /app\.use\(['\"]\/api\/auth\/register['\"],?\s*authLimiter/);
});

test('registration returns a clear 429 response when Supabase throttles signups', () => {
  assert.match(auth, /status === 429/);
  assert.match(auth, /Registration service is temporarily busy/);
  assert.match(auth, /Retry-After/);
});

test('login throttling is isolated by account so shared networks do not lock out other users', () => {
  const server = fs.readFileSync(path.join(root, 'backend/src/server.js'), 'utf8');
  assert.match(server, /keyGenerator:\s*\(req\)\s*=>/);
  assert.match(server, /req\.body\?\.email/);
  assert.match(server, /skipSuccessfulRequests:\s*true/);
});
