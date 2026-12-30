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

const MINI_JPEG_B64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]).toString('base64');

test('missions: RBAC, single mission, pause/end stop+standby, resume safe, 5s reading, events, CSV, restart interrupted', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-mistest-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');
  const aiToken = crypto.randomBytes(24).toString('base64url');

  const ROVER_PORT = '4297';
  const SERVER_PORT = '3297';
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

  async function login(username, password) {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(r.status, 200);
    return getCookie(r);
  }

  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_m', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // 1. Unauthenticated blocked (401).
    assert.equal((await fetch(`${BASE}/api/missions`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/missions/start`, { method: 'POST' })).status, 401);

    const admCookie = await login('adm_m', admPw);
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op_m', password: opPw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'view_m', password: viewPw, role: 'Viewer' }) });
    const opCookie = await login('op_m', opPw);
    const viewCookie = await login('view_m', viewPw);

    // 2. Viewer cannot start missions (403).
    assert.equal((await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: viewCookie },
      body: JSON.stringify({ title: 'Viewer try' }),
    })).status, 403);

    // 3. Operator starts mission (formula-injection title sanitized in CSV!).
    const startRes = await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: opCookie },
      body: JSON.stringify({ title: '=SUM(1,2) Test Mission' }),
    });
    assert.equal(startRes.status, 201);
    const m1 = await startRes.json();
    assert.equal(m1.status, 'active');
    assert.equal(m1.simulated, true);
    assert.equal(m1.operatorUsername, 'op_m');
    assert.equal(m1.operatorRole, 'Operator');

    // Only one mission at a time (409).
    assert.equal((await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ title: 'Second' }),
    })).status, 409);

    // Viewer can read, cannot pause/resume/end (403).
    assert.equal((await fetch(`${BASE}/api/missions`, { headers: { Cookie: viewCookie } })).status, 200);
    assert.equal((await fetch(`${BASE}/api/missions/${m1.missionId}`, { headers: { Cookie: viewCookie } })).status, 200);
    assert.equal((await fetch(`${BASE}/api/missions/${m1.missionId}/pause`, { method: 'POST', headers: { Cookie: viewCookie } })).status, 403);
    assert.equal((await fetch(`${BASE}/api/missions/${m1.missionId}/resume`, { method: 'POST', headers: { Cookie: viewCookie } })).status, 403);
    assert.equal((await fetch(`${BASE}/api/missions/${m1.missionId}/end`, { method: 'POST', headers: { Cookie: viewCookie } })).status, 403);

    // 4. Drive rover, trigger AI detection + alert, then PAUSE while moving!
    const opTab = 'op-mis-tab-12345678';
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
      const reqId = `mis-cmd-${Date.now().toString(36)}-${seq}`;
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
    assert.equal((await sendCmd('control.move', { direction: 'forward', speed_pct: 30, lease_ms: 300 })).payload.status, 'accepted');
    assert.equal((await (await fetch(`${SIM_ROVER}/sim/status`)).json()).leftDutyPct, 30);

    // Post an AI detection (creates both detection event AND AI alert inside mission!).
    const aiRes = await fetch(`${BASE}/api/ai/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}` },
      body: JSON.stringify({
        frame_id: 'frm-mis-001',
        width_px: 320,
        height_px: 240,
        frame_jpeg_b64: MINI_JPEG_B64,
        model_name: 'yolo26n.pt',
        device: 'CPU',
        device_type: 'cpu',
        timestamp_ms: Date.now(),
        detections: [{ label: 'cup', confidence: 0.91, bbox_norm: [0.2, 0.2, 0.2, 0.2] }],
      }),
    });
    assert.equal(aiRes.status, 200);

    // Pause while moving: must stop rover and switch to standby!
    const pauseRes = await (await fetch(`${BASE}/api/missions/${m1.missionId}/pause`, {
      method: 'POST', headers: { Cookie: opCookie },
    })).json();
    assert.equal(pauseRes.ok, true);
    assert.equal(pauseRes.mission.status, 'paused');
    assert.equal(pauseRes.roverStopConfirmed, true);
    assert.equal(pauseRes.standbyConfirmed, true);
    const simAfterPause = await (await fetch(`${SIM_ROVER}/sim/status`)).json();
    assert.equal(simAfterPause.leftDutyPct, 0);
    assert.equal(simAfterPause.rightDutyPct, 0);
    assert.equal(simAfterPause.mode, 'standby');

    // Resume must NEVER move the rover by itself or leave standby!
    const resumeRes = await (await fetch(`${BASE}/api/missions/${m1.missionId}/resume`, {
      method: 'POST', headers: { Cookie: opCookie },
    })).json();
    assert.equal(resumeRes.ok, true);
    assert.equal(resumeRes.mission.status, 'active');
    await wait(300);
    const simAfterResume = await (await fetch(`${SIM_ROVER}/sim/status`)).json();
    assert.equal(simAfterResume.leftDutyPct, 0);
    assert.equal(simAfterResume.rightDutyPct, 0);
    assert.equal(simAfterResume.mode, 'standby');

    // Trigger Emergency Stop + reset inside mission!
    assert.equal((await sendCmd('control.estop', { reason: 'operator_estop' })).payload.status, 'accepted');
    assert.equal((await sendCmd('control.estop_reset', { confirm: true, reason: 'clear' })).payload.status, 'accepted');

    // Wait just past 5 s so the 5-second sampler logs another reading while active.
    await wait(5200);

    // End mission: stops rover, sets standby, finalizes summary.
    const endRes = await (await fetch(`${BASE}/api/missions/${m1.missionId}/end`, {
      method: 'POST', headers: { Cookie: opCookie },
    })).json();
    assert.equal(endRes.ok, true);
    assert.equal(endRes.mission.status, 'ended');
    assert.equal(endRes.roverStopConfirmed, true);
    assert.equal(endRes.standbyConfirmed, true);

    const detail = await (await fetch(`${BASE}/api/missions/${m1.missionId}`, { headers: { Cookie: viewCookie } })).json();
    assert.ok(detail.mission.durationMs >= 5000);
    assert.ok(detail.mission.counts.moveStarts >= 1, 'Expected move_start event');
    assert.ok(detail.mission.counts.moveStops >= 1, 'Expected move_stop event');
    assert.ok(detail.mission.counts.estops >= 1, 'Expected estop event');
    assert.ok(detail.mission.counts.alerts >= 1, 'Expected alert event');
    assert.ok(detail.mission.counts.detections >= 1, 'Expected AI detection event');
    assert.ok(detail.mission.counts.readings >= 3, `Expected >=3 readings (start + resume + 5s), got ${detail.mission.counts.readings}`);
    assert.equal(detail.readings[0].simulated, true);
    assert.equal(typeof detail.readings[0].batteryVoltageV, 'number');
    assert.equal(typeof detail.readings[0].motorLeftDutyPct, 'number');
    assert.equal(typeof detail.readings[0].ultrasonicCm, 'number');

    // CSV export check (formula-injection escaped, contains summary/event/reading, no password).
    const csvRes = await fetch(`${BASE}/api/missions/${m1.missionId}/export.csv`, { headers: { Cookie: viewCookie } });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.match(csv, /"'=SUM\(1,2\) Test Mission/);
    assert.match(csv, /"event"/);
    assert.match(csv, /"reading"/);
    assert.match(csv, /"true"/); // simulated column
    assert.doesNotMatch(csv, new RegExp(opPw));

    // 5. Server restart marks any open mission "interrupted"!
    const m2 = await (await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ title: 'Interrupted Run' }),
    })).json();
    assert.equal(m2.status, 'active');

    opWs.close();
    server.kill();
    await wait(500);
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    const admCookie2 = await login('adm_m', admPw);
    const m2After = await (await fetch(`${BASE}/api/missions/${m2.missionId}`, { headers: { Cookie: admCookie2 } })).json();
    assert.equal(m2After.mission.status, 'interrupted');
    assert.equal(m2After.mission.endReason, 'server_restart');
    assert.ok(m2After.events.some((e) => e.eventType === 'interrupted'));

    // After restart marked it interrupted, starting a new mission succeeds again.
    const m3Res = await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie2 },
      body: JSON.stringify({ title: 'After Restart' }),
    });
    assert.equal(m3Res.status, 201);
  } finally {
    opWs?.close();
    server?.kill();
    rover?.kill();
    await wait(250);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
