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

test('security & users: active sessions, root-only Admin sign-out, idle sign-out stops rover, drive-hold protection, access history without passwords', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-sec-ses-'));
  const rootPw = crypto.randomBytes(12).toString('base64url');
  const mate1Pw = crypto.randomBytes(12).toString('base64url');
  const mate2Pw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const wrongPw = `wrong-${crypto.randomBytes(6).toString('hex')}`;

  const ROVER_PORT = '4396';
  const SERVER_PORT = '3396';
  const BASE = `http://127.0.0.1:${SERVER_PORT}`;
  const WS_URL = `ws://127.0.0.1:${SERVER_PORT}/ws/client`;
  const SIM = `http://127.0.0.1:${ROVER_PORT}`;
  const serverEnv = {
    ...process.env,
    DATA_DIR: tempDir,
    PORT: SERVER_PORT,
    ROVER_URL: `ws://127.0.0.1:${ROVER_PORT}/ws/rover`,
    ROVER_MAX_SPEED_PCT: '80',
    SESSION_IDLE_TIMEOUT_MS: '1800',
    SESSION_MAX_AGE_MS: '60000',
  };

  let rover;
  let server;
  const openSockets = [];

  async function openWs(cookie, tabId) {
    const ws = new WebSocket(`${WS_URL}?tabId=${encodeURIComponent(tabId)}`, {
      headers: cookie ? { Cookie: cookie } : {},
    });
    const acks = new Map();
    let seq = 0;
    let closedCode = null;
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    ws.on('message', (buf) => {
      const m = JSON.parse(buf.toString('utf8'));
      if (m.type === 'command.ack' && m.request_id) acks.set(m.request_id, m);
    });
    ws.on('close', (code) => { closedCode = code; });
    openSockets.push(ws);
    return {
      ws,
      get closedCode() { return closedCode; },
      send: async (type, payload, target = 'rover') => {
        seq += 1;
        const reqId = `ss-${Date.now().toString(36)}-${seq}`;
        ws.send(JSON.stringify({ version: '1.0', type, seq, timestamp: Date.now(), source: 'web_app', target, request_id: reqId, payload }));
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
      env: { ...serverEnv, ADMIN_USERNAME: 'root_owner', ADMIN_PASSWORD: rootPw, ADMIN_IS_ROOT: 'true' },
      encoding: 'utf8',
    });
    assert.equal(setup.status, 0, setup.stderr);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    const login = (username, password, ua) =>
      fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': ua },
        body: JSON.stringify({ username, password }),
      });

    // Unauthenticated rejected
    assert.equal((await fetch(`${BASE}/api/sessions`)).status, 401);

    // Failed login recorded
    assert.equal((await login('root_owner', wrongPw, 'Mozilla/5.0 (Windows NT 10.0) Edg/131.0')).status, 401);

    const rootLogin = await login('root_owner', rootPw, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0');
    assert.equal(rootLogin.status, 200);
    const rootC = getCookie(rootLogin);
    const rootMe = await (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: rootC } })).json();

    // Create 2 teammate Admins & 1 Operator
    assert.equal((await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: rootC }, body: JSON.stringify({ username: 'mate_one', password: mate1Pw, role: 'Admin' }) })).status, 201);
    assert.equal((await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: rootC }, body: JSON.stringify({ username: 'mate_two', password: mate2Pw, role: 'Admin' }) })).status, 201);
    assert.equal((await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: rootC }, body: JSON.stringify({ username: 'op_ses', password: opPw, role: 'Operator' }) })).status, 201);

    const mate1C = getCookie(await login('mate_one', mate1Pw, 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0'));
    const mate2C = getCookie(await login('mate_two', mate2Pw, 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Firefox/132.0'));
    const opC = getCookie(await login('op_ses', opPw, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/605.1'));

    // Settings change recorded in access history
    assert.equal((await fetch(`${BASE}/api/settings/general`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: rootC },
      body: JSON.stringify({ robotName: 'Sentrix SecTest' }),
    })).status, 200);

    // Operator cannot view or revoke sessions (403)
    assert.equal((await fetch(`${BASE}/api/sessions`, { headers: { Cookie: opC } })).status, 403);

    // Admin sees active sessions with user, browser, lastActivityAt — NO token/hash leaked
    const sesRes = await fetch(`${BASE}/api/sessions`, { headers: { Cookie: rootC } });
    assert.equal(sesRes.status, 200);
    const sesData = await sesRes.json();
    const sesRaw = JSON.stringify(sesData);
    assert.equal(sesRaw.includes('tokenHash'), false);
    assert.equal(sesRaw.includes('passwordHash'), false);

    const rootSes = sesData.sessions.find((s) => s.username === 'root_owner');
    const mate1Ses = sesData.sessions.find((s) => s.username === 'mate_one');
    const mate2Ses = sesData.sessions.find((s) => s.username === 'mate_two');
    const opSes = sesData.sessions.find((s) => s.username === 'op_ses');
    assert.ok(rootSes && mate1Ses && mate2Ses && opSes);
    assert.equal(rootSes.browser, 'Edge on Windows');
    assert.equal(mate1Ses.browser, 'Chrome on Android');
    assert.equal(mate2Ses.browser, 'Firefox on macOS');
    assert.equal(opSes.browser, 'Safari on iOS');
    assert.equal(rootSes.sessionId, rootMe.user.sessionId);

    // Teammate Admin CANNOT sign out root Admin or another Admin!
    assert.equal((await fetch(`${BASE}/api/sessions/${rootSes.sessionId}`, { method: 'DELETE', headers: { Cookie: mate1C } })).status, 403);
    assert.equal((await fetch(`${BASE}/api/sessions/${mate2Ses.sessionId}`, { method: 'DELETE', headers: { Cookie: mate1C } })).status, 403);

    // Operator holds control and moves; teammate Admin signs out Operator -> control released & rover stops!
    const opTab = 'op-ses-tab-11111';
    const opWs = await openWs(opC, opTab);
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: opC, 'X-Sentrix-Tab-Id': opTab } })).status, 200);
    assert.equal((await opWs.send('mode.set', { mode: 'manual' })).payload.status, 'accepted');
    assert.equal((await opWs.send('control.move', { direction: 'forward', speed_pct: 30, lease_ms: 300 })).payload.status, 'accepted');
    assert.equal((await (await fetch(`${SIM}/sim/status`)).json()).leftDutyPct, 30);

    const revOp = await fetch(`${BASE}/api/sessions/${opSes.sessionId}`, { method: 'DELETE', headers: { Cookie: mate1C } });
    assert.equal(revOp.status, 200);
    await wait(200);
    assert.equal(opWs.closedCode, 4401, 'Revoked Operator WS must close with 4401');
    assert.equal((await (await fetch(`${SIM}/sim/status`)).json()).leftDutyPct, 0, 'Rover must stop when controlling session is signed out');
    const ctrlAfterRevoke = await (await fetch(`${BASE}/api/control/status`, { headers: { Cookie: rootC } })).json();
    assert.equal(ctrlAfterRevoke.owner, null, 'Control ownership must be released');

    // Root Admin CAN sign out teammate Admin mate_two
    assert.equal((await fetch(`${BASE}/api/sessions/${mate2Ses.sessionId}`, { method: 'DELETE', headers: { Cookie: rootC } })).status, 200);

    // Drive-hold protection: do NOT sign out while a drive control is held (past 1.8 s idle timeout!)
    const opC2 = getCookie(await login('op_ses', opPw, 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0'));
    const opTab2 = 'op-ses-tab-22222';
    const opWs2 = await openWs(opC2, opTab2);
    assert.equal((await fetch(`${BASE}/api/control/take`, { method: 'POST', headers: { Cookie: opC2, 'X-Sentrix-Tab-Id': opTab2 } })).status, 200);
    assert.equal((await opWs2.send('mode.set', { mode: 'manual' })).payload.status, 'accepted');

    // Hold drive continuously for 2400 ms (longer than 1800 ms idle timeout!)
    const holdEnd = Date.now() + 2400;
    while (Date.now() < holdEnd) {
      const ack = await opWs2.send('control.move', { direction: 'forward', speed_pct: 30, lease_ms: 300 });
      assert.equal(ack.payload.status, 'accepted', 'Session must NOT expire while drive control is held');
      await wait(120);
    }
    assert.equal((await (await fetch(`${SIM}/sim/status`)).json()).leftDutyPct, 30, 'Rover stays moving throughout held drive past idle timeout');
    assert.equal(opWs2.closedCode, null, 'Driving WS must stay open while held');

    // Release drive, send only background system.ping (must NOT keep idle session alive), wait for idle timeout
    await opWs2.send('control.stop', { reason: 'operator_release' });
    const idleEnd = Date.now() + 2600;
    while (Date.now() < idleEnd) {
      if (opWs2.ws.readyState === WebSocket.OPEN) {
        try {
          opWs2.ws.send(JSON.stringify({ version: '1.0', type: 'system.ping', seq: 9999 + Math.floor(Math.random() * 1000), timestamp: Date.now(), source: 'web_app', target: 'server', request_id: `pg-${Date.now().toString(36)}`, payload: { nonce: 'ping1' } }));
        } catch {}
      }
      await wait(300);
    }
    assert.equal(opWs2.closedCode, 4401, 'Idle session must expire with 4401 after drive released');
    assert.equal((await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: opC2 } })).status, 401);
    assert.equal((await (await fetch(`${SIM}/sim/status`)).json()).leftDutyPct, 0);

    // Re-login root to read full access history (root may also have timed out during 2.6 s idle wait)
    const rootC2 = getCookie(await login('root_owner', rootPw, 'Mozilla/5.0 (Windows NT 10.0) Edg/131.0'));
    const auditRes = await fetch(`${BASE}/api/audit?limit=150`, { headers: { Cookie: rootC2 } });
    assert.equal(auditRes.status, 200);
    const auditData = await auditRes.json();
    const events = new Set(auditData.entries.map((e) => e.event));
    assert.equal(events.has('login_success'), true);
    assert.equal(events.has('login_failed'), true);
    assert.equal(events.has('user_created'), true);
    assert.equal(events.has('general_settings_updated'), true);
    assert.equal(events.has('session_revoked'), true);
    assert.equal(events.has('session_expired'), true);
    assert.equal(events.has('rejected_action'), true);

    const auditRaw = JSON.stringify(auditData);
    const diskAudit = fs.readFileSync(path.join(tempDir, 'audit.jsonl'), 'utf8');
    for (const secret of [rootPw, mate1Pw, mate2Pw, opPw, wrongPw]) {
      assert.equal(auditRaw.includes(secret), false, 'Password leaked in /api/audit');
      assert.equal(diskAudit.includes(secret), false, 'Password leaked in audit.jsonl');
    }
  } finally {
    for (const ws of openSockets) try { ws.close(); } catch {}
    if (server) server.kill();
    if (rover) rover.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
