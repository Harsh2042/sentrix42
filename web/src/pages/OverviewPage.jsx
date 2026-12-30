import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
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
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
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
  disconnected: 'Offline',
  unknown: 'Unknown',
};

const COMMAND_NAMES = {
  'control.move': 'Move',
  'control.stop': 'Stop',
  'control.estop': 'Emergency Stop',
  'control.estop_reset': 'Reset Emergency',
  'mode.set': 'Change Mode',
  'system.ping': 'Check Link',
  'telemetry.request': 'Refresh Readings',
};

function formatModeLabel(rawMode, emergencyLatched) {
  if (emergencyLatched) return 'Emergency';
  return formatModeName(rawMode);
}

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
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function sourceLabel(source, isSimulated) {
  if (!source) return 'Unknown';
  if (source === 'rover') return isSimulated ? 'Simulated rover' : 'Rover';
  if (source === 'server') return 'Server';
  return source;
}

function humanizeStatus(val) {
  if (val == null || val === '') return 'Unknown';
  const text = String(val).replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function SimBadge({ label = 'Simulated' }) {
  const { isSimulated } = useRoverConnection();
  if (!isSimulated) return null;
  return (
    <span className="sx-badge-lavender inline-flex items-center px-2.5 py-0.5 text-[12px] font-semibold">
      {label}
    </span>
  );
}

function FreshnessFooter({ entry, ageMs, stale, staleAfterMs }) {
  const { isSimulated } = useRoverConnection();
  if (!entry) return null;
  const staleText = formatStaleLabel(staleAfterMs);
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-[12px] text-ink-muted">
      <span>
        {stale ? staleText : 'Live'} · Last updated: {formatLocalTime(entry.timestamp)} ({formatAge(ageMs)})
      </span>
      <span>{sourceLabel(entry.source, isSimulated)}</span>
    </div>
  );
}

function MetricCard({ title, icon: CardIcon, meta, connectionState, hasError, renderBody }) {
  const { entry, ageMs, stale, staleAfterMs } = meta;

  if (!entry) {
    if (connectionState === 'connecting' || connectionState === 'reconnecting') {
      return <LoadingBox compact title={title} description="Waiting for first reading." />;
    }
    return <EmptyBox compact title={title} description="No reading yet." />;
  }

  const errMsg = hasError ? hasError(entry.data) : null;
  const body = renderBody(entry.data);
  const staleText = formatStaleLabel(staleAfterMs);

  if (stale) {
    return (
      <StaleBox
        compact
        title={title}
        description={errMsg ? `${staleText} · ${errMsg}` : 'No new update recently.'}
        lastUpdated={`${formatLocalTime(entry.timestamp)} (${formatAge(ageMs)})`}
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
      className="sx-card flex flex-col justify-between p-6 text-ink"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-ink">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full bg-soft-purple text-accent"
              aria-hidden="true"
            >
              <CardIcon className="h-4 w-4" />
            </span>
            {title}
          </h3>
          <SimBadge />
        </div>
        <div className="mt-4">{body}</div>
      </div>
      <FreshnessFooter entry={entry} ageMs={ageMs} stale={false} staleAfterMs={staleAfterMs} />
    </section>
  );
}

function KeyValGrid({ items }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[15px]">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[12px] font-medium text-ink-muted">{label}</dt>
          <dd className="truncate font-semibold text-ink">
            {value === null || value === undefined ? 'Unknown' : String(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const QUICK_LINKS = [
  { id: 'robot-control', label: 'Drive Rover', icon: Gamepad2, variant: 'primary' },
  { id: 'live-surveillance', label: 'Camera', icon: Video, variant: 'secondary' },
  { id: 'sensor-monitoring', label: 'Sensors', icon: Radar, variant: 'secondary' },
  { id: 'alerts', label: 'Alerts', icon: Bell, variant: 'secondary' },
  { id: 'system-health', label: 'Health', icon: HeartPulse, variant: 'strong' },
];

export function OverviewPage({ page, headingRef, onNavigate }) {
  const Icon = page.icon;
  const conn = useRoverConnection();
  const { user, refreshSession } = useAuth();
  const { settings } = useSettings();
  const robotName = settings.general?.robotName || 'Sentrix 2';
  const isAdmin = user?.role === 'Admin';

  const [modeHistory, setModeHistory] = useState([]);
  const [auditRecent, setAuditRecent] = useState([]);
  const [simStatus, setSimStatus] = useState(null);
  const [simError, setSimError] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  const fetchActivity = useCallback(async () => {
    try {
      const reqs = [fetch('/api/modes/history', { credentials: 'same-origin' })];
      if (user?.role === 'Admin') {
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
      if (user?.role === 'Admin' && results[1]?.ok) {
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
    if (!conn.isSimulated || !isAdmin) {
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
      setSimError('Test controls unavailable right now.');
    }
  }, [conn.isSimulated, isAdmin]);

  useEffect(() => {
    fetchSimStatus();
    if (!conn.isSimulated || !isAdmin) return undefined;
    const id = setInterval(fetchSimStatus, 3000);
    return () => clearInterval(id);
  }, [fetchSimStatus, conn.isSimulated, isAdmin]);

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
      setSimError('Could not update test fault.');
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
      setSimError('Could not run link drop test.');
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
        ? 'Not confirmed'
        : 'Stopped'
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
        source: mh.source === 'rover' ? sourceLabel('rover', conn.isSimulated) : mh.source,
        label: `Mode changed from ${formatModeLabel(mh.fromMode, false)} to ${formatModeLabel(mh.toMode, false)}`,
        detail: mh.status === 'rejected' ? (mh.reason || 'Change refused') : '',
        tone: mh.status === 'rejected' ? 'error' : 'info',
      });
    }
    for (const aud of auditRecent) {
      items.push({
        id: `aud-${aud.epochMs}-${aud.event}-${aud.action || ''}`,
        epochMs: aud.epochMs,
        source: 'Account log',
        label: `${humanizeStatus(aud.event)}${aud.username ? ` · ${aud.username}` : ''}`,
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
        source: sourceLabel(al.source || 'rover', conn.isSimulated),
        label: al.message || humanizeStatus(al.code),
        detail: humanizeStatus(al.event),
        tone: al.active ? 'error' : 'info',
      });
    }
    return items.sort((a, b) => b.epochMs - a.epochMs).slice(0, 8);
  }, [auditRecent, conn.alerts, modeHistory]);

  const lastConfirmed = conn.lastConfirmedCommand;
  const lastAi = conn.lastAiEvent;
  const lastConnTs = conn.lastRoverMessageAt || conn.roverLinkTimestamp || null;
  const lastConnAge = lastConnTs != null ? Math.max(0, conn.nowMs - lastConnTs) : null;
  const isFresh = lastConnAge != null && lastConnAge <= conn.staleAfterMs;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <p className="sx-section-label">Dashboard</p>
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
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
          <span
            className={`inline-flex items-center px-3 py-1 font-semibold ${
              lastConnAge == null
                ? 'sx-badge-offline'
                : isFresh
                  ? 'sx-badge-live'
                  : 'sx-badge-stale'
            }`}
          >
            {lastConnAge == null
              ? 'Unknown'
              : isFresh
                ? `Live · ${formatAge(lastConnAge)}`
                : `Stale · ${formatAge(lastConnAge)}`}
          </span>
          <span>Source: <strong className="text-ink">{conn.isSimulated ? 'Simulated rover' : 'Rover'}</strong></span>
        </div>
      </div>

      {/* Mission / Mode Hero Panel — Soft Purple #E5E0F7 (red ONLY when Emergency active) */}
      <section
        aria-label="Robot overall status"
        className={`rounded-[16px] p-6 ${
          emergencyLatched
            ? 'border border-danger-border-strong bg-danger-solid text-on-solid shadow-sm'
            : 'sx-card-purple'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-semibold ${
                  emergencyLatched
                    ? 'rounded-full bg-on-solid text-danger-ink-strong'
                    : isOnline
                      ? 'sx-badge-live'
                      : 'sx-badge-offline'
                }`}
              >
                {isOnline ? (
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isOnline ? 'Live' : 'Offline'}
              </span>
              <h2 className="text-[22px] font-bold tracking-tight">{robotName}</h2>
              <span className="text-[12px] opacity-80">ID: Unknown</span>
            </div>
            <p className="text-[15px] opacity-90">
              Browser to server: <strong>{CONNECTION_TEXT[conn.connectionState]}</strong> · Server to rover: <strong>{CONNECTION_TEXT[conn.roverLinkState]}</strong>
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-4">
            <div>
              <dt className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${emergencyLatched ? 'opacity-85' : 'text-ink-muted'}`}>Mode</dt>
              <dd className="font-display text-[22px] font-bold leading-snug">
                {formatModeLabel(sysMeta.entry?.data?.mode, emergencyLatched)}
                {sysMeta.stale && !emergencyLatched ? ' (Stale)' : ''}
              </dd>
            </div>
            <div>
              <dt className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${emergencyLatched ? 'opacity-85' : 'text-ink-muted'}`}>Stop State</dt>
              <dd className="font-display text-[22px] font-bold leading-snug">{estopStateLabel}</dd>
            </div>
            <div>
              <dt className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${emergencyLatched ? 'opacity-85' : 'text-ink-muted'}`}>Uptime</dt>
              <dd className="font-display text-[22px] font-bold leading-snug">
                {sysMeta.entry && !sysMeta.stale
                  ? formatUptime(sysMeta.entry.data.uptime_ms)
                  : 'Unknown'}
              </dd>
            </div>
            <div>
              <dt className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${emergencyLatched ? 'opacity-85' : 'text-ink-muted'}`}>Last Seen</dt>
              <dd className="font-display text-[22px] font-bold leading-snug">
                {lastConnTs ? formatLocalTime(lastConnTs) : 'Unknown'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Quick Actions — Pill Buttons (Main #5E4FA3, Second #F9E4EA, Strong #171310) */}
      <nav aria-label="Quick links" className="flex flex-wrap gap-2">
        {QUICK_LINKS.map((item) => {
          const LinkIcon = item.icon;
          const btnClass =
            item.variant === 'primary'
              ? 'sx-btn-primary'
              : item.variant === 'strong'
                ? 'sx-btn-strong'
                : 'sx-btn-secondary';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`${btnClass} inline-flex min-h-11 items-center justify-center gap-2 cursor-pointer`}
            >
              <LinkIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Subsystems */}
      <section aria-labelledby="subsystem-cards-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="sx-section-label">Live Telemetry</p>
            <h2 id="subsystem-cards-heading" className="text-[22px] font-bold text-ink">
              Subsystems
            </h2>
          </div>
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
                ? `Low battery warning (${d.voltage_v != null ? `${d.voltage_v} V` : 'Unknown'}, ${d.soc_pct != null ? `${d.soc_pct}%` : 'Unknown'})`
                : null
            }
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', humanizeStatus(d.status)],
                  ['Charge', d.soc_pct != null ? `${d.soc_pct}%` : null],
                  ['Voltage', d.voltage_v != null ? `${d.voltage_v} V` : null],
                  ['Current', d.current_a != null ? `${d.current_a} A` : null],
                  ['Power', d.power_w != null ? `${d.power_w} W` : null],
                  ['Temperature', d.temp_c != null ? `${d.temp_c} °C` : null],
                ]}
              />
            )}
          />

          <MetricCard
            title="Wi-Fi Signal"
            icon={Wifi}
            meta={netMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `Connection issue: ${humanizeStatus(d.error_code)}` : null)}
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Signal', d.rssi_dbm != null ? `${d.rssi_dbm} dBm` : null],
                  ['Delay', d.rtt_ms != null ? `${Math.round(d.rtt_ms)} ms` : null],
                  ['Link', humanizeStatus(d.link_state)],
                  ['Network', humanizeStatus(d.transport)],
                  ['Dropped', d.packet_loss_pct != null ? `${d.packet_loss_pct}%` : null],
                  ['Reconnects', d.reconnect_count],
                ]}
              />
            )}
          />

          <MetricCard
            title="Motors"
            icon={Cog}
            meta={motorMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `Motor issue: ${humanizeStatus(d.error_code)}` : null)}
            renderBody={(d) => {
              const left = d.channels?.[0];
              const right = d.channels?.[1];
              const hasEnc = left?.rpm != null && left?.encoder_ticks != null;
              return (
                <KeyValGrid
                  items={[
                    ['Power', d.enabled ? 'On' : 'Off'],
                    ['Emergency Cut', d.estop_cut ? 'Cut' : 'Clear'],
                    ['Direction', humanizeStatus(d.commanded_direction)],
                    ['Requested', d.commanded_speed_pct != null ? `${d.commanded_speed_pct}%` : null],
                    ['Left Output', left?.duty_pct != null ? `${left.duty_pct}%` : null],
                    ['Right Output', right?.duty_pct != null ? `${right.duty_pct}%` : null],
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
            title="Sensors"
            icon={Radar}
            meta={sensorMeta}
            connectionState={conn.connectionState}
            hasError={(d) =>
              d.status === 'fault' || d.error_code
                ? `Sensor problem: ${humanizeStatus(d.error_code || d.status)}`
                : null
            }
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', humanizeStatus(d.status)],
                  [
                    'Front Distance',
                    d.range_sensors?.[0]?.distance_m != null
                      ? `${d.range_sensors[0].distance_m} m`
                      : humanizeStatus(d.range_sensors?.[0]?.status),
                  ],
                  ['Tilt Sensor', d.imu?.calibrated ? 'Ready' : 'Not ready'],
                  ['GPS Fix', humanizeStatus(d.gps?.fix_type)],
                  ['Satellites', d.gps?.satellites ?? null],
                  ['Air Temp', d.environment?.temp_c != null ? `${d.environment.temp_c} °C` : null],
                ]}
              />
            )}
          />

          <MetricCard
            title="Camera"
            icon={Camera}
            meta={camMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `Camera issue: ${humanizeStatus(d.error_code)}` : null)}
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', humanizeStatus(d.status)],
                  ['Resolution', d.width_px && d.height_px ? `${d.width_px}×${d.height_px}` : null],
                  ['Speed', d.fps != null ? `${d.fps} fps` : null],
                  ['Quality', d.bitrate_kbps != null ? `${d.bitrate_kbps} kbps` : null],
                ]}
              />
            )}
          />

          <MetricCard
            title="AI"
            icon={BrainCircuit}
            meta={aiMeta}
            connectionState={conn.connectionState}
            hasError={(d) => (d.error_code ? `AI issue: ${humanizeStatus(d.error_code)}` : null)}
            renderBody={(d) => (
              <KeyValGrid
                items={[
                  ['Status', humanizeStatus(d.status)],
                  ['Model', d.model_name],
                  ['Speed', d.inference_fps != null ? `${d.inference_fps} fps` : null],
                  ['Delay', d.latency_ms != null ? `${Math.round(d.latency_ms)} ms` : null],
                  ['Detected', d.detections_count],
                  ['Latest Object', d.detections?.[0]?.label ?? 'None'],
                ]}
              />
            )}
          />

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
                    ['CPU Usage', d.cpu_pct != null ? `${d.cpu_pct}%` : 'Unavailable'],
                    [
                      'Free Memory',
                      d.memory_free_bytes != null
                        ? formatBytes(d.memory_free_bytes)
                        : 'Unavailable',
                    ],
                    ['Board Temp', d.temperature_c != null ? `${d.temperature_c} °C` : null],
                    ['Software', d.fw_version],
                  ]}
                />
              )}
            />
          )}
        </div>
      </section>

      {/* Purple-line Charts in White Cards */}
      <section aria-labelledby="charts-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="sx-section-label">History</p>
            <h2 id="charts-heading" className="text-[22px] font-bold text-ink">
              Recent Trends
            </h2>
          </div>
          <SimBadge />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <MiniChart
            title="Battery Voltage"
            samples={conn.history.battery}
            valueKey="value"
            unit="V"
            source={sourceLabel(batMeta.entry?.source || 'rover', conn.isSimulated)}
            freshnessLabel={batMeta.entry ? formatAge(batMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={batMeta.entry?.timestamp ?? null}
            stale={batMeta.stale}
            strokeColor="#5e4fa3"
            badge={<SimBadge />}
          />
          <MiniChart
            title="Front Distance"
            samples={conn.history.sensor}
            valueKey="value"
            unit="m"
            source={sourceLabel(sensorMeta.entry?.source || 'rover', conn.isSimulated)}
            freshnessLabel={sensorMeta.entry ? formatAge(sensorMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={sensorMeta.entry?.timestamp ?? null}
            stale={sensorMeta.stale}
            strokeColor="#5e4fa3"
            badge={<SimBadge />}
          />
          <MiniChart
            title="Wi-Fi Signal"
            samples={conn.history.connection}
            valueKey="rssi"
            unit="dBm"
            source={sourceLabel(netMeta.entry?.source || 'rover', conn.isSimulated)}
            freshnessLabel={netMeta.entry ? formatAge(netMeta.ageMs) : 'Unknown'}
            lastUpdatedAt={netMeta.entry?.timestamp ?? null}
            stale={netMeta.stale}
            strokeColor="#5e4fa3"
            badge={<SimBadge />}
          />
        </div>
      </section>

      {/* Last Confirmed Action + Latest AI Event */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="sx-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Control</p>
              <h2 className="text-[22px] font-bold text-ink">Last Confirmed Action</h2>
            </div>
            <SimBadge />
          </div>
          {lastConfirmed ? (
            <>
              <KeyValGrid
                items={[
                  ['Action', COMMAND_NAMES[lastConfirmed.type] || humanizeStatus(lastConfirmed.type)],
                  ['Result', humanizeStatus(lastConfirmed.status)],
                  ['Sent From', humanizeStatus(lastConfirmed.source)],
                  ['Reply Time', lastConfirmed.rttMs != null ? `${Math.round(lastConfirmed.rttMs)} ms` : null],
                ]}
              />
              <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
                Last updated: {formatLocalTime(lastConfirmed.timestamp)} ({formatAge(Math.max(0, conn.nowMs - lastConfirmed.timestamp))})
              </p>
            </>
          ) : (
            <EmptyBox
              compact
              title="No confirmed action yet"
              description="Actions sent to the rover will appear here once confirmed."
            />
          )}
        </div>

        <div className="sx-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Vision</p>
              <h2 className="text-[22px] font-bold text-ink">Latest AI Event</h2>
            </div>
            <SimBadge />
          </div>
          {lastAi ? (
            <>
              <KeyValGrid
                items={[
                  ['Model', lastAi.modelName],
                  ['Status', humanizeStatus(lastAi.status)],
                  ['Detected', lastAi.detectionsCount],
                  [
                    'Object Detected',
                    lastAi.topLabel
                      ? typeof lastAi.topConfidence === 'number'
                        ? `${lastAi.topLabel} (${Math.round(lastAi.topConfidence * 100)}%)`
                        : lastAi.topLabel
                      : 'None',
                  ],
                ]}
              />
              <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
                Last updated: {formatLocalTime(lastAi.timestamp)} ({formatAge(Math.max(0, conn.nowMs - lastAi.receivedAt))}) · {sourceLabel(lastAi.source, conn.isSimulated)}
              </p>
            </>
          ) : (
            <EmptyBox
              compact
              title="No AI event yet"
              description="Detections from the AI service will appear here."
            />
          )}
        </div>
      </section>

      {/* Latest Alerts + Recent Activity */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="sx-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Safety</p>
              <h2 className="text-[22px] font-bold text-ink">Latest Alerts</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="sx-link min-h-11 px-2 cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {conn.alerts.length === 0 ? (
            <EmptyBox compact title="No alerts" description="No alerts raised in this session." />
          ) : (
            <ul className="space-y-2 text-[15px]">
              {conn.alerts.slice(0, 5).map((al, idx) => (
                <li
                  key={`${al.alert_id}-${al.event}-${idx}`}
                  className={`rounded-[12px] border p-4 ${
                    al.active
                      ? 'border-error-border bg-error-bg text-error-ink'
                      : 'border-border bg-canvas text-ink'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {humanizeStatus(al.code)} · {humanizeStatus(al.event)}
                    </span>
                    <span className="text-[12px] opacity-80">
                      {formatLocalTime(al.timestamp)}
                    </span>
                  </div>
                  <p className="mt-1 text-[14px]">{al.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="sx-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Timeline</p>
              <h2 className="text-[22px] font-bold text-ink">Recent Activity</h2>
            </div>
            <button
              type="button"
              onClick={fetchActivity}
              className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </button>
          </div>
          {recentActivity.length === 0 ? (
            <EmptyBox compact title="No recent activity" description="Mode changes and alerts will appear here." />
          ) : (
            <ul className="divide-y divide-border text-[15px]">
              {recentActivity.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p
                      className={`font-semibold ${
                        item.tone === 'error' ? 'text-error-ink' : 'text-ink'
                      }`}
                    >
                      {item.label}
                    </p>
                    {item.detail && (
                      <p className="truncate text-[12px] text-ink-muted">{item.detail}</p>
                    )}
                  </div>
                  <span className="shrink-0 text-[12px] text-ink-muted">
                    {formatLocalTime(item.epochMs)} · {item.source}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Choice Card (soft pink #F8E5E9) for collapsible test tools */}
      <details className="sx-card-pink p-6">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-bold text-ink">
          <span className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-accent" aria-hidden="true" />
            Connection & Test Tools
          </span>
          <SimBadge label="Test Tools" />
        </summary>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-[12px] text-ink-muted">
              Reconnect attempts: <strong className="text-ink">{conn.reconnectAttempt}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              {conn.connectionState === 'disconnected' ? (
                <button
                  type="button"
                  onClick={conn.connect}
                  className="sx-btn-primary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
                >
                  <Wifi className="h-4 w-4" aria-hidden="true" />
                  Connect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={conn.disconnect}
                  className="sx-btn-strong sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
                >
                  <Unplug className="h-4 w-4" aria-hidden="true" />
                  Disconnect
                </button>
              )}
              <button
                type="button"
                onClick={() => conn.sendPing('rover')}
                className="sx-btn-primary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Check link
              </button>
              <button
                type="button"
                onClick={() => conn.requestTelemetry(['all'], 'rover')}
                className="sx-btn-strong sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Refresh readings
              </button>
            </div>
          </div>

          {conn.isSimulated && isAdmin && simStatus?.simulated === true && (
            <div className="space-y-2">
              {simError && (
                <p className="text-[12px] font-semibold text-error-ink">{simError}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={() => toggleSimFault('lowBattery')}
                  className="sx-btn-strong sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <BatteryWarning className="h-4 w-4" aria-hidden="true" />
                  Low battery: {simStatus?.faults?.lowBattery ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={() => toggleSimFault('brokenSensor')}
                  className="sx-btn-strong sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Radar className="h-4 w-4" aria-hidden="true" />
                  Broken sensor: {simStatus?.faults?.brokenSensor ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={() => toggleSimFault('lostConnection')}
                  className="sx-btn-strong sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Unplug className="h-4 w-4" aria-hidden="true" />
                  Lost link: {simStatus?.faults?.lostConnection ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy || Boolean(simError)}
                  onClick={triggerSimDrop}
                  className="sx-btn-strong sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Activity className="h-4 w-4" aria-hidden="true" />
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
