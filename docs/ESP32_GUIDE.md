# SENTRIX — ESP32 Hardware Teammate Guide

> **One-page brief:** The website and Node.js server are already built and tested against `pretend-rover/`. When the real ESP32 replaces it, the server only needs one address change — **no website code changes are required.**

## 1. What to Build First (In Order)

1. **Finalize parts & pins:** Replace every `TBD` in [parts-list.md](parts-list.md) and [PIN_MAP.md](PIN_MAP.md) (check 3.3 V logic, motor stall current, and separate power rails for logic vs motors).
2. **Hardwired Emergency Stop:** Wire the physical NC emergency stop button to cut **motor power directly** (independent of ESP32/Wi-Fi). Wire an optional aux pin so firmware reports `physical_estop_engaged`.
3. **WebSocket link & safe startup:** Connect ESP32 to local Wi-Fi (store Wi-Fi credentials in gitignored `secrets.h`, never in messages or Git). Serve WebSocket `/ws/rover` speaking JSON **`version: "1.0"`** from [messages.md](messages.md).
4. **Bench motion + safety stops:** Implement `control.move`, `control.stop`, `control.estop`, `control.estop_reset`, `mode.set`, `system.ping`, and `telemetry.request` **with wheels off the ground**.
5. **Real readings only:** Emit `telemetry.system`, `network`, `battery`, `motors`, `sensors`, and `alerts` at the rates in [messages.md](messages.md). Omit or send `null` for any sensor not fitted (never send fake `0`).

## 2. Mandatory Safety Rules (Enforced Inside ESP32 Firmware)

- **Boot in `standby`** with motor driver disabled (`EN` off). Never move after reboot or reconnect.
- **Stop timeout (`lease_ms`):** Accept integers `250–500 ms` (default `300 ms`). Cut motor output immediately if valid `control.move` renewals stop arriving or WebSocket disconnects.
- **Speed limit:** Enforce your saved max safe `speed_pct` on the ESP32 itself; reject higher values with `INVALID_RANGE`.
- **Operating modes:** Allow `control.move` **only** in `manual` or `assisted` (never `standby`, `monitoring`, `diagnostic`, `autonomous`, or `emergency`).
- **Emergency stop latch:** Accept `control.estop` even if stale/out-of-order. Stay locked until a deliberate `control.estop_reset` with `confirm: true` — **and refuse reset while `physical_estop_engaged` is `true`**. Return to `standby`, never auto-resume moving.
- **No secrets in messages:** Max `4096 B` per JSON message, unique `request_id`, strictly increasing `seq`, and zero passwords/tokens/PSK fields.

## 3. How to Connect to the Existing Server

Update `server/.env` (or set environment variables in PowerShell) to point to the ESP32:

```env
ROVER_URL=ws://<esp32-ip>:<port>/ws/rover
ROVER_SIMULATED=false
ROVER_MAX_SPEED_PCT=<your-tested-safe-limit>
```

Set `VITE_SIMULATED=false` in `web/.env.local`. Then start `server/` and `web/` normally — simulation fault buttons automatically disable when `ROVER_SIMULATED=false`.

## 4. How to Test (Wheels Off the Ground First!)

1. **Connect check:** Confirm `server` logs `Rover link state -> connected` and Overview shows real uptime/Wi-Fi signal without `Simulated` badges.
2. **Standby & mode check:** Confirm `control.move` is rejected in `standby`, `monitoring`, and `diagnostic`.
3. **Hold & lease check:** Hold Forward for 5 s (`100 ms` renewals), release → output drops to `0`. Kill Wi-Fi or close browser tab → motors stop within `300 ms`.
4. **Speed limit check:** With limit `40%`, send `60%` → ESP32 replies `rejected` with `INVALID_RANGE`.
5. **E-stop check:** Trigger software E-stop (stays latched across page reload & server restart), then press the physical E-stop and verify motors stay dead even if software tries `control.estop_reset`.
6. **Hardware sign-off:** Run the full checklist in [FINAL_TEST.md](FINAL_TEST.md) (especially Section 8 items #8, #10, and #13).

## Related Files

- [messages.md](messages.md) · [PIN_MAP.md](PIN_MAP.md) · [parts-list.md](parts-list.md) · [HANDOVER.md](HANDOVER.md)
