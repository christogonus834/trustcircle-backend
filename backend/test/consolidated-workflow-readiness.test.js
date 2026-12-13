const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const admin = read('backend/src/routes/admin.js');
const member = read('backend/src/routes/member.js');
const auth = read('backend/src/routes/auth.js');
const app = read('trust-circle-frontend/js/app.js');
const api = read('trust-circle-frontend/js/api.js');
const assignmentMigration = read('database/migrations/011_assignment_stage_bank_guards.sql');

test('Admin dashboard uses bounded pagination instead of fixed member/payment/dispute limits', () => {
  const route = admin.slice(admin.indexOf("router.get('/dashboard'"), admin.indexOf("router.post('/assignments'"));
  assert.equal((route.match(/fetchAllRows\(/g) || []).length >= 5, true);
  assert.match(route, /stage_name/);
  assert.match(route, /namedDisputes/);
});

test('member payment history and referral team use bounded pagination and human-readable participants', () => {
  assert.match(member, /fetchAllRows\(\(\)=>db\.from\('profiles'\)[\s\S]*?referred_by/);
  assert.match(member, /router\.get\('\/payment\/history'[\s\S]*?fetchAllRows/);
  assert.match(member, /payer_name:names\.get\(x\.payer_id\)/);
  assert.match(member, /recipient_name:names\.get\(x\.recipient_id\)/);
});

test('manual assignment requires current stage, matching configured amount and recipient bank details', () => {
  assert.match(assignmentMigration, /v_payer\.stage_id is null/);
  assert.match(assignmentMigration, /p_stage_id <> v_payer\.stage_id/);
  assert.match(assignmentMigration, /round\(p_amount, 2\) <> round\(v_stage\.package_amount, 2\)/);
  assert.match(assignmentMigration, /v_recipient\.bank_account_number is null/);
  assert.match(assignmentMigration, /stage_id, payment_deadline/);
  assert.match(assignmentMigration, /grant execute on function public\.tc_create_manual_assignment[\s\S]*?to service_role/i);
});

test('manual assignment frontend passes the payer current stage ID', () => {
  assert.match(api, /stageId:stage\.id/);
  assert.match(api, /payer\.stage_id/);
});

test('Admin member and dispute actions pass record UUIDs, not row indexes', () => {
  assert.match(app, /toggleMember\('\$\{m\.id\}'\)/);
  assert.match(app, /setDispute\('\$\{x\.id\}'/);
  assert.match(app, /async function toggleMember\(id\)/);
  assert.match(app, /API\.updateMemberStatus\(id,s\)/);
});

test('production login determines account role from the authenticated profile and password recovery supports PKCE', () => {
  assert.doesNotMatch(app, /id="role"/);
  assert.match(app, /role=result\.role/);
  assert.match(auth, /profile\.status !== 'active'/);
  assert.doesNotMatch(auth, /profile\.role !== role/);
  assert.match(app, /recoveryQuery\.get\('code'\)/);
  assert.match(auth, /exchangeCodeForSession\(parsed\.data\.auth_code\)/);
  assert.match(auth, /auth_code: z\.string\(\)/);
});

test('production merge screen calls the read-only merge preview endpoint', () => {
  assert.match(app, /if\(adminTab==="merging"&&window\.TRUST_CIRCLE_MODE!=='demo'\) loadMergePreview\(\)/);
  assert.match(app, /API\.mergePreview\(\)/);
  assert.match(app, /execution disabled/i);
});
