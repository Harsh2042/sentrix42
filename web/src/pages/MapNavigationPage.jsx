import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClockAlert,
  CloudOff,
  Compass,
  Crosshair,
  HelpCircle,
  MapPin,
  Navigation,
  Plus,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  useRoverConnection,
} from '../context/RoverConnectionContext';
import {
  EmptyBox,
  ErrorBox,
  StaleBox,
  UnavailableBox,
} from '../components/StateBox';
import {
  compassDirection,
  formatFixType,
  hasValidGpsFix,
  haversineMeters,
  hdopQualityLabel,
  isValidCoordinate,
  projectToMeters,
} from '../lib/geo';

const MAX_MARKERS = 20;

function markerStorageKey(isSimulated) {
  return isSimulated
    ? 'sentrix.map.markers.sim.v1'
    : 'sentrix.map.markers.real.v1';
}

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
}

function formatCoord(val) {
  return typeof val === 'number' && Number.isFinite(val) ? `${val.toFixed(6)}°` : 'Unavailable';
}

function formatMeters(m) {
  if (typeof m !== 'number' || !Number.isFinite(m)) return 'Unavailable';
  if (m >= 1000) return `${(m / 1000).toFixed(2)} km`;
  if (m >= 10) return `${Math.round(m)} m`;
  return `${m.toFixed(1)} m`;
}

function loadMarkers(isSimulated) {
  try {
    const raw = window.localStorage.getItem(markerStorageKey(isSimulated));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m) =>
          m &&
          typeof m.id === 'string' &&
          typeof m.label === 'string' &&
          isValidCoordinate(m.lat, m.lon)
      )
      .slice(0, MAX_MARKERS);
  } catch {
    return [];
  }
}

function saveMarkers(list, isSimulated) {
  try {
    window.localStorage.setItem(markerStorageKey(isSimulated), JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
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

const GPS_BADGE_CONFIG = {
  live: { label: 'Live Fix', className: 'sx-badge-live', icon: Navigation },
  simulated: { label: 'Simulated Fix', className: 'sx-badge-lavender', icon: Navigation },
  no_fix: { label: 'No Fix', className: 'sx-badge-stale', icon: AlertTriangle },
  stale: { label: 'Stale', className: 'sx-badge-stale', icon: ClockAlert },
  unknown: { label: 'Unknown', className: 'sx-badge-stale', icon: HelpCircle },
  disconnected: { label: 'Offline', className: 'sx-badge-offline', icon: WifiOff },
  unavailable: { label: 'Unavailable', className: 'border border-border-strong bg-unavailable-bg text-ink-muted', icon: CloudOff },
};

function OfflineCoordinatePlot({
  gps,
  gpsValid,
  headingDeg,
  trail,
  markers,
  isSimulated,
}) {
  const W = 560;
  const H = 340;
  const PAD = 38;

  const plotState = useMemo(() => {
    const pts = [];
    if (gpsValid) pts.push({ lat: gps.lat_deg, lon: gps.lon_deg });
    for (const p of trail) {
      if (isValidCoordinate(p.lat, p.lon)) pts.push({ lat: p.lat, lon: p.lon });
    }
    for (const m of markers) {
      if (isValidCoordinate(m.lat, m.lon)) pts.push({ lat: m.lat, lon: m.lon });
    }
    if (pts.length === 0) return null;

    const originLat = gpsValid ? gps.lat_deg : pts[0].lat;
    const originLon = gpsValid ? gps.lon_deg : pts[0].lon;
    const projected = pts.map((p) => projectToMeters(p.lat, p.lon, originLat, originLon));
    const maxAbsX = Math.max(...projected.map((p) => Math.abs(p.x)), 0);
    const maxAbsY = Math.max(...projected.map((p) => Math.abs(p.y)), 0);
    // Minimum 20 m half-span so stationary rover sits clearly centered.
    const span = Math.max(20, maxAbsX * 1.25, maxAbsY * 1.25);

    const innerW = W - PAD * 2;
    const innerH = H - PAD * 2;
    const halfDraw = Math.min(innerW, innerH) / 2;
    const cx = W / 2;
    const cy = H / 2;
    const scale = halfDraw / span;

    const toSvg = (lat, lon) => {
      const m = projectToMeters(lat, lon, originLat, originLon);
      return { x: cx + m.x * scale, y: cy - m.y * scale };
    };

    // Nice round scale bar targeting ~70-120 px width.
    const rawBarM = (90 / scale);
    const niceSteps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const barM = niceSteps.find((s) => s >= rawBarM) || Math.round(rawBarM);
    const barPx = Math.min(130, barM * scale);

    return { originLat, originLon, span, cx, cy, halfDraw, toSvg, barM, barPx };
  }, [gps, gpsValid, trail, markers]);

  if (!plotState) {
    return (
      <div className="flex h-72 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border-strong bg-unavailable-bg p-6 text-center">
        <CloudOff className="h-8 w-8 text-ink-muted" aria-hidden="true" />
        <p className="font-display mt-2 text-[18px] font-bold text-ink">
          No valid coordinates to plot
        </p>
        <p className="mt-1 max-w-sm text-[14px] text-ink-muted">
          The coordinate plot activates only when a valid position fix is available. Missing coordinates are never shown as 0, 0.
        </p>
      </div>
    );
  }

  const trailSvg = trail
    .filter((p) => isValidCoordinate(p.lat, p.lon))
    .map((p) => plotState.toSvg(p.lat, p.lon));
  const polylinePoints = trailSvg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const roverSvg = gpsValid ? plotState.toSvg(gps.lat_deg, gps.lon_deg) : null;

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full rounded-2xl border border-border bg-canvas"
        role="img"
        aria-label={`Offline coordinate plot showing ${isSimulated ? 'simulated ' : ''}rover position, ${trailSvg.length} trail points, and ${markers.length} markers`}
      >
        {/* Grid */}
        {[-1, -0.5, 0, 0.5, 1].map((frac) => {
          const x = plotState.cx + frac * plotState.halfDraw;
          const y = plotState.cy + frac * plotState.halfDraw;
          return (
            <g key={frac}>
              <line
                x1={x}
                y1={plotState.cy - plotState.halfDraw}
                x2={x}
                y2={plotState.cy + plotState.halfDraw}
                stroke="var(--color-border)"
                strokeDasharray={frac === 0 ? undefined : '4 4'}
                strokeWidth={frac === 0 ? 1.2 : 1}
              />
              <line
                x1={plotState.cx - plotState.halfDraw}
                y1={y}
                x2={plotState.cx + plotState.halfDraw}
                y2={y}
                stroke="var(--color-border)"
                strokeDasharray={frac === 0 ? undefined : '4 4'}
                strokeWidth={frac === 0 ? 1.2 : 1}
              />
            </g>
          );
        })}

        {/* Compass North indicator */}
        <g transform={`translate(${W - 36}, 32)`}>
          <circle cx="0" cy="0" r="18" fill="var(--color-surface)" stroke="var(--color-border)" />
          <polygon points="0,-11 4,-1 -4,-1" fill="var(--color-accent)" />
          <text x="0" y="10" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-ink)">
            N
          </text>
        </g>

        {/* Simulated watermark inside plot */}
        {isSimulated && (
          <g transform="translate(14, 14)">
            <rect width="92" height="22" rx="11" fill="var(--color-soft-purple)" stroke="var(--color-soft-purple-border)" />
            <text x="46" y="15" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-accent-pressed)">
              SIMULATED
            </text>
          </g>
        )}

        {/* Trail polyline */}
        {trailSvg.length >= 2 && (
          <polyline
            points={polylinePoints}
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
            opacity="0.8"
          />
        ))}

        {/* Markers / Waypoints */}
        {markers.map((m) => {
          const pos = plotState.toSvg(m.lat, m.lon);
          return (
            <g key={m.id} transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}>
              <circle r="7" fill="var(--color-soft-pink)" stroke="var(--color-ink)" strokeWidth="1.5" />
              <circle r="2.5" fill="var(--color-ink)" />
              <text
                x="10"
                y="4"
                fontSize="11"
                fontWeight="600"
                fill="var(--color-ink)"
              >
                {m.label}
              </text>
            </g>
          );
        })}

        {/* Current Rover Marker + Heading Arrow */}
        {roverSvg && (
          <g transform={`translate(${roverSvg.x.toFixed(1)}, ${roverSvg.y.toFixed(1)})`}>
            <circle r="13" fill="var(--color-soft-purple)" opacity="0.85" />
            {typeof headingDeg === 'number' && Number.isFinite(headingDeg) ? (
              <g transform={`rotate(${headingDeg})`}>
                <polygon points="0,-16 7,7 0,3 -7,7" fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth="1.5" />
              </g>
            ) : (
              <circle r="7" fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth="2" />
            )}
          </g>
        )}

        {/* Scale Bar */}
        <g transform={`translate(16, ${H - 22})`}>
          <line x1="0" y1="6" x2={plotState.barPx} y2="6" stroke="var(--color-ink)" strokeWidth="2" />
          <line x1="0" y1="2" x2="0" y2="10" stroke="var(--color-ink)" strokeWidth="2" />
          <line x1={plotState.barPx} y1="2" x2={plotState.barPx} y2="10" stroke="var(--color-ink)" strokeWidth="2" />
          <text x="0" y="-1" fontSize="10" fontWeight="600" fill="var(--color-ink-muted)">
            Scale: {formatMeters(plotState.barM)}
          </text>
        </g>

        <text
          x={W - 16}
          y={H - 16}
          textAnchor="end"
          fontSize="10"
          fill="var(--color-ink-muted)"
        >
          Center: {plotState.originLat.toFixed(5)}°, {plotState.originLon.toFixed(5)}°
        </text>
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
        <span>Offline coordinate plot — no external map tiles loaded.</span>
        <span className="inline-flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
            Rover
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-chart-4" aria-hidden="true" />
            Trail ({trailSvg.length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-ink bg-soft-pink" aria-hidden="true" />
            Markers ({markers.length})
          </span>
        </span>
      </div>
    </div>
  );
}

export function MapNavigationPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const conn = useRoverConnection();
  const canEditMarkers = user?.role === 'Admin' || user?.role === 'Operator';

  const [markers, setMarkers] = useState(() => loadMarkers(conn.isSimulated));
  useEffect(() => {
    setMarkers(loadMarkers(conn.isSimulated));
  }, [conn.isSimulated]);
  const [markerLabel, setMarkerLabel] = useState('');
  const [markerLat, setMarkerLat] = useState('');
  const [markerLon, setMarkerLon] = useState('');
  const [markerError, setMarkerError] = useState(null);
  const [confirmClearMarkers, setConfirmClearMarkers] = useState(false);

  const sensorMeta = conn.getStreamMeta('sensors');
  const gpsMeta = conn.getSensorMeta('gps');
  const disconnected =
    conn.connectionState !== 'connected' || conn.roverLinkState !== 'connected';

  const gps = sensorMeta.entry?.data?.gps || null;
  const imuYaw = sensorMeta.entry?.data?.imu?.yaw_deg ?? null;
  const gpsHasCoords = hasValidGpsFix(gps);
  const trail = conn.history.gpsTrail || [];

  let gpsState = 'unavailable';
  if (disconnected) gpsState = 'disconnected';
  else if (!gps || !gpsMeta.entry) gpsState = 'unavailable';
  else if (gpsMeta.freshnessUnknown) gpsState = 'unknown';
  else if (gpsMeta.stale) gpsState = 'stale';
  else if (!gpsHasCoords) gpsState = 'no_fix';
  else gpsState = conn.isSimulated ? 'simulated' : 'live';

  const badge = GPS_BADGE_CONFIG[gpsState] || GPS_BADGE_CONFIG.unavailable;
  const BadgeIcon = badge.icon;

  const gpsValidAndFresh =
    (gpsState === 'live' || gpsState === 'simulated') && gpsHasCoords;

  const gpsHeading =
    typeof gps?.heading_deg === 'number' && Number.isFinite(gps.heading_deg)
      ? gps.heading_deg
      : null;
  const effectiveHeading =
    gpsHeading !== null
      ? gpsHeading
      : typeof imuYaw === 'number' && Number.isFinite(imuYaw)
        ? imuYaw
        : null;
  const headingSource =
    gpsHeading !== null
      ? 'GPS heading'
      : effectiveHeading !== null
        ? 'IMU compass'
        : null;

  const lastUpdatedText = gpsMeta.displayTimestamp
    ? `${formatLocalTime(gpsMeta.displayTimestamp)} (${formatAge(gpsMeta.ageMs)})${gpsMeta.clockIsUptime && gpsMeta.rawTimestamp != null ? ` · uptime ${(gpsMeta.rawTimestamp / 1000).toFixed(1)} s` : ''}`
    : 'Unknown';

  function handleUseCurrentPosition() {
    if (!gpsValidAndFresh) return;
    setMarkerLat(gps.lat_deg.toFixed(6));
    setMarkerLon(gps.lon_deg.toFixed(6));
    setMarkerError(null);
  }

  function handleAddMarker(e) {
    e.preventDefault();
    if (!canEditMarkers) return;
    setMarkerError(null);
    if (!gpsValidAndFresh) {
      setMarkerError('Markers can only be added while a valid, fresh position fix is active.');
      return;
    }
    const label = markerLabel.trim();
    if (!label || label.length > 40) {
      setMarkerError('Enter a marker label (1–40 characters).');
      return;
    }
    const lat = Number(markerLat);
    const lon = Number(markerLon);
    if (!isValidCoordinate(lat, lon)) {
      setMarkerError('Enter valid latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }
    if (markers.length >= MAX_MARKERS) {
      setMarkerError(`Maximum of ${MAX_MARKERS} saved markers reached.`);
      return;
    }
    const next = [
      ...markers,
      {
        id: `mk-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        label,
        lat: Number(lat.toFixed(6)),
        lon: Number(lon.toFixed(6)),
        simulated: conn.isSimulated,
        createdAt: Date.now(),
      },
    ];
    setMarkers(next);
    saveMarkers(next, conn.isSimulated);
    setMarkerLabel('');
    setMarkerLat('');
    setMarkerLon('');
  }

  function handleRemoveMarker(id) {
    const next = markers.filter((m) => m.id !== id);
    setMarkers(next);
    saveMarkers(next, conn.isSimulated);
  }

  function handleClearAllMarkers() {
    setMarkers([]);
    saveMarkers([], conn.isSimulated);
    setConfirmClearMarkers(false);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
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
              <span
                data-testid="gps-state-badge"
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${badge.className}`}
              >
                <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {badge.label}
              </span>
            </div>
            <p className="text-[15px] text-ink-muted">
              Position, heading, movement trail, and reference markers (hardware-dependent).
            </p>
          </div>
        </div>
      </header>

      {/* Honesty notice — never claim simulated location as live or promise autonomous driving */}
      <div className="sx-card-purple flex flex-wrap items-start justify-between gap-3 p-4 text-[14px] text-ink">
        <div className="space-y-1">
          <p className="sx-section-label">Location Notice</p>
          <p className="font-medium">
            {conn.isSimulated
              ? 'Simulated position — not a real GPS location. '
              : ''}
            Autonomous navigation and route following are future features and are turned off. Indoor mapping requires a separate localization system not yet installed.
          </p>
        </div>
        {conn.isSimulated && (
          <span className="sx-badge-lavender px-3 py-1 text-[12px] font-semibold">
            Simulated Data
          </span>
        )}
      </div>

      {/* State Alerts */}
      {gpsState === 'disconnected' && (
        <ErrorBox
          compact
          title="Connection offline"
          description="Rover or server link is disconnected. Live position updates have stopped."
        />
      )}
      {gpsState === 'unavailable' && (
        <UnavailableBox
          compact
          title="GPS unavailable"
          description="No GPS receiver is installed or reporting coordinates yet."
        />
      )}
      {gpsState === 'unknown' && (
        <StaleBox
          compact
          title="GPS freshness unknown"
          description="Sample time is missing, so freshness cannot be verified."
          lastUpdated="Unknown"
        />
      )}
      {gpsState === 'stale' && (
        <StaleBox
          compact
          title="GPS data is stale"
          description={`No fresh GPS update received within ${(gpsMeta.staleAfterMs ?? 3000) / 1000} seconds.`}
          lastUpdated={lastUpdatedText}
        />
      )}
      {gpsState === 'no_fix' && (
        <StaleBox
          compact
          title="Waiting for GPS fix"
          description="GPS receiver is reporting no valid position fix yet. Coordinates are hidden rather than showing 0, 0."
          lastUpdated={lastUpdatedText}
        />
      )}

      {/* Main layout: Coordinate Plot + Readings */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Offline Plot Card */}
        <section aria-label="Coordinate plot" className="sx-card p-5 space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Position Map</p>
              <h2 className="font-display text-[22px] font-bold text-ink">
                Coordinate Plot
              </h2>
            </div>
            <button
              type="button"
              disabled={trail.length === 0}
              onClick={() => conn.clearGpsTrail()}
              className="sx-btn-secondary sx-btn-compact min-h-11 gap-2 px-4 text-[13px]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Clear Trail
            </button>
          </div>

          <OfflineCoordinatePlot
            isSimulated={conn.isSimulated}
            gps={gps}
            gpsValid={gpsHasCoords && gpsState !== 'disconnected' && gpsState !== 'unavailable'}
            headingDeg={effectiveHeading}
            trail={trail}
            markers={markers}
          />
        </section>

        {/* GPS Readings Card */}
        <section aria-label="Position readings" className="sx-card p-5 space-y-4 xl:col-span-5">
          <div>
            <p className="sx-section-label">Position Details</p>
            <h2 className="font-display text-[22px] font-bold text-ink">
              GPS &amp; Heading
            </h2>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-[14px]">
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Latitude</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink tabular-nums">
                {gpsHasCoords ? formatCoord(gps.lat_deg) : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Longitude</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink tabular-nums">
                {gpsHasCoords ? formatCoord(gps.lon_deg) : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Fix Quality</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink">
                {gps ? formatFixType(gps.fix_type) : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Satellites</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink tabular-nums">
                {typeof gps?.satellites === 'number' ? gps.satellites : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">HDOP</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink tabular-nums">
                {typeof gps?.hdop === 'number'
                  ? `${gps.hdop} (${hdopQualityLabel(gps.hdop)})`
                  : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Altitude</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink tabular-nums">
                {typeof gps?.alt_m === 'number' ? `${gps.alt_m} m` : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Ground Speed</dt>
              <dd className="font-display mt-1 text-[16px] font-bold text-ink tabular-nums">
                {typeof gps?.speed_mps === 'number' ? `${gps.speed_mps} m/s` : 'Unavailable'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Heading</dt>
              <dd className="font-display mt-1 flex items-center gap-1.5 text-[16px] font-bold text-ink tabular-nums">
                <Compass className="h-4 w-4 text-accent" aria-hidden="true" />
                {effectiveHeading !== null
                  ? `${Math.round(effectiveHeading)}° ${compassDirection(effectiveHeading)}`
                  : 'Unavailable'}
              </dd>
              {headingSource && (
                <p className="mt-0.5 text-[11px] text-ink-muted">{headingSource}</p>
              )}
            </div>
          </dl>

          <p className="border-t border-border pt-3 text-[12px] text-ink-muted tabular-nums">
            Fix age: {typeof gps?.fix_age_ms === 'number' ? `${gps.fix_age_ms} ms` : 'Unavailable'} · Last updated: {lastUpdatedText}
          </p>
        </section>
      </div>

      {/* Reference Markers / Waypoints + Position History */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section aria-label="Markers and waypoints" className="sx-card p-6 space-y-4 xl:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="sx-section-label">Reference Pins</p>
              <h2 className="font-display text-[22px] font-bold text-ink">
                Markers &amp; Waypoints ({markers.length})
              </h2>
              <p className="text-[13px] text-ink-muted">
                Saved locally in this browser for reference only — never sent to the rover.
              </p>
            </div>
            {canEditMarkers && markers.length > 0 && !confirmClearMarkers && (
              <button
                type="button"
                onClick={() => setConfirmClearMarkers(true)}
                className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
              >
                Clear All
              </button>
            )}
            {canEditMarkers && confirmClearMarkers && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearAllMarkers}
                  className="inline-flex min-h-11 items-center rounded-full bg-danger-solid px-4 py-2 text-[13px] font-semibold text-on-solid cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearMarkers(false)}
                  className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {canEditMarkers ? (
            <form onSubmit={handleAddMarker} className="sx-card-pink space-y-3 p-4">
              {markerError && <ErrorBox compact title="Marker not added" description={markerError} />}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <label htmlFor="map-mk-label" className="sx-section-label block">
                    Marker Label
                  </label>
                  <input
                    id="map-mk-label"
                    type="text"
                    maxLength={40}
                    disabled={!gpsValidAndFresh}
                    value={markerLabel}
                    onChange={(e) => setMarkerLabel(e.target.value)}
                    placeholder="e.g., Gate Check"
                    className="mt-1 w-full border border-border-strong bg-surface px-3 py-2 text-[14px] text-ink disabled:cursor-not-allowed disabled:bg-accent-disabled-bg disabled:text-ink-muted"
                  />
                </div>
                <div>
                  <label htmlFor="map-mk-lat" className="sx-section-label block">
                    Latitude
                  </label>
                  <input
                    id="map-mk-lat"
                    type="number"
                    step="any"
                    min={-90}
                    max={90}
                    disabled={!gpsValidAndFresh}
                    value={markerLat}
                    onChange={(e) => setMarkerLat(e.target.value)}
                    placeholder="28.613900"
                    className="mt-1 w-full border border-border-strong bg-surface px-3 py-2 text-[14px] text-ink disabled:cursor-not-allowed disabled:bg-accent-disabled-bg disabled:text-ink-muted"
                  />
                </div>
                <div>
                  <label htmlFor="map-mk-lon" className="sx-section-label block">
                    Longitude
                  </label>
                  <input
                    id="map-mk-lon"
                    type="number"
                    step="any"
                    min={-180}
                    max={180}
                    disabled={!gpsValidAndFresh}
                    value={markerLon}
                    onChange={(e) => setMarkerLon(e.target.value)}
                    placeholder="77.209000"
                    className="mt-1 w-full border border-border-strong bg-surface px-3 py-2 text-[14px] text-ink disabled:cursor-not-allowed disabled:bg-accent-disabled-bg disabled:text-ink-muted"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={!gpsValidAndFresh}
                    onClick={handleUseCurrentPosition}
                    className="min-h-11 w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-soft-pink-border bg-surface px-3 py-2 text-[13px] font-semibold text-ink hover:bg-soft-purple/40 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <Crosshair className="h-4 w-4" aria-hidden="true" />
                    Use Current
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="submit"
                  disabled={!gpsValidAndFresh}
                  className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Marker
                </button>
                {!gpsValidAndFresh && (
                  <p className="text-[12px] text-ink-muted">
                    Requires a valid, fresh position fix.
                  </p>
                )}
              </div>
            </form>
          ) : (
            <p className="text-[13px] text-ink-muted">
              Read-only view for role <strong className="text-ink">{user?.role || 'Unknown'}</strong>. Only Operator or Admin can manage markers.
            </p>
          )}

          {markers.length === 0 ? (
            <EmptyBox
              compact
              title="No markers saved"
              description="Add a reference pin when a valid position fix is active."
            />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {markers.map((m) => {
                const dist = gpsValidAndFresh
                  ? haversineMeters(gps.lat_deg, gps.lon_deg, m.lat, m.lon)
                  : null;
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                        <MapPin className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                        <span>{m.label}</span>
                        {m.simulated && (
                          <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">
                            Simulated
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        {formatCoord(m.lat)}, {formatCoord(m.lon)}
                        {dist !== null ? ` · ${formatMeters(dist)} away` : ''}
                      </p>
                    </div>
                    {canEditMarkers && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMarker(m.id)}
                        aria-label={`Remove marker ${m.label}`}
                        className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
                      >
                        Remove
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-label="Position history" className="sx-card p-6 space-y-4 xl:col-span-6">
          <div>
            <p className="sx-section-label">Movement Trail</p>
            <h2 className="font-display text-[22px] font-bold text-ink">
              Position History ({trail.length})
            </h2>
            <p className="text-[13px] text-ink-muted">
              Latest valid fixes collected in this session (up to 40 points).
            </p>
          </div>

          {trail.length === 0 ? (
            <EmptyBox
              compact
              title="No position history yet"
              description="Valid GPS readings will appear here as they arrive."
            />
          ) : (
            <>
              <div className="space-y-2.5 md:hidden" aria-label="Position history cards">
                {[...trail].reverse().map((pt, idx) => (
                  <article key={`${pt.t}-${idx}`} className="rounded-xl border border-border bg-surface-subtle p-3 text-[12px] tabular-nums space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{pt.lat.toFixed(5)}°, {pt.lon.toFixed(5)}°</span>
                      <span className="text-ink-muted">{formatLocalTime(pt.t)}</span>
                    </div>
                    <p className="text-ink-muted">
                      {formatFixType(pt.fixType)} · {pt.satellites ?? 'Unknown'} sats · {pt.speed !== null ? `${pt.speed} m/s` : 'Unknown'}
                    </p>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                <table className="w-full min-w-[460px] border-collapse text-left text-[13px]">
                  <thead className="bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    <tr>
                      <th className="border-b border-border px-3 py-2">Time</th>
                      <th className="border-b border-border px-3 py-2">Coordinates</th>
                      <th className="border-b border-border px-3 py-2">Fix</th>
                      <th className="border-b border-border px-3 py-2">Sats</th>
                      <th className="border-b border-border px-3 py-2">Speed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {[...trail].reverse().map((pt, idx) => (
                      <tr key={`${pt.t}-${idx}`}>
                        <td className="whitespace-nowrap px-3 py-2 text-ink-muted">
                          {formatLocalTime(pt.t)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-ink">
                          {pt.lat.toFixed(5)}°, {pt.lon.toFixed(5)}°
                        </td>
                        <td className="px-3 py-2 text-ink">{formatFixType(pt.fixType)}</td>
                        <td className="px-3 py-2 text-ink">{pt.satellites ?? 'Unknown'}</td>
                        <td className="px-3 py-2 text-ink">
                          {pt.speed !== null ? `${pt.speed} m/s` : 'Unknown'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
