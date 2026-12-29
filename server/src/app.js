import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { loadConfig } from './config.js';
import { initDatabase } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { createStorageProvider } from './storage/storageProvider.js';
import { createSessionMiddleware } from './middleware/auth.js';
import { createCsrfMiddleware } from './security/csrf.js';
import { createRateLimiters } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/auth.js';
import { createTicketsRouter } from './routes/tickets.js';
import { createKbRouter } from './routes/kb.js';
import { createAdminRouter } from './routes/admin.js';
import { createStatsRouter } from './routes/stats.js';
import { createMacrosRouter } from './routes/macros.js';
import { createNotificationsRouter } from './routes/notifications.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(configOverrides = {}) {
  const config = loadConfig(configOverrides);
  const db = initDatabase(config.dbPath);
  seedDatabase(db, config);
  const storage = createStorageProvider(config);

  // Purge expired sessions on startup and periodically
  const purgeExpiredSessions = () => {
    try {
      db.prepare("DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')").run();
    } catch {
      // DB might be closed during test teardown
    }
  };
  purgeExpiredSessions();
  const cleanupTimer = setInterval(purgeExpiredSessions, 60 * 60 * 1000);
  cleanupTimer.unref();

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  // Strict security headers via Helmet
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    })
  );

  // Additional hardening headers + no-store cache policy for API endpoints
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Strict CORS for allowed frontend origin only
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && origin === config.clientOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '256kb' }));

  const { authLimiter, apiLimiter } = createRateLimiters(config);
  app.use('/api', apiLimiter);

  // Session resolution & CSRF protection
  app.use('/api', createSessionMiddleware(db, config));
  app.use('/api', createCsrfMiddleware(config));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // API routes
  app.use('/api/auth', createAuthRouter(db, config, authLimiter, storage));
  app.use('/api', createTicketsRouter(db, config, storage));
  app.use('/api/kb', createKbRouter(db));
  app.use('/api/macros', createMacrosRouter(db));
  app.use('/api/notifications', createNotificationsRouter(db));
  app.use('/api/admin', createAdminRouter(db));
  app.use('/api/stats', createStatsRouter(db));

  // Unknown API routes -> 404 JSON
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Nie znaleziono zasobu API.' });
  });

  // Serve built React frontend if available
  const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);

  return { app, db, config };
}
