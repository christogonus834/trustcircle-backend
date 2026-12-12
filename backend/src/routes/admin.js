const router=require('express').Router();
const crypto=require('node:crypto');
const {z}=require('zod');
const {db,storage}=require('../config/supabase');
const {allowRoles}=require('../middleware/auth');
const {asyncRoute}=require('../utils/http');
const {audit}=require('../services/audit');
const {enqueueUserEmail}=require('../services/email');
const {buildMergePreview}=require('../services/merge-preview');
const {fetchAllRows}=require('../utils/pagination');
router.use(allowRoles('admin','superadmin'));

// Only a Super Admin can create privileged accounts. A random temporary password is
// returned once to the creator; no password is sent by email or written to audit logs.
router.post('/admins',allowRoles('superadmin'),asyncRoute(async(req,res)=>{
 const parsed=z.object({name:z.string().trim().min(2).max(100),email:z.string().trim().email().max(254).transform(v=>v.toLowerCase())}).safeParse(req.body||{});
 if(!parsed.success)return res.status(400).json({error:'A valid administrator name and email are required.'});
 const {name,email}=parsed.data;
 const temporaryPassword=crypto.randomBytes(24).toString('base64url');
 const {data:created,error:createError}=await db.auth.admin.createUser({
  email,password:temporaryPassword,email_confirm:true,
  user_metadata:{full_name:name},
  app_metadata:{must_change_password:true}
 });
 if(createError){
  if(/already registered|already exists/i.test(createError.message))return res.status(409).json({error:'An account with this email already exists.'});
  throw createError;
 }
 if(!created.user)return res.status(502).json({error:'The account could not be confirmed by Supabase. Check Supabase Auth before retrying.'});
 // The database auth trigger creates a Member profile first. Elevation is performed
 // only by this Super-Admin-only route, never from caller-supplied role data.
 const {data:profile,error:profileError}=await db.from('profiles').update({role:'admin',status:'active',full_name:name,updated_at:new Date().toISOString()}).eq('id',created.user.id).select('id,full_name,role,status,created_at').single();
 if(profileError){
  await db.auth.admin.deleteUser(created.user.id);
  await audit(req,'admin_account_provisioning_failed','profile',created.user.id,null,{email});
  return res.status(502).json({error:'Admin profile setup failed. The incomplete Auth account was removed; you may safely retry.'});
 }
 await db.from('member_stages').delete().eq('member_id',created.user.id);
 await audit(req,'admin_account_created','profile',profile.id,null,{id:profile.id,full_name:profile.full_name,role:profile.role,status:profile.status,email});
 res.status(201).json({ok:true,message:'Administrator account created. Give the temporary password to the administrator securely; they must change it at first sign-in.',admin:profile,temporaryPassword});
}));

router.patch('/admins/:id/status',allowRoles('superadmin'),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(['active','suspended','inactive'])}).safeParse(req.body||{});
 if(!parsed.success)return res.status(400).json({error:'Invalid administrator status.'});
 if(req.params.id===req.user.id)return res.status(409).json({error:'You cannot change your own administrator status.'});
 const {data:before,error:readError}=await db.from('profiles').select('id,full_name,role,status').eq('id',req.params.id).in('role',['admin','superadmin']).maybeSingle();
 if(readError)throw readError;
 if(!before)return res.status(404).json({error:'Administrator account not found.'});
 const {data:updated,error}=await db.rpc('tc_set_admin_status',{p_actor_id:req.user.id,p_target_id:req.params.id,p_status:parsed.data.status});
 if(error){
  if(error.code==='P0002')return res.status(404).json({error:'Administrator account not found.'});
  if(error.code==='42501')return res.status(403).json({error:'Only an active Super Admin may manage administrator accounts.'});
  if(error.code==='P0001')return res.status(409).json({error:error.message});
  throw error;
 }
 const data=Array.isArray(updated)?updated[0]:updated;
 await audit(req,'administrator_status_changed','profile',data.id,before,data);
 res.json(data);
}));

// Admins may inspect proof records for investigation, but cannot approve payments.
router.get('/assignments/:id/proof',asyncRoute(async(req,res)=>{
 const {data:a,error}=await db.from('payment_assignments').select('id,status').eq('id',req.params.id).maybeSingle();
 if(error)throw error;
 if(!a)return res.status(404).json({error:'Assignment not found.'});
 const {data:proof,error:proofError}=await db.from('payment_proofs').select('id,storage_path,original_filename,mime_type,file_size,note,created_at').eq('assignment_id',a.id).order('created_at',{ascending:false}).limit(1).maybeSingle();
 if(proofError)throw proofError;
 if(!proof)return res.status(404).json({error:'No proof has been submitted for this assignment.'});
 const {data:signed,error:signedError}=await storage.from('trust-circle-payment-proofs').createSignedUrl(proof.storage_path,120);
 if(signedError)throw signedError;
 res.json({proof:{id:proof.id,filename:proof.original_filename,mimeType:proof.mime_type,fileSize:Number(proof.file_size),note:proof.note,submittedAt:proof.created_at,url:signed.signedUrl,expiresIn:120},paymentStatus:a.status,approvalAuthority:'recipient_only'});
}));

router.get('/dashboard',asyncRoute(async(req,res)=>{
 const [members,assignments,disputes,stages,settings,admins,auditRows]=await Promise.all([
  fetchAllRows(()=>db.from('profiles').select('id,full_name,phone,role,status,stage_id,created_at,referral_code').eq('role','member').order('created_at',{ascending:false}).order('id')),
  fetchAllRows(()=>db.from('payment_assignments').select('id,payer_id,recipient_id,amount,status,assigned_at,payment_deadline,created_at').order('created_at',{ascending:false}).order('id')),
  fetchAllRows(()=>db.from('disputes').select('id,assignment_id,raised_by,reason,status,created_at').order('created_at',{ascending:false}).order('id')),
  db.from('stages').select('*').order('position'),
  db.from('app_settings').select('key,value,updated_at'),
  req.profile.role==='superadmin'?fetchAllRows(()=>db.from('profiles').select('id,full_name,role,status,created_at').in('role',['admin','superadmin']).order('created_at',{ascending:false}).order('id')):Promise.resolve([]),
  req.profile.role==='superadmin'?fetchAllRows(()=>db.from('audit_logs').select('*').order('created_at',{ascending:false}).order('id')):Promise.resolve([])
 ]);
 for(const r of [stages,settings])if(r.error)throw r.error;
 const memberIds=[...new Set([...assignments.flatMap(x=>[x.payer_id,x.recipient_id]),...disputes.map(x=>x.raised_by)])];
 const {data:assignmentProfiles,error:assignmentProfilesError}=memberIds.length?await db.from('profiles').select('id,full_name,stage_id').in('id',memberIds):{data:[],error:null};
 if(assignmentProfilesError)throw assignmentProfilesError;
 const names=new Map((assignmentProfiles||[]).map(x=>[x.id,x.full_name]));
 const assignmentById=new Map(assignments.map(x=>[x.id,x]));
 const namedAssignments=assignments.map(x=>({...x,payer_name:names.get(x.payer_id)||'Member',recipient_name:names.get(x.recipient_id)||'Member'}));
 const stageNames=new Map((stages.data||[]).map(x=>[x.id,x.name]));
 const namedMembers=members.map(x=>({...x,stage_name:stageNames.get(x.stage_id)||'Not assigned'}));
 const namedDisputes=disputes.map(x=>{const a=assignmentById.get(x.assignment_id)||{};return {...x,payer:names.get(a.payer_id)||'Member',recipient:names.get(a.recipient_id)||'Member',amount:a.amount??null};});
 const settingMap=Object.fromEntries((settings.data||[]).map(x=>[x.key,x.value]));
 res.json({members:namedMembers,payments:namedAssignments,assignments:namedAssignments,disputes:namedDisputes,stages:stages.data||[],settings:settingMap,admins,audit:auditRows});
}));
router.post('/assignments',asyncRoute(async(req,res)=>{
 const v=z.object({payerId:z.string().uuid(),recipientId:z.string().uuid(),amount:z.coerce.number().positive().max(100000000),stageId:z.string().uuid().optional()}).safeParse(req.body);
 if(!v.success)return res.status(400).json({error:'Valid payer, recipient and positive amount are required.'});
 if(v.data.payerId===v.data.recipientId)return res.status(400).json({error:'Payer and recipient must be different members.'});
 const {data,error}=await db.rpc('tc_create_manual_assignment',{p_actor_id:req.user.id,p_payer_id:v.data.payerId,p_recipient_id:v.data.recipientId,p_amount:v.data.amount,p_stage_id:v.data.stageId||null});
 if(error){
  if(error.code==='23505')return res.status(409).json({error:'Payer already has an active assignment.'});
  if(error.code==='P0002')return res.status(404).json({error:'Payer or recipient member was not found.'});
  if(error.code==='42501')return res.status(403).json({error:'Only an active administrator may create assignments.'});
  if(/not eligible|not active|different members|positive assignment|payment window|current stage|stage amount|bank details/i.test(error.message))return res.status(409).json({error:error.message});
  throw error;
 }
 await audit(req,'manual_assignment_created','payment_assignment',data.id,null,data);
 try { await enqueueUserEmail(v.data.payerId,'payment_assignment',{amount:v.data.amount,deadline:data.payment_deadline}); } catch(emailError) { console.error('Could not queue assignment email',emailError.message); }
 res.status(201).json(data);
}));
router.patch('/members/:id/status',asyncRoute(async(req,res)=>{const v=z.object({status:z.enum(['active','suspended','inactive'])}).safeParse(req.body);if(!v.success)return res.status(400).json({error:'Invalid member status.'});const {data:before,error:readError}=await db.from('profiles').select('id,status,suspended_until').eq('id',req.params.id).eq('role','member').maybeSingle();if(readError)throw readError;if(!before)return res.status(404).json({error:'Member not found.'});if(v.data.status==='active'&&before.suspended_until&&new Date(before.suspended_until)>new Date())return res.status(409).json({error:'This member must complete the expiry cooldown before reactivation.'});const {data,error}=await db.from('profiles').update({status:v.data.status,updated_at:new Date().toISOString()}).eq('id',req.params.id).eq('role','member').select('id,status,suspended_until').single();if(error)throw error;await audit(req,'member_status_changed','profile',data.id,before,data);res.json(data);}));
router.patch('/disputes/:id',asyncRoute(async(req,res)=>{const v=z.object({status:z.enum(['open','under_investigation','resolved','closed']),resolutionNote:z.string().max(1000).optional()}).safeParse(req.body);if(!v.success)return res.status(400).json({error:'Invalid dispute update.'});const {data:before}=await db.from('disputes').select('*').eq('id',req.params.id).single();if(!before)return res.status(404).json({error:'Dispute not found.'});const {data,error}=await db.from('disputes').update({status:v.data.status,resolution_note:v.data.resolutionNote||null,resolved_by:['resolved','closed'].includes(v.data.status)?req.user.id:null,updated_at:new Date().toISOString()}).eq('id',req.params.id).select().single();if(error)throw error;await audit(req,'dispute_status_changed','dispute',data.id,before,data);res.json(data);}));
router.patch('/stages/:id',asyncRoute(async(req,res)=>{const v=z.object({name:z.string().trim().min(2).max(80).optional(),packageAmount:z.coerce.number().positive().optional(),active:z.boolean().optional()}).refine(x=>Object.keys(x).length>0).safeParse(req.body);if(!v.success)return res.status(400).json({error:'Invalid stage configuration.'});const patch={updated_at:new Date().toISOString()};if(v.data.name)patch.name=v.data.name;if(v.data.packageAmount)patch.package_amount=v.data.packageAmount;if(v.data.active!==undefined)patch.active=v.data.active;const {data:before}=await db.from('stages').select('*').eq('id',req.params.id).single();if(!before)return res.status(404).json({error:'Stage not found.'});const {data,error}=await db.from('stages').update(patch).eq('id',req.params.id).select().single();if(error)throw error;await audit(req,'stage_configuration_changed','stage',data.id,before,data);res.json(data);}));
router.patch('/settings/:key',allowRoles('superadmin'),asyncRoute(async(req,res)=>{const allowed=['payment_window_hours','cooldown_hours','merge_mode','automatic_merge_enabled','automation_paused'];if(!allowed.includes(req.params.key))return res.status(400).json({error:'Setting cannot be changed through this endpoint.'});const schema=z.object({value:z.union([z.string(),z.number(),z.boolean()])});const v=schema.safeParse(req.body);if(!v.success)return res.status(400).json({error:'Invalid setting value.'});const key=req.params.key;let value=v.data.value;if(['payment_window_hours','cooldown_hours'].includes(key)){value=Number(value);if(!Number.isInteger(value)||value<1||value>168)return res.status(400).json({error:'Payment window and cooldown must be whole numbers from 1 to 168 hours.'});}if(key==='merge_mode'){value=String(value).toLowerCase();if(!['manual','automatic'].includes(value))return res.status(400).json({error:'Merge mode must be manual or automatic.'});}if(key==='automatic_merge_enabled'&&value===true)return res.status(409).json({error:'Automatic merge execution is not enabled in this backend release. Keep it disabled until matching rules and safeguards are approved.'});if(['automatic_merge_enabled','automation_paused'].includes(key)&&typeof value!=='boolean')return res.status(400).json({error:'This setting requires a true or false value.'});const {data:before}=await db.from('app_settings').select('*').eq('key',key).maybeSingle();const {data,error}=await db.from('app_settings').upsert({key,value,updated_by:req.user.id,updated_at:new Date().toISOString()}).select().single();if(error)throw error;await audit(req,'setting_changed','app_setting',null,before,data);res.json(data);}));


// Read-only merge preparation. It groups reviewable members by current stage but never
// creates a merge or decides who should be paired; final matching rules remain to be approved.
router.get('/merge/preview',asyncRoute(async(req,res)=>{
 const stageId=String(req.query.stageId||'').trim();
 if(stageId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stageId))return res.status(400).json({error:'A valid stage ID is required.'});
 const [members,stages,assignments,mergeRecords]=await Promise.all([
  fetchAllRows(()=>{
   let query=db.from('profiles').select('id,full_name,status,stage_id').eq('role','member').order('created_at',{ascending:true}).order('id');
   if(stageId)query=query.eq('stage_id',stageId);
   return query;
  }),
  db.from('stages').select('id,name,position,active').order('position'),
  fetchAllRows(()=>db.from('payment_assignments').select('payer_id,recipient_id,status').in('status',['awaiting_payment','proof_submitted']).order('id')),
  fetchAllRows(()=>db.from('merge_records').select('member_a,member_b,status').in('status',['pending','completed']).order('id'))
 ]);
 const preview=buildMergePreview({members,stages:stages.data||[],assignments,mergeRecords});
 res.json(preview);
}));

// Support queue: administrators may investigate and update ticket workflow, but cannot alter payments.
router.get('/support',asyncRoute(async(req,res)=>{
 const status=String(req.query.status||'').trim();
 if(status&&!['new','in_progress','resolved','closed'].includes(status))return res.status(400).json({error:'Invalid support status filter.'});
 const rows=await fetchAllRows(()=>{let query=db.from('support_requests').select('id,member_id,subject,message,status,created_at').order('created_at',{ascending:false}).order('id');if(status)query=query.eq('status',status);return query;});
 const ids=[...new Set(rows.map(x=>x.member_id))];
 const {data:profiles,error:profileError}=ids.length?await db.from('profiles').select('id,full_name').in('id',ids):{data:[],error:null};
 if(profileError)throw profileError;
 const byId=new Map((profiles||[]).map(x=>[x.id,x]));
 res.json(rows.map(x=>({...x,memberName:byId.get(x.member_id)?.full_name||'Member'})));
}));
router.patch('/support/:id',asyncRoute(async(req,res)=>{
 const v=z.object({status:z.enum(['new','in_progress','resolved','closed'])}).safeParse(req.body||{});
 if(!v.success)return res.status(400).json({error:'Choose a valid support ticket status.'});
 const {data:before,error:readError}=await db.from('support_requests').select('*').eq('id',req.params.id).maybeSingle();
 if(readError)throw readError;
 if(!before)return res.status(404).json({error:'Support request not found.'});
 const {data,error}=await db.from('support_requests').update({status:v.data.status}).eq('id',req.params.id).select().single();
 if(error)throw error;
 await audit(req,'support_request_status_changed','support_request',data.id,before,data);
 res.json(data);
}));

// Operational counts are derived from database rows; these are not financial statements.
router.get('/reports',asyncRoute(async(req,res)=>{
 const [members,assignments,disputes,support]=await Promise.all([
  fetchAllRows(()=>db.from('profiles').select('id,status,role,created_at').eq('role','member').order('id')),
  fetchAllRows(()=>db.from('payment_assignments').select('id,amount,status,assigned_at,created_at').order('id')),
  fetchAllRows(()=>db.from('disputes').select('id,status,created_at').order('id')),
  fetchAllRows(()=>db.from('support_requests').select('id,status,created_at').order('id'))
 ]);
 const countBy=(rows,key)=>Object.fromEntries([...new Set(rows.map(x=>x[key]||'unknown'))].map(k=>[k,rows.filter(x=>(x[key]||'unknown')===k).length]));
 res.json({generatedAt:new Date().toISOString(),disclaimer:'Operational counts only; not financial statements, audited records, or promises of returns.',members:{total:members.length,byStatus:countBy(members,'status')},assignments:{total:assignments.length,byStatus:countBy(assignments,'status'),trackedAmount:assignments.reduce((n,x)=>n+Number(x.amount||0),0)},disputes:{total:disputes.length,byStatus:countBy(disputes,'status')},support:{total:support.length,byStatus:countBy(support,'status')}});
}));
router.get('/reports/export.csv',asyncRoute(async(req,res)=>{
 const [members,assignments,disputes]=await Promise.all([
  fetchAllRows(()=>db.from('profiles').select('id,full_name,role,status,stage_id,created_at').eq('role','member').order('created_at',{ascending:false}).order('id')),
  fetchAllRows(()=>db.from('payment_assignments').select('id,payer_id,recipient_id,amount,status,assigned_at,payment_deadline,recipient_decided_at').order('created_at',{ascending:false}).order('id')),
  fetchAllRows(()=>db.from('disputes').select('id,assignment_id,raised_by,reason,status,created_at').order('created_at',{ascending:false}).order('id'))
 ]);
 const esc=v=>{let value=String(v??'');if(/^[\s]*[=+\-@\t\r]/.test(value))value="'"+value;return '"'+value.replace(/"/g,'""')+'"';};
 const lines=[['record_type','id','related_id','name_or_actor','amount','status','created_at','details'].map(esc).join(',')];
 for(const x of members)lines.push(['member',x.id,'',x.full_name,'',x.status,x.created_at,`role=${x.role};stage=${x.stage_id||''}`].map(esc).join(','));
 for(const x of assignments)lines.push(['assignment',x.id,`${x.payer_id} -> ${x.recipient_id}`,'',x.amount,x.status,x.assigned_at,`deadline=${x.payment_deadline||''};recipient_decided_at=${x.recipient_decided_at||''}`].map(esc).join(','));
 for(const x of disputes)lines.push(['dispute',x.id,x.assignment_id,x.raised_by,'',x.status,x.created_at,x.reason].map(esc).join(','));
 res.setHeader('Content-Type','text/csv; charset=utf-8');
 res.setHeader('Content-Disposition',`attachment; filename="trust-circle-operational-report-${new Date().toISOString().slice(0,10)}.csv"`);
 res.send('\uFEFF'+lines.join('\r\n'));
}));

router.get('/audit',allowRoles('superadmin'),asyncRoute(async(req,res)=>{const rows=await fetchAllRows(()=>db.from('audit_logs').select('*').order('created_at',{ascending:false}).order('id'));res.json(rows);}));
module.exports=router;
