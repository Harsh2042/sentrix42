import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { recordAudit } from './audit.js';

const MAX_ALERTS = 200;

const CODE_TITLES = {
  ESTOP_ACTIVE: 'Emergency Stop Active',
  PHYSICAL_ESTOP_ENGAGED: 'Physical Emergency Stop Engaged',
  COMM_LOSS: 'Connection Lost',
  COMM_DEGRADED: 'Weak / Degraded Connection',
  CAMERA_OFFLINE: 'Camera Lost',
  CAMERA_FAULT: 'Camera Failure',
  SENSOR_FAULT: 'Sensor Failure',
  SENSOR_TIMEOUT: 'Sensor Timeout',
  MOTOR_FAULT: 'Motor Driver Failure',
  OVERCURRENT_FAULT: 'Overcurrent Fault',
  AI_FAULT: 'AI Failure',
  AI_UNAVAILABLE: 'AI Unavailable',
  AI_OBJECT_DETECTED: 'Object Detected (AI)',
  LOW_BATTERY: 'Low Battery Warning',
  BATTERY_CRITICAL: 'Critical Battery',
  LEASE_EXPIRED: 'Motion Lease Expired',
  THERMAL_FAULT: 'Thermal Fault',
  ROVER_OFFLINE: 'Rover Offline',
};

function getAlertsFilePath() {
  return path.join(config.dataDir, 'alerts.json');
}

function loadAlerts() {
  const filePath = getAlertsFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch (err) {
    console.error('[alerts] Failed to read alerts store:', err.message);
    return [];
  }
}

function saveAlerts(entries) {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const filePath = getAlertsFilePath();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ entries: entries.slice(0, MAX_ALERTS) }, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error('[alerts] Failed to persist alerts:', err.message);
  }
}

export function listAlerts() {
  const entries = loadAlerts();
  const unreadCount = entries.filter((a) => a.status === 'active').length;
  return { entries, unreadCount };
}

export function recordIncomingAlert(payload, source = 'rover') {
  if (!payload || typeof payload !== 'object') return null;
  const entries = loadAlerts();
  const now = Date.now();
  const id = payload.alert_id || `alrt-${now.toString(36)}`;
  const code = payload.code || payload.error_code || 'UNKNOWN';
  const category = payload.category || 'system';
  const level = payload.severity || 'info';
  const title = CODE_TITLES[code] || code;
  const isCleared = payload.event === 'cleared' || payload.active === false;

  const existingIdx = entries.findIndex((a) => a.id === id);

  if (existingIdx >= 0) {
    const existing = entries[existingIdx];
    const updated = {
      ...existing,
      title,
      level: isCleared ? existing.level : level,
      category,
      code,
      description: payload.message || existing.description,
      source: payload.source_subsystem || source,
      updatedAt: now,
      status: isCleared ? 'resolved' : existing.status === 'resolved' ? 'active' : existing.status,
      resolvedAt: isCleared ? (payload.cleared_at || now) : existing.resolvedAt,
      resolvedBy: isCleared ? (existing.resolvedBy || source) : existing.resolvedBy,
    };
    entries[existingIdx] = updated;
    saveAlerts(entries);
    if (category === 'safety' || level === 'critical' || level === 'fatal') {
      recordAudit({
        event: isCleared ? 'safety_alert_cleared' : 'safety_alert_updated',
        username: source,
        channel: 'alert',
        action: `${category}:${code}`,
        reason: updated.description,
      });
    }
    return updated;
  }

  const entry = {
    id,
    title,
    level,
    category,
    code,
    description: payload.message || title,
    source: payload.source_subsystem || source,
    raisedAt: payload.raised_at || now,
    updatedAt: now,
    status: isCleared ? 'resolved' : 'active', // 'active' | 'acknowledged' | 'resolved'
    acknowledgedAt: null,
    acknowledgedBy: null,
    resolvedAt: isCleared ? (payload.cleared_at || now) : null,
    resolvedBy: isCleared ? source : null,
  };
  entries.unshift(entry);
  saveAlerts(entries);

  if (category === 'safety' || level === 'critical' || level === 'fatal') {
    recordAudit({
      event: isCleared ? 'safety_alert_cleared' : 'safety_alert_raised',
      username: source,
      channel: 'alert',
      action: `${category}:${code}`,
      reason: entry.description,
    });
  }
  return entry;
}

export function acknowledgeAlert({ id, username, role, ip }) {
  const entries = loadAlerts();
  const idx = entries.findIndex((a) => a.id === id);
  if (idx === -1) return { ok: false, status: 404, error: 'Alert not found.' };
  const target = entries[idx];
  if (target.status === 'resolved') {
    return { ok: true, alert: target };
  }
  // Acknowledging does NOT mark the alert resolved/fixed!
  target.status = 'acknowledged';
  target.acknowledgedAt = Date.now();
  target.acknowledgedBy = username;
  target.updatedAt = Date.now();
  entries[idx] = target;
  saveAlerts(entries);

  recordAudit({
    event: 'alert_acknowledged',
    username,
    role,
    channel: 'http',
    action: `${target.category}:${target.code}`,
    reason: 'Acknowledged (not resolved / not fixed)',
    ip,
  });
  return { ok: true, alert: target };
}

export function resolveAlert({ id, username, role, ip, emergencyLatched }) {
  const entries = loadAlerts();
  const idx = entries.findIndex((a) => a.id === id);
  if (idx === -1) return { ok: false, status: 404, error: 'Alert not found.' };
  const target = entries[idx];

  if (target.code === 'ESTOP_ACTIVE' && emergencyLatched) {
    recordAudit({
      event: 'rejected_action',
      username,
      role,
      channel: 'http',
      action: `resolve:${target.id}`,
      reason: 'ESTOP_ACTIVE',
      ip,
    });
    return {
      ok: false,
      status: 409,
      error: 'Cannot resolve Emergency Stop alert while Emergency is still latched. Reset Emergency first.',
    };
  }

  target.status = 'resolved';
  target.resolvedAt = Date.now();
  target.resolvedBy = username;
  target.updatedAt = Date.now();
  entries[idx] = target;
  saveAlerts(entries);

  recordAudit({
    event: 'alert_resolved',
    username,
    role,
    channel: 'http',
    action: `${target.category}:${target.code}`,
    reason: 'Resolved by operator',
    ip,
  });
  return { ok: true, alert: target };
}
