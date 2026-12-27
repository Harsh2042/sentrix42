import { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  BatteryCharging,
  BatteryWarning,
  FlaskConical,
  PlugZap,
  RotateCcw,
  Settings,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { EmptyBox, ErrorBox, StaleBox, UnavailableBox } from '../components/StateBox';
import { MiniChart } from '../components/MiniChart';
import { formatStaleLabel } from '../lib/telemetryRates';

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

export function BatteryPowerPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const conn = useRoverConnection();
  const isAdmin = user?.role === 'Admin';

  const [limits, setLimits] = useState({
    lowVoltageV: 11.1,
    criticalVoltageV: 10.5,
    updatedAt: null,
    updatedBy: null,
    note: 'Loading limits from Settings...',
  });
  const [lowInput, setLowInput] = useState('11.1');
  const [critInput, setCritInput] = useState('10.5');
  const [limitsMsg, setLimitsMsg] = useState(null);
  const [limitsErr, setLimitsErr] = useState(null);
  const [savingLimits, setSavingLimits] = useState(false);

  const [simStatus, setSimStatus] = useState(null);

  const loadLimits = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/battery', { credentials: 'same-origin' });
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setLimits(data);
        setLowInput(String(data.lowVoltageV));
        setCritInput(String(data.criticalVoltageV));
      }
    } catch {
      // keep existing display
    }
  }, [refreshSession]);

  useEffect(() => {
    loadLimits();
  }, [loadLimits]);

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
      // ignore if sim API unavailable
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchSimStatus();
  }, [fetchSimStatus]);

  async function updateSim(patch) {
    if (!isAdmin) return;
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) setSimStatus(await res.json());
    } catch {
      // ignore
    }
  }

  async function handleSaveLimits(event) {
    event.preventDefault();
    setLimitsMsg(null);
    setLimitsErr(null);
    setSavingLimits(true);
    try {
      const res = await fetch('/api/settings/battery', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lowVoltageV: Number(lowInput),
          criticalVoltageV: Number(critInput),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLimitsErr(data.error || `HTTP ${res.status}`);
        return;
      }
      setLimits(data);
      setLimitsMsg(`Saved limits: Low < ${data.lowVoltageV} V · Critical < ${data.criticalVoltageV} V.`);
    } catch {
      setLimitsErr('Could not save settings.');
    } finally {
      setSavingLimits(false);
    }
  }

  const batMeta = conn.getStreamMeta('battery');
  const bat = batMeta.entry?.data ?? null;
  const fresh = Boolean(bat && !batMeta.stale);
  const disconnected =
    conn.connectionState !== 'connected' || conn.roverLinkState !== 'connected';

  const voltageV = fresh && typeof bat?.voltage_v === 'number' ? bat.voltage_v : null;
  const hasFuelGauge = Boolean(bat && bat.soc_pct !== null && bat.soc_pct !== undefined);
  const socPct = fresh && hasFuelGauge ? bat.soc_pct : null;
  const hasCurrentSensor = Boolean(bat && bat.current_a !== null && bat.current_a !== undefined);
  const currentA = fresh && hasCurrentSensor ? bat.current_a : null;
  const powerW =
    fresh && hasCurrentSensor
      ? bat.power_w != null
        ? bat.power_w
        : voltageV != null && currentA != null
          ? Number((voltageV * currentA).toFixed(2))
          : null
      : null;

  const chargingReported =
    Boolean(bat && (bat.charging_state != null || bat.status === 'charging'));
  const chargingLabel = !bat
    ? 'Unavailable'
    : bat.charging_state != null
      ? bat.charging_state.charAt(0).toUpperCase() + bat.charging_state.slice(1)
      : bat.status === 'charging'
        ? 'Charging'
        : 'Not reported by hardware';

  const isCritical =
    voltageV !== null &&
    (voltageV <= limits.criticalVoltageV || Boolean(bat?.critical_voltage_cutoff));
  const isLow =
    !isCritical &&
    voltageV !== null &&
    (voltageV <= limits.lowVoltageV || Boolean(bat?.low_voltage_warning));

  const sess = conn.batterySession;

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
              Measured power telemetry only. Never guesses current, percentage, or remaining time from motor power.
            </p>
          </div>
        </div>

        {/* Simulated hardware presence toggles */}
        {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="flex items-center gap-1 font-semibold text-stale-ink">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Sim:
            </span>
            <button
              type="button"
              onClick={() => updateSim({ lowBattery: !simStatus.faults?.lowBattery })}
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Low Battery: {simStatus.faults?.lowBattery ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => updateSim({ hasCurrentSensor: !simStatus.hasCurrentSensor })}
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Current Sensor: {simStatus.hasCurrentSensor ? 'Fitted' : 'Removed'}
            </button>
            <button
              type="button"
              onClick={() => updateSim({ hasFuelGauge: !simStatus.hasFuelGauge })}
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Percentage: {simStatus.hasFuelGauge ? 'Valid' : 'None'}
            </button>
            <button
              type="button"
              onClick={() =>
                updateSim({
                  chargingState:
                    simStatus.chargingState === null
                      ? 'charging'
                      : simStatus.chargingState === 'charging'
                        ? 'discharging'
                        : null,
                })
              }
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Charging Info: {simStatus.chargingState ?? 'Not reported'}
            </button>
          </div>
        )}
      </div>

      {/* Warning Banners using safe limits from Settings */}
      {isCritical && (
        <ErrorBox
          title="Critical Battery Voltage"
          description={`Measured voltage ${voltageV} V is at or below critical limit ${limits.criticalVoltageV} V (from Settings). Stop movement and power down safely.`}
        />
      )}
      {isLow && (
        <StaleBox
          title="Low Battery Warning"
          description={`Measured voltage ${voltageV} V is at or below low warning limit ${limits.lowVoltageV} V (from Settings).`}
          lastUpdated={formatTime(batMeta.entry?.timestamp)}
        />
      )}
      {!disconnected && batMeta.stale && (
        <StaleBox
          compact
          title={`Battery reading is ${formatStaleLabel(batMeta.staleAfterMs).toLowerCase()}`}
          lastUpdated={`${formatTime(batMeta.entry?.timestamp)} (${formatAge(batMeta.ageMs)})`}
        />
      )}

      {/* Primary Metrics Grid */}
      <section aria-label="Battery metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Voltage */}
        <article className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
                {isCritical || isLow ? (
                  <BatteryWarning className="h-4 w-4 text-error-ink" aria-hidden="true" />
                ) : (
                  <BatteryCharging className="h-4 w-4 text-accent" aria-hidden="true" />
                )}
                Voltage
              </h2>
              <SimBadge />
            </div>
            <p className="font-mono text-3xl font-extrabold text-ink">
              {voltageV != null ? `${voltageV} V` : 'Unknown'}
            </p>
            <p className="text-xs text-ink-muted">
              Limits: Low &le; {limits.lowVoltageV} V · Critical &le; {limits.criticalVoltageV} V
            </p>
          </div>
          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            Last updated: {batMeta.entry ? `${formatTime(batMeta.entry.timestamp)} (${formatAge(batMeta.ageMs)})` : 'Unknown'}
          </p>
        </article>

        {/* Percentage (ONLY when valid method / fuel gauge reported) */}
        <article className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Percentage (SoC)
              </h2>
              <SimBadge />
            </div>
            {hasFuelGauge ? (
              <>
                <p className="font-mono text-3xl font-extrabold text-ink">
                  {socPct != null ? `${socPct}%` : 'Unknown'}
                </p>
                <p className="text-xs text-ink-muted">
                  Reported directly by battery monitor (never guessed from motor power).
                </p>
              </>
            ) : (
              <>
                <p className="font-mono text-lg font-bold text-ink-muted">Unavailable</p>
                <p className="text-xs text-ink-muted">
                  No valid BMS / fuel-gauge calculation available. Never guessed.
                </p>
              </>
            )}
          </div>
          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            Last updated: {batMeta.entry ? `${formatTime(batMeta.entry.timestamp)} (${formatAge(batMeta.ageMs)})` : 'Unknown'}
          </p>
        </article>

        {/* Current & Power (ONLY if current sensor exists) */}
        <article className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
                <Zap className="h-4 w-4 text-accent" aria-hidden="true" />
                Current & Power
              </h2>
              <SimBadge />
            </div>
            {hasCurrentSensor ? (
              <>
                <p className="font-mono text-2xl font-extrabold text-ink">
                  {currentA != null ? `${currentA} A` : 'Unknown'}
                </p>
                <p className="font-mono text-sm font-bold text-ink-muted">
                  Power: {powerW != null ? `${powerW} W` : 'Unknown'}
                </p>
              </>
            ) : (
              <>
                <p className="font-mono text-lg font-bold text-ink-muted">Not fitted</p>
                <p className="text-xs text-ink-muted">
                  No current sensor detected. Never guessed from motor power.
                </p>
              </>
            )}
          </div>
          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            Last updated: {batMeta.entry ? `${formatTime(batMeta.entry.timestamp)} (${formatAge(batMeta.ageMs)})` : 'Unknown'}
          </p>
        </article>

        {/* Charging State (ONLY if hardware reports it) */}
        <article className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
                <PlugZap className="h-4 w-4 text-accent" aria-hidden="true" />
                Charging State
              </h2>
              <SimBadge />
            </div>
            <p
              className={`font-mono font-bold ${
                chargingReported && fresh ? 'text-2xl text-ink' : 'text-lg text-ink-muted'
              }`}
            >
              {fresh ? chargingLabel : 'Unknown'}
            </p>
            <p className="text-xs text-ink-muted">
              Remaining time: <strong>Unavailable</strong> (never guessed from motor power).
            </p>
          </div>
          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            Last updated: {batMeta.entry ? `${formatTime(batMeta.entry.timestamp)} (${formatAge(batMeta.ageMs)})` : 'Unknown'}
          </p>
        </article>
      </section>

      {/* History Charts (only real measurements) */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink">
          Measurement History
        </h2>
        <div className={`grid grid-cols-1 gap-4 ${hasCurrentSensor ? 'lg:grid-cols-3' : 'lg:grid-cols-1'}`}>
          <MiniChart
            title="Battery Voltage"
            samples={conn.history.battery}
            valueKey="value"
            unit="V"
            source="rover"
            freshnessLabel={batMeta.entry ? formatAge(batMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={batMeta.entry?.timestamp ?? null}
            stale={batMeta.stale}
            strokeColor="var(--color-chart-1)"
            badge={<SimBadge />}
          />
          {hasCurrentSensor && (
            <>
              <MiniChart
                title="Measured Current"
                samples={conn.history.battery}
                valueKey="current"
                unit="A"
                source="rover"
                freshnessLabel={batMeta.entry ? formatAge(batMeta.ageMs) : 'Unknown'}
                lastUpdatedAt={batMeta.entry?.timestamp ?? null}
                stale={batMeta.stale}
                strokeColor="var(--color-chart-2)"
                badge={<SimBadge />}
              />
              <MiniChart
                title="Measured Power"
                samples={conn.history.battery}
                valueKey="power"
                unit="W"
                source="rover"
                freshnessLabel={batMeta.entry ? formatAge(batMeta.ageMs) : 'Unknown'}
                lastUpdatedAt={batMeta.entry?.timestamp ?? null}
                stale={batMeta.stale}
                strokeColor="var(--color-chart-3)"
                badge={<SimBadge />}
              />
            </>
          )}
        </div>
      </section>

      {/* Session Usage + Sensor Health */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">
              Use Per Session (Real Measurements Only)
            </h2>
            <button
              type="button"
              onClick={conn.resetBatterySession}
              className="inline-flex items-center gap-1 rounded border border-border-strong bg-surface px-2.5 py-1 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Session
            </button>
          </div>

          {sess.sampleCount === 0 ? (
            <EmptyBox compact title="No session measurements yet" description="Waiting for battery telemetry samples." />
          ) : (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-ink-muted">Samples</dt>
                <dd className="font-mono font-bold text-ink">{sess.sampleCount}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Min Voltage</dt>
                <dd className="font-mono font-bold text-ink">{sess.minVoltageV} V</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Max Voltage</dt>
                <dd className="font-mono font-bold text-ink">{sess.maxVoltageV} V</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Peak Current</dt>
                <dd className="font-mono font-bold text-ink">
                  {sess.peakCurrentA != null ? `${sess.peakCurrentA} A` : 'Unavailable'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Charge Used</dt>
                <dd className="font-mono font-bold text-ink">
                  {sess.measuredAh != null ? `${sess.measuredAh.toFixed(4)} Ah` : 'Unavailable (no current sensor)'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Energy Used</dt>
                <dd className="font-mono font-bold text-ink">
                  {sess.measuredWh != null ? `${sess.measuredWh.toFixed(3)} Wh` : 'Unavailable (no current sensor)'}
                </dd>
              </div>
            </dl>
          )}
          <p className="text-[11px] text-ink-muted">
            Session Ah/Wh integrate only consecutive real current readings (&le; 5 s apart). Gaps during disconnects are never estimated.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface p-5 space-y-3">
          <h2 className="text-base font-bold text-ink">Power Sensor Health</h2>
          <dl className="divide-y divide-border text-xs">
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-ink">Voltage Sensor</dt>
              <dd className="font-mono text-ink">
                {disconnected ? 'Disconnected' : !bat ? 'Unknown' : batMeta.stale ? 'Stale' : bat.voltage_v != null ? 'OK' : 'Invalid'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-ink">Current Sensor</dt>
              <dd className="font-mono text-ink">
                {disconnected ? 'Disconnected' : !bat ? 'Unknown' : batMeta.stale ? 'Stale' : hasCurrentSensor ? 'OK (fitted)' : 'Unavailable (not fitted)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-ink">Fuel Gauge (Percentage)</dt>
              <dd className="font-mono text-ink">
                {!bat ? 'Unknown' : hasFuelGauge ? 'Reported' : 'Unavailable (not fitted)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-ink">Charging Telemetry</dt>
              <dd className="font-mono text-ink">
                {!bat ? 'Unknown' : chargingReported ? 'Reported' : 'Unavailable (not reported by hardware)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-ink">Battery Temperature</dt>
              <dd className="font-mono text-ink">
                {bat?.temp_c != null ? `${bat.temp_c} °C` : 'Unavailable'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-semibold text-ink">Last Measurement Time</dt>
              <dd className="font-mono text-ink">
                {batMeta.entry ? `${formatTime(batMeta.entry.timestamp)} (${formatAge(batMeta.ageMs)})` : 'Unknown'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Safe Limits from Settings */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <Settings className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
            Safe Battery Limits (from Settings)
          </h2>
          {limits.updatedBy && (
            <span className="font-mono text-[11px] text-ink-muted">
              Updated by {limits.updatedBy}
            </span>
          )}
        </div>
        <p className="text-xs text-ink-muted">{limits.note}</p>

        {limitsErr && <ErrorBox compact title="Could not save limits" description={limitsErr} />}
        {limitsMsg && (
          <div role="status" className="rounded border border-accent bg-loading-bg p-2.5 text-xs font-medium text-loading-ink">
            {limitsMsg}
          </div>
        )}

        {isAdmin ? (
          <form onSubmit={handleSaveLimits} className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor="bat-low-limit" className="block text-xs font-semibold text-ink">
                Low Warning (V)
              </label>
              <input
                id="bat-low-limit"
                type="number"
                step="0.1"
                value={lowInput}
                onChange={(e) => setLowInput(e.target.value)}
                className="w-32 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 font-mono text-sm text-ink"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="bat-crit-limit" className="block text-xs font-semibold text-ink">
                Critical Warning (V)
              </label>
              <input
                id="bat-crit-limit"
                type="number"
                step="0.1"
                value={critInput}
                onChange={(e) => setCritInput(e.target.value)}
                className="w-32 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 font-mono text-sm text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={savingLimits}
              className="inline-flex min-h-9 items-center rounded-md bg-accent px-4 py-1.5 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-60"
            >
              {savingLimits ? 'Saving...' : 'Save Limits'}
            </button>
          </form>
        ) : (
          <UnavailableBox
            compact
            title="Admin role required to edit safe limits"
            description={`Active limits: Low <= ${limits.lowVoltageV} V · Critical <= ${limits.criticalVoltageV} V.`}
          />
        )}
      </section>
    </div>
  );
}
