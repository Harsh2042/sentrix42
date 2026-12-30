**Status:** Built

# 10 — API Specification

This file covers the **HTTP REST API** and **WebSocket endpoints** on `server/` (`http://127.0.0.1:3001`).  
For full JSON schemas of all WebSocket commands (`control.*`, `mode.set`, `system.ping`, `telemetry.request`) and telemetry streams (`telemetry.*`), see the canonical protocol doc: [docs/messages.md](../messages.md).

## HTTP Endpoints

Session cookie: `sentrix_session` (`HttpOnly; SameSite=Strict`). Unauthenticated requests to protected endpoints return `401`. Unauthorized role requests return `403`.

| Method | Path | Allowed Roles | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Server liveness and rover link status |
| `GET` | `/api/auth/status` | Public | Returns `{ initialized: boolean }` (whether an Admin exists) |
| `POST` | `/api/auth/login` | Public (rate-limited) | Checks username/password, sets session cookie |
| `POST` | `/api/auth/logout` | Any session | Destroys session, clears cookie, releases control if owned |
| `GET` | `/api/auth/me` | Any session | Current signed-in user info (`touch: false` option where applicable) |
| `POST` | `/api/auth/change-password` | Any session | Verifies current password, updates hash, revokes other sessions |
| `GET` | `/api/users` | `Admin` | Lists users (never returns `passwordHash`) |
| `POST` | `/api/users` | `Admin` | Creates user (`Admin` requires `isRoot: true` flag; API always ignores incoming `isRoot`) |
| `PATCH` / `PUT` | `/api/users/:id` | `Admin` | Updates role or disabled state (root/other-Admin protected) |
| `POST` | `/api/users/:id/reset-password` | `Admin` | Resets another user's password and revokes their sessions (root/other-Admin protected) |
| `DELETE` | `/api/users/:id` | `Admin` | Deletes user and revokes their sessions (root/other-Admin protected) |
| `GET` | `/api/sessions` | `Admin` | Lists active sessions (`user`, `browser`, `lastActivityAt`, `holdingControl`, `holdingDrive`; never exposes tokens/hashes) |
| `DELETE` | `/api/sessions/:sessionId` | `Admin` | Signs out an active session, releases control, and stops the rover (only the root Admin account can sign out another `Admin`) |
| `GET` | `/api/audit` | `Admin` | Reads recent access history (logins, failed logins, sign-outs, account & settings changes; no passwords) |
| `GET` | `/api/control/status` | Any session | Returns `owner`, `isOwner`, `sameUserOtherTab`, `movementLocked`, `maxSpeedPct`, `hardwareMaxSpeedPct` (reads `X-Sentrix-Tab-Id` or `?tabId=`) |
| `POST` | `/api/control/take` | `Admin`, `Operator` | Claims single-tab lock (requires valid `X-Sentrix-Tab-Id`; returns `400` if missing, `409` if held by another tab/user) |
| `POST` | `/api/control/release` | `Admin`, `Operator` | Releases lock (`403` if held by another tab/user); sends `control.stop` |
| `GET` | `/api/emergency/status` | Any session | Returns persisted `estopLatched`, `status`, trigger/reset info |
| `GET` | `/api/modes/history` | Any session | Returns persisted mode transitions & rejection reasons |
| `GET` | `/api/settings` | Any session | Consolidated single-source Settings view (`cameraUrl` redacted for non-Admin) + `versions` + `capabilities` |
| `POST` | `/api/settings/general` | `Admin` | Saves validated `robotName` (`2–40`), `timezone`, `hourFormat`, `dateOrder` |
| `POST` | `/api/settings/control` | `Admin` | Saves `stopTimeoutMs` (`250–500` ms int), `joystickSensitivity` (`25–150%`), `movementLock` (`MOVEMENT_LOCKED`) |
| `POST` | `/api/settings/sensors` | `Admin` | Saves ultrasonic/temperature warn & critical limits plus `distanceUnit` (`m`/`cm`) and `tempUnit` (`C`/`F`) |
| `GET` | `/api/settings/backup` | `Admin` | Downloads JSON backup of settings only (no passwords, tokens, or user accounts) |
| `POST` | `/api/settings/restore` | `Admin` | Atomically validates & restores JSON backup (rejects secret keys and out-of-range values) |
| `GET` | `/api/settings/battery` | Any session | Returns low/critical battery limits |
| `POST` | `/api/settings/battery` | `Admin` | Saves validated `0 < criticalVoltageV < lowVoltageV <= 100` |
| `GET` | `/api/settings/motors` | Any session | Returns `maxSpeedLimitPct` and `calibrationFactor` |
| `POST` | `/api/settings/motors` | `Admin` | Saves limit (`10–100` int) & calibration (`0.5–2.0`); syncs limit to rover (`403` for `Operator`/`Viewer`) |
| `GET` | `/api/alerts` | Any session | Returns `{ entries, unreadCount }` (source of truth for TopBar bell) |
| `POST` | `/api/alerts/:id/ack` | `Admin`, `Operator` | Marks alert `acknowledged` (not resolved) |
| `POST` | `/api/alerts/:id/resolve` | `Admin`, `Operator` | Marks alert `resolved` (`409` if `ESTOP_ACTIVE` while latched) |
| `GET` | `/api/logs` | `Admin`, `Operator` | Queries SQLite logs (`dateFrom`, `dateTo`, `category`, `part`, `level`, `q`) |
| `GET` | `/api/logs/export.csv` | `Admin`, `Operator` | Downloads formula-safe UTC CSV (max `5000` rows) |
| `GET` | `/api/settings/logs` | `Admin`, `Operator` | Returns `retentionDays` |
| `POST` | `/api/settings/logs` | `Admin` | Saves `retentionDays` (`1–365`) and prunes expired rows |
| `GET` | `/api/settings/camera` | Any session | Returns `{ configured, source, viewerAllowed, cameraUrl, effectiveDisplayUrl, updatedAt, updatedBy }` (`cameraUrl` returned only to `Admin`; no credentials) |
| `POST` | `/api/settings/camera` | `Admin` | Saves validated `http(s)://` `cameraUrl` (rejects embedded passwords) and `viewerAllowed` toggle |
| `GET` | `/api/camera/status` | `Admin`, `Operator` (`Viewer` if enabled) | Returns live state (`unavailable`/`connecting`/`live`/`stale`/`offline`/`error`), name, protocol, width, height, FPS, `latencyMs: null`, lastFrameAt, uptimeMs, errors (`403` for `Viewer` when disabled) |
| `GET` | `/api/camera/stream` | `Admin`, `Operator` (`Viewer` if enabled) | Server-proxied `multipart/x-mixed-replace` MJPEG stream (`401` if logged out, `403` for `Viewer` when disabled; completely separate from rover WS) |
| `GET` | `/api/camera/snapshot` | `Admin`, `Operator` | Validated single JPEG download (`403` for `Viewer` even when viewing is enabled; `401` if logged out) |
| `POST` | `/api/ai/ingest` | `AI_INGEST_TOKEN` bearer only | Dedicated ingest endpoint for Python detector (`503` if unset; `401` on cookies/`Origin`/`Sec-Fetch-Site`; `400` on forbidden control keys) |
| `GET` | `/api/ai/status` | Any session | AI service status (`online`/`stale`/`offline`), device, model/licence, FPS, latency, `accuracy: "Not measured"`, synced `frameId` & detections |
| `GET` | `/api/ai/frame` | Any session | Exact checked JPEG frame for `?id=<frameId>` |
| `GET` | `/api/ai/events` | Any session | Filtered detection history (`dateFrom`, `dateTo`, `label`) |
| `GET` | `/api/ai/events/:id/snapshot` | Any session | Local JPEG snapshot for a detection event |
| `GET` | `/api/settings/ai` | Any session | Returns `confidenceThreshold` (default `0.50`) and `alertsEnabled` |
| `POST` | `/api/settings/ai` | `Admin` | Saves validated `confidenceThreshold` (`0.10–0.99`) and `alertsEnabled` |
| `GET` | `/api/missions` | Any session | Lists active/paused mission and mission history with event/reading counts |
| `POST` | `/api/missions/start` | `Admin`, `Operator` | Starts one mission (`409` if another mission is already `active` or `paused`) |
| `GET` | `/api/missions/:id` | Any session | Full mission summary, event timeline, and 5 s telemetry readings |
| `GET` | `/api/missions/:id/export.csv` | Any session | Downloads formula-safe UTC CSV containing summary, events, readings, and `simulated` flag |
| `POST` | `/api/missions/:id/pause` | `Admin`, `Operator` | Pauses mission, stops rover, and sets mode to `standby` (keeps E-stop latched if active) |
| `POST` | `/api/missions/:id/resume` | `Admin`, `Operator` | Resumes mission without moving rover or leaving `standby` |
| `POST` | `/api/missions/:id/end` | `Admin`, `Operator` | Ends mission, stops rover, sets `standby`, and finalizes duration/stop status |
| `GET` | `/api/analytics` | Any session | Stored-data analytics (`sourceMode=simulated\|real`, `granularity=daily\|weekly`, `dateFrom`, `dateTo`, `missionId`), totals, series, buckets, mission & health reports |
| `GET` | `/api/analytics/export.csv` | `Admin`, `Operator` | Downloads formula-safe UTC CSV (`403` for `Viewer`) |
| `GET` | `/api/devices` | Any session | Lists device inventory with live status overlays (`Simulated` / `Not confirmed`) and manual firmware update history |
| `POST` | `/api/devices` | `Admin` | Adds a device record (`403` for `Operator` / `Viewer`) |
| `PUT` / `PATCH` | `/api/devices/:id` | `Admin` | Edits a device record (`403` for `Operator` / `Viewer`) |
| `DELETE` | `/api/devices/:id` | `Admin` | Removes a device record (`403` for `Operator` / `Viewer`) |
| `POST` | `/api/devices/firmware-history` | `Admin` | Adds a manual firmware history text entry (`400` on multipart/file upload keys; no firmware upload) |
| `DELETE` | `/api/devices/firmware-history/:entryId` | `Admin` | Removes a manual firmware history entry |
| `POST` | `/api/system/restart` | `Admin` | Safe restart only when rover online and fresh telemetry confirms stopped (`409` otherwise); **never clears Emergency Stop** |

## WebSocket Endpoint

- `ws://127.0.0.1:3001/ws/client?tabId=<TAB_ID>` (proxied on same origin via Vite at `ws://localhost:5173/ws/client`).
- Checks `Origin` against `ALLOWED_ORIGINS` (`403` on mismatch).
- Checks `sentrix_session` cookie (`401` on missing/expired).
- Uses close code `4401` when session expires or is revoked.
- Missing/invalid `tabId` is allowed to watch/ping/E-stop, but never owns control or drives (`isOwner = false`).

## Simulator-Only HTTP API (`pretend-rover/`, port `4001`)

Used for testing only — not present on real ESP32 hardware:

- `GET /health` or `GET /sim/status` — simulated rover state + live `leftDutyPct`, `rightDutyPct`, `commandedSpeedPct`, `direction`, `estopLatched`, `activeLeaseRemainingMs`
- `POST /sim/faults` — toggle `lowBattery`, `brokenSensor`, `lostConnection`, `weakSignal`, `irTriggered`, `cameraLost`, `aiFailed`, `motorFault`, `hasEncoders`, `hasAiInstalled`, `hasCurrentSensor`, `hasFuelGauge`, `chargingState`
- `POST /sim/drop` — temporarily drop rover WS link (`durationMs`, default `5000`)
- `POST /sim/limits` — set `maxSpeedPct` (`10–100` integer)
- `POST /sim/restart` — simulated restart when stopped

## Simulator-Only HTTP API (`pretend-camera/`, port `4002`)

Runs completely separately from `pretend-rover/` and control code (testing only — no recording, no AI):

- `GET /health` or `GET /status` — simulated camera metadata (`simulated: true`, `name`, `protocol: 'mjpeg'`, `online`, `frozen`, `width`, `height`, `fps`, `lastFrameAt`, `uptimeMs`, `error`)
- `GET /stream` — `multipart/x-mixed-replace; boundary=sentrix-frame` moving test picture with UTC time and `SIMULATED` banner
- `GET /snapshot` — single baseline JPEG frame (`503` when stopped)
- `POST /sim/control` — `{ action: 'start' | 'stop' | 'freeze' | 'unfreeze' }`
- `POST /sim/crash` — simulates a camera process crash (exits with code `1`)
