import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClockAlert,
  Cpu,
  ImageOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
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

const STATUS_META = {
  online: {
    label: 'Online',
    icon: CheckCircle2,
    className: 'border-accent bg-surface text-accent',
  },
  stale: {
    label: 'Stale',
    icon: ClockAlert,
    className: 'border-stale-border bg-stale-bg text-stale-ink',
  },
  offline: {
    label: 'Offline',
    icon: WifiOff,
    className: 'border-error-border bg-error-bg text-error-ink',
  },
  unavailable: {
    label: 'Unavailable',
    icon: ImageOff,
    className: 'border-unavailable-border bg-unavailable-bg text-unavailable-ink',
  },
};

function formatUtcTime(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return 'Unavailable';
  return `${new Date(epochMs).toISOString().replace('T', ' ').slice(0, 23)} UTC`;
}

function formatAge(ageMs) {
  if (typeof ageMs !== 'number' || !Number.isFinite(ageMs)) return null;
  if (ageMs < 1000) return `${Math.round(ageMs)} ms ago`;
  return `${(ageMs / 1000).toFixed(1)} s ago`;
}

function formatConfidence(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unknown';
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

function MetricCard({ label, value, subtext = null, lastUpdatedText = 'Unknown' }) {
  const mutedValue = value === 'Unavailable' || value === 'Unknown';
  return (
    <div className="flex flex-col justify-between space-y-2 rounded-lg border border-border bg-surface p-4">
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-ink-muted">
          {label}
        </dt>
        <dd
          className={`mt-1 break-words font-mono text-sm font-bold ${
            mutedValue ? 'text-ink-muted' : 'text-ink'
          }`}
        >
          {value}
        </dd>
        {subtext && <p className="mt-1 text-xs text-ink-muted">{subtext}</p>}
      </div>
      <p className="border-t border-border pt-1.5 font-mono text-[11px] text-ink-muted">
        Last updated: {lastUpdatedText}
      </p>
    </div>
  );
}

function SnapshotModal({ event, onClose }) {
  const closeBtnRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (event && !wasOpenRef.current) {
      closeBtnRef.current?.focus();
    }
    wasOpenRef.current = Boolean(event);
  }, [event]);

  useEffect(() => {
    if (!event) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event]);

  if (!event) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-snapshot-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current?.();
      }}
    >
      <div className="w-full max-w-2xl space-y-4 rounded-xl border border-border-strong bg-surface p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="ai-snapshot-modal-title" className="text-base font-bold text-ink">
              {event.label} detected ({formatConfidence(event.confidence)})
            </h2>
            <p className="mt-0.5 font-mono text-xs text-ink-muted">
              {event.timestampUtc || formatUtcTime(event.epochMs)} · Source: {event.source || 'Unknown'}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close snapshot preview"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        {event.snapshotUrl ? (
          <div className="relative overflow-hidden rounded-lg border border-border bg-sidebar">
            <img
              src={event.snapshotUrl}
              alt={`${event.label} detected snapshot`}
              className="mx-auto max-h-[65vh] w-full object-contain"
            />
          </div>
        ) : (
          <UnavailableBox
            compact
            title="Snapshot unavailable"
            description="No local snapshot file is attached to this detection event."
          />
        )}

        <p className="text-xs text-ink-muted">
          Saved locally on this computer only (never committed to Git). Observations only — no face recognition.
        </p>
      </div>
    </div>
  );
}

export function AiIntelligencePage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';

  const demoCanvasRef = useRef(null);
  const demoFrameSeqRef = useRef(1);
  const settingsLoadedRef = useRef(false);

  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusPolledAt, setStatusPolledAt] = useState(null);

  const [loadedFrame, setLoadedFrame] = useState(null); // { frameId, width, height }
  const [frameImgError, setFrameImgError] = useState(false);

  const [eventsData, setEventsData] = useState({ total: 0, entries: [], labels: [] });
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [labelFilter, setLabelFilter] = useState('');
  const [selectedSnapshot, setSelectedSnapshot] = useState(null);

  const [savedSettings, setSavedSettings] = useState(null);
  const [draftConfidence, setDraftConfidence] = useState('0.50');
  const [draftAlertsEnabled, setDraftAlertsEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusError(data.error || `Failed to load AI status (HTTP ${res.status}).`);
        return;
      }
      setStatus(data);
      setStatusError(null);
      setStatusPolledAt(Date.now());
      if (data.settings) {
        setSavedSettings(data.settings);
      }
    } catch {
      setStatusError('Could not reach server for AI status.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const fetchSettingsOnce = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/ai', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data) return;
      setSavedSettings(data);
      if (!settingsLoadedRef.current) {
        settingsLoadedRef.current = true;
        setDraftConfidence(Number(data.confidenceThreshold ?? 0.5).toFixed(2));
        setDraftAlertsEnabled(Boolean(data.alertsEnabled ?? true));
      }
    } catch {
      // Status poll reports server reachability errors.
    }
  }, []);

  const fetchEvents = useCallback(async () => {
    setEventsLoading(true);
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (labelFilter.trim()) params.set('label', labelFilter.trim());
      params.set('limit', '100');
      const res = await fetch(`/api/ai/events?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEventsError(data.error || `Failed to load detection history (HTTP ${res.status}).`);
        return;
      }
      setEventsData({
        total: data.total || 0,
        entries: Array.isArray(data.entries) ? data.entries : [],
        labels: Array.isArray(data.labels) ? data.labels : [],
      });
      setEventsError(null);
    } catch {
      setEventsError('Could not reach server for detection history.');
    } finally {
      setEventsLoading(false);
    }
  }, [dateFrom, dateTo, labelFilter]);

  useEffect(() => {
    fetchStatus();
    fetchSettingsOnce();
    const timer = setInterval(fetchStatus, 1000);
    return () => clearInterval(timer);
  }, [fetchStatus, fetchSettingsOnce]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  // Refresh history whenever status shows a new event count change? Keep lightweight poll every 5 s.
  useEffect(() => {
    const timer = setInterval(fetchEvents, 5000);
    return () => clearInterval(timer);
  }, [fetchEvents]);

  // Reset image error flag whenever a new checked frame arrives.
  const currentFrameId = status?.frameId || null;
  useEffect(() => {
    setFrameImgError(false);
  }, [currentFrameId]);

  // Demo Mode draws a clearly labelled simulated canvas frame (lazy-loaded so real builds drop demoRuntime.js).
  useEffect(() => {
    if (!IS_DEMO_MODE) return;
    if (status?.state === 'offline') return;
    let active = true;
    let timer = null;
    import('../lib/demoRuntime.js').then(({ drawDemoCameraFrame }) => {
      if (!active) return;
      const render = () => {
        if (demoCanvasRef.current) {
          drawDemoCameraFrame(demoCanvasRef.current, demoFrameSeqRef.current++, Date.now());
        }
      };
      render();
      timer = setInterval(render, 1000);
    });
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [status?.state]);

  const handleCloseSnapshot = useCallback(() => {
    setSelectedSnapshot(null);
  }, []);

  async function handleSaveSettings(event) {
    event.preventDefault();
    if (!isAdmin) return;
    setSavingSettings(true);
    setSettingsMessage(null);
    const parsedConf = Number(draftConfidence);
    if (!Number.isFinite(parsedConf) || parsedConf < 0.1 || parsedConf > 0.99) {
      setSavingSettings(false);
      setSettingsMessage({
        kind: 'error',
        text: 'Confidence threshold must be between 0.10 and 0.99.',
      });
      return;
    }
    try {
      const res = await fetch('/api/settings/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confidenceThreshold: Number(parsedConf.toFixed(2)),
          alertsEnabled: draftAlertsEnabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSettingsMessage({
          kind: 'error',
          text: data.error || `Could not save AI settings (HTTP ${res.status}).`,
        });
        return;
      }
      setSavedSettings(data);
      setDraftConfidence(Number(data.confidenceThreshold).toFixed(2));
      setDraftAlertsEnabled(Boolean(data.alertsEnabled));
      setSettingsMessage({
        kind: 'ok',
        text: `Saved: confidence ${Number(data.confidenceThreshold).toFixed(2)}, alerts ${data.alertsEnabled ? 'ON' : 'OFF'}.`,
      });
      fetchStatus();
    } catch {
      setSettingsMessage({
        kind: 'error',
        text: 'Network error while saving AI settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  const serviceState = status?.state || (statusError ? 'unavailable' : 'offline');
  const badge = STATUS_META[serviceState] || STATUS_META.unavailable;
  const BadgeIcon = badge.icon;
  const isSimulated = Boolean(status?.simulated || IS_DEMO_MODE);
  const lastUpdatedText =
    status?.lastUpdatedAt != null
      ? `${formatUtcTime(status.lastUpdatedAt)}${formatAge(status.ageMs) ? ` (${formatAge(status.ageMs)})` : ''}`
      : statusPolledAt != null
        ? 'No frame received yet'
        : 'Unknown';

  const detections = Array.isArray(status?.detections) ? status.detections : [];
  const boxCoordsReady =
    !IS_DEMO_MODE &&
    serviceState !== 'offline' &&
    Boolean(currentFrameId) &&
    loadedFrame?.frameId === currentFrameId &&
    loadedFrame.width > 0 &&
    loadedFrame.height > 0;

  const deviceText = status?.device
    ? status.deviceType && !status.device.toLowerCase().startsWith(status.deviceType.toLowerCase())
      ? `${status.deviceType.toUpperCase()} · ${status.device}`
      : status.device
    : 'Unavailable';

  const modelText = status?.modelName
    ? `${status.modelName}${status.modelVersion ? ` (v${status.modelVersion})` : ''}`
    : 'Unavailable';

  const modelSubtext = status?.modelLicense
    ? `Licence: ${status.modelLicense}`
    : 'Licence: Unknown';

  const fpsText =
    typeof status?.inferenceFps === 'number' && Number.isFinite(status.inferenceFps)
      ? `${status.inferenceFps.toFixed(1)} FPS`
      : 'Unavailable';

  const latencyText =
    typeof status?.latencyMs === 'number' && Number.isFinite(status.latencyMs)
      ? `${status.latencyMs.toFixed(1)} ms`
      : 'Unavailable';

  const sourceText = status?.source || 'Unavailable';

  const frameUpdatedText =
    status?.timestampMs != null ? formatUtcTime(status.timestampMs) : lastUpdatedText;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent">
            <Icon className="h-5 w-5" aria-hidden="true" />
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
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${badge.className}`}
              >
                <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {badge.label}
              </span>
              {isSimulated && (
                <span className="rounded border border-stale-border bg-stale-bg px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-stale-ink">
                  Simulated
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              Advisory object observations synced to the exact checked frame. AI cannot move the rover or override Emergency Stop.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchStatus();
            fetchEvents();
          }}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {statusLoading && !status && (
        <LoadingBox title="Loading AI status" description="Contacting server for AI detector status." />
      )}

      {statusError && (
        <ErrorBox compact title="AI status error" description={statusError} />
      )}

      {status && !status.configured && !IS_DEMO_MODE && (
        <UnavailableBox
          compact
          title="AI ingest token not configured"
          description="Set AI_INGEST_TOKEN in server/.env and ai/.env before starting the Python detector. Driving and Emergency Stop continue normally."
        />
      )}

      {status && serviceState === 'offline' && (
        <UnavailableBox
          compact
          title="AI detector is offline"
          description="No recent detection frame has been received. Driving and Emergency Stop still work independently."
          lastUpdated={lastUpdatedText}
        />
      )}

      {status && serviceState === 'stale' && (
        <StaleBox
          compact
          title="AI detections are stale"
          description="No new checked frame arrived within the 3 second freshness limit."
          lastUpdated={lastUpdatedText}
        />
      )}

      <section aria-label="AI service metrics">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <MetricCard
            label="Service Status"
            value={badge.label}
            subtext={
              status?.lastError
                ? status.lastError
                : status?.configured
                  ? 'Ingest token configured (isolated)'
                  : 'Ingest token missing'
            }
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Compute Device"
            value={deviceText}
            subtext="Runs off the ESP32 control loop"
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Model"
            value={modelText}
            subtext={modelSubtext}
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Inference FPS"
            value={fpsText}
            subtext="Measured by detector loop"
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Processing Delay"
            value={latencyText}
            subtext="Per-frame inference time"
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Accuracy"
            value={status?.accuracy || 'Not measured'}
            subtext={`Source: ${sourceText}`}
            lastUpdatedText={lastUpdatedText}
          />
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section
          aria-label="Synchronized checked frame"
          className="rounded-xl border border-border bg-surface p-4 lg:col-span-2"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Camera className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              Checked Frame &amp; Synced Boxes
            </h2>
            <span className="font-mono text-xs text-ink-muted">
              Frame: {currentFrameId || 'None'} · {frameUpdatedText}
            </span>
          </div>

          {serviceState === 'offline' ? (
            <UnavailableBox
              title="No live AI frame"
              description="Waiting for the detector to submit a checked frame. Start ai/detector.py to resume observations."
              lastUpdated={lastUpdatedText}
            />
          ) : IS_DEMO_MODE ? (
            <div className="relative overflow-hidden rounded-lg border border-border bg-sidebar">
              <div className="border-b border-stale-border bg-stale-bg px-3 py-1.5 text-center text-xs font-extrabold uppercase tracking-wide text-stale-ink">
                EXAMPLE ONLY - no AI is running
              </div>
              <div className="relative">
                <canvas
                  ref={demoCanvasRef}
                  width={320}
                  height={240}
                  className="block h-auto w-full"
                  aria-label="EXAMPLE ONLY - no AI is running preview frame"
                />
                {detections.length > 0 && (
                  <svg
                    viewBox="0 0 320 240"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    aria-hidden="true"
                  >
                    {detections.map((d, i) => {
                      if (!Array.isArray(d.bbox_norm)) return null;
                      const [nx, ny, nw, nh] = d.bbox_norm;
                      const rx = nx * 320;
                      const ry = ny * 240;
                      const rw = Math.max(4, nw * 320);
                      const rh = Math.max(4, nh * 240);
                      const boxLabel = 'EXAMPLE ONLY - no AI is running';
                      return (
                        <g key={`${d.label}-${i}`}>
                          <rect
                            x={rx}
                            y={ry}
                            width={rw}
                            height={rh}
                            fill="none"
                            stroke="var(--color-accent)"
                            strokeWidth="2.5"
                            strokeDasharray="6 3"
                          />
                          <rect
                            x={Math.max(4, Math.min(rx - 20, 108))}
                            y={Math.max(0, ry - 20)}
                            width="206"
                            height="18"
                            fill="var(--color-accent)"
                          />
                          <text
                            x={Math.max(8, Math.min(rx - 16, 112))}
                            y={Math.max(12, ry - 7)}
                            fill="var(--color-on-solid)"
                            fontSize="9.5"
                            fontWeight="bold"
                            fontFamily="monospace"
                          >
                            {boxLabel}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                )}
              </div>
            </div>
          ) : !status?.frameUrl || frameImgError ? (
            <EmptyBox
              title="Waiting for checked frame"
              description="No checked JPEG frame is currently available from the AI detector."
            />
          ) : (
            <div className="relative overflow-hidden rounded-lg border border-border bg-sidebar">
              <img
                key={currentFrameId}
                src={status.frameUrl}
                alt="Latest camera frame checked by AI detector"
                className="block h-auto w-full"
                onLoad={(e) => {
                  setFrameImgError(false);
                  setLoadedFrame({
                    frameId: currentFrameId,
                    width: e.currentTarget.naturalWidth || status.widthPx || 1,
                    height: e.currentTarget.naturalHeight || status.heightPx || 1,
                  });
                }}
                onError={() => setFrameImgError(true)}
              />
              {boxCoordsReady && detections.length > 0 && (
                <svg
                  viewBox={`0 0 ${loadedFrame.width} ${loadedFrame.height}`}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-label="Synchronized object detection bounding boxes"
                >
                  {detections.map((d, i) => {
                    if (!Array.isArray(d.bbox_norm) || d.bbox_norm.length !== 4) return null;
                    const [nx, ny, nw, nh] = d.bbox_norm;
                    const rx = nx * loadedFrame.width;
                    const ry = ny * loadedFrame.height;
                    const rw = Math.max(4, nw * loadedFrame.width);
                    const rh = Math.max(4, nh * loadedFrame.height);
                    const fontSize = Math.max(12, Math.round(loadedFrame.width * 0.022));
                    const tagText = `${d.label} detected (${formatConfidence(d.confidence)})`;
                    const tagH = fontSize + 8;
                    const tagW = Math.min(loadedFrame.width - rx, Math.max(96, tagText.length * fontSize * 0.62));
                    const tagY = ry >= tagH ? ry - tagH : ry;
                    return (
                      <g key={`${d.label}-${i}`}>
                        <rect
                          x={rx}
                          y={ry}
                          width={rw}
                          height={rh}
                          fill="none"
                          stroke="var(--color-stale-border)"
                          strokeWidth={Math.max(2, Math.round(loadedFrame.width * 0.004))}
                        />
                        <rect
                          x={rx}
                          y={tagY}
                          width={tagW}
                          height={tagH}
                          fill="var(--color-sidebar)"
                        />
                        <text
                          x={rx + 6}
                          y={tagY + fontSize}
                          fill="var(--color-sidebar-ink)"
                          fontSize={fontSize}
                          fontWeight="bold"
                          fontFamily="monospace"
                        >
                          {tagText}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          )}

          <p className="mt-2 font-mono text-[11px] text-ink-muted">
            Boxes render only when the displayed image frame ID matches the AI result frame ID. Last updated: {frameUpdatedText}
          </p>
        </section>

        <section
          aria-label="Current detections"
          className="flex flex-col justify-between space-y-4 rounded-xl border border-border bg-surface p-4"
        >
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Cpu className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              Current Detections
            </h2>

            {serviceState === 'offline' ? (
              <UnavailableBox
                compact
                title="Offline"
                description="Live detections are cleared while the AI detector is offline."
              />
            ) : detections.length === 0 ? (
              <EmptyBox
                compact
                title="No objects detected"
                description="No detections met the active confidence threshold on the latest checked frame."
              />
            ) : (
              <ul className="space-y-2">
                {detections.map((d, i) => (
                  <li
                    key={`${d.label}-${i}`}
                    className="rounded-lg border border-border bg-surface-subtle p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {d.label} detected
                      </span>
                      <span className="rounded border border-accent bg-surface px-1.5 py-0.5 font-mono text-xs font-bold text-accent">
                        {formatConfidence(d.confidence)}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-ink-muted">
                      Source: {sourceText}
                    </p>
                    <p className="font-mono text-[11px] text-ink-muted">
                      Time: {frameUpdatedText}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            Last updated: {lastUpdatedText}
          </p>
        </section>
      </div>

      <section
        aria-label="AI settings"
        className="rounded-xl border border-border bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <Lock className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
            AI Settings
          </h2>
          {savedSettings && (
            <span className="font-mono text-xs text-ink-muted">
              Active: confidence {Number(savedSettings.confidenceThreshold).toFixed(2)} · alerts {savedSettings.alertsEnabled ? 'ON' : 'OFF'}
            </span>
          )}
        </div>

        {isAdmin ? (
          <form onSubmit={handleSaveSettings} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-end">
            <div className="space-y-1.5">
              <label htmlFor="ai-conf-threshold" className="block text-sm font-semibold text-ink">
                Confidence Threshold (0.10 – 0.99)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ai-conf-range"
                  type="range"
                  min="0.10"
                  max="0.99"
                  step="0.01"
                  value={draftConfidence}
                  onChange={(e) => setDraftConfidence(e.target.value)}
                  aria-label="Confidence threshold slider"
                  className="flex-1 accent-[var(--color-accent)]"
                />
                <input
                  id="ai-conf-threshold"
                  type="number"
                  min="0.10"
                  max="0.99"
                  step="0.01"
                  value={draftConfidence}
                  onChange={(e) => setDraftConfidence(e.target.value)}
                  className="w-20 rounded-md border border-border-strong bg-surface px-2 py-1.5 font-mono text-sm text-ink"
                />
              </div>
            </div>

            <label className="flex min-h-10 items-center gap-2.5 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-sm font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={draftAlertsEnabled}
                onChange={(e) => setDraftAlertsEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              <span>Send alerts when objects are detected</span>
            </label>

            <div>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex min-h-10 items-center justify-center rounded-md bg-accent px-4 py-2 text-sm font-bold text-on-solid hover:bg-accent-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save AI Settings'}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            Read-only view for role <strong>{user?.role || 'Unknown'}</strong>. Only an Admin can change the confidence threshold or toggle AI detection alerts.
          </p>
        )}

        {settingsMessage && (
          <p
            role={settingsMessage.kind === 'error' ? 'alert' : 'status'}
            className={`mt-3 text-sm font-medium ${
              settingsMessage.kind === 'error' ? 'text-error-ink' : 'text-accent'
            }`}
          >
            {settingsMessage.text}
          </p>
        )}
      </section>

      <section
        aria-label="Detection history"
        className="space-y-4 rounded-xl border border-border bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">Detection History</h2>
            <p className="text-xs text-ink-muted">
              One event is saved when an object appears (not every frame). Total matching: {eventsData.total}.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="ai-filter-from" className="block text-xs font-medium text-ink-muted">
                From date (UTC)
              </label>
              <input
                id="ai-filter-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-md border border-border-strong bg-surface px-2 py-1 text-sm text-ink"
              />
            </div>
            <div>
              <label htmlFor="ai-filter-to" className="block text-xs font-medium text-ink-muted">
                To date (UTC)
              </label>
              <input
                id="ai-filter-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-md border border-border-strong bg-surface px-2 py-1 text-sm text-ink"
              />
            </div>
            <div>
              <label htmlFor="ai-filter-label" className="block text-xs font-medium text-ink-muted">
                Object
              </label>
              <input
                id="ai-filter-label"
                type="text"
                list="ai-known-labels"
                value={labelFilter}
                onChange={(e) => setLabelFilter(e.target.value)}
                placeholder="e.g. person"
                className="w-32 rounded-md border border-border-strong bg-surface px-2 py-1 text-sm text-ink"
              />
              <datalist id="ai-known-labels">
                {eventsData.labels.map((lbl) => (
                  <option key={lbl} value={lbl} />
                ))}
              </datalist>
            </div>
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
                setLabelFilter('');
              }}
              className="inline-flex min-h-8.5 items-center rounded-md border border-border-strong bg-surface px-3 py-1 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        {eventsError && (
          <ErrorBox compact title="History error" description={eventsError} />
        )}

        {eventsLoading && eventsData.entries.length === 0 ? (
          <LoadingBox compact title="Loading history" description="Reading detection events from server." />
        ) : eventsData.entries.length === 0 ? (
          <EmptyBox
            compact
            title="No detection events"
            description="No saved detection events match the selected date or object filters."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead className="bg-surface-subtle text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="border-b border-border px-3 py-2">Time (UTC)</th>
                  <th className="border-b border-border px-3 py-2">Observation</th>
                  <th className="border-b border-border px-3 py-2">Confidence</th>
                  <th className="border-b border-border px-3 py-2">Source</th>
                  <th className="border-b border-border px-3 py-2">Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {eventsData.entries.map((ev) => (
                  <tr key={ev.eventId} className="hover:bg-surface-subtle">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink-muted">
                      {ev.timestampUtc || formatUtcTime(ev.epochMs)}
                    </td>
                    <td className="px-3 py-2 font-semibold text-ink">
                      {ev.label} detected
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-ink">
                      {formatConfidence(ev.confidence)}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-muted">
                      {ev.source || 'Unknown'}
                    </td>
                    <td className="px-3 py-2">
                      {ev.snapshotUrl ? (
                        <button
                          type="button"
                          onClick={() => setSelectedSnapshot(ev)}
                          className="inline-flex items-center gap-2 rounded border border-border-strong bg-surface px-2 py-1 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                        >
                          <img
                            src={ev.snapshotUrl}
                            alt={`Thumbnail: ${ev.label} detected`}
                            className="h-8 w-12 rounded object-cover"
                          />
                          View
                        </button>
                      ) : (
                        <span className="text-xs text-ink-muted">Unavailable</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        aria-label="Safety and privacy notice"
        className="rounded-xl border border-border bg-surface-subtle p-4 text-sm text-ink-muted"
      >
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
          <ShieldCheck className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
          Safety &amp; Privacy
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed">
          <li>
            <strong>Observations only:</strong> labels state that an object was <em>detected</em>. The system does not classify intent or identity.
          </li>
          <li>
            <strong>No movement control:</strong> the AI detector uses an isolated ingest token and the server rejects any command fields. Stopping the AI service leaves driving and Emergency Stop working.
          </li>
          <li>
            <strong>Privacy:</strong> no face recognition is performed. Snapshots stay on this local computer (<code>server/data/ai-snapshots/</code>) and are excluded from Git.
          </li>
          <li>
            <strong>Accuracy:</strong> listed as <strong>Not measured</strong> until evaluated on a real rover test dataset.
          </li>
        </ul>
      </section>

      <SnapshotModal event={selectedSnapshot} onClose={handleCloseSnapshot} />
    </div>
  );
}
