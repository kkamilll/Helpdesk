import express from 'express';
import { requireRole } from '../middleware/auth.js';
import { hashPassword, validatePasswordStrength } from '../security/password.js';
import { logAudit, getClientIp } from '../security/audit.js';
import { buildSafeCsv } from '../security/csv.js';
import {
  adminCreateUserSchema,
  adminUpdateUserSchema,
  createCategorySchema,
  parseBody,
} from '../utils/validation.js';

export function createAdminRouter(db) {
  const router = express.Router();
  router.use(requireRole('admin'));

  router.get('/users', (_req, res) => {
    const users = db
      .prepare(`
        SELECT
          id,
          email,
          full_name AS fullName,
          role,
          is_active AS isActive,
          failed_login_attempts AS failedLoginAttempts,
          locked_until AS lockedUntil,
          last_login_at AS lastLoginAt,
          created_at AS createdAt
        FROM users
        ORDER BY created_at DESC
      `)
      .all()
      .map((u) => ({ ...u, isActive: Boolean(u.isActive) }));

    return res.json({ users });
  });

  router.post('/users', (req, res) => {
    const parsed = parseBody(adminCreateUserSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const { email, fullName, password, role } = parsed.data;
    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return res.status(400).json({ error: strength.message });
    }

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) {
      return res.status(409).json({ error: 'Użytkownik z tym adresem e-mail już istnieje.' });
    }

    const result = db
      .prepare(`
        INSERT INTO users (email, full_name, password_hash, role, is_active)
        VALUES (?, ?, ?, ?, 1)
      `)
      .run(email, fullName, hashPassword(password), role);

    const newUserId = Number(result.lastInsertRowid);
    logAudit(db, {
      userId: req.user.id,
      action: 'admin.user_created',
      targetType: 'user',
      targetId: newUserId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { email, role },
    });

    return res.status(201).json({ id: newUserId });
  });

  router.patch('/users/:id', (req, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator użytkownika.' });
    }

    const parsed = parseBody(adminUpdateUserSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const existing = db.prepare('SELECT id, role, is_active FROM users WHERE id = ?').get(targetId);
    if (!existing) {
      return res.status(404).json({ error: 'Użytkownik nie został znaleziony.' });
    }

    // Prevent admin from locking themselves out or removing own admin role
    if (targetId === req.user.id) {
      if (parsed.data.isActive === false) {
        return res.status(400).json({ error: 'Nie możesz dezaktywować własnego konta administratora.' });
      }
      if (parsed.data.role && parsed.data.role !== 'admin') {
        return res.status(400).json({ error: 'Nie możesz odebrać sobie uprawnień administratora.' });
      }
    }

    const updates = [];
    const params = [];

    if (parsed.data.fullName !== undefined) {
      updates.push('full_name = ?');
      params.push(parsed.data.fullName);
    }
    if (parsed.data.role !== undefined) {
      updates.push('role = ?');
      params.push(parsed.data.role);
    }
    if (parsed.data.isActive !== undefined) {
      updates.push('is_active = ?');
      params.push(parsed.data.isActive ? 1 : 0);
      if (!parsed.data.isActive) {
        // Immediately terminate active sessions of deactivated user
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
      }
    }
    if (parsed.data.unlock) {
      updates.push('failed_login_attempts = 0', 'locked_until = NULL');
    }

    if (updates.length > 0) {
      updates.push("updated_at = datetime('now')");
      db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params, targetId);
    }

    logAudit(db, {
      userId: req.user.id,
      action: 'admin.user_updated',
      targetType: 'user',
      targetId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: parsed.data,
    });

    return res.json({ ok: true });
  });

  router.post('/categories', (req, res) => {
    const parsed = parseBody(createCategorySchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const exists = db.prepare('SELECT id FROM categories WHERE name = ?').get(parsed.data.name);
    if (exists) {
      return res.status(409).json({ error: 'Kategoria o tej nazwie już istnieje.' });
    }

    const result = db
      .prepare('INSERT INTO categories (name, description) VALUES (?, ?)')
      .run(parsed.data.name, parsed.data.description);

    logAudit(db, {
      userId: req.user.id,
      action: 'admin.category_created',
      targetType: 'category',
      targetId: Number(result.lastInsertRowid),
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { name: parsed.data.name },
    });

    return res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  router.get('/audit-logs', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const logs = db
      .prepare(`
        SELECT
          a.id,
          a.action,
          a.target_type AS targetType,
          a.target_id AS targetId,
          a.ip_address AS ipAddress,
          a.user_agent AS userAgent,
          a.details,
          a.created_at AS createdAt,
          u.email AS userEmail,
          u.full_name AS userName
        FROM audit_logs a
        LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.id DESC
        LIMIT ?
      `)
      .all(limit);

    return res.json({ logs });
  });

  router.get('/audit-logs/export', (req, res) => {
    const logs = db
      .prepare(`
        SELECT a.id, a.created_at, a.action, u.email AS userEmail, a.target_type, a.target_id, a.ip_address, a.details
        FROM audit_logs a
        LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.id DESC
        LIMIT 1000
      `)
      .all();

    const csv = buildSafeCsv(
      ['ID', 'Data', 'Akcja', 'Użytkownik', 'Typ celu', 'ID celu', 'Adres IP', 'Szczegóły'],
      logs.map((l) => [l.id, l.created_at, l.action, l.userEmail || '', l.target_type || '', l.target_id || '', l.ip_address || '', l.details || ''])
    );

    logAudit(db, {
      userId: req.user.id,
      action: 'admin.audit_exported',
      targetType: 'audit_logs',
      targetId: String(logs.length),
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="securedesk-audit-log.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(csv);
  });

  return router;
}
