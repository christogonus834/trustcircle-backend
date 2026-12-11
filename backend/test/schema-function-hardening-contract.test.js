const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migrationPath = path.join(__dirname, '../../database/migrations/010_schema_and_function_hardening.sql');
const sql = fs.readFileSync(migrationPath, 'utf8').toLowerCase();

test('public schema CREATE is revoked from browser-facing roles', () => {
  assert.match(sql, /revoke\s+create\s+on\s+schema\s+public\s+from\s+public\s*,\s*anon\s*,\s*authenticated/);
});

test('all privileged SECURITY DEFINER routines receive a hardened search_path', () => {
  const functions = [
    'tc_handle_new_auth_user()',
    'tc_recipient_approve_payment(uuid, uuid)',
    'tc_recipient_dispute_payment(uuid, uuid, text)',
    'tc_expire_payment_assignments()',
    'tc_reactivate_expired_members()',
    'tc_submit_payment_proof(uuid, uuid, text, text, text, bigint, text)',
    'tc_set_admin_status(uuid, uuid, public.account_status)',
    'tc_create_manual_assignment(uuid, uuid, uuid, numeric, uuid)',
    'tc_claim_email_outbox(integer)',
    'tc_finish_email_outbox(uuid, boolean, text, text)'
  ];
  for (const fn of functions) {
    const escaped = fn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`alter\\s+function\\s+public\\.${escaped}\\s+set\\s+search_path\\s*=\\s*pg_catalog\\s*,\\s*public\\s*,\\s*pg_temp`);
    assert.match(sql, pattern, `Missing hardened search_path for ${fn}`);
  }
});

test('sensitive RPC execution remains restricted to service_role', () => {
  assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.tc_recipient_approve_payment\(uuid,\s*uuid\)\s+from\s+public,\s*anon,\s*authenticated/);
  assert.match(sql, /grant\s+execute\s+on\s+function\s+public\.tc_recipient_approve_payment\(uuid,\s*uuid\)\s+to\s+service_role/);
  assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.tc_set_admin_status\(uuid,\s*uuid,\s*public\.account_status\)\s+from\s+public,\s*anon,\s*authenticated/);
  assert.match(sql, /grant\s+execute\s+on\s+function\s+public\.tc_set_admin_status\(uuid,\s*uuid,\s*public\.account_status\)\s+to\s+service_role/);
});
