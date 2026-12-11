const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const api=fs.readFileSync(path.join(root,'trust-circle-frontend/js/api.js'),'utf8');
const app=fs.readFileSync(path.join(root,'trust-circle-frontend/js/app.js'),'utf8');
const member=fs.readFileSync(path.join(root,'backend/src/routes/member.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'backend/src/routes/admin.js'),'utf8');

test('member dashboard returns stage_id and assignment participant names for reliable frontend mapping',()=>{
 assert.match(member,/stage_id:p\.stage_id/);
 assert.match(member,/payer_name:/);
 assert.match(member,/recipient_name:/);
 assert.match(api,/m\.stage_id\|\|m\.stage/);
});

test('notifications normalize read_at so already-read notifications do not appear unread',()=>{
 assert.match(api,/read:!!\(n\.read_at\|\|n\.read\)/);
});

test('admin dashboard resolves payer and recipient names instead of exposing UUIDs as labels',()=>{
 assert.match(admin,/payer_name:names\.get\(x\.payer_id\)/);
 assert.match(admin,/recipient_name:names\.get\(x\.recipient_id\)/);
 assert.match(api,/payer:a\.payer_name\|\|a\.payer_id/);
 assert.match(api,/recipient:a\.recipient_name\|\|a\.recipient_id/);
});

test('administrator status actions use the administrator profile UUID',()=>{
 assert.match(app,/toggleAdmin\('\$\{a\.id\}'\)/);
 assert.match(app,/async function toggleAdmin\(id\)/);
 assert.match(app,/API\.updateAdminStatus\(id,next\)/);
});

test('production reports load database-backed figures and export the backend CSV',()=>{
 assert.match(app,/API\.operationalReports\(\)/);
 assert.match(app,/API\.downloadOperationalReport\(\)/);
 assert.doesNotMatch(app,/Live summary of the current fictional demo records/);
});
