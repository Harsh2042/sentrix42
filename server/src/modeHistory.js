import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const MAX_HISTORY = 100;

function getHistoryFilePath() {
  return path.join(config.dataDir, 'mode-history.json');
}

export function loadModeHistory() {
  const filePath = getHistoryFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch (err) {
    console.error('[mode-history] Failed to read mode history:', err.message);
    return [];
  }
}

export function recordModeEvent({
  username = null,
  role = null,
  fromMode = null,
  toMode = null,
  status = 'accepted', // 'accepted' | 'rejected'
  errorCode = null,
  reason = null,
  source = 'server',
}) {
  const entries = loadModeHistory();
  const entry = {
    id: `mh-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    epochMs: Date.now(),
    username,
    role,
    fromMode,
    toMode,
    status,
    errorCode,
    reason,
    source,
  };
  const next = [entry, ...entries].slice(0, MAX_HISTORY);
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const filePath = getHistoryFilePath();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ entries: next }, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error('[mode-history] Failed to persist mode history:', err.message);
  }
  return entry;
}
