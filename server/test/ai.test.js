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

// Minimal valid 1x1 JPEG bytes (SOI ... EOI).
const MINI_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);
const MINI_JPEG_B64 = MINI_JPEG.toString('base64');

test('AI ingest returns 503 when AI_INGEST_TOKEN is not configured', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-ai-unconf-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const SERVER_PORT = '3294';
  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: 'ws://127.0.0.1:4299/ws/rover',
    AI_INGEST_TOKEN: '',
  };
  let server;
  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_ai0', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(`http://127.0.0.1:${SERVER_PORT}`);

    const res = await fetch(`http://127.0.0.1:${SERVER_PORT}/api/ai/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer anything' },
      body: JSON.stringify({ detections: [] }),
    });
    assert.equal(res.status, 503);
  } finally {
    server?.kill();
    await wait(200);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('AI service: token isolation, forbidden control keys, single-event dedupe, snapshots, RBAC, filters, offline safety', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-aitest-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');
  const aiToken = crypto.randomBytes(24).toString('base64url');

  const ROVER_PORT = '4295';
  const SERVER_PORT = '3295';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const WS_URL = `ws://127.0.0.1:${SERVER_PORT}/ws/client`;
  const SIM_ROVER = `http://127.0.0.1:${ROVER_PORT}`;

  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
    AI_INGEST_TOKEN: aiToken,
  };

  let rover, server, opWs;

  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_ai', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // 1. Login Admin, Operator, Viewer.
    const admCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'adm_ai', password: admPw }),
    }));
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op_ai', password: opPw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'view_ai', password: viewPw, role: 'Viewer' }) });
    const opCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'op_ai', password: opPw }),
    }));
    const viewCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'view_ai', password: viewPw }),
    }));

    // 2. Unauthenticated reads blocked (401).
    for (const p of ['/api/ai/status', '/api/ai/frame', '/api/ai/events', '/api/settings/ai']) {
      assert.equal((await fetch(`${BASE}${p}`)).status, 401, `${p} must require login`);
    }

    // 3. AI_INGEST_TOKEN can do NOTHING except POST /api/ai/ingest.
    const aiAuthHeaders = { Authorization: `Bearer ${aiToken}`, 'Content-Type': 'application/json' };
    for (const [m, p] of [
      ['POST', '/api/control/take'],
      ['GET', '/api/logs'],
      ['GET', '/api/users'],
      ['GET', '/api/settings/ai'],
      ['POST', '/api/settings/ai'],
      ['GET', '/api/ai/status'],
      ['GET', '/api/ai/events'],
    ]) {
      const r = await fetch(`${BASE}${p}`, { method: m, headers: aiAuthHeaders, ...(m === 'POST' ? { body: '{}' } : {}) });
      assert.equal(r.status, 401, `AI token must be rejected on ${m} ${p}`);
    }
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${WS_URL}?tabId=ai-token-attempt`, {
            headers: { Authorization: `Bearer ${aiToken}` },
          });
          ws.once('open', () => { ws.close(); resolve('OPENED'); });
          ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP_${res.statusCode}`)));
          ws.once('error', reject);
        }),
      /HTTP_401/
    );

    // 4. Ingest rejects missing/wrong token, cookie, Origin, and Sec-Fetch-Site.
    assert.equal((await fetch(`${BASE}/api/ai/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await fetch(`${BASE}/api/ai/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' }, body: '{}' })).status, 401);
    assert.equal((await fetch(`${BASE}/api/ai/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}`, Cookie: admCookie }, body: '{}' })).status, 401);
    assert.equal((await fetch(`${BASE}/api/ai/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}`, Origin: 'http://localhost:5173' }, body: '{}' })).status, 401);
    assert.equal((await fetch(`${BASE}/api/ai/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}`, 'Sec-Fetch-Site': 'same-origin' }, body: '{}' })).status, 401);

    // 5. Forbidden control keys rejected (400).
    for (const bad of ['command', 'direction', 'speed_pct', 'mode', 'estop', 'pwm']) {
      const r = await fetch(`${BASE}/api/ai/ingest`, {
        method: 'POST',
        headers: aiAuthHeaders,
        body: JSON.stringify({ [bad]: 1, detections: [] }),
      });
      assert.equal(r.status, 400, `Forbidden field "${bad}" must be rejected`);
    }

    // 6. Initially offline and accuracy strictly "Not measured".
    const initStatus = await (await fetch(`${BASE}/api/ai/status`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(initStatus.state, 'offline');
    assert.equal(initStatus.accuracy, 'Not measured');
    assert.equal(initStatus.settings.confidenceThreshold, 0.5);
    assert.equal(initStatus.settings.alertsEnabled, true);

    // 7. Single-event dedupe + neutral wording sanitization ("intruder"/"threat" -> "object detected").
    const baseTs = Date.now();
    const postObs = (frameId, detections, ts = baseTs) =>
      fetch(`${BASE}/api/ai/ingest`, {
        method: 'POST',
        headers: aiAuthHeaders,
        body: JSON.stringify({
          frame_id: frameId,
          width_px: 320,
          height_px: 240,
          frame_jpeg_b64: MINI_JPEG_B64,
          model_name: 'yolo26n.pt',
          model_version: '8.4.262',
          model_license: 'AGPL-3.0',
          device: 'CPU',
          device_type: 'cpu',
          inference_fps: 2.5,
          latency_ms: 95.4,
          source: 'http://127.0.0.1:4003',
          timestamp_ms: ts,
          detections,
        }),
      });

    const p1 = await (await postObs('frm-test-001', [{ label: 'person', confidence: 0.88, bbox_norm: [0.1, 0.2, 0.3, 0.4] }], baseTs)).json();
    assert.equal(p1.ok, true);
    assert.equal(p1.savedEvents.length, 1);
    const firstEventId = p1.savedEvents[0].eventId;

    // Two consecutive frames with same label must NOT save duplicate events.
    const p2 = await (await postObs('frm-test-002', [{ label: 'person', confidence: 0.86, bbox_norm: [0.11, 0.2, 0.3, 0.4] }], baseTs + 200)).json();
    const p3 = await (await postObs('frm-test-003', [{ label: 'person', confidence: 0.84, bbox_norm: [0.12, 0.2, 0.3, 0.4] }], baseTs + 400)).json();
    assert.equal(p2.savedEvents.length, 0);
    assert.equal(p3.savedEvents.length, 0);

    // Label containing "intruder" / "threat" is sanitized to neutral "object".
    const p4 = await (await postObs('frm-test-004', [{ label: 'intruder threat', confidence: 0.77, bbox_norm: [0.2, 0.2, 0.2, 0.2] }], baseTs + 600)).json();
    assert.equal(p4.savedEvents.length, 1);
    assert.doesNotMatch(p4.savedEvents[0].summary, /intruder|threat/i);
    assert.match(p4.savedEvents[0].summary, /detected/i);

    // Online status reflects exact checked frameId and JPEG matches MINI_JPEG.
    const onlineStatus = await (await fetch(`${BASE}/api/ai/status`, { headers: { Cookie: opCookie } })).json();
    assert.equal(onlineStatus.state, 'online');
    assert.equal(onlineStatus.frameId, 'frm-test-004');
    assert.equal(onlineStatus.accuracy, 'Not measured');
    assert.equal(onlineStatus.deviceType, 'cpu');
    assert.equal(onlineStatus.modelLicense, 'AGPL-3.0');
    const frameRes = await fetch(`${BASE}${onlineStatus.frameUrl}`, { headers: { Cookie: opCookie } });
    assert.equal(frameRes.status, 200);
    assert.equal(frameRes.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await frameRes.arrayBuffer()), MINI_JPEG);

    // Events query + label & date filters.
    const allEvs = await (await fetch(`${BASE}/api/ai/events`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(allEvs.total, 2);
    const personEvs = await (await fetch(`${BASE}/api/ai/events?label=person`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(personEvs.total, 1);
    const futureEvs = await (await fetch(`${BASE}/api/ai/events?dateFrom=2099-01-01`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(futureEvs.total, 0);

    // Snapshot requires login, returns valid JPEG, blocks traversal.
    assert.equal((await fetch(`${BASE}/api/ai/events/${firstEventId}/snapshot`)).status, 401);
    const snapRes = await fetch(`${BASE}/api/ai/events/${firstEventId}/snapshot`, { headers: { Cookie: viewCookie } });
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await snapRes.arrayBuffer()), MINI_JPEG);
    assert.equal((await fetch(`${BASE}/api/ai/events/..%2Fusers.json/snapshot`, { headers: { Cookie: admCookie } })).status, 404);

    // 8. Admin-only AI settings: Operator/Viewer get 403; range validated; alertsEnabled=false suppresses alerts.
    assert.equal((await fetch(`${BASE}/api/settings/ai`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: opCookie },
      body: JSON.stringify({ confidenceThreshold: 0.7 }),
    })).status, 403);
    assert.equal((await fetch(`${BASE}/api/settings/ai`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: viewCookie },
      body: JSON.stringify({ confidenceThreshold: 0.7 }),
    })).status, 403);
    assert.equal((await fetch(`${BASE}/api/settings/ai`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ confidenceThreshold: 1.5 }),
    })).status, 400);
    assert.equal((await fetch(`${BASE}/api/settings/ai`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ confidenceThreshold: 0.75, alertsEnabled: false }),
    })).status, 200);

    const beforeAlerts = await (await fetch(`${BASE}/api/alerts`, { headers: { Cookie: admCookie } })).json();
    const beforeCount = beforeAlerts.entries.length;
    // Low confidence (0.60 < 0.75) filtered out server-side.
    const pLow = await (await postObs('frm-test-005', [{ label: 'chair', confidence: 0.6, bbox_norm: [0.2, 0.2, 0.2, 0.2] }], baseTs + 800)).json();
    assert.equal(pLow.savedEvents.length, 0);
    // High confidence saved to history, but alertsEnabled=false means NO new alert raised.
    const pHi = await (await postObs('frm-test-006', [{ label: 'cup', confidence: 0.9, bbox_norm: [0.2, 0.2, 0.2, 0.2] }], baseTs + 900)).json();
    assert.equal(pHi.savedEvents.length, 1);
    const afterAlerts = await (await fetch(`${BASE}/api/alerts`, { headers: { Cookie: admCookie } })).json();
    assert.equal(afterAlerts.entries.length, beforeCount);

    // 9. Driving & Emergency Stop continue unaffected even without AI frames.
    const opTab = 'op-ai-tab-12345678';
    opWs = new WebSocket(`${WS_URL}?tabId=${encodeURIComponent(opTab)}`, { headers: { Cookie: opCookie } });
    const acks = new Map();
    let seq = 0;
    await new Promise((resolve, reject) => {
      opWs.once('open', resolve);
      opWs.once('error', reject);
    });
    opWs.on('message', (b) => {
      const m = JSON.parse(b.toString('utf8'));
      if (m.type === 'command.ack' && m.request_id) acks.set(m.request_id, m);
    });
    const sendCmd = async (type, payload) => {
      seq += 1;
      const reqId = `ai-cmd-${Date.now().toString(36)}-${seq}`;
      opWs.send(JSON.stringify({ version: '1.0', type, seq, timestamp: Date.now(), source: 'web_app', target: 'rover', request_id: reqId, payload }));
      const end = Date.now() + 2500;
      while (Date.now() < end) {
        if (acks.has(reqId)) return acks.get(reqId);
        await wait(20);
      }
      throw new Error(`Ack timeout for ${type}`);
    };
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: opCookie, 'X-Sentrix-Tab-Id': opTab } })).status, 200);
    assert.equal((await sendCmd('mode.set', { mode: 'manual' })).payload.status, 'accepted');
    assert.equal((await sendCmd('control.move', { direction: 'forward', speed_pct: 25, lease_ms: 300 })).payload.status, 'accepted');
    assert.equal((await (await fetch(`${SIM_ROVER}/sim/status`)).json()).leftDutyPct, 25);
    assert.equal((await sendCmd('control.estop', { reason: 'operator_estop' })).payload.status, 'accepted');
    assert.equal((await (await fetch(`${SIM_ROVER}/sim/status`)).json()).estopLatched, true);
  } finally {
    opWs?.close();
    server?.kill();
    rover?.kill();
    await wait(200);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
