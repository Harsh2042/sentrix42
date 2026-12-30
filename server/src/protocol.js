export const PROTOCOL_VERSION = '1.0';
export const MAX_MESSAGE_BYTES = 4096;
export const MAX_SAFE_INT = Number.MAX_SAFE_INTEGER;

export const SOURCES = new Set(['web_app', 'server', 'rover']);
export const COMMAND_TYPES = new Set([
  'control.move',
  'control.stop',
  'control.estop',
  'control.estop_reset',
  'mode.set',
  'system.ping',
  'telemetry.request',
]);
export const TELEMETRY_STREAMS = [
  'system',
  'network',
  'battery',
  'motors',
  'sensors',
  'camera',
  'ai',
  'alerts',
];
export const TELEMETRY_STREAM_SET = new Set(TELEMETRY_STREAMS);
export const ALLOWED_DIRECTIONS = new Set([
  'forward',
  'backward',
  'left',
  'right',
  'pivot_left',
  'pivot_right',
]);
export const ALLOWED_MODES = new Set([
  'standby',
  'manual',
  'monitoring',
  'assisted',
  'autonomous',
  'diagnostic',
]);
export const ALLOWED_STOP_REASONS = new Set([
  'operator_release',
  'operator_button',
  'mode_change',
  'lease_expired',
  'link_loss',
  'obstacle_detected',
  'other',
]);
export const ALLOWED_BRAKE_MODES = new Set(['active_brake', 'coast']);
export const ALLOWED_ESTOP_REASONS = new Set([
  'operator_estop',
  'collision_risk',
  'runaway_detected',
  'thermal_fault',
  'battery_fault',
  'comm_loss',
  'watchdog_trip',
  'other',
]);
export const FORBIDDEN_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'wifi_psk',
  'psk',
  'authorization',
  'private_key',
  'cookie',
  'bearer',
]);

const REQUEST_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const NONCE_RE = /^[a-zA-Z0-9_-]{4,32}$/;
const ENVELOPE_KEYS = new Set([
  'version',
  'type',
  'seq',
  'timestamp',
  'source',
  'target',
  'request_id',
  'payload',
]);

export function findForbiddenKey(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findForbiddenKey(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) return key;
    const hit = findForbiddenKey(nested, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function hasOnlyKeys(obj, allowed) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return false;
  }
  return true;
}

export function isValidRequestId(id) {
  return typeof id === 'string' && REQUEST_ID_RE.test(id);
}

export function parseEnvelope(rawData) {
  const buf = Buffer.isBuffer(rawData)
    ? rawData
    : Buffer.from(String(rawData), 'utf8');

  if (buf.byteLength > MAX_MESSAGE_BYTES) {
    return {
      ok: false,
      errorCode: 'MESSAGE_TOO_LARGE',
      errorMessage: `Message exceeds ${MAX_MESSAGE_BYTES} byte limit.`,
      requestId: null,
      type: null,
    };
  }

  let msg;
  try {
    msg = JSON.parse(buf.toString('utf8'));
  } catch {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Malformed JSON payload.',
      requestId: null,
      type: null,
    };
  }

  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Message must be a JSON object.',
      requestId: null,
      type: null,
    };
  }

  const requestId = isValidRequestId(msg.request_id) ? msg.request_id : null;
  const type = typeof msg.type === 'string' ? msg.type : null;

  if (findForbiddenKey(msg)) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN_FIELD',
      errorMessage: 'Credential-bearing field is forbidden in messages.',
      requestId,
      type,
    };
  }

  if (!hasOnlyKeys(msg, ENVELOPE_KEYS)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Unexpected envelope field.',
      requestId,
      type,
    };
  }

  if (msg.version !== PROTOCOL_VERSION) {
    return {
      ok: false,
      errorCode: typeof msg.version === 'string' ? 'UNSUPPORTED_VERSION' : 'INVALID_PAYLOAD',
      errorMessage: `Unsupported or missing version. Expected "${PROTOCOL_VERSION}".`,
      requestId,
      type,
    };
  }

  if (!type || !SOURCES.has(msg.source) || !SOURCES.has(msg.target)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Invalid type, source, or target.',
      requestId,
      type,
    };
  }

  if (
    typeof msg.seq !== 'number' ||
    !Number.isInteger(msg.seq) ||
    msg.seq < 1 ||
    msg.seq > MAX_SAFE_INT
  ) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'seq must be an integer between 1 and 2^53 - 1.',
      requestId,
      type,
    };
  }

  if (
    typeof msg.timestamp !== 'number' ||
    !Number.isInteger(msg.timestamp) ||
    msg.timestamp < 0
  ) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'timestamp must be a non-negative integer in Unix ms.',
      requestId,
      type,
    };
  }

  if (!msg.payload || typeof msg.payload !== 'object' || Array.isArray(msg.payload)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'payload must be a JSON object.',
      requestId,
      type,
    };
  }

  return { ok: true, message: msg };
}

export function validateClientCommand(rawData, lastAcceptedSeq, nowMs = Date.now()) {
  const parsed = parseEnvelope(rawData);
  if (!parsed.ok) return parsed;
  const msg = parsed.message;
  const requestId = isValidRequestId(msg.request_id) ? msg.request_id : null;

  if (!COMMAND_TYPES.has(msg.type)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: `Unknown command type "${msg.type}".`,
      requestId,
      type: msg.type,
    };
  }

  if (!requestId) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'request_id is required on commands.',
      requestId: null,
      type: msg.type,
    };
  }

  if (msg.seq === lastAcceptedSeq) {
    return {
      ok: false,
      errorCode: 'DUPLICATE_SEQ',
      errorMessage: `Duplicate sequence number ${msg.seq}.`,
      requestId,
      type: msg.type,
    };
  }
  if (msg.seq < lastAcceptedSeq) {
    return {
      ok: false,
      errorCode: 'OUT_OF_ORDER_SEQ',
      errorMessage: `Out-of-order sequence number ${msg.seq}.`,
      requestId,
      type: msg.type,
    };
  }

  if (msg.type !== 'control.estop') {
    const maxAge = msg.type === 'control.move' ? 1000 : 5000;
    if (msg.timestamp > 0 && nowMs - msg.timestamp > maxAge) {
      return {
        ok: false,
        errorCode: 'STALE_COMMAND',
        errorMessage: `Command timestamp is older than ${maxAge} ms.`,
        requestId,
        type: msg.type,
      };
    }
    if (msg.timestamp - nowMs > 2000) {
      return {
        ok: false,
        errorCode: 'FUTURE_TIMESTAMP',
        errorMessage: 'Command timestamp is more than 2000 ms in the future.',
        requestId,
        type: msg.type,
      };
    }
  }

  const p = msg.payload;
  switch (msg.type) {
    case 'control.move':
      if (!hasOnlyKeys(p, new Set(['direction', 'speed_pct', 'lease_ms']))) {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in control.move.', requestId, type: msg.type };
      }
      if (!ALLOWED_DIRECTIONS.has(p.direction)) {
        return { ok: false, errorCode: 'INVALID_DIRECTION', errorMessage: 'Invalid direction.', requestId, type: msg.type };
      }
      if (typeof p.speed_pct !== 'number' || !Number.isFinite(p.speed_pct) || p.speed_pct < 0 || p.speed_pct > 100) {
        return { ok: false, errorCode: 'INVALID_RANGE', errorMessage: 'speed_pct must be 0..100.', requestId, type: msg.type };
      }
      if (typeof p.lease_ms !== 'number' || !Number.isInteger(p.lease_ms) || p.lease_ms < 250 || p.lease_ms > 500) {
        return { ok: false, errorCode: 'INVALID_LEASE', errorMessage: 'lease_ms must be integer 250..500.', requestId, type: msg.type };
      }
      break;
    case 'control.stop':
      if (!hasOnlyKeys(p, new Set(['reason', 'brake_mode'])) || !ALLOWED_STOP_REASONS.has(p.reason)) {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid control.stop payload.', requestId, type: msg.type };
      }
      if (p.brake_mode !== undefined && !ALLOWED_BRAKE_MODES.has(p.brake_mode)) {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid brake_mode.', requestId, type: msg.type };
      }
      break;
    case 'control.estop':
      if (!hasOnlyKeys(p, new Set(['reason', 'note'])) || !ALLOWED_ESTOP_REASONS.has(p.reason)) {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid control.estop payload.', requestId, type: msg.type };
      }
      if (p.note !== undefined && p.note !== null && (typeof p.note !== 'string' || p.note.length > 128)) {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid estop note.', requestId, type: msg.type };
      }
      break;
    case 'control.estop_reset':
      if (!hasOnlyKeys(p, new Set(['confirm', 'reason'])) || typeof p.confirm !== 'boolean') {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid control.estop_reset payload.', requestId, type: msg.type };
      }
      break;
    case 'mode.set':
      if (!hasOnlyKeys(p, new Set(['mode', 'reason'])) || !ALLOWED_MODES.has(p.mode)) {
        return { ok: false, errorCode: 'INVALID_MODE', errorMessage: 'Invalid mode.set payload.', requestId, type: msg.type };
      }
      break;
    case 'system.ping':
      if (!hasOnlyKeys(p, new Set(['nonce'])) || typeof p.nonce !== 'string' || !NONCE_RE.test(p.nonce)) {
        return { ok: false, errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid system.ping nonce.', requestId, type: msg.type };
      }
      break;
    case 'telemetry.request':
      if (!hasOnlyKeys(p, new Set(['streams', 'max_age_ms'])) || !Array.isArray(p.streams) || p.streams.length === 0) {
        return { ok: false, errorCode: 'INVALID_STREAM', errorMessage: 'Invalid telemetry.request streams.', requestId, type: msg.type };
      }
      if (!(p.streams.length === 1 && p.streams[0] === 'all')) {
        const seen = new Set();
        for (const s of p.streams) {
          if (typeof s !== 'string' || !TELEMETRY_STREAM_SET.has(s) || seen.has(s)) {
            return { ok: false, errorCode: 'INVALID_STREAM', errorMessage: `Invalid stream "${String(s)}".`, requestId, type: msg.type };
          }
          seen.add(s);
        }
      }
      if (p.max_age_ms !== undefined && (typeof p.max_age_ms !== 'number' || !Number.isInteger(p.max_age_ms) || p.max_age_ms < 0 || p.max_age_ms > 60000)) {
        return { ok: false, errorCode: 'INVALID_RANGE', errorMessage: 'max_age_ms must be 0..60000.', requestId, type: msg.type };
      }
      break;
  }

  return { ok: true, message: msg };
}

export function buildEnvelope({ seq, type, source, target, payload, requestId }) {
  const msg = {
    version: PROTOCOL_VERSION,
    type,
    seq,
    timestamp: Date.now(),
    source,
    target,
    ...(requestId ? { request_id: requestId } : {}),
    payload,
  };
  const json = JSON.stringify(msg);
  if (Buffer.byteLength(json, 'utf8') > MAX_MESSAGE_BYTES) {
    throw new Error(`Outbound message "${type}" exceeds ${MAX_MESSAGE_BYTES} bytes`);
  }
  return json;
}
