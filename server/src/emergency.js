import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

function getStateFilePath() {
  return path.join(config.dataDir, 'emergency-state.json');
}

function defaultState() {
  return {
    estopLatched: false,
    status: 'idle', // 'idle' | 'stop_sent' | 'stopped' | 'unconfirmed'
    triggeredBy: null,
    triggeredRole: null,
    triggeredAt: null,
    confirmedAt: null,
    reason: null,
    note: null,
    lastResetBy: null,
    lastResetRole: null,
    lastResetAt: null,
  };
}

let state = defaultState();
let loaded = false;

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const filePath = getStateFilePath();
  if (!fs.existsSync(filePath)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (raw && typeof raw === 'object') {
      state = { ...defaultState(), ...raw };
    }
  } catch (err) {
    console.error('[emergency] Failed to read emergency state:', err.message);
  }
}

function persist() {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const filePath = getStateFilePath();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error('[emergency] Failed to persist emergency state:', err.message);
  }
}

export function getEmergencyState() {
  ensureLoaded();
  return { ...state };
}

export function setEmergencyStopSent({ username, role, reason, note = null }) {
  ensureLoaded();
  state = {
    ...state,
    estopLatched: true,
    status: 'stop_sent',
    triggeredBy: username || state.triggeredBy,
    triggeredRole: role || state.triggeredRole,
    triggeredAt: Date.now(),
    confirmedAt: null,
    reason: reason || 'operator_estop',
    note: note || null,
  };
  persist();
  return getEmergencyState();
}

export function setEmergencyStopped({ reason } = {}) {
  ensureLoaded();
  state = {
    ...state,
    estopLatched: true,
    status: 'stopped',
    confirmedAt: Date.now(),
    triggeredAt: state.triggeredAt || Date.now(),
    reason: state.reason || reason || 'operator_estop',
  };
  persist();
  return getEmergencyState();
}

export function setEmergencyUnconfirmed() {
  ensureLoaded();
  state = {
    ...state,
    estopLatched: true,
    status: 'unconfirmed',
    confirmedAt: null,
  };
  persist();
  return getEmergencyState();
}

export function clearEmergencyState({ username, role }) {
  ensureLoaded();
  state = {
    ...defaultState(),
    lastResetBy: username || null,
    lastResetRole: role || null,
    lastResetAt: Date.now(),
  };
  persist();
  return getEmergencyState();
}
