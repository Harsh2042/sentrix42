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

    // Starts in standby (idle)
    await send('telemetry.request', { streams: ['system', 'motors'] });
    await wait(100);
    assert.equal(telemetry.system.mode, 'idle');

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
    assert.equal(rReset.payload.result.mode, 'idle');
  } finally {
    if (ws) try { ws.close(); } catch {}
    rover.kill();
  }
});
