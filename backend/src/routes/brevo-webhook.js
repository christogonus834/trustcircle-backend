const router = require('express').Router();
const crypto = require('node:crypto');
const { db } = require('../config/supabase');
const { asyncRoute } = require('../utils/http');

const EVENT_MAP = new Map([
  ['delivered', 'delivered'], ['deferred', 'deferred'],
  ['softbounce', 'soft_bounce'], ['hardbounce', 'hard_bounce'],
  ['blocked', 'blocked'], ['spam', 'spam'], ['invalid', 'invalid']
]);
const safeEqual = (a, b) => {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

router.post('/brevo', asyncRoute(async (req, res) => {
  const expected = process.env.BREVO_WEBHOOK_TOKEN;
  if (!expected) return res.status(503).json({ error: 'Email delivery webhook is not configured.' });
  const supplied = req.get('x-trust-circle-webhook-token') || '';
  if (!safeEqual(supplied, expected)) return res.status(401).json({ error: 'Webhook authentication failed.' });
  if (!db) return res.status(503).json({ error: 'Email delivery storage is unavailable.' });

  const body = req.body || {};
  const rawEvent = String(body.event || '').toLowerCase().replace(/[^a-z]/g, '');
  const eventType = EVENT_MAP.get(rawEvent);
  if (!eventType) return res.status(200).json({ ok: true, ignored: true });
  const messageId = String(body['message-id'] || body.messageId || '').trim().slice(0, 500);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
  if (!messageId || !email || !email.includes('@')) {
    return res.status(400).json({ error: 'Webhook event is missing its message ID or recipient email.' });
  }
  const occurredAt = body.date ? new Date(body.date) : (body.ts ? new Date(Number(body.ts) * 1000) : null);
  const validDate = occurredAt && Number.isFinite(occurredAt.getTime()) ? occurredAt.toISOString() : null;
  const eventKey = crypto.createHash('sha256')
    .update([rawEvent, messageId, email, validDate || ''].join('|'))
    .digest('hex');

  const { error: insertError } = await db.from('email_delivery_events').insert({
    event_key: eventKey,
    provider_message_id: messageId,
    recipient_email: email,
    event_type: eventType,
    occurred_at: validDate
  });
  if (insertError) {
    if (insertError.code === '23505') return res.json({ ok: true, duplicate: true });
    throw insertError;
  }

  const deliveryTime = validDate || new Date().toISOString();
  const { data: updated, error: updateError } = await db.from('email_outbox')
    .update({ delivery_status: eventType, delivery_updated_at: deliveryTime })
    .eq('provider_message_id', messageId)
    .eq('recipient_email', email)
    .or(`delivery_updated_at.is.null,delivery_updated_at.lt.${deliveryTime}`)
    .select('id');
  if (updateError) throw updateError;
  res.json({ ok: true, matched: (updated || []).length });
}));

module.exports = router;
