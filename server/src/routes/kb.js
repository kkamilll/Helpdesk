import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { logAudit, getClientIp } from '../security/audit.js';
import { createKbArticleSchema, updateKbArticleSchema, parseBody } from '../utils/validation.js';

export function createKbRouter(db) {
  const router = express.Router();

  router.get('/', requireAuth, (req, res) => {
    const isStaff = req.user.role === 'agent' || req.user.role === 'admin';
    const conditions = [];
    const params = [];

    if (!isStaff) {
      conditions.push('a.published = 1');
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = `%${String(req.query.search).trim().slice(0, 100)}%`;
      conditions.push('(a.title LIKE ? OR a.content LIKE ?)');
      params.push(q, q);
    }

    if (req.query.categoryId) {
      const catId = Number(req.query.categoryId);
      if (Number.isInteger(catId) && catId > 0) {
        conditions.push('a.category_id = ?');
        params.push(catId);
      }
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const articles = db
      .prepare(`
        SELECT
          a.id,
          a.title,
          a.content,
          a.category_id AS categoryId,
          c.name AS categoryName,
          a.published,
          a.views,
          u.full_name AS authorName,
          a.created_at AS createdAt,
          a.updated_at AS updatedAt
        FROM kb_articles a
        LEFT JOIN categories c ON c.id = a.category_id
        JOIN users u ON u.id = a.author_id
        ${where}
        ORDER BY a.views DESC, a.updated_at DESC
      `)
      .all(...params)
      .map((a) => ({ ...a, published: Boolean(a.published) }));

    return res.json({ articles });
  });

  router.get('/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator artykułu.' });
    }

    const isStaff = req.user.role === 'agent' || req.user.role === 'admin';
    const article = db
      .prepare(`
        SELECT
          a.id, a.title, a.content, a.category_id AS categoryId, c.name AS categoryName,
          a.published, a.views, u.full_name AS authorName, a.created_at AS createdAt, a.updated_at AS updatedAt
        FROM kb_articles a
        LEFT JOIN categories c ON c.id = a.category_id
        JOIN users u ON u.id = a.author_id
        WHERE a.id = ? ${isStaff ? '' : 'AND a.published = 1'}
      `)
      .get(id);

    if (!article) {
      return res.status(404).json({ error: 'Artykuł nie został znaleziony.' });
    }

    db.prepare('UPDATE kb_articles SET views = views + 1 WHERE id = ?').run(id);
    return res.json({ article: { ...article, published: Boolean(article.published), views: article.views + 1 } });
  });

  router.post('/', requireRole('agent', 'admin'), (req, res) => {
    const parsed = parseBody(createKbArticleSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const { title, categoryId = null, content, published } = parsed.data;
    if (categoryId && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
      return res.status(400).json({ error: 'Wybrana kategoria nie istnieje.' });
    }
    const result = db
      .prepare(`
        INSERT INTO kb_articles (title, category_id, content, published, author_id)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(title, categoryId, content, published ? 1 : 0, req.user.id);

    const id = Number(result.lastInsertRowid);
    logAudit(db, {
      userId: req.user.id,
      action: 'kb.created',
      targetType: 'kb_article',
      targetId: id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { title },
    });

    return res.status(201).json({ id });
  });

  router.patch('/:id', requireRole('agent', 'admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator artykułu.' });
    }

    const existing = db.prepare('SELECT id FROM kb_articles WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Artykuł nie został znaleziony.' });
    }

    const parsed = parseBody(updateKbArticleSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const { categoryId } = parsed.data;
    if (categoryId && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
      return res.status(400).json({ error: 'Wybrana kategoria nie istnieje.' });
    }

    const updates = [];
    const params = [];
    if (parsed.data.title !== undefined) {
      updates.push('title = ?');
      params.push(parsed.data.title);
    }
    if (parsed.data.content !== undefined) {
      updates.push('content = ?');
      params.push(parsed.data.content);
    }
    if (parsed.data.categoryId !== undefined) {
      updates.push('category_id = ?');
      params.push(parsed.data.categoryId);
    }
    if (parsed.data.published !== undefined) {
      updates.push('published = ?');
      params.push(parsed.data.published ? 1 : 0);
    }

    if (updates.length > 0) {
      updates.push("updated_at = datetime('now')");
      db.prepare(`UPDATE kb_articles SET ${updates.join(', ')} WHERE id = ?`).run(...params, id);
    }

    logAudit(db, {
      userId: req.user.id,
      action: 'kb.updated',
      targetType: 'kb_article',
      targetId: id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.json({ ok: true });
  });

  router.delete('/:id', requireRole('agent', 'admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator artykułu.' });
    }

    const result = db.prepare('DELETE FROM kb_articles WHERE id = ?').run(id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Artykuł nie został znaleziony.' });
    }

    logAudit(db, {
      userId: req.user.id,
      action: 'kb.deleted',
      targetType: 'kb_article',
      targetId: id,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.json({ ok: true });
  });

  return router;
}
