import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { waitForHealth } from './helpers.js';

function freeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Real Robot Mode cloud backend: CORS, SameSite=None; Secure; Partitioned cookies, TRUST_PROXY, tunnel headers, and reconnect', async (t) => {
  const dataDir = freeTmpDir('sentrix-cloud-test-');
  const roverPort = 4195;
  const serverPort = 3195;
  const allowedOrigin = 'https://sentrix42.vercel.app';
  const evilOrigin = 'https://evil.example.com';
  const roverToken = 'test-rover-secret-token-0123456789';
  const tunnelId = 'cf-id-example';
  const tunnelSecret = 'cf-secret-example';
  const aiToken = 'ai-secret-token-0123456789';

  const seenUpgradeHeaders = [];
  let roverConnections = 0;

  const mockRover = new WebSocketServer({
    host: '127.0.0.1',
    port: roverPort,
    path: '/ws/rover',
    verifyClient: (info, done) => {
      seenUpgradeHeaders.push({
        authorization: info.req.headers.authorization,
        xRoverToken: info.req.headers['x-rover-token'],
        cfId: info.req.headers['cf-access-client-id'],
        cfSecret: info.req.headers['cf-access-client-secret'],
      });
      if (info.req.headers['x-rover-token'] !== roverToken) {
        return done(false, 401, 'Unauthorized');
      }
      return done(true);
    },
  });

  mockRover.on('connection', (ws) => {
    roverConnections += 1;
    let outSeq = 1;
    const send = (type, payload, requestId) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const msg = {
        version: '1.0',
        type,
        seq: outSeq++,
        timestamp: Date.now(),
        source: 'rover',
        target: 'server',
        payload,
      };
      if (requestId) msg.request_id = requestId;
      ws.send(JSON.stringify(msg));
    };

    send('telemetry.system', {
      online: true,
      state: 'online',
      mode: 'standby',
      fw_version: '0.1.0-esp32-led',
      uptime_s: 10,
      restart_count: 1,
      estop_latched: false,
      physical_estop_engaged: null,
      active_lease_remaining_ms: 0,
      clock_synced: false,
      error_code: null,
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'control.estop') {
        send('command.ack', {
          command_type: 'control.estop',
          status: 'accepted',
          error_code: null,
          error_message: null,
          result: { estop_latched: true, mode: 'emergency' },
        }, msg.request_id);
      } else if (msg.type === 'control.move') {
        send('command.ack', {
          command_type: 'control.move',
          status: 'rejected',
          error_code: 'ESTOP_ACTIVE',
          error_message: 'E-stop active.',
        }, msg.request_id);
      }
    });
  });

  const serverProc = spawn(process.execPath, ['src/index.js'], {
    cwd: path.resolve('src', '..'),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(serverPort),
      DATA_DIR: dataDir,
      ROVER_URL: `ws://127.0.0.1:${roverPort}/ws/rover`,
      ROVER_SIMULATED: 'false',
      ROVER_AUTH_TOKEN: roverToken,
      ROVER_TUNNEL_CLIENT_ID: tunnelId,
      ROVER_TUNNEL_CLIENT_SECRET: tunnelSecret,
      AI_INGEST_TOKEN: aiToken,
      TRUST_PROXY: 'true',
      COOKIE_SAMESITE: 'none',
      COOKIE_SECURE: 'false', // intentionally mismatched; server must force Secure for SameSite=None
      COOKIE_PARTITIONED: 'true',
      ALLOWED_ORIGINS: allowedOrigin,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Create test Admin user directly in temp DATA_DIR using auth.js
  process.env.DATA_DIR = dataDir;
  const { createUser } = await import('../src/auth.js');
  // Note: config.dataDir was cached on import, so write users.json via child process cleanly.
  const seed = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { createUser } from './src/auth.js'; const r = createUser({ username: 'cloud_admin', password: 'StrongTestPassword!99', role: 'Admin', isSetup: true, isRoot: true }); if (!r.ok) { console.error(r); process.exit(1); }`,
    ],
    {
      cwd: path.resolve('src', '..'),
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: 'inherit',
    }
  );
  await new Promise((res, rej) => seed.on('exit', (code) => (code === 0 ? res() : rej(new Error(`seed exit ${code}`)))));
  void createUser;

  t.after(() => {
    try { serverProc.kill(); } catch {}
    try { mockRover.close(); } catch {}
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  });

  const baseUrl = `http://127.0.0.1:${serverPort}`;
  await waitForHealth(baseUrl, { requireRover: true });

  // 1. Verify upgrade auth headers + tunnel service headers were sent cleanly
  assert.ok(seenUpgradeHeaders.length >= 1, 'Expected server to connect to mock ESP32 rover');
  assert.equal(seenUpgradeHeaders[0].authorization, `Bearer ${roverToken}`);
  assert.equal(seenUpgradeHeaders[0].xRoverToken, roverToken);
  assert.equal(seenUpgradeHeaders[0].cfId, tunnelId);
  assert.equal(seenUpgradeHeaders[0].cfSecret, tunnelSecret);

  // 2. /health reports roverSimulated: false
  const health = await (await fetch(`${baseUrl}/health`)).json();
  assert.equal(health.roverSimulated, false);
  assert.equal(health.roverLinkState, 'connected');

  // 3. CORS preflight accepts allowlisted origin & rejects evil origin
  const okPre = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: allowedOrigin },
  });
  assert.equal(okPre.status, 204);
  assert.equal(okPre.headers.get('access-control-allow-origin'), allowedOrigin);
  assert.equal(okPre.headers.get('access-control-allow-credentials'), 'true');
  assert.match(String(okPre.headers.get('access-control-allow-headers')), /X-Sentrix-Tab-Id/i);

  const badPre = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: evilOrigin },
  });
  assert.equal(badPre.status, 403);
  assert.equal(badPre.headers.get('access-control-allow-origin'), null);

  // 4. AI ingest emits NO CORS headers and rejects browser Origin
  const aiBad = await fetch(`${baseUrl}/api/ai/ingest`, {
    method: 'POST',
    headers: {
      Origin: allowedOrigin,
      Authorization: `Bearer ${aiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  assert.equal(aiBad.status, 401);
  assert.equal(aiBad.headers.get('access-control-allow-origin'), null);

  // 5. Cross-origin login returns HttpOnly; SameSite=None; Secure; Partitioned cookie
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: allowedOrigin,
      'Content-Type': 'application/json',
      'X-Forwarded-For': '203.0.113.10',
    },
    body: JSON.stringify({ username: 'cloud_admin', password: 'StrongTestPassword!99' }),
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.headers.get('access-control-allow-origin'), allowedOrigin);
  assert.equal(loginRes.headers.get('access-control-allow-credentials'), 'true');
  const setCookie = loginRes.headers.get('set-cookie') || '';
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=None/i);
  assert.match(setCookie, /Secure/i, 'SameSite=None must force Secure even if COOKIE_SECURE=false');
  assert.match(setCookie, /Partitioned/i);
  const cookiePair = setCookie.split(';')[0];

  // 6. TRUST_PROXY=true isolates brute-force rate limit per X-Forwarded-For client IP
  for (let i = 0; i < 5; i += 1) {
    const fail = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        Origin: allowedOrigin,
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.77',
      },
      body: JSON.stringify({ username: 'cloud_admin', password: 'WrongPassword!' }),
    });
    assert.equal(fail.status, 401);
  }
  const rateLimited = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: allowedOrigin,
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.77',
    },
    body: JSON.stringify({ username: 'cloud_admin', password: 'WrongPassword!' }),
  });
  assert.equal(rateLimited.status, 429);

  // Different IP is NOT rate-limited
  const otherIpOk = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: allowedOrigin,
      'Content-Type': 'application/json',
      'X-Forwarded-For': '203.0.113.55',
    },
    body: JSON.stringify({ username: 'cloud_admin', password: 'StrongTestPassword!99' }),
  });
  assert.equal(otherIpOk.status, 200);

  // 7. Simulator fault controls are forbidden when ROVER_SIMULATED=false
  const simRes = await fetch(`${baseUrl}/api/sim/faults`, {
    method: 'POST',
    headers: {
      Origin: allowedOrigin,
      Cookie: cookiePair,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ motorFault: true }),
  });
  assert.equal(simRes.status, 403);

  // 8. Authenticated WebSocket upgrade with allowlisted Origin receives simulated: false
  const clientWs = new WebSocket(`ws://127.0.0.1:${serverPort}/ws/client?tabId=tab-cloudtest01`, {
    headers: { Origin: allowedOrigin, Cookie: cookiePair },
  });
  const firstNet = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS telemetry.network timeout')), 3000);
    clientWs.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'telemetry.network' && m.source === 'server') {
        clearTimeout(timer);
        resolve(m);
      }
    });
    clientWs.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  assert.equal(firstNet.payload.simulated, false);
  assert.equal(firstNet.payload.link_state, 'connected');
  clientWs.close();

  // 9. Dropping mock rover connection triggers automatic reconnection
  const prevConns = roverConnections;
  for (const sock of mockRover.clients) sock.terminate();
  const reconnected = await new Promise((resolve) => {
    const deadline = Date.now() + 6000;
    const iv = setInterval(() => {
      if (roverConnections > prevConns) {
        clearInterval(iv);
        resolve(true);
      } else if (Date.now() > deadline) {
        clearInterval(iv);
        resolve(false);
      }
    }, 100);
  });
  assert.equal(reconnected, true, 'Server must automatically reconnect after rover disconnect');
});
