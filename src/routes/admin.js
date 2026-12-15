const express = require('express');
const { getDb } = require('../db/database');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Protect all admin routes
router.use(requireAdmin);

/**
 * Validate and normalize event payload for create/update.
 * @param {object} body
 * @returns {{ error?: string, data?: object }}
 */
function validateEventPayload(body) {
  const {
    title,
    description,
    category,
    venue,
    event_date,
    event_time,
    total_seats,
    organizer
  } = body || {};

  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanDescription = typeof description === 'string' ? description.trim() : '';
  const cleanCategory = typeof category === 'string' ? category.trim() : '';
  const cleanVenue = typeof venue === 'string' ? venue.trim() : '';
  const cleanDate = typeof event_date === 'string' ? event_date.trim() : '';
  const cleanTime = typeof event_time === 'string' ? event_time.trim() : '';
  const cleanOrganizer =
    typeof organizer === 'string' && organizer.trim() ? organizer.trim() : 'Student Council';
  const parsedSeats = Number.parseInt(total_seats, 10);

  if (!cleanTitle || !cleanDescription || !cleanCategory || !cleanVenue || !cleanDate || !cleanTime) {
    return {
      error: 'Title, description, category, venue, date, and time are all required.'
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { error: 'Event date must be in YYYY-MM-DD format.' };
  }

  if (!Number.isInteger(parsedSeats) || parsedSeats < 1) {
    return { error: 'Total seats must be a whole number of at least 1.' };
  }

  return {
    data: {
      title: cleanTitle,
      description: cleanDescription,
      category: cleanCategory,
      venue: cleanVenue,
      event_date: cleanDate,
      event_time: cleanTime,
      total_seats: parsedSeats,
      organizer: cleanOrganizer
    }
  };
}

/**
 * Escape a cell value for RFC 4180 CSV and guard against spreadsheet formula injection.
 * @param {unknown} value
 * @returns {string}
 */
function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * GET /api/admin/events
 * Return all events with registration counts and admin dashboard summary metrics.
 */
router.get('/events', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
         e.*,
         COUNT(r.id) AS registered_count,
         MAX(0, e.total_seats - COUNT(r.id)) AS remaining_seats
       FROM events e
       LEFT JOIN registrations r ON r.event_id = e.id
       GROUP BY e.id
       ORDER BY e.event_date ASC, e.event_time ASC, e.id ASC`
    )
    .all();

  const events = rows.map((row) => ({
    ...row,
    registered_count: Number(row.registered_count),
    remaining_seats: Number(row.remaining_seats)
  }));

  const stats = events.reduce(
    (acc, evt) => {
      acc.totalEvents += 1;
      acc.totalRegistrations += evt.registered_count;
      acc.totalCapacity += evt.total_seats;
      acc.remainingSeats += evt.remaining_seats;
      if (evt.remaining_seats === 0) {
        acc.fullEvents += 1;
      }
      return acc;
    },
    {
      totalEvents: 0,
      totalRegistrations: 0,
      totalCapacity: 0,
      remainingSeats: 0,
      fullEvents: 0
    }
  );

  return res.json({ events, stats });
});

/**
 * POST /api/admin/events
 * Create a new event.
 */
router.post('/events', (req, res) => {
  const { error, data } = validateEventPayload(req.body);
  if (error) {
    return res.status(400).json({ error });
  }

  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO events (title, description, category, venue, event_date, event_time, total_seats, organizer)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.title,
      data.description,
      data.category,
      data.venue,
      data.event_date,
      data.event_time,
      data.total_seats,
      data.organizer
    );

  const created = db
    .prepare('SELECT * FROM events WHERE id = ?')
    .get(Number(result.lastInsertRowid));

  return res.status(201).json({
    message: 'Event created successfully.',
    event: {
      ...created,
      registered_count: 0,
      remaining_seats: created.total_seats
    }
  });
});

/**
 * PUT /api/admin/events/:id
 * Update an existing event. Prevents lowering total_seats below current registrations.
 */
router.put('/events/:id', (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const { error, data } = validateEventPayload(req.body);
  if (error) {
    return res.status(400).json({ error });
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!existing) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const regCountRow = db
    .prepare('SELECT COUNT(*) AS count FROM registrations WHERE event_id = ?')
    .get(eventId);
  const currentRegistered = Number(regCountRow.count);

  if (data.total_seats < currentRegistered) {
    return res.status(400).json({
      error: `Total seats cannot be reduced below currently registered students (${currentRegistered}).`
    });
  }

  db.prepare(
    `UPDATE events
     SET title = ?, description = ?, category = ?, venue = ?, event_date = ?, event_time = ?, total_seats = ?, organizer = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    data.title,
    data.description,
    data.category,
    data.venue,
    data.event_date,
    data.event_time,
    data.total_seats,
    data.organizer,
    eventId
  );

  const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  return res.json({
    message: 'Event updated successfully.',
    event: {
      ...updated,
      registered_count: currentRegistered,
      remaining_seats: Math.max(0, updated.total_seats - currentRegistered)
    }
  });
});

/**
 * DELETE /api/admin/events/:id
 * Delete an event and its associated registrations.
 */
router.delete('/events/:id', (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const db = getDb();
  const result = db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  return res.json({ message: 'Event deleted successfully.' });
});

/**
 * GET /api/admin/events/:id/registrations
 * Fetch the registered students list for a specific event.
 */
router.get('/events/:id/registrations', (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const registrations = db
    .prepare(
      `SELECT
         r.id AS registration_id,
         r.registered_at,
         s.id AS student_id,
         s.roll_no,
         s.name,
         s.email,
         s.department
       FROM registrations r
       INNER JOIN students s ON s.id = r.student_id
       WHERE r.event_id = ?
       ORDER BY r.registered_at ASC, r.id ASC`
    )
    .all(eventId);

  return res.json({
    event: {
      ...event,
      registered_count: registrations.length,
      remaining_seats: Math.max(0, event.total_seats - registrations.length)
    },
    registrations
  });
});

/**
 * GET /api/admin/events/:id/registrations/export
 * Export registered students for a specific event as a downloadable CSV file.
 */
router.get('/events/:id/registrations/export', (req, res) => {
  const eventId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return res.status(400).json({ error: 'Invalid event ID.' });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const registrations = db
    .prepare(
      `SELECT
         s.roll_no,
         s.name,
         s.email,
         s.department,
         r.registered_at
       FROM registrations r
       INNER JOIN students s ON s.id = r.student_id
       WHERE r.event_id = ?
       ORDER BY r.registered_at ASC, r.id ASC`
    )
    .all(eventId);

  const headers = ['S.No', 'Roll No', 'Name', 'Email', 'Department', 'Registered At'];
  const lines = [headers.join(',')];

  registrations.forEach((row, idx) => {
    const cells = [
      idx + 1,
      row.roll_no,
      row.name,
      row.email,
      row.department,
      row.registered_at
    ].map(escapeCsvCell);
    lines.push(cells.join(','));
  });

  const slug = event.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'event';

  const filename = `event-${event.id}-${slug}-registrations.csv`;
  const csvContent = lines.join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(csvContent);
});

module.exports = router;
