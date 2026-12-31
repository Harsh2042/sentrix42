import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import { recordAudit } from './audit.js';
import { addLog } from './logsDb.js';

export const ALLOWED_GPS_SOURCE_TYPES = ['esp32', 'external_api'];
export const ALLOWED_GPS_FIX_TYPES = ['none', '2d', '3d', 'dgps', 'rtk_float', 'rtk_fixed'];
const VALID_SOURCE_ID_RE = /^gps-[a-zA-Z0-9_-]{3,40}$/;
const MIN_INTERVAL_MS = 1000;
const MAX_INTERVAL_MS = 60000;
const FETCH_TIMEOUT_MS = 4000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  '0.0.0.0',
]);
const FORBIDDEN_PAYLOAD_SECRET_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'authorization',
  'wifi_psk',
  'private_key',
]);

function getStorePath() {
  return path.join(config.dataDir, 'gps-sources.json');
}

function defaultStore() {
  return {
    sources: [
      {
        id: 'gps-rover-esp32',
        name: 'Rover ESP32 GPS',
        type: 'esp32',
        apiUrl: '',
        apiToken: '',
        updateIntervalMs: 1000,
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        updatedBy: 'system',
      },
    ],
    googleMapsApiKey: '',
    googleMapsKeyUpdatedAt: null,
    googleMapsKeyUpdatedBy: null,
  };
}

function loadStore() {
  const filePath = getStorePath();
  if (!fs.existsSync(filePath)) return defaultStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return defaultStore();
    return {
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      googleMapsApiKey: typeof parsed.googleMapsApiKey === 'string' ? parsed.googleMapsApiKey : '',
      googleMapsKeyUpdatedAt: parsed.googleMapsKeyUpdatedAt || null,
      googleMapsKeyUpdatedBy: parsed.googleMapsKeyUpdatedBy || null,
    };
  } catch {
    return defaultStore();
  }
}

function saveStore(store) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const filePath = getStorePath();
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

export function maskSecret(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const s = value.trim();
  if (s.length <= 4) return '••••';
  return `••••${s.slice(-4)}`;
}

function redactSecret(text, secret) {
  let out = String(text || '');
  if (secret && typeof secret === 'string' && secret.length >= 3) {
    out = out.split(secret).join('[REDACTED]');
  }
  return out.slice(0, 200);
}

function getLocalInterfaceAddresses() {
  const addrs = new Set();
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info?.address) addrs.add(info.address.toLowerCase());
    }
  }
  return addrs;
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isBlockedIpv4(ip) {
  const num = ipv4ToInt(ip);
  if (num === null) return true;
  const inCidr = (base, bits) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (num & mask) === (ipv4ToInt(base) & mask);
  };
  return (
    inCidr('0.0.0.0', 8) || // Unspecified / "this" network
    inCidr('10.0.0.0', 8) || // Private RFC1918
    inCidr('100.64.0.0', 10) || // Carrier-grade NAT
    inCidr('127.0.0.0', 8) || // Loopback
    inCidr('169.254.0.0', 16) || // Link-local / cloud metadata
    inCidr('172.16.0.0', 12) || // Private RFC1918
    inCidr('192.168.0.0', 16) || // Private RFC1918
    inCidr('198.18.0.0', 15) || // Benchmarking
    inCidr('224.0.0.0', 4) || // Multicast
    inCidr('240.0.0.0', 4) // Reserved / broadcast
  );
}

export function isBlockedIpAddress(rawIp, localIfaces = getLocalInterfaceAddresses()) {
  if (typeof rawIp !== 'string' || !rawIp.trim()) return true;
  const ip = rawIp.trim().toLowerCase().split('%')[0];
  if (localIfaces.has(ip)) return true;

  const ver = net.isIP(ip);
  if (ver === 4) return isBlockedIpv4(ip);
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    // Unwrap IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1).
    if (ip.startsWith('::ffff:')) {
      const rest = ip.slice(7);
      if (net.isIP(rest) === 4) return isBlockedIpv4(rest);
      const hexParts = rest.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isBlockedIpv4(v4);
        }
      }
      return true;
    }
    // Block unique-local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8).
    const first = parseInt(ip.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export function validateExternalGpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'External API URL is required.' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Enter a valid http:// or https:// URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Do not embed usernames or passwords in the API URL. Use the API token field.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local')) {
    return { ok: false, error: 'Addresses pointing to this server or local host are blocked.' };
  }
  if (net.isIP(host) && isBlockedIpAddress(host)) {
    return { ok: false, error: 'Loopback, private, and link-local IP addresses are blocked.' };
  }
  return { ok: true, url: parsed.toString(), hostname: host };
}

async function assertHostResolvesPublic(hostname, lookupFn) {
  const localIfaces = getLocalInterfaceAddresses();
  if (net.isIP(hostname)) {
    if (isBlockedIpAddress(hostname, localIfaces)) {
      return { ok: false, error: 'Loopback, private, and link-local IP addresses are blocked.' };
    }
    return { ok: true };
  }
  let records;
  try {
    records = await lookupFn(hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, error: 'Could not resolve External GPS API hostname.' };
  }
  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, error: 'External GPS API hostname did not resolve to an address.' };
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec?.address, localIfaces)) {
      return { ok: false, error: 'Resolved address points to this server or a private/local network (blocked).' };
    }
  }
  return { ok: true };
}

function checkOptionalNumber(obj, key, min, max, integerOnly = false) {
  const val = obj[key];
  if (val === undefined || val === null) return { ok: true, value: null };
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { ok: false, error: `Field "${key}" must be a number or null.` };
  }
  if (integerOnly && !Number.isInteger(val)) {
    return { ok: false, error: `Field "${key}" must be an integer or null.` };
  }
  if (val < min || val > max) {
    return { ok: false, error: `Field "${key}" must be between ${min} and ${max}.` };
  }
  return { ok: true, value: val };
}

/**
 * Strictly validates External GPS API JSON using canonical docs/messages.md field names.
 * Never invents 0,0 coordinates or accepts unknown secret keys.
 */
export function validateExternalGpsPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'External GPS API must return a JSON object.' };
  }
  for (const k of Object.keys(raw)) {
    if (FORBIDDEN_PAYLOAD_SECRET_KEYS.has(k.toLowerCase())) {
      return { ok: false, error: `Forbidden secret field "${k}" in GPS API response.` };
    }
  }
  if (typeof raw.fix_type !== 'string' || !ALLOWED_GPS_FIX_TYPES.includes(raw.fix_type)) {
    return {
      ok: false,
      error: `Field "fix_type" must be one of: ${ALLOWED_GPS_FIX_TYPES.join(', ')}.`,
    };
  }

  let lat = null;
  let lon = null;
  if (raw.fix_type === 'none') {
    if (raw.lat_deg !== undefined && raw.lat_deg !== null) {
      return { ok: false, error: 'When fix_type is "none", lat_deg must be null.' };
    }
    if (raw.lon_deg !== undefined && raw.lon_deg !== null) {
      return { ok: false, error: 'When fix_type is "none", lon_deg must be null.' };
    }
  } else {
    if (typeof raw.lat_deg !== 'number' || !Number.isFinite(raw.lat_deg) || raw.lat_deg < -90 || raw.lat_deg > 90) {
      return { ok: false, error: 'Field "lat_deg" must be a finite number between -90 and 90.' };
    }
    if (typeof raw.lon_deg !== 'number' || !Number.isFinite(raw.lon_deg) || raw.lon_deg < -180 || raw.lon_deg > 180) {
      return { ok: false, error: 'Field "lon_deg" must be a finite number between -180 and 180.' };
    }
    lat = Number(raw.lat_deg.toFixed(6));
    lon = Number(raw.lon_deg.toFixed(6));
  }

  const alt = checkOptionalNumber(raw, 'alt_m', -500, 20000);
  if (!alt.ok) return alt;
  const spd = checkOptionalNumber(raw, 'speed_mps', 0, 200);
  if (!spd.ok) return spd;
  const hdg = checkOptionalNumber(raw, 'heading_deg', 0, 360);
  if (!hdg.ok) return hdg;
  const hdop = checkOptionalNumber(raw, 'hdop', 0, 100);
  if (!hdop.ok) return hdop;
  const sats = checkOptionalNumber(raw, 'satellites', 0, 100, true);
  if (!sats.ok) return sats;
  const fixAge = checkOptionalNumber(raw, 'fix_age_ms', 0, 86_400_000, true);
  if (!fixAge.ok) return fixAge;
  const updTs = checkOptionalNumber(raw, 'updated_at_ms', 0, Number.MAX_SAFE_INTEGER, true);
  if (!updTs.ok) return updTs;

  if (raw.simulated !== undefined && typeof raw.simulated !== 'boolean') {
    return { ok: false, error: 'Field "simulated" must be true or false.' };
  }

  return {
    ok: true,
    simulated: Boolean(raw.simulated),
    updatedAtMs: updTs.value,
    gps: {
      fix_type: raw.fix_type,
      lat_deg: lat,
      lon_deg: lon,
      alt_m: alt.value,
      speed_mps: spd.value,
      heading_deg: hdg.value,
      hdop: hdop.value,
      satellites: sats.value,
      fix_age_ms: fixAge.value,
    },
  };
}

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\r\n\t]+/g, ' ').slice(0, maxLen);
}

function isValidInterval(val) {
  return typeof val === 'number' && Number.isInteger(val) && val >= MIN_INTERVAL_MS && val <= MAX_INTERVAL_MS;
}

function hasValidCoords(gps) {
  return Boolean(
    gps &&
      gps.fix_type &&
      gps.fix_type !== 'none' &&
      typeof gps.lat_deg === 'number' &&
      Number.isFinite(gps.lat_deg) &&
      typeof gps.lon_deg === 'number' &&
      Number.isFinite(gps.lon_deg)
  );
}

async function readBoundedText(res, maxBytes) {
  const contentLen = Number(res.headers.get('content-length') || '0');
  if (contentLen > maxBytes) {
    throw new Error(`GPS API response exceeded ${maxBytes} bytes limit.`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    throw new Error(`GPS API response exceeded ${maxBytes} bytes limit.`);
  }
  return new TextDecoder('utf-8').decode(buf);
}

/**
 * GPS Source Management & isolated External GPS API poller.
 * Strictly isolated from rover control: GPS data can NEVER move the rover.
 */
export function createGpsSourceService({
  getLatestSensors,
  onExternalGpsSample,
  _fetchFn = fetch,
  _lookupFn = dns.lookup,
} = {}) {
  let pollTimer = null;
  let pollInFlight = false;
  let runtime = {
    sourceId: null,
    state: 'unavailable', // unavailable | online | no_fix | stale | offline | error
    simulated: false,
    lastUpdatedAt: null,
    lastError: null,
    latencyMs: null,
    gps: null,
  };

  function ensureInitialized() {
    const filePath = getStorePath();
    if (!fs.existsSync(filePath)) {
      const store = defaultStore();
      saveStore(store);
      return store;
    }
    return loadStore();
  }

  function getEnabledSource(store = ensureInitialized()) {
    return store.sources.find((s) => s.enabled) || null;
  }

  function computeEsp32Status() {
    const entry = getLatestSensors?.() || null;
    const payload = entry?.payload || null;
    const gps = payload?.gps || null;
    const rawTs = payload?.updated_at_ms?.gps;
    const receivedAt = entry?.receivedAt ?? null;
    const now = Date.now();
    const staleAfterMs = 3000;

    if (!payload || !gps) {
      return {
        state: 'unavailable',
        simulated: Boolean(config.roverSimulated),
        stale: false,
        staleAfterMs,
        lastUpdatedAt: null,
        ageMs: null,
        gps: null,
        error: null,
      };
    }
    const lastUpdatedAt = receivedAt;
    const ageMs = lastUpdatedAt != null ? Math.max(0, now - lastUpdatedAt) : null;
    const missingTs = typeof rawTs !== 'number' || !Number.isFinite(rawTs) || rawTs < 0;
    const stale = !missingTs && ageMs !== null && ageMs > staleAfterMs;
    const state = missingTs
      ? 'stale'
      : stale
        ? 'stale'
        : hasValidCoords(gps)
          ? 'online'
          : 'no_fix';
    return {
      state,
      simulated: Boolean(config.roverSimulated),
      stale,
      staleAfterMs,
      lastUpdatedAt,
      ageMs,
      gps,
      error: null,
    };
  }

  function computeExternalStatus(src) {
    const staleAfterMs = Math.max(3000, src.updateIntervalMs * 3);
    if (runtime.sourceId !== src.id) {
      return {
        state: 'unavailable',
        simulated: false,
        stale: false,
        staleAfterMs,
        lastUpdatedAt: null,
        ageMs: null,
        gps: null,
        error: null,
      };
    }
    const now = Date.now();
    const ageMs = runtime.lastUpdatedAt != null ? Math.max(0, now - runtime.lastUpdatedAt) : null;
    const stale = runtime.lastUpdatedAt != null && ageMs !== null && ageMs > staleAfterMs;
    const state = runtime.state === 'error' || runtime.state === 'offline'
      ? runtime.state
      : !runtime.gps
        ? 'unavailable'
        : stale
          ? 'stale'
          : hasValidCoords(runtime.gps)
            ? 'online'
            : 'no_fix';
    return {
      state,
      simulated: Boolean(runtime.simulated),
      stale,
      staleAfterMs,
      lastUpdatedAt: runtime.lastUpdatedAt,
      ageMs,
      gps: runtime.gps,
      error: runtime.lastError,
    };
  }

  function publicSource(src) {
    const live = src.enabled
      ? src.type === 'esp32'
        ? computeEsp32Status()
        : computeExternalStatus(src)
      : {
          state: 'unavailable',
          simulated: src.type === 'esp32' ? Boolean(config.roverSimulated) : false,
          lastUpdatedAt: null,
          gps: null,
          error: null,
        };
    return {
      id: src.id,
      name: src.name,
      type: src.type,
      apiUrl: src.type === 'external_api' ? src.apiUrl : '',
      hasApiToken: Boolean(src.apiToken),
      apiTokenMasked: maskSecret(src.apiToken),
      updateIntervalMs: src.updateIntervalMs,
      enabled: Boolean(src.enabled),
      state: live.state,
      simulated: live.simulated,
      lastUpdatedAt: live.lastUpdatedAt,
      lat_deg: live.gps?.lat_deg ?? null,
      lon_deg: live.gps?.lon_deg ?? null,
      fix_type: live.gps?.fix_type ?? null,
      error: live.error,
      createdAt: src.createdAt,
      updatedAt: src.updatedAt,
      updatedBy: src.updatedBy || null,
    };
  }

  async function fetchExternalGpsOnce(apiUrl, apiToken) {
    const urlCheck = validateExternalGpsUrl(apiUrl);
    if (!urlCheck.ok) {
      return { ok: false, state: 'error', error: urlCheck.error };
    }
    const dnsCheck = await assertHostResolvesPublic(urlCheck.hostname, _lookupFn);
    if (!dnsCheck.ok) {
      return { ok: false, state: 'error', error: dnsCheck.error };
    }

    const headers = { Accept: 'application/json' };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;

    const started = Date.now();
    try {
      const res = await _fetchFn(urlCheck.url, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      const latencyMs = Math.max(0, Date.now() - started);

      // Block ALL redirects (prevents SSRF redirect chains to localhost/metadata).
      if (res.status >= 300 && res.status < 400) {
        return {
          ok: false,
          state: 'error',
          latencyMs,
          error: `Redirects are blocked for security (HTTP ${res.status}).`,
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          state: res.status === 503 ? 'offline' : 'error',
          latencyMs,
          error: `GPS API returned HTTP ${res.status}.`,
        };
      }

      const text = await readBoundedText(res, MAX_RESPONSE_BYTES);
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        return {
          ok: false,
          state: 'error',
          latencyMs,
          error: 'GPS API did not return valid JSON.',
        };
      }

      const check = validateExternalGpsPayload(json);
      if (!check.ok) {
        return { ok: false, state: 'error', latencyMs, error: check.error };
      }

      return {
        ok: true,
        state: hasValidCoords(check.gps) ? 'online' : 'no_fix',
        latencyMs,
        simulated: check.simulated,
        updatedAtMs: check.updatedAtMs,
        gps: check.gps,
      };
    } catch (err) {
      const msg = redactSecret(err?.message || 'Request failed.', apiToken);
      return {
        ok: false,
        state: 'offline',
        error: `Could not reach External GPS API: ${msg}`,
      };
    }
  }

  async function pollEnabledExternalOnce() {
    if (pollInFlight) return;
    const store = ensureInitialized();
    const enabled = getEnabledSource(store);
    if (!enabled || enabled.type !== 'external_api') return;

    pollInFlight = true;
    try {
      const res = await fetchExternalGpsOnce(enabled.apiUrl, enabled.apiToken);
      const now = Date.now();
      if (!res.ok) {
        runtime = {
          ...runtime,
          sourceId: enabled.id,
          state: res.state || 'error',
          lastError: res.error || 'External GPS error.',
          latencyMs: res.latencyMs ?? null,
        };
        return;
      }
      const sampleTs = res.updatedAtMs ?? now;
      runtime = {
        sourceId: enabled.id,
        state: res.state,
        simulated: res.simulated,
        lastUpdatedAt: sampleTs <= now + 2000 ? sampleTs : now,
        lastError: null,
        latencyMs: res.latencyMs ?? null,
        gps: res.gps,
      };
      if (hasValidCoords(res.gps) && typeof onExternalGpsSample === 'function') {
        onExternalGpsSample({
          gps: res.gps,
          simulated: res.simulated,
          updated_at_ms: { gps: sampleTs },
        });
      }
    } finally {
      pollInFlight = false;
    }
  }

  function reschedulePoller() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    const store = ensureInitialized();
    const enabled = getEnabledSource(store);
    if (!enabled || enabled.type !== 'external_api') return;

    pollEnabledExternalOnce().catch(() => {});
    pollTimer = setInterval(() => {
      pollEnabledExternalOnce().catch(() => {});
    }, enabled.updateIntervalMs);
    pollTimer.unref?.();
  }

  function start() {
    ensureInitialized();
    reschedulePoller();
  }

  function stop() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function listForAdmin() {
    const store = ensureInitialized();
    return {
      sources: store.sources.map(publicSource),
      googleMapsKeyConfigured: Boolean(store.googleMapsApiKey),
      googleMapsKeyMasked: maskSecret(store.googleMapsApiKey),
      googleMapsKeyUpdatedAt: store.googleMapsKeyUpdatedAt,
      googleMapsKeyUpdatedBy: store.googleMapsKeyUpdatedBy,
    };
  }

  function addSource({ body, username, role, ip }) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
    }
    const name = cleanText(body.name, 60);
    if (!name) return { ok: false, status: 400, error: 'GPS source name is required (1–60 characters).' };
    const type = String(body.type || '');
    if (!ALLOWED_GPS_SOURCE_TYPES.includes(type)) {
      return { ok: false, status: 400, error: 'Type must be "esp32" or "external_api".' };
    }
    const updateIntervalMs = Number(body.updateIntervalMs ?? (type === 'esp32' ? 1000 : 2000));
    if (!isValidInterval(updateIntervalMs)) {
      return { ok: false, status: 400, error: `Update interval must be an integer between ${MIN_INTERVAL_MS} and ${MAX_INTERVAL_MS} ms.` };
    }

    let apiUrl = '';
    let apiToken = '';
    if (type === 'external_api') {
      const check = validateExternalGpsUrl(body.apiUrl);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
      apiUrl = check.url;
      apiToken = typeof body.apiToken === 'string' ? body.apiToken.trim().slice(0, 512) : '';
    }

    const store = ensureInitialized();
    if (store.sources.length >= 20) {
      return { ok: false, status: 409, error: 'Maximum of 20 GPS sources reached.' };
    }

    const enableNow = Boolean(body.enabled);
    if (enableNow) {
      for (const s of store.sources) s.enabled = false;
    }

    const now = Date.now();
    const id = `gps-${crypto.randomBytes(5).toString('hex')}`;
    store.sources.push({
      id,
      name,
      type,
      apiUrl,
      apiToken,
      updateIntervalMs,
      enabled: enableNow,
      createdAt: now,
      updatedAt: now,
      updatedBy: username,
    });
    saveStore(store);
    if (enableNow) {
      runtime = { sourceId: null, state: 'unavailable', simulated: false, lastUpdatedAt: null, lastError: null, latencyMs: null, gps: null };
      reschedulePoller();
    }

    recordAudit({
      event: 'gps_source_added',
      username,
      role,
      channel: 'http',
      action: 'POST /api/gps/sources',
      reason: `${type}:${name} (enabled=${enableNow})`,
      ip,
    });
    addLog({
      category: 'operator',
      part: 'server',
      source: role,
      level: 'info',
      description: `GPS source added: ${name} (type=${type}, enabled=${enableNow}).`,
    });
    return { ok: true, status: 201, id, ...listForAdmin() };
  }

  function updateSource({ id, body, username, role, ip }) {
    if (!VALID_SOURCE_ID_RE.test(String(id || ''))) {
      return { ok: false, status: 400, error: 'Invalid GPS source ID.' };
    }
    const store = ensureInitialized();
    const existing = store.sources.find((s) => s.id === id);
    if (!existing) return { ok: false, status: 404, error: 'GPS source not found.' };

    const nextName = body.name !== undefined ? cleanText(body.name, 60) : existing.name;
    if (!nextName) return { ok: false, status: 400, error: 'GPS source name cannot be empty.' };
    const nextType = body.type !== undefined ? String(body.type) : existing.type;
    if (!ALLOWED_GPS_SOURCE_TYPES.includes(nextType)) {
      return { ok: false, status: 400, error: 'Type must be "esp32" or "external_api".' };
    }
    const nextInterval = body.updateIntervalMs !== undefined ? Number(body.updateIntervalMs) : existing.updateIntervalMs;
    if (!isValidInterval(nextInterval)) {
      return { ok: false, status: 400, error: `Update interval must be an integer between ${MIN_INTERVAL_MS} and ${MAX_INTERVAL_MS} ms.` };
    }

    let nextUrl = '';
    let nextToken = '';
    if (nextType === 'external_api') {
      const check = validateExternalGpsUrl(body.apiUrl !== undefined ? body.apiUrl : existing.apiUrl);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
      nextUrl = check.url;
      if (body.clearApiToken === true) {
        nextToken = '';
      } else if (typeof body.apiToken === 'string' && body.apiToken.trim()) {
        nextToken = body.apiToken.trim().slice(0, 512);
      } else {
        nextToken = existing.type === 'external_api' ? existing.apiToken : '';
      }
    }

    existing.name = nextName;
    existing.type = nextType;
    existing.apiUrl = nextUrl;
    existing.apiToken = nextToken;
    existing.updateIntervalMs = nextInterval;
    if (body.enabled === true) {
      for (const s of store.sources) s.enabled = s.id === id;
    } else if (body.enabled === false) {
      existing.enabled = false;
    }
    existing.updatedAt = Date.now();
    existing.updatedBy = username;
    saveStore(store);

    if (runtime.sourceId === id) {
      runtime = { sourceId: null, state: 'unavailable', simulated: false, lastUpdatedAt: null, lastError: null, latencyMs: null, gps: null };
    }
    reschedulePoller();

    recordAudit({
      event: 'gps_source_updated',
      username,
      role,
      channel: 'http',
      action: `PUT /api/gps/sources/${id}`,
      reason: `${nextType}:${nextName}`,
      ip,
    });
    return { ok: true, status: 200, ...listForAdmin() };
  }

  function deleteSource({ id, username, role, ip }) {
    if (!VALID_SOURCE_ID_RE.test(String(id || ''))) {
      return { ok: false, status: 400, error: 'Invalid GPS source ID.' };
    }
    const store = ensureInitialized();
    const idx = store.sources.findIndex((s) => s.id === id);
    if (idx === -1) return { ok: false, status: 404, error: 'GPS source not found.' };
    const [removed] = store.sources.splice(idx, 1);
    saveStore(store);
    if (runtime.sourceId === id) {
      runtime = { sourceId: null, state: 'unavailable', simulated: false, lastUpdatedAt: null, lastError: null, latencyMs: null, gps: null };
    }
    reschedulePoller();

    recordAudit({
      event: 'gps_source_deleted',
      username,
      role,
      channel: 'http',
      action: `DELETE /api/gps/sources/${id}`,
      reason: removed.name,
      ip,
    });
    return { ok: true, status: 200, ...listForAdmin() };
  }

  function enableSource({ id, username, role, ip }) {
    const store = ensureInitialized();
    if (id === 'none') {
      for (const s of store.sources) s.enabled = false;
      saveStore(store);
      reschedulePoller();
      return { ok: true, status: 200, ...listForAdmin() };
    }
    const target = store.sources.find((s) => s.id === id);
    if (!target) return { ok: false, status: 404, error: 'GPS source not found.' };
    for (const s of store.sources) {
      s.enabled = s.id === id;
      if (s.id === id) {
        s.updatedAt = Date.now();
        s.updatedBy = username;
      }
    }
    saveStore(store);
    runtime = { sourceId: null, state: 'unavailable', simulated: false, lastUpdatedAt: null, lastError: null, latencyMs: null, gps: null };
    reschedulePoller();

    recordAudit({
      event: 'gps_source_enabled',
      username,
      role,
      channel: 'http',
      action: `POST /api/gps/sources/${id}/enable`,
      reason: `${target.type}:${target.name}`,
      ip,
    });
    return { ok: true, status: 200, ...listForAdmin() };
  }

  async function testSource({ id, body = {} }) {
    const store = ensureInitialized();
    const existing = id ? store.sources.find((s) => s.id === id) : null;
    if (id && !existing) {
      return { ok: false, status: 404, error: 'GPS source not found.' };
    }
    const type = body.type || existing?.type || '';
    if (type === 'esp32') {
      const live = computeEsp32Status();
      return {
        ok: live.state === 'online' || live.state === 'no_fix',
        status: 200,
        result: {
          ok: live.state === 'online' || live.state === 'no_fix',
          type: 'esp32',
          state: live.state,
          simulated: live.simulated,
          lastUpdatedAt: live.lastUpdatedAt,
          gps: live.gps,
          message:
            live.state === 'online'
              ? `Rover ESP32 GPS reporting ${live.gps.fix_type} fix (${live.gps.lat_deg}, ${live.gps.lon_deg})${live.simulated ? ' [Simulated]' : ''}.`
              : live.state === 'no_fix'
                ? 'Rover ESP32 GPS reachable, waiting for fix (No fix).'
                : live.state === 'stale'
                  ? 'Rover ESP32 GPS data is Stale.'
                  : 'Rover ESP32 GPS is Unavailable.',
        },
      };
    }
    if (type !== 'external_api') {
      return { ok: false, status: 400, error: 'Type must be "esp32" or "external_api".' };
    }

    const urlToTest = body.apiUrl !== undefined ? body.apiUrl : existing?.apiUrl;
    const tokenToTest =
      typeof body.apiToken === 'string' && body.apiToken.trim()
        ? body.apiToken.trim()
        : existing?.apiToken || '';

    const fetched = await fetchExternalGpsOnce(urlToTest, tokenToTest);
    return {
      ok: fetched.ok,
      status: 200,
      result: {
        ok: fetched.ok,
        type: 'external_api',
        state: fetched.state,
        simulated: Boolean(fetched.simulated),
        latencyMs: fetched.latencyMs ?? null,
        lastUpdatedAt: fetched.ok ? Date.now() : null,
        gps: fetched.ok ? fetched.gps : null,
        message: fetched.ok
          ? fetched.state === 'online'
            ? `Connected (${fetched.latencyMs} ms): ${fetched.gps.fix_type} fix at ${fetched.gps.lat_deg}, ${fetched.gps.lon_deg}${fetched.simulated ? ' [Simulated]' : ''}.`
            : `Connected (${fetched.latencyMs} ms): No fix yet.`
          : fetched.error,
      },
    };
  }

  function saveGoogleMapsApiKey({ key, username, role, ip }) {
    if (key !== '' && key !== null && key !== undefined && typeof key !== 'string') {
      return { ok: false, status: 400, error: 'Google Maps API key must be a string.' };
    }
    const trimmed = typeof key === 'string' ? key.trim() : '';
    if (trimmed.length > 256) {
      return { ok: false, status: 400, error: 'Google Maps API key is too long.' };
    }
    if (/\s/.test(trimmed)) {
      return { ok: false, status: 400, error: 'Google Maps API key must not contain spaces.' };
    }
    const store = ensureInitialized();
    store.googleMapsApiKey = trimmed;
    store.googleMapsKeyUpdatedAt = new Date().toISOString();
    store.googleMapsKeyUpdatedBy = username || null;
    saveStore(store);

    recordAudit({
      event: trimmed ? 'google_maps_key_updated' : 'google_maps_key_cleared',
      username,
      role,
      channel: 'http',
      action: 'POST /api/gps/google-maps-key',
      reason: trimmed ? 'configured' : 'cleared', // Never log key value.
      ip,
    });
    return { ok: true, status: 200, ...listForAdmin() };
  }

  /**
   * Public (authenticated) active GPS state for Map & Navigation.
   * NEVER exposes apiUrl or apiToken.
   */
  function getActiveMapGps() {
    const store = ensureInitialized();
    const enabled = getEnabledSource(store);
    if (!enabled) {
      return {
        enabled: false,
        sourceId: null,
        sourceName: null,
        sourceType: null,
        state: 'unavailable',
        simulated: false,
        stale: false,
        staleAfterMs: 3000,
        lastUpdatedAt: null,
        ageMs: null,
        gps: null,
        error: null,
      };
    }
    const live = enabled.type === 'esp32' ? computeEsp32Status() : computeExternalStatus(enabled);
    return {
      enabled: true,
      sourceId: enabled.id,
      sourceName: enabled.name,
      sourceType: enabled.type,
      state: live.state,
      simulated: live.simulated,
      stale: live.stale,
      staleAfterMs: live.staleAfterMs,
      lastUpdatedAt: live.lastUpdatedAt,
      ageMs: live.ageMs,
      gps: live.gps,
      error: live.error,
    };
  }

  function getActiveSourceType() {
    const enabled = getEnabledSource();
    return enabled ? enabled.type : null;
  }

  /**
   * Returns browser-side Google Maps JS API config for authenticated users.
   * Note: Google Maps JS API keys are inherently visible to the browser; restrict in Cloud Console.
   */
  function getPublicMapConfig() {
    const store = ensureInitialized();
    const key = store.googleMapsApiKey || '';
    return {
      hasGoogleMapsKey: Boolean(key),
      googleMapsApiKey: key || null,
      keySource: key ? 'device_management' : 'env_or_none',
    };
  }

  return {
    start,
    stop,
    listForAdmin,
    addSource,
    updateSource,
    deleteSource,
    enableSource,
    testSource,
    saveGoogleMapsApiKey,
    getActiveMapGps,
    getActiveSourceType,
    getPublicMapConfig,
    pollEnabledExternalOnce,
  };
}
