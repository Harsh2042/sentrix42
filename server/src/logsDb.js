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
    CREATE TABLE IF NOT EXISTS ai_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT UNIQUE NOT NULL,
      timestamp_utc TEXT NOT NULL,
      epoch_ms INTEGER NOT NULL,
      label TEXT NOT NULL,
      summary TEXT NOT NULL,
      confidence REAL,
      bbox_json TEXT,
      source TEXT NOT NULL,
      model_name TEXT,
      model_version TEXT,
      device TEXT,
      snapshot_file TEXT,
      session_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ai_events_epoch ON ai_events(epoch_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_events_label ON ai_events(label);
    CREATE TABLE IF NOT EXISTS missions (
      mission_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      operator_username TEXT NOT NULL,
      operator_role TEXT NOT NULL,
      started_at_ms INTEGER NOT NULL,
      started_at_utc TEXT NOT NULL,
      ended_at_ms INTEGER,
      ended_at_utc TEXT,
      paused_at_ms INTEGER,
      paused_total_ms INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER,
      active_duration_ms INTEGER,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      end_reason TEXT,
      rover_stop_confirmed INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_missions_started ON missions(started_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_missions_status ON missions(status);
    CREATE TABLE IF NOT EXISTS mission_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mission_id TEXT NOT NULL,
      epoch_ms INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor TEXT,
      summary TEXT NOT NULL,
      details_json TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_mission_events_mid ON mission_events(mission_id, epoch_ms ASC, id ASC);
    CREATE TABLE IF NOT EXISTS mission_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mission_id TEXT NOT NULL,
      epoch_ms INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      mode TEXT,
      estop_latched INTEGER,
      battery_voltage_v REAL,
      battery_soc_pct REAL,
      battery_current_a REAL,
      motor_left_duty_pct REAL,
      motor_right_duty_pct REAL,
      motor_direction TEXT,
      motor_left_rpm REAL,
      motor_right_rpm REAL,
      ultrasonic_cm REAL,
      ir_triggered INTEGER,
      temperature_c REAL,
      rssi_dbm REAL,
      link_state TEXT,
      rtt_ms REAL,
      uptime_s REAL,
      is_simulated INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_mission_readings_mid ON mission_readings(mission_id, epoch_ms ASC, id ASC);
    CREATE TABLE IF NOT EXISTS analytics_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      epoch_ms INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      stream_kind TEXT NOT NULL,
      mission_id TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      battery_voltage_v REAL,
      battery_current_a REAL,
      ultrasonic_cm REAL,
      temperature_c REAL,
      motor_left_duty_pct REAL,
      motor_right_duty_pct REAL,
      rtt_ms REAL,
      uptime_s REAL,
      ai_fps REAL,
      ai_latency_ms REAL,
      link_state TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_analytics_epoch ON analytics_samples(epoch_ms ASC, id ASC);
    CREATE INDEX IF NOT EXISTS idx_analytics_sim ON analytics_samples(is_simulated, stream_kind, epoch_ms ASC);
    CREATE INDEX IF NOT EXISTS idx_analytics_mid ON analytics_samples(mission_id);
    CREATE TABLE IF NOT EXISTS devices (
      device_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      model TEXT,
      version TEXT,
      notes TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS firmware_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id TEXT UNIQUE NOT NULL,
      device_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      version TEXT NOT NULL,
      updated_date_utc TEXT NOT NULL,
      notes TEXT,
      recorded_by TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fw_hist_created ON firmware_history(created_at_ms DESC, id DESC);
    CREATE TABLE IF NOT EXISTS map_markers (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'marker',
      lat_deg REAL NOT NULL,
      lon_deg REAL NOT NULL,
      notes TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_by_role TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_map_markers_sim ON map_markers(is_simulated, created_at_ms ASC);
    CREATE TABLE IF NOT EXISTS gps_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      epoch_ms INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      date_utc TEXT NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      fix_type TEXT NOT NULL,
      lat_deg REAL NOT NULL,
      lon_deg REAL NOT NULL,
      alt_m REAL,
      speed_mps REAL,
      heading_deg REAL,
      hdop REAL,
      satellites INTEGER,
      fix_age_ms INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_gps_history_sim_epoch ON gps_history(is_simulated, epoch_ms DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_gps_history_date ON gps_history(is_simulated, date_utc);
    CREATE TABLE IF NOT EXISTS video_clips (
      clip_id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      trigger_label TEXT,
      started_at_ms INTEGER NOT NULL,
      ended_at_ms INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      duration_sec REAL NOT NULL,
      width_px INTEGER NOT NULL,
      height_px INTEGER NOT NULL,
      fps INTEGER NOT NULL,
      codec TEXT NOT NULL,
      raw_bytes INTEGER NOT NULL,
      compressed_bytes INTEGER NOT NULL,
      frame_count INTEGER NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      source_label TEXT,
      created_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_video_clips_started ON video_clips(started_at_ms DESC);
  `);
  // Safe migrations for existing sentrix-logs.sqlite files from Phase 19.
  for (const colSql of [
    'ALTER TABLE mission_readings ADD COLUMN rtt_ms REAL',
    'ALTER TABLE mission_readings ADD COLUMN uptime_s REAL',
  ]) {
    try {
      db.exec(colSql);
    } catch {
      // Column already exists.
    }
  }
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
    conn.prepare('DELETE FROM analytics_samples WHERE epoch_ms < ?').run(cutoffMs);
    conn.prepare('DELETE FROM gps_history WHERE epoch_ms < ?').run(cutoffMs);
    const expiredAi = conn.prepare('SELECT snapshot_file FROM ai_events WHERE epoch_ms < ?').all(cutoffMs);
    conn.prepare('DELETE FROM ai_events WHERE epoch_ms < ?').run(cutoffMs);
    for (const row of expiredAi) {
      if (row.snapshot_file && /^[a-zA-Z0-9._-]+\.jpg$/.test(row.snapshot_file)) {
        try {
          fs.unlinkSync(path.join(config.dataDir, 'ai-snapshots', row.snapshot_file));
        } catch {}
      }
    }
    return res.changes ?? 0;
  } catch (err) {
    console.error('[logs-db] Failed to prune logs:', err.message);
    return 0;
  }
}

export function addAiEvent({
  eventId,
  epochMs,
  label,
  summary,
  confidence,
  bboxNorm,
  source,
  modelName,
  modelVersion,
  device,
  snapshotFile,
  sessionId = null,
}) {
  const conn = initLogsDb();
  const tsMs = typeof epochMs === 'number' && Number.isFinite(epochMs) ? epochMs : Date.now();
  const isoUtc = new Date(tsMs).toISOString();
  conn
    .prepare(
      `INSERT OR IGNORE INTO ai_events
       (event_id, timestamp_utc, epoch_ms, label, summary, confidence, bbox_json, source, model_name, model_version, device, snapshot_file, session_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      sanitizeText(eventId).slice(0, 64),
      isoUtc,
      tsMs,
      sanitizeText(label).slice(0, 64),
      sanitizeText(summary).slice(0, 160),
      typeof confidence === 'number' && Number.isFinite(confidence) ? confidence : null,
      bboxNorm ? JSON.stringify(bboxNorm) : null,
      sanitizeText(source || 'unknown').slice(0, 120),
      modelName ? sanitizeText(modelName).slice(0, 80) : null,
      modelVersion ? sanitizeText(modelVersion).slice(0, 40) : null,
      device ? sanitizeText(device).slice(0, 64) : null,
      snapshotFile && /^[a-zA-Z0-9._-]+\.jpg$/.test(snapshotFile) ? snapshotFile : null,
      sessionId ? sanitizeText(sessionId).slice(0, 64) : null
    );
}

export function queryAiEvents({ dateFrom, dateTo, label, limit = 100 } = {}) {
  const conn = initLogsDb();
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
  if (label && typeof label === 'string' && label.trim()) {
    clauses.push('LOWER(label) = LOWER(?)');
    params.push(label.trim().slice(0, 64));
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));
  const rows = conn
    .prepare(
      `SELECT event_id, timestamp_utc, epoch_ms, label, summary, confidence, bbox_json, source, model_name, model_version, device, snapshot_file, session_id
       FROM ai_events ${where} ORDER BY epoch_ms DESC, id DESC LIMIT ?`
    )
    .all(...params, safeLimit);
  const totalRow = conn.prepare(`SELECT COUNT(*) AS total FROM ai_events ${where}`).get(...params);
  const labelsRows = conn.prepare(`SELECT DISTINCT label FROM ai_events ORDER BY label ASC`).all();

  return {
    total: totalRow?.total ?? rows.length,
    labels: labelsRows.map((r) => r.label),
    entries: rows.map((r) => ({
      eventId: r.event_id,
      timestampUtc: r.timestamp_utc,
      epochMs: r.epoch_ms,
      label: r.label,
      summary: r.summary,
      confidence: r.confidence,
      bboxNorm: r.bbox_json ? JSON.parse(r.bbox_json) : null,
      source: r.source,
      modelName: r.model_name,
      modelVersion: r.model_version,
      device: r.device,
      hasSnapshot: Boolean(r.snapshot_file),
      snapshotUrl: r.snapshot_file ? `/api/ai/events/${r.event_id}/snapshot` : null,
      sessionId: r.session_id,
    })),
  };
}

export function getAiEventById(eventId) {
  if (!/^aie-[a-zA-Z0-9-]+$/.test(String(eventId || ''))) return null;
  const conn = initLogsDb();
  const r = conn
    .prepare(
      `SELECT event_id, timestamp_utc, epoch_ms, label, summary, confidence, bbox_json, source, model_name, model_version, device, snapshot_file
       FROM ai_events WHERE event_id = ? LIMIT 1`
    )
    .get(eventId);
  if (!r) return null;
  return {
    eventId: r.event_id,
    snapshotFile: r.snapshot_file,
    label: r.label,
  };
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

function mapVideoClipRow(r) {
  if (!r) return null;
  const rawBytes = Number(r.raw_bytes) || 0;
  const compressedBytes = Number(r.compressed_bytes) || 0;
  const savingsPct =
    rawBytes > 0 ? Number((((rawBytes - compressedBytes) / rawBytes) * 100).toFixed(1)) : null;
  return {
    clipId: r.clip_id,
    filename: r.filename,
    triggerType: r.trigger_type,
    triggerLabel: r.trigger_label || null,
    startedAtMs: r.started_at_ms,
    endedAtMs: r.ended_at_ms,
    timestampUtc: r.timestamp_utc,
    durationSec: r.duration_sec,
    widthPx: r.width_px,
    heightPx: r.height_px,
    fps: r.fps,
    codec: r.codec,
    rawBytes,
    compressedBytes,
    savingsPct,
    frameCount: r.frame_count,
    simulated: Boolean(r.is_simulated),
    sourceLabel: r.source_label || null,
    createdBy: r.created_by || null,
    videoUrl: `/api/clips/${r.clip_id}/video`,
    downloadUrl: `/api/clips/${r.clip_id}/download`,
  };
}

export function addVideoClip({
  clipId,
  filename,
  triggerType,
  triggerLabel = null,
  startedAtMs,
  endedAtMs,
  durationSec,
  widthPx,
  heightPx,
  fps,
  codec = 'h264',
  rawBytes,
  compressedBytes,
  frameCount,
  simulated = false,
  sourceLabel = null,
  createdBy = null,
}) {
  const conn = initLogsDb();
  const safeId = sanitizeText(clipId).slice(0, 64);
  const safeFile = /^[a-zA-Z0-9._-]+\.mp4$/.test(String(filename || '')) ? String(filename) : '';
  if (!safeId || !safeFile) throw new Error('Invalid clipId or filename.');
  const tsMs = typeof startedAtMs === 'number' && Number.isFinite(startedAtMs) ? Math.round(startedAtMs) : Date.now();
  const endMs = typeof endedAtMs === 'number' && Number.isFinite(endedAtMs) ? Math.round(endedAtMs) : tsMs;
  const isoUtc = new Date(tsMs).toISOString();
  conn
    .prepare(
      `INSERT OR REPLACE INTO video_clips
       (clip_id, filename, trigger_type, trigger_label, started_at_ms, ended_at_ms, timestamp_utc, duration_sec, width_px, height_px, fps, codec, raw_bytes, compressed_bytes, frame_count, is_simulated, source_label, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      safeId,
      safeFile,
      triggerType === 'ai' ? 'ai' : 'manual',
      triggerLabel ? sanitizeText(triggerLabel).slice(0, 64) : null,
      tsMs,
      endMs,
      isoUtc,
      Number(Number(durationSec || 0).toFixed(2)),
      Math.round(Number(widthPx || 640)),
      Math.round(Number(heightPx || 480)),
      Math.round(Number(fps || 10)),
      sanitizeText(codec || 'h264').slice(0, 24),
      Math.max(0, Math.round(Number(rawBytes || 0))),
      Math.max(0, Math.round(Number(compressedBytes || 0))),
      Math.max(0, Math.round(Number(frameCount || 0))),
      simulated ? 1 : 0,
      sourceLabel ? sanitizeText(sourceLabel).slice(0, 120) : null,
      createdBy ? sanitizeText(createdBy).slice(0, 64) : null
    );
  return getVideoClipById(safeId);
}

export function listVideoClips({ limit = 200, order = 'desc' } = {}) {
  const conn = initLogsDb();
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));
  const dir = order === 'asc' ? 'ASC' : 'DESC';
  const rows = conn
    .prepare(
      `SELECT clip_id, filename, trigger_type, trigger_label, started_at_ms, ended_at_ms, timestamp_utc, duration_sec, width_px, height_px, fps, codec, raw_bytes, compressed_bytes, frame_count, is_simulated, source_label, created_by
       FROM video_clips ORDER BY started_at_ms ${dir}, clip_id ${dir} LIMIT ?`
    )
    .all(safeLimit);
  return rows.map(mapVideoClipRow);
}

export function getVideoClipById(clipId) {
  if (!/^clp-[a-zA-Z0-9-]+$/.test(String(clipId || ''))) return null;
  const conn = initLogsDb();
  const r = conn
    .prepare(
      `SELECT clip_id, filename, trigger_type, trigger_label, started_at_ms, ended_at_ms, timestamp_utc, duration_sec, width_px, height_px, fps, codec, raw_bytes, compressed_bytes, frame_count, is_simulated, source_label, created_by
       FROM video_clips WHERE clip_id = ? LIMIT 1`
    )
    .get(clipId);
  return mapVideoClipRow(r);
}

export function deleteVideoClipRow(clipId) {
  if (!/^clp-[a-zA-Z0-9-]+$/.test(String(clipId || ''))) return false;
  const conn = initLogsDb();
  const res = conn.prepare('DELETE FROM video_clips WHERE clip_id = ?').run(clipId);
  return (res.changes ?? 0) > 0;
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
