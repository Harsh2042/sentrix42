**Status:** Built

# 09 — Backend Architecture

The backend lives in `server/` (Node.js ES Modules, zero external web framework — uses built-in `node:http`, `node:crypto`, `node:sqlite`, plus `ws`).

## Module Map (`server/src/`)

| File | Responsibility |
| --- | --- |
| `index.js` | HTTP server, REST routes, WebSocket upgrade/auth, client WS handling, single-tab `controlOwner`, upstream `ROVER_URL` client with auto-reconnect, speed-limit sync, safe restart, telemetry relay |
| `config.js` | Reads env vars (`HOST`, `PORT`, `WS_PATH`, `ROVER_URL`, `ROVER_MAX_SPEED_PCT`, `DATA_DIR`, session timeouts, `COOKIE_SECURE`, `ALLOWED_ORIGINS`) |
| `protocol.js` | Envelope validator/builder, version `"1.0"` check, `4096 B` size cap, `FORBIDDEN_FIELD` scan, command & telemetry type lists |
| `auth.js` | User store (`users.json`), `scrypt` hashing + constant-time verify, dummy hash for unknown users, rate limit (5 failures / 60 s per IP+username), in-memory sessions, cookie formatting, `WS_ROLE_PERMISSIONS` matrix |
| `setup-admin.js` | Interactive (or env-fed) CLI command (`npm run setup-admin`) to create the first Admin with no default password |
| `emergency.js` | Persistent software E-stop latch (`emergency-state.json`): `idle`, `stop_sent`, `stopped`, `unconfirmed` |
| `alerts.js` | Persistent alert store (`alerts.json`, max 200), `unreadCount`, acknowledge/resolve rules (blocks resolving active `ESTOP_ACTIVE` while latched) |
| `modeHistory.js` | Persistent operating-mode change & rejection history (`mode-history.json`, max 100) |
| `settings.js` | Persistent validated settings (`settings.json`) for battery cutoffs, motor max speed limit + calibration factor, and SQLite log retention |
| `logsDb.js` | SQLite WAL logger (`sentrix-logs.sqlite`), secret redaction regex, filtering, pruning, formula-safe CSV export |
| `audit.js` | Append-only `audit.jsonl` writer with mirror hook into SQLite |

## Key Backend Flows

- **Upstream rover link:** Connects to `config.roverUrl` (`ws://127.0.0.1:4001/ws/rover` default), sends `1 s` heartbeat pings, marks dead after `2.5 s`, reconnects with backoff `1–5 s`. Syncs saved speed limit to `/sim/limits` on connect and when updated.
- **Control safety:** Validates role, then checks `isTabControlOwner(tokenHash, tabId)` (except `control.estop`, which bypasses both lock and mode checks). Never replays commands on reconnect.
- **Session sweep:** Periodic timer drops expired idle/max-age sessions (`4401`) and auto-releases `controlOwner` if owned by a revoked session.
- **Safe restart (`POST /api/system/restart`):** Admin/Operator only. Requires rover online **and** fresh (`<= 2000 ms`) numeric `commanded_speed_pct === 0` **and** `active_lease_remaining_ms === 0`; returns `409` if moving, missing, or stale.
- **Clean shutdown:** Closes SQLite DB and sockets cleanly.
