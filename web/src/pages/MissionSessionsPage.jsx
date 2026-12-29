import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Flag,
  Pause,
  Play,
  RefreshCw,
  Square,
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

const STATUS_STYLE = {
  active: {
    label: 'Active',
    className: 'sx-badge-live',
    icon: Play,
  },
  paused: {
    label: 'Paused',
    className: 'sx-badge-stale',
    icon: Pause,
  },
  ended: {
    label: 'Ended',
    className: 'sx-badge-lavender',
    icon: CheckCircle2,
  },
  interrupted: {
    label: 'Interrupted',
    className: 'border border-danger-solid bg-error-bg text-danger-ink-strong',
    icon: AlertTriangle,
  },
};

function formatLocalDateTime(isoOrMs) {
  if (isoOrMs == null) return 'Open';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 'Unknown';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function valOrUnavail(v, suffix = '') {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'Unavailable';
  return `${v}${suffix}`;
}

function StatusBadge({ status }) {
  const cfg = STATUS_STYLE[status] || {
    label: status || 'Unknown',
    className: 'sx-badge-offline',
    icon: Flag,
  };
  const BadgeIcon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${cfg.className}`}>
      <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

function ConfirmEndModal({ open, missionTitle, busy, onCancel, onConfirm }) {
  const confirmRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (open && !wasOpenRef.current) confirmRef.current?.focus();
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelRef.current?.();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="end-mission-title"
    >
      <div className="sx-card w-full max-w-md space-y-4 p-6 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h2 id="end-mission-title" className="font-display text-[22px] font-bold text-ink">
            End Mission Session
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close end mission dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>
        <p className="text-[15px] text-ink-muted">
          Ending <strong className="text-ink">{missionTitle}</strong> will stop the rover, set the operating mode to <strong className="text-ink">Standby</strong>, and finish the summary.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="sx-btn-secondary sx-btn-compact min-h-11 px-5 text-[14px]"
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-50"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Ending...' : 'End Mission & Standby'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function MissionSessionsPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const canOperate = user?.role === 'Admin' || user?.role === 'Operator';

  const [listData, setListData] = useState({ activeMission: null, entries: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

  const [draftTitle, setDraftTitle] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);

  const fetchList = useCallback(async () => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/missions', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to load missions (HTTP ${res.status}).`);
        return;
      }
      setListData({
        activeMission: data.activeMission || null,
        entries: Array.isArray(data.entries) ? data.entries : [],
      });
      setError(null);
      setLastUpdatedAt(Date.now());
    } catch {
      setError('Could not reach server for Mission Sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchDetail = useCallback(async (missionId) => {
    if (IS_DEMO_MODE || !missionId) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDetailError(data.error || `Failed to load mission summary (HTTP ${res.status}).`);
        return;
      }
      setDetail(data);
      setDetailError(null);
      setLastUpdatedAt(Date.now());
    } catch {
      setDetailError('Could not reach server for mission summary.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      return;
    }
    fetchList();
    const timer = setInterval(fetchList, 3000);
    return () => clearInterval(timer);
  }, [fetchList]);

  useEffect(() => {
    if (!selectedId || IS_DEMO_MODE) return;
    fetchDetail(selectedId);
    const timer = setInterval(() => fetchDetail(selectedId), 5000);
    return () => clearInterval(timer);
  }, [selectedId, fetchDetail]);

  const handleCloseConfirmEnd = useCallback(() => setConfirmEndOpen(false), []);

  async function handleStart(e) {
    e.preventDefault();
    if (!canOperate) return;
    setActionBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/missions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: draftTitle.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: data.error || `Could not start mission (HTTP ${res.status}).` });
        return;
      }
      setDraftTitle('');
      setNotice({ kind: 'ok', text: `Started mission "${data.title}".` });
      await fetchList();
    } catch {
      setNotice({ kind: 'error', text: 'Network error while starting mission.' });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleMissionAction(missionId, verb) {
    if (!canOperate) return;
    setActionBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}/${verb}`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ kind: 'error', text: data.error || `Could not ${verb} mission (HTTP ${res.status}).` });
        return;
      }
      if (verb === 'pause' || verb === 'end') {
        const stopTxt = data.roverStopConfirmed
          ? data.standbyConfirmed
            ? 'Rover stopped and set to Standby.'
            : 'Rover stopped (Standby not confirmed — check Emergency/link).'
          : 'Rover stop not confirmed (offline or busy).';
        setNotice({
          kind: data.roverStopConfirmed ? 'ok' : 'warn',
          text: `Mission ${verb === 'pause' ? 'paused' : 'ended'}. ${stopTxt}`,
        });
      } else {
        setNotice({
          kind: 'ok',
          text: 'Mission resumed. Rover stays stopped in Standby until you drive.',
        });
      }
      setConfirmEndOpen(false);
      await fetchList();
      if (selectedId === missionId) await fetchDetail(missionId);
    } catch {
      setNotice({ kind: 'error', text: `Network error while trying to ${verb} mission.` });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleExportCsv(missionId) {
    try {
      const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}/export.csv`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ kind: 'error', text: d.error || `CSV export failed (HTTP ${res.status}).` });
        return;
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${missionId}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setNotice({ kind: 'error', text: 'Failed to export mission CSV.' });
    }
  }

  const lastUpdatedText = lastUpdatedAt ? formatLocalDateTime(lastUpdatedAt) : 'Unknown';

  if (IS_DEMO_MODE) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-start gap-3 border-b border-border pb-4">
          <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-[15px] text-ink-muted">
              Record operating sessions with events, safety stops, detections, and 5 s rover readings.
            </p>
          </div>
        </header>
        <UnavailableBox
          title="Not available in demo"
          description="Not available in demo. Mission Sessions require the local server database and live rover control."
        />
      </div>
    );
  }

  const active = listData.activeMission;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-[15px] text-ink-muted">
              One mission at a time. Pause and End stop the rover and set Standby; Resume never moves it by itself. Display shows local time; CSV exports keep UTC. Last updated: {lastUpdatedText}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            fetchList();
            if (selectedId) fetchDetail(selectedId);
          }}
          className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {error && <ErrorBox compact title="Mission error" description={error} />}

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-[14px] font-medium ${
            notice.kind === 'error'
              ? 'border-danger-solid bg-error-bg text-error-ink'
              : notice.kind === 'warn'
                ? 'border-stale-border bg-stale-bg text-stale-ink'
                : 'border-accent bg-soft-purple text-ink'
          }`}
        >
          {notice.text}
        </div>
      )}

      {selectedId ? (
        <section aria-label="Mission summary" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetail(null);
              }}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to History
            </button>
            <button
              type="button"
              onClick={() => handleExportCsv(selectedId)}
              className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV (UTC)
            </button>
          </div>

          {detailError && <ErrorBox compact title="Summary error" description={detailError} />}

          {detailLoading && !detail ? (
            <LoadingBox title="Loading mission summary" description="Reading events and 5 s rover readings." />
          ) : detail ? (
            <>
              <div className="sx-card-purple p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[22px] font-bold text-ink">{detail.mission.title}</h2>
                  <StatusBadge status={detail.mission.status} />
                  {detail.mission.simulated && (
                    <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                      Simulated
                    </span>
                  )}
                </div>
                <dl className="grid grid-cols-1 gap-3 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <dt className="sx-section-label">Operator</dt>
                    <dd className="mt-1 font-semibold text-ink">
                      {detail.mission.operatorUsername} ({detail.mission.operatorRole})
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <dt className="sx-section-label">Start / End</dt>
                    <dd className="mt-1 text-[13px] text-ink tabular-nums">
                      {formatLocalDateTime(detail.mission.startedAtUtc)}
                      <br />
                      {formatLocalDateTime(detail.mission.endedAtUtc)}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <dt className="sx-section-label">Duration (Active)</dt>
                    <dd className="mt-1 font-semibold text-ink tabular-nums">
                      {formatDuration(detail.mission.durationMs)} ({formatDuration(detail.mission.activeDurationMs)})
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <dt className="sx-section-label">Stop Confirmed</dt>
                    <dd className="mt-1 font-semibold text-ink">
                      {detail.mission.roverStopConfirmed === true
                        ? 'Yes'
                        : detail.mission.roverStopConfirmed === false
                          ? 'No (Unconfirmed)'
                          : 'Unknown'}
                    </dd>
                  </div>
                </dl>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    ['Move Starts', detail.mission.counts?.moveStarts ?? 0],
                    ['Move Stops', detail.mission.counts?.moveStops ?? 0],
                    ['Emergency Stops', detail.mission.counts?.estops ?? 0],
                    ['Alerts', detail.mission.counts?.alerts ?? 0],
                    ['AI Detections', detail.mission.counts?.detections ?? 0],
                    ['5 s Readings', detail.mission.counts?.readings ?? 0],
                  ].map(([lbl, cnt]) => (
                    <div key={lbl} className="rounded-xl border border-border bg-surface p-3 text-center">
                      <p className="sx-section-label">{lbl}</p>
                      <p className="font-display mt-1 text-[22px] font-bold text-ink tabular-nums">{cnt}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[12px] text-ink-muted tabular-nums">
                  Last updated: {lastUpdatedText}
                </p>
              </div>

              <div className="sx-card p-6 space-y-4">
                <h3 className="font-display text-[22px] font-bold text-ink">
                  Event Timeline ({detail.events.length})
                </h3>
                {detail.events.length === 0 ? (
                  <EmptyBox compact title="No events recorded" description="No mission events were recorded." />
                ) : (
                  <>
                    <div className="space-y-2.5 md:hidden" aria-label="Mission event cards">
                      {detail.events.map((ev) => (
                        <article key={ev.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-ink">{ev.eventType}</span>
                            {ev.simulated ? (
                              <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">Simulated</span>
                            ) : (
                              <span className="sx-badge-live px-2 py-0.5 text-[11px] font-semibold">Live</span>
                            )}
                          </div>
                          <p className="text-ink break-words">{ev.summary}</p>
                          <p className="text-[12px] text-ink-muted tabular-nums">
                            {formatLocalDateTime(ev.timestampUtc)} · {ev.actor || 'Unknown'}
                          </p>
                        </article>
                      ))}
                    </div>
                    <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                      <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                        <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                          <tr>
                            <th className="border-b border-border px-3 py-2.5">Time</th>
                            <th className="border-b border-border px-3 py-2.5">Type</th>
                            <th className="border-b border-border px-3 py-2.5">Actor</th>
                            <th className="border-b border-border px-3 py-2.5">Summary</th>
                            <th className="border-b border-border px-3 py-2.5">Source</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {detail.events.map((ev) => (
                            <tr key={ev.id}>
                              <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted tabular-nums">
                                {formatLocalDateTime(ev.timestampUtc)}
                              </td>
                              <td className="px-3 py-2.5 font-semibold text-ink">
                                {ev.eventType}
                              </td>
                              <td className="px-3 py-2.5 text-ink-muted">
                                {ev.actor || 'Unknown'}
                              </td>
                              <td className="px-3 py-2.5 text-ink">{ev.summary}</td>
                              <td className="px-3 py-2.5">
                                {ev.simulated ? (
                                  <span className="sx-badge-lavender px-2 py-0.5 text-[12px] font-semibold">
                                    Simulated
                                  </span>
                                ) : (
                                  <span className="sx-badge-live px-2 py-0.5 text-[12px] font-semibold">Live</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              <div className="sx-card p-6 space-y-4">
                <h3 className="font-display text-[22px] font-bold text-ink">
                  Rover Readings Every 5 s ({detail.readings.length})
                </h3>
                {detail.readings.length === 0 ? (
                  <EmptyBox compact title="No readings recorded" description="No 5-second rover snapshots recorded for this mission." />
                ) : (
                  <>
                    <div className="space-y-2.5 md:hidden" aria-label="Mission reading cards">
                      {detail.readings.map((r) => (
                        <article key={r.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[12px] tabular-nums space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-ink">{formatLocalDateTime(r.timestampUtc)}</span>
                            <div className="flex items-center gap-1.5">
                              <span className="capitalize text-ink-muted">{r.mode || 'Unknown'}</span>
                              {r.simulated ? (
                                <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">Simulated</span>
                              ) : (
                                <span className="sx-badge-live px-2 py-0.5 text-[11px] font-semibold">Live</span>
                              )}
                            </div>
                          </div>
                          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                            <div><dt className="text-ink-muted">E-Stop</dt><dd className="font-semibold text-ink">{r.estopLatched === true ? 'Latched' : r.estopLatched === false ? 'Clear' : 'Unknown'}</dd></div>
                            <div><dt className="text-ink-muted">Battery</dt><dd className="font-semibold text-ink">{valOrUnavail(r.batteryVoltageV, ' V')} · {valOrUnavail(r.batterySocPct, '%')}</dd></div>
                            <div><dt className="text-ink-muted">Current</dt><dd className="font-semibold text-ink">{valOrUnavail(r.batteryCurrentA, ' A')}</dd></div>
                            <div><dt className="text-ink-muted">L/R Out</dt><dd className="font-semibold text-ink">{valOrUnavail(r.motorLeftDutyPct, '%')} / {valOrUnavail(r.motorRightDutyPct, '%')}</dd></div>
                            <div><dt className="text-ink-muted">L/R RPM</dt><dd className="font-semibold text-ink">{valOrUnavail(r.motorLeftRpm)} / {valOrUnavail(r.motorRightRpm)}</dd></div>
                            <div><dt className="text-ink-muted">Ultrasonic</dt><dd className="font-semibold text-ink">{valOrUnavail(r.ultrasonicCm, ' cm')}</dd></div>
                            <div><dt className="text-ink-muted">Temp</dt><dd className="font-semibold text-ink">{valOrUnavail(r.temperatureC, ' °C')}</dd></div>
                            <div><dt className="text-ink-muted">Signal</dt><dd className="font-semibold text-ink">{valOrUnavail(r.rssiDbm, ' dBm')}</dd></div>
                          </dl>
                        </article>
                      ))}
                    </div>
                    <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                      <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
                        <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                          <tr>
                            <th className="border-b border-border px-2.5 py-2.5">Time</th>
                            <th className="border-b border-border px-2.5 py-2.5">Mode</th>
                            <th className="border-b border-border px-2.5 py-2.5">E-Stop</th>
                            <th className="border-b border-border px-2.5 py-2.5">Battery</th>
                            <th className="border-b border-border px-2.5 py-2.5">Current</th>
                            <th className="border-b border-border px-2.5 py-2.5">L/R Out %</th>
                            <th className="border-b border-border px-2.5 py-2.5">L/R RPM</th>
                            <th className="border-b border-border px-2.5 py-2.5">Ultrasonic</th>
                            <th className="border-b border-border px-2.5 py-2.5">Temp</th>
                            <th className="border-b border-border px-2.5 py-2.5">Signal</th>
                            <th className="border-b border-border px-2.5 py-2.5">Data</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border tabular-nums">
                          {detail.readings.map((r) => (
                            <tr key={r.id}>
                              <td className="whitespace-nowrap px-2.5 py-2.5 text-ink-muted">{formatLocalDateTime(r.timestampUtc)}</td>
                              <td className="px-2.5 py-2.5 text-ink capitalize">{r.mode || 'Unknown'}</td>
                              <td className="px-2.5 py-2.5 text-ink">
                                {r.estopLatched === true ? 'Latched' : r.estopLatched === false ? 'Clear' : 'Unknown'}
                              </td>
                              <td className="px-2.5 py-2.5 text-ink">
                                {valOrUnavail(r.batteryVoltageV, ' V')} · {valOrUnavail(r.batterySocPct, '%')}
                              </td>
                              <td className="px-2.5 py-2.5 text-ink">{valOrUnavail(r.batteryCurrentA, ' A')}</td>
                              <td className="px-2.5 py-2.5 text-ink">
                                {valOrUnavail(r.motorLeftDutyPct, '%')} / {valOrUnavail(r.motorRightDutyPct, '%')}
                              </td>
                              <td className="px-2.5 py-2.5 text-ink">
                                {valOrUnavail(r.motorLeftRpm)} / {valOrUnavail(r.motorRightRpm)}
                              </td>
                              <td className="px-2.5 py-2.5 text-ink">{valOrUnavail(r.ultrasonicCm, ' cm')}</td>
                              <td className="px-2.5 py-2.5 text-ink">{valOrUnavail(r.temperatureC, ' °C')}</td>
                              <td className="px-2.5 py-2.5 text-ink">{valOrUnavail(r.rssiDbm, ' dBm')}</td>
                              <td className="px-2.5 py-2.5">
                                {r.simulated ? (
                                  <span className="sx-badge-lavender px-2 py-0.5 text-[12px] font-semibold">
                                    Simulated
                                  </span>
                                ) : (
                                  <span className="sx-badge-live px-2 py-0.5 text-[12px] font-semibold">Live</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : null}
        </section>
      ) : (
        <>
          <section
            aria-label="Mission controls"
            className="sx-card-purple p-6 space-y-4"
          >
            {active ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-[22px] font-bold text-ink">{active.title}</h2>
                    <StatusBadge status={active.status} />
                    {active.simulated && (
                      <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                        Simulated
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(active.missionId)}
                      className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[14px]"
                    >
                      View Summary
                    </button>
                    {canOperate && active.status === 'active' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleMissionAction(active.missionId, 'pause')}
                        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-stale-border bg-stale-bg px-5 py-2 text-[14px] font-semibold text-stale-ink cursor-pointer disabled:opacity-50"
                      >
                        <Pause className="h-4 w-4" aria-hidden="true" />
                        Pause
                      </button>
                    )}
                    {canOperate && active.status === 'paused' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleMissionAction(active.missionId, 'resume')}
                        className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        Resume
                      </button>
                    )}
                    {canOperate && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => setConfirmEndOpen(true)}
                        className="inline-flex min-h-11 items-center gap-2 rounded-full bg-danger-solid px-5 py-2 text-[14px] font-semibold text-on-solid hover:bg-danger-solid-hover cursor-pointer disabled:opacity-50"
                      >
                        <Square className="h-4 w-4" aria-hidden="true" />
                        End Mission
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[14px] text-ink-muted tabular-nums">
                  Operator: <strong className="text-ink">{active.operatorUsername} ({active.operatorRole})</strong> · Started: {formatLocalDateTime(active.startedAtUtc)} · Duration: {formatDuration(active.durationMs)} · Readings: {active.counts?.readings ?? 0}
                </p>
                {!canOperate && (
                  <p className="text-[13px] text-ink-muted">
                    Read-only view for role <strong className="text-ink">{user?.role || 'Unknown'}</strong>.
                  </p>
                )}
              </div>
            ) : canOperate ? (
              <form onSubmit={handleStart} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label htmlFor="mission-title" className="sx-section-label block">
                    Mission Title (optional)
                  </label>
                  <input
                    id="mission-title"
                    type="text"
                    maxLength={80}
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="e.g., Hallway test run"
                    className="border border-border-strong bg-surface w-full px-4 py-2.5 text-[15px] text-ink"
                  />
                </div>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="sx-btn-primary min-h-11 gap-2"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {actionBusy ? 'Starting...' : 'Start Mission'}
                </button>
              </form>
            ) : (
              <p className="text-[15px] text-ink-muted">
                No mission is currently running. Read-only view for role <strong className="text-ink">{user?.role || 'Unknown'}</strong> — only Operator or Admin can start, pause, resume, or end a mission.
              </p>
            )}
          </section>

          <section aria-label="Mission history" className="sx-card p-6 space-y-4">
            <h2 className="font-display text-[22px] font-bold text-ink">
              Mission History ({listData.entries.length})
            </h2>

            {loading && listData.entries.length === 0 ? (
              <LoadingBox compact title="Loading missions" description="Reading mission sessions from server." />
            ) : listData.entries.length === 0 ? (
              <EmptyBox
                compact
                title="No missions recorded"
                description="Start a mission session above to record events, safety stops, detections, and 5 s rover readings."
              />
            ) : (
              <>
                <div className="space-y-3 md:hidden" aria-label="Mission session cards">
                  {listData.entries.map((m) => (
                    <article key={m.missionId} className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-2 text-[13px]">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                          <span className="break-words">{m.title}</span>
                          {m.simulated && (
                            <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">Simulated</span>
                          )}
                        </div>
                        <StatusBadge status={m.status} />
                      </div>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        {m.operatorUsername} ({m.operatorRole}) · {formatLocalDateTime(m.startedAtUtc)} · {formatDuration(m.durationMs)}
                      </p>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        Moves: {m.counts?.moveStarts ?? 0} · E-Stop: {m.counts?.estops ?? 0} · Alerts: {m.counts?.alerts ?? 0} · Detections: {m.counts?.detections ?? 0} · Readings: {m.counts?.readings ?? 0}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSelectedId(m.missionId)}
                          className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
                        >
                          Summary
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportCsv(m.missionId)}
                          className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-4 text-[13px]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          CSV
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                  <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                    <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      <tr>
                        <th className="border-b border-border px-3 py-2.5">Mission</th>
                        <th className="border-b border-border px-3 py-2.5">Status</th>
                        <th className="border-b border-border px-3 py-2.5">Operator</th>
                        <th className="border-b border-border px-3 py-2.5">Start</th>
                        <th className="border-b border-border px-3 py-2.5">Duration</th>
                        <th className="border-b border-border px-3 py-2.5">Counts</th>
                        <th className="border-b border-border px-3 py-2.5">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {listData.entries.map((m) => (
                        <tr key={m.missionId} className="hover:bg-surface-subtle">
                          <td className="px-3 py-2.5 font-semibold text-ink">
                            <div className="flex flex-wrap items-center gap-2">
                              <span>{m.title}</span>
                              {m.simulated && (
                                <span className="sx-badge-lavender px-2 py-0.5 text-[12px] font-semibold">
                                  Simulated
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={m.status} />
                          </td>
                          <td className="px-3 py-2.5 text-ink-muted">
                            {m.operatorUsername} ({m.operatorRole})
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted tabular-nums">
                            {formatLocalDateTime(m.startedAtUtc)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-ink tabular-nums">
                            {formatDuration(m.durationMs)}
                          </td>
                          <td className="px-3 py-2.5 text-ink-muted tabular-nums">
                            M:{m.counts?.moveStarts ?? 0} E:{m.counts?.estops ?? 0} A:{m.counts?.alerts ?? 0} D:{m.counts?.detections ?? 0} R:{m.counts?.readings ?? 0}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedId(m.missionId)}
                                className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
                              >
                                Summary
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportCsv(m.missionId)}
                                className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-4 text-[13px]"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                CSV
                              </button>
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
        </>
      )}

      <ConfirmEndModal
        open={confirmEndOpen}
        missionTitle={active?.title || 'this mission'}
        busy={actionBusy}
        onCancel={handleCloseConfirmEnd}
        onConfirm={() => active && handleMissionAction(active.missionId, 'end')}
      />
    </div>
  );
}
