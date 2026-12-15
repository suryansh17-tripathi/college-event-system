const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'college-event-system-dev-secret-2026';
const TOKEN_EXPIRY = '24h';

/**
 * Sign a JWT payload for a student or admin user.
 * @param {{ id: number, role: 'student' | 'admin', name: string, email: string }} payload
 * @returns {string}
 */
function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
}

/**
 * Extract Bearer token from the Authorization header.
 * @param {import('express').Request} req
 * @returns {string | null}
 */
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

/**
 * Populate req.user if a valid Bearer token is present; ignore if absent/invalid.
 */
function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next();
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
  } catch {
    req.user = undefined;
  }
  return next();
}

/**
 * Require any valid authenticated user (student or admin).
 */
function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session. Please log in again.' });
  }
}

/**
 * Require an authenticated student role.
 */
function requireStudent(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'student') {
      return res.status(403).json({ error: 'Student account required for this action.' });
    }
    return next();
  });
}

/**
 * Require an authenticated admin role.
 */
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator privileges required.' });
    }
    return next();
  });
}

module.exports = {
  signToken,
  optionalAuth,
  requireAuth,
  requireStudent,
  requireAdmin
};
