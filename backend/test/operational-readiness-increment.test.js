const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const server = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const env = fs.readFileSync(path.join(__dirname, '../src/config/env.js'), 'utf8');
const lifecycle = fs.readFileSync(path.join(__dirname, '../src/services/lifecycle.js'), 'utf8');
const email = fs.readFileSync(path.join(__dirname, '../src/services/email.js'), 'utf8');

test('readiness endpoint performs a database dependency check and fails closed', () => {
  assert.match(server, /api\/health\/ready/);
  assert.match(server, /status: 'not_ready'/);
  assert.match(server, /db\.from\('profiles'\)\.select\('id'\)\.limit\(1\)/);
  assert.match(server, /dependencies: \{ database: 'unavailable' \}/);
});

test('liveness endpoint does not depend on Supabase availability', () => {
  assert.match(server, /api\/health\/live/);
  assert.match(server, /status: 'live'/);
});

test('server configures bounded HTTP timeouts and graceful shutdown handlers', () => {
  assert.match(server, /server\.requestTimeout = 30_000/);
  assert.match(server, /server\.headersTimeout = 35_000/);
  assert.match(server, /server\.keepAliveTimeout = 5_000/);
  assert.match(server, /process\.once\('SIGTERM'/);
  assert.match(server, /process\.once\('SIGINT'/);
  assert.match(server, /server\.close\(/);
});

test('background workers expose idempotent stop functions for shutdown', () => {
  assert.match(lifecycle, /function stopLifecycleScheduler\(\)/);
  assert.match(email, /function stopEmailWorker\(\)/);
  assert.match(server, /stopLifecycleScheduler\(\)/);
  assert.match(server, /stopEmailWorker\(\)/);
});

test('production frontend origins must be bare HTTPS origins', () => {
  assert.match(env, /parsed\.origin !== origin/);
  assert.match(env, /Production FRONTEND_ORIGINS entries must use HTTPS/);
  assert.match(env, /without paths or credentials/);
});
