import crypto from 'node:crypto';
import { config } from './config.js';
import { recordAudit } from './audit.js';
import { addLog, initLogsDb } from './logsDb.js';

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const MAX_MARKERS_PER_BUCKET = 50;
const MIN_HISTORY_MOVE_M = 0.5;
const MIN_HISTORY_INTERVAL_MS = 10000;
const VALID_KINDS = new Set(['marker', 'waypoint']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MARKER_ID_RE = /^mk-[a-zA-Z0-9_-]{4,48}$/;
const FORBIDDEN_SECRET_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'authorization',
  'wifi_psk',
  'private_key',
]);

function isValidCoordinate(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function hasValidGpsFix(gps) {
  if (!gps || typeof gps !== 'object') return false;
  if (!gps.fix_type || gps.fix_type === 'none') return false;
  return isValidCoordinate(gps.lat_deg, gps.lon_deg);
}

function finiteOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function intOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLam = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\r\n\t]+/g, ' ').slice(0, maxLen);
}

function parseSimFlag(raw) {
  if (raw === 'true' || raw === true || raw === 1 || raw === '1') return 1;
  if (raw === 'false' || raw === false || raw === 0 || raw === '0') return 0;
  return config.roverSimulated ? 1 : 0;
}

function mapMarkerRow(r) {
  return {
    id: r.id,
    label: r.label,
    kind: r.kind === 'waypoint' ? 'waypoint' : 'marker',
    lat_deg: r.lat_deg,
    lon_deg: r.lon_deg,
    notes: r.notes || '',
    simulated: Boolean(r.is_simulated),
    createdBy: r.created_by,
    createdByRole: r.created_by_role,
    createdAt: r.created_at_ms,
    timestampUtc: r.timestamp_utc,
  };
}

function mapHistoryRow(r) {
  return {
    id: r.id,
    epochMs: r.epoch_ms,
    timestampUtc: r.timestamp_utc,
    dateUtc: r.date_utc,
    simulated: Boolean(r.is_simulated),
    fix_type: r.fix_type,
    lat_deg: r.lat_deg,
    lon_deg: r.lon_deg,
    alt_m: r.alt_m,
    speed_mps: r.speed_mps,
    heading_deg: r.heading_deg,
    hdop: r.hdop,
    satellites: r.satellites,
    fix_age_ms: r.fix_age_ms,
  };
}

/**
 * Reference-only Map & Navigation storage service.
 * Strictly isolated from rover control: destinations, markers, and waypoints
 * can NEVER send movement or mode commands to the rover.
 * Uses only canonical GPS field names from docs/messages.md.
 */
export function createMapService() {
  let lastGpsMsgTs = null;
  let lastSavedBySim = {
    0: null, // { epochMs, lat_deg, lon_deg }
    1: null,
  };

  function db() {
    return initLogsDb();
  }

  function recordGpsSample(sensorsPayload, nowMs = Date.now(), simulatedOverride = undefined) {
    if (!sensorsPayload || typeof sensorsPayload !== 'object') return false;
    const rawTs = sensorsPayload.updated_at_ms?.gps;
    if (typeof rawTs !== 'number' || !Number.isFinite(rawTs) || rawTs < 0) return false;
    if (rawTs === lastGpsMsgTs) return false;
    lastGpsMsgTs = rawTs;

    const gps = sensorsPayload.gps;
    if (!hasValidGpsFix(gps)) return false;

    const isSim =
      typeof simulatedOverride === 'boolean'
        ? (simulatedOverride ? 1 : 0)
        : (config.roverSimulated ? 1 : 0);
    const prev = lastSavedBySim[isSim];
    if (prev) {
      const movedM = haversineMeters(prev.lat_deg, prev.lon_deg, gps.lat_deg, gps.lon_deg);
      const elapsedMs = nowMs - prev.epochMs;
      if (movedM < MIN_HISTORY_MOVE_M && elapsedMs < MIN_HISTORY_INTERVAL_MS) {
        return false;
      }
    }

    const isoUtc = new Date(nowMs).toISOString();
    const dateUtc = isoUtc.slice(0, 10);

    try {
      const conn = db();
      conn
        .prepare(
          `INSERT INTO gps_history (
            epoch_ms, timestamp_utc, date_utc, is_simulated,
            fix_type, lat_deg, lon_deg, alt_m, speed_mps, heading_deg, hdop, satellites, fix_age_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          nowMs,
          isoUtc,
          dateUtc,
          isSim,
          String(gps.fix_type).slice(0, 16),
          Number(gps.lat_deg.toFixed(6)),
          Number(gps.lon_deg.toFixed(6)),
          finiteOrNull(gps.alt_m),
          finiteOrNull(gps.speed_mps),
          finiteOrNull(gps.heading_deg),
          finiteOrNull(gps.hdop),
          intOrNull(gps.satellites),
          intOrNull(gps.fix_age_ms)
        );
      lastSavedBySim[isSim] = { epochMs: nowMs, lat_deg: gps.lat_deg, lon_deg: gps.lon_deg };
      return true;
    } catch (err) {
      console.error('[map-service] Failed to record GPS history:', err.message);
      return false;
    }
  }

  function listMarkers({ simulated } = {}) {
    const isSim = parseSimFlag(simulated);
    const conn = db();
    const rows = conn
      .prepare(
        `SELECT id, label, kind, lat_deg, lon_deg, notes, is_simulated,
                created_by, created_by_role, created_at_ms, timestamp_utc
         FROM map_markers WHERE is_simulated = ?
         ORDER BY created_at_ms ASC, id ASC`
      )
      .all(isSim);
    return {
      isSimulated: Boolean(isSim),
      markers: rows.map(mapMarkerRow),
    };
  }

  function addMarker({ body, username, role, ip } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
    }
    for (const k of Object.keys(body)) {
      if (FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) {
        return { ok: false, status: 400, error: `Forbidden field "${k}".` };
      }
    }
    const label = cleanText(body.label, 40);
    if (!label) {
      return { ok: false, status: 400, error: 'Enter a marker label (1–40 characters).' };
    }
    const kind = body.kind === undefined ? 'marker' : String(body.kind);
    if (!VALID_KINDS.has(kind)) {
      return { ok: false, status: 400, error: 'Kind must be "marker" or "waypoint".' };
    }
    const lat = Number(body.lat_deg);
    const lon = Number(body.lon_deg);
    if (!isValidCoordinate(lat, lon)) {
      return {
        ok: false,
        status: 400,
        error: 'Enter valid latitude (-90 to 90) and longitude (-180 to 180).',
      };
    }
    const notes = cleanText(body.notes, 120);
    const isSim = config.roverSimulated ? 1 : 0;

    const conn = db();
    const count = Number(
      conn.prepare('SELECT COUNT(*) AS n FROM map_markers WHERE is_simulated = ?').get(isSim)?.n || 0
    );
    if (count >= MAX_MARKERS_PER_BUCKET) {
      return {
        ok: false,
        status: 409,
        error: `Maximum of ${MAX_MARKERS_PER_BUCKET} saved markers/waypoints reached.`,
      };
    }

    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    const id = `mk-${crypto.randomBytes(6).toString('hex')}`;
    const latFixed = Number(lat.toFixed(6));
    const lonFixed = Number(lon.toFixed(6));

    conn
      .prepare(
        `INSERT INTO map_markers (
          id, label, kind, lat_deg, lon_deg, notes, is_simulated,
          created_by, created_by_role, created_at_ms, timestamp_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, label, kind, latFixed, lonFixed, notes || null, isSim, username, role, nowMs, isoUtc);

    recordAudit({
      event: 'map_marker_added',
      username,
      role,
      channel: 'http',
      action: 'POST /api/map/markers',
      reason: `${kind}:${label} (${latFixed},${lonFixed})`,
      ip,
    });
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: 'info',
      description: `Saved reference ${kind} "${label}" (${latFixed}, ${lonFixed})${isSim ? ' [Simulated]' : ''}.`,
    });

    const row = conn.prepare('SELECT * FROM map_markers WHERE id = ?').get(id);
    return { ok: true, status: 201, marker: mapMarkerRow(row) };
  }

  function deleteMarker({ id, username, role, ip } = {}) {
    if (!id || !MARKER_ID_RE.test(id)) {
      return { ok: false, status: 400, error: 'Invalid marker ID.' };
    }
    const conn = db();
    const existing = conn.prepare('SELECT * FROM map_markers WHERE id = ?').get(id);
    if (!existing) {
      return { ok: false, status: 404, error: 'Marker not found.' };
    }
    conn.prepare('DELETE FROM map_markers WHERE id = ?').run(id);

    recordAudit({
      event: 'map_marker_deleted',
      username,
      role,
      channel: 'http',
      action: `DELETE /api/map/markers/${id}`,
      reason: `${existing.kind}:${existing.label}`,
      ip,
    });
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: 'info',
      description: `Deleted reference ${existing.kind} "${existing.label}".`,
    });
    return { ok: true, status: 200, deletedId: id, isSimulated: Boolean(existing.is_simulated) };
  }

  function getHistory({ dateFrom = '', dateTo = '', simulated, limit = 200 } = {}) {
    const isSim = parseSimFlag(simulated);
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 200)));
    const where = ['is_simulated = ?'];
    const params = [isSim];

    if (dateFrom && DATE_RE.test(dateFrom)) {
      where.push('date_utc >= ?');
      params.push(dateFrom);
    }
    if (dateTo && DATE_RE.test(dateTo)) {
      where.push('date_utc <= ?');
      params.push(dateTo);
    }
    const whereSql = `WHERE ${where.join(' AND ')}`;
    const conn = db();

    const totalMatching = Number(
      conn.prepare(`SELECT COUNT(*) AS n FROM gps_history ${whereSql}`).get(...params)?.n || 0
    );
    // Grab the most recent matching rows, then reverse to chronological order for trail rendering.
    const rows = conn
      .prepare(
        `SELECT * FROM gps_history ${whereSql}
         ORDER BY epoch_ms DESC, id DESC LIMIT ?`
      )
      .all(...params, safeLimit)
      .reverse();

    const dateRows = conn
      .prepare(
        `SELECT DISTINCT date_utc FROM gps_history
         WHERE is_simulated = ? ORDER BY date_utc DESC LIMIT 60`
      )
      .all(isSim);

    return {
      isSimulated: Boolean(isSim),
      routeLabel: isSim ? 'Simulated' : 'Recorded',
      timezone: 'UTC',
      totalMatching,
      dates: dateRows.map((d) => d.date_utc),
      points: rows.map(mapHistoryRow),
    };
  }

  return {
    recordGpsSample,
    listMarkers,
    addMarker,
    deleteMarker,
    getHistory,
  };
}
