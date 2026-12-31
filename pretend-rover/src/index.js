import crypto from 'node:crypto';
import http from 'node:http';
import readline from 'node:readline';
import { WebSocketServer } from 'ws';
import {
  buildEnvelope,
  parseAndValidateCommand,
  TELEMETRY_STREAMS,
} from './protocol.js';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4001);
const WS_PATH = process.env.WS_PATH || '/ws/rover';
const ROVER_AUTH_TOKEN = (process.env.ROVER_AUTH_TOKEN || '').trim();
const IS_LOOPBACK_HOST = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';

if (!IS_LOOPBACK_HOST && !ROVER_AUTH_TOKEN) {
  console.error('[SIMULATED] ERROR: Refusing non-loopback bind without ROVER_AUTH_TOKEN.');
  process.exit(1);
}
if (IS_LOOPBACK_HOST && !ROVER_AUTH_TOKEN) {
  console.warn('[SIMULATED] WARNING: ROVER_AUTH_TOKEN is not set (loopback dev only). Set ROVER_AUTH_TOKEN to require Bearer auth.');
}

function isRoverAuthorized(authHeader) {
  if (!ROVER_AUTH_TOKEN) return true;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(ROVER_AUTH_TOKEN, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
const SIM_ALLOWED_ORIGIN = process.env.SIM_ALLOWED_ORIGIN || 'http://localhost:5173';
const ALLOWED_ORIGINS = new Set([
  SIM_ALLOWED_ORIGIN,
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

let startedAt = Date.now();
let alertCounter = 1;

let simMaxSpeedPct = Number(process.env.MAX_SPEED_PCT || 80);

// Simulated rover state (strictly labeled simulated via fw_version/labels/alerts).
const simState = {
  faults: {
    lowBattery: false,
    brokenSensor: false,
    lostConnection: false,
    weakSignal: false,
    irTriggered: false,
    cameraLost: false,
    aiFailed: false,
  },
  hasEncoders: true,
  hasMotorCurrent: true,
  hasMotorTemp: true,
  hasAiInstalled: true,
  motorFault: 'none', // 'none' | 'overcurrent' | 'stall' | 'overtemp' | 'driver_fault'
  restartCount: 0,
  hasCurrentSensor: true,
  hasFuelGauge: true,
  chargingState: null, // null = hardware does not report charging state; 'charging' | 'discharging' | 'full' | 'idle'
  mode: 'standby',
  estopLatched: false,
  physicalEstopEngaged: false,
  lastEstopResetAt: 0,
  direction: 'none',
  speedPct: 0,
  leaseExpiresAt: 0,
  brakeActive: true,
  leftTicks: 0,
  rightTicks: 0,
  leftDistanceM: 0,
  rightDistanceM: 0,
  activeAlerts: new Map(), // code -> alert payload
  reconnectCount: 0,
  lastCmdAt: null,
  dropTimer: null,
  stoppedSensors: {
    ultrasonic: false,
    ir: false,
    gps: false,
    temperature: false,
  },
  gpsMode: 'ok', // 'ok' | 'route' | 'no_fix' | 'unavailable'
  gpsRouteStep: 0,
  simClockMode: 'epoch', // 'epoch' | 'uptime' | 'omit'
};

function sampleTimestamp(now = Date.now()) {
  if (simState.simClockMode === 'uptime') return Math.max(0, now - startedAt);
  return now;
}

let activeSocket = null;
let hasConnectedOnce = false;
let outSeq = 0;
let lastInSeq = 0;

// Separate sample caches & timestamps matching configured telemetry cadences:
// ultrasonic 100 ms | motors & encoders 200 ms | IR on change + 1 s |
// battery, system, network, GPS 1 s | temperature 2 s | alerts & estop immediate.
const sensorCache = {
  ultrasonicDistanceM: null,
  ultrasonicUpdatedAt: 0,
  irDistanceM: 1,
  irUpdatedAt: 0,
  gps: null,
  gpsUpdatedAt: 0,
  envTempC: 26.4,
  sysTempC: 36.5,
  batTempC: 28.5,
  motorLeftTempC: 32.1,
  motorRightTempC: 31.9,
  tempUpdatedAt: 0,
};

function refreshUltrasonicSample(now = Date.now()) {
  if (simState.stoppedSensors.ultrasonic) return;
  sensorCache.ultrasonicDistanceM = simState.faults.brokenSensor
    ? null
    : Number((1.85 + Math.sin(now / 2500) * 0.25).toFixed(2));
  sensorCache.ultrasonicUpdatedAt = sampleTimestamp(now);
}

function refreshIrSample(now = Date.now()) {
  if (simState.stoppedSensors.ir) return;
  sensorCache.irDistanceM = simState.faults.irTriggered ? 0 : 1;
  sensorCache.irUpdatedAt = sampleTimestamp(now);
}

function refreshGpsSample(now = Date.now()) {
  if (simState.stoppedSensors.gps) return;
  if (simState.gpsMode === 'unavailable') {
    sensorCache.gps = null;
    sensorCache.gpsUpdatedAt = sampleTimestamp(now);
    return;
  }
  if (simState.gpsMode === 'no_fix') {
    sensorCache.gps = {
      fix_type: 'none',
      lat_deg: null,
      lon_deg: null,
      alt_m: null,
      speed_mps: null,
      heading_deg: null,
      hdop: null,
      satellites: 0,
      fix_age_ms: null,
    };
    sensorCache.gpsUpdatedAt = sampleTimestamp(now);
    return;
  }
  if (simState.gpsMode === 'route') {
    simState.gpsRouteStep += 1;
    const angle = (simState.gpsRouteStep * 12) * (Math.PI / 180);
    const radiusDeg = 0.00045; // ~50 m simulated loop near 28.6139, 77.209
    const heading = Math.round(((simState.gpsRouteStep * 12) + 90) % 360);
    sensorCache.gps = {
      fix_type: '3d',
      lat_deg: Number((28.6139 + Math.sin(angle) * radiusDeg).toFixed(6)),
      lon_deg: Number((77.209 + Math.cos(angle) * radiusDeg).toFixed(6)),
      alt_m: 216.0,
      speed_mps: 0.65,
      heading_deg: heading,
      hdop: 1.2,
      satellites: 8,
      fix_age_ms: 220,
    };
    sensorCache.gpsUpdatedAt = sampleTimestamp(now);
    return;
  }
  sensorCache.gps = {
    fix_type: '3d',
    lat_deg: 28.6139,
    lon_deg: 77.209,
    alt_m: 216.0,
    speed_mps: simState.speedPct > 0 ? Number((simState.speedPct * 0.01).toFixed(2)) : 0,
    heading_deg: 142.0,
    hdop: 1.2,
    satellites: 8,
    fix_age_ms: 220,
  };
  sensorCache.gpsUpdatedAt = sampleTimestamp(now);
}

function refreshTempSamples(now = Date.now()) {
  if (simState.stoppedSensors.temperature) return;
  sensorCache.envTempC = Number((26.4 + Math.sin(now / 6000) * 0.8).toFixed(1));
  sensorCache.sysTempC = Number((36.5 + Math.cos(now / 5000) * 1.2).toFixed(1));
  sensorCache.batTempC = Number((28.5 + (simState.faults.lowBattery ? 3.5 : 0)).toFixed(1));
  sensorCache.motorLeftTempC = 32.1;
  sensorCache.motorRightTempC = 31.9;
  sensorCache.tempUpdatedAt = sampleTimestamp(now);
}

{
  const initNow = Date.now();
  refreshUltrasonicSample(initNow);
  refreshIrSample(initNow);
  refreshGpsSample(initNow);
  refreshTempSamples(initNow);
}

function nextSeq() {
  outSeq += 1;
  return outSeq;
}

function uptimeMs() {
  return Date.now() - startedAt;
}

function sendToServer(type, payload, target = 'server', requestId = undefined) {
  if (!activeSocket || activeSocket.readyState !== activeSocket.OPEN) return false;
  try {
    const raw = buildEnvelope({
      seq: nextSeq(),
      type,
      source: 'rover',
      target,
      payload,
      requestId,
    });
    activeSocket.send(raw);
    return true;
  } catch (err) {
    console.error('[SIMULATED] Failed to send message:', err.message);
    return false;
  }
}

function emitAlert({ event, severity, category, code, message, ackRequired = false }) {
  const now = Date.now();
  const existing = simState.activeAlerts.get(code);
  const alertId = existing?.alert_id || `alrt-sim-${String(alertCounter++).padStart(4, '0')}`;

  if (event === 'cleared') {
    if (!existing) return;
    const cleared = {
      ...existing,
      event: 'cleared',
      active: false,
      message,
      cleared_at: now,
      error_code: null,
    };
    simState.activeAlerts.delete(code);
    sendToServer('telemetry.alerts', cleared);
    return;
  }

  const raised = {
    alert_id: alertId,
    event: existing ? 'updated' : 'raised',
    severity,
    category,
    code,
    message,
    source_subsystem: 'esp32',
    active: true,
    ack_required: ackRequired,
    raised_at: existing?.raised_at || now,
    cleared_at: null,
    error_code: code,
  };
  simState.activeAlerts.set(code, raised);
  sendToServer('telemetry.alerts', raised);
}

function buildSystemPayload() {
  const now = Date.now();
  const remaining = Math.max(0, simState.leaseExpiresAt - now);
  const hasFault = simState.faults.brokenSensor || simState.estopLatched;
  const degraded = simState.faults.lowBattery && !hasFault;
  return {
    state: hasFault ? 'fault' : degraded ? 'degraded' : 'ready',
    mode: simState.mode,
    estop_latched: simState.estopLatched,
    physical_estop_engaged: simState.physicalEstopEngaged,
    active_lease_remaining_ms: Math.min(500, remaining),
    uptime_ms: uptimeMs(),
    restart_count: simState.restartCount,
    cpu_pct: Number((18 + Math.sin(now / 3000) * 6).toFixed(1)),
    memory_free_bytes: 184320,
    temperature_c: sensorCache.sysTempC,
    fw_version: '0.1.0-sim',
    last_reset_reason: 'power_on',
    clock_synced: simState.simClockMode !== 'uptime',
    error_code: simState.estopLatched
      ? 'ESTOP_ACTIVE'
      : simState.faults.brokenSensor
        ? 'SENSOR_FAULT'
        : simState.faults.lowBattery
          ? 'LOW_BATTERY'
          : null,
  };
}

function buildNetworkPayload() {
  const now = Date.now();
  const weak = simState.faults.weakSignal;
  return {
    link_state: simState.faults.lostConnection
      ? 'disconnected'
      : weak
        ? 'degraded'
        : 'connected',
    transport: 'wifi',
    network_label: 'simulated-rover-link',
    wifi_mode: 'unknown', // Real ESP32 reports 'ap' or 'sta'; pretend-rover does not run real Wi-Fi.
    ip_address: null, // Not measurable on pretend-rover -> UI displays Unavailable.
    rssi_dbm: weak
      ? Math.round(-84 + Math.sin(now / 3000) * 3)
      : Math.round(-58 + Math.sin(now / 4000) * 4),
    rtt_ms: weak
      ? Number((95 + Math.abs(Math.sin(now / 2500)) * 40).toFixed(1))
      : Number((12 + Math.abs(Math.sin(now / 2500)) * 6).toFixed(1)),
    packet_loss_pct: weak ? 8.5 : 0,
    rx_rate_bps: 12400,
    tx_rate_bps: 26800,
    last_cmd_age_ms: simState.lastCmdAt ? Math.max(0, now - simState.lastCmdAt) : null,
    reconnect_count: simState.reconnectCount,
    error_code: simState.faults.lostConnection
      ? 'COMM_LOSS'
      : weak
        ? 'COMM_DEGRADED'
        : null,
  };
}

function buildBatteryPayload() {
  const now = Date.now();
  const isLow = simState.faults.lowBattery;
  const voltage = isLow
    ? Number((10.4 + Math.sin(now / 4000) * 0.08).toFixed(2))
    : Number((12.6 + Math.sin(now / 5000) * 0.05).toFixed(2));
  const rawCurrent =
    simState.chargingState === 'charging'
      ? -1.5
      : simState.speedPct > 0
        ? Number((2.2 + simState.speedPct * 0.03).toFixed(2))
        : 0.85;
  const current = simState.hasCurrentSensor ? rawCurrent : null;
  const power =
    simState.hasCurrentSensor && current !== null
      ? Number((voltage * current).toFixed(2))
      : null;
  const soc = simState.hasFuelGauge ? (isLow ? 12 : 78) : null;
  const status =
    simState.chargingState === 'charging'
      ? 'charging'
      : isLow
        ? 'low'
        : 'ok';

  return {
    status,
    voltage_v: voltage,
    current_a: current,
    power_w: power,
    soc_pct: soc,
    temp_c: sensorCache.batTempC,
    cell_count: null,
    low_voltage_warning: isLow,
    critical_voltage_cutoff: false,
    charging_state: simState.chargingState,
    error_code: isLow ? 'LOW_BATTERY' : null,
  };
}

function computeMotorOutputs(now = Date.now()) {
  const remaining = Math.max(0, simState.leaseExpiresAt - now);
  const moving = simState.speedPct > 0 && remaining > 0 && !simState.estopLatched;
  const leftSign =
    simState.direction === 'backward' || simState.direction === 'pivot_left' ? -1 : 1;
  const rightSign =
    simState.direction === 'backward' || simState.direction === 'pivot_right' ? -1 : 1;
  const leftDuty = moving
    ? Math.round(simState.speedPct * leftSign * (simState.direction === 'left' ? 0.5 : 1))
    : 0;
  const rightDuty = moving
    ? Math.round(simState.speedPct * rightSign * (simState.direction === 'right' ? 0.5 : 1))
    : 0;
  return {
    moving,
    remaining,
    leftDuty,
    rightDuty,
    commandedDirection: moving ? simState.direction : 'none',
    commandedSpeedPct: moving ? simState.speedPct : 0,
  };
}

function buildMotorsPayload() {
  const { moving, leftDuty, rightDuty, commandedDirection, commandedSpeedPct } =
    computeMotorOutputs();

  if (moving) {
    simState.leftTicks += Math.round(leftDuty * 0.8);
    simState.rightTicks += Math.round(rightDuty * 0.8);
    simState.leftDistanceM = Number((simState.leftDistanceM + Math.abs(leftDuty) * 0.002).toFixed(3));
    simState.rightDistanceM = Number((simState.rightDistanceM + Math.abs(rightDuty) * 0.002).toFixed(3));
  }

  return {
    enabled: !simState.estopLatched,
    estop_cut: simState.estopLatched || simState.physicalEstopEngaged,
    commanded_direction: commandedDirection,
    commanded_speed_pct: commandedSpeedPct,
    brake_active: !moving || simState.brakeActive,
    channels: [
      {
        id: 'left',
        duty_pct: leftDuty,
        rpm: simState.hasEncoders ? (moving ? Number((leftDuty * 2.8).toFixed(1)) : 0) : null,
        encoder_ticks: simState.hasEncoders ? simState.leftTicks : null,
        distance_m: simState.hasEncoders ? simState.leftDistanceM : null,
        current_a: simState.hasMotorCurrent
          ? moving
            ? Number((Math.abs(leftDuty) * 0.025).toFixed(2))
            : 0.05
          : null,
        temp_c: simState.hasMotorTemp ? sensorCache.motorLeftTempC : null,
        fault: simState.motorFault,
      },
      {
        id: 'right',
        duty_pct: rightDuty,
        rpm: simState.hasEncoders ? (moving ? Number((rightDuty * 2.8).toFixed(1)) : 0) : null,
        encoder_ticks: simState.hasEncoders ? simState.rightTicks : null,
        distance_m: simState.hasEncoders ? simState.rightDistanceM : null,
        current_a: simState.hasMotorCurrent
          ? moving
            ? Number((Math.abs(rightDuty) * 0.025).toFixed(2))
            : 0.05
          : null,
        temp_c: simState.hasMotorTemp ? sensorCache.motorRightTempC : null,
        fault: 'none',
      },
    ],
    error_code: simState.estopLatched
      ? 'ESTOP_ACTIVE'
      : simState.motorFault !== 'none'
        ? 'MOTOR_FAULT'
        : null,
  };
}

function buildSensorsPayload() {
  const now = Date.now();
  const broken = simState.faults.brokenSensor;
  return {
    status: broken ? 'fault' : 'ok',
    range_sensors: [
      {
        id: 'front_center',
        type: 'ultrasonic',
        distance_m: broken ? null : sensorCache.ultrasonicDistanceM,
        min_range_m: 0.05,
        max_range_m: 4.0,
        valid: !broken,
        status: broken ? 'fault' : 'ok',
      },
      {
        id: 'front_ir_edge',
        type: 'ir',
        // On/off IR sensor encoded within docs/messages.md range_sensors schema: 0 = triggered, 1 = clear.
        distance_m: sensorCache.irDistanceM,
        min_range_m: 0,
        max_range_m: 1,
        valid: true,
        status: 'ok',
      },
    ],
    imu: {
      roll_deg: Number((Math.sin(now / 3000) * 0.4).toFixed(2)),
      pitch_deg: Number((Math.cos(now / 3500) * 0.3).toFixed(2)),
      yaw_deg: 142.0,
      accel_mps2: { x: 0.04, y: -0.02, z: 9.81 },
      gyro_dps: { x: 0.0, y: 0.0, z: 0.0 },
      calibrated: true,
    },
    gps: sensorCache.gps,
    environment: {
      temp_c: sensorCache.envTempC,
      humidity_pct: 47.0,
    },
    ...(simState.simClockMode === 'omit'
      ? {}
      : {
          updated_at_ms: {
            ultrasonic: sensorCache.ultrasonicUpdatedAt,
            ir: sensorCache.irUpdatedAt,
            gps: sensorCache.gpsUpdatedAt,
            temperature: sensorCache.tempUpdatedAt,
          },
        }),
    error_code: broken ? 'SENSOR_FAULT' : null,
  };
}

function buildCameraPayload() {
  if (simState.faults.cameraLost) {
    return {
      status: 'offline',
      stream_active: false,
      stream_protocol: 'none',
      width_px: null,
      height_px: null,
      fps: null,
      bitrate_kbps: null,
      frame_drop_pct: null,
      exposure_mode: 'unknown',
      night_mode: null,
      last_frame_age_ms: null,
      stream_ref: 'sim-front-cam',
      error_code: 'CAMERA_OFFLINE',
    };
  }
  return {
    status: 'streaming',
    stream_active: true,
    stream_protocol: 'webrtc',
    width_px: 1280,
    height_px: 720,
    fps: 30,
    bitrate_kbps: 1800,
    frame_drop_pct: 0.1,
    exposure_mode: 'auto',
    night_mode: false,
    last_frame_age_ms: 33,
    stream_ref: 'sim-front-cam',
    error_code: null,
  };
}

function buildAiPayload() {
  if (!simState.hasAiInstalled) {
    return {
      status: 'unavailable',
      model_name: null,
      model_version: null,
      inference_fps: null,
      latency_ms: null,
      cpu_pct: null,
      gpu_pct: null,
      npu_pct: null,
      memory_used_pct: null,
      temp_c: null,
      detections_count: 0,
      detections: [],
      error_code: 'HARDWARE_UNAVAILABLE',
    };
  }
  if (simState.faults.aiFailed) {
    return {
      status: 'fault',
      model_name: 'sim-detector',
      model_version: '0.1.0-sim',
      inference_fps: 0,
      latency_ms: null,
      cpu_pct: 99,
      gpu_pct: null,
      npu_pct: 0,
      memory_used_pct: 88,
      temp_c: 68.5,
      detections_count: 0,
      detections: [],
      error_code: 'AI_FAULT',
    };
  }
  return {
    status: 'active',
    model_name: 'sim-detector',
    model_version: '0.1.0-sim',
    inference_fps: 12.0,
    latency_ms: 54.0,
    cpu_pct: 32.0,
    gpu_pct: null,
    npu_pct: 48.0,
    memory_used_pct: 44.5,
    temp_c: 49.0,
    detections_count: 1,
    detections: [
      {
        label: 'simulated_cone',
        confidence: 0.88,
        bbox_norm: [0.42, 0.35, 0.12, 0.32],
        distance_m: simState.faults.brokenSensor ? null : 2.1,
      },
    ],
    error_code: null,
  };
}

function buildTelemetryForStream(stream) {
  switch (stream) {
    case 'system':
      return buildSystemPayload();
    case 'network':
      return buildNetworkPayload();
    case 'battery':
      return buildBatteryPayload();
    case 'motors':
      return buildMotorsPayload();
    case 'sensors':
      return buildSensorsPayload();
    case 'camera':
      return buildCameraPayload();
    case 'ai':
      return buildAiPayload();
    default:
      return null;
  }
}

function emitStream(stream, requestId = undefined) {
  if (stream === 'alerts') {
    for (const alert of simState.activeAlerts.values()) {
      sendToServer('telemetry.alerts', alert, 'server', requestId);
    }
    return;
  }
  const payload = buildTelemetryForStream(stream);
  if (payload) {
    sendToServer(`telemetry.${stream}`, payload, 'server', requestId);
  }
}

function stopMotion(reason) {
  const leaseCancelled = simState.leaseExpiresAt > Date.now();
  simState.direction = 'none';
  simState.speedPct = 0;
  simState.leaseExpiresAt = 0;
  simState.brakeActive = true;
  if (reason === 'lease_expired') {
    emitAlert({
      event: 'raised',
      severity: 'warning',
      category: 'safety',
      code: 'LEASE_EXPIRED',
      message: '[SIMULATED] Motion lease expired; rover stopped automatically.',
    });
  }
  return leaseCancelled;
}

function sendAck(requestId, commandType, status, errorCode = null, errorMessage = null, result = null) {
  sendToServer(
    'command.ack',
    {
      command_type: commandType || 'unknown',
      status,
      error_code: errorCode,
      error_message: errorMessage,
      result,
    },
    'server',
    requestId
  );
}

function handleCommand(rawData) {
  const parsed = parseAndValidateCommand(rawData, lastInSeq);
  if (!parsed.ok) {
    if (parsed.requestId) {
      sendAck(
        parsed.requestId,
        parsed.commandType || 'system.ping',
        'rejected',
        parsed.errorCode,
        parsed.errorMessage,
        null
      );
    }
    console.warn(`[SIMULATED] Rejected command: ${parsed.errorCode} (${parsed.errorMessage})`);
    return;
  }

  const msg = parsed.message;
  lastInSeq = msg.seq;
  simState.lastCmdAt = Date.now();
  const reqId = msg.request_id;
  const now = Date.now();

  switch (msg.type) {
    case 'system.ping': {
      sendAck(reqId, msg.type, 'accepted', null, null, {
        echo_nonce: msg.payload.nonce,
        responder_timestamp: now,
        responder_uptime_ms: uptimeMs(),
      });
      return;
    }

    case 'telemetry.request': {
      const requested =
        msg.payload.streams.length === 1 && msg.payload.streams[0] === 'all'
          ? [...TELEMETRY_STREAMS]
          : msg.payload.streams;
      sendAck(reqId, msg.type, 'accepted', null, null, { streams: requested });
      for (const stream of requested) {
        emitStream(stream, reqId);
      }
      return;
    }

    case 'mode.set': {
      const nextMode = msg.payload.mode;
      if (simState.estopLatched) {
        sendAck(reqId, msg.type, 'rejected', 'ESTOP_ACTIVE', 'Cannot change mode while Emergency is active. Reset Emergency first.');
        return;
      }
      if (simState.physicalEstopEngaged) {
        sendAck(reqId, msg.type, 'rejected', 'PHYSICAL_ESTOP_ENGAGED', 'Physical E-stop is engaged.');
        return;
      }
      if (nextMode === 'autonomous') {
        sendAck(reqId, msg.type, 'rejected', 'MODE_TRANSITION_DENIED', 'Autonomous mode is a future feature and is turned off.');
        return;
      }
      if (nextMode === 'assisted' && simState.faults.brokenSensor) {
        sendAck(reqId, msg.type, 'rejected', 'SENSOR_FAULT', 'Assisted mode requires healthy sensors. Restore broken sensor first.');
        return;
      }
      const prevMode = simState.mode;
      stopMotion('mode_change');
      simState.mode = nextMode;
      console.log(`[SIMULATED] Mode changed: ${prevMode} -> ${nextMode}`);
      sendAck(reqId, msg.type, 'accepted', null, null, {
        previous_mode: prevMode,
        active_mode: nextMode,
      });
      emitStream('system');
      emitStream('motors');
      return;
    }

    case 'control.move': {
      if (simState.estopLatched) {
        sendAck(reqId, msg.type, 'rejected', 'ESTOP_ACTIVE', 'Motion rejected while software E-stop is latched.');
        return;
      }
      if (simState.physicalEstopEngaged) {
        sendAck(reqId, msg.type, 'rejected', 'PHYSICAL_ESTOP_ENGAGED', 'Physical E-stop is engaged.');
        return;
      }
      if (simState.mode !== 'manual' && simState.mode !== 'assisted') {
        sendAck(reqId, msg.type, 'rejected', 'INVALID_MODE', `Movement requires Manual or Assisted mode (current: ${simState.mode}).`);
        return;
      }
      if (msg.payload.speed_pct > simMaxSpeedPct) {
        sendAck(
          reqId,
          msg.type,
          'rejected',
          'INVALID_RANGE',
          `speed_pct ${msg.payload.speed_pct}% exceeds rover limit of ${simMaxSpeedPct}%.`
        );
        return;
      }
      simState.direction = msg.payload.direction;
      simState.speedPct = msg.payload.speed_pct;
      simState.leaseExpiresAt = now + msg.payload.lease_ms;
      simState.brakeActive = msg.payload.speed_pct === 0;
      sendAck(reqId, msg.type, 'accepted', null, null, {
        applied_direction: simState.direction,
        applied_speed_pct: simState.speedPct,
        lease_expires_at: simState.leaseExpiresAt,
      });
      emitStream('motors');
      return;
    }

    case 'control.stop': {
      const brakeMode = msg.payload.brake_mode || 'active_brake';
      const cancelled = stopMotion(msg.payload.reason);
      simState.brakeActive = brakeMode === 'active_brake';
      sendAck(reqId, msg.type, 'accepted', null, null, {
        stopped: true,
        brake_mode: brakeMode,
        lease_cancelled: cancelled,
      });
      emitStream('motors');
      return;
    }

    case 'control.estop': {
      stopMotion('operator_estop');
      simState.estopLatched = true;
      emitAlert({
        event: 'raised',
        severity: 'critical',
        category: 'safety',
        code: 'ESTOP_ACTIVE',
        message: `[SIMULATED] Software E-stop latched (${msg.payload.reason}).`,
        ackRequired: true,
      });
      sendAck(reqId, msg.type, 'accepted', null, null, {
        estop_latched: true,
        physical_estop_engaged: simState.physicalEstopEngaged,
        motors_disabled: true,
      });
      emitStream('system');
      emitStream('motors');
      return;
    }

    case 'control.estop_reset': {
      if (!msg.payload.confirm) {
        sendAck(reqId, msg.type, 'rejected', 'CONFIRM_REQUIRED', 'confirm must be true to reset E-stop.');
        return;
      }
      if (!simState.estopLatched) {
        sendAck(reqId, msg.type, 'rejected', 'ESTOP_NOT_ACTIVE', 'Software E-stop is not active.');
        return;
      }
      if (simState.physicalEstopEngaged) {
        sendAck(reqId, msg.type, 'rejected', 'PHYSICAL_ESTOP_ENGAGED', 'Release physical E-stop before resetting.');
        return;
      }
      if (now - simState.lastEstopResetAt < 2000) {
        sendAck(reqId, msg.type, 'rejected', 'RESET_COOLDOWN', 'Please wait before retrying E-stop reset.');
        return;
      }
      stopMotion('mode_change');
      simState.lastEstopResetAt = now;
      simState.estopLatched = false;
      simState.mode = 'standby';
      emitAlert({
        event: 'cleared',
        severity: 'info',
        category: 'safety',
        code: 'ESTOP_ACTIVE',
        message: '[SIMULATED] Software E-stop reset; rover returned to Standby (standby).',
      });
      sendAck(reqId, msg.type, 'accepted', null, null, {
        estop_latched: false,
        mode: 'standby',
      });
      emitStream('system');
      emitStream('motors');
      return;
    }
  }
}

function applyFaultChanges(next) {
  if (typeof next.lowBattery === 'boolean' && next.lowBattery !== simState.faults.lowBattery) {
    simState.faults.lowBattery = next.lowBattery;
    console.log(`[SIMULATED] Low battery fault: ${next.lowBattery ? 'ON' : 'OFF'}`);
    if (next.lowBattery) {
      emitAlert({
        event: 'raised',
        severity: 'warning',
        category: 'battery',
        code: 'LOW_BATTERY',
        message: '[SIMULATED] Battery voltage low (10.4V, 12%).',
        ackRequired: true,
      });
    } else {
      emitAlert({
        event: 'cleared',
        severity: 'info',
        category: 'battery',
        code: 'LOW_BATTERY',
        message: '[SIMULATED] Battery voltage restored to normal.',
      });
    }
    emitStream('battery');
    emitStream('system');
  }

  if (typeof next.brokenSensor === 'boolean' && next.brokenSensor !== simState.faults.brokenSensor) {
    simState.faults.brokenSensor = next.brokenSensor;
    refreshUltrasonicSample(Date.now());
    console.log(`[SIMULATED] Broken sensor fault: ${next.brokenSensor ? 'ON' : 'OFF'}`);
    if (next.brokenSensor) {
      emitAlert({
        event: 'raised',
        severity: 'critical',
        category: 'sensor',
        code: 'SENSOR_FAULT',
        message: '[SIMULATED] Front range sensor (front_center) faulted.',
        ackRequired: true,
      });
    } else {
      emitAlert({
        event: 'cleared',
        severity: 'info',
        category: 'sensor',
        code: 'SENSOR_FAULT',
        message: '[SIMULATED] Front range sensor restored.',
      });
    }
    emitStream('sensors');
    emitStream('system');
  }

  if (typeof next.lostConnection === 'boolean' && next.lostConnection !== simState.faults.lostConnection) {
    simState.faults.lostConnection = next.lostConnection;
    console.log(`[SIMULATED] Lost connection fault: ${next.lostConnection ? 'ON' : 'OFF'}`);
    if (next.lostConnection && activeSocket) {
      try {
        activeSocket.terminate();
      } catch {
        // ignore close race
      }
      activeSocket = null;
    }
  }
}

function triggerTemporaryDrop(durationMs = 5000) {
  const clamped = Math.max(1000, Math.min(30000, Number(durationMs) || 5000));
  if (simState.dropTimer) clearTimeout(simState.dropTimer);
  applyFaultChanges({ lostConnection: true });
  simState.dropTimer = setTimeout(() => {
    simState.dropTimer = null;
    applyFaultChanges({ lostConnection: false });
  }, clamped);
}

function getSimStatus() {
  const { remaining, leftDuty, rightDuty, commandedDirection, commandedSpeedPct } =
    computeMotorOutputs();
  return {
    simulated: true,
    connected: Boolean(activeSocket && activeSocket.readyState === activeSocket.OPEN),
    wsPath: WS_PATH,
    mode: simState.mode,
    estopLatched: simState.estopLatched,
    direction: commandedDirection,
    commandedSpeedPct,
    leftDutyPct: leftDuty,
    rightDutyPct: rightDuty,
    activeLeaseRemainingMs: Math.min(500, remaining),
    hasEncoders: simState.hasEncoders,
    hasMotorCurrent: simState.hasMotorCurrent,
    hasMotorTemp: simState.hasMotorTemp,
    hasAiInstalled: simState.hasAiInstalled,
    restartCount: simState.restartCount,
    motorFault: simState.motorFault,
    hasCurrentSensor: simState.hasCurrentSensor,
    hasFuelGauge: simState.hasFuelGauge,
    chargingState: simState.chargingState,
    maxSpeedPct: simMaxSpeedPct,
    stoppedSensors: { ...simState.stoppedSensors },
    gpsMode: simState.gpsMode,
    simClockMode: simState.simClockMode,
    faults: { ...simState.faults },
    uptimeMs: uptimeMs(),
  };
}

function isBrowserHttpRequest(req) {
  return Boolean(req.headers.origin || req.headers['sec-fetch-site']);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (body.length > 2048) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

// HTTP server hosting both the WebSocket endpoint and server-only simulation fault controls.
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS' || isBrowserHttpRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Direct browser calls to pretend-rover are forbidden. Use server /api/sim/* as Admin.' }));
    return;
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/sim/status')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getSimStatus()));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/sim/faults') {
    try {
      const body = await readJsonBody(req);
      if (simState.dropTimer && body.lostConnection === false) {
        clearTimeout(simState.dropTimer);
        simState.dropTimer = null;
      }
      if (typeof body.hasEncoders === 'boolean') {
        simState.hasEncoders = body.hasEncoders;
        console.log(`[SIMULATED] Encoders fitted: ${body.hasEncoders ? 'YES' : 'NO'}`);
        emitStream('motors');
      }
      if (typeof body.hasMotorCurrent === 'boolean') {
        simState.hasMotorCurrent = body.hasMotorCurrent;
        emitStream('motors');
      }
      if (typeof body.hasMotorTemp === 'boolean') {
        simState.hasMotorTemp = body.hasMotorTemp;
        emitStream('motors');
      }
      if (typeof body.hasAiInstalled === 'boolean') {
        simState.hasAiInstalled = body.hasAiInstalled;
        emitStream('ai');
      }
      if (
        typeof body.motorFault === 'string' &&
        ['none', 'overcurrent', 'overtemp', 'undervoltage', 'encoder_fault', 'stall', 'driver_fault'].includes(body.motorFault)
      ) {
        const prevFault = simState.motorFault;
        simState.motorFault = body.motorFault;
        if (prevFault !== body.motorFault) {
          if (body.motorFault !== 'none') {
            emitAlert({
              event: 'raised',
              severity: 'critical',
              category: 'motor',
              code: 'MOTOR_FAULT',
              message: `[SIMULATED] Left motor reported fault: ${body.motorFault}.`,
              ackRequired: true,
            });
          } else {
            emitAlert({
              event: 'cleared',
              severity: 'info',
              category: 'motor',
              code: 'MOTOR_FAULT',
              message: '[SIMULATED] Left motor fault cleared.',
            });
          }
        }
        emitStream('motors');
      }
      if (typeof body.hasCurrentSensor === 'boolean') {
        simState.hasCurrentSensor = body.hasCurrentSensor;
        console.log(`[SIMULATED] Current sensor fitted: ${body.hasCurrentSensor ? 'YES' : 'NO'}`);
        emitStream('battery');
      }
      if (typeof body.hasFuelGauge === 'boolean') {
        simState.hasFuelGauge = body.hasFuelGauge;
        console.log(`[SIMULATED] Fuel gauge (percentage) fitted: ${body.hasFuelGauge ? 'YES' : 'NO'}`);
        emitStream('battery');
      }
      if (
        body.chargingState === null ||
        body.chargingState === 'charging' ||
        body.chargingState === 'discharging' ||
        body.chargingState === 'full' ||
        body.chargingState === 'idle'
      ) {
        simState.chargingState = body.chargingState;
        console.log(`[SIMULATED] Charging state reported: ${String(body.chargingState)}`);
        emitStream('battery');
      }
      if (typeof body.weakSignal === 'boolean' && body.weakSignal !== simState.faults.weakSignal) {
        simState.faults.weakSignal = body.weakSignal;
        console.log(`[SIMULATED] Weak signal fault: ${body.weakSignal ? 'ON' : 'OFF'}`);
        emitStream('network');
      }
      if (typeof body.irTriggered === 'boolean' && body.irTriggered !== simState.faults.irTriggered) {
        simState.faults.irTriggered = body.irTriggered;
        refreshIrSample(Date.now());
        console.log(`[SIMULATED] IR obstacle sensor: ${body.irTriggered ? 'TRIGGERED' : 'CLEAR'}`);
        emitStream('sensors');
      }
      if (typeof body.cameraLost === 'boolean' && body.cameraLost !== simState.faults.cameraLost) {
        simState.faults.cameraLost = body.cameraLost;
        if (body.cameraLost) {
          emitAlert({
            event: 'raised',
            severity: 'warning',
            category: 'camera',
            code: 'CAMERA_OFFLINE',
            message: '[SIMULATED] Camera stream lost (CAMERA_OFFLINE).',
            ackRequired: true,
          });
        } else {
          emitAlert({
            event: 'cleared',
            severity: 'info',
            category: 'camera',
            code: 'CAMERA_OFFLINE',
            message: '[SIMULATED] Camera stream restored.',
          });
        }
        emitStream('camera');
      }
      if (typeof body.aiFailed === 'boolean' && body.aiFailed !== simState.faults.aiFailed) {
        simState.faults.aiFailed = body.aiFailed;
        if (body.aiFailed) {
          emitAlert({
            event: 'raised',
            severity: 'critical',
            category: 'ai',
            code: 'AI_FAULT',
            message: '[SIMULATED] AI runtime failure detected (AI_FAULT).',
            ackRequired: true,
          });
        } else {
          emitAlert({
            event: 'cleared',
            severity: 'info',
            category: 'ai',
            code: 'AI_FAULT',
            message: '[SIMULATED] AI runtime recovered.',
          });
        }
        emitStream('ai');
      }
      if (body.stoppedSensors && typeof body.stoppedSensors === 'object') {
        for (const k of ['ultrasonic', 'ir', 'gps', 'temperature']) {
          if (typeof body.stoppedSensors[k] === 'boolean') {
            simState.stoppedSensors[k] = body.stoppedSensors[k];
          }
        }
        console.log(`[SIMULATED] stoppedSensors: ${JSON.stringify(simState.stoppedSensors)}`);
        emitStream('sensors');
      }
      if (['ok', 'route', 'no_fix', 'unavailable'].includes(body.gpsMode)) {
        simState.gpsMode = body.gpsMode;
        if (body.gpsMode === 'route') simState.gpsRouteStep = 0;
        refreshGpsSample(Date.now());
        console.log(`[SIMULATED] gpsMode: ${simState.gpsMode}`);
        emitStream('sensors');
      }
      if (body.simClockMode === 'epoch' || body.simClockMode === 'uptime' || body.simClockMode === 'omit') {
        simState.simClockMode = body.simClockMode;
        const t = Date.now();
        refreshUltrasonicSample(t);
        refreshIrSample(t);
        refreshGpsSample(t);
        refreshTempSamples(t);
        console.log(`[SIMULATED] simClockMode: ${simState.simClockMode}`);
        emitStream('system');
        emitStream('sensors');
      }
      applyFaultChanges({
        lowBattery: typeof body.lowBattery === 'boolean' ? body.lowBattery : undefined,
        brokenSensor: typeof body.brokenSensor === 'boolean' ? body.brokenSensor : undefined,
        lostConnection: typeof body.lostConnection === 'boolean' ? body.lostConnection : undefined,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(getSimStatus()));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/sim/limits') {
    try {
      const body = await readJsonBody(req);
      const next = Number(body.maxSpeedPct);
      if (!Number.isInteger(next) || next < 10 || next > 100) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'maxSpeedPct must be an integer between 10 and 100.' }));
        return;
      }
      simMaxSpeedPct = next;
      console.log(`[SIMULATED] Configured rover speed limit updated: ${simMaxSpeedPct}%`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, maxSpeedPct: simMaxSpeedPct }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/sim/drop') {
    try {
      const body = await readJsonBody(req);
      triggerTemporaryDrop(body.durationMs ?? 5000);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(getSimStatus()));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/sim/restart') {
    const moving = simState.speedPct > 0 && simState.leaseExpiresAt > Date.now() && !simState.estopLatched;
    if (moving) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Cannot restart while rover is moving.' }));
      return;
    }
    stopMotion('mode_change');
    simState.restartCount += 1;
    startedAt = Date.now();
    // Safe restart MUST NOT clear Emergency Stop; return to Standby only when not latched.
    if (!simState.estopLatched) {
      simState.mode = 'standby';
    }
    console.log(`[SIMULATED] Safe restart completed (count: ${simState.restartCount}, estopLatched: ${simState.estopLatched}).`);
    emitStream('system');
    emitStream('motors');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        restartCount: simState.restartCount,
        mode: simState.estopLatched ? 'emergency' : simState.mode,
        estopLatched: simState.estopLatched,
      })
    );
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  if (url.pathname !== WS_PATH) {
    socket.destroy();
    return;
  }
  if (!isRoverAuthorized(req.headers.authorization)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Bearer\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  if (simState.faults.lostConnection) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  if (activeSocket && (activeSocket.readyState === activeSocket.OPEN || activeSocket.readyState === activeSocket.CONNECTING)) {
    socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  activeSocket = ws;
  outSeq = 0;
  lastInSeq = 0;
  if (hasConnectedOnce) {
    simState.reconnectCount += 1;
  }
  hasConnectedOnce = true;
  console.log('[SIMULATED] Server connected to pretend rover.');

  // Emit initial snapshot immediately upon connect so UI populates without delay.
  for (const stream of ['system', 'network', 'battery', 'motors', 'sensors', 'camera', 'ai']) {
    emitStream(stream);
  }
  emitStream('alerts');

  ws.on('message', (data) => {
    handleCommand(data);
  });

  ws.on('close', () => {
    if (activeSocket === ws) {
      activeSocket = null;
      stopMotion('link_loss');
      console.log('[SIMULATED] Server disconnected from pretend rover.');
    }
  });

  ws.on('error', (err) => {
    console.error('[SIMULATED] WebSocket error:', err.message);
  });
});

// Lease expiration monitor (checks every 50 ms for dead-man safety stop).
const leaseInterval = setInterval(() => {
  if (simState.leaseExpiresAt > 0 && Date.now() >= simState.leaseExpiresAt) {
    stopMotion('lease_expired');
    emitStream('motors');
    emitStream('system');
  }
}, 50);

// Periodic simulated telemetry on a 100 ms base tick:
// - ultrasonic: every 100 ms (tick % 1 === 0)
// - motors & encoders: every 200 ms (tick % 2 === 0)
// - IR (also immediate on change), GPS, battery, system, network (+ camera/ai sim): every 1000 ms (tick % 10 === 0)
// - temperature: every 2000 ms (tick % 20 === 0)
// - alerts and emergency stop: emitted immediately on event
let tickCount = 0;
const telemetryInterval = setInterval(() => {
  if (!activeSocket || activeSocket.readyState !== activeSocket.OPEN) return;
  if (simState.faults.lostConnection) return;

  const now = Date.now();
  tickCount += 1;

  if (tickCount % 20 === 0) {
    refreshTempSamples(now);
  }

  if (tickCount % 10 === 0) {
    refreshIrSample(now);
    refreshGpsSample(now);
    emitStream('system');
    emitStream('network');
    emitStream('battery');
    emitStream('camera');
    emitStream('ai');
  }

  if (tickCount % 2 === 0) {
    emitStream('motors');
  }

  refreshUltrasonicSample(now);
  emitStream('sensors');
}, 100);

// Optional interactive terminal shortcuts for quick fault testing.
if (process.stdin.isTTY) {
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.on('keypress', (str, key) => {
    if (key.ctrl && key.name === 'c') {
      shutdown();
      return;
    }
    switch (str) {
      case 'b':
        applyFaultChanges({ lowBattery: !simState.faults.lowBattery });
        break;
      case 's':
        applyFaultChanges({ brokenSensor: !simState.faults.brokenSensor });
        break;
      case 'l':
        applyFaultChanges({ lostConnection: !simState.faults.lostConnection });
        break;
      case 'd':
        console.log('[SIMULATED] Dropping connection for 5 seconds...');
        triggerTemporaryDrop(5000);
        break;
      case 'r':
        applyFaultChanges({ lowBattery: false, brokenSensor: false, lostConnection: false });
        break;
      case 'p':
        console.log('[SIMULATED] Status:', JSON.stringify(getSimStatus()));
        break;
      case 'q':
        shutdown();
        break;
      case 'h':
        printHelp();
        break;
    }
  });
}

function printHelp() {
  console.log(
    '[SIMULATED] Keys: [b] low battery | [s] broken sensor | [l] lost connection toggle | [d] drop 5s | [r] reset faults | [p] status | [q] quit'
  );
}

function shutdown() {
  clearInterval(leaseInterval);
  clearInterval(telemetryInterval);
  if (simState.dropTimer) clearTimeout(simState.dropTimer);
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[SIMULATED] Pretend rover listening on ws://${HOST}:${PORT}${WS_PATH}`);
  console.log(`[SIMULATED] Fault control API: http://${HOST}:${PORT}/sim/status | /sim/faults | /sim/drop`);
  printHelp();
});
