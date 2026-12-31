/**
 * Backend API and WebSocket URL resolution.
 *
 * Local development: leave VITE_API_BASE_URL and VITE_SERVER_WS_URL unset so Vite's
 * same-origin proxy handles /api/* and /ws/client with SameSite=Strict cookies.
 *
 * Production (Vercel HTTPS frontend -> Railway HTTPS/WSS Node.js backend):
 *   VITE_API_BASE_URL=https://<your-railway-service>.up.railway.app
 *   VITE_SERVER_WS_URL=wss://<your-railway-service>.up.railway.app/ws/client  (optional; auto-derived)
 *
 * Security: NEVER put ESP32 credentials, ROVER_AUTH_TOKEN, AI_INGEST_TOKEN,
 * tunnel secrets, or passwords in VITE_* variables.
 */

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

export function resolveBackendConfig({
  apiBaseUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_API_BASE_URL : '',
  serverWsUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_SERVER_WS_URL : '',
  windowLocation = typeof window !== 'undefined' ? window.location : null,
} = {}) {
  const rawApi = String(apiBaseUrl || '').trim().replace(/\/+$/, '');
  const rawWs = String(serverWsUrl || '').trim();
  const pageIsHttps = windowLocation?.protocol === 'https:';

  let normalizedApiBase = '';
  let configError = null;

  if (rawApi) {
    try {
      const parsed = new URL(rawApi);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        configError = 'VITE_API_BASE_URL must use https:// (or http:// on localhost only).';
      } else if (parsed.username || parsed.password) {
        configError = 'VITE_API_BASE_URL must not contain embedded credentials.';
      } else if (pageIsHttps && parsed.protocol !== 'https:' && !isLoopbackHost(parsed.hostname)) {
        configError = 'Production HTTPS site requires an HTTPS backend URL (VITE_API_BASE_URL).';
      } else {
        normalizedApiBase = parsed.origin + parsed.pathname.replace(/\/+$/, '');
      }
    } catch {
      configError = 'VITE_API_BASE_URL is not a valid URL.';
    }
  }

  let normalizedWsUrl = '';
  if (rawWs) {
    try {
      const parsedWs = new URL(rawWs);
      if (parsedWs.protocol !== 'wss:' && parsedWs.protocol !== 'ws:') {
        configError = configError || 'VITE_SERVER_WS_URL must use wss:// (or ws:// on localhost only).';
      } else if (parsedWs.username || parsedWs.password) {
        configError = configError || 'VITE_SERVER_WS_URL must not contain embedded credentials.';
      } else if (pageIsHttps && parsedWs.protocol !== 'wss:' && !isLoopbackHost(parsedWs.hostname)) {
        configError = configError || 'Production HTTPS site requires secure wss:// (VITE_SERVER_WS_URL).';
      } else {
        normalizedWsUrl = parsedWs.toString();
      }
    } catch {
      configError = configError || 'VITE_SERVER_WS_URL is not a valid WebSocket URL.';
    }
  } else if (normalizedApiBase) {
    try {
      const derived = new URL(normalizedApiBase);
      derived.protocol = derived.protocol === 'https:' ? 'wss:' : 'ws:';
      derived.pathname = '/ws/client';
      derived.search = '';
      derived.hash = '';
      normalizedWsUrl = derived.toString();
    } catch {
      normalizedWsUrl = '';
    }
  } else if (windowLocation) {
    const proto = windowLocation.protocol === 'https:' ? 'wss:' : 'ws:';
    normalizedWsUrl = `${proto}//${windowLocation.host}/ws/client`;
  } else {
    normalizedWsUrl = 'ws://127.0.0.1:3001/ws/client';
  }

  let crossOrigin = false;
  if (normalizedApiBase && windowLocation) {
    try {
      crossOrigin = new URL(normalizedApiBase).origin !== windowLocation.origin;
    } catch {
      crossOrigin = false;
    }
  }

  return {
    apiBaseUrl: normalizedApiBase,
    wsUrl: normalizedWsUrl,
    crossOrigin,
    credentials: crossOrigin ? 'include' : 'same-origin',
    configError,
    isBackendUnconfiguredOnRemoteHttps:
      Boolean(windowLocation) &&
      pageIsHttps &&
      !isLoopbackHost(windowLocation.hostname) &&
      !normalizedApiBase,
  };
}

export const BACKEND_CONFIG = resolveBackendConfig();

export function apiUrl(path) {
  if (!path || typeof path !== 'string') return '';
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!BACKEND_CONFIG.apiBaseUrl) return normalizedPath;
  return `${BACKEND_CONFIG.apiBaseUrl}${normalizedPath}`;
}

export function apiFetch(path, init = {}) {
  return fetch(apiUrl(path), {
    credentials: BACKEND_CONFIG.credentials,
    ...init,
  });
}

export function getDefaultWsUrl() {
  return BACKEND_CONFIG.wsUrl;
}
