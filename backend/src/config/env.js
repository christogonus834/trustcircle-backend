const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
function validateEnv() {
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  let supabaseUrl;
  try { supabaseUrl = new URL(process.env.SUPABASE_URL); } catch { throw new Error('SUPABASE_URL must be a valid HTTPS URL.'); }
  if (supabaseUrl.protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS.');
  const origins = (process.env.FRONTEND_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean);
  if (process.env.API_PUBLIC_ORIGIN) {
    let apiOrigin;
    try { apiOrigin = new URL(process.env.API_PUBLIC_ORIGIN); } catch { throw new Error('API_PUBLIC_ORIGIN must be a valid origin URL.'); }
    if (apiOrigin.origin !== process.env.API_PUBLIC_ORIGIN || apiOrigin.username || apiOrigin.password || (process.env.NODE_ENV === 'production' && apiOrigin.protocol !== 'https:')) {
      throw new Error('API_PUBLIC_ORIGIN must be a bare HTTPS origin in production.');
    }
  }
  if (process.env.NODE_ENV === 'production' && origins.length === 0) {
    throw new Error('FRONTEND_ORIGINS must contain at least one trusted origin in production.');
  }
  for (const origin of origins) {
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error('Every FRONTEND_ORIGINS entry must be a valid origin URL.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin || parsed.username || parsed.password) {
      throw new Error('FRONTEND_ORIGINS entries must be bare HTTP(S) origins without paths or credentials.');
    }
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
      throw new Error('Production FRONTEND_ORIGINS entries must use HTTPS.');
    }
  }
  const brevoEnabled = Boolean(process.env.BREVO_API_KEY || process.env.BREVO_SENDER_EMAIL);
  if (brevoEnabled && (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL)) {
    throw new Error('BREVO_API_KEY and BREVO_SENDER_EMAIL must be configured together.');
  }
  if (process.env.NODE_ENV === 'production' && brevoEnabled && (!process.env.BREVO_WEBHOOK_TOKEN || process.env.BREVO_WEBHOOK_TOKEN.length < 32)) {
    throw new Error('Production Brevo delivery tracking requires a BREVO_WEBHOOK_TOKEN of at least 32 characters.');
  }
  if (process.env.TRUST_PROXY && (!Number.isInteger(Number(process.env.TRUST_PROXY)) || Number(process.env.TRUST_PROXY) < 0)) {
    throw new Error('TRUST_PROXY must be a non-negative integer hop count.');
  }
}
module.exports = { validateEnv };
