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
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { TAB_ID } from '../lib/wsManager';
import { EmptyBox, ErrorBox, LoadingBox, StaleBox, UnavailableBox } from '../components/StateBox';
import { MiniChart } from '../components/MiniChart';
import { formatStaleLabel } from '../lib/telemetryRates';

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
}

function dutyDirectionLabel(dutyPct) {
  if (dutyPct == null || !Number.isFinite(dutyPct)) return 'Unknown';
  if (dutyPct > 0) return 'Forward';
  if (dutyPct < 0) return 'Reverse';
  return 'Neutral (Off)';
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
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[14px]">
      <div>
        <dt className="text-[12px] text-ink-muted">Direction</dt>
        <dd className="font-semibold text-ink">
          {dutyDirectionLabel(channel?.duty_pct)}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-muted">Output Percent</dt>
        <dd className="font-semibold text-ink">
          {typeof channel?.duty_pct === 'number' ? `${channel.duty_pct}%` : 'Unknown'}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-muted">Driver</dt>
        <dd className="font-semibold text-ink">
          {estopCut ? 'Cut (Emergency)' : driverEnabled ? 'On' : 'Off'}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-muted">Fault Signal</dt>
        <dd className={`font-semibold ${hasFault ? 'text-error-ink' : 'text-ink'}`}>
          {fault === 'none' ? 'None' : fault === 'unknown' ? 'Unknown' : fault}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-muted">RPM</dt>
        <dd className={`font-semibold ${hasEncoders ? 'text-accent' : 'text-ink-muted'}`}>
          {hasEncoders ? `${channel.rpm} rpm` : 'Unavailable'}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-muted">Current</dt>
        <dd className={`font-semibold ${hasCurrent ? 'text-ink' : 'text-ink-muted'}`}>
          {hasCurrent ? `${channel.current_a} A` : 'Not measured'}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-muted">Temperature</dt>
        <dd className={`font-semibold ${hasTemp ? 'text-ink' : 'text-ink-muted'}`}>
          {hasTemp ? `${channel.temp_c} °C` : 'Not measured'}
        </dd>
      </div>
      {hasEncoders && (
        <div>
          <dt className="text-[12px] text-ink-muted">Encoder Ticks</dt>
          <dd className="font-semibold text-ink">{channel.encoder_ticks}</dd>
        </div>
      )}
    </dl>
  );

  if (motorMeta.stale) {
    return (
      <StaleBox
        compact
        title={title}
        description={`Motor readings are ${formatStaleLabel(motorMeta.staleAfterMs).toLowerCase()}.`}
        lastUpdated={`${formatLocalTime(motorMeta.entry?.timestamp)} (${formatAge(motorMeta.ageMs)})`}
      >
        <div className="mb-2"><SimBadge /></div>
        {body}
      </StaleBox>
    );
  }

  if (hasFault) {
    return (
      <ErrorBox compact title={title} description={`Active motor fault: ${fault}`} lastUpdated={`${formatLocalTime(motorMeta.entry?.timestamp)} (${formatAge(motorMeta.ageMs)})`}>
        <div className="mb-2"><SimBadge /></div>
        {body}
      </ErrorBox>
    );
  }

  return (
    <article className="sx-card p-6 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-soft-purple text-accent" aria-hidden="true">
            <Cog className="h-4 w-4" />
          </span>
          {title}
        </h3>
        <SimBadge />
      </div>
      {body}
      <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
        Output percent is motor power only, not speed or RPM. Last updated: {formatLocalTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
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
      // ignore
    }
  }, [conn.isSimulated, isAdmin]);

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
    if (!isAdmin) return;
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
      const moveReply = await conn.sendTestMove(direction, 20, 250);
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <p className="sx-section-label">Monitor</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-[15px] text-ink-muted">
              Direction and output percent per drive side (never called speed or RPM).
            </p>
          </div>
        </div>

        {conn.isSimulated && isAdmin && simStatus?.simulated === true && (
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="sx-section-label flex items-center gap-1">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Test:
            </span>
            <button
              type="button"
              onClick={() => updateSim({ hasEncoders: !simStatus.hasEncoders })}
              className="sx-btn-secondary sx-btn-compact min-h-11 cursor-pointer"
            >
              Encoders: {simStatus.hasEncoders ? 'Fitted' : 'Removed'}
            </button>
            <button
              type="button"
              onClick={() => updateSim({ hasMotorCurrent: !simStatus.hasMotorCurrent })}
              className="sx-btn-secondary sx-btn-compact min-h-11 cursor-pointer"
            >
              Current: {simStatus.hasMotorCurrent ? 'Measured' : 'None'}
            </button>
            <button
              type="button"
              onClick={() => updateSim({ hasMotorTemp: !simStatus.hasMotorTemp })}
              className="sx-btn-secondary sx-btn-compact min-h-11 cursor-pointer"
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
              className="sx-btn-strong sx-btn-compact min-h-11 cursor-pointer"
            >
              Motor Fault: {simStatus.motorFault === 'none' ? 'OFF' : simStatus.motorFault}
            </button>
          </div>
        )}
      </div>

      {(faultChannels.length > 0 || mData?.estop_cut) && (
        <section
          role="alert"
          className="rounded-[16px] border border-error-border bg-error-bg p-4 text-error-ink space-y-1.5"
        >
          <h2 className="flex items-center gap-2 text-[15px] font-bold">
            <AlertOctagon className="h-4.5 w-4.5" aria-hidden="true" />
            Motor Fault Alert
          </h2>
          {mData?.estop_cut && (
            <p className="text-[14px] font-semibold">
              Driver output cut by Emergency Stop.
            </p>
          )}
          {faultChannels.map((c) => (
            <p key={c.id} className="text-[14px] font-semibold">
              Channel <strong>{c.id}</strong> reported fault: <strong>{c.fault}</strong>.
            </p>
          ))}
        </section>
      )}

      {!mData ? (
        conn.connectionState === 'connecting' || conn.connectionState === 'reconnecting' ? (
          <LoadingBox compact title="Loading motor readings" />
        ) : (
          <EmptyBox compact title="Motor status Unknown" description="No motor reading received yet." />
        )
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sx-card flex flex-col justify-between p-6 space-y-2">
              <div>
                <p className="sx-section-label">Driver State</p>
                <p className="mt-1 font-display text-[22px] font-bold text-ink">
                  {mData.estop_cut ? 'Cut (Emergency)' : mData.enabled ? 'On' : 'Off'}
                </p>
              </div>
              <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
                Last updated: {formatLocalTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
            <div className="sx-card flex flex-col justify-between p-6 space-y-2">
              <div>
                <p className="sx-section-label">Requested Output</p>
                <p className="mt-1 font-display text-[22px] font-bold text-ink">
                  {typeof mData.commanded_speed_pct === 'number' ? `${mData.commanded_speed_pct}%` : 'Unknown'}
                </p>
              </div>
              <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
                Last updated: {formatLocalTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
            <div className="sx-card flex flex-col justify-between p-6 space-y-2">
              <div>
                <p className="sx-section-label">Brake</p>
                <p className="mt-1 font-display text-[22px] font-bold text-ink">
                  {mData.brake_active ? 'Active' : 'Released'}
                </p>
              </div>
              <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
                Last updated: {formatLocalTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
              </p>
            </div>
            <div className="sx-card flex flex-col justify-between p-6 space-y-2">
              <div>
                <p className="sx-section-label">Channels</p>
                <p className="mt-1 font-display text-[22px] font-bold text-ink">
                  {channels.length}
                </p>
              </div>
              <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
                Last updated: {formatLocalTime(motorMeta.entry?.timestamp)} ({formatAge(motorMeta.ageMs)})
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

      {/* Wheels-off-the-ground Bench Tests (two-finger pointerdown stop preserved) */}
      <section className="sx-card-pink p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="sx-section-label">Bench Test</p>
            <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
              <ShieldAlert className="h-5 w-5 text-accent" aria-hidden="true" />
              Motor Tests (Wheels Off Ground)
            </h2>
          </div>
          <span className="sx-badge-lavender px-3 py-0.5 text-[12px] font-semibold">
            {channels.length} channel(s)
          </span>
        </div>

        <p className="text-[14px] text-ink-muted">
          Sends a brief 20% output pulse and stops right away. Requires Admin or Operator, control ownership, and Manual or Assisted mode.
        </p>

        <label className="flex items-start gap-2.5 rounded-[12px] border border-badge-stale-border bg-badge-stale-bg p-3 text-[14px] font-medium text-badge-stale-ink cursor-pointer">
          <input
            type="checkbox"
            checked={wheelsOffGround}
            onChange={(e) => setWheelsOffGround(e.target.checked)}
            className="mt-0.5 h-4 w-4"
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
            className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Test Left Pulse
          </button>
          <button
            type="button"
            disabled={!benchAllowed}
            onClick={() => runBenchTest('right', 'Right Turn Pulse')}
            className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Test Right Pulse
          </button>
          <button
            type="button"
            disabled={!benchAllowed}
            onClick={() => runBenchTest('forward', 'Forward Pulse')}
            className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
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
            className="sx-btn-strong sx-btn-compact inline-flex min-h-11 touch-none items-center gap-1.5 cursor-pointer"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            Stop
          </button>
        </div>

        {testResult && (
          <div role="status" className="rounded-[12px] border border-border bg-surface p-3 text-[12px] text-ink">
            {testResult.label}: <strong>{testResult.status}</strong> — {testResult.detail}
          </div>
        )}
      </section>

      {/* Motor History Charts */}
      <section className="space-y-4">
        <div>
          <p className="sx-section-label">History</p>
          <h2 className="text-[22px] font-bold text-ink">Motor History</h2>
        </div>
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
            strokeColor="#5e4fa3"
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
            strokeColor="#5e4fa3"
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
                strokeColor="#5e4fa3"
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
                strokeColor="#5e4fa3"
                badge={<SimBadge />}
              />
            </>
          )}
        </div>
      </section>

      {/* Speed Limits & Calibration */}
      <section className="sx-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="sx-section-label">Settings</p>
            <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
              <Settings className="h-5 w-5 text-accent" aria-hidden="true" />
              Speed Limits &amp; Calibration
            </h2>
          </div>
          {settings.updatedBy && (
            <span className="text-[12px] text-ink-muted">
              Updated by {settings.updatedBy}
            </span>
          )}
        </div>

        {saveErr && <ErrorBox compact title="Could not save" description={saveErr} />}
        {saveMsg && (
          <div role="status" className="rounded-[12px] border border-soft-purple-border bg-soft-purple p-3 text-[14px] font-medium text-ink">
            {saveMsg}
          </div>
        )}

        {isAdmin ? (
          <form onSubmit={handleSaveSettings} className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <label htmlFor="motor-limit-pct" className="sx-section-label block">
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
                className="min-h-11 w-32 rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="motor-cal-factor" className="sx-section-label block">
                Calibration (0.50–2.00)
              </label>
              <input
                id="motor-cal-factor"
                type="number"
                min={0.5}
                max={2.0}
                step={0.01}
                value={calInput}
                onChange={(e) => setCalInput(e.target.value)}
                className="min-h-11 w-36 rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="sx-btn-primary inline-flex min-h-11 items-center cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        ) : (
          <UnavailableBox
            compact
            title="Admin only"
            description={`Active: Limit ${settings.maxSpeedLimitPct}% · Calibration ${settings.calibrationFactor}. Only Admin can change motor limits.`}
          />
        )}
      </section>
    </div>
  );
}
