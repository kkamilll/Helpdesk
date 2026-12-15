export function createNotification(db, { userId, type, title, message, ticketId = null }) {
  if (!userId) return;
  try {
    db.prepare(`
      INSERT INTO notifications (user_id, type, title, message, ticket_id, is_read)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(userId, type, String(title).slice(0, 140), String(message).slice(0, 400), ticketId);
  } catch (err) {
    console.error('[NOTIF_ERROR]', err.message);
  }
}
