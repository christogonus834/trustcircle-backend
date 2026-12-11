const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../');
const auth = fs.readFileSync(path.join(root, 'backend/src/routes/auth.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'trust-circle-frontend/js/app.js'), 'utf8');
const api = fs.readFileSync(path.join(root, 'trust-circle-frontend/js/api.js'), 'utf8');

test('password recovery verifies Supabase one-time recovery token hashes', () => {
  assert.match(auth, /verifyOtp\s*\(\s*\{[\s\S]*token_hash:[\s\S]*type:\s*'recovery'/);
  assert.match(auth, /access_token:[\s\S]*refresh_token:[\s\S]*token_hash:/);
});

test('frontend accepts token_hash recovery links and submits them to API', () => {
  assert.match(app, /recoveryQuery\.get\('token_hash'\)/);
  assert.match(app, /renderPasswordReset\(\{token_hash:recoveryQuery\.get\('token_hash'\)\}\)/);
  assert.match(api, /completePasswordReset\(credentials,password\)/);
});

test('production admin interface exposes a support queue with status updates', () => {
  assert.match(app, /tabs\.splice\(tabs\.indexOf\("stages"\),0,"support"\)/);
  assert.match(app, /API\.supportQueue\(\)/);
  assert.match(app, /API\.updateSupportStatus\(id,status\)/);
});
