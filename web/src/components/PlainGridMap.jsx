import { useMemo, useRef, useState } from 'react';
import { CloudOff, LocateFixed, ZoomIn, ZoomOut } from 'lucide-react';
import {
  formatDistanceMeters,
  haversineMeters,
  isValidCoordinate,
  projectToMeters,
  unprojectFromMeters,
} from '../lib/geo';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;

/**
 * Interactive plain SVG coordinate grid fallback (zero external network or map tiles).
 * - Activates automatically when Google Maps API key is missing, offline, blocked, or invalid.
 * - Supports touch pinch-zoom, button zoom (+ / - / Reset), drag pan, and tap/click to set
 *   a reference destination with a straight line and haversine distance.
 * - Never renders 0,0 when no valid coordinates exist.
 * - Never draws a live rover marker when fix is missing or unavailable.
 */
export function PlainGridMap({
  gps,
  showRoverMarker,
  headingDeg,
  trail,
  historyPoints,
  showHistoryOverlay,
  historyIsSimulated,
  markers,
  destination,
  onPickDestination,
  isSimulated,
  isStale,
}) {
  const W = 560;
  const H = 360;
  const PAD = 38;

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const svgRef = useRef(null);
  const pointersRef = useRef(new Map());
  const pinchStartRef = useRef(null);
  const dragStartRef = useRef(null);
  const movedRef = useRef(false);

  const plotState = useMemo(() => {
    const pts = [];
    if (showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg)) {
      pts.push({ lat: gps.lat_deg, lon: gps.lon_deg });
    }
    for (const p of trail || []) {
      if (isValidCoordinate(p.lat, p.lon)) pts.push({ lat: p.lat, lon: p.lon });
    }
    if (showHistoryOverlay) {
      for (const p of historyPoints || []) {
        if (isValidCoordinate(p.lat_deg, p.lon_deg)) pts.push({ lat: p.lat_deg, lon: p.lon_deg });
      }
    }
    for (const m of markers || []) {
      if (isValidCoordinate(m.lat_deg, m.lon_deg)) pts.push({ lat: m.lat_deg, lon: m.lon_deg });
    }
    if (destination && isValidCoordinate(destination.lat_deg, destination.lon_deg)) {
      pts.push({ lat: destination.lat_deg, lon: destination.lon_deg });
    }
    if (pts.length === 0) return null;

    const originLat = showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg)
      ? gps.lat_deg
      : pts[0].lat;
    const originLon = showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg)
      ? gps.lon_deg
      : pts[0].lon;
    const projected = pts.map((p) => projectToMeters(p.lat, p.lon, originLat, originLon));
    const maxAbsX = Math.max(...projected.map((p) => Math.abs(p.x)), 0);
    const maxAbsY = Math.max(...projected.map((p) => Math.abs(p.y)), 0);
    const baseSpan = Math.max(20, maxAbsX * 1.25, maxAbsY * 1.25);
    const span = baseSpan / zoom;

    const innerW = W - PAD * 2;
    const innerH = H - PAD * 2;
    const halfDraw = Math.min(innerW, innerH) / 2;
    const cx = W / 2 + pan.x;
    const cy = H / 2 + pan.y;
    const scale = halfDraw / span;

    const toSvg = (lat, lon) => {
      const m = projectToMeters(lat, lon, originLat, originLon);
      return { x: cx + m.x * scale, y: cy - m.y * scale };
    };

    const fromSvg = (svgX, svgY) => {
      const mx = (svgX - cx) / scale;
      const my = (cy - svgY) / scale;
      return unprojectFromMeters(mx, my, originLat, originLon);
    };

    const rawBarM = 90 / scale;
    const niceSteps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const barM = niceSteps.find((s) => s >= rawBarM) || Math.round(rawBarM);
    const barPx = Math.min(130, barM * scale);

    return { originLat, originLon, cx, cy, halfDraw, toSvg, fromSvg, barM, barPx };
  }, [gps, showRoverMarker, trail, showHistoryOverlay, historyPoints, markers, destination, zoom, pan.x, pan.y]);

  function clientToSvg(clientX, clientY) {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  function handlePointerDown(event) {
    if (!plotState) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointersRef.current.size === 1) {
      movedRef.current = false;
      dragStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        zoom,
      };
      movedRef.current = true;
      dragStartRef.current = null;
    }
  }

  function handlePointerMove(event) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist))
      );
      setZoom(Number(nextZoom.toFixed(2)));
      movedRef.current = true;
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = event.clientX - dragStartRef.current.x;
      const dy = event.clientY - dragStartRef.current.y;
      if (Math.hypot(dx, dy) > 8) {
        movedRef.current = true;
        const rect = svgRef.current?.getBoundingClientRect();
        const sx = rect?.width ? W / rect.width : 1;
        const sy = rect?.height ? H / rect.height : 1;
        setPan({
          x: Math.max(-220, Math.min(220, dragStartRef.current.panX + dx * sx)),
          y: Math.max(-160, Math.min(160, dragStartRef.current.panY + dy * sy)),
        });
      }
    }
  }

  function handlePointerUp(event) {
    const wasSingle = pointersRef.current.size === 1;
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (pointersRef.current.size === 0) {
      if (wasSingle && !movedRef.current && plotState && onPickDestination) {
        const svgPt = clientToSvg(event.clientX, event.clientY);
        if (svgPt) {
          const picked = plotState.fromSvg(svgPt.x, svgPt.y);
          if (picked) {
            onPickDestination(picked.lat_deg, picked.lon_deg);
          }
        }
      }
      dragStartRef.current = null;
    }
  }

  function handlePointerCancel(event) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size === 0) {
      pinchStartRef.current = null;
      dragStartRef.current = null;
    }
  }

  function handleZoomIn() {
    setZoom((z) => Math.min(MAX_ZOOM, Number((z * 1.4).toFixed(2))));
  }

  function handleZoomOut() {
    setZoom((z) => Math.max(MIN_ZOOM, Number((z / 1.4).toFixed(2))));
  }

  function handleResetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  if (!plotState) {
    return (
      <div className="flex h-72 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border-strong bg-unavailable-bg p-6 text-center">
        <CloudOff className="h-8 w-8 text-ink-muted" aria-hidden="true" />
        <p className="font-display mt-2 text-[18px] font-bold text-ink">
          No valid coordinates to plot
        </p>
        <p className="mt-1 max-w-sm text-[14px] text-ink-muted">
          The plain coordinate grid activates only when a valid GPS fix, trail, history route, or marker exists. Missing coordinates are never shown as 0, 0.
        </p>
      </div>
    );
  }

  const trailSvg = (trail || [])
    .filter((p) => isValidCoordinate(p.lat, p.lon))
    .map((p) => plotState.toSvg(p.lat, p.lon));
  const trailPointsStr = trailSvg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const histSvg = showHistoryOverlay
    ? (historyPoints || [])
        .filter((p) => isValidCoordinate(p.lat_deg, p.lon_deg))
        .map((p) => plotState.toSvg(p.lat_deg, p.lon_deg))
    : [];
  const histPointsStr = histSvg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const roverSvg =
    showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg)
      ? plotState.toSvg(gps.lat_deg, gps.lon_deg)
      : null;

  const destSvg =
    destination && isValidCoordinate(destination.lat_deg, destination.lon_deg)
      ? plotState.toSvg(destination.lat_deg, destination.lon_deg)
      : null;

  const destDistM =
    showRoverMarker && gps && destination && isValidCoordinate(gps.lat_deg, gps.lon_deg)
      ? haversineMeters(gps.lat_deg, gps.lon_deg, destination.lat_deg, destination.lon_deg)
      : null;

  const midX = roverSvg && destSvg ? (roverSvg.x + destSvg.x) / 2 : 0;
  const midY = roverSvg && destSvg ? (roverSvg.y + destSvg.y) / 2 : 0;

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-canvas">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          data-testid="plain-grid-map"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          className="h-auto w-full cursor-crosshair select-none touch-none"
          role="img"
          aria-label={`Plain coordinate grid showing ${isSimulated ? 'simulated ' : ''}${showRoverMarker ? 'rover position, ' : 'no live rover marker, '}${trailSvg.length} trail points, and ${(markers || []).length} markers`}
        >
          {/* Fixed reference grid lines centered on current viewport */}
          {[-1, -0.5, 0, 0.5, 1].map((frac) => {
            const x = plotState.cx + frac * plotState.halfDraw;
            const y = plotState.cy + frac * plotState.halfDraw;
            return (
              <g key={frac}>
                <line
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={H}
                  stroke="var(--color-border)"
                  strokeDasharray={frac === 0 ? undefined : '4 4'}
                  strokeWidth={frac === 0 ? 1.2 : 1}
                />
                <line
                  x1={0}
                  y1={y}
                  x2={W}
                  y2={y}
                  stroke="var(--color-border)"
                  strokeDasharray={frac === 0 ? undefined : '4 4'}
                  strokeWidth={frac === 0 ? 1.2 : 1}
                />
              </g>
            );
          })}

          {/* Compass North indicator */}
          <g transform={`translate(${W - 32}, 32)`}>
            <circle cx="0" cy="0" r="18" fill="var(--color-surface)" stroke="var(--color-border)" />
            <polygon points="0,-11 4,-1 -4,-1" fill="var(--color-accent)" />
            <text x="0" y="10" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-ink)">
              N
            </text>
          </g>

          {/* Simulated / Recorded watermark */}
          {(isSimulated || (showHistoryOverlay && histSvg.length > 0)) && (
            <g transform="translate(12, 12)">
              <rect
                width={isSimulated ? '92' : '90'}
                height="22"
                rx="11"
                fill={isSimulated ? 'var(--color-soft-purple)' : 'var(--color-badge-live-bg)'}
                stroke={isSimulated ? 'var(--color-soft-purple-border)' : 'var(--color-badge-live-border)'}
              />
              <text
                x="45"
                y="15"
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill={isSimulated ? 'var(--color-accent-pressed)' : 'var(--color-badge-live-ink)'}
              >
                {isSimulated ? 'SIMULATED' : 'RECORDED'}
              </text>
            </g>
          )}

          {/* History route polyline */}
          {histSvg.length >= 2 && (
            <polyline
              points={histPointsStr}
              fill="none"
              stroke={historyIsSimulated ? 'var(--color-chart-4)' : 'var(--color-badge-live-ink)'}
              strokeWidth="2.5"
              strokeDasharray="6 5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Live session trail polyline */}
          {trailSvg.length >= 2 && (
            <polyline
              points={trailPointsStr}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {trailSvg.map((p, idx) => (
            <circle
              key={`tr-${idx}`}
              cx={p.x}
              cy={p.y}
              r="3"
              fill="var(--color-chart-4)"
              opacity="0.85"
            />
          ))}

          {/* Straight line from rover to clicked destination */}
          {roverSvg && destSvg && (
            <g>
              <line
                x1={roverSvg.x}
                y1={roverSvg.y}
                x2={destSvg.x}
                y2={destSvg.y}
                stroke="var(--color-warning-border-strong)"
                strokeWidth="2.2"
                strokeDasharray="6 4"
              />
              {destDistM !== null && (
                <g transform={`translate(${midX.toFixed(1)}, ${midY.toFixed(1)})`}>
                  <rect
                    x="-34"
                    y="-12"
                    width="68"
                    height="18"
                    rx="9"
                    fill="var(--color-surface)"
                    stroke="var(--color-warning-border-strong)"
                    strokeWidth="1"
                  />
                  <text
                    x="0"
                    y="1"
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="var(--color-warning-ink-strong)"
                  >
                    {formatDistanceMeters(destDistM)}
                  </text>
                </g>
              )}
            </g>
          )}

          {/* Saved markers & waypoints */}
          {(markers || []).map((m) => {
            if (!isValidCoordinate(m.lat_deg, m.lon_deg)) return null;
            const pos = plotState.toSvg(m.lat_deg, m.lon_deg);
            const isWp = m.kind === 'waypoint';
            return (
              <g key={m.id} transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}>
                <circle
                  r="8"
                  fill={isWp ? 'var(--color-accent-hover)' : 'var(--color-soft-pink)'}
                  stroke="var(--color-ink)"
                  strokeWidth="1.5"
                />
                <text
                  x="0"
                  y="3.5"
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill={isWp ? 'var(--color-on-solid)' : 'var(--color-ink)'}
                >
                  {isWp ? 'W' : 'M'}
                </text>
                <text x="11" y="4" fontSize="11" fontWeight="600" fill="var(--color-ink)">
                  {m.label}
                </text>
              </g>
            );
          })}

          {/* Destination pin (reference only) */}
          {destSvg && (
            <g transform={`translate(${destSvg.x.toFixed(1)}, ${destSvg.y.toFixed(1)})`}>
              <circle
                r="9"
                fill="var(--color-warning-border-strong)"
                stroke="var(--color-ink)"
                strokeWidth="1.5"
              />
              <text x="0" y="3.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--color-on-solid)">
                D
              </text>
              <text x="0" y="-13" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-warning-ink-strong)">
                Destination
              </text>
            </g>
          )}

          {/* Rover marker + heading arrow (hidden on no_fix / unavailable / disconnected) */}
          {roverSvg && (
            <g
              data-testid="grid-rover-marker"
              transform={`translate(${roverSvg.x.toFixed(1)}, ${roverSvg.y.toFixed(1)})`}
            >
              <circle
                r="14"
                fill={isStale ? 'var(--color-badge-stale-bg)' : 'var(--color-soft-purple)'}
                stroke={isStale ? 'var(--color-stale-border)' : 'var(--color-accent)'}
                strokeWidth="1.5"
                opacity="0.9"
              />
              {typeof headingDeg === 'number' && Number.isFinite(headingDeg) ? (
                <g transform={`rotate(${headingDeg})`}>
                  <polygon
                    points="0,-16 7,7 0,3 -7,7"
                    fill={isStale ? 'var(--color-stale-border)' : 'var(--color-accent)'}
                    stroke="var(--color-surface)"
                    strokeWidth="1.5"
                  />
                </g>
              ) : (
                <circle
                  r="7"
                  fill={isStale ? 'var(--color-stale-border)' : 'var(--color-accent)'}
                  stroke="var(--color-surface)"
                  strokeWidth="2"
                />
              )}
            </g>
          )}

          {/* Scale Bar */}
          <g transform={`translate(14, ${H - 22})`}>
            <line x1="0" y1="6" x2={plotState.barPx} y2="6" stroke="var(--color-ink)" strokeWidth="2" />
            <line x1="0" y1="2" x2="0" y2="10" stroke="var(--color-ink)" strokeWidth="2" />
            <line x1={plotState.barPx} y1="2" x2={plotState.barPx} y2="10" stroke="var(--color-ink)" strokeWidth="2" />
            <text x="0" y="-2" fontSize="10" fontWeight="600" fill="var(--color-ink-muted)">
              Scale: {formatDistanceMeters(plotState.barM)} · {zoom.toFixed(1)}×
            </text>
          </g>

          <text x={W - 14} y={H - 16} textAnchor="end" fontSize="10" fill="var(--color-ink-muted)">
            Origin: {plotState.originLat.toFixed(5)}°, {plotState.originLon.toFixed(5)}°
          </text>
        </svg>

        {/* Accessible zoom & recenter controls (>= 44 px touch targets) */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border bg-surface-subtle px-2.5 py-2">
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out grid"
            className="sx-btn-secondary sx-btn-compact min-h-11 min-w-11 px-3 text-[13px]"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in grid"
            className="sx-btn-secondary sx-btn-compact min-h-11 min-w-11 px-3 text-[13px]"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-3 text-[13px]"
          >
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
            Reset View
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
        <span>Plain coordinate grid — no external map tiles loaded or saved offline. Pinch or use +/− to zoom.</span>
        <span className="inline-flex flex-wrap items-center gap-3">
          {showRoverMarker && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
              Rover
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-chart-4" aria-hidden="true" />
            Trail ({trailSvg.length})
          </span>
          {showHistoryOverlay && histSvg.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-badge-live-ink" aria-hidden="true" />
              {historyIsSimulated ? 'Simulated' : 'Recorded'} ({histSvg.length})
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-ink bg-soft-pink" aria-hidden="true" />
            Pins ({(markers || []).length})
          </span>
        </span>
      </div>
    </div>
  );
}
