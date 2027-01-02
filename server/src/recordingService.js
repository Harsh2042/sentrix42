import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { config } from './config.js';
import { resolveCameraConfig } from './cameraProxy.js';
import { getRecordingSettings } from './settings.js';
import {
  addLog,
  addVideoClip,
  deleteVideoClipRow,
  getVideoClipById,
  listVideoClips,
} from './logsDb.js';

export const RECORDING_WIDTH = 640;
export const RECORDING_HEIGHT = 480;
export const RECORDING_FPS = 10;
export const DEFAULT_CLIP_DURATION_SEC = 10;

const AI_COOLDOWN_MS = 15_000;
const FFMPEG_TIMEOUT_MS = 60_000;
const STREAM_CONNECT_TIMEOUT_MS = 3500;
const MAX_RAW_CLIP_BYTES = 80 * 1024 * 1024;
const MAX_FRAME_BYTES = 10 * 1024 * 1024;
const TMP_STALE_MS = 10 * 60 * 1000;

const JPEG_SOI = Buffer.from([0xff, 0xd8]);
const JPEG_EOI = Buffer.from([0xff, 0xd9]);

export function getRecordingsDir() {
  return path.join(config.dataDir, 'recordings');
}

function getTempDir() {
  return path.join(getRecordingsDir(), '.tmp');
}

function safeClipPath(filename) {
  if (!/^[a-zA-Z0-9._-]+\.mp4$/.test(String(filename || ''))) return null;
  const base = path.resolve(getRecordingsDir());
  const full = path.resolve(base, filename);
  if (!full.startsWith(base + path.sep)) return null;
  return full;
}

function findFfmpegCandidates() {
  const list = [];
  if (process.env.FFMPEG_PATH && process.env.FFMPEG_PATH.trim()) {
    list.push(process.env.FFMPEG_PATH.trim());
  }
  list.push('ffmpeg');
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || '';
    if (localApp) {
      list.push(path.join(localApp, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'));
      const pkgsDir = path.join(localApp, 'Microsoft', 'WinGet', 'Packages');
      try {
        for (const entry of fs.readdirSync(pkgsDir)) {
          if (!entry.toLowerCase().includes('ffmpeg')) continue;
          const pkgRoot = path.join(pkgsDir, entry);
          for (const sub of fs.readdirSync(pkgRoot)) {
            const candidate = path.join(pkgRoot, sub, 'bin', 'ffmpeg.exe');
            if (fs.existsSync(candidate)) list.push(candidate);
          }
        }
      } catch {
        // Ignore missing WinGet directory
      }
    }
    list.push('C:\\ffmpeg\\bin\\ffmpeg.exe');
    list.push('C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe');
  }
  return list;
}

export function detectFfmpeg() {
  for (const bin of findFfmpegCandidates()) {
    try {
      const res = spawnSync(bin, ['-version'], {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
      });
      if (res.status === 0 && typeof res.stdout === 'string' && res.stdout.includes('ffmpeg version')) {
        const firstLine = res.stdout.split(/\r?\n/)[0].trim().slice(0, 120);
        return { available: true, bin, version: firstLine };
      }
    } catch {
      // Try next candidate
    }
  }
  return { available: false, bin: null, version: null };
}

/**
 * Pure stream splitter helper exported for unit tests.
 * Extracts complete JPEG frames (FF D8 ... FF D9) from buffered MJPEG chunks.
 */
export function extractJpegFrames(buffer) {
  const frames = [];
  let buf = buffer;
  while (true) {
    const start = buf.indexOf(JPEG_SOI);
    if (start === -1) {
      if (buf.length > 2) buf = buf.subarray(buf.length - 2);
      break;
    }
    const end = buf.indexOf(JPEG_EOI, start + 2);
    if (end === -1) {
      if (start > 0) buf = buf.subarray(start);
      break;
    }
    const frame = buf.subarray(start, end + 2);
    buf = buf.subarray(end + 2);
    if (frame.length > 128 && frame.length <= MAX_FRAME_BYTES) {
      frames.push(Buffer.from(frame));
    }
  }
  return { frames, rest: buf };
}

function captureMjpegFromStream({ cameraUrl, tempFilePath, durationSec, shouldAbort }) {
  return new Promise((resolve, reject) => {
    const streamUrl = new URL(`${cameraUrl.replace(/\/+$/, '')}/stream`);
    const transport = streamUrl.protocol === 'https:' ? https : http;
    const out = fs.createWriteStream(tempFilePath);
    const startedAtMs = Date.now();
    const deadlineMs = startedAtMs + durationSec * 1000;

    let rawBytes = 0;
    let frameCount = 0;
    let simulated = false;
    let sourceName = null;
    let settled = false;
    let buf = Buffer.alloc(0);
    let upRes = null;
    let req = null;
    let stopTimer = null;

    const finish = (err = null) => {
      if (settled) return;
      settled = true;
      if (stopTimer) clearTimeout(stopTimer);
      try { req?.destroy(); } catch {}
      try { upRes?.destroy(); } catch {}
      out.end(() => {
        if (err && frameCount === 0) {
          reject(err);
        } else {
          resolve({
            startedAtMs,
            endedAtMs: Date.now(),
            rawBytes,
            frameCount,
            simulated,
            sourceName,
          });
        }
      });
    };

    out.on('error', (err) => finish(err));

    stopTimer = setTimeout(() => finish(null), Math.max(500, deadlineMs - Date.now()));

    req = transport.get(
      streamUrl,
      { timeout: STREAM_CONNECT_TIMEOUT_MS, headers: { Accept: 'multipart/x-mixed-replace, */*' } },
      (res) => {
        upRes = res;
        if (res.statusCode !== 200) {
          res.resume();
          finish(new Error(`Camera stream returned HTTP ${res.statusCode}.`));
          return;
        }
        const ctype = String(res.headers['content-type'] || '').toLowerCase();
        if (!ctype.includes('multipart/x-mixed-replace')) {
          res.resume();
          finish(new Error('Camera stream did not return MJPEG video.'));
          return;
        }
        simulated = res.headers['x-sentrix-simulated'] === 'true';
        const hName = res.headers['x-sentrix-camera-name'];
        if (typeof hName === 'string' && hName.trim()) sourceName = hName.trim().slice(0, 100);

        res.on('data', (chunk) => {
          if (settled) return;
          if (shouldAbort?.() || Date.now() >= deadlineMs) {
            finish(null);
            return;
          }
          const combined = buf.length > 0 ? Buffer.concat([buf, chunk]) : chunk;
          const { frames, rest } = extractJpegFrames(combined);
          buf = rest;
          for (const frame of frames) {
            if (rawBytes + frame.length > MAX_RAW_CLIP_BYTES) {
              finish(null);
              return;
            }
            out.write(frame);
            rawBytes += frame.length;
            frameCount += 1;
          }
        });

        res.on('end', () => finish(frameCount === 0 ? new Error('Camera stream ended before sending frames.') : null));
        res.on('error', (err) => finish(err));
      }
    );

    req.on('timeout', () => finish(new Error('Timed out connecting to camera stream.')));
    req.on('error', (err) => finish(err));
  });
}

function runFfmpegCompress({ ffmpegBin, inputMjpegPath, outputMp4Path, inputFps }) {
  return new Promise((resolve, reject) => {
    const safeInputFps = Math.max(1, Math.min(30, Number(inputFps) || RECORDING_FPS));
    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-framerate', String(safeInputFps.toFixed(2)),
      '-f', 'mjpeg',
      '-i', inputMjpegPath,
      '-vf', `scale=${RECORDING_WIDTH}:${RECORDING_HEIGHT}:force_original_aspect_ratio=decrease,pad=${RECORDING_WIDTH}:${RECORDING_HEIGHT}:(ow-iw)/2:(oh-ih)/2,fps=${RECORDING_FPS}`,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '28',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-an',
      outputMp4Path,
    ];

    const child = spawn(ffmpegBin, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error('FFmpeg compression timed out.'));
    }, FFMPEG_TIMEOUT_MS);

    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 1000) stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Could not start FFmpeg: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`FFmpeg failed (exit ${code}): ${stderr.trim().slice(0, 200) || 'encoding error'}`));
        return;
      }
      resolve();
    });
  });
}

function parseByteRange(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0].trim();
  const match = spec.match(/^(\d*)-(\d*)$/);
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  let start;
  let end;
  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : totalSize - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
    return null;
  }
  return { start, end: Math.min(end, totalSize - 1) };
}

/**
 * Isolated camera clip recorder & FFmpeg H.264 MP4 compressor.
 * Runs completely separately from rover WebSocket, driving commands, and Emergency Stop.
 */
export function createRecordingService({
  getSessionId,
  clipDurationSec = DEFAULT_CLIP_DURATION_SEC,
  aiCooldownMs = AI_COOLDOWN_MS,
  ffmpegOverride = null,
} = {}) {
  let ffmpegInfo = ffmpegOverride ?? detectFfmpeg();
  let state = 'idle'; // idle | recording | compressing | error
  let activeJob = null; // { clipId, triggerType, triggerLabel, startedAtMs, durationSec, abort }
  let lastError = null;
  let lastSavedClip = null;
  let lastAiFinishedAt = 0;
  let stopped = false;

  const safeDurationSec = Math.max(1, Math.min(30, Number(clipDurationSec) || DEFAULT_CLIP_DURATION_SEC));

  function ensureDirs() {
    fs.mkdirSync(getRecordingsDir(), { recursive: true });
    fs.mkdirSync(getTempDir(), { recursive: true });
  }

  function refreshFfmpegInfo() {
    if (!ffmpegOverride) {
      ffmpegInfo = detectFfmpeg();
    }
    return ffmpegInfo;
  }

  function cleanupStaleTempFiles() {
    try {
      const tmpDir = getTempDir();
      if (!fs.existsSync(tmpDir)) return;
      const now = Date.now();
      for (const name of fs.readdirSync(tmpDir)) {
        if (activeJob && name.startsWith(activeJob.clipId)) continue;
        const fp = path.join(tmpDir, name);
        try {
          const st = fs.statSync(fp);
          if (now - st.mtimeMs > TMP_STALE_MS) fs.unlinkSync(fp);
        } catch {}
      }
    } catch {}
  }

  function computeStorageUsage() {
    const clips = listVideoClips({ limit: 1000, order: 'desc' });
    let usedBytes = 0;
    for (const c of clips) {
      usedBytes += Number(c.compressedBytes) || 0;
    }
    const settings = getRecordingSettings();
    const maxStorageMb = settings.maxStorageMb;
    const maxStorageBytes = maxStorageMb * 1024 * 1024;
    return {
      usedBytes,
      maxStorageMb,
      maxStorageBytes,
      retentionDays: settings.retentionDays,
      autoRecordOnDetection: Boolean(settings.autoRecordOnDetection),
      clipDurationSec: DEFAULT_CLIP_DURATION_SEC,
      clipCount: clips.length,
    };
  }

  function removeClipFilesAndRow(clip) {
    const fp = safeClipPath(clip.filename);
    if (fp) {
      try {
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      } catch {}
    }
    deleteVideoClipRow(clip.clipId);
  }

  function enforceStorageAndRetention(overrideSettings = null) {
    cleanupStaleTempFiles();
    const settings = { ...getRecordingSettings(), ...(overrideSettings || {}) };
    const maxBytes = Math.max(1, Number(settings.maxStorageMb) || 2048) * 1024 * 1024;
    const retentionMs = Math.max(1, Number(settings.retentionDays) || 7) * 24 * 60 * 60 * 1000;
    const cutoffMs = Date.now() - retentionMs;

    const orderedOldest = listVideoClips({ limit: 1000, order: 'asc' });
    let deletedExpired = 0;
    let deletedOverLimit = 0;
    const remaining = [];

    for (const clip of orderedOldest) {
      if (clip.startedAtMs < cutoffMs) {
        removeClipFilesAndRow(clip);
        deletedExpired += 1;
      } else {
        remaining.push(clip);
      }
    }

    let totalBytes = remaining.reduce((acc, c) => acc + (Number(c.compressedBytes) || 0), 0);
    while (totalBytes > maxBytes && remaining.length > 0) {
      const oldest = remaining.shift();
      removeClipFilesAndRow(oldest);
      totalBytes -= Number(oldest.compressedBytes) || 0;
      deletedOverLimit += 1;
    }

    if (deletedExpired > 0 || deletedOverLimit > 0) {
      addLog({
        category: 'camera',
        part: 'camera',
        source: 'server',
        level: 'info',
        description: `Clip cleanup removed ${deletedExpired} expired and ${deletedOverLimit} over-limit clip(s).`,
        sessionId: getSessionId?.() || null,
      });
    }

    return {
      deletedExpired,
      deletedOverLimit,
      usedBytes: Math.max(0, totalBytes),
      clipCount: remaining.length,
    };
  }

  function startRecording({
    triggerType = 'manual',
    triggerLabel = null,
    createdBy = null,
    durationSec = safeDurationSec,
  } = {}) {
    if (stopped) {
      return { ok: false, status: 503, error: 'Recorder is shutting down.' };
    }
    if (activeJob) {
      return {
        ok: false,
        status: 409,
        error: `Already ${state === 'compressing' ? 'compressing' : 'recording'} a clip.`,
      };
    }

    const camCfg = resolveCameraConfig();
    if (!camCfg.url) {
      lastError = 'No camera address configured (set CAMERA_URL or Admin camera settings).';
      return { ok: false, status: 503, error: lastError };
    }

    if (!ffmpegInfo.available || !ffmpegInfo.bin) {
      refreshFfmpegInfo();
    }
    if (!ffmpegInfo.available || !ffmpegInfo.bin) {
      lastError = 'FFmpeg is not installed on the server. Install FFmpeg to record compressed MP4 clips.';
      return { ok: false, status: 503, error: lastError };
    }

    ensureDirs();
    const nowMs = Date.now();
    const clipId = `clp-${nowMs.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const filename = `${clipId}.mp4`;
    const tempMjpegPath = path.join(getTempDir(), `${clipId}.mjpeg`);
    const outputMp4Path = path.join(getRecordingsDir(), filename);
    const clipDur = Math.max(1, Math.min(30, Number(durationSec) || safeDurationSec));
    let aborted = false;

    activeJob = {
      clipId,
      triggerType: triggerType === 'ai' ? 'ai' : 'manual',
      triggerLabel: triggerLabel ? String(triggerLabel).slice(0, 64) : null,
      startedAtMs: nowMs,
      durationSec: clipDur,
      abort: () => { aborted = true; },
    };
    state = 'recording';
    lastError = null;

    const jobPromise = (async () => {
      try {
        const cap = await captureMjpegFromStream({
          cameraUrl: camCfg.url,
          tempFilePath: tempMjpegPath,
          durationSec: clipDur,
          shouldAbort: () => aborted || stopped,
        });

        if (cap.frameCount === 0 || cap.rawBytes === 0) {
          throw new Error('No video frames captured from camera.');
        }

        state = 'compressing';
        const elapsedSec = Math.max(0.5, (cap.endedAtMs - cap.startedAtMs) / 1000);
        const inputFps = Math.max(1, Math.min(30, cap.frameCount / elapsedSec));

        await runFfmpegCompress({
          ffmpegBin: ffmpegInfo.bin,
          inputMjpegPath: tempMjpegPath,
          outputMp4Path,
          inputFps,
        });

        const stat = fs.statSync(outputMp4Path);
        if (!stat.size || stat.size < 128) {
          throw new Error('Compressed MP4 output was empty.');
        }

        const saved = addVideoClip({
          clipId,
          filename,
          triggerType: activeJob.triggerType,
          triggerLabel: activeJob.triggerLabel,
          startedAtMs: cap.startedAtMs,
          endedAtMs: cap.endedAtMs,
          durationSec: Math.min(clipDur, Math.max(0.5, elapsedSec)),
          widthPx: RECORDING_WIDTH,
          heightPx: RECORDING_HEIGHT,
          fps: RECORDING_FPS,
          codec: 'h264',
          rawBytes: cap.rawBytes,
          compressedBytes: stat.size,
          frameCount: cap.frameCount,
          simulated: cap.simulated,
          sourceLabel: cap.sourceName || camCfg.displayUrl || 'CAMERA_URL',
          createdBy: createdBy || (activeJob.triggerType === 'ai' ? 'ai-detector' : 'operator'),
        });

        lastSavedClip = saved;
        state = 'idle';
        enforceStorageAndRetention();

        addLog({
          category: 'camera',
          part: 'camera',
          source: activeJob.triggerType === 'ai' ? 'ai' : createdBy || 'operator',
          level: 'info',
          description: `Saved ${activeJob.triggerType === 'ai' ? `AI (${activeJob.triggerLabel || 'object'})` : 'manual'} clip ${clipId}: ${cap.rawBytes} -> ${stat.size} bytes (640x480 @ ${RECORDING_FPS} FPS H.264).`,
          sessionId: getSessionId?.() || null,
        });
      } catch (err) {
        lastError = err?.message || 'Recording failed.';
        state = 'error';
        try {
          if (fs.existsSync(outputMp4Path)) fs.unlinkSync(outputMp4Path);
        } catch {}
        addLog({
          category: 'camera',
          part: 'camera',
          source: 'server',
          level: 'warning',
          description: `Clip recording failed (${clipId}): ${lastError}`,
          sessionId: getSessionId?.() || null,
        });
      } finally {
        try {
          if (fs.existsSync(tempMjpegPath)) fs.unlinkSync(tempMjpegPath);
        } catch {}
        if (activeJob?.triggerType === 'ai') {
          lastAiFinishedAt = Date.now();
        }
        activeJob = null;
      }
    })();

    return {
      ok: true,
      status: 202,
      clipId,
      triggerType: triggerType === 'ai' ? 'ai' : 'manual',
      triggerLabel: triggerLabel ? String(triggerLabel).slice(0, 64) : null,
      durationSec: clipDur,
      done: jobPromise,
    };
  }

  function triggerAiClip(ev) {
    try {
      const settings = getRecordingSettings();
      if (!settings.autoRecordOnDetection) return { triggered: false, reason: 'disabled' };
      if (activeJob) return { triggered: false, reason: 'busy' };
      if (Date.now() - lastAiFinishedAt < aiCooldownMs) return { triggered: false, reason: 'cooldown' };
      const res = startRecording({
        triggerType: 'ai',
        triggerLabel: ev?.label || 'object',
        createdBy: 'ai-detector',
      });
      return { triggered: res.ok, reason: res.ok ? 'started' : res.error, clipId: res.clipId || null };
    } catch (err) {
      lastError = err?.message || 'AI clip trigger error.';
      return { triggered: false, reason: lastError };
    }
  }

  function getStatus() {
    const camCfg = resolveCameraConfig();
    return {
      configured: Boolean(camCfg.url),
      ffmpegAvailable: Boolean(ffmpegInfo.available),
      ffmpegVersion: ffmpegInfo.version || null,
      state: !camCfg.url || !ffmpegInfo.available ? 'unavailable' : state,
      activeClip: activeJob
        ? {
            clipId: activeJob.clipId,
            triggerType: activeJob.triggerType,
            triggerLabel: activeJob.triggerLabel,
            startedAtMs: activeJob.startedAtMs,
            durationSec: activeJob.durationSec,
          }
        : null,
      lastError,
      lastSavedClip,
      storage: computeStorageUsage(),
      targetSpec: {
        width: RECORDING_WIDTH,
        height: RECORDING_HEIGHT,
        fps: RECORDING_FPS,
        codec: 'H.264 MP4',
        clipDurationSec: safeDurationSec,
      },
    };
  }

  function listClips() {
    return {
      clips: listVideoClips({ limit: 200, order: 'desc' }),
      storage: computeStorageUsage(),
    };
  }

  function deleteClip(clipId) {
    const clip = getVideoClipById(clipId);
    if (!clip) return { ok: false, status: 404, error: 'Clip not found.' };
    removeClipFilesAndRow(clip);
    return { ok: true, deletedClipId: clip.clipId, storage: computeStorageUsage() };
  }

  function streamClipVideo(req, res, clipId, { download = false } = {}) {
    const clip = getVideoClipById(clipId);
    if (!clip) {
      res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Clip not found.' }));
      return;
    }
    const fp = safeClipPath(clip.filename);
    if (!fp || !fs.existsSync(fp)) {
      res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Clip video file is missing.' }));
      return;
    }
    const stat = fs.statSync(fp);
    const total = stat.size;
    const baseHeaders = {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${clip.clipId}.mp4"`,
    };

    const range = !download ? parseByteRange(req.headers.range, total) : null;
    if (!download && req.headers.range && !range) {
      res.writeHead(416, {
        'Content-Range': `bytes */${total}`,
        'Cache-Control': 'private, no-store',
      });
      res.end();
      return;
    }

    if (range) {
      const chunkSize = range.end - range.start + 1;
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
        'Content-Length': String(chunkSize),
      });
      fs.createReadStream(fp, { start: range.start, end: range.end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': String(total),
    });
    fs.createReadStream(fp).pipe(res);
  }

  function shutdown() {
    stopped = true;
    activeJob?.abort?.();
  }

  // Run initial retention/cleanup safely on startup (never throws).
  try {
    enforceStorageAndRetention();
  } catch {}

  return {
    getStatus,
    listClips,
    startRecording,
    triggerAiClip,
    deleteClip,
    streamClipVideo,
    enforceStorageAndRetention,
    shutdown,
  };
}
