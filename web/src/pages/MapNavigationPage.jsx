import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ClockAlert,
  CloudOff,
  Compass,
  Crosshair,
  HelpCircle,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRoverConnection } from '../context/RoverConnectionContext';
import {
  EmptyBox,
  ErrorBox,
  StaleBox,
  UnavailableBox,
} from '../components/StateBox';
import { GoogleMapView } from '../components/GoogleMapView';
import { PlainGridMap } from '../components/PlainGridMap';
import {
  bearingDegrees,
  compassDirection,
  formatDistanceMeters,
  formatFixType,
  hasValidGpsFix,
  haversineMeters,
  hdopQualityLabel,
  isValidCoordinate,
  shouldAppendGpsPoint,
} from '../lib/geo';
import {
  getGoogleMapsConfig,
  loadGoogleMapsLibraries,
  resetGoogleMapsLoader,
  subscribeGoogleMapsAuthFailure,
} from '../lib/googleMapsLoader';

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatUtcTimestamp(isoOrMs) {
  if (!isoOrMs) return 'Unknown';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)} UTC`;
}

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
}

function formatCoord(val) {
  return typeof val === 'number' && Number.isFinite(val) ? `${val.toFixed(6)}°` : 'Unavailable';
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
  no_fix: { label: 'No fix', className: 'sx-badge-stale', icon: AlertTriangle },
  stale: { label: 'Stale', className: 'sx-badge-stale', icon: ClockAlert },
  unknown: { label: 'Unknown', className: 'sx-badge-stale', icon: HelpCircle },
  disconnected: { label: 'Offline', className: 'sx-badge-offline', icon: WifiOff },
  unavailable: {
    label: 'Unavailable',
    className: 'border border-border-strong bg-unavailable-bg text-ink-muted',
    icon: CloudOff,
  },
};

export function MapNavigationPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const conn = useRoverConnection();
  const isAdmin = user?.role === 'Admin';
  const canEditMarkers = user?.role === 'Admin' || user?.role === 'Operator';

  // Map engine state: reads Admin-configured Google Maps key from /api/map/config (falls back to web/.env).
  const [serverMapsKey, setServerMapsKey] = useState(null);
  const [mapConfigLoaded, setMapConfigLoaded] = useState(false);
  const [preferPlainGrid, setPreferPlainGrid] = useState(false);
  const [mapsStatus, setMapsStatus] = useState('loading');
  const [mapsBundle, setMapsBundle] = useState(null);
  const [mapsFallbackReason, setMapsFallbackReason] = useState(null);
  const [mapsRetryToken, setMapsRetryToken] = useState(0);
  const mapsCfg = getGoogleMapsConfig(serverMapsKey || '');

  // Active enabled GPS source from Device Management (/api/map/gps).
  const [activeGpsCfg, setActiveGpsCfg] = useState(null);
  const [externalTrail, setExternalTrail] = useState([]);

  // Reference destination (local UI only — never sent to rover).
  const [destination, setDestination] = useState(null);

  // Server-backed markers & waypoints (Admin/Operator edit; Viewer read-only).
  const [markers, setMarkers] = useState([]);
  const [markersLoading, setMarkersLoading] = useState(true);
  const [markersError, setMarkersError] = useState(null);
  const [markerLabel, setMarkerLabel] = useState('');
  const [markerKind, setMarkerKind] = useState('marker');
  const [markerLat, setMarkerLat] = useState('');
  const [markerLon, setMarkerLon] = useState('');
  const [markerFormError, setMarkerFormError] = useState(null);
  const [markerSubmitting, setMarkerSubmitting] = useState(false);

  // Server-backed position history with UTC date filter.
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [historyData, setHistoryData] = useState({
    isSimulated: conn.isSimulated,
    routeLabel: conn.isSimulated ? 'Simulated' : 'Recorded',
    totalMatching: 0,
    dates: [],
    points: [],
  });
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(null);
  const [showHistoryOverlay, setShowHistoryOverlay] = useState(true);

  // Admin-only simulator GPS test feedback.
  const [simBusy, setSimBusy] = useState(false);
  const [simError, setSimError] = useState(null);
  const [simGpsStatus, setSimGpsStatus] = useState(null);

  // Fetch browser-side Google Maps config (Admin-saved key in Device Management overrides web/.env).
  useEffect(() => {
    let active = true;
    fetch('/api/map/config', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active) return;
        setServerMapsKey(d?.googleMapsApiKey || null);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setMapConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [mapsRetryToken]);

  // Poll active enabled GPS source from Device Management (no URL/token returned).
  const fetchActiveGps = useCallback(async () => {
    try {
      const res = await fetch('/api/map/gps', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return;
      const d = await res.json();
      setActiveGpsCfg(d);
      if (d?.sourceType === 'external_api' && d?.gps && hasValidGpsFix(d.gps)) {
        const ts = d.lastUpdatedAt || Date.now();
        setExternalTrail((prev) => {
          const last = prev[prev.length - 1] || null;
          if (!shouldAppendGpsPoint(last, d.gps.lat_deg, d.gps.lon_deg, ts)) return prev;
          return [
            ...prev,
            {
              t: ts,
              lat: d.gps.lat_deg,
              lon: d.gps.lon_deg,
              alt: d.gps.alt_m ?? null,
              heading: d.gps.heading_deg ?? null,
              speed: d.gps.speed_mps ?? null,
              fixType: d.gps.fix_type,
              hdop: d.gps.hdop ?? null,
              satellites: d.gps.satellites ?? null,
            },
          ].slice(-40);
        });
      }
    } catch {
      // keep previous state on transient fetch error
    }
  }, []);

  useEffect(() => {
    fetchActiveGps();
    const timer = setInterval(fetchActiveGps, 2000);
    return () => clearInterval(timer);
  }, [fetchActiveGps]);

  // Load Google Maps dynamically only when configured and online.
  useEffect(() => {
    let active = true;
    if (preferPlainGrid || !mapConfigLoaded) {
      return () => {
        active = false;
      };
    }

    setMapsStatus('loading');
    loadGoogleMapsLibraries(serverMapsKey || '').then((res) => {
      if (!active) return;
      if (res.ok) {
        setMapsBundle(res);
        setMapsStatus('ready');
        setMapsFallbackReason(null);
      } else {
        setMapsBundle(null);
        setMapsStatus('fallback');
        setMapsFallbackReason(res.message);
      }
    });

    return () => {
      active = false;
    };
  }, [preferPlainGrid, mapConfigLoaded, serverMapsKey, mapsRetryToken]);

  // Switch cleanly to plain grid if the browser loses internet or key fails auth while viewing the map.
  useEffect(() => {
    function handleOffline() {
      setMapsBundle(null);
      setMapsStatus('fallback');
      setMapsFallbackReason('No internet connection. Showing plain coordinate grid (tiles are never cached offline).');
    }
    const unsubAuth = subscribeGoogleMapsAuthFailure((err) => {
      setMapsBundle(null);
      setMapsStatus('fallback');
      setMapsFallbackReason(err.message);
    });
    window.addEventListener('offline', handleOffline);
    return () => {
      unsubAuth();
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleMapsFallback = useCallback((_reason, message) => {
    setMapsBundle(null);
    setMapsStatus('fallback');
    setMapsFallbackReason(
      message || 'Google Maps could not be loaded. Showing plain coordinate grid.'
    );
  }, []);

  function handleRetryGoogleMaps() {
    resetGoogleMapsLoader();
    setPreferPlainGrid(false);
    setMapsFallbackReason(null);
    setMapsRetryToken((t) => t + 1);
  }

  const fetchMarkers = useCallback(async () => {
    try {
      const res = await fetch(`/api/map/markers?simulated=${conn.isSimulated}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setMarkersError(d.error || 'Could not load saved markers.');
        return;
      }
      const data = await res.json();
      setMarkers(Array.isArray(data.markers) ? data.markers : []);
      setMarkersError(null);
    } catch {
      setMarkersError('Server unreachable while loading markers.');
    } finally {
      setMarkersLoading(false);
    }
  }, [conn.isSimulated]);

  const fetchHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('simulated', String(conn.isSimulated));
      params.set('limit', '200');
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      const res = await fetch(`/api/map/history?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setHistoryError(d.error || 'Could not load position history.');
        return;
      }
      const data = await res.json();
      setHistoryData({
        isSimulated: Boolean(data.isSimulated),
        routeLabel: data.routeLabel || (data.isSimulated ? 'Simulated' : 'Recorded'),
        totalMatching: Number(data.totalMatching || 0),
        dates: Array.isArray(data.dates) ? data.dates : [],
        points: Array.isArray(data.points) ? data.points : [],
      });
      setHistoryError(null);
    } catch {
      setHistoryError('Server unreachable while loading position history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [conn.isSimulated, dateFrom, dateTo]);

  useEffect(() => {
    fetchMarkers();
  }, [fetchMarkers]);

  useEffect(() => {
    fetchHistory();
    const timer = setInterval(fetchHistory, 10000);
    return () => clearInterval(timer);
  }, [fetchHistory]);

  // Keep Admin simulator status indicator synced when simulated.
  useEffect(() => {
    if (!isAdmin || !conn.isSimulated) return;
    fetch('/api/sim/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setSimGpsStatus({
            gpsMode: d.gpsMode || 'ok',
            stopped: Boolean(d.stoppedSensors?.gps),
          });
        }
      })
      .catch(() => {});
  }, [isAdmin, conn.isSimulated]);

  // Derive honest GPS state from the enabled GPS source (Rover ESP32 WS or server-polled External API).
  const usingExternalGps = activeGpsCfg?.enabled && activeGpsCfg?.sourceType === 'external_api';
  const noGpsSourceEnabled = activeGpsCfg !== null && activeGpsCfg.enabled === false;
  const sensorMeta = conn.getStreamMeta('sensors');
  const gpsMeta = conn.getSensorMeta('gps');
  const disconnected =
    !usingExternalGps &&
    (conn.connectionState !== 'connected' || conn.roverLinkState !== 'connected');

  const gps = noGpsSourceEnabled
    ? null
    : usingExternalGps
      ? activeGpsCfg.gps || null
      : sensorMeta.entry?.data?.gps || null;
  const imuYaw = usingExternalGps ? null : (sensorMeta.entry?.data?.imu?.yaw_deg ?? null);
  const gpsHasCoords = hasValidGpsFix(gps);
  const trail = usingExternalGps ? externalTrail : (conn.history.gpsTrail || []);
  const effectiveIsSimulated = usingExternalGps
    ? Boolean(activeGpsCfg.simulated)
    : conn.isSimulated;

  let gpsState = 'unavailable';
  if (noGpsSourceEnabled) gpsState = 'unavailable';
  else if (usingExternalGps) {
    if (activeGpsCfg.state === 'error' || activeGpsCfg.state === 'offline') gpsState = 'disconnected';
    else if (!gps) gpsState = 'unavailable';
    else if (activeGpsCfg.stale) gpsState = 'stale';
    else if (!gpsHasCoords) gpsState = 'no_fix';
    else gpsState = activeGpsCfg.simulated ? 'simulated' : 'live';
  } else if (disconnected) gpsState = 'disconnected';
  else if (!gps) gpsState = 'unavailable';
  else if (!gpsMeta.entry) gpsState = 'unavailable';
  else if (gpsMeta.freshnessUnknown) gpsState = 'unknown';
  else if (gpsMeta.stale) gpsState = 'stale';
  else if (!gpsHasCoords) gpsState = 'no_fix';
  else gpsState = conn.isSimulated ? 'simulated' : 'live';

  const badge = GPS_BADGE_CONFIG[gpsState] || GPS_BADGE_CONFIG.unavailable;
  const BadgeIcon = badge.icon;

  // NEVER draw a live rover marker when GPS is unavailable, no fix, or disconnected.
  const showRoverMarker =
    gpsHasCoords &&
    gpsState !== 'unavailable' &&
    gpsState !== 'no_fix' &&
    gpsState !== 'disconnected';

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

  const lastUpdatedText = usingExternalGps
    ? activeGpsCfg.lastUpdatedAt
      ? `${formatLocalTime(activeGpsCfg.lastUpdatedAt)} (${formatAge(activeGpsCfg.ageMs)})`
      : 'Unknown'
    : gpsMeta.displayTimestamp
      ? `${formatLocalTime(gpsMeta.displayTimestamp)} (${formatAge(gpsMeta.ageMs)})${gpsMeta.clockIsUptime && gpsMeta.rawTimestamp != null ? ` · uptime ${(gpsMeta.rawTimestamp / 1000).toFixed(1)} s` : ''}`
      : 'Unknown';

  const destinationDistanceM =
    showRoverMarker && destination && isValidCoordinate(gps.lat_deg, gps.lon_deg)
      ? haversineMeters(gps.lat_deg, gps.lon_deg, destination.lat_deg, destination.lon_deg)
      : null;
  const destinationBearingDeg =
    showRoverMarker && destination && isValidCoordinate(gps.lat_deg, gps.lon_deg)
      ? bearingDegrees(gps.lat_deg, gps.lon_deg, destination.lat_deg, destination.lon_deg)
      : null;

  const useGoogleMaps = !preferPlainGrid && mapsStatus === 'ready' && Boolean(mapsBundle);

  function handlePickDestination(lat, lon) {
    if (!isValidCoordinate(lat, lon)) return;
    setDestination({
      lat_deg: Number(lat.toFixed(6)),
      lon_deg: Number(lon.toFixed(6)),
    });
  }

  function handleUseCurrentPosition() {
    if (!gpsValidAndFresh) return;
    setMarkerLat(gps.lat_deg.toFixed(6));
    setMarkerLon(gps.lon_deg.toFixed(6));
    setMarkerFormError(null);
  }

  function handleUseDestination() {
    if (!destination) return;
    setMarkerLat(destination.lat_deg.toFixed(6));
    setMarkerLon(destination.lon_deg.toFixed(6));
    setMarkerKind('waypoint');
    setMarkerFormError(null);
  }

  async function handleAddMarker(e) {
    e.preventDefault();
    if (!canEditMarkers) return;
    setMarkerFormError(null);
    const label = markerLabel.trim();
    if (!label || label.length > 40) {
      setMarkerFormError('Enter a label (1–40 characters).');
      return;
    }
    const lat = Number(markerLat);
    const lon = Number(markerLon);
    if (markerLat.trim() === '' || markerLon.trim() === '' || !isValidCoordinate(lat, lon)) {
      setMarkerFormError('Enter valid latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }

    setMarkerSubmitting(true);
    try {
      const res = await fetch('/api/map/markers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          label,
          kind: markerKind,
          lat_deg: lat,
          lon_deg: lon,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMarkerFormError(data.error || 'Could not save marker.');
        return;
      }
      setMarkers(Array.isArray(data.markers) ? data.markers : []);
      setMarkerLabel('');
      setMarkerLat('');
      setMarkerLon('');
    } catch {
      setMarkerFormError('Server unreachable while saving marker.');
    } finally {
      setMarkerSubmitting(false);
    }
  }

  async function handleRemoveMarker(id) {
    if (!canEditMarkers) return;
    setMarkersError(null);
    try {
      const res = await fetch(`/api/map/markers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMarkersError(data.error || 'Could not delete marker.');
        return;
      }
      setMarkers(Array.isArray(data.markers) ? data.markers : markers.filter((m) => m.id !== id));
    } catch {
      setMarkersError('Server unreachable while deleting marker.');
    }
  }

  async function handleSimGpsPreset(patch) {
    if (!isAdmin || !conn.isSimulated) return;
    setSimBusy(true);
    setSimError(null);
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSimError(data.error || 'Simulator update failed.');
        return;
      }
      setSimGpsStatus({
        gpsMode: data.gpsMode || 'ok',
        stopped: Boolean(data.stoppedSensors?.gps),
      });
    } catch {
      setSimError('Simulator API unreachable.');
    } finally {
      setSimBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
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
              Source:{' '}
              <strong className="text-ink">
                {noGpsSourceEnabled
                  ? 'None enabled'
                  : activeGpsCfg?.sourceName
                    ? `${activeGpsCfg.sourceName} (${activeGpsCfg.sourceType === 'external_api' ? 'External API' : 'Rover ESP32'})`
                    : 'Rover ESP32'}
              </strong>{' '}
              · Google Maps with plain coordinate grid fallback.
            </p>
          </div>
        </div>
      </header>

      {/* Honesty notice */}
      <div className="sx-card-purple flex flex-wrap items-start justify-between gap-3 p-4 text-[14px] text-ink">
        <div className="space-y-1">
          <p className="sx-section-label">Location &amp; Safety Notice</p>
          <p className="font-medium">
            {conn.isSimulated
              ? 'Simulated position — not a real GPS location. '
              : ''}
            Autonomous navigation and route following are future features and are turned off. Indoor mapping requires a separate localization system not yet installed. Destinations and waypoints are reference-only and never move the rover. Map tiles are never saved for offline use.
          </p>
        </div>
        <span className={conn.isSimulated ? 'sx-badge-lavender px-3 py-1 text-[12px] font-semibold' : 'sx-badge-live px-3 py-1 text-[12px] font-semibold'}>
          {conn.isSimulated ? 'Simulated' : 'Recorded'}
        </span>
      </div>

      {/* State Alerts */}
      {gpsState === 'disconnected' && (
        <ErrorBox
          compact
          title="Connection offline"
          description="Rover or server link is disconnected. Live position updates have stopped and no live rover marker is shown."
        />
      )}
      {gpsState === 'unavailable' && (
        <UnavailableBox
          compact
          title="GPS unavailable"
          description="No GPS receiver is installed or reporting coordinates yet. Coordinates are shown as Unavailable, never 0, 0."
        />
      )}
      {gpsState === 'unknown' && (
        <StaleBox
          compact
          badgeLabel="Unknown"
          title="GPS freshness unknown"
          description="Sample time is missing, so freshness cannot be verified."
          lastUpdated="Unknown"
        />
      )}
      {gpsState === 'stale' && (
        <StaleBox
          compact
          title="GPS data is Stale"
          description={`No fresh GPS update received within ${(gpsMeta.staleAfterMs ?? 3000) / 1000} seconds.`}
          lastUpdated={lastUpdatedText}
        />
      )}
      {gpsState === 'no_fix' && (
        <StaleBox
          compact
          badgeLabel="No fix"
          title="Waiting for GPS fix"
          description="GPS receiver is reporting no valid position fix yet. No live marker is shown and coordinates are never shown as 0, 0."
          lastUpdated={lastUpdatedText}
        />
      )}

      {/* Main layout: Map Card + GPS Readings Card */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section aria-label="Position map" className="sx-card p-4 sm:p-5 space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Position Map</p>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-[22px] font-bold text-ink">
                  {useGoogleMaps ? 'Google Maps' : 'Plain Coordinate Grid'}
                </h2>
                <span
                  data-testid="map-engine-badge"
                  className={useGoogleMaps ? 'sx-badge-live inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold' : 'sx-badge-stale inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold'}
                >
                  {useGoogleMaps ? 'Google Maps' : 'Plain Grid Fallback'}
                </span>
              </div>
              <p className="text-[12px] text-ink-muted">
                Click or tap the map to set a reference destination (straight line &amp; distance only — never moves the rover).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mapsCfg.hasKey && !useGoogleMaps && (
                <button
                  type="button"
                  onClick={handleRetryGoogleMaps}
                  className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-3 text-[13px]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry Google Maps
                </button>
              )}
              {useGoogleMaps && (
                <button
                  type="button"
                  onClick={() => setPreferPlainGrid(true)}
                  className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[13px]"
                >
                  Use Plain Grid
                </button>
              )}
              <button
                type="button"
                disabled={trail.length === 0}
                onClick={() => (usingExternalGps ? setExternalTrail([]) : conn.clearGpsTrail())}
                className="sx-btn-secondary sx-btn-compact min-h-11 gap-1.5 px-3 text-[13px]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Clear Trail
              </button>
            </div>
          </div>

          {!useGoogleMaps && (mapsFallbackReason || preferPlainGrid) && (
            <div
              data-testid="maps-fallback-notice"
              role="note"
              className="rounded-xl border border-stale-border bg-stale-bg px-3.5 py-2.5 text-[13px] text-stale-ink"
            >
              {preferPlainGrid
                ? 'Switched to plain coordinate grid — no external map tiles loaded or saved offline.'
                : mapsFallbackReason}
            </div>
          )}

          {mapsStatus === 'loading' && !preferPlainGrid && mapsCfg.hasKey ? (
            <div className="rounded-2xl border border-border bg-surface-subtle p-4 text-[14px] text-ink-muted">
              Loading Google Maps JavaScript API… showing plain grid underneath until ready.
            </div>
          ) : null}

          {useGoogleMaps ? (
            <GoogleMapView
              mapsBundle={mapsBundle}
              gps={gps}
              showRoverMarker={showRoverMarker}
              isStale={gpsState === 'stale'}
              isSimulated={effectiveIsSimulated}
              headingDeg={effectiveHeading}
              trail={trail}
              historyPoints={historyData.points}
              showHistoryOverlay={showHistoryOverlay}
              historyIsSimulated={historyData.isSimulated}
              markers={markers}
              destination={destination}
              onPickDestination={handlePickDestination}
              onFallback={handleMapsFallback}
            />
          ) : (
            <PlainGridMap
              isSimulated={effectiveIsSimulated}
              isStale={gpsState === 'stale'}
              gps={gps}
              showRoverMarker={showRoverMarker}
              headingDeg={effectiveHeading}
              trail={trail}
              historyPoints={historyData.points}
              showHistoryOverlay={showHistoryOverlay}
              historyIsSimulated={historyData.isSimulated}
              markers={markers}
              destination={destination}
              onPickDestination={handlePickDestination}
            />
          )}

          {/* Reference destination distance readout */}
          {destination && (
            <div
              data-testid="destination-readout"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border-strong bg-warning-bg-soft p-3 text-[13px] text-warning-ink-strong"
            >
              <div className="min-w-0 space-y-0.5 tabular-nums">
                <p className="font-bold">
                  Reference Destination (never moves the rover)
                </p>
                <p>
                  {formatCoord(destination.lat_deg)}, {formatCoord(destination.lon_deg)} · Straight-line distance:{' '}
                  <strong>
                    {destinationDistanceM !== null
                      ? formatDistanceMeters(destinationDistanceM)
                      : 'Unavailable (no active fix)'}
                  </strong>
                  {destinationBearingDeg !== null
                    ? ` · ${Math.round(destinationBearingDeg)}° ${compassDirection(destinationBearingDeg)}`
                    : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canEditMarkers && (
                  <button
                    type="button"
                    onClick={handleUseDestination}
                    className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[13px]"
                  >
                    Save as Waypoint
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDestination(null)}
                  className="sx-btn-secondary sx-btn-compact min-h-11 gap-1 px-3 text-[13px]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  Clear
                </button>
              </div>
            </div>
          )}
        </section>

        {/* GPS Readings Card */}
        <section aria-label="Position readings" className="sx-card p-4 sm:p-5 space-y-4 xl:col-span-5">
          <div>
            <p className="sx-section-label">Position Details</p>
            <h2 className="font-display text-[22px] font-bold text-ink">
              GPS &amp; Heading
            </h2>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-[14px]">
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Latitude</dt>
              <dd data-testid="gps-lat" className="font-display mt-1 truncate text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
                {gpsHasCoords ? formatCoord(gps.lat_deg) : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Longitude</dt>
              <dd data-testid="gps-lon" className="font-display mt-1 truncate text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
                {gpsHasCoords ? formatCoord(gps.lon_deg) : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Fix Quality</dt>
              <dd data-testid="gps-fix" className="font-display mt-1 text-[15px] font-bold text-ink sm:text-[16px]">
                {gps ? formatFixType(gps.fix_type) : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Satellites</dt>
              <dd data-testid="gps-sats" className="font-display mt-1 text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
                {typeof gps?.satellites === 'number' ? gps.satellites : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">HDOP</dt>
              <dd className="font-display mt-1 break-words text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
                {typeof gps?.hdop === 'number'
                  ? `${gps.hdop} (${hdopQualityLabel(gps.hdop)})`
                  : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Altitude</dt>
              <dd className="font-display mt-1 text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
                {typeof gps?.alt_m === 'number' ? `${gps.alt_m} m` : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Ground Speed</dt>
              <dd className="font-display mt-1 text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
                {typeof gps?.speed_mps === 'number' ? `${gps.speed_mps} m/s` : 'Unavailable'}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border border-border bg-canvas p-3">
              <dt className="sx-section-label">Heading</dt>
              <dd className="font-display mt-1 flex items-center gap-1.5 text-[15px] font-bold text-ink tabular-nums sm:text-[16px]">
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

      {/* Reference Markers / Waypoints + Date-Filtered Position History */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section aria-label="Markers and waypoints" className="sx-card p-4 sm:p-6 space-y-4 xl:col-span-6">
          <div>
            <p className="sx-section-label">Reference Pins</p>
            <h2 className="font-display text-[22px] font-bold text-ink">
              Markers &amp; Waypoints ({markers.length})
            </h2>
            <p className="text-[13px] text-ink-muted">
              Saved on the server as reference points only — never sent to move the rover.
            </p>
          </div>

          {markersError && (
            <ErrorBox compact title="Markers error" description={markersError} />
          )}

          {canEditMarkers ? (
            <form onSubmit={handleAddMarker} className="sx-card-pink space-y-3 p-4">
              {markerFormError && (
                <ErrorBox compact title="Marker not saved" description={markerFormError} />
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="map-mk-label" className="sx-section-label block">
                    Label
                  </label>
                  <input
                    id="map-mk-label"
                    type="text"
                    maxLength={40}
                    value={markerLabel}
                    onChange={(e) => setMarkerLabel(e.target.value)}
                    placeholder="e.g., Gate Check"
                    className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                  />
                </div>
                <div>
                  <label htmlFor="map-mk-kind" className="sx-section-label block">
                    Type
                  </label>
                  <select
                    id="map-mk-kind"
                    value={markerKind}
                    onChange={(e) => setMarkerKind(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                  >
                    <option value="marker">Marker</option>
                    <option value="waypoint">Waypoint</option>
                  </select>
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
                    value={markerLat}
                    onChange={(e) => setMarkerLat(e.target.value)}
                    placeholder="28.613900"
                    className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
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
                    value={markerLon}
                    onChange={(e) => setMarkerLon(e.target.value)}
                    placeholder="77.209000"
                    className="mt-1 min-h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                  />
                </div>
                <div className="flex flex-col justify-end gap-2">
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

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={markerSubmitting}
                  className="sx-btn-primary sx-btn-compact min-h-11 gap-2 px-5 text-[14px]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {markerSubmitting ? 'Saving…' : markerKind === 'waypoint' ? 'Add Waypoint' : 'Add Marker'}
                </button>
                {destination && (
                  <button
                    type="button"
                    onClick={handleUseDestination}
                    className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
                  >
                    Use Destination
                  </button>
                )}
              </div>
            </form>
          ) : (
            <p className="rounded-xl border border-border bg-surface-subtle p-3 text-[13px] text-ink-muted">
              Read-only view for role <strong className="text-ink">{user?.role || 'Unknown'}</strong>. Only Operator and Admin can add or delete markers and waypoints.
            </p>
          )}

          {markersLoading ? (
            <p className="text-[13px] text-ink-muted">Loading saved markers…</p>
          ) : markers.length === 0 ? (
            <EmptyBox
              compact
              title="No markers or waypoints saved"
              description="Add a reference pin with valid coordinates, or click the map and save a destination."
            />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {markers.map((m) => {
                const dist = showRoverMarker
                  ? haversineMeters(gps.lat_deg, gps.lon_deg, m.lat_deg, m.lon_deg)
                  : null;
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                        <MapPin className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                        <span>{m.label}</span>
                        <span className="rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                          {m.kind === 'waypoint' ? 'Waypoint' : 'Marker'}
                        </span>
                        {m.simulated && (
                          <span className="sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold">
                            Simulated
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-ink-muted tabular-nums">
                        {formatCoord(m.lat_deg)}, {formatCoord(m.lon_deg)}
                        {dist !== null ? ` · ${formatDistanceMeters(dist)} away` : ''}
                      </p>
                    </div>
                    {canEditMarkers && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMarker(m.id)}
                        aria-label={`Delete ${m.kind} ${m.label}`}
                        className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
                      >
                        Delete
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Position History with Date Filter */}
        <section aria-label="Position history" className="sx-card p-4 sm:p-6 space-y-4 xl:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="sx-section-label">Route &amp; Trail History</p>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-[22px] font-bold text-ink">
                  Position History ({historyData.points.length})
                </h2>
                <span
                  data-testid="history-route-badge"
                  className={historyData.isSimulated ? 'sx-badge-lavender px-2.5 py-0.5 text-[11px] font-semibold' : 'sx-badge-live px-2.5 py-0.5 text-[11px] font-semibold'}
                >
                  {historyData.routeLabel}
                </span>
              </div>
              <p className="text-[13px] text-ink-muted">
                Saved valid fixes (UTC dates) · Live session trail: {trail.length} pts.
              </p>
            </div>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-surface-subtle px-3 text-[13px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={showHistoryOverlay}
                onChange={(e) => setShowHistoryOverlay(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              Show route on map
            </label>
          </div>

          {/* Date filter */}
          <div className="rounded-xl border border-border bg-surface-subtle p-3 space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="map-hist-from" className="sx-section-label flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  From Date (UTC)
                </label>
                <input
                  id="map-hist-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1 min-h-11 w-full min-w-0 max-w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="map-hist-to" className="sx-section-label flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  To Date (UTC)
                </label>
                <input
                  id="map-hist-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1 min-h-11 w-full min-w-0 max-w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-[16px] text-ink sm:text-[14px]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[13px]"
              >
                All Dates
              </button>
              {historyData.dates.slice(0, 4).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setDateFrom(d);
                    setDateTo(d);
                  }}
                  className="sx-btn-secondary sx-btn-compact min-h-11 px-3 text-[12px] tabular-nums"
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          {historyError && (
            <ErrorBox compact title="History error" description={historyError} />
          )}

          {historyLoading ? (
            <p className="text-[13px] text-ink-muted">Loading position history…</p>
          ) : historyData.points.length === 0 ? (
            <EmptyBox
              compact
              title="No saved positions match this date filter"
              description="Valid GPS fixes are recorded automatically as they arrive. Try clearing the date filter."
            />
          ) : (
            <>
              <div className="space-y-2.5 md:hidden" aria-label="Position history cards">
                {[...historyData.points].reverse().slice(0, 30).map((pt) => (
                  <article
                    key={pt.id}
                    className="rounded-xl border border-border bg-surface-subtle p-3 text-[12px] tabular-nums space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {pt.lat_deg.toFixed(5)}°, {pt.lon_deg.toFixed(5)}°
                      </span>
                      <span className={pt.simulated ? 'sx-badge-lavender px-2 py-0.5 text-[10px] font-semibold' : 'sx-badge-live px-2 py-0.5 text-[10px] font-semibold'}>
                        {pt.simulated ? 'Simulated' : 'Recorded'}
                      </span>
                    </div>
                    <p className="text-ink-muted">{formatUtcTimestamp(pt.timestampUtc)}</p>
                    <p className="text-ink-muted">
                      {formatFixType(pt.fix_type)} · {pt.satellites ?? 'Unknown'} sats ·{' '}
                      {typeof pt.speed_mps === 'number' ? `${pt.speed_mps} m/s` : 'Unknown'}
                    </p>
                  </article>
                ))}
              </div>
              <div className="hidden max-h-96 overflow-auto rounded-xl border border-border md:block">
                <table className="w-full min-w-[480px] border-collapse text-left text-[13px]">
                  <thead className="sticky top-0 bg-surface-subtle text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    <tr>
                      <th className="border-b border-border px-3 py-2">Time (UTC)</th>
                      <th className="border-b border-border px-3 py-2">Coordinates</th>
                      <th className="border-b border-border px-3 py-2">Fix</th>
                      <th className="border-b border-border px-3 py-2">Sats</th>
                      <th className="border-b border-border px-3 py-2">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {[...historyData.points].reverse().slice(0, 100).map((pt) => (
                      <tr key={pt.id}>
                        <td className="whitespace-nowrap px-3 py-2 text-ink-muted">
                          {formatUtcTimestamp(pt.timestampUtc)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-ink">
                          {pt.lat_deg.toFixed(5)}°, {pt.lon_deg.toFixed(5)}°
                        </td>
                        <td className="px-3 py-2 text-ink">{formatFixType(pt.fix_type)}</td>
                        <td className="px-3 py-2 text-ink">{pt.satellites ?? 'Unknown'}</td>
                        <td className="px-3 py-2">
                          <span className={pt.simulated ? 'sx-badge-lavender px-2 py-0.5 text-[11px] font-semibold' : 'sx-badge-live px-2 py-0.5 text-[11px] font-semibold'}>
                            {pt.simulated ? 'Simulated' : 'Recorded'}
                          </span>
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

      {/* Admin-only simulator GPS test bar (never shown on real rover or non-Admin roles) */}
      {isAdmin && conn.isSimulated && (
        <section aria-label="Simulated GPS test controls" className="sx-card p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Admin Only · Simulator</p>
              <h2 className="font-display text-[18px] font-bold text-ink">
                Test GPS States
              </h2>
            </div>
            {simGpsStatus && (
              <span className="text-[12px] text-ink-muted">
                Mode: <strong className="text-ink">{simGpsStatus.stopped ? 'stale (stopped)' : simGpsStatus.gpsMode}</strong>
              </span>
            )}
          </div>
          {simError && <ErrorBox compact title="Simulator error" description={simError} />}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimGpsPreset({ gpsMode: 'ok', stoppedSensors: { gps: false } })}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
            >
              Normal Fix
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimGpsPreset({ gpsMode: 'route', stoppedSensors: { gps: false } })}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
            >
              Simulated Route
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimGpsPreset({ gpsMode: 'no_fix', stoppedSensors: { gps: false } })}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
            >
              No fix
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimGpsPreset({ gpsMode: 'unavailable', stoppedSensors: { gps: false } })}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
            >
              No GPS
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimGpsPreset({ gpsMode: 'ok', stoppedSensors: { gps: true } })}
              className="sx-btn-secondary sx-btn-compact min-h-11 px-4 text-[13px]"
            >
              Stale GPS
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
