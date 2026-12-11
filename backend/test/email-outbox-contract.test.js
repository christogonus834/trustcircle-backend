const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const migration = fs.readFileSync(path.join(root, '..', 'database', 'migrations', '007_email_outbox_brevo.sql'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src', 'services', 'email.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'src', 'server.js'), 'utf8');
const member = fs.readFileSync(path.join(root, 'src', 'routes', 'member.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'src', 'routes', 'admin.js'), 'utf8');

test('email outbox is private and service-role controlled', () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.email_outbox from anon, authenticated/i);
  assert.match(migration, /for update skip locked/i);
  assert.match(migration, /tc_finish_email_outbox/i);
});
test('Brevo worker has bounded retry and lease recovery', () => {
  assert.match(service, /api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(service, /setInterval\(processEmailOutbox,15000\)/);
  assert.match(migration, /interval '10 minutes'/i);
  assert.match(migration, /max_attempts/);
});
test('important payment events queue email without changing approval authority', () => {
  assert.match(member, /enqueueUserEmail\(recipient\.recipient_id,'proof_submitted'/);
  assert.match(admin, /enqueueUserEmail\(v\.data\.payerId,'payment_assignment'/);
  assert.match(member, /tc_recipient_approve_payment/);
  assert.doesNotMatch(admin, /tc_recipient_approve_payment/);
});
test('email worker starts with server and is disabled without Brevo credentials', () => {
  assert.match(server, /startEmailWorker\(\)/);
  assert.match(service, /BREVO_API_KEY/);
  assert.match(service, /BREVO_SENDER_EMAIL/);
});
