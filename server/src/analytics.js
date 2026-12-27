import { config } from './config.js';
import { initLogsDb } from './logsDb.js';
import { listAlerts } from './alerts.js';

export const ANALYTICS_SAMPLE_INTERVAL_MS = 10000;
const STALE_SAMPLE_MS = 6000;

function finiteOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function escapeCsvCell(value) {
  const s = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function avgOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return null;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
}

function minOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return nums.length === 0 ? null : Number(Math.min(...nums).toFixed(2));
}

function maxOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return nums.length === 0 ? null : Number(Math.max(...nums).toFixed(2));
}

function bucketKeyForEpoch(epochMs, granularity) {
  const d = new Date(epochMs);
  if (granularity === 'weekly') {
    // ISO week start (Monday UTC)
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = copy.getUTCDay() || 7;
    copy.setUTCDate(copy.getUTCDate() - (day - 1));
    return copy.toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

export function extractRoverAnalyticsFields(getLatestTelemetry, getRoverRttMs) {
  const readFresh = (key) => {
    const entry = getLatestTelemetry?.(key);
    if (!entry || !entry.payload) return null;
    if (typeof entry.receivedAt === 'number' && Date.now() - entry.receivedAt > STALE_SAMPLE_MS) {
      return null;
    }
    return entry.payload;
  };
  const sys = readFresh('telemetry.system');
  const bat = readFresh('telemetry.battery');
  const mot = readFresh('telemetry.motors');
  const sen = readFresh('telemetry.sensors');
  const net = readFresh('telemetry.network');

  const channels = Array.isArray(mot?.channels) ? mot.channels : [];
  const leftCh = channels.find((c) => c?.id === 'left') || null;
  const rightCh = channels.find((c) => c?.id === 'right') || null;
  const rangeSensors = Array.isArray(sen?.range_sensors) ? sen.range_sensors : [];
  const usSensor = rangeSensors.find((s) => s?.type === 'ultrasonic') || null;

  const hasAny = Boolean(sys || bat || mot || sen || net);
  if (!hasAny) return null;

  return {
    batteryVoltageV: finiteOrNull(bat?.voltage_v),
    batteryCurrentA: finiteOrNull(bat?.current_a),
    ultrasonicCm:
      usSensor && usSensor.valid !== false && typeof usSensor.distance_m === 'number' && Number.isFinite(usSensor.distance_m)
        ? Number((usSensor.distance_m * 100).toFixed(1))
        : null,
    temperatureC: finiteOrNull(sen?.environment?.temp_c) ?? finiteOrNull(sen?.temp_c),
    motorLeftDutyPct: finiteOrNull(leftCh?.duty_pct),
    motorRightDutyPct: finiteOrNull(rightCh?.duty_pct),
    rttMs: finiteOrNull(getRoverRttMs?.()) ?? finiteOrNull(net?.rtt_ms),
    uptimeS:
      finiteOrNull(sys?.uptime_s) ??
      (finiteOrNull(sys?.uptime_ms) !== null ? Number((sys.uptime_ms / 1000).toFixed(1)) : null),
    linkState: net?.link_state ?? null,
  };
}

export function createAnalyticsService({
  getLatestTelemetry,
  getRoverRttMs,
  getRoverLinkState,
  getActiveMissionId,
}) {
  let roverTimer = null;
  let lastAiSampleMs = 0;

  function db() {
    return initLogsDb();
  }

  function recordRoverSample() {
    const fields = extractRoverAnalyticsFields(getLatestTelemetry, getRoverRttMs);
    if (!fields) return false;
    const nowMs = Date.now();
    const isoUtc = new Date(nowMs).toISOString();
    const missionId = typeof getActiveMissionId === 'function' ? getActiveMissionId() : null;
    const linkState = fields.linkState || (typeof getRoverLinkState === 'function' ? getRoverLinkState() : null);

    db()
      .prepare(
        `INSERT INTO analytics_samples (
           epoch_ms, timestamp_utc, stream_kind, mission_id, is_simulated,
           battery_voltage_v, battery_current_a, ultrasonic_cm, temperature_c,
           motor_left_duty_pct, motor_right_duty_pct, rtt_ms, uptime_s,
           ai_fps, ai_latency_ms, link_state
         ) VALUES (?, ?, 'rover', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      )
      .run(
        nowMs,
        isoUtc,
        missionId,
        config.roverSimulated ? 1 : 0,
        fields.batteryVoltageV,
        fields.batteryCurrentA,
        fields.ultrasonicCm,
        fields.temperatureC,
        fields.motorLeftDutyPct,
        fields.motorRightDutyPct,
        fields.rttMs,
        fields.uptimeS,
        linkState
      );
    return true;
  }

  function recordAiPerformanceSample({ fps, latencyMs, epochMs = null, simulated = false } = {}) {
    const nowMs = typeof epochMs === 'number' && Number.isFinite(epochMs) ? Math.round(epochMs) : Date.now();
    if (nowMs - lastAiSampleMs < ANALYTICS_SAMPLE_INTERVAL_MS) return false;
    const cleanFps = finiteOrNull(fps);
    const cleanLat = finiteOrNull(latencyMs);
    if (cleanFps === null && cleanLat === null) return false;

    lastAiSampleMs = nowMs;
    const isoUtc = new Date(nowMs).toISOString();
    const missionId = typeof getActiveMissionId === 'function' ? getActiveMissionId() : null;

    db()
      .prepare(
        `INSERT INTO analytics_samples (
           epoch_ms, timestamp_utc, stream_kind, mission_id, is_simulated,
           battery_voltage_v, battery_current_a, ultrasonic_cm, temperature_c,
           motor_left_duty_pct, motor_right_duty_pct, rtt_ms, uptime_s,
           ai_fps, ai_latency_ms, link_state
         ) VALUES (?, ?, 'ai', ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL)`
      )
      .run(nowMs, isoUtc, missionId, simulated ? 1 : 0, cleanFps, cleanLat);
    return true;
  }

  function startSampler() {
    if (roverTimer) return;
    roverTimer = setInterval(() => {
      try {
        recordRoverSample();
      } catch (err) {
        console.error('[analytics] Failed to record sample:', err.message);
      }
    }, ANALYTICS_SAMPLE_INTERVAL_MS);
    roverTimer.unref?.();
  }

  function stopSampler() {
    if (roverTimer) {
      clearInterval(roverTimer);
      roverTimer = null;
    }
  }

  function buildReport({
    sourceMode = 'simulated',
    granularity = 'daily',
    dateFrom = '',
    dateTo = '',
    missionId = '',
  } = {}) {
    const conn = db();
    const safeMode = sourceMode === 'real' ? 'real' : 'simulated';
    const isSim = safeMode === 'simulated' ? 1 : 0;
    const safeGran = granularity === 'weekly' ? 'weekly' : 'daily';

    const fromMs = dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) ? Date.parse(`${dateFrom}T00:00:00.000Z`) : null;
    const toMs = dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo) ? Date.parse(`${dateTo}T23:59:59.999Z`) : null;
    const safeMissionId = missionId && /^mis-[a-zA-Z0-9-]+$/.test(missionId) ? missionId : '';

    // Rover samples filtered STRICTLY by simulated vs real (+ optional date/mission).
    const roverClauses = ["stream_kind = 'rover'", 'is_simulated = ?'];
    const roverParams = [isSim];
    if (fromMs !== null && Number.isFinite(fromMs)) { roverClauses.push('epoch_ms >= ?'); roverParams.push(fromMs); }
    if (toMs !== null && Number.isFinite(toMs)) { roverClauses.push('epoch_ms <= ?'); roverParams.push(toMs); }
    if (safeMissionId) { roverClauses.push('mission_id = ?'); roverParams.push(safeMissionId); }

    const roverSamples = conn
      .prepare(
        `SELECT epoch_ms, timestamp_utc, mission_id, battery_voltage_v, battery_current_a,
                ultrasonic_cm, temperature_c, motor_left_duty_pct, motor_right_duty_pct,
                rtt_ms, uptime_s, link_state, is_simulated
         FROM analytics_samples WHERE ${roverClauses.join(' AND ')}
         ORDER BY epoch_ms ASC, id ASC LIMIT 2000`
      )
      .all(...roverParams);

    // AI performance samples are always kept strictly by their own is_simulated flag.
    const aiClauses = ["stream_kind = 'ai'", 'is_simulated = 0'];
    const aiParams = [];
    if (fromMs !== null && Number.isFinite(fromMs)) { aiClauses.push('epoch_ms >= ?'); aiParams.push(fromMs); }
    if (toMs !== null && Number.isFinite(toMs)) { aiClauses.push('epoch_ms <= ?'); aiParams.push(toMs); }
    if (safeMissionId) { aiClauses.push('mission_id = ?'); aiParams.push(safeMissionId); }
    const aiSamples = conn
      .prepare(
        `SELECT epoch_ms, timestamp_utc, ai_fps, ai_latency_ms, is_simulated
         FROM analytics_samples WHERE ${aiClauses.join(' AND ')}
         ORDER BY epoch_ms ASC, id ASC LIMIT 2000`
      )
      .all(...aiParams);

    // Available counts so the UI tells the user whether real vs simulated data exist.
    const countRow = (kind, simVal) =>
      Number(
        conn
          .prepare(`SELECT COUNT(*) AS n FROM analytics_samples WHERE stream_kind = ? AND is_simulated = ?`)
          .get(kind, simVal)?.n || 0
      );

    // Missions filtered strictly by is_simulated (+ optional date/missionId).
    const misClauses = ['is_simulated = ?'];
    const misParams = [isSim];
    if (fromMs !== null && Number.isFinite(fromMs)) { misClauses.push('started_at_ms >= ?'); misParams.push(fromMs); }
    if (toMs !== null && Number.isFinite(toMs)) { misClauses.push('started_at_ms <= ?'); misParams.push(toMs); }
    if (safeMissionId) { misClauses.push('mission_id = ?'); misParams.push(safeMissionId); }
    const missions = conn
      .prepare(
        `SELECT mission_id, title, status, operator_username, operator_role,
                started_at_ms, started_at_utc, ended_at_ms, ended_at_utc,
                duration_ms, active_duration_ms, is_simulated, rover_stop_confirmed
         FROM missions WHERE ${misClauses.join(' AND ')}
         ORDER BY started_at_ms DESC LIMIT 200`
      )
      .all(...misParams);

    const allMissionsForPicker = conn
      .prepare(`SELECT mission_id, title, status, is_simulated, started_at_utc FROM missions WHERE is_simulated = ? ORDER BY started_at_ms DESC LIMIT 100`)
      .all(isSim)
      .map((m) => ({
        missionId: m.mission_id,
        title: m.title,
        status: m.status,
        simulated: m.is_simulated === 1,
        startedAtUtc: m.started_at_utc,
      }));

    // Totals from stored missions, logs, and alerts.
    const nowMs = Date.now();
    const missionTimeMs = missions.reduce((acc, m) => {
      const d = m.duration_ms != null ? m.duration_ms : Math.max(0, nowMs - m.started_at_ms);
      return acc + d;
    }, 0);

    const logClauses = [];
    const logParams = [];
    if (fromMs !== null && Number.isFinite(fromMs)) { logClauses.push('epoch_ms >= ?'); logParams.push(fromMs); }
    if (toMs !== null && Number.isFinite(toMs)) { logClauses.push('epoch_ms <= ?'); logParams.push(toMs); }
    const logWhere = logClauses.length ? `WHERE ${logClauses.join(' AND ')}` : '';
    const totalLogEvents = Number(conn.prepare(`SELECT COUNT(*) AS n FROM logs ${logWhere}`).get(...logParams)?.n || 0);
    const disconnectWhere = logClauses.length
      ? `WHERE ${logClauses.join(' AND ')} AND category = 'connection' AND LOWER(description) LIKE '%disconnect%'`
      : `WHERE category = 'connection' AND LOWER(description) LIKE '%disconnect%'`;
    const disconnectCount = Number(conn.prepare(`SELECT COUNT(*) AS n FROM logs ${disconnectWhere}`).get(...logParams)?.n || 0);
    const latestUptimeS = maxOf(roverSamples.map((r) => r.uptime_s));

    const allAlerts = listAlerts().entries.filter((a) => {
      const ts = a.raisedAt || a.createdAt || a.updatedAt;
      if (typeof ts !== 'number') return false;
      if (fromMs !== null && Number.isFinite(fromMs) && ts < fromMs) return false;
      if (toMs !== null && Number.isFinite(toMs) && ts > toMs) return false;
      return true;
    });
    const criticalAlertCount = allAlerts.filter((a) => a.level === 'critical').length;

    // Event totals inside matching missions.
    let missionEventCount = 0;
    if (missions.length > 0) {
      const ids = missions.map((m) => m.mission_id);
      const ph = ids.map(() => '?').join(',');
      missionEventCount = Number(
        conn.prepare(`SELECT COUNT(*) AS n FROM mission_events WHERE mission_id IN (${ph})`).get(...ids)?.n || 0
      );
    }

    // Time-bucketed summary (daily or weekly) — never substitutes 0 for missing metrics.
    const bucketMap = new Map();
    const ensureBucket = (key) => {
      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          bucket: key,
          sampleCount: 0,
          missionCount: 0,
          missionTimeMs: 0,
          voltages: [],
          currents: [],
          ultrasonics: [],
          temps: [],
          leftDuties: [],
          rightDuties: [],
          rtts: [],
          aiFps: [],
          aiLatencies: [],
        });
      }
      return bucketMap.get(key);
    };

    for (const s of roverSamples) {
      const b = ensureBucket(bucketKeyForEpoch(s.epoch_ms, safeGran));
      b.sampleCount += 1;
      b.voltages.push(s.battery_voltage_v);
      b.currents.push(s.battery_current_a);
      b.ultrasonics.push(s.ultrasonic_cm);
      b.temps.push(s.temperature_c);
      b.leftDuties.push(s.motor_left_duty_pct);
      b.rightDuties.push(s.motor_right_duty_pct);
      b.rtts.push(s.rtt_ms);
    }
    for (const a of aiSamples) {
      const b = ensureBucket(bucketKeyForEpoch(a.epoch_ms, safeGran));
      b.aiFps.push(a.ai_fps);
      b.aiLatencies.push(a.ai_latency_ms);
    }
    for (const m of missions) {
      const b = ensureBucket(bucketKeyForEpoch(m.started_at_ms, safeGran));
      b.missionCount += 1;
      b.missionTimeMs += m.duration_ms != null ? m.duration_ms : Math.max(0, nowMs - m.started_at_ms);
    }

    const buckets = [...bucketMap.values()]
      .sort((a, b) => a.bucket.localeCompare(b.bucket))
      .map((b) => ({
        bucket: b.bucket,
        sampleCount: b.sampleCount,
        missionCount: b.missionCount,
        missionTimeMs: b.missionTimeMs,
        avgVoltageV: avgOf(b.voltages),
        avgCurrentA: avgOf(b.currents),
        avgUltrasonicCm: avgOf(b.ultrasonics),
        avgTempC: avgOf(b.temps),
        avgLeftDutyPct: avgOf(b.leftDuties),
        avgRightDutyPct: avgOf(b.rightDuties),
        avgRttMs: avgOf(b.rtts),
        avgAiFps: avgOf(b.aiFps),
        avgAiLatencyMs: avgOf(b.aiLatencies),
      }));

    const timeRange =
      roverSamples.length > 0
        ? { fromUtc: roverSamples[0].timestamp_utc, toUtc: roverSamples[roverSamples.length - 1].timestamp_utc }
        : { fromUtc: null, toUtc: null };

    const aiTimeRange =
      aiSamples.length > 0
        ? { fromUtc: aiSamples[0].timestamp_utc, toUtc: aiSamples[aiSamples.length - 1].timestamp_utc }
        : { fromUtc: null, toUtc: null };

    return {
      filters: {
        sourceMode: safeMode,
        granularity: safeGran,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
        missionId: safeMissionId || null,
      },
      dataAvailability: {
        simulatedRoverSamples: countRow('rover', 1),
        realRoverSamples: countRow('rover', 0),
        realAiSamples: countRow('ai', 0),
      },
      availableMissions: allMissionsForPicker,
      sourceLabel: safeMode === 'simulated' ? 'pretend-rover (Simulated)' : 'Real rover hardware',
      aiSourceLabel: 'ai/detector.py (Real local detector)',
      timeRange,
      aiTimeRange,
      totals: {
        missionCount: missions.length,
        missionTimeMs: missions.length > 0 ? missionTimeMs : null,
        uptimeS: latestUptimeS,
        alertCount: allAlerts.length,
        criticalAlertCount,
        disconnectCount,
        logEventCount: totalLogEvents,
        missionEventCount,
      },
      series: {
        rover: roverSamples.map((r) => ({
          epochMs: r.epoch_ms,
          timestampUtc: r.timestamp_utc,
          batteryVoltageV: finiteOrNull(r.battery_voltage_v),
          batteryCurrentA: finiteOrNull(r.battery_current_a),
          ultrasonicCm: finiteOrNull(r.ultrasonic_cm),
          temperatureC: finiteOrNull(r.temperature_c),
          motorLeftDutyPct: finiteOrNull(r.motor_left_duty_pct),
          motorRightDutyPct: finiteOrNull(r.motor_right_duty_pct),
          rttMs: finiteOrNull(r.rtt_ms),
          uptimeS: finiteOrNull(r.uptime_s),
          simulated: r.is_simulated === 1,
        })),
        ai: aiSamples.map((a) => ({
          epochMs: a.epoch_ms,
          timestampUtc: a.timestamp_utc,
          aiFps: finiteOrNull(a.ai_fps),
          aiLatencyMs: finiteOrNull(a.ai_latency_ms),
          simulated: a.is_simulated === 1,
        })),
      },
      buckets,
      missionReport: missions.map((m) => ({
        missionId: m.mission_id,
        title: m.title,
        status: m.status,
        operator: `${m.operator_username} (${m.operator_role})`,
        startedAtUtc: m.started_at_utc,
        endedAtUtc: m.ended_at_utc,
        durationMs: m.duration_ms,
        activeDurationMs: m.active_duration_ms,
        roverStopConfirmed: m.rover_stop_confirmed === null ? null : m.rover_stop_confirmed === 1,
        simulated: m.is_simulated === 1,
      })),
      systemHealthReport: {
        batteryVoltageMinV: minOf(roverSamples.map((r) => r.battery_voltage_v)),
        batteryVoltageMaxV: maxOf(roverSamples.map((r) => r.battery_voltage_v)),
        batteryCurrentAvgA: avgOf(roverSamples.map((r) => r.battery_current_a)),
        ultrasonicMinCm: minOf(roverSamples.map((r) => r.ultrasonic_cm)),
        tempMaxC: maxOf(roverSamples.map((r) => r.temperature_c)),
        rttAvgMs: avgOf(roverSamples.map((r) => r.rtt_ms)),
        rttMaxMs: maxOf(roverSamples.map((r) => r.rtt_ms)),
        aiFpsAvg: avgOf(aiSamples.map((a) => a.ai_fps)),
        aiLatencyAvgMs: avgOf(aiSamples.map((a) => a.ai_latency_ms)),
        disconnectCount,
        alertCount: allAlerts.length,
        latestUptimeS,
        roverSampleCount: roverSamples.length,
        aiSampleCount: aiSamples.length,
        simulated: safeMode === 'simulated',
      },
    };
  }

  function exportCsv(params) {
    const report = buildReport(params);
    const lines = [
      [
        'record_type',
        'source_mode',
        'timestamp_or_bucket',
        'battery_voltage_v',
        'battery_current_a',
        'ultrasonic_cm',
        'temperature_c',
        'motor_left_duty_pct',
        'motor_right_duty_pct',
        'rtt_ms',
        'uptime_s',
        'ai_fps',
        'ai_latency_ms',
        'detail',
        'simulated',
      ].map(escapeCsvCell).join(','),
    ];

    for (const r of report.series.rover) {
      lines.push(
        [
          'rover_sample',
          report.filters.sourceMode,
          r.timestampUtc,
          r.batteryVoltageV ?? '',
          r.batteryCurrentA ?? '',
          r.ultrasonicCm ?? '',
          r.temperatureC ?? '',
          r.motorLeftDutyPct ?? '',
          r.motorRightDutyPct ?? '',
          r.rttMs ?? '',
          r.uptimeS ?? '',
          '',
          '',
          report.sourceLabel,
          r.simulated ? 'true' : 'false',
        ].map(escapeCsvCell).join(',')
      );
    }

    for (const a of report.series.ai) {
      lines.push(
        [
          'ai_sample',
          'real_ai',
          a.timestampUtc,
          '', '', '', '', '', '', '', '',
          a.aiFps ?? '',
          a.aiLatencyMs ?? '',
          report.aiSourceLabel,
          a.simulated ? 'true' : 'false',
        ].map(escapeCsvCell).join(',')
      );
    }

    for (const m of report.missionReport) {
      lines.push(
        [
          'mission',
          report.filters.sourceMode,
          m.startedAtUtc,
          '', '', '', '', '', '', '', '', '', '',
          `${m.title} | status=${m.status} | operator=${m.operator} | duration_ms=${m.durationMs ?? ''}`,
          m.simulated ? 'true' : 'false',
        ].map(escapeCsvCell).join(',')
      );
    }

    return lines.join('\r\n');
  }

  return {
    startSampler,
    stopSampler,
    recordRoverSample,
    recordAiPerformanceSample,
    buildReport,
    exportCsv,
  };
}
