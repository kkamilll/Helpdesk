import express from 'express';
import { requireRole } from '../middleware/auth.js';
import { logAudit, getClientIp } from '../security/audit.js';
import { createMacroSchema, parseBody } from '../utils/validation.js';

export function createMacrosRouter(db) {
  const router = express.Router();
  router.use(requireRole('agent', 'admin'));

  router.get('/', (_req, res) => {
    const macros = db
      .prepare(`
        SELECT
          m.id, m.title, m.shortcut, m.body,
          m.category_id AS categoryId, c.name AS categoryName,
          u.full_name AS authorName, m.created_at AS createdAt
        FROM canned_responses m
        LEFT JOIN categories c ON c.id = m.category_id
        JOIN users u ON u.id = m.created_by
        ORDER BY m.title ASC
      `)
      .all();
    return res.json({ macros });
  });

  router.post('/', (req, res) => {
    const parsed = parseBody(createMacroSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    const { title, shortcut, body, categoryId = null } = parsed.data;
    if (categoryId && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
      return res.status(400).json({ error: 'Wybrana kategoria nie istnieje.' });
    }
    const exists = db.prepare('SELECT id FROM canned_responses WHERE shortcut = ?').get(shortcut);
    if (exists) {
      return res.status(409).json({ error: 'Szablon z tym skrótem już istnieje.' });
    }
    const result = db
      .prepare(`
        INSERT INTO canned_responses (title, shortcut, body, category_id, created_by)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(title, shortcut, body, categoryId, req.user.id);

    const id = Number(result.lastInsertRowid);
    logAudit(db, {
      userId: req.user.id,
      action: 'macro.created',
      targetType: 'canned_response',
      targetId: id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { title, shortcut },
    });

    return res.status(201).json({ id });
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator szablonu.' });
    }
    const del = db.prepare('DELETE FROM canned_responses WHERE id = ?').run(id);
    if (del.changes === 0) {
      return res.status(404).json({ error: 'Szablon nie został znaleziony.' });
    }
    logAudit(db, {
      userId: req.user.id,
      action: 'macro.deleted',
      targetType: 'canned_response',
      targetId: id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });
    return res.json({ ok: true });
  });

  return router;
}
