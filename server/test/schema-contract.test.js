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

test('schema contract: every canonical docs/messages.md field sent by pretend-rover & AI is saved (never Unavailable/null)', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-schema-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const aiToken = crypto.randomBytes(24).toString('base64url');
  const ROVER_PORT = '4301';
  const SERVER_PORT = '3301';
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
  try {
    assert.equal(spawnSync(process.execPath, ['src/setup-admin.js'], {
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_s', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    }).status, 0);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });
    await wait(450); // Allow initial telemetry + ping RTT

    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'adm_s', password: admPw }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = getCookie(loginRes);

    // Send real-shaped AI observation via /api/ai/ingest.
    assert.equal((await fetch(`${BASE}/api/ai/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}` },
      body: JSON.stringify({
        frame_id: 'frm-schema-1',
        width_px: 640,
        height_px: 480,
        frame_jpeg_b64: MINI_JPEG_B64,
        model_name: 'yolo26n.pt',
        model_version: '8.4.262',
        model_license: 'AGPL-3.0',
        device: 'CPU',
        device_type: 'cpu',
        inference_fps: 3.1,
        latency_ms: 320.5,
        timestamp_ms: Date.now(),
        detections: [{ label: 'chair', confidence: 0.85, bbox_norm: [0.1, 0.2, 0.3, 0.4] }],
      }),
    })).status, 200);

    // Start mission (captures immediate mission_reading) and wait >10.5s (captures analytics_sample too).
    const mis = await (await fetch(`${BASE}/api/missions/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ title: 'Schema Contract Run' }),
    })).json();
    await wait(10600);
    await fetch(`${BASE}/api/missions/${mis.missionId}/end`, { method: 'POST', headers: { Cookie: cookie } });

    // Every canonical field in mission_readings MUST be present (never null/Unavailable).
    const detail = await (await fetch(`${BASE}/api/missions/${mis.missionId}`, { headers: { Cookie: cookie } })).json();
    assert.ok(detail.readings.length >= 2, 'Expected >=2 mission readings');
    const mr = detail.readings[detail.readings.length - 1];
    for (const key of [
      'mode', 'estopLatched', 'batteryVoltageV', 'batterySocPct', 'batteryCurrentA',
      'motorLeftDutyPct', 'motorRightDutyPct', 'motorDirection', 'motorLeftRpm', 'motorRightRpm',
      'ultrasonicCm', 'irTriggered', 'temperatureC', 'rssiDbm', 'linkState', 'rttMs', 'uptimeS',
    ]) {
      assert.notEqual(mr[key], null, `mission_readings.${key} was null (mismatch with docs/messages.md)`);
      assert.notEqual(mr[key], undefined, `mission_readings.${key} was undefined`);
    }

    // Every canonical field in analytics_samples MUST be present (never null/Unavailable).
    const an = await (await fetch(`${BASE}/api/analytics?sourceMode=simulated&granularity=daily`, { headers: { Cookie: cookie } })).json();
    assert.ok(an.series.rover.length >= 1, 'Expected >=1 rover analytics sample');
    const rs = an.series.rover[0];
    for (const key of [
      'batteryVoltageV', 'batteryCurrentA', 'ultrasonicCm', 'temperatureC',
      'motorLeftDutyPct', 'motorRightDutyPct', 'rttMs', 'uptimeS',
    ]) {
      assert.notEqual(rs[key], null, `analytics_samples.${key} was null (mismatch with docs/messages.md)`);
      assert.notEqual(rs[key], undefined, `analytics_samples.${key} was undefined`);
    }
    assert.ok(an.series.ai.length >= 1, 'Expected >=1 AI analytics sample');
    assert.equal(an.series.ai[0].aiFps, 3.1);
    assert.equal(an.series.ai[0].aiLatencyMs, 320.5);
    assert.ok(an.totals.uptimeS > 0, 'totals.uptimeS must be > 0');

    // No non-canonical flat aliases left in server/src/analytics.js or server/src/missions.js.
    const anSrc = fs.readFileSync(new URL('../src/analytics.js', import.meta.url), 'utf8');
    const misSrc = fs.readFileSync(new URL('../src/missions.js', import.meta.url), 'utf8');
    assert.doesNotMatch(anSrc, /sys\?\.uptime_s|sen\?\.temp_c/);
    assert.doesNotMatch(misSrc, /sys\?\.uptime_s|sen\?\.temp_c|sen\?\.ultrasonic_cm|sen\?\.ir_triggered|mot\?\.left_duty_pct|mot\?\.right_duty_pct|mot\?\.direction\b|mot\?\.left_rpm|mot\?\.right_rpm/);
  } finally {
    server?.kill();
    rover?.kill();
    await wait(250);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
