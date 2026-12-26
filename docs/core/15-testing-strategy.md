**Status:** Partly built

# 15 — Testing Strategy

## Goal

Verify safety behavior, access control, protocol validation, data honesty, and UI states using **real processes** and **real measurements** — never trusting mock labels or weak text checks.

## Test Layers

### 1. Automated Unit & Smoke Tests (`npm test`)

Run from repo root via `npm test`:

- `pretend-rover/test/rover.test.js` — tests the pretend rover directly over WebSocket (`Standby` start, `Monitoring` block, speed limit `40` rejects `60`, `300 ms` lease auto-stop, E-stop latch & reset).
- `web/test/smoke.test.js` — checks `web/index.html` loads no external fonts/CDNs, `STALE_AFTER_MS = 2000`, singleton WS export, and no auto-replay of `control.move` on reconnect.

### 2. Automated End-to-End Safety Tests (`server/test/safety.test.js`)

Spawns isolated `pretend-rover` + `server` with a temporary `DATA_DIR` and ephemeral ports:

- Auth and RBAC (`Viewer` cannot drive HTTP or WS; `Admin`/`Operator`/`Viewer` boundaries).
- Single-driver and **two-tab same-login** ownership (`tokenHash` + `tabId`).
- Mode restrictions, speed limit enforcement (`40` rejects `60`), `300 ms` lease stop, replay protection (`DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `STALE_COMMAND`), no resend after reconnect.
- E-stop latch persistence across reconnect, alert unread count sync on ack, `409` blocking resolve while latched.
- Password-free SQLite/CSV export.

### 3. Live Browser Verification (Microsoft Edge CDP)

Executed against an isolated stack using **Microsoft Edge (`Edg/159.0.4402.78`)** on `http://127.0.0.1:9222`:

- Every check must be able to fail (reads real numbers from `/sim/status`, scopes DOM queries to the exact card/banner, uses real mouse/keyboard events — never synthetic pointer IDs or always-present words).

### 4. Real Hardware & Field Safety Tests (`Planned` / `TBD`)

- Physical E-stop cuts motor power independently of ESP32/server.
- Wheels-off-the-ground bench test before floor driving.
- Link-loss stop latency, battery cutoff voltage, encoder RPM accuracy, camera stream stability, and AI thermal/CPU load (`TBD` — no hardware connected yet).

## Rules

- Never remove or weaken a test to make it pass.
- Never mark any hardware or unrun test as `PASS`.
- See [16-test-cases.md](./16-test-cases.md) and [VERIFY_REPORT.md](../VERIFY_REPORT.md) for current results.
