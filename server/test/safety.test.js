import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const getCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

test('full safety suite: speed limit, estop latch, 300ms stop, RBAC, single driver, modes, reconnect, alerts, SQLite logs', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-test-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const op1Pw = crypto.randomBytes(12).toString('base64url');
  const op2Pw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');

  const ROVER_PORT = '4192';
  const SERVER_PORT = '3192';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const WS_URL = `ws://127.0.0.1:${SERVER_PORT}/ws/client`;
  const SIM = `http://127.0.0.1:${ROVER_PORT}`;

  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
  };

  let rover, server;
  const sockets = [];

  async function openWs(cookie) {
    const ws = new WebSocket(WS_URL, { headers: cookie ? { Cookie: cookie } : {} });
    const acks = new Map();
    const telemetry = {};
    let seq = 0;

    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('unexpected-response', (_req, res) => reject(new Error(`WS_HTTP_${res.statusCode}`)));
      ws.once('error', reject);
    });
    ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString('utf8'));
      if (msg.type === 'command.ack' && msg.request_id) acks.set(msg.request_id, msg);
      if (msg.type.startsWith('telemetry.') && !(msg.type === 'telemetry.network' && msg.source === 'server')) {
        telemetry[msg.type.slice(10)] = msg.payload;
      }
    });
    sockets.push(ws);

    return {
      ws,
      telemetry,
      send: async (type, payload, opts = {}) => {
        seq = opts.seq ?? seq + 1;
        const reqId = `t-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`;
        ws.send(JSON.stringify({
          version: '1.0', type, seq, timestamp: opts.timestamp ?? Date.now(),
          source: 'web_app', target: opts.target ?? 'rover', request_id: reqId, payload,
        }));
        const end = Date.now() + 2000;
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
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_t', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await wait(1200);

    // Login users
    const admCookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'adm_t', password: admPw }),
    }));
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op1', password: op1Pw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op2', password: op2Pw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'view1', password: viewPw, role: 'Viewer' }) });

    const op1Cookie = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'op1', password: op1Pw }) }));
    const op2Cookie = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'op2', password: op2Pw }) }));
    const viewCookie = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'view1', password: viewPw }) }));

    const op1Ws = await openWs(op1Cookie);
    const op2Ws = await openWs(op2Cookie);
    const viewWs = await openWs(viewCookie);

    // 1. Viewer cannot drive (HTTP + direct WS)
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: viewCookie } })).status, 403);
    assert.equal((await viewWs.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'UNAUTHORIZED');
    assert.equal((await viewWs.send('mode.set', { mode: 'manual' })).payload.error_code, 'UNAUTHORIZED');

    // 2. Second driver refused
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: op1Cookie } })).status, 200);
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: op2Cookie } })).status, 409);
    assert.equal((await op2Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'NOT_CONTROLLER');

    // 3. Starts in standby; no movement in standby or monitoring
    await op1Ws.send('telemetry.request', { streams: ['system', 'motors'] });
    await wait(100);
    assert.equal(op1Ws.telemetry.system.mode, 'idle');
    assert.equal((await op1Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'INVALID_MODE');
    assert.equal((await op1Ws.send('mode.set', { mode: 'monitoring' })).payload.status, 'accepted');
    assert.equal((await op1Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'INVALID_MODE');

    // 4. Speed limit saved = 40; send 60 rejected on server & rover; 40 accepted
    const setRes = await fetch(`${BASE}/api/settings/motors`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: op1Cookie },
      body: JSON.stringify({ maxSpeedLimitPct: 40, calibrationFactor: 1.0 }),
    });
    assert.equal(setRes.status, 200);
    const ctrl = await (await fetch(`${BASE}/api/control/status`, { headers: { Cookie: op1Cookie } })).json();
    assert.equal(ctrl.maxSpeedPct, 40);
    const simStatus = await (await fetch(`${SIM}/sim/status`)).json();
    assert.equal(simStatus.maxSpeedPct, 40);

    await op1Ws.send('mode.set', { mode: 'manual' });
    const m60 = await op1Ws.send('control.move', { direction: 'forward', speed_pct: 60, lease_ms: 300 });
    assert.equal(m60.payload.status, 'rejected');
    assert.equal(m60.payload.error_code, 'INVALID_RANGE');
    assert.equal((await op1Ws.send('control.move', { direction: 'forward', speed_pct: 40, lease_ms: 300 })).payload.status, 'accepted');

    // 5. Rover stops after 300 ms without a move message
    await wait(450);
    await op1Ws.send('telemetry.request', { streams: ['system', 'motors'] });
    await wait(100);
    assert.equal(op1Ws.telemetry.motors.commanded_speed_pct, 0);
    assert.equal(op1Ws.telemetry.system.active_lease_remaining_ms, 0);

    // 6. Old commands not resent after reconnect (stale/duplicate rejected + motion stays 0)
    await fetch(`${SIM}/sim/faults`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lostConnection: true }),
    });
    await wait(300);
    await fetch(`${SIM}/sim/faults`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lostConnection: false }),
    });
    await wait(2200);
    await op1Ws.send('telemetry.request', { streams: ['motors'] });
    await wait(100);
    assert.equal(op1Ws.telemetry.motors.commanded_speed_pct, 0);
    const p1 = await op1Ws.send('system.ping', { nonce: 'seq50a' }, { seq: 50 });
    assert.equal(p1.payload.status, 'accepted');
    assert.equal((await op1Ws.send('system.ping', { nonce: 'seq50b' }, { seq: 50 })).payload.error_code, 'DUPLICATE_SEQ');
    assert.equal((await op1Ws.send('system.ping', { nonce: 'seq49b' }, { seq: 49 })).payload.error_code, 'OUT_OF_ORDER_SEQ');
    assert.equal((await op1Ws.send('system.ping', { nonce: 'stale1' }, { seq: 51, timestamp: Date.now() - 10000 })).payload.error_code, 'STALE_COMMAND');

    // 7. Emergency stop stays on across reconnect; no movement; Viewer cannot reset; alert bell unread count updates on ack/resolve
    assert.equal((await viewWs.send('control.estop', { reason: 'operator_estop' })).payload.status, 'accepted');
    assert.equal((await op1Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'ESTOP_ACTIVE');
    assert.equal((await viewWs.send('control.estop_reset', { confirm: true })).payload.error_code, 'UNAUTHORIZED');
    await fetch(`${SIM}/sim/faults`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lostConnection: true }),
    });
    await wait(300);
    await fetch(`${SIM}/sim/faults`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lostConnection: false }),
    });
    await wait(2200);
    const emState = await (await fetch(`${BASE}/api/emergency/status`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(emState.estopLatched, true);
    assert.equal(emState.status, 'stopped');

    // Saved unread alert count sync on ack vs resolve
    const alBefore = await (await fetch(`${BASE}/api/alerts`, { headers: { Cookie: op1Cookie } })).json();
    const estopAlert = alBefore.entries.find((a) => a.code === 'ESTOP_ACTIVE' && a.status === 'active');
    assert.ok(estopAlert, 'Expected active ESTOP_ACTIVE alert');
    const ackRes = await fetch(`${BASE}/api/alerts/${estopAlert.id}/ack`, { method: 'POST', headers: { Cookie: op1Cookie } });
    assert.equal(ackRes.status, 200);
    assert.equal((await ackRes.json()).status, 'acknowledged');
    const alAfterAck = await (await fetch(`${BASE}/api/alerts`, { headers: { Cookie: op1Cookie } })).json();
    assert.equal(alAfterAck.unreadCount, alBefore.unreadCount - 1);
    assert.equal((await fetch(`${BASE}/api/alerts/${estopAlert.id}/resolve`, { method: 'POST', headers: { Cookie: op1Cookie } })).status, 409);

    // 8. Logs & CSV contain no passwords
    const csv = await (await fetch(`${BASE}/api/logs/export.csv`, { headers: { Cookie: op1Cookie } })).text();
    for (const pw of [admPw, op1Pw, op2Pw, viewPw]) {
      assert.equal(csv.includes(pw), false);
    }
    assert.ok(csv.startsWith('"timestamp_utc"'));
  } finally {
    for (const s of sockets) { try { s.close(); } catch {} }
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
