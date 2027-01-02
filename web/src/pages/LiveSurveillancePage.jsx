import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CircleDot,
  Film,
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
    className: 'sx-badge-lavender',
  },
  live: {
    label: 'Live',
    className: 'sx-badge-live',
  },
  stale: {
    label: 'Stale',
    className: 'sx-badge-stale',
  },
  offline: {
    label: 'Offline',
    className: 'sx-badge-offline',
  },
  error: {
    label: 'Error',
    className: 'rounded-full border border-error-border bg-error-bg text-error-ink',
  },
  unavailable: {
    label: 'Unavailable',
    className: 'sx-badge-lavender',
  },
  restricted: {
    label: 'Restricted',
    className: 'sx-badge-stale',
  },
};

function formatLocalTime(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return 'Unavailable';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatAge(ageMs) {
  if (typeof ageMs !== 'number' || !Number.isFinite(ageMs)) return null;
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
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
      return 'Server setup';
    case 'env_invalid':
      return 'Invalid address';
    default:
      return 'Not set up';
  }
}

function MetricCard({ label, value, subtext = null, lastUpdatedText = 'Unknown' }) {
  const isUnavail = value === 'Unavailable';
  return (
    <div className="sx-card flex flex-col justify-between p-4 space-y-2">
      <div>
        <dt className="sx-section-label">{label}</dt>
        <dd
          className={`mt-1 break-words font-display text-[15px] font-bold ${
            isUnavail ? 'text-ink-muted' : 'text-ink'
          }`}
        >
          {value}
        </dd>
        {subtext && (
          <p className="mt-1 text-[12px] text-ink-muted">{subtext}</p>
        )}
      </div>
      <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
        Last updated: {lastUpdatedText}
      </p>
    </div>
  );
}

export function LiveSurveillancePage({ page, headingRef, onNavigate }) {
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
  const [recordBusy, setRecordBusy] = useState(false);
  const [recordStatus, setRecordStatus] = useState(null);
  const [recordMsg, setRecordMsg] = useState(null);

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

  const fetchRecordStatus = useCallback(async () => {
    if (IS_DEMO_MODE || !camSettings || viewerBlocked) return;
    try {
      const res = await fetch('/api/clips/status', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data) setRecordStatus(data);
    } catch {
      // Recording failures must never disturb live viewing or driving.
    }
  }, [camSettings, viewerBlocked]);

  useEffect(() => {
    if (IS_DEMO_MODE || !camSettings || viewerBlocked) return undefined;
    fetchRecordStatus();
    const timer = setInterval(fetchRecordStatus, 2000);
    return () => clearInterval(timer);
  }, [camSettings, viewerBlocked, fetchRecordStatus]);

  const handleRecordClip = async () => {
    if (!canSnapshot || IS_DEMO_MODE) return;
    setRecordBusy(true);
    setRecordMsg(null);
    try {
      const res = await fetch('/api/clips/record', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRecordMsg({ ok: false, text: data.error || `Could not start recording (HTTP ${res.status}).` });
        return;
      }
      setRecordMsg({
        ok: true,
        text: `Recording ${data.durationSec || 10} s clip (${data.clipId}). Compresses to H.264 MP4 (640×480, 10 FPS).`,
      });
      fetchRecordStatus();
    } catch {
      setRecordMsg({ ok: false, text: 'Could not reach server to start recording.' });
    } finally {
      setRecordBusy(false);
    }
  };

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
          ...(IS_DEMO_MODE ? {} : { cameraUrl: draftUrl.trim() }),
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
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <p className="sx-section-label">Camera</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <span
                data-testid="camera-state-badge"
                className={`inline-flex items-center px-3 py-0.5 text-[12px] font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
              {status?.simulated === true && (
                <span className="sx-badge-lavender inline-flex items-center px-3 py-0.5 text-[12px] font-semibold">
                  Simulated
                </span>
              )}
            </div>
            <p className="mt-1 text-[15px] text-ink-muted">
              Live video from the rover camera. Runs separately from driving and Emergency Stop.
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
            className="sx-card p-4 sm:p-6 space-y-4"
          >
            <div
              ref={viewerRef}
              className="relative flex min-h-72 w-full items-center justify-center overflow-hidden rounded-[12px] bg-ink"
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
                <div className="sx-badge-lavender pointer-events-none absolute top-3 right-3 px-3 py-0.5 text-[12px] font-semibold">
                  Simulated Feed
                </div>
              )}

              {showImg && !imgLoaded && effectiveState === 'connecting' && (
                <div className="absolute inset-0 flex items-center justify-center bg-ink/90 p-4">
                  <div className="max-w-sm">
                    <LoadingBox
                      compact
                      title="Connecting"
                      description="Waiting for the first video image."
                    />
                  </div>
                </div>
              )}

              {showImg && effectiveState === 'stale' && (
                <div className="absolute inset-x-3 bottom-3">
                  <StaleBox
                    compact
                    title="Feed is stale"
                    description="No new image received for over 2 seconds."
                    lastUpdated={formatLocalTime(status?.lastFrameAt)}
                  />
                </div>
              )}

              {!showImg && (
                <div className="w-full max-w-md p-4">
                  {settingsLoading ? (
                    <LoadingBox compact title="Loading camera settings" />
                  ) : !streamActive ? (
                    <EmptyBox
                      compact
                      title="Video paused"
                      description="Press Start to open the live video."
                      actionLabel="Start video"
                      onAction={handleStart}
                    />
                  ) : effectiveState === 'unavailable' ? (
                    <UnavailableBox
                      compact
                      title="No camera set up"
                      description="Add a camera address in the Admin settings below to view live video."
                    />
                  ) : effectiveState === 'offline' ? (
                    <ErrorBox
                      compact
                      title="Camera offline"
                      description={
                        status?.error ||
                        'The camera cannot be reached right now. Driving and Emergency Stop still work.'
                      }
                      actionLabel="Reconnect"
                      onAction={handleReconnect}
                    />
                  ) : effectiveState === 'error' ? (
                    <ErrorBox
                      compact
                      title="Camera problem"
                      description={status?.error || 'Could not read video from the camera.'}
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
                className="sx-btn-primary inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Start
              </button>

              <button
                type="button"
                onClick={handleStop}
                disabled={!streamActive}
                className="sx-btn-strong inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                Stop
              </button>

              <button
                type="button"
                onClick={handleReconnect}
                disabled={!configured}
                className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reconnect
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
                {isFullscreen ? 'Exit full screen' : 'Full screen'}
              </button>

              {canSnapshot && (
                <>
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
                    className="sx-btn-primary inline-flex min-h-11 items-center gap-2 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    {snapshotBusy ? 'Saving...' : 'Snapshot'}
                  </button>

                  <button
                    type="button"
                    onClick={handleRecordClip}
                    disabled={
                      IS_DEMO_MODE ||
                      recordBusy ||
                      !configured ||
                      !recordStatus?.ffmpegAvailable ||
                      recordStatus?.state === 'recording' ||
                      recordStatus?.state === 'compressing' ||
                      effectiveState === 'offline' ||
                      effectiveState === 'error' ||
                      effectiveState === 'unavailable'
                    }
                    className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
                  >
                    <CircleDot className="h-4 w-4 text-accent" aria-hidden="true" />
                    {recordStatus?.state === 'recording'
                      ? 'Recording...'
                      : recordStatus?.state === 'compressing'
                        ? 'Compressing...'
                        : recordBusy
                          ? 'Starting...'
                          : 'Record 10 s Clip'}
                  </button>
                </>
              )}

              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('video-clips')}
                  className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  Video Clips
                </button>
              )}
            </div>

            {!canSnapshot && (
              <p className="text-[12px] text-ink-muted">
                Saving snapshots and recording clips are allowed for Operator and Admin accounts only.
              </p>
            )}

            {snapshotMsg && (
              <p
                role={snapshotMsg.ok ? 'status' : 'alert'}
                className={`rounded-[12px] border px-4 py-2 text-[14px] ${
                  snapshotMsg.ok
                    ? 'border-border bg-canvas text-ink'
                    : 'border-error-border bg-error-bg text-error-ink'
                }`}
              >
                {snapshotMsg.text}
              </p>
            )}

            {recordMsg && (
              <p
                role={recordMsg.ok ? 'status' : 'alert'}
                className={`rounded-[12px] border px-4 py-2 text-[14px] ${
                  recordMsg.ok
                    ? 'border-border bg-canvas text-ink'
                    : 'border-error-border bg-error-bg text-error-ink'
                }`}
              >
                {recordMsg.text}
              </p>
            )}

            {!IS_DEMO_MODE && recordStatus && !recordStatus.ffmpegAvailable && canSnapshot && (
              <p className="text-[12px] text-stale-ink">
                Recording unavailable: FFmpeg is not installed on the server. Live viewing and driving are unaffected.
              </p>
            )}
          </section>

          <section aria-label="Camera readings" className="space-y-4">
            <div>
              <p className="sx-section-label">Live Readings</p>
              <h2 className="text-[22px] font-bold text-ink">Camera Readings</h2>
            </div>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Camera Name"
                value={status?.name || 'Unavailable'}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Format"
                value={status?.protocol ? status.protocol.toUpperCase() : 'Unavailable'}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Resolution"
                value={resolutionLabel}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="FPS"
                value={fpsLabel}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Delay"
                value={latencyLabel}
                subtext={latencyLabel === 'Unavailable' ? 'Not measured yet' : null}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Last Image"
                value={formatLocalTime(status?.lastFrameAt)}
                subtext={ageText}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Camera Uptime"
                value={formatUptime(status?.uptimeMs)}
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
              <MetricCard
                label="Current Error"
                value={status?.error || 'None'}
                subtext={
                  typeof status?.activeViewers === 'number'
                    ? `Watching now: ${status.activeViewers}`
                    : 'Watching now: Unavailable'
                }
                lastUpdatedText={formatLocalTime(statusUpdatedAt)}
              />
            </dl>
          </section>

          {Array.isArray(status?.errors) && status.errors.length > 0 && (
            <section
              aria-label="Recent camera errors"
              className="sx-card p-6"
            >
              <p className="sx-section-label">Issues</p>
              <h2 className="text-[22px] font-bold text-ink">Recent Errors</h2>
              <ul className="mt-4 divide-y divide-border text-[15px]">
                {status.errors.map((errItem, idx) => (
                  <li key={`${errItem.ts}-${idx}`} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-error-ink">{errItem.message}</span>
                    <span className="text-[12px] text-ink-muted">
                      {formatLocalTime(errItem.ts)}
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
          className="sx-card-pink p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-accent" aria-hidden="true" />
            <div>
              <p className="sx-section-label">Admin Only</p>
              <h2 className="text-[22px] font-bold text-ink">Camera Settings</h2>
            </div>
          </div>

          <p className="text-[12px] text-ink-muted">
            Source: <strong className="text-ink">{sourceLabel(camSettings?.source)}</strong>
            {camSettings?.effectiveDisplayUrl ? (
              <>
                {' · '}Address:{' '}
                <strong className="text-ink">{camSettings.effectiveDisplayUrl}</strong>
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
                className="mt-1 h-4 w-4 cursor-pointer"
              />
              <label htmlFor="camera-viewer-allowed" className="text-[15px] text-ink cursor-pointer">
                <span className="font-semibold">Allow Viewers to watch Live Surveillance</span>
                <span className="block text-[12px] text-ink-muted">
                  Off by default. Snapshots stay restricted to Operator and Admin.
                </span>
              </label>
            </div>

            <div>
              <label htmlFor="camera-url-input" className="block text-[15px] font-semibold text-ink">
                Camera Address (optional)
              </label>
              <input
                id="camera-url-input"
                type="url"
                disabled={IS_DEMO_MODE}
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="http://host:port"
                className="mt-1 min-h-11 w-full max-w-lg rounded-[12px] border border-border-strong bg-surface px-4 py-2 text-[15px] text-ink disabled:cursor-not-allowed disabled:bg-accent-disabled-bg disabled:text-ink-muted"
              />
              <p className="mt-1 text-[12px] text-ink-muted">
                {IS_DEMO_MODE
                  ? 'Camera address cannot be changed in Demo Mode. You can still turn Viewer access on or off above.'
                  : 'Leave blank to use the server camera address. Never put passwords in the address.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="submit"
                disabled={savingSettings}
                className="sx-btn-primary inline-flex min-h-11 items-center cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save camera settings'}
              </button>
              {saveFeedback && (
                <span
                  role={saveFeedback.ok ? 'status' : 'alert'}
                  className={`text-[14px] font-medium ${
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

      <aside className="sx-card-purple p-4 text-[14px] text-ink">
        <p className="sx-section-label">Clip Recording</p>
        <p className="mt-1">
          Only 10 s clips are saved (on AI object detection or manual Record), compressed on the laptop to H.264 MP4 (640×480, 10 FPS). Open Video Clips to play, download, delete, or adjust storage limits.
        </p>
      </aside>
    </div>
  );
}
