import http from 'node:http';
import https from 'node:https';
import { config } from './config.js';
import { getCameraSettings, validateCameraUrl } from './settings.js';

const STALE_AFTER_MS = 2000;
const STATUS_TIMEOUT_MS = 1200;
const STREAM_CONNECT_TIMEOUT_MS = 3000;
const SNAPSHOT_TIMEOUT_MS = 3000;
const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
const FPS_WINDOW_MS = 3000;

function sanitizeDisplayUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    parsed.username = '';
    parsed.password = '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function resolveCameraConfig() {
  const saved = getCameraSettings();
  if (saved.cameraUrl) {
    const check = validateCameraUrl(saved.cameraUrl);
    if (check.ok && check.url) {
      return {
        url: check.url,
        displayUrl: sanitizeDisplayUrl(check.url),
        source: 'settings',
        viewerAllowed: Boolean(saved.viewerAllowed),
        updatedAt: saved.updatedAt,
        updatedBy: saved.updatedBy,
      };
    }
  }
  if (config.cameraUrl) {
    const check = validateCameraUrl(config.cameraUrl);
    if (check.ok && check.url) {
      return {
        url: check.url,
        displayUrl: sanitizeDisplayUrl(check.url),
        source: 'env',
        viewerAllowed: Boolean(saved.viewerAllowed),
        updatedAt: saved.updatedAt,
        updatedBy: saved.updatedBy,
      };
    }
    return {
      url: '',
      displayUrl: '',
      source: 'env_invalid',
      configError: check.error || 'Invalid CAMERA_URL configuration.',
      viewerAllowed: Boolean(saved.viewerAllowed),
      updatedAt: saved.updatedAt,
      updatedBy: saved.updatedBy,
    };
  }
  return {
    url: '',
    displayUrl: '',
    source: 'none',
    viewerAllowed: Boolean(saved.viewerAllowed),
    updatedAt: saved.updatedAt,
    updatedBy: saved.updatedBy,
  };
}

/**
 * Isolated MJPEG camera proxy.
 * Runs completely separately from rover WebSocket and motor control paths.
 */
export function createCameraProxy({ addLog, getSessionId }) {
  const activeStreams = new Set(); // { req, res, abort }
  const frameTimes = [];
  const errorHistory = [];

  let lastLoggedState = null;
  let lastPollAt = 0;
  let pollInFlight = null;
  let lastConfiguredUrl = '';

  let runtime = {
    state: 'unavailable', // unavailable | connecting | live | stale | offline | error
    name: null,
    protocol: 'mjpeg',
    width: null,
    height: null,
    upstreamFps: null,
    lastFrameAt: null,
    uptimeMs: null,
    simulated: null,
    online: null,
    frozen: false,
    error: null,
  };

  function pushError(message) {
    const text = String(message || 'Camera error').slice(0, 180);
    runtime.error = text;
    if (errorHistory[0]?.message !== text || Date.now() - (errorHistory[0]?.ts || 0) > 10000) {
      errorHistory.unshift({ ts: Date.now(), message: text });
      if (errorHistory.length > 20) errorHistory.length = 20;
    }
  }

  function logStateTransition(nextState, detail = '') {
    if (nextState === lastLoggedState) return;
    lastLoggedState = nextState;
    const level =
      nextState === 'error'
        ? 'error'
        : nextState === 'offline' || nextState === 'stale'
          ? 'warning'
          : 'info';
    addLog({
      category: 'camera',
      part: 'camera',
      source: 'server',
      level,
      description: `Camera proxy state changed to ${nextState}${detail ? ` (${detail})` : ''}.`,
      sessionId: getSessionId?.() || null,
    });
  }

  function resetRuntimeForUrl(nextUrl) {
    for (const entry of activeStreams) {
      entry.abort();
    }
    activeStreams.clear();
    frameTimes.length = 0;
    lastPollAt = 0;
    lastConfiguredUrl = nextUrl;
    runtime = {
      state: nextUrl ? 'connecting' : 'unavailable',
      name: null,
      protocol: 'mjpeg',
      width: null,
      height: null,
      upstreamFps: null,
      lastFrameAt: null,
      uptimeMs: null,
      simulated: null,
      online: null,
      frozen: false,
      error: null,
    };
  }

  function measureProxiedFps() {
    const cutoff = Date.now() - FPS_WINDOW_MS;
    while (frameTimes.length > 0 && frameTimes[0] < cutoff) frameTimes.shift();
    if (activeStreams.size === 0 || frameTimes.length < 2) return null;
    const spanSec = Math.max(0.001, (frameTimes[frameTimes.length - 1] - frameTimes[0]) / 1000);
    return Number(((frameTimes.length - 1) / spanSec).toFixed(1));
  }

  function recordFrameArrival(tsMs = Date.now()) {
    runtime.lastFrameAt = tsMs;
    runtime.online = true;
    runtime.frozen = false;
    runtime.error = null;
    frameTimes.push(tsMs);
    const cutoff = tsMs - FPS_WINDOW_MS;
    while (frameTimes.length > 0 && frameTimes[0] < cutoff) frameTimes.shift();
    if (runtime.state !== 'live') {
      runtime.state = 'live';
      logStateTransition('live', 'receiving frames');
    }
  }

  function deriveState(cfg) {
    if (cfg.source === 'env_invalid') {
      pushError(cfg.configError);
      return 'error';
    }
    if (!cfg.url) return 'unavailable';
    if (runtime.state === 'error') return 'error';
    if (runtime.online === false) return 'offline';

    const now = Date.now();
    if (activeStreams.size > 0) {
      if (runtime.lastFrameAt === null) return 'connecting';
      if (now - runtime.lastFrameAt > STALE_AFTER_MS) return 'stale';
      return 'live';
    }

    if (runtime.online === true) {
      if (runtime.frozen) return 'stale';
      if (runtime.lastFrameAt !== null && now - runtime.lastFrameAt > STALE_AFTER_MS) {
        return 'stale';
      }
      return runtime.lastFrameAt !== null ? 'live' : 'connecting';
    }

    return runtime.state || 'connecting';
  }

  async function refreshStatus(cfg) {
    if (!cfg.url) {
      runtime.state = cfg.source === 'env_invalid' ? 'error' : 'unavailable';
      if (cfg.configError) pushError(cfg.configError);
      return;
    }

    const now = Date.now();
    const minInterval = runtime.online === false ? 900 : activeStreams.size > 0 ? 1800 : 500;
    if (pollInFlight) return pollInFlight;
    if (now - lastPollAt < minInterval) return;

    lastPollAt = now;
    pollInFlight = (async () => {
      try {
        const res = await fetch(`${cfg.url}/status`, {
          method: 'GET',
          signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
        });
        if (res.status === 404) {
          // Real ESP32-CAM or generic MJPEG server may not implement /status.
          if (activeStreams.size === 0) {
            runtime.online = null;
            runtime.uptimeMs = null;
            runtime.upstreamFps = null;
            runtime.state = 'connecting';
            runtime.error = null;
          }
          return;
        }
        if (!res.ok) {
          runtime.online = res.status === 503 ? false : null;
          runtime.upstreamFps = null;
          runtime.uptimeMs = null;
          const errText = `Camera status endpoint returned HTTP ${res.status}.`;
          pushError(errText);
          runtime.state = res.status === 503 ? 'offline' : 'error';
          logStateTransition(runtime.state, errText);
          return;
        }
        const data = await res.json();
        runtime.name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : runtime.name;
        runtime.protocol = typeof data.protocol === 'string' ? data.protocol : 'mjpeg';
        runtime.width = typeof data.width === 'number' && Number.isFinite(data.width) ? data.width : runtime.width;
        runtime.height = typeof data.height === 'number' && Number.isFinite(data.height) ? data.height : runtime.height;
        runtime.upstreamFps = typeof data.fps === 'number' && Number.isFinite(data.fps) ? data.fps : null;
        runtime.uptimeMs = typeof data.uptimeMs === 'number' && Number.isFinite(data.uptimeMs) ? data.uptimeMs : null;
        runtime.simulated = typeof data.simulated === 'boolean' ? data.simulated : runtime.simulated;
        runtime.frozen = Boolean(data.frozen);
        runtime.online = typeof data.online === 'boolean' ? data.online : true;

        if (activeStreams.size === 0 && typeof data.lastFrameAt === 'number' && Number.isFinite(data.lastFrameAt)) {
          runtime.lastFrameAt = data.lastFrameAt;
        } else if (activeStreams.size > 0 && runtime.frozen && typeof data.lastFrameAt === 'number') {
          runtime.lastFrameAt = Math.min(runtime.lastFrameAt ?? data.lastFrameAt, data.lastFrameAt);
        }

        if (data.error) {
          pushError(data.error);
        } else if (runtime.online) {
          runtime.error = null;
        }

        const nextState = deriveState(cfg);
        runtime.state = nextState;
        logStateTransition(nextState, runtime.error || '');
      } catch (err) {
        runtime.online = false;
        runtime.upstreamFps = null;
        runtime.uptimeMs = null;
        frameTimes.length = 0;
        const msg =
          err?.name === 'TimeoutError'
            ? 'Camera timed out while checking status.'
            : 'Camera unreachable (offline).';
        pushError(msg);
        runtime.state = 'offline';
        logStateTransition('offline', msg);
      } finally {
        pollInFlight = null;
      }
    })();

    return pollInFlight;
  }

  async function getStatus() {
    const cfg = resolveCameraConfig();
    if (cfg.url !== lastConfiguredUrl) {
      resetRuntimeForUrl(cfg.url);
    }
    await refreshStatus(cfg);

    const state = deriveState(cfg);
    runtime.state = state;
    logStateTransition(state, runtime.error || '');

    const proxiedFps = measureProxiedFps();
    const fps =
      state === 'offline' || state === 'unavailable' || state === 'error'
        ? null
        : state === 'stale'
          ? 0
          : proxiedFps !== null
            ? proxiedFps
            : runtime.upstreamFps;

    const frameAgeMs =
      runtime.lastFrameAt !== null ? Math.max(0, Date.now() - runtime.lastFrameAt) : null;

    return {
      configured: Boolean(cfg.url),
      source: cfg.source,
      viewerAllowed: cfg.viewerAllowed,
      state,
      simulated: runtime.simulated,
      name: runtime.name,
      protocol: runtime.protocol || 'mjpeg',
      width: runtime.width,
      height: runtime.height,
      fps,
      latencyMs: null, // Never fabricated; glass-to-glass camera latency is unmeasured.
      lastFrameAt: runtime.lastFrameAt,
      frameAgeMs,
      uptimeMs: state === 'offline' || state === 'unavailable' ? null : runtime.uptimeMs,
      activeViewers: activeStreams.size,
      staleThresholdMs: STALE_AFTER_MS,
      error: runtime.error,
      errors: errorHistory.slice(0, 10),
    };
  }

  function proxyStream(clientReq, clientRes) {
    const cfg = resolveCameraConfig();
    if (cfg.url !== lastConfiguredUrl) {
      resetRuntimeForUrl(cfg.url);
    }

    if (!cfg.url) {
      runtime.state = cfg.source === 'env_invalid' ? 'error' : 'unavailable';
      const errMsg = cfg.configError || 'No camera address configured (set CAMERA_URL or Admin camera settings).';
      pushError(errMsg);
      clientRes.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      clientRes.end(JSON.stringify({ error: errMsg, state: runtime.state }));
      return;
    }

    const streamUrl = new URL(`${cfg.url}/stream`);
    const transport = streamUrl.protocol === 'https:' ? https : http;
    let closed = false;
    let upstreamRes = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeStreams.delete(streamEntry);
      try { upstreamReq.destroy(); } catch {}
      try { upstreamRes?.destroy(); } catch {}
    };

    const streamEntry = {
      abort: () => {
        cleanup();
        try {
          if (!clientRes.headersSent) {
            clientRes.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            clientRes.end(JSON.stringify({ error: 'Camera stream reset.' }));
          } else {
            clientRes.end();
          }
        } catch {}
      },
    };

    runtime.state = activeStreams.size === 0 && runtime.lastFrameAt === null ? 'connecting' : runtime.state;
    activeStreams.add(streamEntry);

    const upstreamReq = transport.get(
      streamUrl,
      { timeout: STREAM_CONNECT_TIMEOUT_MS, headers: { Accept: 'multipart/x-mixed-replace, */*' } },
      (upRes) => {
        upstreamRes = upRes;
        const ctype = String(upRes.headers['content-type'] || '');

        if (upRes.statusCode !== 200) {
          upRes.resume();
          const msg =
            upRes.statusCode === 503
              ? 'Camera is offline (HTTP 503).'
              : `Camera stream returned HTTP ${upRes.statusCode}.`;
          runtime.online = upRes.statusCode === 503 ? false : null;
          runtime.state = upRes.statusCode === 503 ? 'offline' : 'error';
          lastPollAt = 0;
          pushError(msg);
          logStateTransition(runtime.state, msg);
          cleanup();
          if (!clientRes.headersSent) {
            clientRes.writeHead(upRes.statusCode === 503 ? 503 : 502, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            });
            clientRes.end(JSON.stringify({ error: msg, state: runtime.state }));
          }
          return;
        }

        if (!ctype.toLowerCase().includes('multipart/x-mixed-replace')) {
          upRes.resume();
          const msg = 'Camera stream did not return multipart/x-mixed-replace MJPEG video.';
          runtime.state = 'error';
          pushError(msg);
          logStateTransition('error', msg);
          cleanup();
          if (!clientRes.headersSent) {
            clientRes.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            clientRes.end(JSON.stringify({ error: msg, state: 'error' }));
          }
          return;
        }

        const headerName = upRes.headers['x-sentrix-camera-name'];
        const headerW = Number(upRes.headers['x-sentrix-camera-width']);
        const headerH = Number(upRes.headers['x-sentrix-camera-height']);
        const headerSim = upRes.headers['x-sentrix-simulated'];
        if (typeof headerName === 'string' && headerName.trim()) runtime.name = headerName.trim();
        if (Number.isFinite(headerW) && headerW > 0) runtime.width = headerW;
        if (Number.isFinite(headerH) && headerH > 0) runtime.height = headerH;
        if (headerSim === 'true') runtime.simulated = true;
        runtime.online = true;
        runtime.error = null;

        const boundaryMatch = ctype.match(/boundary=([^;\s"]+)/i);
        const boundaryMarker = boundaryMatch ? `--${boundaryMatch[1]}` : null;
        const markerBuf = boundaryMarker ? Buffer.from(boundaryMarker) : Buffer.from('content-type: image/jpeg');
        let scanTail = Buffer.alloc(0);

        clientRes.writeHead(200, {
          'Content-Type': ctype,
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          'Pragma': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Connection': 'close',
        });

        upRes.on('data', (chunk) => {
          if (closed) return;
          // Count real MJPEG frame boundaries for accurate frame timestamp & FPS tracking.
          const combined = scanTail.length > 0 ? Buffer.concat([scanTail, chunk]) : chunk;
          const haystack = boundaryMarker ? combined : Buffer.from(combined.toString('latin1').toLowerCase());
          let pos = 0;
          let hits = 0;
          while (true) {
            const idx = haystack.indexOf(markerBuf, pos);
            if (idx === -1) break;
            hits += 1;
            pos = idx + markerBuf.length;
          }
          if (hits > 0) {
            const now = Date.now();
            for (let i = 0; i < hits; i += 1) recordFrameArrival(now);
          }
          const keepLen = Math.min(combined.length, markerBuf.length + 4);
          scanTail = combined.subarray(combined.length - keepLen);

          try {
            const ok = clientRes.write(chunk);
            if (!ok) {
              upRes.pause();
              clientRes.once('drain', () => {
                if (!closed) upRes.resume();
              });
            }
          } catch {
            cleanup();
          }
        });

        upRes.on('end', () => {
          if (!closed) {
            runtime.online = false;
            runtime.state = 'offline';
            lastPollAt = 0;
            pushError('Camera stream closed by upstream.');
            logStateTransition('offline', 'upstream stream ended');
          }
          cleanup();
          try { clientRes.end(); } catch {}
        });

        upRes.on('error', () => {
          if (!closed) {
            runtime.online = false;
            runtime.state = 'offline';
            lastPollAt = 0;
            pushError('Camera stream interrupted.');
            logStateTransition('offline', 'upstream stream error');
          }
          cleanup();
          try { clientRes.end(); } catch {}
        });
      }
    );

    upstreamReq.on('timeout', () => {
      runtime.online = false;
      runtime.state = 'offline';
      lastPollAt = 0;
      const msg = 'Timed out connecting to camera stream.';
      pushError(msg);
      logStateTransition('offline', msg);
      cleanup();
      if (!clientRes.headersSent) {
        clientRes.writeHead(504, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        clientRes.end(JSON.stringify({ error: msg, state: 'offline' }));
      } else {
        try { clientRes.end(); } catch {}
      }
    });

    upstreamReq.on('error', () => {
      if (!closed) {
        runtime.online = false;
        runtime.state = 'offline';
        lastPollAt = 0;
        const msg = 'Camera offline or unreachable.';
        pushError(msg);
        logStateTransition('offline', msg);
      }
      cleanup();
      if (!clientRes.headersSent) {
        clientRes.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        clientRes.end(JSON.stringify({ error: 'Camera offline or unreachable.', state: 'offline' }));
      } else {
        try { clientRes.end(); } catch {}
      }
    });

    clientReq.on('close', cleanup);
    clientRes.on('error', cleanup);
  }

  async function proxySnapshot(_clientReq, clientRes, actor) {
    const cfg = resolveCameraConfig();
    if (!cfg.url) {
      clientRes.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      clientRes.end(JSON.stringify({ error: 'No camera address configured.' }));
      return;
    }

    try {
      const res = await fetch(`${cfg.url}/snapshot`, {
        method: 'GET',
        signal: AbortSignal.timeout(SNAPSHOT_TIMEOUT_MS),
      });
      if (!res.ok) {
        runtime.online = res.status === 503 ? false : runtime.online;
        runtime.state = res.status === 503 ? 'offline' : 'error';
        lastPollAt = 0;
        pushError(`Snapshot failed (HTTP ${res.status}).`);
        clientRes.writeHead(res.status === 503 ? 503 : 502, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        clientRes.end(JSON.stringify({ error: `Camera snapshot unavailable (HTTP ${res.status}).` }));
        return;
      }

      const ctype = String(res.headers.get('content-type') || '');
      if (!ctype.toLowerCase().startsWith('image/jpeg')) {
        clientRes.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        clientRes.end(JSON.stringify({ error: 'Camera snapshot was not a valid JPEG image.' }));
        return;
      }

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 4 || buf.length > MAX_SNAPSHOT_BYTES || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) {
        clientRes.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        clientRes.end(JSON.stringify({ error: 'Camera snapshot JPEG failed validation.' }));
        return;
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      addLog({
        category: 'camera',
        part: 'camera',
        source: actor?.role || 'operator',
        level: 'info',
        description: `Camera snapshot captured (${buf.length} bytes).`,
        sessionId: getSessionId?.() || null,
      });

      clientRes.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': buf.length,
        'Content-Disposition': `attachment; filename="sentrix-snapshot-${stamp}.jpg"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Sentrix-Simulated': res.headers.get('x-sentrix-simulated') || '',
      });
      clientRes.end(buf);
    } catch {
      runtime.online = false;
      runtime.state = 'offline';
      lastPollAt = 0;
      pushError('Camera offline while taking snapshot.');
      clientRes.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      clientRes.end(JSON.stringify({ error: 'Camera offline or unreachable.' }));
    }
  }

  function onConfigChanged() {
    const cfg = resolveCameraConfig();
    resetRuntimeForUrl(cfg.url);
    logStateTransition(cfg.url ? 'connecting' : 'unavailable', 'camera settings updated');
  }

  function shutdown() {
    for (const entry of activeStreams) {
      entry.abort();
    }
    activeStreams.clear();
  }

  return {
    getStatus,
    proxyStream,
    proxySnapshot,
    onConfigChanged,
    shutdown,
  };
}
