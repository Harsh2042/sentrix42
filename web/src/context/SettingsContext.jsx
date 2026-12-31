import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../lib/apiConfig';

const DEFAULT_SETTINGS = {
  general: {
    robotName: 'Sentrix 2',
    timezone: 'local',
    hourFormat: '24h',
    dateOrder: 'iso',
    updatedAt: null,
    updatedBy: null,
  },
  control: {
    stopTimeoutMs: 300,
    joystickSensitivity: 100,
    movementLock: false,
    updatedAt: null,
    updatedBy: null,
  },
  sensors: {
    ultrasonicWarnM: 0.5,
    ultrasonicCritM: 0.25,
    tempWarnC: 45,
    tempCritC: 60,
    distanceUnit: 'm',
    tempUnit: 'C',
    updatedAt: null,
    updatedBy: null,
  },
  battery: {
    lowVoltageV: 11.1,
    criticalVoltageV: 10.5,
    updatedAt: null,
    updatedBy: null,
  },
  motors: {
    maxSpeedLimitPct: 80,
    calibrationFactor: 1.0,
    effectiveMaxSpeedPct: 80,
    hardwareMaxSpeedPct: 80,
    updatedAt: null,
    updatedBy: null,
  },
  logs: {
    retentionDays: 30,
    updatedAt: null,
    updatedBy: null,
  },
  camera: {
    configured: false,
    source: 'unconfigured',
    viewerAllowed: false,
    cameraUrl: null,
    effectiveDisplayUrl: null,
    updatedAt: null,
    updatedBy: null,
  },
  ai: {
    confidenceThreshold: 0.5,
    alertsEnabled: true,
    updatedAt: null,
    updatedBy: null,
  },
  versions: null,
  capabilities: null,
};

const SettingsContext = createContext({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  refreshSettings: async () => null,
  patchSection: () => {},
});

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await apiFetch('/api/settings', {
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data) return null;
      setSettings((prev) => ({ ...prev, ...data }));
      setLoaded(true);
      return data;
    } catch {
      return null;
    }
  }, []);

  const patchSection = useCallback((section, value) => {
    setSettings((prev) => ({
      ...prev,
      [section]: { ...(prev[section] || {}), ...value },
    }));
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  return (
    <SettingsContext.Provider value={{ settings, loaded, refreshSettings, patchSection }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
