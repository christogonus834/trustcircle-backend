const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const admin = fs.readFileSync(path.join(root, 'backend/src/routes/admin.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'backend/src/routes/auth.js'), 'utf8');
const api = fs.readFileSync(path.join(root, 'trust-circle-frontend/js/api.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'trust-circle-frontend/js/app.js'), 'utf8');

test('password reset completion uses request-scoped Supabase recovery session', () => {
  assert.match(auth, /router\.post\('\/password\/complete'/);
  assert.match(auth, /createClient\(process\.env\.SUPABASE_URL, process\.env\.SUPABASE_ANON_KEY/);
  assert.match(auth, /recoveryClient\.auth\.setSession/);
  assert.match(auth, /recoveryClient\.auth\.updateUser/);
});

test('password reset frontend consumes recovery tokens and confirms matching passwords', () => {
  assert.match(api, /completePasswordReset\(credentials,password\)/);
  assert.match(app, /recoveryHash\.get\('type'\)==='recovery'/);
  assert.match(app, /password!==confirm/);
});

test('admin support queue is role-protected and has constrained status updates', () => {
  assert.match(admin, /router\.use\(allowRoles\('admin','superadmin'\)\)/);
  assert.match(admin, /router\.get\('\/support'/);
  assert.match(admin, /z\.enum\(\['new','in_progress','resolved','closed'\]\)/);
});

test('operational reports and CSV export read database-backed records', () => {
  assert.match(admin, /router\.get\('\/reports'/);
  assert.match(admin, /router\.get\('\/reports\/export\.csv'/);
  assert.match(api, /operationalReports\(\)/);
  assert.match(api, /downloadOperationalReport\(\)/);
});
