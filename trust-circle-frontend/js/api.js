/* Trust Circle API adapter.
 * Production/staging uses Express by default. Mock data is available only with ?demo=1.
 */
(() => {
 const params=new URLSearchParams(location.search);
 const demoMode=params.get('demo')==='1';
 // Prefer an explicitly configured API URL; otherwise use the same-origin /api path.
 // This avoids silently sending production traffic to the visitor's own localhost.
 const configuredApi=String(window.TRUST_CIRCLE_API_URL||'').trim();
 const base=(configuredApi||`${location.origin}/api`).replace(/\/$/,'');
 const tokenKey='trust_circle_access_token';
 let token=sessionStorage.getItem(tokenKey)||'';
 const refreshKey='trust_circle_refresh_token';
 let refreshing=null;
 const saveSession=(r)=>{if(r.access_token){token=r.access_token;sessionStorage.setItem(tokenKey,token);}if(r.refresh_token)sessionStorage.setItem(refreshKey,r.refresh_token);if(r.role)sessionStorage.setItem('trust_circle_role',r.role);};
 const headers=(json=true)=>({...((json)?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})});
 async function request(path,{method='GET',body,form=false}={}){
  const loader=window.TrustCircleLoader;
  loader?.begin?.();
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),90000);
  try{
   const send=()=>fetch(`${base}${path}`,{method,headers:headers(!form),...(body!==undefined?{body:form?body:JSON.stringify(body)}:{}),signal:controller.signal});
   let response=await send();
   if(response.status===401 && !path.startsWith('/auth/') && sessionStorage.getItem(refreshKey)){
    if(!refreshing)refreshing=(async()=>{const rr=await fetch(`${base}/auth/refresh`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:sessionStorage.getItem(refreshKey)}),signal:controller.signal});const rp=await rr.json().catch(()=>({}));if(!rr.ok)throw new Error(rp.error||'Session expired. Please sign in again.');saveSession(rp);return rp;})().finally(()=>{refreshing=null;});
    try{await refreshing;response=await send();}catch(e){token='';sessionStorage.removeItem(tokenKey);sessionStorage.removeItem(refreshKey);sessionStorage.removeItem('trust_circle_role');throw e;}
   }
   const payload=await response.json().catch(()=>({}));
   if(!response.ok){
    const fallback=response.status===429
     ?'Too many requests for this account. Please wait briefly and try again.'
     :`Request failed (${response.status})`;
    const message=payload.error||fallback;
    throw new Error(payload.requestId?`${message} (Reference: ${payload.requestId})`:message);
   }
   return payload;
  }catch(error){
   if(error?.name==='AbortError')throw new Error('The server is taking longer than expected to respond. Please try again.');
   if(error instanceof TypeError)throw new Error('We could not connect to Trust Circle. Please check your internet connection and try again.');
   throw error;
  }finally{
   clearTimeout(timeout);
   loader?.end?.();
  }
 }
 const unsupported=(name)=>Promise.reject(new Error(`${name} is not yet connected to the production API.`));
 const prettyStatus=s=>({active:'Active',suspended:'Suspended',inactive:'Inactive',open:'Open',under_investigation:'Under investigation',resolved:'Resolved',closed:'Closed'}[String(s||'').toLowerCase()]||s);
 const mapStatus=s=>({'awaiting_payment':'Awaiting payment','proof_submitted':'Proof submitted','verified':'Verified','disputed':'Disputed','expired':'Expired','cancelled':'Cancelled'}[s]||s);
 function mapAssignment(a){if(!a)return null;return {...a,id:a.id,payer:a.payer_name||a.payer_id,recipient:a.recipient_name||a.recipient_id,name:a.recipient_name||a.recipient_id,amount:Number(a.amount),status:mapStatus(a.status),date:a.assigned_at?new Date(a.assigned_at).toLocaleString():a.created_at?new Date(a.created_at).toLocaleString():'',createdAt:a.assigned_at?Date.parse(a.assigned_at):null,deadlineAt:a.payment_deadline?Date.parse(a.payment_deadline):null};}
 function mapMemberDashboard(d){
  const m=d.member||{}, stageRows=d.memberStages||[], stageState=new Map(stageRows.map(x=>[x.stage_id,x.status]));
  const currentStage=(d.stages||[]).find(x=>x.id===(m.stage_id||m.stage));
  const stageNames=new Map((d.stages||[]).map(x=>[x.id,x.name]));
  const completedStages=stageRows.filter(x=>x.status==='completed').length;
  const totalStages=(d.stages||[]).length;
  return {
   member:{...m,name:m.name||m.full_name,stageName:currentStage?.name||'Stage not assigned',stage:currentStage?.position||null,stageId:m.stage_id||m.stage||null,currentStageAmount:Number(currentStage?.package_amount||0),completedStages,totalStages,referrals:(d.team||[]).length,code:m.referralCode||m.referral_code||''},
   assignment:mapAssignment(d.assignment),incomingAssignment:mapAssignment(d.incomingAssignment),paymentHistory:(d.assignments||[]).map(mapAssignment),memberControl:{...(d.memberControl||{}),status:prettyStatus(d.memberControl?.status)},
   notifications:(d.notifications||[]).map(n=>({...n,read:!!n.read,createdAt:n.created_at||n.createdAt})),
   stages:(d.stages||[]).map(s=>({id:s.id,name:s.name,position:s.position,amount:Number(s.package_amount),active:s.active,status:stageState.get(s.id)||'locked'})),
   team:(d.team||[]).map(x=>({name:x.full_name,stage:stageNames.get(x.stage_id)||'Stage not assigned',status:x.status})),activities:[],payments:[],members:[],disputes:[],admins:[],settings:{}
  };
 }

 function mapAdminDashboard(d){cachedAdmin=d;return {members:(d.members||[]).map(m=>({id:m.id,name:m.full_name,phone:m.phone,stage:m.stage_name||m.stage_id,status:prettyStatus(m.status),createdAt:m.created_at})),payments:(d.payments||[]).map(a=>({id:a.id,payer:a.payer_name||a.payer_id,recipient:a.recipient_name||a.recipient_id,amount:`₦${Number(a.amount).toLocaleString('en-NG')}`,status:mapStatus(a.status),date:a.assigned_at,deadlineAt:a.payment_deadline})),assignments:d.assignments||[],disputes:(d.disputes||[]).map(x=>({...x,status:prettyStatus(x.status),reason:x.reason,date:x.created_at?new Date(x.created_at).toLocaleString():'',payer:x.payer||'Member',recipient:x.recipient||'Member',amount:x.amount==null?'—':`₦${Number(x.amount).toLocaleString('en-NG')}`})),stages:(d.stages||[]).map(s=>({id:s.id,name:s.name,position:s.position,amount:Number(s.package_amount)})),settings:{paymentHours:Number(d.settings?.payment_window_hours||24),cooldownHours:Number(d.settings?.cooldown_hours||24),mergeMode:d.settings?.merge_mode||'manual'},admins:(d.admins||[]).map(a=>({...a,name:a.full_name||'Administrator',email:a.email||'',status:prettyStatus(a.status)})),audit:(d.audit||[]).map(a=>({...a,actor:a.actor_id||'System',date:a.created_at||'',action:a.action||'System event'}))};}
 let cachedAdmin=null;
 const remote={
  async register(fields){const r=await request('/auth/register',{method:'POST',body:{name:fields.name,email:fields.email,password:fields.password,phone:fields.phone||'',referralCode:fields.referralCode||new URLSearchParams(location.search).get('ref')||''}});if(r.access_token)saveSession({...r,role:'member'});return r;},
  async forgotPassword(email){return request('/auth/password/forgot',{method:'POST',body:{email}});},
  async completePasswordReset(credentials,password){return request('/auth/password/complete',{method:'POST',body:{...credentials,password}});},
  async refreshSession(refresh_token){const r=await request('/auth/refresh',{method:'POST',body:{refresh_token}});saveSession(r);return r;},
  async login(email,password){const r=await request('/auth/login',{method:'POST',body:{email,password}});saveSession(r);return {ok:true,role:r.role,user:r.user,mustChangePassword:!!r.must_change_password};},
  async logout(){try{await request('/auth/logout',{method:'POST'});}finally{token='';sessionStorage.removeItem(tokenKey);sessionStorage.removeItem(refreshKey);sessionStorage.removeItem('trust_circle_role');}return {ok:true};},
  async dashboard(){const role=sessionStorage.getItem('trust_circle_role');if(role==='admin'||role==='superadmin'){const raw=await request('/admin/dashboard');cachedAdmin=raw;return mapAdminDashboard(raw);}const d=await request('/member/dashboard');return mapMemberDashboard(d);},
  async role(){const r=await request('/auth/me');return r.user.role;},
  async updateProfile(fields){return request('/member/profile',{method:'PATCH',body:fields});},
  async updatePassword(password){return request('/auth/password/update',{method:'POST',body:{password}});},
  async updateBankDetails(fields){return request('/member/bank-details',{method:'PATCH',body:fields});},
  async submitSupport(fields){return request('/member/support',{method:'POST',body:fields});},
  async incomingPayment(){return mapAssignment(await request('/member/payment/incoming'));},
  async paymentInstructions(id){return request(`/member/payment/${encodeURIComponent(id)}/instructions`);},
  async paymentProof(id){return request(`/member/payment/${encodeURIComponent(id)}/proof`);},
  async adminPaymentProof(id){return request(`/admin/assignments/${encodeURIComponent(id)}/proof`);},
  async paymentHistory(){return (await request('/member/payment/history')).map(mapAssignment);},
  async memberControl(){const d=await request('/member/dashboard');return {...(d.memberControl||{}),status:prettyStatus(d.memberControl?.status)};},
  async notifications(){return (await request('/member/notifications')).map(n=>({...n,read:!!(n.read_at||n.read)}));},
  async markNotificationRead(id){return request(`/member/notifications/${encodeURIComponent(id)}/read`,{method:'PATCH'});},
  async markAllNotificationsRead(){return request('/member/notifications/read-all',{method:'POST'});},
  async approveProof(){const a=await this.incomingPayment();if(!a?.id)return {ok:false,message:'No payment is awaiting your confirmation.'};return request(`/member/payment/${a.id}/approve`,{method:'POST',body:{}});},
  async dispute(){const a=await this.incomingPayment();if(!a?.id)return {ok:false,message:'No payment is awaiting your review.'};return request(`/member/payment/${a.id}/dispute`,{method:'POST',body:{}});},
  async adminData(){return mapAdminDashboard(await request('/admin/dashboard'));},
  async mergePreview(stageId=''){return request(`/admin/merge/preview${stageId?`?stageId=${encodeURIComponent(stageId)}`:''}`);},
  async supportQueue(status=''){return request(`/admin/support${status?`?status=${encodeURIComponent(status)}`:''}`);},
  async updateSupportStatus(id,status){return request(`/admin/support/${encodeURIComponent(id)}`,{method:'PATCH',body:{status}});},
  async operationalReports(){return request('/admin/reports');},
  async downloadOperationalReport(){const response=await fetch(`${base}/admin/reports/export.csv`,{headers:headers(false)});if(!response.ok){const payload=await response.json().catch(()=>({}));throw new Error(payload.error||'Report export failed.')}const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`trust-circle-operational-report-${new Date().toISOString().slice(0,10)}.csv`;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);return {ok:true};},
  async updateMemberStatus(id,status){return request(`/admin/members/${id}/status`,{method:'PATCH',body:{status:status.toLowerCase()}});},
  async updateDisputeStatus(id,status){return request(`/admin/disputes/${id}`,{method:'PATCH',body:{status:status.toLowerCase().replaceAll(' ','_')}});},
  async updateStage(id,amount){if(!cachedAdmin)await this.adminData();const stage=(cachedAdmin?.stages||[]).find(x=>x.id===id)||cachedAdmin?.stages?.[Number(id)];if(!stage)throw new Error('Stage could not be identified.');return request(`/admin/stages/${stage.id}`,{method:'PATCH',body:{packageAmount:Number(amount)}});},
  async updateSetting(key,value){const keyMap={paymentHours:'payment_window_hours',cooldownHours:'cooldown_hours',mergeMode:'merge_mode'};return request(`/admin/settings/${keyMap[key]||key}`,{method:'PATCH',body:{value}});},
  async createManualAssignment(payerName,recipientName,amount){if(!cachedAdmin)await this.adminData();const members=cachedAdmin?.members||[];const payer=members.find(m=>m.full_name?.toLowerCase()===String(payerName).toLowerCase()||m.id===payerName);const recipient=members.find(m=>m.full_name?.toLowerCase()===String(recipientName).toLowerCase()||m.id===recipientName);if(!payer||!recipient)throw new Error('Could not find both members. Enter their exact names as shown in the member directory.');const stage=(cachedAdmin?.stages||[]).find(x=>x.id===payer.stage_id);if(!stage)throw new Error('The payer has no configured current stage. Resolve the member stage before assigning a payment.');const assignmentAmount=amount==null||String(amount).trim()===''?Number(stage.package_amount):Number(amount);return request('/admin/assignments',{method:'POST',body:{payerId:payer.id,recipientId:recipient.id,amount:assignmentAmount,stageId:stage.id}});},
  copyReferral(){return request('/auth/me').then(r=>`${location.origin}/?ref=${r.user.referral_code||''}`);},
  async submitProof(file,note=''){const dashboard=await request('/member/dashboard');const a=dashboard.assignment;if(!a?.id)throw new Error('There is no active payment assignment.');const form=new FormData();form.append('proof',file,file.name);form.append('note',note);return request(`/member/payment/${a.id}/proof`,{method:'POST',body:form,form:true});},
  simulateTimeAdvance(){return unsupported('Demo time simulation');},
  async createAdmin(name,email){return request('/admin/admins',{method:'POST',body:{name,email}});},
  createMember(){return unsupported('Direct member creation. Use the public registration invitation flow.');},
  updatePaymentStatus(){return unsupported('Direct payment status editing is intentionally disabled; only the recipient can approve receipt.');},
  async updateAdminStatus(id,status){return request(`/admin/admins/${id}/status`,{method:'PATCH',body:{status:status.toLowerCase()}});}
 };
 window.API=demoMode?window.MockAPI:remote;
 window.TRUST_CIRCLE_MODE=demoMode?'demo':'api';
})();
