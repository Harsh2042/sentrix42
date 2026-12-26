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
