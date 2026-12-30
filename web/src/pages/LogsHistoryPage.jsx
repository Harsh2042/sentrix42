import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Search, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRoverConnection } from '../context/RoverConnectionContext';
import { EmptyBox, ErrorBox, LoadingBox, UnavailableBox } from '../components/StateBox';

const SIMULATED_SOURCES = new Set([
  'rover',
  'esp32',
  'motors',
  'sensors',
  'battery',
  'camera',
  'ai',
  'network',
]);

const SIMULATED_PARTS = new Set([
  'esp32',
  'motors',
  'sensors',
  'battery',
  'camera',
  'ai',
  'network',
]);

function formatLocalDateTime(iso) {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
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

function SimBadge() {
  const { isSimulated } = useRoverConnection();
  if (!isSimulated) return null;
  return (
    <span className="sx-badge-lavender inline-flex items-center px-2.5 py-0.5 text-[12px] font-semibold">
      Simulated
    </span>
  );
}

function isSimulatedRow(row, isSimulated) {
  if (!isSimulated || !row) return false;
  return SIMULATED_SOURCES.has(row.source) || SIMULATED_PARTS.has(row.part);
}

const CATEGORIES = [
  'lifecycle',
  'connection',
  'mode',
  'command',
  'reply',
  'emergency',
  'operator',
  'sensor',
  'battery',
  'camera',
  'ai',
  'firmware',
];

const PARTS = [
  'server',
  'web_app',
  'esp32',
  'motors',
  'sensors',
  'battery',
  'camera',
  'ai',
  'network',
];

const LEVELS = ['info', 'warning', 'error', 'critical'];

const LEVEL_BADGE = {
  critical: 'bg-danger-solid text-on-solid',
  error: 'border border-danger-solid bg-error-bg text-danger-ink-strong',
  warning: 'sx-badge-stale',
  info: 'sx-badge-lavender',
};

export function LogsHistoryPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
  const { isSimulated } = useRoverConnection();
  const canReadLogs = user?.role === 'Admin' || user?.role === 'Operator';
  const isAdmin = user?.role === 'Admin';

  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadState, setLoadState] = useState(canReadLogs ? 'loading' : 'forbidden');
  const [loadErr, setLoadErr] = useState(null);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [category, setCategory] = useState('');
  const [part, setPart] = useState('');
  const [level, setLevel] = useState('');
  const [search, setSearch] = useState('');

  const [retentionDays, setRetentionDays] = useState(30);
  const [retentionInput, setRetentionInput] = useState('30');
  const [retentionMsg, setRetentionMsg] = useState(null);
  const [retentionErr, setRetentionErr] = useState(null);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    if (category) params.set('category', category);
    if (part) params.set('part', part);
    if (level) params.set('level', level);
    if (search.trim()) params.set('q', search.trim());
    return params.toString();
  }, [category, dateFrom, dateTo, level, part, search]);

  const fetchLogs = useCallback(async () => {
    if (!canReadLogs) {
      setLoadState('forbidden');
      return;
    }
    try {
      const qs = buildQueryString();
      const res = await fetch(`/api/logs${qs ? `?${qs}` : ''}`, {
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (res.status === 403) {
        setLoadState('forbidden');
        return;
      }
      if (!res.ok) {
        setLoadState('error');
        setLoadErr(`HTTP ${res.status}`);
        return;
      }
      const data = await res.json();
      setEntries(data.entries || []);
      setTotal(data.total ?? 0);
      setLoadState('ready');
      setLoadErr(null);
    } catch {
      setLoadState('error');
      setLoadErr('Server unreachable.');
    }
  }, [buildQueryString, canReadLogs, refreshSession]);

  const fetchRetention = useCallback(async () => {
    if (!canReadLogs) return;
    try {
      const res = await fetch('/api/settings/logs', { credentials: 'same-origin' });
      if (res.ok) {
        const d = await res.json();
        setRetentionDays(d.retentionDays);
        setRetentionInput(String(d.retentionDays));
      }
    } catch {
      // ignore
    }
  }, [canReadLogs]);

  useEffect(() => {
    fetchLogs();
    fetchRetention();
  }, [fetchLogs, fetchRetention]);

  async function handleSaveRetention(event) {
    event.preventDefault();
    setRetentionMsg(null);
    setRetentionErr(null);
    try {
      const res = await fetch('/api/settings/logs', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: Number(retentionInput) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRetentionErr(data.error || `HTTP ${res.status}`);
        return;
      }
      setRetentionDays(data.retentionDays);
      setRetentionMsg(`Saved: logs kept for ${data.retentionDays} days (${data.pruned ?? 0} expired row(s) pruned).`);
      fetchLogs();
    } catch {
      setRetentionErr('Could not save retention setting.');
    }
  }

  const exportUrl = `/api/logs/export.csv${buildQueryString() ? `?${buildQueryString()}` : ''}`;

  async function handleExportCsv() {
    setLoadErr(null);
    try {
      const res = await fetch(exportUrl, { credentials: 'same-origin' });
      if (res.status === 401) {
        await refreshSession();
        return;
      }
      if (!res.ok) {
        setLoadErr(`CSV export failed (HTTP ${res.status}).`);
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = 'sentrix-logs-utc.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    } catch {
      setLoadErr('CSV export failed.');
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-[15px] text-ink-muted">
              Display shows local time; CSV export keeps UTC. No passwords or unneeded personal data.
            </p>
          </div>
        </div>

        {canReadLogs && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV (UTC)
            </button>
            <button
              type="button"
              onClick={fetchLogs}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </button>
          </div>
        )}
      </div>

      {loadState === 'forbidden' ? (
        <UnavailableBox
          title="Admin or Operator role required"
          description="Role Viewer cannot view or export server logs. This restriction is enforced by the server."
        />
      ) : (
        <>
          {/* Filters & Search */}
          <section aria-label="Log filters" className="sx-card grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1">
              <label htmlFor="lg-from" className="sx-section-label block">
                Date From (UTC)
              </label>
              <input
                id="lg-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-to" className="sx-section-label block">
                Date To (UTC)
              </label>
              <input
                id="lg-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-cat" className="sx-section-label block">
                Type / Category
              </label>
              <select
                id="lg-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
              >
                <option value="">All types</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-part" className="sx-section-label block">
                Part
              </label>
              <select
                id="lg-part"
                value={part}
                onChange={(e) => setPart(e.target.value)}
                className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
              >
                <option value="">All parts</option>
                {PARTS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-lvl" className="sx-section-label block">
                Level
              </label>
              <select
                id="lg-lvl"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className="border border-border-strong bg-surface w-full px-3 py-2 text-[14px] text-ink"
              >
                <option value="">All levels</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-q" className="sx-section-label block">
                Search
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-muted" aria-hidden="true" />
                <input
                  id="lg-q"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search text..."
                  className="border border-border-strong bg-surface w-full pl-9 pr-3 py-2 text-[14px] text-ink"
                />
              </div>
            </div>
          </section>

          {/* Log Table */}
          <section className="sx-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-bold text-ink">
                Entries ({entries.length} shown of {total} matching)
              </h2>
              <span className="sx-badge-lavender px-3 py-1 text-[12px] font-semibold">
                Kept for {retentionDays} days
              </span>
            </div>

            {loadState === 'loading' && <LoadingBox compact title="Loading logs" />}
            {loadState === 'error' && (
              <ErrorBox compact title="Could not load logs" description={loadErr || 'Unknown error'} />
            )}
            {loadState === 'ready' && entries.length === 0 && (
              <EmptyBox compact title="No matching log entries" description="Try adjusting the filters above." />
            )}
            {loadState === 'ready' && entries.length > 0 && (
              <>
                <div className="space-y-3 md:hidden" aria-label="Log entry cards">
                  {entries.map((row) => (
                    <article key={row.id} className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-1.5 text-[13px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold capitalize ${
                            LEVEL_BADGE[row.level] || LEVEL_BADGE.info
                          }`}
                        >
                          {row.level}
                        </span>
                        <span className="text-[12px] text-ink-muted tabular-nums">{formatLocalDateTime(row.timestampUtc)}</span>
                      </div>
                      <p className="font-medium text-ink break-words">{row.description}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-muted">
                        <span className="capitalize">{row.category}</span>
                        <span>{row.part}</span>
                        <span className="inline-flex items-center gap-1">
                          {row.source}
                          {isSimulatedRow(row, isSimulated) && <SimBadge />}
                        </span>
                        {row.sessionId && <span className="break-all">Session: {row.sessionId}</span>}
                      </div>
                    </article>
                  ))}
                </div>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                        <th className="py-2.5 pr-3 font-semibold">Time</th>
                        <th className="py-2.5 pr-3 font-semibold">Level</th>
                        <th className="py-2.5 pr-3 font-semibold">Category</th>
                        <th className="py-2.5 pr-3 font-semibold">Part</th>
                        <th className="py-2.5 pr-3 font-semibold">Source</th>
                        <th className="py-2.5 pr-3 font-semibold">Session</th>
                        <th className="py-2.5 font-semibold">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {entries.map((row) => (
                        <tr key={row.id}>
                          <td className="py-2.5 pr-3 whitespace-nowrap text-ink-muted tabular-nums">{formatLocalDateTime(row.timestampUtc)}</td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold capitalize ${
                                LEVEL_BADGE[row.level] || LEVEL_BADGE.info
                              }`}
                            >
                              {row.level}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-ink capitalize">{row.category}</td>
                          <td className="py-2.5 pr-3 text-ink">{row.part}</td>
                          <td className="py-2.5 pr-3 text-ink-muted">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span>{row.source}</span>
                              {isSimulatedRow(row, isSimulated) && <SimBadge />}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-ink-muted">{row.sessionId || '—'}</td>
                          <td className="py-2.5 text-ink">{row.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Retention Setting (Admin only) */}
          <section className="sx-card p-6 space-y-3">
            <h2 className="font-display flex items-center gap-2 text-[22px] font-bold text-ink">
              <Settings className="h-5 w-5 text-accent" aria-hidden="true" />
              Log Retention Setting (Admin Only)
            </h2>
            {retentionErr && <ErrorBox compact title="Update failed" description={retentionErr} />}
            {retentionMsg && (
              <div role="status" className="rounded-xl border border-accent bg-soft-purple p-3 text-[14px] font-medium text-ink">
                {retentionMsg}
              </div>
            )}
            {isAdmin ? (
              <form onSubmit={handleSaveRetention} className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor="log-retention-days" className="sx-section-label block">
                    Keep logs for (days, 1–365)
                  </label>
                  <input
                    id="log-retention-days"
                    type="number"
                    min={1}
                    max={365}
                    step={1}
                    value={retentionInput}
                    onChange={(e) => setRetentionInput(e.target.value)}
                    className="border border-border-strong bg-surface w-32 px-3 py-2 text-[14px] text-ink tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  className="sx-btn-primary sx-btn-compact min-h-11 px-5 text-[14px]"
                >
                  Save Retention
                </button>
              </form>
            ) : (
              <p className="text-[14px] text-ink-muted">
                Logs are currently kept for <strong className="text-ink">{retentionDays} days</strong>. Only Admin can change retention.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
