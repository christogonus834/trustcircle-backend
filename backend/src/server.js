require('dotenv').config();
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { validateEnv } = require('./config/env');
const { db } = require('./config/supabase');
const { authenticate } = require('./middleware/auth');
const { startLifecycleScheduler, stopLifecycleScheduler } = require('./services/lifecycle');
const { startEmailWorker, stopEmailWorker } = require('./services/email');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Trust only the explicitly configured number of reverse-proxy hops.
  const proxyHops = Number(process.env.TRUST_PROXY || 0);
  app.set('trust proxy', proxyHops);
  const supabaseOrigin = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : null;
  const apiPublicOrigin = process.env.API_PUBLIC_ORIGIN ? new URL(process.env.API_PUBLIC_ORIGIN).origin : null;
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", ...(supabaseOrigin ? [supabaseOrigin] : []), ...(apiPublicOrigin ? [apiPublicOrigin] : [])],
        formAction: ["'self'"]
      }
    }
  }));
  app.use(compression());
  app.use((req, res, next) => {
    req.id = crypto.randomUUID();
    res.setHeader('X-Request-ID', req.id);
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const origins = (process.env.FRONTEND_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  app.use(cors({
    origin(origin, cb) {
      if (!origin || origins.includes(origin)) return cb(null, true);
      const error = new Error('Origin is not allowed by CORS.');
      error.status = 403;
      return cb(error);
    },
    credentials: false
  }));
  app.use(express.json({ limit: '1mb' }));

  // Login failures are throttled per IP + account, not per shared public IP.
  // This prevents one person on an office/mobile network from locking out others.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const ip = req.ip ? ipKeyGenerator(req.ip) : 'unknown-ip';
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
      return `${ip}:${email || 'unknown-account'}`;
    },
    message: { error: 'Too many unsuccessful sign-in attempts for this account. Please try again in 15 minutes.' }
  });
  const webhookLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
  app.use('/api/auth/login', authLimiter);
  app.get('/api/health/live', (_req, res) => res.json({ ok: true, status: 'live' }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, status: 'live', service: 'trust-circle-api', time: new Date().toISOString() }));
  app.get('/api/health/ready', async (_req, res) => {
    if (!db) return res.status(503).json({ ok: false, status: 'not_ready', reason: 'database_client_unavailable' });
    try {
      const { error } = await db.from('profiles').select('id').limit(1);
      if (error) throw error;
      return res.json({ ok: true, status: 'ready', dependencies: { database: 'reachable' } });
    } catch (error) {
      // Never return provider errors, SQL details, or credentials to health-check callers.
      return res.status(503).json({ ok: false, status: 'not_ready', dependencies: { database: 'unavailable' } });
    }
  });

  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/webhooks', webhookLimiter, require('./routes/brevo-webhook'));
  app.use('/api/member', authenticate, require('./routes/member'));
  app.use('/api/admin', authenticate, require('./routes/admin'));

  // Serve the mobile-first frontend from the same Node process when deployed together.
  const frontendDirectory = path.resolve(__dirname, '../../trust-circle-frontend');
  app.use(express.static(frontendDirectory, { index: 'index.html', maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
  app.use((req, res) => res.status(404).json({ error: 'Resource or API route not found.', requestId: req.id }));
  app.use((err, req, res, _next) => {
    if (err && err.status === 403) return res.status(403).json({ error: 'This request origin is not permitted.', requestId: req.id });
    if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Payment proof must not exceed 5 MB.', requestId: req.id });
    if (err && err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'Upload one proof file at a time.', requestId: req.id });
    if (err && err.code === 'LIMIT_FIELD_COUNT') return res.status(400).json({ error: 'Payment proof request contains too many form fields.', requestId: req.id });
    if (err && err.code === 'LIMIT_FIELD_VALUE') return res.status(400).json({ error: 'Payment proof note is too long.', requestId: req.id });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.', requestId: req.id });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body contains invalid JSON.', requestId: req.id });
    console.error({ requestId: req.id, message: err.message });
    res.status(500).json({ error: 'An unexpected server error occurred.', requestId: req.id });
  });
  return app;
}

function startServer() {
  validateEnv();
  const port = Number(process.env.PORT || 4000);
  const server = createApp().listen(port, () => {
    console.log(`Trust Circle API listening on ${port}`);
    startLifecycleScheduler();
    startEmailWorker();
  });
  // Keep slow clients from holding sockets indefinitely.
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  server.keepAliveTimeout = 5_000;

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Trust Circle API received ${signal}; shutting down gracefully.`);
    stopLifecycleScheduler();
    stopEmailWorker();
    const forceExit = setTimeout(() => {
      console.error('Graceful shutdown timed out; forcing process exit.');
      process.exit(1);
    }, 10_000);
    forceExit.unref();
    server.close((error) => {
      clearTimeout(forceExit);
      if (error) {
        console.error('HTTP server shutdown failed:', error.message);
        process.exitCode = 1;
      }
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  return server;
}

if (require.main === module) startServer();
module.exports = { createApp, startServer };
