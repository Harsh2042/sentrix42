import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  BrainCircuit,
  Camera,
  Eye,
  Gamepad2,
  Lock,
  LockOpen,
  PauseCircle,
  Radar,
  RefreshCw,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { TAB_ID } from '../lib/wsManager';
import { formatModeName } from '../lib/modeLabel';
import {
  EmptyBox,
  ErrorBox,
  LoadingBox,
  StaleBox,
  UnavailableBox,
} from '../components/StateBox';

const MODE_DEFS = [
  {
    id: 'standby',
    label: 'Standby',
    summary: 'No movement. Rover is ready and waiting for mode selection.',
    movement: 'No movement',
    icon: PauseCircle,
  },
  {
    id: 'manual',
    label: 'Manual',
    summary: 'Operator drives directly using Robot Control.',
    movement: 'Operator drives',
    icon: Gamepad2,
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    summary: 'Camera and sensors active, no movement allowed.',
    movement: 'No movement',
    icon: Eye,
  },
  {
    id: 'assisted',
    label: 'Assisted',
    summary: 'Shows sensor and AI information; operator still drives.',
    movement: 'Operator drives',
    icon: BrainCircuit,
  },
  {
    id: 'emergency',
    label: 'Emergency',
    summary: 'All movement rejected until an Admin or Operator confirms reset.',
    movement: 'No movement',
    icon: AlertOctagon,
    isEmergency: true,
  },
  {
    id: 'autonomous',
    label: 'Autonomous',
    summary: 'Future self-driving mode. Currently turned off on UI and rover.',
    movement: 'Turned off',
    icon: Sparkles,
    isFuture: true,
  },
];

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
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

export function OperatingModesPage({ page, headingRef, onNavigate }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const conn = useRoverConnection();

  const [history, setHistory] = useState([]);
  const [historyState, setHistoryState] = useState('loading');
  const [controlStatus, setControlStatus] = useState({
    owner: null,
    isOwner: false,
    movementLocked: false,
  });
  const [lastRejection, setLastRejection] = useState(null);
  const emergencyPointerRef = useRef(false);
  const [busyMode, setBusyMode] = useState(null);

  const sysMeta = conn.getStreamMeta('system');
  const sensorMeta = conn.getStreamMeta('sensors');
  const cameraMeta = conn.getStreamMeta('camera');
  const aiMeta = conn.getStreamMeta('ai');

  const emergencyLatched = Boolean(
    conn.emergency?.latched || sysMeta.entry?.data?.estop_latched
  );
  const rawMode = sysMeta.entry?.data?.mode ?? null;
  const currentModeId = emergencyLatched ? 'emergency' : rawMode;
  const canRoleControl = user?.role === 'Admin' || user?.role === 'Operator';
  const fullyConnected =
    conn.connectionState === 'connected' && conn.roverLinkState === 'connected';

  const fetchData = useCallback(async () => {
    try {
      const [histRes, ctrlRes] = await Promise.all([
        fetch('/api/modes/history', { credentials: 'same-origin' }),
        fetch('/api/control/status', {
          credentials: 'same-origin',
          headers: { 'X-Sentrix-Tab-Id': TAB_ID },
        }),
      ]);
      if (histRes.status === 401 || ctrlRes.status === 401) {
        await refreshSession();
        return;
      }
      if (histRes.ok) {
        const hData = await histRes.json();
        setHistory(hData.entries || []);
        setHistoryState('ready');
      } else {
        setHistoryState('error');
      }
      if (ctrlRes.ok) {
        setControlStatus(await ctrlRes.json());
      }
    } catch {
      setHistoryState('error');
    }
  }, [refreshSession]);

  useEffect(() => {
    fetchData();
    const id = setInterval(fetchData, 2000);
    return () => clearInterval(id);
  }, [fetchData]);

  async function handleTakeControl() {
    setLastRejection(null);
    try {
      const res = await fetch('/api/control/take', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Sentrix-Tab-Id': TAB_ID },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLastRejection({
          mode: 'control',
          errorCode: `HTTP_${res.status}`,
          message: data.error || 'Could not take control.',
        });
      } else {
        setControlStatus(data);
      }
    } catch {
      setLastRejection({
        mode: 'control',
        errorCode: 'NETWORK',
        message: 'Server unreachable.',
      });
    }
  }

  async function handleReleaseControl() {
    setLastRejection(null);
    try {
      const res = await fetch('/api/control/release', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Sentrix-Tab-Id': TAB_ID },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLastRejection({
          mode: 'control',
          errorCode: `HTTP_${res.status}`,
          message: data.error || 'Could not release control.',
        });
      } else {
        setControlStatus(data);
      }
    } catch {
      setLastRejection({
        mode: 'control',
        errorCode: 'NETWORK',
        message: 'Server unreachable.',
      });
    }
  }

  async function handleSelectMode(modeDef) {
    setLastRejection(null);
    if (modeDef.isFuture) return;

    if (modeDef.isEmergency) {
      setBusyMode('emergency');
      try {
        await conn.triggerEstop('operator_estop', 'Triggered from Operating Modes page');
        await fetchData();
      } finally {
        setBusyMode(null);
      }
      return;
    }

    setBusyMode(modeDef.id);
    try {
      const reply = await conn.setMode(
        modeDef.id,
        `Mode requested from Operating Modes page: ${modeDef.label}`
      );
      if (reply.status !== 'accepted') {
        setLastRejection({
          mode: modeDef.label,
          errorCode: reply.errorCode || 'REJECTED',
          message: reply.errorMessage || 'Mode change was rejected.',
          source: reply.source || 'server',
        });
      }
      await fetchData();
    } finally {
      setBusyMode(null);
    }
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
              Starts in Standby. The rover checks every mode change.
            </p>
          </div>
        </div>
      </div>

      {/* Current Mode Hero + Ownership shortcut */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div
          className={`rounded-2xl p-6 lg:col-span-2 ${
            emergencyLatched
              ? 'border-2 border-danger-solid bg-danger-solid text-on-solid shadow-[0_2px_10px_rgb(23_19_16_/_0.08)]'
              : sysMeta.stale
                ? 'border-2 border-stale-border bg-stale-bg text-stale-ink shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]'
                : 'sx-card-purple text-ink'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${emergencyLatched ? 'text-on-solid/90' : 'text-ink-muted'}`}>
              Current Mode
            </p>
            {!emergencyLatched && <SimBadge />}
          </div>
          <p className="font-display mt-2 text-[40px] font-bold leading-none tracking-tight">
            {currentModeId ? formatModeName(currentModeId) : 'Unknown'}
            {sysMeta.stale && !emergencyLatched ? ' (Stale)' : ''}
          </p>
          <p className="mt-2 text-[15px] opacity-90">
            {MODE_DEFS.find((m) => m.id === currentModeId)?.summary ||
              'Waiting for rover status.'}
          </p>
        </div>

        <div className="sx-card p-6 space-y-3">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            {controlStatus.isOwner ? (
              <LockOpen className="h-4 w-4 text-accent" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            )}
            <span>Control Ownership</span>
          </div>
          <p className="text-[14px] text-ink-muted">
            Owner:{' '}
            <strong className="text-ink">
              {controlStatus.owner
                ? `${controlStatus.owner.username} (${controlStatus.owner.role})`
                : 'None'}
            </strong>
          </p>
          {canRoleControl && controlStatus.isOwner && (
            <button
              type="button"
              onClick={handleReleaseControl}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <LockOpen className="h-4 w-4" aria-hidden="true" />
              Release Control
            </button>
          )}
          {canRoleControl && !controlStatus.isOwner && !controlStatus.movementLocked && (
            <button
              type="button"
              onClick={handleTakeControl}
              className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              Take Control
            </button>
          )}
          {!canRoleControl && (
            <p className="text-[13px] text-ink-muted">
              Role {user?.role} can view modes and press Emergency Stop only.
            </p>
          )}
        </div>
      </section>

      {/* Rejection Notice */}
      {lastRejection && (
        <ErrorBox
          title={`Mode change to ${lastRejection.mode} rejected`}
          description={`${lastRejection.message}${lastRejection.source ? ` (checked by ${lastRejection.source})` : ''}`}
        />
      )}

      {/* All 6 Mode Cards */}
      <section aria-labelledby="modes-grid-heading" className="space-y-3">
        <h2 id="modes-grid-heading" className="sx-section-label">
          Operating Modes
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {MODE_DEFS.map((mode) => {
            const ModeIcon = mode.icon;
            const isActive = currentModeId === mode.id;
            const isFuture = Boolean(mode.isFuture);
            const isEmergency = Boolean(mode.isEmergency);
            const disabled = isFuture
              ? true
              : isEmergency
                ? busyMode === 'emergency'
                : !fullyConnected ||
                  !canRoleControl ||
                  !controlStatus.isOwner ||
                  emergencyLatched ||
                  isActive ||
                  busyMode !== null;

            return (
              <div
                key={mode.id}
                className={`flex flex-col justify-between p-6 space-y-4 ${
                  isFuture
                    ? 'rounded-2xl border-2 border-dashed border-border-strong bg-unavailable-bg text-ink-muted'
                    : isActive
                      ? isEmergency
                        ? 'rounded-2xl border-2 border-danger-solid bg-danger-bg-soft text-ink shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]'
                        : 'sx-card-purple border-2 border-accent text-ink'
                      : 'sx-card text-ink'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display flex items-center gap-2 text-[22px] font-bold text-ink">
                      <ModeIcon className={`h-5 w-5 shrink-0 ${isEmergency ? 'text-danger-ink-strong' : 'text-accent'}`} aria-hidden="true" />
                      {mode.label}
                    </h3>
                    <div className="flex items-center gap-1.5">
                      {isFuture && (
                        <span className="sx-badge-offline px-2.5 py-0.5 text-[12px] font-semibold">
                          Future · Off
                        </span>
                      )}
                      {isActive && (
                        <span className={`${isEmergency ? 'rounded-full bg-danger-solid text-on-solid' : 'sx-badge-live'} px-2.5 py-0.5 text-[12px] font-semibold`}>
                          Active
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[14px] leading-relaxed text-ink-muted">{mode.summary}</p>
                  <p className="text-[13px] font-semibold text-ink">
                    Movement: <span className="font-normal text-ink-muted">{mode.movement}</span>
                  </p>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onPointerDown={
                    isEmergency
                      ? (event) => {
                          if (disabled) return;
                          if (event.pointerType === 'mouse' && event.button !== 0) return;
                          emergencyPointerRef.current = true;
                          handleSelectMode(mode);
                        }
                      : undefined
                  }
                  onPointerCancel={
                    isEmergency
                      ? () => {
                          emergencyPointerRef.current = false;
                        }
                      : undefined
                  }
                  onClick={(event) => {
                    if (isEmergency) {
                      if (event.detail > 0 && emergencyPointerRef.current) {
                        emergencyPointerRef.current = false;
                        return;
                      }
                      emergencyPointerRef.current = false;
                    }
                    handleSelectMode(mode);
                  }}
                  className={`inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 py-2.5 text-[15px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 ${
                    isEmergency
                      ? 'touch-none bg-danger-solid text-on-solid hover:bg-danger-solid-hover'
                      : isFuture
                        ? 'border border-border-strong bg-surface text-ink-muted'
                        : isActive
                          ? 'bg-soft-purple text-accent'
                          : 'sx-btn-primary'
                  }`}
                >
                  {isFuture
                    ? 'Future — Turned Off'
                    : isEmergency
                      ? emergencyLatched
                        ? 'Emergency Active'
                        : 'Enter Emergency'
                      : isActive
                        ? 'Active Mode'
                        : busyMode === mode.id
                          ? 'Checking with rover...'
                          : `Switch to ${mode.label}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Mode-Specific Live Info (Monitoring / Assisted) */}
      {(currentModeId === 'monitoring' || currentModeId === 'assisted') && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-[22px] font-bold text-ink">
              {currentModeId === 'monitoring'
                ? 'Monitoring View — Camera & Sensors (No Movement)'
                : 'Assisted View — Sensors & AI (Operator Still Drives)'}
            </h2>
            {currentModeId === 'assisted' && (
              <button
                type="button"
                onClick={() => onNavigate('robot-control')}
                className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
              >
                <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                Open Robot Control
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {currentModeId === 'monitoring' && (
              cameraMeta.entry ? (
                cameraMeta.stale ? (
                  <StaleBox
                    compact
                    title="Camera Details (Simulated)"
                    lastUpdated={formatLocalTime(cameraMeta.entry.timestamp)}
                  />
                ) : (
                  <div className="sx-card p-5 space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                        <Camera className="h-4 w-4 text-accent" aria-hidden="true" />
                        Camera Details
                      </h3>
                      <SimBadge />
                    </div>
                    <p className="text-[14px] text-ink tabular-nums">
                      {cameraMeta.entry.data.status || 'Unknown'} · {cameraMeta.entry.data.width_px ?? 'Unavailable'}×{cameraMeta.entry.data.height_px ?? 'Unavailable'} @ {cameraMeta.entry.data.fps ?? 'Unavailable'} FPS
                    </p>
                    <p className="text-[12px] text-ink-muted tabular-nums">
                      Last updated: {formatLocalTime(cameraMeta.entry.timestamp)}
                    </p>
                  </div>
                )
              ) : (
                <UnavailableBox compact title="Camera Details" description="Unknown" />
              )
            )}

            {sensorMeta.entry ? (
              sensorMeta.stale ? (
                <StaleBox
                  compact
                  title="Sensors (Simulated)"
                  lastUpdated={formatLocalTime(sensorMeta.entry.timestamp)}
                />
              ) : sensorMeta.entry.data.status === 'fault' ? (
                <ErrorBox
                  compact
                  title="Sensors (Simulated)"
                  description="Sensor fault reported by the rover."
                />
              ) : (
                <div className="sx-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                      <Radar className="h-4 w-4 text-accent" aria-hidden="true" />
                      Sensors
                    </h3>
                    <SimBadge />
                  </div>
                  <p className="text-[14px] text-ink tabular-nums">
                    Status: {sensorMeta.entry.data.status || 'Unknown'} · Range:{' '}
                    {sensorMeta.entry.data.range_sensors?.[0]?.distance_m != null
                      ? `${sensorMeta.entry.data.range_sensors[0].distance_m} m`
                      : 'Unknown'}{' '}
                    · GPS: {sensorMeta.entry.data.gps?.fix_type ?? 'Unknown'}
                  </p>
                  <p className="text-[12px] text-ink-muted tabular-nums">
                    Last updated: {formatLocalTime(sensorMeta.entry.timestamp)}
                  </p>
                </div>
              )
            ) : (
              <UnavailableBox compact title="Sensors" description="Unknown" />
            )}

            {currentModeId === 'assisted' && (
              aiMeta.entry ? (
                aiMeta.stale ? (
                  <StaleBox
                    compact
                    title="AI Information (Simulated)"
                    lastUpdated={formatLocalTime(aiMeta.entry.timestamp)}
                  />
                ) : (
                  aiMeta.entry.data.status === 'unavailable' || !aiMeta.entry.data.model_name ? (
                    <UnavailableBox
                      compact
                      title="AI Not Installed"
                      description="AI detection hardware or model is not installed or unavailable."
                      lastUpdated={formatLocalTime(aiMeta.entry.timestamp)}
                    />
                  ) : (
                    <div className="sx-card p-5 space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                          <BrainCircuit className="h-4 w-4 text-accent" aria-hidden="true" />
                          AI Information
                        </h3>
                        <SimBadge />
                      </div>
                      <p className="text-[14px] text-ink">
                        {aiMeta.entry.data.model_name} · {aiMeta.entry.data.status || 'Unknown'} · Detections: {aiMeta.entry.data.detections_count ?? 'Unavailable'} ({aiMeta.entry.data.detections?.[0]?.label ?? 'None'})
                      </p>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        Last updated: {formatLocalTime(aiMeta.entry.timestamp)}
                      </p>
                    </div>
                  )
                )
              ) : (
                <UnavailableBox compact title="AI Information" description="Unknown" />
              )
            )}
          </div>
        </section>
      )}

      {/* Mode Change History */}
      <section aria-labelledby="history-heading" className="sx-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="history-heading" className="font-display text-[22px] font-bold text-ink">
            Mode Change History
          </h2>
          <button
            type="button"
            onClick={fetchData}
            className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-4 text-[14px]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {historyState === 'loading' && <LoadingBox compact title="Loading history" />}
        {historyState === 'error' && (
          <ErrorBox compact title="Could not load mode history" description="Server unreachable." />
        )}
        {historyState === 'ready' && history.length === 0 && (
          <EmptyBox
            compact
            title="No mode changes yet"
            description="Switch modes above to see accepted and rejected changes here."
          />
        )}
        {historyState === 'ready' && history.length > 0 && (
          <>
            <div className="space-y-2.5 md:hidden" aria-label="Mode change history cards">
              {history.map((entry) => (
                <article key={entry.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-1.5 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {formatModeName(entry.fromMode)} → {formatModeName(entry.toMode)}
                    </span>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        entry.status === 'accepted'
                          ? 'sx-badge-live'
                          : 'border border-danger-solid bg-error-bg text-danger-ink-strong'
                      }`}
                    >
                      {entry.status === 'accepted' ? 'Accepted' : 'Rejected'}
                    </span>
                  </div>
                  <p className="text-[12px] text-ink-muted tabular-nums">
                    {formatLocalTime(entry.epochMs)} · {entry.username || '—'}{entry.role ? ` (${entry.role})` : ''} · <span className="capitalize">{entry.source}</span>
                  </p>
                  {entry.reason && <p className="text-[12px] text-ink break-words">{entry.reason}</p>}
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                    <th className="py-2.5 pr-3 font-semibold">Time</th>
                    <th className="py-2.5 pr-3 font-semibold">User</th>
                    <th className="py-2.5 pr-3 font-semibold">Transition</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 pr-3 font-semibold">Checked By</th>
                    <th className="py-2.5 font-semibold">Reason / Why Rejected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-3 text-ink-muted tabular-nums whitespace-nowrap">{formatLocalTime(entry.epochMs)}</td>
                      <td className="py-2.5 pr-3 text-ink">
                        {entry.username || '—'}
                        {entry.role ? ` (${entry.role})` : ''}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-ink">
                        {formatModeName(entry.fromMode)} → {formatModeName(entry.toMode)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                            entry.status === 'accepted'
                              ? 'sx-badge-live'
                              : 'border border-danger-solid bg-error-bg text-danger-ink-strong'
                          }`}
                        >
                          {entry.status === 'accepted' ? 'Accepted' : 'Rejected'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-ink-muted capitalize">{entry.source}</td>
                      <td className="py-2.5 text-ink">{entry.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
