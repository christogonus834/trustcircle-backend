const router = require('express').Router();
const { z } = require('zod');
const { db, storage } = require('../config/supabase');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const proofUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, fieldSize: 2000, parts: 3 } });
const proofLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const supportLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const { asyncRoute } = require('../utils/http');
const { fetchAllRows } = require('../utils/pagination');
const { audit } = require('../services/audit');
const { enqueueUserEmail } = require('../services/email');
const profileFields = 'id,full_name,phone,role,status,stage_id,referral_code,bank_name,bank_account_name,bank_account_number,suspended_until,created_at';
router.get('/dashboard', asyncRoute(async(req,res)=>{
 const p=req.profile;
 const [assignmentResult,stageResult,notificationResult,stagesResult,team] = await Promise.all([
  db.from('payment_assignments').select('id,payer_id,recipient_id,amount,status,assigned_at,payment_deadline,proof_submitted_at,created_at').or(`payer_id.eq.${p.id},recipient_id.eq.${p.id}`).order('created_at',{ascending:false}).limit(30),
  db.from('member_stages').select('stage_id,status,started_at,completed_at').eq('member_id',p.id),
  db.from('notifications').select('id,title,message,category,action,read_at,created_at').eq('user_id',p.id).order('created_at',{ascending:false}).limit(30),
  db.from('stages').select('id,name,position,package_amount,active').order('position'),
  fetchAllRows(()=>db.from('profiles').select('id,full_name,status,stage_id,created_at').eq('referred_by',p.id).order('created_at',{ascending:false}).order('id'))
 ]);
 for(const result of [assignmentResult,stageResult,notificationResult,stagesResult])if(result.error)throw result.error;
 const assignments=assignmentResult.data||[], stageRows=stageResult.data||[], notifications=notificationResult.data||[], stages=stagesResult.data||[];
 const assignment=(assignments||[]).find(x=>x.payer_id===p.id && ['awaiting_payment','proof_submitted'].includes(x.status));
 const incoming=(assignments||[]).find(x=>x.recipient_id===p.id && x.status==='proof_submitted');
 const otherIds=[...new Set((assignments||[]).map(x=>x.payer_id===p.id?x.recipient_id:x.payer_id))];
 const {data:otherProfiles,error:otherProfilesError}=otherIds.length?await db.from('profiles').select('id,full_name').in('id',otherIds):{data:[],error:null};
 if(otherProfilesError)throw otherProfilesError;
 const otherNames=new Map((otherProfiles||[]).map(x=>[x.id,x.full_name]));
 const enrichedAssignments=(assignments||[]).map(x=>({...x,payer_name:x.payer_id===p.id?p.full_name:(otherNames.get(x.payer_id)||'Member'),recipient_name:x.recipient_id===p.id?p.full_name:(otherNames.get(x.recipient_id)||'Member')}));
 res.json({member:{id:p.id,name:p.full_name,phone:p.phone,email:req.user.email,stage:p.stage_id,stage_id:p.stage_id,bank:p.bank_name,accountName:p.bank_account_name,account:p.bank_account_number,status:p.status,referralCode:p.referral_code,created_at:p.created_at},assignment:enrichedAssignments.find(x=>x.id===assignment?.id)||null,incomingAssignment:enrichedAssignments.find(x=>x.id===incoming?.id)||null,assignments:enrichedAssignments,memberStages:stageRows||[],stages:stages||[],team:team||[],notifications:(notifications||[]).map(n=>({...n,read:!!n.read_at})),memberControl:{status:p.status,suspendedUntil:p.suspended_until}});
}));

// Payment instructions expose only the assigned recipient's bank details to the payer.
router.get('/payment/:id/instructions', asyncRoute(async(req,res)=>{
 const {data:a,error}=await db.from('payment_assignments').select('id,payer_id,recipient_id,amount,status,payment_deadline').eq('id',req.params.id).eq('payer_id',req.profile.id).maybeSingle();
 if(error)throw error;
 if(!a)return res.status(404).json({error:'Payment assignment not found.'});
 const {data:recipient,error:recipientError}=await db.from('profiles').select('id,full_name,bank_name,bank_account_name,bank_account_number').eq('id',a.recipient_id).single();
 if(recipientError)throw recipientError;
 if(!recipient.bank_name||!recipient.bank_account_name||!recipient.bank_account_number)return res.status(409).json({error:'The recipient has not completed their bank details. Contact support before transferring.'});
 res.json({assignment:{id:a.id,amount:Number(a.amount),status:a.status,paymentDeadline:a.payment_deadline},recipient:{name:recipient.full_name,bank:recipient.bank_name,accountName:recipient.bank_account_name,accountNumber:recipient.bank_account_number}});
}));

// A short-lived signed URL is issued only to a participant in this assignment.
router.get('/payment/:id/proof', asyncRoute(async(req,res)=>{
 const {data:a,error}=await db.from('payment_assignments').select('id,payer_id,recipient_id').eq('id',req.params.id).maybeSingle();
 if(error)throw error;
 if(!a||![a.payer_id,a.recipient_id].includes(req.profile.id))return res.status(404).json({error:'Payment proof not found.'});
 const {data:proof,error:proofError}=await db.from('payment_proofs').select('id,storage_path,original_filename,mime_type,file_size,note,created_at').eq('assignment_id',a.id).order('created_at',{ascending:false}).limit(1).maybeSingle();
 if(proofError)throw proofError;
 if(!proof)return res.status(404).json({error:'No proof has been submitted for this assignment.'});
 const {data:signed,error:signedError}=await storage.from('trust-circle-payment-proofs').createSignedUrl(proof.storage_path,120);
 if(signedError)throw signedError;
 res.json({proof:{id:proof.id,filename:proof.original_filename,mimeType:proof.mime_type,fileSize:Number(proof.file_size),note:proof.note,submittedAt:proof.created_at,url:signed.signedUrl,expiresIn:120}});
}));

router.get('/payment/incoming', asyncRoute(async(req,res)=>{
 const {data,error}=await db.from('payment_assignments').select('id,payer_id,recipient_id,amount,status,assigned_at,proof_submitted_at').eq('recipient_id',req.profile.id).eq('status','proof_submitted').order('proof_submitted_at',{ascending:false}).limit(1).maybeSingle();
 if(error)throw error;
 if(!data)return res.json(null);
 const {data:payer,error:payerError}=await db.from('profiles').select('full_name').eq('id',data.payer_id).single();
 if(payerError)throw payerError;
 res.json({...data,payer_name:payer.full_name,recipient_name:req.profile.full_name});
}));
router.get('/payment/history', asyncRoute(async(req,res)=>{
 const rows=await fetchAllRows(()=>db.from('payment_assignments').select('id,payer_id,recipient_id,amount,status,assigned_at,recipient_decided_at,created_at').or(`payer_id.eq.${req.profile.id},recipient_id.eq.${req.profile.id}`).order('created_at',{ascending:false}).order('id'));
 const ids=[...new Set(rows.flatMap(x=>[x.payer_id,x.recipient_id]))];
 const {data:profiles,error}=ids.length?await db.from('profiles').select('id,full_name').in('id',ids):{data:[],error:null};
 if(error)throw error;
 const names=new Map((profiles||[]).map(x=>[x.id,x.full_name]));
 res.json(rows.map(x=>({...x,payer_name:names.get(x.payer_id)||'Member',recipient_name:names.get(x.recipient_id)||'Member'})));
}));
router.get('/notifications', asyncRoute(async(req,res)=>{const {data,error}=await db.from('notifications').select('*').eq('user_id',req.profile.id).order('created_at',{ascending:false}).limit(50);if(error)throw error;res.json(data||[]);}));
router.patch('/notifications/:id/read', asyncRoute(async(req,res)=>{const {error}=await db.from('notifications').update({read_at:new Date().toISOString()}).eq('id',req.params.id).eq('user_id',req.profile.id);if(error)throw error;res.json({ok:true});}));
router.post('/notifications/read-all', asyncRoute(async(req,res)=>{const {error}=await db.from('notifications').update({read_at:new Date().toISOString()}).eq('user_id',req.profile.id).is('read_at',null);if(error)throw error;res.json({ok:true});}));
router.patch('/profile', asyncRoute(async(req,res)=>{const schema=z.object({name:z.string().trim().min(2).max(100),phone:z.string().trim().min(7).max(20)});const v=schema.safeParse(req.body);if(!v.success)return res.status(400).json({error:'Invalid profile details.'});const before={full_name:req.profile.full_name,phone:req.profile.phone};const {data,error}=await db.from('profiles').update({full_name:v.data.name,phone:v.data.phone,updated_at:new Date().toISOString()}).eq('id',req.profile.id).select(profileFields).single();if(error){if(error.code==='23505')return res.status(409).json({error:'That phone number is already associated with another account.'});throw error;}await audit(req,'member_profile_updated','profile',req.profile.id,before,{full_name:data.full_name,phone:data.phone});res.json(data);}));
router.patch('/bank-details', asyncRoute(async(req,res)=>{const schema=z.object({bank:z.string().trim().min(2).max(80),accountName:z.string().trim().min(2).max(100),account:z.string().regex(/^\d{10}$/)});const v=schema.safeParse(req.body);if(!v.success)return res.status(400).json({error:'Enter valid bank details and a 10-digit account number.'});const {data,error}=await db.from('profiles').update({bank_name:v.data.bank,bank_account_name:v.data.accountName,bank_account_number:v.data.account,updated_at:new Date().toISOString()}).eq('id',req.profile.id).select(profileFields).single();if(error)throw error;await audit(req,'member_bank_details_updated','profile',req.profile.id,null,{bank_name_updated:true,account_name_updated:true,account_number_updated:true});res.json(data);}));
router.post('/support', supportLimiter, asyncRoute(async(req,res)=>{const v=z.object({subject:z.string().trim().min(3).max(120),message:z.string().trim().min(5).max(4000)}).safeParse(req.body);if(!v.success)return res.status(400).json({error:'Please provide a subject and message.'});const {data,error}=await db.from('support_requests').insert({member_id:req.profile.id,...v.data}).select().single();if(error)throw error;res.status(201).json(data);}));

router.post('/payment/:id/proof', proofLimiter, proofUpload.single('proof'), asyncRoute(async(req,res)=>{
 if(!req.file) return res.status(400).json({error:'A payment proof file is required.'});
 const allowed=['image/jpeg','image/png','image/webp','application/pdf'];
 if(!allowed.includes(req.file.mimetype)) return res.status(400).json({error:'Only JPG, PNG, WebP or PDF proof files are accepted.'});
 const b=req.file.buffer;
 const signatures={
  'image/jpeg':b.length>=3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff,
  'image/png':b.length>=8&&b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])),
  'image/webp':b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP',
  'application/pdf':b.length>=5&&b.toString('ascii',0,5)==='%PDF-'
 };
 if(!signatures[req.file.mimetype])return res.status(400).json({error:'The uploaded file content does not match its declared file type.'});
 const assignmentId=req.params.id;
 const {data:assignment,error:assignmentError}=await db.from('payment_assignments').select('id,payer_id,status,payment_deadline').eq('id',assignmentId).eq('payer_id',req.profile.id).maybeSingle();
 if(assignmentError) throw assignmentError;
 if(!assignment) return res.status(404).json({error:'Outgoing assignment not found.'});
 if(assignment.status!=='awaiting_payment') return res.status(409).json({error:'This assignment is not awaiting proof.'});
 if(new Date(assignment.payment_deadline)<=new Date()) return res.status(409).json({error:'Payment deadline has passed.'});
 const safeName=String(req.file.originalname||'proof').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,100);
 const path=`${req.profile.id}/${assignmentId}/${require('crypto').randomUUID()}-${safeName}`;
 const {error:uploadError}=await storage.from('trust-circle-payment-proofs').upload(path,req.file.buffer,{contentType:req.file.mimetype,upsert:false});
 if(uploadError) throw uploadError;
 const {data,error}=await db.rpc('tc_submit_payment_proof',{p_assignment_id:assignmentId,p_payer_id:req.profile.id,p_storage_path:path,p_original_filename:safeName,p_mime_type:req.file.mimetype,p_file_size:req.file.size,p_note:String(req.body?.note||'').slice(0,500)});
 if(error){await storage.from('trust-circle-payment-proofs').remove([path]);if(/deadline/i.test(error.message))return res.status(409).json({error:'Payment deadline has passed.'});if(/not awaiting/i.test(error.message))return res.status(409).json({error:error.message});throw error;}
 await audit(req,'payment_proof_submitted','payment_assignment',assignmentId,null,{proofId:data.proof_id});
 try { const {data:recipient}=await db.from('payment_assignments').select('recipient_id').eq('id',assignmentId).single(); if(recipient?.recipient_id) await enqueueUserEmail(recipient.recipient_id,'proof_submitted'); } catch(emailError) { console.error('Could not queue proof notification email',emailError.message); }
 res.status(201).json(data);
}));

router.post('/payment/:id/dispute', asyncRoute(async(req,res)=>{
 const reason=String(req.body?.reason||'Recipient reports funds not received').trim().slice(0,500);
 if(reason.length<5)return res.status(400).json({error:'Please provide a brief dispute reason.'});
 const {data,error}=await db.rpc('tc_recipient_dispute_payment',{p_assignment_id:req.params.id,p_recipient_id:req.profile.id,p_reason:reason});
 if(error){if(/not found/i.test(error.message))return res.status(404).json({error:'Incoming assignment not found.'});if(/not awaiting/i.test(error.message))return res.status(409).json({error:error.message});throw error;}
 await audit(req,'recipient_disputed','payment_assignment',req.params.id,null,{reason});res.json(data);
}));
router.post('/payment/:id/approve', asyncRoute(async(req,res)=>{
 const {data,error}=await db.rpc('tc_recipient_approve_payment',{p_assignment_id:req.params.id,p_recipient_id:req.profile.id});
 if(error){if(/not found/i.test(error.message))return res.status(404).json({error:'Incoming assignment not found.'});if(/not awaiting/i.test(error.message))return res.status(409).json({error:error.message});throw error;}
 await audit(req,'recipient_confirmed_receipt','payment_assignment',req.params.id,{status:'proof_submitted'},{status:'verified'});res.json(data);
}));
module.exports=router;
