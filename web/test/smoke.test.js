import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

test('web index.html loads no external fonts or CDNs (works offline)', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /https?:\/\//i);
});

test('wsManager enforces 2000ms stale threshold and exports singleton', () => {
  const src = fs.readFileSync(new URL('../src/lib/wsManager.js', import.meta.url), 'utf8');
  assert.match(src, /export const STALE_AFTER_MS = 2000;/);
  assert.match(src, /export const wsManager = new RoverWsManager\(\);/);
  // Must not replay old control.move messages inside open handler.
  const openBlock = src.match(/ws\.addEventListener\('open'[\s\S]*?\}\);/);
  assert.ok(openBlock, 'open handler missing');
  assert.doesNotMatch(openBlock[0], /control\.move/);
});

test('OperatingModesPage displays legacy "idle" mode-history records as Standby', async () => {
  const { formatModeName } = await import('../src/lib/modeLabel.js');
  assert.equal(formatModeName('idle'), 'Standby');
  assert.equal(formatModeName('standby'), 'Standby');
  assert.equal(formatModeName('manual'), 'Manual');
  assert.equal(formatModeName('monitoring'), 'Monitoring');
  assert.equal(formatModeName('assisted'), 'Assisted');
  assert.equal(formatModeName('diagnostic'), 'Diagnostic');
  assert.equal(formatModeName('emergency'), 'Emergency');
  assert.equal(formatModeName('autonomous'), 'Autonomous (Future)');
  assert.equal(formatModeName(null), 'Unknown');
});

test('telemetryRates enforces 3 missed updates with 2000ms minimum floor and exact configured rates', async () => {
  const {
    TELEMETRY_INTERVAL_MS,
    STREAM_STALE_AFTER_MS,
    computeStaleAfterMs,
    getStaleThresholdMs,
    isSampleStale,
  } = await import('../src/lib/telemetryRates.js');

  assert.equal(TELEMETRY_INTERVAL_MS.motors, 200);
  assert.equal(TELEMETRY_INTERVAL_MS.encoders, 200);
  assert.equal(TELEMETRY_INTERVAL_MS.ultrasonic, 100);
  assert.equal(TELEMETRY_INTERVAL_MS.ir, 1000);
  assert.equal(TELEMETRY_INTERVAL_MS.battery, 1000);
  assert.equal(TELEMETRY_INTERVAL_MS.system, 1000);
  assert.equal(TELEMETRY_INTERVAL_MS.network, 1000);
  assert.equal(TELEMETRY_INTERVAL_MS.gps, 1000);
  assert.equal(TELEMETRY_INTERVAL_MS.temperature, 2000);

  // 3 missed updates, never sooner than 2000 ms
  assert.equal(computeStaleAfterMs(100), 2000);
  assert.equal(computeStaleAfterMs(200), 2000);
  assert.equal(computeStaleAfterMs(1000), 3000);
  assert.equal(computeStaleAfterMs(2000), 6000);

  assert.equal(STREAM_STALE_AFTER_MS.ultrasonic, 2000);
  assert.equal(STREAM_STALE_AFTER_MS.motors, 2000);
  assert.equal(STREAM_STALE_AFTER_MS.encoders, 2000);
  assert.equal(STREAM_STALE_AFTER_MS.ir, 3000);
  assert.equal(STREAM_STALE_AFTER_MS.battery, 3000);
  assert.equal(STREAM_STALE_AFTER_MS.system, 3000);
  assert.equal(STREAM_STALE_AFTER_MS.network, 3000);
  assert.equal(STREAM_STALE_AFTER_MS.gps, 3000);
  assert.equal(STREAM_STALE_AFTER_MS.temperature, 6000);
  assert.equal(getStaleThresholdMs('alerts'), null);

  assert.equal(isSampleStale('motors', 1999), false);
  assert.equal(isSampleStale('motors', 2001), true);
  assert.equal(isSampleStale('battery', 2999), false);
  assert.equal(isSampleStale('battery', 3001), true);
  assert.equal(isSampleStale('temperature', 5999), false);
  assert.equal(isSampleStale('temperature', 6001), true);
  assert.equal(isSampleStale('alerts', 999999), false);
});

test('100ms drive command and 300ms stop limit remain unchanged, and data cards display Last updated', () => {
  const rc = fs.readFileSync(new URL('../src/pages/RobotControlPage.jsx', import.meta.url), 'utf8');
  assert.match(rc, /const MOVE_RENEW_INTERVAL_MS = 100;/);
  assert.match(rc, /const MOVE_LEASE_MS = 300;/);

  for (const rel of [
    '../src/components/MiniChart.jsx',
    '../src/pages/OverviewPage.jsx',
    '../src/pages/SensorMonitoringPage.jsx',
    '../src/pages/BatteryPowerPage.jsx',
    '../src/pages/MotorManagementPage.jsx',
    '../src/pages/SystemHealthPage.jsx',
    '../src/pages/NetworkPage.jsx',
    '../src/pages/RobotControlPage.jsx',
    '../src/pages/LiveSurveillancePage.jsx',
  ]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /Last updated/i, `${rel} missing Last updated label`);
  }
});
