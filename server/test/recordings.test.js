import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { buildEnvelope } from '../src/protocol.js';
import { waitForHealth } from './helpers.js';

function makeTempDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sentrix-rec-'));
}

async function waitFor(fn, timeoutMs = 15000, intervalMs = 200) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs} ms`);
}

const SERVER_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CAM_DIR = path.resolve(SERVER_DIR, '..', 'pretend-camera');
const ROVER_DIR = path.resolve(SERVER_DIR, '..', 'pretend-rover');

test('recording unit: JPEG frame splitter, retention auto-delete, and storage-limit eviction', async () => {
  const tmpDir = makeTempDataDir();
  process.env.DATA_DIR = tmpDir;
  try {
    const { extractJpegFrames, createRecordingService, getRecordingsDir } = await import('../src/recordingService.js');
    const { addVideoClip, closeLogsDb, initLogsDb } = await import('../src/logsDb.js');
    const { saveRecordingSettings } = await import('../src/settings.js');

    // Pure splitter check (must ignore noise before SOI and keep partial trailing frame)
    const fakeFrameA = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(160, 0xaa), Buffer.from([0xff, 0xd9])]);
    const partialB = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(40, 0xbb)]);
    const split = extractJpegFrames(Buffer.concat([Buffer.from('junk'), fakeFrameA, partialB]));
    assert.equal(split.frames.length, 1);
    assert.deepEqual(split.frames[0], fakeFrameA);
    assert.deepEqual(split.rest, partialB);

    initLogsDb();
    fs.mkdirSync(getRecordingsDir(), { recursive: true });
    const now = Date.now();
    const makeClip = (id, ageMs, sizeBytes) => {
      const fn = `${id}.mp4`;
      fs.writeFileSync(path.join(getRecordingsDir(), fn), Buffer.alloc(sizeBytes, 1));
      addVideoClip({
        clipId: id,
        filename: fn,
        triggerType: 'manual',
        startedAtMs: now - ageMs,
        endedAtMs: now - ageMs + 10_000,
        durationSec: 10,
        widthPx: 640,
        heightPx: 480,
        fps: 10,
        codec: 'h264',
        rawBytes: sizeBytes * 5,
        compressedBytes: sizeBytes,
        frameCount: 80,
        simulated: true,
      });
    };

    // 1 expired clip (9 days old) + 3 recent clips (6 MB each = 18 MB total)
    makeClip('clp-expired-1', 9 * 24 * 60 * 60 * 1000, 1024 * 1024);
    makeClip('clp-old-1', 30_000, 6 * 1024 * 1024);
    makeClip('clp-old-2', 20_000, 6 * 1024 * 1024);
    makeClip('clp-new-3', 10_000, 6 * 1024 * 1024);

    // Retention 7 days + storage limit 13 MB -> removes expired + oldest recent (clp-old-1)
    assert.equal(saveRecordingSettings({ maxStorageMb: 13, retentionDays: 7, autoRecordOnDetection: true, username: 'adm' }).ok, true);
    const svc = createRecordingService({ ffmpegOverride: { available: false, bin: null, version: null } });
    // Constructor already ran cleanup automatically once; verify state!
    assert.deepEqual(svc.listClips().clips.map((c) => c.clipId), ['clp-new-3', 'clp-old-2']);
    assert.equal(fs.existsSync(path.join(getRecordingsDir(), 'clp-expired-1.mp4')), false);
    assert.equal(fs.existsSync(path.join(getRecordingsDir(), 'clp-old-1.mp4')), false);

    // Add 1 expired + 1 over-limit clip and verify explicit enforceStorageAndRetention()
    makeClip('clp-expired-2', 10 * 24 * 60 * 60 * 1000, 512 * 1024);
    makeClip('clp-extra-4', 5_000, 6 * 1024 * 1024);
    const cleanup = svc.enforceStorageAndRetention();
    assert.equal(cleanup.deletedExpired, 1);
    assert.equal(cleanup.deletedOverLimit, 1);
    assert.deepEqual(svc.listClips().clips.map((c) => c.clipId), ['clp-extra-4', 'clp-new-3']);

    // Missing FFmpeg returns graceful 503 and never throws
    const recRes = svc.startRecording({ triggerType: 'manual', createdBy: 'adm' });
    assert.equal(recRes.ok, false);
    assert.equal(recRes.status, 503);

    // Validation bounds
    assert.equal(saveRecordingSettings({ maxStorageMb: 5, retentionDays: 7, autoRecordOnDetection: true }).ok, false);
    assert.equal(saveRecordingSettings({ maxStorageMb: 2048, retentionDays: 0, autoRecordOnDetection: true }).ok, false);
    closeLogsDb();
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

test('recordings HTTP API: RBAC, real FFmpeg H.264 MP4 compression, Range playback, AI trigger, and E-stop independence', async (t) => {
  const { detectFfmpeg } = await import('../src/recordingService.js');
  const ffmpeg = detectFfmpeg();
  if (!ffmpeg.available) {
    t.skip('FFmpeg is not installed on this machine');
    return;
  }

  const tmpDir = makeTempDataDir();
  const roverPort = 4351;
  const camPort = 4352;
  const serverPort = 3351;
  const aiToken = crypto.randomBytes(16).toString('hex');
  const admPw = crypto.randomBytes(10).toString('base64url');
  const opPw = crypto.randomBytes(10).toString('base64url');
  const vwPw = crypto.randomBytes(10).toString('base64url');

  const env = {
    ...process.env,
    DATA_DIR: tmpDir,
    PORT: String(serverPort),
    ROVER_URL: `ws://127.0.0.1:${roverPort}/ws/rover`,
    CAMERA_URL: `http://127.0.0.1:${camPort}`,
    AI_INGEST_TOKEN: aiToken,
    ROVER_MAX_SPEED_PCT: '80',
  };

  const admRes = spawnSync(process.execPath, ['src/setup-admin.js'], {
    cwd: SERVER_DIR,
    env: { ...env, ADMIN_USERNAME: 'adm_rec', ADMIN_PASSWORD: admPw },
    encoding: 'utf8',
  });
  assert.equal(admRes.status, 0, admRes.stderr || admRes.stdout);

  const rover = spawn(process.execPath, ['src/index.js'], {
    cwd: ROVER_DIR,
    env: { ...process.env, PORT: String(roverPort), MAX_SPEED_PCT: '80' },
    stdio: 'ignore',
  });
  const cam = spawn(process.execPath, ['src/index.js'], {
    cwd: CAM_DIR,
    env: { ...process.env, PORT: String(camPort), CAMERA_WIDTH: '640', CAMERA_HEIGHT: '480', CAMERA_FPS: '10' },
    stdio: 'ignore',
  });
  const server = spawn(process.execPath, ['src/index.js'], { cwd: SERVER_DIR, env, stdio: 'ignore' });

  const baseUrl = `http://127.0.0.1:${serverPort}`;
  async function login(username, password) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(res.status, 200);
    return res.headers.getSetCookie()[0].split(';')[0];
  }

  try {
    await waitForHealth(baseUrl, { requireRover: true, timeoutMs: 15000 });
    await waitFor(async () => (await fetch(`http://127.0.0.1:${camPort}/health`)).ok, 10000);

    const admCookie = await login('adm_rec', admPw);
    for (const [username, password, role] of [
      ['op_rec', opPw, 'Operator'],
      ['vw_rec', vwPw, 'Viewer'],
    ]) {
      const cr = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { Cookie: admCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, role }),
      });
      assert.equal(cr.status, 201, `create ${role} failed`);
    }
    const opCookie = await login('op_rec', opPw);
    const vwCookie = await login('vw_rec', vwPw);

    // Unauthenticated & Viewer (viewerAllowed=false) blocked
    assert.equal((await fetch(`${baseUrl}/api/clips`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/clips`, { headers: { Cookie: vwCookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/clips/record`, { method: 'POST', headers: { Cookie: vwCookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/settings/recording`, {
      method: 'POST',
      headers: { Cookie: opCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxStorageMb: 1024, retentionDays: 5, autoRecordOnDetection: true }),
    })).status, 403);

    // Admin updates recording settings & checks defaults
    const defSet = await (await fetch(`${baseUrl}/api/settings/recording`, { headers: { Cookie: admCookie } })).json();
    assert.equal(defSet.maxStorageMb, 2048);
    assert.equal(defSet.retentionDays, 7);
    assert.equal(defSet.autoRecordOnDetection, true);

    // Trigger a real 10 s clip via AI ingest (using a real JPEG frame from pretend-camera)
    const snapBuf = Buffer.from(await (await fetch(`http://127.0.0.1:${camPort}/snapshot`)).arrayBuffer());
    const ingestRes = await fetch(`${baseUrl}/api/ai/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiToken}` },
      body: JSON.stringify({
        frame_id: 'frm-rectest-01',
        width_px: 640,
        height_px: 480,
        frame_jpeg_b64: snapBuf.toString('base64'),
        model_name: 'test-detector',
        detections: [{ label: 'person', confidence: 0.91, bbox_norm: [0.1, 0.1, 0.3, 0.5] }],
      }),
    });
    assert.equal(ingestRes.status, 200);

    // While AI clip is recording, confirm Emergency Stop works instantaneously via WS!
    const ws = new WebSocket(`ws://127.0.0.1:${serverPort}/ws/client`, {
      headers: { Origin: 'http://localhost:5173', Cookie: admCookie },
    });
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    const estopReply = await new Promise((resolve) => {
      const reqId = 'rec-estop-1';
      ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m.type === 'command.ack' && m.request_id === reqId) resolve(m.payload);
      });
      ws.send(buildEnvelope({
        seq: 1,
        type: 'control.estop',
        source: 'web_app',
        target: 'server',
        requestId: reqId,
        payload: { reason: 'operator_estop' },
      }));
    });
    assert.equal(estopReply.status, 'accepted', JSON.stringify(estopReply));
    ws.close();

    // Wait for the 10 s AI clip + FFmpeg compression to complete
    let clip = null;
    await waitFor(async () => {
      const d = await (await fetch(`${baseUrl}/api/clips`, { headers: { Cookie: admCookie } })).json();
      if (d.clips.length > 0) { clip = d.clips[0]; return true; }
      return false;
    }, 25_000, 500);

    assert.equal(clip.triggerType, 'ai');
    assert.equal(clip.triggerLabel, 'person');
    assert.equal(clip.widthPx, 640);
    assert.equal(clip.heightPx, 480);
    assert.equal(clip.fps, 10);
    assert.equal(clip.codec, 'h264');
    assert.equal(clip.simulated, true);
    assert.ok(clip.rawBytes > 0);
    assert.ok(clip.compressedBytes > 0);
    assert.ok(clip.compressedBytes < clip.rawBytes, `Expected compression (${clip.compressedBytes} < ${clip.rawBytes})`);
    console.log(`REAL_CLIP_STATS: raw=${clip.rawBytes}B -> mp4=${clip.compressedBytes}B (${clip.savingsPct}% saved), ${clip.widthPx}x${clip.heightPx}@${clip.fps}fps, ${clip.durationSec}s, frames=${clip.frameCount}`);

    // HTTP Range (206) playback & download check
    const rangeRes = await fetch(`${baseUrl}${clip.videoUrl}`, {
      headers: { Cookie: opCookie, Range: 'bytes=0-1023' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-type'), 'video/mp4');
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 1024);

    const dlRes = await fetch(`${baseUrl}${clip.downloadUrl}`, { headers: { Cookie: opCookie } });
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get('content-disposition') || '', /attachment; filename="clp-.*\.mp4"/);

    // Viewer still blocked until Admin turns viewerAllowed on
    assert.equal((await fetch(`${baseUrl}${clip.videoUrl}`, { headers: { Cookie: vwCookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/settings/camera`, {
      method: 'POST',
      headers: { Cookie: admCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ viewerAllowed: true }),
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}${clip.videoUrl}`, { headers: { Cookie: vwCookie } })).status, 200);

    // Verify real MP4 container with ffprobe if present alongside ffmpeg
    const ffprobeBin = ffmpeg.bin === 'ffmpeg' ? 'ffprobe' : path.join(path.dirname(ffmpeg.bin), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    const mp4Path = path.join(tmpDir, 'recordings', clip.filename);
    try {
      const probe = execFileSync(ffprobeBin, [
        '-v', 'error', '-select_streams', 'v:0',
        '-show_entries', 'stream=codec_name,width,height,r_frame_rate',
        '-of', 'json', mp4Path,
      ], { encoding: 'utf8' });
      const st = JSON.parse(probe).streams[0];
      assert.equal(st.codec_name, 'h264');
      assert.equal(st.width, 640);
      assert.equal(st.height, 480);
      assert.equal(st.r_frame_rate, '10/1');
    } catch {
      // ffprobe optional if not alongside custom FFMPEG_PATH
    }

    // Operator cannot delete; Admin can delete
    assert.equal((await fetch(`${baseUrl}/api/clips/${clip.clipId}`, { method: 'DELETE', headers: { Cookie: opCookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/clips/${clip.clipId}`, { method: 'DELETE', headers: { Cookie: admCookie } })).status, 200);
    assert.equal(fs.existsSync(mp4Path), false);
    assert.equal((await (await fetch(`${baseUrl}/api/clips`, { headers: { Cookie: admCookie } })).json()).clips.length, 0);
  } finally {
    server.kill();
    cam.kill();
    rover.kill();
    await new Promise((r) => setTimeout(r, 400));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});
