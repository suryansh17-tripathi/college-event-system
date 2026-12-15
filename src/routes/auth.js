const express = require('express');
const bcrypt = require('bcryptjs');
const { getDb } = require('../db/database');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * POST /api/auth/student/signup
 * Register a new student account.
 */
router.post('/student/signup', (req, res) => {
  const { roll_no, name, email, department, password } = req.body || {};

  const cleanRollNo = typeof roll_no === 'string' ? roll_no.trim().toUpperCase() : '';
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanDepartment = typeof department === 'string' ? department.trim() : '';

  if (!cleanRollNo || !cleanName || !cleanEmail || !cleanDepartment || !password) {
    return res.status(400).json({
      error: 'All fields are required: Roll No, Name, Email, Department, and Password.'
    });
  }

  if (!EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const db = getDb();

  const existingRoll = db
    .prepare('SELECT id FROM students WHERE roll_no = ?')
    .get(cleanRollNo);
  if (existingRoll) {
    return res.status(409).json({ error: 'A student with this Roll No is already registered.' });
  }

  const existingEmail = db
    .prepare('SELECT id FROM students WHERE email = ?')
    .get(cleanEmail);
  if (existingEmail) {
    return res.status(409).json({ error: 'A student with this Email is already registered.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);

  const result = db
    .prepare(
      'INSERT INTO students (roll_no, name, email, department, password_hash) VALUES (?, ?, ?, ?, ?)'
    )
    .run(cleanRollNo, cleanName, cleanEmail, cleanDepartment, passwordHash);

  const user = {
    id: Number(result.lastInsertRowid),
    role: 'student',
    roll_no: cleanRollNo,
    name: cleanName,
    email: cleanEmail,
    department: cleanDepartment
  };

  const token = signToken(user);
  return res.status(201).json({
    message: 'Student account created successfully.',
    token,
    user
  });
});

/**
 * POST /api/auth/student/login
 * Authenticate a student by email or roll number + password.
 */
router.post('/student/login', (req, res) => {
  const { identifier, email, roll_no, password } = req.body || {};
  const loginId = (identifier || email || roll_no || '').toString().trim();

  if (!loginId || !password) {
    return res.status(400).json({ error: 'Email/Roll No and Password are required.' });
  }

  const db = getDb();
  const student = db
    .prepare(
      `SELECT id, roll_no, name, email, department, password_hash
       FROM students
       WHERE email = ? OR roll_no = ?`
    )
    .get(loginId.toLowerCase(), loginId.toUpperCase());

  if (!student || !bcrypt.compareSync(password, student.password_hash)) {
    return res.status(401).json({ error: 'Invalid student credentials.' });
  }

  const user = {
    id: student.id,
    role: 'student',
    roll_no: student.roll_no,
    name: student.name,
    email: student.email,
    department: student.department
  };

  const token = signToken(user);
  return res.json({
    message: 'Login successful.',
    token,
    user
  });
});

/**
 * POST /api/auth/admin/login
 * Separate login endpoint for administrators.
 */
router.post('/admin/login', (req, res) => {
  const { username, email, identifier, password } = req.body || {};
  const loginId = (username || email || identifier || '').toString().trim();

  if (!loginId || !password) {
    return res.status(400).json({ error: 'Admin username/email and password are required.' });
  }

  const db = getDb();
  const admin = db
    .prepare(
      `SELECT id, username, name, email, password_hash
       FROM admins
       WHERE username = ? OR email = ?`
    )
    .get(loginId, loginId.toLowerCase());

  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }

  const user = {
    id: admin.id,
    role: 'admin',
    username: admin.username,
    name: admin.name,
    email: admin.email
  };

  const token = signToken(user);
  return res.json({
    message: 'Admin login successful.',
    token,
    user
  });
});

/**
 * GET /api/auth/me
 * Return the currently authenticated student or admin profile.
 */
router.get('/me', requireAuth, (req, res) => {
  const db = getDb();

  if (req.user.role === 'admin') {
    const admin = db
      .prepare('SELECT id, username, name, email FROM admins WHERE id = ?')
      .get(req.user.id);
    if (!admin) {
      return res.status(401).json({ error: 'Admin account not found.' });
    }
    return res.json({ user: { ...admin, role: 'admin' } });
  }

  const student = db
    .prepare('SELECT id, roll_no, name, email, department FROM students WHERE id = ?')
    .get(req.user.id);
  if (!student) {
    return res.status(401).json({ error: 'Student account not found.' });
  }
  return res.json({ user: { ...student, role: 'student' } });
});

module.exports = router;
