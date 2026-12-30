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

test('settings: Admin-only RBAC, 250-500ms timeout, movement lock, single source, backup/restore, restart preserves E-stop', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-settings-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const vwPw = crypto.randomBytes(12).toString('base64url');

  const ROVER_PORT = '4298';
  const SERVER_PORT = '3298';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const WS_URL = `ws://127.0.0.1:${SERVER_PORT}/ws/client`;
  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
  };

  let rover;
  let server;
  let admWs;

  try {
    const setup = spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'root_owner', ADMIN_PASSWORD: admPw, ADMIN_IS_ROOT: 'true' },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // Unauthenticated rejected
    assert.equal((await fetch(`${BASE}/api/settings`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/settings/backup`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/settings/general`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);

    const login = async (username, password) =>
      getCookie(await fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      }));

    const admC = await login('root_owner', admPw);
    assert.equal((await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ username: 'op_set', password: opPw, role: 'Operator' }) })).status, 201);
    assert.equal((await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ username: 'vw_set', password: vwPw, role: 'Viewer' }) })).status, 201);
    const opC = await login('op_set', opPw);
    const vwC = await login('vw_set', vwPw);

    // Operator and Viewer rejected (403) on EVERY settings write, backup, restore, and restart
    const adminWrites = [
      ['/api/settings/general', { robotName: 'Hacked' }],
      ['/api/settings/control', { stopTimeoutMs: 250 }],
      ['/api/settings/sensors', { distanceUnit: 'cm' }],
      ['/api/settings/motors', { maxSpeedLimitPct: 30, calibrationFactor: 1 }],
      ['/api/settings/battery', { lowVoltageV: 11.0, criticalVoltageV: 10.2 }],
      ['/api/settings/logs', { retentionDays: 10 }],
      ['/api/settings/camera', { viewerAllowed: true }],
      ['/api/settings/ai', { confidenceThreshold: 0.7 }],
      ['/api/settings/restore', { format: 'sentrix-settings-backup', version: 1, settings: { general: { robotName: 'Hacked' } } }],
      ['/api/system/restart', {}],
    ];
    for (const [roleCookie, label] of [[opC, 'Operator'], [vwC, 'Viewer']]) {
      assert.equal((await fetch(`${BASE}/api/settings/backup`, { headers: { Cookie: roleCookie } })).status, 403, `${label} backup`);
      for (const [urlPath, payload] of adminWrites) {
        const res = await fetch(`${BASE}${urlPath}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: roleCookie },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 403, `${label} must get 403 on ${urlPath}`);
      }
    }

    // Strict validation: stopTimeoutMs 250..500 integer only
    for (const bad of [99, 100, 200, 249, 501, 300.5, 0, -100, 'fast']) {
      const r = await fetch(`${BASE}/api/settings/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admC },
        body: JSON.stringify({ stopTimeoutMs: bad }),
      });
      assert.equal(r.status, 400, `stopTimeoutMs=${bad} must be rejected`);
    }
    assert.equal((await fetch(`${BASE}/api/settings/control`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ joystickSensitivity: 24 }) })).status, 400);
    assert.equal((await fetch(`${BASE}/api/settings/control`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ joystickSensitivity: 151 }) })).status, 400);
    assert.equal((await fetch(`${BASE}/api/settings/control`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ stopTimeoutMs: 250, joystickSensitivity: 75 }) })).status, 200);
    assert.equal((await fetch(`${BASE}/api/settings/control`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ stopTimeoutMs: 500, joystickSensitivity: 150 }) })).status, 200);

    // General & sensor validation
    assert.equal((await fetch(`${BASE}/api/settings/general`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ robotName: 'X' }) })).status, 400);
    assert.equal((await fetch(`${BASE}/api/settings/general`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ robotName: 'Sentrix Rover', timezone: 'utc', hourFormat: '12h', dateOrder: 'dmy' }) })).status, 200);
    assert.equal((await fetch(`${BASE}/api/settings/sensors`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ ultrasonicWarnM: 0.3, ultrasonicCritM: 0.4 }) })).status, 400);
    assert.equal((await fetch(`${BASE}/api/settings/sensors`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ tempWarnC: 50, tempCritC: 45 }) })).status, 400);
    assert.equal((await fetch(`${BASE}/api/settings/sensors`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ ultrasonicWarnM: 0.8, ultrasonicCritM: 0.3, tempWarnC: 42, tempCritC: 62, distanceUnit: 'cm', tempUnit: 'F' }) })).status, 200);

    // Single source of truth + cameraUrl redacted for non-Admin
    assert.equal((await fetch(`${BASE}/api/settings/camera`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ cameraUrl: 'http://127.0.0.1:4999', viewerAllowed: false }) })).status, 200);
    assert.equal((await fetch(`${BASE}/api/settings/motors`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ maxSpeedLimitPct: 55, calibrationFactor: 1.05 }) })).status, 200);
    assert.equal((await fetch(`${BASE}/api/settings/battery`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admC }, body: JSON.stringify({ lowVoltageV: 11.4, criticalVoltageV: 10.6 }) })).status, 200);

    const allAdm = await (await fetch(`${BASE}/api/settings`, { headers: { Cookie: admC } })).json();
    const allOp = await (await fetch(`${BASE}/api/settings`, { headers: { Cookie: opC } })).json();
    assert.equal(allAdm.general.robotName, 'Sentrix Rover');
    assert.equal(allAdm.control.stopTimeoutMs, 500);
    assert.equal(allAdm.motors.maxSpeedLimitPct, 55);
    assert.equal(allAdm.battery.lowVoltageV, 11.4);
    assert.equal(allAdm.sensors.distanceUnit, 'cm');
    assert.equal(allAdm.camera.cameraUrl, 'http://127.0.0.1:4999');
    assert.equal(allOp.camera.cameraUrl, null, 'cameraUrl must be redacted for non-Admin');
    assert.equal(allAdm.capabilities.remoteFirmwareUpload, false);

    // Backup export excludes secrets & restore rejects forbidden keys/bad values atomically
    const backup = await (await fetch(`${BASE}/api/settings/backup`, { headers: { Cookie: admC } })).json();
    const backupRaw = JSON.stringify(backup);
    assert.equal(backup.format, 'sentrix-settings-backup');
    assert.equal(backupRaw.includes(admPw), false);
    assert.equal(backupRaw.includes('passwordHash'), false);

    assert.equal((await fetch(`${BASE}/api/settings/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admC },
      body: JSON.stringify({ ...backup, password: 'nope' }),
    })).status, 400);

    const badRestore = await fetch(`${BASE}/api/settings/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admC },
      body: JSON.stringify({
        format: 'sentrix-settings-backup',
        version: 1,
        settings: {
          general: { robotName: 'ShouldNotApply' },
          control: { stopTimeoutMs: 900 },
        },
      }),
    });
    assert.equal(badRestore.status, 400);
    const afterBad = await (await fetch(`${BASE}/api/settings`, { headers: { Cookie: admC } })).json();
    assert.equal(afterBad.general.robotName, 'Sentrix Rover', 'Failed restore must not partially write');

    // Valid restore succeeds
    backup.settings.general.robotName = 'Restored Bot';
    backup.settings.control.stopTimeoutMs = 300;
    const goodRestore = await fetch(`${BASE}/api/settings/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admC },
      body: JSON.stringify(backup),
    });
    assert.equal(goodRestore.status, 200);
    const afterGood = await (await fetch(`${BASE}/api/settings`, { headers: { Cookie: admC } })).json();
    assert.equal(afterGood.general.robotName, 'Restored Bot');
    assert.equal(afterGood.control.stopTimeoutMs, 300);

    // Connect Admin WS and take control to test movementLock & restart preserving E-stop
    const tabId = 'adm-settings-tab-1';
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: admC, 'X-Sentrix-Tab-Id': tabId } })).status, 200);

    const acks = new Map();
    admWs = new WebSocket(`${WS_URL}?tabId=${tabId}`, { headers: { Cookie: admC } });
    await new Promise((res, rej) => { admWs.once('open', res); admWs.once('error', rej); });
    admWs.on('message', (buf) => {
      const m = JSON.parse(buf.toString('utf8'));
      if (m.type === 'command.ack' && m.request_id) acks.set(m.request_id, m);
    });
    let seq = 0;
    const sendWs = async (type, payload) => {
      seq += 1;
      const reqId = `st-${Date.now().toString(36)}-${seq}`;
      admWs.send(JSON.stringify({ version: '1.0', type, seq, timestamp: Date.now(), source: 'web_app', target: 'rover', request_id: reqId, payload }));
      const end = Date.now() + 2000;
      while (Date.now() < end) {
        if (acks.has(reqId)) return acks.get(reqId);
        await wait(20);
      }
      throw new Error(`Ack timeout for ${type}`);
    };

    assert.equal((await sendWs('mode.set', { mode: 'manual' })).payload.status, 'accepted');

    // Turn ON movementLock -> server rejects control.move with MOVEMENT_LOCKED
    assert.equal((await fetch(`${BASE}/api/settings/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admC },
      body: JSON.stringify({ movementLock: true }),
    })).status, 200);
    const lockedCtrl = await (await fetch(`${BASE}/api/control/status`, { headers: { Cookie: admC, 'X-Sentrix-Tab-Id': tabId } })).json();
    assert.equal(lockedCtrl.adminMovementLock, true);
    const lockedMove = await sendWs('control.move', { direction: 'forward', speed_pct: 25, lease_ms: 300 });
    assert.equal(lockedMove.payload.status, 'rejected');
    assert.equal(lockedMove.payload.error_code, 'MOVEMENT_LOCKED');

    // Turn OFF movementLock -> lease_ms < 250 rejected; 250+ accepted; restart rejected while moving
    assert.equal((await fetch(`${BASE}/api/settings/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admC },
      body: JSON.stringify({ movementLock: false }),
    })).status, 200);
    const shortLease = await sendWs('control.move', { direction: 'forward', speed_pct: 25, lease_ms: 249 });
    assert.equal(shortLease.payload.status, 'rejected');
    assert.equal(shortLease.payload.error_code, 'INVALID_LEASE');
    assert.equal((await sendWs('control.move', { direction: 'forward', speed_pct: 25, lease_ms: 250 })).payload.status, 'accepted');
    assert.equal((await sendWs('control.move', { direction: 'forward', speed_pct: 25, lease_ms: 500 })).payload.status, 'accepted');
    await wait(50);
    const movingRestart = await fetch(`${BASE}/api/system/restart`, { method: 'POST', headers: { Cookie: admC } });
    assert.equal(movingRestart.status, 409, 'Safe restart must fail while rover is moving');

    // Wait for stop + trigger Emergency Stop -> safe restart MUST NOT clear Emergency Stop!
    await sendWs('control.stop', { reason: 'operator_button' });
    assert.equal((await sendWs('control.estop', { reason: 'operator_estop' })).payload.status, 'accepted');
    await wait(1200); // ensure fresh telemetry confirms stopped state
    const estopRestart = await fetch(`${BASE}/api/system/restart`, { method: 'POST', headers: { Cookie: admC } });
    assert.equal(estopRestart.status, 200);
    const estopRestartData = await estopRestart.json();
    assert.equal(estopRestartData.estopLatched, true, 'Safe restart must NOT clear Emergency Stop');
    const emAfter = await (await fetch(`${BASE}/api/emergency/status`, { headers: { Cookie: admC } })).json();
    assert.equal(emAfter.estopLatched, true, 'Server Emergency Stop must remain latched after restart');
    const blockedAfterRestart = await sendWs('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 });
    assert.equal(blockedAfterRestart.payload.status, 'rejected');
    assert.equal(blockedAfterRestart.payload.error_code, 'ESTOP_ACTIVE');
  } finally {
    if (admWs) admWs.close();
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
