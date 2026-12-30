import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

function getAuditFilePath() {
  return path.join(config.dataDir, 'audit.jsonl');
}

function ensureDataDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
}

let auditMirror = null;

export function setAuditMirror(fn) {
  auditMirror = typeof fn === 'function' ? fn : null;
}

const SENSITIVE_TEXT_RE = /(password|passwd|pwd|secret|token|api[_-]?key|wifi[_-]?psk|authorization|cookie|bearer)\s*[:=]\s*[^\s,;]+/gi;

function sanitizeAuditText(val) {
  if (val === null || val === undefined) return null;
  return String(val).replace(SENSITIVE_TEXT_RE, '$1=[redacted]').slice(0, 240);
}

/**
 * Append-only structured security audit log.
 * Callers MUST NEVER pass passwords, raw session tokens, or secrets.
 */
export function recordAudit({
  event,
  username = null,
  role = null,
  channel = 'http',
  action = null,
  reason = null,
  ip = null,
}) {
  const entry = {
    timestamp: new Date().toISOString(),
    epochMs: Date.now(),
    event: sanitizeAuditText(event),
    username: sanitizeAuditText(username),
    role: sanitizeAuditText(role),
    channel: sanitizeAuditText(channel) || 'http',
    action: sanitizeAuditText(action),
    reason: sanitizeAuditText(reason),
    ip: sanitizeAuditText(ip),
  };

  try {
    ensureDataDir();
    fs.appendFileSync(getAuditFilePath(), `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (err) {
    console.error('[audit] Failed to write audit entry:', err.message);
  }

  if (auditMirror) {
    try {
      auditMirror(entry);
    } catch {
      // ignore mirror errors so audit write never fails
    }
  }
  return entry;
}

export function readRecentAudit(limit = 100) {
  const filePath = getAuditFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.trim().split('\n').filter(Boolean);
    const slice = lines.slice(-Math.min(Math.max(1, limit), 500));
    return slice
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .reverse();
  } catch (err) {
    console.error('[audit] Failed to read audit log:', err.message);
    return [];
  }
}
