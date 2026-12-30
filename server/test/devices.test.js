import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { waitForHealth } from './helpers.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const getCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

test('devices: default 6 parts with Not confirmed, live simulated updates, Admin CRUD, Operator/Viewer 403, manual firmware history (no upload)', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-devtest-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');
  const ROVER_PORT = '4305';
  const SERVER_PORT = '3305';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;

  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
  };

  let rover, server;
  async function login(u, p) {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    });
    assert.equal(r.status, 200);
    return getCookie(r);
  }

  try {
    assert.equal(spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_d', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    }).status, 0);
    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // 1. Auth required (401).
    assert.equal((await fetch(`${BASE}/api/devices`)).status, 401);

    const admCookie = await login('adm_d', admPw);
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op_d', password: opPw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'view_d', password: viewPw, role: 'Viewer' }) });
    const opCookie = await login('op_d', opPw);
    const viewCookie = await login('view_d', viewPw);

    // 2. Default 6 subsystems present; unknown models show "Not confirmed"; connected pretend parts marked Simulated!
    const init = await (await fetch(`${BASE}/api/devices`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(init.firmwareUploadAllowed, false);
    const types = new Set(init.devices.map((d) => d.type));
    for (const reqType of ['esp32', 'motor_driver', 'motor', 'sensor', 'camera', 'ai_computer']) {
      assert.ok(types.has(reqType), `Missing default device type ${reqType}`);
    }
    const esp = init.devices.find((d) => d.type === 'esp32');
    assert.equal(esp.model, 'Not confirmed');
    assert.equal(esp.simulated, true);
    assert.equal(esp.version, '0.1.0-sim'); // live from telemetry.system.fw_version
    assert.ok(typeof esp.lastContactAt === 'number');

    const md = init.devices.find((d) => d.type === 'motor_driver');
    assert.equal(md.model, 'Not confirmed');
    assert.equal(md.version, 'Not confirmed');
    assert.equal(md.simulated, true);

    // 3. Operator & Viewer CANNOT add, edit, remove, or record firmware history (all 403).
    for (const cookie of [opCookie, viewCookie]) {
      assert.equal((await fetch(`${BASE}/api/devices`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Nope', type: 'sensor' }),
      })).status, 403);
      assert.equal((await fetch(`${BASE}/api/devices/dev-esp32`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Hacked' }),
      })).status, 403);
      assert.equal((await fetch(`${BASE}/api/devices/dev-esp32`, {
        method: 'DELETE', headers: { Cookie: cookie },
      })).status, 403);
      assert.equal((await fetch(`${BASE}/api/devices/firmware-history`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ deviceId: 'dev-esp32', version: '9.9.9' }),
      })).status, 403);
    }

    // 4. Admin CRUD: Add -> Edit -> Remove persists cleanly.
    const addRes = await fetch(`${BASE}/api/devices`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ deviceId: 'dev-rear-us', name: 'Rear Ultrasonic', type: 'sensor' }),
    });
    assert.equal(addRes.status, 201);
    const afterAdd = await addRes.json();
    const rear = afterAdd.devices.find((d) => d.deviceId === 'dev-rear-us');
    assert.ok(rear);
    assert.equal(rear.model, 'Not confirmed');

    const editRes = await fetch(`${BASE}/api/devices/dev-rear-us`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ name: 'Rear Range Sensor', model: 'Bench Prototype', version: '1.0' }),
    });
    assert.equal(editRes.status, 200);
    const edited = (await editRes.json()).devices.find((d) => d.deviceId === 'dev-rear-us');
    assert.equal(edited.name, 'Rear Range Sensor');
    assert.equal(edited.model, 'Bench Prototype');
    assert.equal(edited.version, '1.0');

    const delRes = await fetch(`${BASE}/api/devices/dev-rear-us`, {
      method: 'DELETE', headers: { Cookie: admCookie },
    });
    assert.equal(delRes.status, 200);
    assert.ok(!(await delRes.json()).devices.some((d) => d.deviceId === 'dev-rear-us'));

    // 5. Manual firmware history works; firmware file upload keys are rejected (400).
    assert.equal((await fetch(`${BASE}/api/devices/firmware-history`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ deviceId: 'dev-esp32', version: '1.0', firmware_file: 'bytes' }),
    })).status, 400);
    assert.equal((await fetch(`${BASE}/api/devices/firmware-history`, {
      method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=abc', Cookie: admCookie },
      body: '--abc--',
    })).status, 400);

    const fwAdd = await fetch(`${BASE}/api/devices/firmware-history`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ deviceId: 'dev-esp32', version: '0.2.0-manual', updatedDate: '2026-12-28', notes: 'Bench test' }),
    });
    assert.equal(fwAdd.status, 201);
    const fwJson = await fwAdd.json();
    assert.equal(fwJson.firmwareHistory.length, 1);
    assert.equal(fwJson.firmwareHistory[0].version, '0.2.0-manual');

    const fwDel = await fetch(`${BASE}/api/devices/firmware-history/${fwJson.entryId}`, {
      method: 'DELETE', headers: { Cookie: admCookie },
    });
    assert.equal(fwDel.status, 200);
    assert.equal((await fwDel.json()).firmwareHistory.length, 0);
  } finally {
    server?.kill();
    rover?.kill();
    await wait(250);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
