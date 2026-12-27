import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Cog,
  Gauge,
  Lock,
  LockOpen,
  Square,
  Unlock,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { TAB_ID, wsManager } from '../lib/wsManager';
import {
  ErrorBox,
  LoadingBox,
  StaleBox,
  UnavailableBox,
} from '../components/StateBox';
import { formatStaleLabel } from '../lib/telemetryRates';

const MOVE_RENEW_INTERVAL_MS = 100;
const MOVE_LEASE_MS = 300;
const MOVE_ACK_TIMEOUT_MS = 250;

const CONNECTION_LABEL = {
  connected: 'Connected',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
  unknown: 'Unknown',
};

const DIRECTION_LABEL = {
  forward: 'Forward',
  backward: 'Reverse',
  left: 'Left',
  right: 'Right',
  none: 'Stopped',
};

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

function formatAgeShort(ageMs) {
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

function VirtualJoystick({ disabled, onDirectionChange, onRelease }) {
  const padRef = useRef(null);
  const draggingRef = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [activeDir, setActiveDir] = useState(null);

  const resetStick = useCallback(
    (shouldStop = true) => {
      draggingRef.current = false;
      setKnob({ x: 0, y: 0 });
      setActiveDir(null);
      if (shouldStop) onRelease();
    },
    [onRelease]
  );

  useEffect(() => {
    if (disabled && draggingRef.current) {
      resetStick(false);
    }
  }, [disabled, resetStick]);

  function updateFromPointer(event) {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = rect.width / 2 - 28;
    let dx = event.clientX - cx;
    let dy = event.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob({ x: dx, y: dy });

    const norm = Math.min(1, dist / Math.max(1, maxRadius));
    if (norm < 0.22) {
      if (activeDir !== null) {
        setActiveDir(null);
        onRelease();
      }
      return;
    }

    const dir =
      Math.abs(dy) >= Math.abs(dx)
        ? dy < 0
          ? 'forward'
          : 'backward'
        : dx < 0
          ? 'left'
          : 'right';

    setActiveDir(dir);
    onDirectionChange(dir, norm);
  }

  function handlePointerDown(event) {
    if (disabled) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    draggingRef.current = true;
    updateFromPointer(event);
  }

  function handlePointerMove(event) {
    if (!draggingRef.current || disabled) return;
    updateFromPointer(event);
  }

  function handlePointerEnd() {
    if (!draggingRef.current) return;
    resetStick(true);
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={padRef}
        role="application"
        aria-label={
          disabled
            ? 'Virtual joystick (disabled)'
            : 'Virtual joystick — drag to move, release to stop'
        }
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        className={`relative flex h-52 w-52 select-none touch-none items-center justify-center rounded-full border-4 ${
          disabled
            ? 'cursor-not-allowed border-border bg-canvas opacity-60'
            : 'cursor-grab border-border-strong bg-surface-subtle active:cursor-grabbing'
        }`}
      >
        {/* Crosshair guides */}
        <div className="pointer-events-none absolute inset-x-4 top-1/2 h-px bg-border" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-y-4 left-1/2 w-px bg-border" aria-hidden="true" />
        <div className="pointer-events-none absolute h-12 w-12 rounded-full border border-dashed border-border-strong" aria-hidden="true" />
        <span className="pointer-events-none absolute top-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">Fwd</span>
        <span className="pointer-events-none absolute bottom-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">Rev</span>
        <span className="pointer-events-none absolute left-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">L</span>
        <span className="pointer-events-none absolute right-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">R</span>

        {/* Draggable thumb knob */}
        <div
          style={{
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
          className={`pointer-events-none flex h-14 w-14 items-center justify-center rounded-full border-2 shadow-sm transition-transform duration-75 ${
            disabled
              ? 'border-border-strong bg-border text-ink-muted'
              : activeDir
                ? 'border-accent bg-accent text-on-solid'
                : 'border-accent bg-surface text-accent'
          }`}
          aria-hidden="true"
        >
          <Gauge className="h-5 w-5" />
        </div>
      </div>
      <p className="text-xs text-ink-muted">
        {activeDir ? `Joystick: ${DIRECTION_LABEL[activeDir]}` : 'Drag to drive · release to stop'}
      </p>
    </div>
  );
}

function MotorCard({ label, channel, motorMeta, connectionState }) {
  if (!motorMeta.entry) {
    if (connectionState === 'connecting' || connectionState === 'reconnecting') {
      return <LoadingBox compact title={label} description="Waiting for motor reading." />;
    }
    return <UnavailableBox compact title={label} description="Motor status: Unknown." />;
  }

  const d = motorMeta.entry.data;
  const hasEncoders =
    channel?.encoder_ticks !== null &&
    channel?.encoder_ticks !== undefined &&
    channel?.rpm !== null &&
    channel?.rpm !== undefined;

  const content = (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
      <div>
        <dt className="text-ink-muted">Enabled</dt>
        <dd className="font-mono font-bold text-ink">{d.enabled ? 'Yes' : 'No'}</dd>
      </div>
      <div>
        <dt className="text-ink-muted">E-Stop Cut</dt>
        <dd className="font-mono font-bold text-ink">{d.estop_cut ? 'Cut' : 'Clear'}</dd>
      </div>
      <div>
        <dt className="text-ink-muted">Duty</dt>
        <dd className="font-mono font-semibold text-ink">
          {channel?.duty_pct != null ? `${channel.duty_pct}%` : 'Unknown'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Current</dt>
        <dd className="font-mono font-semibold text-ink">
          {channel?.current_a != null ? `${channel.current_a} A` : 'Unknown'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Temp</dt>
        <dd className="font-mono font-semibold text-ink">
          {channel?.temp_c != null ? `${channel.temp_c} °C` : 'Unknown'}
        </dd>
      </div>
      <div>
        <dt className="text-ink-muted">Fault</dt>
        <dd className="font-mono font-semibold text-ink">{channel?.fault || 'Unknown'}</dd>
      </div>
      {hasEncoders ? (
        <>
          <div>
            <dt className="text-ink-muted">RPM</dt>
            <dd className="font-mono font-bold text-accent">{channel.rpm} rpm</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Encoder Ticks</dt>
            <dd className="font-mono font-semibold text-ink">{channel.encoder_ticks}</dd>
          </div>
        </>
      ) : (
        <div className="col-span-2">
          <dt className="text-ink-muted">Encoders</dt>
          <dd className="font-medium text-ink-muted">Not fitted (RPM hidden)</dd>
        </div>
      )}
    </dl>
  );

  if (motorMeta.stale) {
    return (
      <StaleBox
        compact
        title={label}
        description={`Motor data is ${formatStaleLabel(motorMeta.staleAfterMs).toLowerCase()}.`}
        lastUpdated={`${formatTime(motorMeta.entry.timestamp)} (${formatAgeShort(motorMeta.ageMs)})`}
      >
        <div className="mb-2"><SimBadge /></div>
        {content}
      </StaleBox>
    );
  }

  if (channel?.fault && channel.fault !== 'none') {
    return (
      <ErrorBox compact title={label} description={`Motor fault: ${channel.fault}`} lastUpdated={formatTime(motorMeta.entry.timestamp)}>
        <div className="mb-2"><SimBadge /></div>
        {content}
      </ErrorBox>
    );
  }

  return (
    <section aria-label={label} className="rounded-lg border border-border bg-surface p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
          <Cog className="h-4 w-4 text-accent" aria-hidden="true" />
          {label}
        </h3>
        <SimBadge />
      </div>
      {content}
      <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
        Last updated: {formatTime(motorMeta.entry.timestamp)} ({formatAgeShort(motorMeta.ageMs)}) · Seq: {motorMeta.entry.seq}
      </p>
    </section>
  );
}

export function RobotControlPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const conn = useRoverConnection();

  const [controlStatus, setControlStatus] = useState({
    owner: null,
    isOwner: false,
    movementLocked: false,
    maxSpeedPct: 80,
  });
  const [controlError, setControlError] = useState(null);
  const [controlBusy, setControlBusy] = useState(false);

  const [speedPct, setSpeedPct] = useState(50);
  const [activeDirection, setActiveDirection] = useState(null);
  const [activeSpeedApplied, setActiveSpeedApplied] = useState(0);
  const [lastMoveInfo, setLastMoveInfo] = useState(null);
  const [timeoutCount, setTimeoutCount] = useState(0);
  const [simEncoders, setSimEncoders] = useState(null);

  const holdTimerRef = useRef(null);
  const activeHoldRef = useRef(null); // { direction, speedPct }
  const activeKeyRef = useRef(null);

  const maxSpeedPct = controlStatus.maxSpeedPct || 80;
  const presets = useMemo(
    () => [
      { label: 'Slow', value: Math.max(10, Math.round((maxSpeedPct * 0.3125) / 5) * 5) },
      { label: 'Normal', value: Math.max(10, Math.round((maxSpeedPct * 0.625) / 5) * 5) },
      { label: 'Fast', value: Math.max(10, Math.round((maxSpeedPct * 0.9375) / 5) * 5) },
    ],
    [maxSpeedPct]
  );

  useEffect(() => {
    if (speedPct > maxSpeedPct) setSpeedPct(maxSpeedPct);
  }, [maxSpeedPct, speedPct]);

  const fetchControlStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/control/status', {
        credentials: 'same-origin',
        headers: { 'X-Sentrix-Tab-Id': TAB_ID },
      });
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setControlStatus(data);
      }
    } catch {
      // ignore transient network error
    }
  }, [refreshSession]);

  useEffect(() => {
    fetchControlStatus();
    const id = setInterval(fetchControlStatus, 1000);
    return () => clearInterval(id);
  }, [fetchControlStatus]);

  useEffect(() => {
    if (!IS_SIMULATED || !isAdmin) {
      setSimEncoders(null);
      return;
    }
    fetch('/api/sim/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.simulated && typeof d.hasEncoders === 'boolean') setSimEncoders(d.hasEncoders);
        else setSimEncoders(null);
      })
      .catch(() => {});
  }, [isAdmin]);

  const sysMeta = conn.getStreamMeta('system');
  const motorMeta = conn.getStreamMeta('motors');
  const sensorMeta = conn.getStreamMeta('sensors');
  const aiMeta = conn.getStreamMeta('ai');
  const rawMode = sysMeta.entry?.data?.mode ?? null;
  const emergencyLatched = Boolean(conn.emergency?.latched || sysMeta.entry?.data?.estop_latched);
  const canRoleControl = user?.role === 'Admin' || user?.role === 'Operator';
  const fullyConnected =
    conn.connectionState === 'connected' && conn.roverLinkState === 'connected';
  const canDriveInMode = (rawMode === 'manual' || rawMode === 'assisted') && !sysMeta.stale;

  const lockReasons = [];
  if (!fullyConnected) {
    lockReasons.push(
      conn.connectionState !== 'connected'
        ? `Web app is ${CONNECTION_LABEL[conn.connectionState] || 'Disconnected'}`
        : `Rover link is ${CONNECTION_LABEL[conn.roverLinkState] || 'Unknown'}`
    );
  }
  if (!canRoleControl) lockReasons.push(`Role ${user?.role || 'Unknown'} cannot drive`);
  if (emergencyLatched) lockReasons.push('Emergency is active');
  if (canRoleControl && !controlStatus.isOwner) {
    lockReasons.push(
      controlStatus.owner
        ? controlStatus.sameUserOtherTab
          ? `Movement locked by ${controlStatus.owner.username} (another tab)`
          : `Movement locked by ${controlStatus.owner.username}`
        : 'Take control first'
    );
  }
  if (canRoleControl && controlStatus.isOwner && !emergencyLatched && !canDriveInMode) {
    lockReasons.push(
      rawMode === 'standby'
        ? 'Mode is Standby — switch to Manual or Assisted to drive'
        : rawMode === 'monitoring'
          ? 'Mode is Monitoring (no movement)'
          : rawMode
            ? `Mode is ${rawMode} (must be Manual or Assisted)`
            : 'Rover mode is Unknown'
    );
  }

  const driveDisabled = lockReasons.length > 0;
  const modeSwitchDisabled =
    !fullyConnected || !canRoleControl || !controlStatus.isOwner || emergencyLatched;
  const stopDisabled = !fullyConnected || !canRoleControl || !controlStatus.isOwner;

  const sendMoveOnce = useCallback(
    async (direction, pct) => {
      const clamped = Math.max(0, Math.min(maxSpeedPct, Math.round(pct)));
      const reply = await wsManager.sendTestMove(direction, clamped, MOVE_LEASE_MS);
      setLastMoveInfo(reply);
      if (reply.status === 'timeout') {
        setTimeoutCount((c) => c + 1);
      }
    },
    [maxSpeedPct]
  );

  const stopHold = useCallback(
    (sendStopCmd = true, reason = 'operator_release') => {
      if (holdTimerRef.current) {
        clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      const wasHolding = Boolean(activeHoldRef.current);
      activeHoldRef.current = null;
      activeKeyRef.current = null;
      setActiveDirection(null);
      setActiveSpeedApplied(0);
      if (sendStopCmd && wasHolding) {
        wsManager.sendStop(reason).then((reply) => setLastMoveInfo(reply));
      }
    },
    []
  );

  const startHold = useCallback(
    (direction, customSpeedPct = null) => {
      if (driveDisabled) return;
      const pct = customSpeedPct ?? speedPct;
      activeHoldRef.current = { direction, speedPct: pct };
      setActiveDirection(direction);
      setActiveSpeedApplied(pct);

      if (holdTimerRef.current) clearInterval(holdTimerRef.current);
      sendMoveOnce(direction, pct);
      holdTimerRef.current = setInterval(() => {
        if (!activeHoldRef.current) return;
        sendMoveOnce(activeHoldRef.current.direction, activeHoldRef.current.speedPct);
      }, MOVE_RENEW_INTERVAL_MS);
    },
    [driveDisabled, sendMoveOnce, speedPct]
  );

  const updateJoystick = useCallback(
    (direction, strengthNorm) => {
      if (driveDisabled) return;
      const scaled = Math.max(10, Math.min(maxSpeedPct, Math.round(speedPct * strengthNorm)));
      if (!activeHoldRef.current) {
        startHold(direction, scaled);
      } else {
        const changedDir = activeHoldRef.current.direction !== direction;
        activeHoldRef.current = { direction, speedPct: scaled };
        setActiveDirection(direction);
        setActiveSpeedApplied(scaled);
        if (changedDir) sendMoveOnce(direction, scaled);
      }
    },
    [driveDisabled, maxSpeedPct, sendMoveOnce, speedPct, startHold]
  );

  // Immediately drop any active hold if controls turn off.
  useEffect(() => {
    if (driveDisabled && activeHoldRef.current) {
      stopHold(fullyConnected && canRoleControl && controlStatus.isOwner, 'mode_change');
    }
  }, [driveDisabled, fullyConnected, canRoleControl, controlStatus.isOwner, stopHold]);

  // Safety stop listeners: tab hidden, window blur, global pointerup, true unmount ONLY.
  useEffect(() => {
    const handleBlur = () => stopHold(true, 'operator_release');
    const handleVisibility = () => {
      if (document.hidden) stopHold(true, 'operator_release');
    };
    const handlePointerUp = () => {
      if (activeHoldRef.current) stopHold(true, 'operator_release');
    };
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      if (holdTimerRef.current) clearInterval(holdTimerRef.current);
      if (activeHoldRef.current) {
        wsManager.sendStop('operator_release');
        activeHoldRef.current = null;
      }
    };
  }, [stopHold]);

  // Arrow keys + Space stop handler.
  useEffect(() => {
    const KEY_MAP = {
      ArrowUp: 'forward',
      ArrowDown: 'backward',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };

    function handleKeyDown(event) {
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) {
        return;
      }
      if (event.code === 'Space' && !stopDisabled) {
        event.preventDefault();
        stopHold(false);
        wsManager.sendStop('operator_button').then((r) => setLastMoveInfo(r));
        return;
      }
      const dir = KEY_MAP[event.key];
      if (!dir || driveDisabled) return;
      event.preventDefault();
      if (event.repeat || activeKeyRef.current === event.key) return;
      activeKeyRef.current = event.key;
      startHold(dir);
    }

    function handleKeyUp(event) {
      if (activeKeyRef.current === event.key) {
        stopHold(true, 'operator_release');
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [driveDisabled, startHold, stopDisabled, stopHold]);

  async function handleTakeControl() {
    setControlError(null);
    setControlBusy(true);
    try {
      const res = await fetch('/api/control/take', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Sentrix-Tab-Id': TAB_ID },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setControlError(data.error || `HTTP ${res.status}`);
      } else {
        setControlStatus(data);
      }
    } catch {
      setControlError('Could not reach server.');
    } finally {
      setControlBusy(false);
    }
  }

  async function handleReleaseControl() {
    stopHold(false);
    setControlError(null);
    setControlBusy(true);
    try {
      const res = await fetch('/api/control/release', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Sentrix-Tab-Id': TAB_ID },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setControlError(data.error || `HTTP ${res.status}`);
      } else {
        setControlStatus(data);
      }
    } catch {
      setControlError('Could not reach server.');
    } finally {
      setControlBusy(false);
    }
  }

  async function handleSwitchMode(targetMode) {
    if (modeSwitchDisabled) return;
    stopHold(false);
    const reply = await conn.setMode(
      targetMode,
      targetMode === 'standby' ? 'Switched to Standby' : 'Switched to Manual'
    );
    setLastMoveInfo(reply);
  }

  async function handleManualStop() {
    stopHold(false);
    const reply = await conn.sendStop('operator_button');
    setLastMoveInfo(reply);
  }

  async function toggleSimEncoders() {
    if (!isAdmin) return;
    const next = !(simEncoders ?? true);
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hasEncoders: next }),
      });
      if (res.ok) {
        const d = await res.json();
        setSimEncoders(Boolean(d.hasEncoders));
      }
    } catch {
      // ignore if sim api unreachable
    }
  }

  const latestReply = lastMoveInfo || conn.commandLog[0] || null;
  const motorData = motorMeta.entry?.data;
  const leftChannel = motorData?.channels?.find((c) => c.id === 'left') || motorData?.channels?.[0] || null;
  const rightChannel = motorData?.channels?.find((c) => c.id === 'right') || motorData?.channels?.[1] || null;
  const currentDirectionText = activeDirection
    ? DIRECTION_LABEL[activeDirection]
    : motorMeta.entry && !motorMeta.stale
      ? DIRECTION_LABEL[motorData?.commanded_direction] || 'Stopped'
      : 'Unknown';

  function renderDirButton(direction, label, ButtonIcon, extraClass = '') {
    const pressed = activeDirection === direction;
    return (
      <button
        type="button"
        disabled={driveDisabled}
        aria-label={`Hold to move ${label}`}
        aria-pressed={pressed}
        onPointerDown={(e) => {
          if (driveDisabled) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          startHold(direction);
        }}
        onPointerUp={() => stopHold(true, 'operator_release')}
        onPointerCancel={() => stopHold(true, 'operator_release')}
        onLostPointerCapture={() => stopHold(true, 'operator_release')}
        className={`flex min-h-16 select-none touch-none flex-col items-center justify-center gap-1 rounded-lg border-2 px-3 py-2 text-xs font-bold uppercase tracking-wide transition-colors ${
          driveDisabled
            ? 'cursor-not-allowed border-border bg-canvas text-ink-muted opacity-60'
            : pressed
              ? 'border-accent bg-accent text-on-solid'
              : 'cursor-pointer border-border-strong bg-surface text-ink hover:bg-surface-subtle'
        } ${extraClass}`}
      >
        <ButtonIcon className="h-6 w-6" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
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
              Hold to move (300 ms lease renewed every 100 ms). Release means stop.
            </p>
          </div>
        </div>
      </div>

      {/* Ownership Lock + Mode Switch */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              {controlStatus.isOwner ? (
                <LockOpen className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              ) : (
                <Lock className="h-4.5 w-4.5 text-ink-muted" aria-hidden="true" />
              )}
              Control Ownership & Movement Lock
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold uppercase ${
                controlStatus.isOwner
                  ? 'border-accent bg-loading-bg text-loading-ink'
                  : controlStatus.movementLocked
                    ? 'border-error-border bg-error-bg text-error-ink'
                    : 'border-border-strong bg-canvas text-ink'
              }`}
            >
              {controlStatus.isOwner
                ? 'You Have Control'
                : controlStatus.movementLocked
                  ? 'Locked'
                  : 'Unclaimed'}
            </span>
          </div>

          <p className="text-sm text-ink">
            Owner:{' '}
            <strong className="font-mono">
              {controlStatus.owner
                ? `${controlStatus.owner.username} (${controlStatus.owner.role})`
                : 'None'}
            </strong>
          </p>

          {controlError && <ErrorBox compact title="Control error" description={controlError} />}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={controlBusy || !canRoleControl || controlStatus.isOwner || controlStatus.movementLocked}
              onClick={handleTakeControl}
              className="inline-flex min-h-10 items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              Take Control
            </button>
            <button
              type="button"
              disabled={controlBusy || !controlStatus.isOwner}
              onClick={handleReleaseControl}
              className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Unlock className="h-4 w-4" aria-hidden="true" />
              Release Control
            </button>
          </div>
        </div>

        {/* Standby / Manual Switch */}
        <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Operating Mode</h2>
            <span className="font-mono text-xs font-semibold text-ink-muted">
              Current:{' '}
              <strong className="text-ink">
                {emergencyLatched
                  ? 'Emergency'
                  : rawMode === 'standby'
                    ? 'Standby'
                    : rawMode || 'Unknown'}
              </strong>
            </span>
          </div>

          <p className="text-xs text-ink-muted">
            Starts in <strong>Standby</strong>. Switch to <strong>Manual</strong> to unlock driving controls.
          </p>

          <div role="group" aria-label="Operating mode switch" className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={modeSwitchDisabled}
              aria-pressed={!emergencyLatched && rawMode === 'standby'}
              onClick={() => handleSwitchMode('standby')}
              className={`min-h-11 rounded-md border-2 px-4 py-2 text-sm font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                !emergencyLatched && rawMode === 'standby'
                  ? 'border-accent bg-accent text-on-solid'
                  : 'border-border-strong bg-surface text-ink hover:bg-surface-subtle'
              }`}
            >
              Standby
            </button>
            <button
              type="button"
              disabled={modeSwitchDisabled}
              aria-pressed={!emergencyLatched && rawMode === 'manual'}
              onClick={() => handleSwitchMode('manual')}
              className={`min-h-11 rounded-md border-2 px-4 py-2 text-sm font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                !emergencyLatched && rawMode === 'manual'
                  ? 'border-accent bg-accent text-on-solid'
                  : 'border-border-strong bg-surface text-ink hover:bg-surface-subtle'
              }`}
            >
              Manual
            </button>
          </div>
        </div>
      </section>

      {/* Assisted Mode live Sensor & AI strip */}
      {rawMode === 'assisted' && !emergencyLatched && (
        <section
          aria-label="Assisted mode sensor and AI information"
          className="grid grid-cols-1 gap-3 rounded-lg border-2 border-accent bg-loading-bg p-4 text-sm text-loading-ink sm:grid-cols-2"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide">Assisted Sensor Info</p>
            <p className="mt-0.5 font-mono font-semibold">
              {sensorMeta.entry && !sensorMeta.stale
                ? `Status: ${sensorMeta.entry.data.status} · Range: ${sensorMeta.entry.data.range_sensors?.[0]?.distance_m != null ? `${sensorMeta.entry.data.range_sensors[0].distance_m} m` : 'Unknown'}`
                : 'Unknown / Stale'}
            </p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide">Assisted AI Info (Operator drives)</p>
            <p className="mt-0.5 font-mono font-semibold">
              {aiMeta.entry && !aiMeta.stale
                ? `${aiMeta.entry.data.model_name} · Detections: ${aiMeta.entry.data.detections_count} (${aiMeta.entry.data.detections?.[0]?.label ?? 'None'})`
                : 'Unknown / Stale'}
            </p>
          </div>
        </section>
      )}

      {/* Disabled Controls Reason Banner */}
      {driveDisabled && (
        <div
          role="status"
          className="rounded-lg border-2 border-stale-border bg-stale-bg px-4 py-3 text-sm text-stale-ink"
        >
          <strong>Driving controls turned off:</strong> {lockReasons.join(' · ')}.
        </div>
      )}

      {/* Main Drive Controls + Virtual Joystick + Speed Slider */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Directional Buttons */}
        <div className="rounded-lg border border-border bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">Directional Pad</h2>
            <span className="text-xs text-ink-muted">Arrow keys + Space</span>
          </div>

          <div className="mx-auto grid max-w-xs grid-cols-3 gap-2">
            <div />
            {renderDirButton('forward', 'Forward', ArrowUp)}
            <div />
            {renderDirButton('left', 'Left', ArrowLeft)}
            <button
              type="button"
              disabled={stopDisabled}
              onClick={handleManualStop}
              aria-label="Stop robot immediately"
              className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border-2 px-3 py-2 text-xs font-extrabold uppercase tracking-wide ${
                stopDisabled
                  ? 'cursor-not-allowed border-border bg-canvas text-ink-muted opacity-60'
                  : 'cursor-pointer border-warning-border-strong bg-warning-bg-soft text-warning-ink-strong hover:bg-warning-bg-hover'
              }`}
            >
              <Square className="h-5 w-5" aria-hidden="true" />
              <span>Stop</span>
            </button>
            {renderDirButton('right', 'Right', ArrowRight)}
            <div />
            {renderDirButton('backward', 'Reverse', ArrowDown)}
            <div />
          </div>
          <p className="text-center text-xs text-ink-muted">
            Hold button or Arrow key to move. Release to stop.
          </p>
        </div>

        {/* Virtual Joystick */}
        <div className="flex flex-col items-center justify-between rounded-lg border border-border bg-surface p-5 gap-3">
          <h2 className="self-start text-base font-bold text-ink">Virtual Joystick</h2>
          <VirtualJoystick
            disabled={driveDisabled}
            onDirectionChange={updateJoystick}
            onRelease={() => stopHold(true, 'operator_release')}
          />
          <div />
        </div>

        {/* Speed Slider & Presets */}
        <div className="rounded-lg border border-border bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">Speed Limit</h2>
            <span className="font-mono text-sm font-bold text-accent">
              {speedPct}%
            </span>
          </div>

          <div className="space-y-2">
            <label htmlFor="speed-slider" className="block text-xs font-semibold text-ink-muted">
              Target speed (Rover max limit: {maxSpeedPct}%)
            </label>
            <input
              id="speed-slider"
              type="range"
              min={10}
              max={maxSpeedPct}
              step={5}
              value={speedPct}
              disabled={driveDisabled}
              onChange={(e) => setSpeedPct(Number(e.target.value))}
              className="w-full accent-accent disabled:cursor-not-allowed disabled:opacity-50"
            />
            <div className="flex justify-between font-mono text-[11px] text-ink-muted">
              <span>10%</span>
              <span>{maxSpeedPct}%</span>
            </div>
          </div>

          <div role="group" aria-label="Speed presets" className="grid grid-cols-3 gap-2">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={driveDisabled}
                aria-pressed={speedPct === preset.value}
                onClick={() => setSpeedPct(preset.value)}
                className={`min-h-10 rounded-md border px-2 py-1.5 text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                  speedPct === preset.value
                    ? 'border-accent bg-accent text-on-solid'
                    : 'border-border-strong bg-surface text-ink hover:bg-surface-subtle'
                }`}
              >
                {preset.label} ({preset.value}%)
              </button>
            ))}
          </div>

          <p className="text-xs text-ink-muted">
            All presets stay strictly inside the rover&apos;s {maxSpeedPct}% limit. Server and rover both enforce this cap.
          </p>
        </div>
      </section>

      {/* Live Control Telemetry Readouts + Left/Right Motor Status */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Command & Connection Status</h2>
            <SimBadge />
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-ink-muted">Direction</dt>
              <dd className="font-mono font-bold text-ink">{currentDirectionText}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Speed (Target / Applied)</dt>
              <dd className="font-mono font-bold text-ink">
                {activeSpeedApplied || speedPct}% /{' '}
                {motorMeta.entry && !motorMeta.stale && typeof motorData?.commanded_speed_pct === 'number'
                  ? `${motorData.commanded_speed_pct}%`
                  : 'Unknown'}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Connection</dt>
              <dd className="font-mono font-bold text-ink">
                {CONNECTION_LABEL[conn.connectionState]} / {CONNECTION_LABEL[conn.roverLinkState]}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Command Timeout</dt>
              <dd className="font-mono font-semibold text-ink">
                {MOVE_LEASE_MS} ms lease · {MOVE_ACK_TIMEOUT_MS} ms ack
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Timeouts Seen</dt>
              <dd className="font-mono font-semibold text-ink">{timeoutCount}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Lease Remaining</dt>
              <dd className="font-mono font-semibold text-ink">
                {sysMeta.entry && !sysMeta.stale
                  ? `${sysMeta.entry.data.active_lease_remaining_ms} ms`
                  : 'Unknown'}
              </dd>
            </div>
            <div className="col-span-2 sm:col-span-3 border-t border-border pt-2">
              <dt className="text-ink-muted">Last Command & Reply</dt>
              <dd className="mt-0.5 font-mono text-ink">
                {latestReply ? (
                  <>
                    <strong>{latestReply.type}</strong> →{' '}
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 font-bold uppercase ${
                        latestReply.status === 'accepted'
                          ? 'border-accent bg-loading-bg text-loading-ink'
                          : latestReply.status === 'timeout'
                            ? 'border-stale-border bg-stale-bg text-stale-ink'
                            : 'border-error-border bg-error-bg text-error-ink'
                      }`}
                    >
                      {latestReply.status}
                    </span>
                    {latestReply.errorCode ? ` (${latestReply.errorCode})` : ''}
                    {latestReply.rttMs != null ? ` · ${latestReply.rttMs} ms` : ''}
                    {' · '}
                    {formatTime(latestReply.timestamp)}
                  </>
                ) : (
                  'Unknown (no commands sent yet)'
                )}
              </dd>
            </div>
          </dl>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">Motor Status</h2>
            {IS_SIMULATED && isAdmin && simEncoders !== null && (
              <button
                type="button"
                onClick={toggleSimEncoders}
                className="rounded border border-stale-border bg-stale-bg px-2 py-1 text-[11px] font-bold text-stale-ink hover:bg-warning-bg-hover cursor-pointer"
              >
                Sim Encoders: {simEncoders ? 'Fitted' : 'Removed'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MotorCard
              label="Left Motor"
              channel={leftChannel}
              motorMeta={motorMeta}
              connectionState={conn.connectionState}
            />
            <MotorCard
              label="Right Motor"
              channel={rightChannel}
              motorMeta={motorMeta}
              connectionState={conn.connectionState}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
