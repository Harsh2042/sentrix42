**Status:** Partly built

# 07 — System Architecture

## Current Running Architecture (Local Prototype)

```mermaid
flowchart LR
    B["Browser (web/ - React + Vite :5173)"]
    S["Node.js Server (server/ :3001)"]
    D["server/data/ (SQLite + JSON files)"]
    R["Pretend Rover (pretend-rover/ :4001)"]
    E["Future Real ESP32 (TBD)"]
    A["Future AI Computer + Camera (TBD)"]

    B -- "HTTP /api/* + WS /ws/client?tabId=..." --> S
    S -- "read/write" --> D
    S -- "WS /ws/rover (ROVER_URL)" --> R
    S -. "swap ROVER_URL later" .-> E
    A -. "separate video stream + telemetry.ai" .-> S
```

## Disagreement with Brief PDF

The brief PDF (Section 2, page 4) describes the Node.js backend as *"Optional backend — only if needed"* and suggests the browser might connect directly to the ESP32. The real project **always** routes the browser through `server/` for authentication, single-tab control locking, persistent emergency latch, alert storage, audit logs, SQLite history, and saved speed-limit enforcement.

## Component Responsibilities

### 1. Web App (`web/`)
- Displays UI (19 routes, 11 built, 8 placeholder).
- Holds **one** `wsManager` connection (`RoverConnectionProvider`) and one in-memory `TAB_ID` per tab.
- Sends REST calls for auth, control lock, settings, alerts, logs, and safe restart.
- Never stores passwords or tokens in `localStorage` or `sessionStorage`.

### 2. Server (`server/`)
- Single HTTP + WS server (`127.0.0.1:3001`).
- Verifies `HttpOnly` cookie session and role on every HTTP route and WS message.
- Enforces single-tab control ownership (`tokenHash` + `tabId`).
- Validates message envelope, version, size (`4096 B`), `seq`, freshness, forbidden fields, and saved speed limit.
- Persists emergency latch, alerts, mode history, settings, users, audit log, and SQLite logs in `server/data/`.
- Connects upstream to `ROVER_URL` with exponential backoff (`1–5 s`) and `1 s` heartbeat.

### 3. Pretend Rover (`pretend-rover/`)
- Listens on `ws://127.0.0.1:4001/ws/rover`.
- Enforces mode checks, `300 ms` motion lease, speed limit (synced via `POST /sim/limits`), E-stop latch, and `stopMotion('link_loss')` on close.
- Emits the 7 periodic telemetry streams plus event-driven `telemetry.alerts`.
- Exposes HTTP fault-injection API (`/sim/status`, `/sim/faults`, `/sim/drop`, `/sim/limits`, `/sim/restart`) for testing only.

### 4. Future Hardware Layers (`Planned`)
- Real ESP32 firmware (`firmware/` — `TBD`): will implement [messages.md](../messages.md) and independent physical E-stop cutoff.
- Camera & AI computer (`ai/` — `TBD`): video frames will stay off the JSON control link.
