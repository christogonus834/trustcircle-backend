/* DEMO ONLY: all records/actions below are fictitious and stored in browser memory. */
window.MockAPI = (() => {
 const db = {
  member:{name:"Celestine Chinedu",phone:"+234 701 984 6534",email:"celestine@trustcircle.demo",code:"TC8K2M",stage:2,stageName:"Bronze Circle",gift:5000,received:2,total:5,referrals:2,bank:"PalmPay",account:"8130471188",accountName:"Celestine Chinedu"},
  activities:[
   {title:"Gift received from +234 810 118 6021",amount:"₦5,000",meta:"Starter Circle · Confirmed"},
   {title:"Gift sent to +234 805 203 4490",amount:"₦5,000",meta:"Bronze Circle · Confirmed"},
   {title:"Gift received from +234 905 555 2014",amount:"₦5,000",meta:"Starter Circle · Confirmed"}
  ],
  team:[{phone:"+234 814 188 0552",stage:"Starter Circle",status:"Joined stage"},{phone:"+234 703 302 4252",stage:"Starter Circle",status:"Joined stage"}],
  assignment:{id:"ASN-2001",payer:"Celestine Chinedu",name:"Amina Yusuf",phone:"+234 803 456 7821",bank:"Opay",account:"8034567821",accountName:"Amina Yusuf",amount:5000,createdAt:Date.now(),deadlineAt:Date.now()+24*60*60*1000,status:"Awaiting payment",note:"",proofName:""},
  incomingAssignment:{id:"ASN-1998",payer:"David Okafor",recipient:"Celestine Chinedu",amount:5000,status:"Proof submitted",createdAt:Date.now()-3600000,submittedAt:Date.now()-1800000,proofName:"transfer-receipt-demo.png",date:"Today, 10:42 AM"},
  paymentHistory:[],
  notifications:[
   {id:'NTF-1001',title:'Payment proof submitted',message:'David Okafor submitted proof for ₦5,000. Review the payment and confirm only after checking your bank balance.',type:'payment',action:'review',createdAt:Date.now()-1800000,read:false},
   {id:'NTF-1002',title:'Stage progress update',message:'Your Bronze Circle progress is now 2 of 5 gifts received.',type:'progress',action:'board',createdAt:Date.now()-7200000,read:false}
  ],
  memberControl:{status:"Active",suspendedUntil:null,expiredAssignmentId:null},
  payments:[
   {payer:"David Okafor",recipient:"Amina Yusuf",amount:"₦5,000",status:"Proof submitted",date:"Today, 10:42 AM"},
   {payer:"Ngozi Eze",recipient:"Chika Bello",amount:"₦10,000",status:"Awaiting payment",date:"Today, 9:18 AM"},
   {payer:"Samuel James",recipient:"Grace Obi",amount:"₦5,000",status:"Verified",date:"Yesterday"}
  ],
  admins:[{name:"Adaeze Nwosu",email:"admin@trustcircle.demo",role:"Admin",status:"Active"},{name:"Michael Obi",email:"superadmin@trustcircle.demo",role:"Super Admin",status:"Active"}],
  disputes:[{id:"DSP-1042",payer:"Ngozi Eze",recipient:"Chika Bello",amount:"₦10,000",reason:"Recipient reports funds not received",status:"Open",date:"Today, 11:05 AM"},{id:"DSP-1038",payer:"Samuel James",recipient:"Grace Obi",amount:"₦5,000",reason:"Transfer delay reported",status:"Under investigation",date:"Yesterday"}],
  audit:[{actor:"Super Admin",action:"Updated demo stage configuration",date:"Today, 9:30 AM"},{actor:"Admin",action:"Suspended demo member",date:"Yesterday, 4:12 PM"}],
  stages:[{name:"Basic",amount:3000,illustrative:15000},{name:"Bronze",amount:5000,illustrative:25000},{name:"Silver",amount:10000,illustrative:50000},{name:"Gold",amount:20000,illustrative:100000},{name:"Diamond",amount:30000,illustrative:150000},{name:"Legend",amount:50000,illustrative:250000}],
  settings:{mergeMode:"Manual",paymentHours:24,cooldownHours:24},
  members:[
   {name:"Celestine Chinedu",phone:"+234 701 984 6534",stage:"Bronze Circle",status:"Active"},
   {name:"Amina Yusuf",phone:"+234 803 456 7821",stage:"Starter Circle",status:"Active"},
   {name:"David Okafor",phone:"+234 806 222 1098",stage:"Bronze Circle",status:"Awaiting proof"},
   {name:"Ngozi Eze",phone:"+234 905 444 7712",stage:"Starter Circle",status:"Active"}
  ]
 };
 let role="member",timeOffset=0;
 const demoNow=()=>Date.now()+timeOffset;
 function notify(title,message,type='info',action='notifications'){
  db.notifications.unshift({id:'NTF-'+Date.now()+'-'+Math.floor(Math.random()*1000),title,message,type,action,createdAt:demoNow(),read:false});
 }
 function formatRemaining(ms){const sec=Math.floor(ms/1000);return `${String(Math.floor(sec/3600)).padStart(2,"0")}:${String(Math.floor(sec%3600/60)).padStart(2,"0")}:${String(sec%60).padStart(2,"0")}`}
 function refreshLifecycle(){
  const now=demoNow(),a=db.assignment,c=db.memberControl;
  if(a.status==="Awaiting payment"&&now>=a.deadlineAt){a.status="Expired";c.status="Suspended";c.suspendedUntil=now+Number(db.settings.cooldownHours||24)*3600000;c.expiredAssignmentId=a.id;if(db.members[0])db.members[0].status="Suspended";db.audit.unshift({actor:"System",action:`Assignment ${a.id} expired; payer suspended for cooldown`,date:new Date(now).toLocaleString()});notify("Payment deadline missed","Your assignment expired. Your account is temporarily suspended for the configured cooldown.","warning","payment");db.paymentHistory.unshift({id:a.id,payer:a.payer,recipient:a.name,amount:a.amount,status:"Expired",date:new Date(now).toLocaleString()});}
  if(c.status==="Suspended"&&c.suspendedUntil&&now>=c.suspendedUntil){c.status="Active";c.suspendedUntil=null;if(db.members[0])db.members[0].status="Active";db.audit.unshift({actor:"System",action:"Payer reactivated after expiry cooldown",date:new Date(now).toLocaleString()});notify("Account reactivated","Your cooldown has ended. Your account is active again and eligible for a future assignment.","success","payment");}
  a.deadline=a.status==="Awaiting payment"?formatRemaining(Math.max(0,a.deadlineAt-now)):"—";
 }
 return {
  async login(email,password,selectedRole){
   const requestedRole=(selectedRole||"member").toLowerCase();
   const allowedRoles=["member","admin","superadmin"];
   if(!allowedRoles.includes(requestedRole)) return {ok:false,message:"Please select a valid dashboard role."};
   const normalizedEmail=String(email||"").trim().toLowerCase();
   if(String(password||"")!=="demo123") return {ok:false,message:"For this demo, use the password demo123."};
   const acceptedEmails={
    member:["member@trustcircle.demo","celestine@trustcircle.demo"],
    admin:["admin@trustcircle.demo"],
    superadmin:["superadmin@trustcircle.demo"]
   };
   if(!acceptedEmails[requestedRole].includes(normalizedEmail)) {
    return {ok:false,message:requestedRole==="member"?"For the Member demo, use member@trustcircle.demo or celestine@trustcircle.demo.":`Use ${acceptedEmails[requestedRole][0]} for the selected demo role.`};
   }
   role=requestedRole;
   return {ok:true,role,user:db.member};
  },
  async logout(){role="member";return true},
  async getDashboard(){refreshLifecycle();return JSON.parse(JSON.stringify(db))},
  async updateProfile(fields){Object.assign(db.member,{name:fields.name,phone:fields.phone,email:fields.email});return true},
  async updateBankDetails(fields){Object.assign(db.member,{bank:fields.bank,accountName:fields.accountName,account:fields.account});return true},
  async submitSupport(fields){db.supportRequests=db.supportRequests||[];db.supportRequests.unshift({...fields,status:"New",createdAt:new Date().toLocaleString()});return true},
  async getRole(){return role},
  async submitProof(proofName="receipt-demo.png",note=""){
   refreshLifecycle(); if(db.memberControl.status!=="Active")return {ok:false,message:"Your account is temporarily suspended. You cannot submit proof or receive a new assignment during the cooldown."};
   if(db.assignment.status!=="Awaiting payment")return {ok:false,message:"This assignment is no longer awaiting payment."};
   db.assignment.status="Proof submitted";db.assignment.proofName=proofName;db.assignment.note=note;db.assignment.submittedAt=Date.now();
   db.paymentHistory.unshift({id:db.assignment.id,payer:db.assignment.payer,recipient:db.assignment.name,amount:db.assignment.amount,status:"Proof submitted",date:new Date().toLocaleString()});
   db.audit.unshift({actor:"Payer",action:`Payment proof submitted for ${db.assignment.id}`,date:"Just now"});notify("Payment proof submitted","Your transfer proof has been recorded. The recipient must independently confirm that the funds arrived.","payment","payment");return {ok:true};
  },
  async approveProof(){
   const incoming=db.incomingAssignment;
   if(incoming.recipient!==db.member.name)return {ok:false,message:"Only the named recipient can confirm this payment."};
   if(incoming.status!=="Proof submitted")return {ok:false,message:"This payment is not awaiting recipient confirmation."};
   incoming.status="Verified";incoming.verifiedAt=Date.now();db.member.received=Math.min(db.member.total,db.member.received+1);
   db.activities.unshift({title:`Gift received from ${incoming.payer}`,amount:`₦${Number(incoming.amount).toLocaleString("en-NG")}`,meta:"Bronze Circle · Recipient confirmed"});
   db.paymentHistory.unshift({id:incoming.id,payer:incoming.payer,recipient:incoming.recipient,amount:incoming.amount,status:"Verified by recipient",date:new Date().toLocaleString()});
   db.audit.unshift({actor:"Recipient member",action:`Recipient confirmed receipt for ${incoming.id}`,date:"Just now"});notify("Gift receipt confirmed",`You confirmed receipt of ₦${Number(incoming.amount).toLocaleString("en-NG")}. Your stage progress has been updated.`,"success","history");return {ok:true};
  },
  async dispute(){const incoming=db.incomingAssignment;if(incoming.recipient!==db.member.name)return {ok:false,message:"Only the recipient can dispute this payment."};if(incoming.status!=="Proof submitted")return {ok:false,message:"This payment is not awaiting review."};incoming.status="Disputed";db.disputes.unshift({id:"DSP-"+Date.now().toString().slice(-6),payer:incoming.payer,recipient:incoming.recipient,amount:`₦${Number(incoming.amount).toLocaleString("en-NG")}`,reason:"Recipient reports funds not received",status:"Open",date:new Date().toLocaleString()});db.audit.unshift({actor:"Recipient member",action:`Recipient disputed payment ${incoming.id}`,date:"Just now"});notify("Payment disputed","Your report was added to the Admin investigation queue. Admins can investigate but cannot approve payment for you.","warning","history");return {ok:true};},
  async getIncomingPayment(){return JSON.parse(JSON.stringify(db.incomingAssignment))},
  async getPaymentHistory(){refreshLifecycle();return JSON.parse(JSON.stringify(db.paymentHistory))},
  async getMemberControl(){refreshLifecycle();return JSON.parse(JSON.stringify(db.memberControl))},
  async getNotifications(){refreshLifecycle();return JSON.parse(JSON.stringify(db.notifications))},
  async markNotificationRead(id){const n=db.notifications.find(x=>x.id===id);if(n)n.read=true;return true;},
  async markAllNotificationsRead(){db.notifications.forEach(n=>n.read=true);return true;},
  async simulateTimeAdvance(hours){timeOffset+=Number(hours)*3600000;refreshLifecycle();return true},
  async copyReferral(){return "https://trustcircle.demo/join/"+db.member.code},
  async getAdminData(){return JSON.parse(JSON.stringify(db))},
  async updateMemberStatus(i,status){db.members[i].status=status;return true},
  async updatePaymentStatus(i,status){db.payments[i].status=status;return true},
  async updateDisputeStatus(i,status){db.disputes[i].status=status;db.audit.unshift({actor:role,action:`Changed dispute ${db.disputes[i].id} to ${status}`,date:"Just now"});return true},
  async createAdmin(name,email){db.admins.unshift({name,email,role:"Admin",status:"Active"});db.audit.unshift({actor:"Super Admin",action:`Created administrator ${name}`,date:"Just now"});return true},
  async createDemoMember(name,phone){db.members.unshift({name,phone,stage:"Starter Circle",status:"Active"});db.audit.unshift({actor:role,action:`Added demo member ${name}`,date:"Just now"});return true},
  async createManualAssignment(payer,recipient,amount){
   refreshLifecycle(); if(db.memberControl.status!=="Active")return {ok:false,message:"Suspended members are not eligible for a new assignment."};
   const numeric=Number(amount); if(!payer||!recipient||payer.toLowerCase()===recipient.toLowerCase()||!Number.isFinite(numeric)||numeric<=0) return {ok:false,message:"Enter different payer and recipient names and a valid amount."};
   db.payments.unshift({id:"ASN-"+Date.now(),payer,recipient,amount:`₦${numeric.toLocaleString("en-NG")}`,status:"Awaiting payment",date:"Just now",deadlineAt:Date.now()+Number(db.settings.paymentHours||24)*3600000});
   db.audit.unshift({actor:role,action:`Created demo assignment ${payer} → ${recipient}`,date:"Just now"}); return {ok:true};
  },
  async updateStage(index,amount){const n=Number(amount);if(!db.stages[index]||!Number.isFinite(n)||n<=0)return false;db.stages[index].amount=n;db.audit.unshift({actor:role,action:`Updated ${db.stages[index].name} stage demo amount`,date:"Just now"});return true},
  async updateSetting(key,value){if(!(key in db.settings))return false;db.settings[key]=value;db.audit.unshift({actor:role,action:`Updated setting ${key}`,date:"Just now"});return true},
  async updateAdminStatus(index,status){if(!db.admins[index])return false;db.admins[index].status=status;db.audit.unshift({actor:"Super Admin",action:`Changed ${db.admins[index].email} status to ${status}`,date:"Just now"});return true}
 };
})();