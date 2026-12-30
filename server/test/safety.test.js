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

  async function openWs(cookie, tabId) {
    const ws = new WebSocket(`${WS_URL}?tabId=${encodeURIComponent(tabId)}`, {
      headers: cookie ? { Cookie: cookie } : {},
    });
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
    await waitForHealth(BASE, { requireRover: true });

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

    const op1Tab = 'op1-tab-11111111';
    const op2Tab = 'op2-tab-22222222';
    const viewTab = 'view-tab-33333333';
    const op1Ws = await openWs(op1Cookie, op1Tab);
    const op2Ws = await openWs(op2Cookie, op2Tab);
    const viewWs = await openWs(viewCookie, viewTab);

    // 1. Viewer cannot drive (HTTP + direct WS)
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: viewCookie, 'X-Sentrix-Tab-Id': viewTab } })).status, 403);
    assert.equal((await viewWs.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'UNAUTHORIZED');
    assert.equal((await viewWs.send('mode.set', { mode: 'manual' })).payload.error_code, 'UNAUTHORIZED');

    // 2. Second driver refused
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: op1Cookie, 'X-Sentrix-Tab-Id': op1Tab } })).status, 200);
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: op2Cookie, 'X-Sentrix-Tab-Id': op2Tab } })).status, 409);
    assert.equal((await op2Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'NOT_CONTROLLER');

    // 3. Starts in standby; no movement in standby or monitoring
    await op1Ws.send('telemetry.request', { streams: ['system', 'motors'] });
    await wait(100);
    assert.equal(op1Ws.telemetry.system.mode, 'standby');
    assert.equal((await op1Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'INVALID_MODE');
    assert.equal((await op1Ws.send('mode.set', { mode: 'monitoring' })).payload.status, 'accepted');
    assert.equal((await op1Ws.send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).payload.error_code, 'INVALID_MODE');

    // 4. Speed limit: Operator rejected (403); Admin saves = 40; send 60 rejected on server & rover; 40 accepted
    const opSetRes = await fetch(`${BASE}/api/settings/motors`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: op1Cookie },
      body: JSON.stringify({ maxSpeedLimitPct: 40, calibrationFactor: 1.0 }),
    });
    assert.equal(opSetRes.status, 403, 'Operator must not change motor settings');
    const setRes = await fetch(`${BASE}/api/settings/motors`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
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
    const emAfterViewerReset = await (await fetch(`${BASE}/api/emergency/status`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(emAfterViewerReset.estopLatched, true, 'Viewer reset must be refused and keep E-stop latched');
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

test('two tabs with the same login: only one tab may drive; other tab can watch and press Emergency Stop; closing driving tab stops and releases', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-twotab-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const ROVER_PORT = '4193';
  const SERVER_PORT = '3193';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const WS_URL = `ws://127.0.0.1:${SERVER_PORT}/ws/client`;

  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
  };

  let rover, server;
  const sockets = [];
  const tab1Id = 'tab-one-aaaaaaaa';
  const tab2Id = 'tab-two-bbbbbbbb';

  async function openTabWs(cookie, tabId) {
    const ws = new WebSocket(`${WS_URL}?tabId=${encodeURIComponent(tabId)}`, {
      headers: { Cookie: cookie },
    });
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
      send: async (type, payload) => {
        seq += 1;
        const reqId = `tt-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`;
        ws.send(JSON.stringify({
          version: '1.0', type, seq, timestamp: Date.now(),
          source: 'web_app', target: 'rover', request_id: reqId, payload,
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
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_tab', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // ONE login session shared by BOTH tabs!
    const cookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'adm_tab', password: admPw }),
    }));
    const tab1 = await openTabWs(cookie, tab1Id);
    const tab2 = await openTabWs(cookie, tab2Id);

    // Tab 1 takes control
    const take1 = await fetch(`${BASE}/api/control/take`, {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tab1Id },
    });
    assert.equal(take1.status, 200);
    assert.equal((await take1.json()).isOwner, true);

    // Tab 2 (same login!) MUST see isOwner=false, movementLocked=true, and get 409 on take
    const st2 = await (await fetch(`${BASE}/api/control/status`, {
      headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tab2Id },
    })).json();
    assert.equal(st2.isOwner, false, 'Second tab with same login must NOT show isOwner=true');
    assert.equal(st2.movementLocked, true, 'Second tab with same login must see movementLocked=true');

    const take2 = await fetch(`${BASE}/api/control/take`, {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tab2Id },
    });
    assert.equal(take2.status, 409, 'Second tab with same login must be refused control (409)');

    // Tab 1 switches to Manual and drives; Tab 2 cannot drive or release
    assert.equal((await tab1.send('mode.set', { mode: 'manual' })).payload.status, 'accepted');
    assert.equal((await tab1.send('control.move', { direction: 'forward', speed_pct: 30, lease_ms: 300 })).payload.status, 'accepted');

    const move2 = await tab2.send('control.move', { direction: 'backward', speed_pct: 30, lease_ms: 300 });
    assert.equal(move2.payload.status, 'rejected');
    assert.equal(move2.payload.error_code, 'NOT_CONTROLLER');

    const rel2 = await fetch(`${BASE}/api/control/release`, {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tab2Id },
    });
    assert.equal(rel2.status, 403);

    // Tab 2 CAN press Emergency Stop even while locked!
    const estop2 = await tab2.send('control.estop', { reason: 'operator_estop' });
    assert.equal(estop2.payload.status, 'accepted');
    // Tab 1 resets Emergency Stop so we can test closing Tab 1 mid-motion
    assert.equal((await tab1.send('control.estop_reset', { confirm: true })).payload.status, 'accepted');
    assert.equal((await tab1.send('mode.set', { mode: 'manual' })).payload.status, 'accepted');
    assert.equal((await tab1.send('control.move', { direction: 'forward', speed_pct: 30, lease_ms: 300 })).payload.status, 'accepted');

    // Close Tab 1 (the driving tab) while Tab 2 stays open -> rover stops AND control releases
    tab1.ws.close();
    await wait(350);
    await tab2.send('telemetry.request', { streams: ['motors'] });
    await wait(100);
    assert.equal(tab2.telemetry.motors.commanded_speed_pct, 0, 'Rover must stop when driving tab closes');

    const st2After = await (await fetch(`${BASE}/api/control/status`, {
      headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tab2Id },
    })).json();
    assert.equal(st2After.owner, null, 'Control must be released when driving tab closes');
    assert.equal(st2After.movementLocked, false);

    // Now Tab 2 can take control cleanly
    const take2After = await fetch(`${BASE}/api/control/take`, {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tab2Id },
    });
    assert.equal(take2After.status, 200);
    assert.equal((await take2After.json()).isOwner, true);
  } finally {
    for (const s of sockets) { try { s.close(); } catch {} }
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('6-mode movement matrix: only manual and assisted allow control.move; autonomous denied', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-modes-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const ROVER_PORT = '4194';
  const SERVER_PORT = '3194';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const SIM = `http://127.0.0.1:${ROVER_PORT}`;
  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
  };

  let rover, server, ws;
  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_modes', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    const cookie = getCookie(await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'adm_modes', password: admPw }),
    }));
    const tabId = 'mode-matrix-tab1';
    assert.equal(
      (await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: cookie, 'X-Sentrix-Tab-Id': tabId } })).status,
      200
    );

    ws = new WebSocket(`ws://127.0.0.1:${SERVER_PORT}/ws/client?tabId=${tabId}`, {
      headers: { Cookie: cookie },
    });
    const acks = new Map();
    let seq = 0;
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    ws.on('message', (buf) => {
      const m = JSON.parse(buf.toString('utf8'));
      if (m.type === 'command.ack' && m.request_id) acks.set(m.request_id, m.payload);
    });
    const send = async (type, payload) => {
      seq += 1;
      const reqId = `mm-${seq}-${Date.now().toString(36)}`;
      ws.send(JSON.stringify({
        version: '1.0', type, seq, timestamp: Date.now(),
        source: 'web_app', target: 'rover', request_id: reqId, payload,
      }));
      const end = Date.now() + 2000;
      while (Date.now() < end) {
        if (acks.has(reqId)) return acks.get(reqId);
        await wait(15);
      }
      throw new Error(`Ack timeout for ${type}`);
    };

    // Only manual and assisted allow movement.
    const expected = [
      ['standby', 'rejected', 'INVALID_MODE', 0],
      ['manual', 'accepted', null, 20],
      ['monitoring', 'rejected', 'INVALID_MODE', 0],
      ['assisted', 'accepted', null, 20],
      ['diagnostic', 'rejected', 'INVALID_MODE', 0],
    ];
    for (const [mode, moveStatus, moveErr, expectedDuty] of expected) {
      assert.equal((await send('mode.set', { mode })).status, 'accepted', `enter ${mode}`);
      const mv = await send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 });
      assert.equal(mv.status, moveStatus, `control.move in ${mode}`);
      assert.equal(mv.error_code, moveErr, `error_code in ${mode}`);
      const st = await (await fetch(`${SIM}/sim/status`)).json();
      assert.equal(st.leftDutyPct, expectedDuty, `leftDutyPct in ${mode}`);
      assert.equal(st.rightDutyPct, expectedDuty, `rightDutyPct in ${mode}`);
      if (moveStatus === 'accepted') {
        assert.equal((await send('control.stop', { reason: 'operator_button' })).status, 'accepted');
      }
    }

    // Emergency is entered via control.estop (not mode.set) and rejects movement.
    assert.equal((await send('mode.set', { mode: 'emergency' })).error_code, 'INVALID_MODE');
    assert.equal((await send('control.estop', { reason: 'operator_estop' })).status, 'accepted');
    assert.equal((await send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 })).error_code, 'ESTOP_ACTIVE');
    const stEm = await (await fetch(`${SIM}/sim/status`)).json();
    assert.equal(stEm.estopLatched, true);
    assert.equal(stEm.leftDutyPct, 0);
    assert.equal(stEm.rightDutyPct, 0);

    // Autonomous is future-only and denied after reset.
    assert.equal((await send('control.estop_reset', { confirm: true })).status, 'accepted');
    assert.equal((await send('mode.set', { mode: 'autonomous' })).error_code, 'MODE_TRANSITION_DENIED');
  } finally {
    if (ws) try { ws.close(); } catch {}
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('/api/sim/* is Admin-only and server proxies to pretend-rover', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-sim-rbac-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const vwPw = crypto.randomBytes(12).toString('base64url');
  const ROVER_PORT = '4195';
  const SERVER_PORT = '3195';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_SIMULATED: 'true',
  };

  let rover, server;
  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_sim', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);
    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // Unauthenticated -> 401
    assert.equal((await fetch(`${BASE}/api/sim/status`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/sim/faults`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lowBattery: true }) })).status, 401);
    assert.equal((await fetch(`${BASE}/api/sim/drop`, { method: 'POST' })).status, 401);

    const admC = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'adm_sim', password: admPw }) }));
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { Cookie: admC, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'op_sim', password: opPw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { Cookie: admC, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'vw_sim', password: vwPw, role: 'Viewer' }) });
    const opC = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'op_sim', password: opPw }) }));
    const vwC = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'vw_sim', password: vwPw }) }));

    // Operator and Viewer -> 403
    for (const cookie of [opC, vwC]) {
      assert.equal((await fetch(`${BASE}/api/sim/status`, { headers: { Cookie: cookie } })).status, 403);
      assert.equal((await fetch(`${BASE}/api/sim/faults`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ cameraLost: true }) })).status, 403);
      assert.equal((await fetch(`${BASE}/api/sim/drop`, { method: 'POST', headers: { Cookie: cookie } })).status, 403);
    }

    // Admin -> 200 and actually updates pretend-rover
    const stRes = await fetch(`${BASE}/api/sim/status`, { headers: { Cookie: admC } });
    assert.equal(stRes.status, 200);
    assert.equal((await stRes.json()).simulated, true);

    const fltRes = await fetch(`${BASE}/api/sim/faults`, {
      method: 'POST',
      headers: { Cookie: admC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cameraLost: true }),
    });
    assert.equal(fltRes.status, 200);
    assert.equal((await fltRes.json()).faults.cameraLost, true);
  } finally {
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('server skips /sim HTTP calls when ROVER_SIMULATED=false (real rover)', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-realsim-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const ROVER_PORT = '4196';
  const SERVER_PORT = '3196';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_SIMULATED: 'false',
  };
  let rover, server;
  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_real', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);
    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    const admC = getCookie(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'adm_real', password: admPw }) }));

    // /api/sim/status reports simulated:false; /api/sim/faults returns 403
    const st = await (await fetch(`${BASE}/api/sim/status`, { headers: { Cookie: admC } })).json();
    assert.equal(st.simulated, false);
    assert.equal((await fetch(`${BASE}/api/sim/faults`, { method: 'POST', headers: { Cookie: admC, 'Content-Type': 'application/json' }, body: JSON.stringify({ lowBattery: true }) })).status, 403);

    // Updating motor speed limit must NOT call HTTP /sim/limits on a non-simulator rover
    const saveRes = await fetch(`${BASE}/api/settings/motors`, {
      method: 'POST',
      headers: { Cookie: admC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxSpeedLimitPct: 45, calibrationFactor: 1 }),
    });
    assert.equal(saveRes.status, 200);
    await wait(250);
    const directSim = await (await fetch(`http://127.0.0.1:${ROVER_PORT}/sim/status`)).json();
    assert.equal(directSim.maxSpeedPct, 80, 'server must not call /sim/limits when ROVER_SIMULATED=false');

    // Safe restart must NOT call HTTP /sim/restart when ROVER_SIMULATED=false (returns 501)
    const rstRes = await fetch(`${BASE}/api/system/restart`, { method: 'POST', headers: { Cookie: admC } });
    assert.equal(rstRes.status, 501);

    // Single source of truth: /health and /api/emergency/status report roverSimulated: false
    const hlth = await (await fetch(`${BASE}/health`)).json();
    assert.equal(hlth.roverSimulated, false);
    const em = await (await fetch(`${BASE}/api/emergency/status`, { headers: { Cookie: admC } })).json();
    assert.equal(em.roverSimulated, false);
  } finally {
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('server authenticates to ROVER_AUTH_TOKEN-protected rover and rejects wrong token', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-roverauth-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const TOKEN = crypto.randomBytes(18).toString('base64url');
  const ROVER_PORT = '4197';
  const SERVER_PORT = '3197';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  let rover, serverOk, serverBad;
  try {
    assert.equal(spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...process.env, DATA_DIR: tempDir, ADMIN_USERNAME: 'adm_ra', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    }).status, 0);
    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, HOST: '127.0.0.1', ROVER_AUTH_TOKEN: TOKEN },
      stdio: 'ignore',
    });
    for (let i = 0; i < 25; i++) {
      try { if ((await fetch(`http://127.0.0.1:${ROVER_PORT}/health`)).ok) break; } catch {}
      await wait(100);
    }

    // Wrong token must stay disconnected.
    serverBad = spawn(process.execPath, ['src/index.js'], {
      env: { ...process.env, DATA_DIR: tempDir, PORT: SERVER_PORT, ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`, ROVER_AUTH_TOKEN: 'wrong-token-value' },
      stdio: 'ignore',
    });
    await waitForHealth(BASE);
    await wait(400);
    const badHealth = await (await fetch(`${BASE}/health`)).json();
    assert.notEqual(badHealth.roverLinkState, 'connected');
    serverBad.kill();
    await wait(300);

    // Matching token connects cleanly and reports roverSimulated: true.
    serverOk = spawn(process.execPath, ['src/index.js'], {
      env: { ...process.env, DATA_DIR: tempDir, PORT: SERVER_PORT, ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`, ROVER_AUTH_TOKEN: TOKEN },
      stdio: 'ignore',
    });
    await waitForHealth(BASE, { requireRover: true });
    const okHealth = await (await fetch(`${BASE}/health`)).json();
    assert.equal(okHealth.roverLinkState, 'connected');
    assert.equal(okHealth.roverSimulated, true);
  } finally {
    serverBad?.kill();
    serverOk?.kill();
    rover?.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
