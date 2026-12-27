**Status:** Partly built *(Phase 18 software complete; accuracy and real rover-camera field evaluation still pending)*

# AI Specification

## Architecture (Phase 18)

- **Separate Python service (`ai/`):** runs outside the ESP32 motor-control loop and separate from the Node.js rover WebSocket bridge.
  - `ai/webcam_server.py`: streams the laptop webcam as MJPEG (`/stream`, `/snapshot`, `/status`, `/health`) on port `4003` (refuses browser `Origin` / `Sec-Fetch-Site` / `OPTIONS` with `403`). Swapping to a real ESP32-CAM or IP camera later requires only changing `CAMERA_URL`.
  - `ai/download_model.py`: downloads the pretrained Ultralytics nano model (`yolo26n.pt`, ~5.3 MB) **once** into `ai/models/` (gitignored).
  - `ai/detector.py`: loads the local model with `YOLO_OFFLINE=true`, reads `CAMERA_URL`, runs inference on CPU or GPU, and posts detection metadata **plus the exact checked JPEG frame** (`frame_jpeg_b64` + `frame_id` + normalized `bbox_norm` `[x, y, w, h]`) to `POST /api/ai/ingest`.
  - `ai/events.py`: tracks active object labels so one event is emitted when an object appears (re-armed after `5 s` absence) rather than every frame, and formats neutral wording (`"<label> detected"`).
- **Server ingestion & isolation (`server/src/aiService.js`):**
  - Authenticated strictly via `AI_INGEST_TOKEN` (`crypto.timingSafeEqual`, rejects session cookies, `Origin`, and `Sec-Fetch-Site`). That token **cannot** access any other HTTP endpoint or the `/ws/client` WebSocket.
  - Rejects forbidden control keys (`command`, `direction`, `speed_pct`, `lease_ms`, `control`, `estop`, `estop_reset`, `mode`, `target`, `action`, `pwm`) with HTTP `400`.
  - Sanitizes label text so wording stays neutral (`"detected"`, never `"intruder"` or `"threat"`).
  - Stores the last `5` checked frames in RAM for `/api/ai/frame?id=<frameId>`, saves one local snapshot (`DATA_DIR/ai-snapshots/<eventId>.jpg`, gitignored) per new event in SQLite (`ai_events`), and broadcasts `telemetry.ai` + optional `AI_OBJECT_DETECTED` alert (respecting Admin `alertsEnabled` and `confidenceThreshold`, default `0.50`).
  - Honest freshness states: `online` (`<= 3 s`), `stale` (`> 3 s`), `offline` (`> 6 s`).
- **Web UI (`web/src/pages/AiIntelligencePage.jsx`):**
  - Displays status, compute device (`CPU` or `GPU`), model name/version/licence (`AGPL-3.0`), FPS, latency (`ms`), source, and accuracy (**`Not measured`**).
  - Draws SVG bounding boxes **only** when the displayed image's loaded `frameId` matches the AI result's `frameId` (exact frame sync).
  - Provides date and object filters over saved detection history with clickable local snapshot previews.
  - Admin configures `confidenceThreshold` (`0.10–0.99`, default `0.50`) and `alertsEnabled` (`POST /api/settings/ai`, `403` for `Operator` / `Viewer`).
  - Opt-in Vercel Demo Mode uses clearly labelled simulated canvas data (`simulated: true`).

## Hard Safety & Privacy Rules

- AI outputs are **observations only** (`"detected"`), never proof of identity, intent, or threat.
- AI output **cannot** send movement commands or override `control.estop` / `Standby` / operator control.
- If the AI detector stops or crashes, driving and Emergency Stop continue unaffected and the UI displays `Offline`.
- No face recognition is performed. Snapshots stay on the local machine (`server/data/ai-snapshots/`) and are excluded from Git via `.gitignore`.
- Missing confidence renders `Unknown`, never `0%`.

## Current Settings & Remaining `TBD` Items

| Item | Value |
| --- | --- |
| Model | `yolo26n.pt` (Ultralytics `8.4.262`, licence `AGPL-3.0`, COCO 80 classes) |
| Runtime | Python `3.14.10`, `ai/.venv`, `torch 2.11.0+cpu`, OpenCV (`cv2 5.0.0`), `YOLO_OFFLINE=true` |
| Confidence threshold default | `0.50` (Admin-configurable `0.10–0.99`) |
| Single-event absence reset | `5.0 s` (tracker + server guard) |
| Frame sync method | Exact checked JPEG frame sent with `frame_id` + `[x, y, w, h]` `bbox_norm` |
| Accuracy (mAP / Precision / Recall) | **Not measured** |
| Snapshot storage & pruning | Local `DATA_DIR/ai-snapshots/`, pruned alongside `logsDb.pruneOldLogs()` |
| Final rover companion computer | `TBD` (see [parts-list.md](../parts-list.md)) |
| Final rover camera & mount | `TBD` (laptop webcam via `webcam_server.py` / `pretend-camera` used so far) |
