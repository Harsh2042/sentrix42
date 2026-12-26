**Status:** Built

# 08 — Database Schema

All persistent data lives inside `server/data/` (controlled by `DATA_DIR` env var; ignored by Git via `.gitignore`). The project uses **one SQLite database** for logs plus **six JSON/JSONL files** for state, config, users, and audit entries.

## 1. SQLite Database (`sentrix-logs.sqlite`)

Created and managed by [server/src/logsDb.js](../../server/src/logsDb.js) using Node's built-in `node:sqlite` (`PRAGMA journal_mode = WAL`).

### Table: `logs`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `INTEGER` | NO | `PRIMARY KEY AUTOINCREMENT` |
| `timestamp_utc` | `TEXT` | NO | ISO-8601 UTC string (e.g., `2026-12-26T16:39:06.357Z`) |
| `epoch_ms` | `INTEGER` | NO | Unix epoch milliseconds (used for sorting & pruning) |
| `category` | `TEXT` | NO | One of 12 categories (`lifecycle`, `connection`, `mode`, `command`, `reply`, `emergency`, `operator`, `sensor`, `battery`, `camera`, `ai`, `firmware`) |
| `part` | `TEXT` | NO | One of 9 parts (`server`, `web_app`, `esp32`, `motors`, `sensors`, `battery`, `camera`, `ai`, `network`) |
| `source` | `TEXT` | NO | Short sender label (max 48 chars, redacted) |
| `level` | `TEXT` | NO | `info`, `warning`, `error`, `critical` |
| `description` | `TEXT` | NO | Short event summary (max 300 chars, secrets redacted) |
| `session_id` | `TEXT` | YES | Link session ID (e.g., `rover-link-2`), max 64 chars |

### Indexes

- `idx_logs_epoch` on `logs(epoch_ms DESC)`
- `idx_logs_cat` on `logs(category)`
- `idx_logs_part` on `logs(part)`
- `idx_logs_level` on `logs(level)`

### Retention & Pruning

- `pruneOldLogs()` deletes rows where `epoch_ms < now - retentionDays * 86400000`.
- Default `retentionDays` is `30` (Admin can set `1–365` days).

## 2. File-Based Stores in `server/data/`

| File | Owner Module | Shape / Key Fields |
| --- | --- | --- |
| `users.json` | `server/src/auth.js` | Array of users: `id`, `username`, `role`, `passwordHash` (`scrypt$...`), `createdAt`, `passwordChangedAt`, `disabled` |
| `emergency-state.json` | `server/src/emergency.js` | Single object: `estopLatched`, `status`, `triggeredBy`, `triggeredRole`, `triggeredAt`, `confirmedAt`, `reason`, `note`, `lastResetBy`, `lastResetRole`, `lastResetAt` |
| `alerts.json` | `server/src/alerts.js` | `{ entries: [...] }` capped at `200` alerts (`id`, `title`, `level`, `category`, `code`, `description`, `source`, `status`, timestamps, ack/resolve actors) |
| `mode-history.json` | `server/src/modeHistory.js` | `{ entries: [...] }` capped at `100` transitions (`id`, `timestamp`, `epochMs`, `username`, `role`, `fromMode`, `toMode`, `status`, `errorCode`, `reason`, `source`) |
| `settings.json` | `server/src/settings.js` | `{ battery: { lowVoltageV, criticalVoltageV, ... }, motors: { maxSpeedLimitPct, calibrationFactor, ... }, logs: { retentionDays, ... } }` |
| `audit.jsonl` | `server/src/audit.js` | Append-only JSON lines: `timestamp`, `epochMs`, `event`, `username`, `role`, `channel`, `action`, `reason`, `ip` (mirrored into SQLite `logs`) |

## In-Memory Only (Not Persisted)

- Active sessions map (`sessions` in `auth.js`, keyed by SHA-256 hash of opaque cookie token). Cleared on server restart.
- Current control owner (`controlOwner` in `index.js`: `userId`, `username`, `role`, `tokenHash`, `tabId`, `acquiredAt`).
- Latest telemetry cache (`latestTelemetry`, `latestTelemetryAt`) and pending command ACKs (`pendingRequests`).

## Note

All JSON writes use atomic write-to-`.tmp` then rename (`fs.renameSync`) to avoid half-written files.
