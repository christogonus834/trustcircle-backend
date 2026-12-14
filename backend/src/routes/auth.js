const router = require('express').Router();
const { z } = require('zod');
const { createClient } = require('@supabase/supabase-js');
const { authClient, db } = require('../config/supabase');
const { asyncRoute } = require('../utils/http');
const { authenticate } = require('../middleware/auth');
const { rateLimit } = require('express-rate-limit');

// Public registration is not capped at five attempts per hour. Recovery and
// refresh endpoints retain their own rate limits; login has a separate app-level limiter.
const recoveryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const refreshLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

const emailSchema = z.string().trim().email().max(254).transform(v => v.toLowerCase());

router.post('/register', asyncRoute(async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100),
    email: emailSchema,
    password: z.string().min(10).max(128),
    phone: z.string().trim().min(7).max(20).optional().or(z.literal('')),
    referralCode: z.string().trim().max(32).optional().or(z.literal(''))
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid name, email, password (at least 10 characters), and optional phone/referral code.' });
  const v = parsed.data;
  const requestId = req.id || 'registration-request';

  // Validate optional unique phone/referral fields before Supabase Auth invokes
  // the database trigger. Supabase otherwise masks trigger exceptions as a
  // generic "Database error saving new user" response.
  if (!db) {
    console.error({ requestId, event: 'registration_config_error', reason: 'database_client_unavailable' });
    return res.status(503).json({ error: 'Registration is temporarily unavailable. Please try again shortly.', requestId });
  }
  const checks = await Promise.all([
    v.phone ? db.from('profiles').select('id').eq('phone', v.phone).limit(1) : Promise.resolve({ data: [], error: null }),
    v.referralCode ? db.from('profiles').select('id').eq('referral_code', v.referralCode.toUpperCase()).eq('status', 'active').eq('role', 'member').limit(1) : Promise.resolve({ data: [{}], error: null })
  ]);
  const [phoneCheck, referralCheck] = checks;
  if (phoneCheck.error || referralCheck.error) {
    console.error({ requestId, event: 'registration_preflight_error', phoneCode: phoneCheck.error?.code || null, referralCode: referralCheck.error?.code || null });
    return res.status(503).json({ error: 'We could not verify your registration details right now. Please try again shortly.', requestId });
  }
  if (v.phone && phoneCheck.data?.length) {
    return res.status(409).json({ error: 'This phone number is already linked to an account. Use another number or contact support.', requestId });
  }
  if (v.referralCode && !referralCheck.data?.length) {
    return res.status(400).json({ error: 'The referral code is invalid or unavailable. Check it with the person who referred you, or leave it blank.', requestId });
  }

  // Use a request-scoped Auth client: concurrent requests never share auth/session state.
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    console.error({ requestId, event: 'registration_config_error', reason: 'supabase_auth_config_missing' });
    return res.status(503).json({ error: 'Registration is temporarily unavailable. Please try again shortly.', requestId });
  }
  const signupClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  let data, error;
  try {
    ({ data, error } = await signupClient.auth.signUp({
      email: v.email,
      password: v.password,
      options: {
        data: { full_name: v.name, phone: v.phone || null, referral_code: v.referralCode || null },
        emailRedirectTo: process.env.AUTH_EMAIL_REDIRECT_URL || undefined
      }
    }));
  } catch (providerError) {
    const status = Number(providerError?.status || providerError?.statusCode) || 500;
    // Log provider diagnostics only; never log email, password, tokens or request body.
    console.error({ requestId, event: 'registration_provider_exception', status, code: providerError?.code || null, message: String(providerError?.message || 'unknown').slice(0, 300) });
    if (status === 429) {
      res.setHeader('Retry-After', String(Number(providerError?.retryAfter) || 60));
      return res.status(429).json({ error: 'Registration service is temporarily busy. Please try again shortly.', requestId });
    }
    return res.status(502).json({ error: 'We could not reach the registration service. Please try again shortly.', requestId });
  }

  if (error) {
    const status = Number(error.status || error.statusCode) || 400;
    console.error({ requestId, event: 'registration_provider_error', status, code: error.code || null, message: String(error.message || 'unknown').slice(0, 300) });
    if (status === 429) {
      res.setHeader('Retry-After', String(Number(error.retryAfter) || 60));
      return res.status(429).json({ error: 'Registration service is temporarily busy. Please try again shortly.', requestId });
    }
    const message = /already registered|already exists|user already registered/i.test(error.message)
      ? 'An account with this email already exists.'
      : /referral code/i.test(error.message)
        ? 'The referral code is invalid or unavailable.'
        : /phone/i.test(error.message)
          ? 'Please check the phone number and try again.'
          : /stage|member_stages|profiles|trigger|database/i.test(error.message)
            ? 'Your account could not be created because of a database setup issue. Please contact support.'
            : 'Registration could not be completed. Check your details and try again.';
    return res.status(status >= 400 && status < 500 ? status : 400).json({ error: message, requestId });
  }

  // With Confirm Email disabled, Supabase returns a session for immediate login.
  // Profile lookup is best-effort because the auth trigger is responsible for creation.
  let profile = null;
  if (data?.user && db) {
    const profileResult = await db.from('profiles')
      .select('id,full_name,role,status,referral_code')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profileResult.error) {
      console.error({ requestId, event: 'registration_profile_lookup_error', code: profileResult.error.code || null, message: String(profileResult.error.message || 'unknown').slice(0, 300) });
    } else {
      profile = profileResult.data;
    }
  }

  res.status(201).json({
    ok: true,
    requiresEmailConfirmation: !data?.session,
    message: data?.session ? 'Your Trust Circle account has been created.' : 'Registration received. Check your email to confirm your account.',
    ...(data?.session ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at } : {}),
    ...(profile ? { user: { id: profile.id, name: profile.full_name, role: profile.role, status: profile.status, referralCode: profile.referral_code } } : {})
  });
}));

router.post('/login', asyncRoute(async (req,res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error:'Email and password are required.' });
  const { data, error } = await authClient.auth.signInWithPassword({ email:String(email).trim().toLowerCase(), password });
  if (error || !data.user) return res.status(401).json({ error:'Email or password is incorrect.' });
  const { data: profile, error: pErr } = await db.from('profiles').select('id,full_name,role,status').eq('id',data.user.id).single();
  if (pErr || !profile || profile.status !== 'active') {
    await authClient.auth.signOut({ scope:'local' });
    return res.status(403).json({ error:'This account is not active or does not have the selected role.' });
  }
  res.json({ ok:true, access_token:data.session.access_token, refresh_token:data.session.refresh_token, expires_at:data.session.expires_at, role:profile.role, must_change_password:data.user.app_metadata?.must_change_password===true, user:{id:profile.id,name:profile.full_name} });
}));

router.post('/refresh', refreshLimiter, asyncRoute(async (req,res) => {
  const refreshToken = String(req.body?.refresh_token || '');
  if (!refreshToken) return res.status(400).json({ error: 'Refresh token is required.' });
  const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  const { data: profile, error: profileError } = await db.from('profiles').select('role,status').eq('id', data.user.id).single();
  if (profileError || !profile || profile.status !== 'active') return res.status(403).json({ error: 'This account is not active.' });
  res.json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at, role: profile.role, must_change_password:data.user.app_metadata?.must_change_password===true });
}));

router.post('/password/forgot', recoveryLimiter, asyncRoute(async (req,res) => {
  const parsed = z.object({ email: emailSchema }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.' });
  const { error } = await authClient.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: process.env.AUTH_PASSWORD_RESET_REDIRECT_URL || process.env.AUTH_EMAIL_REDIRECT_URL || undefined
  });
  if (error) throw error;
  // Same response regardless of account existence to avoid email enumeration.
  res.json({ ok: true, message: 'If an account exists for that email, password reset instructions have been sent.' });
}));

router.post('/password/complete', recoveryLimiter, asyncRoute(async (req,res) => {
  const parsed = z.object({
    access_token: z.string().min(20).optional(),
    refresh_token: z.string().min(20).optional(),
    token_hash: z.string().min(20).max(512).optional(),
    auth_code: z.string().min(10).max(2048).optional(),
    password: z.string().min(10).max(128)
  }).refine(v => Boolean(v.token_hash || v.auth_code || (v.access_token && v.refresh_token))).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'A valid password-reset link and a password of at least 10 characters are required.' });
  // Request-scoped client prevents one recovery session from leaking into another request.
  const recoveryClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  let sessionData, sessionError;
  if (parsed.data.token_hash) {
    // Supabase email templates can redirect with token_hash; verify it as a one-time recovery OTP.
    ({ data: sessionData, error: sessionError } = await recoveryClient.auth.verifyOtp({
      token_hash: parsed.data.token_hash,
      type: 'recovery'
    }));
  } else if (parsed.data.auth_code) {
    // PKCE-enabled Supabase projects return a one-time ?code= value to the redirect URI.
    ({ data: sessionData, error: sessionError } = await recoveryClient.auth.exchangeCodeForSession(parsed.data.auth_code));
  } else {
    ({ data: sessionData, error: sessionError } = await recoveryClient.auth.setSession({
      access_token: parsed.data.access_token,
      refresh_token: parsed.data.refresh_token
    }));
  }
  if (sessionError || !sessionData?.user) return res.status(401).json({ error: 'This password-reset link is invalid or has expired. Request a new one.' });
  const { error: updateError } = await recoveryClient.auth.updateUser({ password: parsed.data.password });
  if (updateError) return res.status(400).json({ error: 'Password could not be updated. Request a new reset link and try again.' });
  res.json({ ok: true, message: 'Your password has been reset. You can now sign in with your new password.' });
}));

router.post('/password/update', authenticate, asyncRoute(async (req,res) => {
  const parsed = z.object({ password: z.string().min(10).max(128) }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Password must contain at least 10 characters.' });
  const { error } = await db.auth.admin.updateUserById(req.user.id, {
    password: parsed.data.password,
    app_metadata: { ...(req.user.app_metadata || {}), must_change_password: false }
  });
  if (error) throw error;
  res.json({ ok: true, message: 'Password updated successfully.' });
}));

router.post('/logout', authenticate, asyncRoute(async (req,res) => {
  // Revoke the current Supabase session, not every device session belonging to this user.
  const { error } = await db.auth.admin.signOut(req.accessToken, 'local');
  if (error) throw error;
  res.json({ ok:true, message:'This session has been signed out.' });
}));
router.get('/me', authenticate, (req,res) => res.json({ user:req.profile }));
module.exports = router;
