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

const MINI_JPEG_B64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]).toString('base64');

test('analytics: stored data only, simulated vs real separation, daily/weekly buckets, mission/health reports, Viewer cannot export CSV', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-antest-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');
  const aiToken = crypto.randomBytes(24).toString('base64url');

  const ROVER_PORT = '4299';
  const SERVER_PORT = '3299';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;

  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
    AI_INGEST_TOKEN: aiToken,
  };

  let rover, server;

  async function login(username, password) {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(r.status, 200);
    return getCookie(r);
  }

  try {
    assert.equal(spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_a', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    }).status, 0);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // 1. Unauthenticated blocked (401).
    assert.equal((await fetch(`${BASE}/api/analytics`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/analytics/export.csv`)).status, 401);

    const admCookie = await login('adm_a', admPw);
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'op_a', password: opPw, role: 'Operator' }) });
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie }, body: JSON.stringify({ username: 'view_a', password: viewPw, role: 'Viewer' }) });
    const opCookie = await login('op_a', opPw);
    const viewCookie = await login('view_a', viewPw);

    // Start a mission and post an AI ingest frame so real AI FPS/latency sample is stored!
    const mis = await (await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: opCookie },
      body: JSON.stringify({ title: 'Analytics Sample Mission' }),
    })).json();
    assert.equal(mis.simulated, true);

    const aiRes = await fetch(`${BASE}/api/ai/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}` },
      body: JSON.stringify({
        frame_id: 'frm-an-001',
        width_px: 320,
        height_px: 240,
        frame_jpeg_b64: MINI_JPEG_B64,
        model_name: 'yolo26n.pt',
        device: 'CPU',
        device_type: 'cpu',
        inference_fps: 2.4,
        latency_ms: 410.5,
        timestamp_ms: Date.now(),
        detections: [],
      }),
    });
    assert.equal(aiRes.status, 200);

    // Wait > 10s so the 10-second analytics sampler stores at least 1 simulated rover reading!
    await wait(10600);

    await fetch(`${BASE}/api/missions/${mis.missionId}/end`, {
      method: 'POST', headers: { Cookie: opCookie },
    });

    // 2. Viewer CAN read /api/analytics (200) but CANNOT export CSV (403)!
    const viewAnRes = await fetch(`${BASE}/api/analytics?sourceMode=simulated&granularity=daily`, { headers: { Cookie: viewCookie } });
    assert.equal(viewAnRes.status, 200);
    const simRep = await viewAnRes.json();
    assert.equal(simRep.filters.sourceMode, 'simulated');
    assert.ok(simRep.series.rover.length >= 1, 'Expected >=1 stored simulated rover sample');
    assert.equal(simRep.series.rover[0].simulated, true);
    assert.equal(typeof simRep.series.rover[0].batteryVoltageV, 'number');
    assert.equal(typeof simRep.series.rover[0].ultrasonicCm, 'number');
    assert.equal(typeof simRep.totals.uptimeS, 'number');
    assert.ok(simRep.totals.uptimeS > 0, 'Expected positive stored uptime from uptime_ms');
    assert.ok(simRep.series.ai.length >= 1, 'Expected >=1 stored real AI perf sample');
    assert.equal(simRep.series.ai[0].aiFps, 2.4);
    assert.equal(simRep.series.ai[0].aiLatencyMs, 410.5);
    assert.equal(simRep.series.ai[0].simulated, false);
    assert.equal(simRep.missionReport.length, 1);
    assert.ok(simRep.buckets.length >= 1);
    assert.equal((await fetch(`${BASE}/api/analytics/export.csv?sourceMode=simulated`, { headers: { Cookie: viewCookie } })).status, 403);

    // 3. Real hardware mode is STRICTLY separated (0 simulated samples leak into real mode!).
    const realRep = await (await fetch(`${BASE}/api/analytics?sourceMode=real&granularity=weekly`, { headers: { Cookie: viewCookie } })).json();
    assert.equal(realRep.series.rover.length, 0, 'Simulated rover samples must never leak into real mode');
    assert.equal(realRep.missionReport.length, 0, 'Simulated missions must never leak into real mode');
    assert.equal(realRep.totals.missionTimeMs, null, 'Missing mission time must be null, never fake 0');
    assert.equal(realRep.totals.uptimeS, null, 'Missing uptime must be null, never fake 0');

    // 4. Date filter excludes future range; mission filter restricts results.
    const emptyFuture = await (await fetch(`${BASE}/api/analytics?sourceMode=simulated&dateFrom=2099-01-01`, { headers: { Cookie: admCookie } })).json();
    assert.equal(emptyFuture.series.rover.length, 0);
    assert.equal(emptyFuture.missionReport.length, 0);

    const byMis = await (await fetch(`${BASE}/api/analytics?sourceMode=simulated&missionId=${mis.missionId}`, { headers: { Cookie: admCookie } })).json();
    assert.equal(byMis.missionReport.length, 1);

    // 5. Operator & Admin CAN export CSV; CSV contains rover_sample, ai_sample, mission, no passwords.
    const csvRes = await fetch(`${BASE}/api/analytics/export.csv?sourceMode=simulated`, { headers: { Cookie: opCookie } });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.match(csv, /"rover_sample"/);
    assert.match(csv, /"ai_sample"/);
    assert.match(csv, /"mission"/);
    assert.doesNotMatch(csv, new RegExp(opPw));
  } finally {
    server?.kill();
    rover?.kill();
    await wait(250);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
