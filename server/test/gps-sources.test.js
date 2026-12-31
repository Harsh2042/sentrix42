import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import {
  createGpsSourceService,
  isBlockedIpAddress,
  maskSecret,
  validateExternalGpsPayload,
  validateExternalGpsUrl,
} from '../src/gpsSources.js';
import { waitForHealth } from './helpers.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const getCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

test('gpsSources: SSRF URL & IP checks, redirect block, payload validation, and masked token isolation', async () => {
  const src = fs.readFileSync(new URL('../src/gpsSources.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /roverWs|control\.move|mode\.set|sendSafeStopToRover/);

  // Blocked schemes, credentials, local hostnames, loopback, private & metadata IPs.
  for (const bad of [
    'file:///etc/passwd',
    'ftp://example.com/gps',
    'javascript:alert(1)',
    'http://user:pass@example.com/gps',
    'http://127.0.0.1:3001/health',
    'http://localhost:3001/gps',
    'http://sub.localhost/gps',
    'http://[::1]:3001/gps',
    'http://0.0.0.0:3001/gps',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://10.0.0.5/gps',
    'http://172.16.0.9/gps',
    'http://192.168.1.10/gps',
    'http://[::ffff:127.0.0.1]/gps',
    'http://2130706433/gps', // decimal 127.0.0.1
    'http://0x7f000001/gps', // hex 127.0.0.1
  ]) {
    assert.equal(validateExternalGpsUrl(bad).ok, false, `Expected blocked URL: ${bad}`);
  }
  assert.equal(validateExternalGpsUrl('https://gps.example.com/v1/fix').ok, true);
  assert.equal(validateExternalGpsUrl('http://gps.example.com/v1/fix').ok, true);

  assert.equal(isBlockedIpAddress('127.0.0.1', new Set()), true);
  assert.equal(isBlockedIpAddress('::ffff:169.254.169.254', new Set()), true);
  assert.equal(isBlockedIpAddress('203.0.113.10', new Set(['203.0.113.10'])), true); // server self IP
  assert.equal(isBlockedIpAddress('93.184.216.34', new Set()), false);

  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('abc'), '••••');
  assert.equal(maskSecret('supersecret-9876'), '••••9876');

  // Strict External GPS JSON validation.
  assert.equal(validateExternalGpsPayload([]).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: 'bad' }).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: '3d', lat_deg: 95, lon_deg: 77 }).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: '3d', lat_deg: null, lon_deg: 77 }).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: 'none', lat_deg: 0, lon_deg: 0 }).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: '3d', lat_deg: 28.6, lon_deg: 77.2, password: 'x' }).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: '3d', lat_deg: 28.6, lon_deg: 77.2, satellites: 1.5 }).ok, false);
  assert.equal(validateExternalGpsPayload({ fix_type: 'none', lat_deg: null, lon_deg: null }).ok, true);
  const valid = validateExternalGpsPayload({
    fix_type: '3d',
    lat_deg: 28.614,
    lon_deg: 77.2091,
    alt_m: 215.5,
    speed_mps: 0.5,
    heading_deg: 90,
    hdop: 1.1,
    satellites: 9,
    fix_age_ms: 200,
    simulated: true,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.simulated, true);

  // Test DNS-rebinding block, redirect block, and Bearer token + redaction using injected mocks.
  let fetchCalled = false;
  const dnsBlockSvc = createGpsSourceService({
    _lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
    _fetchFn: async () => { fetchCalled = true; return new Response('{}', { status: 200 }); },
  });
  const dnsRes = await dnsBlockSvc.testSource({ body: { type: 'external_api', apiUrl: 'https://rebind.example.com/gps' } });
  assert.equal(dnsRes.ok, false);
  assert.equal(fetchCalled, false, 'Must never fetch when DNS resolves to loopback');
  assert.match(dnsRes.result.message, /blocked/i);

  const secretTok = 'ext-tok-SECRET-9999';
  let seenAuth = '';
  let seenRedirect = '';
  const redirectSvc = createGpsSourceService({
    _lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    _fetchFn: async (_url, opts) => {
      seenAuth = opts.headers.Authorization;
      seenRedirect = opts.redirect;
      return new Response('', { status: 302, headers: { Location: 'http://127.0.0.1:3001/health' } });
    },
  });
  const redirRes = await redirectSvc.testSource({
    body: { type: 'external_api', apiUrl: 'https://gps.example.com/gps', apiToken: secretTok },
  });
  assert.equal(redirRes.ok, false);
  assert.equal(seenRedirect, 'manual');
  assert.equal(seenAuth, `Bearer ${secretTok}`);
  assert.match(redirRes.result.message, /Redirects are blocked/i);

  const errSvc = createGpsSourceService({
    _lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    _fetchFn: async () => { throw new Error(`Connection refused with ${secretTok}`); },
  });
  const errRes = await errSvc.testSource({
    body: { type: 'external_api', apiUrl: 'https://gps.example.com/gps', apiToken: secretTok },
  });
  assert.equal(errRes.ok, false);
  assert.ok(!errRes.result.message.includes(secretTok), 'Token must be redacted from error messages');

  const okSvc = createGpsSourceService({
    _lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    _fetchFn: async () => new Response(JSON.stringify({
      fix_type: '3d',
      lat_deg: 28.615,
      lon_deg: 77.21,
      satellites: 10,
      simulated: true,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
  const okRes = await okSvc.testSource({
    body: { type: 'external_api', apiUrl: 'https://gps.example.com/gps', apiToken: secretTok },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.result.simulated, true);
  assert.equal(okRes.result.gps.lat_deg, 28.615);
  assert.equal(okRes.result.gps.satellites, 10);
});

test('gpsSources HTTP RBAC: Admin-only CRUD, masked token & key, single enabled source, Operator/Viewer 403, zero rover motion', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-gpssrc-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');
  const extTok = 'gps-secret-token-7410';
  const mapsKey = 'FAKE_TEST_MAPS_KEY_5678';
  const ROVER_PORT = '4319';
  const SERVER_PORT = '3319';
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
      env: { ...serverEnv, ADMIN_USERNAME: 'adm_gps', ADMIN_PASSWORD: admPw },
      encoding: 'utf8',
    }).status, 0);

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });

    // Unauthenticated blocked (401).
    assert.equal((await fetch(`${BASE}/api/gps/sources`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/map/gps`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/map/config`)).status, 401);

    const admCookie = await login('adm_gps', admPw);
    await fetch(`${BASE}/api/users`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ username: 'op_gps', password: opPw, role: 'Operator' }),
    });
    await fetch(`${BASE}/api/users`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ username: 'vw_gps', password: viewPw, role: 'Viewer' }),
    });
    const opCookie = await login('op_gps', opPw);
    const vwCookie = await login('vw_gps', viewPw);

    // Operator & Viewer strictly blocked (403) from reading or changing GPS sources / Google Maps key settings.
    for (const c of [opCookie, vwCookie]) {
      assert.equal((await fetch(`${BASE}/api/gps/sources`, { headers: { Cookie: c } })).status, 403);
      assert.equal((await fetch(`${BASE}/api/gps/sources`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c },
        body: JSON.stringify({ name: 'Hack', type: 'external_api', apiUrl: 'https://example.com/gps' }),
      })).status, 403);
      assert.equal((await fetch(`${BASE}/api/gps/google-maps-key`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: c },
        body: JSON.stringify({ googleMapsApiKey: 'hack' }),
      })).status, 403);
    }

    // Admin adds External API source with secret token (SSRF loopback rejected first!).
    assert.equal((await fetch(`${BASE}/api/gps/sources`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ name: 'Self', type: 'external_api', apiUrl: `http://127.0.0.1:${SERVER_PORT}/health` }),
    })).status, 400);

    const addRes = await fetch(`${BASE}/api/gps/sources`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({
        name: 'Cloud GNSS',
        type: 'external_api',
        apiUrl: 'https://gps.example.com/api/fix',
        apiToken: extTok,
        updateIntervalMs: 3000,
        enabled: true,
      }),
    });
    assert.equal(addRes.status, 201);
    const addText = await addRes.text();
    assert.ok(!addText.includes(extTok), 'Raw API token must never be returned');
    const added = JSON.parse(addText);
    const extSrc = added.sources.find((s) => s.id === added.id);
    assert.equal(extSrc.apiTokenMasked, '••••7410');
    assert.equal(extSrc.enabled, true);
    // Only ONE source may be enabled at a time!
    assert.equal(added.sources.filter((s) => s.enabled).length, 1);

    // Edit with blank token preserves existing token.
    const editRes = await fetch(`${BASE}/api/gps/sources/${added.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ name: 'Cloud GNSS v2', apiToken: '' }),
    });
    assert.equal(editRes.status, 200);
    const edited = (await editRes.json()).sources.find((s) => s.id === added.id);
    assert.equal(edited.name, 'Cloud GNSS v2');
    assert.equal(edited.apiTokenMasked, '••••7410');

    // Viewer /api/map/gps shows active source name/type ONLY (zero apiUrl / apiToken!).
    const mapGpsText = await (await fetch(`${BASE}/api/map/gps`, { headers: { Cookie: vwCookie } })).text();
    assert.ok(!mapGpsText.includes('gps.example.com'), '/api/map/gps must not expose apiUrl');
    assert.ok(!mapGpsText.includes(extTok), '/api/map/gps must not expose apiToken');
    assert.ok(!mapGpsText.includes('7410'), '/api/map/gps must not expose masked token');

    // Admin saves Google Maps API key (masked in /api/gps/sources, never in audit.jsonl!).
    const keyRes = await fetch(`${BASE}/api/gps/google-maps-key`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ googleMapsApiKey: mapsKey }),
    });
    assert.equal(keyRes.status, 200);
    const keyData = await keyRes.json();
    assert.equal(keyData.googleMapsKeyConfigured, true);
    assert.equal(keyData.googleMapsKeyMasked, '••••5678');

    const mapCfg = await (await fetch(`${BASE}/api/map/config`, { headers: { Cookie: opCookie } })).json();
    assert.equal(mapCfg.hasGoogleMapsKey, true);
    assert.equal(mapCfg.googleMapsApiKey, mapsKey);

    const auditRaw = fs.readFileSync(path.join(tempDir, 'audit.jsonl'), 'utf8');
    assert.ok(!auditRaw.includes(extTok), 'External API token leaked into audit.jsonl');
    assert.ok(!auditRaw.includes(mapsKey), 'Google Maps key leaked into audit.jsonl');

    // Re-enable Rover ESP32 and delete External API source.
    assert.equal((await fetch(`${BASE}/api/gps/sources/gps-rover-esp32/enable`, {
      method: 'POST', headers: { Cookie: admCookie },
    })).status, 200);
    assert.equal((await fetch(`${BASE}/api/gps/sources/${added.id}`, {
      method: 'DELETE', headers: { Cookie: admCookie },
    })).status, 200);

    // Rover must remain in standby with zero motor output.
    const sim = await (await fetch(`http://127.0.0.1:${ROVER_PORT}/sim/status`)).json();
    assert.equal(sim.mode, 'standby');
    assert.equal(sim.leftDutyPct, 0);
    assert.equal(sim.rightDutyPct, 0);
  } finally {
    server?.kill();
    rover?.kill();
    await wait(250);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
