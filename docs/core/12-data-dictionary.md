**Status:** Built

# 12 — Data Dictionary

Key fields used across messages, SQLite logs, JSON stores, and UI. For every message field's exact JSON constraints and examples, see [docs/messages.md](../messages.md).

## Common Message Envelope Fields

| Field | Type | Unit / Format | Meaning |
| --- | --- | --- | --- |
| `version` | string | `"1.0"` | Protocol `MAJOR.MINOR` version |
| `type` | string | enum | Message name (e.g., `control.move`, `telemetry.battery`) |
| `seq` | integer | count (`>= 1`) | Strictly increasing per transport link session |
| `timestamp` | integer | Unix `ms` (UTC) | Sender creation time |
| `source` / `target` | string | enum | `web_app`, `server`, or `rover` |
| `request_id` | string | `8–64` chars | Links a command to its `command.ack` |

## Core Telemetry Fields

| Field | Type | Unit | Notes |
| --- | --- | --- | --- |
| `mode` | string | enum | `idle` (Standby), `manual`, `monitoring`, `assisted`, `autonomous` (future/off), `diagnostic` (in `messages.md`, unused in UI) |
| `estop_latched` | boolean | — | Software E-stop latch active |
| `physical_estop_engaged` | boolean | — | Hardware E-stop contact state (real switch `TBD`) |
| `active_lease_remaining_ms` | integer | `ms` | Remaining time on `control.move` lease (`0–500`) |
| `uptime_ms` | integer | `ms` | Time since controller boot |
| `restart_count` | integer \| null | count | Controller restarts (`null` if unknown) |
| `rssi_dbm` | integer \| null | `dBm` | Wi-Fi signal strength (`-120` to `0`) |
| `rtt_ms` | number \| null | `ms` | Round-trip ping latency |
| `voltage_v` | number \| null | `V` | Measured battery voltage |
| `current_a` | number \| null | `A` | Measured current (`null` if no current sensor) |
| `power_w` | number \| null | `W` | Measured power (`null` if no current sensor) |
| `soc_pct` | number \| null | `%` | State of charge (`null` if no valid fuel gauge) |
| `charging_state` | string \| null | enum | `charging`, `discharging`, `full`, `idle`, or `null` |
| `channels[].duty_pct` | number | `%` | Signed motor output percent (`-100` to `100`) — **never** called speed or RPM |
| `channels[].rpm` | number \| null | `rpm` | Measured wheel speed (`null` if no encoder) |
| `channels[].encoder_ticks` | integer \| null | ticks | Quadrature count (`null` if no encoder) |
| `channels[].fault` | string | enum | `none`, `overcurrent`, `overtemp`, `undervoltage`, `encoder_fault`, `stall`, `driver_fault`, `unknown` |
| `distance_m` | number \| null | `m` | Ultrasonic/range reading (`null` if invalid/faulted) |
| `detections[].confidence` | number | `0.0–1.0` | AI detection score (missing shows `Unknown`, never `0%`) |

## SQLite & JSON Store Fields

| Field | Store | Format | Meaning |
| --- | --- | --- | --- |
| `timestamp_utc` | `logs` table & CSV | ISO-8601 UTC | Single standard log time format |
| `epoch_ms` | `logs` table | Unix `ms` | Numeric sort & retention cutoff |
| `category` | `logs` table | 12-value enum | Event group (e.g., `command`, `emergency`, `operator`) |
| `part` | `logs` table | 9-value enum | Subsystem (`server`, `web_app`, `esp32`, `motors`, etc.) |
| `level` | `logs` table | `info`/`warning`/`error`/`critical` | Severity |
| `unreadCount` | `GET /api/alerts` | integer | Count of alerts with `status === "active"` |
| `maxSpeedLimitPct` | `settings.json` | integer `10–100` | Saved safe speed ceiling (default `80`) |
| `calibrationFactor` | `settings.json` | number `0.5–2.0` | Motor calibration multiplier (default `1.0`) |
| `retentionDays` | `settings.json` | integer `1–365` | Days before old SQLite logs are pruned (default `30`) |
| `tabId` | In-memory / header | `8–80` chars | Unique per-browser-tab control identifier |
| `passwordHash` | `users.json` | `scrypt$...` | Never returned by APIs or written to logs |

## Unknown vs Unavailable

- **`Unknown`:** Reading is expected/supported, but no fresh reliable value has arrived yet.
- **`Unavailable`:** Feature or sensor is not installed or not measurable on this hardware.
- **Real `0`:** Confirmed zero measurement (e.g., stopped rover `0%`). Never used as a fallback for missing data.
