# Sentrix 2 — Message Protocol Specification (Phase 1)

> **Scope:** Phase 1 protocol contract only (no application code). Defines all JSON control commands, command acknowledgments, and telemetry readings exchanged between the **web app**, **server**, and **rover**.
>
> **Status:** Draft — hardware-specific limits marked `TBD` pending final selections in [parts-list.md](./parts-list.md).

---

## 1. Architecture & Message Flow

All control and telemetry messages travel over a JSON control channel (exact transport `TBD`, e.g., WebSocket over TLS / WSS between web app and server; persistent encrypted TCP/WebSocket or UART-bridged link between server and rover). Camera video frames **never** travel inside JSON messages; they use a separate media stream (`telemetry.camera` reports metadata only).

```mermaid
flowchart LR
    W["Web App (web_app)"]
    S["Server (server)"]
    R["Rover (rover: ESP32 + optional AI computer)"]
    M["Separate Media Stream (video frames only)"]

    W -- "commands (control.*, mode.set, system.ping, telemetry.request)" --> S
    S -- "validated commands" --> R
    R -- "command.ack + telemetry.*" --> S
    S -- "command.ack + telemetry.*" --> W
    R -. "video stream (not JSON)" .-> M
    M -. "live feed" .-> W
```

### Participants (`source` / `target`)

| Identifier | Role |
| --- | --- |
| `web_app` | Operator browser UI (sends commands, receives acks & telemetry) |
| `server` | Relay, validation, auth/session boundary, single-controller arbitrator, logging, alert aggregation |
| `rover` | Onboard system (ESP32 low-level controller and, when installed, onboard AI computer behind the rover gateway) |

---

## 2. Core Protocol Rules

All participants **MUST** enforce these rules. Any message violating a rule **MUST** be rejected (for commands) or dropped with an alert/counter increment (for malformed telemetry).

### 2.1 Every Command Is Accepted or Rejected

- Every command **MUST** receive exactly one terminal `command.ack` message referencing the command's `request_id` with `status: "accepted"` or `status: "rejected"`.
- **Two-hop resolution:**
  - If the `server` fails validation (envelope, version, size, sequence, auth, controller lock, forbidden fields, or `rover` offline), the `server` immediately responds with `command.ack` (`status: "rejected"`, `source: "server"`).
  - Otherwise, the `server` forwards the command to the `rover`. The `rover` validates and responds with `command.ack` (`accepted` or `rejected`, `source: "rover"`), which the `server` relays back to the `web_app` preserving the original `request_id`.
  - Exception for `control.estop`: if the rover is unreachable, the server **MUST** still latch server-side E-stop state, raise a critical alert, and reply with `status: "rejected"`, `error_code: "ROVER_OFFLINE"`, and `result: { "server_estop_latched": true }` so the operator knows the rover did **not** confirm receipt.
- **No silent drops / timeouts:** A sender that does not receive `command.ack` within the command timeout **MUST** treat the command as **failed/unconfirmed** (never assumed accepted).
  - Recommended timeouts: `250 ms` (`control.move`, `control.stop`), `500 ms` (`control.estop`), `1000 ms` (`control.estop_reset`, `mode.set`, `system.ping`, `telemetry.request`).
- **Strict schema:** Unknown/unexpected JSON fields **MUST** be rejected with `INVALID_PAYLOAD` (or `FORBIDDEN_FIELD` if credential-like).

### 2.2 Message Version

- Every message **MUST** include `"version"` as a `"MAJOR.MINOR"` string. Current version: `"1.0"`.
- **Major mismatch** (e.g., `"2.0"` received by a `"1.x"` node): **MUST** be rejected with `UNSUPPORTED_VERSION`.
- **Minor mismatch** (e.g., `"1.1"` received by a `"1.0"` node): additive optional fields may only be introduced in minor bumps; unknown fields are still rejected unless both endpoints advertise compatibility for that minor version during session handshake.
- Missing or non-string `version`: rejected with `INVALID_PAYLOAD`.

### 2.3 Maximum Message Size

- **Hard maximum (all JSON messages):** `4096` bytes (`4 KiB`) measured as serialized UTF-8 payload length.
- **Recommended soft limit for rover-bound commands:** `1024` bytes (`1 KiB`) to keep ESP32 receive buffers small and predictable.
- Any message exceeding `4096` bytes **MUST** be rejected with `MESSAGE_TOO_LARGE` before full schema processing (and counted on the server/rover metrics).
- Binary blobs, images, base64 video frames, audio streams, and raw ML tensors **MUST NOT** be sent in JSON messages.

### 2.4 Sequence Number (`seq`)

- Every message **MUST** include `"seq"`: a strictly increasing unsigned integer per **sender-to-receiver transport session** (independent counters for `web_app → server`, `server → web_app`, `server → rover`, and `rover → server`).
- Allowed range: `1` to `9007199254740991` (`2^53 - 1`, IEEE-754 safe integer), starting at `1` upon each new session/reconnect. Sequence numbers **MUST NOT** be reused within a session.
- **Command handling:**
  - `seq == last_accepted_seq` → rejected with `DUPLICATE_SEQ` (prevents replay/double execution).
  - `seq < last_accepted_seq` → rejected with `OUT_OF_ORDER_SEQ` (no replay of stale commands).
  - Note: `seq` enforces per-link ordering and replay protection; `request_id` uniquely correlates each command to its `command.ack`.
- **Telemetry handling:** Gaps in `seq` are permitted on lossy links and tracked for packet-loss estimation (`telemetry.network.packet_loss_pct`). Out-of-order telemetry (`seq <= last_seq`) is discarded so UI state never rolls backward.

### 2.5 No Passwords or Secrets in Messages

- Messages **MUST NOT** contain passwords, Wi-Fi PSKs/passphrases, API keys, bearer/JWT tokens, cookies, private keys, PINs, or signed URL secrets in **any** field (including `payload`, `note`, `message`, `stream_ref`, or error text).
- Authentication and encryption **MUST** happen at the transport/connection layer (e.g., TLS + out-of-band/handshake session auth), never inside control or telemetry payloads.
- If a receiver detects credential-bearing keys (e.g., `password`, `passwd`, `pwd`, `secret`, `token`, `api_key`, `wifi_psk`, `authorization`, `private_key`) anywhere in a message, it **MUST** reject the message with `FORBIDDEN_FIELD` and **MUST NOT** log the field value.
- Server and rover logs **MUST** sanitize/redact unexpected fields before writing to disk.

### 2.6 Safety, Lease, and Authority Rules

- **Dead-man lease (`control.move`):** Every `control.move` grants a bounded motion lease (`lease_ms`, min `250` ms, default `300` ms, hard max `500` ms). If the lease expires without a fresh valid `control.move`, the rover **MUST** immediately cut drive output / brake to zero and emit `telemetry.alerts` with `code: "LEASE_EXPIRED"`.
- **E-stop priority:** Any signed-in user (`Admin`, `Operator`, or `Viewer`), including a locked second tab, may trigger `control.estop`. It overrides all other commands, bypasses `mode` checks and single-controller locking (`NOT_CONTROLLER` does **not** block it), and is exempt from normal rate limiting. Software E-stop latches until `control.estop_reset` succeeds. Only `Operator` or `Admin` can reset it (`Viewer` is rejected with `UNAUTHORIZED`).
- **Physical E-stop supremacy:** A physical hardware E-stop switch cuts motor power independently of ESP32/software. Software `control.estop_reset` **MUST** be rejected with `PHYSICAL_ESTOP_ENGAGED` while the physical switch is engaged.
- **Single active controller:** At most one `web_app` session holds motion/mode control authority at a time (arbitrated by `server`). Other observers may view telemetry, send `system.ping` / `telemetry.request`, and trigger `control.estop`.
- **Freshness (`timestamp`):** `timestamp` is UTC Unix epoch time in **milliseconds** (integer). Commands other than `control.estop` whose timestamp is stale (default `> 1000 ms` old for `control.move`, `> 5000 ms` for other commands) are rejected with `STALE_COMMAND`; timestamps `> 2000 ms` in the future are rejected with `FUTURE_TIMESTAMP`. If the rover's clock is unsynced (`clock_synced: false`), the rover uses its monotonic lease timer for safety and relies on server freshness checks.
- **Mode transition safety:** Changing mode via `mode.set` immediately stops motors and cancels any active `control.move` lease.
- **Configured speed limit (firmware + server):** Both the server and rover firmware **MUST** enforce the saved safe speed/output limit (always `<=` the hardware maximum). Any `control.move` whose `speed_pct` exceeds the saved limit **MUST** be rejected with `INVALID_RANGE` — never silently clamped or executed. The UI slider must also stop at the saved limit.

### 2.7 Rover Link Authentication & Single-Connection Rule

- **Secret token on HTTP Upgrade handshake:** The server sends `Authorization: Bearer <ROVER_AUTH_TOKEN>` (plus `X-Rover-Token: <ROVER_AUTH_TOKEN>` for `links2004/WebSockets` ESP32 compatibility, because that library intercepts `Authorization` internally for Basic auth only) when opening the WebSocket connection to `ROVER_URL`. The token **MUST NEVER** appear inside JSON message payloads (`FORBIDDEN_FIELD`).
- **Constant-time check (`HTTP 401`):** Real ESP32 firmware **MUST** always require a non-empty `ROVER_AUTH_TOKEN` (stored in gitignored `firmware/include/secrets.h`) and reject missing or wrong tokens with `401 Unauthorized` before upgrading the socket. `pretend-rover` enforces the same check whenever `ROVER_AUTH_TOKEN` is set or when binding to a non-loopback host.
- **Single rover connection (`HTTP 409`):** A rover (real ESP32 or `pretend-rover`) allows **only one active WebSocket connection at a time**. If a second client tries to connect while a link is already active, the rover **MUST** reject the new client (`HTTP 409 Conflict`, or immediate disconnect without affecting the active session) and **MUST NOT** drop the existing authorized server, reset `seq`, or trigger a motion glitch.
- **One `Simulated` setting (`ROVER_SIMULATED`):** The server's `ROVER_SIMULATED` setting (defaulting to `true` only for loopback `ROVER_URL`) is the single source of truth for SQLite `is_simulated`, `/api/sim/*` fault access, and the web UI's **`Simulated`** badges (sent to the browser via `/api/emergency/status`, `/health`, and server `telemetry.network.simulated`).

---

## 3. Common Message Envelope

### 3.1 Envelope Schema

| Field | Type | Required | Allowed Values | Unit | Description |
| --- | --- | --- | --- | --- | --- |
| `version` | string | Yes | `"1.0"` | — | Protocol version (`MAJOR.MINOR`) |
| `type` | string | Yes | See Sections 4–6 | — | Dot-namespaced message type |
| `seq` | integer | Yes | `1` to `9007199254740991` | count | Strictly increasing per sender-link session |
| `timestamp` | integer | Yes | `>= 0` (UTC Unix epoch) | `ms` | Sender wall-clock time when created (0 only if rover clock unsynced prior to sync) |
| `source` | string | Yes | `"web_app"`, `"server"`, `"rover"` | — | Sending component |
| `target` | string | Yes | `"web_app"`, `"server"`, `"rover"` | — | Intended destination component |
| `request_id` | string | Commands & `command.ack` (optional on requested telemetry) | Regex `^[a-zA-Z0-9_-]{8,64}$` | — | Unique ID correlating a command to its `command.ack` (and optional `telemetry.request` responses) |
| `payload` | object | Yes | Schema defined per `type` | — | Message-specific body (`{}` if none) |

---

## 4. Command Response Envelope (`command.ack`)

Every command receives a `command.ack` indicating whether it was **accepted** or **rejected**.

- **Direction:** `server → web_app`, `rover → server` (relayed as `rover → web_app` via server, or `server → web_app` on server-side rejection)
- **Frequency:** Exactly once per received command (event-driven).

### Examples

**Accepted:**

```json
{
  "version": "1.0",
  "type": "command.ack",
  "seq": 42,
  "timestamp": 1798283551018,
  "source": "rover",
  "target": "web_app",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000001",
  "payload": {
    "command_type": "control.move",
    "status": "accepted",
    "error_code": null,
    "error_message": null,
    "result": {
      "applied_direction": "forward",
      "applied_speed_pct": 40,
      "lease_expires_at": 1798283551318
    }
  }
}
```

**Rejected:**

```json
{
  "version": "1.0",
  "type": "command.ack",
  "seq": 43,
  "timestamp": 1798283551120,
  "source": "rover",
  "target": "web_app",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000099",
  "payload": {
    "command_type": "control.move",
    "status": "rejected",
    "error_code": "ESTOP_ACTIVE",
    "error_message": "Motion rejected while software E-stop is latched.",
    "result": null
  }
}
```

### Fields

| Field | Type | Required | Allowed Values | Unit | Notes |
| --- | --- | --- | --- | --- | --- |
| `request_id` (envelope) | string | Yes | Echoed command `request_id` | — | Exact match to originating command |
| `payload.command_type` | string | Yes | Any command `type` (Section 5) | — | Type of command being answered |
| `payload.status` | string | Yes | `"accepted"`, `"rejected"` | — | Terminal decision |
| `payload.error_code` | string \| null | Yes | `null` if accepted; registry code (Section 7) if rejected | — | Machine-readable failure reason |
| `payload.error_message` | string \| null | Yes | `null` if accepted; UTF-8 text (`<= 200` chars, no secrets) if rejected | — | Human-readable summary |
| `payload.result` | object \| null | Yes | Command-specific object or `null` | — | Confirmation details (e.g., `lease_expires_at`, echoed `nonce`) |

---

## 5. Commands

> Note on `control.move`: The required identifiers `request_id` and `timestamp` live in the common envelope; `direction`, `speed_pct`, and `lease_ms` live in `payload`. All five fields are required on every `control.move` message.

### 5.1 `control.move`

Commands rover motion for a bounded dead-man lease (`lease_ms`, default `300` ms).

- **Direction:** `web_app → server → rover`
- **How often it is sent:** Every `100 ms` (`10 Hz`) continuously while the operator commands movement; not sent when idle. Max accepted rate: `20 Hz` (bursts above limit rejected with `RATE_LIMITED`). With `lease_ms: 300`, the rover tolerates up to 2 missed frames before auto-stopping.
- **Prerequisites:** `mode` is `"manual"` or `"assisted"`, `estop_latched == false`, `physical_estop_engaged == false`, movement lock is off, caller holds control authority, battery not critical.

#### Example

```json
{
  "version": "1.0",
  "type": "control.move",
  "seq": 101,
  "timestamp": 1798283551000,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000001",
  "payload": {
    "direction": "forward",
    "speed_pct": 40,
    "lease_ms": 300
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` (unique per command) | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` (must be within freshness window) | `ms` |
| `direction` | payload | string | Yes | `"forward"`, `"backward"`, `"left"`, `"right"`, `"pivot_left"`, `"pivot_right"` | — |
| `speed_pct` | payload | number | Yes | `0` to saved safe limit (`<= 100`; values above saved limit rejected with `INVALID_RANGE` by server and firmware; `0` = zero-velocity hold, prefer `control.stop` to halt) | `%` of configured max safe speed (linear `m/s` mapping `TBD`) |
| `lease_ms` | payload | integer | Yes | `250` to `500` (recommended default: `300`) | `ms` |

> Note: Whether `left`/`right` execute arc turns and whether `pivot_left`/`pivot_right` spin in place depends on the final drivetrain (`TBD` in [parts-list.md](./parts-list.md)). If the drivetrain does not support pivoting, `pivot_left`/`pivot_right` are rejected with `UNSUPPORTED_DIRECTION`.

#### Error Codes

`INVALID_PAYLOAD`, `INVALID_DIRECTION`, `INVALID_RANGE`, `INVALID_LEASE`, `UNSUPPORTED_DIRECTION`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `NOT_CONTROLLER`, `MOVEMENT_LOCKED`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, `RATE_LIMITED`, `INVALID_MODE`, `ESTOP_ACTIVE`, `PHYSICAL_ESTOP_ENGAGED`, `BATTERY_CRITICAL`, `FAULT_ACTIVE`, `MOTOR_FAULT`, `ROVER_OFFLINE`, `ROVER_BUSY`.

*(Accepted `command.ack.payload.result`: `{ "applied_direction": string, "applied_speed_pct": number, "lease_expires_at": integer }` in Unix `ms`.)*

---

### 5.2 `control.stop`

Performs an immediate controlled stop, sets motor output to zero, and cancels any active `control.move` lease. Does **not** latch E-stop.

- **Direction:** `web_app → server → rover` (also originatable by `server → rover` on link/safety triggers)
- **How often it is sent:** On demand (operator releases control, presses Stop, or before mode change). Exempt from `control.move` rate limiting; prioritized ahead of queued `control.move` commands.

#### Example

```json
{
  "version": "1.0",
  "type": "control.stop",
  "seq": 102,
  "timestamp": 1798283551400,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000002",
  "payload": {
    "reason": "operator_release",
    "brake_mode": "active_brake"
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` | `ms` |
| `reason` | payload | string | Yes | `"operator_release"`, `"operator_button"`, `"mode_change"`, `"lease_expired"`, `"link_loss"`, `"obstacle_detected"`, `"other"` | — |
| `brake_mode` | payload | string | No (default `"active_brake"`) | `"active_brake"`, `"coast"` | — |

#### Error Codes

`INVALID_PAYLOAD`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `NOT_CONTROLLER`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, `ROVER_OFFLINE`.

*(Accepted `result`: `{ "stopped": true, "brake_mode": string, "lease_cancelled": boolean }`. Note: `control.stop` is still accepted while `estop_latched == true` as a safe no-op confirmation keeping outputs disabled.)*

---

### 5.3 `control.estop`

Software emergency stop. Immediately cuts/disables motor drive output, cancels any active lease, and latches `estop_latched = true` until `control.estop_reset` succeeds. Does **not** replace the physical hardware E-stop.

- **Direction:** `web_app → server → rover` or `server → rover` (any signed-in user — `Admin`, `Operator`, or `Viewer` — including a locked second tab, may trigger)
- **How often it is sent:** On demand on emergency trigger; never rate-limited; never blocked by `NOT_CONTROLLER`, `INVALID_MODE`, or stale wall-clock timestamp (only replay `DUPLICATE_SEQ` / `OUT_OF_ORDER_SEQ` applies).
- **Special failure behavior:** If the rover cannot be reached, the server latches `server_estop_latched = true`, raises a critical `telemetry.alerts` event, and replies `status: "rejected"`, `error_code: "ROVER_OFFLINE"`, `result: { "server_estop_latched": true }`.

#### Example

```json
{
  "version": "1.0",
  "type": "control.estop",
  "seq": 103,
  "timestamp": 1798283551800,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000003",
  "payload": {
    "reason": "operator_estop",
    "note": "Obstacle entered path"
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` | `ms` |
| `reason` | payload | string | Yes | `"operator_estop"`, `"collision_risk"`, `"runaway_detected"`, `"thermal_fault"`, `"battery_fault"`, `"comm_loss"`, `"watchdog_trip"`, `"other"` | — |
| `note` | payload | string \| null | No | Free text, `<= 128` chars, **no secrets/credentials** | — |

#### Error Codes

`INVALID_PAYLOAD`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `ROVER_OFFLINE`.

*(Accepted `result`: `{ "estop_latched": true, "physical_estop_engaged": boolean, "motors_disabled": true }`.)*

---

### 5.4 `control.estop_reset`

Clears a software-latched E-stop **only** when all safety preconditions are satisfied (physical E-stop released, no active critical fault, battery safe, caller is `Operator` or `Admin` and holds control or control is unclaimed, `confirm: true`). `Viewer` is strictly rejected with `UNAUTHORIZED`. Transitions rover to `"standby"` mode (never directly resumes `"manual"` or `"autonomous"` motion).

- **Direction:** `web_app → server → rover`
- **How often it is sent:** On demand manually by authorized controller only. Never auto-sent or auto-retried. Minimum cooldown between attempts: `2000 ms` (excess rejected with `RESET_COOLDOWN`).

#### Example

```json
{
  "version": "1.0",
  "type": "control.estop_reset",
  "seq": 104,
  "timestamp": 1798283560000,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000004",
  "payload": {
    "confirm": true,
    "reason": "Path cleared and rover inspected"
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` | `ms` |
| `confirm` | payload | boolean | Yes | Must be `true` (if `false`, rejected) | — |
| `reason` | payload | string \| null | No | Free text, `<= 128` chars, **no secrets/credentials** | — |

#### Error Codes

`INVALID_PAYLOAD`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `NOT_CONTROLLER`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, `CONFIRM_REQUIRED`, `ESTOP_NOT_ACTIVE`, `PHYSICAL_ESTOP_ENGAGED`, `FAULT_ACTIVE`, `BATTERY_CRITICAL`, `RESET_COOLDOWN`, `ROVER_OFFLINE`.

*(Accepted `result`: `{ "estop_latched": false, "mode": "standby" }`.)*

---

### 5.5 `mode.set`

Switches the rover operating mode. Any accepted mode change immediately halts motion and cancels any active `control.move` lease. E-stop state cannot be entered or cleared via `mode.set` (use `control.estop` / `control.estop_reset`).

- **Direction:** `web_app → server → rover`
- **How often it is sent:** On demand when changing operating mode. Max rate: `2 Hz` (`RATE_LIMITED` above).

#### Allowed Mode Transitions

| Mode | Purpose | Allowed When |
| --- | --- | --- |
| `standby` | Armed/standby, no movement (default startup mode) | Allowed from any mode when E-stop is not latched |
| `manual` | Direct operator control via `control.move` | E-stop not latched, no critical fault, battery above cutoff |
| `monitoring` | Camera and sensors active, no movement | E-stop not latched |
| `assisted` | Shows sensor and AI information; operator still drives via `control.move` | E-stop not latched, sensors healthy, battery above cutoff |
| `emergency` *(via `estop_latched: true`)* | All movement and mode changes rejected until confirmed reset | Entered via `control.estop` (not `mode.set`); cleared via `control.estop_reset` by `Operator` or `Admin` |
| `diagnostic` | Bench/health checks (no movement; kept in code and docs) | E-stop not latched |
| `autonomous` | Future only — currently disabled (`MODE_TRANSITION_DENIED`) | Disabled until future phase |

#### Example

```json
{
  "version": "1.0",
  "type": "mode.set",
  "seq": 105,
  "timestamp": 1798283565000,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000005",
  "payload": {
    "mode": "manual",
    "reason": "Operator taking control"
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` | `ms` |
| `mode` | payload | string | Yes | `"standby"`, `"manual"`, `"monitoring"`, `"assisted"`, `"diagnostic"`, `"autonomous"` (future only / disabled). *(`emergency` is entered via `control.estop` / `estop_latched: true`, not `mode.set`.)* | — |
| `reason` | payload | string \| null | No | Free text, `<= 128` chars, **no secrets/credentials** | — |

#### Error Codes

`INVALID_PAYLOAD`, `INVALID_MODE`, `MODE_TRANSITION_DENIED`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `NOT_CONTROLLER`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, `RATE_LIMITED`, `ESTOP_ACTIVE`, `PHYSICAL_ESTOP_ENGAGED`, `BATTERY_CRITICAL`, `FAULT_ACTIVE`, `AI_UNAVAILABLE`, `SENSOR_FAULT`, `ROVER_OFFLINE`.

*(Accepted `result`: `{ "previous_mode": string, "active_mode": string }`.)*

---

### 5.6 `system.ping`

Liveness, round-trip time (RTT), and clock-offset check. Always receives a `command.ack` with echoed `nonce`, responder uptime, and responder timestamp.

- **Direction:** `web_app → server`, `web_app → server → rover`, or `server → rover`
- **How often it is sent:** Every `1000 ms` (`1 Hz`) per active link, plus on demand for diagnostics. Max rate: `5 Hz` per session (`RATE_LIMITED` above).

#### Example

```json
{
  "version": "1.0",
  "type": "system.ping",
  "seq": 106,
  "timestamp": 1798283566000,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000006",
  "payload": {
    "nonce": "pg_9f8e7d6c"
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` | `ms` |
| `nonce` | payload | string | Yes | Regex `^[a-zA-Z0-9_-]{4,32}$` (non-secret correlation token) | — |

#### Error Codes

`INVALID_PAYLOAD`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `RATE_LIMITED`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, `ROVER_OFFLINE`.

*(Accepted `result`: `{ "echo_nonce": string, "responder_timestamp": integer, "responder_uptime_ms": integer }` — units: `ms`.)*

---

### 5.7 `telemetry.request`

Requests an immediate snapshot of one or more telemetry reading streams (e.g., on page load, reconnect, or diagnostic refresh). On acceptance, the target replies with `command.ack` (`accepted`) and immediately emits each requested `telemetry.<stream>` message carrying the matching `request_id`.

- **Direction:** `web_app → server`, `web_app → server → rover`, or `server → rover`
- **How often it is sent:** On demand (reconnect, initial UI load, manual refresh). Not used for continuous polling — continuous readings are pushed automatically. Max rate: `2 Hz` per session (`RATE_LIMITED` above).

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.request",
  "seq": 107,
  "timestamp": 1798283567000,
  "source": "web_app",
  "target": "rover",
  "request_id": "cmd-0193f4b2-7c1e-7a00-8b2d-000000000007",
  "payload": {
    "streams": ["system", "battery", "motors", "alerts"],
    "max_age_ms": 0
  }
}
```

#### Fields, Allowed Values & Units

| Field | Location | Type | Required | Allowed Values | Unit |
| --- | --- | --- | --- | --- | --- |
| `request_id` | envelope | string | Yes | `^[a-zA-Z0-9_-]{8,64}$` | — |
| `timestamp` | envelope | integer | Yes | UTC Unix epoch `>= 0` | `ms` |
| `streams` | payload | array of strings | Yes | Non-empty, unique items from: `"system"`, `"network"`, `"battery"`, `"motors"`, `"sensors"`, `"camera"`, `"ai"`, `"alerts"`; or shorthand `["all"]` alone | — |
| `max_age_ms` | payload | integer | No (default `0`) | `0` to `60000` (`0` = request fresh sample if available) | `ms` |

> If a requested stream name is valid but its hardware is offline/not installed, `telemetry.request` is still `accepted` and the emitted reading reports `status: "unavailable"` with `null` measurements. Invalid or duplicate stream names reject the command with `INVALID_STREAM`.

#### Error Codes

`INVALID_PAYLOAD`, `INVALID_STREAM`, `INVALID_RANGE`, `UNSUPPORTED_VERSION`, `MESSAGE_TOO_LARGE`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `FORBIDDEN_FIELD`, `UNAUTHORIZED`, `RATE_LIMITED`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, `ROVER_OFFLINE`.

*(Accepted `result`: `{ "streams": string[] }` listing streams being emitted.)*

---

## 6. Telemetry Readings

All telemetry readings use the common envelope (Section 3) with `source: "rover"` (or `"server"` for server-side `network`/`alerts` events) and `target: "server"` or `"web_app"`. Values marked nullable serialize as `null` when a sensor is absent, uninitialized, or faulted (exact hardware models and safe thresholds are `TBD` in [parts-list.md](./parts-list.md)).

> **Illustrative numbers:** Numeric values in the JSON examples below are illustrative Phase 1 examples only, not specifications for the final hardware.

### Summary of Reading Cadences & Stale Rules

> **Stale rule:** Mark data stale after **3 missed updates, but never sooner than `2000 ms`** (`stale_after_ms = max(2000, 3 × send_interval_ms)`). Drive command renewal (`control.move`: `100 ms`) and dead-man stop limit (`lease_ms`: `300 ms`) stay unchanged.

| Data / Message Type | Send Interval | Stale After (`max(2000, 3 × interval)`) | Event-Driven Trigger |
| --- | --- | --- | --- |
| `telemetry.motors` (incl. encoders) | `200 ms` (5 Hz) | `2000 ms` | Motor/driver fault or E-stop cut |
| `ultrasonic` (in `telemetry.sensors`) | `100 ms` (10 Hz) | `2000 ms` | Obstacle threshold crossing or fault |
| `IR` (in `telemetry.sensors`) | `1000 ms` (1 Hz) + on change | `3000 ms` | Immediate on state change |
| `telemetry.battery` | `1000 ms` (1 Hz) | `3000 ms` | Threshold crossing (`ok`/`low`/`critical`/`fault`) |
| `telemetry.system` | `1000 ms` (1 Hz) | `3000 ms` | State, mode, or E-stop change |
| `telemetry.network` | `1000 ms` (1 Hz) | `3000 ms` | Link state change |
| `GPS` (in `telemetry.sensors`) | `1000 ms` (1 Hz) | `3000 ms` | Fix state change |
| `temperature` (`sensors.environment`, `system`, `battery`, `motors`) | `2000 ms` (0.5 Hz) | `6000 ms` | Thermal fault / warning |
| `telemetry.camera` *(unchanged)* | `5000 ms` idle / `1000 ms` streaming | `3000 ms` (streaming) | Stream start/stop/error |
| `telemetry.ai` *(unchanged)* | `5000 ms` idle / `500 ms` active | `2000 ms` (active) | Fault or high-priority detection change |
| `telemetry.alerts` & `control.estop` | Immediate | Never timer-stale | Immediate on raise/update/clear/trigger |

---

### 6.1 `telemetry.system`

Overall rover health, mode, E-stop flags, lease status, uptime, and controller resource metrics.

- **Direction:** `rover → server → web_app`
- **How often it is sent:** Every `1000 ms` (`1 Hz`), immediately on mode/state/E-stop change, and on `telemetry.request`. (Stale after `3000 ms`; `temperature_c` refreshes every `2000 ms`.)

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.system",
  "seq": 501,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "state": "ready",
    "mode": "manual",
    "estop_latched": false,
    "physical_estop_engaged": false,
    "active_lease_remaining_ms": 210,
    "uptime_ms": 184230,
    "cpu_pct": 24.5,
    "memory_free_bytes": 182400,
    "temperature_c": 38.2,
    "fw_version": "0.1.0-phase1",
    "last_reset_reason": "power_on",
    "clock_synced": true,
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `state` | string | `"booting"`, `"ready"`, `"degraded"`, `"fault"` | — |
| `mode` | string | `"standby"`, `"manual"`, `"monitoring"`, `"assisted"`, `"diagnostic"`, `"autonomous"` (future only). *(Emergency is represented by `estop_latched: true`.)* | — |
| `estop_latched` | boolean | `true`, `false` | — |
| `physical_estop_engaged` | boolean | `true`, `false` (reads hardware feedback contact when fitted) | — |
| `active_lease_remaining_ms` | integer | `0` to `500` | `ms` |
| `uptime_ms` | integer | `>= 0` | `ms` |
| `restart_count` | integer \| null | Optional count `>= 0` (since power/provision, or `null` if unknown) | count |
| `cpu_pct` | number \| null | `0` to `100` | `%` |
| `memory_free_bytes` | integer \| null | `>= 0` | `bytes` |
| `temperature_c` | number \| null | `-40` to `125` | `°C` |
| `fw_version` | string | `<= 32` chars | — |
| `last_reset_reason` | string | `"power_on"`, `"software"`, `"watchdog"`, `"brownout"`, `"external"`, `"unknown"` | — |
| `clock_synced` | boolean | `true`, `false` | — |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`HARDWARE_UNAVAILABLE`, `THERMAL_FAULT`, `BROWNOUT_DETECTED`, `WATCHDOG_TRIP`, `FAULT_ACTIVE`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

---

### 6.2 `telemetry.network`

Link quality, latency, packet loss, and traffic metrics. Contains **no** Wi-Fi passwords, PSKs, tokens, or auth headers.

- **Direction:** `rover → server → web_app` (and `server → web_app` for client-to-server link view when applicable)
- **How often it is sent:** Every `1000 ms` (`1 Hz`), immediately on `link_state` change, and on `telemetry.request`. (Stale after `3000 ms`.)

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.network",
  "seq": 502,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "link_state": "connected",
    "transport": "wifi",
    "network_label": "rover-field-link",
    "rssi_dbm": -61,
    "rtt_ms": 18.4,
    "packet_loss_pct": 0.5,
    "rx_rate_bps": 14200,
    "tx_rate_bps": 28600,
    "last_cmd_age_ms": 95,
    "reconnect_count": 0,
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `link_state` | string | `"connected"`, `"degraded"`, `"reconnecting"`, `"disconnected"` | — |
| `transport` | string | `"wifi"`, `"ethernet"`, `"cellular"`, `"serial"`, `"unknown"` | — |
| `network_label` | string \| null | Non-secret network name/label (`<= 64` chars); **never** credentials/PSK | — |
| `wifi_mode` | string \| null | Optional: `"ap"` (ESP32 access point), `"sta"` (router/station), `"ap_sta"`, `"unknown"` | — |
| `ip_address` | string \| null | Optional non-secret IPv4/IPv6 string (`<= 45` chars) or `null` if unavailable | — |
| `rssi_dbm` | integer \| null | `-120` to `0` | `dBm` |
| `rtt_ms` | number \| null | `0` to `60000` | `ms` |
| `packet_loss_pct` | number \| null | `0` to `100` | `%` |
| `rx_rate_bps` | integer \| null | `>= 0` | `bit/s` |
| `tx_rate_bps` | integer \| null | `>= 0` | `bit/s` |
| `last_cmd_age_ms` | integer \| null | `>= 0` | `ms` |
| `reconnect_count` | integer | `>= 0` | count |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`COMM_DEGRADED`, `COMM_LOSS`, `ROVER_OFFLINE`, `FORBIDDEN_FIELD`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

---

### 6.3 `telemetry.battery`

Main battery pack voltage, current, power, state of charge, temperature, and cutoff warning flags. Exact chemistry, cell count, and low/critical voltage cutoffs are `TBD` in [parts-list.md](./parts-list.md).

- **Direction:** `rover → server → web_app`
- **How often it is sent:** Every `1000 ms` (`1 Hz`), immediately on `status` change (`ok` ↔ `low` ↔ `critical` ↔ `fault`), and on `telemetry.request`. (Stale after `3000 ms`; `temp_c` refreshes every `2000 ms`.)

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.battery",
  "seq": 503,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "status": "ok",
    "voltage_v": 12.6,
    "current_a": 2.4,
    "power_w": 30.24,
    "soc_pct": 78,
    "temp_c": 29.5,
    "cell_count": null,
    "low_voltage_warning": false,
    "critical_voltage_cutoff": false,
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `status` | string | `"ok"`, `"low"`, `"critical"`, `"charging"`, `"fault"`, `"unavailable"` | — |
| `voltage_v` | number \| null | `0` to `100` (exact pack range `TBD`) | `V` |
| `current_a` | number \| null | `-100` to `100` (positive = discharge, negative = charge; sensor rating `TBD`) | `A` |
| `power_w` | number \| null | `-10000` to `10000` | `W` |
| `soc_pct` | number \| null | `0` to `100` | `%` |
| `temp_c` | number \| null | `-40` to `125` | `°C` |
| `cell_count` | integer \| null | `1` to `24` (`null` until pack selected) | count |
| `low_voltage_warning` | boolean | `true`, `false` (threshold `TBD`) | — |
| `critical_voltage_cutoff` | boolean | `true`, `false` (threshold `TBD`) | — |
| `charging_state` | string \| null | Optional: `"charging"`, `"discharging"`, `"full"`, `"idle"`, or `null` if hardware does not report it | — |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`LOW_BATTERY`, `BATTERY_CRITICAL`, `BATTERY_FAULT`, `OVERCURRENT_FAULT`, `THERMAL_FAULT`, `SENSOR_TIMEOUT`, `SENSOR_FAULT`, `CALIBRATION_REQUIRED`, `HARDWARE_UNAVAILABLE`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

---

### 6.4 `telemetry.motors`

Drive enable state, commanded output, brake status, and per-channel motor/encoder telemetry. Channel count (`2` vs `4`, etc.) is `TBD` pending chassis selection.

- **Direction:** `rover → server → web_app`
- **How often it is sent:** Every `200 ms` (`5 Hz`) continuously (motors and encoders), immediately on motor fault or E-stop cut, and on `telemetry.request`. (Stale after `2000 ms` — `max(2000, 3 × 200)`; `temp_c` refreshes every `2000 ms`.)

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.motors",
  "seq": 504,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "enabled": true,
    "estop_cut": false,
    "commanded_direction": "forward",
    "commanded_speed_pct": 40,
    "brake_active": false,
    "channels": [
      {
        "id": "left",
        "duty_pct": 40,
        "rpm": 120.5,
        "encoder_ticks": 4820,
        "distance_m": 1.45,
        "current_a": 1.1,
        "temp_c": 34.0,
        "fault": "none"
      },
      {
        "id": "right",
        "duty_pct": 40,
        "rpm": 119.8,
        "encoder_ticks": 4812,
        "distance_m": 1.44,
        "current_a": 1.05,
        "temp_c": 33.8,
        "fault": "none"
      }
    ],
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `enabled` | boolean | `true`, `false` | — |
| `estop_cut` | boolean | `true`, `false` (reflects software/hardware cut state) | — |
| `commanded_direction` | string | `"none"`, `"forward"`, `"backward"`, `"left"`, `"right"`, `"pivot_left"`, `"pivot_right"` | — |
| `commanded_speed_pct` | number | `0` to `100` | `%` |
| `brake_active` | boolean | `true`, `false` | — |
| `channels` | array | `1` to `6` channel objects (exact count `TBD`) | — |
| `channels[].id` | string | `"left"`, `"right"`, `"front_left"`, `"front_right"`, `"rear_left"`, `"rear_right"` | — |
| `channels[].duty_pct` | number | `-100` to `100` (signed for direction) | `%` |
| `channels[].rpm` | number \| null | `-10000` to `10000` | `rpm` |
| `channels[].encoder_ticks` | integer \| null | `-9007199254740991` to `9007199254740991` | `ticks` |
| `channels[].distance_m` | number \| null | finite number (cumulative since boot/reset) | `m` |
| `channels[].current_a` | number \| null | `-100` to `100` | `A` |
| `channels[].temp_c` | number \| null | `-40` to `150` | `°C` |
| `channels[].fault` | string | `"none"`, `"overcurrent"`, `"overtemp"`, `"undervoltage"`, `"encoder_fault"`, `"stall"`, `"driver_fault"`, `"unknown"` | — |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`MOTOR_FAULT`, `OVERCURRENT_FAULT`, `THERMAL_FAULT`, `ENCODER_FAULT`, `ESTOP_ACTIVE`, `PHYSICAL_ESTOP_ENGAGED`, `HARDWARE_UNAVAILABLE`, `CALIBRATION_REQUIRED`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

---

### 6.5 `telemetry.sensors`

Range/obstacle sensors, IMU, GPS/GNSS, and optional environment readings. Exact sensor models are `TBD` in [parts-list.md](./parts-list.md); unsupported subsystems serialize as `null`.

- **Direction:** `rover → server → web_app`
- **How often it is sent:** `telemetry.sensors` emits every `100 ms` (`10 Hz`) to carry fresh `ultrasonic` readings (`stale > 2000 ms`); `IR` refreshes on state change **and** every `1000 ms` (`stale > 3000 ms`); `GPS` refreshes every `1000 ms` (`stale > 3000 ms`); `environment.temp_c` refreshes every `2000 ms` (`stale > 6000 ms`). Also emitted immediately on IR change, obstacle proximity warning, or sensor fault, and on `telemetry.request`.

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.sensors",
  "seq": 505,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "status": "ok",
    "range_sensors": [
      {
        "id": "front_center",
        "type": "ultrasonic",
        "distance_m": 1.85,
        "min_range_m": 0.05,
        "max_range_m": 4.0,
        "valid": true,
        "status": "ok"
      }
    ],
    "imu": {
      "roll_deg": 0.4,
      "pitch_deg": -0.8,
      "yaw_deg": 142.3,
      "accel_mps2": { "x": 0.12, "y": -0.03, "z": 9.79 },
      "gyro_dps": { "x": 0.1, "y": -0.2, "z": 0.0 },
      "calibrated": true
    },
    "gps": {
      "fix_type": "3d",
      "lat_deg": 28.6139,
      "lon_deg": 77.209,
      "alt_m": 216.4,
      "speed_mps": 0.42,
      "heading_deg": 142.0,
      "hdop": 1.1,
      "satellites": 9,
      "fix_age_ms": 240
    },
    "environment": {
      "temp_c": 26.8,
      "humidity_pct": 48.0
    },
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `status` | string | `"ok"`, `"degraded"`, `"fault"`, `"unavailable"` | — |
| `range_sensors` | array | `0` to `12` entries (count `TBD`) | — |
| `range_sensors[].id` | string | `<= 32` chars (e.g., `"front_center"`, `"rear_center"`) | — |
| `range_sensors[].type` | string | `"ultrasonic"`, `"tof"`, `"lidar_1d"`, `"ir"`, `"other"` | — |
| `range_sensors[].distance_m` | number \| null | `>= 0` | `m` |
| `range_sensors[].min_range_m` / `max_range_m` | number \| null | `>= 0` (`max >= min`) | `m` |
| `range_sensors[].valid` | boolean | `true`, `false` | — |
| `range_sensors[].status` | string | `"ok"`, `"out_of_range"`, `"timeout"`, `"fault"`, `"unavailable"` | — |
| `imu` | object \| null | Nullable if absent | — |
| `imu.roll_deg` / `pitch_deg` | number \| null | `-180` to `180` | `deg` |
| `imu.yaw_deg` | number \| null | `0` to `360` | `deg` |
| `imu.accel_mps2.{x,y,z}` | number \| null | finite (range depends on IMU `TBD`) | `m/s²` |
| `imu.gyro_dps.{x,y,z}` | number \| null | finite (range depends on IMU `TBD`) | `°/s` |
| `imu.calibrated` | boolean | `true`, `false` | — |
| `gps` | object \| null | Nullable if absent | — |
| `gps.fix_type` | string | `"none"`, `"2d"`, `"3d"`, `"dgps"`, `"rtk_float"`, `"rtk_fixed"` | — |
| `gps.lat_deg` | number \| null | `-90` to `90` | `deg` |
| `gps.lon_deg` | number \| null | `-180` to `180` | `deg` |
| `gps.alt_m` | number \| null | `-500` to `20000` | `m` |
| `gps.speed_mps` | number \| null | `>= 0` | `m/s` |
| `gps.heading_deg` | number \| null | `0` to `360` | `deg` |
| `gps.hdop` | number \| null | `>= 0` | unitless |
| `gps.satellites` | integer \| null | `0` to `100` | count |
| `gps.fix_age_ms` | integer \| null | `>= 0` | `ms` |
| `environment.temp_c` | number \| null | `-40` to `125` | `°C` |
| `environment.humidity_pct` | number \| null | `0` to `100` | `%` |
| `updated_at_ms` | object \| null | Per-sub-sensor sample timestamps: `{ ultrasonic, ir, gps, temperature }` (`>= 0`). Accepts **either** UTC Unix epoch `ms` **or** ESP32 monotonic uptime `millis()` (`clock_synced: false`, no internet clock needed). Receivers compare for changes and measure age on their own receipt clock. Missing/null keys **must not** be treated as fresh (show `Unknown` freshness, never `OK`). | `ms` |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`SENSOR_TIMEOUT`, `SENSOR_FAULT`, `STALE_READING`, `CALIBRATION_REQUIRED`, `GPS_NO_FIX`, `HARDWARE_UNAVAILABLE`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

#### 6.5.1 External GPS API JSON Format (Server-Polled Only)

When an Admin enables an **External API** source in **Device Management → GPS Sources & Google Maps** (`server/src/gpsSources.js`), the **server** polls that URL directly (never the browser) with `Authorization: Bearer <apiToken>` if a token is saved. Only `http://` and `https://` URLs resolving to public IP addresses are allowed; loopback, private/link-local/metadata IPs, server self IPs, embedded URL credentials, and **all HTTP redirects (`3xx`)** are blocked. Responses are capped at `64 KiB` and strictly validated before use.

```json
{
  "fix_type": "3d",
  "lat_deg": 28.6139,
  "lon_deg": 77.209,
  "alt_m": 216.4,
  "speed_mps": 0.42,
  "heading_deg": 142.0,
  "hdop": 1.1,
  "satellites": 9,
  "fix_age_ms": 240,
  "updated_at_ms": 1798283552000,
  "simulated": false
}
```

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `fix_type` | string | Yes | `"none"`, `"2d"`, `"3d"`, `"dgps"`, `"rtk_float"`, `"rtk_fixed"` |
| `lat_deg` | number \| null | Yes (non-null when fix != `"none"`) | `-90` to `90`; MUST be `null` when `fix_type == "none"` (never `0`) |
| `lon_deg` | number \| null | Yes (non-null when fix != `"none"`) | `-180` to `180`; MUST be `null` when `fix_type == "none"` (never `0`) |
| `alt_m` | number \| null | No | `-500` to `20000` (`m`) |
| `speed_mps` | number \| null | No | `0` to `200` (`m/s`) |
| `heading_deg` | number \| null | No | `0` to `360` (`deg`) |
| `hdop` | number \| null | No | `0` to `100` |
| `satellites` | integer \| null | No | `0` to `100` |
| `fix_age_ms` | integer \| null | No | `0` to `86400000` (`ms`) |
| `updated_at_ms` | integer \| null | No | UTC Unix epoch `ms` (`>= 0`). Readings older than `max(3000, 3 × updateIntervalMs)` show **`Stale`**. |
| `simulated` | boolean | No (default `false`) | Set `true` for test/mock feeds so the UI displays **`Simulated`**. |

Forbidden secret keys (`password`, `token`, `secret`, `api_key`, `authorization`, etc.) anywhere in the JSON cause immediate rejection. External GPS data is reference-only and **never** sends movement commands to the rover.

---

### 6.6 `telemetry.camera`

Camera health and video stream metadata **only** (never raw pixels or video frames). `stream_ref` **must not** contain credentials or signed tokens.

- **Direction:** `rover → server → web_app`
- **How often it is sent:** Every `1000 ms` (`1 Hz`) while `status == "streaming"`, `5000 ms` (`0.2 Hz`) when `ready`/`paused`/`offline`, immediately on status transition, and on `telemetry.request`.

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.camera",
  "seq": 506,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "status": "streaming",
    "stream_active": true,
    "stream_protocol": "webrtc",
    "width_px": 1280,
    "height_px": 720,
    "fps": 30,
    "bitrate_kbps": 2000,
    "frame_drop_pct": 0.2,
    "exposure_mode": "auto",
    "night_mode": false,
    "last_frame_age_ms": 33,
    "stream_ref": "rover-front-cam",
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `status` | string | `"streaming"`, `"ready"`, `"paused"`, `"offline"`, `"fault"`, `"unavailable"` | — |
| `stream_active` | boolean | `true`, `false` | — |
| `stream_protocol` | string | `"webrtc"`, `"rtsp"`, `"mjpeg"`, `"none"`, `"other"` (`TBD`) | — |
| `width_px` | integer \| null | `>= 0` | `px` |
| `height_px` | integer \| null | `>= 0` | `px` |
| `fps` | number \| null | `0` to `120` | `fps` |
| `bitrate_kbps` | integer \| null | `>= 0` | `kbit/s` |
| `frame_drop_pct` | number \| null | `0` to `100` | `%` |
| `exposure_mode` | string | `"auto"`, `"manual"`, `"unknown"` | — |
| `night_mode` | boolean \| null | `true`, `false` | — |
| `last_frame_age_ms` | integer \| null | `>= 0` | `ms` |
| `stream_ref` | string \| null | Non-secret stream ID (`<= 64` chars); **no passwords/tokens** | — |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`CAMERA_OFFLINE`, `CAMERA_FAULT`, `STALE_READING`, `HARDWARE_UNAVAILABLE`, `FORBIDDEN_FIELD`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

---

### 6.7 `telemetry.ai`

Onboard AI computer health, inference performance, and compact detection summaries (no raw images or tensors). `detections` is capped at `10` entries per message so JSON always remains comfortably under `4096` bytes.

- **Direction:** `rover → server → web_app`
- **How often it is sent:** Every `500 ms` (`2 Hz`) when `status == "active"`, `5000 ms` (`0.2 Hz`) when `idle`/`loading`/`offline`, immediately on fault or high-priority detection change, and on `telemetry.request`.

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.ai",
  "seq": 507,
  "timestamp": 1798283552000,
  "source": "rover",
  "target": "server",
  "payload": {
    "status": "active",
    "model_name": "obstacle-detector",
    "model_version": "0.1.0",
    "inference_fps": 15.2,
    "latency_ms": 48.0,
    "cpu_pct": 38.0,
    "gpu_pct": null,
    "npu_pct": 62.5,
    "memory_used_pct": 51.2,
    "temp_c": 54.1,
    "detections_count": 1,
    "detections": [
      {
        "label": "person",
        "confidence": 0.91,
        "bbox_norm": [0.42, 0.25, 0.14, 0.48],
        "distance_m": 2.3
      }
    ],
    "error_code": null
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `status` | string | `"active"`, `"idle"`, `"loading"`, `"degraded"`, `"offline"`, `"fault"`, `"unavailable"` | — |
| `model_name` | string \| null | `<= 64` chars | — |
| `model_version` | string \| null | `<= 32` chars | — |
| `inference_fps` | number \| null | `0` to `240` | `fps` |
| `latency_ms` | number \| null | `0` to `60000` | `ms` |
| `cpu_pct` / `gpu_pct` / `npu_pct` | number \| null | `0` to `100` | `%` |
| `memory_used_pct` | number \| null | `0` to `100` | `%` |
| `temp_c` | number \| null | `-40` to `125` | `°C` |
| `detections_count` | integer | `>= 0` (total detected; may exceed `detections.length` if truncated to 10) | count |
| `detections` | array | `0` to `10` items | — |
| `detections[].label` | string | `<= 40` chars | — |
| `detections[].confidence` | number | `0.0` to `1.0` | probability |
| `detections[].bbox_norm` | array of 4 numbers | `[x, y, w, h]` each `0.0` to `1.0` | normalized frame fraction |
| `detections[].distance_m` | number \| null | `>= 0` | `m` |
| `error_code` | string \| null | `null` or registry code | — |

#### Error Codes

`AI_UNAVAILABLE`, `AI_FAULT`, `THERMAL_FAULT`, `STALE_READING`, `HARDWARE_UNAVAILABLE`, `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `OUT_OF_ORDER_SEQ`.

---

### 6.8 `telemetry.alerts`

Event-driven safety, hardware, network, and protocol alert notifications. Unlike `command.ack` (which answers a specific command), `telemetry.alerts` announces ongoing or newly triggered/cleared conditions.

- **Direction:** `rover → server → web_app` or `server → web_app`
- **How often it is sent:** Event-driven immediately upon `raised`, `updated`, or `cleared` (deduplicated to avoid flooding identical repeating non-critical warnings; safety/critical/fatal alerts are never suppressed). Active alerts are also re-emitted on `telemetry.request` (`streams: ["alerts"]` or `["all"]`).

#### Example

```json
{
  "version": "1.0",
  "type": "telemetry.alerts",
  "seq": 508,
  "timestamp": 1798283553100,
  "source": "rover",
  "target": "server",
  "payload": {
    "alert_id": "alrt-0193f4b2-lease-0001",
    "event": "raised",
    "severity": "warning",
    "category": "safety",
    "code": "LEASE_EXPIRED",
    "message": "Motion lease expired; rover stopped automatically.",
    "source_subsystem": "esp32",
    "active": true,
    "ack_required": false,
    "raised_at": 1798283553100,
    "cleared_at": null,
    "error_code": "LEASE_EXPIRED"
  }
}
```

#### Fields, Allowed Values & Units

| Field | Type | Allowed Values | Unit |
| --- | --- | --- | --- |
| `alert_id` | string | `^[a-zA-Z0-9_-]{8,64}$` (stable across `raised`/`updated`/`cleared`) | — |
| `event` | string | `"raised"`, `"updated"`, `"cleared"` | — |
| `severity` | string | `"info"`, `"warning"`, `"critical"`, `"fatal"` | — |
| `category` | string | `"safety"`, `"battery"`, `"motor"`, `"sensor"`, `"camera"`, `"ai"`, `"network"`, `"system"`, `"protocol"` | — |
| `code` | string | Registry code (Section 7) | — |
| `message` | string | UTF-8 text, `<= 200` chars, **no secrets/credentials** | — |
| `source_subsystem` | string | `"esp32"`, `"ai_computer"`, `"server"`, `"web_app"`, `"hardware"` | — |
| `active` | boolean | `true` for `raised`/`updated`, `false` for `cleared` | — |
| `ack_required` | boolean | `true` (operator must address/review), `false` | — |
| `raised_at` | integer | UTC Unix epoch `>= 0` | `ms` |
| `cleared_at` | integer \| null | UTC Unix epoch `>= 0`, or `null` while active | `ms` |
| `error_code` | string \| null | Matches `code` while active; `null` when `event == "cleared"` | — |

#### Error Codes

Alert events carry codes from Section 7 (most commonly `LEASE_EXPIRED`, `ESTOP_ACTIVE`, `PHYSICAL_ESTOP_ENGAGED`, `LOW_BATTERY`, `BATTERY_CRITICAL`, `OVERCURRENT_FAULT`, `THERMAL_FAULT`, `MOTOR_FAULT`, `ENCODER_FAULT`, `SENSOR_FAULT`, `CAMERA_OFFLINE`, `AI_UNAVAILABLE`, `COMM_LOSS`, `WATCHDOG_TRIP`, `BROWNOUT_DETECTED`). Protocol errors handling the alert message itself: `INVALID_PAYLOAD`, `MESSAGE_TOO_LARGE`, `UNSUPPORTED_VERSION`, `FORBIDDEN_FIELD`, `OUT_OF_ORDER_SEQ`.

---

## 7. Master Error Code Registry

| Code | Category | Typical Meaning |
| --- | --- | --- |
| `UNSUPPORTED_VERSION` | Protocol | Missing or unsupported `version` major number |
| `MESSAGE_TOO_LARGE` | Protocol | Serialized UTF-8 payload exceeds `4096` bytes |
| `INVALID_PAYLOAD` | Protocol | Malformed JSON, missing required field, wrong type, or unknown field |
| `FORBIDDEN_FIELD` | Security | Credential/password/token field detected (rejected & redacted) |
| `DUPLICATE_SEQ` | Protocol | `seq` equals an already processed sequence number in this session |
| `OUT_OF_ORDER_SEQ` | Protocol | `seq` is lower than last accepted sequence number in this session |
| `STALE_COMMAND` | Timing | Command `timestamp` older than allowed freshness window |
| `FUTURE_TIMESTAMP` | Timing | Command `timestamp` too far ahead of receiver clock |
| `RATE_LIMITED` | Traffic | Sender exceeded allowed rate for this command type |
| `UNAUTHORIZED` | Security | Session is not authenticated for this command |
| `NOT_CONTROLLER` | Authority | Session does not hold active motion/mode control authority |
| `MOVEMENT_LOCKED` | Safety | Admin movement lock is enabled in Settings; `control.move` rejected without triggering E-stop |
| `INVALID_DIRECTION` | Command | `direction` value is not in allowed enum |
| `UNSUPPORTED_DIRECTION` | Hardware | Drivetrain does not support the requested direction (e.g., pivot) |
| `INVALID_RANGE` | Command | Numeric field outside allowed min/max bounds (e.g., `speed_pct`, `max_age_ms`) |
| `INVALID_LEASE` | Safety | `lease_ms` outside `[250, 500]` ms |
| `INVALID_STREAM` | Command | Unknown or duplicate stream name in `telemetry.request` |
| `INVALID_MODE` | Mode | Unknown mode or command disallowed in current operating mode |
| `MODE_TRANSITION_DENIED` | Mode | Transition blocked by policy or precondition |
| `CONFIRM_REQUIRED` | Safety | `control.estop_reset` sent without `confirm: true` |
| `RESET_COOLDOWN` | Safety | `control.estop_reset` retried too quickly |
| `ESTOP_ACTIVE` | Safety | Software E-stop is latched; motion/mode change blocked |
| `ESTOP_NOT_ACTIVE` | Safety | `control.estop_reset` sent when software E-stop is not latched |
| `PHYSICAL_ESTOP_ENGAGED` | Safety | Physical E-stop switch is pressed; motor power cut in hardware |
| `LEASE_EXPIRED` | Safety | `control.move` lease expired without renewal; rover stopped |
| `FAULT_ACTIVE` | Safety | Unresolved critical fault blocks motion, mode switch, or E-stop reset |
| `LOW_BATTERY` | Battery | Battery crossed low warning threshold (exact value `TBD`) |
| `BATTERY_CRITICAL` | Battery | Battery at/below critical cutoff; motion blocked (exact value `TBD`) |
| `BATTERY_FAULT` | Battery | BMS/battery fault detected |
| `OVERCURRENT_FAULT` | Power/Motor | Current exceeded safe limit (exact limit `TBD`) |
| `THERMAL_FAULT` | Hardware | Temperature exceeded safe limit on motor, battery, ESP32, or AI computer |
| `BROWNOUT_DETECTED` | Power | Supply voltage sag reset/brownout occurred |
| `WATCHDOG_TRIP` | System | Hardware/software watchdog triggered reset or stop |
| `MOTOR_FAULT` | Motor | Motor or driver reported fault/stall |
| `ENCODER_FAULT` | Motor | Wheel encoder missing pulses or invalid quadrature state |
| `SENSOR_TIMEOUT` | Sensor | Sensor did not respond within read deadline |
| `SENSOR_FAULT` | Sensor | Sensor reported internal fault or invalid reading |
| `CALIBRATION_REQUIRED` | Sensor/Motor | Device requires calibration before trusting output |
| `GPS_NO_FIX` | Sensor | GPS module active but no position fix yet |
| `STALE_READING` | Telemetry | Cached sample exceeds freshness threshold |
| `CAMERA_OFFLINE` | Camera | Camera stream disconnected or not started |
| `CAMERA_FAULT` | Camera | Camera hardware/pipeline fault |
| `AI_UNAVAILABLE` | AI | AI computer offline, loading, or not installed |
| `AI_FAULT` | AI | AI runtime/inference fault |
| `COMM_DEGRADED` | Network | High latency or elevated packet loss |
| `COMM_LOSS` | Network | Link lost; rover executes fail-safe stop |
| `ROVER_OFFLINE` | Network | Server cannot reach rover |
| `ROVER_BUSY` | System | Rover temporarily unable to execute command (e.g., booting/transitioning) |
| `HARDWARE_UNAVAILABLE` | Hardware | Subsystem/hardware module not fitted or unreachable |
