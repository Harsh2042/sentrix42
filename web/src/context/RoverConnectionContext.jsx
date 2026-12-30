import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  isEpochTimestamp,
} from '../lib/telemetryRates';
import {
  getStaleThresholdMs,
  STALE_AFTER_MS,
  STREAM_STALE_AFTER_MS,
  TELEMETRY_INTERVAL_MS,
  wsManager,
} from '../lib/wsManager';

const RoverConnectionContext = createContext(null);

// Single source of truth: server config ROVER_SIMULATED (hydrated via /api/emergency/status and server telemetry.network).
// Defaults safely to true only until the server reports false, so pretend data is never shown as real hardware.

/**
 * Provides ONE shared WebSocket connection across all 19 pages.
 * Mounted ONLY when the user is authenticated.
 */
export function RoverConnectionProvider({ children }) {
  const [snapshot, setSnapshot] = useState(() => wsManager.getSnapshot());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [unreadAlertCount, setUnreadAlertCount] = useState(null);

  const refreshUnreadAlerts = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.unreadCount === 'number') {
          setUnreadAlertCount(data.unreadCount);
        }
      }
    } catch {
      // keep previous value or null on unreachable server
    }
  }, []);

  useEffect(() => {
    refreshUnreadAlerts();
    const id = setInterval(refreshUnreadAlerts, 4000);
    return () => clearInterval(id);
  }, [refreshUnreadAlerts, snapshot.streams.alerts?.seq]);

  useEffect(() => {
    const unsubscribe = wsManager.subscribe(setSnapshot);
    wsManager.connect();

    // Hydrate latched server Emergency state across browser reloads.
    fetch('/api/emergency/status', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) wsManager.applyServerEmergencyStatus(data);
      })
      .catch(() => {});

    const handleBeforeUnload = () => {
      wsManager.disconnect();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const value = useMemo(() => {
    const activeAlertCount = Object.keys(snapshot.activeAlertCodes).length;

    function getStreamMeta(streamName) {
      const entry = snapshot.streams[streamName];
      const thresholdMs = getStaleThresholdMs(streamName);
      if (!entry) {
        return { entry: null, ageMs: null, stale: false, staleAfterMs: thresholdMs };
      }
      const ageMs = Math.max(0, nowMs - entry.receivedAt);
      const stale = thresholdMs !== null && ageMs > thresholdMs;
      return { entry, ageMs, stale, staleAfterMs: thresholdMs };
    }

    function getSensorMeta(subKey) {
      const entry = snapshot.streams.sensors;
      const thresholdMs = getStaleThresholdMs(subKey);
      // NEVER fall back to entry.receivedAt when updated_at_ms[subKey] is missing!
      const receivedAt = snapshot.sensorSubUpdatedAt?.[subKey] ?? null;
      const rawTs = snapshot.sensorSubMsgTs?.[subKey] ?? null;
      const missingTimestamp = Boolean(snapshot.sensorSubMissing?.[subKey]);
      const clockSynced = snapshot.streams.system?.data?.clock_synced;
      if (!entry) {
        return {
          entry: null,
          timestamp: null,
          displayTimestamp: null,
          receivedAt: null,
          ageMs: null,
          stale: false,
          freshnessUnknown: false,
          missingTimestamp: false,
          clockIsUptime: false,
          staleAfterMs: thresholdMs,
        };
      }
      if (receivedAt == null) {
        return {
          entry,
          timestamp: null,
          displayTimestamp: null,
          receivedAt: null,
          ageMs: null,
          stale: false,
          freshnessUnknown: true,
          missingTimestamp,
          clockIsUptime: false,
          staleAfterMs: thresholdMs,
        };
      }
      const clockIsUptime = rawTs != null && !isEpochTimestamp(rawTs);
      // When ESP32 runs on monotonic millis() without an internet clock (or clock_synced === false),
      // display the browser receipt wall-clock time instead of 1970-01-01.
      const displayTimestamp =
        rawTs != null && isEpochTimestamp(rawTs) && clockSynced !== false
          ? rawTs
          : receivedAt;
      const ageMs = Math.max(0, nowMs - receivedAt);
      const stale = thresholdMs !== null && ageMs > thresholdMs;
      return {
        entry,
        timestamp: displayTimestamp,
        displayTimestamp,
        rawTimestamp: rawTs,
        receivedAt,
        ageMs,
        stale,
        freshnessUnknown: false,
        missingTimestamp,
        clockIsUptime,
        staleAfterMs: thresholdMs,
      };
    }

    return {
      ...snapshot,
      nowMs,
      staleAfterMs: STALE_AFTER_MS,
      telemetryIntervals: TELEMETRY_INTERVAL_MS,
      streamStaleAfterMs: STREAM_STALE_AFTER_MS,
      roverSimulated: snapshot.roverSimulated,
      isSimulated: snapshot.roverSimulated !== false,
      activeAlertCount,
      unreadAlertCount,
      refreshUnreadAlerts,
      getStreamMeta,
      getSensorMeta,
      connect: () => wsManager.connect(),
      disconnect: () => wsManager.disconnect(),
      sendPing: (target) => wsManager.sendPing(target),
      requestTelemetry: (streams, target) => wsManager.requestTelemetry(streams, target),
      setMode: (mode, reason) => wsManager.setMode(mode, reason),
      sendStop: (reason) => wsManager.sendStop(reason),
      sendTestMove: (dir, speed, lease) => wsManager.sendTestMove(dir, speed, lease),
      triggerEstop: (reason, note) => wsManager.triggerEstop(reason, note),
      resetEstop: (confirm, reason) => wsManager.resetEstop(confirm, reason),
      clearResetNotice: () => wsManager.clearResetNotice(),
      resetBatterySession: () => wsManager.resetBatterySession(),
      clearGpsTrail: () => wsManager.clearGpsTrail(),
    };
  }, [snapshot, nowMs, unreadAlertCount, refreshUnreadAlerts]);

  return (
    <RoverConnectionContext.Provider value={value}>
      {children}
    </RoverConnectionContext.Provider>
  );
}

export function useRoverConnection() {
  const ctx = useContext(RoverConnectionContext);
  if (!ctx) {
    throw new Error('useRoverConnection must be used within RoverConnectionProvider');
  }
  return ctx;
}
