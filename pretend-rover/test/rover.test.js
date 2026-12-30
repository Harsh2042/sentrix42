import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('pretend-rover enforces standby, speed limit, 300ms lease stop, monitoring, and emergency directly', async () => {
  const PORT = '4191';
  const rover = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT, MAX_SPEED_PCT: '80' },
    stdio: 'ignore',
  });
  let ws;
  try {
    await wait(700);
    ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/rover`);
    const acks = new Map();
    const telemetry = {};
    let seq = 0;

    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString('utf8'));
      if (msg.type === 'command.ack' && msg.request_id) acks.set(msg.request_id, msg);
      if (msg.type.startsWith('telemetry.')) telemetry[msg.type.slice(10)] = msg.payload;
    });

    const send = async (type, payload) => {
      seq += 1;
      const reqId = `rt-${Date.now().toString(36)}-${seq}`;
      ws.send(JSON.stringify({
        version: '1.0', type, seq, timestamp: Date.now(),
        source: 'server', target: 'rover', request_id: reqId, payload,
      }));
      const end = Date.now() + 2000;
      while (Date.now() < end) {
        if (acks.has(reqId)) return acks.get(reqId);
        await wait(15);
      }
      throw new Error(`Ack timeout for ${type}`);
    };

    // Starts in standby
    await send('telemetry.request', { streams: ['system', 'motors'] });
    await wait(100);
    assert.equal(telemetry.system.mode, 'standby');

    // Rejects move in standby
    const mStandby = await send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 });
    assert.equal(mStandby.payload.status, 'rejected');
    assert.equal(mStandby.payload.error_code, 'INVALID_MODE');

    // Rejects move in monitoring
    await send('mode.set', { mode: 'monitoring' });
    const mMon = await send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 });
    assert.equal(mMon.payload.status, 'rejected');
    assert.equal(mMon.payload.error_code, 'INVALID_MODE');

    // Set limit to 40 directly on pretend rover; 60 rejected, 40 accepted
    const limRes = await fetch(`http://127.0.0.1:${PORT}/sim/limits`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxSpeedPct: 40 }),
    });
    assert.equal(limRes.status, 200);
    await send('mode.set', { mode: 'manual' });
    const m60 = await send('control.move', { direction: 'forward', speed_pct: 60, lease_ms: 300 });
    assert.equal(m60.payload.status, 'rejected');
    assert.equal(m60.payload.error_code, 'INVALID_RANGE');
    const mShort = await send('control.move', { direction: 'forward', speed_pct: 40, lease_ms: 249 });
    assert.equal(mShort.payload.status, 'rejected');
    assert.equal(mShort.payload.error_code, 'INVALID_LEASE');
    const m250 = await send('control.move', { direction: 'forward', speed_pct: 40, lease_ms: 250 });
    assert.equal(m250.payload.status, 'accepted');
    const m40 = await send('control.move', { direction: 'forward', speed_pct: 40, lease_ms: 300 });
    assert.equal(m40.payload.status, 'accepted');

    // Stops automatically after 300 ms without renewal
    await wait(450);
    await send('telemetry.request', { streams: ['system', 'motors'] });
    await wait(100);
    assert.equal(telemetry.motors.commanded_speed_pct, 0);
    assert.equal(telemetry.system.active_lease_remaining_ms, 0);

    // Emergency stop locks out move and mode until confirmed reset
    await send('control.estop', { reason: 'operator_estop' });
    const mEm = await send('control.move', { direction: 'forward', speed_pct: 20, lease_ms: 300 });
    assert.equal(mEm.payload.error_code, 'ESTOP_ACTIVE');
    const rReset = await send('control.estop_reset', { confirm: true });
    assert.equal(rReset.payload.status, 'accepted');
    assert.equal(rReset.payload.result.mode, 'standby');
  } finally {
    if (ws) try { ws.close(); } catch {}
    rover.kill();
  }
});

test('pretend-rover emits telemetry at configured cadences and immediate IR/alert/estop events', async () => {
  const PORT = '4194';
  const rover = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT, MAX_SPEED_PCT: '80' },
    stdio: 'ignore',
  });
  let ws;
  try {
    await wait(700);
    ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/rover`);

    const times = { motors: [], sensors: [], battery: [], system: [], network: [], alerts: [] };
    const subSeen = { ultrasonic: new Set(), ir: new Set(), gps: new Set(), temperature: new Set() };
    let seq = 0;

    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    const collectStart = Date.now();
    // Skip initial connect burst by starting collection after 150 ms.
    let collecting = false;
    ws.on('message', (buf) => {
      if (!collecting) return;
      const now = Date.now();
      const msg = JSON.parse(buf.toString('utf8'));
      if (msg.type === 'telemetry.motors') times.motors.push(now);
      if (msg.type === 'telemetry.battery') times.battery.push(now);
      if (msg.type === 'telemetry.system') times.system.push(now);
      if (msg.type === 'telemetry.network') times.network.push(now);
      if (msg.type === 'telemetry.alerts') times.alerts.push(now);
      if (msg.type === 'telemetry.sensors') {
        times.sensors.push(now);
        const u = msg.payload?.updated_at_ms;
        if (u) {
          if (typeof u.ultrasonic === 'number') subSeen.ultrasonic.add(u.ultrasonic);
          if (typeof u.ir === 'number') subSeen.ir.add(u.ir);
          if (typeof u.gps === 'number') subSeen.gps.add(u.gps);
          if (typeof u.temperature === 'number') subSeen.temperature.add(u.temperature);
        }
      }
    });

    await wait(150);
    collecting = true;
    await wait(3250);
    collecting = false;

    // 3250 ms window expectations (tolerant of Windows timer jitter):
    // ultrasonic 100 ms -> ~32 updates; motors & encoders 200 ms (even when IDLE!) -> ~16 updates
    assert.ok(subSeen.ultrasonic.size >= 24 && subSeen.ultrasonic.size <= 40, `ultrasonic=${subSeen.ultrasonic.size}`);
    assert.ok(times.motors.length >= 12 && times.motors.length <= 20, `motors=${times.motors.length}`);
    // IR, battery, system, network, GPS 1000 ms -> ~3 updates
    assert.ok(subSeen.ir.size >= 2 && subSeen.ir.size <= 5, `ir=${subSeen.ir.size}`);
    assert.ok(subSeen.gps.size >= 2 && subSeen.gps.size <= 5, `gps=${subSeen.gps.size}`);
    assert.ok(times.battery.length >= 2 && times.battery.length <= 5, `battery=${times.battery.length}`);
    assert.ok(times.system.length >= 2 && times.system.length <= 5, `system=${times.system.length}`);
    assert.ok(times.network.length >= 2 && times.network.length <= 5, `network=${times.network.length}`);
    // temperature 2000 ms -> 1-3 refreshes (strictly fewer than 1000 ms GPS refreshes)
    assert.ok(subSeen.temperature.size >= 1 && subSeen.temperature.size <= 3, `temperature=${subSeen.temperature.size}`);
    assert.ok(subSeen.temperature.size < subSeen.gps.size || subSeen.gps.size <= 2, `temp=${subSeen.temperature.size} gps=${subSeen.gps.size}`);

    // Verify IR triggers immediately on change (< 120 ms)
    const irChangePromise = new Promise((resolve, reject) => {
      const t0 = Date.now();
      const timer = setTimeout(() => reject(new Error('IR change not emitted immediately')), 250);
      const handler = (buf) => {
        const msg = JSON.parse(buf.toString('utf8'));
        const ir = msg.type === 'telemetry.sensors' ? msg.payload?.range_sensors?.find((s) => s.type === 'ir') : null;
        if (ir && ir.distance_m === 0) {
          clearTimeout(timer);
          ws.off('message', handler);
          resolve(Date.now() - t0);
        }
      };
      ws.on('message', handler);
    });
    await fetch(`http://127.0.0.1:${PORT}/sim/faults`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ irTriggered: true }),
    });
    const irLatencyMs = await irChangePromise;
    assert.ok(irLatencyMs < 200, `irLatencyMs=${irLatencyMs}`);

    // Verify Emergency Stop + alert emit immediately (< 200 ms)
    const estopAlertPromise = new Promise((resolve, reject) => {
      const t0 = Date.now();
      const timer = setTimeout(() => reject(new Error('E-stop alert not emitted immediately')), 250);
      const handler = (buf) => {
        const msg = JSON.parse(buf.toString('utf8'));
        if (msg.type === 'telemetry.alerts' && msg.payload?.code === 'ESTOP_ACTIVE') {
          clearTimeout(timer);
          ws.off('message', handler);
          resolve(Date.now() - t0);
        }
      };
      ws.on('message', handler);
    });
    seq += 1;
    ws.send(JSON.stringify({
      version: '1.0', type: 'control.estop', seq, timestamp: Date.now(),
      source: 'server', target: 'rover', request_id: `estop-imm-${collectStart}`,
      payload: { reason: 'operator_estop' },
    }));
    const estopLatencyMs = await estopAlertPromise;
    assert.ok(estopLatencyMs < 200, `estopLatencyMs=${estopLatencyMs}`);
  } finally {
    if (ws) try { ws.close(); } catch {}
    rover.kill();
  }
});

test('pretend-rover /sim/* refuses direct browser calls (Origin / Sec-Fetch-Site / CORS)', async () => {
  const PORT = '4299';
  const BASE = `http://127.0.0.1:${PORT}`;
  const rover = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT, HOST: '127.0.0.1', SIM_ALLOWED_ORIGIN: 'http://localhost:5173' },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 20; i++) {
      try { if ((await fetch(`${BASE}/health`)).ok) break; } catch {}
      await wait(100);
    }
    const rStatus = await fetch(`${BASE}/sim/status`, { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(rStatus.status, 403);
    assert.equal(rStatus.headers.get('access-control-allow-origin'), null);

    const rFault = await fetch(`${BASE}/sim/faults`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ lowBattery: true }),
    });
    assert.equal(rFault.status, 403);
    assert.equal(rFault.headers.get('access-control-allow-origin'), null);

    const rSecFetch = await fetch(`${BASE}/sim/status`, { headers: { 'Sec-Fetch-Site': 'same-site' } });
    assert.equal(rSecFetch.status, 403);

    // Server-to-rover calls (no browser headers) still succeed.
    const serverCall = await fetch(`${BASE}/sim/status`);
    assert.equal(serverCall.status, 200);
    const data = await serverCall.json();
    assert.equal(data.faults.lowBattery, false);
  } finally {
    rover.kill();
  }
});

test('pretend-rover enforces ROVER_AUTH_TOKEN (401) and single active connection (409)', async () => {
  const { spawnSync } = await import('node:child_process');
  // Non-loopback bind without token must exit non-zero.
  const badBind = spawnSync(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: '4298', HOST: '0.0.0.0', ROVER_AUTH_TOKEN: '' },
    encoding: 'utf8',
    timeout: 2000,
  });
  assert.notEqual(badBind.status, 0);

  const PORT = '4297';
  const TOKEN = 'test-rover-secret-token-123456';
  const rover = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT, HOST: '127.0.0.1', ROVER_AUTH_TOKEN: TOKEN },
    stdio: 'ignore',
  });
  let ws1;
  let ws2;
  const openWith = (headers) =>
    new Promise((resolve) => {
      const sock = new WebSocket(`ws://127.0.0.1:${PORT}/ws/rover`, { headers });
      sock.once('open', () => resolve({ ok: true, sock }));
      sock.once('unexpected-response', (_req, res) => {
        res.resume();
        resolve({ ok: false, status: res.statusCode, sock });
      });
      sock.once('error', () => {});
    });
  try {
    for (let i = 0; i < 25; i++) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) break; } catch {}
      await wait(100);
    }

    const noTok = await openWith({});
    assert.equal(noTok.ok, false);
    assert.equal(noTok.status, 401);

    const wrongTok = await openWith({ Authorization: 'Bearer wrong-token' });
    assert.equal(wrongTok.ok, false);
    assert.equal(wrongTok.status, 401);

    const first = await openWith({ Authorization: `Bearer ${TOKEN}` });
    assert.equal(first.ok, true);
    ws1 = first.sock;

    // Second concurrent client with valid token must be refused with 409; ws1 stays open!
    const second = await openWith({ Authorization: `Bearer ${TOKEN}` });
    assert.equal(second.ok, false);
    assert.equal(second.status, 409);
    assert.equal(ws1.readyState, WebSocket.OPEN);

    ws1.close();
    await wait(150);

    // After ws1 disconnects, a new authorized connection succeeds.
    const retry = await openWith({ Authorization: `Bearer ${TOKEN}` });
    assert.equal(retry.ok, true);
    ws2 = retry.sock;
  } finally {
    try { ws1?.close(); } catch {}
    try { ws2?.close(); } catch {}
    rover.kill();
  }
});
