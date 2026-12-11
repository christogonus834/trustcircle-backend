const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fetchAllRows } = require('../src/utils/pagination');

test('fetchAllRows reads multiple pages and returns every row', async () => {
  const rows = Array.from({ length: 7 }, (_, id) => ({ id }));
  const result = await fetchAllRows(() => ({
    range: async (from, to) => ({ data: rows.slice(from, to + 1), error: null })
  }), { pageSize: 3, maxRows: 12 });
  assert.equal(result.length, 7);
  assert.deepEqual(result.map(x => x.id), [0, 1, 2, 3, 4, 5, 6]);
});

test('fetchAllRows fails closed when the configured safety ceiling is reached', async () => {
  await assert.rejects(
    () => fetchAllRows(() => ({ range: async () => ({ data: [{ id: 1 }, { id: 2 }], error: null }) }), { pageSize: 2, maxRows: 4 }),
    /safety limit/
  );
});

test('operational reports and CSV export use bounded pagination, not silent fixed row limits', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.match(admin, /fetchAllRows\(\(\)=>db\.from\('profiles'\)/);
  assert.match(admin, /fetchAllRows\(\(\)=>db\.from\('payment_assignments'\)/);
  assert.doesNotMatch(admin, /reports\/export\.csv[\s\S]{0,1400}\.limit\(5000\)/);
});

test('frontend API defaults to same-origin /api rather than visitor localhost', () => {
  const api = fs.readFileSync(path.join(__dirname, '../../trust-circle-frontend/js/api.js'), 'utf8');
  assert.match(api, /configuredApi\|\|`\$\{location\.origin\}\/api`/);
  assert.doesNotMatch(api, /http:\/\/localhost:4000\/api/);
});
