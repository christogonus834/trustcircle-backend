const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const admin = fs.readFileSync(path.join(root, 'backend/src/routes/admin.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'database/migrations/005_admin_governance.sql'), 'utf8');

test('only Super Admin can invite an Admin account', () => {
  assert.match(admin, /router\.post\('\/admins',allowRoles\('superadmin'\)/);
  assert.match(admin, /inviteUserByEmail/);
  assert.match(admin, /role:'admin'/);
});

test('privileged role is not accepted from the invitation request body', () => {
  const route = admin.slice(admin.indexOf("router.post('/admins'"), admin.indexOf("router.patch('/admins/:id/status'"));
  assert.match(route, /name:z\.string\(\)/);
  assert.match(route, /email:z\.string\(\)/);
  assert.doesNotMatch(route, /role:z\./);
});

test('administrator status changes use an atomic database guard', () => {
  assert.match(admin, /rpc\('tc_set_admin_status'/);
  assert.match(migration, /Only an active Super Admin may manage administrator accounts/);
  assert.match(migration, /The last active Super Admin cannot be deactivated/);
  assert.match(migration, /to service_role/);
});
