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
| `POST` | `/api/users` | `Admin` | Creates user (`Admin`, `Operator`, or `Viewer`) |
| `GET` | `/api/audit` | `Admin` | Reads recent entries from `audit.jsonl` |
| `GET` | `/api/control/status` | Any session | Returns `owner`, `isOwner`, `sameUserOtherTab`, `movementLocked`, `maxSpeedPct`, `hardwareMaxSpeedPct` (reads `X-Sentrix-Tab-Id` or `?tabId=`) |
| `POST` | `/api/control/take` | `Admin`, `Operator` | Claims single-tab lock (requires valid `X-Sentrix-Tab-Id`; returns `400` if missing, `409` if held by another tab/user) |
| `POST` | `/api/control/release` | `Admin`, `Operator` | Releases lock (`403` if held by another tab/user); sends `control.stop` |
| `GET` | `/api/emergency/status` | Any session | Returns persisted `estopLatched`, `status`, trigger/reset info |
| `GET` | `/api/modes/history` | Any session | Returns persisted mode transitions & rejection reasons |
| `GET` | `/api/settings/battery` | Any session | Returns low/critical battery limits |
| `POST` | `/api/settings/battery` | `Admin` | Saves validated `0 < criticalVoltageV < lowVoltageV <= 100` |
| `GET` | `/api/settings/motors` | Any session | Returns `maxSpeedLimitPct` and `calibrationFactor` |
| `POST` | `/api/settings/motors` | `Admin`, `Operator` | Saves limit (`10–100` int) & calibration (`0.5–2.0`); syncs limit to rover |
| `GET` | `/api/alerts` | Any session | Returns `{ entries, unreadCount }` (source of truth for TopBar bell) |
| `POST` | `/api/alerts/:id/ack` | `Admin`, `Operator` | Marks alert `acknowledged` (not resolved) |
| `POST` | `/api/alerts/:id/resolve` | `Admin`, `Operator` | Marks alert `resolved` (`409` if `ESTOP_ACTIVE` while latched) |
| `GET` | `/api/logs` | `Admin`, `Operator` | Queries SQLite logs (`dateFrom`, `dateTo`, `category`, `part`, `level`, `q`) |
| `GET` | `/api/logs/export.csv` | `Admin`, `Operator` | Downloads formula-safe UTC CSV (max `5000` rows) |
| `GET` | `/api/settings/logs` | `Admin`, `Operator` | Returns `retentionDays` |
| `POST` | `/api/settings/logs` | `Admin` | Saves `retentionDays` (`1–365`) and prunes expired rows |
| `POST` | `/api/system/restart` | `Admin`, `Operator` | Safe restart only when rover online and fresh telemetry confirms stopped (`409` otherwise) |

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
