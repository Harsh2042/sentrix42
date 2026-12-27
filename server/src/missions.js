import crypto from 'node:crypto';
import { config } from './config.js';
import { addLog, initLogsDb } from './logsDb.js';

export const MISSION_SAMPLE_INTERVAL_MS = 5000;
const STALE_READING_MS = 6000;

function escapeCsvCell(value) {
  const s = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function finiteOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function sanitizeTitle(raw, fallbackIso) {
  if (typeof raw !== 'string') return `Mission ${fallbackIso.slice(0, 16).replace('T', ' ')} UTC`;
  const cleaned = raw.trim().replace(/[\r\n\t]+/g, ' ').slice(0, 80);
  return cleaned || `Mission ${fallbackIso.slice(0, 16).replace('T', ' ')} UTC`;
}

function rowToMission(row, counts = null) {
  if (!row) return null;
  const nowMs = Date.now();
  const isOpen = row.status === 'active' || row.status === 'paused';
  const liveDurationMs = isOpen ? Math.max(0, nowMs - row.started_at_ms) : row.duration_ms;
  const currentPausedAdd = row.status === 'paused' && row.paused_at_ms != null
    ? Math.max(0, nowMs - row.paused_at_ms)
    : 0;
  const totalPausedMs = (row.paused_total_ms || 0) + currentPausedAdd;
  const liveActiveDurationMs = isOpen
    ? Math.max(0, (liveDurationMs ?? 0) - totalPausedMs)
    : row.active_duration_ms;

  return {
    missionId: row.mission_id,
    title: row.title,
    status: row.status,
    operatorUsername: row.operator_username,
    operatorRole: row.operator_role,
    startedAtMs: row.started_at_ms,
    startedAtUtc: row.started_at_utc,
    endedAtMs: row.ended_at_ms ?? null,
    endedAtUtc: row.ended_at_utc ?? null,
    pausedAtMs: row.paused_at_ms ?? null,
    pausedTotalMs: totalPausedMs,
    durationMs: liveDurationMs ?? null,
    activeDurationMs: liveActiveDurationMs ?? null,
    simulated: row.is_simulated === 1,
    endReason: row.end_reason ?? null,
    roverStopConfirmed:
      row.rover_stop_confirmed === null || row.rover_stop_confirmed === undefined
        ? null
        : row.rover_stop_confirmed === 1,
    counts: counts || undefined,
  };
}

function rowToEvent(r) {
  let details = null;
  if (r.details_json) {
    try {
      details = JSON.parse(r.details_json);
    } catch {
      details = null;
    }
  }
  return {
    id: r.id,
    missionId: r.mission_id,
    epochMs: r.epoch_ms,
    timestampUtc: r.timestamp_utc,
    eventType: r.event_type,
    actor: r.actor ?? null,
    summary: r.summary,
    details,
    simulated: r.is_simulated === 1,
  };
}

function rowToReading(r) {
  return {
    id: r.id,
    missionId: r.mission_id,
    epochMs: r.epoch_ms,
    timestampUtc: r.timestamp_utc,
    mode: r.mode ?? null,
    estopLatched:
      r.estop_latched === null || r.estop_latched === undefined
        ? null
        : r.estop_latched === 1,
    batteryVoltageV: finiteOrNull(r.battery_voltage_v),
    batterySocPct: finiteOrNull(r.battery_soc_pct),
    batteryCurrentA: finiteOrNull(r.battery_current_a),
    motorLeftDutyPct: finiteOrNull(r.motor_left_duty_pct),
    motorRightDutyPct: finiteOrNull(r.motor_right_duty_pct),
    motorDirection: r.motor_direction ?? null,
    motorLeftRpm: finiteOrNull(r.motor_left_rpm),
    motorRightRpm: finiteOrNull(r.motor_right_rpm),
    ultrasonicCm: finiteOrNull(r.ultrasonic_cm),
    irTriggered:
      r.ir_triggered === null || r.ir_triggered === undefined
        ? null
        : r.ir_triggered === 1,
    temperatureC: finiteOrNull(r.temperature_c),
    rssiDbm: finiteOrNull(r.rssi_dbm),
    linkState: r.link_state ?? null,
    rttMs: finiteOrNull(r.rtt_ms),
    uptimeS: finiteOrNull(r.uptime_s),
    simulated: r.is_simulated === 1,
  };
}

export function createMissionService({
  getLatestTelemetry,
  getEmergencyLatched,
  getRoverLinkState,
  haltRoverAndSetStandby,
}) {
  let samplerTimer = null;
  let activeMovement = null; // { direction, speedPct }

  function db() {
    return initLogsDb();
  }

  function getOpenMissionRow() {
    return db()
      .prepare(
        `SELECT * FROM missions WHERE status IN ('active', 'paused') ORDER BY started_at_ms DESC LIMIT 1`
      )
      .get() || null;
  }

  function insertEvent(missionId, eventType, summary, { actor = null, details = null, epochMs = null, simulated = config.roverSimulated } = {}) {
    const tsMs = typeof epochMs === 'number' && Number.isFinite(epochMs) ? Math.round(epochMs) : Date.now();
    const isoUtc = new Date(tsMs).toISOString();
    db()
      .prepare(
        `INSERT INTO mission_events (mission_id, epoch_ms, timestamp_utc, event_type, actor, summary, details_json, is_simulated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        missionId,
        tsMs,
        isoUtc,
        eventType,
        actor ? String(actor).slice(0, 64) : null,
        String(summary || '').slice(0, 280),
        details ? JSON.stringify(details) : null,
        simulated ? 1 : 0
      );
  }

  function getCountsForMission(missionId) {
    const conn = db();
    const evRows = conn
      .prepare(
        `SELECT event_type, COUNT(*) AS n FROM mission_events WHERE mission_id = ? GROUP BY event_type`
      )
      .all(missionId);
    const map = Object.fromEntries(evRows.map((r) => [r.event_type, Number(r.n)]));
    const readRow = conn
      .prepare(`SELECT COUNT(*) AS n FROM mission_readings WHERE mission_id = ?`)
      .get(missionId);
    return {
      moveStarts: map.move_start || 0,
      moveStops: map.move_stop || 0,
      estops: map.estop || 0,
      alerts: map.alert || 0,
      detections: map.detection || 0,
      readings: Number(readRow?.n || 0),
    };
  }

  function readStreamIfFresh(streamKey) {
    if (typeof getLatestTelemetry !== 'function') return null;
    const entry = getLatestTelemetry(streamKey);
    if (!entry || !entry.payload) return null;
    const nowMs = Date.now();
    if (typeof entry.receivedAt === 'number' && nowMs - entry.receivedAt > STALE_READING_MS) {
      return null;
    }
    return entry.payload;
  }

  function recordReadingForMission(missionId) {
    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    const sys = readStreamIfFresh('telemetry.system');
    const bat = readStreamIfFresh('telemetry.battery');
    const mot = readStreamIfFresh('telemetry.motors');
    const sen = readStreamIfFresh('telemetry.sensors');
    const net = readStreamIfFresh('telemetry.network');
    const estopLatched =
      typeof getEmergencyLatched === 'function'
        ? (getEmergencyLatched() ? 1 : 0)
        : (sys?.estop_latched === true ? 1 : sys?.estop_latched === false ? 0 : null);
    const linkState = typeof getRoverLinkState === 'function' ? getRoverLinkState() : (net?.link_state ?? null);

    // Extract canonical docs/messages.md schema fields (never invent 0 for missing/invalid data).
    const channels = Array.isArray(mot?.channels) ? mot.channels : [];
    const leftCh = channels.find((c) => c?.id === 'left') || null;
    const rightCh = channels.find((c) => c?.id === 'right') || null;
    const rangeSensors = Array.isArray(sen?.range_sensors) ? sen.range_sensors : [];
    const usSensor = rangeSensors.find((s) => s?.type === 'ultrasonic') || null;
    const irSensor = rangeSensors.find((s) => s?.type === 'ir') || null;
    const ultrasonicCm =
      usSensor && usSensor.valid !== false && typeof usSensor.distance_m === 'number' && Number.isFinite(usSensor.distance_m)
        ? Number((usSensor.distance_m * 100).toFixed(1))
        : finiteOrNull(sen?.ultrasonic_cm);
    const irTriggered =
      irSensor && irSensor.valid !== false && typeof irSensor.distance_m === 'number' && Number.isFinite(irSensor.distance_m)
        ? (irSensor.distance_m === 0 ? 1 : 0)
        : typeof sen?.ir_triggered === 'boolean'
          ? (sen.ir_triggered ? 1 : 0)
          : null;
    const tempC = finiteOrNull(sen?.environment?.temp_c) ?? finiteOrNull(sen?.temp_c);
    const rttMs = finiteOrNull(net?.rtt_ms);
    const uptimeS =
      finiteOrNull(sys?.uptime_s) ??
      (finiteOrNull(sys?.uptime_ms) !== null ? Number((sys.uptime_ms / 1000).toFixed(1)) : null);

    // Store null for any missing/unavailable reading — never invent 0.
    db()
      .prepare(
        `INSERT INTO mission_readings (
           mission_id, epoch_ms, timestamp_utc, mode, estop_latched,
           battery_voltage_v, battery_soc_pct, battery_current_a,
           motor_left_duty_pct, motor_right_duty_pct, motor_direction,
           motor_left_rpm, motor_right_rpm,
           ultrasonic_cm, ir_triggered, temperature_c,
           rssi_dbm, link_state, rtt_ms, uptime_s, is_simulated
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        missionId,
        nowMs,
        isoUtc,
        sys?.mode ?? null,
        estopLatched,
        finiteOrNull(bat?.voltage_v),
        finiteOrNull(bat?.soc_pct),
        finiteOrNull(bat?.current_a),
        finiteOrNull(leftCh?.duty_pct) ?? finiteOrNull(mot?.left_duty_pct),
        finiteOrNull(rightCh?.duty_pct) ?? finiteOrNull(mot?.right_duty_pct),
        mot?.commanded_direction ?? mot?.direction ?? null,
        finiteOrNull(leftCh?.rpm) ?? finiteOrNull(mot?.left_rpm),
        finiteOrNull(rightCh?.rpm) ?? finiteOrNull(mot?.right_rpm),
        ultrasonicCm,
        irTriggered,
        tempC,
        finiteOrNull(net?.rssi_dbm),
        linkState,
        rttMs,
        uptimeS,
        config.roverSimulated ? 1 : 0
      );
  }

  function stopSampler() {
    if (samplerTimer) {
      clearInterval(samplerTimer);
      samplerTimer = null;
    }
  }

  function startSampler(missionId) {
    stopSampler();
    samplerTimer = setInterval(() => {
      const open = getOpenMissionRow();
      if (!open || open.mission_id !== missionId || open.status !== 'active') {
        stopSampler();
        return;
      }
      recordReadingForMission(missionId);
    }, MISSION_SAMPLE_INTERVAL_MS);
    samplerTimer.unref?.();
  }

  function init() {
    const conn = db();
    const openRows = conn
      .prepare(`SELECT * FROM missions WHERE status IN ('active', 'paused')`)
      .all();
    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    for (const row of openRows) {
      const ongoingPause = row.status === 'paused' && row.paused_at_ms != null
        ? Math.max(0, nowMs - row.paused_at_ms)
        : 0;
      const totalPaused = (row.paused_total_ms || 0) + ongoingPause;
      const durationMs = Math.max(0, nowMs - row.started_at_ms);
      const activeDurationMs = Math.max(0, durationMs - totalPaused);
      conn
        .prepare(
          `UPDATE missions
           SET status = 'interrupted',
               ended_at_ms = ?,
               ended_at_utc = ?,
               paused_at_ms = NULL,
               paused_total_ms = ?,
               duration_ms = ?,
               active_duration_ms = ?,
               end_reason = 'server_restart'
           WHERE mission_id = ?`
        )
        .run(nowMs, isoUtc, totalPaused, durationMs, activeDurationMs, row.mission_id);
      insertEvent(
        row.mission_id,
        'interrupted',
        'Mission marked interrupted after server restart.',
        { actor: 'server', epochMs: nowMs, simulated: row.is_simulated === 1 }
      );
      addLog({
        category: 'lifecycle',
        part: 'server',
        source: 'server',
        level: 'warning',
        description: `Mission ${row.mission_id} marked interrupted due to server restart.`,
        sessionId: row.mission_id,
      });
    }
    activeMovement = null;
    stopSampler();
    return openRows.length;
  }

  async function startMission({ title, username, role }) {
    const existing = getOpenMissionRow();
    if (existing) {
      return {
        ok: false,
        status: 409,
        error: `Mission "${existing.title}" is already ${existing.status}. End it before starting a new mission.`,
      };
    }
    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    const missionId = `mis-${nowMs.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const safeTitle = sanitizeTitle(title, isoUtc);
    const isSim = config.roverSimulated ? 1 : 0;

    db()
      .prepare(
        `INSERT INTO missions (
           mission_id, title, status, operator_username, operator_role,
           started_at_ms, started_at_utc, is_simulated
         ) VALUES (?, ?, 'active', ?, ?, ?, ?, ?)`
      )
      .run(missionId, safeTitle, username, role, nowMs, isoUtc, isSim);

    activeMovement = null;
    insertEvent(missionId, 'start', `Mission started by ${username} (${role}).`, {
      actor: `${username} (${role})`,
      epochMs: nowMs,
      simulated: Boolean(isSim),
    });
    recordReadingForMission(missionId);
    startSampler(missionId);
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: 'info',
      description: `Mission started: ${safeTitle} (${missionId}).`,
      sessionId: missionId,
    });

    const row = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    return { ok: true, status: 201, mission: rowToMission(row, getCountsForMission(missionId)) };
  }

  async function pauseMission({ missionId, username, role }) {
    const row = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    if (!row) return { ok: false, status: 404, error: 'Mission not found.' };
    if (row.status !== 'active') {
      return { ok: false, status: 409, error: `Cannot pause a mission with status "${row.status}".` };
    }

    stopSampler();
    recordMoveStop('mission_paused', `${username} (${role})`);

    let roverStopConfirmed = false;
    let standbyConfirmed = false;
    if (typeof haltRoverAndSetStandby === 'function') {
      const halt = await haltRoverAndSetStandby('mission_pause');
      roverStopConfirmed = Boolean(halt?.stopped);
      standbyConfirmed = Boolean(halt?.standby);
    }

    const nowMs = Date.now();
    db()
      .prepare(
        `UPDATE missions
         SET status = 'paused', paused_at_ms = ?, rover_stop_confirmed = ?
         WHERE mission_id = ?`
      )
      .run(nowMs, roverStopConfirmed ? 1 : 0, missionId);

    const stopNote = roverStopConfirmed
      ? standbyConfirmed
        ? 'Rover stopped and set to Standby.'
        : 'Rover stopped (Standby not confirmed — check Emergency/link).'
      : 'Rover stop not confirmed (offline or busy).';

    insertEvent(missionId, 'pause', `Mission paused by ${username} (${role}). ${stopNote}`, {
      actor: `${username} (${role})`,
      details: { roverStopConfirmed, standbyConfirmed },
      epochMs: nowMs,
      simulated: row.is_simulated === 1,
    });
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: roverStopConfirmed ? 'info' : 'warning',
      description: `Mission paused: ${row.title} (${missionId}). ${stopNote}`,
      sessionId: missionId,
    });

    const updated = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    return {
      ok: true,
      status: 200,
      mission: rowToMission(updated, getCountsForMission(missionId)),
      roverStopConfirmed,
      standbyConfirmed,
    };
  }

  async function resumeMission({ missionId, username, role }) {
    const row = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    if (!row) return { ok: false, status: 404, error: 'Mission not found.' };
    if (row.status !== 'paused') {
      return { ok: false, status: 409, error: `Cannot resume a mission with status "${row.status}".` };
    }

    const nowMs = Date.now();
    const addedPause = row.paused_at_ms != null ? Math.max(0, nowMs - row.paused_at_ms) : 0;
    const newPausedTotal = (row.paused_total_ms || 0) + addedPause;

    db()
      .prepare(
        `UPDATE missions
         SET status = 'active', paused_at_ms = NULL, paused_total_ms = ?
         WHERE mission_id = ?`
      )
      .run(newPausedTotal, missionId);

    // Resume NEVER sends control.move or changes mode out of Standby.
    insertEvent(
      missionId,
      'resume',
      `Mission resumed by ${username} (${role}). Rover stays stopped in Standby until operator drives.`,
      {
        actor: `${username} (${role})`,
        epochMs: nowMs,
        simulated: row.is_simulated === 1,
      }
    );
    recordReadingForMission(missionId);
    startSampler(missionId);
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: 'info',
      description: `Mission resumed: ${row.title} (${missionId}). Rover remains in Standby.`,
      sessionId: missionId,
    });

    const updated = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    return { ok: true, status: 200, mission: rowToMission(updated, getCountsForMission(missionId)) };
  }

  async function endMission({ missionId, username, role }) {
    const row = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    if (!row) return { ok: false, status: 404, error: 'Mission not found.' };
    if (row.status !== 'active' && row.status !== 'paused') {
      return { ok: false, status: 409, error: `Mission is already ${row.status}.` };
    }

    stopSampler();
    recordMoveStop('mission_ended', `${username} (${role})`);

    let roverStopConfirmed = false;
    let standbyConfirmed = false;
    if (typeof haltRoverAndSetStandby === 'function') {
      const halt = await haltRoverAndSetStandby('mission_end');
      roverStopConfirmed = Boolean(halt?.stopped);
      standbyConfirmed = Boolean(halt?.standby);
    }

    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    const ongoingPause = row.status === 'paused' && row.paused_at_ms != null
      ? Math.max(0, nowMs - row.paused_at_ms)
      : 0;
    const totalPaused = (row.paused_total_ms || 0) + ongoingPause;
    const durationMs = Math.max(0, nowMs - row.started_at_ms);
    const activeDurationMs = Math.max(0, durationMs - totalPaused);

    db()
      .prepare(
        `UPDATE missions
         SET status = 'ended',
             ended_at_ms = ?,
             ended_at_utc = ?,
             paused_at_ms = NULL,
             paused_total_ms = ?,
             duration_ms = ?,
             active_duration_ms = ?,
             end_reason = 'operator_end',
             rover_stop_confirmed = ?
         WHERE mission_id = ?`
      )
      .run(nowMs, isoUtc, totalPaused, durationMs, activeDurationMs, roverStopConfirmed ? 1 : 0, missionId);

    const stopNote = roverStopConfirmed
      ? standbyConfirmed
        ? 'Rover stopped and set to Standby.'
        : 'Rover stopped (Standby not confirmed — check Emergency/link).'
      : 'Rover stop not confirmed (offline or busy).';

    insertEvent(missionId, 'end', `Mission ended by ${username} (${role}). ${stopNote}`, {
      actor: `${username} (${role})`,
      details: { roverStopConfirmed, standbyConfirmed },
      epochMs: nowMs,
      simulated: row.is_simulated === 1,
    });
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: roverStopConfirmed ? 'info' : 'warning',
      description: `Mission ended: ${row.title} (${missionId}). ${stopNote}`,
      sessionId: missionId,
    });

    const updated = db().prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    return {
      ok: true,
      status: 200,
      mission: rowToMission(updated, getCountsForMission(missionId)),
      roverStopConfirmed,
      standbyConfirmed,
    };
  }

  function recordMoveStart({ direction, speedPct, actor }) {
    const open = getOpenMissionRow();
    if (!open || open.status !== 'active') return;
    if (!speedPct || speedPct <= 0) return;
    if (!activeMovement) {
      activeMovement = { direction, speedPct };
      insertEvent(open.mission_id, 'move_start', `Movement started: ${direction} at ${speedPct}%.`, {
        actor,
        details: { direction, speedPct },
        simulated: open.is_simulated === 1,
      });
    } else {
      activeMovement.direction = direction;
      activeMovement.speedPct = speedPct;
    }
  }

  function recordMoveStop(reason = 'stopped', actor = 'system') {
    if (!activeMovement) return;
    const prev = activeMovement;
    activeMovement = null;
    const open = getOpenMissionRow();
    if (!open) return;
    insertEvent(open.mission_id, 'move_stop', `Movement stopped (${reason}; was ${prev.direction} at ${prev.speedPct}%).`, {
      actor,
      details: { reason, previousDirection: prev.direction, previousSpeedPct: prev.speedPct },
      simulated: open.is_simulated === 1,
    });
  }

  function recordEstop({ reason, actor }) {
    recordMoveStop('emergency_stop', actor);
    const open = getOpenMissionRow();
    if (!open) return;
    insertEvent(open.mission_id, 'estop', `Emergency stop triggered (${reason || 'operator_estop'}).`, {
      actor,
      details: { reason: reason || 'operator_estop' },
      simulated: open.is_simulated === 1,
    });
  }

  function recordEstopReset({ actor }) {
    const open = getOpenMissionRow();
    if (!open) return;
    insertEvent(open.mission_id, 'estop_reset', `Emergency stop reset to Standby by ${actor}.`, {
      actor,
      simulated: open.is_simulated === 1,
    });
  }

  function recordAlert(alertPayload, source = 'rover') {
    const open = getOpenMissionRow();
    if (!open || open.status !== 'active') return;
    if (!alertPayload || alertPayload.event === 'cleared' || alertPayload.active === false) return;
    const sev = alertPayload.severity || 'info';
    const code = alertPayload.code || 'ALERT';
    const msg = alertPayload.message || code;
    insertEvent(open.mission_id, 'alert', `[${sev.toUpperCase()}] ${code}: ${msg}`, {
      actor: alertPayload.source_subsystem || source,
      details: { code, severity: sev, category: alertPayload.category || 'system' },
      simulated: open.is_simulated === 1,
    });
  }

  function recordDetection({ label, confidence, summary, source, modelName, epochMs }) {
    const open = getOpenMissionRow();
    if (!open || open.status !== 'active') return;
    insertEvent(open.mission_id, 'detection', summary || `${label} detected`, {
      actor: modelName || source || 'ai',
      details: { label, confidence, source },
      epochMs,
      simulated: false,
    });
  }

  function listMissions(limit = 100) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
    const rows = db()
      .prepare(`SELECT * FROM missions ORDER BY started_at_ms DESC LIMIT ?`)
      .all(safeLimit);
    const activeRow = getOpenMissionRow();
    return {
      activeMission: activeRow ? rowToMission(activeRow, getCountsForMission(activeRow.mission_id)) : null,
      entries: rows.map((r) => rowToMission(r, getCountsForMission(r.mission_id))),
    };
  }

  function getMissionDetail(missionId) {
    if (!/^mis-[a-zA-Z0-9-]+$/.test(String(missionId || ''))) return null;
    const conn = db();
    const row = conn.prepare(`SELECT * FROM missions WHERE mission_id = ?`).get(missionId);
    if (!row) return null;
    const events = conn
      .prepare(`SELECT * FROM mission_events WHERE mission_id = ? ORDER BY epoch_ms ASC, id ASC`)
      .all(missionId)
      .map(rowToEvent);
    const readings = conn
      .prepare(`SELECT * FROM mission_readings WHERE mission_id = ? ORDER BY epoch_ms ASC, id ASC`)
      .all(missionId)
      .map(rowToReading);
    return {
      mission: rowToMission(row, getCountsForMission(missionId)),
      events,
      readings,
    };
  }

  function exportMissionCsv(missionId) {
    const detail = getMissionDetail(missionId);
    if (!detail) return null;
    const { mission, events, readings } = detail;
    const lines = [
      [
        'record_type',
        'mission_id',
        'timestamp_utc',
        'type_or_mode',
        'actor_or_link',
        'summary',
        'battery_voltage_v',
        'battery_soc_pct',
        'battery_current_a',
        'motor_left_duty_pct',
        'motor_right_duty_pct',
        'motor_direction',
        'motor_left_rpm',
        'motor_right_rpm',
        'ultrasonic_cm',
        'ir_triggered',
        'temperature_c',
        'rssi_dbm',
        'estop_latched',
        'simulated',
      ].map(escapeCsvCell).join(','),
      [
        'summary',
        mission.missionId,
        mission.startedAtUtc,
        mission.status,
        `${mission.operatorUsername} (${mission.operatorRole})`,
        `${mission.title} | ended=${mission.endedAtUtc || 'open'} | duration_ms=${mission.durationMs ?? ''} | active_ms=${mission.activeDurationMs ?? ''}`,
        '', '', '', '', '', '', '', '', '', '', '', '', '',
        mission.simulated ? 'true' : 'false',
      ].map(escapeCsvCell).join(','),
    ];

    for (const ev of events) {
      lines.push(
        [
          'event',
          mission.missionId,
          ev.timestampUtc,
          ev.eventType,
          ev.actor || '',
          ev.summary,
          '', '', '', '', '', '', '', '', '', '', '', '', '',
          ev.simulated ? 'true' : 'false',
        ].map(escapeCsvCell).join(',')
      );
    }

    for (const r of readings) {
      lines.push(
        [
          'reading',
          mission.missionId,
          r.timestampUtc,
          r.mode ?? '',
          r.linkState ?? '',
          '5s rover reading',
          r.batteryVoltageV ?? '',
          r.batterySocPct ?? '',
          r.batteryCurrentA ?? '',
          r.motorLeftDutyPct ?? '',
          r.motorRightDutyPct ?? '',
          r.motorDirection ?? '',
          r.motorLeftRpm ?? '',
          r.motorRightRpm ?? '',
          r.ultrasonicCm ?? '',
          r.irTriggered === null ? '' : (r.irTriggered ? 'true' : 'false'),
          r.temperatureC ?? '',
          r.rssiDbm ?? '',
          r.estopLatched === null ? '' : (r.estopLatched ? 'true' : 'false'),
          r.simulated ? 'true' : 'false',
        ].map(escapeCsvCell).join(',')
      );
    }

    return lines.join('\r\n');
  }

  function shutdown() {
    stopSampler();
  }

  return {
    init,
    shutdown,
    startMission,
    pauseMission,
    resumeMission,
    endMission,
    recordMoveStart,
    recordMoveStop,
    recordEstop,
    recordEstopReset,
    recordAlert,
    recordDetection,
    listMissions,
    getMissionDetail,
    exportMissionCsv,
    getOpenMissionId: () => getOpenMissionRow()?.mission_id || null,
  };
}
