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
  IS_SIMULATED,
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

function formatTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleString();
}

function SimBadge() {
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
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
              Starts in Standby. The rover checks every mode change.
            </p>
          </div>
        </div>
      </div>

      {/* Current Mode Hero + Ownership shortcut */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div
          className={`rounded-lg border-2 p-5 lg:col-span-2 ${
            emergencyLatched
              ? 'border-danger-solid-active bg-danger-solid text-on-solid'
              : sysMeta.stale
                ? 'border-stale-border bg-stale-bg text-stale-ink'
                : 'border-accent bg-surface text-ink'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide opacity-80">
              Current Mode
            </p>
            {!emergencyLatched && <SimBadge />}
          </div>
          <p className="mt-1 text-3xl font-extrabold tracking-tight">
            {currentModeId ? formatModeName(currentModeId) : 'Unknown'}
            {sysMeta.stale && !emergencyLatched ? ' (Stale)' : ''}
          </p>
          <p className="mt-1 text-sm opacity-90">
            {MODE_DEFS.find((m) => m.id === currentModeId)?.summary ||
              'Waiting for rover telemetry.'}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            {controlStatus.isOwner ? (
              <LockOpen className="h-4 w-4 text-accent" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            )}
            <span>Control Ownership</span>
          </div>
          <p className="text-xs text-ink-muted">
            Owner:{' '}
            <strong className="font-mono text-ink">
              {controlStatus.owner
                ? `${controlStatus.owner.username} (${controlStatus.owner.role})`
                : 'None'}
            </strong>
          </p>
          {canRoleControl && !controlStatus.isOwner && !controlStatus.movementLocked && (
            <button
              type="button"
              onClick={handleTakeControl}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-on-solid hover:bg-accent-hover cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Take Control
            </button>
          )}
          {!canRoleControl && (
            <p className="text-xs font-medium text-ink-muted">
              Role {user?.role} can view modes and trigger Emergency only.
            </p>
          )}
        </div>
      </section>

      {/* Rejection Notice */}
      {lastRejection && (
        <ErrorBox
          title={`Mode change to ${lastRejection.mode} rejected`}
          description={`${lastRejection.errorCode}${lastRejection.source ? ` (${lastRejection.source})` : ''}: ${lastRejection.message}`}
        />
      )}

      {/* All 6 Mode Cards */}
      <section aria-labelledby="modes-grid-heading" className="space-y-3">
        <h2 id="modes-grid-heading" className="text-lg font-semibold text-ink">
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
                className={`flex flex-col justify-between rounded-lg border-2 p-4 space-y-4 ${
                  isFuture
                    ? 'border-dashed border-border-strong bg-canvas text-ink-muted'
                    : isActive
                      ? isEmergency
                        ? 'border-danger-solid-active bg-danger-bg-soft text-ink'
                        : 'border-accent bg-loading-bg text-ink'
                      : 'border-border bg-surface text-ink'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                      <ModeIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
                      {mode.label}
                    </h3>
                    <div className="flex items-center gap-1.5">
                      {isFuture && (
                        <span className="rounded border border-border-strong bg-surface px-1.5 py-0.5 text-[11px] font-bold uppercase text-ink-muted">
                          Future · Off
                        </span>
                      )}
                      {isActive && (
                        <span className="rounded border border-accent bg-accent px-1.5 py-0.5 text-[11px] font-bold uppercase text-on-solid">
                          Active
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed text-ink-muted">{mode.summary}</p>
                  <p className="text-xs font-semibold text-ink">
                    Movement: <span className="font-mono">{mode.movement}</span>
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
                  className={`inline-flex min-h-10 w-full items-center justify-center rounded-md px-3 py-2 text-sm font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 ${
                    isEmergency
                      ? 'touch-none border-2 border-danger-border-strong bg-danger-solid text-on-solid hover:bg-danger-solid-hover'
                      : isFuture
                        ? 'border border-border-strong bg-surface text-ink-muted'
                        : isActive
                          ? 'border border-accent bg-surface text-accent'
                          : 'bg-accent text-on-solid hover:bg-accent-hover'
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
            <h2 className="text-lg font-semibold text-ink">
              {currentModeId === 'monitoring'
                ? 'Monitoring View — Camera & Sensors (No Movement)'
                : 'Assisted View — Sensors & AI (Operator Still Drives)'}
            </h2>
            {currentModeId === 'assisted' && (
              <button
                type="button"
                onClick={() => onNavigate('robot-control')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-on-solid hover:bg-accent-hover cursor-pointer"
              >
                <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                    title="Camera Metadata (Simulated)"
                    lastUpdated={formatTime(cameraMeta.entry.timestamp)}
                  />
                ) : (
                  <div className="rounded-lg border border-border bg-surface p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                        <Camera className="h-4 w-4 text-accent" aria-hidden="true" />
                        Camera Metadata
                      </h3>
                      <SimBadge />
                    </div>
                    <p className="font-mono text-xs text-ink">
                      {cameraMeta.entry.data.status} · {cameraMeta.entry.data.width_px}×{cameraMeta.entry.data.height_px} @ {cameraMeta.entry.data.fps} fps ({cameraMeta.entry.data.stream_protocol})
                    </p>
                  </div>
                )
              ) : (
                <UnavailableBox compact title="Camera Metadata" description="Unknown" />
              )
            )}

            {sensorMeta.entry ? (
              sensorMeta.stale ? (
                <StaleBox
                  compact
                  title="Sensors (Simulated)"
                  lastUpdated={formatTime(sensorMeta.entry.timestamp)}
                />
              ) : sensorMeta.entry.data.status === 'fault' ? (
                <ErrorBox
                  compact
                  title="Sensors (Simulated)"
                  description={`Sensor fault: ${sensorMeta.entry.data.error_code || 'SENSOR_FAULT'}`}
                />
              ) : (
                <div className="rounded-lg border border-border bg-surface p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                      <Radar className="h-4 w-4 text-accent" aria-hidden="true" />
                      Sensors
                    </h3>
                    <SimBadge />
                  </div>
                  <p className="font-mono text-xs text-ink">
                    Status: {sensorMeta.entry.data.status} · Range:{' '}
                    {sensorMeta.entry.data.range_sensors?.[0]?.distance_m != null
                      ? `${sensorMeta.entry.data.range_sensors[0].distance_m} m`
                      : 'Unknown'}{' '}
                    · GPS: {sensorMeta.entry.data.gps?.fix_type ?? 'Unknown'}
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
                    lastUpdated={formatTime(aiMeta.entry.timestamp)}
                  />
                ) : (
                  <div className="rounded-lg border border-border bg-surface p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                        <BrainCircuit className="h-4 w-4 text-accent" aria-hidden="true" />
                        AI Information
                      </h3>
                      <SimBadge />
                    </div>
                    <p className="font-mono text-xs text-ink">
                      {aiMeta.entry.data.model_name} · {aiMeta.entry.data.status} · Detections: {aiMeta.entry.data.detections_count} ({aiMeta.entry.data.detections?.[0]?.label ?? 'None'})
                    </p>
                  </div>
                )
              ) : (
                <UnavailableBox compact title="AI Information" description="Unknown" />
              )
            )}
          </div>
        </section>
      )}

      {/* Mode Change History */}
      <section aria-labelledby="history-heading" className="rounded-lg border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="history-heading" className="text-lg font-semibold text-ink">
            Mode Change History
          </h2>
          <button
            type="button"
            onClick={fetchData}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2 pr-3 font-semibold">Timestamp</th>
                  <th className="py-2 pr-3 font-semibold">User</th>
                  <th className="py-2 pr-3 font-semibold">Transition</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Checked By</th>
                  <th className="py-2 pr-3 font-semibold">Code</th>
                  <th className="py-2 font-semibold">Reason / Why Rejected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2 pr-3 text-ink">{formatTime(entry.epochMs)}</td>
                    <td className="py-2 pr-3 text-ink">
                      {entry.username || '—'}
                      {entry.role ? ` (${entry.role})` : ''}
                    </td>
                    <td className="py-2 pr-3 text-ink">
                      {formatModeName(entry.fromMode)} → {formatModeName(entry.toMode)}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex rounded border px-1.5 py-0.5 font-bold uppercase ${
                          entry.status === 'accepted'
                            ? 'border-accent bg-loading-bg text-loading-ink'
                            : 'border-error-border bg-error-bg text-error-ink'
                        }`}
                      >
                        {entry.status}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-ink-muted">{entry.source}</td>
                    <td className="py-2 pr-3 text-ink-muted">{entry.errorCode ?? '—'}</td>
                    <td className="py-2 font-sans text-ink">{entry.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
