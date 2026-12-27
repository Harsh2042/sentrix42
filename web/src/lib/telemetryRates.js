export const STALE_MIN_MS = 2000;
export const MISSED_UPDATES_FOR_STALE = 3;

export const TELEMETRY_INTERVAL_MS = {
  motors: 200, // motors and encoders
  encoders: 200,
  ultrasonic: 100,
  ir: 1000, // on change + every 1 s
  battery: 1000,
  system: 1000,
  network: 1000,
  gps: 1000,
  temperature: 2000,
  camera: 1000, // metadata while streaming (unchanged)
  ai: 500, // metadata while active (unchanged)
};

/**
 * Mark data stale after 3 missed updates, but never sooner than 2 seconds.
 */
export function computeStaleAfterMs(intervalMs) {
  if (typeof intervalMs !== 'number' || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    return STALE_MIN_MS;
  }
  return Math.max(STALE_MIN_MS, intervalMs * MISSED_UPDATES_FOR_STALE);
}

export const STREAM_STALE_AFTER_MS = {
  motors: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.motors), // 2000 ms (max(2000, 600))
  encoders: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.encoders), // 2000 ms (max(2000, 600))
  ultrasonic: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.ultrasonic), // 2000 ms (max(2000, 300))
  ir: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.ir), // 3000 ms (max(2000, 3000))
  battery: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.battery), // 3000 ms (max(2000, 3000))
  system: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.system), // 3000 ms (max(2000, 3000))
  network: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.network), // 3000 ms (max(2000, 3000))
  gps: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.gps), // 3000 ms (max(2000, 3000))
  temperature: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.temperature), // 6000 ms (max(2000, 6000))
  sensors: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.ultrasonic), // 2000 ms (fastest sensor in envelope)
  camera: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.camera), // 3000 ms (max(2000, 3000))
  ai: computeStaleAfterMs(TELEMETRY_INTERVAL_MS.ai), // 2000 ms (max(2000, 1500))
  alerts: null, // immediate/event-driven; never timer-stale
};

export function getStaleThresholdMs(key) {
  if (key === 'alerts') return null;
  return STREAM_STALE_AFTER_MS[key] ?? STALE_MIN_MS;
}

export function isSampleStale(key, ageMs) {
  const threshold = getStaleThresholdMs(key);
  if (threshold === null || ageMs == null) return false;
  return ageMs > threshold;
}

export function formatStaleLabel(staleAfterMs) {
  if (typeof staleAfterMs !== 'number') return 'Stale';
  const sec = staleAfterMs / 1000;
  return `Stale (> ${Number.isInteger(sec) ? sec : sec.toFixed(1)}s)`;
}

export const UNIX_EPOCH_MS_FLOOR = 1_000_000_000_000; // 2001-09-09 UTC; smaller numbers are monotonic uptime ms (e.g. ESP32 millis())
export const SENSOR_SUB_KEYS = ['ultrasonic', 'ir', 'gps', 'temperature'];

export function isEpochTimestamp(rawTs) {
  return typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs >= UNIX_EPOCH_MS_FLOOR;
}

/**
 * Tracks per-sub-sensor timestamps inside telemetry.sensors safely for both
 * Unix epoch ms and ESP32 monotonic uptime ms (millis() starting at 0, no internet clock).
 *
 * When updated_at_ms (or updated_at_ms[key]) is missing/null, NEVER fall back to
 * packet arrival time — otherwise a dead IR, GPS, or temperature sensor inside a
 * 100 ms ultrasonic stream looks permanently fresh.
 */
export function resolveSensorSubTimestamps({
  subTimes,
  prevSubAt,
  prevSubMsgTs,
  prevSubMissing,
  receivedAt,
}) {
  const nextSubAt = { ...prevSubAt };
  const nextSubMsgTs = { ...prevSubMsgTs };
  const nextSubMissing = { ...prevSubMissing };
  const refreshedKeys = [];

  for (const key of SENSOR_SUB_KEYS) {
    const rawTs = subTimes && typeof subTimes === 'object' ? subTimes[key] : undefined;
    if (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs >= 0) {
      nextSubMissing[key] = false;
      if (rawTs !== prevSubMsgTs[key]) {
        nextSubMsgTs[key] = rawTs;
        nextSubAt[key] = receivedAt;
        refreshedKeys.push(key);
      }
    } else {
      // Missing timestamp: never advance nextSubAt to receivedAt.
      // If never timestamped, nextSubAt stays null (freshness unknown).
      // If timestamps stopped arriving mid-stream, nextSubAt stays frozen and ages to Stale.
      nextSubMissing[key] = true;
    }
  }

  return { nextSubAt, nextSubMsgTs, nextSubMissing, refreshedKeys };
}
