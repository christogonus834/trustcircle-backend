const { db } = require('../config/supabase');
let running = false;
let schedulerTimer = null;
async function runLifecycleSweep() {
  if (running || !db) return;
  running = true;
  try {
    const [expired, reactivated] = await Promise.all([
      db.rpc('tc_expire_payment_assignments'),
      db.rpc('tc_reactivate_expired_members')
    ]);
    if (expired.error) throw expired.error;
    if (reactivated.error) throw reactivated.error;
    if (Number(expired.data) || Number(reactivated.data)) {
      console.log(JSON.stringify({event:'lifecycle_sweep',expired:Number(expired.data)||0,reactivated:Number(reactivated.data)||0}));
    }
  } finally { running = false; }
}
function startLifecycleScheduler() {
  // Server clock is authoritative. Sweep immediately, then once per minute.
  runLifecycleSweep().catch(err=>console.error('Lifecycle sweep failed:',err.message));
  if (schedulerTimer) return;
  schedulerTimer=setInterval(()=>runLifecycleSweep().catch(err=>console.error('Lifecycle sweep failed:',err.message)),60_000);
  schedulerTimer.unref?.();
}
function stopLifecycleScheduler() { if (schedulerTimer) clearInterval(schedulerTimer); schedulerTimer=null; }
module.exports={runLifecycleSweep,startLifecycleScheduler,stopLifecycleScheduler};
