/**
 * Opt-in browser-only Demo Mode for static hosting (e.g. Vercel).
 * Active ONLY when VITE_DEMO_MODE === 'true'.
 * Never activates during local dev, npm test, or real hardware builds.
 */
export const IS_DEMO_MODE =
  typeof import.meta !== 'undefined' &&
  import.meta.env?.VITE_DEMO_MODE === 'true';

function escapeDemoCsvCell(value) {
  const s = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function filterDemoLogs(entries, searchParams) {
  const dateFrom = searchParams?.get('dateFrom') || '';
  const dateTo = searchParams?.get('dateTo') || '';
  const category = searchParams?.get('category') || '';
  const part = searchParams?.get('part') || '';
  const level = searchParams?.get('level') || '';
  const q = (searchParams?.get('q') || '').trim().toLowerCase();

  const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00.000Z`) : null;
  const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59.999Z`) : null;

  return entries.filter((row) => {
    if (fromMs !== null && Number.isFinite(fromMs) && row.epochMs < fromMs) return false;
    if (toMs !== null && Number.isFinite(toMs) && row.epochMs > toMs) return false;
    if (category && row.category !== category) return false;
    if (part && row.part !== part) return false;
    if (level && row.level !== level) return false;
    if (q) {
      const hay = `${row.description || ''} ${row.source || ''} ${row.category || ''} ${row.part || ''} ${row.level || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function formatDemoLogsCsv(entries) {
  return [
    '"timestamp_utc","category","part","source","level","description","session_id"',
    ...entries.map((r) =>
      [r.timestampUtc, r.category, r.part, r.source, r.level, r.description, r.sessionId || '']
        .map(escapeDemoCsvCell)
        .join(',')
    ),
  ].join('\r\n');
}

export function validateDemoBatteryLimits(body = {}) {
  const low = Number(body.lowVoltageV);
  const crit = Number(body.criticalVoltageV);
  if (!Number.isFinite(low) || !Number.isFinite(crit)) {
    return { ok: false, error: 'Low and critical voltages must be finite numbers.' };
  }
  if (low <= 0 || crit <= 0 || low > 100 || crit > 100) {
    return { ok: false, error: 'Voltages must be between 0 and 100 V.' };
  }
  if (crit >= low) {
    return { ok: false, error: 'Critical voltage must be strictly below low voltage.' };
  }
  return { ok: true, lowVoltageV: Number(low.toFixed(2)), criticalVoltageV: Number(crit.toFixed(2)) };
}

export function validateDemoMotorSettings(body = {}) {
  const maxSpd = Number(body.maxSpeedLimitPct);
  const cal = body.calibrationFactor === undefined ? 1.0 : Number(body.calibrationFactor);
  if (!Number.isInteger(maxSpd) || maxSpd < 10 || maxSpd > 80) {
    return { ok: false, error: 'maxSpeedLimitPct must be an integer between 10 and 80.' };
  }
  if (!Number.isFinite(cal) || cal <= 0 || cal > 5) {
    return { ok: false, error: 'calibrationFactor must be a finite number between 0 and 5.' };
  }
  return { ok: true, maxSpeedLimitPct: maxSpd, calibrationFactor: Number(cal.toFixed(3)) };
}

export function validateDemoLogRetention(body = {}) {
  const days = Number(body.retentionDays);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    return { ok: false, error: 'retentionDays must be an integer between 1 and 365.' };
  }
  return { ok: true, retentionDays: days };
}

const DEMO_USERS = {
  Admin: { id: 'demo-admin', username: 'demo_admin', role: 'Admin' },
  Operator: { id: 'demo-operator', username: 'demo_operator', role: 'Operator' },
  Viewer: { id: 'demo-viewer', username: 'demo_viewer', role: 'Viewer' },
};

const WS_ROLE_PERMISSIONS = {
  Admin: new Set(['system.ping', 'telemetry.request', 'control.estop', 'control.stop', 'control.move', 'mode.set', 'control.estop_reset']),
  Operator: new Set(['system.ping', 'telemetry.request', 'control.estop', 'control.stop', 'control.move', 'mode.set', 'control.estop_reset']),
  Viewer: new Set(['system.ping', 'telemetry.request', 'control.estop']),
};

function readCssColor(varName, fallback = 'currentColor') {
  try {
    const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    return val || fallback;
  } catch {
    return fallback;
  }
}

export function drawDemoCameraFrame(canvas, frameSeq = 1, nowMs = Date.now()) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const barH = Math.floor(h * 0.66);

  const bg = readCssColor('--color-sidebar');
  const ink = readCssColor('--color-sidebar-ink');
  const muted = readCssColor('--color-sidebar-muted');
  const staleBorder = readCssColor('--color-stale-border');
  const danger = readCssColor('--color-danger-solid');
  const accent = readCssColor('--color-accent');
  const c1 = readCssColor('--color-chart-1');
  const c2 = readCssColor('--color-chart-2');
  const c3 = readCssColor('--color-chart-3');
  const c4 = readCssColor('--color-chart-4');
  const c5 = readCssColor('--color-chart-5');
  const border = readCssColor('--color-border');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const bars = [border, staleBorder, c2, c1, c5, danger, c3];
  const bw = w / bars.length;
  bars.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.floor(i * bw), 0, Math.ceil(bw) + 1, barH);
  });

  // Animated target square + scan bar
  const t = nowMs / 1000;
  const tx = Math.round(w * 0.5 + Math.sin(t * 1.4) * (w * 0.34));
  const ty = Math.round(barH * 0.52 + Math.cos(t * 1.9) * (barH * 0.22));
  ctx.fillStyle = bg;
  ctx.fillRect(tx - 12, ty - 10, 24, 20);
  ctx.fillStyle = danger;
  ctx.fillRect(tx - 9, ty - 7, 18, 14);

  const scanY = barH;
  const scanX = Math.round(((frameSeq * 9) % (w - 28)));
  ctx.fillStyle = readCssColor('--color-sidebar-hover');
  ctx.fillRect(0, scanY, w, 12);
  ctx.fillStyle = staleBorder;
  ctx.fillRect(scanX, scanY, 28, 12);

  // In-frame SIMULATED banner
  ctx.fillStyle = c4;
  ctx.fillRect(10, 10, 118, 22);
  ctx.fillStyle = readCssColor('--color-on-solid');
  ctx.font = 'bold 14px monospace';
  ctx.fillText('SIMULATED', 20, 26);

  // Clock and frame info
  const iso = new Date(nowMs).toISOString();
  ctx.fillStyle = ink;
  ctx.font = 'bold 20px monospace';
  ctx.fillText(iso.slice(11, 23) + 'Z', 16, barH + 40);
  ctx.fillStyle = muted;
  ctx.font = '12px monospace';
  ctx.fillText(`${iso.slice(0, 10)}   FRAME #${frameSeq}`, 16, barH + 60);
  ctx.fillStyle = accent;
  ctx.fillText('SENTRIX 2 VERCEL DEMO FEED', 16, barH + 76);
}

let installed = false;

export function installDemoRuntime() {
  if (!IS_DEMO_MODE || installed || typeof window === 'undefined') return;
  installed = true;

  const startedAt = Date.now();
  const origFetch = window.fetch.bind(window);
  const origWebSocket = window.WebSocket;
  const sockets = new Set();

  let currentUser = null;
  let activeTabOwner = null; // tabId
  let outSeq = 0;
  let alertSeq = 1;
  let logSeq = 1;
  let modeHistSeq = 1;
  let camFrameSeq = 1;

  const state = {
    mode: 'standby',
    estopLatched: false,
    estopStatus: 'idle',
    estopTriggeredAt: null,
    direction: 'none',
    speedPct: 0,
    leaseExpiresAt: 0,
    brakeActive: true,
    leftTicks: 0,
    rightTicks: 0,
    leftDistM: 0,
    rightDistM: 0,
    restartCount: 0,
    hasEncoders: true,
    hasMotorCurrent: true,
    hasMotorTemp: true,
    hasAiInstalled: true,
    hasCurrentSensor: true,
    hasFuelGauge: true,
    chargingState: null,
    motorFault: 'none',
    faults: {
      lowBattery: false,
      brokenSensor: false,
      lostConnection: false,
      weakSignal: false,
      irTriggered: false,
      cameraLost: false,
      aiFailed: false,
    },
    stoppedSensors: { ultrasonic: false, ir: false, gps: false, temperature: false },
    simClockMode: 'epoch',
    settings: {
      battery: { lowVoltageV: 11.1, criticalVoltageV: 10.5, updatedAt: null, updatedBy: null, note: 'Demo browser limits.' },
      motors: { maxSpeedLimitPct: 80, calibrationFactor: 1.0, updatedAt: null, updatedBy: null, note: 'Demo browser limits.' },
      logs: { retentionDays: 30, updatedAt: null, updatedBy: null, note: 'Demo browser setting.' },
      camera: { cameraUrl: '', viewerAllowed: false, updatedAt: null, updatedBy: null },
      ai: { confidenceThreshold: 0.5, alertsEnabled: true, updatedAt: null, updatedBy: null },
    },
    users: Object.values(DEMO_USERS).map((u) => ({ ...u, createdAt: startedAt, passwordChangedAt: null })),
    alerts: [],
    modeHistory: [
      {
        id: `demo-mh-${modeHistSeq++}`,
        epochMs: startedAt,
        username: 'system',
        role: 'Admin',
        fromMode: 'standby',
        toMode: 'standby',
        status: 'accepted',
        errorCode: null,
        reason: 'Vercel Demo Mode started in Standby.',
        source: 'demo',
      },
    ],
    logs: [
      {
        id: logSeq++,
        timestampUtc: new Date(startedAt).toISOString(),
        epochMs: startedAt,
        category: 'lifecycle',
        part: 'server',
        source: 'server',
        level: 'info',
        description: 'Vercel Demo Mode started (simulated in browser, no backend server).',
        sessionId: 'demo-session-1',
      },
    ],
    audit: [],
  };

  const cache = {
    ultraDist: 1.85,
    ultraAt: startedAt,
    irDist: 1,
    irAt: startedAt,
    gps: { fix_type: '3d', lat_deg: 28.6139, lon_deg: 77.209, alt_m: 216.0, speed_mps: 0, heading_deg: 142.0, hdop: 1.2, satellites: 8, fix_age_ms: 220 },
    gpsAt: startedAt,
    envTemp: 26.4,
    sysTemp: 36.5,
    batTemp: 28.5,
    tempAt: startedAt,
  };

  const jsonRes = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  function pushLog({ category = 'operator', part = 'server', source = 'server', level = 'info', description = '' }) {
    const now = Date.now();
    state.logs.unshift({
      id: logSeq++,
      timestampUtc: new Date(now).toISOString(),
      epochMs: now,
      category,
      part,
      source,
      level,
      description,
      sessionId: 'demo-session-1',
    });
    if (state.logs.length > 200) state.logs.length = 200;
  }

  function pushAudit(event, action, reason = null) {
    state.audit.unshift({
      epochMs: Date.now(),
      event,
      username: currentUser?.username || null,
      role: currentUser?.role || null,
      channel: 'demo',
      action,
      reason,
    });
    if (state.audit.length > 100) state.audit.length = 100;
  }

  function broadcast(type, payload, source = 'rover', requestId = undefined) {
    for (const ws of sockets) {
      ws._deliver(type, payload, source, requestId);
    }
  }

  function raiseAlert({ code, severity, category, title, message, ackRequired = true }) {
    const existing = state.alerts.find((a) => a.code === code && a.status !== 'resolved');
    const now = Date.now();
    const id = existing?.id || `alrt-demo-${String(alertSeq++).padStart(4, '0')}`;
    if (existing) {
      existing.description = message;
      existing.updatedAt = now;
    } else {
      state.alerts.unshift({
        id,
        title: title || code,
        level: severity,
        category,
        code,
        description: message,
        source: 'rover',
        raisedAt: now,
        acknowledgedBy: null,
        acknowledgedAt: null,
        resolvedBy: null,
        resolvedAt: null,
        status: 'active',
        ackRequired,
        updatedAt: now,
      });
    }
    broadcast('telemetry.alerts', {
      alert_id: id,
      event: existing ? 'updated' : 'raised',
      severity,
      category,
      code,
      message,
      source_subsystem: 'esp32',
      active: true,
      ack_required: ackRequired,
      raised_at: existing?.raisedAt || now,
      cleared_at: null,
      error_code: code,
    }, 'rover');
  }

  function clearAlert(code, message) {
    const existing = state.alerts.find((a) => a.code === code && a.status !== 'resolved');
    if (!existing) return;
    const now = Date.now();
    existing.status = 'resolved';
    existing.resolvedBy = 'rover';
    existing.resolvedAt = now;
    existing.description = message;
    existing.updatedAt = now;
    broadcast('telemetry.alerts', {
      alert_id: existing.id,
      event: 'cleared',
      severity: 'info',
      category: existing.category,
      code,
      message,
      source_subsystem: 'esp32',
      active: false,
      ack_required: false,
      raised_at: existing.raisedAt,
      cleared_at: now,
      error_code: null,
    }, 'rover');
  }

  function computeMotors(now = Date.now()) {
    const rem = Math.max(0, state.leaseExpiresAt - now);
    const moving = state.speedPct > 0 && rem > 0 && !state.estopLatched;
    const ls = state.direction === 'backward' || state.direction === 'pivot_left' ? -1 : 1;
    const rs = state.direction === 'backward' || state.direction === 'pivot_right' ? -1 : 1;
    const leftDuty = moving ? Math.round(state.speedPct * ls * (state.direction === 'left' ? 0.5 : 1)) : 0;
    const rightDuty = moving ? Math.round(state.speedPct * rs * (state.direction === 'right' ? 0.5 : 1)) : 0;
    return { moving, rem, leftDuty, rightDuty, dir: moving ? state.direction : 'none', spd: moving ? state.speedPct : 0 };
  }

  function payloads() {
    const now = Date.now();
    const { moving, rem, leftDuty, rightDuty, dir, spd } = computeMotors(now);
    if (moving) {
      state.leftTicks += Math.round(leftDuty * 0.8);
      state.rightTicks += Math.round(rightDuty * 0.8);
      state.leftDistM = Number((state.leftDistM + Math.abs(leftDuty) * 0.002).toFixed(3));
      state.rightDistM = Number((state.rightDistM + Math.abs(rightDuty) * 0.002).toFixed(3));
    }
    const isLow = state.faults.lowBattery;
    const volt = isLow ? Number((10.4 + Math.sin(now / 4000) * 0.08).toFixed(2)) : Number((12.6 + Math.sin(now / 5000) * 0.05).toFixed(2));
    const curr = state.hasCurrentSensor ? (state.chargingState === 'charging' ? -1.5 : state.speedPct > 0 ? Number((2.2 + state.speedPct * 0.03).toFixed(2)) : 0.85) : null;
    const pwr = state.hasCurrentSensor && curr !== null ? Number((volt * curr).toFixed(2)) : null;

    return {
      system: {
        state: state.faults.brokenSensor || state.estopLatched ? 'fault' : isLow ? 'degraded' : 'ready',
        mode: state.mode,
        estop_latched: state.estopLatched,
        physical_estop_engaged: false,
        active_lease_remaining_ms: Math.min(500, rem),
        uptime_ms: now - startedAt,
        restart_count: state.restartCount,
        cpu_pct: Number((18 + Math.sin(now / 3000) * 6).toFixed(1)),
        memory_free_bytes: 184320,
        temperature_c: cache.sysTemp,
        fw_version: '0.1.0-demo',
        last_reset_reason: 'power_on',
        clock_synced: true,
        error_code: state.estopLatched ? 'ESTOP_ACTIVE' : state.faults.brokenSensor ? 'SENSOR_FAULT' : isLow ? 'LOW_BATTERY' : null,
      },
      network: {
        link_state: state.faults.lostConnection ? 'disconnected' : state.faults.weakSignal ? 'degraded' : 'connected',
        transport: 'wifi',
        network_label: 'vercel-demo-link',
        wifi_mode: 'unknown',
        ip_address: null,
        rssi_dbm: state.faults.weakSignal ? -84 : Math.round(-58 + Math.sin(now / 4000) * 3),
        rtt_ms: state.faults.weakSignal ? 98 : Number((12 + Math.abs(Math.sin(now / 2500)) * 5).toFixed(1)),
        packet_loss_pct: state.faults.weakSignal ? 8.5 : 0,
        rx_rate_bps: 12400,
        tx_rate_bps: 26800,
        last_cmd_age_ms: 95,
        reconnect_count: 0,
        error_code: state.faults.weakSignal ? 'COMM_DEGRADED' : null,
      },
      battery: {
        status: state.chargingState === 'charging' ? 'charging' : isLow ? 'low' : 'ok',
        voltage_v: volt,
        current_a: curr,
        power_w: pwr,
        soc_pct: state.hasFuelGauge ? (isLow ? 12 : 78) : null,
        temp_c: cache.batTemp,
        cell_count: null,
        low_voltage_warning: isLow,
        critical_voltage_cutoff: false,
        charging_state: state.chargingState,
        error_code: isLow ? 'LOW_BATTERY' : null,
      },
      motors: {
        enabled: !state.estopLatched,
        estop_cut: state.estopLatched,
        commanded_direction: dir,
        commanded_speed_pct: spd,
        brake_active: !moving || state.brakeActive,
        channels: [
          {
            id: 'left',
            duty_pct: leftDuty,
            rpm: state.hasEncoders ? (moving ? Number((leftDuty * 2.8).toFixed(1)) : 0) : null,
            encoder_ticks: state.hasEncoders ? state.leftTicks : null,
            distance_m: state.hasEncoders ? state.leftDistM : null,
            current_a: state.hasMotorCurrent ? (moving ? Number((Math.abs(leftDuty) * 0.025).toFixed(2)) : 0.05) : null,
            temp_c: state.hasMotorTemp ? 32.1 : null,
            fault: state.motorFault,
          },
          {
            id: 'right',
            duty_pct: rightDuty,
            rpm: state.hasEncoders ? (moving ? Number((rightDuty * 2.8).toFixed(1)) : 0) : null,
            encoder_ticks: state.hasEncoders ? state.rightTicks : null,
            distance_m: state.hasEncoders ? state.rightDistM : null,
            current_a: state.hasMotorCurrent ? (moving ? Number((Math.abs(rightDuty) * 0.025).toFixed(2)) : 0.05) : null,
            temp_c: state.hasMotorTemp ? 31.9 : null,
            fault: 'none',
          },
        ],
        error_code: state.estopLatched ? 'ESTOP_ACTIVE' : state.motorFault !== 'none' ? 'MOTOR_FAULT' : null,
      },
      sensors: {
        status: state.faults.brokenSensor ? 'fault' : 'ok',
        range_sensors: [
          { id: 'front_center', type: 'ultrasonic', distance_m: state.faults.brokenSensor ? null : cache.ultraDist, min_range_m: 0.05, max_range_m: 4.0, valid: !state.faults.brokenSensor, status: state.faults.brokenSensor ? 'fault' : 'ok' },
          { id: 'front_ir_edge', type: 'ir', distance_m: cache.irDist, min_range_m: 0, max_range_m: 1, valid: true, status: 'ok' },
        ],
        imu: { roll_deg: Number((Math.sin(now / 3000) * 0.4).toFixed(2)), pitch_deg: Number((Math.cos(now / 3500) * 0.3).toFixed(2)), yaw_deg: 142.0, accel_mps2: { x: 0.04, y: -0.02, z: 9.81 }, gyro_dps: { x: 0, y: 0, z: 0 }, calibrated: true },
        gps: cache.gps,
        environment: { temp_c: cache.envTemp, humidity_pct: 47.0 },
        updated_at_ms: { ultrasonic: cache.ultraAt, ir: cache.irAt, gps: cache.gpsAt, temperature: cache.tempAt },
        error_code: state.faults.brokenSensor ? 'SENSOR_FAULT' : null,
      },
      camera: {
        status: state.faults.cameraLost ? 'offline' : 'streaming',
        stream_active: !state.faults.cameraLost,
        stream_protocol: 'mjpeg',
        width_px: state.faults.cameraLost ? null : 320,
        height_px: state.faults.cameraLost ? null : 240,
        fps: state.faults.cameraLost ? null : 8,
        bitrate_kbps: null,
        frame_drop_pct: null,
        exposure_mode: 'auto',
        night_mode: null,
        last_frame_age_ms: state.faults.cameraLost ? null : 120,
        stream_ref: 'demo-canvas-cam',
        error_code: state.faults.cameraLost ? 'CAMERA_OFFLINE' : null,
      },
      ai: !state.hasAiInstalled
        ? { status: 'unavailable', model_name: null, model_version: null, inference_fps: null, latency_ms: null, cpu_pct: null, gpu_pct: null, npu_pct: null, memory_used_pct: null, temp_c: null, detections_count: 0, detections: [], error_code: 'HARDWARE_UNAVAILABLE' }
        : state.faults.aiFailed
          ? { status: 'fault', model_name: 'demo-detector', model_version: '0.1.0-demo', inference_fps: 0, latency_ms: null, cpu_pct: 99, gpu_pct: null, npu_pct: 0, memory_used_pct: 88, temp_c: 68.5, detections_count: 0, detections: [], error_code: 'AI_FAULT' }
          : { status: 'active', model_name: 'demo-detector', model_version: '0.1.0-demo', inference_fps: 12.0, latency_ms: 54.0, cpu_pct: 32.0, gpu_pct: null, npu_pct: 48.0, memory_used_pct: 44.5, temp_c: 49.0, detections_count: 1, detections: [{ label: 'simulated_cone', confidence: 0.88, bbox_norm: [0.42, 0.35, 0.12, 0.32], distance_m: state.faults.brokenSensor ? null : 2.1 }], error_code: null },
    };
  }

  // Exact configured cadences: ultrasonic 100 ms | motors 200 ms | IR/GPS/bat/sys/net 1 s | temp 2 s
  let tick = 0;
  setInterval(() => {
    const now = Date.now();
    tick += 1;
    if (state.leaseExpiresAt > 0 && now >= state.leaseExpiresAt) {
      state.direction = 'none';
      state.speedPct = 0;
      state.leaseExpiresAt = 0;
      state.brakeActive = true;
    }
    if (sockets.size === 0 || state.faults.lostConnection) return;
    if (tick % 20 === 0 && !state.stoppedSensors.temperature) {
      cache.envTemp = Number((26.4 + Math.sin(now / 6000) * 0.8).toFixed(1));
      cache.sysTemp = Number((36.5 + Math.cos(now / 5000) * 1.2).toFixed(1));
      cache.batTemp = Number((28.5 + (state.faults.lowBattery ? 3.5 : 0)).toFixed(1));
      cache.tempAt = now;
    }
    const p = payloads();
    if (tick % 10 === 0) {
      if (!state.stoppedSensors.ir) { cache.irDist = state.faults.irTriggered ? 0 : 1; cache.irAt = now; }
      if (!state.stoppedSensors.gps) { cache.gps = { ...cache.gps, speed_mps: state.speedPct > 0 ? Number((state.speedPct * 0.01).toFixed(2)) : 0 }; cache.gpsAt = now; }
      broadcast('telemetry.system', p.system);
      broadcast('telemetry.network', p.network);
      broadcast('telemetry.battery', p.battery);
      broadcast('telemetry.camera', p.camera);
      broadcast('telemetry.ai', p.ai);
    }
    if (tick % 2 === 0) {
      broadcast('telemetry.motors', p.motors);
    }
    if (!state.stoppedSensors.ultrasonic) {
      cache.ultraDist = state.faults.brokenSensor ? null : Number((1.85 + Math.sin(now / 2500) * 0.25).toFixed(2));
      cache.ultraAt = now;
    }
    camFrameSeq += 1;
    broadcast('telemetry.sensors', payloads().sensors);
  }, 100);

  function getSimStatus() {
    const { rem, leftDuty, rightDuty, dir, spd } = computeMotors();
    return {
      simulated: true,
      connected: !state.faults.lostConnection,
      mode: state.mode,
      estopLatched: state.estopLatched,
      direction: dir,
      commandedSpeedPct: spd,
      leftDutyPct: leftDuty,
      rightDutyPct: rightDuty,
      activeLeaseRemainingMs: Math.min(500, rem),
      hasEncoders: state.hasEncoders,
      hasMotorCurrent: state.hasMotorCurrent,
      hasMotorTemp: state.hasMotorTemp,
      hasAiInstalled: state.hasAiInstalled,
      restartCount: state.restartCount,
      motorFault: state.motorFault,
      hasCurrentSensor: state.hasCurrentSensor,
      hasFuelGauge: state.hasFuelGauge,
      chargingState: state.chargingState,
      maxSpeedPct: state.settings.motors.maxSpeedLimitPct,
      stoppedSensors: { ...state.stoppedSensors },
      simClockMode: state.simClockMode,
      faults: { ...state.faults },
      uptimeMs: Date.now() - startedAt,
    };
  }

  function applySimFaults(body = {}) {
    if (typeof body.hasEncoders === 'boolean') state.hasEncoders = body.hasEncoders;
    if (typeof body.hasMotorCurrent === 'boolean') state.hasMotorCurrent = body.hasMotorCurrent;
    if (typeof body.hasMotorTemp === 'boolean') state.hasMotorTemp = body.hasMotorTemp;
    if (typeof body.hasAiInstalled === 'boolean') state.hasAiInstalled = body.hasAiInstalled;
    if (typeof body.hasCurrentSensor === 'boolean') state.hasCurrentSensor = body.hasCurrentSensor;
    if (typeof body.hasFuelGauge === 'boolean') state.hasFuelGauge = body.hasFuelGauge;
    if (body.chargingState === null || ['charging', 'discharging', 'full', 'idle'].includes(body.chargingState)) {
      state.chargingState = body.chargingState;
    }
    if (typeof body.motorFault === 'string') {
      state.motorFault = body.motorFault;
      if (body.motorFault !== 'none') {
        raiseAlert({ code: 'MOTOR_FAULT', severity: 'critical', category: 'motor', title: 'Motor Fault', message: `[SIMULATED] Left motor fault: ${body.motorFault}.` });
      } else {
        clearAlert('MOTOR_FAULT', '[SIMULATED] Left motor fault cleared.');
      }
    }
    if (typeof body.weakSignal === 'boolean') state.faults.weakSignal = body.weakSignal;
    if (typeof body.irTriggered === 'boolean') {
      state.faults.irTriggered = body.irTriggered;
      cache.irDist = body.irTriggered ? 0 : 1;
      cache.irAt = Date.now();
      broadcast('telemetry.sensors', payloads().sensors);
    }
    if (typeof body.lowBattery === 'boolean') {
      state.faults.lowBattery = body.lowBattery;
      if (body.lowBattery) raiseAlert({ code: 'LOW_BATTERY', severity: 'warning', category: 'battery', title: 'Low Battery', message: '[SIMULATED] Battery voltage low (10.4V).' });
      else clearAlert('LOW_BATTERY', '[SIMULATED] Battery restored.');
    }
    if (typeof body.brokenSensor === 'boolean') {
      state.faults.brokenSensor = body.brokenSensor;
      if (body.brokenSensor) raiseAlert({ code: 'SENSOR_FAULT', severity: 'critical', category: 'sensor', title: 'Sensor Fault', message: '[SIMULATED] Ultrasonic sensor faulted.' });
      else clearAlert('SENSOR_FAULT', '[SIMULATED] Ultrasonic sensor restored.');
    }
    if (typeof body.cameraLost === 'boolean') {
      state.faults.cameraLost = body.cameraLost;
      if (body.cameraLost) raiseAlert({ code: 'CAMERA_OFFLINE', severity: 'warning', category: 'camera', title: 'Camera Offline', message: '[SIMULATED] Camera stream lost (CAMERA_OFFLINE).' });
      else clearAlert('CAMERA_OFFLINE', '[SIMULATED] Camera stream restored.');
    }
    if (typeof body.aiFailed === 'boolean') {
      state.faults.aiFailed = body.aiFailed;
      if (body.aiFailed) raiseAlert({ code: 'AI_FAULT', severity: 'critical', category: 'ai', title: 'AI Fault', message: '[SIMULATED] AI runtime failure detected (AI_FAULT).' });
      else clearAlert('AI_FAULT', '[SIMULATED] AI runtime recovered.');
    }
    if (typeof body.lostConnection === 'boolean') {
      const wasLost = state.faults.lostConnection;
      state.faults.lostConnection = body.lostConnection;
      if (body.lostConnection && !wasLost) {
        state.direction = 'none';
        state.speedPct = 0;
        state.leaseExpiresAt = 0;
        broadcast('telemetry.network', { link_state: 'disconnected', error_code: 'COMM_LOSS' }, 'server');
        for (const ws of [...sockets]) {
          ws._dropForLinkLoss();
        }
      }
    }
    const p = payloads();
    broadcast('telemetry.system', p.system);
    broadcast('telemetry.battery', p.battery);
    broadcast('telemetry.motors', p.motors);
    broadcast('telemetry.sensors', p.sensors);
    broadcast('telemetry.network', p.network);
    broadcast('telemetry.camera', p.camera);
    broadcast('telemetry.ai', p.ai);
  }

  class DemoWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(url) {
      this.url = String(url);
      this.readyState = DemoWebSocket.CONNECTING;
      this.listeners = new Map();
      const parsed = new URL(this.url, window.location.href);
      this.tabId = parsed.searchParams.get('tabId') || 'demo-tab';
      sockets.add(this);
      setTimeout(() => {
        if (this.readyState !== DemoWebSocket.CONNECTING) return;
        if (state.faults.lostConnection) {
          this.readyState = DemoWebSocket.CLOSED;
          sockets.delete(this);
          this._emit('close', { code: 1011, reason: 'Simulated rover link lost' });
          return;
        }
        this.readyState = DemoWebSocket.OPEN;
        this._emit('open', {});
        this._deliver('telemetry.network', { link_state: 'connected', error_code: null }, 'server');
        const p = payloads();
        for (const k of ['system', 'network', 'battery', 'motors', 'sensors', 'camera', 'ai']) {
          this._deliver(`telemetry.${k}`, p[k], 'rover');
        }
      }, 40);
    }

    _dropForLinkLoss() {
      if (this.readyState === DemoWebSocket.CLOSED) return;
      this.readyState = DemoWebSocket.CLOSED;
      sockets.delete(this);
      this._emit('close', { code: 1011, reason: 'Simulated rover link lost' });
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    _emit(type, ev) {
      for (const fn of this.listeners.get(type) || []) fn(ev);
    }

    _deliver(type, payload, source = 'rover', requestId = undefined) {
      if (this.readyState !== DemoWebSocket.OPEN) return;
      outSeq += 1;
      const msg = {
        version: '1.0',
        type,
        seq: outSeq,
        timestamp: Date.now(),
        source,
        target: 'web_app',
        ...(requestId ? { request_id: requestId } : {}),
        payload,
      };
      this._emit('message', { data: JSON.stringify(msg) });
    }

    send(raw) {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      const reqId = msg.request_id;
      const role = currentUser?.role || 'Viewer';
      const ack = (status, errorCode = null, errorMessage = null, result = null, source = 'rover') => {
        setTimeout(() => {
          this._deliver('command.ack', {
            command_type: msg.type,
            status,
            error_code: errorCode,
            error_message: errorMessage,
            result,
          }, source, reqId);
        }, 8);
      };

      if (!WS_ROLE_PERMISSIONS[role]?.has(msg.type)) {
        return ack('rejected', 'UNAUTHORIZED', `Role "${role}" cannot run ${msg.type} in Demo Mode.`, null, 'server');
      }

      const now = Date.now();
      if (msg.type === 'system.ping') {
        return ack('accepted', null, null, { echo_nonce: msg.payload?.nonce, responder_timestamp: now, responder_uptime_ms: now - startedAt }, msg.target === 'server' ? 'server' : 'rover');
      }
      if (msg.type === 'telemetry.request') {
        const p = payloads();
        ack('accepted', null, null, { streams: msg.payload?.streams || [] }, 'rover');
        const list = msg.payload?.streams?.[0] === 'all' ? Object.keys(p) : (msg.payload?.streams || []);
        for (const s of list) if (p[s]) this._deliver(`telemetry.${s}`, p[s], 'rover', reqId);
        return;
      }
      if (msg.type === 'control.estop') {
        state.estopLatched = true;
        state.estopStatus = 'stopped';
        state.estopTriggeredAt = now;
        state.direction = 'none';
        state.speedPct = 0;
        state.leaseExpiresAt = 0;
        pushLog({ category: 'emergency', part: 'motors', source: role, level: 'critical', description: 'Emergency stop triggered (Demo Mode).' });
        raiseAlert({ code: 'ESTOP_ACTIVE', severity: 'critical', category: 'safety', title: 'Emergency Stop Active', message: 'Stopped — Demo Emergency latched.' });
        broadcast('telemetry.system', payloads().system);
        broadcast('telemetry.motors', payloads().motors);
        return ack('accepted', null, null, { estop_latched: true, physical_estop_engaged: false, motors_disabled: true });
      }
      if (msg.type === 'control.estop_reset') {
        if (!msg.payload?.confirm) return ack('rejected', 'CONFIRM_REQUIRED', 'Confirmation required.', null, 'server');
        state.estopLatched = false;
        state.estopStatus = 'idle';
        state.mode = 'standby';
        pushLog({ category: 'emergency', part: 'motors', source: role, level: 'info', description: 'Emergency reset; returned to Standby (Demo Mode).' });
        clearAlert('ESTOP_ACTIVE', 'Emergency reset; mode is Standby.');
        broadcast('telemetry.system', payloads().system);
        broadcast('telemetry.motors', payloads().motors);
        return ack('accepted', null, null, { estop_latched: false, mode: 'standby' });
      }
      if (msg.type === 'mode.set') {
        const next = msg.payload?.mode;
        if (state.estopLatched) return ack('rejected', 'ESTOP_ACTIVE', 'Reset Emergency first.');
        if (next === 'autonomous') return ack('rejected', 'MODE_TRANSITION_DENIED', 'Autonomous mode is a future feature and is turned off.');
        const prev = state.mode;
        state.mode = next;
        state.direction = 'none';
        state.speedPct = 0;
        state.leaseExpiresAt = 0;
        state.modeHistory.unshift({ id: `demo-mh-${modeHistSeq++}`, epochMs: now, username: currentUser?.username, role, fromMode: prev, toMode: next, status: 'accepted', errorCode: null, reason: `Switched to ${next} (Demo Mode).`, source: 'demo' });
        pushLog({ category: 'mode', part: 'esp32', source: role, level: 'info', description: `Mode changed: ${prev} -> ${next}.` });
        broadcast('telemetry.system', payloads().system);
        broadcast('telemetry.motors', payloads().motors);
        return ack('accepted', null, null, { previous_mode: prev, active_mode: next });
      }
      if (msg.type === 'control.move') {
        if (activeTabOwner !== this.tabId) return ack('rejected', 'NOT_CONTROLLER', 'Take control first.', null, 'server');
        if (state.estopLatched) return ack('rejected', 'ESTOP_ACTIVE', 'Locked in Emergency.');
        if (state.mode !== 'manual' && state.mode !== 'assisted') return ack('rejected', 'INVALID_MODE', `Switch to Manual or Assisted mode (current: ${state.mode}).`);
        const cap = state.settings.motors.maxSpeedLimitPct;
        if (msg.payload.speed_pct > cap) return ack('rejected', 'INVALID_RANGE', `Speed ${msg.payload.speed_pct}% exceeds saved limit of ${cap}%.`);
        state.direction = msg.payload.direction;
        state.speedPct = msg.payload.speed_pct;
        state.leaseExpiresAt = now + msg.payload.lease_ms;
        state.brakeActive = msg.payload.speed_pct === 0;
        broadcast('telemetry.motors', payloads().motors);
        return ack('accepted', null, null, { applied_direction: state.direction, applied_speed_pct: state.speedPct, lease_expires_at: state.leaseExpiresAt });
      }
      if (msg.type === 'control.stop') {
        state.direction = 'none';
        state.speedPct = 0;
        state.leaseExpiresAt = 0;
        state.brakeActive = true;
        broadcast('telemetry.motors', payloads().motors);
        return ack('accepted', null, null, { stopped: true, brake_mode: 'active_brake', lease_cancelled: true });
      }
      return ack('rejected', 'INVALID_PAYLOAD', 'Unknown demo command.', null, 'server');
    }

    close(code = 1000, reason = '') {
      if (this.readyState === DemoWebSocket.CLOSED) return;
      this.readyState = DemoWebSocket.CLOSED;
      sockets.delete(this);
      if (activeTabOwner === this.tabId) {
        activeTabOwner = null;
        state.direction = 'none';
        state.speedPct = 0;
        state.leaseExpiresAt = 0;
      }
      this._emit('close', { code, reason });
    }
  }

  window.WebSocket = function (url, protocols) {
    if (String(url).includes('/ws/client')) return new DemoWebSocket(url);
    return new origWebSocket(url, protocols);
  };
  Object.assign(window.WebSocket, origWebSocket);

  window.fetch = async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || '';
    const parsed = new URL(rawUrl, window.location.href);
    const method = (init.method || 'GET').toUpperCase();
    const p = parsed.pathname;
    const isSim = parsed.hostname === '127.0.0.1' && parsed.port === '4001';
    const isApi = parsed.origin === window.location.origin && p.startsWith('/api/');
    if (!isApi && !isSim) return origFetch(input, init);

    const readBody = () => {
      if (!init.body) return {};
      try { return JSON.parse(String(init.body)); } catch { return {}; }
    };

    if (isSim) {
      return jsonRes({ error: 'Direct browser calls to /sim/* are forbidden. Use /api/sim/* as Admin.' }, 403);
    }

    // Auth endpoints
    if (p === '/api/auth/status') return jsonRes({ initialized: true, demoMode: true });
    if (p === '/api/auth/login' && method === 'POST') {
      const b = readBody();
      const roleKey = DEMO_USERS[b.role] ? b.role : (String(b.username || '').toLowerCase().includes('viewer') ? 'Viewer' : String(b.username || '').toLowerCase().includes('operator') ? 'Operator' : 'Admin');
      currentUser = DEMO_USERS[roleKey];
      pushLog({ category: 'operator', part: 'server', source: 'demo', level: 'info', description: `Entered Vercel Demo Mode as ${currentUser.role}.` });
      pushAudit('demo_login', p, currentUser.role);
      return jsonRes({ user: currentUser });
    }
    if (p === '/api/auth/logout' && method === 'POST') {
      currentUser = null;
      activeTabOwner = null;
      return jsonRes({ ok: true });
    }
    if (p === '/api/auth/me') {
      return currentUser ? jsonRes({ user: currentUser }) : jsonRes({ error: 'Demo session required.' }, 401);
    }
    if (!currentUser) return jsonRes({ error: 'Select a Demo role to continue.' }, 401);

    const role = currentUser.role;
    const isAdmin = role === 'Admin';
    const isAuth = isAdmin || role === 'Operator';
    const headers = init.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : (init.headers || {});
    const tabId = headers['X-Sentrix-Tab-Id'] || headers['x-sentrix-tab-id'] || 'demo-tab';

    if (p === '/api/auth/change-password') return jsonRes({ error: 'Password changes are disabled in Vercel Demo Mode.' }, 400);
    if (p === '/api/users' && method === 'POST') {
      if (!isAdmin) return jsonRes({ error: 'Admin only.' }, 403);
      const b = readBody();
      const uname = typeof b.username === 'string' ? b.username.trim() : '';
      const urole = b.role;
      if (!/^[A-Za-z0-9._-]{3,32}$/.test(uname)) {
        return jsonRes({ error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' }, 400);
      }
      if (!['Admin', 'Operator', 'Viewer'].includes(urole)) {
        return jsonRes({ error: 'Role must be Admin, Operator, or Viewer.' }, 400);
      }
      if (state.users.some((u) => u.username.toLowerCase() === uname.toLowerCase())) {
        return jsonRes({ error: `Username "${uname}" already exists.` }, 409);
      }
      // Demo mode never stores passwords.
      const created = {
        id: `demo-u-${state.users.length + 1}`,
        username: uname,
        role: urole,
        createdAt: Date.now(),
        passwordChangedAt: null,
      };
      state.users.push(created);
      pushLog({ category: 'operator', part: 'server', source: 'demo', level: 'info', description: `Demo user created: ${uname} (${urole}, no password stored).` });
      return jsonRes({ user: created }, 201);
    }
    if (p === '/api/users') return isAdmin ? jsonRes({ users: state.users }) : jsonRes({ error: 'Admin only.' }, 403);
    if (p === '/api/audit') return isAdmin ? jsonRes({ entries: state.audit }) : jsonRes({ error: 'Admin only.' }, 403);

    if (p === '/api/control/status') {
      return jsonRes({
        owner: activeTabOwner ? { username: currentUser.username, role, acquiredAt: startedAt } : null,
        isOwner: activeTabOwner === tabId,
        sameUserOtherTab: false,
        movementLocked: Boolean(activeTabOwner && activeTabOwner !== tabId),
        maxSpeedPct: state.settings.motors.maxSpeedLimitPct,
        hardwareMaxSpeedPct: 80,
      });
    }
    if (p === '/api/control/take' && method === 'POST') {
      if (!isAuth) return jsonRes({ error: 'Viewer cannot take control.' }, 403);
      if (activeTabOwner && activeTabOwner !== tabId) {
        return jsonRes({ error: 'Rover is already controlled by another tab.' }, 409);
      }
      activeTabOwner = tabId;
      return jsonRes({ owner: { username: currentUser.username, role, acquiredAt: Date.now() }, isOwner: true, sameUserOtherTab: false, movementLocked: false, maxSpeedPct: state.settings.motors.maxSpeedLimitPct, hardwareMaxSpeedPct: 80 });
    }
    if (p === '/api/control/release' && method === 'POST') {
      if (!isAuth) return jsonRes({ error: 'Viewer cannot release control.' }, 403);
      if (activeTabOwner && activeTabOwner !== tabId) {
        return jsonRes({ error: 'NOT_CONTROLLER: only the controlling tab can release control.' }, 409);
      }
      activeTabOwner = null;
      state.direction = 'none'; state.speedPct = 0; state.leaseExpiresAt = 0;
      return jsonRes({ owner: null, isOwner: false, sameUserOtherTab: false, movementLocked: false, maxSpeedPct: state.settings.motors.maxSpeedLimitPct, hardwareMaxSpeedPct: 80 });
    }

    if (p === '/api/emergency/status') return jsonRes({ estopLatched: state.estopLatched, status: state.estopStatus, triggeredAt: state.estopTriggeredAt });
    if (p === '/api/sim/status') {
      if (!isAdmin) return jsonRes({ error: 'Admin role required.' }, 403);
      return jsonRes({ ...getSimStatus(), available: true });
    }
    if (p === '/api/sim/faults' && method === 'POST') {
      if (!isAdmin) return jsonRes({ error: 'Admin role required.' }, 403);
      applySimFaults(readBody());
      return jsonRes({ ...getSimStatus(), available: true });
    }
    if (p === '/api/sim/drop' && method === 'POST') {
      if (!isAdmin) return jsonRes({ error: 'Admin role required.' }, 403);
      applySimFaults({ lostConnection: true });
      setTimeout(() => { applySimFaults({ lostConnection: false }); }, 3500);
      return jsonRes({ ...getSimStatus(), available: true });
    }
    if (p === '/api/modes/history') return jsonRes({ entries: state.modeHistory });

    if (p === '/api/settings/battery') {
      if (method === 'POST') {
        if (!isAdmin) return jsonRes({ error: 'Admin only.' }, 403);
        const v = validateDemoBatteryLimits(readBody());
        if (!v.ok) return jsonRes({ error: v.error }, 400);
        state.settings.battery = { ...state.settings.battery, lowVoltageV: v.lowVoltageV, criticalVoltageV: v.criticalVoltageV, updatedAt: new Date().toISOString(), updatedBy: currentUser.username };
      }
      return jsonRes(state.settings.battery);
    }
    if (p === '/api/settings/motors') {
      if (method === 'POST') {
        if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
        const v = validateDemoMotorSettings(readBody());
        if (!v.ok) return jsonRes({ error: v.error }, 400);
        state.settings.motors = { ...state.settings.motors, maxSpeedLimitPct: v.maxSpeedLimitPct, calibrationFactor: v.calibrationFactor, updatedAt: new Date().toISOString(), updatedBy: currentUser.username };
      }
      return jsonRes(state.settings.motors);
    }
    if (p === '/api/settings/logs') {
      if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
      if (method === 'POST') {
        if (!isAdmin) return jsonRes({ error: 'Admin only.' }, 403);
        const v = validateDemoLogRetention(readBody());
        if (!v.ok) return jsonRes({ error: v.error }, 400);
        state.settings.logs = { ...state.settings.logs, retentionDays: v.retentionDays, updatedAt: new Date().toISOString(), updatedBy: currentUser.username };
      }
      return jsonRes(state.settings.logs);
    }
    if (p === '/api/settings/camera') {
      if (method === 'POST') {
        if (!isAdmin) return jsonRes({ error: 'Admin only.' }, 403);
        const b = readBody();
        const reqUrl = typeof b.cameraUrl === 'string' ? b.cameraUrl.trim() : '';
        if (reqUrl && reqUrl !== 'demo://browser-canvas') {
          return jsonRes({ error: 'Camera address cannot be changed in Demo Mode. Viewer access toggle still works.' }, 400);
        }
        if (typeof b.viewerAllowed === 'boolean') state.settings.camera.viewerAllowed = b.viewerAllowed;
        state.settings.camera.updatedAt = new Date().toISOString();
        state.settings.camera.updatedBy = currentUser.username;
      }
      return jsonRes({ configured: true, source: 'demo', viewerAllowed: state.settings.camera.viewerAllowed, cameraUrl: isAdmin ? 'demo://browser-canvas' : null, effectiveDisplayUrl: isAdmin ? 'In-browser simulated canvas' : null, updatedAt: state.settings.camera.updatedAt, updatedBy: state.settings.camera.updatedBy });
    }
    if (p === '/api/camera/status') {
      if (role === 'Viewer' && !state.settings.camera.viewerAllowed) return jsonRes({ error: 'Admin has not enabled Live Surveillance access for Viewers.' }, 403);
      return jsonRes({ configured: true, source: 'demo', viewerAllowed: state.settings.camera.viewerAllowed, state: state.faults.cameraLost ? 'offline' : 'live', simulated: true, name: 'Vercel Demo Camera (Canvas)', protocol: 'mjpeg', width: 320, height: 240, fps: state.faults.cameraLost ? null : 8, latencyMs: null, lastFrameAt: Date.now(), frameAgeMs: 0, uptimeMs: Date.now() - startedAt, activeViewers: 1, staleThresholdMs: 2000, error: state.faults.cameraLost ? 'Simulated camera offline.' : null, errors: [] });
    }
    if (p === '/api/camera/snapshot') {
      if (!isAuth) return jsonRes({ error: 'Snapshot download requires Operator or Admin role.' }, 403);
      if (state.faults.cameraLost) return jsonRes({ error: 'Camera is offline; cannot capture snapshot.' }, 409);
      return jsonRes({ error: 'Start the live Demo camera stream to capture a browser canvas snapshot.' }, 409);
    }

    if (p === '/api/settings/ai') {
      if (method === 'POST') {
        if (!isAdmin) return jsonRes({ error: 'Admin only.' }, 403);
        const b = readBody();
        const rawConf = b.confidenceThreshold === undefined ? state.settings.ai.confidenceThreshold : Number(b.confidenceThreshold);
        if (!Number.isFinite(rawConf) || rawConf < 0.1 || rawConf > 0.99) {
          return jsonRes({ error: 'confidenceThreshold must be between 0.10 and 0.99.' }, 400);
        }
        const nextAlerts = typeof b.alertsEnabled === 'boolean' ? b.alertsEnabled : state.settings.ai.alertsEnabled;
        state.settings.ai = {
          confidenceThreshold: Number(rawConf.toFixed(2)),
          alertsEnabled: nextAlerts,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUser.username,
        };
      }
      return jsonRes(state.settings.ai);
    }
    if (p === '/api/ai/status') {
      const offline = Boolean(state.faults.aiFailed);
      const demoNow = Date.now();
      const conf = state.settings.ai.confidenceThreshold;
      const demoDets = offline
        ? []
        : [{ label: 'person', confidence: 0.86, bbox_norm: [0.34, 0.2, 0.28, 0.52], summary: 'EXAMPLE ONLY - no AI is running' }].filter(
            (d) => d.confidence >= conf
          );
      return jsonRes({
        configured: true,
        simulated: true,
        state: offline ? 'offline' : 'online',
        ageMs: offline ? null : 0,
        staleAfterMs: 3000,
        offlineAfterMs: 6000,
        accuracy: 'Not measured',
        frameId: offline ? null : 'demo-frame-1',
        frameUrl: null,
        widthPx: 320,
        heightPx: 240,
        modelName: 'yolo26n.pt (Demo)',
        modelVersion: 'demo',
        modelLicense: 'AGPL-3.0',
        device: 'Browser Canvas (Simulated)',
        deviceType: 'cpu',
        inferenceFps: offline ? null : 1.0,
        latencyMs: offline ? null : 42.0,
        source: 'demo-canvas (Simulated)',
        timestampMs: demoNow,
        lastUpdatedAt: offline ? null : demoNow,
        detections: demoDets,
        settings: state.settings.ai,
        lastError: offline ? 'Simulated AI failure active.' : null,
      });
    }
    if (p === '/api/ai/frame') {
      return jsonRes({ error: 'Demo Mode draws the AI preview on a local canvas.' }, 404);
    }
    if (p === '/api/ai/events') {
      const dateFrom = parsed.searchParams.get('dateFrom') || '';
      const dateTo = parsed.searchParams.get('dateTo') || '';
      const labelFilter = (parsed.searchParams.get('label') || '').trim().toLowerCase();
      const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00.000Z`) : null;
      const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59.999Z`) : null;
      const demoEvents = [
        {
          eventId: 'aie-demo-1',
          epochMs: startedAt,
          timestampUtc: new Date(startedAt).toISOString(),
          label: 'person',
          summary: 'person detected (86%)',
          confidence: 0.86,
          bboxNorm: [0.34, 0.2, 0.28, 0.52],
          source: 'demo-canvas (Simulated)',
          modelName: 'yolo26n.pt (Demo)',
          modelVersion: 'demo',
          device: 'Browser Canvas (Simulated)',
          hasSnapshot: false,
          snapshotUrl: null,
        },
      ].filter((ev) => {
        if (fromMs !== null && Number.isFinite(fromMs) && ev.epochMs < fromMs) return false;
        if (toMs !== null && Number.isFinite(toMs) && ev.epochMs > toMs) return false;
        if (labelFilter && !ev.label.toLowerCase().includes(labelFilter)) return false;
        return true;
      });
      return jsonRes({ total: demoEvents.length, entries: demoEvents, labels: ['person'] });
    }

    if (p === '/api/alerts') {
      const unreadCount = state.alerts.filter((a) => a.status === 'active').length;
      return jsonRes({ entries: state.alerts, unreadCount });
    }
    const ackM = p.match(/^\/api\/alerts\/([^/]+)\/ack$/);
    if (ackM && method === 'POST') {
      if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
      const al = state.alerts.find((a) => a.id === ackM[1]);
      if (!al) return jsonRes({ error: 'Not found' }, 404);
      al.status = 'acknowledged';
      al.acknowledgedBy = currentUser.username;
      al.acknowledgedAt = Date.now();
      al.updatedAt = al.acknowledgedAt;
      return jsonRes(al);
    }
    const resM = p.match(/^\/api\/alerts\/([^/]+)\/resolve$/);
    if (resM && method === 'POST') {
      if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
      const al = state.alerts.find((a) => a.id === resM[1]);
      if (!al) return jsonRes({ error: 'Not found' }, 404);
      if (al.code === 'ESTOP_ACTIVE' && state.estopLatched) return jsonRes({ error: 'Cannot resolve active E-Stop while latched.' }, 409);
      al.status = 'resolved';
      al.resolvedBy = currentUser.username;
      al.resolvedAt = Date.now();
      al.updatedAt = al.resolvedAt;
      return jsonRes(al);
    }

    if (p === '/api/missions' || p.startsWith('/api/missions/')) {
      return jsonRes({ error: 'Not available in demo' }, 501);
    }
    if (p === '/api/analytics' || p.startsWith('/api/analytics/')) {
      return jsonRes({ error: 'Not available in demo' }, 501);
    }
    if (p === '/api/devices' || p.startsWith('/api/devices/')) {
      return jsonRes({ error: 'Not available in demo' }, 501);
    }

    if (p === '/api/logs') {
      if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
      const filtered = filterDemoLogs(state.logs, parsed.searchParams);
      return jsonRes({ timezone: 'UTC', format: 'ISO-8601 (UTC)', total: filtered.length, entries: filtered });
    }
    if (p === '/api/logs/export.csv') {
      if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
      const filtered = filterDemoLogs(state.logs, parsed.searchParams);
      const csv = formatDemoLogsCsv(filtered);
      return new Response(csv, { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
    }

    if (p === '/api/system/restart' && method === 'POST') {
      if (!isAuth) return jsonRes({ error: 'Admin or Operator only.' }, 403);
      const moving = state.speedPct > 0 && state.leaseExpiresAt > Date.now() && !state.estopLatched;
      if (moving) return jsonRes({ error: 'Cannot restart while rover is moving.' }, 409);
      if (state.estopLatched) return jsonRes({ error: 'Cannot restart while Emergency stop is latched.' }, 409);
      state.restartCount += 1;
      state.mode = 'standby';
      pushLog({ category: 'firmware', part: 'esp32', source: role, level: 'info', description: 'Simulated safe restart completed (Demo Mode).' });
      return jsonRes({ ok: true, restartCount: state.restartCount, mode: 'standby' });
    }

    return jsonRes({ error: `Demo endpoint not implemented: ${p}` }, 404);
  };
}
