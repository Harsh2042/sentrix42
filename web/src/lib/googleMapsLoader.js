/**
 * Dynamic Library Import loader for the Google Maps JavaScript API.
 *
 * Design & compliance rules:
 * - Reads key ONLY from import.meta.env.VITE_GOOGLE_MAPS_API_KEY (never hardcoded, never in Git).
 * - Never exposes the raw API key in returned config objects, UI text, or logs.
 * - Never injects scripts into index.html (rest of the app stays 100% offline-ready).
 * - Never caches map scripts or map tiles for offline use (Google Maps Platform Terms).
 * - Detects offline state, load failure, timeout, and window.gm_authFailure cleanly so the
 *   UI immediately falls back to PlainGridMap without blank screens or crashes.
 */

const LOAD_TIMEOUT_MS = 8000;
const SCRIPT_ID = 'sentrix-gmaps-bootstrap';
const DEFAULT_MAP_ID = 'DEMO_MAP_ID';

let loadPromise = null;
let authFailed = false;
const authFailureListeners = new Set();

function readApiKey(overrideKey = '') {
  if (typeof overrideKey === 'string' && overrideKey.trim()) {
    return overrideKey.trim();
  }
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_GOOGLE_MAPS_API_KEY : '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function readMapId() {
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_GOOGLE_MAPS_MAP_ID : '';
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || DEFAULT_MAP_ID;
}

export function getGoogleMapsConfig(overrideKey = '') {
  return {
    hasKey: Boolean(readApiKey(overrideKey)),
    mapId: readMapId(),
  };
}

export function subscribeGoogleMapsAuthFailure(listener) {
  authFailureListeners.add(listener);
  if (authFailed) {
    listener({
      reason: 'auth_failed',
      message: 'Google Maps API key was rejected or billing is not enabled. Showing plain coordinate grid.',
    });
  }
  return () => authFailureListeners.delete(listener);
}

function installAuthFailureHook() {
  if (typeof window === 'undefined') return;
  if (window.__sentrixGmAuthHooked) return;
  const prev = window.gm_authFailure;
  window.gm_authFailure = function sentrixGmAuthFailure() {
    authFailed = true;
    const payload = {
      reason: 'auth_failed',
      message: 'Google Maps API key was rejected or billing is not enabled. Showing plain coordinate grid.',
    };
    for (const cb of authFailureListeners) {
      try {
        cb(payload);
      } catch {
        // ignore listener error
      }
    }
    if (typeof prev === 'function') {
      try {
        prev();
      } catch {
        // ignore previous handler error
      }
    }
  };
  window.__sentrixGmAuthHooked = true;
}

/**
 * Official Google Maps JavaScript API Dynamic Library Import bootstrap pattern.
 * Loads only on demand when Map & Navigation opens with a valid key and online connection.
 */
function bootstrapDynamicLoader(apiKey) {
  const w = window;
  const g = { key: apiKey, v: 'weekly' };
  const c = 'google';
  const l = 'importLibrary';
  const q = '__ib__';
  w[c] = w[c] || {};
  const d = (w[c].maps = w[c].maps || {});
  if (d[l]) return;

  const r = new Set();
  const e = new URLSearchParams();
  let h = null;

  const loadScript = () =>
    h ||
    (h = new Promise((resolve, reject) => {
      const a = document.createElement('script');
      a.id = SCRIPT_ID;
      a.async = true;
      e.set('libraries', [...r].join(','));
      for (const k of Object.keys(g)) {
        e.set(
          k.replace(/[A-Z]/g, (t) => `_${t[0].toLowerCase()}`),
          String(g[k])
        );
      }
      e.set('callback', `${c}.maps.${q}`);
      a.src = `https://maps.${c}apis.com/maps/api/js?${e.toString()}`;
      a.referrerPolicy = 'strict-origin-when-cross-origin';
      d[q] = resolve;
      a.onerror = () => {
        h = null;
        reject(new Error('Google Maps script failed to load.'));
      };
      document.head.appendChild(a);
    }));

  d[l] = (libName, ...rest) => {
    r.add(libName);
    return loadScript().then(() => d[l](libName, ...rest));
  };
}

export function resetGoogleMapsLoader() {
  loadPromise = null;
  authFailed = false;
  if (typeof document !== 'undefined') {
    const existing = document.getElementById(SCRIPT_ID);
    if (existing) existing.remove();
  }
  if (typeof window !== 'undefined' && window.google?.maps && !window.google.maps.Map) {
    try {
      delete window.google.maps.importLibrary;
    } catch {
      // ignore read-only property
    }
  }
}

export async function loadGoogleMapsLibraries(overrideKey = '') {
  const apiKey = readApiKey(overrideKey);
  if (!apiKey) {
    return {
      ok: false,
      reason: 'missing_key',
      message: 'Google Maps API key is not configured (set it in Device Management → GPS or web/.env). Showing plain coordinate grid.',
    };
  }
  if (authFailed) {
    return {
      ok: false,
      reason: 'auth_failed',
      message: 'Google Maps API key was rejected or billing is not enabled. Showing plain coordinate grid.',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      reason: 'offline',
      message: 'No internet connection detected. Showing plain coordinate grid (tiles are never cached offline).',
    };
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'Browser environment unavailable for Google Maps.',
    };
  }

  installAuthFailureHook();

  if (!loadPromise) {
    loadPromise = (async () => {
      bootstrapDynamicLoader(apiKey);
      let timeoutId;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = window.setTimeout(
          () => reject(new Error('Google Maps timed out while loading.')),
          LOAD_TIMEOUT_MS
        );
      });
      try {
        const libs = await Promise.race([
          Promise.all([
            window.google.maps.importLibrary('maps'),
            window.google.maps.importLibrary('marker'),
          ]),
          timeoutPromise,
        ]);
        if (authFailed) {
          return {
            ok: false,
            reason: 'auth_failed',
            message: 'Google Maps API key was rejected or billing is not enabled. Showing plain coordinate grid.',
          };
        }
        const [mapsLib, markerLib] = libs;
        return {
          ok: true,
          mapsLib,
          markerLib,
          mapId: readMapId(),
        };
      } catch (err) {
        loadPromise = null;
        const msg = err?.message || 'Google Maps could not be loaded.';
        const isTimeout = /timed out/i.test(msg);
        return {
          ok: false,
          reason: isTimeout ? 'timeout' : 'load_failed',
          message: isTimeout
            ? 'Google Maps took too long to respond. Showing plain coordinate grid.'
            : 'Could not reach Google Maps (no internet or blocked host). Showing plain coordinate grid.',
        };
      } finally {
        if (timeoutId) window.clearTimeout(timeoutId);
      }
    })();
  }

  return loadPromise;
}
