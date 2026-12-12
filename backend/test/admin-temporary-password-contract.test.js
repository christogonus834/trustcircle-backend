const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const admin = fs.readFileSync(path.join(root, 'backend/src/routes/admin.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'backend/src/routes/auth.js'), 'utf8');
const middleware = fs.readFileSync(path.join(root, 'backend/src/middleware/auth.js'), 'utf8');
const frontend = fs.readFileSync(path.join(root, 'trust-circle-frontend/js/app.js'), 'utf8');
const api = fs.readFileSync(path.join(root, 'trust-circle-frontend/js/api.js'), 'utf8');

test('temporary-password accounts are blocked from protected routes until password update', () => {
  assert.match(middleware, /must_change_password === true/);
  assert.match(middleware, /status\(428\)/);
  assert.ok(middleware.includes('password\\/update|logout'));
  assert.match(auth, /must_change_password: false/);
});

test('password update clears the server-controlled first-login flag', () => {
  assert.match(auth, /updateUserById\(req\.user\.id/);
  assert.ok(auth.includes('must_change_password: false'));
});

test('frontend forces password change before loading the administrator dashboard', () => {
  assert.match(api, /mustChangePassword:!!r\.must_change_password/);
  assert.match(frontend, /renderRequiredPasswordChange/);
  assert.match(frontend, /completeFirstLoginPassword/);
});

test('public registration no longer has the five-per-hour signup limiter', () => {
  assert.doesNotMatch(auth, /signupLimiter/);
  assert.ok(auth.includes("router.post('/register', asyncRoute(async (req, res) => {"));
});
