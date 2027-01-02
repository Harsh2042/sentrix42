import fs from 'node:fs';
import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { config } from './config.js';
import {
  buildEnvelope,
  parseEnvelope,
  PROTOCOL_VERSION,
  validateClientCommand,
} from './protocol.js';
import {
  changePassword,
  createUser,
  deleteUser,
  formatClearSessionCookie,
  formatSessionCookie,
  getPublicSessionInfo,
  hasAdminUser,
  isRoleAllowedForWsCommand,
  listActiveSessions,
  listPublicUsers,
  loginUser,
  parseCookies,
  resetUserPassword,
  revokeSessionById,
  revokeSessionByToken,
  sweepExpiredSessions,
  updateUser,
  validateSessionToken,
} from './auth.js';
import { readRecentAudit, recordAudit, setAuditMirror } from './audit.js';
import {
  clearEmergencyState,
  getEmergencyState,
  setEmergencyStopSent,
  setEmergencyStopped,
  setEmergencyUnconfirmed,
} from './emergency.js';
import { loadModeHistory, recordModeEvent } from './modeHistory.js';
import {
  buildSettingsBackup,
  getAiSettings,
  getAllSettings,
  getBatteryLimits,
  getCameraSettings,
  getControlSettings,
  getGeneralSettings,
  getLogRetentionSettings,
  getMotorSettings,
  getRecordingSettings,
  getSensorSettings,
  restoreSettingsBackup,
  saveAiSettings,
  saveBatteryLimits,
  saveCameraSettings,
  saveControlSettings,
  saveGeneralSettings,
  saveLogRetentionSettings,
  saveMotorSettings,
  saveRecordingSettings,
  saveSensorSettings,
} from './settings.js';
import { createCameraProxy, resolveCameraConfig } from './cameraProxy.js';
import { createRecordingService } from './recordingService.js';
import { createAiService, verifyAiIngestToken } from './aiService.js';
import { createMissionService } from './missions.js';
import { createAnalyticsService } from './analytics.js';
import { createDeviceService } from './devices.js';
import { createMapService } from './mapService.js';
import { createGpsSourceService } from './gpsSources.js';
import { acknowledgeAlert, listAlerts, recordIncomingAlert, resolveAlert } from './alerts.js';
import { addLog, closeLogsDb, exportLogsCsv, initLogsDb, pruneOldLogs, queryLogs } from './logsDb.js';

const startedAt = Date.now();

// Connected authenticated web_app client sessions.
const clients = new Set();

// Explicit single-person control ownership (null = nobody holds control).
// { userId, username, role, tokenHash, acquiredAt }
let controlOwner = null;
// Track recent accepted control.move hold timestamps so idle sign-out never interrupts active driving.
const lastDriveHoldAtByToken = new Map();
const DRIVE_HOLD_PROTECT_MS = 1000;

function isSessionHoldingDrive(tokenHash) {
  if (!tokenHash || !controlOwner || controlOwner.tokenHash !== tokenHash) return false;
  const lastAt = lastDriveHoldAtByToken.get(tokenHash) || 0;
  return Date.now() - lastAt < DRIVE_HOLD_PROTECT_MS;
}

// Map request_id -> { client, commandType } for correlating rover command.ack replies.
const pendingRequests = new Map();

// Latest telemetry snapshot per stream for server-cached telemetry.request / reconnect.
const latestTelemetry = new Map();
const latestTelemetryAt = new Map();

// Single shared upstream WebSocket connection to config.roverUrl.
let roverWs = null;
let roverLinkState = 'disconnected';
let roverOutSeq = 0;
let roverLastInSeq = 0;
let roverReconnectCount = 0;
let roverReconnectTimer = null;
let roverHeartbeatTimer = null;
let roverLastSeenAt = 0;
let roverLastRttMs = null;
let roverPingSentAt = 0;
let hasEverConnectedRover = false;
let alertCounter = 1;
let shuttingDown = false;

const cameraProxy = createCameraProxy({
  addLog,
  getSessionId: currentLinkSession,
});

const recordingService = createRecordingService({
  getSessionId: currentLinkSession,
});

let missionService = null;

function sendServerRoverCommand(type, payload, timeoutMs = 1200) {
  if (!roverWs || roverWs.readyState !== WebSocket.OPEN) {
    return Promise.resolve({ ok: false, payload: null });
  }
  return new Promise((resolve) => {
    const reqId = `srv-${type.replace('.', '-')}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`;
    let settled = false;
    const done = (ok, ackPayload = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pendingRequests.delete(reqId);
      resolve({ ok, payload: ackPayload });
    };
    const timer = setTimeout(() => done(false, null), timeoutMs);
    pendingRequests.set(reqId, {
      client: null,
      commandType: type,
      fromMode: type === 'mode.set' ? getCurrentModeForHistory() : undefined,
      targetMode: type === 'mode.set' ? payload?.mode : undefined,
      onAck: (ackPayload) => done(ackPayload?.status === 'accepted', ackPayload),
    });
    try {
      const outbound = buildEnvelope({
        seq: nextRoverSeq(),
        type,
        source: 'server',
        target: 'rover',
        payload,
        requestId: reqId,
      });
      roverWs.send(outbound);
    } catch {
      done(false, null);
    }
  });
}

async function haltRoverAndSetStandby(reason = 'mission_halt') {
  // control.stop reason must match docs/messages.md ALLOWED_STOP_REASONS ('mode_change' / 'other').
  const stopRes = await sendServerRoverCommand('control.stop', {
    reason: 'mode_change',
    brake_mode: 'active_brake',
  });
  let standby = false;
  if (!getEmergencyState().estopLatched) {
    const modeRes = await sendServerRoverCommand('mode.set', {
      mode: 'standby',
      reason,
    });
    standby = modeRes.ok;
  }
  return { stopped: stopRes.ok, standby };
}

missionService = createMissionService({
  getLatestTelemetry: (streamKey) => {
    if (!latestTelemetry.has(streamKey)) return null;
    return {
      payload: latestTelemetry.get(streamKey),
      receivedAt: latestTelemetryAt.get(streamKey) ?? null,
    };
  },
  getEmergencyLatched: () => getEmergencyState().estopLatched,
  getRoverLinkState: () => roverLinkState,
  getRoverRttMs: () => roverLastRttMs,
  haltRoverAndSetStandby,
});

const analyticsService = createAnalyticsService({
  getLatestTelemetry: (streamKey) => {
    if (!latestTelemetry.has(streamKey)) return null;
    return {
      payload: latestTelemetry.get(streamKey),
      receivedAt: latestTelemetryAt.get(streamKey) ?? null,
    };
  },
  getRoverRttMs: () => roverLastRttMs,
  getRoverLinkState: () => roverLinkState,
  getActiveMissionId: () => missionService?.getOpenMissionId() || null,
});

const aiService = createAiService({
  onBroadcastTelemetry: (payload) => broadcastTelemetry('telemetry.ai', payload, 'ai'),
  onBroadcastAlert: (payload) => broadcastTelemetry('telemetry.alerts', payload, 'ai'),
  onDetectionEvent: (ev) => {
    missionService.recordDetection(ev);
    recordingService.triggerAiClip(ev);
  },
  onPerformanceSample: (sample) => analyticsService.recordAiPerformanceSample(sample),
});

let lastCameraStatusSnapshot = null;
const deviceService = createDeviceService({
  getLatestTelemetry: (streamKey) => {
    if (!latestTelemetry.has(streamKey)) return null;
    return {
      payload: latestTelemetry.get(streamKey),
      receivedAt: latestTelemetryAt.get(streamKey) ?? null,
    };
  },
  getRoverLinkState: () => roverLinkState,
  getAiStatus: () => aiService.getStatus(),
  getCameraStatusSnapshot: () => lastCameraStatusSnapshot,
});
const mapService = createMapService();
const gpsSourceService = createGpsSourceService({
  getLatestSensors: () => {
    if (!latestTelemetry.has('telemetry.sensors')) return null;
    return {
      payload: latestTelemetry.get('telemetry.sensors'),
      receivedAt: latestTelemetryAt.get('telemetry.sensors') ?? null,
    };
  },
  onExternalGpsSample: ({ gps, simulated, updated_at_ms }) => {
    mapService.recordGpsSample({ gps, updated_at_ms }, Date.now(), simulated);
  },
});

function buildEmergencyAlertPayload(em, event = 'raised') {
  const now = Date.now();
  if (event === 'cleared') {
    return {
      alert_id: 'alrt-srv-estop',
      event: 'cleared',
      severity: 'info',
      category: 'safety',
      code: 'ESTOP_ACTIVE',
      message: `Emergency reset by ${em.lastResetBy || 'operator'}. Mode is Standby.`,
      source_subsystem: 'server',
      active: false,
      ack_required: false,
      raised_at: em.triggeredAt || now,
      cleared_at: em.lastResetAt || now,
      error_code: null,
    };
  }
  const msg =
    em.status === 'stopped'
      ? 'Stopped — Emergency latched. All movement is rejected.'
      : em.status === 'stop_sent'
        ? 'Stop sent — awaiting rover confirmation.'
        : 'Not confirmed. Use the physical stop.';
  return {
    alert_id: 'alrt-srv-estop',
    event,
    severity: em.status === 'unconfirmed' ? 'fatal' : 'critical',
    category: 'safety',
    code: 'ESTOP_ACTIVE',
    message: msg,
    source_subsystem: 'server',
    active: true,
    ack_required: true,
    raised_at: em.triggeredAt || now,
    cleared_at: null,
    error_code: 'ESTOP_ACTIVE',
  };
}

function getClientIp(req) {
  return req.socket?.remoteAddress || null;
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser CLI/curl requests have no Origin header
  return config.allowedOrigins.has(origin);
}

function extractSessionToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[config.sessionCookieName] || null;
}

function nextRoverSeq() {
  roverOutSeq += 1;
  return roverOutSeq;
}

function getEffectiveMaxSpeedPct() {
  const saved = getMotorSettings().maxSpeedLimitPct;
  return Math.min(config.roverMaxSpeedPct, saved);
}

async function syncSpeedLimitToRover(limitPct) {
  if (!config.roverSimulated) return;
  try {
    const roverHttp = new URL(config.roverUrl);
    roverHttp.protocol = roverHttp.protocol === 'wss:' ? 'https:' : 'http:';
    roverHttp.pathname = '/sim/limits';
    roverHttp.search = '';
    await fetch(roverHttp.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxSpeedPct: limitPct }),
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // Real ESP32 hardware may not expose HTTP /sim/limits; firmware enforces its own configured limit.
  }
}

const TAB_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

function extractTabId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return TAB_ID_RE.test(trimmed) ? trimmed : null;
}

function getHttpTabId(req, url) {
  return (
    extractTabId(req.headers['x-sentrix-tab-id']) ||
    extractTabId(url?.searchParams?.get('tabId'))
  );
}

function isTabControlOwner(tokenHash, tabId) {
  return Boolean(
    controlOwner &&
    tokenHash &&
    tabId &&
    controlOwner.tokenHash === tokenHash &&
    controlOwner.tabId === tabId
  );
}

function getPublicControlStatus(session = null, tabId = null) {
  const isOwner = Boolean(session && isTabControlOwner(session.tokenHash, tabId));
  const sameUserOtherTab = Boolean(
    controlOwner &&
    session &&
    controlOwner.tokenHash === session.tokenHash &&
    !isOwner
  );
  const ctrlSettings = getControlSettings();
  return {
    owner: controlOwner
      ? {
          username: controlOwner.username,
          role: controlOwner.role,
          acquiredAt: controlOwner.acquiredAt,
        }
      : null,
    isOwner,
    sameUserOtherTab,
    movementLocked: Boolean(controlOwner && !isOwner),
    adminMovementLock: Boolean(ctrlSettings.movementLock),
    stopTimeoutMs: ctrlSettings.stopTimeoutMs,
    joystickSensitivity: ctrlSettings.joystickSensitivity,
    maxSpeedPct: getEffectiveMaxSpeedPct(),
    hardwareMaxSpeedPct: config.roverMaxSpeedPct,
  };
}

function sendSafeStopToRover(reason = 'link_loss') {
  if (!roverWs || roverWs.readyState !== WebSocket.OPEN) return;
  try {
    const stopId = `srv-stop-${Date.now().toString(36)}`;
    const outbound = buildEnvelope({
      seq: nextRoverSeq(),
      type: 'control.stop',
      source: 'server',
      target: 'rover',
      payload: { reason, brake_mode: 'active_brake' },
      requestId: stopId,
    });
    pendingRequests.set(stopId, { client: null, commandType: 'control.stop' });
    roverWs.send(outbound);
  } catch (err) {
    console.error('[server] Failed to send safety stop:', err.message);
  }
}

function releaseControlOwner({ reason = 'operator_release', ip = null, auditEvent = 'control_released' } = {}) {
  if (!controlOwner) return;
  const prev = controlOwner;
  controlOwner = null;
  lastDriveHoldAtByToken.delete(prev.tokenHash);
  sendSafeStopToRover(reason === 'link_loss' || reason === 'session_revoked' ? 'link_loss' : 'operator_release');
  missionService?.recordMoveStop(reason, prev.username);
  recordAudit({
    event: auditEvent,
    username: prev.username,
    role: prev.role,
    channel: 'http',
    action: 'control.release',
    reason,
    ip,
  });
}

function sendToClient(client, type, payload, source = 'server', requestId = undefined) {
  if (client.ws.readyState !== WebSocket.OPEN) return;
  client.outSeq += 1;
  try {
    const raw = buildEnvelope({
      seq: client.outSeq,
      type,
      source,
      target: 'web_app',
      payload,
      requestId,
    });
    client.ws.send(raw);
  } catch (err) {
    console.error('[server] Failed to send to client:', err.message);
  }
}

function broadcastTelemetry(type, payload, source = 'rover', requestId = undefined) {
  if (type === 'telemetry.alerts') {
    const stored = recordIncomingAlert(payload, source);
    if (stored) {
      missionService?.recordAlert(payload, source);
    }
  }
  for (const client of clients) {
    // Re-check session hasn't expired before pushing telemetry.
    const check = validateSessionToken(client.rawToken, { touch: false, ip: client.ip, isHoldingDrive: isSessionHoldingDrive });
    if (!check.ok) {
      closeClientUnauthorized(client, 'Session expired');
      continue;
    }
    sendToClient(client, type, payload, source, requestId);
  }
}

function closeClientUnauthorized(client, reason = 'Session expired') {
  try {
    client.ws.close(4401, reason);
  } catch {
    // ignore close race
  }
}

function closeClientsByTokenHashes(hashes, reason = 'Session revoked') {
  const set = new Set(hashes);
  for (const h of set) lastDriveHoldAtByToken.delete(h);
  if (controlOwner && set.has(controlOwner.tokenHash)) {
    releaseControlOwner({ reason: 'session_revoked', auditEvent: 'control_auto_released' });
  }
  for (const client of clients) {
    if (set.has(client.tokenHash)) {
      closeClientUnauthorized(client, reason);
    }
  }
}

function buildServerNetworkPayload() {
  const linkState =
    roverLinkState === 'connecting' ? 'reconnecting' : roverLinkState;
  return {
    link_state: linkState,
    transport: 'unknown',
    network_label: 'rover-link',
    simulated: config.roverSimulated,
    rssi_dbm: null,
    rtt_ms: roverLastRttMs,
    packet_loss_pct: null,
    rx_rate_bps: null,
    tx_rate_bps: null,
    last_cmd_age_ms: null,
    reconnect_count: roverReconnectCount,
    error_code: linkState === 'connected' ? null : 'ROVER_OFFLINE',
  };
}

let roverLinkSeq = 0;
let lastTelemetrySnapshots = {
  sensorStatus: null,
  batteryStatus: null,
  cameraStatus: null,
  aiStatus: null,
  aiLabel: null,
  fwVersion: null,
  restartCount: null,
};

function currentLinkSession() {
  return roverLinkSeq > 0 ? `rover-link-${roverLinkSeq}` : null;
}

function setRoverLinkState(nextState) {
  if (roverLinkState === nextState) return;
  roverLinkState = nextState;
  if (nextState === 'connected') roverLinkSeq += 1;
  console.log(`[server] Rover link state -> ${nextState}`);
  addLog({
    category: 'connection',
    part: 'network',
    source: 'server',
    level: nextState === 'disconnected' ? 'warning' : 'info',
    description: `Rover link state changed to ${nextState}.`,
    sessionId: currentLinkSession(),
  });
  broadcastTelemetry('telemetry.network', buildServerNetworkPayload(), 'server');
}

function getCurrentModeForHistory() {
  if (getEmergencyState().estopLatched) return 'emergency';
  return latestTelemetry.get('telemetry.system')?.mode || 'standby';
}

function rejectPendingOnRoverLoss() {
  for (const [reqId, pending] of pendingRequests.entries()) {
    if (pending.commandType === 'control.estop') {
      const em = setEmergencyUnconfirmed();
      recordAudit({
        event: 'estop_unconfirmed',
        username: pending.client?.username || null,
        role: pending.client?.role || null,
        channel: 'ws',
        action: 'control.estop',
        reason: 'rover_disconnected',
        ip: pending.client?.ip || null,
      });
      broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(em, 'updated'), 'server');
      if (pending.client) {
        sendToClient(
          pending.client,
          'command.ack',
          {
            command_type: pending.commandType,
            status: 'rejected',
            error_code: 'ROVER_OFFLINE',
            error_message: 'Not confirmed. Use the physical stop.',
            result: { server_estop_latched: true },
          },
          'server',
          reqId
        );
      }
    } else if (pending.commandType === 'control.estop_reset') {
      recordAudit({
        event: 'estop_reset_rejected',
        username: pending.client?.username || null,
        role: pending.client?.role || null,
        channel: 'ws',
        action: 'control.estop_reset',
        reason: 'rover_disconnected',
        ip: pending.client?.ip || null,
      });
      if (pending.client) {
        sendToClient(
          pending.client,
          'command.ack',
          {
            command_type: pending.commandType,
            status: 'rejected',
            error_code: 'ROVER_OFFLINE',
            error_message: 'Rover disconnected before confirming reset; Emergency stays latched.',
            result: null,
          },
          'server',
          reqId
        );
      }
    } else if (pending.client) {
      sendToClient(
        pending.client,
        'command.ack',
        {
          command_type: pending.commandType,
          status: 'rejected',
          error_code: 'ROVER_OFFLINE',
          error_message: 'Rover connection lost before reply.',
          result: null,
        },
        'server',
        reqId
      );
    }
    pendingRequests.delete(reqId);
    if (pending.onAck) pending.onAck(null);
  }
  missionService?.recordMoveStop('rover_link_loss', 'server');
}

function clearRoverTimers() {
  if (roverHeartbeatTimer) {
    clearInterval(roverHeartbeatTimer);
    roverHeartbeatTimer = null;
  }
}

function scheduleRoverReconnect() {
  if (shuttingDown || roverReconnectTimer) return;
  const delay = Math.min(
    config.roverReconnectMaxMs,
    config.roverReconnectMinMs * Math.max(1, Math.min(roverReconnectCount + 1, 5))
  );
  setRoverLinkState(hasEverConnectedRover ? 'reconnecting' : 'connecting');
  roverReconnectTimer = setTimeout(() => {
    roverReconnectTimer = null;
    connectToRover();
  }, delay);
}

function connectToRover() {
  if (shuttingDown) return;
  if (roverWs && (roverWs.readyState === WebSocket.OPEN || roverWs.readyState === WebSocket.CONNECTING)) {
    return;
  }

  setRoverLinkState(hasEverConnectedRover ? 'reconnecting' : 'connecting');
  console.log(`[server] Connecting to rover at ${config.roverUrl} ...`);

  const wsOptions = { maxPayload: 4096 };
  if (config.roverAuthToken) {
    // Send both standard Bearer and X-Rover-Token (links2004/WebSockets reserves Authorization for Basic auth).
    wsOptions.headers = {
      Authorization: `Bearer ${config.roverAuthToken}`,
      'X-Rover-Token': config.roverAuthToken,
    };
  }
  const ws = new WebSocket(config.roverUrl, wsOptions);
  roverWs = ws;

  ws.on('open', () => {
    if (hasEverConnectedRover) {
      roverReconnectCount += 1;
    }
    hasEverConnectedRover = true;
    roverOutSeq = 0;
    roverLastInSeq = 0;
    roverLastSeenAt = Date.now();
    setRoverLinkState('connected');
    syncSpeedLimitToRover(getEffectiveMaxSpeedPct());

    broadcastTelemetry(
      'telemetry.alerts',
      {
        alert_id: `alrt-srv-conn-${String(alertCounter++).padStart(4, '0')}`,
        event: 'cleared',
        severity: 'info',
        category: 'network',
        code: 'COMM_LOSS',
        message: 'Server connected to rover link.',
        source_subsystem: 'server',
        active: false,
        ack_required: false,
        raised_at: Date.now(),
        cleared_at: Date.now(),
        error_code: null,
      },
      'server'
    );

    // If server is locked in Emergency, immediately re-apply control.estop on rover reconnect.
    if (getEmergencyState().estopLatched) {
      const reapplyId = `srv-estop-${Date.now().toString(36)}`;
      recordAudit({
        event: 'estop_reapplied_on_reconnect',
        username: 'server',
        role: 'Admin',
        channel: 'ws',
        action: 'control.estop',
        reason: 'server_latch_active',
        ip: null,
      });
      try {
        const outbound = buildEnvelope({
          seq: nextRoverSeq(),
          type: 'control.estop',
          source: 'server',
          target: 'rover',
          payload: { reason: 'comm_loss', note: 'Re-applying latched server Emergency' },
          requestId: reapplyId,
        });
        pendingRequests.set(reapplyId, { client: null, commandType: 'control.estop', isReapply: true });
        ws.send(outbound);
      } catch (err) {
        console.error('[server] Failed to re-apply E-stop on reconnect:', err.message);
      }
    }

    clearRoverTimers();
    roverHeartbeatTimer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - roverLastSeenAt > config.roverDeadAfterMs) {
        console.warn('[server] Rover heartbeat timed out; resetting socket.');
        ws.terminate();
        return;
      }
      roverPingSentAt = Date.now();
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }, config.roverHeartbeatMs);
  });

  ws.on('pong', () => {
    roverLastSeenAt = Date.now();
    if (roverPingSentAt > 0) {
      roverLastRttMs = roverLastSeenAt - roverPingSentAt;
    }
  });

  ws.on('message', (data) => {
    roverLastSeenAt = Date.now();
    handleRoverMessage(data);
  });

  ws.on('close', () => {
    clearRoverTimers();
    if (roverWs === ws) {
      roverWs = null;
      rejectPendingOnRoverLoss();
      if (hasEverConnectedRover) {
        broadcastTelemetry(
          'telemetry.alerts',
          {
            alert_id: `alrt-srv-loss-${String(alertCounter++).padStart(4, '0')}`,
            event: 'raised',
            severity: 'critical',
            category: 'network',
            code: 'COMM_LOSS',
            message: 'Server lost connection to rover.',
            source_subsystem: 'server',
            active: true,
            ack_required: true,
            raised_at: Date.now(),
            cleared_at: null,
            error_code: 'COMM_LOSS',
          },
          'server'
        );
      }
      setRoverLinkState('disconnected');
      scheduleRoverReconnect();
    }
  });

  ws.on('unexpected-response', (_req, res) => {
    const code = res.statusCode || 0;
    if (code === 401) {
      console.error('[server] Rover rejected WebSocket handshake (401 Unauthorized). Check ROVER_AUTH_TOKEN.');
    } else if (code === 409) {
      console.error('[server] Rover refused WebSocket handshake (409 Conflict): another client is already connected.');
    } else {
      console.warn(`[server] Rover returned unexpected HTTP status ${code} during WebSocket handshake.`);
    }
    try { res.resume(); } catch {}
    clearRoverTimers();
    if (roverWs === ws) {
      roverWs = null;
      rejectPendingOnRoverLoss();
      setRoverLinkState('disconnected');
      scheduleRoverReconnect();
    }
  });

  ws.on('error', (err) => {
    console.warn(`[server] Rover socket error: ${err.message}`);
  });
}

function handleRoverMessage(rawData) {
  const parsed = parseEnvelope(rawData);
  if (!parsed.ok) {
    console.warn(`[server] Dropped invalid rover message: ${parsed.errorCode}`);
    return;
  }

  const msg = parsed.message;
  if (msg.seq <= roverLastInSeq) return;
  roverLastInSeq = msg.seq;

  if (msg.type === 'command.ack') {
    const reqId = msg.request_id;
    const pending = reqId ? pendingRequests.get(reqId) : null;
    if (pending) {
      pendingRequests.delete(reqId);
      if (pending.commandType !== 'system.ping') {
        addLog({
          category: pending.commandType === 'control.estop' || pending.commandType === 'control.estop_reset' ? 'emergency' : 'reply',
          part: pending.commandType.startsWith('control.') ? 'motors' : 'esp32',
          source: 'rover',
          level: msg.payload?.status === 'accepted' ? 'info' : 'warning',
          description: `Reply to ${pending.commandType}: ${msg.payload?.status}${msg.payload?.error_code ? ` (${msg.payload.error_code})` : ''}.`,
          sessionId: currentLinkSession(),
        });
      }
      if (pending.onAck) {
        pending.onAck(msg.payload);
      }
      if (pending.commandType === 'control.move' && msg.payload?.status === 'accepted') {
        if (pending.client?.tokenHash && pending.moveSpeedPct > 0) {
          lastDriveHoldAtByToken.set(pending.client.tokenHash, Date.now());
        }
        missionService?.recordMoveStart({
          direction: pending.moveDirection,
          speedPct: pending.moveSpeedPct,
          actor: pending.client ? `${pending.client.username} (${pending.client.role})` : 'server',
        });
      } else if (pending.commandType === 'control.move' && msg.payload?.status !== 'accepted') {
        if (pending.client?.tokenHash) {
          lastDriveHoldAtByToken.delete(pending.client.tokenHash);
        }
      } else if (pending.commandType === 'control.stop' && msg.payload?.status === 'accepted') {
        missionService?.recordMoveStop(
          pending.stopReason || 'operator_stop',
          pending.client ? `${pending.client.username} (${pending.client.role})` : 'server'
        );
      }
      if (pending.commandType === 'control.estop') {
        if (msg.payload?.status === 'accepted') {
          const em = setEmergencyStopped();
          recordAudit({
            event: 'estop_confirmed',
            username: pending.client?.username || 'server',
            role: pending.client?.role || null,
            channel: 'ws',
            action: 'control.estop',
            reason: pending.isReapply ? 'reapplied_on_reconnect' : 'rover_confirmed',
            ip: pending.client?.ip || null,
          });
          broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(em, 'updated'), 'server');
        } else {
          const em = setEmergencyUnconfirmed();
          recordAudit({
            event: 'estop_unconfirmed',
            username: pending.client?.username || 'server',
            role: pending.client?.role || null,
            channel: 'ws',
            action: 'control.estop',
            reason: msg.payload?.error_code || 'rover_rejected',
            ip: pending.client?.ip || null,
          });
          broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(em, 'updated'), 'server');
        }
      } else if (pending.commandType === 'mode.set') {
        recordModeEvent({
          username: pending.client?.username || null,
          role: pending.client?.role || null,
          fromMode: pending.fromMode || getCurrentModeForHistory(),
          toMode: pending.targetMode || null,
          status: msg.payload?.status === 'accepted' ? 'accepted' : 'rejected',
          errorCode: msg.payload?.error_code || null,
          reason:
            msg.payload?.status === 'accepted'
              ? `Rover confirmed switch to ${pending.targetMode === 'standby' ? 'Standby' : pending.targetMode}.`
              : msg.payload?.error_message || 'Rejected by rover.',
          source: 'rover',
        });
      } else if (pending.commandType === 'control.estop_reset') {
        if (msg.payload?.status === 'accepted') {
          const em = clearEmergencyState({
            username: pending.client?.username,
            role: pending.client?.role,
          });
          recordModeEvent({
            username: pending.client?.username || null,
            role: pending.client?.role || null,
            fromMode: 'emergency',
            toMode: 'standby',
            status: 'accepted',
            errorCode: null,
            reason: 'Emergency reset confirmed by rover; returned to Standby.',
            source: 'rover',
          });
          recordAudit({
            event: 'estop_reset_confirmed',
            username: pending.client?.username || null,
            role: pending.client?.role || null,
            channel: 'ws',
            action: 'control.estop_reset',
            reason: 'returned_to_standby',
            ip: pending.client?.ip || null,
          });
          broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(em, 'cleared'), 'server');
          missionService?.recordEstopReset({
            actor: pending.client ? `${pending.client.username} (${pending.client.role})` : 'operator',
          });
        } else {
          recordAudit({
            event: 'estop_reset_rejected',
            username: pending.client?.username || null,
            role: pending.client?.role || null,
            channel: 'ws',
            action: 'control.estop_reset',
            reason: msg.payload?.error_code || 'rover_rejected',
            ip: pending.client?.ip || null,
          });
        }
      }

      if (pending.client) {
        sendToClient(pending.client, 'command.ack', msg.payload, 'rover', reqId);
      }
    }
    return;
  }

  if (msg.type.startsWith('telemetry.')) {
    if (msg.type === 'telemetry.system' && msg.payload?.estop_latched === true && !getEmergencyState().estopLatched) {
      const em = setEmergencyStopped({ reason: 'rover_reported_estop' });
      recordAudit({
        event: 'estop_confirmed',
        username: 'rover',
        role: null,
        channel: 'ws',
        action: 'telemetry.system',
        reason: 'rover_reported_estop_latched',
        ip: null,
      });
      broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(em, 'raised'), 'server');
    }
    if (msg.type !== 'telemetry.alerts') {
      latestTelemetry.set(msg.type, msg.payload);
      latestTelemetryAt.set(msg.type, Date.now());
    }

    // Record meaningful subsystem & firmware transitions (avoid 1 Hz duplicate spam).
    const sid = currentLinkSession();
    if (msg.type === 'telemetry.system') {
      const fw = msg.payload?.fw_version ?? null;
      const rc = msg.payload?.restart_count ?? null;
      if (fw && fw !== lastTelemetrySnapshots.fwVersion) {
        addLog({
          category: 'firmware',
          part: 'esp32',
          source: 'rover',
          level: 'info',
          description: `Firmware version reported: ${fw} (reset reason: ${msg.payload?.last_reset_reason || 'unknown'}).`,
          sessionId: sid,
        });
        lastTelemetrySnapshots.fwVersion = fw;
      }
      if (rc !== null && lastTelemetrySnapshots.restartCount !== null && rc !== lastTelemetrySnapshots.restartCount) {
        addLog({
          category: 'firmware',
          part: 'esp32',
          source: 'rover',
          level: 'info',
          description: `ESP32 restart count changed: ${lastTelemetrySnapshots.restartCount} -> ${rc}.`,
          sessionId: sid,
        });
      }
      if (rc !== null) lastTelemetrySnapshots.restartCount = rc;
    } else if (msg.type === 'telemetry.sensors') {
      if (gpsSourceService.getActiveSourceType() === 'esp32') {
        mapService.recordGpsSample(msg.payload);
      }
      const st = msg.payload?.status || 'unknown';
      if (st !== lastTelemetrySnapshots.sensorStatus) {
        addLog({
          category: 'sensor',
          part: 'sensors',
          source: 'rover',
          level: st === 'fault' ? 'error' : st === 'ok' ? 'info' : 'warning',
          description: `Sensors status changed to ${st}${msg.payload?.error_code ? ` (${msg.payload.error_code})` : ''}.`,
          sessionId: sid,
        });
        lastTelemetrySnapshots.sensorStatus = st;
      }
    } else if (msg.type === 'telemetry.battery') {
      const st = msg.payload?.status || 'unknown';
      if (st !== lastTelemetrySnapshots.batteryStatus) {
        addLog({
          category: 'battery',
          part: 'battery',
          source: 'rover',
          level: st === 'critical' ? 'critical' : st === 'low' || st === 'fault' ? 'warning' : 'info',
          description: `Battery status changed to ${st} (${msg.payload?.voltage_v ?? 'Unknown'} V).`,
          sessionId: sid,
        });
        lastTelemetrySnapshots.batteryStatus = st;
      }
    } else if (msg.type === 'telemetry.camera') {
      const st = msg.payload?.status || 'unknown';
      if (st !== lastTelemetrySnapshots.cameraStatus) {
        addLog({
          category: 'camera',
          part: 'camera',
          source: 'rover',
          level: st === 'fault' ? 'error' : st === 'offline' ? 'warning' : 'info',
          description: `Camera status changed to ${st}${msg.payload?.error_code ? ` (${msg.payload.error_code})` : ''}.`,
          sessionId: sid,
        });
        lastTelemetrySnapshots.cameraStatus = st;
      }
    } else if (msg.type === 'telemetry.motors') {
      if (msg.payload?.commanded_speed_pct === 0) {
        missionService?.recordMoveStop('motors_zero', 'rover');
      }
    } else if (msg.type === 'telemetry.ai') {
      const st = msg.payload?.status || 'unknown';
      const lbl = msg.payload?.detections?.[0]?.label || null;
      if (st !== lastTelemetrySnapshots.aiStatus || (lbl && lbl !== lastTelemetrySnapshots.aiLabel)) {
        addLog({
          category: 'ai',
          part: 'ai',
          source: 'rover',
          level: st === 'fault' ? 'error' : st === 'unavailable' ? 'warning' : 'info',
          description: `AI status: ${st}${lbl ? ` · top detection: ${lbl}` : ''}${msg.payload?.error_code ? ` (${msg.payload.error_code})` : ''}.`,
          sessionId: sid,
        });
        lastTelemetrySnapshots.aiStatus = st;
        lastTelemetrySnapshots.aiLabel = lbl;
      }
    }

    broadcastTelemetry(msg.type, msg.payload, 'rover', msg.request_id);
  }
}

function forwardToRover(msg, client) {
  if (!roverWs || roverWs.readyState !== WebSocket.OPEN) {
    if (msg.type === 'control.estop') {
      const em = setEmergencyUnconfirmed();
      recordAudit({
        event: 'estop_unconfirmed',
        username: client.username,
        role: client.role,
        channel: 'ws',
        action: 'control.estop',
        reason: 'ROVER_OFFLINE',
        ip: client.ip,
      });
      broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(em, 'raised'), 'server');
      sendToClient(
        client,
        'command.ack',
        {
          command_type: msg.type,
          status: 'rejected',
          error_code: 'ROVER_OFFLINE',
          error_message: 'Not confirmed. Use the physical stop.',
          result: { server_estop_latched: true },
        },
        'server',
        msg.request_id
      );
    } else {
      if (msg.type === 'mode.set') {
        recordModeEvent({
          username: client.username,
          role: client.role,
          fromMode: getCurrentModeForHistory(),
          toMode: msg.payload.mode,
          status: 'rejected',
          errorCode: 'ROVER_OFFLINE',
          reason: 'Rover is offline and could not check the mode change.',
          source: 'server',
        });
      }
      if (msg.type === 'control.estop_reset') {
        recordAudit({
          event: 'estop_reset_rejected',
          username: client.username,
          role: client.role,
          channel: 'ws',
          action: 'control.estop_reset',
          reason: 'ROVER_OFFLINE',
          ip: client.ip,
        });
      }
      sendToClient(
        client,
        'command.ack',
        {
          command_type: msg.type,
          status: 'rejected',
          error_code: 'ROVER_OFFLINE',
          error_message: 'Rover is not connected to server.',
          result: null,
        },
        'server',
        msg.request_id
      );
    }
    return;
  }

  try {
    const outbound = buildEnvelope({
      seq: nextRoverSeq(),
      type: msg.type,
      source: msg.source,
      target: 'rover',
      payload: msg.payload,
      requestId: msg.request_id,
    });
    pendingRequests.set(msg.request_id, {
      client,
      commandType: msg.type,
      fromMode: msg.type === 'mode.set' ? getCurrentModeForHistory() : undefined,
      targetMode: msg.type === 'mode.set' ? msg.payload.mode : undefined,
      moveDirection: msg.type === 'control.move' ? msg.payload.direction : undefined,
      moveSpeedPct: msg.type === 'control.move' ? msg.payload.speed_pct : undefined,
      stopReason: msg.type === 'control.stop' ? (msg.payload.reason || 'operator_stop') : undefined,
    });
    if (msg.type !== 'system.ping') {
      addLog({
        category: msg.type === 'mode.set' ? 'mode' : msg.type === 'control.estop' || msg.type === 'control.estop_reset' ? 'emergency' : 'command',
        part: msg.type.startsWith('control.') ? 'motors' : 'esp32',
        source: client.username || 'web_app',
        level: msg.type === 'control.estop' ? 'critical' : 'info',
        description: `Command sent: ${msg.type}${msg.type === 'mode.set' ? ` (${msg.payload.mode})` : msg.type === 'control.move' ? ` (${msg.payload.direction} ${msg.payload.speed_pct}%)` : ''}.`,
        sessionId: currentLinkSession(),
      });
    }
    roverWs.send(outbound);
  } catch (err) {
    pendingRequests.delete(msg.request_id);
    sendToClient(
      client,
      'command.ack',
      {
        command_type: msg.type,
        status: 'rejected',
        error_code: 'INVALID_PAYLOAD',
        error_message: err.message,
        result: null,
      },
      'server',
      msg.request_id
    );
  }
}

function handleClientMessage(client, rawData) {
  // First peek at message type so background auto-ping does NOT keep an idle session alive.
  let isBackgroundPing = false;
  try {
    const peek = JSON.parse(Buffer.isBuffer(rawData) ? rawData.toString('utf8') : String(rawData));
    if (peek && peek.type === 'system.ping') isBackgroundPing = true;
  } catch {
    // full validation runs below
  }

  // Always re-validate session and role on EVERY incoming WebSocket message.
  const sessionCheck = validateSessionToken(client.rawToken, {
    touch: !isBackgroundPing,
    ip: client.ip,
    isHoldingDrive: isSessionHoldingDrive,
  });
  if (!sessionCheck.ok) {
    recordAudit({
      event: 'rejected_action',
      username: client.username,
      role: client.role,
      channel: 'ws',
      action: 'message',
      reason: `session_${sessionCheck.reason}`,
      ip: client.ip,
    });
    closeClientUnauthorized(client, 'Session expired');
    return;
  }

  const session = sessionCheck.session;
  client.role = session.role;

  const validated = validateClientCommand(rawData, client.lastInSeq);
  if (!validated.ok) {
    recordAudit({
      event: 'rejected_action',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: validated.type || 'unknown',
      reason: validated.errorCode,
      ip: client.ip,
    });
    if (validated.requestId) {
      sendToClient(
        client,
        'command.ack',
        {
          command_type: validated.type || 'unknown',
          status: 'rejected',
          error_code: validated.errorCode,
          error_message: validated.errorMessage,
          result: null,
        },
        'server',
        validated.requestId
      );
    }
    console.warn(`[server] Rejected client command from ${session.username}: ${validated.errorCode}`);
    return;
  }

  const msg = validated.message;
  client.lastInSeq = msg.seq;

  // Role check on server for EVERY message type.
  if (!isRoleAllowedForWsCommand(session.role, msg.type)) {
    if (msg.type === 'mode.set') {
      recordModeEvent({
        username: session.username,
        role: session.role,
        fromMode: getCurrentModeForHistory(),
        toMode: msg.payload.mode,
        status: 'rejected',
        errorCode: 'UNAUTHORIZED',
        reason: `Role "${session.role}" cannot change operating mode.`,
        source: 'server',
      });
    }
    recordAudit({
      event: 'rejected_action',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: msg.type,
      reason: 'role_forbidden',
      ip: client.ip,
    });
    sendToClient(
      client,
      'command.ack',
      {
        command_type: msg.type,
        status: 'rejected',
        error_code: 'UNAUTHORIZED',
        error_message: `Role "${session.role}" is not permitted to run ${msg.type}.`,
        result: null,
      },
      'server',
      msg.request_id
    );
    return;
  }

  if (msg.type === 'system.ping' && msg.target === 'server') {
    sendToClient(
      client,
      'command.ack',
      {
        command_type: 'system.ping',
        status: 'accepted',
        error_code: null,
        error_message: null,
        result: {
          echo_nonce: msg.payload.nonce,
          responder_timestamp: Date.now(),
          responder_uptime_ms: Date.now() - startedAt,
        },
      },
      'server',
      msg.request_id
    );
    return;
  }

  if (msg.type === 'telemetry.request' && msg.target === 'server') {
    const requested =
      msg.payload.streams.length === 1 && msg.payload.streams[0] === 'all'
        ? ['system', 'network', 'battery', 'motors', 'sensors', 'camera', 'ai', 'alerts']
        : msg.payload.streams;
    sendToClient(
      client,
      'command.ack',
      {
        command_type: 'telemetry.request',
        status: 'accepted',
        error_code: null,
        error_message: null,
        result: { streams: requested },
      },
      'server',
      msg.request_id
    );
    for (const s of requested) {
      if (s === 'network') {
        sendToClient(client, 'telemetry.network', buildServerNetworkPayload(), 'server', msg.request_id);
      } else if (latestTelemetry.has(`telemetry.${s}`)) {
        sendToClient(client, `telemetry.${s}`, latestTelemetry.get(`telemetry.${s}`), 'rover', msg.request_id);
      }
    }
    return;
  }

  // Explicit single-person controller lock (movement/mode require owning control).
  const controllerOnly =
    msg.type === 'control.move' ||
    msg.type === 'control.stop' ||
    msg.type === 'control.estop_reset' ||
    msg.type === 'mode.set';

  if (controllerOnly) {
    const isOwner = isTabControlOwner(client.tokenHash, client.tabId);
    const allowResetUnclaimed = msg.type === 'control.estop_reset' && controlOwner === null;
    if (!isOwner && !allowResetUnclaimed) {
      const sameUserOtherTab = Boolean(
        controlOwner && controlOwner.tokenHash === client.tokenHash && !isOwner
      );
      const errorMsg = controlOwner
        ? sameUserOtherTab
          ? `Movement locked: control is currently held by ${controlOwner.username} in another tab.`
          : `Movement locked: control is currently held by ${controlOwner.username}.`
        : 'Take control before sending movement, stop, or mode commands.';
      if (msg.type === 'mode.set') {
        recordModeEvent({
          username: session.username,
          role: session.role,
          fromMode: getCurrentModeForHistory(),
          toMode: msg.payload.mode,
          status: 'rejected',
          errorCode: 'NOT_CONTROLLER',
          reason: errorMsg,
          source: 'server',
        });
      }
      recordAudit({
        event: msg.type === 'control.estop_reset' ? 'estop_reset_rejected' : 'rejected_action',
        username: session.username,
        role: session.role,
        channel: 'ws',
        action: msg.type,
        reason: 'NOT_CONTROLLER',
        ip: client.ip,
      });
      sendToClient(
        client,
        'command.ack',
        {
          command_type: msg.type,
          status: 'rejected',
          error_code: 'NOT_CONTROLLER',
          error_message: errorMsg,
          result: null,
        },
        'server',
        msg.request_id
      );
      return;
    }
  }

  // Enforce Admin movement lock (rejects movement even for the active controller without triggering Emergency Stop).
  if (msg.type === 'control.move' && getControlSettings().movementLock) {
    recordAudit({
      event: 'rejected_action',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: 'control.move',
      reason: 'MOVEMENT_LOCKED',
      ip: client.ip,
    });
    sendToClient(
      client,
      'command.ack',
      {
        command_type: 'control.move',
        status: 'rejected',
        error_code: 'MOVEMENT_LOCKED',
        error_message: 'Movement lock is turned on by Admin in Settings.',
        result: null,
      },
      'server',
      msg.request_id
    );
    return;
  }

  // Enforce effective saved speed limit (min of hardware cap and saved Motor Settings limit).
  const effectiveMaxSpeedPct = getEffectiveMaxSpeedPct();
  if (msg.type === 'control.move' && msg.payload.speed_pct > effectiveMaxSpeedPct) {
    recordAudit({
      event: 'rejected_action',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: 'control.move',
      reason: 'INVALID_RANGE',
      ip: client.ip,
    });
    sendToClient(
      client,
      'command.ack',
      {
        command_type: 'control.move',
        status: 'rejected',
        error_code: 'INVALID_RANGE',
        error_message: `Speed ${msg.payload.speed_pct}% exceeds saved limit of ${effectiveMaxSpeedPct}%.`,
        result: null,
      },
      'server',
      msg.request_id
    );
    return;
  }

  // Emergency latch handling on server (locks out movement and mode changes immediately).
  const emState = getEmergencyState();
  if (msg.type === 'control.estop') {
    const prevMode = getCurrentModeForHistory();
    const nextEm = setEmergencyStopSent({
      username: session.username,
      role: session.role,
      reason: msg.payload.reason,
      note: msg.payload.note ?? null,
    });
    recordModeEvent({
      username: session.username,
      role: session.role,
      fromMode: prevMode,
      toMode: 'emergency',
      status: 'accepted',
      errorCode: null,
      reason: `Emergency stop triggered (${msg.payload.reason}).`,
      source: 'server',
    });
    recordAudit({
      event: 'estop_triggered',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: 'control.estop',
      reason: msg.payload.reason,
      ip: client.ip,
    });
    broadcastTelemetry('telemetry.alerts', buildEmergencyAlertPayload(nextEm, 'raised'), 'server');
    missionService?.recordEstop({ reason: msg.payload.reason, actor: `${session.username} (${session.role})` });
    if (msg.type === 'control.move' && msg.payload.speed_pct > 0) {
    lastDriveHoldAtByToken.set(client.tokenHash, Date.now());
  } else if (msg.type === 'control.stop' || msg.type === 'control.estop' || msg.type === 'mode.set') {
    lastDriveHoldAtByToken.delete(client.tokenHash);
  }

  forwardToRover(msg, client);
    return;
  }

  if (emState.estopLatched && (msg.type === 'control.move' || msg.type === 'mode.set')) {
    if (msg.type === 'mode.set') {
      recordModeEvent({
        username: session.username,
        role: session.role,
        fromMode: 'emergency',
        toMode: msg.payload.mode,
        status: 'rejected',
        errorCode: 'ESTOP_ACTIVE',
        reason: 'Locked in Emergency. Reset Emergency before changing mode.',
        source: 'server',
      });
    }
    recordAudit({
      event: 'rejected_action',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: msg.type,
      reason: 'ESTOP_ACTIVE',
      ip: client.ip,
    });
    sendToClient(
      client,
      'command.ack',
      {
        command_type: msg.type,
        status: 'rejected',
        error_code: 'ESTOP_ACTIVE',
        error_message: 'Server is locked in Emergency. Reset Emergency before moving or changing mode.',
        result: null,
      },
      'server',
      msg.request_id
    );
    return;
  }

  if (msg.type === 'control.estop_reset') {
    if (!msg.payload.confirm) {
      recordAudit({
        event: 'estop_reset_rejected',
        username: session.username,
        role: session.role,
        channel: 'ws',
        action: 'control.estop_reset',
        reason: 'CONFIRM_REQUIRED',
        ip: client.ip,
      });
      sendToClient(
        client,
        'command.ack',
        {
          command_type: msg.type,
          status: 'rejected',
          error_code: 'CONFIRM_REQUIRED',
          error_message: 'Confirmation is required before resetting Emergency.',
          result: null,
        },
        'server',
        msg.request_id
      );
      return;
    }
    recordAudit({
      event: 'estop_reset_requested',
      username: session.username,
      role: session.role,
      channel: 'ws',
      action: 'control.estop_reset',
      reason: msg.payload.reason || 'operator_reset',
      ip: client.ip,
    });
  }

  if (msg.type === 'control.move' && msg.payload.speed_pct > 0) {
    lastDriveHoldAtByToken.set(client.tokenHash, Date.now());
  } else if (msg.type === 'control.stop' || msg.type === 'control.estop' || msg.type === 'mode.set') {
    lastDriveHoldAtByToken.delete(client.tokenHash);
  }

  forwardToRover(msg, client);
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 4096) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (body.length > maxBytes) {
        reject(new Error('Request body too large.'));
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Malformed JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function requireHttpSession(req, res, action, allowedRoles = null, { touch = true } = {}) {
  const ip = getClientIp(req);
  const rawToken = extractSessionToken(req);
  const check = validateSessionToken(rawToken, { touch, ip, isHoldingDrive: isSessionHoldingDrive });

  if (!check.ok) {
    recordAudit({
      event: 'rejected_action',
      username: null,
      role: null,
      channel: 'http',
      action,
      reason: `unauthenticated_${check.reason}`,
      ip,
    });
    sendJson(
      res,
      401,
      { error: check.reason === 'expired' ? 'Session expired. Please sign in again.' : 'Authentication required.' },
      check.reason === 'expired' ? { 'Set-Cookie': formatClearSessionCookie() } : {}
    );
    return null;
  }

  if (allowedRoles && !allowedRoles.includes(check.session.role)) {
    recordAudit({
      event: 'rejected_action',
      username: check.session.username,
      role: check.session.role,
      channel: 'http',
      action,
      reason: 'role_forbidden',
      ip,
    });
    sendJson(res, 403, { error: `Role "${check.session.role}" is not permitted for this action.` });
    return null;
  }

  return { session: check.session, rawToken };
}

const httpServer = http.createServer(async (req, res) => {
  const ip = getClientIp(req);
  const url = new URL(req.url || '/', `http://${config.host}:${config.port}`);
  const action = `${req.method} ${url.pathname}`;

  // Phase 18 AI ingest: dedicated secret bearer token ONLY (never session cookie, never browser origin).
  if (req.method === 'POST' && url.pathname === '/api/ai/ingest') {
    const check = verifyAiIngestToken(req);
    if (!check.ok) {
      recordAudit({
        event: 'rejected_action',
        channel: 'http',
        action,
        reason: `ai_ingest_${check.status}`,
        ip,
      });
      sendJson(res, check.status, { error: check.error });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req, 2_200_000);
    } catch (err) {
      sendJson(res, err.message.includes('too large') ? 413 : 400, { error: err.message });
      return;
    }
    const result = aiService.handleIngest(body);
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, { ok: true, frameId: result.frameId, savedEvents: result.savedEvents });
    return;
  }

  if (req.method !== 'GET' && !isAllowedOrigin(req)) {
    recordAudit({
      event: 'rejected_action',
      channel: 'http',
      action,
      reason: 'invalid_origin',
      ip,
    });
    sendJson(res, 403, { error: 'Origin not allowed.' });
    return;
  }

  // Public health check (no sensitive details).
  if (req.method === 'GET' && url.pathname === '/health') {
    const em = getEmergencyState();
    sendJson(res, 200, {
      status: 'ok',
      roverLinkState,
      roverSimulated: config.roverSimulated,
      serverEstopLatched: em.estopLatched,
      emergencyStatus: em.status,
      clients: clients.size,
      initialized: hasAdminUser(),
      uptimeMs: Date.now() - startedAt,
    });
    return;
  }

  // Authenticated emergency status (read-only for Admin/Operator/Viewer).
  if (req.method === 'GET' && url.pathname === '/api/emergency/status') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, { ...getEmergencyState(), roverSimulated: config.roverSimulated });
    return;
  }

  // Admin-only simulator fault proxy (hidden/blocked for Operator, Viewer, and real rovers).
  if (req.method === 'GET' && url.pathname === '/api/sim/status') {
    const auth = requireHttpSession(req, res, action, ['Admin'], { touch: false });
    if (!auth) return;
    if (!config.roverSimulated) {
      sendJson(res, 200, { simulated: false, available: false });
      return;
    }
    try {
      const roverHttp = new URL(config.roverUrl);
      roverHttp.protocol = roverHttp.protocol === 'wss:' ? 'https:' : 'http:';
      roverHttp.pathname = '/sim/status';
      roverHttp.search = '';
      const r = await fetch(roverHttp.toString(), { signal: AbortSignal.timeout(1500) });
      if (!r.ok) {
        sendJson(res, 200, { simulated: false, available: false });
        return;
      }
      const data = await r.json();
      if (data?.simulated !== true) {
        sendJson(res, 200, { simulated: false, available: false });
        return;
      }
      sendJson(res, 200, { ...data, available: true });
    } catch {
      sendJson(res, 200, { simulated: false, available: false });
    }
    return;
  }

  if (req.method === 'POST' && (url.pathname === '/api/sim/faults' || url.pathname === '/api/sim/drop')) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    if (!config.roverSimulated) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: 'simulator_disabled_real_rover',
        ip,
      });
      sendJson(res, 403, { error: 'Simulator fault controls are disabled for a real rover.' });
      return;
    }
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    try {
      const roverHttp = new URL(config.roverUrl);
      roverHttp.protocol = roverHttp.protocol === 'wss:' ? 'https:' : 'http:';
      roverHttp.pathname = url.pathname === '/api/sim/drop' ? '/sim/drop' : '/sim/faults';
      roverHttp.search = '';
      const r = await fetch(roverHttp.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(2000),
      });
      const data = await r.json().catch(() => ({}));
      recordAudit({
        event: r.ok ? 'sim_fault_updated' : 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: Object.keys(body).join(',') || 'drop',
        ip,
      });
      sendJson(res, r.status, data);
    } catch {
      sendJson(res, 502, { error: 'Pretend rover simulator API unreachable.' });
    }
    return;
  }

  // Mode change history (read-only for all logged-in roles; touch: false for polling).
  if (req.method === 'GET' && url.pathname === '/api/modes/history') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, { entries: loadModeHistory() });
    return;
  }

  // Consolidated read-only Settings view (single source of truth; camera URL redacted for non-Admin).
  function buildPublicAllSettings(role) {
    const all = getAllSettings();
    const camCfg = resolveCameraConfig();
    const sysLatest = latestTelemetry.get('telemetry.system') || null;
    const aiLatest = aiService.getStatus();
    return {
      general: all.general,
      control: all.control,
      sensors: all.sensors,
      battery: all.battery,
      motors: { ...all.motors, effectiveMaxSpeedPct: getEffectiveMaxSpeedPct(), hardwareMaxSpeedPct: config.roverMaxSpeedPct },
      logs: all.logs,
      camera: {
        configured: Boolean(camCfg.url),
        source: camCfg.source,
        viewerAllowed: camCfg.viewerAllowed,
        cameraUrl: role === 'Admin' ? (all.camera.cameraUrl || '') : null,
        effectiveDisplayUrl: role === 'Admin' ? camCfg.displayUrl : null,
        updatedAt: camCfg.updatedAt,
        updatedBy: camCfg.updatedBy,
      },
      ai: all.ai,
      recording: all.recording,
      versions: {
        serverVersion: '0.1.0',
        nodeVersion: process.version,
        protocolVersion: PROTOCOL_VERSION,
        roverFirmware: sysLatest?.fw_version || 'Unknown',
        roverSimulated: config.roverSimulated,
        aiModel: aiLatest?.model || 'Not reported',
        cameraProtocol: lastCameraStatusSnapshot?.protocol || (camCfg.url ? 'mjpeg' : 'Not configured'),
      },
      capabilities: {
        themeSwitch: false,
        languageSwitch: false,
        wifiConfig: false,
        cameraResolutionConfig: false,
        cameraQualityConfig: false,
        aiModelSelection: false,
        eepromSave: false,
        remoteFirmwareUpload: false,
        remoteRestart: config.roverSimulated,
      },
    };
  }

  if (req.method === 'GET' && url.pathname === '/api/settings') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, buildPublicAllSettings(auth.session.role));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/general') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveGeneralSettings({
      robotName: body.robotName,
      timezone: body.timezone,
      hourFormat: body.hourFormat,
      dateOrder: body.dateOrder,
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({ event: 'rejected_action', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: result.error, ip });
      sendJson(res, 400, { error: result.error });
      return;
    }
    recordAudit({ event: 'general_settings_updated', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: `robotName=${result.settings.robotName}`, ip });
    sendJson(res, 200, result.settings);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/control') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveControlSettings({
      stopTimeoutMs: body.stopTimeoutMs !== undefined ? Number(body.stopTimeoutMs) : undefined,
      joystickSensitivity: body.joystickSensitivity !== undefined ? Number(body.joystickSensitivity) : undefined,
      movementLock: body.movementLock,
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({ event: 'rejected_action', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: result.error, ip });
      sendJson(res, 400, { error: result.error });
      return;
    }
    if (result.settings.movementLock) {
      sendSafeStopToRover('operator_button');
    }
    recordAudit({ event: 'control_settings_updated', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: `timeout=${result.settings.stopTimeoutMs}ms sens=${result.settings.joystickSensitivity}% lock=${result.settings.movementLock}`, ip });
    sendJson(res, 200, result.settings);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/sensors') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveSensorSettings({
      ultrasonicWarnM: body.ultrasonicWarnM !== undefined ? Number(body.ultrasonicWarnM) : undefined,
      ultrasonicCritM: body.ultrasonicCritM !== undefined ? Number(body.ultrasonicCritM) : undefined,
      tempWarnC: body.tempWarnC !== undefined ? Number(body.tempWarnC) : undefined,
      tempCritC: body.tempCritC !== undefined ? Number(body.tempCritC) : undefined,
      distanceUnit: body.distanceUnit,
      tempUnit: body.tempUnit,
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({ event: 'rejected_action', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: result.error, ip });
      sendJson(res, 400, { error: result.error });
      return;
    }
    recordAudit({ event: 'sensor_settings_updated', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: `dist=${result.settings.distanceUnit} temp=${result.settings.tempUnit}`, ip });
    sendJson(res, 200, result.settings);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/settings/backup') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const backup = buildSettingsBackup();
    recordAudit({ event: 'settings_backup_exported', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: 'no_secrets_included', ip });
    sendJson(res, 200, backup, {
      'Content-Disposition': 'attachment; filename="sentrix-settings-backup.json"',
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/restore') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req, 16384);
    } catch (err) {
      sendJson(res, err.message.includes('too large') ? 413 : 400, { error: err.message });
      return;
    }
    const result = restoreSettingsBackup(body, auth.session.username);
    if (!result.ok) {
      recordAudit({ event: 'rejected_action', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: result.error, ip });
      sendJson(res, 400, { error: result.error });
      return;
    }
    if (result.applied.includes('motors')) {
      await syncSpeedLimitToRover(getEffectiveMaxSpeedPct());
    }
    if (result.applied.includes('camera')) {
      cameraProxy.onConfigChanged();
    }
    if (result.applied.includes('logs')) {
      pruneOldLogs(result.settings.logs.retentionDays);
    }
    if (result.applied.includes('recording')) {
      recordingService.enforceStorageAndRetention(result.settings.recording);
    }
    if (result.applied.includes('control') && result.settings.control.movementLock) {
      sendSafeStopToRover('operator_button');
    }
    recordAudit({ event: 'settings_backup_restored', username: auth.session.username, role: auth.session.role, channel: 'http', action, reason: result.applied.join(','), ip });
    sendJson(res, 200, { ok: true, applied: result.applied, settings: buildPublicAllSettings(auth.session.role) });
    return;
  }

  // Safe battery limits from Settings (readable by all roles; Admin-only edit).
  if (req.method === 'GET' && url.pathname === '/api/settings/battery') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, getBatteryLimits());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/battery') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveBatteryLimits({
      lowVoltageV: Number(body.lowVoltageV),
      criticalVoltageV: Number(body.criticalVoltageV),
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: result.error,
        ip,
      });
      sendJson(res, 400, { error: result.error });
      return;
    }
    recordAudit({
      event: 'battery_limits_updated',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: `low=${result.limits.lowVoltageV}V critical=${result.limits.criticalVoltageV}V`,
      ip,
    });
    sendJson(res, 200, result.limits);
    return;
  }

  // Alerts history and ack/resolve (read all roles; ack/resolve Admin & Operator only).
  if (req.method === 'GET' && url.pathname === '/api/alerts') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, listAlerts());
    return;
  }

  const ackMatch = url.pathname.match(/^\/api\/alerts\/([a-zA-Z0-9_-]+)\/ack$/);
  if (req.method === 'POST' && ackMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const result = acknowledgeAlert({
      id: ackMatch[1],
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, result.alert);
    return;
  }

  const resolveMatch = url.pathname.match(/^\/api\/alerts\/([a-zA-Z0-9_-]+)\/resolve$/);
  if (req.method === 'POST' && resolveMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const result = resolveAlert({
      id: resolveMatch[1],
      username: auth.session.username,
      role: auth.session.role,
      ip,
      emergencyLatched: getEmergencyState().estopLatched,
    });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, result.alert);
    return;
  }

  // SQLite Logs & History (Admin/Operator read & export CSV; retention setting Admin-only).
  if (req.method === 'GET' && url.pathname === '/api/logs') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator'], { touch: false });
    if (!auth) return;
    const filters = {
      dateFrom: url.searchParams.get('dateFrom') || '',
      dateTo: url.searchParams.get('dateTo') || '',
      category: url.searchParams.get('category') || '',
      part: url.searchParams.get('part') || '',
      level: url.searchParams.get('level') || '',
      q: url.searchParams.get('q') || '',
    };
    const limit = Number(url.searchParams.get('limit') || 150);
    sendJson(res, 200, queryLogs(filters, limit));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/logs/export.csv') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator'], { touch: false });
    if (!auth) return;
    const filters = {
      dateFrom: url.searchParams.get('dateFrom') || '',
      dateTo: url.searchParams.get('dateTo') || '',
      category: url.searchParams.get('category') || '',
      part: url.searchParams.get('part') || '',
      level: url.searchParams.get('level') || '',
      q: url.searchParams.get('q') || '',
    };
    const csv = exportLogsCsv(filters);
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="sentrix-logs-utc.csv"',
      'Cache-Control': 'no-store',
    });
    res.end(csv);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/settings/logs') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator'], { touch: false });
    if (!auth) return;
    sendJson(res, 200, getLogRetentionSettings());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/logs') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveLogRetentionSettings({
      retentionDays: Number(body.retentionDays),
      username: auth.session.username,
    });
    if (!result.ok) {
      sendJson(res, 400, { error: result.error });
      return;
    }
    const pruned = pruneOldLogs(result.settings.retentionDays);
    recordAudit({
      event: 'log_retention_updated',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: `retentionDays=${result.settings.retentionDays} pruned=${pruned}`,
      ip,
    });
    addLog({
      category: 'operator',
      part: 'server',
      source: auth.session.role,
      level: 'info',
      description: `Log retention updated to ${result.settings.retentionDays} days (${pruned} old row(s) pruned).`,
    });
    sendJson(res, 200, { ...result.settings, pruned });
    return;
  }

  // Camera settings & proxy (independent of rover WebSocket/control path).
  if (req.method === 'GET' && url.pathname === '/api/settings/camera') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const cfg = resolveCameraConfig();
    sendJson(res, 200, {
      configured: Boolean(cfg.url),
      source: cfg.source,
      viewerAllowed: cfg.viewerAllowed,
      // Only Admin sees the upstream camera URL; never includes credentials.
      cameraUrl: auth.session.role === 'Admin' ? (getCameraSettings().cameraUrl || '') : null,
      effectiveDisplayUrl: auth.session.role === 'Admin' ? cfg.displayUrl : null,
      updatedAt: cfg.updatedAt,
      updatedBy: cfg.updatedBy,
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/camera') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveCameraSettings({
      cameraUrl: body.cameraUrl,
      viewerAllowed: typeof body.viewerAllowed === 'boolean' ? body.viewerAllowed : undefined,
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: result.error,
        ip,
      });
      sendJson(res, 400, { error: result.error });
      return;
    }
    cameraProxy.onConfigChanged();
    recordAudit({
      event: 'camera_settings_updated',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: `viewerAllowed=${result.settings.viewerAllowed} configured=${Boolean(result.settings.cameraUrl || config.cameraUrl)}`,
      ip,
    });
    const cfg = resolveCameraConfig();
    sendJson(res, 200, {
      configured: Boolean(cfg.url),
      source: cfg.source,
      viewerAllowed: cfg.viewerAllowed,
      cameraUrl: result.settings.cameraUrl,
      effectiveDisplayUrl: cfg.displayUrl,
      updatedAt: result.settings.updatedAt,
      updatedBy: result.settings.updatedBy,
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/camera/status') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const allowed = auth.session.role !== 'Viewer' || resolveCameraConfig().viewerAllowed;
    if (!allowed) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: 'viewer_camera_disabled',
        ip,
      });
      sendJson(res, 403, { error: 'Admin has not enabled Live Surveillance access for Viewers.' });
      return;
    }
    const status = await cameraProxy.getStatus();
    lastCameraStatusSnapshot = status;
    sendJson(res, 200, status);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/camera/stream') {
    const auth = requireHttpSession(req, res, action, null, { touch: true });
    if (!auth) return;
    const allowed = auth.session.role !== 'Viewer' || resolveCameraConfig().viewerAllowed;
    if (!allowed) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: 'viewer_camera_disabled',
        ip,
      });
      sendJson(res, 403, { error: 'Admin has not enabled Live Surveillance access for Viewers.' });
      return;
    }
    cameraProxy.proxyStream(req, res);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/camera/snapshot') {
    // Snapshot is strictly Operator and Admin only (Viewer gets 403 even when viewerAllowed is true).
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator'], { touch: true });
    if (!auth) return;
    await cameraProxy.proxySnapshot(req, res, auth.session);
    return;
  }

  // Video recording & compressed clip storage (isolated from rover control & Emergency Stop).
  if (req.method === 'GET' && url.pathname === '/api/settings/recording') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, getRecordingSettings());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/recording') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveRecordingSettings({
      maxStorageMb: body.maxStorageMb !== undefined ? Number(body.maxStorageMb) : undefined,
      retentionDays: body.retentionDays !== undefined ? Number(body.retentionDays) : undefined,
      autoRecordOnDetection:
        typeof body.autoRecordOnDetection === 'boolean' ? body.autoRecordOnDetection : undefined,
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: result.error,
        ip,
      });
      sendJson(res, 400, { error: result.error });
      return;
    }
    const cleanup = recordingService.enforceStorageAndRetention(result.settings);
    recordAudit({
      event: 'recording_settings_updated',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: `maxStorageMb=${result.settings.maxStorageMb} retentionDays=${result.settings.retentionDays} auto=${result.settings.autoRecordOnDetection}`,
      ip,
    });
    sendJson(res, 200, { ...result.settings, cleanup });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/clips/status') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const allowed = auth.session.role !== 'Viewer' || resolveCameraConfig().viewerAllowed;
    if (!allowed) {
      sendJson(res, 403, { error: 'Admin has not enabled camera & clip access for Viewers.' });
      return;
    }
    sendJson(res, 200, recordingService.getStatus());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/clips') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const allowed = auth.session.role !== 'Viewer' || resolveCameraConfig().viewerAllowed;
    if (!allowed) {
      sendJson(res, 403, { error: 'Admin has not enabled camera & clip access for Viewers.' });
      return;
    }
    sendJson(res, 200, { ...recordingService.listClips(), status: recordingService.getStatus() });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/clips/record') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const resRec = recordingService.startRecording({
      triggerType: 'manual',
      createdBy: auth.session.username,
    });
    if (!resRec.ok) {
      sendJson(res, resRec.status, { error: resRec.error });
      return;
    }
    recordAudit({
      event: 'clip_record_started',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: resRec.clipId,
      ip,
    });
    sendJson(res, 202, {
      ok: true,
      clipId: resRec.clipId,
      triggerType: resRec.triggerType,
      durationSec: resRec.durationSec,
    });
    return;
  }

  const clipVideoMatch = url.pathname.match(/^\/api\/clips\/(clp-[a-zA-Z0-9-]+)\/(video|download)$/);
  if (req.method === 'GET' && clipVideoMatch) {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const allowed = auth.session.role !== 'Viewer' || resolveCameraConfig().viewerAllowed;
    if (!allowed) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: 'viewer_clips_disabled',
        ip,
      });
      sendJson(res, 403, { error: 'Admin has not enabled camera & clip access for Viewers.' });
      return;
    }
    recordingService.streamClipVideo(req, res, clipVideoMatch[1], {
      download: clipVideoMatch[2] === 'download',
    });
    return;
  }

  const clipDeleteMatch = url.pathname.match(/^\/api\/clips\/(clp-[a-zA-Z0-9-]+)$/);
  if (req.method === 'DELETE' && clipDeleteMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const result = recordingService.deleteClip(clipDeleteMatch[1]);
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    recordAudit({
      event: 'clip_deleted',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: result.deletedClipId,
      ip,
    });
    sendJson(res, 200, result);
    return;
  }

  // Phase 18 AI Intelligence read endpoints (login required; any role may view status/history/snapshots).
  if (req.method === 'GET' && url.pathname === '/api/ai/status') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, aiService.getStatus());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/ai/frame') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const frameId = url.searchParams.get('id') || undefined;
    const frame = aiService.getFrame(frameId);
    if (!frame) {
      sendJson(res, 404, { error: 'No checked AI frame available.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': frame.jpeg.length,
      'Cache-Control': 'no-store, private',
    });
    res.end(frame.jpeg);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/ai/events') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const data = aiService.listEvents({
      dateFrom: url.searchParams.get('dateFrom') || '',
      dateTo: url.searchParams.get('dateTo') || '',
      label: url.searchParams.get('label') || '',
      limit: url.searchParams.get('limit') || 100,
    });
    sendJson(res, 200, data);
    return;
  }

  const aiSnapMatch = url.pathname.match(/^\/api\/ai\/events\/(aie-[a-zA-Z0-9-]+)\/snapshot$/);
  if (req.method === 'GET' && aiSnapMatch) {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const snap = aiService.getSnapshotFile(aiSnapMatch[1]);
    if (!snap) {
      sendJson(res, 404, { error: 'Snapshot not found.' });
      return;
    }
    const buf = fs.readFileSync(snap.filePath);
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store, private',
      'Content-Disposition': `inline; filename="${aiSnapMatch[1]}.jpg"`,
    });
    res.end(buf);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/settings/ai') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, getAiSettings());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/ai') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const saved = saveAiSettings({
      confidenceThreshold: body.confidenceThreshold,
      alertsEnabled: body.alertsEnabled,
      username: auth.session.username,
    });
    if (!saved.ok) {
      sendJson(res, 400, { error: saved.error });
      return;
    }
    recordAudit({
      event: 'ai_settings_updated',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: `conf=${saved.settings.confidenceThreshold},alerts=${saved.settings.alertsEnabled}`,
      ip,
    });
    addLog({
      category: 'ai',
      part: 'ai',
      source: auth.session.role,
      level: 'info',
      description: `AI settings updated: confidence=${saved.settings.confidenceThreshold}, alerts=${saved.settings.alertsEnabled ? 'on' : 'off'}.`,
    });
    sendJson(res, 200, saved.settings);
    return;
  }

  // Phase 19 Mission Sessions (read all logged-in roles; start/pause/resume/end Admin & Operator only).
  if (req.method === 'GET' && url.pathname === '/api/missions') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const limit = Number(url.searchParams.get('limit') || 100);
    sendJson(res, 200, missionService.listMissions(limit));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/missions/start') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = await missionService.startMission({
      title: body.title,
      username: auth.session.username,
      role: auth.session.role,
    });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    recordAudit({
      event: 'mission_started',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: result.mission.missionId,
      ip,
    });
    sendJson(res, 201, result.mission);
    return;
  }

  const misExportMatch = url.pathname.match(/^\/api\/missions\/(mis-[a-zA-Z0-9-]+)\/export\.csv$/);
  if (req.method === 'GET' && misExportMatch) {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const csv = missionService.exportMissionCsv(misExportMatch[1]);
    if (csv === null) {
      sendJson(res, 404, { error: 'Mission not found.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${misExportMatch[1]}.csv"`,
      'Cache-Control': 'no-store',
    });
    res.end(csv);
    return;
  }

  const misActionMatch = url.pathname.match(/^\/api\/missions\/(mis-[a-zA-Z0-9-]+)\/(pause|resume|end)$/);
  if (req.method === 'POST' && misActionMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const [, missionId, verb] = misActionMatch;
    const fn =
      verb === 'pause'
        ? missionService.pauseMission
        : verb === 'resume'
          ? missionService.resumeMission
          : missionService.endMission;
    const result = await fn({
      missionId,
      username: auth.session.username,
      role: auth.session.role,
    });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    recordAudit({
      event: `mission_${verb}`,
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: missionId,
      ip,
    });
    sendJson(res, 200, result);
    return;
  }

  const misDetailMatch = url.pathname.match(/^\/api\/missions\/(mis-[a-zA-Z0-9-]+)$/);
  if (req.method === 'GET' && misDetailMatch) {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const detail = missionService.getMissionDetail(misDetailMatch[1]);
    if (!detail) {
      sendJson(res, 404, { error: 'Mission not found.' });
      return;
    }
    sendJson(res, 200, detail);
    return;
  }

  // Phase 20 Analytics & Reports (all logged-in roles may read; CSV export Admin & Operator ONLY).
  if (req.method === 'GET' && url.pathname === '/api/analytics') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    const defaultMode = config.roverSimulated ? 'simulated' : 'real';
    const report = analyticsService.buildReport({
      sourceMode: url.searchParams.get('sourceMode') || defaultMode,
      granularity: url.searchParams.get('granularity') || 'daily',
      dateFrom: url.searchParams.get('dateFrom') || '',
      dateTo: url.searchParams.get('dateTo') || '',
      missionId: url.searchParams.get('missionId') || '',
    });
    sendJson(res, 200, report);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/analytics/export.csv') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator'], { touch: false });
    if (!auth) return;
    const defaultMode = config.roverSimulated ? 'simulated' : 'real';
    const sourceMode = url.searchParams.get('sourceMode') || defaultMode;
    const csv = analyticsService.exportCsv({
      sourceMode,
      granularity: url.searchParams.get('granularity') || 'daily',
      dateFrom: url.searchParams.get('dateFrom') || '',
      dateTo: url.searchParams.get('dateTo') || '',
      missionId: url.searchParams.get('missionId') || '',
    });
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="sentrix-analytics-${sourceMode}.csv"`,
      'Cache-Control': 'no-store',
    });
    res.end(csv);
    return;
  }

  // GPS Source Management (Admin ONLY; Operator and Viewer receive 403 and never see tokens/URLs).
  if (req.method === 'GET' && url.pathname === '/api/gps/sources') {
    const auth = requireHttpSession(req, res, action, ['Admin'], { touch: false });
    if (!auth) return;
    sendJson(res, 200, gpsSourceService.listForAdmin());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/gps/sources') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = gpsSourceService.addSource({
      body,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    sendJson(res, result.status, result.ok ? result : { error: result.error });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/gps/google-maps-key') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = gpsSourceService.saveGoogleMapsApiKey({
      key: body.googleMapsApiKey,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    sendJson(res, result.status, result.ok ? result : { error: result.error });
    return;
  }

  const gpsEnableMatch = url.pathname.match(/^\/api\/gps\/sources\/([^/]+)\/enable$/);
  if (req.method === 'POST' && gpsEnableMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const id = decodeURIComponent(gpsEnableMatch[1]);
    const result = gpsSourceService.enableSource({
      id,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    sendJson(res, result.status, result.ok ? result : { error: result.error });
    return;
  }

  const gpsTestMatch = url.pathname.match(/^\/api\/gps\/sources\/([^/]+)\/test$/);
  if (req.method === 'POST' && gpsTestMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const id = decodeURIComponent(gpsTestMatch[1]);
    const result = await gpsSourceService.testSource({ id: id === 'draft' ? null : id, body });
    sendJson(res, result.status, result.ok !== undefined && result.result ? result.result : { error: result.error });
    return;
  }

  const gpsIdMatch = url.pathname.match(/^\/api\/gps\/sources\/([^/]+)$/);
  if (req.method === 'PUT' && gpsIdMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const id = decodeURIComponent(gpsIdMatch[1]);
    const result = gpsSourceService.updateSource({
      id,
      body,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    sendJson(res, result.status, result.ok ? result : { error: result.error });
    return;
  }

  if (req.method === 'DELETE' && gpsIdMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const id = decodeURIComponent(gpsIdMatch[1]);
    const result = gpsSourceService.deleteSource({
      id,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    sendJson(res, result.status, result.ok ? result : { error: result.error });
    return;
  }

  // Authenticated Map read endpoints (zero External API URLs or tokens leaked).
  if (req.method === 'GET' && url.pathname === '/api/map/gps') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, gpsSourceService.getActiveMapGps());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/map/config') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, gpsSourceService.getPublicMapConfig());
    return;
  }

  // Map & Navigation reference markers/waypoints + GPS history (isolated from rover control).
  // All signed-in roles may read; only Operator and Admin may add/delete markers & waypoints.
  if (req.method === 'GET' && url.pathname === '/api/map/markers') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, mapService.listMarkers({ simulated: url.searchParams.get('simulated') ?? undefined }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/map/markers') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = mapService.addMarker({
      body,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    if (!result.ok) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: result.error,
        ip,
      });
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 201, {
      ok: true,
      marker: result.marker,
      ...mapService.listMarkers({ simulated: result.marker.simulated }),
    });
    return;
  }

  const mapMarkerDelMatch = url.pathname.match(/^\/api\/map\/markers\/([^/]+)$/);
  if (req.method === 'DELETE' && mapMarkerDelMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const id = decodeURIComponent(mapMarkerDelMatch[1]);
    const result = mapService.deleteMarker({
      id,
      username: auth.session.username,
      role: auth.session.role,
      ip,
    });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      deletedId: result.deletedId,
      ...mapService.listMarkers({ simulated: result.isSimulated }),
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/map/history') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(
      res,
      200,
      mapService.getHistory({
        dateFrom: url.searchParams.get('dateFrom') || '',
        dateTo: url.searchParams.get('dateTo') || '',
        simulated: url.searchParams.get('simulated') ?? undefined,
        limit: url.searchParams.get('limit') || 200,
      })
    );
    return;
  }

  // Phase 21 Device Management (all roles may read; Admin-only add/edit/remove & manual firmware history; NO firmware upload).
  if (req.method === 'GET' && url.pathname === '/api/devices') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, deviceService.listDevices());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/devices') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = deviceService.addDevice({ ...body, actor: auth.session.username });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 201, { ok: true, deviceId: result.deviceId, ...deviceService.listDevices() });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/devices/firmware-history') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('multipart/form-data') || ct.includes('octet-stream')) {
      sendJson(res, 400, { error: 'Firmware upload is not supported. Enter manual history text only.' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = deviceService.addFirmwareHistory(body, auth.session.username);
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 201, { ok: true, entryId: result.entryId, ...deviceService.listDevices() });
    return;
  }

  const fwDelMatch = url.pathname.match(/^\/api\/devices\/firmware-history\/(fw-[a-zA-Z0-9-]+)$/);
  if (req.method === 'DELETE' && fwDelMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const result = deviceService.removeFirmwareHistory(fwDelMatch[1], auth.session.username);
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, { ok: true, ...deviceService.listDevices() });
    return;
  }

  const devItemMatch = url.pathname.match(/^\/api\/devices\/([a-zA-Z0-9_-]{3,48})$/);
  if (devItemMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = deviceService.updateDevice({ deviceId: devItemMatch[1], ...body, actor: auth.session.username });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, { ok: true, deviceId: result.deviceId, ...deviceService.listDevices() });
    return;
  }

  if (devItemMatch && req.method === 'DELETE') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const result = deviceService.removeDevice({ deviceId: devItemMatch[1], actor: auth.session.username });
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, { ok: true, ...deviceService.listDevices() });
    return;
  }

  // Safe restart (Admin only; strictly refused unless rover is stopped; NEVER clears Emergency Stop).
  if (req.method === 'POST' && url.pathname === '/api/system/restart') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;

    if (!roverWs || roverWs.readyState !== WebSocket.OPEN) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: 'ROVER_OFFLINE',
        ip,
      });
      sendJson(res, 503, { error: 'Rover is offline; cannot perform safe restart.' });
      return;
    }

    const latestMotors = latestTelemetry.get('telemetry.motors');
    const latestMotorsAt = latestTelemetryAt.get('telemetry.motors');
    const latestSys = latestTelemetry.get('telemetry.system');
    const latestSysAt = latestTelemetryAt.get('telemetry.system');
    const nowMs = Date.now();
    const motorsFresh =
      latestMotors != null &&
      typeof latestMotorsAt === 'number' &&
      nowMs - latestMotorsAt <= 2000;
    const sysFresh =
      latestSys != null &&
      typeof latestSysAt === 'number' &&
      nowMs - latestSysAt <= 2000;
    const hasReliableStoppedState =
      motorsFresh &&
      sysFresh &&
      typeof latestMotors.commanded_speed_pct === 'number' &&
      typeof latestSys.active_lease_remaining_ms === 'number';
    const isMoving =
      !hasReliableStoppedState ||
      latestMotors.commanded_speed_pct > 0 ||
      latestSys.active_lease_remaining_ms > 0;

    if (isMoving) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: !hasReliableStoppedState ? 'telemetry_missing_or_stale' : 'rover_moving',
        ip,
      });
      sendJson(res, 409, {
        error: !hasReliableStoppedState
          ? 'Safe restart rejected: motor and system telemetry must be fresh and confirm the rover is stopped.'
          : 'Safe restart rejected: rover must be completely stopped with no active motion lease.',
      });
      return;
    }

    // Only call HTTP /sim/restart when connected to the simulator rover.
    if (!config.roverSimulated) {
      sendJson(res, 501, {
        error: 'Connected rover does not expose remote restart. Use the hardware reset button.',
      });
      return;
    }

    // Attempt pretend-rover HTTP restart when ROVER_URL points to an HTTP/WS host supporting /sim/restart.
    try {
      const roverHttp = new URL(config.roverUrl);
      roverHttp.protocol = roverHttp.protocol === 'wss:' ? 'https:' : 'http:';
      roverHttp.pathname = '/sim/restart';
      roverHttp.search = '';
      const rRes = await fetch(roverHttp.toString(), {
        method: 'POST',
        signal: AbortSignal.timeout(2000),
      });
      if (!rRes.ok) {
        const d = await rRes.json().catch(() => ({}));
        recordAudit({
          event: 'rejected_action',
          username: auth.session.username,
          role: auth.session.role,
          channel: 'http',
          action,
          reason: d.error || `rover_http_${rRes.status}`,
          ip,
        });
        sendJson(res, rRes.status === 404 ? 501 : rRes.status, {
          error:
            rRes.status === 404
              ? 'Connected rover does not expose remote restart. Use the hardware reset button.'
              : d.error || `Rover rejected restart (HTTP ${rRes.status}).`,
        });
        return;
      }
      const d = await rRes.json().catch(() => ({}));
      const estopStillLatched = getEmergencyState().estopLatched;
      recordAudit({
        event: 'safe_restart',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: `restartCount=${d.restartCount ?? 'unknown'} estopLatched=${estopStillLatched}`,
        ip,
      });
      sendJson(res, 200, { ok: true, ...d, estopLatched: estopStillLatched });
    } catch {
      sendJson(res, 501, {
        error: 'Remote safe restart is not available on this rover endpoint. Use the physical reset button.',
      });
    }
    return;
  }

  // Motor speed limits and calibration (readable by all roles; Admin only edit).
  if (req.method === 'GET' && url.pathname === '/api/settings/motors') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, getMotorSettings());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings/motors') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = saveMotorSettings({
      maxSpeedLimitPct: Number(body.maxSpeedLimitPct),
      calibrationFactor: Number(body.calibrationFactor),
      username: auth.session.username,
    });
    if (!result.ok) {
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: result.error,
        ip,
      });
      sendJson(res, 400, { error: result.error });
      return;
    }
    recordAudit({
      event: 'motor_settings_updated',
      username: auth.session.username,
      role: auth.session.role,
      channel: 'http',
      action,
      reason: `limit=${result.settings.maxSpeedLimitPct}% cal=${result.settings.calibrationFactor}`,
      ip,
    });
    await syncSpeedLimitToRover(getEffectiveMaxSpeedPct());
    sendJson(res, 200, { ...result.settings, effectiveMaxSpeedPct: getEffectiveMaxSpeedPct() });
    return;
  }

  // Single-person, single-tab control ownership status (touch: false so polling won't keep idle session alive).
  if (req.method === 'GET' && url.pathname === '/api/control/status') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, getPublicControlStatus(auth.session, getHttpTabId(req, url)));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/control/take') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const tabId = getHttpTabId(req, url);
    if (!tabId) {
      sendJson(res, 400, {
        error: 'Missing or invalid X-Sentrix-Tab-Id header.',
        ...getPublicControlStatus(auth.session, null),
      });
      return;
    }
    if (controlOwner && !isTabControlOwner(auth.session.tokenHash, tabId)) {
      const sameUser = controlOwner.tokenHash === auth.session.tokenHash;
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: sameUser ? `locked_other_tab:${controlOwner.username}` : `locked_by:${controlOwner.username}`,
        ip,
      });
      sendJson(res, 409, {
        error: sameUser
          ? `Control is currently held by ${controlOwner.username} in another tab.`
          : `Control is currently held by ${controlOwner.username} (${controlOwner.role}).`,
        ...getPublicControlStatus(auth.session, tabId),
      });
      return;
    }
    if (!controlOwner) {
      controlOwner = {
        userId: auth.session.userId,
        username: auth.session.username,
        role: auth.session.role,
        tokenHash: auth.session.tokenHash,
        tabId,
        acquiredAt: Date.now(),
      };
      recordAudit({
        event: 'control_taken',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: null,
        ip,
      });
    }
    sendJson(res, 200, getPublicControlStatus(auth.session, tabId));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/control/release') {
    const auth = requireHttpSession(req, res, action, ['Admin', 'Operator']);
    if (!auth) return;
    const tabId = getHttpTabId(req, url);
    if (controlOwner && !isTabControlOwner(auth.session.tokenHash, tabId)) {
      const sameUser = controlOwner.tokenHash === auth.session.tokenHash;
      recordAudit({
        event: 'rejected_action',
        username: auth.session.username,
        role: auth.session.role,
        channel: 'http',
        action,
        reason: sameUser ? `not_owner_tab:${controlOwner.username}` : `not_owner:${controlOwner.username}`,
        ip,
      });
      sendJson(res, 403, {
        error: sameUser
          ? 'Only the tab holding control can release it.'
          : `Only ${controlOwner.username} can release control.`,
        ...getPublicControlStatus(auth.session, tabId),
      });
      return;
    }
    releaseControlOwner({ reason: 'operator_release', ip, auditEvent: 'control_released' });
    sendJson(res, 200, getPublicControlStatus(auth.session, tabId));
    return;
  }

  // Public auth bootstrap status (only boolean initialized; never exposes users).
  if (req.method === 'GET' && url.pathname === '/api/auth/status') {
    sendJson(res, 200, { initialized: hasAdminUser() });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }

    const result = loginUser({
      username: body.username,
      password: body.password,
      ip,
      userAgent: req.headers['user-agent'] || null,
    });

    if (!result.ok) {
      addLog({
        category: 'operator',
        part: 'server',
        source: 'server',
        level: 'warning',
        description: `Failed login attempt (status ${result.status}).`,
      });
      sendJson(res, result.status, { error: result.error });
      return;
    }

    addLog({
      category: 'operator',
      part: 'server',
      source: 'server',
      level: 'info',
      description: `User signed in (${result.session.role}).`,
    });
    const maxAgeSec = Math.floor(config.sessionMaxAgeMs / 1000);
    sendJson(
      res,
      200,
      { user: getPublicSessionInfo(result.session) },
      { 'Set-Cookie': formatSessionCookie(result.rawToken, maxAgeSec) }
    );
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    const rawToken = extractSessionToken(req);
    const revoked = revokeSessionByToken(rawToken, { ip });
    if (revoked) {
      addLog({
        category: 'operator',
        part: 'server',
        source: 'server',
        level: 'info',
        description: `User logged out (${revoked.role}).`,
      });
      closeClientsByTokenHashes([revoked.tokenHash], 'Logged out');
    }
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': formatClearSessionCookie() });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/auth/me') {
    const auth = requireHttpSession(req, res, action, null, { touch: false });
    if (!auth) return;
    sendJson(res, 200, { user: getPublicSessionInfo(auth.session) });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/change-password') {
    const auth = requireHttpSession(req, res, action);
    if (!auth) return;

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }

    const result = changePassword({
      session: auth.session,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      ip,
      userAgent: req.headers['user-agent'] || null,
    });

    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }

    closeClientsByTokenHashes(result.revokedHashes, 'Password changed');
    const maxAgeSec = Math.floor(config.sessionMaxAgeMs / 1000);
    sendJson(
      res,
      200,
      { user: getPublicSessionInfo(result.newSession) },
      { 'Set-Cookie': formatSessionCookie(result.newRawToken, maxAgeSec) }
    );
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/users') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    sendJson(res, 200, { users: listPublicUsers() });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/users') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }

    const result = createUser({
      username: body.username,
      password: body.password,
      role: body.role,
      actor: auth.session,
      ip,
    });

    if (!result.ok) {
      const status = result.status || 400;
      if (status !== 403) {
        recordAudit({
          event: 'rejected_action',
          username: auth.session.username,
          role: auth.session.role,
          channel: 'http',
          action,
          reason: result.error,
          ip,
        });
      }
      sendJson(res, status, { error: result.error });
      return;
    }

    sendJson(res, 201, { user: result.user });
    return;
  }

  const userResetMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/reset-password$/);
  if (req.method === 'POST' && userResetMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = resetUserPassword({
      userId: decodeURIComponent(userResetMatch[1]),
      newPassword: body.newPassword,
      actor: auth.session,
      ip,
    });
    if (!result.ok) {
      sendJson(res, result.status || 400, { error: result.error });
      return;
    }
    if (result.revokedHashes?.length) {
      closeClientsByTokenHashes(result.revokedHashes, 'Password reset by root Admin');
    }
    sendJson(res, 200, { ok: true, user: result.user });
    return;
  }

  const userIdMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userIdMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    const result = updateUser({
      userId: decodeURIComponent(userIdMatch[1]),
      role: body.role,
      disabled: body.disabled,
      actor: auth.session,
      ip,
    });
    if (!result.ok) {
      sendJson(res, result.status || 400, { error: result.error });
      return;
    }
    if (result.revokedHashes?.length) {
      closeClientsByTokenHashes(result.revokedHashes, 'Account permissions changed');
    }
    sendJson(res, 200, { user: result.user });
    return;
  }

  if (userIdMatch && req.method === 'DELETE') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const result = deleteUser({
      userId: decodeURIComponent(userIdMatch[1]),
      actor: auth.session,
      ip,
    });
    if (!result.ok) {
      sendJson(res, result.status || 400, { error: result.error });
      return;
    }
    if (result.revokedHashes?.length) {
      closeClientsByTokenHashes(result.revokedHashes, 'Account deleted');
    }
    sendJson(res, 200, { ok: true, deleted: result.deleted });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/sessions') {
    const auth = requireHttpSession(req, res, action, ['Admin'], { touch: false });
    if (!auth) return;
    const rows = listActiveSessions(auth.session.tokenHash, {
      isHoldingControl: (hash) => Boolean(controlOwner && controlOwner.tokenHash === hash),
      isHoldingDrive: isSessionHoldingDrive,
    });
    sendJson(res, 200, { sessions: rows, idleTimeoutMs: config.sessionIdleTimeoutMs });
    return;
  }

  const sessionIdMatch = url.pathname.match(/^\/api\/sessions\/(ses-[a-f0-9]+)$/);
  if (req.method === 'DELETE' && sessionIdMatch) {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const result = revokeSessionById({
      sessionId: sessionIdMatch[1],
      actor: auth.session,
      ip,
    });
    if (!result.ok) {
      sendJson(res, result.status || 400, { error: result.error });
      return;
    }
    closeClientsByTokenHashes(result.revokedHashes, 'Signed out by Admin');
    sendJson(res, 200, { ok: true, revoked: result.session });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/audit') {
    const auth = requireHttpSession(req, res, action, ['Admin']);
    if (!auth) return;
    const limit = Number(url.searchParams.get('limit') || 100);
    sendJson(res, 200, { entries: readRecentAudit(limit) });
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

httpServer.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${config.host}:${config.port}`);
  if (url.pathname !== config.wsPath) {
    socket.destroy();
    return;
  }

  const ip = getClientIp(req);
  if (!isAllowedOrigin(req)) {
    recordAudit({
      event: 'rejected_action',
      channel: 'ws',
      action: 'upgrade',
      reason: 'invalid_origin',
      ip,
    });
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  const rawToken = extractSessionToken(req);
  const check = validateSessionToken(rawToken, { touch: true, ip });
  if (!check.ok) {
    recordAudit({
      event: 'rejected_action',
      channel: 'ws',
      action: 'upgrade',
      reason: `unauthenticated_${check.reason}`,
      ip,
    });
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, check.session, rawToken);
  });
});

wss.on('connection', (ws, req, session, rawToken) => {
  const wsUrl = new URL(req.url || '/', `http://${config.host}:${config.port}`);
  const tabId = extractTabId(wsUrl.searchParams.get('tabId'));
  const client = {
    ws,
    rawToken,
    tokenHash: session.tokenHash,
    tabId,
    username: session.username,
    role: session.role,
    ip: getClientIp(req),
    outSeq: 0,
    lastInSeq: 0,
  };
  clients.add(client);
  addLog({
    category: 'connection',
    part: 'web_app',
    source: client.role,
    level: 'info',
    description: `Web client connected (${client.role}).`,
    sessionId: currentLinkSession(),
  });
  console.log(`[server] Authenticated WS client "${client.username}" (${client.role}) connected (total: ${clients.size})`);

  // Immediately inform client of current server->rover link status and latched Emergency state.
  sendToClient(client, 'telemetry.network', buildServerNetworkPayload(), 'server');
  const em = getEmergencyState();
  if (em.estopLatched) {
    sendToClient(client, 'telemetry.alerts', buildEmergencyAlertPayload(em, 'raised'), 'server');
  }

  ws.on('message', (data) => {
    handleClientMessage(client, data);
  });

  ws.on('close', () => {
    clients.delete(client);
    for (const [reqId, pending] of pendingRequests.entries()) {
      if (pending.client === client) pendingRequests.delete(reqId);
    }
    if (isTabControlOwner(client.tokenHash, client.tabId)) {
      releaseControlOwner({ reason: 'link_loss', ip: client.ip, auditEvent: 'control_auto_released' });
    }
    console.log(`[server] WS client "${client.username}" disconnected (total: ${clients.size})`);
    addLog({
      category: 'connection',
      part: 'web_app',
      source: client.role,
      level: 'info',
      description: `Web client disconnected (${client.role}).`,
      sessionId: currentLinkSession(),
    });
  });
});

// Sweep expired sessions periodically and drop active WS connections (never while a drive control is held).
const sweepIntervalMs = Math.min(15000, Math.max(250, Math.floor(config.sessionIdleTimeoutMs / 4)));
const sessionSweepTimer = setInterval(() => {
  const expiredHashes = sweepExpiredSessions(isSessionHoldingDrive);
  if (expiredHashes.length > 0) {
    closeClientsByTokenHashes(expiredHashes, 'Session expired due to inactivity.');
  }
}, sweepIntervalMs);

function shutdown() {
  shuttingDown = true;
  addLog({
    category: 'lifecycle',
    part: 'server',
    source: 'server',
    level: 'info',
    description: 'Server shutting down.',
  });
  missionService?.shutdown();
  analyticsService?.stopSampler();
  gpsSourceService.stop();
  closeLogsDb();
  recordingService.shutdown();
  cameraProxy.shutdown();
  clearInterval(sessionSweepTimer);
  clearRoverTimers();
  if (roverReconnectTimer) clearTimeout(roverReconnectTimer);
  if (roverWs) roverWs.close();
  wss.close();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Periodic hourly retention sweep.
setInterval(() => {
  pruneOldLogs();
  recordingService.enforceStorageAndRetention();
}, 60 * 60 * 1000).unref?.();

// Mirror security/operator/emergency audit events into SQLite logs (no passwords or IP addresses).
setAuditMirror((entry) => {
  const ev = entry.event || '';
  if (ev === 'login_success' || ev === 'login_failed' || ev === 'logout') return; // already logged directly
  const isEmergency = ev.startsWith('estop_');
  const isAlert = ev.startsWith('alert_') || ev.startsWith('safety_alert_');
  const isFirmware = ev === 'safe_restart';
  const category = isEmergency
    ? 'emergency'
    : isFirmware
      ? 'firmware'
      : 'operator';
  const part = isEmergency
    ? 'motors'
    : isFirmware
      ? 'esp32'
      : isAlert
        ? 'server'
        : 'server';
  const level =
    ev === 'estop_unconfirmed' || ev === 'safety_alert_raised'
      ? 'critical'
      : ev === 'rejected_action' || ev === 'estop_reset_rejected' || ev === 'password_change_failed'
        ? 'warning'
        : 'info';
  addLog({
    category,
    part,
    source: entry.role || entry.channel || 'server',
    level,
    description: `${ev}${entry.action ? ` (${entry.action})` : ''}${entry.reason ? ` — ${entry.reason}` : ''}`,
    sessionId: currentLinkSession(),
  });
});

httpServer.listen(config.port, config.host, () => {
  initLogsDb();
  const interrupted = missionService.init();
  deviceService.init();
  analyticsService.startSampler();
  gpsSourceService.start();
  if (interrupted > 0) {
    console.warn(`[server] Marked ${interrupted} open mission(s) as interrupted after server restart.`);
  }
  addLog({
    category: 'lifecycle',
    part: 'server',
    source: 'server',
    level: 'info',
    description: `Server started (ROVER_URL configured). Retention: ${getLogRetentionSettings().retentionDays} days.`,
  });
  console.log(`[server] Listening on http://${config.host}:${config.port} (WS: ${config.wsPath})`);
  console.log(`[server] Configured rover address (ROVER_URL): ${config.roverUrl} (simulated=${config.roverSimulated})`);
  if (!config.roverSimulated && !config.roverAuthToken) {
    console.warn('[server] WARNING: ROVER_SIMULATED=false but ROVER_AUTH_TOKEN is empty. Real ESP32 firmware requires a shared token.');
  }
  if (!hasAdminUser()) {
    console.warn('[server] WARNING: No Admin account exists yet. Run "npm run setup-admin" in server/ to create the first Admin.');
  }
  connectToRover();
});
