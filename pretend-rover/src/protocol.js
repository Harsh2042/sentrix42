export const PROTOCOL_VERSION = '1.0';
export const MAX_MESSAGE_BYTES = 4096;
export const SOFT_COMMAND_MAX_BYTES = 1024;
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
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
      return key;
    }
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

/**
 * Parses and validates an inbound JSON command envelope strictly per docs/messages.md.
 * Returns { ok: true, message } or { ok: false, errorCode, errorMessage, requestId, commandType }.
 */
export function parseAndValidateCommand(rawData, lastAcceptedSeq, nowMs = Date.now()) {
  const buf = Buffer.isBuffer(rawData)
    ? rawData
    : Buffer.from(String(rawData), 'utf8');

  if (buf.byteLength > MAX_MESSAGE_BYTES) {
    return {
      ok: false,
      errorCode: 'MESSAGE_TOO_LARGE',
      errorMessage: `Message exceeds ${MAX_MESSAGE_BYTES} byte limit.`,
      requestId: null,
      commandType: null,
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
      commandType: null,
    };
  }

  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Message must be a JSON object.',
      requestId: null,
      commandType: null,
    };
  }

  const requestId = isValidRequestId(msg.request_id) ? msg.request_id : null;
  const commandType = typeof msg.type === 'string' ? msg.type : null;

  const forbidden = findForbiddenKey(msg);
  if (forbidden) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN_FIELD',
      errorMessage: 'Credential-bearing field is forbidden in messages.',
      requestId,
      commandType,
    };
  }

  if (!hasOnlyKeys(msg, ENVELOPE_KEYS)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Unexpected envelope field.',
      requestId,
      commandType,
    };
  }

  if (typeof msg.version !== 'string') {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Missing or non-string version.',
      requestId,
      commandType,
    };
  }

  const major = msg.version.split('.')[0];
  if (msg.version !== PROTOCOL_VERSION && major !== '1') {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_VERSION',
      errorMessage: `Unsupported protocol version "${msg.version}". Expected "${PROTOCOL_VERSION}".`,
      requestId,
      commandType,
    };
  }
  if (msg.version !== PROTOCOL_VERSION) {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_VERSION',
      errorMessage: `Unsupported protocol minor version "${msg.version}". Expected "${PROTOCOL_VERSION}".`,
      requestId,
      commandType,
    };
  }

  if (!commandType || !COMMAND_TYPES.has(commandType)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Unknown or missing command type.',
      requestId,
      commandType,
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
      commandType,
    };
  }

  if (msg.seq === lastAcceptedSeq) {
    return {
      ok: false,
      errorCode: 'DUPLICATE_SEQ',
      errorMessage: `Duplicate sequence number ${msg.seq}.`,
      requestId,
      commandType,
    };
  }

  if (msg.seq < lastAcceptedSeq) {
    return {
      ok: false,
      errorCode: 'OUT_OF_ORDER_SEQ',
      errorMessage: `Out-of-order sequence number ${msg.seq} (last accepted ${lastAcceptedSeq}).`,
      requestId,
      commandType,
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
      commandType,
    };
  }

  if (!SOURCES.has(msg.source) || !SOURCES.has(msg.target)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'Invalid source or target.',
      requestId,
      commandType,
    };
  }

  if (!requestId) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'request_id must match ^[a-zA-Z0-9_-]{8,64}$.',
      requestId: null,
      commandType,
    };
  }

  if (!msg.payload || typeof msg.payload !== 'object' || Array.isArray(msg.payload)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorMessage: 'payload must be a JSON object.',
      requestId,
      commandType,
    };
  }

  // Freshness check (control.estop exempt from stale timestamp check)
  if (commandType !== 'control.estop') {
    const maxAge = commandType === 'control.move' ? 1000 : 5000;
    if (msg.timestamp > 0 && nowMs - msg.timestamp > maxAge) {
      return {
        ok: false,
        errorCode: 'STALE_COMMAND',
        errorMessage: `Command timestamp is older than ${maxAge} ms.`,
        requestId,
        commandType,
      };
    }
    if (msg.timestamp - nowMs > 2000) {
      return {
        ok: false,
        errorCode: 'FUTURE_TIMESTAMP',
        errorMessage: 'Command timestamp is more than 2000 ms in the future.',
        requestId,
        commandType,
      };
    }
  }

  const payloadError = validateCommandPayload(commandType, msg.payload);
  if (payloadError) {
    return {
      ok: false,
      errorCode: payloadError.errorCode,
      errorMessage: payloadError.errorMessage,
      requestId,
      commandType,
    };
  }

  return { ok: true, message: msg };
}

function validateCommandPayload(type, payload) {
  switch (type) {
    case 'control.move': {
      if (!hasOnlyKeys(payload, new Set(['direction', 'speed_pct', 'lease_ms']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in control.move.' };
      }
      if (!ALLOWED_DIRECTIONS.has(payload.direction)) {
        return { errorCode: 'INVALID_DIRECTION', errorMessage: 'Invalid movement direction.' };
      }
      if (typeof payload.speed_pct !== 'number' || !Number.isFinite(payload.speed_pct) || payload.speed_pct < 0 || payload.speed_pct > 100) {
        return { errorCode: 'INVALID_RANGE', errorMessage: 'speed_pct must be between 0 and 100.' };
      }
      if (typeof payload.lease_ms !== 'number' || !Number.isInteger(payload.lease_ms) || payload.lease_ms < 100 || payload.lease_ms > 500) {
        return { errorCode: 'INVALID_LEASE', errorMessage: 'lease_ms must be an integer between 100 and 500.' };
      }
      return null;
    }
    case 'control.stop': {
      if (!hasOnlyKeys(payload, new Set(['reason', 'brake_mode']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in control.stop.' };
      }
      if (!ALLOWED_STOP_REASONS.has(payload.reason)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid stop reason.' };
      }
      if (payload.brake_mode !== undefined && !ALLOWED_BRAKE_MODES.has(payload.brake_mode)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid brake_mode.' };
      }
      return null;
    }
    case 'control.estop': {
      if (!hasOnlyKeys(payload, new Set(['reason', 'note']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in control.estop.' };
      }
      if (!ALLOWED_ESTOP_REASONS.has(payload.reason)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Invalid estop reason.' };
      }
      if (payload.note !== undefined && payload.note !== null && (typeof payload.note !== 'string' || payload.note.length > 128)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'note must be a string <= 128 chars or null.' };
      }
      return null;
    }
    case 'control.estop_reset': {
      if (!hasOnlyKeys(payload, new Set(['confirm', 'reason']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in control.estop_reset.' };
      }
      if (typeof payload.confirm !== 'boolean') {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'confirm must be a boolean.' };
      }
      if (payload.reason !== undefined && payload.reason !== null && (typeof payload.reason !== 'string' || payload.reason.length > 128)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'reason must be a string <= 128 chars or null.' };
      }
      return null;
    }
    case 'mode.set': {
      if (!hasOnlyKeys(payload, new Set(['mode', 'reason']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in mode.set.' };
      }
      if (!ALLOWED_MODES.has(payload.mode)) {
        return { errorCode: 'INVALID_MODE', errorMessage: 'Unknown operating mode.' };
      }
      if (payload.reason !== undefined && payload.reason !== null && (typeof payload.reason !== 'string' || payload.reason.length > 128)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'reason must be a string <= 128 chars or null.' };
      }
      return null;
    }
    case 'system.ping': {
      if (!hasOnlyKeys(payload, new Set(['nonce']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in system.ping.' };
      }
      if (typeof payload.nonce !== 'string' || !NONCE_RE.test(payload.nonce)) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'nonce must match ^[a-zA-Z0-9_-]{4,32}$.' };
      }
      return null;
    }
    case 'telemetry.request': {
      if (!hasOnlyKeys(payload, new Set(['streams', 'max_age_ms']))) {
        return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unexpected field in telemetry.request.' };
      }
      if (!Array.isArray(payload.streams) || payload.streams.length === 0) {
        return { errorCode: 'INVALID_STREAM', errorMessage: 'streams must be a non-empty array.' };
      }
      if (payload.streams.length === 1 && payload.streams[0] === 'all') {
        // valid shorthand
      } else {
        const seen = new Set();
        for (const s of payload.streams) {
          if (typeof s !== 'string' || !TELEMETRY_STREAM_SET.has(s) || seen.has(s)) {
            return { errorCode: 'INVALID_STREAM', errorMessage: `Invalid or duplicate stream "${String(s)}".` };
          }
          seen.add(s);
        }
      }
      if (payload.max_age_ms !== undefined) {
        if (typeof payload.max_age_ms !== 'number' || !Number.isInteger(payload.max_age_ms) || payload.max_age_ms < 0 || payload.max_age_ms > 60000) {
          return { errorCode: 'INVALID_RANGE', errorMessage: 'max_age_ms must be an integer between 0 and 60000.' };
        }
      }
      return null;
    }
    default:
      return { errorCode: 'INVALID_PAYLOAD', errorMessage: 'Unsupported command.' };
  }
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
