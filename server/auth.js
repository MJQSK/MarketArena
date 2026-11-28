'use strict';

const crypto = require('node:crypto');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function uid(prefix = '') {
  const raw = crypto.randomBytes(9).toString('base64url');
  return prefix ? `${prefix}_${raw}` : raw;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    createdAt: row.created_at,
  };
}

function registerUser(db, { username, displayName, password, role = 'student' }) {
  const cleanUser = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (cleanUser.length < 2 || cleanUser.length > 32) {
    throw new Error('Username must be 2–32 characters (letters, numbers, ., _, -).');
  }
  const cleanDisplay = String(displayName || username || '').trim().slice(0, 48);
  if (cleanDisplay.length < 2) throw new Error('Classroom nickname must be at least 2 characters.');
  if (!password || String(password).length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  const safeRole = role === 'host' || role === 'teacher' ? 'host' : 'student';

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
  if (existing) {
    throw new Error('That username is already taken. Try signing in or pick another handle.');
  }

  const id = uid('usr');
  const now = Date.now();
  db.prepare(
    'INSERT INTO users (id, username, display_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, cleanUser, cleanDisplay, safeRole, hashPassword(password), now);

  const user = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  const session = createSession(db, id);
  return { user, token: session.token };
}

function loginUser(db, { username, password }) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUser);
  if (!row || !verifyPassword(password || '', row.password_hash)) {
    throw new Error('Invalid username or password.');
  }
  const session = createSession(db, row.id);
  return { user: sanitizeUser(row), token: session.token };
}

function createSession(db, userId) {
  const token = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    expiresAt
  );
  return { token, expiresAt };
}

function getUserByToken(db, token) {
  if (!token) return null;
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`
    )
    .get(token, now);
  return sanitizeUser(row);
}

function deleteSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function deleteUserAccount(db, userId) {
  if (!userId) return { ok: false };
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  return { ok: true };
}

module.exports = {
  uid,
  hashPassword,
  verifyPassword,
  sanitizeUser,
  registerUser,
  loginUser,
  createSession,
  getUserByToken,
  deleteSession,
  deleteUserAccount,
};
