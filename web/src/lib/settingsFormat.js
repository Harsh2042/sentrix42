export const DEFAULT_DATE_TIME_FORMAT = {
  timezone: 'local',
  hourFormat: '24h',
  dateOrder: 'iso',
};

export function formatSettingTime(epochMs, fmt = DEFAULT_DATE_TIME_FORMAT) {
  if (epochMs == null || !Number.isFinite(epochMs)) return 'Unknown';
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const hour12 = fmt?.hourFormat === '12h';
  const tz = fmt?.timezone === 'utc' ? 'UTC' : undefined;
  const text = d.toLocaleTimeString([], {
    hour12,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    ...(tz ? { timeZone: tz } : {}),
  });
  return tz === 'UTC' ? `${text} UTC` : text;
}

export function formatSettingDate(epochMs, fmt = DEFAULT_DATE_TIME_FORMAT) {
  if (epochMs == null || !Number.isFinite(epochMs)) return 'Unknown';
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const useUtc = fmt?.timezone === 'utc';
  const y = String(useUtc ? d.getUTCFullYear() : d.getFullYear());
  const m = String((useUtc ? d.getUTCMonth() : d.getMonth()) + 1).padStart(2, '0');
  const day = String(useUtc ? d.getUTCDate() : d.getDate()).padStart(2, '0');
  if (fmt?.dateOrder === 'dmy') return `${day}/${m}/${y}`;
  if (fmt?.dateOrder === 'mdy') return `${m}/${day}/${y}`;
  return `${y}-${m}-${day}`;
}

export function formatSettingDateTime(epochMs, fmt = DEFAULT_DATE_TIME_FORMAT) {
  if (epochMs == null || !Number.isFinite(epochMs)) return 'Unknown';
  return `${formatSettingDate(epochMs, fmt)} ${formatSettingTime(epochMs, fmt)}`;
}

export function convertDistance(meters, unit = 'm') {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return null;
  if (unit === 'cm') return Number((meters * 100).toFixed(0));
  return Number(meters.toFixed(2));
}

export function distanceUnitLabel(unit = 'm') {
  return unit === 'cm' ? 'cm' : 'm';
}

export function convertTemperature(celsius, unit = 'C') {
  if (typeof celsius !== 'number' || !Number.isFinite(celsius)) return null;
  if (unit === 'F') return Number(((celsius * 9) / 5 + 32).toFixed(1));
  return Number(celsius.toFixed(1));
}

export function temperatureUnitLabel(unit = 'C') {
  return unit === 'F' ? '°F' : '°C';
}
