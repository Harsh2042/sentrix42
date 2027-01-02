import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CircleDot,
  Download,
  HardDrive,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import {
  EmptyBox,
  ErrorBox,
  LoadingBox,
  UnavailableBox,
} from '../components/StateBox';

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return 'Unavailable';
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateTime(epochMs) {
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

function formatTime(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatTrigger(clip) {
  if (clip.triggerType === 'ai') {
    return clip.triggerLabel ? `AI: ${clip.triggerLabel} detected` : 'AI detection';
  }
  return 'Manual';
}

function ClipPlayerModal({ clip, onClose }) {
  const closeBtnRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (clip && !wasOpenRef.current) {
      closeBtnRef.current?.focus();
    }
    wasOpenRef.current = Boolean(clip);
  }, [clip]);

  useEffect(() => {
    if (!clip) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clip]);

  if (!clip) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/75 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clip-player-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current?.();
      }}
    >
      <div className="sx-card w-full max-w-2xl space-y-3 p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <h2 id="clip-player-title" className="text-[20px] font-bold text-ink">
                {formatTrigger(clip)}
              </h2>
              {clip.simulated && (
                <span className="sx-badge-lavender px-2.5 py-0.5 text-[11px] font-semibold">
                  Simulated
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] text-ink-muted tabular-nums">
              {formatDateTime(clip.startedAtMs)} · {Number(clip.durationSec).toFixed(1)} s · {clip.widthPx}×{clip.heightPx} · {clip.fps} FPS · H.264 MP4
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-secondary-bg text-ink hover:bg-secondary-hover cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-hidden rounded-[12px] bg-ink">
          <video
            key={clip.clipId}
            src={clip.videoUrl}
            controls
            playsInline
            preload="metadata"
            className="mx-auto max-h-[60vh] w-full object-contain"
          >
            Your browser cannot play MP4 H.264 video. Use Download instead.
          </video>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
          <span>
            Before: <strong className="text-ink tabular-nums">{formatBytes(clip.rawBytes)}</strong>
            {' → '}
            After: <strong className="text-ink tabular-nums">{formatBytes(clip.compressedBytes)}</strong>
            {clip.savingsPct != null && (
              <> ({clip.savingsPct >= 0 ? `${clip.savingsPct}% smaller` : `${Math.abs(clip.savingsPct)}% larger`})</>
            )}
          </span>
          <a
            href={clip.downloadUrl}
            download={`${clip.clipId}.mp4`}
            className="sx-btn-primary sx-btn-compact inline-flex min-h-11 items-center gap-1.5"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download MP4
          </a>
        </div>
      </div>
    </div>
  );
}

function DeleteClipModal({ clip, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (clip && !wasOpenRef.current) {
      cancelRef.current?.focus();
    }
    wasOpenRef.current = Boolean(clip);
  }, [clip]);

  useEffect(() => {
    if (!clip) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancelRef.current?.();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clip, busy]);

  if (!clip) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-clip-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancelRef.current?.();
      }}
    >
      <div className="sx-card w-full max-w-md space-y-4 p-6">
        <h2 id="delete-clip-title" className="text-[20px] font-bold text-ink">
          Delete video clip?
        </h2>
        <p className="text-[14px] text-ink-muted">
          Permanently remove <strong className="text-ink">{clip.clipId}</strong> ({formatTrigger(clip)}, {formatBytes(clip.compressedBytes)}) from this laptop. This cannot be undone.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="sx-btn-secondary inline-flex min-h-11 items-center cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(clip)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-danger-border-strong bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Deleting...' : 'Delete clip'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function VideoClipsPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const canRecord = user?.role === 'Admin' || user?.role === 'Operator';

  const [clips, setClips] = useState([]);
  const [status, setStatus] = useState(null);
  const [storage, setStorage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

  const [recordBusy, setRecordBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState(null);

  const [playingClip, setPlayingClip] = useState(null);
  const [deletingClip, setDeletingClip] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const settingsInitializedRef = useRef(false);
  const [draftMaxMb, setDraftMaxMb] = useState('2048');
  const [draftRetentionDays, setDraftRetentionDays] = useState('7');
  const [draftAutoRecord, setDraftAutoRecord] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState(null);

  const loadClips = useCallback(async () => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/clips', { cache: 'no-store' });
      if (res.status === 403) {
        setAccessDenied(true);
        setError(null);
        setLoading(false);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to load clips (HTTP ${res.status}).`);
        setLoading(false);
        return;
      }
      setAccessDenied(false);
      setError(null);
      setClips(Array.isArray(data.clips) ? data.clips : []);
      setStorage(data.storage || data.status?.storage || null);
      setStatus(data.status || null);
      setLastUpdatedAt(Date.now());

      const st = data.storage || data.status?.storage;
      if (st && !settingsInitializedRef.current) {
        settingsInitializedRef.current = true;
        setDraftMaxMb(String(st.maxStorageMb ?? 2048));
        setDraftRetentionDays(String(st.retentionDays ?? 7));
        setDraftAutoRecord(Boolean(st.autoRecordOnDetection ?? true));
      }
    } catch {
      setError('Could not reach server for video clips.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClips();
    if (IS_DEMO_MODE) return undefined;
    const timer = setInterval(loadClips, 2500);
    return () => clearInterval(timer);
  }, [loadClips]);

  const handleClosePlayer = useCallback(() => setPlayingClip(null), []);
  const handleCancelDelete = useCallback(() => setDeletingClip(null), []);

  async function handleRecord() {
    if (!canRecord || IS_DEMO_MODE) return;
    setRecordBusy(true);
    setActionMsg(null);
    try {
      const res = await fetch('/api/clips/record', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ ok: false, text: data.error || `Could not start recording (HTTP ${res.status}).` });
        return;
      }
      setActionMsg({
        ok: true,
        text: `Recording ${data.durationSec || 10} s clip (${data.clipId}). It will compress to H.264 MP4 (640×480, 10 FPS) and appear here shortly.`,
      });
      loadClips();
    } catch {
      setActionMsg({ ok: false, text: 'Could not reach server to start recording.' });
    } finally {
      setRecordBusy(false);
    }
  }

  const handleConfirmDelete = useCallback(async (clip) => {
    setDeleteBusy(true);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/clips/${encodeURIComponent(clip.clipId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ ok: false, text: data.error || `Delete failed (HTTP ${res.status}).` });
        return;
      }
      setDeletingClip(null);
      if (playingClip?.clipId === clip.clipId) setPlayingClip(null);
      setActionMsg({ ok: true, text: `Deleted clip ${clip.clipId}.` });
      loadClips();
    } catch {
      setActionMsg({ ok: false, text: 'Network error while deleting clip.' });
    } finally {
      setDeleteBusy(false);
    }
  }, [loadClips, playingClip]);

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!isAdmin || IS_DEMO_MODE) return;
    setSavingSettings(true);
    setSettingsMsg(null);
    const maxStorageMb = Number(draftMaxMb);
    const retentionDays = Number(draftRetentionDays);
    if (!Number.isInteger(maxStorageMb) || maxStorageMb < 10 || maxStorageMb > 102400) {
      setSavingSettings(false);
      setSettingsMsg({ ok: false, text: 'Storage limit must be a whole number between 10 and 102400 MB.' });
      return;
    }
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 365) {
      setSavingSettings(false);
      setSettingsMsg({ ok: false, text: 'Auto-delete days must be a whole number between 1 and 365.' });
      return;
    }
    try {
      const res = await fetch('/api/settings/recording', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maxStorageMb,
          retentionDays,
          autoRecordOnDetection: draftAutoRecord,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSettingsMsg({ ok: false, text: data.error || `Save failed (HTTP ${res.status}).` });
        return;
      }
      const removed =
        (data.cleanup?.deletedExpired || 0) + (data.cleanup?.deletedOverLimit || 0);
      setSettingsMsg({
        ok: true,
        text: `Saved: ${data.maxStorageMb} MB limit, auto-delete after ${data.retentionDays} day(s), AI auto-record ${data.autoRecordOnDetection ? 'ON' : 'OFF'}${removed ? ` (${removed} old clip(s) removed).` : '.'}`,
      });
      loadClips();
    } catch {
      setSettingsMsg({ ok: false, text: 'Network error while saving recording settings.' });
    } finally {
      setSavingSettings(false);
    }
  }

  const totalRawBytes = clips.reduce((acc, c) => acc + (Number(c.rawBytes) || 0), 0);
  const totalCompBytes = clips.reduce((acc, c) => acc + (Number(c.compressedBytes) || 0), 0);
  const totalSavingsPct =
    totalRawBytes > 0 ? Number((((totalRawBytes - totalCompBytes) / totalRawBytes) * 100).toFixed(1)) : null;

  const usedPct =
    storage && storage.maxStorageBytes > 0
      ? Math.min(100, Math.round((storage.usedBytes / storage.maxStorageBytes) * 100))
      : 0;

  const stateLabel = IS_DEMO_MODE
    ? 'Unavailable'
    : status?.state === 'recording'
      ? 'Recording'
      : status?.state === 'compressing'
        ? 'Compressing'
        : status && !status.ffmpegAvailable
          ? 'FFmpeg Missing'
          : status?.state === 'unavailable'
            ? 'Unavailable'
            : status?.state === 'error'
              ? 'Error'
              : 'Ready';

  const stateBadgeClass =
    stateLabel === 'Recording'
      ? 'sx-badge-blush'
      : stateLabel === 'Compressing'
        ? 'sx-badge-stale'
        : stateLabel === 'Ready'
          ? 'sx-badge-live'
          : stateLabel === 'Error'
            ? 'rounded-full border border-error-border bg-error-bg text-error-ink'
            : 'sx-badge-lavender';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="sx-section-label">Camera and AI</p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <span className={`inline-flex items-center px-3 py-0.5 text-[12px] font-semibold ${stateBadgeClass}`}>
                {stateLabel}
              </span>
            </div>
            <p className="mt-1 text-[15px] text-ink-muted">
              10 s H.264 MP4 clips (640×480, 10 FPS) saved on AI object detection or manual Record. Last updated: {formatTime(lastUpdatedAt)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canRecord && !IS_DEMO_MODE && (
            <button
              type="button"
              onClick={handleRecord}
              disabled={
                recordBusy ||
                !status?.configured ||
                !status?.ffmpegAvailable ||
                status?.state === 'recording' ||
                status?.state === 'compressing'
              }
              className="sx-btn-primary inline-flex min-h-11 items-center gap-2 cursor-pointer"
            >
              <CircleDot className="h-4 w-4" aria-hidden="true" />
              {status?.state === 'recording'
                ? 'Recording...'
                : status?.state === 'compressing'
                  ? 'Compressing...'
                  : recordBusy
                    ? 'Starting...'
                    : 'Record 10 s Clip'}
            </button>
          )}
          <button
            type="button"
            onClick={loadClips}
            className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {IS_DEMO_MODE ? (
        <UnavailableBox
          title="Video clip recording unavailable in Demo Mode"
          description="Recording and FFmpeg H.264 MP4 compression run on the local server laptop, not inside the browser demo."
        />
      ) : accessDenied ? (
        <UnavailableBox
          title="Viewer access disabled"
          description="An Admin has not enabled camera & clip access for Viewer accounts. You can still trigger Emergency Stop from the top bar."
        />
      ) : (
        <>
          {error && <ErrorBox compact title="Clips error" description={error} />}
          {status?.lastError && (
            <ErrorBox compact title="Last recording error" description={status.lastError} />
          )}
          {actionMsg && (
            <p
              role={actionMsg.ok ? 'status' : 'alert'}
              className={`rounded-[12px] border px-4 py-2 text-[14px] ${
                actionMsg.ok
                  ? 'border-border bg-surface text-ink'
                  : 'border-error-border bg-error-bg text-error-ink'
              }`}
            >
              {actionMsg.text}
            </p>
          )}

          {status && !status.ffmpegAvailable && (
            <UnavailableBox
              compact
              title="FFmpeg is not installed"
              description="Install FFmpeg on the server laptop to enable H.264 MP4 (640×480, 10 FPS) clip compression. Live camera viewing, driving, and Emergency Stop still work."
            />
          )}

          <section aria-label="Storage and compression summary" className="sx-card space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-5 w-5 text-accent" aria-hidden="true" />
                <h2 className="text-[20px] font-bold text-ink">Storage &amp; Compression</h2>
              </div>
              <span className="text-[12px] text-ink-muted">
                Target: H.264 MP4 · 640×480 · 10 FPS · 10 s
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                <span className="font-semibold text-ink tabular-nums">
                  {formatBytes(storage?.usedBytes ?? 0)} used of {formatBytes(storage?.maxStorageBytes ?? 2048 * 1024 * 1024)}
                </span>
                <span className="text-[12px] text-ink-muted tabular-nums">
                  {usedPct}% · {storage?.clipCount ?? clips.length} clip(s) · Auto-delete after {storage?.retentionDays ?? 7} day(s)
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-surface-subtle border border-border">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200"
                  style={{ width: `${usedPct}%` }}
                />
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-[12px] border border-border bg-canvas/60 p-3">
                <dt className="sx-section-label">Before Compression</dt>
                <dd className="mt-1 font-display text-[18px] font-bold text-ink tabular-nums">
                  {formatBytes(totalRawBytes)}
                </dd>
              </div>
              <div className="rounded-[12px] border border-border bg-canvas/60 p-3">
                <dt className="sx-section-label">After Compression</dt>
                <dd className="mt-1 font-display text-[18px] font-bold text-ink tabular-nums">
                  {formatBytes(totalCompBytes)}
                </dd>
              </div>
              <div className="rounded-[12px] border border-border bg-canvas/60 p-3">
                <dt className="sx-section-label">Space Saved</dt>
                <dd className="mt-1 font-display text-[18px] font-bold text-accent tabular-nums">
                  {totalSavingsPct != null ? `${totalSavingsPct}%` : 'Unavailable'}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-label="Saved video clips" className="sx-card space-y-4 p-4 sm:p-6">
            <div>
              <p className="sx-section-label">Saved Clips</p>
              <h2 className="text-[22px] font-bold text-ink">Clips ({clips.length})</h2>
              <p className="text-[12px] text-ink-muted">
                Continuous recording is off. Only AI detection and manual 10 s clips are stored on this laptop.
              </p>
            </div>

            {loading && clips.length === 0 ? (
              <LoadingBox compact title="Loading clips" description="Checking saved recordings." />
            ) : clips.length === 0 ? (
              <EmptyBox
                compact
                title="No video clips saved yet"
                description="Press Record 10 s Clip or let AI detection trigger a clip when an object appears."
              />
            ) : (
              <>
                {/* Mobile cards */}
                <div className="space-y-3 md:hidden" aria-label="Video clips list">
                  {clips.map((clip) => (
                    <article
                      key={clip.clipId}
                      className="rounded-[12px] border border-border bg-canvas/50 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{formatTrigger(clip)}</p>
                          <p className="text-[12px] text-ink-muted tabular-nums">
                            {formatDateTime(clip.startedAtMs)}
                          </p>
                        </div>
                        {clip.simulated ? (
                          <span className="sx-badge-lavender shrink-0 px-2 py-0.5 text-[11px] font-semibold">
                            Simulated
                          </span>
                        ) : (
                          <span className="sx-badge-live shrink-0 px-2 py-0.5 text-[11px] font-semibold">
                            Camera
                          </span>
                        )}
                      </div>

                      <dl className="grid grid-cols-2 gap-2 text-[12px]">
                        <div>
                          <dt className="text-ink-muted">Before</dt>
                          <dd className="font-semibold text-ink tabular-nums">{formatBytes(clip.rawBytes)}</dd>
                        </div>
                        <div>
                          <dt className="text-ink-muted">After (MP4)</dt>
                          <dd className="font-semibold text-ink tabular-nums">
                            {formatBytes(clip.compressedBytes)}
                            {clip.savingsPct != null ? ` (${clip.savingsPct}%)` : ''}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-ink-muted">Duration</dt>
                          <dd className="font-semibold text-ink tabular-nums">{Number(clip.durationSec).toFixed(1)} s</dd>
                        </div>
                        <div>
                          <dt className="text-ink-muted">Format</dt>
                          <dd className="font-semibold text-ink">{clip.widthPx}×{clip.heightPx} · {clip.fps} FPS</dd>
                        </div>
                      </dl>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setPlayingClip(clip)}
                          className="sx-btn-primary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="h-4 w-4" aria-hidden="true" />
                          Play
                        </button>
                        <a
                          href={clip.downloadUrl}
                          download={`${clip.clipId}.mp4`}
                          className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5"
                        >
                          <Download className="h-4 w-4" aria-hidden="true" />
                          Download
                        </a>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeletingClip(clip)}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-danger-border-strong bg-surface px-4 py-2 text-[13px] font-semibold text-danger-ink-strong hover:bg-danger-bg-soft cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Delete
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto rounded-[12px] border border-border md:block">
                  <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                    <thead className="bg-canvas text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                      <tr>
                        <th className="border-b border-border px-4 py-2">Recorded</th>
                        <th className="border-b border-border px-4 py-2">Trigger</th>
                        <th className="border-b border-border px-4 py-2">Format</th>
                        <th className="border-b border-border px-4 py-2">Before</th>
                        <th className="border-b border-border px-4 py-2">After (MP4)</th>
                        <th className="border-b border-border px-4 py-2">Saved</th>
                        <th className="border-b border-border px-4 py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {clips.map((clip) => (
                        <tr key={clip.clipId} className="hover:bg-canvas/70">
                          <td className="whitespace-nowrap px-4 py-2 tabular-nums text-ink-muted">
                            {formatDateTime(clip.startedAtMs)}
                          </td>
                          <td className="px-4 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-ink">{formatTrigger(clip)}</span>
                              {clip.simulated && (
                                <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">
                                  Simulated
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2 text-ink-muted tabular-nums">
                            {Number(clip.durationSec).toFixed(1)} s · {clip.widthPx}×{clip.heightPx} · {clip.fps} FPS
                          </td>
                          <td className="whitespace-nowrap px-4 py-2 tabular-nums text-ink">
                            {formatBytes(clip.rawBytes)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2 font-semibold tabular-nums text-ink">
                            {formatBytes(clip.compressedBytes)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2 font-semibold tabular-nums text-accent">
                            {clip.savingsPct != null ? `${clip.savingsPct}%` : 'Unavailable'}
                          </td>
                          <td className="px-4 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPlayingClip(clip)}
                                className="sx-btn-primary sx-btn-compact inline-flex min-h-11 items-center gap-1 cursor-pointer"
                              >
                                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                Play
                              </button>
                              <a
                                href={clip.downloadUrl}
                                download={`${clip.clipId}.mp4`}
                                className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                Download
                              </a>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setDeletingClip(clip)}
                                  aria-label={`Delete clip ${clip.clipId}`}
                                  className="inline-flex min-h-11 items-center gap-1 rounded-full border border-danger-border-strong bg-surface px-3 py-1.5 text-[12px] font-semibold text-danger-ink-strong hover:bg-danger-bg-soft cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section aria-label="Recording storage settings" className="sx-card-pink space-y-4 p-4 sm:p-6">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-accent" aria-hidden="true" />
              <div>
                <p className="sx-section-label">Admin Only</p>
                <h2 className="text-[20px] font-bold text-ink">Storage &amp; Auto-Delete Limits</h2>
              </div>
            </div>

            {isAdmin ? (
              <form onSubmit={handleSaveSettings} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
                <div>
                  <label htmlFor="rec-max-storage-mb" className="block text-[14px] font-semibold text-ink">
                    Storage limit (MB)
                  </label>
                  <input
                    id="rec-max-storage-mb"
                    type="number"
                    min="10"
                    max="102400"
                    step="1"
                    value={draftMaxMb}
                    onChange={(e) => setDraftMaxMb(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">Default: 2048 MB (2 GB)</p>
                </div>

                <div>
                  <label htmlFor="rec-retention-days" className="block text-[14px] font-semibold text-ink">
                    Auto-delete after (days)
                  </label>
                  <input
                    id="rec-retention-days"
                    type="number"
                    min="1"
                    max="365"
                    step="1"
                    value={draftRetentionDays}
                    onChange={(e) => setDraftRetentionDays(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">Default: 7 days</p>
                </div>

                <label className="flex min-h-11 items-center gap-2.5 rounded-[12px] border border-border bg-surface px-3 py-2 text-[14px] font-medium text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftAutoRecord}
                    onChange={(e) => setDraftAutoRecord(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>Auto-record 10 s on AI detection</span>
                </label>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="sx-btn-primary inline-flex min-h-11 items-center justify-center cursor-pointer"
                >
                  {savingSettings ? 'Saving...' : 'Save limits'}
                </button>
              </form>
            ) : (
              <p className="text-[14px] text-ink-muted">
                Read-only for role <strong>{user?.role || 'Unknown'}</strong>. Current limit: {storage?.maxStorageMb ?? 2048} MB · Auto-delete: {storage?.retentionDays ?? 7} day(s).
              </p>
            )}

            {settingsMsg && (
              <p
                role={settingsMsg.ok ? 'status' : 'alert'}
                className={`text-[14px] font-medium ${settingsMsg.ok ? 'text-accent' : 'text-error-ink'}`}
              >
                {settingsMsg.text}
              </p>
            )}
          </section>
        </>
      )}

      <aside className="sx-card-purple p-4 text-[14px] text-ink">
        <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <ShieldCheck className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
          Safety &amp; Privacy
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-relaxed">
          <li>Clips are stored only in <code>server/data/recordings/</code> on this laptop (ignored by Git).</li>
          <li>Only signed-in allowed roles can play or download clips; Viewers require Admin camera access.</li>
          <li>Recording or AI errors never affect driving controls or Emergency Stop.</li>
        </ul>
      </aside>

      <ClipPlayerModal clip={playingClip} onClose={handleClosePlayer} />
      <DeleteClipModal
        clip={deletingClip}
        busy={deleteBusy}
        onCancel={handleCancelDelete}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
