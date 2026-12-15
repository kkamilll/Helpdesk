import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateUploadedFile, isSafeImageMime } from '../security/fileValidation.js';
import { logAudit, getClientIp } from '../security/audit.js';
import { buildSafeCsv } from '../security/csv.js';
import { createNotification } from '../utils/notifications.js';
import {
  createTicketSchema,
  updateTicketSchema,
  bulkUpdateTicketsSchema,
  createCommentSchema,
  createTagSchema,
  createWorklogSchema,
  createChecklistItemSchema,
  updateChecklistItemSchema,
  createRatingSchema,
  TICKET_STATUSES,
  TICKET_PRIORITIES,
  parseBody,
} from '../utils/validation.js';

function isStaff(user) {
  return user.role === 'agent' || user.role === 'admin';
}

function canAccessTicket(user, ticket) {
  return isStaff(user) || ticket.created_by === user.id;
}

function computeSlaDueAt(priority, config) {
  const hours = config.slaHours[priority] ?? 24;
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

function nextTicketNumber(db) {
  const row = db.prepare('SELECT MAX(id) AS maxId FROM tickets').get();
  const next = (row?.maxId ?? 0) + 1;
  return `HD-${String(next).padStart(4, '0')}`;
}

function attachTagsToTickets(db, tickets) {
  if (!tickets.length) return tickets;
  const ids = tickets.map((t) => t.id);
  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`
      SELECT tt.ticket_id AS ticketId, tg.id, tg.name, tg.color
      FROM ticket_tags tt
      JOIN tags tg ON tg.id = tt.tag_id
      WHERE tt.ticket_id IN (${placeholders})
      ORDER BY tg.name ASC
    `)
    .all(...ids);

  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.ticketId)) map.set(r.ticketId, []);
    map.get(r.ticketId).push({ id: r.id, name: r.name, color: r.color });
  }
  return tickets.map((t) => ({ ...t, tags: map.get(t.id) || [] }));
}

function buildTicketFilter(req) {
  const conditions = [];
  const params = [];

  if (!isStaff(req.user)) {
    conditions.push('t.created_by = ?');
    params.push(req.user.id);
  } else if (req.query.mine === 'true') {
    conditions.push('t.assigned_to = ?');
    params.push(req.user.id);
  }

  if (req.query.status && TICKET_STATUSES.includes(String(req.query.status))) {
    conditions.push('t.status = ?');
    params.push(String(req.query.status));
  }

  if (req.query.priority && TICKET_PRIORITIES.includes(String(req.query.priority))) {
    conditions.push('t.priority = ?');
    params.push(String(req.query.priority));
  }

  if (req.query.categoryId) {
    const catId = Number(req.query.categoryId);
    if (Number.isInteger(catId) && catId > 0) {
      conditions.push('t.category_id = ?');
      params.push(catId);
    }
  }

  if (req.query.tagId) {
    const tagId = Number(req.query.tagId);
    if (Number.isInteger(tagId) && tagId > 0) {
      conditions.push('EXISTS (SELECT 1 FROM ticket_tags tt WHERE tt.ticket_id = t.id AND tt.tag_id = ?)');
      params.push(tagId);
    }
  }

  if (req.query.search && String(req.query.search).trim()) {
    const q = `%${String(req.query.search).trim().slice(0, 100)}%`;
    conditions.push('(t.ticket_number LIKE ? OR t.title LIKE ? OR t.description LIKE ?)');
    params.push(q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

export function createTicketsRouter(db, config, storage) {
  const router = express.Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 5,
    },
  });

  router.get('/categories', requireAuth, (_req, res) => {
    const categories = db.prepare('SELECT id, name, description FROM categories ORDER BY name ASC').all();
    return res.json({ categories });
  });

  router.get('/tags', requireAuth, (_req, res) => {
    const tags = db.prepare('SELECT id, name, color FROM tags ORDER BY name ASC').all();
    return res.json({ tags });
  });

  router.post('/tags', requireRole('agent', 'admin'), (req, res) => {
    const parsed = parseBody(createTagSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    const exists = db.prepare('SELECT id FROM tags WHERE LOWER(name) = LOWER(?)').get(parsed.data.name);
    if (exists) {
      return res.status(409).json({ error: 'Tag o tej nazwie już istnieje.' });
    }
    const result = db.prepare('INSERT INTO tags (name, color) VALUES (?, ?)').run(parsed.data.name, parsed.data.color);
    return res.status(201).json({
      tag: { id: Number(result.lastInsertRowid), name: parsed.data.name, color: parsed.data.color },
    });
  });

  router.get('/agents', requireRole('agent', 'admin'), (_req, res) => {
    const agents = db
      .prepare(`
        SELECT id, full_name AS fullName, email, role
        FROM users
        WHERE role IN ('agent', 'admin') AND is_active = 1
        ORDER BY full_name ASC
      `)
      .all();
    return res.json({ agents });
  });

  // CSV Export (must be registered BEFORE /tickets/:id)
  router.get('/tickets/export', requireRole('agent', 'admin'), (req, res) => {
    const { whereClause, params } = buildTicketFilter(req);
    const rows = db
      .prepare(`
        SELECT
          t.ticket_number, t.title, t.status, t.priority,
          c.name AS categoryName,
          u_c.full_name AS creatorName, u_c.email AS creatorEmail,
          COALESCE(u_a.full_name, '') AS assigneeName,
          t.sla_due_at, t.created_at, t.updated_at
        FROM tickets t
        JOIN categories c ON c.id = t.category_id
        JOIN users u_c ON u_c.id = t.created_by
        LEFT JOIN users u_a ON u_a.id = t.assigned_to
        ${whereClause}
        ORDER BY t.id DESC
        LIMIT 1000
      `)
      .all(...params);

    const csv = buildSafeCsv(
      ['Numer', 'Temat', 'Status', 'Priorytet', 'Kategoria', 'Zgłaszający', 'E-mail', 'Przypisany', 'Termin SLA', 'Utworzono', 'Aktualizacja'],
      rows.map((r) => [
        r.ticket_number,
        r.title,
        r.status,
        r.priority,
        r.categoryName,
        r.creatorName,
        r.creatorEmail,
        r.assigneeName,
        r.sla_due_at,
        r.created_at,
        r.updated_at,
      ])
    );

    logAudit(db, {
      userId: req.user.id,
      action: 'tickets.exported_csv',
      targetType: 'tickets',
      targetId: String(rows.length),
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="securedesk-tickets.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(csv);
  });

  // Bulk update tickets (must be registered BEFORE /tickets/:id)
  router.post('/tickets/bulk', requireRole('agent', 'admin'), (req, res) => {
    const parsed = parseBody(bulkUpdateTicketsSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    const { ticketIds, status, priority, assignedTo } = parsed.data;
    if (status === undefined && priority === undefined && assignedTo === undefined) {
      return res.status(400).json({ error: 'Wybierz co najmniej jedno pole do aktualizacji zbiorczej.' });
    }

    if (assignedTo !== undefined && assignedTo !== null) {
      const agent = db
        .prepare("SELECT id FROM users WHERE id = ? AND role IN ('agent', 'admin') AND is_active = 1")
        .get(assignedTo);
      if (!agent) {
        return res.status(400).json({ error: 'Wybrany agent nie istnieje lub jest nieaktywny.' });
      }
    }

    const updates = [];
    const setParams = [];
    if (status !== undefined) {
      updates.push('status = ?');
      setParams.push(status);
      if (status === 'resolved') updates.push("resolved_at = datetime('now')");
      if (status === 'closed') updates.push("closed_at = datetime('now')");
    }
    if (priority !== undefined) {
      updates.push('priority = ?', 'sla_due_at = ?');
      setParams.push(priority, computeSlaDueAt(priority, config));
    }
    if (assignedTo !== undefined) {
      updates.push('assigned_to = ?');
      setParams.push(assignedTo);
    }
    updates.push("updated_at = datetime('now')");

    const placeholders = ticketIds.map(() => '?').join(',');
    const result = db
      .prepare(`UPDATE tickets SET ${updates.join(', ')} WHERE id IN (${placeholders})`)
      .run(...setParams, ...ticketIds);

    logAudit(db, {
      userId: req.user.id,
      action: 'tickets.bulk_updated',
      targetType: 'tickets',
      targetId: ticketIds.join(','),
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { count: result.changes, status, priority, assignedTo },
    });

    return res.json({ ok: true, updatedCount: result.changes });
  });

  router.get('/tickets', requireAuth, (req, res) => {
    const { whereClause, params } = buildTicketFilter(req);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const total = db
      .prepare(`SELECT COUNT(*) AS cnt FROM tickets t ${whereClause}`)
      .get(...params).cnt;

    const rawTickets = db
      .prepare(`
        SELECT
          t.id,
          t.ticket_number AS ticketNumber,
          t.title,
          t.status,
          t.priority,
          t.category_id AS categoryId,
          c.name AS categoryName,
          t.created_by AS createdBy,
          u_creator.full_name AS creatorName,
          u_creator.email AS creatorEmail,
          t.assigned_to AS assignedTo,
          u_agent.full_name AS assigneeName,
          t.sla_due_at AS slaDueAt,
          t.resolved_at AS resolvedAt,
          t.closed_at AS closedAt,
          t.created_at AS createdAt,
          t.updated_at AS updatedAt,
          (SELECT COUNT(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id AND (tc.is_internal = 0 OR ? = 1)) AS commentCount,
          (SELECT r.rating FROM ticket_ratings r WHERE r.ticket_id = t.id) AS csatRating
        FROM tickets t
        JOIN categories c ON c.id = t.category_id
        JOIN users u_creator ON u_creator.id = t.created_by
        LEFT JOIN users u_agent ON u_agent.id = t.assigned_to
        ${whereClause}
        ORDER BY
          CASE t.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'waiting' THEN 3 WHEN 'resolved' THEN 4 ELSE 5 END,
          CASE t.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
          t.updated_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(isStaff(req.user) ? 1 : 0, ...params, limit, offset);

    const tickets = attachTagsToTickets(db, rawTickets);

    return res.json({
      tickets,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  });

  router.post('/tickets', requireAuth, (req, res) => {
    const parsed = parseBody(createTicketSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error, issues: parsed.issues });
    }

    const { title, description, categoryId, priority, tagIds } = parsed.data;
    const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
    if (!category) {
      return res.status(400).json({ error: 'Wybrana kategoria nie istnieje.' });
    }

    const ticketNumber = nextTicketNumber(db);
    const slaDueAt = computeSlaDueAt(priority, config);

    const result = db
      .prepare(`
        INSERT INTO tickets (ticket_number, title, description, status, priority, category_id, created_by, sla_due_at)
        VALUES (?, ?, ?, 'open', ?, ?, ?, ?)
      `)
      .run(ticketNumber, title, description, priority, categoryId, req.user.id, slaDueAt);

    const ticketId = Number(result.lastInsertRowid);

    if (tagIds.length > 0) {
      const insertTag = db.prepare('INSERT OR IGNORE INTO ticket_tags (ticket_id, tag_id) VALUES (?, ?)');
      for (const tid of tagIds) {
        const exists = db.prepare('SELECT id FROM tags WHERE id = ?').get(tid);
        if (exists) insertTag.run(ticketId, tid);
      }
    }

    db.prepare(`
      INSERT INTO ticket_history (ticket_id, actor_id, action, old_value, new_value)
      VALUES (?, ?, 'created', NULL, 'open')
    `).run(ticketId, req.user.id);

    // Notify agents/admins on critical tickets
    if (priority === 'critical') {
      const staffUsers = db.prepare("SELECT id FROM users WHERE role IN ('agent', 'admin') AND is_active = 1").all();
      for (const s of staffUsers) {
        if (s.id !== req.user.id) {
          createNotification(db, {
            userId: s.id,
            type: 'critical',
            title: `Krytyczne zgłoszenie ${ticketNumber}`,
            message: `${req.user.fullName}: ${title}`,
            ticketId,
          });
        }
      }
    }

    logAudit(db, {
      userId: req.user.id,
      action: 'ticket.created',
      targetType: 'ticket',
      targetId: ticketId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { ticketNumber, priority, categoryId },
    });

    const created = db
      .prepare(`
        SELECT t.id, t.ticket_number AS ticketNumber, t.title, t.description, t.status, t.priority,
               t.category_id AS categoryId, c.name AS categoryName, t.created_by AS createdBy,
               t.sla_due_at AS slaDueAt, t.created_at AS createdAt
        FROM tickets t
        JOIN categories c ON c.id = t.category_id
        WHERE t.id = ?
      `)
      .get(ticketId);

    return res.status(201).json({ ticket: created });
  });

  router.get('/tickets/:id', requireAuth, (req, res) => {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator zgłoszenia.' });
    }

    const ticket = db
      .prepare(`
        SELECT
          t.id,
          t.ticket_number AS ticketNumber,
          t.title,
          t.description,
          t.status,
          t.priority,
          t.category_id AS categoryId,
          c.name AS categoryName,
          t.created_by AS createdBy,
          u_creator.full_name AS creatorName,
          u_creator.email AS creatorEmail,
          t.assigned_to AS assignedTo,
          u_agent.full_name AS assigneeName,
          t.sla_due_at AS slaDueAt,
          t.resolved_at AS resolvedAt,
          t.closed_at AS closedAt,
          t.created_at AS createdAt,
          t.updated_at AS updatedAt
        FROM tickets t
        JOIN categories c ON c.id = t.category_id
        JOIN users u_creator ON u_creator.id = t.created_by
        LEFT JOIN users u_agent ON u_agent.id = t.assigned_to
        WHERE t.id = ?
      `)
      .get(ticketId);

    if (!ticket) {
      return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });
    }

    if (!canAccessTicket(req.user, { created_by: ticket.createdBy })) {
      logAudit(db, {
        userId: req.user.id,
        action: 'security.idor_blocked',
        targetType: 'ticket',
        targetId: ticketId,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'],
      });
      return res.status(403).json({ error: 'Brak dostępu do tego zgłoszenia.' });
    }

    const staff = isStaff(req.user);

    const tags = db
      .prepare(`
        SELECT tg.id, tg.name, tg.color
        FROM ticket_tags tt
        JOIN tags tg ON tg.id = tt.tag_id
        WHERE tt.ticket_id = ?
        ORDER BY tg.name ASC
      `)
      .all(ticketId);

    const comments = db
      .prepare(`
        SELECT
          tc.id,
          tc.body,
          tc.is_internal AS isInternal,
          tc.created_at AS createdAt,
          u.id AS authorId,
          u.full_name AS authorName,
          u.role AS authorRole
        FROM ticket_comments tc
        JOIN users u ON u.id = tc.author_id
        WHERE tc.ticket_id = ? ${staff ? '' : 'AND tc.is_internal = 0'}
        ORDER BY tc.created_at ASC
      `)
      .all(ticketId)
      .map((c) => ({ ...c, isInternal: Boolean(c.isInternal) }));

    const attachments = db
      .prepare(`
        SELECT
          ta.id,
          ta.original_name AS originalName,
          ta.mime_type AS mimeType,
          ta.size_bytes AS sizeBytes,
          ta.created_at AS createdAt,
          u.full_name AS uploaderName
        FROM ticket_attachments ta
        JOIN users u ON u.id = ta.uploaded_by
        WHERE ta.ticket_id = ?
        ORDER BY ta.created_at ASC
      `)
      .all(ticketId)
      .map((a) => ({ ...a, isImage: isSafeImageMime(a.mimeType) }));

    const history = db
      .prepare(`
        SELECT
          th.id,
          th.action,
          th.old_value AS oldValue,
          th.new_value AS newValue,
          th.created_at AS createdAt,
          u.full_name AS actorName
        FROM ticket_history th
        JOIN users u ON u.id = th.actor_id
        WHERE th.ticket_id = ?
        ORDER BY th.created_at DESC
      `)
      .all(ticketId);

    const checklist = db
      .prepare(`
        SELECT id, title, is_done AS isDone, created_at AS createdAt
        FROM ticket_checklists
        WHERE ticket_id = ?
        ORDER BY id ASC
      `)
      .all(ticketId)
      .map((item) => ({ ...item, isDone: Boolean(item.isDone) }));

    const worklogs = staff
      ? db
          .prepare(`
            SELECT w.id, w.minutes, w.note, w.created_at AS createdAt, u.full_name AS authorName
            FROM ticket_worklogs w
            JOIN users u ON u.id = w.author_id
            WHERE w.ticket_id = ?
            ORDER BY w.id DESC
          `)
          .all(ticketId)
      : [];

    const rating = db
      .prepare(`
        SELECT id, rating, comment, created_at AS createdAt
        FROM ticket_ratings
        WHERE ticket_id = ?
      `)
      .get(ticketId) || null;

    return res.json({
      ticket: { ...ticket, tags },
      comments,
      attachments,
      history,
      checklist,
      worklogs,
      rating,
    });
  });

  router.patch('/tickets/:id', requireAuth, (req, res) => {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator zgłoszenia.' });
    }

    const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });
    }

    if (!canAccessTicket(req.user, ticket)) {
      return res.status(403).json({ error: 'Brak dostępu do tego zgłoszenia.' });
    }

    const parsed = parseBody(updateTicketSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const data = parsed.data;
    const staff = isStaff(req.user);

    if (!staff) {
      if (data.priority !== undefined || data.categoryId !== undefined || data.assignedTo !== undefined) {
        return res.status(403).json({ error: 'Tylko agent lub administrator może zmieniać te pola.' });
      }
      if (data.status && !['open', 'closed'].includes(data.status)) {
        return res.status(403).json({ error: 'Użytkownik może wyłącznie zamknąć lub ponownie otworzyć własne zgłoszenie.' });
      }
    }

    const updates = [];
    const params = [];
    const historyEntries = [];

    if (data.title !== undefined && data.title !== ticket.title) {
      updates.push('title = ?');
      params.push(data.title);
      historyEntries.push(['title_changed', ticket.title, data.title]);
    }

    if (data.description !== undefined && data.description !== ticket.description) {
      updates.push('description = ?');
      params.push(data.description);
      historyEntries.push(['description_changed', 'zmieniono opis', 'zaktualizowano']);
    }

    if (data.status !== undefined && data.status !== ticket.status) {
      updates.push('status = ?');
      params.push(data.status);
      historyEntries.push(['status_changed', ticket.status, data.status]);

      if (data.status === 'resolved') {
        updates.push("resolved_at = datetime('now')");
      } else if (data.status === 'closed') {
        updates.push("closed_at = datetime('now')");
      } else if (data.status === 'open') {
        updates.push('closed_at = NULL');
      }

      if (ticket.created_by !== req.user.id) {
        createNotification(db, {
          userId: ticket.created_by,
          type: 'status',
          title: `Zmiana statusu ${ticket.ticket_number}`,
          message: `Status zgłoszenia zmieniono na: ${data.status}.`,
          ticketId,
        });
      }
    }

    if (staff && data.priority !== undefined && data.priority !== ticket.priority) {
      updates.push('priority = ?');
      params.push(data.priority);
      updates.push('sla_due_at = ?');
      params.push(computeSlaDueAt(data.priority, config));
      historyEntries.push(['priority_changed', ticket.priority, data.priority]);
    }

    if (staff && data.categoryId !== undefined && data.categoryId !== ticket.category_id) {
      const cat = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(data.categoryId);
      if (!cat) {
        return res.status(400).json({ error: 'Wybrana kategoria nie istnieje.' });
      }
      updates.push('category_id = ?');
      params.push(data.categoryId);
      historyEntries.push(['category_changed', String(ticket.category_id), cat.name]);
    }

    if (staff && data.assignedTo !== undefined && data.assignedTo !== ticket.assigned_to) {
      let assigneeName = 'Nieprzypisane';
      if (data.assignedTo !== null) {
        const agent = db
          .prepare("SELECT id, full_name FROM users WHERE id = ? AND role IN ('agent', 'admin') AND is_active = 1")
          .get(data.assignedTo);
        if (!agent) {
          return res.status(400).json({ error: 'Wybrany agent nie istnieje lub jest nieaktywny.' });
        }
        assigneeName = agent.full_name;
        if (agent.id !== req.user.id) {
          createNotification(db, {
            userId: agent.id,
            type: 'assigned',
            title: `Przypisano Ci zgłoszenie ${ticket.ticket_number}`,
            message: `${req.user.fullName} przypisał zgłoszenie "${ticket.title}".`,
            ticketId,
          });
        }
      }
      updates.push('assigned_to = ?');
      params.push(data.assignedTo);
      historyEntries.push(['assigned_changed', ticket.assigned_to ? String(ticket.assigned_to) : 'brak', assigneeName]);
    }

    if (updates.length === 0) {
      return res.json({ ok: true, message: 'Brak zmian.' });
    }

    updates.push("updated_at = datetime('now')");
    db.prepare(`UPDATE tickets SET ${updates.join(', ')} WHERE id = ?`).run(...params, ticketId);

    const insertHistory = db.prepare(`
      INSERT INTO ticket_history (ticket_id, actor_id, action, old_value, new_value)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const [action, oldVal, newVal] of historyEntries) {
      insertHistory.run(ticketId, req.user.id, action, oldVal, newVal);
    }

    logAudit(db, {
      userId: req.user.id,
      action: 'ticket.updated',
      targetType: 'ticket',
      targetId: ticketId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: data,
    });

    return res.json({ ok: true });
  });

  // Ticket tags
  router.post('/tickets/:id/tags', requireRole('agent', 'admin'), (req, res) => {
    const ticketId = Number(req.params.id);
    const tagId = Number(req.body?.tagId);
    if (!Number.isInteger(ticketId) || !Number.isInteger(tagId)) {
      return res.status(400).json({ error: 'Nieprawidłowe parametry.' });
    }
    const ticket = db.prepare('SELECT id FROM tickets WHERE id = ?').get(ticketId);
    const tag = db.prepare('SELECT id FROM tags WHERE id = ?').get(tagId);
    if (!ticket || !tag) {
      return res.status(404).json({ error: 'Nie znaleziono zgłoszenia lub tagu.' });
    }
    db.prepare('INSERT OR IGNORE INTO ticket_tags (ticket_id, tag_id) VALUES (?, ?)').run(ticketId, tagId);
    return res.status(201).json({ ok: true });
  });

  router.delete('/tickets/:id/tags/:tagId', requireRole('agent', 'admin'), (req, res) => {
    const ticketId = Number(req.params.id);
    const tagId = Number(req.params.tagId);
    db.prepare('DELETE FROM ticket_tags WHERE ticket_id = ? AND tag_id = ?').run(ticketId, tagId);
    return res.json({ ok: true });
  });

  // Worklogs (Time Tracking)
  router.post('/tickets/:id/worklogs', requireRole('agent', 'admin'), (req, res) => {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator zgłoszenia.' });
    }
    const ticket = db.prepare('SELECT id FROM tickets WHERE id = ?').get(ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });
    }
    const parsed = parseBody(createWorklogSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    const result = db
      .prepare('INSERT INTO ticket_worklogs (ticket_id, author_id, minutes, note) VALUES (?, ?, ?, ?)')
      .run(ticketId, req.user.id, parsed.data.minutes, parsed.data.note);

    logAudit(db, {
      userId: req.user.id,
      action: 'ticket.worklog_added',
      targetType: 'ticket',
      targetId: ticketId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { minutes: parsed.data.minutes },
    });

    return res.status(201).json({
      worklog: {
        id: Number(result.lastInsertRowid),
        minutes: parsed.data.minutes,
        note: parsed.data.note,
        authorName: req.user.fullName,
        createdAt: new Date().toISOString(),
      },
    });
  });

  // Checklist / Subtasks
  router.post('/tickets/:id/checklist', requireRole('agent', 'admin'), (req, res) => {
    const ticketId = Number(req.params.id);
    const ticket = db.prepare('SELECT id FROM tickets WHERE id = ?').get(ticketId);
    if (!ticket) return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });

    const parsed = parseBody(createChecklistItemSchema, req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });

    const result = db
      .prepare('INSERT INTO ticket_checklists (ticket_id, title, is_done, created_by) VALUES (?, ?, 0, ?)')
      .run(ticketId, parsed.data.title, req.user.id);

    return res.status(201).json({
      item: { id: Number(result.lastInsertRowid), title: parsed.data.title, isDone: false },
    });
  });

  router.patch('/tickets/:id/checklist/:itemId', requireRole('agent', 'admin'), (req, res) => {
    const ticketId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const parsed = parseBody(updateChecklistItemSchema, req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });

    const resDb = db
      .prepare('UPDATE ticket_checklists SET is_done = ? WHERE id = ? AND ticket_id = ?')
      .run(parsed.data.isDone ? 1 : 0, itemId, ticketId);
    if (resDb.changes === 0) return res.status(404).json({ error: 'Element listy nie istnieje.' });
    return res.json({ ok: true });
  });

  router.delete('/tickets/:id/checklist/:itemId', requireRole('agent', 'admin'), (req, res) => {
    const ticketId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    db.prepare('DELETE FROM ticket_checklists WHERE id = ? AND ticket_id = ?').run(itemId, ticketId);
    return res.json({ ok: true });
  });

  // CSAT Satisfaction Rating (ticket creator only, on resolved/closed tickets)
  router.post('/tickets/:id/rating', requireAuth, (req, res) => {
    const ticketId = Number(req.params.id);
    const ticket = db.prepare('SELECT id, created_by, status FROM tickets WHERE id = ?').get(ticketId);
    if (!ticket) return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });

    if (ticket.created_by !== req.user.id) {
      return res.status(403).json({ error: 'Tylko autor zgłoszenia może wystawić ocenę satysfakcji.' });
    }
    if (!['resolved', 'closed'].includes(ticket.status)) {
      return res.status(400).json({ error: 'Ocenić można tylko rozwiązane lub zamknięte zgłoszenie.' });
    }

    const parsed = parseBody(createRatingSchema, req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });

    db.prepare(`
      INSERT INTO ticket_ratings (ticket_id, user_id, rating, comment)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(ticket_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment
    `).run(ticketId, req.user.id, parsed.data.rating, parsed.data.comment);

    logAudit(db, {
      userId: req.user.id,
      action: 'ticket.rated',
      targetType: 'ticket',
      targetId: ticketId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      details: { rating: parsed.data.rating },
    });

    return res.status(201).json({ ok: true, rating: parsed.data });
  });

  router.post('/tickets/:id/comments', requireAuth, (req, res) => {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowy identyfikator zgłoszenia.' });
    }

    const ticket = db.prepare('SELECT id, ticket_number, created_by, assigned_to FROM tickets WHERE id = ?').get(ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });
    }

    if (!canAccessTicket(req.user, ticket)) {
      return res.status(403).json({ error: 'Brak dostępu do tego zgłoszenia.' });
    }

    const parsed = parseBody(createCommentSchema, req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    const isInternal = isStaff(req.user) && parsed.data.isInternal ? 1 : 0;

    const result = db
      .prepare(`
        INSERT INTO ticket_comments (ticket_id, author_id, body, is_internal)
        VALUES (?, ?, ?, ?)
      `)
      .run(ticketId, req.user.id, parsed.data.body, isInternal);

    db.prepare("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?").run(ticketId);

    // Send notification to the other party (never notify user about internal notes!)
    if (!isInternal && ticket.created_by !== req.user.id) {
      createNotification(db, {
        userId: ticket.created_by,
        type: 'comment',
        title: `Nowa odpowiedź w ${ticket.ticket_number}`,
        message: `${req.user.fullName} dodał odpowiedź w Twoim zgłoszeniu.`,
        ticketId,
      });
    } else if (ticket.assigned_to && ticket.assigned_to !== req.user.id) {
      createNotification(db, {
        userId: ticket.assigned_to,
        type: 'comment',
        title: `Nowy komentarz w ${ticket.ticket_number}`,
        message: `${req.user.fullName} dodał komentarz.`,
        ticketId,
      });
    }

    logAudit(db, {
      userId: req.user.id,
      action: isInternal ? 'ticket.internal_note_added' : 'ticket.comment_added',
      targetType: 'ticket',
      targetId: ticketId,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    return res.status(201).json({
      comment: {
        id: Number(result.lastInsertRowid),
        body: parsed.data.body,
        isInternal: Boolean(isInternal),
        authorId: req.user.id,
        authorName: req.user.fullName,
        authorRole: req.user.role,
        createdAt: new Date().toISOString(),
      },
    });
  });

  router.post(
    '/tickets/:id/attachments',
    requireAuth,
    upload.fields([
      { name: 'file', maxCount: 1 },
      { name: 'files', maxCount: 5 },
    ]),
    async (req, res, next) => {
      try {
        const ticketId = Number(req.params.id);
        if (!Number.isInteger(ticketId) || ticketId <= 0) {
          return res.status(400).json({ error: 'Nieprawidłowy identyfikator zgłoszenia.' });
        }

        const ticket = db.prepare('SELECT id, created_by FROM tickets WHERE id = ?').get(ticketId);
        if (!ticket) {
          return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });
        }

        if (!canAccessTicket(req.user, ticket)) {
          return res.status(403).json({ error: 'Brak dostępu do tego zgłoszenia.' });
        }

        const incomingFiles = [
          ...(req.files?.file || []),
          ...(req.files?.files || []),
        ];
        if (incomingFiles.length === 0) {
          return res.status(400).json({ error: 'Brak pliku do przesłania.' });
        }

        // Validate ALL files before saving any of them
        const validated = [];
        for (const file of incomingFiles) {
          const validation = validateUploadedFile(file);
          if (!validation.valid) {
            logAudit(db, {
              userId: req.user.id,
              action: 'security.upload_rejected',
              targetType: 'ticket',
              targetId: ticketId,
              ip: getClientIp(req),
              userAgent: req.headers['user-agent'],
              details: { filename: file?.originalname, reason: validation.message },
            });
            return res.status(400).json({ error: `${file?.originalname || 'Plik'}: ${validation.message}` });
          }
          validated.push({ file, validation });
        }

        const savedAttachments = [];
        for (const { file, validation } of validated) {
          const storedName = `${crypto.randomUUID()}${validation.ext}`;
          await storage.save(storedName, file.buffer);

          const result = db
            .prepare(`
              INSERT INTO ticket_attachments (ticket_id, uploaded_by, original_name, stored_name, mime_type, size_bytes)
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .run(ticketId, req.user.id, validation.safeName, storedName, file.mimetype, file.size);

          logAudit(db, {
            userId: req.user.id,
            action: 'ticket.attachment_uploaded',
            targetType: 'ticket',
            targetId: ticketId,
            ip: getClientIp(req),
            userAgent: req.headers['user-agent'],
            details: { filename: validation.safeName, sizeBytes: file.size, isImage: validation.isImage },
          });

          savedAttachments.push({
            id: Number(result.lastInsertRowid),
            originalName: validation.safeName,
            mimeType: file.mimetype,
            isImage: validation.isImage,
            sizeBytes: file.size,
            uploaderName: req.user.fullName,
            createdAt: new Date().toISOString(),
          });
        }

        db.prepare("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?").run(ticketId);

        return res.status(201).json({
          attachment: savedAttachments[0],
          attachments: savedAttachments,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/tickets/:id/attachments/:attachmentId', requireAuth, async (req, res, next) => {
    try {
      const ticketId = Number(req.params.id);
      const attachmentId = Number(req.params.attachmentId);
      if (!Number.isInteger(ticketId) || !Number.isInteger(attachmentId)) {
        return res.status(400).json({ error: 'Nieprawidłowe parametry.' });
      }

      const ticket = db.prepare('SELECT id, created_by FROM tickets WHERE id = ?').get(ticketId);
      if (!ticket) {
        return res.status(404).json({ error: 'Zgłoszenie nie zostało znalezione.' });
      }

      if (!canAccessTicket(req.user, ticket)) {
        return res.status(403).json({ error: 'Brak dostępu do tego załącznika.' });
      }

      const attachment = db
        .prepare('SELECT * FROM ticket_attachments WHERE id = ? AND ticket_id = ?')
        .get(attachmentId, ticketId);
      if (!attachment) {
        return res.status(404).json({ error: 'Załącznik nie został znaleziony.' });
      }

      if (!(await storage.exists(attachment.stored_name))) {
        return res.status(404).json({ error: 'Plik nie istnieje na serwerze.' });
      }

      const allowInline = req.query.inline === '1' && isSafeImageMime(attachment.mime_type);
      const safeFileName = attachment.original_name.replace(/["\\\r\n]/g, '_');

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Type', attachment.mime_type);
      res.setHeader(
        'Content-Disposition',
        allowInline ? `inline; filename="${safeFileName}"` : `attachment; filename="${safeFileName}"`
      );
      if (allowInline) {
        res.setHeader('Cache-Control', 'private, max-age=3600');
      }

      const buf = await storage.readBuffer(attachment.stored_name);
      return res.send(buf);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
