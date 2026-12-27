import http from 'node:http';
import { renderTestFrameJpeg } from './jpeg.js';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4002);
const CAMERA_NAME = process.env.CAMERA_NAME || 'Simulated Test Camera';
const WIDTH = Math.max(160, Math.min(1280, Math.floor(Number(process.env.CAMERA_WIDTH || 320) / 8) * 8));
const HEIGHT = Math.max(120, Math.min(720, Math.floor(Number(process.env.CAMERA_HEIGHT || 240) / 8) * 8));
const TARGET_FPS = Math.max(1, Math.min(20, Number(process.env.CAMERA_FPS || 8)));
const BOUNDARY = 'sentrix-frame';

const startedAt = Date.now();
const clients = new Set();

let online = true;
let frozen = false;
let frameSeq = 0;
let lastFrameAt = null;
let lastFrameJpeg = null;
let lastError = null;
const frameTimes = [];

function measureFps() {
  const cutoff = Date.now() - 3000;
  while (frameTimes.length > 0 && frameTimes[0] < cutoff) frameTimes.shift();
  if (frameTimes.length < 2) return online && !frozen ? null : 0;
  const spanSec = Math.max(0.001, (frameTimes[frameTimes.length - 1] - frameTimes[0]) / 1000);
  return Number(((frameTimes.length - 1) / spanSec).toFixed(1));
}

function writeFrameToClient(res, jpeg, ts, seq) {
  try {
    res.write(
      `--${BOUNDARY}\r\n` +
      `Content-Type: image/jpeg\r\n` +
      `Content-Length: ${jpeg.length}\r\n` +
      `X-Sentrix-Frame-Time: ${ts}\r\n` +
      `X-Sentrix-Frame-Seq: ${seq}\r\n\r\n`
    );
    res.write(jpeg);
    res.write('\r\n');
  } catch {
    clients.delete(res);
  }
}

function generateTick() {
  if (!online || frozen) return;
  const now = Date.now();
  frameSeq += 1;
  try {
    const jpeg = renderTestFrameJpeg({ width: WIDTH, height: HEIGHT, frameSeq, nowMs: now });
    lastFrameJpeg = jpeg;
    lastFrameAt = now;
    lastError = null;
    frameTimes.push(now);
    for (const res of clients) {
      writeFrameToClient(res, jpeg, now, frameSeq);
    }
  } catch (err) {
    lastError = err.message || 'Frame encode error';
  }
}

const frameTimer = setInterval(generateTick, Math.round(1000 / TARGET_FPS));
generateTick();

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
      if (raw.length > 2048) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function getStatus() {
  return {
    simulated: true,
    name: CAMERA_NAME,
    protocol: 'mjpeg',
    online,
    frozen,
    width: WIDTH,
    height: HEIGHT,
    targetFps: TARGET_FPS,
    fps: online ? measureFps() : null,
    framesSent: frameSeq,
    clients: clients.size,
    lastFrameAt,
    uptimeMs: Date.now() - startedAt,
    error: lastError,
  };
}

function closeAllClients() {
  for (const res of clients) {
    try { res.end(); } catch {}
  }
  clients.clear();
}

function isBrowserHttpRequest(req) {
  return Boolean(req.headers.origin || req.headers['sec-fetch-site']);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS' || isBrowserHttpRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'Direct browser calls to pretend-camera are forbidden. Use server /api/camera/*.' }));
    return;
  }
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/status')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(getStatus()));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/snapshot') {
    if (!online || !lastFrameJpeg) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Camera offline or no frame available.' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': lastFrameJpeg.length,
      'Cache-Control': 'no-store',
      'X-Sentrix-Camera-Name': CAMERA_NAME,
      'X-Sentrix-Frame-Time': String(lastFrameAt),
      'X-Sentrix-Frame-Seq': String(frameSeq),
      'X-Sentrix-Simulated': 'true',
    });
    res.end(lastFrameJpeg);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/stream') {
    if (!online) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Camera offline.' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'Pragma': 'no-cache',
      'Connection': 'close',
      'X-Sentrix-Camera-Name': CAMERA_NAME,
      'X-Sentrix-Camera-Width': String(WIDTH),
      'X-Sentrix-Camera-Height': String(HEIGHT),
      'X-Sentrix-Simulated': 'true',
    });
    clients.add(res);
    if (lastFrameJpeg) {
      writeFrameToClient(res, lastFrameJpeg, lastFrameAt, frameSeq);
    }
    req.on('close', () => clients.delete(res));
    res.on('error', () => clients.delete(res));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/sim/control') {
    try {
      const body = await readJson(req);
      if (body.action === 'stop') {
        online = false;
        frozen = false;
        lastError = 'Simulated camera stopped';
        closeAllClients();
      } else if (body.action === 'start') {
        online = true;
        frozen = false;
        lastError = null;
        generateTick();
      } else if (body.action === 'freeze') {
        frozen = true;
      } else if (body.action === 'unfreeze') {
        frozen = false;
        generateTick();
      } else {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'action must be start, stop, freeze, or unfreeze.' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(getStatus()));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/sim/crash') {
    online = false;
    lastError = 'Simulated camera crash';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, crashed: true }));
    closeAllClients();
    setTimeout(() => {
      clearInterval(frameTimer);
      server.close(() => process.exit(1));
    }, 50);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(`[SIMULATED CAMERA] Listening on http://${HOST}:${PORT} (/stream | /snapshot | /status | /sim/control | /sim/crash)`);
  console.log(`[SIMULATED CAMERA] ${CAMERA_NAME} (${WIDTH}x${HEIGHT} @ ${TARGET_FPS} FPS MJPEG, separate from rover control)`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    clearInterval(frameTimer);
    closeAllClients();
    server.close(() => process.exit(0));
  });
}
