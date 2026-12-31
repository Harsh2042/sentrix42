**Status:** Partly built

# 07 — System Architecture

## Current Running Architecture (Local Prototype)

```mermaid
flowchart LR
    B["Browser (web/ - React + Vite :5173)"]
    S["Node.js Server (server/ :3001)"]
    D["server/data/ (SQLite + JSON + ai-snapshots/)"]
    R["Pretend Rover (pretend-rover/ :4001)"]
    C["Pretend Camera (pretend-camera/ :4002)"]
    A["Python AI Service (ai/ :4003 + detector.py)"]
    E["Future Real ESP32 (firmware/ v0.1 LED-only - NOT TESTED)"]

    B -- "HTTP /api/* + WS /ws/client?tabId=..." --> S
    S -- "read/write" --> D
    S -- "WS /ws/rover (ROVER_URL)" --> R
    S -- "MJPEG proxy (CAMERA_URL)" --> C
    A -- "POST /api/ai/ingest (AI_INGEST_TOKEN)" --> S
    S -. "swap ROVER_URL + ROVER_SIMULATED=false" .-> E
```

## Disagreement with Brief PDF

The brief PDF (Section 2, page 4) describes the Node.js backend as *"Optional backend — only if needed"* and suggests the browser might connect directly to the ESP32. The real project **always** routes the browser through `server/` for authentication, single-tab control locking, persistent emergency latch, alert storage, audit logs, SQLite history, and saved speed-limit enforcement.

## Component Responsibilities

### 1. Web App (`web/`)
- Displays UI (**19 built routes, 0 placeholders**), lazy-loaded per page with offline bundled fonts (`Archivo`, `IBM Plex Sans`).
- Holds **one** `wsManager` connection (`RoverConnectionProvider`), `SettingsContext`, and one in-memory `TAB_ID` per tab.
- Sends REST calls for auth, sessions, control lock, settings, camera proxy, AI history, missions, analytics, devices, alerts, logs, and safe restart.
- Supports opt-in browser-only Demo Mode (`VITE_DEMO_MODE=true`) that never calls `localhost` or a real rover.
- Fires Emergency Stop and Stop immediately on `pointerdown` for multi-touch safety; keeps Reset inside a deliberate confirmation modal.
- Never stores passwords or tokens in `localStorage` or `sessionStorage`.

### 2. Server (`server/`)
- Single HTTP + WS server (`127.0.0.1:3001`, unencrypted local HTTP/WS unless deployed behind HTTPS/WSS).
- Verifies `HttpOnly; SameSite=Strict` cookie session, role, and flag-based `isRoot` rules on every HTTP route and WS message.
- Lists active sessions (no tokens/hashes), allows root-only Admin sign-out, and protects active drive holds from idle timeout expiry.
- Enforces single-tab control ownership (`tokenHash` + `tabId`), `250–500 ms` lease (`300 ms` default), movement lock, and saved speed limit.
- Validates message envelope, version (`1.0`), size (`4096 B`), `seq`, freshness, and forbidden fields.
- Proxies MJPEG camera (`CAMERA_URL`) and Admin-only `/api/sim/*` faults (skipped when `ROVER_SIMULATED=false`).
- Accepts AI observations solely on `POST /api/ai/ingest` with scoped `AI_INGEST_TOKEN` (no control rights).
- Persists users, emergency latch, alerts, mode history, `settings.json`, `audit.jsonl`, `ai-snapshots/`, and `sentrix-logs.sqlite` (logs, missions, analytics samples, device inventory) in `server/data/`.
- Connects upstream to `ROVER_URL` with `Authorization: Bearer <ROVER_AUTH_TOKEN>`, exponential backoff (`1–5 s`), and `1 s` heartbeat; single `ROVER_SIMULATED` drives SQLite, `/api/sim/*`, and UI `Simulated` badges.

### 3. Pretend Rover (`pretend-rover/`)
- Listens on `ws://127.0.0.1:4001/ws/rover`.
- Enforces mode checks, `250–500 ms` motion lease (`300 ms` default), speed limit (synced via `POST /sim/limits`), E-stop latch, and `stopMotion('link_loss')` on close.
- Emits telemetry at configured cadences (`100 ms` ultrasonic, `200 ms` motors/encoders, `1 s` battery/system/network/GPS/IR, `2 s` temperature) plus immediate IR/alert/estop events.
- Exposes HTTP fault-injection API (`/sim/status`, `/sim/faults`, `/sim/drop`, `/sim/limits`, `/sim/restart`) strictly for server-side proxy calls; refuses direct browser `Origin` / `Sec-Fetch-Site` requests.

### 4. Pretend Camera (`pretend-camera/`) & AI Service (`ai/`)
- `pretend-camera/` serves a standalone simulated MJPEG stream on `127.0.0.1:4002` (isolated from rover control; refuses direct browser origins).
- `ai/webcam_server.py` serves local webcam MJPEG on `127.0.0.1:4003` only; `ai/detector.py` runs offline `yolo26n.pt` (AGPL-3.0, accuracy `Not measured`) and posts neutral detection events to `POST /api/ai/ingest` without movement control rights.

### 5. ESP32 Firmware (`firmware/` v0.1 LED-only — Compiled, Board `NOT TESTED`)
- `firmware/` contains an Arduino + PlatformIO sketch (`0.1.0-esp32-led`, built-in LED GPIO `2` proxy, **no motors** yet, motor/sensor pins `TBD`). Compiles cleanly with pinned `espressif32 @ 6.10.0`, `ArduinoJson @ 7.2.1`, and `WebSockets @ 2.6.1`. Enforces `ROVER_AUTH_TOKEN` (`X-Rover-Token`), single active link, `standby` startup, `250–500 ms` lease stop, and latched E-stop; keeps Wi-Fi/token in gitignored `secrets.h`. Physical board testing remains `NOT TESTED`.
