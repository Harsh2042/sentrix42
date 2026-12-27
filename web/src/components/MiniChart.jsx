import { EmptyBox } from './StateBox';

/**
 * Lightweight accessible inline SVG sparkline chart for Overview.
 * Renders only when real history samples exist (never invents placeholder data).
 */
function formatChartTime(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) return 'Unknown';
  const d = new Date(epochMs);
  return (
    d.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) + `.${String(d.getMilliseconds()).padStart(3, '0')}`
  );
}

export function MiniChart({
  title,
  samples,
  valueKey = 'value',
  unit = '',
  source = 'rover',
  freshnessLabel = 'Unknown',
  lastUpdatedAt = null,
  stale = false,
  strokeColor = 'var(--color-chart-1)',
  badge = null,
}) {
  const validPoints = samples.filter(
    (p) => typeof p?.[valueKey] === 'number' && Number.isFinite(p[valueKey])
  );

  if (validPoints.length < 2) {
    return (
      <EmptyBox
        compact
        title={`${title} Chart`}
        description={
          samples.length === 0
            ? 'No history yet. Waiting for telemetry samples.'
            : 'Collecting history (need at least 2 valid samples).'
        }
      />
    );
  }

  const width = 320;
  const height = 88;
  const padX = 6;
  const padY = 10;

  const vals = validPoints.map((p) => p[valueKey]);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = maxVal - minVal || 1;
  const latest = vals[vals.length - 1];

  const coords = samples.map((p, idx) => {
    const x =
      padX + (idx / Math.max(1, samples.length - 1)) * (width - padX * 2);
    const v = p?.[valueKey];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return null;
    }
    const y = padY + (1 - (v - minVal) / span) * (height - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  // Build polyline segments, breaking cleanly on null gaps (e.g. broken sensor).
  const segments = [];
  let current = [];
  for (const pt of coords) {
    if (!pt) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    } else {
      current.push(pt);
    }
  }
  if (current.length > 0) segments.push(current);

  return (
    <section
      aria-label={`${title} history chart`}
      className={`rounded-lg border p-4 space-y-2 ${
        stale ? 'border-stale-border bg-stale-bg text-stale-ink' : 'border-border bg-surface text-ink'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">{title}</h3>
        <div className="flex items-center gap-1.5">
          {badge}
          <span className="font-mono text-sm font-bold text-ink">
            {latest} {unit}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-22 w-full overflow-visible rounded border border-border/70 bg-surface-subtle"
        role="img"
        aria-label={`${title}: latest ${latest} ${unit}, min ${minVal} ${unit}, max ${maxVal} ${unit} over ${validPoints.length} samples`}
      >
        <title>
          {title}: latest {latest} {unit} (min {minVal}, max {maxVal})
        </title>
        {/* Subtle horizontal midline */}
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="var(--color-chart-grid)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        {segments.map((seg, idx) => (
          <polyline
            key={idx}
            fill="none"
            stroke={stale ? 'var(--color-chart-stale)' : strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={seg.map((p) => `${p.x},${p.y}`).join(' ')}
          />
        ))}
        {(() => {
          const lastPt = [...coords].reverse().find(Boolean);
          return lastPt ? (
            <circle
              cx={lastPt.x}
              cy={lastPt.y}
              r="3.5"
              fill={stale ? 'var(--color-chart-stale)' : strokeColor}
            />
          ) : null;
        })()}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono text-ink-muted">
        <span>
          Min: {minVal} · Max: {maxVal} {unit} ({validPoints.length} pts)
        </span>
        <span>
          Last updated: {formatChartTime(lastUpdatedAt ?? validPoints[validPoints.length - 1]?.t)} ({freshnessLabel}) · Src: {source}
        </span>
      </div>
    </section>
  );
}
