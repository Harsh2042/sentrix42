import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BatteryWarning,
  Bell,
  BrainCircuit,
  Camera,
  Cog,
  Cpu,
  FlaskConical,
  Gamepad2,
  HeartPulse,
  Radar,
  RefreshCw,
  Send,
  Unplug,
  Video,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { useAuth } from '../context/AuthContext';
import {
  EmptyBox,
  ErrorBox,
  LoadingBox,
  StaleBox,
} from '../components/StateBox';
import { MiniChart } from '../components/MiniChart';
import { formatModeName } from '../lib/modeLabel';
import { formatStaleLabel } from '../lib/telemetryRates';

const CONNECTION_TEXT = {
  connected: 'Connected',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
  unknown: 'Unknown',
};

function formatModeLabel(rawMode, emergencyLatched) {
  if (emergencyLatched) return 'Emergency';
  return formatModeName(rawMode);
}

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
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatBytes(bytes) {
  if (bytes == null) return 'Unknown';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function sourceLabel(source) {
  if (!source) return 'Unknown';
  if (source === 'rover') return IS_SIMULATED ? 'rover (Simulated)' : 'rover';
  return source;
}

function SimBadge({ label = 'Simulated' }) {
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
      {label}
    </span>
  );
}

function FreshnessFooter({ entry, ageMs, stale, staleAfterMs }) {
  if (!entry) return null;
  const staleText = formatStaleLabel(staleAfterMs);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-current/15 pt-2 font-mono text-[11px] opacity-85">
      <span title={new Date(entry.timestamp).toISOString()}>
        {stale ? staleText : 'Fresh'} · Last updated: {formatTime(entry.timestamp)} ({formatAge(ageMs)})
      </span>
      <span>Source: {sourceLabel(entry.source)}</span>
    </div>
  );
}

function MetricCard({ title, icon: CardIcon, meta, connectionState, hasError, renderBody }) {
  const { entry, ageMs, stale, staleAfterMs } = meta;

  if (!entry) {
    if (connectionState === 'connecting' || connectionState === 'reconnecting') {
      return <LoadingBox compact title={title} description="Waiting for first reading." />;
    }
    return <EmptyBox compact title={title} description="Status: Unknown (no reading received yet)." />;
  }

  const errMsg = hasError ? hasError(entry.data) : null;
  const body = renderBody(entry.data);
  const staleText = formatStaleLabel(staleAfterMs);

  if (stale) {
    return (
      <StaleBox
        compact
        title={title}
        description={errMsg ? `${staleText} · ${errMsg}` : `Reading has not refreshed within ${(staleAfterMs ?? 2000) / 1000} seconds.`}
        lastUpdated={`${formatTime(entry.timestamp)} (${formatAge(ageMs)})`}
      >
        <div className="mb-2 flex items-center gap-2"><SimBadge /></div>
        {body}
        <FreshnessFooter entry={entry} ageMs={ageMs} stale staleAfterMs={staleAfterMs} />
      </StaleBox>
    );
  }

  if (errMsg) {
    return (
      <ErrorBox compact title={title} description={errMsg}>
        <div className="mb-2 flex items-center gap-2"><SimBadge /></div>
        {body}
        <FreshnessFooter entry={entry} ageMs={ageMs} stale={false} staleAfterMs={staleAfterMs} />
      </ErrorBox>
    );
  }

  return (
    <section
      aria-label={`${title} card`}
      className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 text-ink"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <CardIcon className="h-4 w-4 text-accent" aria-hidden="true" />
            {title}
          </h3>
          <SimBadge />
        </div>
        <div className="mt-2.5">{body}</div>
      </div>
      <FreshnessFooter entry={entry} ageMs={ageMs} stale={false} staleAfterMs={staleAfterMs} />
    </section>
  );
}

function KeyValGrid({ items }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="truncate font-mono font-semibold text-ink">
            {value === null || value === undefined ? 'Unknown' : String(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const QUICK_LINKS = [
  { id: 'robot-control', label: 'Control', icon: Gamepad2 },
  { id: 'live-surveillance', label: 'Surveillance', icon: Video },
  { id: 'sensor-monitoring', label: 'Sensors', icon: Radar },
  { id: 'alerts', label: 'Alerts', icon: Bell },
  { id: 'system-health', label: 'Health', icon: HeartPulse },
];

export function OverviewPage({ page, headingRef, onNavigate }) {
  const Icon = page.icon;
  const conn = useRoverConnection();
  const { user, refreshSession } = useAuth();
  const isAdmin = user?.role === 'Admin';

  const [modeHistory, setModeHistory] = useState([]);
  const [auditRecent, setAuditRecent] = useState([]);
  const [simStatus, setSimStatus] = useState(null);
  const [simError, setSimError] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  const fetchActivity = useCallback(async () => {
    try {
      const reqs = [fetch('/api/modes/history', { credentials: 'same-origin' })];
      const isAdmin = user?.role === 'Admin';
      if (isAdmin) {
        reqs.push(fetch('/api/audit?limit=8', { credentials: 'same-origin' }));
      }
      const results = await Promise.all(reqs);
      if (results.some((r) => r.status === 401)) {
        await refreshSession();
        return;
      }
      if (results[0].ok) {
        const mh = await results[0].json();
        setModeHistory((mh.entries || []).slice(0, 6));
      }
      if (isAdmin && results[1]?.ok) {
        const aud = await results[1].json();
        setAuditRecent((aud.entries || []).slice(0, 6));
      }
    } catch {
      // ignore transient error
    }
  }, [refreshSession, user?.role]);

  useEffect(() => {
    fetchActivity();
    const id = setInterval(fetchActivity, 4000);
    return () => clearInterval(id);
  }, [fetchActivity]);

  const fetchSimStatus = useCallback(async () => {
    if (!IS_SIMULATED || !isAdmin) {
      setSimStatus(null);
      setSimError(null);
      return;
    }
    try {
      const res = await fetch('/api/sim/status', { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      setSimStatus(d?.simulated ? d : null);
      setSimError(null);
    } catch {
      setSimError('Server simulator fault API unreachable.');
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchSimStatus();
    if (!IS_SIMULATED || !isAdmin) return undefined;
    const id = setInterval(fetchSimStatus, 3000);
    return () => clearInterval(id);
  }, [fetchSimStatus, isAdmin]);

  async function toggleSimFault(key) {
    if (!isAdmin) return;
    setActionBusy(true);
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: !(simStatus?.faults?.[key] ?? false) }),
      });
      if (res.ok) {
        setSimStatus(await res.json());
        setSimError(null);
      }
    } catch {
      setSimError(`Could not update ${key}.`);
    } finally {
      setActionBusy(false);
    }
  }

  async function triggerSimDrop() {
    if (!isAdmin) return;
    setActionBusy(true);
    try {
      const res = await fetch('/api/sim/drop', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationMs: 5000 }),
      });
      if (res.ok) {
        setSimStatus(await res.json());
        setSimError(null);
      }
    } catch {
      setSimError('Could not trigger 5s drop.');
    } finally {
      setActionBusy(false);
    }
  }

  const sysMeta = conn.getStreamMeta('system');
  const netMeta = conn.getStreamMeta('network');
  const batMeta = conn.getStreamMeta('battery');
  const motorMeta = conn.getStreamMeta('motors');
  const sensorMeta = conn.getStreamMeta('sensors');
  const camMeta = conn.getStreamMeta('camera');
  const aiMeta = conn.getStreamMeta('ai');

  const isOnline =
    conn.connectionState === 'connected' && conn.roverLinkState === 'connected';
  const emergencyLatched = Boolean(
    conn.emergency?.latched || sysMeta.entry?.data?.estop_latched
  );
  const estopStateLabel = emergencyLatched
    ? conn.emergency?.status === 'stop_sent'
      ? 'Stop sent'
      : conn.emergency?.status === 'unconfirmed'
        ? 'Not confirmed (use physical stop)'
        : 'Stopped (Latched)'
    : sysMeta.entry && !sysMeta.stale
      ? 'Clear'
      : 'Unknown';

  const cpuReported =
    sysMeta.entry?.data?.cpu_pct !== null &&
    sysMeta.entry?.data?.cpu_pct !== undefined;
  const memReported =
    sysMeta.entry?.data?.memory_free_bytes !== null &&
    sysMeta.entry?.data?.memory_free_bytes !== undefined;

  const recentActivity = useMemo(() => {
    const items = [];
    for (const mh of modeHistory) {
      items.push({
        id: `mh-${mh.id}`,
        epochMs: mh.epochMs,
        source: mh.source,
        label: `Mode ${formatModeLabel(mh.fromMode, false)} → ${formatModeLabel(mh.toMode, false)} (${mh.status})`,
        detail: mh.reason || mh.errorCode || '',
        tone: mh.status === 'rejected' ? 'error' : 'info',
      });
    }
    for (const aud of auditRecent) {
      items.push({
        id: `aud-${aud.epochMs}-${aud.event}-${aud.action || ''}`,
        epochMs: aud.epochMs,
        source: `audit/${aud.channel}`,
        label: `${aud.event}${aud.username ? ` · ${aud.username}` : ''}`,
        detail: aud.reason || aud.action || '',
        tone:
          aud.event === 'login_failed' || aud.event === 'rejected_action'
            ? 'error'
            : 'neutral',
      });
    }
    for (const al of conn.alerts.slice(0, 4)) {
      items.push({
        id: `al-${al.alert_id}-${al.event}-${al.timestamp}`,
        epochMs: al.timestamp,
        source: al.source || 'rover',
        label: `Alert ${al.event}: ${al.code}`,
        detail: al.message,
        tone: al.active ? 'error' : 'info',
      });
    }
    return items.sort((a, b) => b.epochMs - a.epochMs).slice(0, 8);
  }, [auditRecent, conn.alerts, modeHistory]);

  const lastConfirmed = conn.lastConfirmedCommand;
  const lastAi = conn.lastAiEvent;
  const lastConnTs = conn.lastRoverMessageAt || conn.roverLinkTimestamp || null;
  const lastConnAge = lastConnTs != null ? Math.max(0, conn.nowMs - lastConnTs) : null;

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
              Home status summary, live subsystem health, quick links, charts, and recent activity.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-ink-muted">
          <span>
            Freshness: <strong className="text-ink">{lastConnAge != null ? (lastConnAge > conn.staleAfterMs ? `Stale (${formatAge(lastConnAge)})` : `Fresh (${formatAge(lastConnAge)})`) : 'Unknown'}</strong>
          </span>
          <span>·</span>
          <span>
            Source: <strong className="text-ink">{IS_SIMULATED ? 'pretend-rover (Simulated)' : 'rover'}</strong>
          </span>
        </div>
      </div>

      {/* Hero Status Banner */}
      <section
        aria-label="Robot overall status"
        className={`rounded-xl border-2 p-5 ${
          emergencyLatched
            ? 'border-danger-solid-active bg-danger-solid text-on-solid'
            : isOnline
              ? 'border-accent bg-surface text-ink'
              : 'border-error-border bg-error-bg text-error-ink'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${
                  emergencyLatched
                    ? 'bg-on-solid text-danger-ink-strong'
                    : isOnline
                      ? 'bg-accent text-on-solid'
                      : 'bg-error-border text-on-solid'
                }`}
              >
                {isOnline ? (
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isOnline ? 'Online' : 'Offline'}
              </span>
              <h2 className="text-xl font-extrabold tracking-tight">
                Sentrix 2
              </h2>
              <span className="font-mono text-xs opacity-85">ID: Unknown</span>
            </div>
            <p className="text-xs opacity-90">
              Web App → Server: <strong>{CONNECTION_TEXT[conn.connectionState]}</strong> · Server → Rover: <strong>{CONNECTION_TEXT[conn.roverLinkState]}</strong>
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-4">
            <div>
              <dt className="opacity-75">Mode</dt>
              <dd className="font-mono text-sm font-bold">
                {formatModeLabel(sysMeta.entry?.data?.mode, emergencyLatched)}
                {sysMeta.stale && !emergencyLatched ? ' (Stale)' : ''}
              </dd>
            </div>
            <div>
              <dt className="opacity-75">Emergency Stop</dt>
              <dd className="font-mono text-sm font-bold">{estopStateLabel}</dd>
            </div>
            <div>
              <dt className="opacity-75">Uptime</dt>
              <dd className="font-mono text-sm font-bold">
                {sysMeta.entry && !sysMeta.stale
                  ? formatUptime(sysMeta.entry.data.uptime_ms)
                  : 'Unknown'}
              </dd>
            </div>
            <div>
              <dt className="opacity-75">Last Connection</dt>
              <dd className="font-mono text-sm font-bold">
                {lastConnTs ? formatTime(lastConnTs) : 'Unknown'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Quick Links */}
      <nav aria-label="Quick links" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {QUICK_LINKS.map((item) => {
          const LinkIcon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className="flex min-h-12 items-center justify-center gap-2 rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm font-bold text-ink transition-colors hover:border-accent hover:bg-loading-bg hover:text-accent cursor-pointer"
            >
              <LinkIcon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Subsystem Cards */}
      <section aria-labelledby="subsystem-cards-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="subsystem-cards-heading" className="text-lg font-semibold text-ink">
            Subsystems
          </h2>
          <SimBadge />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <MetricCard
            title="Battery"
            icon={batMeta.entry?.data?.low_voltage_warning ? BatteryWarning : BatteryCharging}
            meta={batMeta}
            connectionState={conn.connectionState}
            hasError={(d) =>
              d.low_voltage_warning || d.error_code
                ? `${d.error_code || d.status} (${d.voltage_v} V, ${d.soc_pct}%)`
                : null
            }
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', d.status],
                  ['Charge', d.soc_pct != null ? `${d.soc_pct}%` : null],
                  ['Voltage', d.voltage_v != null ? `${d.voltage_v} V` : null],
                  ['Current', d.current_a != null ? `${d.current_a} A` : null],
                  ['Power', d.power_w != null ? `${d.power_w} W` : null],
                  ['Temp', d.temp_c != null ? `${d.temp_c} °C` : null],
                ]}
              />
            )}
          />

          <MetricCard
            title="Wi-Fi Signal"
            icon={Wifi}
            meta={netMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `Network error: ${d.error_code}` : null)}
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Signal', d.rssi_dbm != null ? `${d.rssi_dbm} dBm` : null],
                  ['RTT', d.rtt_ms != null ? `${d.rtt_ms} ms` : null],
                  ['Link State', d.link_state],
                  ['Transport', d.transport],
                  ['Packet Loss', d.packet_loss_pct != null ? `${d.packet_loss_pct}%` : null],
                  ['Reconnects', d.reconnect_count],
                ]}
              />
            )}
          />

          <MetricCard
            title="Motor"
            icon={Cog}
            meta={motorMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `Motor state: ${d.error_code}` : null)}
            renderBody={(d) => {
              const left = d.channels?.[0];
              const right = d.channels?.[1];
              const hasEnc = left?.rpm != null && left?.encoder_ticks != null;
              return (
                <KeyValGrid
                  items={[
                    ['Enabled', d.enabled ? 'Yes' : 'No'],
                    ['E-Stop Cut', d.estop_cut ? 'Cut' : 'Clear'],
                    ['Direction', d.commanded_direction],
                    ['Speed', `${d.commanded_speed_pct}%`],
                    ['Left Duty', left?.duty_pct != null ? `${left.duty_pct}%` : null],
                    ['Right Duty', right?.duty_pct != null ? `${right.duty_pct}%` : null],
                    ...(hasEnc
                      ? [
                          ['Left RPM', `${left.rpm} rpm`],
                          ['Right RPM', right?.rpm != null ? `${right.rpm} rpm` : null],
                        ]
                      : []),
                  ]}
                />
              );
            }}
          />

          <MetricCard
            title="Sensor"
            icon={Radar}
            meta={sensorMeta}
            connectionState={conn.connectionState}
            hasError={(d) =>
              d.status === 'fault' || d.error_code
                ? `Sensor fault: ${d.error_code || d.status}`
                : null
            }
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', d.status],
                  [
                    'Front Range',
                    d.range_sensors?.[0]?.distance_m != null
                      ? `${d.range_sensors[0].distance_m} m`
                      : d.range_sensors?.[0]?.status || 'Unknown',
                  ],
                  ['IMU Calibrated', d.imu?.calibrated ? 'Yes' : 'No'],
                  ['GPS Fix', d.gps?.fix_type ?? null],
                  ['Satellites', d.gps?.satellites ?? null],
                  ['Env Temp', d.environment?.temp_c != null ? `${d.environment.temp_c} °C` : null],
                ]}
              />
            )}
          />

          <MetricCard
            title="Camera"
            icon={Camera}
            meta={camMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `Camera error: ${d.error_code}` : null)}
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', d.status],
                  ['Protocol', d.stream_protocol],
                  ['Resolution', d.width_px && d.height_px ? `${d.width_px}×${d.height_px}` : null],
                  ['FPS', d.fps],
                  ['Bitrate', d.bitrate_kbps != null ? `${d.bitrate_kbps} kbit/s` : null],
                  ['Stream Ref', d.stream_ref],
                ]}
              />
            )}
          />

          <MetricCard
            title="AI"
            icon={BrainCircuit}
            meta={aiMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `AI error: ${d.error_code}` : null)}
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', d.status],
                  ['Model', d.model_name],
                  ['FPS', d.inference_fps],
                  ['Latency', d.latency_ms != null ? `${d.latency_ms} ms` : null],
                  ['Detections', d.detections_count],
                  ['Top Label', d.detections?.[0]?.label ?? 'None'],
                ]}
              />
            )}
          />

          {/* Show CPU and Memory card ONLY when reported */}
          {(cpuReported || memReported) && (
            <MetricCard
              title="CPU & Memory"
              icon={Cpu}
              meta={sysMeta}
              connectionState={conn.connectionState}
              hasError={null}
              renderBody={(d) => (
                <KeyValGrid
                  items={[
                    ['CPU Usage', d.cpu_pct != null ? `${d.cpu_pct}%` : 'Not reported'],
                    [
                      'Free Memory',
                      d.memory_free_bytes != null
                        ? formatBytes(d.memory_free_bytes)
                        : 'Not reported',
                    ],
                    ['Controller Temp', d.temperature_c != null ? `${d.temperature_c} °C` : null],
                    ['Firmware', d.fw_version],
                  ]}
                />
              )}
            />
          )}
        </div>
      </section>

      {/* Small History Charts (only rendered with data when history exists) */}
      <section aria-labelledby="charts-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="charts-heading" className="text-lg font-semibold text-ink">
            Recent Trends
          </h2>
          <SimBadge />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <MiniChart
            title="Battery Voltage"
            samples={conn.history.battery}
            valueKey="value"
            unit="V"
            source={sourceLabel(batMeta.entry?.source || 'rover')}
            freshnessLabel={batMeta.entry ? formatAge(batMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={batMeta.entry?.timestamp ?? null}
            stale={batMeta.stale}
            strokeColor="var(--color-chart-1)"
            badge={<SimBadge />}
          />
          <MiniChart
            title="Front Range Sensor"
            samples={conn.history.sensor}
            valueKey="value"
            unit="m"
            source={sourceLabel(sensorMeta.entry?.source || 'rover')}
            freshnessLabel={sensorMeta.entry ? formatAge(sensorMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={sensorMeta.entry?.timestamp ?? null}
            stale={sensorMeta.stale}
            strokeColor="var(--color-chart-2)"
            badge={<SimBadge />}
          />
          <MiniChart
            title="Connection Quality (RSSI)"
            samples={conn.history.connection}
            valueKey="rssi"
            unit="dBm"
            source={sourceLabel(netMeta.entry?.source || 'rover')}
            freshnessLabel={netMeta.entry ? formatAge(netMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={netMeta.entry?.timestamp ?? null}
            stale={netMeta.stale}
            strokeColor="var(--color-chart-3)"
            badge={<SimBadge />}
          />
        </div>
      </section>

      {/* Last Confirmed Command + Latest AI Event */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Last Confirmed Command</h2>
            <SimBadge />
          </div>
          {lastConfirmed ? (
            <>
              <KeyValGrid
                items={[
                  ['Command', lastConfirmed.type],
                  ['Status', lastConfirmed.status],
                  ['Source', lastConfirmed.source],
                  ['RTT', lastConfirmed.rttMs != null ? `${lastConfirmed.rttMs} ms` : null],
                  ['Timestamp', formatTime(lastConfirmed.timestamp)],
                  ['Seq', lastConfirmed.seq],
                ]}
              />
              <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
                Last updated: {formatTime(lastConfirmed.timestamp)} ({formatAge(Math.max(0, conn.nowMs - lastConfirmed.timestamp))}) · Source: {lastConfirmed.source}
              </p>
            </>
          ) : (
            <EmptyBox
              compact
              title="No confirmed command yet"
              description="Waiting for an accepted command.ack reply."
            />
          )}
        </div>

        <div className="rounded-lg border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Latest AI Event</h2>
            <SimBadge />
          </div>
          {lastAi ? (
            <>
              <KeyValGrid
                items={[
                  ['Model', lastAi.modelName],
                  ['Status', lastAi.status],
                  ['Detections', lastAi.detectionsCount],
                  [
                    'Top Detection',
                    lastAi.topLabel
                      ? typeof lastAi.topConfidence === 'number'
                        ? `${lastAi.topLabel} (${Math.round(lastAi.topConfidence * 100)}%)`
                        : `${lastAi.topLabel} (confidence Unknown)`
                      : 'None',
                  ],
                  ['Distance', lastAi.topDistanceM != null ? `${lastAi.topDistanceM} m` : null],
                  ['Error', lastAi.errorCode ?? 'None'],
                ]}
              />
              <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
                Last updated: {formatTime(lastAi.timestamp)} ({formatAge(Math.max(0, conn.nowMs - lastAi.receivedAt))}) · Source: {sourceLabel(lastAi.source)}
              </p>
            </>
          ) : (
            <EmptyBox
              compact
              title="No AI event yet"
              description="Waiting for AI telemetry from the rover."
            />
          )}
        </div>
      </section>

      {/* Latest Alerts + Recent Activity */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Latest Alerts</h2>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="text-xs font-semibold text-accent hover:underline cursor-pointer"
            >
              View Alerts
            </button>
          </div>
          {conn.alerts.length === 0 ? (
            <EmptyBox compact title="No alerts" description="No alerts have been raised in this session." />
          ) : (
            <ul className="space-y-2 text-xs">
              {conn.alerts.slice(0, 5).map((al, idx) => (
                <li
                  key={`${al.alert_id}-${al.event}-${idx}`}
                  className={`rounded border p-2.5 ${
                    al.active
                      ? 'border-error-border bg-error-bg text-error-ink'
                      : 'border-border bg-surface-subtle text-ink'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold">
                      {al.code} ({al.event})
                    </span>
                    <span className="font-mono opacity-80">
                      {formatTime(al.timestamp)} · {sourceLabel(al.source)}
                    </span>
                  </div>
                  <p className="mt-0.5">{al.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Recent Activity</h2>
            <button
              type="button"
              onClick={fetchActivity}
              className="inline-flex items-center gap-1 rounded border border-border-strong bg-surface px-2 py-1 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Refresh
            </button>
          </div>
          {recentActivity.length === 0 ? (
            <EmptyBox compact title="No recent activity" description="Mode changes, alerts, and security events will appear here." />
          ) : (
            <ul className="divide-y divide-border text-xs">
              {recentActivity.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p
                      className={`font-semibold ${
                        item.tone === 'error' ? 'text-error-ink' : 'text-ink'
                      }`}
                    >
                      {item.label}
                    </p>
                    {item.detail && (
                      <p className="truncate text-ink-muted">{item.detail}</p>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                    {formatTime(item.epochMs)} · {item.source}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Collapsible Connection & Pretend-Rover Test Tools */}
      <details className="rounded-lg border border-border bg-surface p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-ink">
          <span className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-stale-ink" aria-hidden="true" />
            Connection & Simulated Fault Testing Tools
          </span>
          <SimBadge label="Test Tools" />
        </summary>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs text-ink-muted">
              Shared WebSocket ({conn.wsUrl}) · Out seq: <strong className="font-mono">{conn.outSeq}</strong> · In seq: <strong className="font-mono">{conn.inSeq}</strong> · Reconnects: <strong className="font-mono">{conn.reconnectAttempt}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              {conn.connectionState === 'disconnected' ? (
                <button
                  type="button"
                  onClick={conn.connect}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-on-solid hover:bg-accent-hover cursor-pointer"
                >
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  Connect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={conn.disconnect}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                >
                  <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                  Disconnect
                </button>
              )}
              <button
                type="button"
                onClick={() => conn.sendPing('rover')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-accent bg-surface px-3 py-1.5 text-xs font-semibold text-accent hover:bg-loading-bg cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send Ping
              </button>
              <button
                type="button"
                onClick={() => conn.requestTelemetry(['all'], 'rover')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Request Snapshot
              </button>
            </div>
          </div>

          {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
            <div className="space-y-2">
              {simError && (
                <p className="text-xs font-semibold text-error-ink">{simError}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={() => toggleSimFault('lowBattery')}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:opacity-50"
                >
                  <BatteryWarning className="h-3.5 w-3.5" aria-hidden="true" />
                  Low Battery: {simStatus?.faults?.lowBattery ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={() => toggleSimFault('brokenSensor')}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:opacity-50"
                >
                  <Radar className="h-3.5 w-3.5" aria-hidden="true" />
                  Broken Sensor: {simStatus?.faults?.brokenSensor ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={() => toggleSimFault('lostConnection')}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:opacity-50"
                >
                  <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                  Lost Link: {simStatus?.faults?.lostConnection ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={triggerSimDrop}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:opacity-50"
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  Drop 5s
                </button>
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
