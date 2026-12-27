**Status:** Built

# 18 — Environment Specification

Verified from [server/src/config.js](../../server/src/config.js), [server/.env.example](../../server/.env.example), [web/.env.example](../../web/.env.example), and [pretend-rover/src/index.js](../../pretend-rover/src/index.js). Real `.env` files are excluded from Git by `.gitignore`.

## Server (`server/`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `3001` | HTTP + WebSocket port |
| `WS_PATH` | `/ws/client` | Client WebSocket path |
| `ROVER_URL` | `ws://127.0.0.1:4001/ws/rover` | **Single setting** for rover address (swap to real ESP32 later) |
| `CAMERA_URL` | `""` (empty) | Optional camera base URL (e.g. `http://127.0.0.1:4002` for `pretend-camera/`; never hardcoded). Admin UI can override in `settings.json` |
| `ROVER_MAX_SPEED_PCT` | `80` | Hardware ceiling (`0..100%`) |
| `DATA_DIR` | `server/data` | Folder holding SQLite DB, users, alerts, settings, mode history, emergency state, audit log |
| `SESSION_IDLE_TIMEOUT_MS` | `900000` (`15 min`) | Idle session timeout |
| `SESSION_MAX_AGE_MS` | `28800000` (`8 h`) | Absolute max session age |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS/WSS |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173` | Allowed `Origin` values for WS upgrades |

## Web App (`web/`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_SERVER_WS_URL` | unset (uses same-origin Vite proxy) | Leave unset in dev so `HttpOnly; SameSite=Strict` cookies work |
| `VITE_SIM_CONTROL_URL` | `http://127.0.0.1:4001` | Points to `pretend-rover` fault API; leave blank for real ESP32 |
| `VITE_SIMULATED` | `true` (`!== 'false'`) | Shows `SIMULATED` badges when `true` |

## Pretend Rover (`pretend-rover/`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `4001` | WebSocket + `/sim/*` HTTP port |
| `WS_PATH` | `/ws/rover` | Rover WebSocket path |
| `MAX_SPEED_PCT` | `80` | Initial simulated speed limit (updated via `/sim/limits`) |
| `SIM_ALLOWED_ORIGIN` | `http://localhost:5173` | Extra CORS origin allowed for `/sim/*` |

## Pretend Camera (`pretend-camera/`)

Runs separately from `pretend-rover/` and control code. Zero external npm dependencies.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `4002` | MJPEG HTTP port (`/stream`, `/snapshot`, `/status`, `/sim/control`, `/sim/crash`) |
| `CAMERA_NAME` | `Simulated Test Camera` | Display name reported on `/status` |
| `CAMERA_WIDTH` | `320` | Test picture width (pixels, rounded to multiple of `8`, `160–1280`) |
| `CAMERA_HEIGHT` | `240` | Test picture height (pixels, rounded to multiple of `8`, `120–720`) |
| `CAMERA_FPS` | `8` | Target encode rate (`1–20` FPS) |

## Runtime Versions

- **Node.js:** `v26.13.0` on current machine (requires `22.5+` for `node:sqlite`).
- **Browser verified:** Microsoft Edge `Edg/159.0.4402.78`.
- **Production / Demo OS & Network:** `TBD`.
