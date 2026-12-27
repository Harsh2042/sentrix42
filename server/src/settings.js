import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const DEFAULT_BATTERY_LIMITS = {
  lowVoltageV: 11.1,
  criticalVoltageV: 10.5,
  updatedAt: null,
  updatedBy: null,
  note: 'Illustrative default limits — update after selecting battery pack in docs/parts-list.md.',
};

function getSettingsFilePath() {
  return path.join(config.dataDir, 'settings.json');
}

function loadSettingsFile() {
  const filePath = getSettingsFilePath();
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

export function getBatteryLimits() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_BATTERY_LIMITS,
    ...(all.battery || {}),
  };
}

export function saveBatteryLimits({ lowVoltageV, criticalVoltageV, username }) {
  if (
    typeof lowVoltageV !== 'number' ||
    !Number.isFinite(lowVoltageV) ||
    typeof criticalVoltageV !== 'number' ||
    !Number.isFinite(criticalVoltageV)
  ) {
    return { ok: false, error: 'Limits must be valid numbers.' };
  }
  if (criticalVoltageV <= 0 || criticalVoltageV >= lowVoltageV || lowVoltageV > 100) {
    return {
      ok: false,
      error: 'Must satisfy 0 < criticalVoltageV < lowVoltageV <= 100 V.',
    };
  }

  const all = loadSettingsFile();
  const next = {
    lowVoltageV: Number(lowVoltageV.toFixed(2)),
    criticalVoltageV: Number(criticalVoltageV.toFixed(2)),
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
    note: 'Configured safe limits from Settings.',
  };
  all.battery = next;

  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getSettingsFilePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);

  return { ok: true, limits: next };
}

const DEFAULT_MOTOR_SETTINGS = {
  maxSpeedLimitPct: 80,
  calibrationFactor: 1.0,
  updatedAt: null,
  updatedBy: null,
  note: 'Configured motor limit and calibration factor (authorized users only).',
};

export function getMotorSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_MOTOR_SETTINGS,
    ...(all.motors || {}),
  };
}

export function saveMotorSettings({ maxSpeedLimitPct, calibrationFactor, username }) {
  if (
    typeof maxSpeedLimitPct !== 'number' ||
    !Number.isFinite(maxSpeedLimitPct) ||
    !Number.isInteger(maxSpeedLimitPct) ||
    maxSpeedLimitPct < 10 ||
    maxSpeedLimitPct > 100
  ) {
    return { ok: false, error: 'Speed limit must be an integer between 10 and 100%.' };
  }
  if (
    typeof calibrationFactor !== 'number' ||
    !Number.isFinite(calibrationFactor) ||
    calibrationFactor < 0.5 ||
    calibrationFactor > 2.0
  ) {
    return { ok: false, error: 'Calibration factor must be between 0.50 and 2.00.' };
  }

  const all = loadSettingsFile();
  const next = {
    maxSpeedLimitPct,
    calibrationFactor: Number(calibrationFactor.toFixed(2)),
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
    note: 'Configured motor limit and calibration factor.',
  };
  all.motors = next;

  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getSettingsFilePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);

  return { ok: true, settings: next };
}

const DEFAULT_LOG_RETENTION = {
  retentionDays: 30,
  updatedAt: null,
  updatedBy: null,
  note: 'Automatic SQLite log pruning threshold (1–365 days).',
};

export function getLogRetentionSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_LOG_RETENTION,
    ...(all.logs || {}),
  };
}

export function saveLogRetentionSettings({ retentionDays, username }) {
  if (
    typeof retentionDays !== 'number' ||
    !Number.isInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > 365
  ) {
    return { ok: false, error: 'Retention must be an integer between 1 and 365 days.' };
  }
  const all = loadSettingsFile();
  const next = {
    retentionDays,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
    note: 'Automatic SQLite log pruning threshold.',
  };
  all.logs = next;

  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getSettingsFilePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);

  return { ok: true, settings: next };
}

const DEFAULT_CAMERA_SETTINGS = {
  cameraUrl: '',
  viewerAllowed: false,
  updatedAt: null,
  updatedBy: null,
};

export function validateCameraUrl(raw) {
  if (raw === '' || raw === null || raw === undefined) return { ok: true, url: '' };
  if (typeof raw !== 'string') return { ok: false, error: 'Camera URL must be a string.' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, url: '' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Camera URL must be a valid http:// or https:// URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Camera URL must use http:// or https://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Camera URL must not include embedded passwords or usernames.' };
  }
  // Remove trailing slash so appending /stream, /snapshot, /status stays clean.
  return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
}

export function getCameraSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_CAMERA_SETTINGS,
    ...(all.camera || {}),
  };
}

export function saveCameraSettings({ cameraUrl, viewerAllowed, username }) {
  const cur = getCameraSettings();
  let nextUrl = cur.cameraUrl;
  if (cameraUrl !== undefined) {
    const check = validateCameraUrl(cameraUrl);
    if (!check.ok) return check;
    nextUrl = check.url;
  }
  const nextViewer = typeof viewerAllowed === 'boolean' ? viewerAllowed : cur.viewerAllowed;

  const all = loadSettingsFile();
  const next = {
    cameraUrl: nextUrl,
    viewerAllowed: nextViewer,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
  };
  all.camera = next;

  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getSettingsFilePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);

  return { ok: true, settings: next };
}

const DEFAULT_AI_SETTINGS = {
  confidenceThreshold: 0.5,
  alertsEnabled: true,
  updatedAt: null,
  updatedBy: null,
};

export function getAiSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_AI_SETTINGS,
    ...(all.ai || {}),
  };
}

export function saveAiSettings({ confidenceThreshold, alertsEnabled, username }) {
  const cur = getAiSettings();
  let nextConf = cur.confidenceThreshold;
  if (confidenceThreshold !== undefined) {
    const n = Number(confidenceThreshold);
    if (!Number.isFinite(n) || n < 0.1 || n > 0.99) {
      return { ok: false, error: 'confidenceThreshold must be a number between 0.10 and 0.99.' };
    }
    nextConf = Number(n.toFixed(2));
  }
  const nextAlerts = typeof alertsEnabled === 'boolean' ? alertsEnabled : cur.alertsEnabled;

  const all = loadSettingsFile();
  const next = {
    confidenceThreshold: nextConf,
    alertsEnabled: nextAlerts,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
  };
  all.ai = next;

  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getSettingsFilePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);

  return { ok: true, settings: next };
}
