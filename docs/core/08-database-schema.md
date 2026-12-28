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

### Table: `ai_events` (Phase 18)

Stores one row per new AI detection event (not every frame), with optional local-only snapshot filename inside `server/data/ai-snapshots/` (excluded from Git via `.gitignore`). Pruned together with `logs` in `pruneOldLogs()`.

- Columns: `id`, `event_id` (unique), `timestamp_utc`, `epoch_ms`, `label`, `summary`, `confidence`, `bbox_json`, `source`, `model_name`, `model_version`, `device`, `snapshot_file`, `session_id`.
- Indexes: `idx_ai_events_epoch`, `idx_ai_events_label`.

### Tables: `missions`, `mission_events`, `mission_readings` (Phase 19)

Managed by [server/src/missions.js](../../server/src/missions.js) inside `sentrix-logs.sqlite`.

- **`missions`:** `mission_id` (PK), `title`, `status` (`active`, `paused`, `ended`, `interrupted`), `operator_username`, `operator_role`, `started_at_ms`, `started_at_utc`, `ended_at_ms`, `ended_at_utc`, `paused_at_ms`, `paused_total_ms`, `duration_ms`, `active_duration_ms`, `is_simulated`, `end_reason`, `rover_stop_confirmed`. On startup, any open mission (`active` or `paused`) is marked `interrupted` (`end_reason = 'server_restart'`).
- **`mission_events`:** `id`, `mission_id`, `epoch_ms`, `timestamp_utc`, `event_type` (`start`, `pause`, `resume`, `end`, `interrupted`, `move_start`, `move_stop`, `estop`, `estop_reset`, `alert`, `detection`), `actor`, `summary`, `details_json`, `is_simulated`.
- **`mission_readings`:** One rover reading every `5 s` while `status = 'active'` (`mode`, `estop_latched`, `battery_voltage_v`, `battery_soc_pct`, `battery_current_a`, `motor_left_duty_pct`, `motor_right_duty_pct`, `motor_direction`, `motor_left_rpm`, `motor_right_rpm`, `ultrasonic_cm`, `ir_triggered`, `temperature_c`, `rssi_dbm`, `link_state`, `rtt_ms`, `uptime_s`, `is_simulated`). Missing/unavailable readings are stored as `NULL`, never `0`.
- Indexes: `idx_missions_started`, `idx_missions_status`, `idx_mission_events_mid`, `idx_mission_readings_mid`.

### Table: `analytics_samples` (Phase 20)

Managed by [server/src/analytics.js](../../server/src/analytics.js) inside `sentrix-logs.sqlite`. Stores one periodic rover sample every `10 s` (when telemetry is fresh) and at most one AI performance sample (`ai_fps`, `ai_latency_ms`) every `10 s` on ingest. Pruned alongside `logs` by `pruneOldLogs()`.

- Columns: `id`, `epoch_ms`, `timestamp_utc`, `stream_kind` (`'rover' | 'ai'`), `mission_id` (nullable), `is_simulated` (`0` real vs `1` simulated — kept strictly separate), `battery_voltage_v`, `battery_current_a`, `ultrasonic_cm`, `temperature_c`, `motor_left_duty_pct`, `motor_right_duty_pct`, `rtt_ms`, `uptime_s`, `ai_fps`, `ai_latency_ms`, `link_state`.
- Indexes: `idx_analytics_epoch`, `idx_analytics_sim`, `idx_analytics_mid`.

### Tables: `devices` and `firmware_history` (Phase 21)

Managed by [server/src/devices.js](../../server/src/devices.js) inside `sentrix-logs.sqlite`.

- **`devices`:** `device_id` (PK), `name`, `type` (`esp32`, `motor_driver`, `motor`, `sensor`, `camera`, `ai_computer`, `other`), `model` (`NULL` renders `Not confirmed`), `version` (`NULL` falls back to live version or `Not confirmed`), `notes`, `is_default`, `created_at_ms`, `updated_at_ms`, `updated_by`. Default 6 subsystem rows are seeded only when empty.
- **`firmware_history`:** Manual text entries only (`id`, `entry_id`, `device_id`, `device_name`, `version`, `updated_date_utc`, `notes`, `recorded_by`, `created_at_ms`). No firmware files are uploaded or stored.
- Index: `idx_fw_hist_created`.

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
