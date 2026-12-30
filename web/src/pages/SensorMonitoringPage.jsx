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
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  convertDistance,
  convertTemperature,
  distanceUnitLabel,
  formatSettingTime,
  temperatureUnitLabel,
} from '../lib/settingsFormat';
import { EmptyBox } from '../components/StateBox';
import { MiniChart } from '../components/MiniChart';

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
}

function SimBadge() {
  const { isSimulated } = useRoverConnection();
  if (!isSimulated) return null;
  return (
    <span className="sx-badge-lavender inline-flex items-center px-2.5 py-0.5 text-[12px] font-semibold">
      Simulated
    </span>
  );
}

/**
 * Distinct visual styles for all sensor card states:
 * ok | warning | invalid | stale | unknown | disconnected | unavailable
 */
const STATUS_STYLE = {
  ok: {
    badge: 'OK',
    icon: CheckCircle2,
    card: 'sx-card text-ink',
    pill: 'sx-badge-live',
    note: null,
  },
  warning: {
    badge: 'Warning',
    icon: ClockAlert,
    card: 'rounded-2xl border border-stale-border bg-stale-bg text-stale-ink shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]',
    pill: 'sx-badge-stale',
    note: 'Reading crossed a warning limit.',
  },
  invalid: {
    badge: 'Invalid',
    icon: AlertOctagon,
    card: 'rounded-2xl border-2 border-danger-solid bg-error-bg text-error-ink shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]',
    pill: 'rounded-full border border-danger-solid bg-surface text-danger-ink-strong',
    note: 'Sensor returned a faulted, invalid, or out-of-range reading.',
  },
  stale: {
    badge: 'Stale',
    icon: ClockAlert,
    card: 'rounded-2xl border-2 border-stale-border bg-stale-bg text-stale-ink shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]',
    pill: 'sx-badge-stale',
    note: 'Reading missed 3 updates and may be out of date.',
  },
  disconnected: {
    badge: 'Disconnected',
    icon: WifiOff,
    card: 'rounded-2xl border-2 border-ink bg-unavailable-bg text-ink shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]',
    pill: 'sx-badge-offline',
    note: 'Server or rover link is disconnected; live updates stopped.',
  },
  unavailable: {
    badge: 'Unavailable',
    icon: CloudOff,
    card: 'rounded-2xl border-2 border-dashed border-border-strong bg-unavailable-bg text-ink-muted',
    pill: 'rounded-full border border-border-strong bg-surface text-ink-muted',
    note: 'Sensor is not fitted or not reported by the rover.',
  },
  unknown: {
    badge: 'Unknown',
    icon: HelpCircle,
    card: 'rounded-2xl border-2 border-dashed border-stale-border bg-stale-bg text-stale-ink',
    pill: 'sx-badge-stale',
    note: 'Sample time missing — freshness cannot be verified.',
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
  dateTimeFormat,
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
      className={`flex flex-col justify-between p-6 space-y-4 ${st.card}`}
    >
      <div className="space-y-4">
        {/* Title + status badge */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-accent">
              <SensorIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display truncate text-[22px] font-bold leading-tight text-ink">{name}</h3>
              <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">{typeLabel}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SimBadge />
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${st.pill}`}
            >
              <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {st.badge}
            </span>
          </div>
        </div>

        {/* Reading Value */}
        <div className="rounded-xl border border-border bg-surface/90 px-4 py-3 text-ink">
          <p className="sx-section-label">Current Value</p>
          <p className="font-display mt-1 text-[28px] font-bold leading-tight tabular-nums">
            {valueText}
            {unit && valueText !== 'Unavailable' && valueText !== 'Invalid' && (
              <span className="ml-1.5 font-sans text-[15px] font-medium text-ink-muted">{unit}</span>
            )}
          </p>
        </div>

        {/* Status detail */}
        {(statusNote || st.note) && (
          <p className="text-[13px] font-medium">{statusNote || st.note}</p>
        )}

        {/* Warning limit & explanation */}
        {warningLimit && (
          <div className="rounded-xl border border-border bg-surface/75 px-4 py-3 text-[13px] text-ink">
            <p className="font-semibold">Warning limit: <span className="tabular-nums">{warningLimit}</span></p>
            <p className="mt-1 text-ink-muted">{warningExplanation}</p>
          </div>
        )}

        {/* Chart or Event List */}
        {children}

        {/* Calibration (ONLY rendered if sensor supports it) */}
        {supportsCalibration && (
          <div className="rounded-xl border border-border bg-surface/80 p-4 text-[13px] text-ink space-y-2">
            <p className="flex items-center gap-2 font-semibold">
              <Wrench className="h-4 w-4 text-accent" aria-hidden="true" />
              Calibration Status:{' '}
              <span>
                {calibrated === true
                  ? 'Calibrated'
                  : calibrated === false
                    ? 'Calibration needed'
                    : 'Unknown'}
              </span>
            </p>
            {calibrationSteps.length > 0 && (
              <ol className="list-decimal space-y-1 pl-5 text-ink-muted">
                {calibrationSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>

      {/* Last updated */}
      <p className="border-t border-border pt-3 text-[12px] text-ink-muted tabular-nums">
        Last updated:{' '}
        {lastUpdateMs
          ? `${formatSettingTime(lastUpdateMs, dateTimeFormat)} (${formatAge(ageMs)})${clockIsUptime && rawTimestamp != null ? ` · uptime ${(rawTimestamp / 1000).toFixed(1)} s` : ''}`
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
  const { settings } = useSettings();
  const [simStatus, setSimStatus] = useState(null);
  const batteryLimits = settings.battery || { lowVoltageV: 11.1, criticalVoltageV: 10.5 };
  const sensorLimits = settings.sensors || {
    ultrasonicWarnM: 0.5,
    ultrasonicCritM: 0.25,
    tempWarnC: 45,
    tempCritC: 60,
    distanceUnit: 'm',
    tempUnit: 'C',
  };
  const dtFmt = settings.general;
  const distUnit = sensorLimits.distanceUnit || 'm';
  const distLbl = distanceUnitLabel(distUnit);
  const tUnit = sensorLimits.tempUnit || 'C';
  const tLbl = temperatureUnitLabel(tUnit);

  const sensorMeta = conn.getStreamMeta('sensors');
  const ultraMeta = conn.getSensorMeta('ultrasonic');
  const irMeta = conn.getSensorMeta('ir');
  const gpsMeta = conn.getSensorMeta('gps');
  const tempMeta = conn.getSensorMeta('temperature');
  const batMeta = conn.getStreamMeta('battery');
  const disconnected =
    conn.connectionState !== 'connected' || conn.roverLinkState !== 'connected';

  const fetchSimStatus = useCallback(async () => {
    if (!conn.isSimulated || !isAdmin) {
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
  }, [conn.isSimulated, isAdmin]);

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
    isWarning: typeof ultra?.distance_m === 'number' && ultra.distance_m < sensorLimits.ultrasonicWarnM,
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
    isWarning: typeof tempC === 'number' && tempC > sensorLimits.tempWarnC,
    meta: tempMeta,
  });

  const voltStatus = resolveStatus({
    present: voltageV !== null,
    valid: typeof voltageV === 'number' && Number.isFinite(voltageV),
    isFault: typeof voltageV === 'number' && (voltageV <= 0 || voltageV > 100),
    isWarning:
      Boolean(bData?.low_voltage_warning) ||
      (typeof voltageV === 'number' && voltageV < batteryLimits.lowVoltageV),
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
  if (ultraStatus === 'invalid') sensorAlerts.push({ sensor: 'Front Ultrasonic', level: 'error', msg: 'Invalid or faulted distance reading.' });
  if (ultraStatus === 'warning') {
    const crit = typeof ultra?.distance_m === 'number' && ultra.distance_m < sensorLimits.ultrasonicCritM;
    sensorAlerts.push({
      sensor: 'Front Ultrasonic',
      level: crit ? 'error' : 'warning',
      msg: `Obstacle within ${convertDistance(ultra?.distance_m, distUnit)} ${distLbl} (< ${convertDistance(crit ? sensorLimits.ultrasonicCritM : sensorLimits.ultrasonicWarnM, distUnit)} ${distLbl} ${crit ? 'critical' : 'warning'} limit).`,
    });
  }
  if (irStatus === 'invalid') sensorAlerts.push({ sensor: 'Front IR Edge Sensor', level: 'error', msg: `Invalid IR state (${ir?.status}).` });
  if (irStatus === 'warning') sensorAlerts.push({ sensor: 'Front IR Edge Sensor', level: 'warning', msg: 'IR sensor triggered (obstacle or edge detected).' });
  if (tempStatus === 'invalid') sensorAlerts.push({ sensor: 'Temperature Sensor', level: 'error', msg: 'Temperature reading out of valid bounds.' });
  if (tempStatus === 'warning') {
    const crit = typeof tempC === 'number' && tempC > sensorLimits.tempCritC;
    sensorAlerts.push({
      sensor: 'Temperature Sensor',
      level: crit ? 'error' : 'warning',
      msg: `Temperature ${convertTemperature(tempC, tUnit)} ${tLbl} exceeds ${convertTemperature(crit ? sensorLimits.tempCritC : sensorLimits.tempWarnC, tUnit)} ${tLbl} ${crit ? 'critical' : 'warning'} limit.`,
    });
  }
  if (voltStatus === 'invalid') sensorAlerts.push({ sensor: 'Battery Voltage', level: 'error', msg: 'Invalid battery voltage reading.' });
  if (voltStatus === 'warning') {
    const isCritical = typeof voltageV === 'number' && voltageV < batteryLimits.criticalVoltageV;
    sensorAlerts.push({
      sensor: 'Battery Voltage',
      level: isCritical ? 'error' : 'warning',
      msg: `${isCritical ? 'Critical' : 'Low'} battery voltage: ${voltageV} V (below saved ${isCritical ? `${batteryLimits.criticalVoltageV} V critical` : `${batteryLimits.lowVoltageV} V low`} limit).`,
    });
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-[15px] text-ink-muted">
              One card per installed sensor with clear status labels.
            </p>
          </div>
        </div>

        {/* Quick simulated sensor test buttons */}
        {conn.isSimulated && isAdmin && simStatus?.simulated === true && (
          <div className="sx-card-pink flex flex-wrap items-center gap-2 px-4 py-3">
            <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink">
              <FlaskConical className="h-4 w-4 text-accent" aria-hidden="true" />
              Test
            </span>
            <button
              type="button"
              onClick={() => toggleSimFault('brokenSensor')}
              className={`min-h-11 rounded-full border px-4 py-2 text-[13px] font-semibold cursor-pointer ${
                simStatus.faults?.brokenSensor
                  ? 'border-danger-solid bg-danger-solid text-on-solid'
                  : 'border-soft-pink-border bg-surface text-ink hover:bg-soft-purple/40'
              }`}
            >
              Ultrasonic Fault: {simStatus.faults?.brokenSensor ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => toggleSimFault('irTriggered')}
              className={`min-h-11 rounded-full border px-4 py-2 text-[13px] font-semibold cursor-pointer ${
                simStatus.faults?.irTriggered
                  ? 'border-stale-border bg-stale-bg text-stale-ink'
                  : 'border-soft-pink-border bg-surface text-ink hover:bg-soft-purple/40'
              }`}
            >
              IR Trigger: {simStatus.faults?.irTriggered ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => toggleSimFault('lowBattery')}
              className={`min-h-11 rounded-full border px-4 py-2 text-[13px] font-semibold cursor-pointer ${
                simStatus.faults?.lowBattery
                  ? 'border-stale-border bg-stale-bg text-stale-ink'
                  : 'border-soft-pink-border bg-surface text-ink hover:bg-soft-purple/40'
              }`}
            >
              Low Battery: {simStatus.faults?.lowBattery ? 'ON' : 'OFF'}
            </button>
          </div>
        )}
      </div>

      {/* Distinct state legend */}
      <div className="sx-card flex flex-wrap items-center gap-2 px-4 py-3 text-[12px]" aria-label="Sensor state legend">
        <span className="sx-section-label mr-1">States</span>
        {['ok', 'warning', 'invalid', 'stale', 'unknown', 'disconnected', 'unavailable'].map((key) => {
          const st = STATUS_STYLE[key];
          const StIcon = st.icon;
          return (
            <span
              key={key}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${st.pill}`}
            >
              <StIcon className="h-3.5 w-3.5" aria-hidden="true" />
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
          className="rounded-2xl border-2 border-danger-solid bg-error-bg p-5 text-error-ink space-y-2"
        >
          <h2 className="flex items-center gap-2 font-display text-[18px] font-bold">
            <AlertOctagon className="h-5 w-5 text-danger-ink-strong" aria-hidden="true" />
            Active Sensor Alerts ({sensorAlerts.length})
          </h2>
          <ul className="space-y-1 text-[14px]">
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
                ? String(convertDistance(ultra.distance_m, distUnit))
                : 'Unavailable'
          }
          unit={distLbl}
          status={ultraStatus}
          statusNote={
            ultraStatus === 'unknown'
              ? 'Sample time missing — freshness cannot be verified.'
              : ultraStatus === 'stale'
                ? `No fresh update received within ${(ultraMeta.staleAfterMs ?? 2000) / 1000} seconds.`
                : null
          }
          lastUpdateMs={ultraMeta.displayTimestamp}
          ageMs={ultraMeta.ageMs}
          clockIsUptime={ultraMeta.clockIsUptime}
          rawTimestamp={ultraMeta.rawTimestamp}
          dateTimeFormat={dtFmt}
          warningLimit={`< ${convertDistance(sensorLimits.ultrasonicWarnM, distUnit)} ${distLbl} (crit < ${convertDistance(sensorLimits.ultrasonicCritM, distUnit)} ${distLbl})`}
          warningExplanation="Using saved warning limits from Settings (valid range: 0.05–4.0 m)."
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
            strokeColor="var(--color-accent)"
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
              ? 'Sample time missing — freshness cannot be verified.'
              : irStatus === 'stale'
                ? `No fresh update received within ${(irMeta.staleAfterMs ?? 3000) / 1000} seconds.`
                : null
          }
          lastUpdateMs={irMeta.displayTimestamp}
          ageMs={irMeta.ageMs}
          clockIsUptime={irMeta.clockIsUptime}
          rawTimestamp={irMeta.rawTimestamp}
          dateTimeFormat={dtFmt}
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
          <div className="space-y-2">
            <h4 className="sx-section-label">
              IR On/Off Event List
            </h4>
            {conn.history.irEvents.length === 0 ? (
              <EmptyBox compact title="No IR events yet" description="Waiting for IR state changes." />
            ) : (
              <ul className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-surface p-3 text-[13px] text-ink">
                {conn.history.irEvents.map((ev) => (
                  <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={
                        ev.state === 'triggered'
                          ? 'font-semibold text-stale-ink'
                          : ev.state === 'invalid'
                            ? 'font-semibold text-error-ink'
                            : 'text-ink'
                      }
                    >
                      {ev.detail}
                    </span>
                    <span className="text-[12px] text-ink-muted tabular-nums">{formatSettingTime(ev.timestamp, dtFmt)}</span>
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
                ? String(convertTemperature(tempC, tUnit))
                : 'Unavailable'
          }
          unit={tLbl}
          status={tempStatus}
          statusNote={
            tempStatus === 'unknown'
              ? 'Sample time missing — freshness cannot be verified.'
              : tempStatus === 'stale'
                ? `No fresh update received within ${(tempMeta.staleAfterMs ?? 6000) / 1000} seconds.`
                : null
          }
          lastUpdateMs={tempMeta.displayTimestamp}
          ageMs={tempMeta.ageMs}
          clockIsUptime={tempMeta.clockIsUptime}
          rawTimestamp={tempMeta.rawTimestamp}
          dateTimeFormat={dtFmt}
          warningLimit={`> ${convertTemperature(sensorLimits.tempWarnC, tUnit)} ${tLbl} (crit > ${convertTemperature(sensorLimits.tempCritC, tUnit)} ${tLbl})`}
          warningExplanation="Using saved temperature warning limits from Settings."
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
            strokeColor="var(--color-accent)"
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
          statusNote={voltStatus === 'stale' ? `No fresh update received within ${(batMeta.staleAfterMs ?? 3000) / 1000} seconds.` : null}
          lastUpdateMs={batMeta.entry?.timestamp}
          ageMs={batMeta.ageMs}
          dateTimeFormat={dtFmt}
          warningLimit={`< ${batteryLimits.lowVoltageV} V (critical < ${batteryLimits.criticalVoltageV} V)`}
          warningExplanation="Using saved battery warning limits from Battery & Power settings."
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
            strokeColor="var(--color-accent)"
          />
        </SensorCard>

        {/* 5. GPS (shown when reported; updates every 1 s, stale after 3 s) */}
        {gps && (
          <SensorCard
            name="GPS Receiver"
            typeLabel="GPS"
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
                ? 'Sample time missing — freshness cannot be verified.'
                : gpsStatus === 'stale'
                  ? `No fresh update received within ${(gpsMeta.staleAfterMs ?? 3000) / 1000} seconds.`
                  : `Fix: ${gps.fix_type || 'Unknown'} · Satellites: ${gps.satellites ?? 'Unknown'}`
            }
            lastUpdateMs={gpsMeta.displayTimestamp}
            ageMs={gpsMeta.ageMs}
            clockIsUptime={gpsMeta.clockIsUptime}
            rawTimestamp={gpsMeta.rawTimestamp}
            dateTimeFormat={dtFmt}
          />
        )}

        {/* 6. Optional IMU card (shown only when installed — demonstrates calibration) */}
        {imu && (
          <SensorCard
            name="Onboard IMU"
            typeLabel="IMU (Orientation)"
            icon={Compass}
            valueText={`R ${imu.roll_deg != null ? `${imu.roll_deg}°` : 'Unknown'} / P ${imu.pitch_deg != null ? `${imu.pitch_deg}°` : 'Unknown'} / Y ${imu.yaw_deg != null ? `${imu.yaw_deg}°` : 'Unknown'}`}
            unit=""
            status={imuStatus}
            lastUpdateMs={sensorMeta.entry?.timestamp}
            ageMs={sensorMeta.ageMs}
            dateTimeFormat={dtFmt}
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
