import express from 'express';
import { requireAuth } from '../middleware/auth.js';

export function createStatsRouter(db) {
  const router = express.Router();

  router.get('/', requireAuth, (req, res) => {
    const isStaff = req.user.role === 'agent' || req.user.role === 'admin';
    const userFilter = isStaff ? '' : 'WHERE created_by = ?';
    const params = isStaff ? [] : [req.user.id];

    const byStatusRows = db
      .prepare(`SELECT status, COUNT(*) AS count FROM tickets ${userFilter} GROUP BY status`)
      .all(...params);
    const byStatus = { open: 0, in_progress: 0, waiting: 0, resolved: 0, closed: 0 };
    for (const row of byStatusRows) {
      byStatus[row.status] = row.count;
    }

    const byPriorityRows = db
      .prepare(`SELECT priority, COUNT(*) AS count FROM tickets ${userFilter} GROUP BY priority`)
      .all(...params);
    const byPriority = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const row of byPriorityRows) {
      byPriority[row.priority] = row.count;
    }

    const slaWhere = isStaff
      ? "WHERE status IN ('open', 'in_progress', 'waiting') AND sla_due_at < ?"
      : "WHERE created_by = ? AND status IN ('open', 'in_progress', 'waiting') AND sla_due_at < ?";
    const slaParams = isStaff ? [new Date().toISOString()] : [req.user.id, new Date().toISOString()];
    const slaBreached = db.prepare(`SELECT COUNT(*) AS cnt FROM tickets ${slaWhere}`).get(...slaParams).cnt;

    const total = Object.values(byStatus).reduce((acc, v) => acc + v, 0);
    const active = byStatus.open + byStatus.in_progress + byStatus.waiting;
    const slaCompliancePct = active > 0 ? Math.max(0, Math.round(((active - slaBreached) / active) * 100)) : 100;

    // CSAT metrics
    const csatRow = db
      .prepare(
        isStaff
          ? 'SELECT AVG(rating) AS avgRating, COUNT(*) AS cnt FROM ticket_ratings'
          : 'SELECT AVG(r.rating) AS avgRating, COUNT(*) AS cnt FROM ticket_ratings r JOIN tickets t ON t.id = r.ticket_id WHERE t.created_by = ?'
      )
      .get(...params);

    // Worklog total minutes (staff only)
    const totalWorklogMinutes = isStaff
      ? db.prepare('SELECT COALESCE(SUM(minutes), 0) AS total FROM ticket_worklogs').get().total
      : 0;

    const byCategory = db
      .prepare(`
        SELECT c.name, COUNT(t.id) AS count
        FROM categories c
        LEFT JOIN tickets t ON t.category_id = c.id ${isStaff ? '' : 'AND t.created_by = ?'}
        GROUP BY c.id
        ORDER BY count DESC
      `)
      .all(...params);

    const byAgent = isStaff
      ? db
          .prepare(`
            SELECT
              u.id,
              u.full_name AS fullName,
              COUNT(CASE WHEN t.status IN ('open', 'in_progress', 'waiting') THEN 1 END) AS activeTickets,
              COUNT(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 END) AS resolvedTickets,
              COALESCE((SELECT SUM(w.minutes) FROM ticket_worklogs w WHERE w.author_id = u.id), 0) AS loggedMinutes
            FROM users u
            LEFT JOIN tickets t ON t.assigned_to = u.id
            WHERE u.role IN ('agent', 'admin') AND u.is_active = 1
            GROUP BY u.id
            ORDER BY activeTickets DESC, u.full_name ASC
          `)
          .all()
      : [];

    return res.json({
      summary: {
        total,
        active,
        open: byStatus.open,
        inProgress: byStatus.in_progress,
        waiting: byStatus.waiting,
        resolved: byStatus.resolved + byStatus.closed,
        slaBreached,
        slaCompliancePct,
        avgCsat: csatRow?.avgRating ? Number(csatRow.avgRating.toFixed(2)) : null,
        csatCount: csatRow?.cnt || 0,
        totalWorklogMinutes,
      },
      byStatus,
      byPriority,
      byCategory,
      byAgent,
    });
  });

  return router;
}
