const express = require('express');
const { getDb } = require('../db/database');
const { optionalAuth, requireStudent } = require('../middleware/auth');

const router = express.Router();

/**
 * Return local YYYY-MM-DD date string for filtering upcoming events.
 * @returns {string}
 */
function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Fetch an event row with computed registration and remaining seat counts.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} eventId
 */
function getEventWithCounts(db, eventId) {
  return db
    .prepare(
      `SELECT
         e.*,
         COUNT(r.id) AS registered_count,
         MAX(0, e.total_seats - COUNT(r.id)) AS remaining_seats
       FROM events e
       LEFT JOIN registrations r ON r.event_id = e.id
       WHERE e.id = ?
       GROUP BY e.id`
    )
    .get(eventId);
}

/**
 * GET /api/events
 * List upcoming events with search, category filter, and remaining seats.
 */
router.get('/', optionalAuth, (req, res) => {
  const { search = '', category = '', includePast = 'false' } = req.query;
  const db = getDb();

  const conditions = [];
  const params = [];

  if (includePast !== 'true') {
    conditions.push('e.event_date >= ?');
    params.push(getTodayDateString());
  }

  const cleanCategory = category.toString().trim();
  if (cleanCategory && cleanCategory.toLowerCase() !== 'all') {
    conditions.push('LOWER(e.category) = LOWER(?)');
    params.push(cleanCategory);
  }

  const cleanSearch = search.toString().trim();
  if (cleanSearch) {
    const pattern = `%${cleanSearch}%`;
    conditions.push(
      '(e.title LIKE ? OR e.description LIKE ? OR e.venue LIKE ? OR e.organizer LIKE ? OR e.category LIKE ?)'
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const events = db
    .prepare(
      `SELECT
         e.*,
         COUNT(r.id) AS registered_count,
         MAX(0, e.total_seats - COUNT(r.id)) AS remaining_seats
       FROM events e
       LEFT JOIN registrations r ON r.event_id = e.id
       ${whereClause}
       GROUP BY e.id
       ORDER BY e.event_date ASC, e.event_time ASC, e.id ASC`
    )
    .all(...params);

  let registeredEventIds = new Set();
  if (req.user && req.user.role === 'student') {
    const rows = db
      .prepare('SELECT event_id FROM registrations WHERE student_id = ?')
      .all(req.user.id);
    registeredEventIds = new Set(rows.map((row) => row.event_id));
  }

  const enrichedEvents = events.map((evt) => ({
    ...evt,
    registered_count: Number(evt.registered_count),
    remaining_seats: Number(evt.remaining_seats),
    is_registered: registeredEventIds.has(evt.id)
  }));

  const categories = db
    .prepare('SELECT DISTINCT category FROM events ORDER BY category ASC')
    .all()
    .map((row) => row.category);

  return res.json({ events: enrichedEvents, categories });
});

/**
 * GET /api/events/my/registrations
 * List all events the logged-in student is registered for.
 */
router.get('/my/registrations', requireStudent, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
         e.*,
         my_reg.registered_at,
         (SELECT COUNT(*) FROM registrations r2 WHERE r2.event_id = e.id) AS registered_count,
         MAX(0, e.total_seats - (SELECT COUNT(*) FROM registrations r2 WHERE r2.event_id = e.id)) AS remaining_seats
       FROM registrations my_reg
       INNER JOIN events e ON e.id = my_reg.event_id
       WHERE my_reg.student_id = ?
       ORDER BY e.event_date ASC, e.event_time ASC`
    )
    .all(req.user.id);

  const registrations = rows.map((row) => ({
    ...row,
    registered_count: Number(row.registered_count),
    remaining_seats: Number(row.remaining_seats),
    is_registered: true
  }));

  return res.json({ registrations });
});

/**
 * GET /api/events/:id
 * Fetch a single event with remaining seat count.
 */
router.get('/:id', optionalAuth, (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const db = getDb();
  const evt = getEventWithCounts(db, eventId);
  if (!evt) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  let isRegistered = false;
  if (req.user && req.user.role === 'student') {
    const reg = db
      .prepare('SELECT id FROM registrations WHERE event_id = ? AND student_id = ?')
      .get(eventId, req.user.id);
    isRegistered = Boolean(reg);
  }

  return res.json({
    event: {
      ...evt,
      registered_count: Number(evt.registered_count),
      remaining_seats: Number(evt.remaining_seats),
      is_registered: isRegistered
    }
  });
});

/**
 * POST /api/events/:id/register
 * Register the authenticated student for an event.
 * Prevents duplicate registrations and blocks registration when seats are full.
 */
router.post('/:id/register', requireStudent, (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const db = getDb();

  // Serialize check-and-insert in an immediate transaction to prevent race conditions
  db.exec('BEGIN IMMEDIATE');
  try {
    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
    if (!event) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Event not found.' });
    }

    const existing = db
      .prepare('SELECT id FROM registrations WHERE event_id = ? AND student_id = ?')
      .get(eventId, req.user.id);
    if (existing) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'You are already registered for this event.' });
    }

    const countRow = db
      .prepare('SELECT COUNT(*) AS count FROM registrations WHERE event_id = ?')
      .get(eventId);
    const currentCount = Number(countRow.count);

    if (currentCount >= event.total_seats) {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: 'Registration closed: all seats for this event are currently full.'
      });
    }

    const insertResult = db
      .prepare('INSERT INTO registrations (event_id, student_id) VALUES (?, ?)')
      .run(eventId, req.user.id);

    db.exec('COMMIT');

    const updated = getEventWithCounts(db, eventId);
    return res.status(201).json({
      message: `Successfully registered for "${event.title}".`,
      registration_id: Number(insertResult.lastInsertRowid),
      event: {
        ...updated,
        registered_count: Number(updated.registered_count),
        remaining_seats: Number(updated.remaining_seats),
        is_registered: true
      }
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if transaction was already closed
    }
    throw err;
  }
});

/**
 * DELETE /api/events/:id/register
 * Allow an authenticated student to cancel their registration, freeing a seat.
 */
router.delete('/:id/register', requireStudent, (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const db = getDb();
  const result = db
    .prepare('DELETE FROM registrations WHERE event_id = ? AND student_id = ?')
    .run(eventId, req.user.id);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Registration not found for this event.' });
  }

  const updated = getEventWithCounts(db, eventId);
  return res.json({
    message: 'Registration cancelled successfully.',
    event: updated
      ? {
          ...updated,
          registered_count: Number(updated.registered_count),
          remaining_seats: Number(updated.remaining_seats),
          is_registered: false
        }
      : null
  });
});

module.exports = router;
