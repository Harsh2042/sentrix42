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
    isRoot: Boolean(u.isRoot),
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

export function createUser({ username, password, role, actor = null, ip = null, isSetup = false, isRoot = false }) {
  const userErr = validateUsername(username);
  if (userErr) return { ok: false, status: 400, error: userErr };
  if (!ROLE_SET.has(role)) return { ok: false, status: 400, error: 'Role must be Admin, Operator, or Viewer.' };
  if (!isSetup && role === 'Admin' && !actor?.isRoot) {
    recordAudit({
      event: 'rejected_action',
      username: actor?.username || null,
      role: actor?.role || null,
      channel: 'http',
      action: `create_user:${username}:Admin`,
      reason: 'only_root_can_create_admin',
      ip,
    });
    return { ok: false, status: 403, error: 'Only the root Admin account can create an Admin account.' };
  }
  const pwdErr = validatePassword(password, username);
  if (pwdErr) return { ok: false, status: 400, error: pwdErr };

  const users = loadUsers();
  const normalized = username.toLowerCase();
  if (users.some((u) => u.username.toLowerCase() === normalized)) {
    return { ok: false, status: 409, error: 'Username already exists.' };
  }

  const rootFlag = Boolean(isSetup && isRoot && role === 'Admin');
  const now = new Date().toISOString();
  const record = {
    id: `usr-${crypto.randomBytes(8).toString('hex')}`,
    username,
    role,
    isRoot: rootFlag,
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
    action: isSetup ? (rootFlag ? 'setup-root-admin' : `cli_create_user:${username}:${role}`) : `create_user:${username}:${role}`,
    reason: null,
    ip,
  });

  return {
    ok: true,
    user: {
      id: record.id,
      username: record.username,
      role: record.role,
      isRoot: Boolean(record.isRoot),
      createdAt: record.createdAt,
      passwordChangedAt: record.passwordChangedAt,
      disabled: false,
    },
  };
}

function checkCanManageTargetUser(actor, target, action, ip) {
  if (!actor || actor.role !== 'Admin') {
    return { ok: false, status: 403, error: 'Admin role required.' };
  }
  if (target.isRoot && actor.userId !== target.id) {
    recordAudit({
      event: 'rejected_action',
      username: actor.username,
      role: actor.role,
      channel: 'http',
      action,
      reason: 'cannot_modify_root_account',
      ip,
    });
    return { ok: false, status: 403, error: 'The root Admin account cannot be modified, disabled, demoted, deleted, or reset by another account.' };
  }
  if (target.role === 'Admin' && target.id !== actor.userId && !actor.isRoot) {
    recordAudit({
      event: 'rejected_action',
      username: actor.username,
      role: actor.role,
      channel: 'http',
      action,
      reason: 'only_root_can_manage_other_admins',
      ip,
    });
    return { ok: false, status: 403, error: 'Only the root Admin account can manage another Admin account.' };
  }
  return { ok: true };
}

export function updateUser({ userId, role, disabled, actor, ip = null }) {
  const users = loadUsers();
  const target = users.find((u) => u.id === userId);
  if (!target) return { ok: false, status: 404, error: 'Account not found.' };

  const perm = checkCanManageTargetUser(actor, target, `update_user:${target.username}`, ip);
  if (!perm.ok) return perm;

  if (role !== undefined) {
    if (!ROLE_SET.has(role)) return { ok: false, status: 400, error: 'Role must be Admin, Operator, or Viewer.' };
    if (role === 'Admin' && target.role !== 'Admin' && !actor.isRoot) {
      recordAudit({
        event: 'rejected_action',
        username: actor.username,
        role: actor.role,
        channel: 'http',
        action: `promote_user:${target.username}:Admin`,
        reason: 'only_root_can_promote_admin',
        ip,
      });
      return { ok: false, status: 403, error: 'Only the root Admin account can change an account into Admin.' };
    }
    if (target.isRoot && role !== 'Admin') {
      return { ok: false, status: 400, error: 'The root account cannot be demoted.' };
    }
    if (target.id === actor.userId && role !== 'Admin') {
      return { ok: false, status: 400, error: 'You cannot demote your own active Admin account.' };
    }
  }

  if (disabled !== undefined) {
    if (typeof disabled !== 'boolean') return { ok: false, status: 400, error: 'disabled must be true or false.' };
    if (target.isRoot && disabled) {
      return { ok: false, status: 400, error: 'The root account cannot be disabled.' };
    }
    if (target.id === actor.userId && disabled) {
      return { ok: false, status: 400, error: 'You cannot disable your own active account.' };
    }
  }

  let changed = false;
  let revoke = false;
  if (role !== undefined && role !== target.role) {
    target.role = role;
    changed = true;
    revoke = true;
  }
  if (disabled !== undefined && disabled !== Boolean(target.disabled)) {
    target.disabled = disabled;
    changed = true;
    if (disabled) revoke = true;
  }

  if (changed) {
    saveUsers(users);
    recordAudit({
      event: 'user_updated',
      username: actor.username,
      role: actor.role,
      channel: 'http',
      action: `update_user:${target.username}:role=${target.role}:disabled=${Boolean(target.disabled)}`,
      reason: null,
      ip,
    });
  }

  const revokedHashes = revoke ? revokeAllUserSessions(target.id, null) : [];
  return {
    ok: true,
    revokedHashes,
    user: {
      id: target.id,
      username: target.username,
      role: target.role,
      isRoot: Boolean(target.isRoot),
      createdAt: target.createdAt,
      passwordChangedAt: target.passwordChangedAt,
      disabled: Boolean(target.disabled),
    },
  };
}

export function resetUserPassword({ userId, newPassword, actor, ip = null }) {
  const users = loadUsers();
  const target = users.find((u) => u.id === userId);
  if (!target) return { ok: false, status: 404, error: 'Account not found.' };

  const perm = checkCanManageTargetUser(actor, target, `reset_password:${target.username}`, ip);
  if (!perm.ok) return perm;

  if (target.id === actor.userId) {
    return { ok: false, status: 400, error: 'Use Change Password to update your own password.' };
  }

  const pwdErr = validatePassword(newPassword, target.username);
  if (pwdErr) return { ok: false, status: 400, error: pwdErr };

  target.passwordHash = hashPassword(newPassword);
  target.passwordChangedAt = new Date().toISOString();
  saveUsers(users);

  const revokedHashes = revokeAllUserSessions(target.id, null);
  recordAudit({
    event: 'user_password_reset',
    username: actor.username,
    role: actor.role,
    channel: 'http',
    action: `reset_password:${target.username}`,
    reason: null,
    ip,
  });

  return { ok: true, revokedHashes, user: { id: target.id, username: target.username, role: target.role, isRoot: Boolean(target.isRoot) } };
}

export function deleteUser({ userId, actor, ip = null }) {
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) return { ok: false, status: 404, error: 'Account not found.' };
  const target = users[idx];

  const perm = checkCanManageTargetUser(actor, target, `delete_user:${target.username}`, ip);
  if (!perm.ok) return perm;

  if (target.id === actor.userId) {
    return { ok: false, status: 400, error: 'You cannot delete your own active account.' };
  }

  users.splice(idx, 1);
  saveUsers(users);
  const revokedHashes = revokeAllUserSessions(target.id, null);
  recordAudit({
    event: 'user_deleted',
    username: actor.username,
    role: actor.role,
    channel: 'http',
    action: `delete_user:${target.username}`,
    reason: null,
    ip,
  });

  return { ok: true, revokedHashes, deleted: { id: target.id, username: target.username } };
}

/**
 * Local CLI-only helper: designates exactly one existing Admin account as root
 * by updating isRoot flags in users.json without reading or modifying passwords.
 * Never exposed via HTTP or WebSocket endpoints.
 */
export function assignRootUser(username) {
  const clean = typeof username === 'string' ? username.trim() : '';
  if (!clean) return { ok: false, error: 'Username is required.' };
  const users = loadUsers();
  const target = users.find((u) => u.username.toLowerCase() === clean.toLowerCase());
  if (!target) return { ok: false, error: `Account "${clean}" not found.` };
  if (target.disabled) return { ok: false, error: `Account "${target.username}" is disabled.` };
  if (target.role !== 'Admin') return { ok: false, error: `Account "${target.username}" must have role Admin.` };

  const affectedUserIds = [];
  for (const u of users) {
    const nextRoot = u.id === target.id;
    if (Boolean(u.isRoot) !== nextRoot) {
      affectedUserIds.push(u.id);
      u.isRoot = nextRoot;
    }
  }
  saveUsers(users);
  for (const uid of affectedUserIds) {
    revokeAllUserSessions(uid, null);
  }
  recordAudit({
    event: 'root_assigned',
    username: target.username,
    role: 'Admin',
    channel: 'cli',
    action: 'set-root',
    reason: 'single_root_flag_updated',
    ip: null,
  });

  return {
    ok: true,
    user: {
      id: target.id,
      username: target.username,
      role: target.role,
      isRoot: true,
    },
    demotedCount: affectedUserIds.filter((id) => id !== target.id).length,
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

export function summarizeBrowser(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') return 'Unknown client';
  const ua = userAgent;
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\/|CriOS\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/node|undici|curl/i.test(ua)) return 'API client';

  let os = '';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  return os ? `${browser} on ${os}` : browser;
}

export function createSession(user, { userAgent = null } = {}) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const session = {
    sessionId: `ses-${crypto.randomBytes(6).toString('hex')}`,
    tokenHash,
    userId: user.id,
    username: user.username,
    role: user.role,
    isRoot: Boolean(user.isRoot),
    browser: summarizeBrowser(userAgent),
    createdAt: now,
    lastActivityAt: now,
    expiresAt: Math.min(now + config.sessionIdleTimeoutMs, now + config.sessionMaxAgeMs),
    maxExpiresAt: now + config.sessionMaxAgeMs,
  };
  sessions.set(tokenHash, session);
  return { rawToken, session };
}

export function listActiveSessions(currentTokenHash = null, { isHoldingControl = null, isHoldingDrive = null } = {}) {
  const now = Date.now();
  const rows = [];
  for (const [hash, s] of sessions.entries()) {
    const holdingDrive = typeof isHoldingDrive === 'function' ? Boolean(isHoldingDrive(hash)) : false;
    if (!holdingDrive && (now >= s.expiresAt || now >= s.maxExpiresAt)) continue;
    rows.push({
      sessionId: s.sessionId,
      userId: s.userId,
      username: s.username,
      role: s.role,
      isRoot: Boolean(s.isRoot),
      browser: s.browser || 'Unknown client',
      createdAt: s.createdAt,
      lastActivityAt: s.lastActivityAt,
      expiresAt: s.expiresAt,
      isCurrent: Boolean(currentTokenHash && hash === currentTokenHash),
      holdingControl: typeof isHoldingControl === 'function' ? Boolean(isHoldingControl(hash)) : false,
      holdingDrive,
    });
  }
  return rows.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return b.lastActivityAt - a.lastActivityAt;
  });
}

export function revokeSessionById({ sessionId, actor, ip = null }) {
  if (!actor || actor.role !== 'Admin') {
    return { ok: false, status: 403, error: 'Admin role required.' };
  }
  let targetHash = null;
  let target = null;
  for (const [hash, s] of sessions.entries()) {
    if (s.sessionId === sessionId) {
      targetHash = hash;
      target = s;
      break;
    }
  }
  if (!target) {
    return { ok: false, status: 404, error: 'Active session not found.' };
  }
  if (target.isRoot && target.userId !== actor.userId) {
    recordAudit({
      event: 'rejected_action',
      username: actor.username,
      role: actor.role,
      channel: 'http',
      action: `revoke_session:${target.username}`,
      reason: 'cannot_revoke_root_session',
      ip,
    });
    return { ok: false, status: 403, error: 'The root Admin account cannot be signed out by another account.' };
  }
  if (target.role === 'Admin' && target.userId !== actor.userId && !actor.isRoot) {
    recordAudit({
      event: 'rejected_action',
      username: actor.username,
      role: actor.role,
      channel: 'http',
      action: `revoke_session:${target.username}`,
      reason: 'only_root_can_revoke_other_admin_session',
      ip,
    });
    return { ok: false, status: 403, error: 'Only the root Admin account can sign out another Admin session.' };
  }
  sessions.delete(targetHash);
  recordAudit({
    event: 'session_revoked',
    username: actor.username,
    role: actor.role,
    channel: 'http',
    action: `revoke_session:${target.username}`,
    reason: target.tokenHash === actor.tokenHash ? 'self_session_sign_out' : 'admin_sign_out',
    ip,
  });
  return {
    ok: true,
    revokedHashes: [targetHash],
    session: {
      sessionId: target.sessionId,
      username: target.username,
      role: target.role,
    },
  };
}

export function getPublicSessionInfo(session) {
  return {
    id: session.userId,
    sessionId: session.sessionId,
    username: session.username,
    role: session.role,
    isRoot: Boolean(session.isRoot),
    browser: session.browser || 'Unknown client',
    createdAt: session.createdAt,
    lastActivityAt: session.lastActivityAt,
    expiresAt: session.expiresAt,
    idleTimeoutMs: config.sessionIdleTimeoutMs,
  };
}

export function loginUser({ username, password, ip = null, userAgent = null }) {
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
  const { rawToken, session } = createSession(user, { userAgent });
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

export function validateSessionToken(rawToken, { touch = true, ip = null, isHoldingDrive = null } = {}) {
  if (!rawToken || typeof rawToken !== 'string') return { ok: false, reason: 'missing' };
  const tokenHash = hashToken(rawToken);
  const session = sessions.get(tokenHash);
  if (!session) return { ok: false, reason: 'invalid' };

  const now = Date.now();
  const holdingDrive = typeof isHoldingDrive === 'function' && Boolean(isHoldingDrive(tokenHash));
  if (holdingDrive) {
    session.lastActivityAt = now;
    session.expiresAt = Math.max(session.expiresAt, now + config.sessionIdleTimeoutMs);
    return { ok: true, session };
  }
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

export function sweepExpiredSessions(isHoldingDrive = null) {
  const now = Date.now();
  const expiredHashes = [];
  for (const [hash, session] of sessions.entries()) {
    if (typeof isHoldingDrive === 'function' && isHoldingDrive(hash)) {
      session.lastActivityAt = now;
      session.expiresAt = Math.max(session.expiresAt, now + config.sessionIdleTimeoutMs);
      continue;
    }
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

export function changePassword({ session, currentPassword, newPassword, ip = null, userAgent = null }) {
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
  const { rawToken: newRawToken, session: newSession } = createSession(user, { userAgent });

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

function sameSiteAttr() {
  if (config.cookieSameSite === 'none') return 'SameSite=None';
  if (config.cookieSameSite === 'lax') return 'SameSite=Lax';
  return 'SameSite=Strict';
}

export function formatSessionCookie(rawToken, maxAgeSeconds) {
  const parts = [
    `${config.sessionCookieName}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    sameSiteAttr(),
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (config.cookieSecure || config.cookieSameSite === 'none') parts.push('Secure');
  if (config.cookiePartitioned && (config.cookieSecure || config.cookieSameSite === 'none')) {
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

export function formatClearSessionCookie() {
  const parts = [
    `${config.sessionCookieName}=`,
    'Path=/',
    'HttpOnly',
    sameSiteAttr(),
    'Max-Age=0',
  ];
  if (config.cookieSecure || config.cookieSameSite === 'none') parts.push('Secure');
  if (config.cookiePartitioned && (config.cookieSecure || config.cookieSameSite === 'none')) {
    parts.push('Partitioned');
  }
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
