import crypto from 'node:crypto';
import { config } from './config.js';
import { addLog, initLogsDb } from './logsDb.js';

export const ALLOWED_DEVICE_TYPES = [
  'esp32',
  'motor_driver',
  'motor',
  'sensor',
  'camera',
  'ai_computer',
  'other',
];

const STALE_AFTER_MS = 6000;
const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{3,48}$/;

// Canonical starter inventory using "Not confirmed" for every unknown hardware detail.
// Never invent models, specs, or firmware versions.
const DEFAULT_DEVICES = [
  { device_id: 'dev-esp32', name: 'ESP32 Controller', type: 'esp32', model: null, version: null, notes: 'Main rover controller (exact board model TBD).' },
  { device_id: 'dev-motor-driver', name: 'Motor Driver', type: 'motor_driver', model: null, version: null, notes: 'Motor driver board (exact model TBD).' },
  { device_id: 'dev-motors', name: 'Drive Motors', type: 'motor', model: null, version: null, notes: 'Drive motors and encoders if fitted (exact model TBD).' },
  { device_id: 'dev-sensors', name: 'Sensors Suite', type: 'sensor', model: null, version: null, notes: 'Ultrasonic, IR, IMU, temperature, GPS if fitted (models TBD).' },
  { device_id: 'dev-camera', name: 'Camera', type: 'camera', model: null, version: null, notes: 'Rover or local MJPEG camera source (final model TBD).' },
  { device_id: 'dev-ai-computer', name: 'AI Computer', type: 'ai_computer', model: null, version: null, notes: 'Separate computer running object detection off the ESP32 loop.' },
];

const FORBIDDEN_UPLOAD_KEYS = new Set([
  'firmware_file',
  'file',
  'binary',
  'blob',
  'upload',
  'flash',
  'ota_url',
]);

function cleanText(raw, maxLen = 120) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().replace(/[\r\n\t]+/g, ' ').slice(0, maxLen);
  return s || null;
}

function isFresh(receivedAt) {
  return typeof receivedAt === 'number' && Date.now() - receivedAt <= STALE_AFTER_MS;
}

export function createDeviceService({
  getLatestTelemetry,
  getRoverLinkState,
  getAiStatus,
  getCameraStatusSnapshot,
}) {
  function db() {
    return initLogsDb();
  }

  function init() {
    const conn = db();
    const count = Number(conn.prepare(`SELECT COUNT(*) AS n FROM devices`).get()?.n || 0);
    if (count === 0) {
      const nowMs = Date.now();
      const stmt = conn.prepare(
        `INSERT INTO devices (device_id, name, type, model, version, notes, is_default, created_at_ms, updated_at_ms, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 'system')`
      );
      for (const d of DEFAULT_DEVICES) {
        stmt.run(d.device_id, d.name, d.type, d.model, d.version, d.notes, nowMs, nowMs);
      }
    }
  }

  function resolveLiveStatus(type) {
    const linkState = typeof getRoverLinkState === 'function' ? getRoverLinkState() : 'disconnected';
    const roverSim = Boolean(config.roverSimulated);
    const readEntry = (key) => getLatestTelemetry?.(key) || null;

    if (type === 'esp32') {
      const ent = readEntry('telemetry.system');
      if (!ent?.payload) {
        return { state: linkState === 'connected' ? 'unknown' : 'offline', liveVersion: null, lastContactAt: null, simulated: roverSim };
      }
      const fresh = isFresh(ent.receivedAt);
      const st = !fresh ? 'stale' : (ent.payload.state || 'unknown');
      return {
        state: st,
        liveVersion: ent.payload.fw_version || null,
        lastContactAt: ent.receivedAt ?? null,
        simulated: roverSim,
      };
    }

    if (type === 'motor_driver' || type === 'motor') {
      const ent = readEntry('telemetry.motors');
      if (!ent?.payload) {
        return { state: 'offline', liveVersion: null, lastContactAt: null, simulated: roverSim };
      }
      const fresh = isFresh(ent.receivedAt);
      const ch = Array.isArray(ent.payload.channels) ? ent.payload.channels : [];
      const hasFault = ch.some((c) => c?.fault && c.fault !== 'none') || Boolean(ent.payload.estop_cut);
      const state = !fresh
        ? 'stale'
        : hasFault
          ? 'fault'
          : ent.payload.enabled === true
            ? 'online'
            : 'standby';
      return {
        state,
        liveVersion: null,
        lastContactAt: ent.receivedAt ?? null,
        simulated: roverSim,
      };
    }

    if (type === 'sensor') {
      const ent = readEntry('telemetry.sensors');
      if (!ent?.payload) {
        return { state: 'offline', liveVersion: null, lastContactAt: null, simulated: roverSim };
      }
      const fresh = isFresh(ent.receivedAt);
      const state = !fresh ? 'stale' : (ent.payload.status || 'unknown');
      return {
        state,
        liveVersion: null,
        lastContactAt: ent.receivedAt ?? null,
        simulated: roverSim,
      };
    }

    if (type === 'camera') {
      const camSnap = typeof getCameraStatusSnapshot === 'function' ? getCameraStatusSnapshot() : null;
      if (camSnap && camSnap.state && camSnap.state !== 'unavailable') {
        return {
          state: camSnap.state,
          liveVersion: null,
          lastContactAt: camSnap.lastFrameAt ?? null,
          simulated: Boolean(camSnap.simulated),
        };
      }
      const ent = readEntry('telemetry.camera');
      if (!ent?.payload) {
        return { state: 'offline', liveVersion: null, lastContactAt: null, simulated: roverSim };
      }
      const fresh = isFresh(ent.receivedAt);
      return {
        state: !fresh ? 'stale' : (ent.payload.status || 'unknown'),
        liveVersion: null,
        lastContactAt: ent.receivedAt ?? null,
        simulated: roverSim,
      };
    }

    if (type === 'ai_computer') {
      const aiStat = typeof getAiStatus === 'function' ? getAiStatus() : null;
      if (aiStat && (aiStat.state === 'online' || aiStat.state === 'stale')) {
        return {
          state: aiStat.state,
          liveVersion: aiStat.modelName
            ? `${aiStat.modelName}${aiStat.modelVersion ? ` (v${aiStat.modelVersion})` : ''}`
            : null,
          lastContactAt: aiStat.lastUpdatedAt ?? null,
          simulated: Boolean(aiStat.simulated),
        };
      }
      const ent = readEntry('telemetry.ai');
      if (!ent?.payload) {
        return { state: 'offline', liveVersion: null, lastContactAt: null, simulated: false };
      }
      const fresh = isFresh(ent.receivedAt);
      return {
        state: !fresh ? 'stale' : (ent.payload.status || 'unknown'),
        liveVersion: ent.payload.model_name
          ? `${ent.payload.model_name}${ent.payload.model_version ? ` (v${ent.payload.model_version})` : ''}`
          : null,
        lastContactAt: ent.receivedAt ?? null,
        simulated: roverSim,
      };
    }

    return { state: 'not_confirmed', liveVersion: null, lastContactAt: null, simulated: false };
  }

  function listDevices() {
    init();
    const conn = db();
    const rows = conn.prepare(`SELECT * FROM devices ORDER BY is_default DESC, created_at_ms ASC`).all();
    const fwRows = conn
      .prepare(`SELECT * FROM firmware_history ORDER BY created_at_ms DESC, id DESC LIMIT 200`)
      .all();

    return {
      devices: rows.map((r) => {
        const live = resolveLiveStatus(r.type);
        return {
          deviceId: r.device_id,
          name: r.name,
          type: r.type,
          model: r.model || 'Not confirmed',
          version: r.version || live.liveVersion || 'Not confirmed',
          versionSource: r.version ? 'manual' : (live.liveVersion ? 'live' : 'unknown'),
          notes: r.notes || '',
          state: live.state,
          lastContactAt: live.lastContactAt,
          simulated: live.simulated,
          isDefault: r.is_default === 1,
          updatedAtMs: r.updated_at_ms,
          updatedBy: r.updated_by || null,
        };
      }),
      firmwareHistory: fwRows.map((f) => ({
        entryId: f.entry_id,
        deviceId: f.device_id,
        deviceName: f.device_name,
        version: f.version,
        updatedDateUtc: f.updated_date_utc,
        notes: f.notes || '',
        recordedBy: f.recorded_by,
        createdAtMs: f.created_at_ms,
      })),
      firmwareUploadAllowed: false,
    };
  }

  function addDevice({ deviceId, name, type, model, version, notes, actor }) {
    init();
    const cleanName = cleanText(name, 80);
    if (!cleanName) return { ok: false, status: 400, error: 'Device name is required.' };
    if (!ALLOWED_DEVICE_TYPES.includes(type)) {
      return { ok: false, status: 400, error: `Device type must be one of: ${ALLOWED_DEVICE_TYPES.join(', ')}.` };
    }
    const id = deviceId
      ? String(deviceId).trim()
      : `dev-${type.replace(/_/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
    if (!DEVICE_ID_RE.test(id)) {
      return { ok: false, status: 400, error: 'Device ID must be 3–48 characters (letters, numbers, _, -).' };
    }
    const conn = db();
    if (conn.prepare(`SELECT 1 FROM devices WHERE device_id = ?`).get(id)) {
      return { ok: false, status: 409, error: `Device ID "${id}" already exists.` };
    }
    const nowMs = Date.now();
    conn
      .prepare(
        `INSERT INTO devices (device_id, name, type, model, version, notes, is_default, created_at_ms, updated_at_ms, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(id, cleanName, type, cleanText(model, 80), cleanText(version, 64), cleanText(notes, 200), nowMs, nowMs, actor);

    addLog({
      category: 'operator',
      part: 'server',
      source: actor,
      level: 'info',
      description: `Device record added: ${cleanName} (${id}, type=${type}).`,
    });
    return { ok: true, status: 201, deviceId: id };
  }

  function updateDevice({ deviceId, name, type, model, version, notes, actor }) {
    init();
    if (!DEVICE_ID_RE.test(String(deviceId || ''))) {
      return { ok: false, status: 400, error: 'Invalid device ID.' };
    }
    const conn = db();
    const existing = conn.prepare(`SELECT * FROM devices WHERE device_id = ?`).get(deviceId);
    if (!existing) return { ok: false, status: 404, error: 'Device not found.' };

    const nextName = name !== undefined ? cleanText(name, 80) : existing.name;
    if (!nextName) return { ok: false, status: 400, error: 'Device name cannot be empty.' };
    const nextType = type !== undefined ? type : existing.type;
    if (!ALLOWED_DEVICE_TYPES.includes(nextType)) {
      return { ok: false, status: 400, error: `Invalid device type "${nextType}".` };
    }
    const nextModel = model !== undefined ? (model === 'Not confirmed' ? null : cleanText(model, 80)) : existing.model;
    const nextVersion = version !== undefined ? (version === 'Not confirmed' ? null : cleanText(version, 64)) : existing.version;
    const nextNotes = notes !== undefined ? cleanText(notes, 200) : existing.notes;

    conn
      .prepare(
        `UPDATE devices
         SET name = ?, type = ?, model = ?, version = ?, notes = ?, updated_at_ms = ?, updated_by = ?
         WHERE device_id = ?`
      )
      .run(nextName, nextType, nextModel, nextVersion, nextNotes, Date.now(), actor, deviceId);

    addLog({
      category: 'operator',
      part: 'server',
      source: actor,
      level: 'info',
      description: `Device record updated: ${nextName} (${deviceId}).`,
    });
    return { ok: true, status: 200, deviceId };
  }

  function removeDevice({ deviceId, actor }) {
    init();
    if (!DEVICE_ID_RE.test(String(deviceId || ''))) {
      return { ok: false, status: 400, error: 'Invalid device ID.' };
    }
    const conn = db();
    const existing = conn.prepare(`SELECT name FROM devices WHERE device_id = ?`).get(deviceId);
    if (!existing) return { ok: false, status: 404, error: 'Device not found.' };
    conn.prepare(`DELETE FROM devices WHERE device_id = ?`).run(deviceId);
    addLog({
      category: 'operator',
      part: 'server',
      source: actor,
      level: 'info',
      description: `Device record removed: ${existing.name} (${deviceId}).`,
    });
    return { ok: true, status: 200 };
  }

  function addFirmwareHistory(body, actor) {
    init();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, status: 400, error: 'Invalid firmware history payload.' };
    }
    for (const k of Object.keys(body)) {
      if (FORBIDDEN_UPLOAD_KEYS.has(k.toLowerCase())) {
        return { ok: false, status: 400, error: 'Firmware upload is not supported. Enter manual history text only.' };
      }
    }
    const deviceId = cleanText(body.deviceId, 48);
    const version = cleanText(body.version, 64);
    if (!deviceId || !DEVICE_ID_RE.test(deviceId)) {
      return { ok: false, status: 400, error: 'Valid deviceId is required.' };
    }
    if (!version) {
      return { ok: false, status: 400, error: 'Version string is required.' };
    }
    const conn = db();
    const dev = conn.prepare(`SELECT name FROM devices WHERE device_id = ?`).get(deviceId);
    const deviceName = dev ? dev.name : cleanText(body.deviceName, 80) || deviceId;

    const rawDate = cleanText(body.updatedDate, 32);
    const dateUtc =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : new Date().toISOString().slice(0, 10);
    const notes = cleanText(body.notes, 240);
    const entryId = `fw-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

    conn
      .prepare(
        `INSERT INTO firmware_history (entry_id, device_id, device_name, version, updated_date_utc, notes, recorded_by, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(entryId, deviceId, deviceName, version, dateUtc, notes, actor, Date.now());

    addLog({
      category: 'firmware',
      part: 'esp32',
      source: actor,
      level: 'info',
      description: `Manual firmware history recorded for ${deviceName}: ${version} (${dateUtc}).`,
    });
    return { ok: true, status: 201, entryId };
  }

  function removeFirmwareHistory(entryId, actor) {
    init();
    if (!/^fw-[a-zA-Z0-9-]+$/.test(String(entryId || ''))) {
      return { ok: false, status: 400, error: 'Invalid firmware history entry ID.' };
    }
    const conn = db();
    const row = conn.prepare(`SELECT device_name, version FROM firmware_history WHERE entry_id = ?`).get(entryId);
    if (!row) return { ok: false, status: 404, error: 'Firmware history entry not found.' };
    conn.prepare(`DELETE FROM firmware_history WHERE entry_id = ?`).run(entryId);
    addLog({
      category: 'firmware',
      part: 'esp32',
      source: actor,
      level: 'info',
      description: `Manual firmware history entry removed: ${row.device_name} ${row.version}.`,
    });
    return { ok: true, status: 200 };
  }

  return {
    init,
    listDevices,
    addDevice,
    updateDevice,
    removeDevice,
    addFirmwareHistory,
    removeFirmwareHistory,
  };
}
