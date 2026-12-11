const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const member = read('backend/src/routes/member.js');
const admin = read('backend/src/routes/admin.js');
const server = read('backend/src/server.js');
const governance = read('database/migrations/012_admin_governance_serialization.sql');
const app = read('trust-circle-frontend/js/app.js');
const api = read('trust-circle-frontend/js/api.js');

test('proof and support submissions have per-route rate limits', () => {
  assert.match(member, /proofLimiter = rateLimit/);
  assert.match(member, /supportLimiter = rateLimit/);
  assert.match(member, /router\.post\('\/payment\/:id\/proof', proofLimiter/);
  assert.match(member, /router\.post\('\/support', supportLimiter/);
});

test('multipart proof fields and field-count errors are bounded', () => {
  assert.match(member, /fieldSize: 2000/);
  assert.match(member, /fields: 2/);
  assert.match(server, /LIMIT_FIELD_COUNT/);
  assert.match(server, /LIMIT_FIELD_VALUE/);
});

test('profile and bank-detail changes are audited without copying bank values', () => {
  assert.match(member, /member_profile_updated/);
  assert.match(member, /member_bank_details_updated/);
  const bankAudit = member.slice(member.indexOf("member_bank_details_updated"), member.indexOf("router.post('/support'"));
  assert.doesNotMatch(bankAudit, /bank_account_number:v\.data\.account/);
});

test('operational settings enforce valid windows and boolean flags', () => {
  assert.match(admin, /whole numbers from 1 to 168 hours/);
  assert.match(admin, /requires a true or false value/);
});

test('CSV export neutralizes spreadsheet formula cells', () => {
  assert.match(admin, /\^\[\\s\]\*\[=\+\\-@\\t\\r\]/);
});

test('admin governance serializes changes and preserves the last active Super Admin', () => {
  assert.match(governance, /pg_advisory_xact_lock/);
  assert.match(governance, /v_active_superadmins <= 1/);
  assert.match(governance, /grant execute on function public\.tc_set_admin_status[\s\S]*?to service_role/i);
});

test('production member views use recorded stage completion rather than mock gift totals', () => {
  assert.match(api, /completedStages=stageRows\.filter\(x=>x\.status==='completed'\)\.length/);
  assert.match(api, /currentStageAmount:Number\(currentStage\?\.package_amount\|\|0\)/);
  assert.doesNotMatch(api, /gift:0,received:0,total:0/);
  assert.match(app, /Verified stage completion/);
  assert.doesNotMatch(app, /Illustrative total\*/);
});


test('frontend is served by Express and avoids inline scripts blocked by the production CSP', () => {
  const server = read('backend/src/server.js');
  const index = read('trust-circle-frontend/index.html');
  assert.match(server, /express\.static\(frontendDirectory/);
  assert.match(server, /scriptSrc: \["'self'"\]/);
  assert.match(server, /scriptSrcAttr: \["'unsafe-inline'"\]/);
  assert.match(server, /connectSrc: \["'self'"/);
  assert.match(index, /js\/config\.js/);
  assert.match(index, /js\/mock-api\.js/);
  assert.doesNotMatch(index, /<script>\s*if\s*\(/);
});

test('member cooldown status is normalized for the UI and Admin cannot reactivate early', () => {
  assert.match(api, /memberControl:\{\.\.\.\(d\.memberControl\|\|\{\}\),status:prettyStatus/);
  assert.match(admin, /must complete the expiry cooldown before reactivation/);
  assert.match(admin, /before\.suspended_until/);
});
