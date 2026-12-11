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
