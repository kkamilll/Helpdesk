import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  generateOpaqueToken,
  sha256Hex,
} from '../security/password.js';
import { validateUploadedFile } from '../security/fileValidation.js';
import { logAudit, getClientIp } from '../security/audit.js';
import { requireAuth } from '../middleware/auth.js';
import {
  registerSchema,
  loginSchema,
  changePasswordSchema,
  parseBody,
} from '../utils/validation.js';

function createSession(db, config, userId, req) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const csrfToken = generateOpaqueToken(24);
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, csrf_token, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    tokenHash,
    userId,
    csrfToken,
    getClientIp(req),
    String(req.headers['user-agent'] || '').slice(0, 255),
    expiresAt
  );

  return { rawToken, csrfToken, expiresAt };
}

function setSessionCookie(res, config, rawToken) {
  res.cookie(config.cookieName, rawToken, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionTtlHours * 3600 * 1000,
  });
}

export function createAuthRouter(db, config, authLimiter, storage) {
  const router = express.Router();
  // Precomputed dummy hash used when email does not exist to prevent timing-based account enumeration
  const DUMMY_PASSWORD_HASH = hashPassword('Dummy!TimingGuard2026#Safe');
  const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxAvatarBytes, files: 1 },
  });

  router.get('/config', (_req, res) => {
    return res.json({ demoMode: !config.isProd });
  });

  router.get('/me', (req, res) => {
    if (!req.user || !req.session) {
      return res.status(401).json({ error: 'Brak aktywnej sesji.', code: 'UNAUTHORIZED' });
    }
    return res.json({
      user: req.user,
      csrfToken: req.session.csrf_token,
    });
  });

  router.post('/register', authLimiter, (req, res) => {
    const parsed = parseBody(registerSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error, issues: parsed.issues });
    }

    const { email, fullName, password } = parsed.data;
    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return res.status(400).json({ error: strength.message });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'Konto z tym adresem e-mail już istnieje.' });
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare(`
        INSERT INTO users (email, full_name, password_hash, role, is_active, last_login_at)
        VALUES (?, ?, ?, 'user', 1, datetime('now'))
      `)
      .run(email, fullName, passwordHash);

    const userId = Number(result.lastInsertRowid);
    const { rawToken, csrfToken } = createSession(db, config, userId, req);
    setSessionCookie(res, config, rawToken);

    logAudit(db, {
      userId,
      action: 'auth.register',
      targetType: 'user',
      targetId: userId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { email },
    });

    return res.status(201).json({
      user: { id: userId, email, fullName, role: 'user', hasAvatar: false },
      csrfToken,
    });
  });

  router.post('/login', authLimiter, (req, res) => {
    const parsed = parseBody(loginSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const { email, password } = parsed.data;
    const user = db
      .prepare(`
        SELECT id, email, full_name, password_hash, role, is_active, avatar_stored_name, failed_login_attempts, locked_until
        FROM users
        WHERE email = ?
      `)
      .get(email);

    if (!user) {
      // Constant-time guard against user enumeration via response latency
      verifyPassword(password, DUMMY_PASSWORD_HASH);
      logAudit(db, {
        action: 'auth.login_failed',
        targetType: 'user',
        targetId: email,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'],
        details: { reason: 'unknown_user' },
      });
      return res.status(401).json({ error: 'Nieprawidłowy adres e-mail lub hasło.' });
    }

    if (!user.is_active) {
      logAudit(db, {
        userId: user.id,
        action: 'auth.login_blocked_inactive',
        targetType: 'user',
        targetId: user.id,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'],
      });
      return res.status(403).json({ error: 'Konto zostało dezaktywowane. Skontaktuj się z administratorem.' });
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      logAudit(db, {
        userId: user.id,
        action: 'auth.login_blocked_locked',
        targetType: 'user',
        targetId: user.id,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'],
      });
      return res.status(423).json({
        error: 'Konto jest tymczasowo zablokowane po zbyt wielu nieudanych próbach logowania. Spróbuj później.',
        code: 'ACCOUNT_LOCKED',
      });
    }

    const passwordOk = verifyPassword(password, user.password_hash);
    if (!passwordOk) {
      // Reaching this point with locked_until set means the lock has expired, so counting starts over
      const attempts = (user.locked_until ? 0 : user.failed_login_attempts) + 1;
      const shouldLock = attempts >= config.maxLoginAttempts;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + config.lockoutMinutes * 60 * 1000).toISOString()
        : null;

      db.prepare(`
        UPDATE users
        SET failed_login_attempts = ?, locked_until = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(attempts, lockedUntil, user.id);

      logAudit(db, {
        userId: user.id,
        action: shouldLock ? 'auth.account_locked' : 'auth.login_failed',
        targetType: 'user',
        targetId: user.id,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'],
        details: { attempts },
      });

      if (shouldLock) {
        return res.status(423).json({
          error: `Konto zostało zablokowane na ${config.lockoutMinutes} minut po ${config.maxLoginAttempts} nieudanych próbach logowania.`,
          code: 'ACCOUNT_LOCKED',
        });
      }

      return res.status(401).json({ error: 'Nieprawidłowy adres e-mail lub hasło.' });
    }

    // Reset failed attempts & rotate session
    db.prepare(`
      UPDATE users
      SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(user.id);

    if (req.session?.id) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(req.session.id);
    }

    const { rawToken, csrfToken } = createSession(db, config, user.id, req);
    setSessionCookie(res, config, rawToken);

    logAudit(db, {
      userId: user.id,
      action: 'auth.login_success',
      targetType: 'user',
      targetId: user.id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        hasAvatar: Boolean(user.avatar_stored_name),
        avatarVersion: user.avatar_stored_name,
      },
      csrfToken,
    });
  });

  router.post('/logout', requireAuth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.session.id);
    res.clearCookie(config.cookieName, {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.cookieSecure,
      path: '/',
    });

    logAudit(db, {
      userId: req.user.id,
      action: 'auth.logout',
      targetType: 'user',
      targetId: req.user.id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.json({ ok: true });
  });

  router.post('/change-password', requireAuth, (req, res) => {
    const parsed = parseBody(changePasswordSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const { currentPassword, newPassword } = parsed.data;
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return res.status(400).json({ error: strength.message });
    }

    const userRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!userRow || !verifyPassword(currentPassword, userRow.password_hash)) {
      return res.status(400).json({ error: 'Obecne hasło jest nieprawidłowe.' });
    }

    const newHash = hashPassword(newPassword);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newHash,
      req.user.id
    );

    // Revoke all other sessions for security
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.user.id, req.session.id);

    logAudit(db, {
      userId: req.user.id,
      action: 'auth.password_changed',
      targetType: 'user',
      targetId: req.user.id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.json({ ok: true, message: 'Hasło zostało zmienione, a pozostałe sesje wylogowane.' });
  });

  router.get('/sessions', requireAuth, (req, res) => {
    const sessions = db
      .prepare(`
        SELECT id, ip_address, user_agent, created_at, expires_at
        FROM sessions
        WHERE user_id = ? AND datetime(expires_at) > datetime('now')
        ORDER BY created_at DESC
      `)
      .all(req.user.id)
      .map((s) => ({
        ...s,
        isCurrent: s.id === req.session.id,
      }));

    return res.json({ sessions });
  });

  router.delete('/sessions/:id', requireAuth, (req, res) => {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator sesji.' });
    }
    const deleted = db
      .prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
      .run(sessionId, req.user.id);

    if (deleted.changes === 0) {
      return res.status(404).json({ error: 'Sesja nie została znaleziona.' });
    }

    logAudit(db, {
      userId: req.user.id,
      action: 'auth.session_revoked',
      targetType: 'session',
      targetId: sessionId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.json({ ok: true });
  });

  router.post('/avatar', requireAuth, avatarUpload.single('avatar'), async (req, res, next) => {
    try {
      const validation = validateUploadedFile(req.file, { imagesOnly: true });
      if (!validation.valid) {
        return res.status(400).json({ error: validation.message });
      }

      const prev = db.prepare('SELECT avatar_stored_name FROM users WHERE id = ?').get(req.user.id);
      const storedName = `avatar-${crypto.randomUUID()}${validation.ext}`;
      await storage.save(storedName, req.file.buffer);
      if (prev?.avatar_stored_name) {
        await storage.remove(prev.avatar_stored_name);
      }

      db.prepare("UPDATE users SET avatar_stored_name = ?, updated_at = datetime('now') WHERE id = ?").run(
        storedName,
        req.user.id
      );

      logAudit(db, {
        userId: req.user.id,
        action: 'auth.avatar_updated',
        targetType: 'user',
        targetId: req.user.id,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'],
      });

      return res.json({ ok: true, hasAvatar: true });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/avatar', requireAuth, async (req, res, next) => {
    try {
      const prev = db.prepare('SELECT avatar_stored_name FROM users WHERE id = ?').get(req.user.id);
      if (prev?.avatar_stored_name) {
        await storage.remove(prev.avatar_stored_name);
      }
      db.prepare("UPDATE users SET avatar_stored_name = NULL, updated_at = datetime('now') WHERE id = ?").run(
        req.user.id
      );
      return res.json({ ok: true, hasAvatar: false });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/avatar/:userId', requireAuth, async (req, res, next) => {
    try {
      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({ error: 'Nieprawidłowy identyfikator użytkownika.' });
      }
      const row = db.prepare('SELECT avatar_stored_name FROM users WHERE id = ?').get(userId);
      if (!row?.avatar_stored_name || !(await storage.exists(row.avatar_stored_name))) {
        return res.status(404).end();
      }
      const ext = path.extname(row.avatar_stored_name).toLowerCase();
      const mimeMap = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
      const buf = await storage.readBuffer(row.avatar_stored_name);
      res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.send(buf);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
