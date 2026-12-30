import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BrainCircuit,
  Camera,
  CheckCircle2,
  CloudOff,
  Cog,
  Cpu,
  FlaskConical,
  HelpCircle,
  PackageX,
  Radar,
  RotateCw,
  Server,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { ErrorBox } from '../components/StateBox';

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

function formatUptime(ms) {
  if (ms == null) return 'Unknown';
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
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
 * Keeps Healthy, Not Installed, Unavailable, Unknown, and Fault strictly separate.
 */
const HEALTH_STYLE = {
  healthy: {
    label: 'Healthy',
    icon: CheckCircle2,
    card: 'sx-card text-ink',
    pill: 'sx-badge-live',
  },
  not_installed: {
    label: 'Not Installed',
    icon: PackageX,
    card: 'rounded-[16px] border-2 border-dashed border-border-strong bg-surface-subtle text-ink-muted',
    pill: 'sx-badge-lavender',
  },
  unavailable: {
    label: 'Unavailable',
    icon: CloudOff,
    card: 'rounded-[16px] border-2 border-dashed border-soft-purple-border bg-canvas text-ink',
    pill: 'sx-badge-offline',
  },
  unknown: {
    label: 'Unknown',
    icon: HelpCircle,
    card: 'rounded-[16px] border border-badge-stale-border bg-badge-stale-bg text-badge-stale-ink',
    pill: 'sx-badge-stale',
  },
  fault: {
    label: 'Fault',
    icon: AlertOctagon,
    card: 'rounded-[16px] border-2 border-error-border bg-error-bg text-error-ink',
    pill: 'rounded-full border border-error-border bg-surface text-error-ink',
  },
};

function PartHealthCard({
  name,
  icon: PartIcon,
  healthState,
  connectionStateText,
  lastUpdatedAt,
  ageMs,
  errorText,
  lastGoodAt,
  tempC,
  simulated = false,
  extra = [],
}) {
  const st = HEALTH_STYLE[healthState] || HEALTH_STYLE.unknown;
  const BadgeIcon = st.icon;

  return (
    <article
      aria-label={`${name}: ${st.label}`}
      className={`p-6 space-y-4 ${st.card}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent" aria-hidden="true">
            <PartIcon className="h-4 w-4" />
          </span>
          {name}
        </h3>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {simulated && <SimBadge />}
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[12px] font-semibold ${st.pill}`}
          >
            <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {st.label}
          </span>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[14px]">
        <div>
          <dt className="text-[12px] opacity-75">Connection</dt>
          <dd className="font-semibold text-ink">{connectionStateText}</dd>
        </div>
        <div>
          <dt className="text-[12px] opacity-75">Data Age</dt>
          <dd className="font-semibold text-ink">{ageMs != null ? formatAge(ageMs) : 'Unknown'}</dd>
        </div>
        <div>
          <dt className="text-[12px] opacity-75">Errors</dt>
          <dd className="truncate font-semibold text-ink">{errorText || 'None'}</dd>
        </div>
        <div>
          <dt className="text-[12px] opacity-75">Temperature</dt>
          <dd className="font-semibold text-ink">
            {tempC != null ? `${tempC} °C` : 'Not measured'}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[12px] opacity-75">Last updated</dt>
          <dd className="text-[12px] font-semibold text-ink">
            {lastUpdatedAt != null ? `${formatLocalTime(lastUpdatedAt)}${ageMs != null ? ` (${formatAge(ageMs)})` : ''}` : 'Unknown'}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[12px] opacity-75">Last Good Update</dt>
          <dd className="text-[12px] font-semibold text-ink">
            {lastGoodAt != null ? formatLocalTime(lastGoodAt) : 'Unknown'}
          </dd>
        </div>
        {extra.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[12px] opacity-75">{k}</dt>
            <dd className="truncate font-semibold text-ink">
              {v ?? 'Unknown'}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export function SystemHealthPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const conn = useRoverConnection();
  const isAuthorized = user?.role === 'Admin' || user?.role === 'Operator';
  const isAdmin = user?.role === 'Admin';

  const [diagResults, setDiagResults] = useState(null);
  const [diagRunning, setDiagRunning] = useState(false);

  const [confirmRestart, setConfirmRestart] = useState(false);
  const [restartMsg, setRestartMsg] = useState(null);
  const [restartErr, setRestartErr] = useState(null);
  const [restarting, setRestarting] = useState(false);

  const [simStatus, setSimStatus] = useState(null);
  const [serverHealth, setServerHealth] = useState(null);

  const refreshServerHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
      setServerHealth({
        ok: res.ok,
        status: res.status,
        checkedAt: Date.now(),
      });
    } catch {
      setServerHealth({
        ok: false,
        status: 0,
        checkedAt: Date.now(),
      });
    }
  }, []);

  useEffect(() => {
    refreshServerHealth();
    const id = setInterval(refreshServerHealth, 4000);
    return () => clearInterval(id);
  }, [refreshServerHealth]);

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

  async function toggleAiInstalled() {
    if (!isAdmin || !simStatus) return;
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hasAiInstalled: !simStatus.hasAiInstalled }),
      });
      if (res.ok) setSimStatus(await res.json());
    } catch {
      // ignore
    }
  }

  const sysMeta = conn.getStreamMeta('system');
  const motorMeta = conn.getStreamMeta('motors');
  const sensorMeta = conn.getStreamMeta('sensors');
  const camMeta = conn.getStreamMeta('camera');
  const aiMeta = conn.getStreamMeta('ai');

  const wsConnected = conn.connectionState === 'connected';
  const roverConnected = wsConnected && conn.roverLinkState === 'connected';

  // Independent status evaluation — NEVER assume a part is healthy just because ESP32 is connected!
  function evalEsp32() {
    if (!roverConnected || !sysMeta.entry) return 'unavailable';
    if (sysMeta.stale) return 'unknown';
    if (sysMeta.entry.data.state === 'fault' || sysMeta.entry.data.estop_latched) return 'fault';
    return 'healthy';
  }

  function evalMotorDriver() {
    if (!motorMeta.entry) return 'unknown';
    if (motorMeta.stale) return 'unknown';
    const d = motorMeta.entry.data;
    if (d.estop_cut || d.error_code || (d.channels || []).some((c) => c.fault && c.fault !== 'none')) {
      return 'fault';
    }
    return 'healthy';
  }

  function evalSensors() {
    if (!sensorMeta.entry) return 'unknown';
    if (sensorMeta.stale) return 'unknown';
    const d = sensorMeta.entry.data;
    if (d.status === 'unavailable') return 'unavailable';
    if (d.status === 'fault' || d.error_code) return 'fault';
    return 'healthy';
  }

  function evalCamera() {
    if (!camMeta.entry) return 'unknown';
    if (camMeta.stale) return 'unknown';
    const d = camMeta.entry.data;
    if (d.status === 'unavailable') return 'unavailable';
    if (d.status === 'offline') return 'unavailable';
    if (d.status === 'fault' || d.error_code) return 'fault';
    if (d.status === 'streaming' || d.status === 'ready') return 'healthy';
    return 'unknown';
  }

  function evalAi() {
    if (!aiMeta.entry) return 'not_installed';
    if (aiMeta.stale) return 'unknown';
    const d = aiMeta.entry.data;
    if (d.error_code === 'HARDWARE_UNAVAILABLE' || d.status === 'unavailable') return 'not_installed';
    if (d.status === 'offline') return 'unavailable';
    if (d.status === 'fault' || d.error_code) return 'fault';
    if (d.status === 'active' || d.status === 'idle') return 'healthy';
    return 'unknown';
  }

  function evalServer() {
    if (!serverHealth) return 'unknown';
    if (!serverHealth.ok) return 'fault';
    if (conn.connectionState === 'connected') return 'healthy';
    return 'unavailable';
  }

  const espHealth = evalEsp32();
  const motorHealth = evalMotorDriver();
  const sensorHealth = evalSensors();
  const camHealth = evalCamera();
  const aiHealth = evalAi();
  const srvHealth = evalServer();

  const isRoverStopped =
    roverConnected &&
    sysMeta.entry &&
    !sysMeta.stale &&
    motorMeta.entry &&
    !motorMeta.stale &&
    typeof motorMeta.entry.data.commanded_speed_pct === 'number' &&
    motorMeta.entry.data.commanded_speed_pct === 0 &&
    typeof sysMeta.entry.data.active_lease_remaining_ms === 'number' &&
    sysMeta.entry.data.active_lease_remaining_ms === 0;

  async function runDiagnostics() {
    setDiagRunning(true);
    const now = Date.now();
    const results = [];

    // 1. Server HTTP
    try {
      const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
      results.push({
        name: 'Server HTTP API',
        status: res.ok ? 'pass' : 'fail',
        time: Date.now(),
        detail: `HTTP ${res.status}`,
      });
    } catch {
      results.push({
        name: 'Server HTTP API',
        status: 'fail',
        time: Date.now(),
        detail: 'Unreachable',
      });
    }

    // 2. Rover ping
    const ping = await conn.sendPing('rover');
    results.push({
      name: 'ESP32 / Rover Ping',
      status: ping.status === 'accepted' ? 'pass' : ping.status === 'timeout' ? 'unknown' : 'fail',
      time: Date.now(),
      detail: ping.status === 'accepted' ? `Accepted (${ping.rttMs} ms)` : `${ping.errorCode || ping.status}`,
    });

    // 3. Part-by-part honest diagnostics
    const checks = [
      ['ESP32 Telemetry Freshness', espHealth, sysMeta.entry?.data?.error_code || `Checked age <= ${(sysMeta.staleAfterMs ?? 3000) / 1000}s`],
      ['Motor Driver Status', motorHealth, motorMeta.entry?.data?.error_code || 'No channel faults'],
      ['Sensors Validity', sensorHealth, sensorMeta.entry?.data?.error_code || 'All reported sensors valid'],
      ['Camera Metadata', camHealth, camMeta.entry?.data?.error_code || camMeta.entry?.data?.status || 'Unknown'],
      ['AI Subsystem', aiHealth, aiMeta.entry?.data?.error_code || aiMeta.entry?.data?.status || 'Not installed'],
    ];
    for (const [name, h, detail] of checks) {
      results.push({
        name,
        status: h === 'healthy' ? 'pass' : h === 'fault' ? 'fail' : 'unknown',
        time: now,
        detail: `${HEALTH_STYLE[h]?.label || h} · ${detail}`,
      });
    }

    setDiagResults(results);
    setDiagRunning(false);
  }

  async function handleSafeRestart() {
    setRestartMsg(null);
    setRestartErr(null);
    setRestarting(true);
    try {
      const res = await fetch('/api/system/restart', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRestartErr(data.error || `HTTP ${res.status}`);
      } else {
        setRestartMsg(`Safe restart completed. Restart count: ${data.restartCount ?? 'Unknown'}. Mode is Standby.`);
        setConfirmRestart(false);
      }
    } catch {
      setRestartErr('Server unreachable.');
    } finally {
      setRestarting(false);
    }
  }

  const sData = sysMeta.entry?.data;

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
              Each part is checked on its own. Not Installed, Unavailable, Unknown, and Fault stay separate.
            </p>
          </div>
        </div>

        {conn.isSimulated && isAdmin && simStatus?.simulated === true && (
          <button
            type="button"
            onClick={toggleAiInstalled}
            className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
          >
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
            AI Module: {simStatus.hasAiInstalled ? 'Installed' : 'Not Installed'}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[12px]" aria-label="Health state legend">
        <span className="sx-section-label">States:</span>
        {Object.entries(HEALTH_STYLE).map(([k, v]) => {
          const StIcon = v.icon;
          return (
            <span
              key={k}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 font-semibold ${v.pill}`}
            >
              <StIcon className="h-3 w-3" aria-hidden="true" />
              {v.label}
            </span>
          );
        })}
      </div>

      {/* Part-by-Part Health Grid */}
      <section aria-label="Subsystem health cards" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <PartHealthCard
          name="ESP32 Controller"
          icon={Cpu}
          healthState={espHealth}
          simulated={conn.isSimulated}
          connectionStateText={roverConnected ? 'Online' : 'Offline'}
          lastUpdatedAt={sysMeta.entry?.timestamp ?? null}
          ageMs={sysMeta.ageMs}
          errorText={sData?.error_code || null}
          lastGoodAt={conn.lastGoodAt.system}
          tempC={sData?.temperature_c ?? null}
          extra={[
            ['Firmware', sData?.fw_version ?? 'Unknown'],
            ['Uptime', sData && !sysMeta.stale ? formatUptime(sData.uptime_ms) : 'Unknown'],
            ['Restart Count', sData?.restart_count ?? 'Unknown'],
            ['Reset Reason', sData?.last_reset_reason ?? 'Unknown'],
          ]}
        />

        <PartHealthCard
          name="Motor Driver"
          icon={Cog}
          healthState={motorHealth}
          simulated={conn.isSimulated}
          connectionStateText={motorMeta.entry ? (motorMeta.stale ? 'Stale' : 'Reporting') : 'No Data'}
          lastUpdatedAt={motorMeta.entry?.timestamp ?? null}
          ageMs={motorMeta.ageMs}
          errorText={
            motorMeta.entry?.data?.error_code ||
            motorMeta.entry?.data?.channels?.find((c) => c.fault !== 'none')?.fault ||
            null
          }
          lastGoodAt={conn.lastGoodAt.motors}
          tempC={motorMeta.entry?.data?.channels?.[0]?.temp_c ?? null}
          extra={[
            ['Driver Enabled', motorMeta.entry ? (motorMeta.entry.data.enabled ? 'Yes' : 'No') : 'Unknown'],
            ['E-Stop Cut', motorMeta.entry ? (motorMeta.entry.data.estop_cut ? 'Cut' : 'Clear') : 'Unknown'],
          ]}
        />

        <PartHealthCard
          name="Sensors"
          icon={Radar}
          healthState={sensorHealth}
          simulated={conn.isSimulated}
          connectionStateText={sensorMeta.entry ? (sensorMeta.stale ? 'Stale' : 'Reporting') : 'No Data'}
          lastUpdatedAt={sensorMeta.entry?.timestamp ?? null}
          ageMs={sensorMeta.ageMs}
          errorText={sensorMeta.entry?.data?.error_code || null}
          lastGoodAt={conn.lastGoodAt.sensors}
          tempC={sensorMeta.entry?.data?.environment?.temp_c ?? null}
          extra={[
            ['Status', sensorMeta.entry?.data?.status ?? 'Unknown'],
            ['Count', sensorMeta.entry?.data?.range_sensors?.length ?? 'Unknown'],
          ]}
        />

        <PartHealthCard
          name="Camera"
          icon={Camera}
          healthState={camHealth}
          simulated={conn.isSimulated}
          connectionStateText={camMeta.entry ? (camMeta.stale ? 'Stale' : camMeta.entry.data.status) : 'No Data'}
          lastUpdatedAt={camMeta.entry?.timestamp ?? null}
          ageMs={camMeta.ageMs}
          errorText={camMeta.entry?.data?.error_code || null}
          lastGoodAt={conn.lastGoodAt.camera}
          tempC={null}
          extra={[
            ['Protocol', camMeta.entry?.data?.stream_protocol ?? 'Unknown'],
            ['FPS', camMeta.entry?.data?.fps ?? 'Unknown'],
          ]}
        />

        <PartHealthCard
          name="AI Computer"
          icon={BrainCircuit}
          healthState={aiHealth}
          simulated={conn.isSimulated}
          connectionStateText={
            aiHealth === 'not_installed'
              ? 'Not Installed'
              : aiMeta.entry
                ? aiMeta.stale
                  ? 'Stale'
                  : aiMeta.entry.data.status
                : 'No Data'
          }
          lastUpdatedAt={aiMeta.entry?.timestamp ?? null}
          ageMs={aiMeta.ageMs}
          errorText={aiMeta.entry?.data?.error_code || null}
          lastGoodAt={conn.lastGoodAt.ai}
          tempC={aiMeta.entry?.data?.temp_c ?? null}
          extra={[
            ['Model', aiMeta.entry?.data?.model_name ?? 'None'],
            ['Latency', aiMeta.entry?.data?.latency_ms != null ? `${aiMeta.entry.data.latency_ms} ms` : 'Unknown'],
          ]}
        />

        <PartHealthCard
          name="Server"
          icon={Server}
          healthState={srvHealth}
          connectionStateText={conn.connectionState}
          lastUpdatedAt={conn.lastMessageAt ?? serverHealth?.checkedAt ?? null}
          ageMs={conn.lastMessageAt != null ? Math.max(0, conn.nowMs - conn.lastMessageAt) : null}
          errorText={serverHealth && !serverHealth.ok ? `HTTP ${serverHealth.status}` : null}
          lastGoodAt={serverHealth?.ok ? serverHealth.checkedAt : null}
          tempC={null}
          extra={[
            ['Rover Link', conn.roverLinkState],
            ['WS Errors', String(conn.errorCount)],
          ]}
        />
      </section>

      <section className="sx-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="sx-section-label">Checks</p>
            <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
              <Activity className="h-5 w-5 text-accent" aria-hidden="true" />
              Diagnostic Tests
            </h2>
            <p className="text-[12px] text-ink-muted">
              Shows Pass, Fail, or Unknown for each part with the check time.
            </p>
          </div>
          <button
            type="button"
            disabled={diagRunning}
            onClick={runDiagnostics}
            className="sx-btn-primary inline-flex min-h-11 items-center gap-2 cursor-pointer"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            {diagRunning ? 'Running...' : 'Run Diagnostics'}
          </button>
        </div>

        {diagResults && (
          <>
            <div className="space-y-2.5 md:hidden" aria-label="Diagnostic result cards">
              {diagResults.map((row) => (
                <article key={row.name} className="rounded-[12px] border border-border bg-canvas/50 p-3.5 space-y-1 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{row.name}</span>
                    <span
                      className={`inline-flex px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                        row.status === 'pass'
                          ? 'sx-badge-live'
                          : row.status === 'fail'
                            ? 'rounded-full border border-error-border bg-error-bg text-error-ink'
                            : 'sx-badge-stale'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <p className="text-[12px] text-ink-muted tabular-nums">{formatLocalTime(row.time)}</p>
                  <p className="text-[12px] text-ink break-words">{row.detail}</p>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-[12px] border border-border md:block">
              <table className="w-full min-w-[540px] border-collapse text-left text-[14px]">
                <thead className="bg-canvas text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  <tr>
                    <th className="border-b border-border px-4 py-2">Test</th>
                    <th className="border-b border-border px-4 py-2">Result</th>
                    <th className="border-b border-border px-4 py-2">Time</th>
                    <th className="border-b border-border px-4 py-2">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {diagResults.map((row) => (
                    <tr key={row.name}>
                      <td className="px-4 py-2 font-semibold text-ink">{row.name}</td>
                      <td className="px-4 py-2">
                        <span
                          className={`inline-flex px-2.5 py-0.5 text-[12px] font-semibold uppercase ${
                            row.status === 'pass'
                              ? 'sx-badge-live'
                              : row.status === 'fail'
                                ? 'rounded-full border border-error-border bg-error-bg text-error-ink'
                                : 'sx-badge-stale'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-[12px] text-ink-muted">{formatLocalTime(row.time)}</td>
                      <td className="px-4 py-2 text-ink">{row.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="sx-card-pink p-6 space-y-4">
        <div>
          <p className="sx-section-label">Maintenance</p>
          <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
            <RotateCw className="h-5 w-5 text-accent" aria-hidden="true" />
            Safe Restart (Stopped Only)
          </h2>
        </div>
        <p className="text-[14px] text-ink-muted">
          Allowed only when the rover is fully stopped. Admin only. Does not clear Emergency Stop.
        </p>

        {restartErr && <ErrorBox compact title="Restart rejected" description={restartErr} />}
        {restartMsg && (
          <div role="status" className="rounded-[12px] border border-soft-purple-border bg-soft-purple p-3 text-[14px] font-medium text-ink">
            {restartMsg}
          </div>
        )}

        <label className="flex items-center gap-2 text-[15px] text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={confirmRestart}
            disabled={!isAdmin || !isRoverStopped}
            onChange={(e) => setConfirmRestart(e.target.checked)}
            className="h-4 w-4"
          />
          <span>I confirm the rover is stopped and safe to restart.</span>
        </label>

        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            disabled={!isAdmin || !isRoverStopped || !confirmRestart || restarting}
            onClick={handleSafeRestart}
            className="sx-btn-strong inline-flex min-h-11 items-center gap-2 cursor-pointer"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            {restarting ? 'Restarting...' : 'Safe Restart'}
          </button>
          {!isRoverStopped && (
            <span className="text-[12px] font-semibold text-badge-stale-ink">
              Blocked: rover must be online and fully stopped.
            </span>
          )}
          {!isAdmin && (
            <span className="text-[12px] font-semibold text-ink-muted">
              Only Admin can restart the rover.
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
