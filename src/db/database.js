const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const DEFAULT_DB_PATH = path.join(__dirname, 'college_events.db');

let dbInstance = null;

/**
 * Create tables and indexes if they do not exist.
 * @param {DatabaseSync} db
 */
function createSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      roll_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      department TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      venue TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL,
      total_seats INTEGER NOT NULL CHECK(total_seats >= 1),
      organizer TEXT NOT NULL DEFAULT 'Student Council',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      registered_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(event_id, student_id)
    );

    CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date);
    CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);
    CREATE INDEX IF NOT EXISTS idx_registrations_event ON registrations(event_id);
    CREATE INDEX IF NOT EXISTS idx_registrations_student ON registrations(student_id);
  `);
}

/**
 * Seed 1 admin account, 2 demo students, 4 sample events, and initial sample registrations.
 * Runs idempotently when corresponding tables are empty.
 * @param {DatabaseSync} db
 */
function seedDatabase(db) {
  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  if (adminCount === 0) {
    const adminHash = bcrypt.hashSync('Admin@123', 10);
    db.prepare(
      'INSERT INTO admins (username, name, email, password_hash) VALUES (?, ?, ?, ?)'
    ).run('admin', 'Campus Events Admin', 'admin@college.edu', adminHash);
  }

  const studentCount = db.prepare('SELECT COUNT(*) AS count FROM students').get().count;
  if (studentCount === 0) {
    const studentHash = bcrypt.hashSync('Student@123', 10);
    const insertStudent = db.prepare(
      'INSERT INTO students (roll_no, name, email, department, password_hash) VALUES (?, ?, ?, ?, ?)'
    );
    insertStudent.run(
      'CS2024001',
      'Aarav Sharma',
      'aarav.sharma@college.edu',
      'Computer Science',
      studentHash
    );
    insertStudent.run(
      'EC2024014',
      'Priya Nair',
      'priya.nair@college.edu',
      'Electronics & Communication',
      studentHash
    );
  }

  const eventCount = db.prepare('SELECT COUNT(*) AS count FROM events').get().count;
  if (eventCount === 0) {
    const insertEvent = db.prepare(`
      INSERT INTO events (title, description, category, venue, event_date, event_time, total_seats, organizer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const sampleEvents = [
      [
        'Annual AI & Robotics Hackathon',
        'A 24-hour collegiate innovation sprint where student teams build autonomous systems, generative AI tools, and smart campus prototypes with mentorship from industry engineers.',
        'Technical',
        'Main Auditorium, Block A',
        '2026-12-22',
        '09:30',
        60,
        'IEEE Student Branch'
      ],
      [
        'Full-Stack Cloud & DevOps Bootcamp',
        'Hands-on workshop covering containerization, CI/CD pipelines, REST API hardening, and deploying scalable web applications to modern cloud infrastructure.',
        'Workshop',
        'Seminar Hall 2, CS Block',
        '2026-12-28',
        '14:00',
        35,
        'Campus Coding Club'
      ],
      [
        'Rhythm & Resonance Cultural Fest',
        'An evening showcase of collegiate music bands, classical and contemporary dance troupes, stage theatre, and acoustic solo performances under the stars.',
        'Cultural',
        'Open Air Amphitheatre',
        '2027-01-08',
        '17:30',
        120,
        'Cultural Committee'
      ],
      [
        'Inter-Departmental Badminton Open',
        'Knockout singles and doubles badminton tournament open to all undergraduate and postgraduate departments. Rackets and shuttlecocks provided at court.',
        'Sports',
        'Indoor Sports Complex',
        '2027-01-14',
        '08:30',
        24,
        'Sports Council'
      ]
    ];

    for (const evt of sampleEvents) {
      insertEvent.run(...evt);
    }

    // Seed initial registrations for the 2 demo students so seat counts and admin roster are populated immediately
    const aarav = db.prepare('SELECT id FROM students WHERE roll_no = ?').get('CS2024001');
    const priya = db.prepare('SELECT id FROM students WHERE roll_no = ?').get('EC2024014');
    const events = db.prepare('SELECT id FROM events ORDER BY id ASC').all();

    if (aarav && priya && events.length >= 3) {
      const insertReg = db.prepare(
        'INSERT OR IGNORE INTO registrations (event_id, student_id) VALUES (?, ?)'
      );
      insertReg.run(events[0].id, aarav.id);
      insertReg.run(events[0].id, priya.id);
      insertReg.run(events[1].id, aarav.id);
      insertReg.run(events[2].id, priya.id);
    }
  }
}

/**
 * Initialize and return the singleton SQLite database connection.
 * @param {string} [dbPath]
 * @returns {DatabaseSync}
 */
function initDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  createSchema(db);
  seedDatabase(db);
  dbInstance = db;
  return db;
}

/**
 * Retrieve the active database instance, initializing default DB if needed.
 * @returns {DatabaseSync}
 */
function getDb() {
  if (!dbInstance) {
    return initDatabase(process.env.DB_PATH || DEFAULT_DB_PATH);
  }
  return dbInstance;
}

/**
 * Close the active database connection (useful in test cleanup).
 */
function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = {
  initDatabase,
  getDb,
  closeDb,
  DEFAULT_DB_PATH
};
