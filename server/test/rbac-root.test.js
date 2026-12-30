import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 3491;
const BASE = `http://127.0.0.1:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function reqJson(urlPath, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: setCookie ? setCookie.split(';')[0] : null };
}

test('Flag-based isRoot vs teammate Admins RBAC enforced strictly on server HTTP API and CLI only', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix-rbac-root-'));
  const rootPw = `Root!${crypto.randomBytes(6).toString('hex')}`;
  const matePw = `Mate!${crypto.randomBytes(6).toString('hex')}`;
  const opPw = `Op!${crypto.randomBytes(6).toString('hex')}`;
  const vwPw = `Vw!${crypto.randomBytes(6).toString('hex')}`;
  const newPw = `New!${crypto.randomBytes(6).toString('hex')}`;

  // Bootstrap root account using an arbitrary username (root comes strictly from isRoot flag, never name)
  const setup = spawnSync(process.execPath, [path.join(ROOT, 'src', 'setup-admin.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATA_DIR: tempDir,
      ADMIN_USERNAME: 'root_owner',
      ADMIN_PASSWORD: rootPw,
      ADMIN_IS_ROOT: 'true',
    },
    encoding: 'utf8',
  });
  assert.equal(setup.status, 0, setup.stderr || setup.stdout);

  const server = spawn(process.execPath, [path.join(ROOT, 'src', 'index.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATA_DIR: tempDir,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      ROVER_URL: 'ws://127.0.0.1:4999/ws/rover',
    },
    stdio: 'ignore',
  });

  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await reqJson('/api/auth/status');
        if (r.status === 200 && r.data.initialized === true) {
          ready = true;
          break;
        }
      } catch {}
      await wait(150);
    }
    assert.equal(ready, true, 'Server did not start in time');

    // 1. root_owner signs in as root Admin (via isRoot flag)
    const rootLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'root_owner', password: rootPw },
    });
    assert.equal(rootLogin.status, 200);
    assert.equal(rootLogin.data.user.isRoot, true);
    assert.equal(rootLogin.data.user.role, 'Admin');
    const rootId = rootLogin.data.user.id;
    const rootCookie = rootLogin.cookie;

    // 2. root_owner creates 3 teammate Admins (API must ALWAYS ignore incoming isRoot: true)
    const mates = {};
    for (const name of ['mate_one', 'mate_two', 'mate_three']) {
      const r = await reqJson('/api/users', {
        method: 'POST',
        cookie: rootCookie,
        body: { username: name, password: matePw, role: 'Admin', isRoot: true },
      });
      assert.equal(r.status, 201, `${name}: ${JSON.stringify(r.data)}`);
      assert.equal(r.data.user.isRoot, false, 'HTTP API must never grant isRoot');
      mates[name] = r.data.user.id;
    }

    // Attempt to grant isRoot via PATCH must NOT work (even by current root!)
    const patchRootTry = await reqJson(`/api/users/${mates.mate_one}`, {
      method: 'PATCH',
      cookie: rootCookie,
      body: { isRoot: true },
    });
    assert.equal(patchRootTry.status, 200);
    assert.equal(patchRootTry.data.user.isRoot, false, 'HTTP PATCH must never grant isRoot');

    // 3. Sign in as teammate mate_one and test direct server calls
    const m1Login = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'mate_one', password: matePw },
    });
    assert.equal(m1Login.status, 200);
    assert.equal(m1Login.data.user.isRoot, false);
    const m1Cookie = m1Login.cookie;

    // Teammate CANNOT create a new Admin
    const mkAdminByMate = await reqJson('/api/users', {
      method: 'POST',
      cookie: m1Cookie,
      body: { username: 'rogue_admin', password: opPw, role: 'Admin' },
    });
    assert.equal(mkAdminByMate.status, 403);

    // Teammate CAN create Operator and Viewer
    const mkOp = await reqJson('/api/users', {
      method: 'POST',
      cookie: m1Cookie,
      body: { username: 'test_op', password: opPw, role: 'Operator' },
    });
    assert.equal(mkOp.status, 201);
    const opId = mkOp.data.user.id;

    const mkVw = await reqJson('/api/users', {
      method: 'POST',
      cookie: m1Cookie,
      body: { username: 'test_vw', password: vwPw, role: 'Viewer' },
    });
    assert.equal(mkVw.status, 201);
    const vwId = mkVw.data.user.id;

    // Teammate CANNOT promote Operator into Admin
    const promoteAttempt = await reqJson(`/api/users/${opId}`, {
      method: 'PATCH',
      cookie: m1Cookie,
      body: { role: 'Admin' },
    });
    assert.equal(promoteAttempt.status, 403);

    // Teammate CANNOT disable, demote, delete, or reset root_owner
    assert.equal((await reqJson(`/api/users/${rootId}`, { method: 'PATCH', cookie: m1Cookie, body: { disabled: true } })).status, 403);
    assert.equal((await reqJson(`/api/users/${rootId}`, { method: 'PATCH', cookie: m1Cookie, body: { role: 'Viewer' } })).status, 403);
    assert.equal((await reqJson(`/api/users/${rootId}`, { method: 'DELETE', cookie: m1Cookie })).status, 403);
    assert.equal((await reqJson(`/api/users/${rootId}/reset-password`, { method: 'POST', cookie: m1Cookie, body: { newPassword: newPw } })).status, 403);

    // Teammate CANNOT edit, disable, delete, or reset ANOTHER Admin (mate_two)
    assert.equal((await reqJson(`/api/users/${mates.mate_two}`, { method: 'PATCH', cookie: m1Cookie, body: { disabled: true } })).status, 403);
    assert.equal((await reqJson(`/api/users/${mates.mate_two}`, { method: 'PATCH', cookie: m1Cookie, body: { role: 'Operator' } })).status, 403);
    assert.equal((await reqJson(`/api/users/${mates.mate_two}`, { method: 'DELETE', cookie: m1Cookie })).status, 403);
    assert.equal((await reqJson(`/api/users/${mates.mate_two}/reset-password`, { method: 'POST', cookie: m1Cookie, body: { newPassword: newPw } })).status, 403);

    // Teammate CAN manage Operator & Viewer (role swap, disable, reset, delete)
    assert.equal((await reqJson(`/api/users/${vwId}`, { method: 'PATCH', cookie: m1Cookie, body: { role: 'Operator' } })).status, 200);
    assert.equal((await reqJson(`/api/users/${vwId}`, { method: 'PATCH', cookie: m1Cookie, body: { disabled: true } })).status, 200);
    assert.equal((await reqJson(`/api/users/${vwId}/reset-password`, { method: 'POST', cookie: m1Cookie, body: { newPassword: newPw } })).status, 200);
    assert.equal((await reqJson(`/api/users/${vwId}`, { method: 'DELETE', cookie: m1Cookie })).status, 200);

    // Everyone can change their own password (test teammate AND Operator)
    const m1Change = await reqJson('/api/auth/change-password', {
      method: 'POST',
      cookie: m1Cookie,
      body: { currentPassword: matePw, newPassword: newPw },
    });
    assert.equal(m1Change.status, 200);

    const opLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'test_op', password: opPw },
    });
    assert.equal(opLogin.status, 200);
    const opChange = await reqJson('/api/auth/change-password', {
      method: 'POST',
      cookie: opLogin.cookie,
      body: { currentPassword: opPw, newPassword: newPw },
    });
    assert.equal(opChange.status, 200);

    // root_owner still logs in with original password unchanged
    const rootStillOk = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'root_owner', password: rootPw },
    });
    assert.equal(rootStillOk.status, 200);

    // Root CAN reset/disable/demote/delete teammate Admin
    assert.equal((await reqJson(`/api/users/${mates.mate_three}/reset-password`, { method: 'POST', cookie: rootStillOk.cookie, body: { newPassword: newPw } })).status, 200);
    assert.equal((await reqJson(`/api/users/${mates.mate_three}`, { method: 'PATCH', cookie: rootStillOk.cookie, body: { role: 'Operator' } })).status, 200);
    assert.equal((await reqJson(`/api/users/${mates.mate_three}`, { method: 'DELETE', cookie: rootStillOk.cookie })).status, 200);

    // Verify audit log records rejected_action and NO plain passwords exist in data files
    const audit = await reqJson('/api/audit?limit=50', { cookie: rootStillOk.cookie });
    assert.equal(audit.status, 200);
    assert.ok(audit.data.entries.some((e) => e.reason === 'cannot_modify_root_account'));
    assert.ok(audit.data.entries.some((e) => e.reason === 'only_root_can_create_admin'));
    assert.ok(audit.data.entries.some((e) => e.reason === 'only_root_can_manage_other_admins'));
    assert.ok(audit.data.entries.some((e) => e.reason === 'only_root_can_promote_admin'));

    // Local CLI set-root transfers isRoot flag cleanly without altering passwordHash
    const beforeUsers = JSON.parse(fs.readFileSync(path.join(tempDir, 'users.json'), 'utf8')).users;
    const beforeMate2Hash = beforeUsers.find((u) => u.username === 'mate_two').passwordHash;
    const setRootRes = spawnSync(process.execPath, [path.join(ROOT, 'src', 'set-root.js'), 'mate_two'], {
      cwd: ROOT,
      env: { ...process.env, DATA_DIR: tempDir },
      encoding: 'utf8',
    });
    assert.equal(setRootRes.status, 0, setRootRes.stderr || setRootRes.stdout);
    const afterUsers = JSON.parse(fs.readFileSync(path.join(tempDir, 'users.json'), 'utf8')).users;
    assert.equal(afterUsers.find((u) => u.username === 'mate_two').isRoot, true);
    assert.equal(afterUsers.find((u) => u.username === 'mate_two').passwordHash, beforeMate2Hash, 'set-root must not touch passwordHash');
    assert.equal(afterUsers.find((u) => u.username === 'root_owner').isRoot, false);
    assert.equal(afterUsers.filter((u) => u.isRoot).length, 1, 'Exactly one root Admin allowed');

    const usersRaw = fs.readFileSync(path.join(tempDir, 'users.json'), 'utf8');
    const auditRaw = JSON.stringify(audit.data);
    for (const secret of [rootPw, matePw, opPw, vwPw, newPw]) {
      assert.equal(usersRaw.includes(secret), false, 'Plain password leaked into users.json');
      assert.equal(auditRaw.includes(secret), false, 'Plain password leaked into audit log');
    }
  } finally {
    server.kill();
    await wait(300);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
