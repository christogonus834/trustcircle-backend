const { db } = require('../config/supabase');

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const templates = {
  payment_assignment: ({name,amount,deadline}) => ({
    subject: 'Trust Circle: a payment assignment is ready',
    heading: 'Payment assignment received',
    body: `Hello ${esc(name || 'Member')}, you have a new payment assignment of ${esc(amount)}. Please sign in to Trust Circle to review the recipient's payment instructions. The payment deadline is ${esc(deadline)}.`,
    text: `Hello ${name || 'Member'}, you have a new payment assignment of ${amount}. Sign in to Trust Circle to review payment instructions. Deadline: ${deadline}.`
  }),
  proof_submitted: ({name}) => ({
    subject: 'Trust Circle: payment proof submitted',
    heading: 'A payment proof is waiting for your review',
    body: `Hello ${esc(name || 'Member')}, a payer has submitted payment proof for an assignment addressed to you. Please check your bank account independently. Confirm receipt only after the funds have arrived.`,
    text: `Hello ${name || 'Member'}, payment proof has been submitted for an assignment addressed to you. Check your bank account independently and confirm only after funds arrive.`
  }),
  password_changed: ({name}) => ({
    subject: 'Trust Circle: password changed', heading: 'Your password was changed',
    body: `Hello ${esc(name || 'Member')}, your Trust Circle password was changed. If you did not make this change, contact support immediately.`,
    text: `Hello ${name || 'Member'}, your Trust Circle password was changed. If this was not you, contact support immediately.`
  })
};

async function enqueueUserEmail(userId, templateKey, variables = {}) {
  if (!db || !userId || !templates[templateKey]) return { queued:false, reason:'not_configured' };
  const [{data:user,error:userError},{data:profile,error:profileError}] = await Promise.all([
    db.auth.admin.getUserById(userId),
    db.from('profiles').select('full_name').eq('id',userId).maybeSingle()
  ]);
  if (userError) throw userError;
  if (profileError) throw profileError;
  const email = user?.user?.email;
  if (!email) return { queued:false, reason:'no_email' };
  const content = templates[templateKey]({...variables,name:variables.name || profile?.full_name});
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0E1551"><div style="max-width:600px;margin:auto;padding:24px"><h2 style="color:#010B52">Trust Circle</h2><h3>${content.heading}</h3><p>${content.body}</p><p style="font-size:12px;color:#64748b">This is an automated account notification. Do not reply to this email.</p></div></body></html>`;
  const {error} = await db.from('email_outbox').insert({recipient_user_id:userId,recipient_email:email,template_key:templateKey,subject:content.subject,html_content:html,text_content:content.text});
  if (error) throw error;
  return {queued:true};
}

async function deliverOne(row) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method:'POST', headers:{'accept':'application/json','api-key':process.env.BREVO_API_KEY,'content-type':'application/json'},
    body:JSON.stringify({sender:{email:process.env.BREVO_SENDER_EMAIL,name:process.env.BREVO_SENDER_NAME || 'Trust Circle'},to:[{email:row.recipient_email}],subject:row.subject,htmlContent:row.html_content,textContent:row.text_content}),
    signal:AbortSignal.timeout(15000)
  });
  const payload = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(`Brevo ${response.status}: ${JSON.stringify(payload).slice(0,700)}`);
  return payload.messageId || null;
}

let running = false;
let workerTimer = null;
async function processEmailOutbox() {
  if (running || !process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL || !db) return;
  running = true;
  try {
    const {data:rows,error} = await db.rpc('tc_claim_email_outbox',{p_limit:10});
    if (error) throw error;
    for (const row of rows || []) {
      try {
        const messageId = await deliverOne(row);
        const {error:finishError} = await db.rpc('tc_finish_email_outbox',{p_id:row.id,p_success:true,p_provider_message_id:messageId,p_error:null});
        if (finishError) throw finishError;
      } catch (err) {
        console.error('Email delivery failed', {outboxId:row.id,message:err.message});
        const {error:finishError} = await db.rpc('tc_finish_email_outbox',{p_id:row.id,p_success:false,p_provider_message_id:null,p_error:err.message});
        if (finishError) console.error('Could not update email outbox state',finishError.message);
      }
    }
  } catch (err) { console.error('Email outbox worker error',err.message); }
  finally { running = false; }
}
function startEmailWorker() {
  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
    console.log('Brevo email worker is disabled until BREVO_API_KEY and BREVO_SENDER_EMAIL are configured.');
    return;
  }
  if (workerTimer) return;
  processEmailOutbox();
  workerTimer=setInterval(processEmailOutbox,15000);
  workerTimer.unref?.();
}
function stopEmailWorker() { if (workerTimer) clearInterval(workerTimer); workerTimer=null; }
module.exports = { enqueueUserEmail, startEmailWorker, stopEmailWorker, processEmailOutbox };
