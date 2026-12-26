import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { recordAudit } from './audit.js';

export const ROLES = ['Admin', 'Operator', 'Viewer'];
export const ROLE_SET = new Set(ROLES);

const USERNAME_RE = /^[a-zA-Z0-9._@-]{3,32}$/;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 128;

// In-memory session map keyed by SHA-256 hash of opaque session token.
const sessions = new Map();

// Simple brute-force protection: key = ip|username -> array of failure epoch ms.
const failedLoginBuckets = new Map();
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

function getUsersFilePath() {
  return path.join(config.dataDir, 'users.json');
}

function ensureDataDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
}

export function loadUsers() {
  const filePath = getUsersFilePath();
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed.users) ? parsed.users : [];
}

function saveUsers(users) {
  ensureDataDir();
  const filePath = getUsersFilePath();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify({ users }, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function hasAdminUser() {
  return loadUsers().some((u) => u.role === 'Admin' && !u.disabled);
}

export function listPublicUsers() {
  return loadUsers().map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    createdAt: u.createdAt,
    passwordChangedAt: u.passwordChangedAt,
    disabled: Boolean(u.disabled),
  }));
}

export function validateUsername(username) {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    return 'Username must be 3–32 characters (letters, numbers, ., _, -, @).';
  }
  return null;
}

export function validatePassword(password, username = '') {
  if (typeof password !== 'string') {
    return 'Password must be a string.';
  }
  if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
    return `Password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.`;
  }
  if (username && password.toLowerCase() === username.toLowerCase()) {
    return 'Password must not match the username.';
  }
  return null;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], 'hex');
  const expected = Buffer.from(parts[5], 'hex');
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || salt.length === 0 || expected.length === 0) {
    return false;
  }
  const actual = crypto.scryptSync(password, salt, expected.length, { N: n, r, p });
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// Dummy hash so unknown usernames still take roughly constant scrypt verification time.
const DUMMY_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));

export function createUser({ username, password, role, actor = null, ip = null, isSetup = false }) {
  const userErr = validateUsername(username);
  if (userErr) return { ok: false, error: userErr };
  if (!ROLE_SET.has(role)) return { ok: false, error: 'Role must be Admin, Operator, or Viewer.' };
  const pwdErr = validatePassword(password, username);
  if (pwdErr) return { ok: false, error: pwdErr };

  const users = loadUsers();
  const normalized = username.toLowerCase();
  if (users.some((u) => u.username.toLowerCase() === normalized)) {
    return { ok: false, error: 'Username already exists.' };
  }

  const now = new Date().toISOString();
  const record = {
    id: `usr-${crypto.randomBytes(8).toString('hex')}`,
    username,
    role,
    passwordHash: hashPassword(password),
    createdAt: now,
    passwordChangedAt: now,
    disabled: false,
  };
  users.push(record);
  saveUsers(users);

  recordAudit({
    event: isSetup ? 'admin_setup' : 'user_created',
    username: actor?.username || (isSetup ? username : null),
    role: actor?.role || (isSetup ? role : null),
    channel: isSetup ? 'cli' : 'http',
    action: isSetup ? 'setup-admin' : `create_user:${username}:${role}`,
    reason: null,
    ip,
  });

  return {
    ok: true,
    user: {
      id: record.id,
      username: record.username,
      role: record.role,
      createdAt: record.createdAt,
      passwordChangedAt: record.passwordChangedAt,
      disabled: false,
    },
  };
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function isLoginRateLimited(ip, username) {
  const key = `${ip || 'unknown'}|${String(username || '').toLowerCase()}`;
  const now = Date.now();
  const recent = (failedLoginBuckets.get(key) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  failedLoginBuckets.set(key, recent);
  return recent.length >= LOGIN_MAX_FAILURES;
}

function recordLoginFailureBucket(ip, username) {
  const key = `${ip || 'unknown'}|${String(username || '').toLowerCase()}`;
  const now = Date.now();
  const recent = (failedLoginBuckets.get(key) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  recent.push(now);
  failedLoginBuckets.set(key, recent);
}

function clearLoginFailureBucket(ip, username) {
  const key = `${ip || 'unknown'}|${String(username || '').toLowerCase()}`;
  failedLoginBuckets.delete(key);
}

export function createSession(user) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const session = {
    tokenHash,
    userId: user.id,
    username: user.username,
    role: user.role,
    createdAt: now,
    lastActivityAt: now,
    expiresAt: Math.min(now + config.sessionIdleTimeoutMs, now + config.sessionMaxAgeMs),
    maxExpiresAt: now + config.sessionMaxAgeMs,
  };
  sessions.set(tokenHash, session);
  return { rawToken, session };
}

export function getPublicSessionInfo(session) {
  return {
    username: session.username,
    role: session.role,
    createdAt: session.createdAt,
    lastActivityAt: session.lastActivityAt,
    expiresAt: session.expiresAt,
    idleTimeoutMs: config.sessionIdleTimeoutMs,
  };
}

export function loginUser({ username, password, ip = null }) {
  const cleanUser = typeof username === 'string' ? username.trim() : '';

  if (isLoginRateLimited(ip, cleanUser)) {
    recordAudit({
      event: 'login_failed',
      username: cleanUser || null,
      channel: 'http',
      action: 'POST /api/auth/login',
      reason: 'rate_limited',
      ip,
    });
    return {
      ok: false,
      status: 429,
      error: 'Too many failed login attempts. Please wait a minute and try again.',
    };
  }

  const users = loadUsers();
  const user = users.find((u) => u.username.toLowerCase() === cleanUser.toLowerCase());

  if (!user) {
    // Constant-time dummy work to avoid user enumeration by latency.
    verifyPassword(typeof password === 'string' ? password : '', DUMMY_HASH);
    recordLoginFailureBucket(ip, cleanUser);
    recordAudit({
      event: 'login_failed',
      username: cleanUser || null,
      channel: 'http',
      action: 'POST /api/auth/login',
      reason: 'invalid_credentials',
      ip,
    });
    return { ok: false, status: 401, error: 'Invalid username or password.' };
  }

  if (user.disabled) {
    verifyPassword(typeof password === 'string' ? password : '', DUMMY_HASH);
    recordLoginFailureBucket(ip, cleanUser);
    recordAudit({
      event: 'login_failed',
      username: user.username,
      role: user.role,
      channel: 'http',
      action: 'POST /api/auth/login',
      reason: 'account_disabled',
      ip,
    });
    return { ok: false, status: 401, error: 'Invalid username or password.' };
  }

  const valid = verifyPassword(password, user.passwordHash);
  if (!valid) {
    recordLoginFailureBucket(ip, cleanUser);
    recordAudit({
      event: 'login_failed',
      username: user.username,
      role: user.role,
      channel: 'http',
      action: 'POST /api/auth/login',
      reason: 'invalid_credentials',
      ip,
    });
    return { ok: false, status: 401, error: 'Invalid username or password.' };
  }

  clearLoginFailureBucket(ip, cleanUser);
  const { rawToken, session } = createSession(user);
  recordAudit({
    event: 'login_success',
    username: user.username,
    role: user.role,
    channel: 'http',
    action: 'POST /api/auth/login',
    reason: null,
    ip,
  });

  return { ok: true, rawToken, session };
}

export function validateSessionToken(rawToken, { touch = true, ip = null } = {}) {
  if (!rawToken || typeof rawToken !== 'string') return { ok: false, reason: 'missing' };
  const tokenHash = hashToken(rawToken);
  const session = sessions.get(tokenHash);
  if (!session) return { ok: false, reason: 'invalid' };

  const now = Date.now();
  if (now >= session.expiresAt || now >= session.maxExpiresAt) {
    sessions.delete(tokenHash);
    recordAudit({
      event: 'session_expired',
      username: session.username,
      role: session.role,
      channel: 'session',
      action: 'validate',
      reason: now >= session.maxExpiresAt ? 'max_age_exceeded' : 'idle_timeout',
      ip,
    });
    return { ok: false, reason: 'expired', expiredSessionHash: tokenHash };
  }

  if (touch) {
    session.lastActivityAt = now;
    session.expiresAt = Math.min(now + config.sessionIdleTimeoutMs, session.maxExpiresAt);
  }
  return { ok: true, session };
}

export function revokeSessionByToken(rawToken, { ip = null, reason = 'logout' } = {}) {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = sessions.get(tokenHash);
  if (!session) return null;
  sessions.delete(tokenHash);
  recordAudit({
    event: 'logout',
    username: session.username,
    role: session.role,
    channel: 'http',
    action: 'POST /api/auth/logout',
    reason,
    ip,
  });
  return session;
}

export function revokeAllUserSessions(userId, exceptTokenHash = null) {
  const revokedHashes = [];
  for (const [hash, s] of sessions.entries()) {
    if (s.userId === userId && hash !== exceptTokenHash) {
      sessions.delete(hash);
      revokedHashes.push(hash);
    }
  }
  return revokedHashes;
}

export function sweepExpiredSessions() {
  const now = Date.now();
  const expiredHashes = [];
  for (const [hash, session] of sessions.entries()) {
    if (now >= session.expiresAt || now >= session.maxExpiresAt) {
      sessions.delete(hash);
      expiredHashes.push(hash);
      recordAudit({
        event: 'session_expired',
        username: session.username,
        role: session.role,
        channel: 'session',
        action: 'sweep',
        reason: now >= session.maxExpiresAt ? 'max_age_exceeded' : 'idle_timeout',
        ip: null,
      });
    }
  }
  return expiredHashes;
}

export function changePassword({ session, currentPassword, newPassword, ip = null }) {
  const users = loadUsers();
  const user = users.find((u) => u.id === session.userId);
  if (!user) {
    return { ok: false, status: 404, error: 'Account not found.' };
  }

  if (!verifyPassword(currentPassword, user.passwordHash)) {
    recordAudit({
      event: 'password_change_failed',
      username: user.username,
      role: user.role,
      channel: 'http',
      action: 'POST /api/auth/change-password',
      reason: 'invalid_current_password',
      ip,
    });
    return { ok: false, status: 401, error: 'Current password is incorrect.' };
  }

  const pwdErr = validatePassword(newPassword, user.username);
  if (pwdErr) {
    return { ok: false, status: 400, error: pwdErr };
  }

  if (verifyPassword(newPassword, user.passwordHash)) {
    return { ok: false, status: 400, error: 'New password must be different from current password.' };
  }

  user.passwordHash = hashPassword(newPassword);
  user.passwordChangedAt = new Date().toISOString();
  saveUsers(users);

  // Rotate current session token and revoke all other sessions for this user.
  const revokedHashes = revokeAllUserSessions(user.id, null);
  const { rawToken: newRawToken, session: newSession } = createSession(user);

  recordAudit({
    event: 'password_changed',
    username: user.username,
    role: user.role,
    channel: 'http',
    action: 'POST /api/auth/change-password',
    reason: null,
    ip,
  });

  return { ok: true, newRawToken, newSession, revokedHashes };
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function formatSessionCookie(rawToken, maxAgeSeconds) {
  const parts = [
    `${config.sessionCookieName}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (config.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

export function formatClearSessionCookie() {
  const parts = [
    `${config.sessionCookieName}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (config.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

// Role permission matrix enforced strictly on the server.
const WS_ROLE_PERMISSIONS = {
  'system.ping': new Set(['Admin', 'Operator', 'Viewer']),
  'telemetry.request': new Set(['Admin', 'Operator', 'Viewer']),
  'control.estop': new Set(['Admin', 'Operator', 'Viewer']), // Safety override allowed per docs/messages.md
  'control.stop': new Set(['Admin', 'Operator']),
  'control.move': new Set(['Admin', 'Operator']),
  'control.estop_reset': new Set(['Admin', 'Operator']),
  'mode.set': new Set(['Admin', 'Operator']),
};

export function isRoleAllowedForWsCommand(role, commandType) {
  const allowed = WS_ROLE_PERMISSIONS[commandType];
  if (!allowed) return false;
  return allowed.has(role);
}

export function canRoleHoldControl(role) {
  return role === 'Admin' || role === 'Operator';
}
