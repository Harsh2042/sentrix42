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
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { ErrorBox } from '../components/StateBox';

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
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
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
    card: 'border-border bg-surface text-ink',
    pill: 'border-accent bg-loading-bg text-loading-ink',
  },
  not_installed: {
    label: 'Not Installed',
    icon: PackageX,
    card: 'border-dashed border-status-muted-border-400 border-2 bg-status-muted-bg-50 text-status-muted-ink-700',
    pill: 'border-status-muted-border-500 bg-surface text-status-muted-ink-700',
  },
  unavailable: {
    label: 'Unavailable',
    icon: CloudOff,
    card: 'border-dashed border-info-border-dashed border-2 bg-status-muted-bg-100 text-status-muted-ink-800',
    pill: 'border-status-muted-border-600 bg-surface text-status-muted-ink-800',
  },
  unknown: {
    label: 'Unknown',
    icon: HelpCircle,
    card: 'border-stale-border bg-stale-bg text-stale-ink',
    pill: 'border-stale-border bg-surface text-stale-ink',
  },
  fault: {
    label: 'Fault',
    icon: AlertOctagon,
    card: 'border-error-border border-2 bg-error-bg text-error-ink',
    pill: 'border-error-border bg-surface text-error-ink',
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
      className={`rounded-lg border p-4 space-y-3 ${st.card}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-bold text-ink">
          <PartIcon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
          {name}
        </h3>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {simulated && <SimBadge />}
          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${st.pill}`}
          >
            <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {st.label}
          </span>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="opacity-75">Connection</dt>
          <dd className="font-mono font-bold text-ink">{connectionStateText}</dd>
        </div>
        <div>
          <dt className="opacity-75">Data Age</dt>
          <dd className="font-mono font-bold text-ink">{ageMs != null ? formatAge(ageMs) : 'Unknown'}</dd>
        </div>
        <div>
          <dt className="opacity-75">Errors</dt>
          <dd className="truncate font-mono font-bold text-ink">{errorText || 'None'}</dd>
        </div>
        <div>
          <dt className="opacity-75">Temperature</dt>
          <dd className="font-mono font-semibold text-ink">
            {tempC != null ? `${tempC} °C` : 'Not measured'}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="opacity-75">Last updated</dt>
          <dd className="font-mono font-semibold text-ink">
            {lastUpdatedAt != null ? `${formatTime(lastUpdatedAt)}${ageMs != null ? ` (${formatAge(ageMs)})` : ''}` : 'Unknown'}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="opacity-75">Last Good Update</dt>
          <dd className="font-mono font-semibold text-ink">
            {lastGoodAt != null ? formatTime(lastGoodAt) : 'Unknown'}
          </dd>
        </div>
        {extra.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="opacity-75">{k}</dt>
            <dd className="truncate font-mono font-semibold text-ink">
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
              Every part is evaluated independently. Not Installed, Unavailable, Unknown, and Fault remain separate.
            </p>
          </div>
        </div>

        {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
          <button
            type="button"
            onClick={toggleAiInstalled}
            className="inline-flex items-center gap-1.5 rounded border border-stale-border bg-stale-bg px-2.5 py-1.5 text-xs font-bold text-stale-ink cursor-pointer"
          >
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            Sim AI Module: {simStatus.hasAiInstalled ? 'Installed' : 'Not Installed'}
          </button>
        )}
      </div>

      {/* Distinct state legend */}
      <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Health state legend">
        <span className="font-semibold text-ink-muted">States:</span>
        {Object.entries(HEALTH_STYLE).map(([k, v]) => {
          const StIcon = v.icon;
          return (
            <span
              key={k}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-bold uppercase ${v.pill}`}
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
          simulated={IS_SIMULATED}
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
          simulated={IS_SIMULATED}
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
          simulated={IS_SIMULATED}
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
          simulated={IS_SIMULATED}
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
          simulated={IS_SIMULATED}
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

      {/* Diagnostic Tests */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Activity className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              Diagnostic Tests
            </h2>
            <p className="text-xs text-ink-muted">
              Reports Pass, Fail, or Unknown per subsystem with exact test timestamp.
            </p>
          </div>
          <button
            type="button"
            disabled={diagRunning}
            onClick={runDiagnostics}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-60"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            {diagRunning ? 'Running...' : 'Run Diagnostics'}
          </button>
        </div>

        {diagResults && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2 pr-3 font-semibold">Test</th>
                  <th className="py-2 pr-3 font-semibold">Result</th>
                  <th className="py-2 pr-3 font-semibold">Time</th>
                  <th className="py-2 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {diagResults.map((row) => (
                  <tr key={row.name}>
                    <td className="py-2 pr-3 font-sans font-semibold text-ink">{row.name}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex rounded border px-1.5 py-0.5 font-bold uppercase ${
                          row.status === 'pass'
                            ? 'border-accent bg-loading-bg text-loading-ink'
                            : row.status === 'fail'
                              ? 'border-error-border bg-error-bg text-error-ink'
                              : 'border-stale-border bg-stale-bg text-stale-ink'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-ink-muted">{formatTime(row.time)}</td>
                    <td className="py-2 font-sans text-ink">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Safe Restart (ONLY when stopped) */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-ink">
          <RotateCw className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
          Safe Restart (Stopped Only)
        </h2>
        <p className="text-xs text-ink-muted">
          Restart is allowed only when the rover is completely stopped (no active motion lease). Authorized users only (Admin / Operator).
        </p>

        {restartErr && <ErrorBox compact title="Restart rejected" description={restartErr} />}
        {restartMsg && (
          <div role="status" className="rounded border border-accent bg-loading-bg p-2.5 text-xs font-medium text-loading-ink">
            {restartMsg}
          </div>
        )}

        <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={confirmRestart}
            disabled={!isAuthorized || !isRoverStopped}
            onChange={(e) => setConfirmRestart(e.target.checked)}
            className="h-4 w-4 accent-accent"
          />
          <span>I confirm the rover is stopped and safe to restart.</span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!isAuthorized || !isRoverStopped || !confirmRestart || restarting}
            onClick={handleSafeRestart}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            {restarting ? 'Restarting...' : 'Safe Restart'}
          </button>
          {!isRoverStopped && (
            <span className="text-xs font-semibold text-stale-ink">
              Blocked: rover must be online and fully stopped.
            </span>
          )}
          {!isAuthorized && (
            <span className="text-xs font-semibold text-ink-muted">
              Only Admin or Operator can restart the rover.
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
