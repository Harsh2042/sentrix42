import {
  computeStaleAfterMs,
  getStaleThresholdMs,
  resolveSensorSubTimestamps,
  STALE_MIN_MS,
  STREAM_STALE_AFTER_MS,
  TELEMETRY_INTERVAL_MS,
} from './telemetryRates.js';
import { hasValidGpsFix, shouldAppendGpsPoint } from './geo.js';
import { IS_DEMO_MODE } from './demoFlag.js';

const PROTOCOL_VERSION = '1.0';
const MAX_MESSAGE_BYTES = 4096;
export const STALE_AFTER_MS = 2000;
export {
  computeStaleAfterMs,
  getStaleThresholdMs,
  STALE_MIN_MS,
  STREAM_STALE_AFTER_MS,
  TELEMETRY_INTERVAL_MS,
};

function getDefaultWsUrl() {
  if (import.meta.env.VITE_SERVER_WS_URL) {
    return import.meta.env.VITE_SERVER_WS_URL;
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/client`;
  }
  return 'ws://127.0.0.1:3001/ws/client';
}

const COMMAND_TIMEOUTS_MS = {
  'control.move': 250,
  'control.stop': 250,
  'control.estop': 500,
  'control.estop_reset': 1000,
  'mode.set': 1000,
  'system.ping': 1000,
  'telemetry.request': 1000,
};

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

function createId(prefix) {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-6);
  return `${prefix}-${rand}`;
}

// In-memory per-tab identifier (never stored in localStorage/sessionStorage so duplicated tabs stay distinct).
export const TAB_ID = createId('tab');

const MAX_HISTORY_POINTS = 40;

function createEmptyHistory() {
  return {
    battery: [], // { t, value (V), current (A|null), power (W|null), soc (%|null) }
    sensor: [], // { t, value } (ultrasonic)
    temperature: [], // { t, value }
    motors: [], // { t, leftDuty, rightDuty, leftRpm, rightRpm }
    connection: [], // { t, rssi, rtt }
    irEvents: [], // newest first, max 25 transitions
    gpsTrail: [], // { t, lat, lon, alt, heading, speed, fixType, hdop, satellites }
  };
}

function createEmptyBatterySession() {
  return {
    startedAt: null,
    sampleCount: 0,
    minVoltageV: null,
    maxVoltageV: null,
    peakCurrentA: null,
    measuredAh: null, // strictly null until real current sensor samples exist
    measuredWh: null, // strictly null until real voltage+current samples exist
    lastSampleAt: null,
    lastCurrentA: null,
    lastVoltageV: null,
  };
}

function createEmptyLastGood() {
  return {
    system: null,
    network: null,
    battery: null,
    motors: null,
    sensors: null,
    camera: null,
    ai: null,
  };
}

function createEmptyStreams() {
  return {
    system: null,
    network: null,
    battery: null,
    motors: null,
    sensors: null,
    camera: null,
    ai: null,
    alerts: null,
  };
}

/**
 * ONE shared WebSocket manager singleton for the entire web app.
 * Authenticates via HttpOnly session cookie at the WebSocket upgrade handshake
 * (zero passwords or tokens inside JSON payloads).
 */
class RoverWsManager {
  constructor() {
    this.url = getDefaultWsUrl();
    this.ws = null;
    this.listeners = new Set();
    this.notifyTimer = null;
    this.lastNotifyAt = 0;
    this.manualDisconnect = false;
    this.hasConnectedOnce = false;
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.pending = new Map();
    this.textEncoder = new TextEncoder();
    this.onAuthExpired = null;

    this.state = this.createInitialState();
  }

  createInitialState() {
    return {
      wsUrl: this.url,
      connectionState: 'disconnected',
      roverLinkState: 'unknown',
      roverLinkTimestamp: null,
      roverSimulated: IS_DEMO_MODE ? true : null,
      reconnectAttempt: 0,
      outSeq: 0,
      inSeq: 0,
      lastMessageAt: null,
      lastRoverMessageAt: null,
      lastError: null,
      errorCount: 0,
      timeoutCount: 0,
      errorHistory: [], // newest first, max 30
      streams: createEmptyStreams(),
      sensorSubUpdatedAt: {
        ultrasonic: null,
        ir: null,
        gps: null,
        temperature: null,
      },
      sensorSubMsgTs: {
        ultrasonic: null,
        ir: null,
        gps: null,
        temperature: null,
      },
      sensorSubMissing: {
        ultrasonic: false,
        ir: false,
        gps: false,
        temperature: false,
      },
      lastGoodAt: createEmptyLastGood(),
      history: createEmptyHistory(),
      batterySession: createEmptyBatterySession(),
      alerts: [],
      activeAlertCodes: {},
      lastPing: null,
      lastConfirmedCommand: null,
      lastAiEvent: null,
      commandLog: [],
      hasReceivedAlertsSync: false,
      emergency: {
        latched: false,
        status: 'idle', // 'idle' | 'stop_sent' | 'stopped' | 'unconfirmed'
        message: null,
        lastUpdatedAt: null,
        resetNotice: null,
      },
    };
  }

  applyServerEmergencyStatus(data) {
    if (!data || typeof data !== 'object') return;
    const simPatch =
      typeof data.roverSimulated === 'boolean' ? { roverSimulated: data.roverSimulated } : {};
    if (!data.estopLatched) {
      if (this.state.emergency.latched) {
        this.updateState({
          ...simPatch,
          emergency: {
            latched: false,
            status: 'idle',
            message: null,
            lastUpdatedAt: Date.now(),
            resetNotice: this.state.emergency.resetNotice,
          },
        });
      } else if ('roverSimulated' in simPatch) {
        this.updateState(simPatch);
      }
      return;
    }
    const status = data.status || 'unconfirmed';
    const message =
      status === 'stopped'
        ? 'Stopped'
        : status === 'stop_sent'
          ? 'Stop sent'
          : 'Not confirmed. Use the physical stop.';
    this.updateState({
      ...simPatch,
      emergency: {
        latched: true,
        status,
        message,
        lastUpdatedAt: data.confirmedAt || data.triggeredAt || Date.now(),
        resetNotice: null,
      },
    });
  }

  resetBatterySession() {
    this.updateState({
      batterySession: createEmptyBatterySession(),
    });
  }

  clearGpsTrail() {
    this.updateState({
      history: {
        ...this.state.history,
        gpsTrail: [],
      },
    });
  }

  clearResetNotice() {
    this.updateState({
      emergency: { ...this.state.emergency, resetNotice: null },
    });
  }

  setOnAuthExpired(handler) {
    this.onAuthExpired = handler;
  }

  getSnapshot() {
    return this.state;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emitNow() {
    if (this.notifyTimer) {
      clearTimeout(this.notifyTimer);
      this.notifyTimer = null;
    }
    this.lastNotifyAt = Date.now();
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  updateState(patch, { coalesce = false } = {}) {
    this.state = { ...this.state, ...patch };
    if (!coalesce) {
      this.emitNow();
      return;
    }
    // Coalesce routine high-frequency telemetry (100 ms sensors, 200 ms motors)
    // to max ~2 UI redraws/sec while keeping safety/state/command replies instant.
    const minIntervalMs = 500;
    const elapsed = Date.now() - this.lastNotifyAt;
    if (elapsed >= minIntervalMs) {
      this.emitNow();
    } else if (!this.notifyTimer) {
      this.notifyTimer = setTimeout(() => {
        this.emitNow();
      }, minIntervalMs - elapsed);
    }
  }

  resetSessionData() {
    this.hasConnectedOnce = false;
    this.state = this.createInitialState();
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  recordNetworkError(category, code, message, source = 'web_app') {
    const entry = {
      id: createId('nerr'),
      timestamp: Date.now(),
      category, // 'ws' | 'timeout' | 'disconnect' | 'service' | 'protocol'
      code,
      message,
      source,
    };
    this.updateState({
      lastError: message,
      errorCount: this.state.errorCount + 1,
      timeoutCount:
        category === 'timeout'
          ? this.state.timeoutCount + 1
          : this.state.timeoutCount,
      errorHistory: [entry, ...this.state.errorHistory].slice(0, 30),
    });
  }

  connect() {
    this.manualDisconnect = false;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.updateState({
      connectionState: this.hasConnectedOnce ? 'reconnecting' : 'connecting',
      lastError: null,
    });

    let ws;
    try {
      const sep = this.url.includes('?') ? '&' : '?';
      ws = new WebSocket(`${this.url}${sep}tabId=${encodeURIComponent(TAB_ID)}`);
    } catch (err) {
      this.updateState({
        connectionState: 'disconnected',
        lastError: err.message || 'Could not create WebSocket.',
      });
      this.scheduleReconnect();
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.hasConnectedOnce = true;
      this.updateState({
        connectionState: 'connected',
        reconnectAttempt: 0,
        outSeq: 0,
        inSeq: 0,
        lastError: null,
        hasReceivedAlertsSync: true,
      });
      this.startAutoPing();
      this.sendPing('rover').catch(() => {});
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      this.handleMessage(event.data);
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.recordNetworkError('ws', 'WS_ERROR', 'WebSocket connection error.');
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopAutoPing();
      this.rejectAllPending('CONNECTION_CLOSED', 'Connection to server closed.');

      // 4401 = server explicitly rejected or expired session
      if (event.code === 4401) {
        this.manualDisconnect = true;
        this.recordNetworkError('service', 'AUTH_EXPIRED', event.reason || 'Session expired.', 'server');
        this.updateState({
          connectionState: 'disconnected',
          roverLinkState: 'unknown',
          lastError: event.reason || 'Session expired.',
        });
        if (this.onAuthExpired) {
          this.onAuthExpired(event.reason || 'Session expired. Please sign in again.');
        }
        return;
      }

      if (this.manualDisconnect) {
        this.updateState({
          connectionState: 'disconnected',
          roverLinkState: 'unknown',
        });
      } else {
        this.recordNetworkError(
          'disconnect',
          `WS_CLOSE_${event.code}`,
          `Connection closed unexpectedly (code ${event.code}). Reconnecting...`,
          'web_app'
        );
        this.updateState({
          connectionState: 'reconnecting',
          roverLinkState: 'unknown',
        });
        this.scheduleReconnect();
      }
    });
  }

  disconnect() {
    this.manualDisconnect = true;
    this.stopAutoPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAllPending('DISCONNECTED', 'Disconnected by operator.');
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close(1000, 'Operator disconnected');
    }
    this.updateState({
      connectionState: 'disconnected',
      reconnectAttempt: 0,
      roverLinkState: 'unknown',
    });
  }

  reconnectWithFreshSession() {
    this.disconnect();
    this.connect();
  }

  scheduleReconnect() {
    if (this.manualDisconnect || this.reconnectTimer) return;
    const nextAttempt = this.state.reconnectAttempt + 1;
    const delay = Math.min(5000, Math.round(1000 * Math.pow(1.4, Math.min(nextAttempt - 1, 5))));
    this.updateState({
      connectionState: this.hasConnectedOnce ? 'reconnecting' : 'connecting',
      reconnectAttempt: nextAttempt,
    });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  startAutoPing() {
    this.stopAutoPing();
    this.pingTimer = setInterval(() => {
      if (this.state.connectionState !== 'connected') return;
      this.sendPing('rover').catch(() => {});
    }, 1000);
  }

  stopAutoPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  rejectAllPending(errorCode, errorMessage) {
    const now = Date.now();
    for (const [reqId, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      const record = {
        requestId: reqId,
        type: entry.type,
        seq: entry.seq,
        status: 'rejected',
        errorCode,
        errorMessage,
        source: 'web_app',
        sentAt: entry.sentAt,
        timestamp: now,
        rttMs: now - entry.sentAt,
        result: null,
      };
      this.recordCommandResult(record);
      entry.resolve(record);
      this.pending.delete(reqId);
    }
  }

  recordCommandResult(record) {
    const filtered = this.state.commandLog.filter((item) => item.requestId !== record.requestId);
    const nextLog = [record, ...filtered].slice(0, 20);
    const patch = { commandLog: nextLog };
    if (record.status === 'accepted') {
      // Prefer keeping a non-ping confirmed command if one was just received;
      // otherwise record ping so the slot still shows the latest confirmed command.
      const prev = this.state.lastConfirmedCommand;
      if (record.type !== 'system.ping' || !prev || prev.type === 'system.ping') {
        patch.lastConfirmedCommand = record;
      }
    }
    if (record.type === 'system.ping') {
      patch.lastPing = {
        requestId: record.requestId,
        status: record.status,
        errorCode: record.errorCode,
        rttMs: record.rttMs,
        sentAt: record.sentAt,
        receivedAt: Date.now(),
        responderTimestamp: record.result?.responder_timestamp ?? record.timestamp,
        responderUptimeMs: record.result?.responder_uptime_ms ?? null,
        source: record.source,
      };
    }
    this.updateState(patch);
  }

  sendCommand(type, payload = {}, target = 'rover') {
    const now = Date.now();
    const requestId = createId('cmd');

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      const rejected = {
        requestId,
        type,
        seq: null,
        status: 'rejected',
        errorCode: 'NOT_CONNECTED',
        errorMessage: 'Web app is not connected to server.',
        source: 'web_app',
        sentAt: now,
        timestamp: now,
        rttMs: 0,
        result: null,
      };
      this.recordCommandResult(rejected);
      return Promise.resolve(rejected);
    }

    const nextSeq = this.state.outSeq + 1;
    const msg = {
      version: PROTOCOL_VERSION,
      type,
      seq: nextSeq,
      timestamp: now,
      source: 'web_app',
      target,
      request_id: requestId,
      payload,
    };

    const raw = JSON.stringify(msg);
    if (this.textEncoder.encode(raw).byteLength > MAX_MESSAGE_BYTES) {
      const rejected = {
        requestId,
        type,
        seq: nextSeq,
        status: 'rejected',
        errorCode: 'MESSAGE_TOO_LARGE',
        errorMessage: `Message exceeds ${MAX_MESSAGE_BYTES} bytes.`,
        source: 'web_app',
        sentAt: now,
        timestamp: now,
        rttMs: 0,
        result: null,
      };
      this.recordCommandResult(rejected);
      return Promise.resolve(rejected);
    }

    this.updateState({ outSeq: nextSeq });
    this.ws.send(raw);

    const timeoutMs = COMMAND_TIMEOUTS_MS[type] || 1000;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(requestId)) return;
        this.pending.delete(requestId);
        const timedOut = {
          requestId,
          type,
          seq: nextSeq,
          status: 'timeout',
          errorCode: 'TIMEOUT',
          errorMessage: `No command.ack received within ${timeoutMs} ms.`,
          source: 'web_app',
          sentAt: now,
          timestamp: Date.now(),
          rttMs: Date.now() - now,
          result: null,
        };
        this.recordNetworkError(
          'timeout',
          'TIMEOUT',
          `${type} timed out after ${timeoutMs} ms.`,
          'web_app'
        );
        this.recordCommandResult(timedOut);
        resolve(timedOut);
      }, timeoutMs);

      this.pending.set(requestId, {
        resolve,
        timer,
        type,
        sentAt: now,
        seq: nextSeq,
      });
    });
  }

  sendPing(target = 'rover') {
    return this.sendCommand('system.ping', { nonce: createId('pg') }, target);
  }

  requestTelemetry(streams = ['all'], target = 'rover') {
    return this.sendCommand('telemetry.request', { streams, max_age_ms: 0 }, target);
  }

  setMode(mode, reason = 'Operator mode switch (simulated test)') {
    return this.sendCommand('mode.set', { mode, reason }, 'rover');
  }

  sendStop(reason = 'operator_button') {
    return this.sendCommand('control.stop', { reason, brake_mode: 'active_brake' }, 'rover');
  }

  sendTestMove(direction = 'forward', speedPct = 30, leaseMs = 300) {
    return this.sendCommand(
      'control.move',
      { direction, speed_pct: speedPct, lease_ms: leaseMs },
      'rover'
    );
  }

  async triggerEstop(reason = 'operator_estop', note = null) {
    // Immediately reflect "Stop sent" before awaiting rover confirmation.
    this.updateState({
      emergency: {
        latched: true,
        status: 'stop_sent',
        message: 'Stop sent',
        lastUpdatedAt: Date.now(),
        resetNotice: null,
      },
    });

    const payload = note ? { reason, note } : { reason };
    const reply = await this.sendCommand('control.estop', payload, 'rover');

    if (reply.status === 'accepted' && reply.source === 'rover') {
      this.updateState({
        emergency: {
          latched: true,
          status: 'stopped',
          message: 'Stopped',
          lastUpdatedAt: Date.now(),
          resetNotice: null,
        },
      });
    } else {
      this.updateState({
        emergency: {
          latched: true,
          status: 'unconfirmed',
          message: 'Not confirmed. Use the physical stop.',
          lastUpdatedAt: Date.now(),
          resetNotice: null,
        },
      });
    }
    return reply;
  }

  async resetEstop(confirm = true, reason = 'Operator reset after safety check') {
    const reply = await this.sendCommand(
      'control.estop_reset',
      { confirm: Boolean(confirm), reason },
      'rover'
    );
    if (reply.status === 'accepted' && reply.source === 'rover') {
      this.updateState({
        emergency: {
          latched: false,
          status: 'idle',
          message: null,
          lastUpdatedAt: Date.now(),
          resetNotice: 'Emergency reset. Mode is Standby. Nothing is moving.',
        },
      });
    }
    return reply;
  }

  handleMessage(rawData) {
    const receivedAt = Date.now();
    let msg;
    try {
      msg = JSON.parse(rawData);
    } catch {
      this.updateState({ lastError: 'Received malformed JSON from server.' });
      return;
    }

    if (!msg || typeof msg !== 'object' || msg.version !== PROTOCOL_VERSION) {
      this.updateState({ lastError: 'Received unsupported message version.' });
      return;
    }

    if (typeof msg.seq === 'number' && msg.seq <= this.state.inSeq) {
      return;
    }

    const basePatch = {
      inSeq: typeof msg.seq === 'number' ? msg.seq : this.state.inSeq,
      lastMessageAt: receivedAt,
      ...(msg.source === 'rover' ? { lastRoverMessageAt: receivedAt } : {}),
    };

    if (msg.type === 'command.ack') {
      const reqId = msg.request_id;
      const entry = reqId ? this.pending.get(reqId) : null;
      const sentAt = entry?.sentAt ?? msg.timestamp;
      if (entry) {
        clearTimeout(entry.timer);
        this.pending.delete(reqId);
      }
      const record = {
        requestId: reqId || 'unknown',
        type: msg.payload?.command_type || entry?.type || 'unknown',
        seq: msg.seq,
        status: msg.payload?.status || 'rejected',
        errorCode: msg.payload?.error_code ?? null,
        errorMessage: msg.payload?.error_message ?? null,
        source: msg.source || 'server',
        sentAt,
        timestamp: msg.timestamp,
        rttMs: entry ? Math.max(0, receivedAt - entry.sentAt) : null,
        result: msg.payload?.result ?? null,
      };
      this.updateState(basePatch);
      this.recordCommandResult(record);
      if (entry) entry.resolve(record);
      return;
    }

    if (msg.type === 'telemetry.network' && msg.source === 'server') {
      const nextLink = msg.payload?.link_state || 'unknown';
      const prevLink = this.state.roverLinkState;
      const simPatch =
        typeof msg.payload?.simulated === 'boolean'
          ? { roverSimulated: msg.payload.simulated }
          : {};
      this.updateState({
        ...basePatch,
        ...simPatch,
        roverLinkState: nextLink,
        roverLinkTimestamp: msg.timestamp,
      });
      if (nextLink === 'disconnected' && prevLink !== 'disconnected') {
        this.recordNetworkError(
          'service',
          msg.payload?.error_code || 'ROVER_OFFLINE',
          'Server lost link to rover (service unavailable).',
          'server'
        );
      }
      return;
    }

    if (msg.type === 'telemetry.alerts') {
      const alert = {
        ...msg.payload,
        seq: msg.seq,
        timestamp: msg.timestamp,
        receivedAt,
        source: msg.source,
      };
      const nextActive = { ...this.state.activeAlertCodes };
      if (alert.active) {
        nextActive[alert.code] = alert;
      } else {
        delete nextActive[alert.code];
      }
      const nextAlerts = [
        alert,
        ...this.state.alerts.filter((a) => !(a.alert_id === alert.alert_id && a.event === alert.event)),
      ].slice(0, 40);

      let nextEmergency = this.state.emergency;
      if (alert.alert_id === 'alrt-srv-estop') {
        if (!alert.active) {
          nextEmergency = {
            latched: false,
            status: 'idle',
            message: null,
            lastUpdatedAt: receivedAt,
            resetNotice: 'Emergency reset. Mode is Standby. Nothing is moving.',
          };
        } else if (typeof alert.message === 'string' && alert.message.startsWith('Stopped')) {
          nextEmergency = {
            latched: true,
            status: 'stopped',
            message: 'Stopped',
            lastUpdatedAt: receivedAt,
            resetNotice: null,
          };
        } else if (typeof alert.message === 'string' && alert.message.startsWith('Stop sent')) {
          nextEmergency = {
            latched: true,
            status: 'stop_sent',
            message: 'Stop sent',
            lastUpdatedAt: receivedAt,
            resetNotice: null,
          };
        } else {
          nextEmergency = {
            latched: true,
            status: 'unconfirmed',
            message: 'Not confirmed. Use the physical stop.',
            lastUpdatedAt: receivedAt,
            resetNotice: null,
          };
        }
      }

      this.updateState({
        ...basePatch,
        alerts: nextAlerts,
        activeAlertCodes: nextActive,
        emergency: nextEmergency,
        streams: {
          ...this.state.streams,
          alerts: {
            data: alert,
            timestamp: msg.timestamp,
            receivedAt,
            seq: msg.seq,
            source: msg.source,
          },
        },
      });
      return;
    }

    if (typeof msg.type === 'string' && msg.type.startsWith('telemetry.')) {
      const streamName = msg.type.slice('telemetry.'.length);
      if (streamName in this.state.streams) {
        const extraPatch = {};
        if (streamName === 'system' && msg.payload?.estop_latched === true && !this.state.emergency.latched) {
          extraPatch.emergency = {
            latched: true,
            status: 'stopped',
            message: 'Stopped',
            lastUpdatedAt: receivedAt,
            resetNotice: null,
          };
        }

        // Append bounded rolling history for Overview sparklines (persists across pages).
        let nextHistory = this.state.history;
        let nextBatterySession = this.state.batterySession;
        if (streamName === 'battery') {
          const val = msg.payload?.voltage_v;
          const curr = msg.payload?.current_a;
          const pwr =
            typeof msg.payload?.power_w === 'number' && Number.isFinite(msg.payload.power_w)
              ? msg.payload.power_w
              : typeof val === 'number' && typeof curr === 'number'
                ? Number((val * curr).toFixed(2))
                : null;
          const hasV = typeof val === 'number' && Number.isFinite(val);
          const hasI = typeof curr === 'number' && Number.isFinite(curr);

          if (hasV) {
            nextHistory = {
              ...this.state.history,
              battery: [
                ...this.state.history.battery,
                {
                  t: msg.timestamp,
                  value: val,
                  current: hasI ? curr : null,
                  power: hasI ? pwr : null,
                  soc: msg.payload?.soc_pct ?? null,
                },
              ].slice(-MAX_HISTORY_POINTS),
            };

            const prev = this.state.batterySession;
            const dtMs = prev.lastSampleAt != null ? msg.timestamp - prev.lastSampleAt : 0;
            const validStep = dtMs > 0 && dtMs <= 5000;
            let measuredAh = prev.measuredAh;
            let measuredWh = prev.measuredWh;

            // Integrate ONLY from real consecutive current sensor measurements (positive = discharge).
            if (hasI) {
              const prevI = prev.lastCurrentA;
              const prevV = prev.lastVoltageV;
              if (measuredAh === null) measuredAh = 0;
              if (measuredWh === null) measuredWh = 0;
              if (validStep && typeof prevI === 'number' && typeof prevV === 'number') {
                const dtHours = dtMs / 3600000;
                const avgDischargeA = Math.max(0, (prevI + curr) / 2);
                const avgDischargeW = Math.max(0, (prevV * prevI + val * curr) / 2);
                measuredAh = Number((measuredAh + avgDischargeA * dtHours).toFixed(5));
                measuredWh = Number((measuredWh + avgDischargeW * dtHours).toFixed(4));
              }
            }

            nextBatterySession = {
              startedAt: prev.startedAt ?? msg.timestamp,
              sampleCount: prev.sampleCount + 1,
              minVoltageV: prev.minVoltageV == null ? val : Math.min(prev.minVoltageV, val),
              maxVoltageV: prev.maxVoltageV == null ? val : Math.max(prev.maxVoltageV, val),
              peakCurrentA: hasI
                ? prev.peakCurrentA == null
                  ? curr
                  : Math.max(prev.peakCurrentA, curr)
                : prev.peakCurrentA,
              measuredAh,
              measuredWh,
              lastSampleAt: msg.timestamp,
              lastCurrentA: hasI ? curr : null,
              lastVoltageV: val,
            };
          }
        } else if (streamName === 'motors') {
          const left = msg.payload?.channels?.find((c) => c.id === 'left') || msg.payload?.channels?.[0];
          const right = msg.payload?.channels?.find((c) => c.id === 'right') || msg.payload?.channels?.[1];
          nextHistory = {
            ...this.state.history,
            motors: [
              ...this.state.history.motors,
              {
                t: msg.timestamp,
                leftDuty: typeof left?.duty_pct === 'number' ? left.duty_pct : null,
                rightDuty: typeof right?.duty_pct === 'number' ? right.duty_pct : null,
                leftRpm: typeof left?.rpm === 'number' ? left.rpm : null,
                rightRpm: typeof right?.rpm === 'number' ? right.rpm : null,
              },
            ].slice(-MAX_HISTORY_POINTS),
          };
        } else if (streamName === 'sensors') {
          const ultra = msg.payload?.range_sensors?.find((s) => s.type === 'ultrasonic') || msg.payload?.range_sensors?.[0];
          const ir = msg.payload?.range_sensors?.find((s) => s.type === 'ir');
          const envTemp = msg.payload?.environment?.temp_c;
          const dist = ultra?.distance_m;

          let nextIrEvents = this.state.history.irEvents;
          if (ir) {
            const irState =
              !ir.valid || ir.status !== 'ok'
                ? 'invalid'
                : ir.distance_m === 0
                  ? 'triggered'
                  : 'clear';
            const prevState = nextIrEvents[0]?.state;
            if (prevState !== irState) {
              nextIrEvents = [
                {
                  id: createId('ir'),
                  timestamp: msg.timestamp,
                  state: irState,
                  detail:
                    irState === 'triggered'
                      ? 'Obstacle / edge detected (ON)'
                      : irState === 'clear'
                        ? 'Path clear (OFF)'
                        : `Invalid IR reading (${ir.status})`,
                },
                ...nextIrEvents,
              ].slice(0, 25);
            }
          }

          // Track independent sample times for ultrasonic (100 ms), IR (change + 1 s),
          // GPS (1 s), and temperature (2 s) for both Unix epoch ms and ESP32 monotonic
          // uptime ms (no internet clock required). Missing updated_at_ms NEVER falls back
          // to packet arrival time so a dead sensor can never look fresh.
          const {
            nextSubAt,
            nextSubMsgTs,
            nextSubMissing,
            refreshedKeys,
          } = resolveSensorSubTimestamps({
            subTimes: msg.payload?.updated_at_ms,
            prevSubAt: this.state.sensorSubUpdatedAt,
            prevSubMsgTs: this.state.sensorSubMsgTs,
            prevSubMissing: this.state.sensorSubMissing,
            receivedAt,
          });
          const tempRefreshed = refreshedKeys.includes('temperature');
          const ultraRefreshed = refreshedKeys.includes('ultrasonic');
          const gpsRefreshed = refreshedKeys.includes('gps');
          extraPatch.sensorSubUpdatedAt = nextSubAt;
          extraPatch.sensorSubMsgTs = nextSubMsgTs;
          extraPatch.sensorSubMissing = nextSubMissing;

          let nextGpsTrail = this.state.history.gpsTrail;
          const gps = msg.payload?.gps;
          if (gpsRefreshed && hasValidGpsFix(gps)) {
            const prevGps = nextGpsTrail[nextGpsTrail.length - 1] || null;
            if (shouldAppendGpsPoint(prevGps, gps.lat_deg, gps.lon_deg, receivedAt)) {
              nextGpsTrail = [
                ...nextGpsTrail,
                {
                  t: receivedAt,
                  lat: gps.lat_deg,
                  lon: gps.lon_deg,
                  alt: typeof gps.alt_m === 'number' && Number.isFinite(gps.alt_m) ? gps.alt_m : null,
                  heading: typeof gps.heading_deg === 'number' && Number.isFinite(gps.heading_deg) ? gps.heading_deg : null,
                  speed: typeof gps.speed_mps === 'number' && Number.isFinite(gps.speed_mps) ? gps.speed_mps : null,
                  fixType: gps.fix_type,
                  hdop: typeof gps.hdop === 'number' && Number.isFinite(gps.hdop) ? gps.hdop : null,
                  satellites: typeof gps.satellites === 'number' && Number.isFinite(gps.satellites) ? gps.satellites : null,
                },
              ].slice(-MAX_HISTORY_POINTS);
            }
          }

          nextHistory = {
            ...this.state.history,
            sensor: ultraRefreshed
              ? [
                  ...this.state.history.sensor,
                  {
                    t: receivedAt,
                    value: ultra?.valid !== false && typeof dist === 'number' && Number.isFinite(dist) ? dist : null,
                  },
                ].slice(-MAX_HISTORY_POINTS)
              : this.state.history.sensor,
            temperature:
              tempRefreshed && typeof envTemp === 'number' && Number.isFinite(envTemp)
                ? [...this.state.history.temperature, { t: receivedAt, value: envTemp }].slice(-MAX_HISTORY_POINTS)
                : this.state.history.temperature,
            irEvents: nextIrEvents,
            gpsTrail: nextGpsTrail,
          };
        } else if (streamName === 'network' && msg.source === 'rover') {
          const rssi = msg.payload?.rssi_dbm;
          const rtt = msg.payload?.rtt_ms;
          if (typeof rssi === 'number' || typeof rtt === 'number') {
            nextHistory = {
              ...this.state.history,
              connection: [
                ...this.state.history.connection,
                {
                  t: msg.timestamp,
                  rssi: typeof rssi === 'number' ? rssi : null,
                  rtt: typeof rtt === 'number' ? rtt : null,
                },
              ].slice(-MAX_HISTORY_POINTS),
            };
          }
        } else if (streamName === 'ai') {
          const top = msg.payload?.detections?.[0] || null;
          extraPatch.lastAiEvent = {
            timestamp: msg.timestamp,
            receivedAt,
            source: msg.source || 'rover',
            status: msg.payload?.status || 'unknown',
            modelName: msg.payload?.model_name || null,
            detectionsCount:
              typeof msg.payload?.detections_count === 'number'
                ? msg.payload.detections_count
                : null,
            topLabel: top?.label ?? null,
            topConfidence: top?.confidence ?? null,
            topDistanceM: top?.distance_m ?? null,
            errorCode: msg.payload?.error_code ?? null,
          };
        }

        const p = msg.payload || {};
        const isGood =
          !p.error_code &&
          ((streamName === 'system' && p.state === 'ready') ||
            (streamName === 'network' && p.link_state === 'connected') ||
            (streamName === 'battery' && p.status === 'ok') ||
            (streamName === 'motors' && !p.estop_cut && (!Array.isArray(p.channels) || p.channels.every((c) => c.fault === 'none'))) ||
            (streamName === 'sensors' && p.status === 'ok') ||
            (streamName === 'camera' && (p.status === 'streaming' || p.status === 'ready')) ||
            (streamName === 'ai' && (p.status === 'active' || p.status === 'idle')));

        const nextLastGood = isGood
          ? { ...this.state.lastGoodAt, [streamName]: msg.timestamp }
          : this.state.lastGoodAt;

        const prevStream = this.state.streams[streamName];
        const prevData = prevStream?.data;
        const safetyChanged =
          streamName === 'system' ||
          streamName === 'alerts' ||
          !prevData ||
          (streamName === 'motors' &&
            (prevData.commanded_speed_pct !== p.commanded_speed_pct ||
              prevData.commanded_direction !== p.commanded_direction ||
              prevData.estop_cut !== p.estop_cut ||
              prevData.enabled !== p.enabled ||
              prevData.error_code !== p.error_code)) ||
          (streamName === 'battery' &&
            (prevData.status !== p.status ||
              prevData.low_voltage_warning !== p.low_voltage_warning ||
              prevData.critical_voltage_cutoff !== p.critical_voltage_cutoff)) ||
          (streamName === 'sensors' && prevData.status !== p.status) ||
          (streamName === 'network' && prevData.link_state !== p.link_state) ||
          (streamName === 'camera' && prevData.status !== p.status) ||
          (streamName === 'ai' &&
            (prevData.status !== p.status ||
              prevData.detections_count !== p.detections_count));

        this.updateState(
          {
            ...basePatch,
            ...extraPatch,
            history: nextHistory,
            lastGoodAt: nextLastGood,
            batterySession: nextBatterySession,
            streams: {
              ...this.state.streams,
              [streamName]: {
                data: msg.payload,
                timestamp: msg.timestamp,
                receivedAt,
                seq: msg.seq,
                source: msg.source,
              },
            },
          },
          { coalesce: !safetyChanged }
        );
      }
    }
  }
}

export const wsManager = new RoverWsManager();
