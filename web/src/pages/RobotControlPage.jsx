import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CameraOff,
  Cog,
  Gauge,
  Lock,
  LockOpen,
  RefreshCw,
  Square,
  Unlock,
  UserCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import { TAB_ID, wsManager } from '../lib/wsManager';
import { ErrorBox } from '../components/StateBox';
import { formatStaleLabel } from '../lib/telemetryRates';

const MOVE_RENEW_INTERVAL_MS = 100;
const MOVE_LEASE_MS = 300;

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

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatAgeShort(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
}

function SimBadge() {
  if (!IS_SIMULATED) return null;
  return (
    <span className="sx-badge-blush inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
      Simulated
    </span>
  );
}

/**
 * Isolated live camera preview. Camera errors or outages never block driving.
 */
function DriveCameraPanel({ userRole }) {
  const [camSettings, setCamSettings] = useState(null);
  const [camStatus, setCamStatus] = useState(null);
  const [camUpdatedAt, setCamUpdatedAt] = useState(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [streamKey, setStreamKey] = useState(1);
  const imgFailedRef = useRef(false);

  const loadCamera = useCallback(async () => {
    if (IS_DEMO_MODE) return;
    try {
      const sRes = await fetch('/api/settings/camera', { cache: 'no-store', credentials: 'same-origin' });
      if (!sRes.ok) {
        setCamSettings({ configured: false, viewerAllowed: false });
        return;
      }
      const settings = await sRes.json();
      setCamSettings(settings);
      if (userRole === 'Viewer' && !settings.viewerAllowed) {
        setCamStatus({ state: 'blocked', error: 'Viewer camera access is turned off.' });
        return;
      }
      if (!settings.configured) {
        setCamStatus({ state: 'unavailable', error: 'No camera set up yet.' });
        return;
      }
      const stRes = await fetch('/api/camera/status', { cache: 'no-store', credentials: 'same-origin' });
      if (!stRes.ok) {
        setCamStatus({ state: 'offline', error: 'Camera unavailable.' });
        return;
      }
      const st = await stRes.json();
      setCamStatus(st);
      setCamUpdatedAt(Date.now());
      if (st.state === 'live' && imgFailedRef.current) {
        imgFailedRef.current = false;
        setImgFailed(false);
        setImgLoaded(false);
        setStreamKey((k) => k + 1);
      }
    } catch {
      setCamStatus({ state: 'offline', error: 'Camera offline. Driving still works.' });
    }
  }, [userRole]);

  useEffect(() => {
    if (IS_DEMO_MODE) return undefined;
    loadCamera();
    const id = setInterval(loadCamera, 2500);
    return () => clearInterval(id);
  }, [loadCamera]);

  const handleRetry = () => {
    imgFailedRef.current = false;
    setImgFailed(false);
    setImgLoaded(false);
    setStreamKey((k) => k + 1);
    loadCamera();
  };

  const blocked = Boolean(userRole === 'Viewer' && camSettings && !camSettings.viewerAllowed);
  const configured = Boolean(camSettings?.configured);
  const rawState = IS_DEMO_MODE
    ? 'unavailable'
    : blocked
      ? 'blocked'
      : !configured && camSettings
        ? 'unavailable'
        : imgFailed
          ? 'offline'
          : camStatus?.state || 'connecting';

  const badgeText =
    rawState === 'live'
      ? 'Live'
      : rawState === 'stale'
        ? 'Stale'
        : rawState === 'offline'
          ? 'Offline'
          : rawState === 'blocked'
            ? 'Blocked'
            : rawState === 'connecting'
              ? 'Connecting'
              : 'Unavailable';

  const badgeClass =
    rawState === 'live'
      ? 'sx-badge-lavender'
      : rawState === 'stale'
        ? 'border border-stale-border bg-stale-bg text-stale-ink'
        : rawState === 'offline' || rawState === 'error'
          ? 'border border-error-border bg-error-bg text-error-ink'
          : 'border border-border-strong bg-surface-subtle text-ink';

  const showStream = !IS_DEMO_MODE && configured && !blocked && !imgFailed && rawState !== 'offline';

  return (
    <section aria-label="Live camera preview" className="sx-card flex flex-col overflow-hidden">
      <div className="flex min-h-11 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <Video className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <h2 className="truncate text-sm font-bold text-ink">Live Camera</h2>
          <span className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}>
            {badgeText}
          </span>
        </div>
        <button
          type="button"
          onClick={handleRetry}
          aria-label="Reconnect camera"
          className="sx-btn-secondary inline-flex min-h-11 shrink-0 items-center gap-1.5 px-2.5 py-1 text-xs cursor-pointer lg:min-h-8"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>

      <div className="relative flex h-56 w-full items-center justify-center bg-sidebar text-sidebar-ink lg:h-[205px]">
        {showStream ? (
          <>
            <img
              key={streamKey}
              src={`/api/camera/stream?r=${streamKey}`}
              alt="Live rover camera view"
              onLoad={() => {
                imgFailedRef.current = false;
                setImgLoaded(true);
                setImgFailed(false);
              }}
              onError={() => {
                imgFailedRef.current = true;
                setImgLoaded(false);
                setImgFailed(true);
              }}
              className="h-full w-full object-contain"
            />
            {!imgLoaded && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-sidebar/90 text-xs text-sidebar-ink">
                <Video className="h-6 w-6 text-soft-lavender" aria-hidden="true" />
                <span>Connecting to camera…</span>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <CameraOff className="h-7 w-7 text-sidebar-muted" aria-hidden="true" />
            <p className="text-sm font-semibold text-sidebar-ink">
              {IS_DEMO_MODE
                ? 'Camera unavailable in demo'
                : blocked
                  ? 'Camera view disabled for your role'
                  : rawState === 'unavailable'
                    ? 'No camera connected'
                    : 'Camera offline'}
            </p>
            <p className="text-xs text-sidebar-muted">
              Driving controls still work normally.
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-subtle px-3 py-1.5 text-[11px] text-ink-muted">
        <span>
          Last updated: {camUpdatedAt ? formatLocalTime(camUpdatedAt) : 'Unknown'}
        </span>
        <span>
          {IS_DEMO_MODE
            ? 'Demo preview'
            : camStatus?.fps != null
              ? `${Math.round(camStatus.fps)} fps`
              : 'Unavailable'}
        </span>
      </div>
    </section>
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
    const maxRadius = rect.width / 2 - 26;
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
    <div className="flex flex-col items-center gap-1.5">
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
        className={`relative flex h-44 w-44 select-none touch-none items-center justify-center rounded-full border-3 ${
          disabled
            ? 'cursor-not-allowed border-border bg-surface-subtle opacity-60'
            : 'cursor-grab border-border-strong bg-surface-subtle active:cursor-grabbing'
        }`}
      >
        <div className="pointer-events-none absolute inset-x-4 top-1/2 h-px bg-border" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-y-4 left-1/2 w-px bg-border" aria-hidden="true" />
        <div className="pointer-events-none absolute h-11 w-11 rounded-full border border-dashed border-border-strong" aria-hidden="true" />
        <span className="pointer-events-none absolute top-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">Fwd</span>
        <span className="pointer-events-none absolute bottom-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">Rev</span>
        <span className="pointer-events-none absolute left-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">L</span>
        <span className="pointer-events-none absolute right-2 text-[10px] font-bold uppercase text-ink-muted" aria-hidden="true">R</span>

        <div
          style={{
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
          className={`pointer-events-none flex h-12 w-12 items-center justify-center rounded-full border-2 shadow-sm transition-transform duration-75 ${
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
        {activeDir ? `Moving: ${DIRECTION_LABEL[activeDir]}` : 'Drag to steer · release to stop'}
      </p>
    </div>
  );
}

function CompactMotorRow({ label, channel, motorMeta }) {
  if (!motorMeta.entry) {
    return (
      <div className="rounded-lg border border-dashed border-unavailable-border bg-unavailable-bg px-2.5 py-2 text-xs text-unavailable-ink">
        <p className="font-bold">{label}</p>
        <p>Unavailable</p>
      </div>
    );
  }

  const fault = channel?.fault && channel.fault !== 'none' ? channel.fault : null;
  const hasEnc =
    channel?.encoder_ticks !== null &&
    channel?.encoder_ticks !== undefined &&
    channel?.rpm !== null &&
    channel?.rpm !== undefined;

  return (
    <div
      className={`rounded-lg border px-2.5 py-2 text-xs ${
        fault
          ? 'border-error-border bg-error-bg text-error-ink'
          : motorMeta.stale
            ? 'border-stale-border bg-stale-bg text-stale-ink'
            : 'border-border bg-surface-subtle text-ink'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 font-bold">
          <Cog className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          {label}
        </span>
        <span className="font-display text-sm font-bold">
          {channel?.duty_pct != null ? `${channel.duty_pct}%` : 'Unknown'}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] opacity-85">
        <span>{fault ? `Fault: ${fault}` : motorMeta.stale ? formatStaleLabel(motorMeta.staleAfterMs) : 'Ready'}</span>
        <span>{hasEnc ? `${channel.rpm} rpm` : 'No encoder'}</span>
      </div>
    </div>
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
  const [simEncoders, setSimEncoders] = useState(null);

  const holdTimerRef = useRef(null);
  const activeHoldRef = useRef(null);
  const activeKeyRef = useRef(null);
  const stopPointerRef = useRef(false);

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
        ? `Link ${CONNECTION_LABEL[conn.connectionState] || 'Disconnected'}`
        : `Rover link ${CONNECTION_LABEL[conn.roverLinkState] || 'Unknown'}`
    );
  }
  if (!canRoleControl) lockReasons.push(`Role ${user?.role || 'Unknown'} is view-only`);
  if (emergencyLatched) lockReasons.push('Emergency stop is active');
  if (canRoleControl && !controlStatus.isOwner) {
    lockReasons.push(
      controlStatus.owner
        ? controlStatus.sameUserOtherTab
          ? `Controlled in another tab by ${controlStatus.owner.username}`
          : `Controlled by ${controlStatus.owner.username}`
        : 'Take control first'
    );
  }
  if (canRoleControl && controlStatus.isOwner && !emergencyLatched && !canDriveInMode) {
    lockReasons.push(
      rawMode === 'standby'
        ? 'Switch to Manual to drive'
        : rawMode === 'monitoring'
          ? 'Monitoring mode (no driving)'
          : rawMode
            ? `Current mode (${rawMode}) cannot drive`
            : 'Mode unknown'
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
    },
    [maxSpeedPct]
  );

  const stopHold = useCallback((sendStopCmd = true, reason = 'operator_release') => {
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
  }, []);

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
      if (!res.ok) setControlError(data.error || 'Could not take control.');
      else setControlStatus(data);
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
      if (!res.ok) setControlError(data.error || 'Could not release control.');
      else setControlStatus(data);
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

  function handleStopPointerDown(event) {
    if (stopDisabled) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    stopPointerRef.current = true;
    handleManualStop();
  }

  function handleStopPointerCancel() {
    stopPointerRef.current = false;
  }

  function handleStopClick(event) {
    if (stopDisabled) return;
    if (event.detail > 0 && stopPointerRef.current) {
      stopPointerRef.current = false;
      return;
    }
    stopPointerRef.current = false;
    handleManualStop();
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

  function renderDirButton(direction, label, ButtonIcon) {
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
        className={`flex min-h-14 select-none touch-none flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-2 py-2 text-xs font-bold transition-colors ${
          driveDisabled
            ? 'cursor-not-allowed border-border bg-surface-subtle text-ink-muted opacity-60'
            : pressed
              ? 'border-accent bg-accent text-on-solid shadow-sm'
              : 'cursor-pointer border-border-strong bg-surface text-ink hover:bg-soft-lavender-tint'
        }`}
      >
        <ButtonIcon className="h-5 w-5" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-3">
      {/* Compact Header + Ownership + Standby/Manual bar */}
      <div className="sx-card flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-soft-lavender text-ink"
            aria-hidden="true"
          >
            <Icon className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-lg font-bold leading-tight tracking-tight text-ink focus:outline-none sm:text-xl"
              >
                {page.title}
              </h1>
              <SimBadge />
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  controlStatus.isOwner
                    ? 'sx-badge-lavender'
                    : controlStatus.movementLocked
                      ? 'border border-error-border bg-error-bg text-error-ink'
                      : 'border border-border bg-surface-subtle text-ink'
                }`}
              >
                {controlStatus.isOwner ? (
                  <LockOpen className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Lock className="h-3 w-3" aria-hidden="true" />
                )}
                {controlStatus.isOwner
                  ? 'You have control'
                  : controlStatus.owner
                    ? `${controlStatus.owner.username} driving`
                    : 'Not claimed'}
              </span>
            </div>
            <p className="text-xs text-ink-muted">
              Hold to move. Release to stop.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={controlBusy || !canRoleControl || controlStatus.isOwner || controlStatus.movementLocked}
            onClick={handleTakeControl}
            className="sx-btn-primary inline-flex min-h-11 items-center gap-1.5 px-3.5 py-2 text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            Take Control
          </button>
          <button
            type="button"
            disabled={controlBusy || !controlStatus.isOwner}
            onClick={handleReleaseControl}
            className="sx-btn-secondary inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Unlock className="h-4 w-4" aria-hidden="true" />
            Release
          </button>

          <div
            role="group"
            aria-label="Operating mode switch"
            className="inline-flex rounded-lg border border-border-strong bg-surface-subtle p-0.5"
          >
            <button
              type="button"
              disabled={modeSwitchDisabled}
              aria-pressed={!emergencyLatched && rawMode === 'standby'}
              onClick={() => handleSwitchMode('standby')}
              className={`min-h-11 rounded-md px-3.5 py-1.5 text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${
                !emergencyLatched && rawMode === 'standby'
                  ? 'bg-accent text-on-solid shadow-xs'
                  : 'text-ink hover:bg-surface'
              }`}
            >
              Standby
            </button>
            <button
              type="button"
              disabled={modeSwitchDisabled}
              aria-pressed={!emergencyLatched && rawMode === 'manual'}
              onClick={() => handleSwitchMode('manual')}
              className={`min-h-11 rounded-md px-3.5 py-1.5 text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${
                !emergencyLatched && rawMode === 'manual'
                  ? 'bg-accent text-on-solid shadow-xs'
                  : 'text-ink hover:bg-surface'
              }`}
            >
              Manual
            </button>
          </div>
        </div>
      </div>

      {controlError && <ErrorBox compact title="Control error" description={controlError} />}

      {/* Compact single-line disabled reason notice */}
      {driveDisabled && (
        <div
          role="status"
          className="rounded-lg border border-stale-border bg-stale-bg px-3.5 py-2 text-xs text-stale-ink"
        >
          <strong>Controls paused:</strong> {lockReasons.join(' · ')}.
        </div>
      )}

      {/* Assisted Mode info strip (only shown when in Assisted mode) */}
      {rawMode === 'assisted' && !emergencyLatched && (
        <section
          aria-label="Assisted mode sensor and AI info"
          className="grid grid-cols-1 gap-2 rounded-lg border border-accent bg-soft-lavender-tint px-3.5 py-2 text-xs text-ink sm:grid-cols-2"
        >
          <p>
            <strong>Front sensor:</strong>{' '}
            {sensorMeta.entry && !sensorMeta.stale
              ? sensorMeta.entry.data.range_sensors?.[0]?.distance_m != null
                ? `${sensorMeta.entry.data.range_sensors[0].distance_m} m`
                : 'Unknown'
              : 'Unavailable'}
          </p>
          <p>
            <strong>AI:</strong>{' '}
            {aiMeta.entry && !aiMeta.stale
              ? `${aiMeta.entry.data.detections_count} detected (${aiMeta.entry.data.detections?.[0]?.label ?? 'None'})`
              : 'Unavailable'}
          </p>
        </section>
      )}

      {/* Main 1280×720 one-screen workspace: Camera + Status on left, Controls on right */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start">
        {/* Left column: Live Camera + Compact Drive & Motor status */}
        <div className="space-y-3 lg:col-span-5">
          <DriveCameraPanel userRole={user?.role} />

          <section aria-label="Status and motors" className="sx-card p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink">Rover & Motors</h2>
              <div className="flex items-center gap-2">
                {IS_SIMULATED && isAdmin && simEncoders !== null && (
                  <button
                    type="button"
                    onClick={toggleSimEncoders}
                    className="sx-btn-secondary min-h-11 px-2.5 py-1 text-[11px] cursor-pointer lg:min-h-7"
                  >
                    Encoders: {simEncoders ? 'On' : 'Off'}
                  </button>
                )}
                <SimBadge />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <CompactMotorRow label="Left Motor" channel={leftChannel} motorMeta={motorMeta} />
              <CompactMotorRow label="Right Motor" channel={rightChannel} motorMeta={motorMeta} />
            </div>

            <dl className="grid grid-cols-3 gap-2 border-t border-border pt-2 text-[11px]">
              <div>
                <dt className="text-ink-muted">Direction</dt>
                <dd className="font-bold text-ink">{currentDirectionText}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Speed</dt>
                <dd className="font-bold text-ink">
                  {activeDirection ? `${activeSpeedApplied}%` : `${speedPct}%`}
                  {' / '}
                  {motorMeta.entry && !motorMeta.stale && typeof motorData?.commanded_speed_pct === 'number'
                    ? `${motorData.commanded_speed_pct}%`
                    : 'Unknown'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Last Reply</dt>
                <dd className="truncate font-bold text-ink">
                  {latestReply
                    ? `${latestReply.status === 'accepted' ? 'Accepted' : latestReply.status === 'rejected' ? 'Rejected' : latestReply.status}`
                    : 'None yet'}
                </dd>
              </div>
            </dl>

            <p className="text-[11px] text-ink-muted">
              Last updated:{' '}
              {motorMeta.entry
                ? `${formatLocalTime(motorMeta.entry.timestamp)} (${formatAgeShort(motorMeta.ageMs)})`
                : 'Unknown'}
              {latestReply?.timestamp ? ` · Reply at ${formatLocalTime(latestReply.timestamp)}` : ''}
            </p>
          </section>
        </div>

        {/* Right column: D-Pad + Virtual Joystick + Speed slider & presets */}
        <section aria-label="Driving controls" className="sx-card p-4 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Drive Controls</h2>
              <p className="text-xs text-ink-muted">
                Use buttons, joystick, or arrow keys. Press Space to stop.
              </p>
            </div>
            <span className="sx-badge-lavender inline-flex items-center rounded-md px-2 py-0.5 text-xs font-bold">
              {currentDirectionText}
            </span>
          </div>

          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            {/* Directional Pad */}
            <div className="mx-auto grid w-full max-w-[260px] grid-cols-3 gap-2">
              <div />
              {renderDirButton('forward', 'Forward', ArrowUp)}
              <div />
              {renderDirButton('left', 'Left', ArrowLeft)}
              <button
                type="button"
                disabled={stopDisabled}
                onPointerDown={handleStopPointerDown}
                onPointerCancel={handleStopPointerCancel}
                onClick={handleStopClick}
                aria-label="Stop robot immediately"
                className={`flex min-h-14 touch-none flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-2 py-2 text-xs font-extrabold uppercase tracking-wide ${
                  stopDisabled
                    ? 'cursor-not-allowed border-border bg-surface-subtle text-ink-muted opacity-60'
                    : 'cursor-pointer border-warning-border-strong bg-warning-bg-soft text-warning-ink-strong hover:bg-warning-bg-hover'
                }`}
              >
                <Square className="h-4.5 w-4.5" aria-hidden="true" />
                <span>Stop</span>
              </button>
              {renderDirButton('right', 'Right', ArrowRight)}
              <div />
              {renderDirButton('backward', 'Reverse', ArrowDown)}
              <div />
            </div>

            {/* Virtual Joystick */}
            <div className="flex justify-center">
              <VirtualJoystick
                disabled={driveDisabled}
                onDirectionChange={updateJoystick}
                onRelease={() => stopHold(true, 'operator_release')}
              />
            </div>
          </div>

          {/* Speed Slider & Presets */}
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="speed-slider" className="text-sm font-bold text-ink">
                Speed
              </label>
              <span className="font-display text-lg font-bold text-accent">
                {speedPct}%
              </span>
            </div>

            <input
              id="speed-slider"
              type="range"
              min={10}
              max={maxSpeedPct}
              step={5}
              value={speedPct}
              disabled={driveDisabled}
              onChange={(e) => setSpeedPct(Number(e.target.value))}
              className="w-full min-h-8 accent-accent disabled:cursor-not-allowed disabled:opacity-50"
            />

            <div className="flex items-center justify-between text-[11px] text-ink-muted">
              <span>10%</span>
              <span>Limit: {maxSpeedPct}%</span>
            </div>

            <div role="group" aria-label="Speed presets" className="grid grid-cols-3 gap-2 pt-0.5">
              {presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={driveDisabled}
                  aria-pressed={speedPct === preset.value}
                  onClick={() => setSpeedPct(preset.value)}
                  className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    speedPct === preset.value
                      ? 'border-accent bg-accent text-on-solid'
                      : 'border-border-strong bg-surface text-ink hover:bg-soft-lavender-tint'
                  }`}
                >
                  {preset.label} ({preset.value}%)
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
