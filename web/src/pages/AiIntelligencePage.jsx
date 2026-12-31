import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, apiUrl } from '../lib/apiConfig';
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
    label: 'Live',
    icon: CheckCircle2,
    className: 'sx-badge-live',
  },
  stale: {
    label: 'Stale',
    icon: ClockAlert,
    className: 'sx-badge-stale',
  },
  offline: {
    label: 'Offline',
    icon: WifiOff,
    className: 'sx-badge-offline',
  },
  unavailable: {
    label: 'Unavailable',
    icon: ImageOff,
    className: 'sx-badge-lavender',
  },
};

function formatLocalDateTime(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return 'Unavailable';
  return new Date(epochMs).toLocaleString([], {
    hour12: false,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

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

function formatConfidence(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unknown';
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

function MetricCard({ label, value, subtext = null, lastUpdatedText = 'Unknown' }) {
  const mutedValue = value === 'Unavailable' || value === 'Unknown';
  return (
    <div className="sx-card flex flex-col justify-between space-y-2 p-4">
      <div>
        <dt className="sx-section-label">{label}</dt>
        <dd
          className={`mt-1 break-words font-display text-[15px] font-bold ${
            mutedValue ? 'text-ink-muted' : 'text-ink'
          }`}
        >
          {value}
        </dd>
        {subtext && <p className="mt-1 text-[12px] text-ink-muted">{subtext}</p>}
      </div>
      <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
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
      <div className="sx-card w-full max-w-2xl space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="ai-snapshot-modal-title" className="text-[22px] font-bold text-ink">
              {event.label} detected ({formatConfidence(event.confidence)})
            </h2>
            <p className="mt-0.5 text-[12px] text-ink-muted">
              {formatLocalDateTime(event.epochMs)} · Source: {event.source || 'Unknown'}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close snapshot preview"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-secondary-bg text-ink hover:bg-secondary-hover cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        {event.snapshotUrl ? (
          <div className="relative overflow-hidden rounded-[12px] bg-ink">
            <img
              src={apiUrl(event.snapshotUrl)}
              alt={`${event.label} detected snapshot`}
              className="mx-auto max-h-[65vh] w-full object-contain"
            />
          </div>
        ) : (
          <UnavailableBox
            compact
            title="Snapshot unavailable"
            description="No saved picture is attached to this detection."
          />
        )}

        <p className="text-[12px] text-ink-muted">
          Saved on this computer only. Observations only — no face recognition.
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
      const res = await apiFetch('/api/ai/status', { cache: 'no-store' });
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
      const res = await apiFetch('/api/settings/ai', { cache: 'no-store' });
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
      const res = await apiFetch(`/api/ai/events?${params.toString()}`, { cache: 'no-store' });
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
      const res = await apiFetch('/api/settings/ai', {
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
      ? `${formatLocalTime(status.lastUpdatedAt)}${formatAge(status.ageMs) ? ` (${formatAge(status.ageMs)})` : ''}`
      : statusPolledAt != null
        ? 'No picture received yet'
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
    status?.timestampMs != null ? formatLocalTime(status.timestampMs) : lastUpdatedText;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <p className="sx-section-label">Vision</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-3 py-0.5 text-[12px] font-semibold ${badge.className}`}
              >
                <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {badge.label}
              </span>
              {isSimulated && (
                <span className="sx-badge-lavender px-3 py-0.5 text-[12px] font-semibold">
                  Simulated
                </span>
              )}
            </div>
            <p className="mt-1 text-[15px] text-ink-muted">
              Objects detected on the latest checked picture. AI cannot drive the rover or block Emergency Stop.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchStatus();
            fetchEvents();
          }}
          className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {statusLoading && !status && (
        <LoadingBox title="Loading AI status" description="Checking the AI service." />
      )}

      {statusError && (
        <ErrorBox compact title="AI status error" description={statusError} />
      )}

      {status && !status.configured && !IS_DEMO_MODE && (
        <UnavailableBox
          compact
          title="AI service not set up yet"
          description="Set up the AI connection before starting detection. Driving and Emergency Stop still work."
        />
      )}

      {status && serviceState === 'offline' && (
        <UnavailableBox
          compact
          title="AI service is offline"
          description="No recent picture has been checked. Driving and Emergency Stop still work."
          lastUpdated={lastUpdatedText}
        />
      )}

      {status && serviceState === 'stale' && (
        <StaleBox
          compact
          title="AI readings are stale"
          description="No new checked picture arrived in the last 3 seconds."
          lastUpdated={lastUpdatedText}
        />
      )}

      <section aria-label="AI service metrics" className="space-y-4">
        <div>
          <p className="sx-section-label">Performance</p>
          <h2 className="text-[22px] font-bold text-ink">AI Service Status</h2>
        </div>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <MetricCard
            label="Service Status"
            value={badge.label}
            subtext={
              status?.lastError
                ? status.lastError
                : status?.configured
                  ? 'Ready to receive results'
                  : 'Not set up'
            }
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Processor"
            value={deviceText}
            subtext="Runs separately from driving"
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Model"
            value={modelText}
            subtext={modelSubtext}
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Speed (FPS)"
            value={fpsText}
            subtext="Pictures checked per second"
            lastUpdatedText={lastUpdatedText}
          />
          <MetricCard
            label="Delay"
            value={latencyText}
            subtext="Time to check one picture"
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section
          aria-label="Synchronized checked frame"
          className="sx-card p-6 lg:col-span-2"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Live View</p>
              <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
                <Camera className="h-5 w-5 text-accent" aria-hidden="true" />
                Checked Picture
              </h2>
            </div>
            <span className="text-[12px] text-ink-muted">
              {frameUpdatedText}
            </span>
          </div>

          {serviceState === 'offline' ? (
            <UnavailableBox
              title="No live AI picture"
              description="Waiting for the AI service to check a picture."
              lastUpdated={lastUpdatedText}
            />
          ) : IS_DEMO_MODE ? (
            <div className="relative overflow-hidden rounded-[12px] bg-ink">
              <div className="border-b border-badge-stale-border bg-badge-stale-bg px-3 py-1.5 text-center text-[12px] font-bold uppercase tracking-wide text-badge-stale-ink">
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
              title="Waiting for picture"
              description="No checked picture is ready yet."
            />
          ) : (
            <div className="relative overflow-hidden rounded-[12px] bg-ink">
              <img
                key={currentFrameId}
                src={apiUrl(status.frameUrl)}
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

          <p className="mt-2 text-[12px] text-ink-muted">
            Boxes match the exact picture shown. Last updated: {frameUpdatedText}
          </p>
        </section>

        <section
          aria-label="Current detections"
          className="sx-card flex flex-col justify-between space-y-4 p-6"
        >
          <div className="space-y-3">
            <div>
              <p className="sx-section-label">Objects</p>
              <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
                <Cpu className="h-5 w-5 text-accent" aria-hidden="true" />
                Current Detections
              </h2>
            </div>

            {serviceState === 'offline' ? (
              <UnavailableBox
                compact
                title="Offline"
                description="Live detections are cleared while the AI service is offline."
              />
            ) : detections.length === 0 ? (
              <EmptyBox
                compact
                title="No objects detected"
                description="Nothing matched the current detection level on this picture."
              />
            ) : (
              <ul className="space-y-2">
                {detections.map((d, i) => (
                  <li
                    key={`${d.label}-${i}`}
                    className="sx-card-pink p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {d.label} detected
                      </span>
                      <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                        {formatConfidence(d.confidence)}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-ink-muted">
                      Source: {sourceText} · {frameUpdatedText}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
            Last updated: {lastUpdatedText}
          </p>
        </section>
      </div>

      <section
        aria-label="AI settings"
        className="sx-card-pink p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="sx-section-label">Settings</p>
            <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
              <Lock className="h-5 w-5 text-accent" aria-hidden="true" />
              AI Settings
            </h2>
          </div>
          {savedSettings && (
            <span className="text-[12px] font-medium text-ink-muted">
              Level {Number(savedSettings.confidenceThreshold).toFixed(2)} · alerts {savedSettings.alertsEnabled ? 'ON' : 'OFF'}
            </span>
          )}
        </div>

        {isAdmin ? (
          <form onSubmit={handleSaveSettings} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-end">
            <div className="space-y-2">
              <label htmlFor="ai-conf-threshold" className="block text-[14px] font-semibold text-ink">
                Minimum Confidence (0.10 – 0.99)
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
                  className="flex-1 accent-[#5e4fa3]"
                />
                <input
                  id="ai-conf-threshold"
                  type="number"
                  min="0.10"
                  max="0.99"
                  step="0.01"
                  value={draftConfidence}
                  onChange={(e) => setDraftConfidence(e.target.value)}
                  className="min-h-11 w-20 rounded-[12px] border border-border-strong bg-surface px-2 py-1.5 text-[14px] text-ink"
                />
              </div>
            </div>

            <label className="flex min-h-11 items-center gap-2.5 rounded-[12px] border border-border bg-surface px-3 py-2 text-[14px] font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={draftAlertsEnabled}
                onChange={(e) => setDraftAlertsEnabled(e.target.checked)}
                className="h-4 w-4"
              />
              <span>Alert when objects are detected</span>
            </label>

            <div>
              <button
                type="submit"
                disabled={savingSettings}
                className="sx-btn-primary inline-flex min-h-11 items-center justify-center cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save AI Settings'}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-2 text-[15px] text-ink-muted">
            Read-only for role <strong>{user?.role || 'Unknown'}</strong>. Only an Admin can change AI settings.
          </p>
        )}

        {settingsMessage && (
          <p
            role={settingsMessage.kind === 'error' ? 'alert' : 'status'}
            className={`mt-3 text-[14px] font-medium ${
              settingsMessage.kind === 'error' ? 'text-error-ink' : 'text-accent'
            }`}
          >
            {settingsMessage.text}
          </p>
        )}
      </section>

      <section
        aria-label="Detection history"
        className="sx-card space-y-4 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="sx-section-label">Records</p>
            <h2 className="text-[22px] font-bold text-ink">Detection History</h2>
            <p className="text-[12px] text-ink-muted">
              Saved once when an object appears. Matching events: {eventsData.total}.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="ai-filter-from" className="sx-section-label block">
                From date
              </label>
              <input
                id="ai-filter-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 min-h-11 rounded-[12px] border border-border-strong bg-surface px-3 py-1.5 text-[14px] text-ink"
              />
            </div>
            <div>
              <label htmlFor="ai-filter-to" className="sx-section-label block">
                To date
              </label>
              <input
                id="ai-filter-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 min-h-11 rounded-[12px] border border-border-strong bg-surface px-3 py-1.5 text-[14px] text-ink"
              />
            </div>
            <div>
              <label htmlFor="ai-filter-label" className="sx-section-label block">
                Object
              </label>
              <input
                id="ai-filter-label"
                type="text"
                list="ai-known-labels"
                value={labelFilter}
                onChange={(e) => setLabelFilter(e.target.value)}
                placeholder="e.g. person"
                className="mt-1 min-h-11 w-32 rounded-[12px] border border-border-strong bg-surface px-3 py-1.5 text-[14px] text-ink"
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
              className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        {eventsError && (
          <ErrorBox compact title="History error" description={eventsError} />
        )}

        {eventsLoading && eventsData.entries.length === 0 ? (
          <LoadingBox compact title="Loading history" description="Reading detection events." />
        ) : eventsData.entries.length === 0 ? (
          <EmptyBox
            compact
            title="No detection events"
            description="No saved events match your selected filters."
          />
        ) : (
          <>
            <div className="space-y-3 md:hidden" aria-label="Detection history cards">
              {eventsData.entries.map((ev) => (
                <article key={ev.eventId} className="rounded-[12px] border border-border bg-canvas/50 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{ev.label} detected</p>
                      <p className="text-[12px] text-ink-muted tabular-nums">{formatLocalDateTime(ev.epochMs)}</p>
                    </div>
                    <span className="sx-badge-lavender shrink-0 px-2.5 py-0.5 text-[12px] font-semibold">
                      {formatConfidence(ev.confidence)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
                    <span className="min-w-0 break-words">Source: {ev.source || 'Unknown'}</span>
                    {ev.snapshotUrl ? (
                      <button
                        type="button"
                        onClick={() => setSelectedSnapshot(ev)}
                        className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-2 cursor-pointer"
                      >
                        <img
                          src={apiUrl(ev.snapshotUrl)}
                          alt={`Thumbnail: ${ev.label} detected`}
                          className="h-7 w-10 rounded-[8px] object-cover"
                        />
                        View
                      </button>
                    ) : (
                      <span>Unavailable</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-[12px] border border-border md:block">
              <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
                <thead className="bg-canvas text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  <tr>
                    <th className="border-b border-border px-4 py-2">Time</th>
                    <th className="border-b border-border px-4 py-2">Observation</th>
                    <th className="border-b border-border px-4 py-2">Confidence</th>
                    <th className="border-b border-border px-4 py-2">Source</th>
                    <th className="border-b border-border px-4 py-2">Snapshot</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {eventsData.entries.map((ev) => (
                    <tr key={ev.eventId} className="hover:bg-canvas/70">
                      <td className="whitespace-nowrap px-4 py-2 text-[12px] text-ink-muted">
                        {formatLocalDateTime(ev.epochMs)}
                      </td>
                      <td className="px-4 py-2 font-semibold text-ink">
                        {ev.label} detected
                      </td>
                      <td className="px-4 py-2 text-[14px] text-ink">
                        {formatConfidence(ev.confidence)}
                      </td>
                      <td className="px-4 py-2 text-[12px] text-ink-muted">
                        {ev.source || 'Unknown'}
                      </td>
                      <td className="px-4 py-2">
                        {ev.snapshotUrl ? (
                          <button
                            type="button"
                            onClick={() => setSelectedSnapshot(ev)}
                            className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-2 cursor-pointer"
                          >
                            <img
                              src={apiUrl(ev.snapshotUrl)}
                              alt={`Thumbnail: ${ev.label} detected`}
                              className="h-7 w-10 rounded-[8px] object-cover"
                            />
                            View
                          </button>
                        ) : (
                          <span className="text-[12px] text-ink-muted">Unavailable</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section
        aria-label="Safety and privacy notice"
        className="sx-card-purple p-6 text-[14px] text-ink"
      >
        <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <ShieldCheck className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
          Safety &amp; Privacy
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-relaxed">
          <li>
            <strong>Observations only:</strong> labels state that an object was <em>detected</em>, never intent or identity.
          </li>
          <li>
            <strong>No movement control:</strong> stopping the AI service leaves driving and Emergency Stop working.
          </li>
          <li>
            <strong>Privacy:</strong> no face recognition. Saved snapshots stay on this computer only.
          </li>
          <li>
            <strong>Accuracy:</strong> listed as <strong>Not measured</strong> until tested on real rover footage.
          </li>
        </ul>
      </section>

      <SnapshotModal event={selectedSnapshot} onClose={handleCloseSnapshot} />
    </div>
  );
}
