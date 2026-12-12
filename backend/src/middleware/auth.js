const { authClient, db } = require('../config/supabase');
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !authClient || !db) return res.status(401).json({ error: 'Authentication required.' });
    const { data: { user }, error } = await authClient.auth.getUser(token);
    if (error || !user) return res.status(401).json({ error: 'Session is invalid or expired.' });
    const { data: profile, error: profileError } = await db.from('profiles').select('id,full_name,phone,role,status,stage_id,referral_code,bank_name,bank_account_name,bank_account_number').eq('id', user.id).maybeSingle();
    if (profileError || !profile || profile.status !== 'active') return res.status(403).json({ error: 'Account is not active or profile is unavailable.' });
    req.user = user; req.profile = profile; req.accessToken = token;
    const isAllowedFirstLoginAction = req.method === 'POST' && /\/auth\/(password\/update|logout)$/.test(req.originalUrl || req.path || '');
    if (user.app_metadata?.must_change_password === true && !isAllowedFirstLoginAction) {
      return res.status(428).json({ error: 'You must change your temporary password before accessing Trust Circle.' });
    }
    next();
  } catch (err) { next(err); }
}
function allowRoles(...roles) { return (req, res, next) => roles.includes(req.profile?.role) ? next() : res.status(403).json({ error: 'You do not have permission to perform this action.' }); }
module.exports = { authenticate, allowRoles };
