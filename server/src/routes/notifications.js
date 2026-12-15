import express from 'express';
import { requireAuth } from '../middleware/auth.js';

export function createNotificationsRouter(db) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const notifications = db
      .prepare(`
        SELECT id, type, title, message, ticket_id AS ticketId, is_read AS isRead, created_at AS createdAt
        FROM notifications
        WHERE user_id = ?
        ORDER BY id DESC
        LIMIT 30
      `)
      .all(req.user.id)
      .map((n) => ({ ...n, isRead: Boolean(n.isRead) }));

    const unreadCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.user.id).cnt;

    return res.json({ notifications, unreadCount });
  });

  router.patch('/:id/read', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator powiadomienia.' });
    }
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user.id);
    return res.json({ ok: true });
  });

  router.post('/read-all', (req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(req.user.id);
    return res.json({ ok: true });
  });

  return router;
}
