const { db } = require('../config/supabase');
async function audit(req, action, entityType, entityId, before = null, after = null) {
  const { error } = await db.from('audit_logs').insert({ actor_id: req.user?.id || null, actor_role: req.profile?.role || 'system', action, entity_type: entityType, entity_id: entityId || null, before_data: before, after_data: after, request_id: req.id || null });
  if (error) throw error;
}
module.exports = { audit };
