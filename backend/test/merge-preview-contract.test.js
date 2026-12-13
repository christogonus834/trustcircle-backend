const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildMergePreview } = require('../src/services/merge-preview');

test('merge preview groups only active members with an active stage and no active payment assignment', () => {
  const result = buildMergePreview({
    members: [
      { id: 'a', full_name: 'A', status: 'active', stage_id: 's1' },
      { id: 'b', full_name: 'B', status: 'active', stage_id: 's1' },
      { id: 'c', full_name: 'C', status: 'suspended', stage_id: 's1' },
      { id: 'd', full_name: 'D', status: 'active', stage_id: 's1' },
      { id: 'e', full_name: 'E', status: 'active', stage_id: 'missing' }
    ],
    stages: [{ id: 's1', name: 'Basic', position: 1, active: true }],
    assignments: [{ payer_id: 'd', recipient_id: 'z', status: 'proof_submitted' }],
    mergeRecords: []
  });
  assert.equal(result.mode, 'read_only_preview');
  assert.equal(result.executionEnabled, false);
  assert.deepEqual(result.stageGroups[0].members.map(m => m.memberId), ['a', 'b']);
  assert.equal(result.summary.reviewableMembers, 2);
  assert.equal(result.summary.blockedMembers, 3);
});

test('merge preview exposes blockers and prior merge counts without making a pairing', () => {
  const result = buildMergePreview({
    members: [{ id: 'a', full_name: 'A', status: 'active', stage_id: 's1' }],
    stages: [{ id: 's1', name: 'Basic', position: 1, active: true }],
    assignments: [{ payer_id: 'a', recipient_id: 'b', status: 'awaiting_payment' }],
    mergeRecords: [{ member_a: 'a', member_b: 'b', status: 'completed' }]
  });
  assert.deepEqual(result.blockedMembers[0].blockers, ['active_payment_assignment']);
  assert.equal(result.blockedMembers[0].priorMergeCount, 1);
  assert.equal(result.stageGroups.length, 0);
  assert.match(result.notice, /not approved matches/i);
});

test('admin route exposes only a read-only preview endpoint; no merge execution endpoint is added', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.match(source, /router\.get\('\/merge\/preview'/);
  assert.doesNotMatch(source, /router\.(post|put|patch|delete)\('\/merge/);
  assert.match(source, /buildMergePreview/);
});


test('both Admin and Super Admin can access the merge review area', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const frontend = fs.readFileSync(path.join(__dirname, '../../trust-circle-frontend/js/app.js'), 'utf8');
  assert.match(source, /router\.use\(allowRoles\('admin','superadmin'\)\)/);
  assert.match(frontend, /\["overview","members","assignments","proofs","disputes","stages","merging","reports","settings"\]/);
});
