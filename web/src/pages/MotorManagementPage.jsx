import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  Cog,
  FlaskConical,
  Play,
  Settings,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { TAB_ID } from '../lib/wsManager';
import { EmptyBox, ErrorBox, LoadingBox, StaleBox, UnavailableBox } from '../components/StateBox';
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

function dutyDirectionLabel(dutyPct) {
  if (dutyPct == null || !Number.isFinite(dutyPct)) return 'Unknown';
  if (dutyPct > 0) return 'Forward';
  if (dutyPct < 0) return 'Reverse';
  return 'Neutral (Off)';
}

function SimBadge() {
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
      Simulated
    </span>
  );
}

function MotorChannelCard({ title, channel, driverEnabled, estopCut, motorMeta }) {
  const hasEncoders =
    channel?.encoder_ticks !== null &&
    channel?.encoder_ticks !== undefined &&
    channel?.rpm !== null &&
    channel?.rpm !== undefined;
  const hasCurrent = channel?.current_a !== null && channel?.current_a !== undefined;
  const hasTemp = channel?.temp_c !== null && channel?.temp_c !== undefined;
  const fault = channel?.fault || 'unknown';
  const hasFault = fault !== 'none' && fault !== 'unknown';

  const body = (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
      <div>
        <dt className="text-ink-muted">Direction</dt>
        <dd className="font-mono font-bold text-ink">
          {dutyDirectionLabel(channel?.duty_pct)}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Output Percent</dt>
        <dd className="font-mono font-bold text-ink">
          {typeof channel?.duty_pct === 'number' ? `${channel.duty_pct}%` : 'Unknown'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Driver</dt>
        <dd className="font-mono font-bold text-ink">
          {estopCut ? 'Cut (E-Stop)' : driverEnabled ? 'On' : 'Off'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Fault Signal</dt>
        <dd className={`font-mono font-bold ${hasFault ? 'text-error-ink' : 'text-ink'}`}>
          {fault === 'none' ? 'None' : fault === 'unknown' ? 'Unknown' : fault}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">RPM</dt>
        <dd className={`font-mono font-semibold ${hasEncoders ? 'text-accent' : 'text-ink-muted'}`}>
          {hasEncoders ? `${channel.rpm} rpm` : 'Unavailable (no encoder)'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Current</dt>
        <dd className={`font-mono font-semibold ${hasCurrent ? 'text-ink' : 'text-ink-muted'}`}>
          {hasCurrent ? `${channel.current_a} A` : 'Not measured'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Temperature</dt>
        <dd className={`font-mono font-semibold ${hasTemp ? 'text-ink' : 'text-ink-muted'}`}>
          {hasTemp ? `${channel.temp_c} °C` : 'Not measured'}
        </dd>
      </div>
      {hasEncoders && (
        <div>
          <dt className="text-ink-muted">Encoder Ticks</dt>
          <dd className="font-mono font-semibold text-ink">{channel.encoder_ticks}</dd>
        </div>
      )}
    </dl>
  );

  if (motorMeta.stale) {
    return (
      <StaleBox
        compact
        title={title}
        description={`Motor telemetry is ${formatStaleLabel(motorMeta.staleAfterMs).toLowerCase()}.`}
        lastUpdated={`${formatTime(motorMeta.entry?.timestamp)} (${formatAge(motorMeta.ageMs)})`}
      >
        <div className="mb-2"><SimBadge /></div>
        {body}
      </StaleBox>
    );
  }

  if (hasFault) {
    return (
      <ErrorBox compact title={title} description={`Active motor fault signal: ${fault}`} lastUpdated={`${formatTime(motorMeta.entry?.timestamp)} (${formatAge(motorMeta.ageMs)})`}>
        <div className="mb-2"><SimBadge /></div>
        {body}
      </ErrorBox>
    );
  }

  return (
    <article className="rounded-lg border border-border bg-surface p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
          <Cog className="h-4 w-4 text-accent" aria-hidden="true" />
          {title}
        </h3>
        <SimBadge />
      </div>
      {body}
      <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
        Output percent is motor duty only (not speed or RPM). Last updated: {formatTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
      </p>
    </article>
  );
}

export function MotorManagementPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const conn = useRoverConnection();
  const isAuthorized = user?.role === 'Admin' || user?.role === 'Operator';

  const [settings, setSettings] = useState({
    maxSpeedLimitPct: 80,
    calibrationFactor: 1.0,
    updatedAt: null,
    updatedBy: null,
  });
  const [limitInput, setLimitInput] = useState('80');
  const [calInput, setCalInput] = useState('1.0');
  const [saveMsg, setSaveMsg] = useState(null);
  const [saveErr, setSaveErr] = useState(null);
  const [saving, setSaving] = useState(false);

  const [controlStatus, setControlStatus] = useState({ isOwner: false, owner: null });
  const [wheelsOffGround, setWheelsOffGround] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testing, setTesting] = useState(false);
  const [simStatus, setSimStatus] = useState(null);
  const stopPointerRef = useRef(false);

  const loadSettings = useCallback(async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        fetch('/api/settings/motors', { credentials: 'same-origin' }),
        fetch('/api/control/status', {
          credentials: 'same-origin',
          headers: { 'X-Sentrix-Tab-Id': TAB_ID },
        }),
      ]);
      if (sRes.status === 401 || cRes.status === 401) {
        await refreshSession();
        return;
      }
      if (sRes.ok) {
        const d = await sRes.json();
        setSettings(d);
        setLimitInput(String(d.maxSpeedLimitPct));
        setCalInput(String(d.calibrationFactor));
      }
      if (cRes.ok) {
        setControlStatus(await cRes.json());
      }
    } catch {
      // ignore transient error
    }
  }, [refreshSession]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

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
      // ignore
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

  async function handleSaveSettings(event) {
    event.preventDefault();
    setSaveMsg(null);
    setSaveErr(null);
    setSaving(true);
    try {
      const res = await fetch('/api/settings/motors', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maxSpeedLimitPct: Number(limitInput),
          calibrationFactor: Number(calInput),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveErr(data.error || `HTTP ${res.status}`);
        return;
      }
      setSettings(data);
      setSaveMsg(`Saved: Limit ${data.maxSpeedLimitPct}% · Calibration factor ${data.calibrationFactor}.`);
    } catch {
      setSaveErr('Could not save motor settings.');
    } finally {
      setSaving(false);
    }
  }

  async function runBenchTest(direction, label) {
    if (!wheelsOffGround || !isAuthorized || !controlStatus.isOwner) return;
    setTesting(true);
    setTestResult(null);
    try {
      const moveReply = await conn.sendTestMove(direction, 20, 200);
      await new Promise((r) => setTimeout(r, 150));
      const stopReply = await conn.sendStop('operator_button');
      setTestResult({
        label,
        status: moveReply.status,
        detail:
          moveReply.status === 'accepted'
            ? `20% output pulse accepted, then stopped (${stopReply.status}).`
            : `${moveReply.errorCode || moveReply.status}: ${moveReply.errorMessage || 'Rejected'}`,
      });
    } finally {
      setTesting(false);
    }
  }

  const motorMeta = conn.getStreamMeta('motors');
  const sysMeta = conn.getStreamMeta('system');
  const mData = motorMeta.entry?.data ?? null;
  const channels = mData?.channels || [];
  const leftChannel = channels.find((c) => c.id === 'left') || channels[0] || null;
  const rightChannel = channels.find((c) => c.id === 'right') || channels[1] || null;
  const hasEncoders = Boolean(
    leftChannel?.rpm != null && leftChannel?.encoder_ticks != null
  );
  const emergencyLatched = Boolean(conn.emergency?.latched || sysMeta.entry?.data?.estop_latched);
  const faultChannels = channels.filter((c) => c.fault && c.fault !== 'none' && c.fault !== 'unknown');
  const benchAllowed =
    isAuthorized &&
    controlStatus.isOwner &&
    !emergencyLatched &&
    conn.connectionState === 'connected' &&
    conn.roverLinkState === 'connected' &&
    (sysMeta.entry?.data?.mode === 'manual' || sysMeta.entry?.data?.mode === 'assisted') &&
    wheelsOffGround &&
    !testing;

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
              Direction and output percent per drive side (output percent is never called speed or RPM).
            </p>
          </div>
        </div>

        {/* Sim toggles */}
        {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="flex items-center gap-1 font-semibold text-stale-ink">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Sim:
            </span>
            <button
              type="button"
              onClick={() => updateSim({ hasEncoders: !simStatus.hasEncoders })}
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Encoders: {simStatus.hasEncoders ? 'Fitted' : 'Removed'}
            </button>
            <button
              type="button"
              onClick={() => updateSim({ hasMotorCurrent: !simStatus.hasMotorCurrent })}
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Current: {simStatus.hasMotorCurrent ? 'Measured' : 'None'}
            </button>
            <button
              type="button"
              onClick={() => updateSim({ hasMotorTemp: !simStatus.hasMotorTemp })}
              className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
            >
              Temp: {simStatus.hasMotorTemp ? 'Measured' : 'None'}
            </button>
            <button
              type="button"
              onClick={() =>
                updateSim({
                  motorFault: simStatus.motorFault === 'none' ? 'overcurrent' : 'none',
                })
              }
              className="rounded border border-error-border bg-error-bg px-2 py-1 font-bold text-error-ink cursor-pointer"
            >
              Motor Fault: {simStatus.motorFault === 'none' ? 'OFF' : simStatus.motorFault}
            </button>
          </div>
        )}
      </div>

      {/* Motor Fault Alerts */}
      {(faultChannels.length > 0 || mData?.estop_cut) && (
        <section
          role="alert"
          className="rounded-lg border-2 border-error-border bg-error-bg p-4 text-error-ink space-y-1.5"
        >
          <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide">
            <AlertOctagon className="h-4.5 w-4.5" aria-hidden="true" />
            Motor Fault Alert
          </h2>
          {mData?.estop_cut && (
            <p className="text-xs font-semibold">
              Driver output cut by Emergency Stop (E-Stop cut active).
            </p>
          )}
          {faultChannels.map((c) => (
            <p key={c.id} className="text-xs font-semibold">
              Channel <strong className="font-mono">{c.id}</strong> reported fault:{' '}
              <strong className="font-mono">{c.fault}</strong>.
            </p>
          ))}
        </section>
      )}

      {/* Driver Overview */}
      {!mData ? (
        conn.connectionState === 'connecting' || conn.connectionState === 'reconnecting' ? (
          <LoadingBox compact title="Loading motor telemetry" />
        ) : (
          <EmptyBox compact title="Motor status Unknown" description="No motor reading received yet." />
        )
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
              <div>
                <p className="text-xs font-semibold uppercase text-ink-muted">Driver State</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {mData.estop_cut ? 'Cut (E-Stop)' : mData.enabled ? 'On' : 'Off'}
                </p>
              </div>
              <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
                Last updated: {formatTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
            <div className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
              <div>
                <p className="text-xs font-semibold uppercase text-ink-muted">Commanded Output Percent</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {typeof mData.commanded_speed_pct === 'number' ? `${mData.commanded_speed_pct}%` : 'Unknown'}
                </p>
              </div>
              <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
                Last updated: {formatTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
            <div className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
              <div>
                <p className="text-xs font-semibold uppercase text-ink-muted">Brake</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {mData.brake_active ? 'Active' : 'Released'}
                </p>
              </div>
              <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
                Last updated: {formatTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
            <div className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
              <div>
                <p className="text-xs font-semibold uppercase text-ink-muted">Reported Channels</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {channels.length}
                </p>
              </div>
              <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
                Last updated: {formatTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
          </section>

          {/* Left & Right (or 6 separate channels if hardware reports 6) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-ink">
                {channels.length === 6
                  ? 'Six Motor Channels'
                  : 'Left & Right Drive Channels'}
              </h2>
              <p className="text-xs text-ink-muted">
                {channels.length === 6
                  ? 'All 6 individual motors reported by hardware.'
                  : `Hardware reports ${channels.length} channel(s). Separate 6-motor status cards appear only when hardware reports 6 motors.`}
              </p>
            </div>

            <div className={`grid grid-cols-1 gap-4 ${channels.length === 6 ? 'md:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2'}`}>
              {channels.length === 6 ? (
                channels.map((ch) => (
                  <MotorChannelCard
                    key={ch.id}
                    title={`Motor: ${ch.id}`}
                    channel={ch}
                    driverEnabled={mData.enabled}
                    estopCut={mData.estop_cut}
                    motorMeta={motorMeta}
                  />
                ))
              ) : (
                <>
                  {leftChannel && (
                    <MotorChannelCard
                      title="Left Motor"
                      channel={leftChannel}
                      driverEnabled={mData.enabled}
                      estopCut={mData.estop_cut}
                      motorMeta={motorMeta}
                    />
                  )}
                  {rightChannel && (
                    <MotorChannelCard
                      title="Right Motor"
                      channel={rightChannel}
                      driverEnabled={mData.enabled}
                      estopCut={mData.estop_cut}
                      motorMeta={motorMeta}
                    />
                  )}
                </>
              )}
            </div>
          </section>
        </>
      )}

      {/* Wheels-off-the-ground Bench Tests (only if hardware supports) */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <ShieldAlert className="h-4.5 w-4.5 text-stale-ink" aria-hidden="true" />
            Motor Tests (Wheels Off the Ground Only)
          </h2>
          <span className="text-xs font-mono text-ink-muted">
            {channels.length} drive channel(s) supported
          </span>
        </div>

        <p className="text-xs text-ink-muted">
          Tests send a brief 20% output pulse (200 ms lease) followed immediately by stop. Requires <strong>Admin/Operator</strong>, control ownership, <strong>Manual/Assisted</strong> mode, and explicit confirmation below.
        </p>

        <label className="flex items-start gap-2.5 rounded-lg border border-stale-border bg-stale-bg p-3 text-sm font-medium text-stale-ink cursor-pointer">
          <input
            type="checkbox"
            checked={wheelsOffGround}
            onChange={(e) => setWheelsOffGround(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-amber-700"
          />
          <span>
            I confirm <strong>all wheels are safely off the ground</strong> before running any motor test.
          </span>
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!benchAllowed}
            onClick={() => runBenchTest('left', 'Left Turn Pulse')}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Test Left Pulse
          </button>
          <button
            type="button"
            disabled={!benchAllowed}
            onClick={() => runBenchTest('right', 'Right Turn Pulse')}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Test Right Pulse
          </button>
          <button
            type="button"
            disabled={!benchAllowed}
            onClick={() => runBenchTest('forward', 'Forward Pulse')}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Test Forward Pulse
          </button>
          <button
            type="button"
            disabled={!isAuthorized || !controlStatus.isOwner}
            onPointerDown={(event) => {
              if (!isAuthorized || !controlStatus.isOwner) return;
              if (event.pointerType === 'mouse' && event.button !== 0) return;
              stopPointerRef.current = true;
              conn.sendStop('operator_button');
            }}
            onPointerCancel={() => {
              stopPointerRef.current = false;
            }}
            onClick={(event) => {
              if (!isAuthorized || !controlStatus.isOwner) return;
              if (event.detail > 0 && stopPointerRef.current) {
                stopPointerRef.current = false;
                return;
              }
              stopPointerRef.current = false;
              conn.sendStop('operator_button');
            }}
            className="inline-flex min-h-10 touch-none items-center gap-1.5 rounded-md border border-warning-border-strong bg-warning-bg-soft px-3 py-2 text-sm font-bold text-warning-ink-strong hover:bg-warning-bg-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            Stop
          </button>
        </div>

        {testResult && (
          <div role="status" className="rounded border border-border-strong bg-surface-subtle p-2.5 text-xs font-mono text-ink">
            {testResult.label}: <strong>{testResult.status}</strong> — {testResult.detail}
          </div>
        )}
      </section>

      {/* Motor History Charts */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink">Motor History</h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <MiniChart
            title="Left Output Percent"
            samples={conn.history.motors}
            valueKey="leftDuty"
            unit="%"
            source="rover"
            freshnessLabel={motorMeta.entry ? formatAge(motorMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={motorMeta.entry?.timestamp ?? null}
            stale={motorMeta.stale}
            strokeColor="var(--color-chart-1)"
            badge={<SimBadge />}
          />
          <MiniChart
            title="Right Output Percent"
            samples={conn.history.motors}
            valueKey="rightDuty"
            unit="%"
            source="rover"
            freshnessLabel={motorMeta.entry ? formatAge(motorMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={motorMeta.entry?.timestamp ?? null}
            stale={motorMeta.stale}
            strokeColor="var(--color-chart-2)"
            badge={<SimBadge />}
          />
          {hasEncoders && (
            <>
              <MiniChart
                title="Left Encoder RPM"
                samples={conn.history.motors}
                valueKey="leftRpm"
                unit="rpm"
                source="rover"
                freshnessLabel={motorMeta.entry ? formatAge(motorMeta.ageMs) : 'Unknown'}
                lastUpdatedAt={motorMeta.entry?.timestamp ?? null}
                stale={motorMeta.stale}
                strokeColor="var(--color-chart-3)"
                badge={<SimBadge />}
              />
              <MiniChart
                title="Right Encoder RPM"
                samples={conn.history.motors}
                valueKey="rightRpm"
                unit="rpm"
                source="rover"
                freshnessLabel={motorMeta.entry ? formatAge(motorMeta.ageMs) : 'Unknown'}
                lastUpdatedAt={motorMeta.entry?.timestamp ?? null}
                stale={motorMeta.stale}
                strokeColor="var(--color-chart-5)"
                badge={<SimBadge />}
              />
            </>
          )}
        </div>
      </section>

      {/* Speed Limits & Calibration (Authorized users only) */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <Settings className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
            Speed Limits & Calibration (Admin / Operator Only)
          </h2>
          {settings.updatedBy && (
            <span className="font-mono text-[11px] text-ink-muted">
              Updated by {settings.updatedBy}
            </span>
          )}
        </div>

        {saveErr && <ErrorBox compact title="Could not save" description={saveErr} />}
        {saveMsg && (
          <div role="status" className="rounded border border-accent bg-loading-bg p-2.5 text-xs font-medium text-loading-ink">
            {saveMsg}
          </div>
        )}

        {isAuthorized ? (
          <form onSubmit={handleSaveSettings} className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor="motor-limit-pct" className="block text-xs font-semibold text-ink">
                Max Speed Limit (%)
              </label>
              <input
                id="motor-limit-pct"
                type="number"
                min={10}
                max={100}
                step={1}
                value={limitInput}
                onChange={(e) => setLimitInput(e.target.value)}
                className="w-32 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 font-mono text-sm text-ink"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="motor-cal-factor" className="block text-xs font-semibold text-ink">
                Calibration Factor (0.50–2.00)
              </label>
              <input
                id="motor-cal-factor"
                type="number"
                min={0.5}
                max={2.0}
                step={0.01}
                value={calInput}
                onChange={(e) => setCalInput(e.target.value)}
                className="w-36 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 font-mono text-sm text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-9 items-center rounded-md bg-accent px-4 py-1.5 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        ) : (
          <UnavailableBox
            compact
            title="Authorized users only"
            description={`Only Admin or Operator can edit speed limits and calibration. Active: Limit ${settings.maxSpeedLimitPct}% · Calibration ${settings.calibrationFactor}.`}
          />
        )}
      </section>
    </div>
  );
}
