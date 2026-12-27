import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  FlaskConical,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { EmptyBox, ErrorBox, LoadingBox } from '../components/StateBox';

const CATEGORIES = [
  'safety',
  'battery',
  'motor',
  'sensor',
  'camera',
  'ai',
  'network',
  'system',
];

const LEVELS = ['info', 'warning', 'critical', 'fatal'];

const TIME_WINDOWS = [
  { id: 'all', label: 'All time', ms: null },
  { id: '5m', label: 'Last 5 min', ms: 5 * 60 * 1000 },
  { id: '1h', label: 'Last 1 hour', ms: 60 * 60 * 1000 },
  { id: '24h', label: 'Last 24 hours', ms: 24 * 60 * 60 * 1000 },
];

function playBeep(level) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = level === 'fatal' || level === 'critical' ? 'sawtooth' : 'sine';
    osc.frequency.value = level === 'fatal' || level === 'critical' ? 880 : 520;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close?.();
    }, 180);
  } catch {
    // ignore browser audio restriction
  }
}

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

const LEVEL_BADGE = {
  fatal: 'border-danger-border-strong bg-danger-solid-hover text-on-solid',
  critical: 'border-error-border bg-error-bg text-error-ink',
  warning: 'border-stale-border bg-stale-bg text-stale-ink',
  info: 'border-border-strong bg-canvas text-ink',
};

export function AlertsPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const conn = useRoverConnection();
  const canManage = user?.role === 'Admin' || user?.role === 'Operator';
  const isAdmin = user?.role === 'Admin';

  const [alerts, setAlerts] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [actionErr, setActionErr] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [filterLevel, setFilterLevel] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterTime, setFilterTime] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [browserNoticeEnabled, setBrowserNoticeEnabled] = useState(false);
  const [noticeStatus, setNoticeStatus] = useState(null);
  const [simStatus, setSimStatus] = useState(null);

  const seenActiveIdsRef = useRef(new Set());
  const firstLoadRef = useRef(true);

  const fetchAlerts = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts', { credentials: 'same-origin' });
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (!res.ok) {
        setLoadState('error');
        return;
      }
      const data = await res.json();
      const entries = data.entries || [];
      setAlerts(entries);
      setLoadState('ready');

      // Trigger optional sound / browser notification only for newly raised active alerts.
      if (!firstLoadRef.current) {
        for (const al of entries) {
          if (al.status === 'active' && !seenActiveIdsRef.current.has(al.id)) {
            if (soundEnabled) playBeep(al.level);
            if (
              browserNoticeEnabled &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              new Notification(`Sentrix 2 — ${al.title} (${al.level.toUpperCase()})`, {
                body: al.description,
              });
            }
          }
        }
      }
      firstLoadRef.current = false;
      seenActiveIdsRef.current = new Set(entries.filter((a) => a.status === 'active').map((a) => a.id));
    } catch {
      setLoadState('error');
    }
  }, [browserNoticeEnabled, refreshSession, soundEnabled]);

  useEffect(() => {
    fetchAlerts();
    const id = setInterval(fetchAlerts, 2000);
    return () => clearInterval(id);
  }, [fetchAlerts, conn.alerts.length]);

  const fetchSimStatus = useCallback(async () => {
    if (!IS_SIMULATED || !isAdmin) {
      setSimStatus(null);
      return;
    }
    try {
      const res = await fetch('/api/sim/status', { credentials: 'same-origin' });
      if (res.ok) {
        const d = await res.json();
        setSimStatus(d?.simulated ? d : null);
      }
    } catch {
      // ignore
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchSimStatus();
  }, [fetchSimStatus]);

  async function toggleSimFault(key, value) {
    if (!isAdmin) return;
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      if (res.ok) {
        setSimStatus(await res.json());
        setTimeout(fetchAlerts, 300);
      }
    } catch {
      // ignore
    }
  }

  async function handleToggleBrowserNotice() {
    if (browserNoticeEnabled) {
      setBrowserNoticeEnabled(false);
      setNoticeStatus('Browser notices turned off.');
      return;
    }
    if (typeof Notification === 'undefined') {
      setNoticeStatus('Browser notifications are not supported in this browser.');
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (perm === 'granted') {
      setBrowserNoticeEnabled(true);
      setNoticeStatus('Browser notices enabled.');
    } else {
      setBrowserNoticeEnabled(false);
      setNoticeStatus(`Permission ${perm}. Browser notices remain off.`);
    }
  }

  async function handleAck(id) {
    setActionErr(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/alerts/${id}/ack`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionErr(data.error || `HTTP ${res.status}`);
      } else {
        await Promise.all([fetchAlerts(), conn.refreshUnreadAlerts()]);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolve(id) {
    setActionErr(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/alerts/${id}/resolve`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionErr(data.error || `HTTP ${res.status}`);
      } else {
        await Promise.all([fetchAlerts(), conn.refreshUnreadAlerts()]);
      }
    } finally {
      setBusyId(null);
    }
  }

  // Critical safety alerts CANNOT be hidden by filters.
  const pinnedSafetyAlerts = useMemo(
    () =>
      alerts.filter(
        (a) =>
          a.category === 'safety' &&
          (a.level === 'critical' || a.level === 'fatal') &&
          a.status !== 'resolved'
      ),
    [alerts]
  );

  const filteredAlerts = useMemo(() => {
    const win = TIME_WINDOWS.find((w) => w.id === filterTime);
    const cutoff = win?.ms ? Date.now() - win.ms : null;

    return alerts.filter((a) => {
      if (filterLevel !== 'all' && a.level !== filterLevel) return false;
      if (filterCategory !== 'all' && a.category !== filterCategory) return false;
      if (cutoff && (a.raisedAt ?? 0) < cutoff) return false;
      if (filterStatus === 'unresolved' && a.status === 'resolved') return false;
      if (
        filterStatus !== 'all' &&
        filterStatus !== 'unresolved' &&
        a.status !== filterStatus
      ) {
        return false;
      }
      return true;
    });
  }, [alerts, filterCategory, filterLevel, filterStatus, filterTime]);

  function renderAlertRow(al, pinned = false) {
    return (
      <article
        key={`${pinned ? 'pin-' : ''}${al.id}`}
        className={`rounded-lg border p-4 space-y-2 ${
          pinned
            ? 'border-2 border-danger-solid-active bg-danger-bg-soft text-ink'
            : al.status === 'resolved'
              ? 'border-border bg-surface-subtle text-ink-muted'
              : al.status === 'acknowledged'
                ? 'border-stale-border bg-stale-bg/40 text-ink'
                : 'border-border bg-surface text-ink'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-extrabold uppercase ${
                  LEVEL_BADGE[al.level] || LEVEL_BADGE.info
                }`}
              >
                {al.level}
              </span>
              <span className="inline-flex rounded border border-border-strong bg-surface px-1.5 py-0.5 text-[11px] font-bold uppercase text-ink">
                {al.category}
              </span>
              <span className="inline-flex rounded border border-border-strong bg-surface px-1.5 py-0.5 text-[11px] font-mono font-bold uppercase text-ink">
                {al.status === 'acknowledged' ? 'Acknowledged (Not Fixed)' : al.status}
              </span>
              <h3 className="text-sm font-bold text-ink">{al.title}</h3>
            </div>
            <p className="text-sm text-ink">{al.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {al.status === 'active' && canManage && (
              <button
                type="button"
                disabled={busyId === al.id}
                onClick={() => handleAck(al.id)}
                className="inline-flex min-h-8 items-center gap-1 rounded border border-stale-border bg-stale-bg px-2.5 py-1 text-xs font-bold text-stale-ink hover:bg-warning-bg-hover cursor-pointer disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Acknowledge
              </button>
            )}
            {al.status !== 'resolved' && canManage && (
              <button
                type="button"
                disabled={busyId === al.id}
                onClick={() => handleResolve(al.id)}
                className="inline-flex min-h-8 items-center gap-1 rounded border border-accent bg-loading-bg px-2.5 py-1 text-xs font-bold text-loading-ink hover:bg-info-bg-hover cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Resolve
              </button>
            )}
          </div>
        </div>

        <dl className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
          <div><dt className="inline font-semibold">ID:</dt> <dd className="inline">{al.id}</dd></div>
          <div><dt className="inline font-semibold">Source:</dt> <dd className="inline">{al.source}</dd></div>
          <div><dt className="inline font-semibold">Time:</dt> <dd className="inline">{formatTime(al.raisedAt)}</dd></div>
          {al.acknowledgedBy && (
            <div><dt className="inline font-semibold">Ack by:</dt> <dd className="inline">{al.acknowledgedBy}</dd></div>
          )}
          {al.resolvedBy && (
            <div><dt className="inline font-semibold">Resolved by:</dt> <dd className="inline">{al.resolvedBy}</dd></div>
          )}
        </dl>
      </article>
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
              Acknowledging does not mean fixed. Critical safety alerts cannot be hidden by filters.
            </p>
          </div>
        </div>

        {/* Optional Sound & Browser Notice */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={soundEnabled}
            onClick={() => setSoundEnabled((s) => !s)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-bold cursor-pointer ${
              soundEnabled
                ? 'border-accent bg-loading-bg text-loading-ink'
                : 'border-border-strong bg-surface text-ink'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            Sound: {soundEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            aria-pressed={browserNoticeEnabled}
            onClick={handleToggleBrowserNotice}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-bold cursor-pointer ${
              browserNoticeEnabled
                ? 'border-accent bg-loading-bg text-loading-ink'
                : 'border-border-strong bg-surface text-ink'
            }`}
          >
            {browserNoticeEnabled ? <BellRing className="h-4 w-4" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />}
            Browser Notice: {browserNoticeEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={fetchAlerts}
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {noticeStatus && (
        <p role="status" className="text-xs font-medium text-ink-muted">
          {noticeStatus}
        </p>
      )}

      {actionErr && <ErrorBox compact title="Action rejected" description={actionErr} />}

      {/* Simulated fault triggers covering camera lost, AI failure, sensor, motor */}
      {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
        <section className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-3 text-xs">
          <span className="flex items-center gap-1 font-bold text-stale-ink">
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            Test Alert Triggers:
          </span>
          <button
            type="button"
            onClick={() => toggleSimFault('cameraLost', !simStatus.faults?.cameraLost)}
            className="rounded border border-stale-border bg-stale-bg px-2 py-1 font-bold text-stale-ink cursor-pointer"
          >
            Camera Lost: {simStatus.faults?.cameraLost ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => toggleSimFault('aiFailed', !simStatus.faults?.aiFailed)}
            className="rounded border border-error-border bg-error-bg px-2 py-1 font-bold text-error-ink cursor-pointer"
          >
            AI Failure: {simStatus.faults?.aiFailed ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => toggleSimFault('brokenSensor', !simStatus.faults?.brokenSensor)}
            className="rounded border border-error-border bg-error-bg px-2 py-1 font-bold text-error-ink cursor-pointer"
          >
            Sensor Fault: {simStatus.faults?.brokenSensor ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => toggleSimFault('motorFault', simStatus.motorFault === 'none' ? 'driver_fault' : 'none')}
            className="rounded border border-error-border bg-error-bg px-2 py-1 font-bold text-error-ink cursor-pointer"
          >
            Motor Fault: {simStatus.motorFault === 'none' ? 'OFF' : simStatus.motorFault}
          </button>
        </section>
      )}

      {/* Pinned Critical Safety Alerts (CANNOT BE HIDDEN) */}
      {pinnedSafetyAlerts.length > 0 && (
        <section
          aria-label="Critical safety alerts (cannot be hidden)"
          className="space-y-2 rounded-lg border-2 border-danger-solid-active bg-danger-bg-pinned p-4"
        >
          <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-danger-ink-deep">
            <AlertOctagon className="h-5 w-5" aria-hidden="true" />
            Pinned Critical Safety Alerts ({pinnedSafetyAlerts.length}) — Cannot Be Hidden
          </h2>
          <div className="space-y-2">
            {pinnedSafetyAlerts.map((al) => renderAlertRow(al, true))}
          </div>
        </section>
      )}

      {/* Filters */}
      <section aria-label="Alert filters" className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <label htmlFor="al-level" className="block text-xs font-semibold text-ink">
            Level
          </label>
          <select
            id="al-level"
            value={filterLevel}
            onChange={(e) => setFilterLevel(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
          >
            <option value="all">All levels</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="al-cat" className="block text-xs font-semibold text-ink">
            Category
          </label>
          <select
            id="al-cat"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
          >
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="al-time" className="block text-xs font-semibold text-ink">
            Time Range
          </label>
          <select
            id="al-time"
            value={filterTime}
            onChange={(e) => setFilterTime(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
          >
            {TIME_WINDOWS.map((w) => (
              <option key={w.id} value={w.id}>{w.label}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="al-status" className="block text-xs font-semibold text-ink">
            Status
          </label>
          <select
            id="al-status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm text-ink"
          >
            <option value="all">All (including history)</option>
            <option value="unresolved">Unresolved (Active + Ack)</option>
            <option value="active">Active</option>
            <option value="acknowledged">Acknowledged (Not Fixed)</option>
            <option value="resolved">Resolved (History)</option>
          </select>
        </div>
      </section>

      {/* Alert List & History */}
      <section aria-label="Alert history" className="space-y-3">
        <h2 className="text-lg font-semibold text-ink">
          Alerts & History ({filteredAlerts.length} shown of {alerts.length})
        </h2>

        {loadState === 'loading' && <LoadingBox compact title="Loading alerts" />}
        {loadState === 'error' && (
          <ErrorBox compact title="Could not load alerts" description="Server unreachable." />
        )}
        {loadState === 'ready' && filteredAlerts.length === 0 && (
          <EmptyBox
            compact
            title="No matching alerts"
            description="No alerts match the selected filters."
          />
        )}
        {loadState === 'ready' && filteredAlerts.length > 0 && (
          <div className="space-y-2">
            {filteredAlerts.map((al) => renderAlertRow(al, false))}
          </div>
        )}
      </section>
    </div>
  );
}
