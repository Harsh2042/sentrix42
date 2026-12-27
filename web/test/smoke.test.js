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
