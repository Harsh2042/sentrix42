import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Search, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_SIMULATED } from '../context/RoverConnectionContext';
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

function SimBadge() {
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
      Simulated
    </span>
  );
}

function isSimulatedRow(row) {
  if (!IS_SIMULATED || !row) return false;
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
  critical: 'border-danger-border-strong bg-danger-solid-hover text-on-solid',
  error: 'border-error-border bg-error-bg text-error-ink',
  warning: 'border-stale-border bg-stale-bg text-stale-ink',
  info: 'border-border-strong bg-canvas text-ink',
};

export function LogsHistoryPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user, refreshSession } = useAuth();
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
              SQLite server log · Single time format: <strong>ISO-8601 UTC</strong> · No passwords or unneeded personal data.
            </p>
          </div>
        </div>

        {canReadLogs && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={fetchLogs}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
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
          <section aria-label="Log filters" className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1">
              <label htmlFor="lg-from" className="block text-xs font-semibold text-ink">
                Date From (UTC)
              </label>
              <input
                id="lg-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-to" className="block text-xs font-semibold text-ink">
                Date To (UTC)
              </label>
              <input
                id="lg-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-cat" className="block text-xs font-semibold text-ink">
                Type / Category
              </label>
              <select
                id="lg-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
              >
                <option value="">All types</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-part" className="block text-xs font-semibold text-ink">
                Part
              </label>
              <select
                id="lg-part"
                value={part}
                onChange={(e) => setPart(e.target.value)}
                className="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
              >
                <option value="">All parts</option>
                {PARTS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-lvl" className="block text-xs font-semibold text-ink">
                Level
              </label>
              <select
                id="lg-lvl"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
              >
                <option value="">All levels</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lg-q" className="block text-xs font-semibold text-ink">
                Search
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                <input
                  id="lg-q"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search text..."
                  className="w-full rounded-md border border-border-strong bg-surface pl-7 pr-2 py-1.5 text-sm text-ink"
                />
              </div>
            </div>
          </section>

          {/* Log Table */}
          <section className="rounded-lg border border-border bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">
                Entries ({entries.length} shown of {total} matching · UTC)
              </h2>
              <span className="font-mono text-xs text-ink-muted">
                Retention: {retentionDays} days
              </span>
            </div>

            {loadState === 'loading' && <LoadingBox compact title="Loading SQLite logs" />}
            {loadState === 'error' && (
              <ErrorBox compact title="Could not load logs" description={loadErr || 'Unknown error'} />
            )}
            {loadState === 'ready' && entries.length === 0 && (
              <EmptyBox compact title="No matching log entries" description="Try adjusting the filters above." />
            )}
            {loadState === 'ready' && entries.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-ink-muted">
                      <th className="py-2 pr-3 font-semibold">Time (UTC ISO-8601)</th>
                      <th className="py-2 pr-3 font-semibold">Level</th>
                      <th className="py-2 pr-3 font-semibold">Category</th>
                      <th className="py-2 pr-3 font-semibold">Part</th>
                      <th className="py-2 pr-3 font-semibold">Source</th>
                      <th className="py-2 pr-3 font-semibold">Session</th>
                      <th className="py-2 font-semibold">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {entries.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 pr-3 whitespace-nowrap text-ink">{row.timestampUtc}</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`inline-flex rounded border px-1.5 py-0.5 font-bold uppercase ${
                              LEVEL_BADGE[row.level] || LEVEL_BADGE.info
                            }`}
                          >
                            {row.level}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-ink">{row.category}</td>
                        <td className="py-2 pr-3 text-ink">{row.part}</td>
                        <td className="py-2 pr-3 text-ink-muted">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span>{row.source}</span>
                            {isSimulatedRow(row) && <SimBadge />}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-ink-muted">{row.sessionId || '—'}</td>
                        <td className="py-2 font-sans text-ink">{row.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Retention Setting (Admin only) */}
          <section className="rounded-lg border border-border bg-surface p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Settings className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              Log Retention Setting (Admin Only)
            </h2>
            {retentionErr && <ErrorBox compact title="Update failed" description={retentionErr} />}
            {retentionMsg && (
              <div role="status" className="rounded border border-accent bg-loading-bg p-2.5 text-xs font-medium text-loading-ink">
                {retentionMsg}
              </div>
            )}
            {isAdmin ? (
              <form onSubmit={handleSaveRetention} className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor="log-retention-days" className="block text-xs font-semibold text-ink">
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
                    className="w-32 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 font-mono text-sm text-ink"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-9 items-center rounded-md bg-accent px-4 py-1.5 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer"
                >
                  Save Retention
                </button>
              </form>
            ) : (
              <p className="text-xs text-ink-muted">
                Logs are currently kept for <strong>{retentionDays} days</strong>. Only Admin can change retention.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
