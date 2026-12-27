import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('pretend-camera serves valid moving MJPEG frames, snapshot, status, freeze, stop/start', async () => {
  const PORT = '4292';
  const BASE = `http://127.0.0.1:${PORT}`;
  const cam = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT, CAMERA_WIDTH: '320', CAMERA_HEIGHT: '240', CAMERA_FPS: '6' },
    stdio: 'ignore',
  });

  try {
    let status = null;
    for (let i = 0; i < 20; i++) {
      try {
        const r = await fetch(`${BASE}/status`);
        if (r.ok) { status = await r.json(); break; }
      } catch {}
      await wait(100);
    }
    assert.ok(status, 'camera should start');
    assert.equal(status.simulated, true);
    assert.equal(status.protocol, 'mjpeg');
    assert.equal(status.width, 320);
    assert.equal(status.height, 240);

    // Two snapshots separated by >250ms must both be valid JPEGs (FF D8 ... FF D9) and differ (moving picture + time).
    const s1 = Buffer.from(await (await fetch(`${BASE}/snapshot`)).arrayBuffer());
    assert.equal(s1[0], 0xff); assert.equal(s1[1], 0xd8);
    assert.equal(s1[s1.length - 2], 0xff); assert.equal(s1[s1.length - 1], 0xd9);
    await wait(350);
    const s2 = Buffer.from(await (await fetch(`${BASE}/snapshot`)).arrayBuffer());
    assert.equal(s2[0], 0xff); assert.equal(s2[1], 0xd8);
    assert.equal(s2[s2.length - 2], 0xff); assert.equal(s2[s2.length - 1], 0xd9);
    assert.equal(Buffer.compare(s1, s2) !== 0, true, 'frames must change over time');

    // /stream must deliver multipart/x-mixed-replace JPEG frames.
    const ctrl = new AbortController();
    const sr = await fetch(`${BASE}/stream`, { signal: ctrl.signal });
    assert.equal(sr.status, 200);
    assert.match(sr.headers.get('content-type') || '', /multipart\/x-mixed-replace/i);
    const reader = sr.body.getReader();
    const chunk = await reader.read();
    const text = Buffer.from(chunk.value).toString('latin1');
    assert.match(text, /--sentrix-frame/);
    assert.match(text, /Content-Type: image\/jpeg/i);
    ctrl.abort();

    // Freeze stops advancing frameSeq.
    await fetch(`${BASE}/sim/control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'freeze' }) });
    const f1 = await (await fetch(`${BASE}/status`)).json();
    await wait(350);
    const f2 = await (await fetch(`${BASE}/status`)).json();
    assert.equal(f2.framesSent, f1.framesSent);

    // Stop makes /stream and /snapshot return 503.
    await fetch(`${BASE}/sim/control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop' }) });
    assert.equal((await fetch(`${BASE}/stream`)).status, 503);
    assert.equal((await fetch(`${BASE}/snapshot`)).status, 503);

    // Start restores streaming.
    await fetch(`${BASE}/sim/control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
    assert.equal((await fetch(`${BASE}/snapshot`)).status, 200);
  } finally {
    cam.kill();
    await wait(200);
  }
});

test('pretend-camera refuses direct browser calls (Origin / Sec-Fetch-Site)', async () => {
  const PORT = '4293';
  const BASE = `http://127.0.0.1:${PORT}`;
  const cam = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT, HOST: '127.0.0.1' },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 20; i++) {
      try { if ((await fetch(`${BASE}/health`)).ok) break; } catch {}
      await wait(100);
    }
    assert.equal((await fetch(`${BASE}/snapshot`, { headers: { Origin: 'http://localhost:5173' } })).status, 403);
    assert.equal((await fetch(`${BASE}/stream`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await fetch(`${BASE}/sim/control`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ action: 'stop' }) })).status, 403);
    assert.equal((await fetch(`${BASE}/status`, { headers: { Origin: 'http://localhost:5173' } })).status, 403);
    // Server proxy calls (no browser headers) still succeed.
    assert.equal((await fetch(`${BASE}/snapshot`)).status, 200);
  } finally {
    cam.kill();
    await wait(200);
  }
});
