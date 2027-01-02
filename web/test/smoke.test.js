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

test('missing updated_at_ms never makes a dead sensor look fresh, and ESP32 uptime works without internet clock', async () => {
  const { resolveSensorSubTimestamps, isEpochTimestamp } = await import('../src/lib/telemetryRates.js');

  const emptyAt = { ultrasonic: null, ir: null, gps: null, temperature: null };
  const emptyTs = { ultrasonic: null, ir: null, gps: null, temperature: null };
  const emptyMiss = { ultrasonic: false, ir: false, gps: false, temperature: false };

  // 1. Completely missing updated_at_ms on fast 100 ms packets -> receivedAt MUST stay null (never fresh!)
  const r1 = resolveSensorSubTimestamps({
    subTimes: undefined,
    prevSubAt: emptyAt,
    prevSubMsgTs: emptyTs,
    prevSubMissing: emptyMiss,
    receivedAt: 10000,
  });
  const r2 = resolveSensorSubTimestamps({
    subTimes: undefined,
    prevSubAt: r1.nextSubAt,
    prevSubMsgTs: r1.nextSubMsgTs,
    prevSubMissing: r1.nextSubMissing,
    receivedAt: 25000,
  });
  assert.deepEqual(r2.nextSubAt, emptyAt);
  assert.deepEqual(r2.refreshedKeys, []);
  assert.equal(r2.nextSubMissing.temperature, true);
  assert.equal(r2.nextSubMissing.gps, true);
  assert.equal(r2.nextSubMissing.ir, true);

  // 2. Partial updated_at_ms: ultrasonic ticks, temperature missing -> temp never looks fresh
  const r3 = resolveSensorSubTimestamps({
    subTimes: { ultrasonic: 500, ir: 500, gps: 500 },
    prevSubAt: emptyAt,
    prevSubMsgTs: emptyTs,
    prevSubMissing: emptyMiss,
    receivedAt: 10500,
  });
  assert.equal(r3.nextSubAt.ultrasonic, 10500);
  assert.equal(r3.nextSubAt.temperature, null);
  assert.equal(r3.nextSubMissing.temperature, true);

  // 3. ESP32 monotonic uptime ms (starts at 0, no internet clock, then reboot back to 0)
  assert.equal(isEpochTimestamp(0), false);
  assert.equal(isEpochTimestamp(12000), false);
  assert.equal(isEpochTimestamp(1798283552000), true);

  const u1 = resolveSensorSubTimestamps({
    subTimes: { ultrasonic: 0, ir: 0, gps: 0, temperature: 0 },
    prevSubAt: emptyAt,
    prevSubMsgTs: emptyTs,
    prevSubMissing: emptyMiss,
    receivedAt: 50000,
  });
  assert.equal(u1.nextSubAt.ultrasonic, 50000);
  assert.equal(u1.nextSubAt.temperature, 50000);
  assert.equal(u1.nextSubMsgTs.temperature, 0);
  assert.deepEqual(u1.refreshedKeys, ['ultrasonic', 'ir', 'gps', 'temperature']);

  // Next ultrasonic packet at uptime 100 ms: ONLY ultrasonic advances; temp stays frozen at 50000
  const u2 = resolveSensorSubTimestamps({
    subTimes: { ultrasonic: 100, ir: 0, gps: 0, temperature: 0 },
    prevSubAt: u1.nextSubAt,
    prevSubMsgTs: u1.nextSubMsgTs,
    prevSubMissing: u1.nextSubMissing,
    receivedAt: 50100,
  });
  assert.equal(u2.nextSubAt.ultrasonic, 50100);
  assert.equal(u2.nextSubAt.temperature, 50000);
  assert.deepEqual(u2.refreshedKeys, ['ultrasonic']);

  // Timestamp disappears mid-stream -> stays frozen at last valid receipt (ages naturally to Stale)
  const u3 = resolveSensorSubTimestamps({
    subTimes: { ultrasonic: 200, ir: 0, gps: 0 },
    prevSubAt: u2.nextSubAt,
    prevSubMsgTs: u2.nextSubMsgTs,
    prevSubMissing: u2.nextSubMissing,
    receivedAt: 58000,
  });
  assert.equal(u3.nextSubAt.temperature, 50000);
  assert.equal(u3.nextSubMissing.temperature, true);

  // ESP32 reboots and uptime resets to 0 -> recognized as new sample (0 !== 100)
  const u4 = resolveSensorSubTimestamps({
    subTimes: { ultrasonic: 0, ir: 0, gps: 0, temperature: 0 },
    prevSubAt: { ultrasonic: 58000, ir: 58000, gps: 58000, temperature: 58000 },
    prevSubMsgTs: { ultrasonic: 48000, ir: 48000, gps: 48000, temperature: 48000 },
    prevSubMissing: emptyMiss,
    receivedAt: 59000,
  });
  assert.equal(u4.nextSubAt.ultrasonic, 59000);
  assert.equal(u4.nextSubAt.temperature, 59000);

  // RoverConnectionContext must never fall back to entry.receivedAt for missing sub-sensor timestamp
  const ctxSrc = fs.readFileSync(new URL('../src/context/RoverConnectionContext.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(ctxSrc, /sensorSubUpdatedAt\?\.\[subKey\]\s*\?\?\s*entry\?\.receivedAt/);
});

test('Vercel Demo Mode is strictly opt-in (off by default)', async () => {
  const { IS_DEMO_MODE } = await import('../src/lib/demoRuntime.js');
  assert.equal(IS_DEMO_MODE, false);
});

test('modals, sidebar, and keyboard listeners do not reset on 250ms parent re-renders', () => {
  const cp = fs.readFileSync(new URL('../src/components/ChangePasswordModal.jsx', import.meta.url), 'utf8');
  const rst = fs.readFileSync(new URL('../src/components/ResetEmergencyModal.jsx', import.meta.url), 'utf8');
  const sb = fs.readFileSync(new URL('../src/components/Sidebar.jsx', import.meta.url), 'utf8');
  const rc = fs.readFileSync(new URL('../src/pages/RobotControlPage.jsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

  // Form-reset effects must depend only on [open], never on inline callback props.
  assert.doesNotMatch(cp, /\}, \[open, onClose\]\);/);
  assert.doesNotMatch(rst, /\}, \[open, onClose\]\);/);
  assert.doesNotMatch(sb, /\}, \[mobileOpen, onCloseMobile\]\);/);

  // Keyboard listener on RobotControlPage must not tear down every 250ms when conn ticks.
  assert.doesNotMatch(rc, /\}, \[conn, driveDisabled, startHold, stopDisabled, stopHold\]\);/);

  // App.jsx must pass memoized callbacks, not inline arrows, to modals and Sidebar.
  assert.doesNotMatch(app, /onClose=\{\(\) =>/);
  assert.doesNotMatch(app, /onCloseMobile=\{\(\) =>/);
});

test('fault controls call Admin-only server /api/sim/* endpoints, never pretend-rover directly', () => {
  const pages = [
    'OverviewPage.jsx',
    'AlertsPage.jsx',
    'BatteryPowerPage.jsx',
    'MotorManagementPage.jsx',
    'NetworkPage.jsx',
    'SensorMonitoringPage.jsx',
    'RobotControlPage.jsx',
    'SystemHealthPage.jsx',
  ];
  for (const name of pages) {
    const src = fs.readFileSync(new URL(`../src/pages/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /SIM_CONTROL_URL/, `${name} must not call SIM_CONTROL_URL directly`);
    assert.match(src, /\/api\/sim\//, `${name} must route fault controls through /api/sim/*`);
    assert.match(src, /isAdmin/, `${name} must hide fault controls from non-Admin roles`);
  }
});

test('Demo Mode log filtering, CSV formula escaping, and Blob download work cleanly', async () => {
  const demo = await import('../src/lib/demoRuntime.js');
  assert.equal(typeof demo.filterDemoLogs, 'function');
  assert.equal(typeof demo.formatDemoLogsCsv, 'function');

  const rows = [
    { id: 1, timestampUtc: '2026-12-27T10:00:00.000Z', epochMs: Date.parse('2026-12-27T10:00:00.000Z'), category: 'emergency', part: 'motors', source: 'Admin', level: 'critical', description: '=SUM(1,2) stop', sessionId: 's1' },
    { id: 2, timestampUtc: '2026-12-26T10:00:00.000Z', epochMs: Date.parse('2026-12-26T10:00:00.000Z'), category: 'lifecycle', part: 'server', source: 'server', level: 'info', description: 'Started', sessionId: 's1' },
  ];
  assert.equal(demo.filterDemoLogs(rows, new URLSearchParams('category=emergency')).length, 1);
  assert.equal(demo.filterDemoLogs(rows, new URLSearchParams('level=critical')).length, 1);
  assert.equal(demo.filterDemoLogs(rows, new URLSearchParams('part=server')).length, 1);
  assert.equal(demo.filterDemoLogs(rows, new URLSearchParams('q=started')).length, 1);
  assert.equal(demo.filterDemoLogs(rows, new URLSearchParams('dateFrom=2026-12-27')).length, 1);
  assert.equal(demo.filterDemoLogs(rows, new URLSearchParams('dateTo=2026-12-26')).length, 1);

  const csv = demo.formatDemoLogsCsv(rows);
  assert.match(csv, /"'=SUM\(1,2\) stop"/, 'CSV must neutralize formula-injection cells');

  const logsPage = fs.readFileSync(new URL('../src/pages/LogsHistoryPage.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(logsPage, /href=\{exportUrl\}/, 'Export CSV must use fetch+Blob so Demo Mode works on Vercel');
  assert.match(logsPage, /handleExportCsv/);
});

test('Demo Mode alerts include raisedAt, acknowledgedBy, and resolvedBy fields', () => {
  const src = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  assert.match(src, /raisedAt:\s*now/);
  assert.match(src, /al\.acknowledgedBy\s*=\s*currentUser\.username/);
  assert.match(src, /al\.resolvedBy\s*=\s*currentUser\.username/);
  assert.doesNotMatch(src, /existing\.time/);
});

test('Demo Mode supports root/teammate RBAC on /api/users and allows self Change Password', () => {
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  const sec = fs.readFileSync(new URL('../src/pages/SecurityPage.jsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

  assert.match(demo, /p === '\/api\/users' && method === 'POST'/);
  assert.match(demo, /Only the root Admin account can create an Admin account/);
  assert.match(demo, /The root Admin account cannot be modified/);
  assert.match(demo, /Only the root Admin account can manage another Admin account/);
  assert.match(demo, /Only the root Admin account can change an account into Admin/);
  assert.match(demo, /p === '\/api\/auth\/change-password' && method === 'POST'/);
  assert.match(demo, /status.*201|jsonRes\(\{ user: created \}, 201\)/);
  assert.match(app, /disableChangePassword=\{false\}/);
  assert.match(sec, /canManageUser/);
  assert.match(sec, /ResetUserPasswordModal/);
  assert.match(sec, /ConfirmDeleteUserModal/);
});

test('Live Surveillance disables Snapshot when stream stopped in Demo Mode and demoRuntime handles /api/camera/snapshot', () => {
  const camPage = fs.readFileSync(new URL('../src/pages/LiveSurveillancePage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  assert.match(camPage, /IS_DEMO_MODE && !streamActive/);
  assert.match(demo, /p === '\/api\/camera\/snapshot'/);
  assert.match(demo, /409/);
});

test('Demo Mode validates settings, guards restart, raises camera/AI alerts, and drops WS on lostConnection', async () => {
  const demo = await import('../src/lib/demoRuntime.js');
  assert.equal(typeof demo.validateDemoBatteryLimits, 'function');
  assert.equal(typeof demo.validateDemoMotorSettings, 'function');
  assert.equal(typeof demo.validateDemoLogRetention, 'function');

  assert.equal(demo.validateDemoBatteryLimits({ lowVoltageV: 9, criticalVoltageV: 12 }).ok, false);
  assert.equal(demo.validateDemoBatteryLimits({ lowVoltageV: 11.1, criticalVoltageV: 10.5 }).ok, true);
  assert.equal(demo.validateDemoMotorSettings({ maxSpeedLimitPct: 150, calibrationFactor: 1 }).ok, false);
  assert.equal(demo.validateDemoMotorSettings({ maxSpeedLimitPct: 60, calibrationFactor: -1 }).ok, false);
  assert.equal(demo.validateDemoMotorSettings({ maxSpeedLimitPct: 60, calibrationFactor: 1 }).ok, true);
  assert.equal(demo.validateDemoLogRetention({ retentionDays: -5 }).ok, false);
  assert.equal(demo.validateDemoLogRetention({ retentionDays: 30 }).ok, true);

  const src = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  assert.match(src, /CAMERA_OFFLINE/);
  assert.match(src, /AI_FAULT/);
  assert.match(src, /lostConnection.*_emit\('close'|_dropForLinkLoss/);
  assert.match(src, /Cannot restart while rover is moving/);
  assert.match(src, /Safe restart must NOT clear Emergency Stop/);
  assert.match(src, /already controlled by another tab|NOT_CONTROLLER/);
});

test('AiIntelligencePage is wired in App.jsx, uses neutral wording, shows Not measured, and avoids 250ms modal resets', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const aiPage = fs.readFileSync(new URL('../src/pages/AiIntelligencePage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');

  assert.match(app, /AiIntelligencePage/);
  assert.match(app, /activePage\.id === 'ai-intelligence'/);

  // Neutral observation wording only; never "intruder" or "threat".
  assert.match(aiPage, /detected/i);
  assert.doesNotMatch(aiPage, /\b(intruder|threat)\b/i);
  assert.doesNotMatch(demo, /\b(intruder|threat)\b/i);

  // Accuracy must explicitly read "Not measured", and data cards show "Last updated".
  assert.match(aiPage, /Not measured/);
  assert.match(aiPage, /Last updated/i);
  assert.match(aiPage, /EXAMPLE ONLY - no AI is running/);

  // Exact frame sync guard and stable SnapshotModal effect.
  assert.match(aiPage, /loadedFrame\?\.frameId === currentFrameId/);
  assert.doesNotMatch(aiPage, /\}, \[event, onClose\]\);/);
  assert.match(demo, /p === '\/api\/ai\/status'/);
  assert.match(demo, /p === '\/api\/ai\/events'/);
  assert.match(demo, /p === '\/api\/settings\/ai'/);
});

test('MissionSessionsPage is wired in App.jsx, works in demo with Simulated data, and avoids modal reset bugs', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const mp = fs.readFileSync(new URL('../src/pages/MissionSessionsPage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');

  assert.match(app, /MissionSessionsPage/);
  assert.match(app, /activePage\.id === 'mission-sessions'/);
  assert.match(demo, /buildSeededDemoMissions/);
  assert.match(demo, /p === '\/api\/missions' && method === 'GET'/);
  assert.match(mp, /Simulated/);
  assert.match(mp, /Last updated/i);
  assert.match(mp, /Unavailable/);
  assert.doesNotMatch(mp, /\}, \[open, onCancel\]\);/);
  assert.doesNotMatch(mp, /\b(intruder|threat)\b/i);
});

test('AnalyticsReportsPage is wired in App.jsx, separates simulated/real, restricts Viewer export, prints PDF, and works in Demo', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const ap = fs.readFileSync(new URL('../src/pages/AnalyticsReportsPage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

  assert.match(app, /AnalyticsReportsPage/);
  assert.match(app, /activePage\.id === 'analytics-reports'/);
  assert.match(demo, /buildSeededAnalyticsSamples/);
  assert.match(demo, /\/api\/analytics/);
  assert.match(ap, /window\.print\(\)/);
  assert.match(css, /@media print/);
  assert.match(ap, /canExport &&/);
  assert.match(ap, /Simulated Data Only/);
  assert.match(ap, /Real Hardware Data Only/);
  assert.match(ap, /Unavailable/);
  assert.match(ap, /Time range:/);
  assert.match(ap, /Source:/);
});

test('DeviceManagementPage is wired in App.jsx, shows Not confirmed, has no firmware upload, and works in Demo', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const dp = fs.readFileSync(new URL('../src/pages/DeviceManagementPage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');

  assert.match(app, /DeviceManagementPage/);
  assert.match(app, /activePage\.id === 'device-management'/);
  assert.match(demo, /buildSeededDemoDevices/);
  assert.match(demo, /\/api\/devices/);
  assert.match(dp, /Not confirmed/);
  assert.match(dp, /Simulated/);
  assert.doesNotMatch(dp, /type="file"/i);
  assert.doesNotMatch(dp, /\}, \[device, onClose\]\);/);
  assert.doesNotMatch(dp, /\}, \[target, onCancel\]\);/);
});

test('Emergency Stop and Stop buttons act immediately on pointerdown while Reset requires deliberate submit', () => {
  const topBar = fs.readFileSync(new URL('../src/components/TopBar.jsx', import.meta.url), 'utf8');
  const rc = fs.readFileSync(new URL('../src/pages/RobotControlPage.jsx', import.meta.url), 'utf8');
  const mm = fs.readFileSync(new URL('../src/pages/MotorManagementPage.jsx', import.meta.url), 'utf8');
  const om = fs.readFileSync(new URL('../src/pages/OperatingModesPage.jsx', import.meta.url), 'utf8');
  const rst = fs.readFileSync(new URL('../src/components/ResetEmergencyModal.jsx', import.meta.url), 'utf8');

  assert.match(topBar, /onPointerDown=\{handleEstopPointerDown\}/);
  assert.match(topBar, /onClick=\{handleEstopClick\}/);
  assert.match(rc, /onPointerDown=\{handleStopPointerDown\}/);
  assert.match(rc, /onClick=\{handleStopClick\}/);
  assert.match(mm, /onPointerDown=\{\(event\)/);
  assert.match(mm, /onClick=\{\(event\)/);
  assert.match(om, /onPointerDown=\{\s*isEmergency/);
  assert.doesNotMatch(rst, /onPointerDown/);
  assert.match(rst, /disabled=\{!confirmed \|\| submitting\}/);
});

test('MapNavigationPage is wired in App.jsx, validates GPS strictly, uses no external tiles, and labels Simulated', async () => {
  const geo = await import('../src/lib/geo.js');
  assert.equal(geo.isValidCoordinate(28.6139, 77.209), true);
  assert.equal(geo.isValidCoordinate(91, 77), false);
  assert.equal(geo.isValidCoordinate(28, -181), false);
  assert.equal(geo.isValidCoordinate(NaN, 0), false);
  assert.equal(geo.hasValidGpsFix({ fix_type: 'none', lat_deg: 28.6, lon_deg: 77.2 }), false);
  assert.equal(geo.hasValidGpsFix({ fix_type: '3d', lat_deg: null, lon_deg: 77.2 }), false);
  assert.equal(geo.hasValidGpsFix({ fix_type: '3d', lat_deg: 28.6139, lon_deg: 77.209 }), true);
  assert.equal(geo.hdopQualityLabel(0.8), 'Excellent');
  assert.equal(geo.hdopQualityLabel(1.5), 'Good');
  assert.equal(geo.hdopQualityLabel(3.2), 'Moderate');
  assert.equal(geo.hdopQualityLabel(8), 'Fair');
  assert.equal(geo.hdopQualityLabel(12), 'Poor');
  assert.equal(geo.hdopQualityLabel(null), 'Unknown');
  assert.equal(geo.compassDirection(0), 'N');
  assert.equal(geo.compassDirection(142), 'SE');
  assert.equal(geo.compassDirection(270), 'W');
  assert.equal(geo.compassDirection(null), 'Unknown');
  assert.equal(geo.formatFixType('3d'), '3D Fix');
  assert.equal(geo.formatFixType('none'), 'No Fix');
  const dist = geo.haversineMeters(28.6139, 77.209, 28.6149, 77.209);
  assert.ok(dist > 105 && dist < 118, `expected ~111m, got ${dist}`);
  const proj = geo.projectToMeters(28.6149, 77.209, 28.6139, 77.209);
  assert.ok(proj.y > 105 && proj.y < 118 && Math.abs(proj.x) < 0.01);
  const unproj = geo.unprojectFromMeters(proj.x, proj.y, 28.6139, 77.209);
  assert.ok(Math.abs(unproj.lat_deg - 28.6149) < 0.00001 && Math.abs(unproj.lon_deg - 77.209) < 0.00001);
  const brg = geo.bearingDegrees(28.6139, 77.209, 28.6149, 77.209);
  assert.ok(brg >= 359 || brg <= 1, `expected north bearing, got ${brg}`);
  assert.equal(geo.formatDistanceMeters(8.44), '8.4 m');
  assert.equal(geo.formatDistanceMeters(111.2), '111 m');
  assert.equal(geo.formatDistanceMeters(1250), '1.25 km');
  assert.equal(geo.formatDistanceMeters(null), 'Unavailable');
  assert.equal(geo.shouldAppendGpsPoint(null, 28.6, 77.2, 1000), true);
  assert.equal(geo.shouldAppendGpsPoint({ t: 1000, lat: 28.6139, lon: 77.209 }, 28.6139, 77.209, 2000), false);
  assert.equal(geo.shouldAppendGpsPoint({ t: 1000, lat: 28.6139, lon: 77.209 }, 28.6139, 77.209, 12000), true);
  assert.equal(geo.shouldAppendGpsPoint({ t: 1000, lat: 28.6139, lon: 77.209 }, 28.6140, 77.209, 2000), true);

  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const mp = fs.readFileSync(new URL('../src/pages/MapNavigationPage.jsx', import.meta.url), 'utf8');
  const gm = fs.readFileSync(new URL('../src/components/GoogleMapView.jsx', import.meta.url), 'utf8');
  const pg = fs.readFileSync(new URL('../src/components/PlainGridMap.jsx', import.meta.url), 'utf8');
  const loader = fs.readFileSync(new URL('../src/lib/googleMapsLoader.js', import.meta.url), 'utf8');
  const wm = fs.readFileSync(new URL('../src/lib/wsManager.js', import.meta.url), 'utf8');
  const envEx = fs.readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');

  assert.match(app, /MapNavigationPage/);
  assert.match(app, /activePage\.id === 'map-navigation'/);
  assert.match(wm, /gpsTrail:/);
  assert.match(wm, /clearGpsTrail\(\)/);
  assert.match(mp, /Simulated position — not a real GPS location/);
  assert.match(mp, /future features and are turned off/);
  assert.match(mp, /no external map tiles/);
  assert.match(mp, /Last updated/i);
  assert.match(mp, /No fix/);
  assert.match(mp, /Unavailable/);
  assert.match(mp, /Recorded/);
  assert.match(mp, /\/api\/map\/markers/);
  assert.match(mp, /\/api\/map\/history/);
  assert.match(mp, /type="date"/);
  assert.match(mp, /never move the rover/);
  assert.match(mp, /never saved for offline use/);
  assert.doesNotMatch(mp, /https?:\/\//);

  // Google Maps loader reads key solely from VITE_GOOGLE_MAPS_API_KEY and handles failures safely.
  assert.match(envEx, /VITE_GOOGLE_MAPS_API_KEY=/);
  assert.match(loader, /VITE_GOOGLE_MAPS_API_KEY/);
  assert.match(loader, /importLibrary/);
  assert.match(loader, /gm_authFailure/);
  assert.match(loader, /navigator\.onLine === false/);
  assert.match(loader, /LOAD_TIMEOUT_MS/);
  assert.doesNotMatch(loader, /AIza[0-9A-Za-z_-]{20,}/);
  assert.doesNotMatch(loader, /caches\.open|serviceWorker|localStorage/);

  // GoogleMapView uses modern AdvancedMarkerElement + PinElement + Polyline + cooperative touch zoom.
  assert.match(gm, /AdvancedMarkerElement/);
  assert.match(gm, /PinElement/);
  assert.match(gm, /Polyline/);
  assert.match(gm, /gestureHandling:\s*'cooperative'/);
  assert.match(gm, /if \(!validPos\)/);
  assert.match(gm, /not saved for offline use/);
  assert.doesNotMatch(gm, /#[0-9a-fA-F]{3,8}\b/);

  // PlainGridMap supports touch pinch zoom, destination straight line, and hides marker without valid fix.
  assert.match(pg, /pinchStartRef/);
  assert.match(pg, /unprojectFromMeters/);
  assert.match(pg, /formatDistanceMeters/);
  assert.match(pg, /showRoverMarker && gps/);
  assert.doesNotMatch(pg, /https?:\/\//);
  assert.doesNotMatch(pg, /#[0-9a-fA-F]{3,8}\b/);

  // Demo Mode enforces role checks on /api/map/markers.
  assert.match(demo, /p === '\/api\/map\/markers' && method === 'POST'/);
  assert.match(demo, /p === '\/api\/map\/history' && method === 'GET'/);
  assert.match(demo, /Operator or Admin role required/);

  // Zero hardcoded hex colors across Map files.
  assert.doesNotMatch(mp, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(loader, /#[0-9a-fA-F]{3,8}\b/);
});

test('Mobile safety: commit SHA shown in sidebar, long-press blocked, lock/app-switch stop wired, tables become cards', () => {
  const viteCfg = fs.readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  const sidebar = fs.readFileSync(new URL('../src/components/Sidebar.jsx', import.meta.url), 'utf8');
  const rc = fs.readFileSync(new URL('../src/pages/RobotControlPage.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

  assert.match(viteCfg, /VERCEL_GIT_COMMIT_SHA/);
  assert.match(viteCfg, /__APP_COMMIT__/);
  assert.match(sidebar, /data-testid="sidebar-commit"/);
  assert.match(rc, /addEventListener\('pagehide'/);
  assert.match(rc, /addEventListener\('beforeunload'/);
  assert.match(rc, /addEventListener\('visibilitychange'/);
  assert.match(rc, /addEventListener\('freeze'/);
  assert.match(rc, /addEventListener\('blur'/);
  assert.match(rc, /addEventListener\('touchcancel'/);
  assert.match(rc, /onContextMenu=\{\(e\) => e\.preventDefault\(\)\}/);
  assert.match(css, /\.drive-hold-control/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /user-select:\s*none/);
  assert.match(css, /@media \(max-height: 500px\) and \(orientation: landscape\)/);

  // Every page containing a <table> must provide a mobile card container (md:hidden)
  const pagesDir = new URL('../src/pages/', import.meta.url);
  for (const name of fs.readdirSync(pagesDir)) {
    if (!name.endsWith('.jsx')) continue;
    const src = fs.readFileSync(new URL(name, pagesDir), 'utf8');
    const tableCount = (src.match(/<table\b/g) || []).length;
    if (tableCount > 0) {
      const mobileCardCount = (src.match(/md:hidden/g) || []).length;
      assert.ok(mobileCardCount >= tableCount, `${name} has ${tableCount} tables but only ${mobileCardCount} md:hidden card views`);
    }
  }
});

test('SettingsPage is wired in App.jsx, reuses shared endpoints, enforces 250-500ms & Not supported, and format helpers work', async () => {
  const fmt = await import('../src/lib/settingsFormat.js');
  const demo = await import('../src/lib/demoRuntime.js');

  assert.equal(fmt.convertDistance(1.25, 'm'), 1.25);
  assert.equal(fmt.convertDistance(1.25, 'cm'), 125);
  assert.equal(fmt.convertTemperature(25, 'C'), 25);
  assert.equal(fmt.convertTemperature(25, 'F'), 77);
  const sampleMs = Date.UTC(2026, 11, 30, 14, 5, 9);
  assert.match(fmt.formatSettingDate(sampleMs, { timezone: 'utc', dateOrder: 'iso' }), /^2026-12-30$/);
  assert.match(fmt.formatSettingDate(sampleMs, { timezone: 'utc', dateOrder: 'dmy' }), /^30\/12\/2026$/);
  assert.match(fmt.formatSettingDate(sampleMs, { timezone: 'utc', dateOrder: 'mdy' }), /^12\/30\/2026$/);
  assert.match(fmt.formatSettingTime(sampleMs, { timezone: 'utc', hourFormat: '24h' }), /14:05:09 UTC/);

  assert.equal(demo.validateDemoControlSettings({ stopTimeoutMs: 100 }).ok, false);
  assert.equal(demo.validateDemoControlSettings({ stopTimeoutMs: 249 }).ok, false);
  assert.equal(demo.validateDemoControlSettings({ stopTimeoutMs: 501 }).ok, false);
  assert.equal(demo.validateDemoControlSettings({ stopTimeoutMs: 250, joystickSensitivity: 100, movementLock: false }).ok, true);
  assert.equal(demo.validateDemoControlSettings({ stopTimeoutMs: 300, joystickSensitivity: 100, movementLock: false }).ok, true);
  assert.equal(demo.validateDemoGeneralSettings({ robotName: 'A' }).ok, false);
  assert.equal(demo.validateDemoSensorSettings({ ultrasonicWarnM: 0.2, ultrasonicCritM: 0.3 }).ok, false);
  assert.equal(demo.validateDemoSensorSettings({ distanceUnit: 'cm', tempUnit: 'F' }).ok, true);

  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const sp = fs.readFileSync(new URL('../src/pages/SettingsPage.jsx', import.meta.url), 'utf8');
  const mm = fs.readFileSync(new URL('../src/pages/MotorManagementPage.jsx', import.meta.url), 'utf8');
  const rc = fs.readFileSync(new URL('../src/pages/RobotControlPage.jsx', import.meta.url), 'utf8');

  assert.match(app, /SettingsPage/);
  assert.match(app, /SettingsProvider/);
  assert.match(app, /activePage\.id === 'settings'/);
  assert.match(sp, /\/api\/settings\/motors/);
  assert.match(sp, /\/api\/settings\/battery/);
  assert.match(sp, /\/api\/settings\/camera/);
  assert.match(sp, /\/api\/settings\/ai/);
  assert.match(sp, /\/api\/settings\/logs/);
  assert.match(sp, /\/api\/settings\/backup/);
  assert.match(sp, /\/api\/settings\/restore/);
  assert.match(sp, /\/api\/system\/restart/);
  assert.match(sp, /Not supported/);
  assert.match(sp, /250–500 ms/);
  assert.match(rc, /Math\.max\(250,/);
  assert.match(sp, /Emergency Stop will stay latched/);
  assert.doesNotMatch(sp, /\}, \[open, busy, onCancel\]\);/);
  assert.match(mm, /Admin only/);
  assert.match(rc, /adminMovementLock/);
  assert.match(rc, /effectiveLeaseMs/);
});

test('SecurityPage shows unencrypted HTTP notice, active sessions, root-only Admin sign-out, and access history filters', () => {
  const sec = fs.readFileSync(new URL('../src/pages/SecurityPage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  const auth = fs.readFileSync(new URL('../src/context/AuthContext.jsx', import.meta.url), 'utf8');

  assert.match(sec, /Local HTTP is not encrypted/);
  assert.match(sec, /Active Sessions \(Admin only\)/);
  assert.match(sec, /ConfirmRevokeSessionModal/);
  assert.match(sec, /canRevokeSession/);
  assert.match(sec, /Access History/);
  assert.match(sec, /No passwords or tokens are ever stored or shown/);
  assert.match(sec, /Logins & Sign-outs/);
  assert.match(sec, /Settings/);
  assert.match(demo, /p === '\/api\/sessions' && method === 'GET'/);
  assert.match(demo, /only_root_can_revoke_other_admin_session/);
  assert.match(auth, /setOnAuthExpired/);
});

test('AboutPage is wired in App.jsx, shows SENTRIX identity, honest statuses, Not confirmed parts, Not added yet team, credits, and no usernames/passwords', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const viteCfg = fs.readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  const ap = fs.readFileSync(new URL('../src/pages/AboutPage.jsx', import.meta.url), 'utf8');

  assert.match(app, /AboutPage/);
  assert.match(app, /activePage\.id === 'about'/);
  assert.match(viteCfg, /__APP_VERSION__/);
  assert.match(viteCfg, /__APP_LAST_UPDATED__/);

  assert.match(ap, /SENTRIX/);
  assert.doesNotMatch(ap, /TECHEXPO|2027|\bexpo\b|\bjudges?\b/i);
  assert.match(ap, /Tested with pretend rover/);
  assert.match(ap, /Not tested yet/);
  assert.match(ap, /Not built/);
  assert.match(ap, /Not confirmed/);
  assert.match(ap, /Not added yet/);
  assert.match(ap, /LaunchKit UI design by Omoniyi/);
  assert.match(ap, /Ultralytics YOLO \(AGPL-3\.0\)/);
  assert.match(ap, /250–500 ms/);
  assert.doesNotMatch(ap, /useAuth|user\.username|passwordHash|currentPassword/i);
  assert.doesNotMatch(ap, /https?:\/\//i);
});

test('Simulated labels come solely from server ROVER_SIMULATED (no VITE_SIMULATED override)', () => {
  const ctx = fs.readFileSync(new URL('../src/context/RoverConnectionContext.jsx', import.meta.url), 'utf8');
  const mgr = fs.readFileSync(new URL('../src/lib/wsManager.js', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ctx, /VITE_SIMULATED|export const IS_SIMULATED/);
  assert.match(ctx, /roverSimulated: snapshot\.roverSimulated/);
  assert.match(ctx, /isSimulated: snapshot\.roverSimulated !== false/);
  assert.match(mgr, /roverSimulated: data\.roverSimulated/);
  assert.match(mgr, /msg\.payload\?\.simulated/);
  assert.match(demo, /roverSimulated: true/);

  const pagesDir = new URL('../src/pages/', import.meta.url);
  for (const name of fs.readdirSync(pagesDir)) {
    if (!name.endsWith('.jsx')) continue;
    const src = fs.readFileSync(new URL(name, pagesDir), 'utf8');
    assert.doesNotMatch(src, /\bIS_SIMULATED\b|\bVITE_SIMULATED\b/, `${name} still references static IS_SIMULATED/VITE_SIMULATED`);
  }
});

test('Device Management GPS section is Admin-only, masked, explains browser-visible Maps key, and Map page uses enabled source', () => {
  const dp = fs.readFileSync(new URL('../src/pages/DeviceManagementPage.jsx', import.meta.url), 'utf8');
  const gs = fs.readFileSync(new URL('../src/components/GpsSourcesSection.jsx', import.meta.url), 'utf8');
  const mp = fs.readFileSync(new URL('../src/pages/MapNavigationPage.jsx', import.meta.url), 'utf8');
  const demo = fs.readFileSync(new URL('../src/lib/demoRuntime.js', import.meta.url), 'utf8');

  assert.match(dp, /isAdmin && <GpsSourcesSection \/>/);
  assert.match(gs, /\/api\/gps\/sources/);
  assert.match(gs, /\/api\/gps\/google-maps-key/);
  assert.match(gs, /Test connection/);
  assert.match(gs, /type="password"/);
  assert.match(gs, /HTTP referrers/);
  assert.match(gs, /Maps JavaScript API/);
  assert.match(gs, /never moves the rover/i);
  assert.doesNotMatch(gs, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(gs, /AIza[0-9A-Za-z_-]{20,}/);

  assert.match(mp, /\/api\/map\/gps/);
  assert.match(mp, /\/api\/map\/config/);
  assert.match(demo, /\/api\/gps\/sources/);
  assert.match(demo, /\/api\/map\/gps/);
});

test('MobileBottomNav renders Drive, Camera, Map, Alerts, More with >=44px targets and is wired into App.jsx', () => {
  const nav = fs.readFileSync(new URL('../src/components/MobileBottomNav.jsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

  assert.match(nav, /data-testid="mobile-bottom-nav"/);
  assert.match(nav, /label:\s*'Drive'/);
  assert.match(nav, /label:\s*'Camera'/);
  assert.match(nav, /label:\s*'Map'/);
  assert.match(nav, /label:\s*'Alerts'/);
  assert.match(nav, />\s*More\s*</);
  assert.match(nav, /min-h-1[12]/);
  assert.doesNotMatch(nav, /#[0-9a-fA-F]{3,8}\b/);

  assert.match(app, /import \{ MobileBottomNav \} from '\.\/components\/MobileBottomNav';/);
  assert.match(app, /<MobileBottomNav[\s\S]*onOpenMore=\{handleOpenMobile\}/);
  assert.match(css, /scroll-padding-top:\s*9rem;/);
  assert.match(css, /\.landscape-bottom-nav-btn[\s\S]*min-height:\s*44px;/);
});

test('VideoClipsPage is wired in App.jsx and pages.js, enforces mobile cards, shows before/after size, and avoids hardcoded hex colors', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const pages = fs.readFileSync(new URL('../src/data/pages.js', import.meta.url), 'utf8');
  const vc = fs.readFileSync(new URL('../src/pages/VideoClipsPage.jsx', import.meta.url), 'utf8');
  const ls = fs.readFileSync(new URL('../src/pages/LiveSurveillancePage.jsx', import.meta.url), 'utf8');

  assert.match(pages, /id:\s*'video-clips',\s*title:\s*'Video Clips'/);
  assert.match(app, /VideoClipsPage/);
  assert.match(app, /activePage\.id === 'video-clips'/);
  assert.match(vc, /Before Compression/);
  assert.match(vc, /After Compression/);
  assert.match(vc, /640×480/);
  assert.match(vc, /10 FPS/);
  assert.match(vc, /H\.264 MP4/);
  assert.match(vc, /2048/);
  assert.match(vc, /retentionDays/);
  assert.match(vc, /<video/);
  assert.match(vc, /\/api\/clips\/record/);
  assert.match(vc, /\/api\/settings\/recording/);
  assert.doesNotMatch(vc, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(ls, /Record 10 s Clip/);
  assert.match(ls, /\/api\/clips\/record/);
});
