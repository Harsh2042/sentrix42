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

function SimBadge() {
  const { isSimulated } = useRoverConnection();
  if (!isSimulated) return null;
  return (
    <span className="sx-badge-lavender inline-flex items-center px-2.5 py-0.5 text-[12px] font-semibold">
      Simulated
    </span>
  );
}

const LEVEL_BADGE = {
  fatal: 'rounded-full border border-danger-border-strong bg-danger-solid text-on-solid',
  critical: 'rounded-full border border-error-border bg-error-bg text-error-ink',
  warning: 'sx-badge-stale',
  info: 'sx-badge-lavender',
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
    if (!conn.isSimulated || !isAdmin) {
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
  }, [conn.isSimulated, isAdmin]);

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
        className={`rounded-[16px] p-4 space-y-2 ${
          pinned
            ? 'border-2 border-danger-solid bg-danger-bg-soft text-ink'
            : al.status === 'resolved'
              ? 'border border-border bg-canvas text-ink-muted'
              : al.status === 'acknowledged'
                ? 'border border-badge-stale-border bg-badge-stale-bg/60 text-ink'
                : 'sx-card text-ink'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex px-2.5 py-0.5 text-[12px] font-semibold uppercase ${
                  LEVEL_BADGE[al.level] || LEVEL_BADGE.info
                }`}
              >
                {al.level}
              </span>
              <span className="sx-badge-blush inline-flex px-2.5 py-0.5 text-[12px] font-semibold uppercase">
                {al.category}
              </span>
              <span className="inline-flex rounded-full border border-border bg-surface px-2.5 py-0.5 text-[12px] font-semibold uppercase text-ink">
                {al.status === 'acknowledged' ? 'Acknowledged (Not Fixed)' : al.status}
              </span>
              <h3 className="text-[15px] font-bold text-ink">{al.title}</h3>
            </div>
            <p className="text-[14px] text-ink">{al.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {al.status === 'active' && canManage && (
              <button
                type="button"
                disabled={busyId === al.id}
                onClick={() => handleAck(al.id)}
                className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Acknowledge
              </button>
            )}
            {al.status !== 'resolved' && canManage && (
              <button
                type="button"
                disabled={busyId === al.id}
                onClick={() => handleResolve(al.id)}
                className="sx-btn-primary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Resolve
              </button>
            )}
          </div>
        </div>

        <dl className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2 text-[12px] text-ink-muted">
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <p className="sx-section-label">Records</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-[15px] text-ink-muted">
              Acknowledging does not mean fixed. Critical safety alerts cannot be hidden.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={soundEnabled}
            onClick={() => setSoundEnabled((s) => !s)}
            className={`${soundEnabled ? 'sx-btn-primary' : 'sx-btn-secondary'} sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer`}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            Sound: {soundEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            aria-pressed={browserNoticeEnabled}
            onClick={handleToggleBrowserNotice}
            className={`${browserNoticeEnabled ? 'sx-btn-primary' : 'sx-btn-secondary'} sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer`}
          >
            {browserNoticeEnabled ? <BellRing className="h-4 w-4" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />}
            Browser Notice: {browserNoticeEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={fetchAlerts}
            className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {noticeStatus && (
        <p role="status" className="text-[12px] font-medium text-ink-muted">
          {noticeStatus}
        </p>
      )}

      {actionErr && <ErrorBox compact title="Action rejected" description={actionErr} />}

      {conn.isSimulated && isAdmin && simStatus?.simulated === true && (
        <section className="sx-card-pink flex flex-wrap items-center gap-2 p-4 text-[12px]">
          <span className="sx-section-label flex items-center gap-1">
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            Test Alert Triggers:
          </span>
          <button
            type="button"
            onClick={() => toggleSimFault('cameraLost', !simStatus.faults?.cameraLost)}
            className="sx-btn-strong sx-btn-compact min-h-11 cursor-pointer"
          >
            Camera Lost: {simStatus.faults?.cameraLost ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => toggleSimFault('aiFailed', !simStatus.faults?.aiFailed)}
            className="sx-btn-strong sx-btn-compact min-h-11 cursor-pointer"
          >
            AI Failure: {simStatus.faults?.aiFailed ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => toggleSimFault('brokenSensor', !simStatus.faults?.brokenSensor)}
            className="sx-btn-strong sx-btn-compact min-h-11 cursor-pointer"
          >
            Sensor Fault: {simStatus.faults?.brokenSensor ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => toggleSimFault('motorFault', simStatus.motorFault === 'none' ? 'driver_fault' : 'none')}
            className="sx-btn-strong sx-btn-compact min-h-11 cursor-pointer"
          >
            Motor Fault: {simStatus.motorFault === 'none' ? 'OFF' : simStatus.motorFault}
          </button>
        </section>
      )}

      {pinnedSafetyAlerts.length > 0 && (
        <section
          aria-label="Critical safety alerts (cannot be hidden)"
          className="space-y-2 rounded-[16px] border-2 border-danger-solid bg-danger-bg-pinned p-4"
        >
          <h2 className="flex items-center gap-2 text-[15px] font-bold uppercase tracking-wide text-danger-ink-deep">
            <AlertOctagon className="h-5 w-5" aria-hidden="true" />
            Pinned Critical Safety Alerts ({pinnedSafetyAlerts.length}) — Cannot Be Hidden
          </h2>
          <div className="space-y-2">
            {pinnedSafetyAlerts.map((al) => renderAlertRow(al, true))}
          </div>
        </section>
      )}

      <section aria-label="Alert filters" className="sx-card grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <label htmlFor="al-level" className="sx-section-label block">
            Level
          </label>
          <select
            id="al-level"
            value={filterLevel}
            onChange={(e) => setFilterLevel(e.target.value)}
            className="min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
          >
            <option value="all">All levels</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="al-cat" className="sx-section-label block">
            Category
          </label>
          <select
            id="al-cat"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
          >
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="al-time" className="sx-section-label block">
            Time Range
          </label>
          <select
            id="al-time"
            value={filterTime}
            onChange={(e) => setFilterTime(e.target.value)}
            className="min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
          >
            {TIME_WINDOWS.map((w) => (
              <option key={w.id} value={w.id}>{w.label}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="al-status" className="sx-section-label block">
            Status
          </label>
          <select
            id="al-status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="min-h-11 w-full rounded-[12px] border border-border-strong bg-surface px-3 py-2 text-[15px] text-ink"
          >
            <option value="all">All (including history)</option>
            <option value="unresolved">Unresolved (Active + Ack)</option>
            <option value="active">Active</option>
            <option value="acknowledged">Acknowledged (Not Fixed)</option>
            <option value="resolved">Resolved (History)</option>
          </select>
        </div>
      </section>

      <section aria-label="Alert history" className="space-y-4">
        <h2 className="text-[22px] font-bold text-ink">
          Alerts &amp; History ({filteredAlerts.length} shown of {alerts.length})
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
