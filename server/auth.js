'use strict';

const crypto = require('node:crypto');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_PASSWORD_LEN = 128;

// Precomputed dummy scrypt hash to prevent username-enumeration timing differences on login
const DUMMY_HASH = (() => {
  const salt = '00112233445566778899aabbccddeeff';
  const derived = crypto.scryptSync('dummy-timing-guard', salt, 64).toString('hex');
  return `${salt}:${derived}`;
})();

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function safeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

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
  const pw = String(password || '');
  if (pw.length > MAX_PASSWORD_LEN || !stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(pw, salt, 64);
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

function registerUser(db, { username, displayName, password, role = 'student', hostInviteCode = '' }, { allowHostRole = false } = {}) {
  const cleanUser = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (cleanUser.length < 2 || cleanUser.length > 32) {
    throw new Error('Username must be 2-32 characters (letters, numbers, ., _, -).');
  }
  const cleanDisplay = String(displayName || username || '').trim().slice(0, 48);
  if (cleanDisplay.length < 2) throw new Error('Classroom nickname must be at least 2 characters.');
  const pwStr = String(password || '');
  if (pwStr.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  if (pwStr.length > MAX_PASSWORD_LEN) {
    throw new Error(`Password must be at most ${MAX_PASSWORD_LEN} characters.`);
  }
  let safeRole = 'student';
  if (role === 'host' || role === 'teacher') {
    const configuredInvite = process.env.MARKETARENA_HOST_INVITE_CODE || '';
    if (allowHostRole) {
      safeRole = 'host';
    } else if (configuredInvite && safeEqualStr(hostInviteCode, configuredInvite)) {
      safeRole = 'host';
    } else if (!configuredInvite && process.env.NODE_ENV !== 'production') {
      safeRole = 'host';
    } else {
      throw new Error('Host registration requires a valid teacher invite code. Register as a Student instead.');
    }
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
  if (existing) {
    throw new Error('That username is already taken. Try signing in or pick another handle.');
  }

  const id = uid('usr');
  const now = Date.now();
  db.prepare(
    'INSERT INTO users (id, username, display_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, cleanUser, cleanDisplay, safeRole, hashPassword(pwStr), now);

  const user = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  const session = createSession(db, id);
  return { user, token: session.token };
}

function loginUser(db, { username, password }) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUser);
  const pwOk = verifyPassword(password || '', row ? row.password_hash : DUMMY_HASH);
  if (!row || !pwOk) {
    throw new Error('Invalid username or password.');
  }
  const session = createSession(db, row.id);
  return { user: sanitizeUser(row), token: session.token };
}

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    tokenHash,
    userId,
    now,
    expiresAt
  );
  return { token, expiresAt };
}

function getUserByToken(db, token) {
  if (!token || typeof token !== 'string') return null;
  const now = Date.now();
  const tokenHash = hashSessionToken(token);
  const isHexDigest = /^[a-f0-9]{64}$/i.test(token);
  const row = isHexDigest
    ? db
        .prepare(
          `SELECT u.* FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token = ? AND s.expires_at > ?`
        )
        .get(tokenHash, now)
    : db
        .prepare(
          `SELECT u.* FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE (s.token = ? OR s.token = ?) AND s.expires_at > ?`
        )
        .get(tokenHash, token, now);
  return sanitizeUser(row);
}

function deleteSession(db, token) {
  if (!token || typeof token !== 'string') return;
  const tokenHash = hashSessionToken(token);
  if (/^[a-f0-9]{64}$/i.test(token)) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE token = ? OR token = ?').run(tokenHash, token);
  }
}

function cleanupExpiredSessions(db, now = Date.now()) {
  const res = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  return res.changes || 0;
}

function deleteUserAccount(db, userId, { force = false } = {}) {
  if (!userId) return { ok: false };
  if (!force) {
    const owned = db.prepare('SELECT COUNT(*) AS c FROM games WHERE creator_id = ?').get(userId).c;
    if (owned > 0) {
      throw new Error('You still host active/saved competitions. Delete those competitions in the Host panel first before deleting your account.');
    }
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  return { ok: true };
}

module.exports = {
  uid,
  hashPassword,
  verifyPassword,
  hashSessionToken,
  sanitizeUser,
  registerUser,
  loginUser,
  createSession,
  getUserByToken,
  deleteSession,
  cleanupExpiredSessions,
  deleteUserAccount,
};
