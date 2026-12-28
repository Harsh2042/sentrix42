import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import {
  EmptyBox,
  ErrorBox,
  LoadingBox,
  StaleBox,
  UnavailableBox,
} from '../components/StateBox';

const STATUS_BADGE = {
  connecting: {
    label: 'Connecting',
    className: 'border-loading-border bg-loading-bg text-loading-ink',
  },
  live: {
    label: 'Live',
    className: 'border-accent bg-surface text-accent',
  },
  stale: {
    label: 'Stale',
    className: 'border-stale-border bg-stale-bg text-stale-ink',
  },
  offline: {
    label: 'Offline',
    className: 'border-error-border bg-error-bg text-error-ink',
  },
  error: {
    label: 'Error',
    className: 'border-error-border bg-error-bg text-error-ink',
  },
  unavailable: {
    label: 'Unavailable',
    className: 'border-unavailable-border bg-unavailable-bg text-unavailable-ink',
  },
  restricted: {
    label: 'Restricted',
    className: 'border-warning-border-strong bg-warning-bg-soft text-warning-ink-strong',
  },
};

function formatUtcTime(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return 'Unavailable';
  const d = new Date(epochMs);
  return `${d.toISOString().slice(11, 23)} UTC`;
}

function formatAge(ageMs) {
  if (typeof ageMs !== 'number' || !Number.isFinite(ageMs)) return null;
  if (ageMs < 1000) return `${Math.round(ageMs)} ms ago`;
  return `${(ageMs / 1000).toFixed(1)} s ago`;
}

function formatUptime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Unavailable';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function sourceLabel(source) {
  switch (source) {
    case 'settings':
      return 'Admin settings';
    case 'env':
      return 'Server .env (CAMERA_URL)';
    case 'env_invalid':
      return 'Invalid CAMERA_URL';
    default:
      return 'Not configured';
  }
}

function MetricCard({ label, value, subtext = null, lastUpdatedText = 'Unknown' }) {
  const isUnavail = value === 'Unavailable';
  return (
    <div className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 space-y-2">
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-ink-muted">
          {label}
        </dt>
        <dd
          className={`mt-1 break-words font-mono text-sm font-bold ${
            isUnavail ? 'text-ink-muted' : 'text-ink'
          }`}
        >
          {value}
        </dd>
        {subtext && (
          <p className="mt-1 text-xs text-ink-muted">{subtext}</p>
        )}
      </div>
      <p className="border-t border-border pt-1.5 font-mono text-[11px] text-ink-muted">
        Last updated: {lastUpdatedText}
      </p>
    </div>
  );
}

export function LiveSurveillancePage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const canSnapshot = user?.role === 'Admin' || user?.role === 'Operator';

  const viewerRef = useRef(null);
  const demoCanvasRef = useRef(null);
  const demoFrameSeqRef = useRef(1);

  const [camSettings, setCamSettings] = useState(null);
  const [settingsError, setSettingsError] = useState(null);
  const [settingsLoading, setSettingsLoading] = useState(true);

  const [status, setStatus] = useState(null);
  const [statusUpdatedAt, setStatusUpdatedAt] = useState(null);
  const [streamActive, setStreamActive] = useState(true);
  const [streamKey, setStreamKey] = useState(1);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [snapshotMsg, setSnapshotMsg] = useState(null);

  const [draftUrl, setDraftUrl] = useState('');
  const [draftViewerAllowed, setDraftViewerAllowed] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null);

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/camera', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSettingsError(data.error || `Failed to load camera settings (HTTP ${res.status}).`);
        return;
      }
      setCamSettings(data);
      setSettingsError(null);
      if (isAdmin) {
        setDraftUrl(data.cameraUrl || '');
        setDraftViewerAllowed(Boolean(data.viewerAllowed));
      }
    } catch {
      setSettingsError('Could not reach server for camera settings.');
    } finally {
      setSettingsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const viewerBlocked = Boolean(
    user?.role === 'Viewer' && camSettings && !camSettings.viewerAllowed
  );
  const configured = Boolean(camSettings?.configured);

  const fetchStatus = useCallback(async () => {
    if (!camSettings || viewerBlocked) return;
    try {
      const res = await fetch('/api/camera/status', { cache: 'no-store' });
      if (res.status === 403) {
        // Admin may have just turned off Viewer access.
        loadSettings();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus((prev) => ({
          ...(prev || {}),
          state: 'error',
          error: data.error || `Camera status failed (HTTP ${res.status}).`,
        }));
        return;
      }
      setStatus(data);
      setStatusUpdatedAt(Date.now());
      if (data.state === 'live' && imgFailed && streamActive) {
        // Camera recovered; clear failed flag so user sees updated state clearly.
        setImgFailed(false);
      }
    } catch {
      setStatus((prev) => ({
        ...(prev || {}),
        state: 'offline',
        fps: null,
        uptimeMs: null,
        error: 'Could not reach server camera status endpoint.',
      }));
    }
  }, [camSettings, viewerBlocked, imgFailed, streamActive, loadSettings]);

  useEffect(() => {
    if (!camSettings || viewerBlocked) return undefined;
    fetchStatus();
    const timer = setInterval(fetchStatus, 1000);
    return () => clearInterval(timer);
  }, [camSettings, viewerBlocked, fetchStatus]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleStart = () => {
    setSnapshotMsg(null);
    setImgFailed(false);
    setImgLoaded(false);
    setStreamKey((k) => k + 1);
    setStreamActive(true);
  };

  const handleStop = () => {
    setStreamActive(false);
    setImgLoaded(false);
    setImgFailed(false);
  };

  const handleReconnect = () => {
    setSnapshotMsg(null);
    setImgFailed(false);
    setImgLoaded(false);
    setStreamKey((k) => k + 1);
    setStreamActive(true);
    fetchStatus();
  };

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (viewerRef.current?.requestFullscreen) {
        await viewerRef.current.requestFullscreen();
      }
    } catch {
      setSnapshotMsg({ ok: false, text: 'Full screen is not available in this browser view.' });
    }
  };

  const handleSnapshot = async () => {
    if (!canSnapshot) return;
    setSnapshotBusy(true);
    setSnapshotMsg(null);
    try {
      if (IS_DEMO_MODE && demoCanvasRef.current) {
        await new Promise((resolve) => {
          demoCanvasRef.current.toBlob((blob) => {
            if (!blob) {
              setSnapshotMsg({ ok: false, text: 'Could not encode demo snapshot.' });
              return resolve();
            }
            const objUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = objUrl;
            a.download = `sentrix-demo-snapshot-${Date.now()}.jpg`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
            setSnapshotMsg({ ok: true, text: `Demo snapshot saved (${blob.size} bytes).` });
            resolve();
          }, 'image/jpeg', 0.9);
        });
        return;
      }
      const res = await fetch('/api/camera/snapshot', { cache: 'no-store' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSnapshotMsg({ ok: false, text: data.error || `Snapshot failed (HTTP ${res.status}).` });
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const disp = res.headers.get('content-disposition') || '';
      const m = disp.match(/filename="([^"]+)"/);
      a.href = objUrl;
      a.download = m ? m[1] : `sentrix-snapshot-${Date.now()}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      setSnapshotMsg({ ok: true, text: `Snapshot saved (${blob.size} bytes).` });
    } catch {
      setSnapshotMsg({ ok: false, text: 'Snapshot failed — camera or server unreachable.' });
    } finally {
      setSnapshotBusy(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSettings(true);
    setSaveFeedback(null);
    try {
      const res = await fetch('/api/settings/camera', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cameraUrl: draftUrl.trim(),
          viewerAllowed: draftViewerAllowed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveFeedback({ ok: false, text: data.error || `Save failed (HTTP ${res.status}).` });
        return;
      }
      setCamSettings(data);
      setDraftUrl(data.cameraUrl || '');
      setDraftViewerAllowed(Boolean(data.viewerAllowed));
      setSaveFeedback({ ok: true, text: 'Camera settings saved.' });
      setImgFailed(false);
      setImgLoaded(false);
      setStreamKey((k) => k + 1);
      fetchStatus();
    } catch {
      setSaveFeedback({ ok: false, text: 'Network error while saving camera settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  // Derive clear visual state for header badge & video frame.
  let effectiveState = 'connecting';
  if (settingsLoading) {
    effectiveState = 'connecting';
  } else if (viewerBlocked) {
    effectiveState = 'restricted';
  } else if (!configured && status?.source !== 'env_invalid') {
    effectiveState = 'unavailable';
  } else if (status?.state === 'error' || camSettings?.source === 'env_invalid') {
    effectiveState = 'error';
  } else if (status?.state === 'offline' || imgFailed) {
    effectiveState = 'offline';
  } else if (status?.state === 'stale') {
    effectiveState = 'stale';
  } else if (status?.state === 'live' && (!streamActive || imgLoaded)) {
    effectiveState = 'live';
  } else if (status?.state === 'unavailable') {
    effectiveState = 'unavailable';
  } else {
    effectiveState = 'connecting';
  }

  const badge = STATUS_BADGE[effectiveState] || STATUS_BADGE.unavailable;
  const showImg =
    streamActive &&
    configured &&
    !viewerBlocked &&
    !imgFailed &&
    effectiveState !== 'offline' &&
    effectiveState !== 'error' &&
    effectiveState !== 'unavailable';

  useEffect(() => {
    if (!IS_DEMO_MODE || !showImg || !demoCanvasRef.current) return undefined;
    setImgLoaded(true);
    setImgFailed(false);
    let active = true;
    let id = null;
    import('../lib/demoRuntime.js').then(({ drawDemoCameraFrame }) => {
      if (!active) return;
      const draw = () => {
        demoFrameSeqRef.current += 1;
        if (demoCanvasRef.current) {
          drawDemoCameraFrame(demoCanvasRef.current, demoFrameSeqRef.current, Date.now());
        }
      };
      draw();
      id = setInterval(draw, 125); // 8 FPS animated test pattern
    });
    return () => {
      active = false;
      if (id) clearInterval(id);
    };
  }, [showImg, streamKey]);

  const resolutionLabel =
    typeof status?.width === 'number' && typeof status?.height === 'number'
      ? `${status.width} × ${status.height} px`
      : 'Unavailable';
  const fpsLabel =
    typeof status?.fps === 'number' && Number.isFinite(status.fps)
      ? `${status.fps} FPS`
      : 'Unavailable';
  const latencyLabel =
    typeof status?.latencyMs === 'number' && Number.isFinite(status.latencyMs)
      ? `${status.latencyMs} ms`
      : 'Unavailable';
  const ageText = formatAge(status?.frameAgeMs);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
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
              <span
                data-testid="camera-state-badge"
                className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${badge.className}`}
              >
                {badge.label}
              </span>
              {status?.simulated === true && (
                <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-stale-ink">
                  Simulated
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              Authenticated server-proxied MJPEG feed. Separate from robot driving and Emergency Stop.
            </p>
          </div>
        </div>
      </header>

      {settingsError && (
        <ErrorBox title="Camera settings unavailable" description={settingsError} compact />
      )}

      {viewerBlocked ? (
        <UnavailableBox
          title="Viewer access disabled"
          description="An Admin has not enabled Live Surveillance access for Viewer accounts. You can still trigger Emergency Stop from the top bar."
        />
      ) : (
        <>
          <section
            aria-label="Live camera feed"
            className="rounded-lg border border-border bg-surface p-4 space-y-4"
          >
            <div
              ref={viewerRef}
              className="relative flex min-h-72 w-full items-center justify-center overflow-hidden rounded-md border border-sidebar-border bg-sidebar"
            >
              {showImg && IS_DEMO_MODE && (
                <canvas
                  ref={demoCanvasRef}
                  width={320}
                  height={240}
                  data-testid="camera-demo-canvas"
                  aria-label="Simulated browser demo camera feed"
                  className={`max-h-[60vh] w-full object-contain ${
                    effectiveState === 'stale' ? 'opacity-65' : ''
                  }`}
                />
              )}

              {showImg && !IS_DEMO_MODE && (
                <img
                  key={streamKey}
                  data-testid="camera-stream-img"
                  src={`/api/camera/stream?t=${streamKey}`}
                  alt={`Live camera feed from ${status?.name || 'configured camera'}`}
                  onLoad={() => {
                    setImgLoaded(true);
                    setImgFailed(false);
                  }}
                  onError={() => {
                    setImgLoaded(false);
                    setImgFailed(true);
                    fetchStatus();
                  }}
                  className={`max-h-[60vh] w-full object-contain ${
                    effectiveState === 'stale' ? 'opacity-65' : ''
                  }`}
                />
              )}

              {showImg && status?.simulated === true && (
                <div className="pointer-events-none absolute top-3 right-3 rounded border border-stale-border bg-stale-bg px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-stale-ink">
                  Simulated Feed
                </div>
              )}

              {showImg && !imgLoaded && effectiveState === 'connecting' && (
                <div className="absolute inset-0 flex items-center justify-center bg-sidebar/90 p-4">
                  <div className="max-w-sm">
                    <LoadingBox
                      compact
                      title="Connecting"
                      description="Waiting for the first MJPEG frame from the server proxy."
                    />
                  </div>
                </div>
              )}

              {showImg && effectiveState === 'stale' && (
                <div className="absolute inset-x-3 bottom-3">
                  <StaleBox
                    compact
                    title="Feed is stale"
                    description="No new frame received for over 2 seconds."
                    lastUpdated={formatUtcTime(status?.lastFrameAt)}
                  />
                </div>
              )}

              {!showImg && (
                <div className="w-full max-w-md p-4">
                  {settingsLoading ? (
                    <LoadingBox compact title="Loading camera configuration" />
                  ) : !streamActive ? (
                    <EmptyBox
                      compact
                      title="Stream stopped"
                      description="Press Start to open the authenticated MJPEG stream."
                      actionLabel="Start stream"
                      onAction={handleStart}
                    />
                  ) : effectiveState === 'unavailable' ? (
                    <UnavailableBox
                      compact
                      title="No camera configured"
                      description="Set CAMERA_URL in server environment variables or configure a camera URL in Admin settings below."
                    />
                  ) : effectiveState === 'offline' ? (
                    <ErrorBox
                      compact
                      title="Camera offline"
                      description={
                        status?.error ||
                        'The camera feed is offline or unreachable. Robot driving and Emergency Stop still work separately.'
                      }
                      actionLabel="Reconnect"
                      onAction={handleReconnect}
                    />
                  ) : effectiveState === 'error' ? (
                    <ErrorBox
                      compact
                      title="Camera stream error"
                      description={status?.error || 'Upstream camera returned an invalid response.'}
                      actionLabel="Reconnect"
                      onAction={handleReconnect}
                    />
                  ) : (
                    <LoadingBox compact title="Connecting to camera" />
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Camera controls">
              <button
                type="button"
                onClick={handleStart}
                disabled={streamActive || !configured}
                className="inline-flex min-h-10 items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Start
              </button>

              <button
                type="button"
                onClick={handleStop}
                disabled={!streamActive}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                Stop
              </button>

              <button
                type="button"
                onClick={handleReconnect}
                disabled={!configured}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reconnect
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
                {isFullscreen ? 'Exit full screen' : 'Full screen'}
              </button>

              {canSnapshot && (
                <button
                  type="button"
                  onClick={handleSnapshot}
                  disabled={
                    snapshotBusy ||
                    !configured ||
                    effectiveState === 'offline' ||
                    effectiveState === 'error' ||
                    effectiveState === 'unavailable' ||
                    (IS_DEMO_MODE && !streamActive)
                  }
                  className="inline-flex min-h-10 items-center gap-2 rounded-md border border-accent bg-surface px-4 py-2 text-sm font-semibold text-accent hover:bg-info-bg-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  {snapshotBusy ? 'Saving...' : 'Snapshot'}
                </button>
              )}
            </div>

            {!canSnapshot && (
              <p className="text-xs text-ink-muted">
                Snapshot download is restricted to Operator and Admin roles.
              </p>
            )}

            {snapshotMsg && (
              <p
                role={snapshotMsg.ok ? 'status' : 'alert'}
                className={`rounded-md border px-3 py-2 text-sm ${
                  snapshotMsg.ok
                    ? 'border-border bg-surface-subtle text-ink'
                    : 'border-error-border bg-error-bg text-error-ink'
                }`}
              >
                {snapshotMsg.text}
              </p>
            )}
          </section>

          <section aria-label="Camera readings">
            <h2 className="mb-3 text-base font-bold text-ink">Camera Readings</h2>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Camera Name"
                value={status?.name || 'Unavailable'}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Protocol"
                value={status?.protocol ? status.protocol.toUpperCase() : 'Unavailable'}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Resolution"
                value={resolutionLabel}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="FPS"
                value={fpsLabel}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Latency"
                value={latencyLabel}
                subtext={latencyLabel === 'Unavailable' ? 'Not measured end-to-end' : null}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Last Frame Time"
                value={formatUtcTime(status?.lastFrameAt)}
                subtext={ageText}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Camera Uptime"
                value={formatUptime(status?.uptimeMs)}
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Current Error"
                value={status?.error || 'None'}
                subtext={
                  typeof status?.activeViewers === 'number'
                    ? `Active viewers: ${status.activeViewers}`
                    : 'Active viewers: Unavailable'
                }
                lastUpdatedText={formatUtcTime(statusUpdatedAt)}
              />
            </dl>
          </section>

          {Array.isArray(status?.errors) && status.errors.length > 0 && (
            <section
              aria-label="Recent camera errors"
              className="rounded-lg border border-border bg-surface p-4"
            >
              <h2 className="text-base font-bold text-ink">Recent Errors</h2>
              <ul className="mt-2 divide-y divide-border text-sm">
                {status.errors.map((errItem, idx) => (
                  <li key={`${errItem.ts}-${idx}`} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-error-ink">{errItem.message}</span>
                    <span className="font-mono text-xs text-ink-muted">
                      {formatUtcTime(errItem.ts)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {isAdmin && (
        <section
          aria-label="Admin camera settings"
          className="rounded-lg border border-border bg-surface p-4 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">Admin Camera Settings</h2>
          </div>

          <p className="text-xs text-ink-muted">
            Current source: <span className="font-mono font-semibold text-ink">{sourceLabel(camSettings?.source)}</span>
            {camSettings?.effectiveDisplayUrl ? (
              <>
                {' · '}Active endpoint:{' '}
                <span className="font-mono text-ink">{camSettings.effectiveDisplayUrl}</span>
              </>
            ) : null}
          </p>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="flex items-start gap-3">
              <input
                id="camera-viewer-allowed"
                type="checkbox"
                checked={draftViewerAllowed}
                onChange={(e) => setDraftViewerAllowed(e.target.checked)}
                className="mt-1 h-4 w-4 accent-accent cursor-pointer"
              />
              <label htmlFor="camera-viewer-allowed" className="text-sm text-ink cursor-pointer">
                <span className="font-semibold">Allow Viewers to watch Live Surveillance</span>
                <span className="block text-xs text-ink-muted">
                  Off by default. Snapshots always remain restricted to Operator and Admin.
                </span>
              </label>
            </div>

            <div>
              <label htmlFor="camera-url-input" className="block text-sm font-semibold text-ink">
                Camera Address Override (optional)
              </label>
              <input
                id="camera-url-input"
                type="url"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="http://host:port"
                className="mt-1 w-full max-w-lg rounded-md border border-border-strong bg-surface px-3 py-2 font-mono text-sm text-ink"
              />
              <p className="mt-1 text-xs text-ink-muted">
                Leave blank to use server environment variable <code className="font-mono">CAMERA_URL</code>. Do not include passwords in the URL.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex min-h-10 items-center rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover disabled:opacity-50 cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save camera settings'}
              </button>
              {saveFeedback && (
                <span
                  role={saveFeedback.ok ? 'status' : 'alert'}
                  className={`text-sm font-medium ${
                    saveFeedback.ok ? 'text-ink' : 'text-error-ink'
                  }`}
                >
                  {saveFeedback.text}
                </span>
              )}
            </div>
          </form>
        </section>
      )}

      <aside className="rounded-lg border border-border bg-surface-subtle p-4 text-sm text-ink-muted">
        <p className="font-semibold text-ink">Phase 17 scope</p>
        <p className="mt-1">
          Video recording is not built yet and waits for the final camera choice. AI object detection is not built yet.
        </p>
      </aside>
    </div>
  );
}
