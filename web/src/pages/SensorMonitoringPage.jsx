import { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  BatteryCharging,
  CheckCircle2,
  ClockAlert,
  CloudOff,
  Compass,
  FlaskConical,
  HelpCircle,
  Radar,
  Thermometer,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { useAuth } from '../context/AuthContext';
import { EmptyBox } from '../components/StateBox';
import { MiniChart } from '../components/MiniChart';

function formatTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  const d = new Date(epochMs);
  return (
    d.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) + `.${String(d.getMilliseconds()).padStart(3, '0')}`
  );
}

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1000) return `${ageMs} ms ago`;
  return `${(ageMs / 1000).toFixed(1)} s ago`;
}

function SimBadge() {
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
      Simulated
    </span>
  );
}

/**
 * Distinct visual styles for all 5 sensor card states:
 * ok | warning | invalid | stale | disconnected | unavailable
 */
const STATUS_STYLE = {
  ok: {
    badge: 'OK',
    icon: CheckCircle2,
    card: 'border-border bg-surface text-ink',
    pill: 'border-accent bg-loading-bg text-loading-ink',
    note: null,
  },
  warning: {
    badge: 'Warning',
    icon: ClockAlert,
    card: 'border-stale-border bg-stale-bg text-stale-ink',
    pill: 'border-stale-border bg-surface text-stale-ink',
    note: 'Reading crossed a warning limit.',
  },
  invalid: {
    badge: 'Invalid',
    icon: AlertOctagon,
    card: 'border-error-border bg-error-bg text-error-ink',
    pill: 'border-error-border bg-surface text-error-ink',
    note: 'Sensor returned a faulted, invalid, or out-of-range reading.',
  },
  stale: {
    badge: 'Stale',
    icon: ClockAlert,
    card: 'border-stale-border border-2 bg-stale-bg text-stale-ink',
    pill: 'border-stale-border bg-surface text-stale-ink',
    note: 'Reading missed 3 updates (stale threshold reached).',
  },
  disconnected: {
    badge: 'Disconnected',
    icon: WifiOff,
    card: 'border-status-muted-border-800 border-2 bg-status-muted-bg-200 text-status-muted-ink-900',
    pill: 'border-status-muted-border-800 bg-surface text-status-muted-ink-900',
    note: 'Server or rover link is disconnected; live updates stopped.',
  },
  unavailable: {
    badge: 'Unavailable',
    icon: CloudOff,
    card: 'border-dashed border-status-muted-border-500 border-2 bg-status-muted-bg-100 text-status-muted-ink-700',
    pill: 'border-status-muted-border-500 bg-surface text-status-muted-ink-700',
    note: 'Sensor is not fitted or not reported by the rover.',
  },
  unknown: {
    badge: 'Unknown',
    icon: HelpCircle,
    card: 'border-dashed border-stale-border border-2 bg-stale-bg text-stale-ink',
    pill: 'border-stale-border bg-surface text-stale-ink',
    note: 'Sample timestamp missing — freshness cannot be verified.',
  },
};

function SensorCard({
  name,
  typeLabel,
  icon: SensorIcon,
  valueText,
  unit,
  status,
  statusNote,
  lastUpdateMs,
  ageMs,
  clockIsUptime = false,
  rawTimestamp = null,
  warningLimit,
  warningExplanation,
  supportsCalibration = false,
  calibrated = null,
  calibrationSteps = [],
  children,
}) {
  const st = STATUS_STYLE[status] || STATUS_STYLE.unavailable;
  const StatusIcon = st.icon;

  return (
    <article
      aria-label={`${name} (${typeLabel}) — ${st.badge}`}
      className={`flex flex-col justify-between rounded-lg border p-4 space-y-3 ${st.card}`}
    >
      <div className="space-y-3">
        {/* Title + status badge */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SensorIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold text-ink">{name}</h3>
              <p className="text-xs opacity-80">Type: {typeLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <SimBadge />
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${st.pill}`}
            >
              <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {st.badge}
            </span>
          </div>
        </div>

        {/* Reading Value */}
        <div className="rounded-md border border-current/20 bg-surface/80 px-3 py-2 text-ink">
          <p className="text-xs font-medium text-ink-muted">Current Value</p>
          <p className="font-mono text-2xl font-extrabold tracking-tight">
            {valueText}
            {unit && valueText !== 'Unavailable' && valueText !== 'Invalid' && (
              <span className="ml-1 text-sm font-semibold text-ink-muted">{unit}</span>
            )}
          </p>
        </div>

        {/* Status detail */}
        {(statusNote || st.note) && (
          <p className="text-xs font-medium">{statusNote || st.note}</p>
        )}

        {/* Warning limit & explanation */}
        {warningLimit && (
          <div className="rounded border border-current/20 bg-surface/60 px-2.5 py-2 text-xs text-ink">
            <p className="font-semibold">Warning limit: <span className="font-mono">{warningLimit}</span></p>
            <p className="mt-0.5 text-ink-muted">{warningExplanation}</p>
          </div>
        )}

        {/* Chart or Event List */}
        {children}

        {/* Calibration (ONLY rendered if sensor supports it) */}
        {supportsCalibration && (
          <div className="rounded border border-current/25 bg-surface/75 p-3 text-xs text-ink space-y-1.5">
            <p className="flex items-center gap-1.5 font-bold">
              <Wrench className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              Calibration Status:{' '}
              <span className="font-mono">
                {calibrated === true
                  ? 'Calibrated'
                  : calibrated === false
                    ? 'Calibration needed'
                    : 'Unknown'}
              </span>
            </p>
            {calibrationSteps.length > 0 && (
              <ol className="list-decimal space-y-1 pl-4 text-ink-muted">
                {calibrationSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>

      {/* Last updated */}
      <p className="border-t border-current/20 pt-2 font-mono text-[11px] opacity-85">
        Last updated:{' '}
        {lastUpdateMs
          ? `${formatTime(lastUpdateMs)} (${formatAge(ageMs)})${clockIsUptime && rawTimestamp != null ? ` · uptime ${(rawTimestamp / 1000).toFixed(1)}s` : ''}`
          : 'Unknown'}
      </p>
    </article>
  );
}

export function SensorMonitoringPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const conn = useRoverConnection();
  const [simStatus, setSimStatus] = useState(null);

  const sensorMeta = conn.getStreamMeta('sensors');
  const ultraMeta = conn.getSensorMeta('ultrasonic');
  const irMeta = conn.getSensorMeta('ir');
  const gpsMeta = conn.getSensorMeta('gps');
  const tempMeta = conn.getSensorMeta('temperature');
  const batMeta = conn.getStreamMeta('battery');
  const disconnected =
    conn.connectionState !== 'connected' || conn.roverLinkState !== 'connected';

  const fetchSimStatus = useCallback(async () => {
    if (!IS_SIMULATED || !isAdmin) {
      setSimStatus(null);
      return;
    }
    try {
      const res = await fetch('/api/sim/status', { credentials: 'same-origin' });
      if (res.ok) {
        const d = await res.json();
        setSimStatus(d?.simulated ? d : null);
      }
    } catch {
      // ignore if sim API not running
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchSimStatus();
  }, [fetchSimStatus]);

  async function toggleSimFault(key) {
    if (!isAdmin) return;
    const next = !(simStatus?.faults?.[key] ?? false);
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: next }),
      });
      if (res.ok) setSimStatus(await res.json());
    } catch {
      // ignore
    }
  }

  const sData = sensorMeta.entry?.data;
  const bData = batMeta.entry?.data;

  const ultra = sData?.range_sensors?.find((r) => r.type === 'ultrasonic') || null;
  const ir = sData?.range_sensors?.find((r) => r.type === 'ir') || null;
  const tempC = sData?.environment?.temp_c ?? null;
  const voltageV = bData?.voltage_v ?? null;
  const imu = sData?.imu ?? null;
  const gps = sData?.gps ?? null;

  function resolveStatus({ present, valid = true, isFault = false, isWarning = false, meta }) {
    if (disconnected) return 'disconnected';
    if (!present || !meta.entry) return 'unavailable';
    if (meta.freshnessUnknown) return 'unknown';
    if (meta.stale) return 'stale';
    if (isFault || !valid) return 'invalid';
    if (isWarning) return 'warning';
    return 'ok';
  }

  const ultraStatus = resolveStatus({
    present: Boolean(ultra),
    valid: Boolean(ultra?.valid),
    isFault: ultra?.status === 'fault' || ultra?.status === 'timeout' || ultra?.status === 'out_of_range' || ultra?.distance_m == null,
    isWarning: typeof ultra?.distance_m === 'number' && ultra.distance_m < 0.5,
    meta: ultraMeta,
  });

  const irStatus = resolveStatus({
    present: Boolean(ir),
    valid: Boolean(ir?.valid),
    isFault: ir?.status !== 'ok' || (ir?.distance_m !== 0 && ir?.distance_m !== 1),
    isWarning: ir?.distance_m === 0,
    meta: irMeta,
  });

  const tempStatus = resolveStatus({
    present: tempC !== null,
    valid: typeof tempC === 'number' && Number.isFinite(tempC),
    isFault: typeof tempC === 'number' && (tempC < -40 || tempC > 125),
    isWarning: typeof tempC === 'number' && tempC > 45,
    meta: tempMeta,
  });

  const voltStatus = resolveStatus({
    present: voltageV !== null,
    valid: typeof voltageV === 'number' && Number.isFinite(voltageV),
    isFault: typeof voltageV === 'number' && (voltageV <= 0 || voltageV > 100),
    isWarning: Boolean(bData?.low_voltage_warning) || (typeof voltageV === 'number' && voltageV < 11.1),
    meta: batMeta,
  });

  const gpsStatus = gps
    ? resolveStatus({
        present: true,
        valid: gps.fix_type !== 'none',
        isFault: false,
        isWarning: gps.fix_type === '2d',
        meta: gpsMeta,
      })
    : null;

  const imuStatus = imu
    ? resolveStatus({
        present: true,
        valid: imu.calibrated !== null,
        isFault: false,
        isWarning: imu.calibrated === false,
        meta: sensorMeta,
      })
    : null;

  // Collect active sensor error / warning alerts
  const sensorAlerts = [];
  if (ultraStatus === 'invalid') sensorAlerts.push({ sensor: 'Front Ultrasonic', level: 'error', msg: 'Invalid or faulted distance reading (SENSOR_FAULT).' });
  if (ultraStatus === 'warning') sensorAlerts.push({ sensor: 'Front Ultrasonic', level: 'warning', msg: `Obstacle within ${ultra?.distance_m} m (< 0.50 m warning limit).` });
  if (irStatus === 'invalid') sensorAlerts.push({ sensor: 'Front IR Edge Sensor', level: 'error', msg: `Invalid IR state (${ir?.status}).` });
  if (irStatus === 'warning') sensorAlerts.push({ sensor: 'Front IR Edge Sensor', level: 'warning', msg: 'IR sensor triggered (obstacle or edge detected).' });
  if (tempStatus === 'invalid') sensorAlerts.push({ sensor: 'Temperature Sensor', level: 'error', msg: 'Temperature reading out of valid bounds.' });
  if (tempStatus === 'warning') sensorAlerts.push({ sensor: 'Temperature Sensor', level: 'warning', msg: `Temperature ${tempC} °C exceeds 45 °C warning limit.` });
  if (voltStatus === 'invalid') sensorAlerts.push({ sensor: 'Battery Voltage', level: 'error', msg: 'Invalid battery voltage reading.' });
  if (voltStatus === 'warning') sensorAlerts.push({ sensor: 'Battery Voltage', level: 'warning', msg: `Low battery voltage: ${voltageV} V (< 11.1 V illustrative limit).` });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-2xl font-bold tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-sm text-ink-muted">
              One card per installed sensor with distinct Unavailable, Disconnected, Invalid, and Stale states.
            </p>
          </div>
        </div>

        {/* Quick simulated sensor test buttons */}
        {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 text-xs font-semibold text-stale-ink">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Test:
            </span>
            <button
              type="button"
              onClick={() => toggleSimFault('brokenSensor')}
              className="rounded border border-error-border bg-error-bg px-2.5 py-1 text-xs font-bold text-error-ink cursor-pointer"
            >
              Ultrasonic Fault: {simStatus.faults?.brokenSensor ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => toggleSimFault('irTriggered')}
              className="rounded border border-stale-border bg-stale-bg px-2.5 py-1 text-xs font-bold text-stale-ink cursor-pointer"
            >
              IR Trigger: {simStatus.faults?.irTriggered ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => toggleSimFault('lowBattery')}
              className="rounded border border-stale-border bg-stale-bg px-2.5 py-1 text-xs font-bold text-stale-ink cursor-pointer"
            >
              Low Battery: {simStatus.faults?.lowBattery ? 'ON' : 'OFF'}
            </button>
          </div>
        )}
      </div>

      {/* Distinct state legend */}
      <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Sensor state legend">
        <span className="font-semibold text-ink-muted">States:</span>
        {['ok', 'warning', 'invalid', 'stale', 'unknown', 'disconnected', 'unavailable'].map((key) => {
          const st = STATUS_STYLE[key];
          const StIcon = st.icon;
          return (
            <span
              key={key}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-bold uppercase ${st.pill}`}
            >
              <StIcon className="h-3 w-3" aria-hidden="true" />
              {st.badge}
            </span>
          );
        })}
      </div>

      {/* Sensor Error / Warning Alerts */}
      {sensorAlerts.length > 0 && (
        <section
          role="alert"
          aria-live="assertive"
          className="rounded-lg border-2 border-error-border bg-error-bg p-4 text-error-ink space-y-2"
        >
          <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide">
            <AlertOctagon className="h-4.5 w-4.5" aria-hidden="true" />
            Active Sensor Alerts ({sensorAlerts.length})
          </h2>
          <ul className="space-y-1 text-xs">
            {sensorAlerts.map((a) => (
              <li key={`${a.sensor}-${a.msg}`}>
                <strong>{a.sensor}:</strong> {a.msg}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* One card per installed sensor */}
      <section aria-label="Installed sensor cards" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* 1. Ultrasonic */}
        <SensorCard
          name="Front Ultrasonic"
          typeLabel="Ultrasonic"
          icon={Radar}
          valueText={
            ultraStatus === 'invalid'
              ? 'Invalid'
              : ultra?.distance_m != null
                ? String(ultra.distance_m)
                : 'Unavailable'
          }
          unit="m"
          status={ultraStatus}
          statusNote={
            ultraStatus === 'unknown'
              ? 'Sample timestamp (updated_at_ms.ultrasonic) missing — freshness cannot be verified.'
              : ultraStatus === 'stale'
                ? `No fresh update received within ${(ultraMeta.staleAfterMs ?? 2000) / 1000} seconds (rate: 100 ms).`
                : null
          }
          lastUpdateMs={ultraMeta.displayTimestamp}
          ageMs={ultraMeta.ageMs}
          clockIsUptime={ultraMeta.clockIsUptime}
          rawTimestamp={ultraMeta.rawTimestamp}
          warningLimit="< 0.50 m"
          warningExplanation="Alerts operator when an obstacle enters the caution zone (valid range: 0.05–4.0 m)."
        >
          <MiniChart
            title="Ultrasonic Distance"
            samples={conn.history.sensor}
            valueKey="value"
            unit="m"
            source="rover"
            freshnessLabel={ultraMeta.entry ? formatAge(ultraMeta.ageMs) : 'Unavailable'}
            lastUpdatedAt={ultraMeta.timestamp}
            stale={ultraMeta.stale}
            strokeColor="var(--color-chart-2)"
          />
        </SensorCard>

        {/* 2. IR (on/off sensor with event list) */}
        <SensorCard
          name="Front IR Edge Sensor"
          typeLabel="IR (On/Off)"
          icon={Radar}
          valueText={
            irStatus === 'invalid'
              ? 'Invalid'
              : !ir
                ? 'Unavailable'
                : ir.distance_m === 0
                  ? 'ON (Triggered)'
                  : 'OFF (Clear)'
          }
          unit=""
          status={irStatus}
          statusNote={
            irStatus === 'unknown'
              ? 'Sample timestamp (updated_at_ms.ir) missing — freshness cannot be verified.'
              : irStatus === 'stale'
                ? `No fresh update received within ${(irMeta.staleAfterMs ?? 3000) / 1000} seconds (rate: on change + 1 s).`
                : null
          }
          lastUpdateMs={irMeta.displayTimestamp}
          ageMs={irMeta.ageMs}
          clockIsUptime={irMeta.clockIsUptime}
          rawTimestamp={irMeta.rawTimestamp}
          warningLimit="State = ON (Triggered)"
          warningExplanation="Digital obstacle/edge trip. Inspect path immediately when triggered."
          supportsCalibration
          calibrated={null}
          calibrationSteps={[
            'Place the rover in front of a target surface at the desired trigger distance.',
            'Turn the sensor potentiometer slowly until the onboard trigger LED flips ON.',
            'Move the target away and verify the reading switches back to OFF (Clear).',
          ]}
        >
          <div className="space-y-1.5">
            <h4 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
              IR On/Off Event List
            </h4>
            {conn.history.irEvents.length === 0 ? (
              <EmptyBox compact title="No IR events yet" description="Waiting for IR state changes." />
            ) : (
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded border border-current/20 bg-surface p-2 text-xs font-mono text-ink">
                {conn.history.irEvents.map((ev) => (
                  <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={
                        ev.state === 'triggered'
                          ? 'font-bold text-stale-ink'
                          : ev.state === 'invalid'
                            ? 'font-bold text-error-ink'
                            : 'text-ink'
                      }
                    >
                      {ev.detail}
                    </span>
                    <span className="text-ink-muted">{formatTime(ev.timestamp)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SensorCard>

        {/* 3. Temperature */}
        <SensorCard
          name="Enclosure Temperature"
          typeLabel="Temperature"
          icon={Thermometer}
          valueText={
            tempStatus === 'invalid'
              ? 'Invalid'
              : tempC != null
                ? String(tempC)
                : 'Unavailable'
          }
          unit="°C"
          status={tempStatus}
          statusNote={
            tempStatus === 'unknown'
              ? 'Sample timestamp (updated_at_ms.temperature) missing — freshness cannot be verified.'
              : tempStatus === 'stale'
                ? `No fresh update received within ${(tempMeta.staleAfterMs ?? 6000) / 1000} seconds (rate: 2 s).`
                : null
          }
          lastUpdateMs={tempMeta.displayTimestamp}
          ageMs={tempMeta.ageMs}
          clockIsUptime={tempMeta.clockIsUptime}
          rawTimestamp={tempMeta.rawTimestamp}
          warningLimit="> 45.0 °C"
          warningExplanation="High electronics temperature risks throttling or hardware damage (final limit TBD)."
        >
          <MiniChart
            title="Temperature"
            samples={conn.history.temperature}
            valueKey="value"
            unit="°C"
            source="rover"
            freshnessLabel={tempMeta.entry ? formatAge(tempMeta.ageMs) : 'Unavailable'}
            lastUpdatedAt={tempMeta.timestamp}
            stale={tempMeta.stale}
            strokeColor="var(--color-chart-4)"
          />
        </SensorCard>

        {/* 4. Battery Voltage */}
        <SensorCard
          name="Main Battery Voltage"
          typeLabel="Battery Voltage"
          icon={BatteryCharging}
          valueText={
            voltStatus === 'invalid'
              ? 'Invalid'
              : voltageV != null
                ? String(voltageV)
                : 'Unavailable'
          }
          unit="V"
          status={voltStatus}
          statusNote={voltStatus === 'stale' ? `No fresh update received within ${(batMeta.staleAfterMs ?? 3000) / 1000} seconds (rate: 1 s).` : null}
          lastUpdateMs={batMeta.entry?.timestamp}
          ageMs={batMeta.ageMs}
          warningLimit="< 11.1 V (illustrative)"
          warningExplanation="Low pack voltage risks brownouts or cell damage. Exact cutoff TBD after battery selection in docs/parts-list.md."
        >
          <MiniChart
            title="Battery Voltage"
            samples={conn.history.battery}
            valueKey="value"
            unit="V"
            source="rover"
            freshnessLabel={batMeta.entry ? formatAge(batMeta.ageMs) : 'Unavailable'}
            lastUpdatedAt={batMeta.entry?.timestamp ?? null}
            stale={batMeta.stale}
            strokeColor="var(--color-chart-1)"
          />
        </SensorCard>

        {/* 5. GPS (shown when reported; updates every 1 s, stale after 3 s) */}
        {gps && (
          <SensorCard
            name="GPS Receiver"
            typeLabel="GPS (1 s cadence)"
            icon={Compass}
            valueText={
              gps.lat_deg != null && gps.lon_deg != null
                ? `${gps.lat_deg.toFixed(4)}, ${gps.lon_deg.toFixed(4)}`
                : 'Unavailable'
            }
            unit=""
            status={gpsStatus}
            statusNote={
              gpsStatus === 'unknown'
                ? 'Sample timestamp (updated_at_ms.gps) missing — freshness cannot be verified.'
                : gpsStatus === 'stale'
                  ? `No fresh update received within ${(gpsMeta.staleAfterMs ?? 3000) / 1000} seconds (rate: 1 s).`
                  : `Fix: ${gps.fix_type || 'Unknown'} · Satellites: ${gps.satellites ?? 'Unknown'}`
            }
            lastUpdateMs={gpsMeta.displayTimestamp}
            ageMs={gpsMeta.ageMs}
            clockIsUptime={gpsMeta.clockIsUptime}
            rawTimestamp={gpsMeta.rawTimestamp}
          />
        )}

        {/* 6. Optional IMU card (shown only when installed — demonstrates calibration) */}
        {imu && (
          <SensorCard
            name="Onboard IMU"
            typeLabel="IMU (Orientation)"
            icon={Compass}
            valueText={`R ${imu.roll_deg ?? '?'}° / P ${imu.pitch_deg ?? '?'}° / Y ${imu.yaw_deg ?? '?'}°`}
            unit=""
            status={imuStatus}
            lastUpdateMs={sensorMeta.entry?.timestamp}
            ageMs={sensorMeta.ageMs}
            supportsCalibration
            calibrated={imu.calibrated}
            calibrationSteps={[
              'Place the rover on a flat, level surface and keep it completely still.',
              'Ensure motors are stopped (Standby mode) to avoid vibration.',
              'Run IMU calibration routine (Phase 16/firmware TBD) until Calibrated turns true.',
            ]}
          />
        )}
      </section>
    </div>
  );
}
