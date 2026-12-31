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

test('map & navigation: auth/RBAC (Viewer 403, Op/Admin CRUD), strict validation, no rover motion, date-filtered Simulated history, and GPS modes', async () => {
  // Static safety check: mapService.js must NEVER import or touch rover movement/mode control.
  const mapSrc = fs.readFileSync(new URL('../src/mapService.js', import.meta.url), 'utf8');
  assert.doesNotMatch(mapSrc, /roverWs|control\.move|mode\.set|sendSafeStopToRover/);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix2-maptest-'));
  const admPw = crypto.randomBytes(12).toString('base64url');
  const opPw = crypto.randomBytes(12).toString('base64url');
  const viewPw = crypto.randomBytes(12).toString('base64url');
  const ROVER_PORT = '4309';
  const SERVER_PORT = '3309';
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
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    });
    assert.equal(r.status, 200);
    return getCookie(r);
  }

  try {
    assert.equal(
      spawnSync(process.execPath, ['src/setup-admin.js'], {
        env: { ...serverEnv, ADMIN_USERNAME: 'adm_map', ADMIN_PASSWORD: admPw },
        encoding: 'utf8',
      }).status,
      0
    );

    rover = spawn(process.execPath, ['../pretend-rover/src/index.js'], {
      env: { ...process.env, PORT: ROVER_PORT, MAX_SPEED_PCT: '80' },
      stdio: 'ignore',
    });
    server = spawn(process.execPath, ['src/index.js'], { env: serverEnv, stdio: 'ignore' });
    await waitForHealth(BASE, { requireRover: true });
    await wait(1200); // Allow at least one valid GPS sample to be persisted.

    // 1. Unauthenticated requests blocked (401).
    assert.equal((await fetch(`${BASE}/api/map/markers`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/map/history`)).status, 401);
    assert.equal(
      (await fetch(`${BASE}/api/map/markers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Nope', lat_deg: 28.6, lon_deg: 77.2 }),
      })).status,
      401
    );

    const admCookie = await login('adm_map', admPw);

    // Create Operator and Viewer accounts via Admin.
    assert.equal(
      (await fetch(`${BASE}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admCookie },
        body: JSON.stringify({ username: 'op_map', password: opPw, role: 'Operator' }),
      })).status,
      201
    );
    assert.equal(
      (await fetch(`${BASE}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admCookie },
        body: JSON.stringify({ username: 'view_map', password: viewPw, role: 'Viewer' }),
      })).status,
      201
    );

    const opCookie = await login('op_map', opPw);
    const viewCookie = await login('view_map', viewPw);

    // 2. GPS history recorded with canonical field names and labeled Simulated.
    const todayUtc = new Date().toISOString().slice(0, 10);
    const histAll = await (
      await fetch(`${BASE}/api/map/history?simulated=true`, { headers: { Cookie: viewCookie } })
    ).json();
    assert.equal(histAll.isSimulated, true);
    assert.equal(histAll.routeLabel, 'Simulated');
    assert.ok(histAll.points.length >= 1, 'Expected initial simulated GPS history point');
    const pt = histAll.points[0];
    for (const k of ['lat_deg', 'lon_deg', 'fix_type', 'heading_deg', 'satellites', 'speed_mps', 'alt_m', 'hdop', 'fix_age_ms']) {
      assert.ok(k in pt, `Missing canonical GPS field ${k} in history`);
    }
    assert.equal(pt.fix_type, '3d');
    assert.equal(pt.simulated, true);

    // Date filter: today returns points; distant past date returns empty.
    const histToday = await (
      await fetch(`${BASE}/api/map/history?simulated=true&dateFrom=${todayUtc}&dateTo=${todayUtc}`, {
        headers: { Cookie: viewCookie },
      })
    ).json();
    assert.ok(histToday.points.length >= 1);
    const histEmpty = await (
      await fetch(`${BASE}/api/map/history?simulated=true&dateFrom=2020-01-01&dateTo=2020-01-02`, {
        headers: { Cookie: viewCookie },
      })
    ).json();
    assert.equal(histEmpty.points.length, 0);

    // Real bucket stays strictly empty (never mixes simulated data into Recorded route).
    const histReal = await (
      await fetch(`${BASE}/api/map/history?simulated=false`, { headers: { Cookie: viewCookie } })
    ).json();
    assert.equal(histReal.isSimulated, false);
    assert.equal(histReal.routeLabel, 'Recorded');
    assert.equal(histReal.points.length, 0);

    // 3. Operator adds marker & waypoint; Admin adds marker; validation rejects bad inputs.
    assert.equal(
      (await fetch(`${BASE}/api/map/markers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: opCookie },
        body: JSON.stringify({ label: 'BadLat', lat_deg: 91, lon_deg: 77 }),
      })).status,
      400
    );
    assert.equal(
      (await fetch(`${BASE}/api/map/markers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: opCookie },
        body: JSON.stringify({ label: 'SecretTest', lat_deg: 28.6, lon_deg: 77.2, password: 'x' }),
      })).status,
      400
    );
    assert.equal(
      (await fetch(`${BASE}/api/map/markers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: opCookie },
        body: JSON.stringify({ label: 'BadKind', kind: 'autonomous', lat_deg: 28.6, lon_deg: 77.2 }),
      })).status,
      400
    );

    const wpRes = await fetch(`${BASE}/api/map/markers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: opCookie },
      body: JSON.stringify({ label: 'Gate Waypoint', kind: 'waypoint', lat_deg: 28.6142, lon_deg: 77.2093 }),
    });
    assert.equal(wpRes.status, 201);
    const wp = (await wpRes.json()).marker;
    assert.equal(wp.kind, 'waypoint');
    assert.equal(wp.simulated, true);

    const mkRes = await fetch(`${BASE}/api/map/markers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ label: 'Base Marker', kind: 'marker', lat_deg: 28.6139, lon_deg: 77.209 }),
    });
    assert.equal(mkRes.status, 201);
    const mk = (await mkRes.json()).marker;
    assert.equal(mk.kind, 'marker');

    // 4. Viewer can read markers, CANNOT add or delete (403).
    const viewList = await fetch(`${BASE}/api/map/markers`, { headers: { Cookie: viewCookie } });
    assert.equal(viewList.status, 200);
    assert.equal((await viewList.json()).markers.length, 2);

    assert.equal(
      (await fetch(`${BASE}/api/map/markers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: viewCookie },
        body: JSON.stringify({ label: 'ViewerHack', lat_deg: 28.6, lon_deg: 77.2 }),
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${BASE}/api/map/markers/${wp.id}`, {
        method: 'DELETE',
        headers: { Cookie: viewCookie },
      })).status,
      403
    );

    // Operator can delete waypoint; Admin can delete marker.
    assert.equal(
      (await fetch(`${BASE}/api/map/markers/${wp.id}`, {
        method: 'DELETE',
        headers: { Cookie: opCookie },
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${BASE}/api/map/markers/${mk.id}`, {
        method: 'DELETE',
        headers: { Cookie: admCookie },
      })).status,
      200
    );

    // 5. Markers & waypoints must NEVER have moved the rover.
    const simAfterMarkers = await (await fetch(`http://127.0.0.1:${ROVER_PORT}/sim/status`)).json();
    assert.equal(simAfterMarkers.mode, 'standby');
    assert.equal(simAfterMarkers.leftDutyPct, 0);
    assert.equal(simAfterMarkers.rightDutyPct, 0);
    assert.equal(simAfterMarkers.direction, 'none');

    // 6. Test gpsMode: no_fix & unavailable do NOT add fake 0,0 history points; route adds moving points.
    const beforeFaultCount = histToday.points.length;
    await fetch(`${BASE}/api/sim/faults`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ gpsMode: 'no_fix' }),
    });
    await wait(1200);
    const afterNoFix = await (
      await fetch(`${BASE}/api/map/history?simulated=true`, { headers: { Cookie: admCookie } })
    ).json();
    assert.equal(afterNoFix.points.length, beforeFaultCount, 'no_fix must not append history rows');

    await fetch(`${BASE}/api/sim/faults`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ gpsMode: 'unavailable' }),
    });
    await wait(1200);
    const afterUnavail = await (
      await fetch(`${BASE}/api/map/history?simulated=true`, { headers: { Cookie: admCookie } })
    ).json();
    assert.equal(afterUnavail.points.length, beforeFaultCount, 'unavailable GPS must not append history rows');

    // Non-Admin cannot toggle simulator GPS mode (403).
    assert.equal(
      (await fetch(`${BASE}/api/sim/faults`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: opCookie },
        body: JSON.stringify({ gpsMode: 'route' }),
      })).status,
      403
    );

    // Simulated route appends distinct moving coordinates.
    await fetch(`${BASE}/api/sim/faults`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admCookie },
      body: JSON.stringify({ gpsMode: 'route' }),
    });
    await wait(2400);
    const afterRoute = await (
      await fetch(`${BASE}/api/map/history?simulated=true`, { headers: { Cookie: admCookie } })
    ).json();
    assert.ok(afterRoute.points.length > beforeFaultCount, 'route mode should append moving simulated coordinates');
    assert.equal(afterRoute.routeLabel, 'Simulated');
    for (const p of afterRoute.points) {
      assert.ok(!(p.lat_deg === 0 && p.lon_deg === 0), 'must never persist 0,0');
    }
  } finally {
    server?.kill();
    rover?.kill();
    await wait(250);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
