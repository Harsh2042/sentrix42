const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const COMPASS_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function isValidCoordinate(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function hasValidGpsFix(gps) {
  if (!gps || typeof gps !== 'object') return false;
  if (!gps.fix_type || gps.fix_type === 'none') return false;
  return isValidCoordinate(gps.lat_deg, gps.lon_deg);
}

export function hdopQualityLabel(hdop) {
  if (typeof hdop !== 'number' || !Number.isFinite(hdop) || hdop < 0) return 'Unknown';
  if (hdop <= 1) return 'Excellent';
  if (hdop <= 2) return 'Good';
  if (hdop <= 5) return 'Moderate';
  if (hdop <= 10) return 'Fair';
  return 'Poor';
}

export function formatFixType(fixType) {
  switch (fixType) {
    case 'none':
      return 'No Fix';
    case '2d':
      return '2D Fix';
    case '3d':
      return '3D Fix';
    case 'dgps':
      return 'DGPS';
    case 'rtk_float':
      return 'RTK Float';
    case 'rtk_fixed':
      return 'RTK Fixed';
    default:
      return 'Unknown';
  }
}

export function compassDirection(deg) {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return 'Unknown';
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return COMPASS_LABELS[idx];
}

export function projectToMeters(lat, lon, originLat, originLon) {
  const dLat = (lat - originLat) * DEG_TO_RAD;
  const dLon = (lon - originLon) * DEG_TO_RAD;
  const x = dLon * Math.cos(originLat * DEG_TO_RAD) * EARTH_RADIUS_M;
  const y = dLat * EARTH_RADIUS_M;
  return { x, y };
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) return null;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLam = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function shouldAppendGpsPoint(prevPoint, nextLat, nextLon, nowMs) {
  if (!prevPoint) return true;
  const dist = haversineMeters(prevPoint.lat, prevPoint.lon, nextLat, nextLon);
  if (dist !== null && dist >= 0.5) return true;
  return nowMs - prevPoint.t >= 10000;
}
