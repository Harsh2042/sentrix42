import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { findForbiddenKey } from './protocol.js';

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

function writeSettingsFile(all) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getSettingsFilePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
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
  writeSettingsFile(all);

  return { ok: true, settings: next };
}

const DEFAULT_RECORDING_SETTINGS = {
  maxStorageMb: 2048,
  retentionDays: 7,
  autoRecordOnDetection: true,
  clipDurationSec: 10,
  updatedAt: null,
  updatedBy: null,
};

export function getRecordingSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_RECORDING_SETTINGS,
    ...(all.recording || {}),
  };
}

export function validateRecordingSettings(input = {}, base = getRecordingSettings()) {
  const rawMax = input.maxStorageMb !== undefined ? input.maxStorageMb : base.maxStorageMb;
  const rawDays = input.retentionDays !== undefined ? input.retentionDays : base.retentionDays;
  const rawAuto =
    input.autoRecordOnDetection !== undefined ? input.autoRecordOnDetection : base.autoRecordOnDetection;

  const maxStorageMb = Number(rawMax);
  if (!Number.isInteger(maxStorageMb) || maxStorageMb < 10 || maxStorageMb > 102400) {
    return {
      ok: false,
      error: 'Storage limit must be an integer between 10 MB and 102400 MB (100 GB).',
    };
  }
  const retentionDays = Number(rawDays);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 365) {
    return {
      ok: false,
      error: 'Auto-delete retention must be an integer between 1 and 365 days.',
    };
  }
  if (typeof rawAuto !== 'boolean') {
    return { ok: false, error: 'autoRecordOnDetection must be true or false.' };
  }
  return {
    ok: true,
    values: {
      maxStorageMb,
      retentionDays,
      autoRecordOnDetection: rawAuto,
      clipDurationSec: 10,
    },
  };
}

export function saveRecordingSettings({ maxStorageMb, retentionDays, autoRecordOnDetection, username }) {
  const check = validateRecordingSettings({ maxStorageMb, retentionDays, autoRecordOnDetection });
  if (!check.ok) return check;
  const all = loadSettingsFile();
  const next = {
    ...check.values,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
  };
  all.recording = next;
  writeSettingsFile(all);
  return { ok: true, settings: next };
}

// ---------------------------------------------------------------------------
// General, Control & Sensor settings (single source of truth in settings.json)
// ---------------------------------------------------------------------------

const ROBOT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.,()-]{0,38}[A-Za-z0-9)]$/;
const ALLOWED_TIMEZONES = new Set(['local', 'utc']);
const ALLOWED_HOUR_FORMATS = new Set(['24h', '12h']);
const ALLOWED_DATE_ORDERS = new Set(['iso', 'dmy', 'mdy']);
const ALLOWED_DISTANCE_UNITS = new Set(['m', 'cm']);
const ALLOWED_TEMP_UNITS = new Set(['C', 'F']);

const DEFAULT_GENERAL_SETTINGS = {
  robotName: 'Sentrix 2',
  timezone: 'local',
  hourFormat: '24h',
  dateOrder: 'iso',
  updatedAt: null,
  updatedBy: null,
};

export function getGeneralSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_GENERAL_SETTINGS,
    ...(all.general || {}),
  };
}

export function validateGeneralSettings(input, base = getGeneralSettings()) {
  const rawName = input.robotName !== undefined ? input.robotName : base.robotName;
  if (typeof rawName !== 'string') {
    return { ok: false, error: 'Robot name must be text (2–40 characters).' };
  }
  const robotName = rawName.trim().replace(/\s+/g, ' ');
  if (robotName.length < 2 || robotName.length > 40 || !ROBOT_NAME_RE.test(robotName)) {
    return {
      ok: false,
      error: 'Robot name must be 2–40 characters (letters, numbers, spaces, -, _, ., ,, parentheses).',
    };
  }
  const timezone = input.timezone !== undefined ? input.timezone : base.timezone;
  const hourFormat = input.hourFormat !== undefined ? input.hourFormat : base.hourFormat;
  const dateOrder = input.dateOrder !== undefined ? input.dateOrder : base.dateOrder;
  if (!ALLOWED_TIMEZONES.has(timezone)) {
    return { ok: false, error: 'Timezone must be "local" or "utc".' };
  }
  if (!ALLOWED_HOUR_FORMATS.has(hourFormat)) {
    return { ok: false, error: 'Hour format must be "24h" or "12h".' };
  }
  if (!ALLOWED_DATE_ORDERS.has(dateOrder)) {
    return { ok: false, error: 'Date order must be "iso", "dmy", or "mdy".' };
  }
  return { ok: true, values: { robotName, timezone, hourFormat, dateOrder } };
}

export function saveGeneralSettings({ robotName, timezone, hourFormat, dateOrder, username }) {
  const check = validateGeneralSettings({ robotName, timezone, hourFormat, dateOrder });
  if (!check.ok) return check;
  const all = loadSettingsFile();
  const next = {
    ...check.values,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
  };
  all.general = next;
  writeSettingsFile(all);
  return { ok: true, settings: next };
}

const DEFAULT_CONTROL_SETTINGS = {
  stopTimeoutMs: 300,
  joystickSensitivity: 100,
  movementLock: false,
  updatedAt: null,
  updatedBy: null,
};

export function getControlSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_CONTROL_SETTINGS,
    ...(all.control || {}),
  };
}

export function validateControlSettings(input, base = getControlSettings()) {
  const rawTimeout = input.stopTimeoutMs !== undefined ? input.stopTimeoutMs : base.stopTimeoutMs;
  const rawSens = input.joystickSensitivity !== undefined ? input.joystickSensitivity : base.joystickSensitivity;
  const rawLock = input.movementLock !== undefined ? input.movementLock : base.movementLock;

  if (
    typeof rawTimeout !== 'number' ||
    !Number.isInteger(rawTimeout) ||
    rawTimeout < 250 ||
    rawTimeout > 500
  ) {
    return { ok: false, error: 'Stop timeout must be an integer between 250 and 500 ms.' };
  }
  if (
    typeof rawSens !== 'number' ||
    !Number.isInteger(rawSens) ||
    rawSens < 25 ||
    rawSens > 150
  ) {
    return { ok: false, error: 'Joystick sensitivity must be an integer between 25 and 150%.' };
  }
  if (typeof rawLock !== 'boolean') {
    return { ok: false, error: 'Movement lock must be true or false.' };
  }
  return {
    ok: true,
    values: {
      stopTimeoutMs: rawTimeout,
      joystickSensitivity: rawSens,
      movementLock: rawLock,
    },
  };
}

export function saveControlSettings({ stopTimeoutMs, joystickSensitivity, movementLock, username }) {
  const check = validateControlSettings({ stopTimeoutMs, joystickSensitivity, movementLock });
  if (!check.ok) return check;
  const all = loadSettingsFile();
  const next = {
    ...check.values,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
  };
  all.control = next;
  writeSettingsFile(all);
  return { ok: true, settings: next };
}

const DEFAULT_SENSOR_SETTINGS = {
  ultrasonicWarnM: 0.5,
  ultrasonicCritM: 0.25,
  tempWarnC: 45,
  tempCritC: 60,
  distanceUnit: 'm',
  tempUnit: 'C',
  updatedAt: null,
  updatedBy: null,
};

export function getSensorSettings() {
  const all = loadSettingsFile();
  return {
    ...DEFAULT_SENSOR_SETTINGS,
    ...(all.sensors || {}),
  };
}

export function validateSensorSettings(input, base = getSensorSettings()) {
  const ultrasonicWarnM = input.ultrasonicWarnM !== undefined ? input.ultrasonicWarnM : base.ultrasonicWarnM;
  const ultrasonicCritM = input.ultrasonicCritM !== undefined ? input.ultrasonicCritM : base.ultrasonicCritM;
  const tempWarnC = input.tempWarnC !== undefined ? input.tempWarnC : base.tempWarnC;
  const tempCritC = input.tempCritC !== undefined ? input.tempCritC : base.tempCritC;
  const distanceUnit = input.distanceUnit !== undefined ? input.distanceUnit : base.distanceUnit;
  const tempUnit = input.tempUnit !== undefined ? input.tempUnit : base.tempUnit;

  for (const [label, v] of [
    ['ultrasonicWarnM', ultrasonicWarnM],
    ['ultrasonicCritM', ultrasonicCritM],
    ['tempWarnC', tempWarnC],
    ['tempCritC', tempCritC],
  ]) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return { ok: false, error: `${label} must be a valid number.` };
    }
  }
  if (ultrasonicCritM < 0.05 || ultrasonicWarnM > 4.0 || ultrasonicCritM >= ultrasonicWarnM) {
    return {
      ok: false,
      error: 'Ultrasonic limits must satisfy 0.05 m <= critical < warning <= 4.0 m.',
    };
  }
  if (tempWarnC < 0 || tempCritC > 125 || tempCritC <= tempWarnC) {
    return {
      ok: false,
      error: 'Temperature limits must satisfy 0 °C <= warning < critical <= 125 °C.',
    };
  }
  if (!ALLOWED_DISTANCE_UNITS.has(distanceUnit)) {
    return { ok: false, error: 'Distance unit must be "m" or "cm".' };
  }
  if (!ALLOWED_TEMP_UNITS.has(tempUnit)) {
    return { ok: false, error: 'Temperature unit must be "C" or "F".' };
  }
  return {
    ok: true,
    values: {
      ultrasonicWarnM: Number(ultrasonicWarnM.toFixed(2)),
      ultrasonicCritM: Number(ultrasonicCritM.toFixed(2)),
      tempWarnC: Number(tempWarnC.toFixed(1)),
      tempCritC: Number(tempCritC.toFixed(1)),
      distanceUnit,
      tempUnit,
    },
  };
}

export function saveSensorSettings({
  ultrasonicWarnM,
  ultrasonicCritM,
  tempWarnC,
  tempCritC,
  distanceUnit,
  tempUnit,
  username,
}) {
  const check = validateSensorSettings({
    ultrasonicWarnM,
    ultrasonicCritM,
    tempWarnC,
    tempCritC,
    distanceUnit,
    tempUnit,
  });
  if (!check.ok) return check;
  const all = loadSettingsFile();
  const next = {
    ...check.values,
    updatedAt: new Date().toISOString(),
    updatedBy: username || null,
  };
  all.sensors = next;
  writeSettingsFile(all);
  return { ok: true, settings: next };
}

export function getAllSettings() {
  return {
    general: getGeneralSettings(),
    control: getControlSettings(),
    sensors: getSensorSettings(),
    battery: getBatteryLimits(),
    motors: getMotorSettings(),
    logs: getLogRetentionSettings(),
    camera: getCameraSettings(),
    ai: getAiSettings(),
    recording: getRecordingSettings(),
  };
}

const BACKUP_FORMAT = 'sentrix-settings-backup';
const BACKUP_VERSION = 1;
const ALLOWED_BACKUP_SECTIONS = new Set([
  'general',
  'control',
  'sensors',
  'battery',
  'motors',
  'logs',
  'camera',
  'ai',
  'recording',
]);

export function buildSettingsBackup() {
  const s = getAllSettings();
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: {
      general: {
        robotName: s.general.robotName,
        timezone: s.general.timezone,
        hourFormat: s.general.hourFormat,
        dateOrder: s.general.dateOrder,
      },
      control: {
        stopTimeoutMs: s.control.stopTimeoutMs,
        joystickSensitivity: s.control.joystickSensitivity,
        movementLock: s.control.movementLock,
      },
      sensors: {
        ultrasonicWarnM: s.sensors.ultrasonicWarnM,
        ultrasonicCritM: s.sensors.ultrasonicCritM,
        tempWarnC: s.sensors.tempWarnC,
        tempCritC: s.sensors.tempCritC,
        distanceUnit: s.sensors.distanceUnit,
        tempUnit: s.sensors.tempUnit,
      },
      battery: {
        lowVoltageV: s.battery.lowVoltageV,
        criticalVoltageV: s.battery.criticalVoltageV,
      },
      motors: {
        maxSpeedLimitPct: s.motors.maxSpeedLimitPct,
        calibrationFactor: s.motors.calibrationFactor,
      },
      logs: {
        retentionDays: s.logs.retentionDays,
      },
      camera: {
        cameraUrl: s.camera.cameraUrl || '',
        viewerAllowed: Boolean(s.camera.viewerAllowed),
      },
      ai: {
        confidenceThreshold: s.ai.confidenceThreshold,
        alertsEnabled: Boolean(s.ai.alertsEnabled),
      },
      recording: {
        maxStorageMb: s.recording.maxStorageMb,
        retentionDays: s.recording.retentionDays,
        autoRecordOnDetection: Boolean(s.recording.autoRecordOnDetection),
      },
    },
  };
}

export function restoreSettingsBackup(payload, username) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Backup must be a JSON object.' };
  }
  const forbidden = findForbiddenKey(payload);
  if (forbidden) {
    return { ok: false, error: `Backup contains forbidden secret field "${forbidden}".` };
  }
  if (payload.format !== BACKUP_FORMAT || payload.version !== BACKUP_VERSION) {
    return { ok: false, error: `Invalid backup header. Expected format "${BACKUP_FORMAT}" version ${BACKUP_VERSION}.` };
  }
  const incoming = payload.settings;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return { ok: false, error: 'Backup is missing the "settings" object.' };
  }
  for (const key of Object.keys(incoming)) {
    if (!ALLOWED_BACKUP_SECTIONS.has(key)) {
      return { ok: false, error: `Unknown settings section "${key}".` };
    }
  }

  const nowIso = new Date().toISOString();
  const all = loadSettingsFile();
  const nextAll = { ...all };
  const applied = [];

  if (incoming.general !== undefined) {
    if (!incoming.general || typeof incoming.general !== 'object') return { ok: false, error: 'Invalid general section.' };
    const r = validateGeneralSettings(incoming.general, getGeneralSettings());
    if (!r.ok) return { ok: false, error: `general: ${r.error}` };
    nextAll.general = { ...r.values, updatedAt: nowIso, updatedBy: username || null };
    applied.push('general');
  }
  if (incoming.control !== undefined) {
    if (!incoming.control || typeof incoming.control !== 'object') return { ok: false, error: 'Invalid control section.' };
    const r = validateControlSettings(incoming.control, getControlSettings());
    if (!r.ok) return { ok: false, error: `control: ${r.error}` };
    nextAll.control = { ...r.values, updatedAt: nowIso, updatedBy: username || null };
    applied.push('control');
  }
  if (incoming.sensors !== undefined) {
    if (!incoming.sensors || typeof incoming.sensors !== 'object') return { ok: false, error: 'Invalid sensors section.' };
    const r = validateSensorSettings(incoming.sensors, getSensorSettings());
    if (!r.ok) return { ok: false, error: `sensors: ${r.error}` };
    nextAll.sensors = { ...r.values, updatedAt: nowIso, updatedBy: username || null };
    applied.push('sensors');
  }
  if (incoming.battery !== undefined) {
    const b = incoming.battery;
    if (!b || typeof b !== 'object') return { ok: false, error: 'Invalid battery section.' };
    const low = b.lowVoltageV;
    const crit = b.criticalVoltageV;
    if (typeof low !== 'number' || !Number.isFinite(low) || typeof crit !== 'number' || !Number.isFinite(crit) || crit <= 0 || crit >= low || low > 100) {
      return { ok: false, error: 'battery: Must satisfy 0 < criticalVoltageV < lowVoltageV <= 100 V.' };
    }
    nextAll.battery = {
      lowVoltageV: Number(low.toFixed(2)),
      criticalVoltageV: Number(crit.toFixed(2)),
      updatedAt: nowIso,
      updatedBy: username || null,
      note: 'Restored from settings backup.',
    };
    applied.push('battery');
  }
  if (incoming.motors !== undefined) {
    const m = incoming.motors;
    if (!m || typeof m !== 'object') return { ok: false, error: 'Invalid motors section.' };
    if (typeof m.maxSpeedLimitPct !== 'number' || !Number.isInteger(m.maxSpeedLimitPct) || m.maxSpeedLimitPct < 10 || m.maxSpeedLimitPct > 100) {
      return { ok: false, error: 'motors: Speed limit must be an integer between 10 and 100%.' };
    }
    if (typeof m.calibrationFactor !== 'number' || !Number.isFinite(m.calibrationFactor) || m.calibrationFactor < 0.5 || m.calibrationFactor > 2.0) {
      return { ok: false, error: 'motors: Calibration factor must be between 0.50 and 2.00.' };
    }
    nextAll.motors = {
      maxSpeedLimitPct: m.maxSpeedLimitPct,
      calibrationFactor: Number(m.calibrationFactor.toFixed(2)),
      updatedAt: nowIso,
      updatedBy: username || null,
      note: 'Restored from settings backup.',
    };
    applied.push('motors');
  }
  if (incoming.logs !== undefined) {
    const l = incoming.logs;
    if (!l || typeof l !== 'object') return { ok: false, error: 'Invalid logs section.' };
    if (typeof l.retentionDays !== 'number' || !Number.isInteger(l.retentionDays) || l.retentionDays < 1 || l.retentionDays > 365) {
      return { ok: false, error: 'logs: Retention must be an integer between 1 and 365 days.' };
    }
    nextAll.logs = {
      retentionDays: l.retentionDays,
      updatedAt: nowIso,
      updatedBy: username || null,
      note: 'Restored from settings backup.',
    };
    applied.push('logs');
  }
  if (incoming.camera !== undefined) {
    const c = incoming.camera;
    if (!c || typeof c !== 'object') return { ok: false, error: 'Invalid camera section.' };
    const urlCheck = validateCameraUrl(c.cameraUrl);
    if (!urlCheck.ok) return { ok: false, error: `camera: ${urlCheck.error}` };
    if (c.viewerAllowed !== undefined && typeof c.viewerAllowed !== 'boolean') {
      return { ok: false, error: 'camera: viewerAllowed must be true or false.' };
    }
    nextAll.camera = {
      cameraUrl: urlCheck.url,
      viewerAllowed: c.viewerAllowed !== undefined ? c.viewerAllowed : getCameraSettings().viewerAllowed,
      updatedAt: nowIso,
      updatedBy: username || null,
    };
    applied.push('camera');
  }
  if (incoming.ai !== undefined) {
    const a = incoming.ai;
    if (!a || typeof a !== 'object') return { ok: false, error: 'Invalid ai section.' };
    if (typeof a.confidenceThreshold !== 'number' || !Number.isFinite(a.confidenceThreshold) || a.confidenceThreshold < 0.1 || a.confidenceThreshold > 0.99) {
      return { ok: false, error: 'ai: confidenceThreshold must be a number between 0.10 and 0.99.' };
    }
    if (a.alertsEnabled !== undefined && typeof a.alertsEnabled !== 'boolean') {
      return { ok: false, error: 'ai: alertsEnabled must be true or false.' };
    }
    nextAll.ai = {
      confidenceThreshold: Number(a.confidenceThreshold.toFixed(2)),
      alertsEnabled: a.alertsEnabled !== undefined ? a.alertsEnabled : getAiSettings().alertsEnabled,
      updatedAt: nowIso,
      updatedBy: username || null,
    };
    applied.push('ai');
  }
  if (incoming.recording !== undefined) {
    const rec = incoming.recording;
    if (!rec || typeof rec !== 'object') return { ok: false, error: 'Invalid recording section.' };
    const r = validateRecordingSettings(rec, getRecordingSettings());
    if (!r.ok) return { ok: false, error: `recording: ${r.error}` };
    nextAll.recording = { ...r.values, updatedAt: nowIso, updatedBy: username || null };
    applied.push('recording');
  }

  if (applied.length === 0) {
    return { ok: false, error: 'Backup contains no supported settings sections.' };
  }

  writeSettingsFile(nextAll);
  return { ok: true, applied, settings: getAllSettings() };
}
