import { useEffect, useMemo, useRef, useState } from 'react';
import { CloudOff, LocateFixed } from 'lucide-react';
import { isValidCoordinate } from '../lib/geo';
import { subscribeGoogleMapsAuthFailure } from '../lib/googleMapsLoader';

function readThemeColor(varName, fallbackVar = '--color-accent') {
  if (typeof window === 'undefined') return 'currentColor';
  const styles = window.getComputedStyle(document.documentElement);
  return styles.getPropertyValue(varName).trim() || styles.getPropertyValue(fallbackVar).trim();
}

function createRoverArrowNode({ headingDeg, isStale, isSimulated }) {
  const accent = isStale ? readThemeColor('--color-stale-border') : readThemeColor('--color-accent');
  const ringFill = isStale
    ? readThemeColor('--color-badge-stale-bg')
    : isSimulated
      ? readThemeColor('--color-soft-purple')
      : readThemeColor('--color-badge-live-bg');
  const stroke = readThemeColor('--color-surface');
  const ns = 'http://www.w3.org/2000/svg';

  const wrap = document.createElement('div');
  wrap.setAttribute('aria-label', isSimulated ? 'Simulated rover position' : 'Rover position');
  wrap.style.width = '36px';
  wrap.style.height = '36px';
  wrap.style.display = 'flex';
  wrap.style.alignItems = 'center';
  wrap.style.justifyContent = 'center';
  wrap.style.pointerEvents = 'none';

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-20 -20 40 40');
  svg.setAttribute('width', '36');
  svg.setAttribute('height', '36');

  const halo = document.createElementNS(ns, 'circle');
  halo.setAttribute('r', '14');
  halo.setAttribute('fill', ringFill);
  halo.setAttribute('fill-opacity', '0.9');
  halo.setAttribute('stroke', accent);
  halo.setAttribute('stroke-width', '2');
  svg.appendChild(halo);

  if (typeof headingDeg === 'number' && Number.isFinite(headingDeg)) {
    const g = document.createElementNS(ns, 'g');
    g.setAttribute('transform', `rotate(${headingDeg})`);
    const arrow = document.createElementNS(ns, 'polygon');
    arrow.setAttribute('points', '0,-15 7,6 0,2 -7,6');
    arrow.setAttribute('fill', accent);
    arrow.setAttribute('stroke', stroke);
    arrow.setAttribute('stroke-width', '1.4');
    g.appendChild(arrow);
    svg.appendChild(g);
  } else {
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('r', '6');
    dot.setAttribute('fill', accent);
    dot.setAttribute('stroke', stroke);
    dot.setAttribute('stroke-width', '2');
    svg.appendChild(dot);
  }

  wrap.appendChild(svg);
  return wrap;
}

/**
 * Interactive Google Maps view (Maps JavaScript API, AdvancedMarkerElement, Polyline).
 * - Never renders 0,0 when coordinates are missing.
 * - Hides the live rover marker when there is no valid fix.
 * - Destinations and waypoints are reference-only (never sent to the rover).
 * - Does not cache tiles offline.
 */
export function GoogleMapView({
  mapsBundle,
  gps,
  showRoverMarker,
  isStale,
  isSimulated,
  headingDeg,
  trail,
  historyPoints,
  showHistoryOverlay,
  historyIsSimulated,
  markers,
  destination,
  onPickDestination,
  onFallback,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const roverMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const trailLineRef = useRef(null);
  const historyLineRef = useRef(null);
  const destLineRef = useRef(null);
  const savedMarkerRefs = useRef([]);
  const hasCenteredRef = useRef(false);
  const onPickRef = useRef(onPickDestination);
  const onFallbackRef = useRef(onFallback);
  const [mapReady, setMapReady] = useState(false);

  onPickRef.current = onPickDestination;
  onFallbackRef.current = onFallback;

  const anchor = useMemo(() => {
    if (showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg)) {
      return { lat: gps.lat_deg, lng: gps.lon_deg };
    }
    const validTrail = (trail || []).filter((p) => isValidCoordinate(p.lat, p.lon));
    if (validTrail.length > 0) {
      const last = validTrail[validTrail.length - 1];
      return { lat: last.lat, lng: last.lon };
    }
    if (showHistoryOverlay) {
      const validHist = (historyPoints || []).filter((p) => isValidCoordinate(p.lat_deg, p.lon_deg));
      if (validHist.length > 0) {
        const last = validHist[validHist.length - 1];
        return { lat: last.lat_deg, lng: last.lon_deg };
      }
    }
    const validMarkers = (markers || []).filter((m) => isValidCoordinate(m.lat_deg, m.lon_deg));
    if (validMarkers.length > 0) {
      return { lat: validMarkers[0].lat_deg, lng: validMarkers[0].lon_deg };
    }
    if (destination && isValidCoordinate(destination.lat_deg, destination.lon_deg)) {
      return { lat: destination.lat_deg, lng: destination.lon_deg };
    }
    return null;
  }, [showRoverMarker, gps, trail, showHistoryOverlay, historyPoints, markers, destination]);

  useEffect(() => {
    return subscribeGoogleMapsAuthFailure((err) => {
      onFallbackRef.current?.(err.reason, err.message);
    });
  }, []);

  useEffect(() => {
    if (!containerRef.current || !mapsBundle?.mapsLib || !anchor || mapRef.current) return;
    try {
      const { Map } = mapsBundle.mapsLib;
      const map = new Map(containerRef.current, {
        center: anchor,
        zoom: 18,
        mapId: mapsBundle.mapId,
        gestureHandling: 'cooperative',
        zoomControl: true,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: true,
        clickableIcons: false,
      });
      mapRef.current = map;
      hasCenteredRef.current = true;
      setMapReady(true);

      const listener = map.addListener('click', (event) => {
        const ll = event?.latLng;
        if (!ll) return;
        const lat = Number(ll.lat().toFixed(6));
        const lon = Number(ll.lng().toFixed(6));
        if (isValidCoordinate(lat, lon)) {
          onPickRef.current?.(lat, lon);
        }
      });

      return () => {
        listener?.remove?.();
        roverMarkerRef.current && (roverMarkerRef.current.map = null);
        destMarkerRef.current && (destMarkerRef.current.map = null);
        trailLineRef.current?.setMap?.(null);
        historyLineRef.current?.setMap?.(null);
        destLineRef.current?.setMap?.(null);
        for (const m of savedMarkerRefs.current) m.map = null;
        savedMarkerRefs.current = [];
        mapRef.current = null;
        hasCenteredRef.current = false;
        setMapReady(false);
      };
    } catch {
      onFallbackRef.current?.(
        'init_failed',
        'Google Maps could not initialize. Showing plain coordinate grid.'
      );
      return undefined;
    }
  }, [mapsBundle, Boolean(anchor)]);

  // Update rover marker (NEVER shown when no valid fix or disconnected).
  useEffect(() => {
    const map = mapRef.current;
    const AdvancedMarkerElement = mapsBundle?.markerLib?.AdvancedMarkerElement;
    if (!mapReady || !map || !AdvancedMarkerElement) return;

    const validPos = showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg);
    if (!validPos) {
      if (roverMarkerRef.current) {
        roverMarkerRef.current.map = null;
        roverMarkerRef.current = null;
      }
      return;
    }

    const pos = { lat: gps.lat_deg, lng: gps.lon_deg };
    const node = createRoverArrowNode({ headingDeg, isStale, isSimulated });
    const title = isSimulated
      ? 'Rover (Simulated position)'
      : isStale
        ? 'Rover (Stale position)'
        : 'Rover (Live fix)';

    if (!roverMarkerRef.current) {
      roverMarkerRef.current = new AdvancedMarkerElement({
        map,
        position: pos,
        content: node,
        title,
        zIndex: 100,
      });
    } else {
      roverMarkerRef.current.position = pos;
      roverMarkerRef.current.content = node;
      roverMarkerRef.current.title = title;
      roverMarkerRef.current.map = map;
    }

    if (!hasCenteredRef.current) {
      map.setCenter(pos);
      hasCenteredRef.current = true;
    }
  }, [mapReady, mapsBundle, showRoverMarker, gps?.lat_deg, gps?.lon_deg, headingDeg, isStale, isSimulated]);

  // Update session trail polyline.
  useEffect(() => {
    const map = mapRef.current;
    const Polyline = mapsBundle?.mapsLib?.Polyline;
    if (!mapReady || !map || !Polyline) return;

    const path = (trail || [])
      .filter((p) => isValidCoordinate(p.lat, p.lon))
      .map((p) => ({ lat: p.lat, lng: p.lon }));

    if (path.length < 2) {
      if (trailLineRef.current) {
        trailLineRef.current.setMap(null);
        trailLineRef.current = null;
      }
      return;
    }

    if (!trailLineRef.current) {
      trailLineRef.current = new Polyline({
        map,
        path,
        geodesic: true,
        strokeColor: readThemeColor('--color-accent'),
        strokeOpacity: 0.95,
        strokeWeight: 3,
        zIndex: 20,
      });
    } else {
      trailLineRef.current.setPath(path);
      trailLineRef.current.setMap(map);
    }
  }, [mapReady, mapsBundle, trail]);

  // Update date-filtered history route polyline.
  useEffect(() => {
    const map = mapRef.current;
    const Polyline = mapsBundle?.mapsLib?.Polyline;
    if (!mapReady || !map || !Polyline) return;

    const path = showHistoryOverlay
      ? (historyPoints || [])
          .filter((p) => isValidCoordinate(p.lat_deg, p.lon_deg))
          .map((p) => ({ lat: p.lat_deg, lng: p.lon_deg }))
      : [];

    if (path.length < 2) {
      if (historyLineRef.current) {
        historyLineRef.current.setMap(null);
        historyLineRef.current = null;
      }
      return;
    }

    const strokeColor = historyIsSimulated
      ? readThemeColor('--color-chart-4')
      : readThemeColor('--color-badge-live-ink');

    if (!historyLineRef.current) {
      historyLineRef.current = new Polyline({
        map,
        path,
        geodesic: true,
        strokeOpacity: 0,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.85, scale: 3, strokeColor },
            offset: '0',
            repeat: '12px',
          },
        ],
        zIndex: 10,
      });
    } else {
      historyLineRef.current.setOptions({
        path,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.85, scale: 3, strokeColor },
            offset: '0',
            repeat: '12px',
          },
        ],
      });
      historyLineRef.current.setMap(map);
    }
  }, [mapReady, mapsBundle, showHistoryOverlay, historyPoints, historyIsSimulated]);

  // Update saved markers & waypoints.
  useEffect(() => {
    const map = mapRef.current;
    const { AdvancedMarkerElement, PinElement } = mapsBundle?.markerLib || {};
    if (!mapReady || !map || !AdvancedMarkerElement || !PinElement) return;

    for (const prev of savedMarkerRefs.current) prev.map = null;
    savedMarkerRefs.current = [];

    const wpBg = readThemeColor('--color-accent-hover');
    const mkBg = readThemeColor('--color-secondary-pressed');
    const ink = readThemeColor('--color-ink');
    const onSolid = readThemeColor('--color-on-solid');

    for (const m of markers || []) {
      if (!isValidCoordinate(m.lat_deg, m.lon_deg)) continue;
      const isWp = m.kind === 'waypoint';
      const pin = new PinElement({
        glyphText: isWp ? 'W' : 'M',
        glyphColor: isWp ? onSolid : ink,
        background: isWp ? wpBg : mkBg,
        borderColor: ink,
        scale: 0.9,
      });
      const marker = new AdvancedMarkerElement({
        map,
        position: { lat: m.lat_deg, lng: m.lon_deg },
        content: pin.element || pin,
        title: `${isWp ? 'Waypoint' : 'Marker'}: ${m.label}${m.simulated ? ' (Simulated)' : ''}`,
        zIndex: 50,
      });
      savedMarkerRefs.current.push(marker);
    }
  }, [mapReady, mapsBundle, markers]);

  // Update clicked destination pin & straight geodesic line to rover.
  useEffect(() => {
    const map = mapRef.current;
    const { AdvancedMarkerElement, PinElement } = mapsBundle?.markerLib || {};
    const Polyline = mapsBundle?.mapsLib?.Polyline;
    if (!mapReady || !map || !AdvancedMarkerElement || !PinElement || !Polyline) return;

    if (!destination || !isValidCoordinate(destination.lat_deg, destination.lon_deg)) {
      if (destMarkerRef.current) {
        destMarkerRef.current.map = null;
        destMarkerRef.current = null;
      }
      if (destLineRef.current) {
        destLineRef.current.setMap(null);
        destLineRef.current = null;
      }
      return;
    }

    const destPos = { lat: destination.lat_deg, lng: destination.lon_deg };
    const pin = new PinElement({
      glyphText: 'D',
      glyphColor: readThemeColor('--color-on-solid'),
      background: readThemeColor('--color-warning-border-strong'),
      borderColor: readThemeColor('--color-ink'),
      scale: 0.95,
    });

    if (!destMarkerRef.current) {
      destMarkerRef.current = new AdvancedMarkerElement({
        map,
        position: destPos,
        content: pin.element || pin,
        title: 'Reference destination (does not move the rover)',
        zIndex: 80,
      });
    } else {
      destMarkerRef.current.position = destPos;
      destMarkerRef.current.content = pin.element || pin;
      destMarkerRef.current.map = map;
    }

    const roverValid = showRoverMarker && gps && isValidCoordinate(gps.lat_deg, gps.lon_deg);
    if (!roverValid) {
      if (destLineRef.current) {
        destLineRef.current.setMap(null);
        destLineRef.current = null;
      }
      return;
    }

    const linePath = [
      { lat: gps.lat_deg, lng: gps.lon_deg },
      destPos,
    ];
    const lineColor = readThemeColor('--color-warning-border-strong');
    if (!destLineRef.current) {
      destLineRef.current = new Polyline({
        map,
        path: linePath,
        geodesic: true,
        strokeOpacity: 0,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.95, scale: 3, strokeColor: lineColor },
            offset: '0',
            repeat: '10px',
          },
        ],
        zIndex: 60,
      });
    } else {
      destLineRef.current.setPath(linePath);
      destLineRef.current.setMap(map);
    }
  }, [mapReady, mapsBundle, destination, showRoverMarker, gps?.lat_deg, gps?.lon_deg]);

  function handleRecenter() {
    if (mapRef.current && anchor) {
      mapRef.current.panTo(anchor);
      mapRef.current.setZoom(18);
    }
  }

  if (!anchor) {
    return (
      <div className="flex h-72 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border-strong bg-unavailable-bg p-6 text-center">
        <CloudOff className="h-8 w-8 text-ink-muted" aria-hidden="true" />
        <p className="font-display mt-2 text-[18px] font-bold text-ink">
          No valid coordinates to plot
        </p>
        <p className="mt-1 max-w-sm text-[14px] text-ink-muted">
          The map activates only when a valid GPS fix, trail, history route, or marker exists. Missing coordinates are never shown as 0, 0.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-canvas">
        <div
          ref={containerRef}
          data-testid="google-map-canvas"
          className="h-80 w-full sm:h-96"
          aria-label="Google Maps rover position view"
        />
        <button
          type="button"
          onClick={handleRecenter}
          className="sx-btn-secondary sx-btn-compact absolute top-3 left-3 min-h-11 gap-1.5 bg-surface px-3 text-[13px] shadow-[0_2px_8px_rgb(23_19_16_/_0.12)]"
        >
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          Recenter
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
        <span>Google Maps live view — map tiles are not saved for offline use. Use two fingers on mobile to zoom.</span>
        <span className="inline-flex flex-wrap items-center gap-3">
          {showRoverMarker && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
              Rover
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-chart-4" aria-hidden="true" />
            Trail ({(trail || []).length})
          </span>
          {showHistoryOverlay && (historyPoints || []).length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-badge-live-ink" aria-hidden="true" />
              {historyIsSimulated ? 'Simulated' : 'Recorded'} route ({historyPoints.length})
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
