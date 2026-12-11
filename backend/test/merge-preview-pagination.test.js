const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('merge preview loads all eligible members and active assignments through bounded pagination', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const route = admin.slice(admin.indexOf("router.get('/merge/preview'"), admin.indexOf("// Support queue"));
  assert.match(route, /fetchAllRows\(\(\)=>\{[\s\S]*?from\('profiles'\)/);
  assert.match(route, /if\(stageId\)query=query\.eq\('stage_id',stageId\)/);
  assert.match(route, /from\('payment_assignments'\)[\s\S]*?order\('id'\)/);
  assert.match(route, /from\('merge_records'\)[\s\S]*?order\('id'\)/);
  assert.doesNotMatch(route, /\.limit\((5000|10000)\)/);
  assert.match(route, /buildMergePreview\(\{members,stages:stages\.data\|\|\[\],assignments,mergeRecords\}\)/);
});
