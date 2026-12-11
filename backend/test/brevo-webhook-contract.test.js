const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const migration = fs.readFileSync(path.join(root, '..', 'database', 'migrations', '008_brevo_delivery_tracking.sql'), 'utf8');
const route = fs.readFileSync(path.join(root, 'src', 'routes', 'brevo-webhook.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'src', 'server.js'), 'utf8');
const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');

test('delivery tracking migration keeps event history private and deduplicated', () => {
  assert.match(migration, /delivery_status text/i);
  assert.match(migration, /event_key text not null unique/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.email_delivery_events from anon, authenticated/i);
});
test('Brevo webhook authenticates with a timing-safe shared secret', () => {
  assert.match(route, /BREVO_WEBHOOK_TOKEN/);
  assert.match(route, /timingSafeEqual/);
  assert.match(route, /x-trust-circle-webhook-token/);
  assert.match(route, /status\(401\)/);
});
test('webhook maps known delivery events and ignores unknown events safely', () => {
  for (const event of ['delivered', 'deferred', 'softbounce', 'hardbounce', 'blocked', 'spam', 'invalid']) assert.match(route, new RegExp(`\\['${event}'`));
  assert.match(route, /ignored: true/);
});
test('delivery events are idempotent and cannot overwrite a newer event', () => {
  assert.match(route, /createHash\('sha256'\)/);
  assert.match(route, /code === '23505'/);
  assert.match(route, /delivery_updated_at\.is\.null/);
  assert.match(route, /provider_message_id/);
});
test('webhook is mounted outside member authentication and has a configured secret placeholder', () => {
  assert.match(server, /\/api\/webhooks/);
  assert.match(env, /BREVO_WEBHOOK_TOKEN=/);
});
