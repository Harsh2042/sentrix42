import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { getLogRetentionSettings } from './settings.js';

export const LOG_CATEGORIES = [
  'lifecycle',
  'connection',
  'mode',
  'command',
  'reply',
  'emergency',
  'operator',
  'sensor',
  'battery',
  'camera',
  'ai',
  'firmware',
];

export const LOG_PARTS = [
  'server',
  'web_app',
  'esp32',
  'motors',
  'sensors',
  'battery',
  'camera',
  'ai',
  'network',
];

export const LOG_LEVELS = ['info', 'warning', 'error', 'critical'];

const SECRET_RE = /(password|passwd|pwd|secret|token|api[_-]?key|cookie|authorization|bearer|wifi[_-]?psk)\s*[:=]\s*\S+/gi;

let db = null;

function sanitizeText(text) {
  if (text == null) return '';
  return String(text)
    .replace(SECRET_RE, '$1=[REDACTED]')
    .slice(0, 300);
}

function getDbPath() {
  return path.join(config.dataDir, 'sentrix-logs.sqlite');
}

export function initLogsDb() {
  if (db) return db;
  fs.mkdirSync(config.dataDir, { recursive: true });
  db = new DatabaseSync(getDbPath());
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp_utc TEXT NOT NULL,
      epoch_ms INTEGER NOT NULL,
      category TEXT NOT NULL,
      part TEXT NOT NULL,
      source TEXT NOT NULL,
      level TEXT NOT NULL,
      description TEXT NOT NULL,
      session_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_logs_epoch ON logs(epoch_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_logs_cat ON logs(category);
    CREATE INDEX IF NOT EXISTS idx_logs_part ON logs(part);
    CREATE INDEX IF NOT EXISTS idx_logs_level ON logs(level);
  `);
  pruneOldLogs();
  return db;
}

export function addLog({
  category = 'lifecycle',
  part = 'server',
  source = 'server',
  level = 'info',
  description = '',
  sessionId = null,
}) {
  try {
    const conn = initLogsDb();
    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    const safeCat = LOG_CATEGORIES.includes(category) ? category : 'lifecycle';
    const safePart = LOG_PARTS.includes(part) ? part : 'server';
    const safeLevel = LOG_LEVELS.includes(level) ? level : 'info';
    const safeDesc = sanitizeText(description);
    const safeSession = sessionId ? sanitizeText(sessionId).slice(0, 64) : null;

    conn
      .prepare(
        `INSERT INTO logs (timestamp_utc, epoch_ms, category, part, source, level, description, session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(isoUtc, nowMs, safeCat, safePart, sanitizeText(source).slice(0, 48), safeLevel, safeDesc, safeSession);
  } catch (err) {
    console.error('[logs-db] Failed to insert log:', err.message);
  }
}

export function pruneOldLogs(overrideDays = null) {
  try {
    const conn = initLogsDb();
    const days = overrideDays ?? getLogRetentionSettings().retentionDays;
    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
    const res = conn.prepare('DELETE FROM logs WHERE epoch_ms < ?').run(cutoffMs);
    return res.changes ?? 0;
  } catch (err) {
    console.error('[logs-db] Failed to prune logs:', err.message);
    return 0;
  }
}

function buildWhere({ dateFrom, dateTo, category, part, level, q }) {
  const clauses = [];
  const params = [];

  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    const fromMs = Date.parse(`${dateFrom}T00:00:00.000Z`);
    if (Number.isFinite(fromMs)) {
      clauses.push('epoch_ms >= ?');
      params.push(fromMs);
    }
  }
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    const toMs = Date.parse(`${dateTo}T23:59:59.999Z`);
    if (Number.isFinite(toMs)) {
      clauses.push('epoch_ms <= ?');
      params.push(toMs);
    }
  }
  if (category && LOG_CATEGORIES.includes(category)) {
    clauses.push('category = ?');
    params.push(category);
  }
  if (part && LOG_PARTS.includes(part)) {
    clauses.push('part = ?');
    params.push(part);
  }
  if (level && LOG_LEVELS.includes(level)) {
    clauses.push('level = ?');
    params.push(level);
  }
  if (q && typeof q === 'string' && q.trim()) {
    const like = `%${q.trim().slice(0, 100)}%`;
    clauses.push(
      '(description LIKE ? OR source LIKE ? OR category LIKE ? OR part LIKE ? OR COALESCE(session_id, \'\') LIKE ?)'
    );
    params.push(like, like, like, like, like);
  }

  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

export function queryLogs(filters = {}, limit = 150) {
  const conn = initLogsDb();
  const safeLimit = Math.max(1, Math.min(5000, Number(limit) || 150));
  const { sql, params } = buildWhere(filters);
  const rows = conn
    .prepare(
      `SELECT id, timestamp_utc, epoch_ms, category, part, source, level, description, session_id
       FROM logs ${sql} ORDER BY epoch_ms DESC, id DESC LIMIT ?`
    )
    .all(...params, safeLimit);

  const countRow = conn
    .prepare(`SELECT COUNT(*) AS total FROM logs ${sql}`)
    .get(...params);

  return {
    timezone: 'UTC',
    format: 'ISO-8601 (UTC)',
    total: Number(countRow?.total ?? rows.length),
    entries: rows.map((r) => ({
      id: r.id,
      timestampUtc: r.timestamp_utc,
      epochMs: r.epoch_ms,
      category: r.category,
      part: r.part,
      source: r.source,
      level: r.level,
      description: r.description,
      sessionId: r.session_id,
    })),
  };
}

function csvCell(val) {
  let s = val == null ? '' : String(val);
  // Prevent CSV formula injection in spreadsheet software.
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function exportLogsCsv(filters = {}) {
  const data = queryLogs(filters, 5000);
  const header = ['timestamp_utc', 'category', 'part', 'source', 'level', 'description', 'session_id']
    .map(csvCell)
    .join(',');
  const lines = data.entries.map((r) =>
    [r.timestampUtc, r.category, r.part, r.source, r.level, r.description, r.sessionId ?? '']
      .map(csvCell)
      .join(',')
  );
  return `${header}\r\n${lines.join('\r\n')}\r\n`;
}

export function closeLogsDb() {
  if (db) {
    try {
      db.close();
    } catch {
      // ignore
    }
    db = null;
  }
}
