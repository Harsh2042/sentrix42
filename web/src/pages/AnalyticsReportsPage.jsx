import { useCallback, useEffect, useState } from 'react';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO_MODE } from '../lib/demoRuntime';
import {
  EmptyBox,
  ErrorBox,
  LoadingBox,
  UnavailableBox,
} from '../components/StateBox';

function formatUtcRange(range) {
  if (!range?.fromUtc || !range?.toUtc) return 'No stored samples';
  const a = range.fromUtc.replace('T', ' ').slice(0, 19);
  const b = range.toUtc.replace('T', ' ').slice(0, 19);
  return `${a} – ${b} UTC`;
}

function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Unavailable';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatVal(v, suffix = '') {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'Unavailable';
  return `${v}${suffix}`;
}

/**
 * Pure SVG line chart rendered strictly from stored SQLite points.
 * Leaves visible gaps where value is null — NEVER draws fake 0.
 */
function StoredSeriesChart({
  title,
  unit,
  sourceLabel,
  timeRange,
  points,
  seriesConfigs,
}) {
  const validValues = [];
  for (const pt of points) {
    for (const s of seriesConfigs) {
      const v = pt[s.key];
      if (typeof v === 'number' && Number.isFinite(v)) validValues.push(v);
    }
  }

  const hasData = points.length > 0 && validValues.length > 0;
  const W = 560;
  const H = 160;
  const PAD_L = 46;
  const PAD_R = 14;
  const PAD_T = 14;
  const PAD_B = 24;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  let minV = 0;
  let maxV = 1;
  if (hasData) {
    minV = Math.min(...validValues);
    maxV = Math.max(...validValues);
    if (minV === maxV) {
      minV -= 1;
      maxV += 1;
    } else {
      const pad = (maxV - minV) * 0.08;
      minV -= pad;
      maxV += pad;
    }
  }

  const xOf = (idx) =>
    points.length <= 1 ? PAD_L + innerW / 2 : PAD_L + (idx / (points.length - 1)) * innerW;
  const yOf = (val) => PAD_T + ((maxV - val) / (maxV - minV)) * innerH;

  const buildGapAwarePath = (key) => {
    let d = '';
    let drawing = false;
    points.forEach((pt, idx) => {
      const v = pt[key];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        drawing = false;
        return;
      }
      const x = xOf(idx).toFixed(1);
      const y = yOf(v).toFixed(1);
      d += drawing ? ` L${x},${y}` : `M${x},${y}`;
      drawing = true;
    });
    return d;
  };

  return (
    <section className="flex flex-col justify-between rounded-xl border border-border bg-surface p-4 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink">
            {title} <span className="font-mono text-xs font-normal text-ink-muted">({unit})</span>
          </h3>
          <p className="text-[11px] text-ink-muted">
            Source: <span className="font-medium text-ink">{sourceLabel}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          {seriesConfigs.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1 font-medium text-ink-muted">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: s.color }}
                aria-hidden="true"
              />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {!hasData ? (
        <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-unavailable-border bg-unavailable-bg text-sm font-semibold text-unavailable-ink">
          Unavailable — no stored samples
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-label={`${title} in ${unit} from ${sourceLabel}`}
        >
          {[0, 0.5, 1].map((frac) => {
            const y = PAD_T + frac * innerH;
            const val = maxV - frac * (maxV - minV);
            return (
              <g key={frac}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={W - PAD_R}
                  y2={y}
                  stroke="var(--color-chart-grid)"
                  strokeDasharray="3 3"
                />
                <text
                  x={PAD_L - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fontFamily="monospace"
                  fill="var(--color-ink-muted)"
                >
                  {val.toFixed(1)}
                </text>
              </g>
            );
          })}

          {seriesConfigs.map((s) => {
            const pathD = buildGapAwarePath(s.key);
            if (!pathD) return null;
            return (
              <g key={s.key}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2"
                />
                {points.length <= 25 &&
                  points.map((pt, idx) => {
                    const v = pt[s.key];
                    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
                    return (
                      <circle
                        key={`${s.key}-${idx}`}
                        cx={xOf(idx)}
                        cy={yOf(v)}
                        r="2.5"
                        fill={s.color}
                      />
                    );
                  })}
              </g>
            );
          })}

          <text
            x={PAD_L}
            y={H - 6}
            fontSize="9"
            fontFamily="monospace"
            fill="var(--color-ink-muted)"
          >
            {points.length} stored point(s) · gaps = missing data
          </text>
        </svg>
      )}

      <p className="border-t border-border pt-1.5 font-mono text-[11px] text-ink-muted">
        Time range: {formatUtcRange(timeRange)} · Units: {unit}
      </p>
    </section>
  );
}

export function AnalyticsReportsPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const canExport = user?.role === 'Admin' || user?.role === 'Operator';

  const [sourceMode, setSourceMode] = useState('simulated');
  const [granularity, setGranularity] = useState('daily');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [missionId, setMissionId] = useState('');

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exportError, setExportError] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

  const fetchReport = useCallback(async () => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const p = new URLSearchParams();
      p.set('sourceMode', sourceMode);
      p.set('granularity', granularity);
      if (dateFrom) p.set('dateFrom', dateFrom);
      if (dateTo) p.set('dateTo', dateTo);
      if (missionId) p.set('missionId', missionId);
      const res = await fetch(`/api/analytics?${p.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Failed to load analytics (HTTP ${res.status}).`);
        return;
      }
      setReport(data);
      setError(null);
      setLastUpdatedAt(Date.now());
    } catch {
      setError('Could not reach server for Analytics & Reports.');
    } finally {
      setLoading(false);
    }
  }, [sourceMode, granularity, dateFrom, dateTo, missionId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  async function handleExportCsv() {
    if (!canExport) return;
    setExportError(null);
    try {
      const p = new URLSearchParams();
      p.set('sourceMode', sourceMode);
      p.set('granularity', granularity);
      if (dateFrom) p.set('dateFrom', dateFrom);
      if (dateTo) p.set('dateTo', dateTo);
      if (missionId) p.set('missionId', missionId);
      const res = await fetch(`/api/analytics/export.csv?${p.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setExportError(d.error || `Export failed (HTTP ${res.status}).`);
        return;
      }
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sentrix-analytics-${sourceMode}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError('Failed to download analytics CSV.');
    }
  }

  if (IS_DEMO_MODE) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-start gap-3 border-b border-border pb-4">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight text-ink focus:outline-none"
            >
              {page.title}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Historical charts, totals, mission reports, system health reports, CSV export, and printable PDF view.
            </p>
          </div>
        </header>
        <UnavailableBox
          title="Not available in demo"
          description="Not available in demo. Analytics & Reports require stored SQLite server history."
        />
      </div>
    );
  }

  const roverSeries = report?.series?.rover || [];
  const aiSeries = report?.series?.ai || [];
  const isSim = sourceMode === 'simulated';
  const roverSourceLabel = report?.sourceLabel || (isSim ? 'pretend-rover (Simulated)' : 'Real rover hardware');
  const aiSourceLabel = report?.aiSourceLabel || 'ai/detector.py (Real local detector)';
  const lastUpdatedText = lastUpdatedAt
    ? `${new Date(lastUpdatedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC`
    : 'Unknown';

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
              {isSim ? (
                <span className="rounded border border-stale-border bg-stale-bg px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-stale-ink">
                  Simulated Data Only
                </span>
              ) : (
                <span className="rounded border border-accent bg-surface px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-accent">
                  Real Hardware Data Only
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              Stored SQLite history only — never fake 0s. Simulated and real data are strictly separated. Last updated: {lastUpdatedText}
            </p>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchReport}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print / PDF
          </button>
          {canExport && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-bold text-on-solid hover:bg-accent-hover cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </button>
          )}
        </div>
      </header>

      <section
        aria-label="Analytics filters"
        className="no-print grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div>
          <label htmlFor="an-source" className="block text-xs font-semibold text-ink-muted">
            Data Source (Separated)
          </label>
          <select
            id="an-source"
            value={sourceMode}
            onChange={(e) => {
              setSourceMode(e.target.value);
              setMissionId('');
            }}
            className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
          >
            <option value="simulated">Simulated ({report?.dataAvailability?.simulatedRoverSamples ?? 0} samples)</option>
            <option value="real">Real hardware ({report?.dataAvailability?.realRoverSamples ?? 0} samples)</option>
          </select>
        </div>

        <div>
          <label htmlFor="an-gran" className="block text-xs font-semibold text-ink-muted">
            View
          </label>
          <select
            id="an-gran"
            value={granularity}
            onChange={(e) => setGranularity(e.target.value)}
            className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>

        <div>
          <label htmlFor="an-from" className="block text-xs font-semibold text-ink-muted">
            From Date (UTC)
          </label>
          <input
            id="an-from"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="an-to" className="block text-xs font-semibold text-ink-muted">
            To Date (UTC)
          </label>
          <input
            id="an-to"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="an-mission" className="block text-xs font-semibold text-ink-muted">
            Mission Filter
          </label>
          <select
            id="an-mission"
            value={missionId}
            onChange={(e) => setMissionId(e.target.value)}
            className="mt-1 w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm text-ink"
          >
            <option value="">All missions</option>
            {(report?.availableMissions || []).map((m) => (
              <option key={m.missionId} value={m.missionId}>
                {m.title} ({m.status})
              </option>
            ))}
          </select>
        </div>
      </section>

      {!canExport && (
        <p className="no-print text-xs text-ink-muted">
          Read-only view for role <strong>{user?.role || 'Unknown'}</strong>. CSV export is restricted to Operator and Admin.
        </p>
      )}

      {error && <ErrorBox compact title="Analytics error" description={error} />}
      {exportError && <ErrorBox compact title="Export error" description={exportError} />}

      {loading && !report ? (
        <LoadingBox title="Loading analytics" description="Querying stored SQLite samples, missions, logs, and alerts." />
      ) : report ? (
        <>
          <section aria-label="Totals">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-lg border border-border bg-surface p-4">
                <dt className="text-xs font-medium uppercase text-ink-muted">Mission Time</dt>
                <dd className="mt-1 font-mono text-base font-bold text-ink">
                  {formatDuration(report.totals.missionTimeMs)}
                </dd>
                <p className="mt-1 text-[11px] text-ink-muted">{report.totals.missionCount} mission(s)</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-4">
                <dt className="text-xs font-medium uppercase text-ink-muted">Peak Stored Uptime</dt>
                <dd className="mt-1 font-mono text-base font-bold text-ink">
                  {report.totals.uptimeS != null ? formatDuration(report.totals.uptimeS * 1000) : 'Unavailable'}
                </dd>
                <p className="mt-1 text-[11px] text-ink-muted">{roverSourceLabel}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-4">
                <dt className="text-xs font-medium uppercase text-ink-muted">Alerts (All Stored)</dt>
                <dd className="mt-1 font-mono text-base font-bold text-ink">{report.totals.alertCount}</dd>
                <p className="mt-1 text-[11px] text-ink-muted">{report.totals.criticalAlertCount} critical</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-4">
                <dt className="text-xs font-medium uppercase text-ink-muted">Disconnects</dt>
                <dd className="mt-1 font-mono text-base font-bold text-ink">{report.totals.disconnectCount}</dd>
                <p className="mt-1 text-[11px] text-ink-muted">From connection logs</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-4">
                <dt className="text-xs font-medium uppercase text-ink-muted">Events</dt>
                <dd className="mt-1 font-mono text-base font-bold text-ink">{report.totals.logEventCount}</dd>
                <p className="mt-1 text-[11px] text-ink-muted">{report.totals.missionEventCount} mission event(s)</p>
              </div>
            </dl>
          </section>

          <section aria-label="Analytics graphs" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <StoredSeriesChart
              title="Battery Voltage"
              unit="V"
              sourceLabel={roverSourceLabel}
              timeRange={report.timeRange}
              points={roverSeries}
              seriesConfigs={[{ key: 'batteryVoltageV', label: 'Voltage', color: 'var(--color-chart-1)' }]}
            />
            <StoredSeriesChart
              title="Battery Current"
              unit="A"
              sourceLabel={roverSourceLabel}
              timeRange={report.timeRange}
              points={roverSeries}
              seriesConfigs={[{ key: 'batteryCurrentA', label: 'Current', color: 'var(--color-chart-2)' }]}
            />
            <StoredSeriesChart
              title="Sensors (Ultrasonic & Temperature)"
              unit="cm / °C"
              sourceLabel={roverSourceLabel}
              timeRange={report.timeRange}
              points={roverSeries}
              seriesConfigs={[
                { key: 'ultrasonicCm', label: 'Ultrasonic (cm)', color: 'var(--color-chart-3)' },
                { key: 'temperatureC', label: 'Temp (°C)', color: 'var(--color-chart-4)' },
              ]}
            />
            <StoredSeriesChart
              title="Motor Commanded Output"
              unit="%"
              sourceLabel={roverSourceLabel}
              timeRange={report.timeRange}
              points={roverSeries}
              seriesConfigs={[
                { key: 'motorLeftDutyPct', label: 'Left %', color: 'var(--color-chart-1)' },
                { key: 'motorRightDutyPct', label: 'Right %', color: 'var(--color-chart-5)' },
              ]}
            />
            <StoredSeriesChart
              title="Connection Delay (RTT)"
              unit="ms"
              sourceLabel={roverSourceLabel}
              timeRange={report.timeRange}
              points={roverSeries}
              seriesConfigs={[{ key: 'rttMs', label: 'RTT (ms)', color: 'var(--color-chart-4)' }]}
            />
            <StoredSeriesChart
              title="AI Processing Speed"
              unit="FPS / ms"
              sourceLabel={aiSourceLabel}
              timeRange={report.aiTimeRange}
              points={aiSeries}
              seriesConfigs={[
                { key: 'aiFps', label: 'FPS', color: 'var(--color-chart-2)' },
                { key: 'aiLatencyMs', label: 'Latency (ms)', color: 'var(--color-chart-5)' },
              ]}
            />
          </section>

          <section aria-label="Daily or weekly summary" className="space-y-3 rounded-xl border border-border bg-surface p-5">
            <h2 className="text-base font-bold text-ink">
              {granularity === 'weekly' ? 'Weekly' : 'Daily'} Summary Buckets ({report.buckets.length})
            </h2>
            {report.buckets.length === 0 ? (
              <EmptyBox compact title="No bucketed data" description="No stored samples or missions match the selected source and filters." />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead className="bg-surface-subtle font-semibold uppercase text-ink-muted">
                    <tr>
                      <th className="border-b border-border px-2.5 py-2">{granularity === 'weekly' ? 'Week (UTC)' : 'Day (UTC)'}</th>
                      <th className="border-b border-border px-2.5 py-2">Samples</th>
                      <th className="border-b border-border px-2.5 py-2">Missions</th>
                      <th className="border-b border-border px-2.5 py-2">Avg V</th>
                      <th className="border-b border-border px-2.5 py-2">Avg A</th>
                      <th className="border-b border-border px-2.5 py-2">Avg cm</th>
                      <th className="border-b border-border px-2.5 py-2">Avg °C</th>
                      <th className="border-b border-border px-2.5 py-2">Avg RTT ms</th>
                      <th className="border-b border-border px-2.5 py-2">AI FPS / ms</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {report.buckets.map((b) => (
                      <tr key={b.bucket}>
                        <td className="whitespace-nowrap px-2.5 py-2 font-semibold text-ink">{b.bucket}</td>
                        <td className="px-2.5 py-2 text-ink">{b.sampleCount}</td>
                        <td className="px-2.5 py-2 text-ink">{b.missionCount}</td>
                        <td className="px-2.5 py-2 text-ink">{formatVal(b.avgVoltageV, ' V')}</td>
                        <td className="px-2.5 py-2 text-ink">{formatVal(b.avgCurrentA, ' A')}</td>
                        <td className="px-2.5 py-2 text-ink">{formatVal(b.avgUltrasonicCm, ' cm')}</td>
                        <td className="px-2.5 py-2 text-ink">{formatVal(b.avgTempC, ' °C')}</td>
                        <td className="px-2.5 py-2 text-ink">{formatVal(b.avgRttMs, ' ms')}</td>
                        <td className="px-2.5 py-2 text-ink">
                          {formatVal(b.avgAiFps)} / {formatVal(b.avgAiLatencyMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section aria-label="Mission report" className="space-y-3 rounded-xl border border-border bg-surface p-5">
              <h2 className="text-base font-bold text-ink">
                Mission Report ({report.missionReport.length})
              </h2>
              {report.missionReport.length === 0 ? (
                <EmptyBox compact title="No missions in range" description="No stored missions match the current source and filters." />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-surface-subtle font-semibold uppercase text-ink-muted">
                      <tr>
                        <th className="border-b border-border px-2.5 py-2">Title</th>
                        <th className="border-b border-border px-2.5 py-2">Status</th>
                        <th className="border-b border-border px-2.5 py-2">Operator</th>
                        <th className="border-b border-border px-2.5 py-2">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {report.missionReport.map((m) => (
                        <tr key={m.missionId}>
                          <td className="px-2.5 py-2 font-semibold text-ink">{m.title}</td>
                          <td className="px-2.5 py-2 uppercase text-ink-muted">{m.status}</td>
                          <td className="px-2.5 py-2 text-ink-muted">{m.operator}</td>
                          <td className="px-2.5 py-2 font-mono text-ink">{formatDuration(m.durationMs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section aria-label="System health report" className="space-y-3 rounded-xl border border-border bg-surface p-5">
              <h2 className="text-base font-bold text-ink">
                System Health Report
              </h2>
              <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                {[
                  ['Battery Voltage Min / Max', `${formatVal(report.systemHealthReport.batteryVoltageMinV, ' V')} / ${formatVal(report.systemHealthReport.batteryVoltageMaxV, ' V')}`],
                  ['Avg Battery Current', formatVal(report.systemHealthReport.batteryCurrentAvgA, ' A')],
                  ['Min Ultrasonic Range', formatVal(report.systemHealthReport.ultrasonicMinCm, ' cm')],
                  ['Peak Temperature', formatVal(report.systemHealthReport.tempMaxC, ' °C')],
                  ['Avg / Max RTT', `${formatVal(report.systemHealthReport.rttAvgMs, ' ms')} / ${formatVal(report.systemHealthReport.rttMaxMs, ' ms')}`],
                  ['Avg AI FPS / Delay', `${formatVal(report.systemHealthReport.aiFpsAvg, ' FPS')} / ${formatVal(report.systemHealthReport.aiLatencyAvgMs, ' ms')}`],
                  ['Disconnects', String(report.systemHealthReport.disconnectCount)],
                  ['Stored Rover / AI Samples', `${report.systemHealthReport.roverSampleCount} / ${report.systemHealthReport.aiSampleCount}`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-border bg-surface-subtle p-2.5">
                    <dt className="font-medium uppercase text-ink-muted">{label}</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="font-mono text-[11px] text-ink-muted">
                Source: {roverSourceLabel} · AI accuracy: Not measured · Last updated: {lastUpdatedText}
              </p>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
