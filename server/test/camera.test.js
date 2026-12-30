import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { waitForHealth } from './helpers.js';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const getCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

test('camera proxy: auth/RBAC, viewer toggle, snapshot, stale, driving while streaming, camera crash isolation', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-camtest-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');

  const ROVER_PORT = '4292';
  const CAM_PORT = '4293';
  const SERVER_PORT = '3292';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const WS_URL = `ws://127.0.0.1:${SERVER_PORT}/ws/client`;
  const SIM_ROVER = `http://127.0.0.1:${ROVER_PORT}`;
  const SIM_CAM = `http://127.0.0.1:${CAM_PORT}`;

  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    CAMERA_URL: SIM_CAM,
    ROVER_MAX_SPEED_PCT: '80',
  };

  let rover, cam, server;
  let opWsObj;
  let streamAbort;

  async function openWs(cookie, tabId) {
    const ws = new WebSocket(`${WS_URL}?tabId=${encodeURIComponent(tabId)}`, {
      headers: { Cookie: cookie },
    });
    const acks = new Map();
    let seq = 0;
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('unexpected-response', (_req, res) => reject(new Error(`WS_HTTP_${res.statusCode}`)));
      ws.once('error', reject);
    });
    ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString('utf8'));
      if (msg.type === 'command.ack' && msg.request_id) acks.set(msg.request_id, msg);
    });
    return {
      ws,
      send: async (type, payload) => {
        seq += 1;
        const reqId = `cam-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`;
        ws.send(JSON.stringify({
          version: '1.0', type, seq, timestamp: Date.now(),
          source: 'web_app', target: 'rover', request_id: reqId, payload,
        }));
        const end = Date.now() + 2500;
        while (Date.now() < end) {
          if (acks.has(reqId)) return acks.get(reqId);
          await wait(20);
        }
        throw new Error(`Ack timeout for ${type}`);
      },
    };
  }

  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_c', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    cam = spawn(process.execPath, ['../pretend-camera/src/index.js'], {
      env: { ...process.env, PORT: CAM_PORT, CAMERA_FPS: '6', CAMERA_WIDTH: '160', CAMERA_HEIGHT: '120' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // 1. No login => no video, no snapshot, no status (all 401).
    assert.equal((await fetch(`${BASE}/api/camera/stream`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/camera/snapshot`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/camera/status`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/settings/camera`)).status, 401);

    // Login users.
    const admCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'adm_c', password: admPw }),
    }));
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op_c', password: opPw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'view_c', password: viewPw, role: 'Viewer' }) });
    const opCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'op_c', password: opPw }),
    }));
    const viewCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'view_c', password: viewPw }),
    }));

    // 2. Camera address comes from env, hidden from non-Admin, credentials rejected on save.
    const opSet = await (await fetch(`${BASE}/api/settings/camera`, { headers: { Cookie: opCookie } })).json();
    assert.equal(opSet.configured, true);
    assert.equal(opSet.source, 'env');
    assert.equal(opSet.cameraUrl, null);
    assert.equal((await fetch(`${BASE}/api/settings/camera`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: opCookie },
      body: JSON.stringify({ viewerAllowed: true }),
    })).status, 403);
    assert.equal((await fetch(`${BASE}/api/settings/camera`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ cameraUrl: 'http://user:secret@127.0.0.1:4293' }),
    })).status, 400);

    // 3. Viewer blocked by default (viewerAllowed = false).
    assert.equal((await fetch(`${BASE}/api/camera/stream`, { headers: { Cookie: viewCookie } })).status, 403);
    assert.equal((await fetch(`${BASE}/api/camera/status`, { headers: { Cookie: viewCookie } })).status, 403);
    assert.equal((await fetch(`${BASE}/api/camera/snapshot`, { headers: { Cookie: viewCookie } })).status, 403);

    // 4. Admin enables Viewer viewing -> Viewer can stream & see status, still 403 on snapshot.
    assert.equal((await fetch(`${BASE}/api/settings/camera`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ viewerAllowed: true }),
    })).status, 200);
    assert.equal((await fetch(`${BASE}/api/camera/status`, { headers: { Cookie: viewCookie } })).status, 200);
    assert.equal((await fetch(`${BASE}/api/camera/snapshot`, { headers: { Cookie: viewCookie } })).status, 403);

    const viewStreamAc = new AbortController();
    const viewStreamRes = await fetch(`${BASE}/api/camera/stream`, { headers: { Cookie: viewCookie }, signal: viewStreamAc.signal });
    assert.equal(viewStreamRes.status, 200);
    assert.match(viewStreamRes.headers.get('content-type') || '', /multipart\/x-mixed-replace/i);
    viewStreamAc.abort();

    // 5. Operator & Admin snapshot returns valid JPEG.
    const snapRes = await fetch(`${BASE}/api/camera/snapshot`, { headers: { Cookie: opCookie } });
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.headers.get('content-type'), 'image/jpeg');
    const snapBuf = Buffer.from(await snapRes.arrayBuffer());
    assert.equal(snapBuf[0], 0xff);
    assert.equal(snapBuf[1], 0xd8);
    assert.equal(snapBuf[snapBuf.length - 2], 0xff);
    assert.equal(snapBuf[snapBuf.length - 1], 0xd9);

    // 6. Driving works the same WHILE video is actively streaming!
    streamAbort = new AbortController();
    const liveStreamRes = await fetch(`${BASE}/api/camera/stream`, { headers: { Cookie: opCookie }, signal: streamAbort.signal });
    assert.equal(liveStreamRes.status, 200);
    const reader = liveStreamRes.body.getReader();
    const firstChunk = await reader.read();
    assert.ok(firstChunk.value && firstChunk.value.length > 0);
    // Keep draining stream in background while driving.
    const drain = (async () => {
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } catch {}
    })();

    await wait(350);
    const liveStatus = await (await fetch(`${BASE}/api/camera/status`, { headers: { Cookie: opCookie } })).json();
    assert.equal(liveStatus.state, 'live');
    assert.equal(liveStatus.simulated, true);
    assert.equal(liveStatus.latencyMs, null); // Unmeasured stays null ("Unavailable")

    const opTab = 'op-cam-tab-12345678';
    opWsObj = await openWs(opCookie, opTab);
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: opCookie, 'X-Sentrix-Tab-Id': opTab } })).status, 200);
    assert.equal((await opWsObj.send('mode.set', { mode: 'manual' })).payload.status, 'accepted');
    assert.equal((await opWsObj.send('control.move', { direction: 'forward', speed_pct: 30, lease_ms: 300 })).payload.status, 'accepted');
    const movingSim = await (await fetch(`${SIM_ROVER}/sim/status`)).json();
    assert.equal(movingSim.leftDutyPct, 30);
    assert.equal(movingSim.rightDutyPct, 30);
    assert.equal((await opWsObj.send('control.stop', { reason: 'operator_release' })).payload.status, 'accepted');
    const stoppedSim = await (await fetch(`${SIM_ROVER}/sim/status`)).json();
    assert.equal(stoppedSim.leftDutyPct, 0);
    assert.equal(stoppedSim.rightDutyPct, 0);

    // 7. Freeze camera > 2 s -> status becomes stale.
    await fetch(`${SIM_CAM}/sim/control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'freeze' }) });
    await wait(2300);
    const staleStatus = await (await fetch(`${BASE}/api/camera/status`, { headers: { Cookie: opCookie } })).json();
    assert.equal(staleStatus.state, 'stale');
    await fetch(`${SIM_CAM}/sim/control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'unfreeze' }) });

    // 8. Crash camera -> camera becomes offline, driving AND emergency stop STILL work!
    await fetch(`${SIM_CAM}/sim/crash`, { method: 'POST' });
    await wait(500);
    await drain;
    const crashedStatus = await (await fetch(`${BASE}/api/camera/status`, { headers: { Cookie: opCookie } })).json();
    assert.equal(crashedStatus.state, 'offline');
    assert.equal(crashedStatus.fps, null);

    // Driving still works with camera dead.
    assert.equal((await opWsObj.send('control.move', { direction: 'forward', speed_pct: 25, lease_ms: 300 })).payload.status, 'accepted');
    assert.equal((await (await fetch(`${SIM_ROVER}/sim/status`)).json()).leftDutyPct, 25);

    // Emergency Stop still works with camera dead.
    assert.equal((await opWsObj.send('control.estop', { reason: 'operator_estop' })).payload.status, 'accepted');
    const estopSim = await (await fetch(`${SIM_ROVER}/sim/status`)).json();
    assert.equal(estopSim.estopLatched, true);
    assert.equal(estopSim.leftDutyPct, 0);
    assert.equal(estopSim.rightDutyPct, 0);

    // Post-crash movement rejected by estop.
    assert.equal((await opWsObj.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'ESTOP_ACTIVE');
  } finally {
    streamAbort?.abort();
    opWsObj?.ws?.close();
    server?.kill();
    cam?.kill();
    rover?.kill();
    await wait(200);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
