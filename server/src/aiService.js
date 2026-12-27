import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { getAiSettings } from './settings.js';
import { addAiEvent, addLog, getAiEventById, queryAiEvents } from './logsDb.js';
import { recordIncomingAlert } from './alerts.js';

const MAX_FRAME_CACHE = 5;
const MAX_SNAPSHOT_BYTES = 1_500_000;
const STALE_AFTER_MS = 3000;
const OFFLINE_AFTER_MS = 6000;
const ABSENCE_RESET_MS = 5000;

const FORBIDDEN_AI_KEYS = new Set([
  'command',
  'direction',
  'speed_pct',
  'lease_ms',
  'control',
  'estop',
  'estop_reset',
  'mode',
  'target',
  'action',
  'pwm',
]);

const FORBIDDEN_LABEL_TERMS = ['intruder', 'threat', 'attacker', 'suspect', 'enemy'];

export function sanitizeDetectionLabel(raw) {
  let clean = String(raw || 'object').trim().toLowerCase().slice(0, 48);
  if (!clean) clean = 'object';
  for (const term of FORBIDDEN_LABEL_TERMS) {
    clean = clean.replaceAll(term, 'object');
  }
  return clean;
}

export function formatDetectionSummary(label, confidence) {
  const safe = sanitizeDetectionLabel(label);
  if (typeof confidence === 'number' && Number.isFinite(confidence)) {
    return `${safe} detected (${Math.round(Math.max(0, Math.min(1, confidence)) * 100)}%)`;
  }
  return `${safe} detected`;
}

export function verifyAiIngestToken(req) {
  const configured = config.aiIngestToken;
  if (!configured) return { ok: false, status: 503, error: 'AI_INGEST_TOKEN is not configured on the server.' };
  // Never allow browser session cookies or browser CORS/fetch metadata headers on ingest.
  if (req.headers.cookie || req.headers.origin || req.headers['sec-fetch-site']) {
    return { ok: false, status: 401, error: 'AI ingest accepts only its dedicated bearer token.' };
  }
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Missing AI ingest bearer token.' };
  }
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: 'Invalid AI ingest bearer token.' };
  }
  return { ok: true };
}

function getSnapshotsDir() {
  return path.join(config.dataDir, 'ai-snapshots');
}

export function createAiService({ onBroadcastTelemetry, onBroadcastAlert, onDetectionEvent, onPerformanceSample }) {
  const frameCache = new Map(); // frameId -> { jpeg: Buffer, width: number, height: number }
  const frameOrder = [];
  const activeLabels = new Map(); // label -> lastSeenMs (server-side dedupe guard)

  let lastState = {
    frameId: null,
    widthPx: null,
    heightPx: null,
    modelName: null,
    modelVersion: null,
    modelLicense: 'AGPL-3.0',
    device: null,
    deviceType: null,
    inferenceFps: null,
    latencyMs: null,
    source: null,
    timestampMs: null,
    receivedAtMs: null,
    detections: [],
    lastError: null,
  };

  function cacheFrame(frameId, jpegBuf, widthPx, heightPx) {
    if (!jpegBuf || !frameId) return;
    frameCache.set(frameId, { jpeg: jpegBuf, width: widthPx, height: heightPx });
    frameOrder.push(frameId);
    while (frameOrder.length > MAX_FRAME_CACHE) {
      const oldest = frameOrder.shift();
      frameCache.delete(oldest);
    }
  }

  function handleIngest(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, status: 400, error: 'Payload must be a JSON object.' };
    }
    for (const key of Object.keys(body)) {
      if (FORBIDDEN_AI_KEYS.has(key.toLowerCase())) {
        return { ok: false, status: 400, error: `Forbidden control field "${key}" rejected. AI cannot send commands.` };
      }
    }

    const frameId = typeof body.frame_id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(body.frame_id)
      ? body.frame_id
      : `frm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const widthPx = Number.isFinite(Number(body.width_px)) && Number(body.width_px) > 0 ? Math.round(Number(body.width_px)) : null;
    const heightPx = Number.isFinite(Number(body.height_px)) && Number(body.height_px) > 0 ? Math.round(Number(body.height_px)) : null;

    let jpegBuf = null;
    if (typeof body.frame_jpeg_b64 === 'string' && body.frame_jpeg_b64.length > 0) {
      const decoded = Buffer.from(body.frame_jpeg_b64, 'base64');
      if (decoded.length > MAX_SNAPSHOT_BYTES) {
        return { ok: false, status: 413, error: 'AI frame JPEG exceeds size limit.' };
      }
      if (decoded.length < 4 || decoded[0] !== 0xff || decoded[1] !== 0xd8 || decoded[decoded.length - 2] !== 0xff || decoded[decoded.length - 1] !== 0xd9) {
        return { ok: false, status: 400, error: 'Invalid JPEG frame bytes.' };
      }
      jpegBuf = decoded;
    }

    const settings = getAiSettings();
    const minConf = settings.confidenceThreshold;
    const rawDets = Array.isArray(body.detections) ? body.detections : [];
    const detections = [];
    for (const d of rawDets.slice(0, 20)) {
      if (!d || typeof d !== 'object') continue;
      const conf = typeof d.confidence === 'number' && Number.isFinite(d.confidence) ? Math.max(0, Math.min(1, d.confidence)) : null;
      if (conf !== null && conf < minConf) continue;
      const lbl = sanitizeDetectionLabel(d.label);
      const bbox = Array.isArray(d.bbox_norm) && d.bbox_norm.length === 4 && d.bbox_norm.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? d.bbox_norm.map((v) => Number(Math.max(0, Math.min(1, v)).toFixed(4)))
        : null;
      detections.push({
        label: lbl,
        confidence: conf !== null ? Number(conf.toFixed(4)) : null,
        bbox_norm: bbox,
        summary: formatDetectionSummary(lbl, conf),
      });
    }
    detections.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
    const capped = detections.slice(0, 10);

    const nowMs = Date.now();
    const eventTsMs = typeof body.timestamp_ms === 'number' && Number.isFinite(body.timestamp_ms) ? Math.round(body.timestamp_ms) : nowMs;
    const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim().slice(0, 120) : 'camera';
    const modelName = typeof body.model_name === 'string' ? body.model_name.trim().slice(0, 80) : null;
    const modelVersion = typeof body.model_version === 'string' ? body.model_version.trim().slice(0, 40) : null;
    const modelLicense = typeof body.model_license === 'string' ? body.model_license.trim().slice(0, 40) : 'AGPL-3.0';
    const device = typeof body.device === 'string' ? body.device.trim().slice(0, 64) : null;
    const deviceType = body.device_type === 'gpu' ? 'gpu' : body.device_type === 'cpu' ? 'cpu' : null;
    const inferenceFps = typeof body.inference_fps === 'number' && Number.isFinite(body.inference_fps) ? Number(body.inference_fps.toFixed(1)) : null;
    const latencyMs = typeof body.latency_ms === 'number' && Number.isFinite(body.latency_ms) ? Number(body.latency_ms.toFixed(1)) : null;

    if (jpegBuf) cacheFrame(frameId, jpegBuf, widthPx, heightPx);
    if (typeof onPerformanceSample === 'function') {
      onPerformanceSample({
        fps: inferenceFps,
        latencyMs,
        epochMs: eventTsMs,
        simulated: false,
      });
    }

    lastState = {
      frameId: jpegBuf ? frameId : lastState.frameId,
      widthPx,
      heightPx,
      modelName,
      modelVersion,
      modelLicense,
      device,
      deviceType,
      inferenceFps,
      latencyMs,
      source,
      timestampMs: eventTsMs,
      receivedAtMs: nowMs,
      detections: capped,
      lastError: null,
    };

    // Expire absent labels (server-side guard so even a naive detector cannot spam events per frame).
    for (const [lbl, seenAt] of activeLabels.entries()) {
      if (nowMs - seenAt >= ABSENCE_RESET_MS) activeLabels.delete(lbl);
    }

    // Best detection per visible label that passes Admin confidence threshold.
    const bestByLabel = new Map();
    for (const det of capped) {
      const prev = bestByLabel.get(det.label);
      if (!prev || (det.confidence ?? 0) > (prev.confidence ?? 0)) {
        bestByLabel.set(det.label, det);
      }
    }

    const savedEvents = [];
    for (const [lbl, det] of bestByLabel.entries()) {
      const isNewOnServer = !activeLabels.has(lbl);
      activeLabels.set(lbl, nowMs);
      if (!isNewOnServer) continue;

      const eventId = `aie-${nowMs.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      let snapshotFile = null;
      if (jpegBuf) {
        try {
          fs.mkdirSync(getSnapshotsDir(), { recursive: true });
          snapshotFile = `${eventId}.jpg`;
          fs.writeFileSync(path.join(getSnapshotsDir(), snapshotFile), jpegBuf);
        } catch (err) {
          console.error('[ai-service] Failed to save snapshot:', err.message);
          snapshotFile = null;
        }
      }

      const summary = formatDetectionSummary(lbl, det.confidence);
      addAiEvent({
        eventId,
        epochMs: eventTsMs,
        label: lbl,
        summary,
        confidence: det.confidence,
        bboxNorm: det.bbox_norm,
        source,
        modelName,
        modelVersion,
        device,
        snapshotFile,
      });
      addLog({
        category: 'ai',
        part: 'ai',
        source: modelName || 'ai-service',
        level: 'info',
        description: summary,
      });
      if (settings.alertsEnabled) {
        const alertPayload = {
          alert_id: `alrt-${eventId}`,
          event: 'raised',
          severity: 'info',
          category: 'ai',
          code: 'AI_OBJECT_DETECTED',
          message: summary,
          source_subsystem: 'ai',
          active: true,
          ack_required: false,
          raised_at: eventTsMs,
          cleared_at: null,
          error_code: null,
        };
        const stored = recordIncomingAlert(alertPayload, 'ai');
        if (stored && typeof onBroadcastAlert === 'function') {
          onBroadcastAlert(alertPayload);
        }
      }
      if (typeof onDetectionEvent === 'function') {
        onDetectionEvent({
          eventId,
          label: lbl,
          confidence: det.confidence,
          summary,
          source,
          modelName,
          epochMs: eventTsMs,
        });
      }
      savedEvents.push({ eventId, label: lbl, summary });
    }

    if (typeof onBroadcastTelemetry === 'function') {
      onBroadcastTelemetry({
        status: 'active',
        model_name: modelName,
        model_version: modelVersion,
        inference_fps: inferenceFps,
        latency_ms: latencyMs,
        cpu_pct: null,
        gpu_pct: null,
        npu_pct: null,
        memory_used_pct: null,
        temp_c: null,
        detections_count: capped.length,
        detections: capped.map((d) => ({
          label: d.label,
          confidence: d.confidence,
          bbox_norm: d.bbox_norm,
          distance_m: null,
        })),
        error_code: null,
      });
    }

    return { ok: true, status: 200, frameId, savedEvents };
  }

  function getStatus() {
    const nowMs = Date.now();
    const ageMs = lastState.receivedAtMs != null ? Math.max(0, nowMs - lastState.receivedAtMs) : null;
    let serviceState = 'offline';
    if (ageMs !== null) {
      serviceState = ageMs > OFFLINE_AFTER_MS ? 'offline' : ageMs > STALE_AFTER_MS ? 'stale' : 'online';
    }
    const settings = getAiSettings();
    return {
      configured: Boolean(config.aiIngestToken),
      simulated: false,
      state: serviceState,
      ageMs,
      staleAfterMs: STALE_AFTER_MS,
      offlineAfterMs: OFFLINE_AFTER_MS,
      accuracy: 'Not measured',
      frameId: lastState.frameId,
      frameUrl: lastState.frameId ? `/api/ai/frame?id=${encodeURIComponent(lastState.frameId)}` : null,
      widthPx: lastState.widthPx,
      heightPx: lastState.heightPx,
      modelName: lastState.modelName,
      modelVersion: lastState.modelVersion,
      modelLicense: lastState.modelLicense,
      device: lastState.device,
      deviceType: lastState.deviceType,
      inferenceFps: serviceState === 'offline' ? null : lastState.inferenceFps,
      latencyMs: serviceState === 'offline' ? null : lastState.latencyMs,
      source: lastState.source,
      timestampMs: lastState.timestampMs,
      lastUpdatedAt: lastState.receivedAtMs,
      detections: serviceState === 'offline' ? [] : lastState.detections,
      settings,
      lastError: lastState.lastError,
    };
  }

  function getFrame(frameId) {
    const targetId = frameId || lastState.frameId;
    if (!targetId) return null;
    return frameCache.get(targetId) || null;
  }

  function listEvents(filters) {
    return queryAiEvents(filters);
  }

  function getSnapshotFile(eventId) {
    const ev = getAiEventById(eventId);
    if (!ev || !ev.snapshotFile) return null;
    if (!/^[a-zA-Z0-9._-]+\.jpg$/.test(ev.snapshotFile)) return null;
    const fp = path.join(getSnapshotsDir(), ev.snapshotFile);
    if (!fs.existsSync(fp)) return null;
    return { filePath: fp, label: ev.label };
  }

  return {
    handleIngest,
    getStatus,
    getFrame,
    listEvents,
    getSnapshotFile,
  };
}
